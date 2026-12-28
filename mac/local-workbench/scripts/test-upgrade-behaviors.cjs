#!/usr/bin/env node
'use strict';

/**
 * 本轮升级行为测试（隔离）：真实 PostgreSQL + 临时表 + 事务回滚，绝不触碰/写入真实业务数据，
 * 也不入队到真实执行队列（全程只在回滚事务内的临时表里执行）。
 *
 * 覆盖：
 *  A. 选题标题文字标准化（全半角/空格标点/大小写/数字小数点/有意义符号）
 *  B. 发布排期规则日期计算（每 N 天连续跨月跨年、每日 N 条、每周指定星期、每周 N 条、生效日前不生成）
 *  C. 排期槽位 + 作品分发组联动（需排期→待发布/发布中→部分失败→重试→全成功→已发布）
 *  D. 多平台作品分发：一条作品一次排期多平台，只建 1 个作品分发组 + 每平台 1 个子任务；
 *     idempotencyKey 重复提交不重复建任务；取消后恢复未满足提醒；额外发布不抵消排期需求
 *  E. 重试只重置失败平台，已成功平台不重复；取消平台状态独立记为 cancelled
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
if (!process.env.DATABASE_URL) {
  console.error('缺少 DATABASE_URL，无法运行升级行为测试');
  process.exit(1);
}
const host = new URL(process.env.DATABASE_URL).hostname;
assert(['localhost', '127.0.0.1', '[::1]'].includes(host), '测试仅允许连接本地数据库');

const root = path.join(__dirname, '..');
const { TopicsService } = require(path.join(root, 'dist/server/modules/topics/topics.service.js'));
const { PublishScheduleService } = require(path.join(root, 'dist/server/modules/publish-schedule/publish-schedule.service.js'));
const { PublishTaskQueueService } = require(path.join(root, 'dist/server/modules/publish-task-queue/publish-task-queue.service.js'));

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

const norm = (s) => TopicsService.prototype.normalizeTopicTitle.call({}, s);

// ---------- A. 标题文字标准化 ----------
check('A1 仅标点差异判为同标题（问号/空白）', norm('为什么传统企业老板用不好AI？') === norm('为什么传统企业老板用不好AI'));
check('A2 仅空格差异判为同标题', norm('  AI  副业 变现 ') === norm('AI副业变现'));
check('A3 全角半角与大小写归一', norm('ＡＩ 副业，变现！') === norm('ai副业变现'));
check('A4 同主题不同表达不误判', norm('传统企业老板为什么用不好AI？') !== norm('为什么传统企业老板用不好AI？'));
check('A5 同主题不同切入不误判', norm('传统企业老板使用AI的三个误区') !== norm('为什么传统企业老板用不好AI？'));
check('A6 数字 3.5 与 35 不误判', norm('3.5万成本的副业') !== norm('35万成本的副业'));
check('A7 小数点保留', norm('3.5万') !== norm('3.5') && norm('3.5万') === norm('3.5 万'));
check('A8 有意义符号 % + 区分', norm('利润率提升100%') !== norm('利润率提升100') && norm('A+B') !== norm('AB'));

// ---------- B. 排期日期计算 ----------
const sched = new PublishScheduleService(null);
const compute = (rule, from, to) => sched.computeDates(rule, from, to);
const datesOf = (list) => list.map((x) => x.date);

const every2 = compute({ mode: 'interval_days', intervalDays: 2, intervalCount: 1, effectiveDate: '2026-12-01' }, '2026-12-01', '2026-12-30');
check('B1 每2天一条：12/1起30天=15条作品需求', every2.length === 15 && every2[0].date === '2026-12-01' && every2[14].date === '2026-12-29', JSON.stringify(every2.map((x) => x.date)));
check('B2 每2天一条：每日期数量 1', every2.every((x) => x.count === 1));

const crossMonth = compute({ mode: 'interval_days', intervalDays: 2, intervalCount: 1, effectiveDate: '2026-01-30' }, '2026-01-30', '2026-02-05');
check('B3 每2天一条跨月/跨年连续计算（不重新起算）', JSON.stringify(datesOf(crossMonth)) === JSON.stringify(['2026-01-30', '2026-02-01', '2026-02-03', '2026-02-05']), JSON.stringify(datesOf(crossMonth)));
const leap = compute({ mode: 'interval_days', intervalDays: 2, intervalCount: 1, effectiveDate: '2024-02-28' }, '2024-02-28', '2024-03-03');
check('B4 闰年 2/29 连续计算', JSON.stringify(datesOf(leap)) === JSON.stringify(['2024-02-28', '2024-03-01', '2024-03-03']), JSON.stringify(datesOf(leap)));
const beforeEff = compute({ mode: 'interval_days', intervalDays: 2, intervalCount: 1, effectiveDate: '2026-12-10' }, '2026-12-01', '2026-12-09');
check('B5 生效日期之前不生成需求', beforeEff.length === 0);
const fromBefore = compute({ mode: 'daily_count', dailyCount: 2, effectiveDate: '2026-12-10' }, '2026-12-08', '2026-12-12');
check('B6 每日N条从生效日开始且生效日前无欠量', fromBefore.length === 3 && fromBefore[0].date === '2026-12-10' && fromBefore.every((x) => x.count === 2), JSON.stringify(fromBefore));
const weeklyDays = compute({ mode: 'weekly_days', weeklyDays: [1, 3, 5], intervalCount: 1, effectiveDate: '2026-12-01' }, '2026-12-01', '2026-12-07');
check('B7 每周指定星期（一三五）', JSON.stringify(datesOf(weeklyDays)) === JSON.stringify(['2026-12-02', '2026-12-04', '2026-12-07']), JSON.stringify(datesOf(weeklyDays)));
const weeklyCount = compute({ mode: 'weekly_count', weeklyCount: 3, effectiveDate: '2026-12-01' }, '2026-12-01', '2026-12-07');
check('B8 每周N条均匀分布合计=3', weeklyCount.reduce((s, x) => s + x.count, 0) === 3, JSON.stringify(weeklyCount));
const weeklyExec = compute({ mode: 'weekly_count', weeklyCount: 3, weeklyExecDays: [1, 5], effectiveDate: '2026-12-01' }, '2026-12-01', '2026-12-07');
check('B9 每周N条按指定执行日分布合计=3且只在周一/周五', weeklyExec.reduce((s, x) => s + x.count, 0) === 3 && weeklyExec.every((x) => [1, 5].includes(new Date(`${x.date}T00:00:00Z`).getUTCDay() === 0 ? 7 : new Date(`${x.date}T00:00:00Z`).getUTCDay())), JSON.stringify(weeklyExec));

// ---------- C/D/E. 真实数据库临时表 + 事务回滚 ----------
const client = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
const tables = [
  'clients',
  'accounts',
  'account_login_status',
  'publish_task_queue',
  'publish_task_logs',
  'publish_work_groups',
  'publish_items',
  'publish_schedule_skips',
  'scripts',
];
const rollback = new Error('intentional-test-rollback');

(async () => {
  const before = await client`SELECT count(*)::int AS c FROM public.publish_task_queue`;
  const beforeItems = await client`SELECT count(*)::int AS c FROM public.publish_items`;
  try {
    await drizzle(client).transaction(async (tx) => {
      for (const t of tables) {
        await tx.execute(sql.raw(`CREATE TEMP TABLE ${t} (LIKE public.${t} INCLUDING ALL) ON COMMIT DROP`));
      }
      await tx.execute(sql.raw('SET LOCAL search_path = pg_temp, public'));

      const accRows = await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, publish_rule)
        VALUES ('__it_排期账号', '定位', '物流', '口播', '货主', '', '', '', '', '', '', '', '', '', '合规红线',
          ${JSON.stringify({ mode: 'daily_count', dailyCount: 1, timeSlots: ['18:00'], effectiveDate: '2026-04-01', platforms: ['douyin', 'shipinhao'], reminderEnabled: true, paused: false })}::jsonb)
        RETURNING id`);
      const accountId = accRows[0].id;
      for (const p of ['douyin', 'shipinhao']) {
        await tx.execute(sql`
          INSERT INTO account_login_status (account_id, platform, status)
          VALUES (${accountId}, ${p}, 'logged_in')`);
      }

      const scheduleSvc = new PublishScheduleService(tx);
      const queueSvc = new PublishTaskQueueService(tx);

      // 初始：4/1 需排期，2 个平台 = 1 条作品需求 / 2 次平台需求
      let slots = (await scheduleSvc.listSlots({ from: '2026-04-01', to: '2026-04-02', accountId })).slots;
      check('C1 每日1条规则：4/1-4/2 共2条作品需求', slots.length === 2, JSON.stringify(slots));
      check('C2 需排期槽位默认 derivedStatus=needs_schedule 且平台=账号规则平台', slots[0].derivedStatus === 'needs_schedule' && slots[0].platforms.length === 2);

      // 跳过 / 撤销跳过
      await scheduleSvc.skip({ accountId, date: '2026-04-02', slotIndex: 0 });
      slots = (await scheduleSvc.listSlots({ from: '2026-04-02', to: '2026-04-02', accountId })).slots;
      check('C3 手动跳过单次排期 → skipped', slots[0].derivedStatus === 'skipped' && slots[0].skipped === true);
      await scheduleSvc.unskip({ accountId, date: '2026-04-02', slotIndex: 0 });
      slots = (await scheduleSvc.listSlots({ from: '2026-04-02', to: '2026-04-02', accountId })).slots;
      check('C4 撤销跳过 → 恢复 needs_schedule', slots[0].derivedStatus === 'needs_schedule' && slots[0].skipped === false);

      // 创建正式任务（排期槽位 4/1）
      const created = await queueSvc.createBatch({
        accountId,
        platforms: ['douyin', 'shipinhao'],
        title: '测试作品A',
        videoPath: '/tmp/__it_never_exists.mp4',
        visibility: 'public',
        scheduledTime: '2026-04-01T18:00',
        scheduleDate: '2026-04-01',
        scheduleSlotIndex: 0,
        idempotencyKey: 'it-k1',
      });
      const mainId = created.id;
      const children0 = created.children || [];
      check('D1 一条作品多平台：只建 1 个主任务 + 2 个平台子任务，视频号先抖音后', children0.length === 2 && children0[0].platform === 'shipinhao' && children0[1].platform === 'douyin');
      const groupRows = await tx.execute(sql`
        SELECT id, task_id, is_extra, create_key FROM publish_work_groups WHERE task_id = ${mainId}`);
      check('D2 写入 1 个作品分发组并绑定主任务/槽位', groupRows.length === 1 && groupRows[0].is_extra === false);
      const slotDate = await tx.execute(sql`SELECT slot_date::text AS d, slot_index FROM publish_work_groups WHERE task_id = ${mainId}`);
      check('D3 分发组记录排期日期与槽位', slotDate[0].d === '2026-04-01' && slotDate[0].slot_index === 0);

      // 幂等重复提交
      const again = await queueSvc.createBatch({
        accountId,
        platforms: ['douyin', 'shipinhao'],
        title: '测试作品A',
        videoPath: '/tmp/__it_never_exists.mp4',
        visibility: 'public',
        scheduledTime: '2026-04-01T18:00',
        scheduleDate: '2026-04-01',
        scheduleSlotIndex: 0,
        idempotencyKey: 'it-k1',
      });
      const qCount = await tx.execute(sql`SELECT count(*)::int AS c FROM publish_task_queue`);
      check('D4 同一 idempotencyKey 重复提交返回同一任务且不产生重复任务', again.id === mainId && qCount[0].c === 3, JSON.stringify(qCount));

      // 槽位联动：任务创建后需求被覆盖 → in_progress
      slots = (await scheduleSvc.listSlots({ from: '2026-04-01', to: '2026-04-01', accountId })).slots;
      check('C5 创建正式任务后同槽位不再显示需排期（in_progress）', slots[0].derivedStatus === 'in_progress' && !slots[0].skipped && Boolean(slots[0].taskId), JSON.stringify(slots[0]));

      // 即使手动标记跳过，已有正式任务不被覆盖成 skipped
      await scheduleSvc.skip({ accountId, date: '2026-04-01', slotIndex: 0 });
      slots = (await scheduleSvc.listSlots({ from: '2026-04-01', to: '2026-04-01', accountId })).slots;
      check('C6 已有正式任务时跳过标记不覆盖真实进度', slots[0].derivedStatus === 'in_progress');
      await scheduleSvc.unskip({ accountId, date: '2026-04-01', slotIndex: 0 });

      // 平台独立状态：视频号成功、抖音失败 → 部分成功（平台状态独立保留）
      const childRows = await tx.execute(sql`
        SELECT id, platform FROM publish_task_queue WHERE parent_id = ${mainId}`);
      const ship = childRows.find((c) => c.platform === 'shipinhao');
      const dy = childRows.find((c) => c.platform === 'douyin');
      await tx.execute(sql`UPDATE publish_task_queue SET status = 'success', finished_at = now() WHERE id = ${ship.id}`);
      await tx.execute(sql`UPDATE publish_task_queue SET status = 'failed', failure_reason = '上传超时', finished_at = now() WHERE id = ${dy.id}`);
      await queueSvc.syncParentAfterChild(mainId);

      slots = (await scheduleSvc.listSlots({ from: '2026-04-01', to: '2026-04-01', accountId })).slots;
      check('C7 视频号成功+抖音失败 → 作品级 partial（部分成功），平台状态独立', slots[0].derivedStatus === 'partial' && slots[0].platformStatus.shipinhao === 'success' && slots[0].platformStatus.douyin === 'failed', JSON.stringify(slots[0].platformStatus));
      let items = await tx.execute(sql`SELECT id, status, platforms, platform_status FROM publish_items WHERE source_task_id = ${mainId}`);
      check('D5 仅回写 1 条发布记录且平台独立状态正确', items.length === 1 && items[0].platform_status.shipinhao === 'success' && items[0].platform_status.douyin === 'failed' && items[0].status === 'published', JSON.stringify(items));

      // 重试：只重置失败平台（抖音），视频号保持 success 不重复发布
      try {
        await queueSvc.retry(mainId);
      } catch (err) {
        // 重试接口在非失败状态下会报错；此时应能成功
        check('E0 重试不应抛错', false, String(err));
      }
      const afterRetry = await tx.execute(sql`SELECT platform, status FROM publish_task_queue WHERE parent_id = ${mainId}`);
      const mapRetry = Object.fromEntries(afterRetry.map((r) => [r.platform, r.status]));
      check('E1 重试只重置失败平台，已成功平台保持不变', mapRetry.shipinhao === 'success' && mapRetry.douyin === 'pending', JSON.stringify(mapRetry));
      const parentAfterRetry = await tx.execute(sql`SELECT status FROM publish_task_queue WHERE id = ${mainId}`);
      check('E2 重试后主任务回到 pending', parentAfterRetry[0].status === 'pending');
      // 重复点击重试：已无失败平台时不再重发已成功平台
      let retryErr = '';
      try {
        await queueSvc.retry(mainId);
      } catch (err) {
        retryErr = String(err.message || err);
      }
      check('E3 已成功平台不重复发布，无失败平台时重试被拒绝', retryErr.includes('没有失败') || retryErr.includes('无需重试'), retryErr);

      // 平台补齐：抖音成功 → 全平台成功 → 已发布
      await tx.execute(sql`UPDATE publish_task_queue SET status = 'success', finished_at = now() WHERE id = ${dy.id}`);
      await queueSvc.syncParentAfterChild(mainId);
      slots = (await scheduleSvc.listSlots({ from: '2026-04-01', to: '2026-04-01', accountId })).slots;
      check('C8 两平台均成功 → 作品级 published', slots[0].derivedStatus === 'published' && slots[0].platformStatus.douyin === 'success' && slots[0].platformStatus.shipinhao === 'success', JSON.stringify(slots[0]));
      items = await tx.execute(sql`SELECT id, status, platform_status, published_time FROM publish_items WHERE source_task_id = ${mainId}`);
      check('D6 状态回写不产生重复发布记录（仍 1 条）', items.length === 1 && items[0].status === 'published' && items[0].platform_status.douyin === 'success' && items[0].published_time !== null);

      // 取消任务 → 恢复未满足提醒；取消的平台状态记为 cancelled
      const task2 = await queueSvc.createBatch({
        accountId,
        platforms: ['douyin', 'shipinhao'],
        title: '测试作品B',
        videoPath: '/tmp/__it_never_exists2.mp4',
        visibility: 'public',
        scheduledTime: '2026-04-02T18:00',
        scheduleDate: '2026-04-02',
        scheduleSlotIndex: 0,
        idempotencyKey: 'it-k2',
      });
      await queueSvc.cancel(task2.id);
      slots = (await scheduleSvc.listSlots({ from: '2026-04-02', to: '2026-04-02', accountId })).slots;
      check('C9 取消正式任务后恢复需排期提醒（同平台不残留已覆盖）', slots[0].derivedStatus === 'needs_schedule' && Object.keys(slots[0].platformStatus).length === 0, JSON.stringify(slots[0]));
      const cancelItems = await tx.execute(sql`SELECT status, platform_status FROM publish_items WHERE source_task_id = ${task2.id}`);
      check('E4 取消任务平台独立状态=已取消，作品状态=cancelled', cancelItems.length === 1 && cancelItems[0].status === 'cancelled' && cancelItems[0].platform_status.douyin === 'cancelled' && cancelItems[0].platform_status.shipinhao === 'cancelled', JSON.stringify(cancelItems));

      // 额外发布（非排期）不抵消其他日期需求
      const extra = await queueSvc.createBatch({
        accountId,
        platforms: ['douyin'],
        title: '额外临时作品',
        videoPath: '/tmp/__it_never_exists3.mp4',
        visibility: 'public',
      });
      const extraGroup = await tx.execute(sql`SELECT is_extra, slot_date FROM publish_work_groups WHERE task_id = ${extra.id}`);
      check('D7 主动新增（无排期）标记为额外发布，不占用计划内槽位', extraGroup.length === 1 && extraGroup[0].is_extra === true && extraGroup[0].slot_date === null);
      slots = (await scheduleSvc.listSlots({ from: '2026-04-02', to: '2026-04-02', accountId })).slots;
      check('D8 额外发布不抵消其他日期需排期需求', slots[0].derivedStatus === 'needs_schedule');

      throw rollback;
    });
  } catch (err) {
    if (err !== rollback) throw err;
  } finally {
    await client.end();
  }
  const after = await postgres(process.env.DATABASE_URL, { max: 1 });
  const c1 = await after`SELECT count(*)::int AS c FROM public.publish_task_queue`;
  const c2 = await after`SELECT count(*)::int AS c FROM public.publish_items`;
  await after.end();
  check('隔离性：公共 publish_task_queue / publish_items 行数未变化', c1[0].c === before[0].c && c2[0].c === beforeItems[0].c);

  console.log(`\n===== 升级行为测试结果：${passed} 通过 / ${failures.length} 失败 =====`);
  if (failures.length) process.exitCode = 1;
})().catch((err) => {
  console.error('测试异常:', err);
  process.exitCode = 1;
});
