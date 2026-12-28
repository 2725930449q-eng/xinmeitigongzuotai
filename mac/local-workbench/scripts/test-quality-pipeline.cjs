#!/usr/bin/env node
'use strict';

/**
 * 质量链路集成测试（真实数据库 + Mock AI 能力，不发起任何外部 AI 请求）。
 *
 * 覆盖：
 *  1. 四层账号记忆 buildContext：事实底座 / 近30天台账 / 复盘 / 可编辑记忆卡（含字数上限与过滤）
 *  2. 脚本生成：上下文注入（账号记忆/方法论/句式库/优质样本/低播反例）+ 钩子去盲选择优
 *  3. 质检定向修补：采纳更优修补稿 / 拒绝更差修补稿 / 无需修补
 *  4. aiEdit：带人物设定+规则+记忆（仅事实/偏好/禁忌）+合规；重算摘要与质检，不覆盖 aiDraftContent
 *  5. 审核通过：刷新摘要/质检；实质差异触发异步 diff 学习写入 pending 记忆；去重/分类/长度过滤；不重复触发
 *  6. 选题生成：注入账号记忆；批量质检命中后定向补强一次；补强失败保留原结果
 *  7. syncPerformance：interactionRate 写入；12 小时刷新窗口；超 30 天不扫
 *
 * 所有测试数据都带 __it_ 前缀并在 finally 中清理（真实业务数据不动）。
 * 运行前需先启动本地数据库与服务构建产物（dist）。
 */

const path = require('node:path');
const fs = require('node:fs');
const postgres = require('postgres');
const { drizzle } = require('drizzle-orm/postgres-js');

// 读取 .env.local 的 DATABASE_URL（若外部未注入）
if (!process.env.DATABASE_URL) {
  const envPath = path.join(__dirname, '..', '.env.local');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
    }
  }
}
if (!process.env.DATABASE_URL) {
  console.error('缺少 DATABASE_URL，无法运行集成测试');
  process.exit(1);
}

const { AccountMemoryService } = require('../dist/server/modules/account-memory/account-memory.service');
const { ScriptsService, isSubstantiveRevision } = require('../dist/server/modules/scripts/scripts.service');
const { TopicsService } = require('../dist/server/modules/topics/topics.service');

const failures = [];
let passCount = 0;
function check(name, cond, extra = '') {
  if (cond) {
    passCount += 1;
    console.log(`PASS - ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL - ${name}${extra ? ` :: ${extra}` : ''}`);
  }
}

function makeScriptDoc(title, body) {
  return [
    '【标题】',
    title,
    '',
    '【正文】',
    body,
    '',
    '【标签】',
    '#物流 #专线运输',
    '',
    '【剪映指令】',
    '素材处理：删掉语气词、停顿',
    '字幕：字号加大，关键词描边',
    '重点强调：数字处加花字',
    '声音：轻音乐，不盖人声',
    '节奏画幅：竖屏，节奏偏快',
  ].join('\n');
}

const daysAgoIso = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

function createMockCapability(handlers) {
  const calls = [];
  return {
    calls,
    load(pluginId) {
      return {
        async call(action, input) {
          calls.push({ pluginId, action, input, stream: false });
          const key = `${pluginId}:${action}`;
          const handler = handlers[key] || handlers[pluginId];
          if (!handler) throw new Error(`mock 未配置 ${key}`);
          return handler(input, action);
        },
        async *callStream(action, input) {
          calls.push({ pluginId, action, input, stream: true });
          const key = `${pluginId}:${action}`;
          const handler = handlers[key] || handlers[pluginId];
          if (!handler) throw new Error(`mock 未配置流式 ${key}`);
          const result = await handler(input, action);
          if (typeof result === 'string') {
            const mid = Math.floor(result.length / 2);
            yield { content: result.slice(0, mid) };
            yield { content: result.slice(mid) };
          } else if (Array.isArray(result)) {
            for (const chunk of result) yield { content: chunk };
          } else {
            yield { content: String(result ?? '') };
          }
        },
      };
    },
  };
}

const mockPersonas = {
  contextForAccount: async () => '老周，物流车队老板，说话直接，先算账后讲道理。',
};
const mockWritingMethods = {
  resolveText: async () => '方法论：先给具体数字，再讲判断，最后给一个可执行动作。',
};
const mockViral = {
  phrasesForPrompt: async () => '- 句式：不是价格低就能接单，得看回程货配得快不快。',
};

async function waitFor(fn, timeoutMs = 6000, intervalMs = 100) {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeoutMs) return value;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

