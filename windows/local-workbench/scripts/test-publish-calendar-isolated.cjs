#!/usr/bin/env node
'use strict';

/**
 * 第一阶段第三项：发布排期与日历隔离验证（13 项）
 * - 后端：真实 PostgreSQL 临时表 + 事务回滚 + 绝不调用真实外部发布；仅分发到本地任务队列临时表。
 * - 前端：读取 client/src/pages/publish/index.tsx 源码做结构/逻辑断言（不修改任何正式数据）。
 *
 * 覆盖：
 *  1. 30 天每 2 天一条共 15 条作品需求
 *  2. 同一作品分发抖音+视频号共 30 次平台发布（15 作品 × 2 平台）
 *  3. 同一作品两平台独立记录状态（视频号成功 / 抖音失败）
 *  4. 一平台成功一平台失败：只重试失败平台，不重复创建成功平台任务
 *  5. 重复提交同一幂等键不重复创建任务
 *  6. 虚拟需排期提醒不自动创建真实发布任务
 *  7. 修改发布规则后正确重算未来提醒
 *  8. 跨月跨年、生效日前后计算正确
 *  9. 项目/账号/平台筛选联动正确（前端源码逻辑 + 后端 clientId/accountId 过滤）
 * 10. 同一天大量作品折叠与展开（前端源码：折叠上限 + 抽屉全量渲染）
 * 11. 4周/5周/6周月份显示（前端 getMonthDays 实际函数求值）
 * 12. 风景横幅 9 张图片、轮播间隔 12 秒
 * 13. 确认无圣诞节营销残留文案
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
const host = new URL(process.env.DATABASE_URL).hostname;
if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) {
  console.error('仅允许连接本地数据库');
  process.exit(1);
}

const root = path.join(__dirname, '..');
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

const publishPage = fs.readFileSync(path.join(root, 'client/src/pages/publish/index.tsx'), 'utf8');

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
const rollback = new Error('intentional-publish-calendar-rollback');

(async () => {
  const client = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
  const before = (await client`
    SELECT
      (SELECT count(*)::int FROM public.publish_task_queue) q,
      (SELECT count(*)::int FROM public.publish_items) i,
      (SELECT count(*)::int FROM public.accounts) a
  `)[0];

  try {
    await drizzle(client).transaction(async (tx) => {
      for (const t of tables) {
        await tx.execute(sql.raw(`CREATE TEMP TABLE ${t} (LIKE public.${t} INCLUDING ALL) ON COMMIT DROP`));
      }
      await tx.execute(sql.raw('SET LOCAL search_path = pg_temp, public'));
      // 临时表内重建与迁移等价的唯一索引（幂等键 / 排期跳过）
      await tx.execute(sql.raw('CREATE UNIQUE INDEX IF NOT EXISTS uniq_tmp_pwg_create_key ON publish_work_groups(create_key) WHERE create_key IS NOT NULL'));

      // 两个客户：客户A（账号1、账号2），客户B（账号3）
      const cA = (await tx.execute(sql`INSERT INTO clients (client_name, industry, business_product, target_audience, core_selling_points, recent_promotion_goals, budget_resources, compliance_taboos, contact_person, remark, current_situation, target_result, client_thoughts) VALUES ('__it_项目A', '物流', '跨境物流', '货主', '时效', '', '', '', '', '', '', '', '') RETURNING id`))[0].id;
      const cB = (await tx.execute(sql`INSERT INTO clients (client_name, industry, business_product, target_audience, core_selling_points, recent_promotion_goals, budget_resources, compliance_taboos, contact_person, remark, current_situation, target_result, client_thoughts) VALUES ('__it_项目B', '餐饮', '收银系统', '店主', '对账', '', '', '', '', '', '', '', '') RETURNING id`))[0].id;

      const ruleEvery2 = {
        mode: 'interval_days', intervalDays: 2, intervalCount: 1,
        effectiveDate: '2026-12-01', timeSlots: ['18:30'], platforms: ['douyin', 'shipinhao'],
        reminderEnabled: true, paused: false,
      };
      const acc1 = (await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, publish_rule)
        VALUES ('__it_排期号1', '定位', '物流', '口播', '货主', '', '', '', '', '', '', '', '', '', '', ${cA}, ${JSON.stringify(ruleEvery2)}::jsonb)
        RETURNING id`))[0].id;
      const acc2 = (await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, publish_rule)
        VALUES ('__it_排期号2', '定位', '物流', '口播', '货主', '', '', '', '', '', '', '', '', '', '', ${cA}, ${JSON.stringify({ ...ruleEvery2, effectiveDate: '2026-12-05' })}::jsonb)
        RETURNING id`))[0].id;
      const acc3 = (await tx.execute(sql`
        INSERT INTO accounts (account_name, account_positioning, content_category, content_type_focus, target_audience, remark, update_frequency, persona_style, historical_hits, competitor_accounts, ai_topic_suggestions, recent_promotion_goals, target_result, client_thoughts, compliance_taboos, client_id, publish_rule)
        VALUES ('__it_排期号3', '定位', '餐饮', '口播', '店主', '', '', '', '', '', '', '', '', '', '', ${cB}, ${JSON.stringify({ ...ruleEvery2, platforms: ['douyin'] })}::jsonb)
        RETURNING id`))[0].id;
      for (const [acc, p] of [[acc1, 'douyin'], [acc1, 'shipinhao'], [acc2, 'douyin'], [acc2, 'shipinhao'], [acc3, 'douyin']]) {
        await tx.execute(sql`INSERT INTO account_login_status (account_id, platform, status) VALUES (${acc}, ${p}, 'logged_in')`);
      }

      const scheduleSvc = new PublishScheduleService(tx);
      const queueSvc = new PublishTaskQueueService(tx);

      // ===== 1 & 6：30 天每2天一条 = 15 条作品需求；虚拟提醒不创建真实任务 =====
      const qBefore = (await tx.execute(sql`SELECT count(*)::int AS c FROM publish_task_queue WHERE account_id = ${acc1}`))[0].c;
      const slots0 = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-30', accountId: acc1 })).slots;
      check('1 30天每2天一条共 15 条作品需求（12/1 起至 12/29 每 2 天 1 条）', slots0.length === 15 && slots0[0].date === '2026-12-01' && slots0[14].date === '2026-12-29' && slots0.every((s) => s.derivedStatus === 'needs_schedule') && slots0.every((s) => s.slotIndex === 0), JSON.stringify(slots0.map((s) => s.date)));
      const qAfterVirtual = (await tx.execute(sql`SELECT count(*)::int AS c FROM publish_task_queue WHERE account_id = ${acc1}`))[0].c;
      const groupsAfterVirtual = (await tx.execute(sql`SELECT count(*)::int AS c FROM publish_work_groups WHERE account_id = ${acc1}`))[0].c;
      check('6 虚拟需排期提醒不自动创建真实发布任务/分发组（队列与分发组仍为 0）', qBefore === 0 && qAfterVirtual === 0 && groupsAfterVirtual === 0, JSON.stringify({ qBefore, qAfterVirtual, groupsAfterVirtual }));

      // 每槽位 2 个平台 → 30 次平台发布需求
      const platformNeeds = slots0.reduce((sum, s) => sum + s.platforms.length, 0);
      check('2 15 条作品 × 2 平台 = 30 次平台发布需求（作品数与平台次数区分）', platformNeeds === 30 && slots0.every((s) => s.platforms.join(',') === 'douyin,shipinhao'), `needs=${platformNeeds}`);

      // 为全部 15 个槽位创建作品分发任务（一作品多平台）
      const created = [];
      for (let i = 0; i < slots0.length; i += 1) {
        const s = slots0[i];
        const task = await queueSvc.createBatch({
          accountId: acc1,
          platforms: ['douyin', 'shipinhao'],
          title: `__it_30天作品_${i + 1}`,
          videoPath: `/tmp/__it_never_exists_${i + 1}.mp4`,
          visibility: 'public',
          scheduledTime: `${s.date}T${s.time || '18:30'}`,
          scheduleDate: s.date,
          scheduleSlotIndex: 0,
          idempotencyKey: `it-30d-${i + 1}`,
        });
        created.push(task);
      }
      const mainCount = (await tx.execute(sql`SELECT count(*)::int AS c FROM publish_task_queue WHERE account_id = ${acc1} AND parent_id IS NULL`))[0].c;
      const childCount = (await tx.execute(sql`SELECT count(*)::int AS c FROM publish_task_queue WHERE account_id = ${acc1} AND parent_id IS NOT NULL`))[0].c;
      check('2b 15 次任务创建只产生 15 个主任务 + 30 个平台子任务（共 45 行）', created.length === 15 && mainCount === 15 && childCount === 30, JSON.stringify({ mainCount, childCount }));

      // 槽位状态：全部 in_progress（已安排未完成）
      const slots1 = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-30', accountId: acc1 })).slots;
      check('2c 15 个槽位全部被对应作品任务覆盖，不再显示需排期', slots1.length === 15 && slots1.every((s) => s.derivedStatus === 'in_progress' && s.taskId && s.platforms.length === 2), JSON.stringify(slots1.map((s) => s.derivedStatus)));

      // ===== 3 & 4：两平台独立状态 + 只重试失败平台、不重复创建成功平台任务 =====
      const t1 = created[0];
      const children1 = (await tx.execute(sql`SELECT id, platform, status FROM publish_task_queue WHERE parent_id = ${t1.id}`));
      const ship1 = children1.find((c) => c.platform === 'shipinhao');
      const dy1 = children1.find((c) => c.platform === 'douyin');
      await tx.execute(sql`UPDATE publish_task_queue SET status = 'success', finished_at = now() WHERE id = ${ship1.id}`);
      await tx.execute(sql`UPDATE publish_task_queue SET status = 'failed', failure_reason = '上传超时', finished_at = now() WHERE id = ${dy1.id}`);
      await queueSvc.syncParentAfterChild(t1.id);

      let slotDay1 = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-01', accountId: acc1 })).slots[0];
      const itemsDay1 = await tx.execute(sql`SELECT id, status, platform_status FROM publish_items WHERE source_task_id = ${t1.id}`);
      check('3 同一作品两平台独立记录状态：视频号 success / 抖音 failed，作品级 partial', slotDay1.derivedStatus === 'partial' && slotDay1.platformStatus.shipinhao === 'success' && slotDay1.platformStatus.douyin === 'failed' && itemsDay1.length === 1 && itemsDay1[0].platform_status.shipinhao === 'success' && itemsDay1[0].platform_status.douyin === 'failed', JSON.stringify({ slot: slotDay1.platformStatus, items: itemsDay1.map((r) => r.platform_status) }));

      // 统计：同一作品跨平台不重复计作品数
      const worksCount = slots1.length;
      const platformPublishCount = slots1.reduce((sum, s) => sum + Object.keys(s.platformStatus || {}).length, 0);
      check('3b 同一作品跨平台不重复计作品数（作品 15 条，平台状态位 30 个）', worksCount === 15 && platformPublishCount === 30, JSON.stringify({ worksCount, platformPublishCount }));

      // 重试：只重置抖音；视频号保持 success；不新建任务
      const qRowsBeforeRetry = (await tx.execute(sql`SELECT count(*)::int AS c FROM publish_task_queue WHERE account_id = ${acc1}`))[0].c;
      await queueSvc.retry(t1.id);
      const afterRetry = await tx.execute(sql`SELECT id, platform, status FROM publish_task_queue WHERE parent_id = ${t1.id} ORDER BY platform`);
      const mapRetry = Object.fromEntries(afterRetry.map((r) => [r.platform, r.status]));
      const qRowsAfterRetry = (await tx.execute(sql`SELECT count(*)::int AS c FROM publish_task_queue WHERE account_id = ${acc1}`))[0].c;
      const shipRowAfter = afterRetry.find((r) => r.platform === 'shipinhao');
      check('4 一平台成功一平台失败：只重试失败平台（抖音→pending，视频号保持 success）', mapRetry.shipinhao === 'success' && mapRetry.douyin === 'pending' && shipRowAfter.id === ship1.id, JSON.stringify(mapRetry));
      check('4b 重试不重复创建成功平台任务（队列总行数不变且视频号子任务仍为同一 id）', qRowsAfterRetry === qRowsBeforeRetry && shipRowAfter.id === ship1.id, JSON.stringify({ qRowsBeforeRetry, qRowsAfterRetry }));

      // ===== 5：重复提交同一幂等键不重复创建任务 =====
      const again = await queueSvc.createBatch({
        accountId: acc1, platforms: ['douyin', 'shipinhao'], title: '__it_30天作品_1',
        videoPath: '/tmp/__it_never_exists_1.mp4', visibility: 'public',
        scheduledTime: '2026-12-01T18:30', scheduleDate: '2026-12-01', scheduleSlotIndex: 0,
        idempotencyKey: 'it-30d-1',
      });
      const qAfterAgain = (await tx.execute(sql`SELECT count(*)::int AS c FROM publish_task_queue WHERE account_id = ${acc1}`))[0].c;
      check('5 同一幂等键重复提交返回同一任务、不重复建任务', again.id === t1.id && qAfterAgain === qRowsBeforeRetry, JSON.stringify({ same: again.id === t1.id, qAfterAgain }));

      // ===== 7：修改发布规则后正确重算未来提醒 =====
      // 7a 改为每日 1 条：12/1-12/07 应由 4 个槽位（12/1,3,5,7）变为 7 个
      await tx.execute(sql`UPDATE accounts SET publish_rule = ${JSON.stringify({ ...ruleEvery2, mode: 'daily_count', dailyCount: 1, effectiveDate: '2026-12-01' })}::jsonb WHERE id = ${acc1}`);
      let slotsNew = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-07', accountId: acc1 })).slots;
      check('7a 规则改为每日 1 条后，12/1-12/7 未来提醒重算为 7 条（含未建任务的新增日期 12/2、12/4、12/6）', slotsNew.length === 7 && slotsNew.filter((s) => s.derivedStatus === 'needs_schedule').length === 3 && slotsNew.every((s) => s.platforms.length === 2), JSON.stringify(slotsNew.map((s) => `${s.date}:${s.derivedStatus}`)));
      // 7b 改为每周指定星期（周一、周三）：12/1-12/07 中 2026-12-02 周三、2026-12-07 周一
      await tx.execute(sql`UPDATE accounts SET publish_rule = ${JSON.stringify({ ...ruleEvery2, mode: 'weekly_days', weeklyDays: [1, 3], intervalCount: 1 })}::jsonb WHERE id = ${acc1}`);
      slotsNew = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-13', accountId: acc1 })).slots;
      const wdDates = slotsNew.map((s) => s.date);
      check('7b 规则改为每周一/周三后正确重算（12/2、12/7、12/9、12/14 之外的窗口内仅这些日期）', JSON.stringify(wdDates) === JSON.stringify(['2026-12-02', '2026-12-07', '2026-12-09']), JSON.stringify(wdDates));
      // 7c 关闭提醒（paused）后不再生成提醒
      await tx.execute(sql`UPDATE accounts SET publish_rule = ${JSON.stringify({ ...ruleEvery2, paused: true })}::jsonb WHERE id = ${acc1}`);
      slotsNew = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-07', accountId: acc1 })).slots;
      check('7c 规则暂停后未来提醒清空（不残留旧提醒）', slotsNew.length === 0, JSON.stringify(slotsNew));
      // 恢复原规则，供后续跨年测试
      await tx.execute(sql`UPDATE accounts SET publish_rule = ${JSON.stringify(ruleEvery2)}::jsonb WHERE id = ${acc1}`);

      // ===== 8：跨月跨年、生效日前后计算正确 =====
      const crossYearRule = { mode: 'interval_days', intervalDays: 2, intervalCount: 1, effectiveDate: '2026-12-26', timeSlots: ['09:00'], platforms: ['douyin'], reminderEnabled: true };
      await tx.execute(sql`UPDATE accounts SET publish_rule = ${JSON.stringify(crossYearRule)}::jsonb WHERE id = ${acc3}`);
      const beforeEff = (await scheduleSvc.listSlots({ from: '2026-12-20', to: '2026-12-25', accountId: acc3 })).slots;
      const cross = (await scheduleSvc.listSlots({ from: '2026-12-20', to: '2027-01-06', accountId: acc3 })).slots;
      const crossDates = cross.map((s) => s.date);
      check('8a 生效日之前不生成提醒', beforeEff.length === 0, JSON.stringify(beforeEff.map((s) => s.date)));
      check('8b 跨月跨年连续计算（12/26 起每 2 天：12/26,28,30,1/1,1/3,1/5）', JSON.stringify(crossDates) === JSON.stringify(['2026-12-26', '2026-12-28', '2026-12-30', '2027-01-01', '2027-01-03', '2027-01-05']), JSON.stringify(crossDates));
      // 生效日在窗口中间：窗口从生效日前开始也只从生效日起算
      await tx.execute(sql`UPDATE accounts SET publish_rule = ${JSON.stringify({ ...crossYearRule, effectiveDate: '2026-12-29' })}::jsonb WHERE id = ${acc3}`);
      const midEff = (await scheduleSvc.listSlots({ from: '2026-12-25', to: '2027-01-03', accountId: acc3 })).slots;
      check('8c 生效日落在窗口中间时从生效日开始计算（12/29,31,1/2）', JSON.stringify(midEff.map((s) => s.date)) === JSON.stringify(['2026-12-29', '2026-12-31', '2027-01-02']), JSON.stringify(midEff.map((s) => s.date)));
      // 跨年窗口覆盖两个年份的月份显示（前端 getMonthDays 12月/1月分别 5 周）
      await tx.execute(sql`UPDATE accounts SET publish_rule = ${JSON.stringify(ruleEvery2)}::jsonb WHERE id = ${acc3}`);

      // ===== 9：项目/账号/平台筛选联动（后端 clientId/accountId 过滤 + 前端源码逻辑） =====
      const byAcc1 = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-07', accountId: acc1 })).slots;
      const byAcc2 = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-07', accountId: acc2 })).slots;
      const byClientA = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-07', clientId: cA })).slots;
      const byClientB = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-07', clientId: cB })).slots;
      const allRange = (await scheduleSvc.listSlots({ from: '2026-12-01', to: '2026-12-07' })).slots;
      check('9a 后端按账号筛选只返回该账号槽位', byAcc1.length === 4 && byAcc1.every((s) => s.accountId === acc1) && byAcc2.length === 2 && byAcc2.every((s) => s.accountId === acc2), JSON.stringify({ a1: byAcc1.length, a2: byAcc2.length }));
      check('9b 后端按项目筛选返回该项目下全部账号槽位（项目A=账号1 4 + 账号2 2 = 6，项目B=账号3 4），全量为 10', byClientA.length === 6 && byClientA.every((s) => s.clientId === cA) && byClientB.length === 4 && byClientB.every((s) => s.clientId === cB) && allRange.length === 10, JSON.stringify({ A: byClientA.length, B: byClientB.length, all: allRange.length }));

      // 前端筛选联动源码断言
      check('9c 前端项目筛选后账号选项仅保留该项目下账号，且不属于新项目的已选账号被清空', /if \(projectFilter && a\.clientId !== projectFilter\) return;/.test(publishPage) && /if \(!belongs\) setAccountFilter\(''\)/.test(publishPage));
      check('9d 前端作品卡统一按项目/账号/平台/状态四层筛选（月历/列表/统计共用 filteredCards）', /if \(projectFilter && card\.projectId !== projectFilter\) return false;/.test(publishPage) && /if \(accountFilter && card\.accountId !== accountFilter\) return false;/.test(publishPage) && /if \(platformFilter && !card\.platforms\.includes\(platformFilter as Platform\)\) return false;/.test(publishPage) && /if \(statusFilter && card\.status !== statusFilter\) return false;/.test(publishPage));
      check('9e 前端平台筛选可选全部平台 + 各平台，选中后 platforms 包含该平台的卡片才显示', /value=\{platformFilter \|\| ALL_VALUE\}/.test(publishPage) && /PLATFORMS\.map\(\(p\) => \(/.test(publishPage));

      throw rollback;
    });
  } catch (err) {
    if (err !== rollback) throw err;
  } finally {
    await client.end();
  }

  // ===== 10 & 11 & 12 & 13：前端源码与函数求值验证 =====
  // 11 4/5/6 周月份显示：从源码提取 getMonthDays 实际函数并求值
  {
    const fnMatch = publishPage.match(/function getMonthDays\(year: number, month: number\): Date\[\] \{[\s\S]*?\n\}/);
    check('11a 源码中可定位 getMonthDays 函数', Boolean(fnMatch));
    if (fnMatch) {
      // 去类型注解后用 new Function 求值
      const js = fnMatch[0]
        .replace(/function getMonthDays\(year: number, month: number\): Date\[\]/, 'function getMonthDays(year, month)')
        .replace(/const days: Date\[\] = \[\];/, 'const days = [];');
      let getMonthDays;
      try {
        getMonthDays = new Function(`${js}; return getMonthDays;`)();
      } catch (e) {
        console.log('getMonthDays 求值失败：', e.message);
      }
      if (getMonthDays) {
        const w4 = getMonthDays(2026, 1); // 2026-02
        const w5 = getMonthDays(2026, 2); // 2026-03
        const w6 = getMonthDays(2026, 4); // 2026-05
        const w5dec = getMonthDays(2026, 11); // 2026-12
        const w6jan27 = getMonthDays(2027, 0); // 2027-01
        check('11b 4 周月份（2026-02，2/1 为周日）显示 28 格 = 4 行，从 2026-02-01 开始到 2026-02-28', w4.length === 28 && w4[0].getDay() === 0 && w4[0].getMonth() === 1 && w4[0].getDate() === 1 && w4[27].getDate() === 28, JSON.stringify({ len: w4.length, first: w4[0].toISOString().slice(0, 10), last: w4[27].toISOString().slice(0, 10) }));
        check('11c 5 周月份（2026-03、2026-12）显示 35 格 = 5 行', w5.length === 35 && w5dec.length === 35, JSON.stringify({ m3: w5.length, m12: w5dec.length }));
        check('11d 6 周月份（2026-05、2027-01）显示 42 格 = 6 行', w6.length === 42 && w6jan27.length === 42, JSON.stringify({ m5: w6.length, jan27: w6jan27.length }));
        check('11e 网格按周对齐：每行 7 天、周日为首列、跨月补齐首尾日期连续', w4.every((d, i) => i === 0 || (d.getTime() - w4[i - 1].getTime()) / 86400000 === 1) && w6.length % 7 === 0 && w6[0].getDay() === 0 && w6jan27[0].getDay() === 0);
        const localYmd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        check('11f 跨年月份（2026-12 尾格补 2027-01-01/02，2027-01 首格补 2026-12-27 周日）正确跨年', w5dec[33].getFullYear() === 2027 && w5dec[33].getMonth() === 0 && w5dec[33].getDate() === 1 && w6jan27[0].getFullYear() === 2026 && w6jan27[0].getMonth() === 11 && w6jan27[0].getDate() === 27 && w6jan27[0].getDay() === 0, JSON.stringify({ decTail: [localYmd(w5dec[33]), localYmd(w5dec[34])], janHead: localYmd(w6jan27[0]) }));
      }
    }
  }

  // 10 同一天大量作品折叠与展开
  {
    const hasCollapse = /const maxVisible = total > 3 \? 2 : 3;/.test(publishPage);
    const hasExtraBtn = publishPage.includes('extra > 0 && (') && publishPage.includes('+{extra} 条 · 查看全部');
    const drawerMapsAll = /cards\.map\(\(card\) => \([\s\S]{0,600}data-testid="day-detail-card"/.test(publishPage);
    const showsTotal = /\{total\} 条/.test(publishPage);
    check('10a 同一天超过 3 条时仅显示 2 条 + 「+N 条·查看全部」，未超限时最多显示 3 条', hasCollapse && hasExtraBtn, JSON.stringify({ hasCollapse, hasExtraBtn }));
    check('10b 点击「查看全部」或整格打开单日详情抽屉，抽屉全量渲染所有排期卡并可看到卡片数/目标平台次数', drawerMapsAll && /排期卡 \{cards\.length\} 条 · 目标平台 \{platformCount\} 个次/.test(publishPage));
  }

  // 12 风景横幅 9 张图片、轮播间隔 12 秒
  {
    const imports = publishPage.match(/import scenery\d+ from '@client\/src\/assets\/publish-banners\/scenery-\d+\.jpg';/g) || [];
    const bannerEntries = publishPage.match(/\{ src: scenery\d+, alt: '风景横幅 \d+', position: 'center \d+%' \}/g) || [];
    const bannerDir = path.join(root, 'client/src/assets/publish-banners');
    const files = fs.existsSync(bannerDir) ? fs.readdirSync(bannerDir).filter((f) => /^scenery-\d+\.jpg$/.test(f)) : [];
    check('12a 风景横幅导入 9 张图片、配置 9 条轮播项且 9 个文件存在', imports.length === 9 && bannerEntries.length === 9 && files.length === 9, JSON.stringify({ imports: imports.length, entries: bannerEntries.length, files: files.length }));
    check('12b 轮播间隔为 12 秒（BANNER_INTERVAL_MS = 12_000 且定时器使用该常量）', /const BANNER_INTERVAL_MS = 12_000;/.test(publishPage) && /window\.setInterval\(\(\) => \{[\s\S]{0,160}\}, BANNER_INTERVAL_MS\);/.test(publishPage));
    check('12c 轮播支持暂停/上一张/下一张、悬停暂停、页面不可见暂停、减少动态效果', /setUserPaused\(\(v\) => !v\)/.test(publishPage) && /onMouseEnter=\{\(\) => setHovering\(true\)\}/.test(publishPage) && /visibilitychange/.test(publishPage) && /prefers-reduced-motion: reduce/.test(publishPage));
    check('12d 横幅控制条仅图标按钮，不叠加营销文案', /data-testid="publish-scenery-banner"/.test(publishPage) && /仅图标按钮，不叠加营销文案/.test(publishPage) && /aria-label="上一张横幅"/.test(publishPage));
  }

  // 13 无圣诞节营销残留文案（扫描前端与后端源码/构建产物文案关键词）
  {
    const banned = ['圣诞', '平安夜', '姜饼', '麋鹿', '雪橇', 'Merry Christmas', 'merry christmas', 'Santa Claus', 'Christmas', 'christmas', 'Xmas', 'xmas'];
    const scanDirs = [path.join(root, 'client/src'), path.join(root, 'server')];
    const hits = [];
    const walk = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name === 'node_modules' || ent.name === 'dist') continue;
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(p);
        else if (/\.(ts|tsx|css|json|html|js)$/.test(ent.name)) {
          const txt = fs.readFileSync(p, 'utf8');
          for (const k of banned) {
            if (txt.includes(k)) hits.push(`${path.relative(root, p)}:${k}`);
          }
        }
      }
    };
    for (const d of scanDirs) walk(d);
    check('13 前端与后端源码中无圣诞节营销残留文案（圣诞/平安夜/圣诞树/麋鹿/Merry Christmas 等 0 命中）', hits.length === 0, JSON.stringify(hits.slice(0, 10)));
  }

  const checkSql = postgres(process.env.DATABASE_URL, { max: 1 });
  const after = (await checkSql`
    SELECT
      (SELECT count(*)::int FROM public.publish_task_queue) q,
      (SELECT count(*)::int FROM public.publish_items) i,
      (SELECT count(*)::int FROM public.accounts) a
  `)[0];
  await checkSql.end();
  check('隔离性：真实库 publish_task_queue / publish_items / accounts 数量完全未变化', JSON.stringify(before) === JSON.stringify(after), JSON.stringify({ before, after }));

  console.log(`\n===== 发布排期与日历隔离验证结果：${passed} 通过 / ${failures.length} 失败 =====`);
  if (failures.length) process.exitCode = 1;
})().catch((err) => {
  console.error('测试异常:', err);
  process.exitCode = 1;
});
