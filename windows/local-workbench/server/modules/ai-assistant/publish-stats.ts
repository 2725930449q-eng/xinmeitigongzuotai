/**
 * 发布统计统一口径（唯一实现）
 *
 * 规则：
 * 1) 一条「作品」= 同账号下一个作品组（无组时按主任务）（parent_id IS NULL）或一条独立的发布日历条目（publish_items）。
 * 2) 仅统计「真实发布成功」：
 *    - 主任务：存在任一平台子任务成功（success/published），或主任务本身（无子任务的老任务）为 success/published；
 *      取消（failure_reason 含「用户已取消」）、失败、待执行、执行中、待扫码、已排期（未到时间/未实际发出）都不计入作品，
 *      但计入任务状态分布中的对应类别。
 *    - 发布日历条目（无 source_task_id 或 source_task_id 已不存在的独立条目）：status='published' 才计入。
 *      若 source_task_id 指向已有主任务，则以主任务各平台子任务结果为准（避免同一作品被两处重复或口径不一致）。
 * 3) 平台发布次数 = 按「作品 × 平台」逐平台计数，只计该平台上实际成功（success/published）的平台：
 *    - 主任务有子任务：取子任务中 status IN ('success','published') 的平台（同一平台多次重试只算 1 次）；
 *    - 主任务无子任务：取主任务 platforms（回退 platform），且主任务必须为 success/published；
 *    - 独立日历条目：platform_status 存在时取其中 published/success 的平台；否则取 platforms 全部（视为已发布）。
 * 4) 演练任务（drill=true）单独计数，永不计入作品与平台次数。
 * 5) 取消（cancelled）的平台不计入发布次数；失败重试只按最终平台状态去重，不重复计数。
 * 6) 日期只取成功平台自身 finished_at 或独立日历 published_time；未知时间只列入历史，不能推算。
 *
 * 所有业务查询（AI 助手工具、脚本已发布判断、未发布脚本、最近未发布账号、内容储备、客户进度、
 * 发布指标等）都应使用这里的判定，保证口径一致。
 */

import { sql, type SQL } from 'drizzle-orm';

export interface UnifiedWork {
  /** 作品标识：主任务为 task:<id>，独立日历条目为 item:<id> */
  id: string;
  refId: string;
  kind: 'task' | 'item';
  accountId: string;
  title: string;
  /** 实际发布成功的平台（原始 platform 值，已去重） */
  platforms: string[];
  /** 作品发布时间（ISO） */
  publishedAt: Date | null;
  source: '发布任务' | '发布日历';
  scriptId: string | null;
  topicId: string | null;
}

export interface PublishStatsResult {
  works: UnifiedWork[];
  /** 仅包含缺少可靠时间的成功平台，独立于日期窗口。 */
  unknownTimeWorks: UnifiedWork[];
  platformCounts: Record<string, number>;
  taskQueueStats: Record<string, number>;
  publishItemStats: Record<string, number>;
  drillCount: number;
  unlinkedItems: number;
  cancelledTasks: number;
  /** 已实际发布成功但主任务不是 success 的部分成功作品数（子任务至少一个成功） */
  partialSuccessWorks: number;
}

export const QUEUE_STATUS_CN: Record<string, string> = {
  pending: '待执行',
  running: '执行中',
  pending_qr: '待扫码',
  success: '发布成功',
  failed: '发布失败',
  scheduled: '已排期',
  published: '已发布',
};

export const PUBLISH_ITEM_STATUS_CN: Record<string, string> = {
  draft: '草稿',
  pending_approval: '待审批',
  approved: '已审批',
  scheduled: '已排期',
  published: '已发布',
  failed: '发布失败',
  cancelled: '已取消',
};

const SUCCESS_STATUSES = new Set(['success', 'published']);

export function isSuccessStatus(status: unknown): boolean {
  return SUCCESS_STATUSES.has(String(status ?? ''));
}

export function isCancelledFailure(status: unknown, failureReason?: unknown): boolean {
  return String(status ?? '') === 'failed' && String(failureReason ?? '').includes('用户已取消');
}

export function isCancelledRow(row: { status?: unknown; failure_reason?: unknown; failureReason?: unknown }): boolean {
  const reason = row.failure_reason ?? row.failureReason ?? '';
  return row.status === 'cancelled' || isCancelledFailure(row.status, reason);
}

export function decodePlatformList(value: unknown): string[] {
  if (Array.isArray(value)) return Array.from(new Set(value.map(String).filter(Boolean)));
  const text = String(value ?? '').trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return Array.from(new Set(parsed.map(String).filter(Boolean)));
  } catch {
    /* 逗号分隔或单值 */
  }
  return Array.from(new Set(text.split(',').map((s) => s.trim()).filter(Boolean)));
}