(async () => {
  const sql = postgres(process.env.DATABASE_URL, { max: 4, idle_timeout: 10, connect_timeout: 10 });
  const db = drizzle(sql);

  const accountIds = [];
  const clientIds = [];
  const baseline = (await sql`
    select
      (select count(*)::int from clients) clients,
      (select count(*)::int from accounts) accounts,
      (select count(*)::int from plans) plans,
      (select count(*)::int from topics) topics,
      (select count(*)::int from scripts) scripts,
      (select count(*)::int from reviews) reviews,
      (select count(*)::int from account_posts) account_posts,
      (select count(*)::int from account_documents) acc_docs,
      (select count(*)::int from client_documents) cli_docs,
      (select count(*)::int from account_memories) memories
  `)[0];
  console.log('基线数据量:', baseline);

  try {
    // ========================================================
    // 准备测试夹具
    // ========================================================
    const insertClient = async (name) => {
      const rows = await sql`
        insert into clients (client_name, industry, business_product, target_audience, core_selling_points, recent_promotion_goals, budget_resources, compliance_taboos, contact_person, remark, current_situation, target_result, client_thoughts)
        values (${name}, '物流', '石家庄到义乌专线', '货主与车队老板', '当日发车、回程配货', '稳定货源', '10万', '化疗、根治', '张三', '', '', '', '')
        returning id`;
      clientIds.push(rows[0].id);
      return rows[0].id;
    };
    const insertAccount = async ({ name, clientId = null, complianceTaboos = '化疗、根治', operationStrategy = null }) => {
      const rows = await sql`
        insert into accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, operation_strategy)
        values (${name}, '物流专线成本', '物流', '口播', '货主与司机', '', '每周3条', '直接算账', '', '', '', '', '', '', ${complianceTaboos}, ${clientId}, ${JSON.stringify(operationStrategy ?? {})}::jsonb)
        returning id`;
      accountIds.push(rows[0].id);
      return rows[0].id;
    };
    const insertMemory = async (accountId, category, content, opts = {}) => {
      const { status = 'active', pinned = false, source = 'manual' } = opts;
      const rows = await sql`
        insert into account_memories (account_id, category, content, source, status, pinned)
        values (${accountId}, ${category}, ${content}, ${source}, ${status}, ${pinned})
        returning id`;
      return rows[0].id;
    };
    const insertTopic = async (accountId, title, contentFormat = 'video_on_camera', status = 'pending', coreHook = '测试看点') => {
      const rows = await sql`
        insert into topics (account_id, title, content_format, core_hook, status)
        values (${accountId}, ${title}, ${contentFormat}, ${coreHook}, ${status})
        returning id`;
      return rows[0].id;
    };
    const insertScript = async (accountId, { title, content, status = 'approved', hook = null, summary = null, performance = null, publishedOffsetDays = null, createdDaysAgo = null }) => {
      const rows = await sql`
        insert into scripts (account_id, title, content, status, hook, summary, performance, ai_generated)
        values (${accountId}, ${title}, ${content}, ${status}, ${hook}, ${summary}, ${JSON.stringify(performance ?? {})}::jsonb, true)
        returning id`;
      if (publishedOffsetDays !== null) {
        await sql`update scripts set _created_at = now() - (${publishedOffsetDays}::text)::interval where id = ${rows[0].id}`;
      }
      return rows[0].id;
    };

    const clientA = await insertClient('__it_客户A__');
    const accountA = await insertAccount({
      name: '__it_账号A__',
      clientId: clientA,
      operationStrategy: {
        publishFrequency: '每周3条',
        publishTimeSlots: '晚19:00-21:00',
        pillarMix: '成本拆解50%/回程配货30%/避坑20%',
        formatMix: '口播70%/图文30%',
        validationFocus: '验证回程配货钩子留存',
      },
    });
    const accountB = await insertAccount({ name: '__it_账号B__' });

    // 客户文档：knowledge 文档 + 更新的非 knowledge 文档 + 失败文档
    const longFact = '【客户事实】示例企业物流，主营石家庄—义乌专线，月发货量 800 吨，回程配货 48 小时内完成。' + '数据补充。'.repeat(120);
    await sql`
      insert into client_documents (client_id, file_name, file_type, parsed_text, parse_status)
      values (${clientA}, '客户事实整理.md', 'knowledge', ${longFact}, 'success')`;
    await sql`
      insert into client_documents (client_id, file_name, file_type, parsed_text, parse_status)
      values (${clientA}, '普通上传.txt', 'txt', '普通上传文档内容不应优先于整理文档', 'success')`;
    await sql`
      insert into client_documents (client_id, file_name, file_type, parsed_text, parse_status)
      values (${clientA}, '失败解析.pdf', 'knowledge', '失败文档不应出现', 'failed')`;

    // 账号 B 的账号文档（无客户文档时回落）
    await sql`
      insert into account_documents (account_id, file_name, file_type, parsed_text, parse_status)
      values (${accountB}, '账号B整理.md', 'knowledge', ${'账号B事实：只做本地生活配送。' + '补充。'.repeat(500)}, 'success')`;

    // 记忆卡：active（pinned/preference/diff_learning）、pending、disabled
    await insertMemory(accountA, 'strategy', '账号定位：只讲物流成本，不卖惨', { pinned: true });
    await insertMemory(accountA, 'preference', '开头先报数字');
    await insertMemory(accountA, 'taboo', '待确认禁忌：不应进入上下文', { status: 'pending' });
    await insertMemory(accountA, 'diff_learning', '已停用经验：不应进入上下文', { status: 'disabled' });
    await insertMemory(accountA, 'diff_learning', '人工沉淀：结尾给判断，不喊口号');

    // 选题（近 30 天）
    await insertTopic(accountA, '已通过选题一条', 'video_on_camera', 'approved');
    await insertTopic(accountA, '已写脚本选题一条', 'video_on_camera', 'scripted');
    await insertTopic(accountA, '已淘汰选题标题', 'video_on_camera', 'archived');
    await insertTopic(accountA, '待定选题标题', 'video_on_camera', 'pending');

    // 复盘
    await sql`
      insert into reviews (account_id, period, summary, insights, suggestions)
      values
        (${accountA}, '2026年11月下', '回程配货类播放更高', array['算账类选题完播好'], array['多做回程成本拆解']),
        (${accountA}, '2026年11月下（二）', '标题带具体金额点击高', array['数字标题有效'], array['少用泛标题'])`;

    // 近 30 天已同步脚本样本（6 条有效播放 + 1 条零播放高分 + 1 条低播）
    const sampleSpecs = [
      { title: '高播样本一：回程配货', plays: 9000, score: 12000, hook: '老司机都在悄悄换路线', days: 3 },
      { title: '高播样本二：过路费怎么算', plays: 8000, score: 10000, hook: '过路费怎么会差这么多', days: 3 },
      { title: '零播放高分成片', plays: 0, score: 99999, hook: '零播放测试钩子', days: 3 },
      { title: '普通作品三：装卸费', plays: 5000, score: 6000, hook: '装卸费到底该谁出', days: 4 },
      { title: '普通作品四：淡季发车', plays: 4500, score: 5000, hook: '淡季为什么还要发车', days: 4 },
      { title: '普通作品五：车型选择', plays: 4000, score: 4000, hook: '十三米五还是九米六', days: 5 },
      { title: '低播反例作品：标题党', plays: 100, score: 400, hook: '低播测试钩子', days: 4 },
    ];
    for (const spec of sampleSpecs) {
      await insertScript(accountA, {
        title: spec.title,
        content: makeScriptDoc(spec.title, '这是历史样本正文，用来占位演示。'),
        status: 'approved',
        hook: spec.hook,
        summary: `${spec.title}的摘要`,
        performance: {
          plays: spec.plays,
          likes: spec.plays > 0 ? Math.round(spec.plays / 50) : 0,
          comments: 5,
          shares: 2,
          collects: 8,
          score: spec.score,
          publishedAt: daysAgoIso(spec.days),
          syncedAt: new Date().toISOString(),
        },
      });
    }
    // 不应出现在台账里的脚本：进行中 / 失败 / 45 天前
    await insertScript(accountA, { title: '进行中脚本不应出现', content: '占位', status: 'in_progress' });
    await insertScript(accountA, { title: '失败脚本不应出现', content: '占位', status: 'failed' });
    const oldScriptId = await insertScript(accountA, { title: '45天前旧脚本不应出现', content: '占位', status: 'approved' });
    await sql`update scripts set _created_at = now() - interval '45 days' where id = ${oldScriptId}`;

    // 不再创建旧内容规划/规划文档夹具：选题生成直接以 accountId + 5 参数策略卡 + 双层合规红线运行

    // ========================================================
    // 1. 四层账号记忆 buildContext
    // ========================================================
    console.log('\n===== 1. buildContext 四层上下文 =====');
    const extractorCalls = { count: 0 };
    let extractorHandler = async () => ({ memories: [] });
    const memoryCapability = createMockCapability({
      account_memory_extractor_1: async () => {
        extractorCalls.count += 1;
        return extractorHandler();
      },
    });
    const memoryService = new AccountMemoryService(db, memoryCapability);

    const ctxA = await memoryService.buildContext(accountA, { mode: 'script', excludeScriptId: oldScriptId });
    check('上下文包含事实底座（优先 knowledge 文档）', ctxA.includes('【事实底座') && ctxA.includes('示例企业物流'));
    check('上下文不采信更新但非 knowledge 的普通文档', !ctxA.includes('普通上传文档内容不应优先于整理文档'));
    check('上下文不采信 failed 文档', !ctxA.includes('失败文档不应出现'));
    check('上下文包含近30天选题统计（已通过/已写 2 条）', ctxA.includes('已通过/已写脚本 2 条'));
    check('上下文包含已淘汰选题（避免重复角度）', ctxA.includes('已淘汰/未采纳选题') && ctxA.includes('已淘汰选题标题'));
    check('上下文包含近30天脚本摘要行格式', /\- \[\d{2}-\d{2}\] .+｜钩子：.+｜摘要：/.test(ctxA));
    check('上下文不包含进行中/失败脚本', !ctxA.includes('进行中脚本不应出现') && !ctxA.includes('失败脚本不应出现'));
    check('上下文不包含 45 天前旧脚本', !ctxA.includes('45天前旧脚本不应出现'));
    check('上下文包含复盘沉淀', ctxA.includes('【最近复盘沉淀】') && ctxA.includes('2026年11月下') && ctxA.includes('算账类选题完播好') && ctxA.includes('多做回程成本拆解'));
    check('上下文包含 active 记忆卡（置顶标星 + 分组）', ctxA.includes('【可编辑账号记忆卡') && ctxA.includes('★ 账号定位：只讲物流成本，不卖惨') && ctxA.includes('## 表达偏好') && ctxA.includes('开头先报数字') && ctxA.includes('人工沉淀：结尾给判断，不喊口号'));
    check('上下文不包含 pending / disabled 记忆', !ctxA.includes('待确认禁忌：不应进入上下文') && !ctxA.includes('已停用经验：不应进入上下文'));
    check('上下文总长 ≤2600 字', ctxA.length <= 2600, `实际 ${ctxA.length}`);

    const ctxExclude = await memoryService.buildContext(accountA, { mode: 'script', excludeScriptId: sampleSpecs[0] ? undefined : undefined });
    check('buildContext 默认不传排除也正常返回', ctxExclude.length > 0);

    const ctxCards = await memoryService.buildContext(accountA, {
      mode: 'script',
      includeLedger: false,
      includeReviews: false,
      includeFacts: false,
      cardCategories: ['fact', 'preference', 'taboo'],
    });
    check('cardCategories 过滤生效（仅事实/偏好/禁忌）', ctxCards.includes('开头先报数字') && !ctxCards.includes('账号定位：只讲物流成本') && !ctxCards.includes('人工沉淀：结尾给判断') && !ctxCards.includes('【最近复盘沉淀】') && !ctxCards.includes('【近30天'));

    const ctxB = await memoryService.buildContext(accountB, { mode: 'topic' });
    check('无客户文档时回落账号文档（且总长受限）', ctxB.includes('【事实底座') && ctxB.includes('账号B事实：只做本地生活配送') && ctxB.length <= 2600, `len=${ctxB.length}`);

    const ctxNone = await memoryService.buildContext('00000000-0000-4000-8000-000000000000', { mode: 'topic' });
    check('不存在的账号返回空串且不抛错', ctxNone === '');

    // ========================================================
    // 2 + 3. 脚本生成：上下文注入 / 钩子择优 / 三种质检分支
    // ========================================================
    console.log('\n===== 2/3. 脚本生成 + 质检修补 =====');
    const badBody =
      '在这个时代，物流企业想要实现降本增效，首先需要赋能团队，打造闭环的方法论。\n' +
      '核心是：只有把底层逻辑讲清楚，才能抓住风口与红利——未来可期。\n' +
      '因此，我们要搭建矩阵，形成组合拳，打破认知边界，实现品牌破圈。\n' +
      '众所周知，高效的运营体系至关重要，不可或缺，它标志着企业管理水平的全面提升。\n' +
      '总而言之，只要坚持长期主义，持续复利，就一定能够获得长远的发展。';
    const badContent = makeScriptDoc('测试脚本标题：运费差在哪', badBody);
    const goodBody =
      '石家庄到义乌，一车货报价差三块，差在哪？\n' +
      '先看回程。\n' +
      '空车回来也是烧油，司机宁愿便宜接一单，也不愿空跑六百公里。\n' +
      '你算账的时候只盯单价，就会漏掉回程成本这一块。\n' +
      '我上周跟了四趟车，同样十三米五，报价从八千二到九千一，差别就在配货速度。\n' +
      '所以别急着压价。\n' +
      '先问清楚几天能配到回程货，再决定这单接不接。';
    const goodContent = makeScriptDoc('石家庄到义乌，运费差在三块钱', goodBody);

    const topicGen1 = await insertTopic(accountA, '测试选题：运费怎么算', 'video_on_camera', 'pending', '运费差在哪');

    const hooksReply = {
      hooks: [
        { type: 'conflict', text: '在这个时代，物流人都该知道', why: '命中禁用词' },
        { type: 'experience', text: '老司机都在悄悄换路线！', why: '与近期钩子雷同' },
        { type: 'question', text: '为什么别人运费比你低？', why: '普通候选' },
        { type: 'account', text: '差 3 块钱，你这单到底赚不赚？', why: '有数字有话感' },
        { type: 'contrast', text: '报价单里藏着三个收费口子', why: '普通候选' },
      ],
    };

    const scriptStreams1 = [badContent, goodContent];
    const scriptCap1 = createMockCapability({
      'script_hook_generator_1:textToJson': async () => hooksReply,
      'new_media_web_search_assistant_1:searchSummary': async () => '（mock 搜索：物流行业近期动态）',
      'new_media_operation_assistant_1:textGenerate': async () => {
        const next = scriptStreams1.shift();
        if (next === undefined) throw new Error('mock 生成调用次数超出预期');
        return next;
      },
    });
    const scriptsSvc1 = new ScriptsService(db, scriptCap1, mockPersonas, mockWritingMethods, mockViral, memoryService);
    const gen1 = await scriptsSvc1.generate({ topicId: topicGen1 });
    const script1Id = gen1.script.id;
    const script1Row = await waitFor(async () => {
      const rows = await sql`select * from scripts where id = ${script1Id}`;
      return rows[0] && rows[0].status !== 'in_progress' ? rows[0] : null;
    }, 8000);
    check('生成任务在后台完成（非 in_progress）', Boolean(script1Row) && script1Row.status === 'pending', script1Row ? script1Row.status : 'timeout');

    const hookCall = scriptCap1.calls.find((c) => c.pluginId === 'script_hook_generator_1');
    const hookPrompt = hookCall ? String(hookCall.input.user_prompt) : '';
    check('钩子提示词注入账号记忆（含禁忌/近期已写）', hookPrompt.includes('账号记忆') && hookPrompt.includes('只讲物流成本') && hookPrompt.includes('待确认禁忌') === false && hookPrompt.includes('开头先报数字'));
    check('钩子提示词注入合规禁忌与近期已用钩子', hookPrompt.includes('合规与品牌禁忌红线（客户级+账号级合并）：化疗、根治') && hookPrompt.includes('老司机都在悄悄换路线'));
    check('钩子择优：跳过禁用词候选与近期雷同候选', script1Row && script1Row.hook === '差 3 块钱，你这单到底赚不赚？', script1Row ? script1Row.hook : 'null');

    const streamCalls1 = scriptCap1.calls.filter((c) => c.pluginId === 'new_media_operation_assistant_1' && c.action === 'textGenerate');
    const genPrompt = streamCalls1[0] ? String(streamCalls1[0].input.user_prompt) : '';
    check('正文提示词注入上下文优先级', genPrompt.includes('上下文优先级') && genPrompt.includes('合规禁忌 & 人物设定 & 客户事实 > 账号记忆卡'));
    check('正文提示词注入账号记忆四层', genPrompt.includes('## 账号记忆') && genPrompt.includes('【事实底座') && genPrompt.includes('示例企业物流') && genPrompt.includes('【最近复盘沉淀】'));
    check('正文提示词注入方法论 / 句式库 / 优质样本', genPrompt.includes('## 写作方法论') && genPrompt.includes('方法论：先给具体数字') && genPrompt.includes('## 爆款句式库') && genPrompt.includes('不是价格低就能接单'));
    check('正文提示词注入低播反例', genPrompt.includes('## 低播反例') && genPrompt.includes('低播反例作品：标题党'));
    const sampleSection = genPrompt.slice(genPrompt.indexOf('## 同账号历史表现最好的脚本'), genPrompt.indexOf('## 爆款句式库'));
    check('优质样本排除 0 播放作品，保留高分正例', sampleSection.includes('高播样本一：回程配货') && !sampleSection.includes('零播放高分成片'), sampleSection.slice(0, 160));
    check('正文提示词注入新写作规则（含前 3 秒与完整词表）', genPrompt.includes('前 3 秒钩子直入') && genPrompt.includes('每 5-8 秒推进') && genPrompt.includes('风口、红利、矩阵、打法、方法论') && genPrompt.includes('禁止揭晓式破折号') && genPrompt.includes('严禁编造'));
    check('正文提示词含人物设定与合规禁忌', genPrompt.includes('老周，物流车队老板') && genPrompt.includes('合规与品牌禁忌红线（客户级+账号级合并）：化疗、根治'));

    check('定向修补仅执行 1 轮（共 2 次正文调用）', streamCalls1.length === 2, `实际 ${streamCalls1.length}`);
    const repairPrompt = streamCalls1[1] ? String(streamCalls1[1].input.user_prompt) : '';
    check('修补提示词包含具体得分/命中项/保真红线', repairPrompt.includes('质检结果（综合 AI 味分') && repairPrompt.includes('命中禁用词/句式：') && repairPrompt.includes('保真红线') && repairPrompt.includes('严禁新增原文没有的数据、案例或因果'));

    const q1 = script1Row ? script1Row.quality_report : {};
    check('修补稿更优被采纳：content=修补稿', script1Row && script1Row.content === goodContent);
    check('quality_report 记录修补采纳与前后分', q1.repairAdopted === true && q1.repaired === true && q1.repairRounds === 1 && q1.adoptedVersion === 'repaired' && q1.beforeComposite > q1.afterComposite && q1.afterComposite === q1.composite && q1.stage === 'generation' && q1.maxRepairRounds === 1, JSON.stringify(q1).slice(0, 220));
    check('quality_report 记录最终稿五维与合规数组', Array.isArray(q1.complianceHits) && Array.isArray(q1.bannedHits) && q1.bannedHits.length === 0 && typeof q1.scores.burstiness === 'number' && typeof q1.scores.perplexity === 'number' && typeof q1.scores.vocab === 'number' && typeof q1.scores.punct === 'number' && typeof q1.scores.logic === 'number');
    check('ai_draft_content = 定稿初稿快照（采纳后的稿）', script1Row && script1Row.ai_draft_content === goodContent);
    check('summary 已写入且 ≤120 字', script1Row && typeof script1Row.summary === 'string' && script1Row.summary.length > 0 && script1Row.summary.length <= 120 && script1Row.summary.includes('石家庄到义乌'), script1Row ? String(script1Row.summary).slice(0, 60) : '');

    // 场景 2：修补稿更差 → 不采纳，保留原稿
    const gen2Content = makeScriptDoc(
      '测试拒绝修补',
      '这单货能帮你省钱，我们会赋能你的车队，让你少走弯路。\n报价看着低，其实后面还有装卸费。\n今天把账算清楚，明天签合同不吃亏。\n有问题评论区说。',
    );
    const topicGen2 = await insertTopic(accountA, '测试选题：拒绝修补', 'video_on_camera', 'pending', '报价低不低');
    const streams2 = [gen2Content, badContent];
    const cap2 = createMockCapability({
      'script_hook_generator_1:textToJson': async () => ({ hooks: [{ type: 'question', text: '为什么报价这么低？', why: '候选' }] }),
      'new_media_web_search_assistant_1:searchSummary': async () => '（mock 搜索）',
      'new_media_operation_assistant_1:textGenerate': async () => {
        const next = streams2.shift();
        if (next === undefined) throw new Error('mock 调用次数超出预期');
        return next;
      },
    });
    const scriptsSvc2 = new ScriptsService(db, cap2, mockPersonas, mockWritingMethods, mockViral, memoryService);
    const gen2 = await scriptsSvc2.generate({ topicId: topicGen2 });
    const script2Row = await waitFor(async () => {
      const rows = await sql`select * from scripts where id = ${gen2.script.id}`;
      return rows[0] && rows[0].status !== 'in_progress' ? rows[0] : null;
    }, 8000);
    const q2 = script2Row ? script2Row.quality_report : {};
    check('更差修补稿被拒绝：保留原稿', script2Row && script2Row.content === gen2Content);
    check('quality_report 记录未采纳（original）', q2.repairAdopted === false && q2.repaired === true && q2.repairRounds === 1 && q2.adoptedVersion === 'original' && q2.afterComposite >= q2.beforeComposite, JSON.stringify(q2).slice(0, 200));

    // 场景 3：无需修补（干净稿）→ 只调用一次生成
    const cleanContent = makeScriptDoc(
      '测试免修补',
      '石家庄到义乌，十三米五的车，今天报价八千八。\n油钱大概两千四，过路费一千一。\n剩下的就是司机自己的时间成本。\n你要是只看总价，很容易觉得贵。\n拆开算，每公里不到六块，还包装卸。\n这样一算，值不值心里就有数了。',
    );
    const topicGen3 = await insertTopic(accountA, '测试选题：免修补', 'video_on_camera', 'pending', '总价贵不贵');
    const streams3 = [cleanContent];
    const cap3 = createMockCapability({
      'script_hook_generator_1:textToJson': async () => ({ hooks: [{ type: 'question', text: '这价到底贵不贵？', why: '候选' }] }),
      'new_media_web_search_assistant_1:searchSummary': async () => '（mock 搜索）',
      'new_media_operation_assistant_1:textGenerate': async () => {
        const next = streams3.shift();
        if (next === undefined) throw new Error('不应触发修补调用');
        return next;
      },
    });
    const scriptsSvc3 = new ScriptsService(db, cap3, mockPersonas, mockWritingMethods, mockViral, memoryService);
    const gen3 = await scriptsSvc3.generate({ topicId: topicGen3 });
    const script3Row = await waitFor(async () => {
      const rows = await sql`select * from scripts where id = ${gen3.script.id}`;
      return rows[0] && rows[0].status !== 'in_progress' ? rows[0] : null;
    }, 8000);
    const q3 = script3Row ? script3Row.quality_report : {};
    const streamCalls3 = cap3.calls.filter((c) => c.pluginId === 'new_media_operation_assistant_1' && c.action === 'textGenerate');
    check('干净稿无需修补（仅 1 次正文调用）', streamCalls3.length === 1 && script3Row && script3Row.content === cleanContent, `calls=${streamCalls3.length}`);
    check('quality_report 标记未修补', q3.repaired === false && q3.repairAdopted === false && q3.repairRounds === 0 && q3.needsRepair === false, JSON.stringify(q3).slice(0, 200));
    const script3Id = gen3.script.id;

    // ========================================================
    // 4. aiEdit
    // ========================================================
    console.log('\n===== 4. aiEdit =====');
    const editedBody =
      '石家庄到义乌，十三米五的车，今天报价八千八。\n油钱两千四，过路费一千一，剩下的就是司机的时间成本。\n毫无疑问，拆开算每公里不到六块，还包装卸。\n这样一算，值不值心里就有数了。';
    const editedContent = makeScriptDoc('测试免修补（改稿后）', editedBody);
    const capEdit = createMockCapability({
      'new_media_operation_assistant_1:textGenerate': async () => editedContent,
    });
    const editSvc = new ScriptsService(db, capEdit, mockPersonas, mockWritingMethods, mockViral, memoryService);
    const edited = await editSvc.aiEdit(script3Id, '把第二句并到第一句，语气更直接');
    const editCall = capEdit.calls.find((c) => c.pluginId === 'new_media_operation_assistant_1');
    const editPrompt = editCall ? String(editCall.input.user_prompt) : '';
    check('aiEdit 提示词带人物设定', editPrompt.includes('老周，物流车队老板'));
    check('aiEdit 提示词带写作规则', editPrompt.includes('写作规则（蒸馏版去 AI 味') && editPrompt.includes('前 3 秒钩子直入'));
    check('aiEdit 提示词带账号记忆（仅事实/偏好/禁忌，不含策略/台账/复盘）', editPrompt.includes('示例企业物流') && editPrompt.includes('开头先报数字') && !editPrompt.includes('账号定位：只讲物流成本') && !editPrompt.includes('人工沉淀：结尾给判断') && !editPrompt.includes('【近30天') && !editPrompt.includes('【最近复盘沉淀'));
    check('aiEdit 提示词带合规禁忌', editPrompt.includes('【合规与品牌禁忌红线（客户级+账号级合并）】') && editPrompt.includes('化疗、根治'));
    const editRow = (await sql`select * from scripts where id = ${script3Id}`)[0];
    const editReport = editRow.quality_report || {};
    check('aiEdit 已更新正文', editRow.content === editedContent && editRow.status === 'pending');
    check('aiEdit 不覆盖 aiDraftContent', editRow.ai_draft_content === cleanContent);
    check('aiEdit 重算 summary', editRow.summary !== script3Row.summary && editRow.summary.includes('测试免修补（改稿后）'), String(editRow.summary).slice(0, 50));
    check('aiEdit 重算 qualityReport（stage=ai_edit）并提示命中硬禁词', editReport.stage === 'ai_edit' && editReport.bannedHits && editReport.bannedHits.includes('毫无疑问') && typeof editReport.warning === 'string' && editReport.warning.includes('毫无疑问'), JSON.stringify(editReport).slice(0, 200));
    const editFound = await editSvc.findOne(script3Id);
    check('findOne 返回 summary/qualityReport 且内容未被丢弃', editFound.content === editedContent && editFound.qualityReport && editFound.qualityReport.stage === 'ai_edit' && Boolean(editFound.summary));

    // ========================================================
    // 5. 审核通过：刷新摘要/质检 + diff 学习
    // ========================================================
    console.log('\n===== 5. 审核通过 diff 学习 =====');
    const finalBody =
      '石家庄到义乌专线，十三米五的车今天报八千八。\n油钱两千四，过路费一千一，司机的时间成本也要算进去。\n很多货主只盯总价，觉得比去年贵了两百就不划算。\n把账拆开看：每公里不到六块，装卸还不用另外加钱。\n我上周跟了三趟车，配货快的时候两天就能发走。\n淡季别只想着压价，先问司机几天能配上回程货。\n这样一算，值不值心里就有数了。';
    const finalContent = makeScriptDoc('改稿终版：运费拆开算', finalBody);
    check('测试夹具满足实质差异判断', isSubstantiveRevision(cleanContent, finalContent));

    let extractorReturn = {
      memories: [
        { category: 'preference', content: '  改稿偏好：先给数字再解释，最多三句。  ', reason: '运营改成先数字' },
        { category: 'invalid_cat', content: '非法分类不应写入', reason: 'x' },
        { category: 'taboo', content: '不要使用行业黑话', reason: '删除了黑话' },
        { category: 'strategy', content: '阶段策略：淡季多发回程配货内容', reason: '淡季选题调整' },
        { category: 'strategy', content: '第四条超出上限不应写入', reason: 'x' },
      ],
    };
    extractorHandler = async () => extractorReturn;
    extractorCalls.count = 0;

    const approved = await editSvc.update(script3Id, { status: 'approved', content: finalContent, title: '改稿终版：运费拆开算' });
    const approvedRow = (await sql`select * from scripts where id = ${script3Id}`)[0];
    const finalReport = approvedRow.quality_report || {};
    check('审核通过返回终稿', approved.content === finalContent && approved.status === 'approved');
    check('审核通过刷新 summary（基于终稿）', approvedRow.summary.includes('改稿终版：运费拆开算') && approvedRow.summary !== editRow.summary);
    check('审核通过刷新 qualityReport（stage=final）', finalReport.stage === 'final' && typeof finalReport.composite === 'number');
    check('审核通过不覆盖 aiDraftContent', approvedRow.ai_draft_content === cleanContent);

    const diffMemories = await waitFor(async () => {
      const rows = await sql`select * from account_memories where source = 'script_diff' and source_id = ${script3Id}`;
      return rows.length >= 3 ? rows : null;
    }, 3000);
    check('异步 diff 学习已写入 pending 记忆', Boolean(diffMemories) && diffMemories.length === 3, diffMemories ? `count=${diffMemories.length}` : 'none');
    if (diffMemories) {
      check('diff 学习：全部 status=pending、source=script_diff', diffMemories.every((m) => m.status === 'pending' && m.source === 'script_diff' && m.pinned === false));
      check('diff 学习：过滤非法分类，仅保留 preference/taboo/strategy', diffMemories.every((m) => ['preference', 'taboo', 'strategy'].includes(m.category)) && diffMemories.some((m) => m.category === 'preference') && diffMemories.some((m) => m.category === 'taboo') && diffMemories.some((m) => m.category === 'strategy'));
      check('diff 学习：内容 trim 且 ≤60 字', diffMemories.some((m) => m.content === '改稿偏好：先给数字再解释，最多三句。') && diffMemories.every((m) => m.content.length <= 60));
      check('diff 学习：最多写入 3 条（第 4 条被丢弃）', !diffMemories.some((m) => m.content.includes('第四条超出上限')));
    }
    const extractorCallsAfterApprove = extractorCalls.count;
    check('审核通过触发一次 extractor 调用', extractorCallsAfterApprove === 1, `实际 ${extractorCallsAfterApprove}`);

    // 已 approved 再修改（状态未从非 approved 转变）→ 不重复触发学习
    await editSvc.update(script3Id, { status: 'approved', content: `${finalContent}\n` });
    await new Promise((r) => setTimeout(r, 400));
    check('已是 approved 再保存不重复触发学习', extractorCalls.count === extractorCallsAfterApprove, `extractor=${extractorCalls.count}`);

    // 去重：再次用同一初稿/终稿提炼 → 0 条新增
    const beforeDedupe = (await sql`select count(*)::int c from account_memories where source = 'script_diff' and source_id = ${script3Id}`)[0].c;
    const deduped = await memoryService.extractMemoriesFromDiff({ accountId: accountA, scriptId: script3Id, draft: cleanContent, finalContent });
    const afterDedupe = (await sql`select count(*)::int c from account_memories where source = 'script_diff' and source_id = ${script3Id}`)[0].c;
    check('diff 学习去重：相同内容不重复写入', deduped.length === 0 && beforeDedupe === afterDedupe, `returned=${deduped.length} before=${beforeDedupe} after=${afterDedupe}`);

    // ========================================================
    // 6. 选题生成：注入记忆 + 批量质检定向补强
    // ========================================================
    console.log('\n===== 6. 选题生成 =====');
    let topicCallCount = 0;
    const topicFirstBatch = {
      topics: [
        { title: '为什么你运费总是高', contentDirection: '成本拆解', coreHook: '用赋能思路破局', recommendedFormat: 'video_on_camera' },
        { title: '为什么你司机不愿接单', contentDirection: '司机视角', coreHook: '账算清楚', recommendedFormat: 'video_on_camera' },
        { title: '为什么你淡季还要涨价', contentDirection: '淡季策略', coreHook: '回程配货', recommendedFormat: 'video_on_camera' },
      ],
    };
    const topicSecondBatch = {
      topics: [
        { title: '运费差三块钱到底差在哪', contentDirection: '成本拆解', coreHook: '回程配货成本', recommendedFormat: 'video_on_camera' },
        { title: '配货速度决定回程价格', contentDirection: '配货效率', coreHook: '48小时配货', recommendedFormat: 'video_on_camera' },
        { title: '装卸费藏在报价单哪一栏', contentDirection: '报价结构', coreHook: '核对每公里成本', recommendedFormat: 'video_on_camera' },
      ],
    };
    const topicCap1 = createMockCapability({
      'new_media_web_search_assistant_1:searchSummary': async () => '（mock 行业动态）',
      'new_media_topic_generator_1:textToJson': async (input) => {
        topicCallCount += 1;
        return topicCallCount === 1 ? topicFirstBatch : topicSecondBatch;
      },
    });
    const topicsSvc1 = new TopicsService(db, topicCap1, mockWritingMethods, memoryService);
    const topicResult1 = await topicsSvc1.generate({ accountId: accountA, count: 3 });
    const topicCalls1 = topicCap1.calls.filter((c) => c.pluginId === 'new_media_topic_generator_1');
    const firstTopicPrompt = topicCalls1[0] ? String(topicCalls1[0].input.operation_plan) : '';
    const firstTopicProfile = topicCalls1[0] ? String(topicCalls1[0].input.account_profile) : '';
    check('选题提示词注入账号记忆（事实 + 记忆卡）', firstTopicPrompt.includes('【账号记忆') && firstTopicPrompt.includes('示例企业物流') && firstTopicPrompt.includes('只讲物流成本') && firstTopicPrompt.includes('【近30天'));
    // 第二阶段起：发布频率与偏好时段不再进入日常创作提示词；策略卡以「内容创作策略（人工填写）」呈现
    check('选题提示词注入内容创作策略卡（不含发布频率与偏好时段）', firstTopicPrompt.includes('【内容创作策略（人工填写）】') && firstTopicPrompt.includes('主力栏目与粗配比：成本拆解50%/回程配货30%/避坑20%') && firstTopicPrompt.includes('内容形式偏好（仅作呈现形式参考，不限制本批选题数量）：口播70%/图文30%') && firstTopicPrompt.includes('近期创作调整要求：验证回程配货钩子留存') && !firstTopicPrompt.includes('发布频率：每周3条') && !firstTopicPrompt.includes('偏好发布时间段：晚19:00-21:00'), firstTopicPrompt.slice(0, 300));
    check('选题 profile 注入客户级+账号级双层合规红线', firstTopicProfile.includes('合规与品牌禁忌红线（合并客户级+账号级，严格遵守不得触碰）：化疗、根治') && firstTopicProfile.includes('客户级合规禁忌：化疗、根治') && firstTopicProfile.includes('账号级合规禁忌：化疗、根治'), firstTopicProfile.slice(-260));
    check('选题提示词注入方法论', firstTopicPrompt.includes('方法论：先给具体数字'));
    check('批量质检命中后定向补强 1 次（调用 2 次）', topicCalls1.length === 2, `实际 ${topicCalls1.length}`);
    check('补强提示词包含质检修正与问题清单', topicCalls1[1] && String(topicCalls1[1].input.operation_plan).includes('【质检修正（定向重写）】') && String(topicCalls1[1].input.operation_plan).includes('开头雷同'));
    check('补强结果被采纳（3 条新标题）', topicResult1.topics.length === 3 && topicResult1.topics.map((t) => t.title).sort().join('|') === ['配货速度决定回程价格', '运费差三块钱到底差在哪', '装卸费藏在报价单哪一栏'].sort().join('|'), topicResult1.topics.map((t) => t.title).join(','));
    const insertedTitles = (await sql`select title from topics where account_id = ${accountA} and title in ('为什么你运费总是高', '运费差三块钱到底差在哪')`).map((r) => r.title);
    check('数据库中只写入补强后的选题，不写第一批', insertedTitles.length === 1 && insertedTitles[0] === '运费差三块钱到底差在哪', insertedTitles.join(','));

    // 补强失败 → 保留原合格去重结果
    let failCallCount = 0;
    const topicFailBatch = {
      topics: [
        { title: '为什么总被压价呢', contentDirection: '成本', coreHook: '用矩阵打法', recommendedFormat: 'video_on_camera' },
        { title: '为什么总是配不到车', contentDirection: '配货', coreHook: '旺季运力', recommendedFormat: 'video_on_camera' },
        { title: '为什么总在月底涨价', contentDirection: '价格波动', coreHook: '月底结账', recommendedFormat: 'video_on_camera' },
      ],
    };
    const topicCap2 = createMockCapability({
      'new_media_web_search_assistant_1:searchSummary': async () => '（mock 行业动态）',
      'new_media_topic_generator_1:textToJson': async () => {
        failCallCount += 1;
        if (failCallCount === 1) return topicFailBatch;
        throw new Error('模拟补强调用失败');
      },
    });
    const topicsSvc2 = new TopicsService(db, topicCap2, mockWritingMethods, memoryService);
    const topicResult2 = await topicsSvc2.generate({ accountId: accountA, count: 3 });
    check('补强失败时保留第一批去重结果', topicResult2.topics.length === 3 && topicResult2.topics.every((t) => ['为什么总被压价呢', '为什么总是配不到车', '为什么总在月底涨价'].includes(t.title)), topicResult2.topics.map((t) => t.title).join(','));

    // ========================================================
    // 7. syncPerformance：interactionRate / 12h 刷新 / 30 天窗口
    // ========================================================
    console.log('\n===== 7. syncPerformance =====');
    const syncScriptTitle = '同步测试标题：专线报价';
    const syncScriptId = await insertScript(accountB, {
      title: syncScriptTitle,
      content: makeScriptDoc(syncScriptTitle, '同步测试正文。'),
      status: 'approved',
    });
    await sql`
      insert into account_posts (account_id, platform, platform_post_id, title, plays, likes, comments, shares, collects, published_at)
      values (${accountB}, 'douyin', ${'it-post-' + Date.now()}, ${syncScriptTitle}, 1000, 30, 5, 2, 8, now() - interval '1 day')`;

    const sync1 = await scriptsSvc1.syncPerformance(accountB);
    const syncRow1 = (await sql`select * from scripts where id = ${syncScriptId}`)[0];
    check('syncPerformance 首次同步成功', sync1.scanned === 1 && sync1.matched === 1 && sync1.updated === 1, JSON.stringify(sync1));
    check('performance 写入基础互动率 interactionRate=(30+5+2+8)/1000', syncRow1.performance && syncRow1.performance.plays === 1000 && Math.abs(syncRow1.performance.interactionRate - 0.045) < 1e-9 && syncRow1.performance.score === Math.round(1000 * 0.5 + 30 * 5 + 5 * 10 + 2 * 15 + 8 * 8), JSON.stringify(syncRow1.performance));

    const sync2 = await scriptsSvc1.syncPerformance(accountB);
    check('12 小时内不重复扫描', sync2.scanned === 0, JSON.stringify(sync2));

    await sql`update scripts set performance_updated_at = now() - interval '13 hours' where id = ${syncScriptId}`;
    const sync3 = await scriptsSvc1.syncPerformance(accountB);
    check('超过 12 小时后重新扫描刷新', sync3.scanned === 1 && sync3.updated === 1, JSON.stringify(sync3));

    const oldPublishedPerf = { ...syncRow1.performance, publishedAt: daysAgoIso(40) };
    await sql`update scripts set performance = ${JSON.stringify(oldPublishedPerf)}::jsonb, performance_updated_at = now() - interval '13 hours' where id = ${syncScriptId}`;
    const sync4 = await scriptsSvc1.syncPerformance(accountB);
    check('发布时间超过 30 天不再扫描', sync4.scanned === 0, JSON.stringify(sync4));

    // ========================================================
    // 汇总与清理
    // ========================================================
  } catch (error) {
    failures.push('UNCAUGHT: ' + (error && error.stack ? error.stack : String(error)));
    console.error('\n测试异常中断：', error);
  } finally {
    try {
      for (const id of accountIds) {
        await sql`delete from account_posts where account_id = ${id}`;
        await sql`delete from accounts where id = ${id}`;
      }
      for (const id of clientIds) {
        await sql`delete from clients where id = ${id}`;
      }
      const remain = (await sql`
        select
          (select count(*)::int from clients) clients,
          (select count(*)::int from accounts) accounts,
          (select count(*)::int from plans) plans,
          (select count(*)::int from topics) topics,
          (select count(*)::int from scripts) scripts,
          (select count(*)::int from reviews) reviews,
          (select count(*)::int from account_posts) account_posts,
          (select count(*)::int from account_documents) acc_docs,
          (select count(*)::int from client_documents) cli_docs,
          (select count(*)::int from account_memories) memories
      `)[0];
      console.log('\n清理后数据量:', remain);
      const same = JSON.stringify(remain) === JSON.stringify(baseline);
      if (!same) {
        failures.push('清理后数据与基线不一致');
        console.log('基线:', baseline);
      } else {
        passCount += 1;
        console.log('PASS - 清理后数据恢复到基线（无测试数据残留）');
      }
    } catch (error) {
      failures.push('清理失败: ' + (error instanceof Error ? error.message : String(error)));
      console.error('清理失败:', error);
    }
    await sql.end();
    console.log(`\n===== 结果：${failures.length === 0 ? 'ALL PASS' : 'FAILED'}（通过 ${passCount} 项，失败 ${failures.length} 项）=====`);
    if (failures.length > 0) {
      console.log('失败项：');
      for (const f of failures) console.log(' - ' + f);
      process.exitCode = 1;
    }
  }
})();
