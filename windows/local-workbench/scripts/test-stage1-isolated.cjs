#!/usr/bin/env node
'use strict';

/**
 * 第一阶段隔离行为测试：真实 PostgreSQL 临时表 + 事务回滚 + Mock AI，
 * 绝不写入真实业务表，绝不调用真实外部 AI/联网接口。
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
const { TopicsService } = require(path.join(root, 'dist/server/modules/topics/topics.service.js'));
const { ScriptsService } = require(path.join(root, 'dist/server/modules/scripts/scripts.service.js'));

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
  'plans',
  'plan_conversation_messages',
  'topics',
  'topic_adoption_records',
  'topic_dislikes',
  'scripts',
  'radar_items',
  'account_memories',
  'account_documents',
  'client_documents',
  'writing_methods',
];
const rollback = new Error('intentional-stage1-rollback');

(async () => {
  const client = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
  const beforeCounts = (await client`
    SELECT
      (SELECT count(*)::int FROM public.plans) plans,
      (SELECT count(*)::int FROM public.topics) topics,
      (SELECT count(*)::int FROM public.topic_dislikes) dislikes,
      (SELECT count(*)::int FROM public.topic_adoption_records) adoptions
  `)[0];

  try {
    await drizzle(client).transaction(async (tx) => {
      for (const t of tables) {
        await tx.execute(sql.raw(`CREATE TEMP TABLE ${t} (LIKE public.${t} INCLUDING ALL) ON COMMIT DROP`));
      }
      // 补建与迁移 020 等价的生效唯一索引
      await tx.execute(sql.raw('CREATE UNIQUE INDEX uniq_tmp_plans_active_account ON plans(account_id) WHERE is_active = true'));
      await tx.execute(sql.raw('SET LOCAL search_path = pg_temp, public'));

      const cliRows = await tx.execute(sql`
        INSERT INTO clients (client_name, industry, business_product, target_audience, core_selling_points, recent_promotion_goals, budget_resources, compliance_taboos, contact_person, remark, current_situation, target_result, client_thoughts)
        VALUES ('__it_客户A', 'SaaS软件', '门店收银系统', '餐饮店主', '一键对账', '私域留资', '5万', '禁止承诺包回本', '李四', '', '', '', '')
        RETURNING id`);
      const clientId = cliRows[0].id;

      const acc1Rows = await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, operation_strategy, publish_rule, differentiation, conversion_guide, appearance_boundary, competition_trend)
        VALUES ('__it_账号1', '餐饮门店运营实战', '餐饮运营', '口播', '中小餐饮店主', '', '每周3条', '实在直接', '', '', '', '引流咨询', '私域好友', '', '禁止提及竞品黑料',
          ${clientId},
          ${JSON.stringify({ pillarMix: '成本避坑60%/工具实操40%', formatMix: '口播主讲', validationFocus: '多讲真实账本拆解', phaseFocus: '先做门店对账系列', goalPeriod: 'SECRET_PERIOD_90', publishRhythmNote: 'SECRET_RHYTHM_WEEKLY', publishFrequency: 'SECRET_FREQ_999', publishTimeSlots: 'SECRET_SLOT_2130' })}::jsonb,
          ${JSON.stringify({ mode: 'interval_days', intervalDays: 2, effectiveDate: '2026-12-01', timeSlots: ['19:00'], platforms: ['douyin'], reminderEnabled: true })}::jsonb,
          '12年连锁门店督导经验', '私域诊断引导', '可露脸但不出现在后厨', '同类账号多为理论派')
        RETURNING id`);
      const acc1 = acc1Rows[0].id;

      const acc2Rows = await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, operation_strategy, publish_rule)
        VALUES ('__it_账号2', '零售店运营', '零售', '口播', '便利店老板', '', '每日1条', '干脆', '', '', '', '', '', '', '', ${clientId}, '{}'::jsonb, '{}'::jsonb)
        RETURNING id`);
      const acc2 = acc2Rows[0].id;

      // ================= 2. 批量选题：提示词 / 去重 / 补足 / 并发锁 / 不喜欢 =================
      let topicCalls = [];
      let nextBatch = [];
      const mockTopicCap = {
        load: (pluginId) => ({
          call: async (action, input) => {
            topicCalls.push({ pluginId, action, input });
            if (pluginId === 'new_media_web_search_assistant_1') return '近期餐饮门店收银对账痛点讨论升温';
            const ret = nextBatch.shift() || [];
            return { topics: ret };
          },
        }),
      };
      const topicsSvc = new TopicsService(
        tx,
        mockTopicCap,
        { resolveText: async () => '' },
        { buildContext: async () => '' },
      );

      // 预设历史采用记录（即使原候选已删除，也必须去重）
      await tx.execute(sql`
        INSERT INTO topic_adoption_records (account_id, client_id, title, normalized_title, status, source)
        VALUES (${acc1}, ${clientId}, '为什么传统企业老板用不好AI？', '为什么传统企业老板用不好ai', 'approved', 'manual_test')`);
      // 另一账号有同样采用记录，不应污染 acc2/acc1
      await tx.execute(sql`
        INSERT INTO topic_adoption_records (account_id, client_id, title, normalized_title, status, source)
        VALUES (${acc2}, ${clientId}, '只有账号2采用过的标题', '只有账号2采用过的标题', 'approved', 'manual_test')`);

      // 不喜欢记录（带明确原因与一条无原因）
      const seedDislike = await tx.execute(sql`
        INSERT INTO topics (account_id, title, content_format, core_hook, suggested_publish_time, status, ai_generated)
        VALUES
          (${acc1}, '普通人如何利用AI实现副业变现？', '口播', '钩子1', now(), 'pending', true),
          (${acc1}, '零基础怎么用收银软件？', '口播', '钩子2', now(), 'pending', true),
          (${acc1}, '普通删除不会进入负面记忆', '口播', '钩子3', now(), 'pending', true),
          (${acc1}, '已采用不可被不喜欢删行', '口播', '钩子4', now(), 'approved', true)
        RETURNING id, title, status`);
      const idWithReason = seedDislike.find((r) => r.title.includes('副业')).id;
      const idNoReason = seedDislike.find((r) => r.title.includes('收银软件')).id;
      const idDelOnly = seedDislike.find((r) => r.title.includes('普通删除')).id;
      const idApproved = seedDislike.find((r) => r.title.includes('已采用')).id;

      await topicsSvc.bulkRemove([idDelOnly]);
      const dislikesAfterDel = await topicsSvc.listDislikes(acc1, true);
      check('T1 普通删除仅移出候选，不产生不喜欢负面记录', dislikesAfterDel.items.length === 0);

      await topicsSvc.bulkDislike({ ids: [idWithReason], reasons: ['营销味太重'], customNote: '避免夸大承诺' });
      await topicsSvc.bulkDislike({ ids: [idNoReason] });
      await topicsSvc.bulkDislike({ ids: [idApproved], reasons: ['选题太普通'] });
      const approvedStillThere = await tx.execute(sql`SELECT id FROM topics WHERE id = ${idApproved}`);
      check('T2 不喜欢仅删 pending 候选，不误删已采用选题', approvedStillThere.length === 1);

      const dList = await topicsSvc.listDislikes(acc1, true);
      const recNoReason = dList.items.find((r) => r.title.includes('收银软件'));
      const recWithReason = dList.items.find((r) => r.title.includes('副业'));
      check('T3 未填原因的不喜欢不编造原因（reasons=[]）', recNoReason && recNoReason.reasons.length === 0 && recNoReason.customNote === '');
      check('T4 填了原因的不喜欢完整保存原因与补充说明', recWithReason && recWithReason.reasons.includes('营销味太重') && recWithReason.customNote === '避免夸大承诺');

      // 触发一次生成（默认 count 应为 50），验证提示词 + 去重 + 补足上限 1 次 + 无方向二次审核 AI 调用
      topicCalls = [];
      nextBatch = [
        [
          { title: '为什么传统企业老板用不好AI', content_format: '口播', core_hook: '去标点重复' }, // 与历史采用仅标点不同 → 排除
          { title: '普通人如何利用AI实现副业变现', content_format: '口播', core_hook: '不喜欢标题重复' }, // 与生效不喜欢重复 → 排除
          { title: '普通删除不会进入负面记忆', content_format: '口播', core_hook: '普通删除允许再生' }, // 允许
          { title: '只有账号2采用过的标题', content_format: '口播', core_hook: '不跨账号污染' }, // 允许
          { title: '传统企业老板为什么用不好AI？', content_format: '口播', core_hook: '同主题不同表达' }, // 允许
          { title: '我花了30天测试AI副业，最后只赚了47块钱。', content_format: '口播', core_hook: '允许同主题新角度' }, // 允许
          { title: '我花了30天测试AI副业，最后只赚了47块钱', content_format: '口播', core_hook: '批内重复' }, // 批内重复 → 排除
        ],
        [
          { title: '那些教你用AI赚钱的人，到底靠什么赚钱？', content_format: '口播', core_hook: '补足1条' },
          { title: '为什么传统企业老板用不好AI？', content_format: '口播', core_hook: '补足时仍排除重复' },
        ],
      ];
      const genRes = await topicsSvc.generate({ accountId: acc1 });
      const genCall = topicCalls.find((c) => c.pluginId === 'new_media_topic_generator_1');
      const allGenCalls = topicCalls.filter((c) => c.pluginId === 'new_media_topic_generator_1');
      const promptText = genCall ? `${genCall.input.account_profile}\n${genCall.input.operation_plan}` : '';
      check('T5 留空补充要求时不注入默认行业/老板视角/物流硬编码', genCall && genCall.input.topic_direction === '' && !promptText.includes('客户实用内容与行业老板视角组合') && !promptText.includes('不能全部是物流操作技巧'));
      check('T6 发布频率与偏好时段不进选题提示词', !promptText.includes('SECRET_FREQ_999') && !promptText.includes('SECRET_SLOT_2130') && !promptText.includes('发布频率') && !promptText.includes('偏好发布时间'));
      check('T7 账号档案新字段、阶段性重点、双层合规与主力栏目注入选题提示词，且不含生效立项方案/目标周期/发布节奏说明', promptText.includes('餐饮门店运营实战') && promptText.includes('12年连锁门店督导经验') && promptText.includes('私域诊断引导') && promptText.includes('可露脸但不出现在后厨') && promptText.includes('同类账号多为理论派') && promptText.includes('先做门店对账系列') && promptText.includes('禁止承诺包回本') && promptText.includes('禁止提及竞品黑料') && promptText.includes('成本避坑60%/工具实操40%') && !promptText.includes('生效立项方案') && !promptText.includes('SECRET_PERIOD_90') && !promptText.includes('SECRET_RHYTHM_WEEKLY'), `hasPositioning=${promptText.includes('餐饮门店运营实战')} hasDiff=${promptText.includes('12年连锁门店督导经验')}`);
      check('T8 默认数量为 50', genCall && genCall.input.topic_count === '50');
      check('T9 不喜欢样本注入且明确禁止推断/封锁主题', promptText.includes('未填写原因（禁止编造原因') && promptText.includes('不得扩大为禁止某行业'));
      check('T10 无方向二次审核 AI 调用，且补足受模型调用次数上限约束（首次 1 + 补足 2 = 3 次，≤ 4）', allGenCalls.length === 3 && allGenCalls.length <= 4, `calls=${allGenCalls.length}`);
      const titles = genRes.topics.map((t) => t.title);
      check('T11 精确排除历史采用/生效不喜欢/批内重复，允许同主题不同表达/普通删除/跨账号标题', !titles.includes('为什么传统企业老板用不好AI') && !titles.includes('普通人如何利用AI实现副业变现') && titles.includes('普通删除不会进入负面记忆') && titles.includes('只有账号2采用过的标题') && titles.includes('传统企业老板为什么用不好AI？') && titles.includes('我花了30天测试AI副业，最后只赚了47块钱。') && titles.includes('那些教你用AI赚钱的人，到底靠什么赚钱？') && !titles.includes('我花了30天测试AI副业，最后只赚了47块钱'), JSON.stringify(titles));
      check('T12 无法补足 50 条时如实返回实际数量（不凑数）：5 条有效、重复过滤 4 条、带中文提示', genRes.count === 5 && genRes.requestedCount === 50 && genRes.duplicatesFiltered === 4 && Array.isArray(genRes.warnings) && genRes.warnings.length > 0, JSON.stringify({ c: genRes.count, req: genRes.requestedCount, dup: genRes.duplicatesFiltered, w: genRes.warnings }));

      // 撤销不喜欢：恢复候选、退出去重集合、不改定位/方案
      await topicsSvc.updateDislike(recWithReason.id, { active: false });
      const keysAfterRevoke = await topicsSvc.collectHistoryTitleKeys(acc1);
      // 注意：因为恢复了 pending 候选，话题表里仍有该标题；若删去候选后再查去重集合则不应存在
      await tx.execute(sql`DELETE FROM topics WHERE account_id = ${acc1} AND title = '普通人如何利用AI实现副业变现？'`);
      const keysAfterRevokeAndDel = await topicsSvc.collectHistoryTitleKeys(acc1);
      check('T13 撤销不喜欢后负面排除失效', !keysAfterRevokeAndDel.has('普通人如何利用ai实现副业变现'));
      const acc1After = (await tx.execute(sql`SELECT account_positioning, target_audience FROM accounts WHERE id = ${acc1}`))[0];
      const acc1Diff = (await tx.execute(sql`SELECT differentiation FROM accounts WHERE id = ${acc1}`))[0];
      check('T14 不喜欢与撤销不自动修改账号定位/受众/档案', acc1After.account_positioning === '餐饮门店运营实战' && acc1After.target_audience === '中小餐饮店主' && acc1Diff.differentiation === '12年连锁门店督导经验');
      // 并发锁测试
      topicsSvc.generatingAccounts.add(acc1);
      let concErr = 0;
      try { await topicsSvc.generate({ accountId: acc1 }); } catch (e) { concErr = e.status || 0; }
      topicsSvc.generatingAccounts.delete(acc1);
      check('T15 同账号并发生成请求被拒绝（409）', concErr === 409, `status=${concErr}`);

      // ================= 3. 脚本提示词验证 =================
      const scriptsSvc = new ScriptsService(tx, mockTopicCap, { resolveText: async () => '' }, { contextForAccount: async () => '' }, { phrasesForPrompt: async () => '' }, { buildContext: async () => '' });
      const testAccount = { accountName: '__it_账号1', platform: 'douyin', accountPositioning: '餐饮运营', targetAudience: '店主', personaStyle: '实在', contentCategory: '餐饮', recentPromotionGoals: '留资', complianceTaboos: '禁止提及竞品黑料；禁止承诺包回本', differentiation: '12年连锁门店督导经验', conversionGuide: '私域诊断引导', appearanceBoundary: '可露脸但不出现在后厨', competitionTrend: '同类账号多为理论派', operationStrategy: { pillarMix: '成本避坑60%', formatMix: '口播主讲', phaseFocus: '先做门店对账系列', validationFocus: '多讲真实账本拆解', goalPeriod: 'SECRET_PERIOD_90', publishRhythmNote: 'SECRET_RHYTHM_WEEKLY', publishFrequency: 'SECRET_FREQ_999', publishTimeSlots: 'SECRET_SLOT_2130' } };
      const testClient = { clientName: '__it_客户A', industry: 'SaaS', businessProduct: '收银系统', coreSellingPoints: '一键对账', complianceTaboos: '禁止承诺包回本' };
      const scriptPrompt = scriptsSvc.buildScriptPrompt(
        '餐饮老板怎么对账',
        '先算账',
        'video_on_camera',
        testAccount,
        testClient,
        '',
        undefined,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      );
      check('S1 脚本提示词注入阶段性重点与 validationFocus，且不注入发布频率/时段/目标周期/发布节奏说明', scriptPrompt.includes('多讲真实账本拆解') && scriptPrompt.includes('先做门店对账系列') && !scriptPrompt.includes('SECRET_FREQ_999') && !scriptPrompt.includes('SECRET_SLOT_2130') && !scriptPrompt.includes('SECRET_PERIOD_90') && !scriptPrompt.includes('SECRET_RHYTHM_WEEKLY'), scriptPrompt.slice(0, 400));
      check('S2 脚本提示词注入账号档案新字段与双层合规，且不再含生效立项方案', scriptPrompt.includes('12年连锁门店督导经验') && scriptPrompt.includes('私域诊断引导') && scriptPrompt.includes('可露脸但不出现在后厨') && scriptPrompt.includes('同类账号多为理论派') && scriptPrompt.includes('禁止承诺包回本') && scriptPrompt.includes('禁止提及竞品黑料') && !scriptPrompt.includes('生效立项方案'));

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
      (SELECT count(*)::int FROM public.plans) plans,
      (SELECT count(*)::int FROM public.topics) topics,
      (SELECT count(*)::int FROM public.topic_dislikes) dislikes,
      (SELECT count(*)::int FROM public.topic_adoption_records) adoptions
  `)[0];
  await checkSql.end();
  check('隔离性：真实库业务表数量完全未变化', JSON.stringify(beforeCounts) === JSON.stringify(afterCounts), JSON.stringify({ beforeCounts, afterCounts }));

  console.log(`\n===== 第一阶段隔离行为测试结果：${passed} 通过 / ${failures.length} 失败 =====`);
  if (failures.length) process.exitCode = 1;
})().catch((err) => {
  console.error('测试异常:', err);
  process.exitCode = 1;
});
