import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  accounts,
  clients,
  publishScheduleSkips,
  publishTaskQueue,
  publishWorkGroups,
} from '@server/database/schema';
import type {
  AccountPublishRule,
  Platform,
  PublishScheduleSlot,
} from '@shared/api.interface';
import { decodeAccountPlatforms } from '@shared/account-platforms';

/** 中国标准时间（UTC+8）自然日字符串 YYYY-MM-DD */
export function chinaDateString(d: Date): string {
  const t = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  return t.toISOString().slice(0, 10);
}

function parseYmd(s: string): Date {
  const [y, m, d] = s.split('-').map((v) => Number(v));
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(ymdStr: string, days: number): string {
  const d = parseYmd(ymdStr);
  d.setUTCDate(d.getUTCDate() + days);
  return ymd(d);
}

/** ISO 星期：1=周一 … 7=周日 */
function isoWeekday(ymdStr: string): number {
  const day = parseYmd(ymdStr).getUTCDay(); // 0=Sun
  return day === 0 ? 7 : day;
}

function diffDays(a: string, b: string): number {
  return Math.round((parseYmd(a).getTime() - parseYmd(b).getTime()) / 86400000);
}

export interface VirtualSlot {
  accountId: string;
  clientId?: string;
  accountName?: string;
  clientName?: string;
  date: string;
  slotIndex: number;
  time?: string;
  platforms: Platform[];
  skipped: boolean;
  effectiveDate?: string;
  derivedStatus: 'needs_schedule' | 'scheduled' | 'in_progress' | 'published' | 'partial' | 'failed' | 'skipped';
  platformStatus: Record<string, string>;
  workGroupId?: string;
  taskId?: string;
  title?: string;
  scriptId?: string;
  topicId?: string;
  isExtra?: boolean;
}

@Injectable()
export class PublishScheduleService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /** 按账号结构化发布规则，生成某自然日区间内的虚拟排期需求（不创建真实任务） */
  private computeDates(rule: AccountPublishRule, from: string, to: string): Array<{ date: string; count: number }> {
    if (!rule.mode || !rule.effectiveDate) return [];
    const eff = rule.effectiveDate;
    if (to < eff) return [];
    const start = from < eff ? eff : from;
    const out: Array<{ date: string; count: number }> = [];

    if (rule.mode === 'daily_count') {
      let cur = start;
      while (cur <= to) {
        out.push({ date: cur, count: Math.max(1, rule.dailyCount ?? 1) });
        cur = addDays(cur, 1);
      }
      return out;
    }

    if (rule.mode === 'interval_days') {
      const interval = Math.max(1, rule.intervalDays ?? 2);
      const count = Math.max(1, rule.intervalCount ?? 1);
      // 从生效日期连续计算，跨月跨年不重新起算
      const offset = Math.max(0, Math.ceil(diffDays(start, eff) / interval));
      let cur = addDays(eff, offset * interval);
      while (cur <= to) {
        out.push({ date: cur, count });
        cur = addDays(cur, interval);
      }
      return out;
    }

    if (rule.mode === 'weekly_days') {
      const days = rule.weeklyDays?.length ? rule.weeklyDays : [];
      if (days.length === 0) return [];
      let cur = start;
      while (cur <= to) {
        if (days.includes(isoWeekday(cur))) {
          out.push({ date: cur, count: Math.max(1, rule.intervalCount ?? 1) });
        }
        cur = addDays(cur, 1);
      }
      return out;
    }

    if (rule.mode === 'weekly_count') {
      const total = Math.max(1, rule.weeklyCount ?? 1);
      // 明确执行日期优先；否则按周一到周日均匀分布
      let dayCounts: Record<number, number> = {};
      if (rule.weeklyExecDays?.length) {
        const picked = rule.weeklyExecDays.slice(0, Math.min(total, rule.weeklyExecDays.length));
        for (const d of picked) dayCounts[d] = 1;
        // 若指定天数少于总量，剩余量放在执行日上
        if (total > picked.length && picked.length > 0) {
          dayCounts[picked[0]] = 1 + (total - picked.length);
        }
      } else {
        const base = Math.floor(total / 7);
        const rem = total % 7;
        for (let d = 1; d <= 7; d += 1) {
          dayCounts[d] = base + (d <= rem ? 1 : 0);
        }
        // 每周总量少于 7 时：只落在前 N 天（周一往前）
        if (total < 7) {
          dayCounts = {};
          for (let d = 1; d <= total; d += 1) dayCounts[d] = 1;
        }
      }
      let cur = start;
      while (cur <= to) {
        const wd = isoWeekday(cur);
        const c = dayCounts[wd] ?? 0;
        if (c > 0) out.push({ date: cur, count: c });
        cur = addDays(cur, 1);
      }
      return out;
    }

    return out;
  }

  /** 虚拟排期槽位 + 实际任务/作品分发组关联 + 跳过状态 */
  async listSlots(params: {
    from: string;
    to: string;
    accountId?: string;
    clientId?: string;
  }): Promise<{ slots: VirtualSlot[]; accounts: Array<{ id: string; accountName: string; clientName?: string; rule: AccountPublishRule; platforms: Platform[] }> }> {
    const { from, to } = params;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      throw new BadRequestException('from/to 须为 YYYY-MM-DD');
    }
    if (from > to) throw new BadRequestException('起始日期不能晚于结束日期');

    const conditions = [];
    if (params.accountId) conditions.push(eq(accounts.id, params.accountId));
    if (params.clientId) conditions.push(eq(accounts.clientId, params.clientId));
    const accountRows = await this.db
      .select({
        id: accounts.id,
        accountName: accounts.accountName,
        clientId: accounts.clientId,
        platform: accounts.platform,
        publishRule: accounts.publishRule,
        clientName: clients.clientName,
      })
      .from(accounts)
      .leftJoin(clients, eq(accounts.clientId, clients.id))
      .where(conditions.length ? and(...conditions) : undefined);

    if (accountRows.length === 0) return { slots: [], accounts: [] };

    const accountIds = accountRows.map((a) => a.id);
    const accountMap = new Map(accountRows.map((a) => [a.id, a]));

    const skipRows = await this.db
      .select()
      .from(publishScheduleSkips)
      .where(and(
        inArray(publishScheduleSkips.accountId, accountIds),
        sql`${publishScheduleSkips.slotDate} >= ${from}`,
        sql`${publishScheduleSkips.slotDate} <= ${to}`,
      ));
    const skipSet = new Set(skipRows.map((s) => `${s.accountId}|${String(s.slotDate).slice(0, 10)}|${s.slotIndex}`));

    // 作品分发组（排期槽位绑定的真实任务）
    const groupRows = await this.db
      .select()
      .from(publishWorkGroups)
      .where(and(
        inArray(publishWorkGroups.accountId, accountIds),
        sql`${publishWorkGroups.slotDate} >= ${from}`,
        sql`${publishWorkGroups.slotDate} <= ${to}`,
        eq(publishWorkGroups.isExtra, false),
      ));
    const groupsBySlot = new Map<string, typeof groupRows>();
    for (const g of groupRows) {
      if (!g.slotDate || !g.taskId) continue;
      const k = `${g.accountId}|${String(g.slotDate).slice(0, 10)}|${g.slotIndex}`;
      const arr = groupsBySlot.get(k) ?? [];
      arr.push(g);
      groupsBySlot.set(k, arr);
    }

    const taskIds = groupRows.map((g) => g.taskId).filter((id): id is string => Boolean(id));
    const childRows = taskIds.length
      ? await this.db
        .select({
          id: publishTaskQueue.id,
          parentId: publishTaskQueue.parentId,
          platform: publishTaskQueue.platform,
          status: publishTaskQueue.status,
          title: publishTaskQueue.title,
          scriptId: publishTaskQueue.scriptId,
          topicId: publishTaskQueue.topicId,
          failureReason: publishTaskQueue.failureReason,
          scheduledTime: publishTaskQueue.scheduledTime,
        })
        .from(publishTaskQueue)
        .where(inArray(publishTaskQueue.parentId, taskIds))
      : [];
    const childrenByParent = new Map<string, typeof childRows>();
    for (const c of childRows) {
      if (!c.parentId) continue;
      const arr = childrenByParent.get(c.parentId) ?? [];
      arr.push(c);
      childrenByParent.set(c.parentId, arr);
    }

    const slots: VirtualSlot[] = [];
    for (const acc of accountRows) {
      const rule = (acc.publishRule && typeof acc.publishRule === 'object'
        ? acc.publishRule
        : {}) as AccountPublishRule;
      if (!rule.mode || !rule.effectiveDate) continue;
      if (rule.paused) continue;
      if (rule.reminderEnabled === false) continue;
      const rulePlatforms = (rule.platforms && rule.platforms.length
        ? rule.platforms
        : decodeAccountPlatforms(acc.platform)) as Platform[];
      const dates = this.computeDates(rule, from, to);

      for (const { date, count } of dates) {
        for (let i = 0; i < count; i += 1) {
          const key = `${acc.id}|${date}|${i}`;
          const skipped = skipSet.has(key);
          const time = rule.timeSlots?.length ? rule.timeSlots[i % rule.timeSlots.length] : undefined;
          const groups = groupsBySlot.get(key) ?? [];
          const platformStatus: Record<string, string> = {};
          let anyFailed = false;
          let anyInProgress = false;
          let anyPublished = false;
          let anyScheduled = false;
          let taskId: string | undefined;
          let title: string | undefined;
          let workGroupId: string | undefined;

          // 多个作品分发组（同一槽位多作品）取最新；每个平台匹配对应任务状态
          for (const g of groups) {
            if (!g.taskId) continue;
            const children = (childrenByParent.get(g.taskId) ?? []);
            const relevant = children.length > 0
              ? children
              : await this.db
                .select({
                  id: publishTaskQueue.id,
                  parentId: publishTaskQueue.parentId,
                  platform: publishTaskQueue.platform,
                  status: publishTaskQueue.status,
                  title: publishTaskQueue.title,
                  scriptId: publishTaskQueue.scriptId,
                  topicId: publishTaskQueue.topicId,
                  failureReason: publishTaskQueue.failureReason,
                  scheduledTime: publishTaskQueue.scheduledTime,
                })
                .from(publishTaskQueue)
                .where(eq(publishTaskQueue.id, g.taskId));
            for (const c of relevant) {
              const canceled = c.status === 'failed' && (c.failureReason ?? '').includes('用户已取消');
              const st = canceled ? 'cancelled' : c.status;
              // 已取消的平台视为「未安排」，由日历恢复为需排期提醒，避免占用需求
              if (st === 'cancelled') continue;
              platformStatus[c.platform] = st;
              taskId = g.taskId;
              workGroupId = g.id;
              title = c.title || g.title;
              if (st === 'failed') anyFailed = true;
              else if (st === 'pending' || st === 'running' || st === 'pending_qr') anyInProgress = true;
              else if (st === 'published' || st === 'success') anyPublished = true;
              else if (st === 'scheduled') anyScheduled = true;
            }
          }

          const coveredCount = Object.keys(platformStatus).length;
          const anyCovered = coveredCount > 0;
          const allCovered = rulePlatforms.every((p) => Boolean(platformStatus[p]));
          let derivedStatus: VirtualSlot['derivedStatus'];
          if (!anyCovered) derivedStatus = skipped ? 'skipped' : 'needs_schedule';
          else if (anyFailed && anyPublished) derivedStatus = 'partial';
          else if (anyFailed) derivedStatus = 'failed';
          else if (!allCovered) derivedStatus = 'partial';
          else if (anyPublished && (anyInProgress || anyScheduled)) derivedStatus = 'partial';
          else if (anyInProgress) derivedStatus = 'in_progress';
          else if (anyPublished) derivedStatus = 'published';
          else if (anyScheduled) derivedStatus = 'scheduled';
          else derivedStatus = 'scheduled';

          slots.push({
            accountId: acc.id,
            clientId: acc.clientId ?? undefined,
            clientName: acc.clientName ?? undefined,
            accountName: acc.accountName,
            date,
            slotIndex: i,
            time,
            platforms: rulePlatforms,
            skipped,
            effectiveDate: rule.effectiveDate,
            derivedStatus,
            platformStatus,
            workGroupId,
            taskId,
            title,
          });
        }
      }
    }

    slots.sort((a, b) => a.date.localeCompare(b.date) || a.time?.localeCompare(b.time ?? '') || 0 || a.slotIndex - b.slotIndex);
    const mappedAccounts = accountRows.map((a) => ({
      id: a.id,
      accountName: a.accountName,
      clientName: a.clientName ?? undefined,
      rule: (a.publishRule && typeof a.publishRule === 'object' ? a.publishRule : {}) as AccountPublishRule,
      platforms: decodeAccountPlatforms(a.platform) as Platform[],
    }));
    return { slots, accounts: mappedAccounts };
  }

  async skip(params: { accountId: string; date: string; slotIndex?: number }): Promise<{ ok: true }> {
    if (!params.accountId || !/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
      throw new BadRequestException('参数不完整');
    }
    const acc = await this.db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, params.accountId)).limit(1);
    if (acc.length === 0) throw new NotFoundException('账号不存在');
    await this.db
      .insert(publishScheduleSkips)
      .values({ accountId: params.accountId, slotDate: params.date, slotIndex: params.slotIndex ?? 0 })
      .onConflictDoNothing();
    return { ok: true };
  }

  async unskip(params: { accountId: string; date: string; slotIndex?: number }): Promise<{ ok: true }> {
    if (!params.accountId || !/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
      throw new BadRequestException('参数不完整');
    }
    await this.db
      .delete(publishScheduleSkips)
      .where(and(
        eq(publishScheduleSkips.accountId, params.accountId),
        eq(publishScheduleSkips.slotDate, params.date),
        eq(publishScheduleSkips.slotIndex, params.slotIndex ?? 0),
      ));
    return { ok: true };
  }
}