function parsePlatformStatus(value: unknown): Record<string, string> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k) out[k] = String(v ?? '');
    }
    return out;
  }
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (k) out[k] = String(v ?? '');
        return out;
      }
    } catch {
      /* ignore */
    }
  }
  return value == null ? {} : { invalid: 'unknown' };
}

export interface RawQueueRow {
  id: string;
  account_id: string | null;
  work_group_id?: string | null;
  parent_id: string | null;
  platform: string | null;
  platforms: unknown;
  status: string | null;
  drill: boolean | null;
  script_id: string | null;
  topic_id?: string | null;
  title: string | null;
  failure_reason: string | null;
  finished_at: Date | string | null;
  scheduled_time?: Date | string | null;
  _created_at: Date | string | null;
}

export interface RawItemRow {
  id: string;
  account_id: string | null;
  script_id: string | null;
  topic_id: string | null;
  platforms: unknown;
  platform_status: unknown;
  status: string | null;
  source_task_id: string | null;
  published_time: Date | string | null;
  scheduled_time?: Date | string | null;
  _created_at: Date | string | null;
  _updated_at?: Date | string | null;
  display_title?: string | null;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * 纯函数核心：给出一组主任务（含全部主任务行，走子任务映射）和发布日历条目，计算统一发布统计。
 * 不访问数据库，便于测试与各查询复用。
 */
export function computePublishStatsFromRows(opts: {
  mainTasks: RawQueueRow[];
  childrenByParent: Map<string, RawQueueRow[]>;
  items: RawItemRow[];
  /** 日期范围过滤（按作品实际发布时间，左闭右开） */
  range?: { start: Date; endExclusive: Date } | null;
  /** 可选：只保留这些账号（用于按账号拆分/客户过滤） */
  accountIdFilter?: Set<string> | null;
}): PublishStatsResult {
  const { mainTasks, childrenByParent, items } = opts;
  const inRange = (d: Date | null): boolean => {
    if (!opts.range) return true;
    if (!d) return false;
    return d.getTime() >= opts.range.start.getTime() && d.getTime() < opts.range.endExclusive.getTime();
  };
  const accountOk = (id: string | null): boolean => {
    if (!opts.accountIdFilter) return true;
    return Boolean(id && opts.accountIdFilter.has(id));
  };

  const taskQueueStats: Record<string, number> = {};
  const publishItemStats: Record<string, number> = {};
  const platformCounts: Record<string, number> = {};
  let drillCount = 0, cancelledTasks = 0;
  const linked = new Set(mainTasks.map(t => t.id));
  for (const rows of childrenByParent.values()) for (const c of rows) linked.add(c.id);
  const intended = new Map<string, Set<string>>();
  const groups = new Map<string, { work: UnifiedWork; dates: Map<string, Date | null>; requested: Set<string> }>();
  function record(work: UnifiedWork, platform: string, requested: string[]) {
    if (!platform.trim() || platform === 'multi') return;
    let g = groups.get(work.id);
    if (!g) {
      g = { work, dates: new Map(), requested: new Set() };
      groups.set(work.id, g);
    }
    requested.forEach(p => g.requested.add(p));
    // 先按真实首次成功去重，再按平台时间筛选，跨日重试不能多记一次。
    const prev = g.dates.get(platform);
    if (!prev || (work.publishedAt && work.publishedAt < prev)) g.dates.set(platform, work.publishedAt);
  }
  for (const t of mainTasks) {
    if (!t.account_id || !accountOk(t.account_id)) continue;
    const cancelled = isCancelledRow(t);
    if (inRange(toDate(t.finished_at))) {
      if (t.drill) drillCount++;
      else {
        const label = cancelled ? '已取消' : QUEUE_STATUS_CN[t.status ?? ''] ?? t.status ?? '未知';
        taskQueueStats[label] = (taskQueueStats[label] ?? 0) + 1;
        if (cancelled) cancelledTasks++;
      }
    }
    if (t.drill) continue;
    const children = childrenByParent.get(t.id) ?? [];
    const requested = decodePlatformList(t.platforms);
    const rows = children.length ? children : (requested.length ? requested : [t.platform]).map(platform => ({ ...t, platform }));
    const id = t.work_group_id ? `group:${t.account_id}:${t.work_group_id}` : `task:${t.id}`;
    const priorTargets = intended.get(id) ?? new Set<string>();
    const targets = [...new Set([...requested, ...rows.filter(c => !c.drill && (!c.account_id || c.account_id === t.account_id)).map(c=>c.platform || ''), ...priorTargets].filter(p=>p && p !== 'multi'))];
    const groupTargets = intended.get(id) ?? new Set<string>();
    targets.forEach(p => groupTargets.add(p)); intended.set(id, groupTargets);
    for (const c of rows) {
      if (c.drill || (c.account_id && c.account_id !== t.account_id) || !isSuccessStatus(c.status) || !c.platform) continue;
      record({ id, refId:t.id, kind:'task',
        accountId:t.account_id, title:t.title || '未命名作品', platforms:[], publishedAt:toDate(c.finished_at),
        source:'发布任务', scriptId:t.script_id, topicId:t.topic_id ?? null }, c.platform.trim(), targets);
    }
  }
  for (const it of items) {
    if (!it.account_id || !accountOk(it.account_id)) continue;
    const date = toDate(it.published_time);
    if (inRange(date)) {
      const key = PUBLISH_ITEM_STATUS_CN[it.status ?? ''] ?? it.status ?? '未知';
      publishItemStats[key] = (publishItemStats[key] ?? 0) + 1;
    }
    if (it.status !== 'published' || (it.source_task_id && linked.has(it.source_task_id))) continue;
    const ps = parsePlatformStatus(it.platform_status);
    const requested = decodePlatformList(it.platforms);
    const keys = Object.keys(ps);
    for (const platform of keys.length ? keys.filter(p=>isSuccessStatus(ps[p])) : requested) {
      record({id:`item:${it.id}`, refId:it.id, kind:'item', accountId:it.account_id, title:it.display_title || '未命名作品',
        platforms:[], publishedAt:date, source:'发布日历', scriptId:it.script_id, topicId:it.topic_id}, platform, requested);
    }
  }
  const unknownTimeWorks: UnifiedWork[] = [];
  const works: UnifiedWork[] = [];
  let partialSuccessWorks = 0;
  for (const {work, dates, requested} of groups.values()) {
    const unknown = Array.from(dates).filter(([, date]) => !date).map(([platform]) => platform);
    if (unknown.length) unknownTimeWorks.push({ ...work, platforms: unknown, publishedAt: null });
    work.publishedAt = null;
    for (const [p, d] of dates) {
      if (!inRange(d)) continue;
      work.platforms.push(p);
      platformCounts[p] = (platformCounts[p] ?? 0) + 1;
      if (d && (!work.publishedAt || d > work.publishedAt)) work.publishedAt = d;
    }
    if (!work.platforms.length) continue;
    if ([...(intended.get(work.id) ?? requested)].some(p=>!dates.has(p))) partialSuccessWorks++;
    works.push(work);
  }
  works.sort((a,b)=>(b.publishedAt?.getTime() ?? 0)-(a.publishedAt?.getTime() ?? 0));
  return { works, unknownTimeWorks, platformCounts, taskQueueStats, publishItemStats, drillCount, cancelledTasks, partialSuccessWorks,
    unlinkedItems:works.filter(w=>w.kind==='item').length };
}

export async function loadUnifiedPublishStats(
  db: { execute: (query: SQL) => Promise<unknown> },
  opts: {
    accountIds: string[];
    range?: { start: Date; endExclusive: Date } | null;
    /** 只统计这些账号（默认使用 accountIds） */
  },
): Promise<PublishStatsResult> {
  const accountIds = Array.from(new Set(opts.accountIds.filter(Boolean)));
  if (accountIds.length === 0) {
    return {
      works: [], unknownTimeWorks: [],
      platformCounts: {},
      taskQueueStats: {},
      publishItemStats: {},
      drillCount: 0,
      unlinkedItems: 0,
      cancelledTasks: 0,
      partialSuccessWorks: 0,
    };
  }
  const idList = sql.join(accountIds.map((id) => sql`${id}::uuid`), sql`, `);
  const mainRes = await db.execute(sql`
    SELECT q.id, q.work_group_id, q.account_id, q.parent_id, q.platform, q.platforms, q.status, q.drill, q.script_id, q.topic_id,
           q.title, q.failure_reason, q.finished_at, q.scheduled_time, q._created_at
    FROM publish_task_queue q
    WHERE q.parent_id IS NULL AND q.account_id IN (${idList})
  `);
  const childRes = await db.execute(sql`
    SELECT c.id, c.account_id, c.parent_id, c.platform, c.platforms, c.status, c.drill, c.script_id, c.topic_id,
           c.title, c.failure_reason, c.finished_at, c.scheduled_time, c._created_at
    FROM publish_task_queue c
    WHERE c.parent_id IN (SELECT q.id FROM publish_task_queue q WHERE q.parent_id IS NULL AND q.account_id IN (${idList}))
  `);
  const itemRes = await db.execute(sql`
    SELECT p.id, p.account_id, p.script_id, p.topic_id, p.platforms, p.platform_status, p.status, p.source_task_id,
           p.published_time, p.scheduled_time, p._created_at, p._updated_at,
           COALESCE(NULLIF(s.title, ''), NULLIF(t.title, ''), '（未关联脚本/选题）') AS display_title
    FROM publish_items p
    LEFT JOIN scripts s ON s.id = p.script_id AND s.account_id = p.account_id
    LEFT JOIN topics t ON t.id = p.topic_id AND t.account_id = p.account_id
    WHERE p.account_id IN (${idList}) AND NOT EXISTS (SELECT 1 FROM publish_task_queue x WHERE x.id=p.source_task_id AND x.account_id IS DISTINCT FROM p.account_id)
  `);
  const arr = (r: unknown): RawQueueRow[] => {
    if (Array.isArray(r)) return r as RawQueueRow[];
    if (r && typeof r === 'object' && Array.isArray((r as { rows?: unknown[] }).rows)) return (r as { rows: RawQueueRow[] }).rows;
    return [];
  };
  const childrenByParent = new Map<string, RawQueueRow[]>();
  for (const c of arr(childRes)) {
    const pid = c.parent_id ? String(c.parent_id) : '';
    if (!pid) continue;
    const list = childrenByParent.get(pid) ?? [];
    list.push(c);
    childrenByParent.set(pid, list);
  }
  return computePublishStatsFromRows({
    mainTasks: arr(mainRes),
    childrenByParent,
    items: arr(itemRes) as unknown as RawItemRow[],
    range: opts.range ?? null,
    accountIdFilter: new Set(accountIds),
  });
}

/**
 * 统一 SQL 片段：脚本（或任务）已被实际成功发布的判定，供各查询的 EXISTS / 计数复用。
 * 口径：存在任一真实（非演练）主任务，其某个平台子任务成功、或主任务自身 success/published 且（无子任务或子任务成功）；
 * 或者存在独立发布日历条目 status='published'（且没有被主任务代表/或无 source_task_id）。
 *
 * 返回 SQL，参数为 scriptId（sql 表达式，如 sql`s.id`）。
 */
export function scriptHasRealPublishSql(scriptIdExpr: SQL, account: SQL = sql`s.account_id`): SQL {
  return sql`(EXISTS (SELECT 1 FROM publish_task_queue pq WHERE pq.script_id=${scriptIdExpr}
    AND pq.account_id=${account} AND pq.parent_id IS NULL AND NOT pq.drill AND ${taskHasRealSuccessSql(sql`pq.id`)})
    OR EXISTS (SELECT 1 FROM publish_items pi WHERE pi.script_id=${scriptIdExpr} AND pi.account_id=${account}
      AND pi.status='published' AND NOT EXISTS (SELECT 1 FROM publish_task_queue src WHERE src.id=pi.source_task_id AND src.account_id=pi.account_id)
      AND (CASE WHEN COALESCE(pi.platform_status::jsonb,'{}'::jsonb)='{}'::jsonb THEN EXISTS (SELECT 1 FROM jsonb_array_elements_text(to_jsonb(pi.platforms)) p WHERE trim(p) NOT IN ('','multi')) WHEN jsonb_typeof(pi.platform_status::jsonb)<>'object' THEN false
      ELSE EXISTS (SELECT 1 FROM jsonb_each_text(pi.platform_status::jsonb) ps WHERE trim(ps.key) NOT IN ('','multi') AND ps.value IN ('success','published')) END)))`;
}

export function taskHasRealSuccessSql(taskIdExpr: SQL): SQL {
  return sql`EXISTS (SELECT 1 FROM publish_task_queue pt WHERE pt.id=${taskIdExpr} AND NOT pt.drill AND (
    EXISTS (SELECT 1 FROM publish_task_queue pc WHERE pc.parent_id=pt.id AND NOT pc.drill
      AND (pc.account_id IS NULL OR pc.account_id=pt.account_id) AND pc.status IN ('success','published') AND trim(pc.platform) NOT IN ('','multi'))
    OR (pt.status IN ('success','published') AND (CASE WHEN coalesce(jsonb_array_length(to_jsonb(pt.platforms)),0)>0 THEN EXISTS (SELECT 1 FROM jsonb_array_elements_text(to_jsonb(pt.platforms)) p WHERE trim(p) NOT IN ('','multi')) ELSE trim(pt.platform) NOT IN ('','multi') END) AND NOT EXISTS (SELECT 1 FROM publish_task_queue child WHERE child.parent_id=pt.id))))`;
}
