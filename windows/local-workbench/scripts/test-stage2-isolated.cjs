#!/usr/bin/env node
'use strict';

/**
 * 第二阶段隔离行为测试：取消独立立项方案合并 + 账号档案优化 + 人物志归属客户项目。
 * - 真实 PostgreSQL 隔离 schema（it_scratch）+ 事务整体回滚；绝不写入正式业务表，绝不调用真实 AI / 联网 / 外部发布。
 * - 覆盖：021/022 迁移字段映射（空值填入、占位跳过、冲突入待确认差异不覆盖、非生效仅留痕、可重复执行）、
 *   plans 历史数据完整保留、ProfileService 差异处理（采用/保留/忽略、乐观防覆盖、重复处理拒绝）、
 *   账号与人物志多对多关联（跨客户强校验、主要出镜人物、旧列兼容、关联镜像）、
 *   人物绑定账号校验、多人物上下文（主要出镜完整 + 其余精简、internal 私密事件不进上下文）、
 *   选题/脚本提示词只注入内容创作策略 A 块（phaseFocus）且不注入排期类字段。
 */

const fs = require('node:fs');
const path = require('node:path');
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
if (!process.env.DATABASE_URL) {
  console.error('缺少 DATABASE_URL');
  process.exit(1);
}
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname)) {
  console.error('仅允许连接本地数据库');
  process.exit(1);
}

const root = path.join(__dirname, '..');
const { ProfileService } = require(path.join(root, 'dist/server/modules/profile/profile.service.js'));
const { AccountsService } = require(path.join(root, 'dist/server/modules/accounts/accounts.service.js'));
const { PersonasService } = require(path.join(root, 'dist/server/modules/personas/personas.service.js'));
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
async function expectError(fn, status, part) {
  try {
    await fn();
    return { ok: false, status: 0, msg: '未抛出异常' };
  } catch (e) {
    const s = typeof e.getStatus === 'function' ? e.getStatus() : (e.status || 0);
    const msg = String(e.message || '');
    return { ok: s === status && (!part || msg.includes(part)), status: s, msg };
  }
}

const M21 = fs.readFileSync(path.join(root, 'server/database/migrations/021_merge_plans_into_profile.sql'), 'utf8');
const M22 = fs.readFileSync(path.join(root, 'server/database/migrations/022_persona_account_links.sql'), 'utf8');
const SCRATCH_TABLES = [
  'clients', 'accounts', 'plans', 'personas',
  'persona_sources', 'persona_episodes', 'persona_quotes',
  'profile_migration_log', 'profile_pending_diffs', 'persona_account_links',
];
const rollback = new Error('intentional-stage2-rollback');
const FIXED_UUID = '00000000-0000-4000-8000-000000000000';

