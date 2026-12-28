#!/usr/bin/env node
'use strict';

/**
 * 批量选题生成回归测试（第一阶段返修）
 * - 真实 PostgreSQL 临时表 + 事务回滚 + Mock AI，不写入任何真实业务数据，不调用真实外部 AI/联网接口。
 * - 覆盖场景：
 *   ① 首次 50 条，质检重写仅产生 5 条有效新标题 → 只按需替换/补充，保留第一批其余合格选题，最终仍 50 条
 *   ② 首次 50 条，10 条与历史标题重复 → 补充生成补足到 50，保留 40 条首批有效
 *   ③ 重写结果完全重复 → 不丢首批有效选题
 *   ④ 模型重写失败（抛错）→ 保留首批有效选题
 *   ⑤ 全部标题重复 → 有限次补充后仍不足：0 条时明确报错；有部分有效则保留部分并明确提示实际数量
 *   ⑥ 相同主题不同表达角度 → 全部保留（不做语义去重）
 *   ⑦ 模型调用次数上限：任何场景总调用次数不超过 TOPIC_MODEL_CALL_LIMIT
 */

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const postgres = require('postgres');
const { drizzle } = require('drizzle-orm/postgres-js');
const { sql } = require('drizzle-orm');

if (!process.env.DATABASE_URL) {
  const envPath = path.join(__dirname, '..', '.env.local');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
    }
  }
}
assert(process.env.DATABASE_URL, '缺少 DATABASE_URL');
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname), '仅允许本地库');

const root = path.join(__dirname, '..');
const topicsModule = require(path.join(root, 'dist/server/modules/topics/topics.service.js'));
const { TopicsService, TOPIC_MODEL_CALL_LIMIT } = topicsModule;

let passed = 0;
const failures = [];
function check(name, cond, extra = '') {
  if (cond) {
    passed += 1;
    console.log(`PASS - ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL - ${name}${extra ? ` :: ${extra}` : ''}`);
  }
}

const tables = [
  'clients',
  'accounts',
  'topics',
  'topic_adoption_records',
  'topic_dislikes',
  'radar_items',
  'scripts',
];

/** 生成不触发质检的候选（每条开头前 4 字均不同，无黑话） */
function goodCandidates(prefix, n, startAt = 1) {
  const out = [];
  for (let i = startAt; i < startAt + n; i += 1) {
    // 首字随序号变化，保证任意两条开头前 4 字不同，避免触发「雷同开头」质检
    const lead = String.fromCharCode(0x4e00 + ((i * 13) % 20000));
    const lead2 = String.fromCharCode(0x5000 + ((i * 7) % 20000));
    out.push({
      title: `${lead}${lead2}${prefix}${i}号实测：门店对账省下${i}小时的具体做法`,
      contentDirection: `方向${i}`,
      coreHook: `钩子${i}`,
      recommendedFormat: 'video_on_camera',
    });
  }
  return out;
}

const rollback = new Error('intentional-topics-regression-rollback');