(async () => {
  const client = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
  // 清理上次异常退出可能的残留隔离 schema（仅限测试专用名称）
  await client.unsafe('DROP SCHEMA IF EXISTS it_scratch CASCADE');

  const before = (await client`
    SELECT
      (SELECT count(*)::int FROM public.plans) plans,
      (SELECT count(*)::int FROM public.profile_migration_log) logs,
      (SELECT count(*)::int FROM public.profile_pending_diffs) diffs,
      (SELECT count(*)::int FROM public.persona_account_links) links,
      (SELECT count(*)::int FROM public.accounts) accounts,
      (SELECT count(*)::int FROM public.clients) clients,
      (SELECT count(*)::int FROM public.personas) personas
  `)[0];
  const beforePlans = JSON.stringify(await client`SELECT id, account_id, title, goal, summary, is_active, stages, goal_breakdown, audience_platform, content_system, execution_review FROM public.plans ORDER BY id`);

  const db = drizzle(client);
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql.raw('CREATE SCHEMA it_scratch'));
      for (const t of SCRATCH_TABLES) {
        await tx.execute(sql.raw(`CREATE TABLE it_scratch.${t} (LIKE public.${t} INCLUDING ALL)`));
      }
      await tx.execute(sql.raw('SET LOCAL search_path = it_scratch'));
      // 022 的 ON CONFLICT 依赖唯一索引；LIKE 已复制索引，但主键外键冲突保险起见补建关键唯一索引
      await tx.execute(sql.raw('CREATE UNIQUE INDEX IF NOT EXISTS uniq_it_links_pair ON it_scratch.persona_account_links(persona_id, account_id)'));
      await tx.execute(sql.raw('CREATE UNIQUE INDEX IF NOT EXISTS uniq_it_links_primary ON it_scratch.persona_account_links(account_id) WHERE is_primary = true'));

      // ====================== 一、种子数据（迁移 021/022 之前） ======================
      const c1 = (await tx.execute(sql`
        INSERT INTO clients (client_name, industry, business_product, target_audience, core_selling_points, recent_promotion_goals, budget_resources, compliance_taboos, contact_person, remark, current_situation, target_result, client_thoughts)
        VALUES ('__it_客户甲', '物流', '', '货主', '时效', '', '', '禁止承诺', '', '', '', '', '') RETURNING id`))[0].id;
      const c2 = (await tx.execute(sql`
        INSERT INTO clients (client_name, industry, business_product, target_audience, core_selling_points, recent_promotion_goals, budget_resources, compliance_taboos, contact_person, remark, current_situation, target_result, client_thoughts)
        VALUES ('__it_客户乙', '餐饮', '收银系统', '店主', '对账', '', '', '', '', '', '', '', '') RETURNING id`))[0].id;

      const planAcc = (await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, operation_strategy)
        VALUES ('__it_方案账号', '', '物流', '', '人工受众', '', '', '', '', '', '', '涨粉1万', '', '', '', ${c1}, '{}'::jsonb)
        RETURNING id`))[0].id;
      const plainAcc = (await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, operation_strategy)
        VALUES ('__it_无方案账号', '原有定位', '物流', '', '原有受众', '', '', '', '', '', '', '', '', '', '', ${c1}, '{}'::jsonb)
        RETURNING id`))[0].id;

      const activeStages = [
        { name: '起号期', duration: '第1-2周', focus: '账号冷启动', contentCount: 8, kpi: '粉丝500' },
        { name: '成长期', duration: '第3-4周', focus: '爆款复制', contentCount: 12, kpi: '粉丝2000' },
      ];
      const planActive = (await tx.execute(sql`
        INSERT INTO plans (account_id, client_id, title, goal, stages, status, is_active, summary, goal_breakdown, audience_platform, content_system, execution_review)
        VALUES (${planAcc}, ${c1}, '方案A', '涨粉1万', ${JSON.stringify(activeStages)}::jsonb, 'completed', true, '方案定位',
          ${JSON.stringify({ goal: '涨粉1万', period: '30天', kpi: '5000粉' })}::jsonb,
          ${JSON.stringify({ targetAudience: '方案受众', douyinStrategy: '抖音日更', wechatStrategy: '视频号周更', platformAdaptation: '' })}::jsonb,
          ${JSON.stringify({ topicDirections: '方案选题方向', contentFormats: '口播', contentMix: '干货70%', publishRhythm: '每周3更', contentStrategy: '' })}::jsonb,
          ${JSON.stringify({ accountPositioning: '方案定位', trustEndorsement: '（待补充）', conversionPath: '私信咨询', appearanceBoundary: '可露脸', competitionTrend: '蓝海', clientBusiness: '方案业务' })}::jsonb)
        RETURNING id`))[0].id;
      const planInactive = (await tx.execute(sql`
        INSERT INTO plans (account_id, client_id, title, goal, stages, status, is_active, summary, goal_breakdown, audience_platform, content_system, execution_review)
        VALUES (${plainAcc}, ${c1}, '旧方案', '旧目标', '[]'::jsonb, 'pending', false, '旧定位',
          '{}'::jsonb, '{}'::jsonb, ${JSON.stringify({ topicDirections: '旧方案方向' })}::jsonb, ${JSON.stringify({ accountPositioning: '不应写入的旧定位' })}::jsonb)
        RETURNING id`))[0].id;
      const plansBefore = JSON.stringify(await tx.execute(sql`SELECT id, account_id, title, goal, summary, is_active, stages, goal_breakdown, audience_platform, content_system, execution_review FROM plans ORDER BY id`));

      // 022 种子：人物志与旧单值绑定账号
      const p1 = (await tx.execute(sql`INSERT INTO personas (name, role, client_id, positioning, summary) VALUES ('__it_人物一', '创始人', ${c1}, '定位一', '') RETURNING id`))[0].id;
      const p2 = (await tx.execute(sql`INSERT INTO personas (name, role, client_id) VALUES ('__it_人物二', '出镜人', NULL) RETURNING id`))[0].id;
      const p3 = (await tx.execute(sql`INSERT INTO personas (name, role, client_id) VALUES ('__it_人物三', '配角', ${c2}) RETURNING id`))[0].id;
      const mkAcc = async (name, clientId, personaId) => (await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, persona_id)
        VALUES (${name}, '定位', '物流', '', '受众', '', '', '', '', '', '', '', '', '', '', ${clientId}, ${personaId}) RETURNING id`))[0].id;
      const la1 = await mkAcc('__it_旧绑1', c1, p1);
      const la2 = await mkAcc('__it_旧绑2', c1, p2);
      const la3 = await mkAcc('__it_旧绑3', null, p1);
      const la4 = await mkAcc('__it_旧绑4', c2, p1);
      const la5 = await mkAcc('__it_旧绑5', c1, FIXED_UUID);
      const la6 = await mkAcc('__it_旧绑6', c1, null);
      const la7 = await mkAcc('__it_旧绑7', c1, p1);

      // ====================== 二、执行 021 / 022 迁移并重复执行验证幂等 ======================
      await tx.execute(sql.raw(M21));
      await tx.execute(sql.raw(M22));
      const logAfter1 = (await tx.execute(sql`SELECT count(*)::int c FROM profile_migration_log`))[0].c;
      const diffAfter1 = (await tx.execute(sql`SELECT count(*)::int c FROM profile_pending_diffs`))[0].c;
      const linkAfter1 = (await tx.execute(sql`SELECT count(*)::int c FROM persona_account_links`))[0].c;
      await tx.execute(sql.raw(M21));
      await tx.execute(sql.raw(M22));
      const logAfter2 = (await tx.execute(sql`SELECT count(*)::int c FROM profile_migration_log`))[0].c;
      const diffAfter2 = (await tx.execute(sql`SELECT count(*)::int c FROM profile_pending_diffs`))[0].c;
      const linkAfter2 = (await tx.execute(sql`SELECT count(*)::int c FROM persona_account_links`))[0].c;
      check('M0 迁移 021/022 可重复执行（重跑后日志/差异/关联数量不变）', logAfter1 === logAfter2 && diffAfter1 === diffAfter2 && linkAfter1 === linkAfter2, JSON.stringify({ logAfter1, logAfter2, diffAfter1, diffAfter2, linkAfter1, linkAfter2 }));

      // ---- 021 字段映射结果 ----
      const accRow = (await tx.execute(sql`SELECT * FROM accounts WHERE id = ${planAcc}`))[0];
      const accStrategy = accRow.operation_strategy || {};
      check('M1 空账号字段从生效方案填入（定位/目标指标/选题方向/内容形式/转化/出镜/竞争/平台合并）',
        accRow.account_positioning === '方案定位' && accRow.target_result === '5000粉' && accRow.ai_topic_suggestions === '方案选题方向' && accRow.content_type_focus === '口播' && accRow.conversion_guide === '私信咨询' && accRow.appearance_boundary === '可露脸' && accRow.competition_trend === '蓝海' && accRow.platform_strategy === '【抖音】抖音日更\n【视频号】视频号周更',
        JSON.stringify({ pos: accRow.account_positioning, tr: accRow.target_result, ai: accRow.ai_topic_suggestions, ct: accRow.content_type_focus, cg: accRow.conversion_guide, ab: accRow.appearance_boundary, ctrend: accRow.competition_trend, ps: accRow.platform_strategy }));
      check('M2 占位文本（（待补充））不写入目标字段（差异化保持空）', accRow.differentiation === '');
      check('M3 人工内容与方案不同不覆盖，仅生成待确认差异', accRow.target_audience === '人工受众');
      check('M4 人工内容与方案一致记为 kept_manual（近期推广目标保留原值）', accRow.recent_promotion_goals === '涨粉1万');
      check('M5 运营策略 A 块写入（pillarMix/formatMix/phaseFocus）且含阶段合并文本', accStrategy.pillarMix === '干货70%' && accStrategy.formatMix === '口播' && accStrategy.phaseFocus === '阶段1（第1-2周）：起号期｜重点：账号冷启动｜KPI：粉丝500\n阶段2（第3-4周）：成长期｜重点：爆款复制｜KPI：粉丝2000', JSON.stringify(accStrategy));
      check('M6 目标周期与发布节奏说明仅进入策略展示字段', accStrategy.goalPeriod === '30天' && accStrategy.publishRhythmNote === '每周3更');
      check('M7 不迁移发布频率/偏好时段（策略内无 publishFrequency/publishTimeSlots 且原值保留为空）', !('publishFrequency' in accStrategy) && !('publishTimeSlots' in accStrategy));
      const c1Row = (await tx.execute(sql`SELECT business_product FROM clients WHERE id = ${c1}`))[0];
      check('M8 企业级事实写入客户项目 business_product（空值填入）', c1Row.business_product === '方案业务');
      const plainRow = (await tx.execute(sql`SELECT account_positioning, ai_topic_suggestions, operation_strategy FROM accounts WHERE id = ${plainAcc}`))[0];
      check('M9 非生效历史方案不合并（无方案字段的账号保持原定位且不被旧方案覆盖）', plainRow.account_positioning === '原有定位' && plainRow.ai_topic_suggestions === '' && !JSON.stringify(plainRow.operation_strategy).includes('旧方案'));
      const diffRows = await tx.execute(sql`SELECT * FROM profile_pending_diffs`);
      const targetDiff = diffRows.find((d) => d.field_key === 'accounts.targetAudience');
      check('M10 冲突生成 1 条 pending 差异记录（目标/字段/方案值/人工值/归属客户与账号）', diffRows.length === 1 && targetDiff && targetDiff.target_table === 'accounts' && targetDiff.account_id === planAcc && targetDiff.client_id === c1 && targetDiff.source_value === '方案受众' && targetDiff.current_value === '人工受众' && targetDiff.status === 'pending', JSON.stringify(diffRows));
      const allLogs = await tx.execute(sql`SELECT source_field, target_table, target_field, action, source_id FROM profile_migration_log`);
      const hasLog = (field, action) => allLogs.some((l) => l.source_field === field && l.action === action);
      check('M11 迁移日志完整可追溯（filled / skipped / pending_conflict / kept_manual / archived_only / history_only）',
        hasLog('executionReview.accountPositioning', 'filled') && hasLog('executionReview.trustEndorsement', 'skipped') && hasLog('audiencePlatform.targetAudience', 'pending_conflict') && hasLog('goalBreakdown.goal', 'kept_manual') && allLogs.some((l) => l.source_id === planInactive && l.action === 'archived_only') && hasLog('stages.contentCount', 'history_only'));
      const plansAfter = JSON.stringify(await tx.execute(sql`SELECT id, account_id, title, goal, summary, is_active, stages, goal_breakdown, audience_platform, content_system, execution_review FROM plans ORDER BY id`));
      check('M12 历史 plans 数据完整保留（迁移前后行内容完全一致，不删表不删行）', plansAfter === plansBefore);

      // ---- 022 人物志归属迁移结果 ----
      const links = await tx.execute(sql`SELECT persona_id, account_id, client_id, is_primary FROM persona_account_links`);
      const linkOf = (aid) => links.find((l) => l.account_id === aid);
      const p2Row = (await tx.execute(sql`SELECT client_id FROM personas WHERE id = ${p2}`))[0];
      check('M13 同客户历史绑定自动建链并设为主要出镜', !!linkOf(la1) && linkOf(la1).persona_id === p1 && linkOf(la1).is_primary === true && linkOf(la1).client_id === c1 && !!linkOf(la7) && linkOf(la7).persona_id === p1 && linkOf(la7).is_primary === true && links.length === 3, JSON.stringify(links));
      check('M14 人物志未指定客户但唯一历史绑定账号有客户：自动补齐客户并建链', p2Row.client_id === c1 && !!linkOf(la2) && linkOf(la2).persona_id === p2 && linkOf(la2).is_primary === true);
      const logRows = await tx.execute(sql`SELECT source_id, action, note FROM profile_migration_log WHERE batch_id = 'persona-links-20261221'`);
      check('M15 无法明确归属（账号无客户 / 跨客户 / 人物已不存在）不自动关联，保留旧列并记录 pending_manual',
        !linkOf(la3) && !linkOf(la4) && !linkOf(la5) && !linkOf(la6) && [la3, la4, la5].every((a) => logRows.some((l) => l.source_id === a && l.action === 'pending_manual')));
      const legacyKept = (await tx.execute(sql`SELECT count(*)::int c FROM accounts WHERE id IN (${la3}, ${la4}) AND persona_id IS NOT NULL`))[0].c;
      check('M16 无法明确归属的旧绑定列不被清空（留待人工归属）', legacyKept === 2);

      // ====================== 三、ProfileService 差异处理 ======================
      const profileSvc = new ProfileService(tx);
      const listAcc = await profileSvc.list({ accountId: planAcc, status: 'pending' });
      const listClient = await profileSvc.list({ clientId: c1, status: 'all' });
      const listOther = await profileSvc.list({ clientId: c2, status: 'all' });
      check('P1 差异列表按账号/客户（含名下账号差异）/状态筛选且 pendingCount 正确', listAcc.items.length === 1 && listAcc.pendingCount === 1 && listClient.items.length === 1 && listClient.pendingCount === 1 && listOther.items.length === 0);
      const diffId = targetDiff.id;
      const badAction = await expectError(() => profileSvc.resolve(diffId, 'delete'), 400, '无效的处理动作');
      check('P2 无效处理动作被拒（400）', badAction.ok, JSON.stringify(badAction));
      const notFound = await expectError(() => profileSvc.resolve(FIXED_UUID, 'keep'), 404, '待确认差异不存在');
      check('P3 不存在的差异返回 404', notFound.ok, JSON.stringify(notFound));

      // 乐观防覆盖：人工已更新目标字段后，采用旧差异必须被拒绝
      await tx.execute(sql`UPDATE accounts SET target_audience = '人工最新修改' WHERE id = ${planAcc}`);
      const stale = await expectError(() => profileSvc.resolve(diffId, 'adopt'), 400, '人工内容已被更新');
      const stillPending = await tx.execute(sql`SELECT status FROM profile_pending_diffs WHERE id = ${diffId}`);
      check('P4 人工内容已变更时采用方案内容被拒绝（乐观校验，不覆盖最新人工修改且差异保持 pending）', stale.ok && stillPending[0].status === 'pending', JSON.stringify({ stale, st: stillPending[0] }));

      await tx.execute(sql`UPDATE accounts SET target_audience = '人工受众' WHERE id = ${planAcc}`);
      const adopted = await profileSvc.resolve(diffId, 'adopt', '确认采用方案受众');
      const accAfterAdopt = (await tx.execute(sql`SELECT target_audience FROM accounts WHERE id = ${planAcc}`))[0];
      check('P5 采用方案内容：写回目标字段、状态 adopted、记录处理说明与时间', adopted.status === 'adopted' && adopted.resolutionNote === '确认采用方案受众' && !!adopted.resolvedAt && accAfterAdopt.target_audience === '方案受众', JSON.stringify({ adopted, accAfterAdopt }));
      const repeat = await expectError(() => profileSvc.resolve(diffId, 'keep'), 400, '该差异已处理');
      check('P6 重复处理同一差异被拒绝（400）', repeat.ok, JSON.stringify(repeat));

      const mkDiff = async (fieldKey, label, column, sourceValue, currentValue) => (await tx.execute(sql`
        INSERT INTO profile_pending_diffs (batch_id, client_id, account_id, plan_id, field_key, field_label, target_table, target_column, source_value, current_value)
        VALUES ('merge-plans-20261221', ${c1}, ${planAcc}, ${planActive}, ${fieldKey}, ${label}, 'accounts', ${column}, ${sourceValue}, ${currentValue})
        RETURNING id`))[0].id;

      // 策略键差异：采用时保留其它策略字段，且同样做乐观校验
      await tx.execute(sql`UPDATE accounts SET operation_strategy = operation_strategy || '{"pillarMix":"人工栏目"}'::jsonb WHERE id = ${planAcc}`);
      const diffStrategy = await mkDiff('operationStrategy.pillarMix', '内容创作策略 · 主力栏目与占比', 'operation_strategy.pillarMix', '方案栏目', '人工栏目');
      await tx.execute(sql`UPDATE accounts SET operation_strategy = operation_strategy || '{"pillarMix":"人工再次修改"}'::jsonb WHERE id = ${planAcc}`);
      const staleStrategy = await expectError(() => profileSvc.resolve(diffStrategy, 'adopt'), 400, '人工内容已被更新');
      await tx.execute(sql`UPDATE accounts SET operation_strategy = operation_strategy || '{"pillarMix":"人工栏目"}'::jsonb WHERE id = ${planAcc}`);
      const adoptedStrategy = await profileSvc.resolve(diffStrategy, 'adopt');
      const stratAfter = (await tx.execute(sql`SELECT operation_strategy FROM accounts WHERE id = ${planAcc}`))[0].operation_strategy;
      check('P7 策略键差异采用：仅更新对应键、保留其它策略字段，且人工已改时拒绝覆盖', staleStrategy.ok && adoptedStrategy.status === 'adopted' && stratAfter.pillarMix === '方案栏目' && stratAfter.phaseFocus === accStrategy.phaseFocus && stratAfter.formatMix === '口播', JSON.stringify({ staleStrategy, stratAfter }));

      const diffKeep = await mkDiff('accounts.differentiation', '差异化特点与信任背书', 'differentiation', '方案差异化', '');
      const kept = await profileSvc.resolve(diffKeep, 'keep');
      const diffIgnore = await mkDiff('accounts.conversionGuide', '商业转化目标及引导方式', 'conversion_guide', '方案新转化', '私信咨询');
      const ignored = await profileSvc.resolve(diffIgnore, 'ignore');
      const accAfterKeep = (await tx.execute(sql`SELECT differentiation, conversion_guide FROM accounts WHERE id = ${planAcc}`))[0];
      check('P8 保留人工内容（kept_manual）与忽略（ignored）只改状态，不改目标字段', kept.status === 'kept_manual' && ignored.status === 'ignored' && accAfterKeep.differentiation === '' && accAfterKeep.conversion_guide === '私信咨询', JSON.stringify({ kept: kept.status, ignored: ignored.status, accAfterKeep }));

      // ====================== 四、账号档案与人物志多对多关联 ======================
      const accountsSvc = new AccountsService(tx);
      const personasSvc = new PersonasService(tx, {}, {});
      const sc1 = (await tx.execute(sql`INSERT INTO clients (client_name, industry, business_product, target_audience, core_selling_points, recent_promotion_goals, budget_resources, compliance_taboos, contact_person, remark, current_situation, target_result, client_thoughts) VALUES ('__it_服务客户一', '科技', '产品', '客户', '', '', '', '', '', '', '', '', '') RETURNING id`))[0].id;
      const sc2 = (await tx.execute(sql`INSERT INTO clients (client_name, industry, business_product, target_audience, core_selling_points, recent_promotion_goals, budget_resources, compliance_taboos, contact_person, remark, current_situation, target_result, client_thoughts) VALUES ('__it_服务客户二', '教育', '课程', '学员', '', '', '', '', '', '', '', '', '') RETURNING id`))[0].id;
      const sp1 = await personasSvc.create({ name: '__it_人物甲', role: '创始人', clientId: sc1, positioning: '甲定位' });
      const sp2 = await personasSvc.create({ name: '__it_人物乙', role: '合伙人', clientId: sc1, positioning: '乙定位' });
      const sp3 = await personasSvc.create({ name: '__it_人物丙', role: '讲师', clientId: sc2, positioning: '丙定位' });
      const spNo = await personasSvc.create({ name: '__it_人物未归属', role: '顾问' });
      const badCreate = await expectError(() => personasSvc.create({ name: '__it_无客户人物', clientId: FIXED_UUID }), 400, '所属客户不存在');
      check('A1 新建人物志校验所属客户存在性', badCreate.ok && sp1.clientId === sc1 && spNo.clientId === null, JSON.stringify(badCreate));

      const base = { monetizationType: 'private_domain', platform: 'douyin', currentFollowers: 0 };
      const accRowCountBefore = (await tx.execute(sql`SELECT count(*)::int c FROM accounts`))[0].c;
      const a1 = await accountsSvc.create({ ...base, accountName: '__it_服务账号一', clientId: sc1, personaIds: [sp1.id, sp2.id], primaryPersonaId: sp1.id, differentiation: '差异化字段', platformStrategy: '平台策略字段' });
      const a1Check = a1.personaIds.slice().sort().join(',') === [sp1.id, sp2.id].sort().join(',') && a1.primaryPersonaId === sp1.id && a1.differentiation === '差异化字段' && a1.platformStrategy === '平台策略字段';
      const a1Links = await tx.execute(sql`SELECT persona_id, client_id, is_primary FROM persona_account_links WHERE account_id = ${a1.id}`);
      const a1Legacy = (await tx.execute(sql`SELECT persona_id FROM accounts WHERE id = ${a1.id}`))[0].persona_id;
      check('A2 账号新建可关联多个人物并指定主要出镜人物（关联表 2 行、仅 1 个 primary、旧列镜像主要人物）', a1Check && a1Links.length === 2 && a1Links.filter((l) => l.is_primary).length === 1 && a1Links.find((l) => l.is_primary).persona_id === sp1.id && a1Links.every((l) => l.client_id === sc1) && a1Legacy === sp1.id, JSON.stringify({ personaIds: a1.personaIds, primary: a1.primaryPersonaId, a1Links, a1Legacy }));

      const a2 = await accountsSvc.create({ ...base, accountName: '__it_服务账号二', clientId: sc1, personaIds: [sp2.id] });
      const sp2Links = await tx.execute(sql`SELECT account_id, is_primary FROM persona_account_links WHERE persona_id = ${sp2.id}`);
      check('A3 同一人物可被同客户下多个账号关联（sp2 同时关联账号一与账号二）', a2.personaIds.length === 1 && a2.personaIds[0] === sp2.id && a2.primaryPersonaId === sp2.id && sp2Links.length === 2 && sp2Links.some((l) => l.account_id === a2.id && l.is_primary), JSON.stringify({ a2p: a2.personaIds, sp2Links }));

      const cntBeforeFail = (await tx.execute(sql`SELECT count(*)::int c FROM accounts`))[0].c;
      const eCross = await expectError(() => accountsSvc.create({ ...base, accountName: '__it_跨客户失败号', clientId: sc1, personaIds: [sp3.id] }), 400, '属于其他客户');
      const eMissing = await expectError(() => accountsSvc.create({ ...base, accountName: '__it_缺人物失败号', clientId: sc1, personaIds: [FIXED_UUID] }), 400, '人物志不存在');
      const eNoClient = await expectError(() => accountsSvc.create({ ...base, accountName: '__it_无客户失败号', personaIds: [sp1.id] }), 400, '尚未归属客户');
      const ePrimaryOutside = await expectError(() => accountsSvc.create({ ...base, accountName: '__it_主人物失败号', clientId: sc1, personaIds: [sp1.id], primaryPersonaId: sp2.id }), 400, '主要出镜人物必须在已关联');
      const ePrimaryEmpty = await expectError(() => accountsSvc.create({ ...base, accountName: '__it_空关联失败号', clientId: sc1, personaIds: [], primaryPersonaId: sp1.id }), 400, '取消全部关联后不能保留');
      const cntAfterFail = (await tx.execute(sql`SELECT count(*)::int c FROM accounts`))[0].c;
      check('A4 账号关联人物志强校验：跨客户/人物不存在/账号无客户/主要人物不在列表/空列表带主要人物 均被拒 400', eCross.ok && eMissing.ok && eNoClient.ok && ePrimaryOutside.ok && ePrimaryEmpty.ok, JSON.stringify({ eCross, eMissing, eNoClient, ePrimaryOutside, ePrimaryEmpty }));
      check('A5 校验失败不残留账号记录（预校验生效）', cntBeforeFail === cntAfterFail, JSON.stringify({ cntBeforeFail, cntAfterFail }));

      const aNo = await accountsSvc.create({ ...base, accountName: '__it_关联未归属人物账号', clientId: sc1, personaIds: [spNo.id] });
      const spNoRow = await personasSvc.getById(spNo.id);
      check('A6 关联未指定客户的人物志时自动补齐为账号所属客户', aNo.primaryPersonaId === spNo.id && spNoRow.clientId === sc1 && spNoRow.boundAccounts.some((b) => b.id === aNo.id && b.isPrimary), JSON.stringify({ spNoRow }));

      // 更新：仅调整主要出镜人物不清空其它关联
      const uPrimary = await accountsSvc.update(a1.id, { primaryPersonaId: sp2.id });
      const mirror1 = (await tx.execute(sql`SELECT persona_id FROM accounts WHERE id = ${a1.id}`))[0].persona_id;
      check('A7 仅更新主要出镜人物：保留全部已关联人物，镜像列同步', uPrimary.personaIds.length === 2 && uPrimary.primaryPersonaId === sp2.id && mirror1 === sp2.id && uPrimary.differentiation === '差异化字段', JSON.stringify({ p: uPrimary.personaIds, pr: uPrimary.primaryPersonaId, mirror1 }));
      const uKeep = await accountsSvc.update(a1.id, { personaIds: [sp2.id] });
      const linksAfterKeep = await tx.execute(sql`SELECT persona_id FROM persona_account_links WHERE account_id = ${a1.id}`);
      check('A8 更新关联列表：未传 primary 时保留现有主要出镜（若仍在列表内），并移除被取消的关联', uKeep.personaIds.length === 1 && uKeep.personaIds[0] === sp2.id && uKeep.primaryPersonaId === sp2.id && linksAfterKeep.length === 1 && linksAfterKeep[0].persona_id === sp2.id);
      const uEmpty = await accountsSvc.update(a1.id, { personaIds: [] });
      const mirrorEmpty = (await tx.execute(sql`SELECT persona_id FROM accounts WHERE id = ${a1.id}`))[0].persona_id;
      const linksEmpty = await tx.execute(sql`SELECT id FROM persona_account_links WHERE account_id = ${a1.id}`);
      check('A9 清空全部人物关联：关联行与主要人物镜像列一并清空', uEmpty.personaIds.length === 0 && uEmpty.primaryPersonaId === null && mirrorEmpty === null && linksEmpty.length === 0);
      const uOnlyLinks = await accountsSvc.update(a1.id, { personaIds: [sp1.id] });
      check('A10 仅传关联字段也可更新（无普通字段不报“未提供可更新字段”）', uOnlyLinks.personaIds.length === 1 && uOnlyLinks.personaIds[0] === sp1.id && uOnlyLinks.primaryPersonaId === sp1.id);
      const uConflictClient = await expectError(() => accountsSvc.update(a1.id, { clientId: sc2 }), 400, '与目标客户不一致');
      const a1ClientAfter = (await tx.execute(sql`SELECT client_id FROM accounts WHERE id = ${a1.id}`))[0].client_id;
      check('A11 已关联人物志的账号变更所属客户到其他客户被拒（400），原客户不变', uConflictClient.ok && a1ClientAfter === sc1, JSON.stringify({ uConflictClient, a1ClientAfter }));
      const eUpdateCross = await expectError(() => accountsSvc.update(a1.id, { personaIds: [sp3.id] }), 400, '属于其他客户');
      check('A12 更新时跨客户关联人物被拒（400）', eUpdateCross.ok, JSON.stringify(eUpdateCross));

      // 旧单值列兼容
      const legacyAcc = (await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, persona_id)
        VALUES ('__it_旧列账号', '定位', '物流', '', '受众', '', '', '', '', '', '', '', '', '', '', ${sc1}, ${sp1.id}) RETURNING id`))[0].id;
      const legacyView = await accountsSvc.getById(legacyAcc);
      const legacyLinks = await personasSvc.linkItemsForAccount(legacyAcc);
      check('A13 旧 accounts.persona_id 单值绑定兼容读取（无关联行时仍识别为已关联且为主要出镜）', legacyView.personaIds.length === 1 && legacyView.personaIds[0] === sp1.id && legacyView.primaryPersonaId === sp1.id && legacyLinks.length === 1 && legacyLinks[0].personaId === sp1.id && legacyLinks[0].isPrimary === true, JSON.stringify({ personaIds: legacyView.personaIds, primary: legacyView.primaryPersonaId, legacyLinks }));
      const legacyUpdated = await accountsSvc.update(legacyAcc, { personaIds: [sp2.id] });
      const legacyMirror = (await tx.execute(sql`SELECT persona_id FROM accounts WHERE id = ${legacyAcc}`))[0].persona_id;
      check('A14 旧列账号通过关联字段更新后以新关联为准（不把旧主要人物误带入列表）', legacyUpdated.personaIds.length === 1 && legacyUpdated.personaIds[0] === sp2.id && legacyUpdated.primaryPersonaId === sp2.id && legacyMirror === sp2.id, JSON.stringify({ ids: legacyUpdated.personaIds, pr: legacyUpdated.primaryPersonaId, legacyMirror }));
      // 陈旧镜像列不污染以关联表为准的账号
      await tx.execute(sql`UPDATE accounts SET persona_id = ${sp3.id} WHERE id = ${a2.id}`);
      const a2View = await accountsSvc.getById(a2.id);
      check('A15 存在关联行时以关联表为准（陈旧旧列镜像不污染关联人物列表）', a2View.personaIds.length === 1 && a2View.personaIds[0] === sp2.id && a2View.primaryPersonaId === sp2.id, JSON.stringify({ ids: a2View.personaIds, pr: a2View.primaryPersonaId }));

      // ====================== 五、PersonasService 绑定与上下文 ======================
      const listSc1 = await personasSvc.list(sc1);
      const sc1Names = listSc1.items.map((p) => p.name);
      const listAll = await personasSvc.list();
      const spXCount = listSc1.items.find((p) => p.id === sp1.id)?.accountCount ?? -1;
      check('B1 人物志列表按客户筛选且返回关联账号数（同客户多人物，不混入其他客户；关联未归属人物自动归入本客户）', sc1Names.includes('__it_人物甲') && sc1Names.includes('__it_人物乙') && sc1Names.includes('__it_人物未归属') && !sc1Names.includes('__it_人物丙') && listAll.items.length > listSc1.items.length && spXCount === 1, JSON.stringify({ sc1Names, spXCount, all: listAll.items.length }));

      const bx1 = (await tx.execute(sql`INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id) VALUES ('__it_绑定号1', '定位', '物流', '', '受众', '', '', '', '', '', '', '', '', '', '', ${sc1}) RETURNING id`))[0].id;
      const bx2 = (await tx.execute(sql`INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id) VALUES ('__it_绑定号2', '定位', '物流', '', '受众', '', '', '', '', '', '', '', '', '', '', ${sc1}) RETURNING id`))[0].id;
      const bx3 = (await tx.execute(sql`INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id) VALUES ('__it_绑定号3', '定位', '教育', '', '学员', '', '', '', '', '', '', '', '', '', '', ${sc2}) RETURNING id`))[0].id;

      const ePrimaryBad = await expectError(() => personasSvc.bindAccounts(sp1.id, { accountIds: [bx1, bx2], primaryAccountId: bx3 }), 400, '主要出镜账号必须在已关联的账号中选择');
      const eBindCross = await expectError(() => personasSvc.bindAccounts(sp1.id, { accountIds: [bx1, bx3] }), 400, '不允许跨客户关联');
      const eBindMissing = await expectError(() => personasSvc.bindAccounts(sp1.id, { accountIds: [FIXED_UUID] }), 400, '关联的账号不存在');
      const noLinksAfterFail = await tx.execute(sql`SELECT id FROM persona_account_links WHERE persona_id = ${sp1.id} AND account_id IN (${bx1}, ${bx2}, ${bx3})`);
      check('B2 人物绑定账号校验：主要账号须在列表内 / 跨客户拒绝 / 账号不存在拒绝，失败不产生关联', ePrimaryBad.ok && eBindCross.ok && eBindMissing.ok && noLinksAfterFail.length === 0, JSON.stringify({ ePrimaryBad, eBindCross, eBindMissing, links: noLinksAfterFail.length }));

      // 未归属客户的人物志一次绑定多客户账号被拒
      const spMulti = await personasSvc.create({ name: '__it_多客户人物' });
      const eMultiClient = await expectError(() => personasSvc.bindAccounts(spMulti.id, { accountIds: [bx1, bx3] }), 400, '分属多个客户');
      check('B3 未归属客户的人物志不能一次绑定多个不同客户的账号（400）', eMultiClient.ok, JSON.stringify(eMultiClient));

      const bound = await personasSvc.bindAccounts(sp1.id, { accountIds: [bx1, bx2], primaryAccountId: bx2 });
      const bx2Primary = (await tx.execute(sql`SELECT persona_id, is_primary FROM persona_account_links WHERE persona_id = ${sp1.id} AND account_id = ${bx2}`))[0];
      const bx1Link = (await tx.execute(sql`SELECT is_primary FROM persona_account_links WHERE persona_id = ${sp1.id} AND account_id = ${bx1}`))[0];
      check('B4 人物绑定同客户多个账号并设置主要出镜账号（旧列镜像主要人物）', bound.boundAccounts.length === 2 && bx2Primary.is_primary === true && bx1Link.is_primary === true && bound.boundAccounts.some((b) => b.id === bx2 && b.isPrimary), JSON.stringify({ bound: bound.boundAccounts }));

      // 人物志变更客户：已关联账号时拒绝
      const ePersonaMove = await expectError(() => personasSvc.update(sp1.id, { clientId: sc2 }), 400, '已关联账号');
      const sp1ClientKept = (await tx.execute(sql`SELECT client_id FROM personas WHERE id = ${sp1.id}`))[0].client_id;
      check('B5 人物志已关联账号时不允许改到其他客户（400），原客户不变', ePersonaMove.ok && sp1ClientKept === sc1, JSON.stringify({ ePersonaMove, sp1ClientKept }));

      // 解绑全部
      const unbound = await personasSvc.bindAccounts(sp1.id, { accountIds: [] });
      const sp1LinksLeft = await tx.execute(sql`SELECT id FROM persona_account_links WHERE persona_id = ${sp1.id}`);
      const legacyCleared = (await tx.execute(sql`SELECT count(*)::int c FROM accounts WHERE id = ${legacyAcc} AND persona_id = ${sp1.id}`))[0].c;
      check('B6 解除全部账号绑定：删除本人物全部关联行并清理旧列指向', unbound.boundAccounts.length === 0 && sp1LinksLeft.length === 0 && legacyCleared === 0, JSON.stringify({ bound: unbound.boundAccounts, left: sp1LinksLeft.length, legacyCleared }));
      const moveOk = await personasSvc.update(sp1.id, { clientId: sc2 });
      const movedLinks = await tx.execute(sql`SELECT id FROM persona_account_links WHERE persona_id = ${sp1.id}`);
      check('B7 解除绑定后可修改人物志所属客户', moveOk.clientId === sc2 && movedLinks.length === 0);
      await personasSvc.update(sp1.id, { clientId: sc1 });

      // ====================== 六、多人物上下文（主要出镜完整 + 其余精简 + 私密不进） ======================
      const cp1 = await personasSvc.create({ name: '__it_主人物', role: '创始人', clientId: sc1, positioning: '主定位' });
      const cp2 = await personasSvc.create({ name: '__it_副人物', role: '合伙人', clientId: sc1, positioning: '副定位' });
      await tx.execute(sql`UPDATE personas SET summary = '主要人物概要PRIMARY_SUMMARY', values_json = ${JSON.stringify([{ point: '主要价值观PRIMARY_VALUE', evidence: '' }])}::jsonb, patterns_json = ${JSON.stringify([{ name: '主要模式', situation: 'S', action: 'A', basis: 'B', evidence: 'E' }])}::jsonb, style_json = ${JSON.stringify({ sentence: '主要句式PRIMARY_STYLE', words: ['主常用词'], catchphrases: ['主口头禅'], taboo: ['主禁忌'] })}::jsonb WHERE id = ${cp1.id}`);
      await tx.execute(sql`UPDATE personas SET summary = '次要人物概要SECONDARY_SUMMARY', style_json = ${JSON.stringify({ sentence: '次要句式SECONDARY_STYLE' })}::jsonb WHERE id = ${cp2.id}`);
      await tx.execute(sql`
        INSERT INTO persona_episodes (persona_id, scene, problem, action, result, visibility)
        VALUES
          (${cp1.id}, '主要公开事件PRIMARY_PUBLIC', '问题1', '动作1', '结果1', 'public'),
          (${cp1.id}, '主要私密事件PRIMARY_INTERNAL_SECRET', '问题2', '动作2', '结果2', 'internal'),
          (${cp2.id}, '次要公开事件SECONDARY_PUBLIC', '问题3', '动作3', '结果3', 'abstract'),
          (${cp2.id}, '次要私密事件SECONDARY_INTERNAL_SECRET', '问题4', '动作4', '结果4', 'internal')`);
      await tx.execute(sql`INSERT INTO persona_quotes (persona_id, quote, context) VALUES (${cp1.id}, '主要原话PRIMARY_QUOTE', '场合'), (${cp2.id}, '次要原话SECONDARY_QUOTE', '场合')`);

      const ctxAcc = await accountsSvc.create({ ...base, accountName: '__it_上下文账号', clientId: sc1, personaIds: [cp2.id, cp1.id], primaryPersonaId: cp1.id });
      const ctx = await personasSvc.contextForAccount(ctxAcc.id) || '';
      const idxPrimary = ctx.indexOf('主要人物概要PRIMARY_SUMMARY');
      const idxSecondaryMarker = ctx.indexOf('【同客户其他关联人物补充');
      check('B8 多人物上下文：主要出镜人物完整资料在前（价值观/模式/原话/风格/公开事件）', ctx.includes('主要人物概要PRIMARY_SUMMARY') && ctx.includes('主要价值观PRIMARY_VALUE') && ctx.includes('主要原话PRIMARY_QUOTE') && ctx.includes('主要句式PRIMARY_STYLE') && ctx.includes('主要公开事件PRIMARY_PUBLIC') && idxPrimary >= 0 && idxSecondaryMarker > idxPrimary);
      check('B9 其他关联人物仅以精简补充出现（不混用口吻/原话，含公开事件与句式）', ctx.includes('__it_副人物') && ctx.includes('次要人物概要SECONDARY_SUMMARY') && ctx.includes('次要公开事件SECONDARY_PUBLIC') && ctx.includes('次要句式SECONDARY_STYLE') && !ctx.includes('次要原话SECONDARY_QUOTE'));
      check('B10 人物私密事件（visibility=internal）不进入任何上下文（主要与次要均不泄露）', !ctx.includes('PRIMARY_INTERNAL_SECRET') && !ctx.includes('SECONDARY_INTERNAL_SECRET'), ctx);
      const ctxNoneAcc = (await tx.execute(sql`INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id) VALUES ('__it_无人物账号', '定位', '物流', '', '受众', '', '', '', '', '', '', '', '', '', '', ${sc1}) RETURNING id`))[0].id;
      const ctxNone = await personasSvc.contextForAccount(ctxNoneAcc);
      check('B11 无关联人物志的账号上下文为 null', ctxNone === null, String(ctxNone));

      // ====================== 七、提示词守卫（运行时） ======================
      const mockCap = { load: () => ({ call: async () => ({}), callStream: async () => ({}) }) };
      const topicsSvc = new TopicsService(tx, mockCap, { resolveText: async () => '' }, { buildContext: async () => '' });
      const strategyText = topicsSvc.buildStrategyPlan({
        operationStrategy: { pillarMix: '栏目70%', formatMix: '口播', validationFocus: '多讲案例', phaseFocus: '先做对账系列', goalPeriod: 'SECRET_PERIOD', publishRhythmNote: 'SECRET_RHYTHM', publishFrequency: 'SECRET_FREQ', publishTimeSlots: 'SECRET_SLOT' },
      });
      check('W1 选题提示词注入内容创作策略 A 块（栏目/形式/阶段性重点/调整要求），不注入目标周期/发布节奏说明/发布频率/时段', strategyText.includes('栏目70%') && strategyText.includes('口播') && strategyText.includes('多讲案例') && strategyText.includes('先做对账系列') && !strategyText.includes('SECRET_PERIOD') && !strategyText.includes('SECRET_RHYTHM') && !strategyText.includes('SECRET_FREQ') && !strategyText.includes('SECRET_SLOT'), strategyText);
      const scriptsSvc = new ScriptsService(tx, mockCap, { resolveText: async () => '' }, { contextForAccount: async () => '' }, { phrasesForPrompt: async () => '' }, { buildContext: async () => '' });
      const sp = scriptsSvc.buildScriptPrompt('选题', '钩子', 'video_on_camera', {
        accountName: '__it_账号', platform: 'douyin', accountPositioning: '定位', targetAudience: '受众', personaStyle: '实在', contentCategory: '物流', recentPromotionGoals: '留资', complianceTaboos: '红线',
        differentiation: '差异字段', conversionGuide: '转化字段', appearanceBoundary: '出镜字段', competitionTrend: '竞争字段',
        operationStrategy: { pillarMix: '栏目A', formatMix: '口播', validationFocus: '要求B', phaseFocus: '阶段C', goalPeriod: 'SECRET_PERIOD', publishRhythmNote: 'SECRET_RHYTHM', publishFrequency: 'SECRET_FREQ', publishTimeSlots: 'SECRET_SLOT' },
      }, { clientName: '__it_客户', industry: '物流', businessProduct: '产品', coreSellingPoints: '卖点', complianceTaboos: '红线' }, '', undefined, '', '', '', '', '', '', '');
      check('W2 脚本提示词注入账号档案新字段与阶段性重点，不注入目标周期/发布节奏说明/发布频率/时段', sp.includes('差异字段') && sp.includes('转化字段') && sp.includes('出镜字段') && sp.includes('竞争字段') && sp.includes('阶段C') && !sp.includes('SECRET_PERIOD') && !sp.includes('SECRET_RHYTHM') && !sp.includes('SECRET_FREQ') && !sp.includes('SECRET_SLOT'), sp.slice(0, 300));

      throw rollback;
    });
  } catch (err) {
    if (err !== rollback) throw err;
  } finally {
    await client.end();
  }

  // ====================== 八、隔离性与源码守卫 ======================
  const checkSql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
  const after = (await checkSql`
    SELECT
      (SELECT count(*)::int FROM public.plans) plans,
      (SELECT count(*)::int FROM public.profile_migration_log) logs,
      (SELECT count(*)::int FROM public.profile_pending_diffs) diffs,
      (SELECT count(*)::int FROM public.persona_account_links) links,
      (SELECT count(*)::int FROM public.accounts) accounts,
      (SELECT count(*)::int FROM public.clients) clients,
      (SELECT count(*)::int FROM public.personas) personas
  `)[0];
  const afterPlans = JSON.stringify(await checkSql`SELECT id, account_id, title, goal, summary, is_active, stages, goal_breakdown, audience_platform, content_system, execution_review FROM public.plans ORDER BY id`);
  const scratchLeft = (await checkSql`SELECT count(*)::int c FROM information_schema.schemata WHERE schema_name = 'it_scratch'`)[0].c;
  await checkSql.end();
  check('I1 隔离性：正式库 plans / 迁移日志 / 待确认差异 / 人物关联 / 账号 / 客户 / 人物 数量与 plans 内容完全未变化，临时 schema 已回滚清理', JSON.stringify(before) === JSON.stringify(after) && beforePlans === afterPlans && scratchLeft === 0, JSON.stringify({ before, after, scratchLeft }));

  // ---- 源码守卫：独立立项方案已从运行链路移除，历史数据保留，人物志导航已取消 ----
  const exists = (p) => fs.existsSync(path.join(root, p));
  check('G1 独立立项方案前后端模块与入口已删除', !exists('server/modules/plans') && !exists('client/src/pages/plans') && !exists('client/src/components/plan-document') && !exists('client/src/api/plans.ts') && !exists('dist/server/modules/plans'));
  const appMod = fs.readFileSync(path.join(root, 'server/app.module.ts'), 'utf8');
  const apiIndex = fs.readFileSync(path.join(root, 'client/src/api/index.ts'), 'utf8');
  check('G2 后端不再注册 PlansModule，前端不再导出 plans API', !appMod.includes('PlansModule') && appMod.includes('ProfileModule') && apiIndex.includes("export * as profile from './profile'") && !apiIndex.includes("'./plans'"));
  const topicsSrc = fs.readFileSync(path.join(root, 'server/modules/topics/topics.service.ts'), 'utf8');
  const scriptsSrc = fs.readFileSync(path.join(root, 'server/modules/scripts/scripts.service.ts'), 'utf8');
  const promptGuard = (src) => !src.includes('modules/plans') && !src.includes('buildActivePlan') && !src.includes('生效立项方案') && !src.includes('publishFrequency') && !src.includes('publishTimeSlots') && !src.includes('goalPeriod') && !src.includes('publishRhythmNote') && src.includes('phaseFocus');
  check('G3 选题与脚本服务已移除对生效立项方案的运行时依赖，且提示词不再注入发布频率/时段/目标周期/发布节奏说明', promptGuard(topicsSrc) && promptGuard(scriptsSrc));
  const sharedSrc = fs.readFileSync(path.join(root, 'shared/api.interface.ts'), 'utf8');
  check('G4 共享接口不再暴露立项方案类型（Plan/PlanConversation 等），保留档案合并差异类型', !/interface Plan\b/.test(sharedSrc) && !sharedSrc.includes('PlanConversation') && !sharedSrc.includes('PlanStreamEvent') && sharedSrc.includes('ProfilePendingDiff'));
  const layoutSrc = fs.readFileSync(path.join(root, 'client/src/components/Layout.tsx'), 'utf8');
  check('G5 左侧导航已取消独立人物志入口（人物志归属客户项目统一管理）', !layoutSrc.includes('/knowledge/personas') && !layoutSrc.includes('人物志'));
  const accPage = fs.readFileSync(path.join(root, 'client/src/pages/accounts/AccountDetailPage.tsx'), 'utf8');
  const accPageGuard = accPage.includes("['profile', 'strategy', 'documents', 'knowledge']") && !accPage.includes('PlansWorkspace') && !accPage.includes('plansApi') && accPage.includes('差异化特点与信任背书') && accPage.includes('关联人物志') && accPage.includes('主要出镜') && accPage.includes('历史立项方案合并差异待确认') && accPage.includes('3. 资料文件') && accPage.includes('4. 账号知识库');
  check('G6 账号档案页仅保留 4 个标签页（无立项方案页），包含新字段/人物志关联/主要出镜/待确认差异处理', accPageGuard);
  const clientPage = fs.readFileSync(path.join(root, 'client/src/pages/clients/ClientDetailPage.tsx'), 'utf8');
  check('G7 客户项目详情已提供人物志入口（查看/新建）与待确认差异处理', clientPage.includes('人物志（该客户名下') && clientPage.includes('新建人物志') && clientPage.includes('历史立项方案合并差异待确认') && clientPage.includes('listPersonas(clientId)'));
  const personaPage = fs.readFileSync(path.join(root, 'client/src/pages/knowledge/personas/PersonaDetailPage.tsx'), 'utf8');
  check('G8 人物志详情可设置所属客户、按同客户过滤的账号绑定与主要出镜账号', personaPage.includes('所属客户项目') && personaPage.includes('主要出镜') && personaPage.includes('primaryAccountId') && personaPage.includes('/clients/'));
  const topicsPage = fs.readFileSync(path.join(root, 'client/src/pages/topics/index.tsx'), 'utf8');
  check('G9 选题页已移除生效立项方案提示与依赖，并提示排期规则不进入创作提示词', !topicsPage.includes('plansApi') && !topicsPage.includes('activeBasisPlan') && !topicsPage.includes('立项方案') && topicsPage.includes('发布频率与发布时间不进入创作提示词'));
  const schemaSrc = fs.readFileSync(path.join(root, 'server/database/schema.ts'), 'utf8');
  check('G10 历史 plans 表结构保留（不物理删除历史方案数据表），新增迁移 021/022 与档案合并模块存在', schemaSrc.includes('export const plans = pgTable("plans"') && schemaSrc.includes('profilePendingDiffs') && schemaSrc.includes('personaAccountLinks') && exists('server/database/migrations/021_merge_plans_into_profile.sql') && exists('server/database/migrations/022_persona_account_links.sql') && exists('server/modules/profile/profile.service.ts'));

  console.log(`\n===== 第二阶段隔离行为测试结果：${passed} 通过 / ${failures.length} 失败 =====`);
  if (failures.length) process.exitCode = 1;
})().catch((err) => {
  console.error('测试异常:', err);
  process.exitCode = 1;
});