(async () => {
  const client = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
  const beforeCounts = (await client`
    SELECT
      (SELECT count(*)::int FROM public.topics) topics,
      (SELECT count(*)::int FROM public.topic_adoption_records) adoptions,
      (SELECT count(*)::int FROM public.topic_dislikes) dislikes,
      (SELECT count(*)::int FROM public.accounts) accounts
  `)[0];

  try {
    await drizzle(client).transaction(async (tx) => {
      for (const t of tables) {
        await tx.execute(sql.raw(`CREATE TEMP TABLE ${t} (LIKE public.${t} INCLUDING ALL) ON COMMIT DROP`));
      }
      await tx.execute(sql.raw('SET LOCAL search_path = pg_temp, public'));

      const mkAccount = async (name) => {
        const rows = await tx.execute(sql`
          INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, operation_strategy, publish_rule)
          VALUES (${name}, '餐饮门店运营实战', '餐饮运营', '口播', '中小餐饮店主', '', '', '实在直接', '', '', '', '', '', '', '', '{}'::jsonb, '{}'::jsonb)
          RETURNING id`);
        return rows[0].id;
      };

      const mkService = (queue) => {
        const calls = [];
        const cap = {
          load: (pluginId) => ({
            call: async (action, input) => {
              calls.push({ pluginId, action, input });
              if (pluginId === 'new_media_web_search_assistant_1') return '近期餐饮门店对账讨论升温';
              const next = queue.shift();
              if (typeof next === 'function') return next(input, calls);
              if (next instanceof Error) throw next;
              return { topics: next || [] };
            },
          }),
        };
        const svc = new TopicsService(tx, cap, { resolveText: async () => '' }, { buildContext: async () => '' });
        return { svc, calls, genCalls: () => calls.filter((c) => c.pluginId === 'new_media_topic_generator_1') };
      };

      const seedHistory = async (accountId, titles) => {
        for (const title of titles) {
          await tx.execute(sql`
            INSERT INTO topic_adoption_records (account_id, title, normalized_title, status, source)
            VALUES (${accountId}, ${title}, ${title.toLowerCase().replace(/[\s\p{P}]/gu, '')}, 'approved', 'manual_test')`);
        }
      };

      const titleKeys = (list) => list.map((t) => t.title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}%+#&]/gu, ''));
      const allUnique = (list) => {
        const keys = titleKeys(list);
        return new Set(keys).size === keys.length;
      };

      // ============ 场景① 首批 50 条，重写仅产生 5 条有效新标题 ============
      {
        const acc = await mkAccount('__rt_场景1');
        const batch1 = goodCandidates('场景一', 50);
        // 制造 3 条质检问题：1 条黑话 + 2 条同前缀雷同（前缀「门店老板」共 3 条，保留第 1 条）
        batch1[10] = { title: '底层逻辑拆解：门店如何做对账', contentDirection: 'd', coreHook: 'h', recommendedFormat: 'video_on_camera' };
        batch1[20] = { title: '门店老板必看：对账三步法A', contentDirection: 'd', coreHook: 'h', recommendedFormat: 'video_on_camera' };
        batch1[21] = { title: '门店老板必看：对账三步法B', contentDirection: 'd', coreHook: 'h', recommendedFormat: 'video_on_camera' };
        batch1[22] = { title: '门店老板必看：对账三步法C', contentDirection: 'd', coreHook: 'h', recommendedFormat: 'video_on_camera' };
        const rewrite = goodCandidates('重写新', 5);
        const { svc, genCalls } = mkService([batch1, rewrite]);
        const res = await svc.generate({ accountId: acc });
        // 命中问题项：10（黑话）+ 21、22（同前缀雷同，保留第 1 条 20）共 3 条
        const reservedGood = batch1.filter((_, i) => ![10, 21, 22].includes(i)).map((t) => t.title);
        const resultTitles = res.topics.map((t) => t.title);
        check('① 最终仍为 50 条有效选题（未被 5 条重写结果覆盖整批）', res.count === 50 && res.topics.length === 50 && res.requestedCount === 50, JSON.stringify({ count: res.count, len: res.topics.length }));
        check('① 首批其余 47 条合格选题全部保留', reservedGood.every((t) => resultTitles.includes(t)), `kept=${reservedGood.filter((t) => resultTitles.includes(t)).length}/47`);
        check('① 重写结果按需替换：5 条有效重写中替换 3 条问题项，未丢弃首批合格项', res.replacedByRewrite === 3 && rewrite.slice(0, 3).every((t) => resultTitles.includes(t.title)), JSON.stringify({ replaced: res.replacedByRewrite }));
        check('① 最终无重复标题、无重复计数', allUnique(res.topics) && new Set(resultTitles).size === 50);
        check('① 未把黑话标题保留下来（被替换/过滤）', !resultTitles.includes('底层逻辑拆解：门店如何做对账'));
        check('① 质检命中才调用重写且总调用 2 次（≤ 上限）', genCalls().length === 2 && res.modelCalls === 2 && res.modelCalls <= TOPIC_MODEL_CALL_LIMIT, `calls=${genCalls().length}`);
        const dbRows = await tx.execute(sql`SELECT count(*)::int AS c FROM topics WHERE account_id = ${acc}`);
        check('① 写入数据库的选题数量 = 返回的实际数量 50', dbRows[0].c === res.count && dbRows[0].c === 50, `db=${dbRows[0].c}`);
      }

      // ============ 场景② 首批 50 条，10 条与历史标题重复 → 补充生成补足 ============
      {
        const acc = await mkAccount('__rt_场景2');
        const batch1 = goodCandidates('场景二', 50);
        const dupTitles = batch1.slice(0, 10).map((t) => t.title);
        await seedHistory(acc, dupTitles);
        const topUp1 = goodCandidates('补足甲', 10);
        const { svc, genCalls } = mkService([batch1, topUp1]);
        const res = await svc.generate({ accountId: acc });
        const resultTitles = res.topics.map((t) => t.title);
        check('② 首批 10 条历史重复被过滤，保留 40 条首批有效', res.duplicatesFiltered === 10 && res.count === 50, JSON.stringify({ dup: res.duplicatesFiltered, count: res.count }));
        check('② 补充生成 1 轮补足 10 条，最终 50 条无重复', topUp1.every((t) => resultTitles.includes(t.title)) && batch1.slice(10).every((t) => resultTitles.includes(t.title)) && allUnique(res.topics));
        check('② 历史重复标题未进入结果', dupTitles.every((t) => !resultTitles.includes(t)));
        check('② 模型总调用 2 次（首次 + 1 轮补足）', genCalls().length === 2 && res.modelCalls === 2, `calls=${genCalls().length}`);
        check('② 补充请求的 topic_count 为缺口 10', genCalls()[1] && genCalls()[1].input.topic_count === '10', JSON.stringify(genCalls()[1]?.input?.topic_count));
      }

      // ============ 场景②变体：补足第一轮不足（含重复），第二轮补齐至 50 ============
      {
        const acc = await mkAccount('__rt_场景2b');
        const batch1 = goodCandidates('场景二B', 50);
        const dupTitles = batch1.slice(0, 10).map((t) => t.title);
        await seedHistory(acc, dupTitles);
        const topUp1 = [...goodCandidates('补足乙', 6), batch1[0], batch1[1], batch1[2], batch1[3]]; // 4 条重复
        const topUp2 = goodCandidates('补足丙', 4);
        const { svc, genCalls } = mkService([batch1, topUp1, topUp2]);
        const res = await svc.generate({ accountId: acc });
        check('②b 两轮有限补足后恰好 50 条且无重复', res.count === 50 && allUnique(res.topics), JSON.stringify({ count: res.count }));
        check('②b 模型总调用 3 次（首次 + 2 轮补足，≤ 上限）', genCalls().length === 3 && res.modelCalls === 3 && res.modelCalls <= TOPIC_MODEL_CALL_LIMIT, `calls=${genCalls().length}`);
        check('②b 重复计数包含补足轮中的重复（10 + 4）', res.duplicatesFiltered === 14, `dup=${res.duplicatesFiltered}`);
      }

      // ============ 场景③ 重写结果完全重复 → 不丢首批有效选题 ============
      {
        const acc = await mkAccount('__rt_场景3');
        const batch1 = goodCandidates('场景三', 50);
        batch1[5] = { title: '底层逻辑拆解：先算账再谈增长', contentDirection: 'd', coreHook: 'h', recommendedFormat: 'video_on_camera' };
        const historyTitles = goodCandidates('历史已有', 10).map((t) => t.title);
        await seedHistory(acc, historyTitles);
        // 重写结果：全部是历史标题或首批标题（含大小写/标点变体）
        const rewrite = [
          ...historyTitles.slice(0, 5).map((t) => ({ ...t, title: ` ${t}！` })),
          { title: batch1[0].title.toUpperCase(), contentDirection: 'd', coreHook: 'h', recommendedFormat: 'video_on_camera' },
          { title: batch1[1].title.replace(/：/g, ':'), contentDirection: 'd', coreHook: 'h', recommendedFormat: 'video_on_camera' },
        ];
        const { svc, genCalls } = mkService([batch1, rewrite]);
        const res = await svc.generate({ accountId: acc });
        const resultTitles = res.topics.map((t) => t.title);
        check('③ 重写结果全部重复时首批 50 条合格选题一条不丢', res.count === 50 && batch1.filter((_, i) => i !== 5).every((t) => resultTitles.includes(t.title)), JSON.stringify({ count: res.count }));
        check('③ replacedByRewrite 为 0，重写未生效', res.replacedByRewrite === 0);
        check('③ 重写未产生额外补足（数量已满）且总调用 2 次', genCalls().length === 2 && allUnique(res.topics), `calls=${genCalls().length}`);
      }

      // ============ 场景④ 模型重写失败（抛错）→ 保留首批有效 ============
      {
        const acc = await mkAccount('__rt_场景4');
        const batch1 = goodCandidates('场景四', 50);
        batch1[0] = { title: '赋能门店：对账新玩法', contentDirection: 'd', coreHook: 'h', recommendedFormat: 'video_on_camera' };
        const { svc, genCalls } = mkService([batch1, new Error('模拟模型超时')]);
        const res = await svc.generate({ accountId: acc });
        check('④ 重写抛错不丢首批：仍返回 50 条', res.count === 50 && res.topics.length === 50, JSON.stringify({ count: res.count }));
        check('④ 重写失败未覆盖首批合格选题', batch1.slice(1).every((t) => res.topics.some((x) => x.title === t.title)));
        check('④ 重写失败尝试计入调用次数（2 次）', genCalls().length === 2 && res.modelCalls === 2, `calls=${genCalls().length}`);
        check('④ 保留质检提示（不隐瞒仍有问题项）', Array.isArray(res.remainingQualityIssues) && res.remainingQualityIssues.length > 0 && res.warnings.length > 0, JSON.stringify(res.warnings));
      }

      // ============ 场景⑤ 全部标题重复 ============
      {
        // 5a：首次全部重复，补足也全部重复 → 有限次数后明确报错，不凑数、不无限循环
        const acc = await mkAccount('__rt_场景5a');
        const allDup = goodCandidates('重复全', 50);
        await seedHistory(acc, allDup.map((t) => t.title));
        const { svc, genCalls } = mkService([allDup, allDup, allDup, allDup]);
        let err = null;
        let res = null;
        try { res = await svc.generate({ accountId: acc }); } catch (e) { err = e; }
        check('⑤a 全部重复且无法补足时抛出明确中文错误（0 条，含调用次数说明）', !res && err && err.status === 400 && /均与历史\/本批文字重复/.test(err.message) && /模型 \d+ 次/.test(err.message), err ? err.message : 'no error');
        check('⑤a 调用次数受限（首次 + 2 轮补足 = 3 次，且 ≤ 上限）', genCalls().length === 3 && genCalls().length <= TOPIC_MODEL_CALL_LIMIT, `calls=${genCalls().length}`);
        const dbRows = await tx.execute(sql`SELECT count(*)::int AS c FROM topics WHERE account_id = ${acc}`);
        check('⑤a 失败时不写入任何选题', dbRows[0].c === 0, `db=${dbRows[0].c}`);

        // 5b：首次全部重复，补足第 1 轮返回 20 条有效 → 保留部分并明确提示实际数量
        const acc2 = await mkAccount('__rt_场景5b');
        await seedHistory(acc2, allDup.map((t) => t.title));
        const partial = goodCandidates('部分恢复', 20);
        const { svc: svc2, genCalls: calls2 } = mkService([allDup, [...partial, allDup[0]], allDup.slice(0, 30)]);
        const res2 = await svc2.generate({ accountId: acc2 });
        check('⑤b 补足只得到 20 条时保留已有有效内容并如实返回实际数量', res2.count === 20 && res2.requestedCount === 50 && res2.topics.length === 20, JSON.stringify({ count: res2.count, warnings: res2.warnings }));
        check('⑤b 返回中文提示说明实际数量与过滤原因', Array.isArray(res2.warnings) && res2.warnings.length > 0 && res2.warnings[0].includes('目标 50 条，实际生成 20 条'), JSON.stringify(res2.warnings));
        check('⑤b 不保留重复标题（补足中的重复被过滤：50 + 1 + 30 = 81）', allUnique(res2.topics) && res2.duplicatesFiltered === 81, JSON.stringify({ dup: res2.duplicatesFiltered }));
        check('⑤b 调用次数 = 3（首次 + 2 轮补足）≤ 上限', calls2().length === 3 && res2.modelCalls === 3, `calls=${calls2().length}`);
      }

      // ============ 场景⑥ 相同主题不同表达角度 → 全部保留（不做语义去重） ============
      {
        const acc = await mkAccount('__rt_场景6');
        // 同一主题「社区小店用会员储值锁客」，50 种不同表达与切入角度（开头前 4 字互不相同，避免质检雷同）
        const angles = [
          '储值卡', '会员制', '老客复购', '小店锁客', '社区超市', '水果店', '理发店', '烘焙店', '便利店', '餐饮小店',
          '早餐铺', '面馆', '奶茶店', '干洗店', '母婴店', '宠物店', '花店', '汽修店', '药店', '五金店',
          '生鲜店', '熟食店', '饺子馆', '火锅店', '烧烤摊', '零食店', '文具店', '烟酒店', '茶叶店', '农家乐',
          '推拿馆', '足浴店', '瑜伽馆', '健身房', '美甲店', '照相馆', '培训班', '托管班', '画廊', '书店',
          '咖啡馆', '茶馆', '酒馆', '民宿', '洗车行', '租车行', '菜市场摊', '夜市摊', '集市摊', '写字楼食堂',
        ];
        const batch1 = angles.map((a, i) => ({
          title: `${a}做会员储值：不压货不跑路的${i + 2}步锁客法`,
          contentDirection: `围绕会员储值的第${i + 1}种门店切入角度`,
          coreHook: `第${i + 1}个角度钩子`,
          recommendedFormat: 'video_on_camera',
        }));
        const { svc, genCalls } = mkService([batch1]);
        const res = await svc.generate({ accountId: acc });
        check('⑥ 相同主题不同表达角度的 50 条全部保留（不语义去重）', res.count === 50 && res.topics.length === 50 && allUnique(res.topics), JSON.stringify({ count: res.count }));
        check('⑥ 同主题多条均来自首批且未被质检误判', batch1.every((t) => res.topics.some((x) => x.title === t.title)) && genCalls().length === 1 && res.replacedByRewrite === 0, `calls=${genCalls().length}`);
      }

      // ============ 边界：默认数量 50、全批黑话时重写仅返回少量可替换项也不丢数量 ============
      {
        const acc = await mkAccount('__rt_边界');
        const batch1 = goodCandidates('边界', 50);
        batch1[0] = { title: '底层逻辑赋能闭环', contentDirection: 'd', coreHook: '抓手', recommendedFormat: 'video_on_camera' };
        const rewrite = []; // 重写返回空
        const { svc, genCalls } = mkService([batch1, rewrite]);
        const res = await svc.generate({ accountId: acc });
        check('边界 重写返回空数组时保留全部 50 条首批有效选题', res.count === 50 && res.replacedByRewrite === 0, JSON.stringify({ count: res.count }));
        check('边界 总调用 2 次且返回 warnings 提示质检问题仍在', genCalls().length === 2 && res.warnings.some((w) => w.includes('质检提示')), JSON.stringify(res.warnings));
      }

      throw rollback;
    });
  } catch (err) {
    if (err !== rollback) throw err;
  } finally {
    await client.end();
  }

  const checkSql = postgres(process.env.DATABASE_URL, { max: 1 });
  const afterCounts = (await checkSql`
    SELECT
      (SELECT count(*)::int FROM public.topics) topics,
      (SELECT count(*)::int FROM public.topic_adoption_records) adoptions,
      (SELECT count(*)::int FROM public.topic_dislikes) dislikes,
      (SELECT count(*)::int FROM public.accounts) accounts
  `)[0];
  await checkSql.end();
  check('隔离性：真实库业务表数量完全未变化', JSON.stringify(beforeCounts) === JSON.stringify(afterCounts), JSON.stringify({ beforeCounts, afterCounts }));

  console.log(`\n===== 批量选题回归测试结果：${passed} 通过 / ${failures.length} 失败 =====`);
  if (failures.length) process.exitCode = 1;
})().catch((err) => {
  console.error('测试异常:', err);
  process.exitCode = 1;
});
