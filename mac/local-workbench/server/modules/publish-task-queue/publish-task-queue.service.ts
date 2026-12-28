import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { realProjectRoot, probeLogin } from './agent-launcher';
import { and, asc, count, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { sep, resolve } from 'node:path';
import type {
  AccountLoginStatus as AccountLoginStatusType,
  AccountLoginStatusListResponse,
  PublishTaskLogItem,
  PublishTaskQueueItem,
  PublishTaskQueueListResponse,
  TaskQueuePlatform,
} from '@shared/api.interface';
import {
  TASK_QUEUE_STATUSES,
} from '@shared/api.interface';
import {
  accountLoginStatus,
  accounts,
  clients,
  publishItems,
  publishTaskLogs,
  publishTaskQueue,
  publishWorkGroups,
  scripts,
} from '@server/database/schema';
import {
  ClaimPublishTaskDto,
  CreatePublishTaskBatchDto,
  CreatePublishTaskDto,
  LoginStatusQueryDto,
  PublishTaskQueueQueryDto,
  ReportLoginStatusDto,
  UpdatePublishTaskResultDto,
} from './publish-task-queue.dto';

/** 原生 SQL 中 claim 返回行的类型 */
interface ClaimedTaskRow extends Record<string, unknown> {
  id: string;
  account_id: string | null;
  platform: string;
  video_path: string;
  title: string;
  description: string;
  hashtags: string[] | null;
  visibility: string;
  scheduled_time: string | null;
  status: string;
  result: unknown;
  failure_reason: string | null;
  _created_at: string;
  _updated_at: string;
  account_name: string | null;
  client_id: string | null;
  client_name: string | null;
}

/** 把前端传来的定时时间规范化：空串、空白、非法值一律返回 null。 */
/** 标签列是 varchar(50)[]，这里把前端传的字符串拆开、去重、限长，避免超长报错。 */
function normalizeHashtags(input?: string[] | null): string[] {
  const MAX_LEN = 50;
  const MAX_COUNT = 30;
  const out: string[] = [];
  const seen = new Set<string>();

  for (const raw of input ?? []) {
    if (typeof raw !== 'string') continue;
    // 支持 "#a #b" / "a,b" / "a、b" 等写法
    for (const piece of raw.split(/[\s,，、;；#＃]+/)) {
      const tag = piece.trim();
      if (!tag) continue;
      const clipped = tag.length > MAX_LEN ? tag.slice(0, MAX_LEN) : tag;
      const key = clipped.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clipped);
      if (out.length >= MAX_COUNT) return out;
    }
  }
  return out;
}

function toScheduledTime(value?: string | null): Date | null {
  const raw = (value ?? '').trim();
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

@Injectable()
export class PublishTaskQueueService {
  private readonly logger = new Logger(PublishTaskQueueService.name);

  /** 任务列表/详情的统一列集合，避免两处 select 漂移。 */
  private readonly taskColumns = {
    id: publishTaskQueue.id,
    accountId: publishTaskQueue.accountId,
    platform: publishTaskQueue.platform,
    platforms: publishTaskQueue.platforms,
    parentId: publishTaskQueue.parentId,
    topicId: publishTaskQueue.topicId,
    scriptId: publishTaskQueue.scriptId,
    drill: publishTaskQueue.drill,
    attempts: publishTaskQueue.attempts,
    startedAt: publishTaskQueue.startedAt,
    finishedAt: publishTaskQueue.finishedAt,
    videoPath: publishTaskQueue.videoPath,
    title: publishTaskQueue.title,
    description: publishTaskQueue.description,
    hashtags: publishTaskQueue.hashtags,
    visibility: publishTaskQueue.visibility,
    scheduledTime: publishTaskQueue.scheduledTime,
    status: publishTaskQueue.status,
    result: publishTaskQueue.result,
    failureReason: publishTaskQueue.failureReason,
    createdAt: publishTaskQueue.createdAt,
    updatedAt: publishTaskQueue.updatedAt,
    loginMode: publishTaskQueue.loginMode,
    guestLabel: publishTaskQueue.guestLabel,
    accountName: accounts.accountName,
    clientId: accounts.clientId,
    clientName: clients.clientName,
  };

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  // ========== 网页端接口 ==========

  async getList(query: PublishTaskQueueQueryDto): Promise<PublishTaskQueueListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;

    // 列表只展示主任务；平台子任务挂在 children 下，按创建顺序即执行顺序排列。
    const conditions = [isNull(publishTaskQueue.parentId)];
    if (query.status) conditions.push(eq(publishTaskQueue.status, query.status));
    if (query.platform) {
      conditions.push(
        or(
          eq(publishTaskQueue.platform, query.platform),
          sql`${publishTaskQueue.platforms} @> ARRAY[${query.platform}]::varchar[]`,
        )!,
      );
    }
    if (query.accountId) conditions.push(eq(publishTaskQueue.accountId, query.accountId));
    if (query.loginMode) conditions.push(eq(publishTaskQueue.loginMode, query.loginMode));

    const where = and(...conditions);

    const [totalResult] = await this.db
      .select({ count: count() })
      .from(publishTaskQueue)
      .where(where);

    const total = Number(totalResult.count);

    const rows = await this.db
      .select(this.taskColumns)
      .from(publishTaskQueue)
      .leftJoin(accounts, eq(publishTaskQueue.accountId, accounts.id))
      .leftJoin(clients, eq(accounts.clientId, clients.id))
      .where(where)
      .orderBy(desc(publishTaskQueue.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const items: PublishTaskQueueItem[] = rows.map((row) => this.mapTaskRow(row));

    const mainIds = items.map((item) => item.id);
    if (mainIds.length > 0) {
      const childRows = await this.db
        .select(this.taskColumns)
        .from(publishTaskQueue)
        .leftJoin(accounts, eq(publishTaskQueue.accountId, accounts.id))
        .leftJoin(clients, eq(accounts.clientId, clients.id))
        .where(inArray(publishTaskQueue.parentId, mainIds))
        .orderBy(asc(publishTaskQueue.createdAt));

      const grouped = new Map<string, PublishTaskQueueItem[]>();
      for (const child of childRows) {
        const mapped = this.mapTaskRow(child);
        if (!mapped.parentId) continue;
        const list = grouped.get(mapped.parentId) ?? [];
        list.push(mapped);
        grouped.set(mapped.parentId, list);
      }
      for (const item of items) {
        item.children = grouped.get(item.id) ?? [];
      }
    }

    return { items, total, page, pageSize };
  }

  async getById(id: string): Promise<PublishTaskQueueItem> {
    const rows = await this.db
      .select(this.taskColumns)
      .from(publishTaskQueue)
      .leftJoin(accounts, eq(publishTaskQueue.accountId, accounts.id))
      .leftJoin(clients, eq(accounts.clientId, clients.id))
      .where(eq(publishTaskQueue.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('发布任务不存在');
    }

    const item = this.mapTaskRow(rows[0]);
    const childRows = await this.db
      .select(this.taskColumns)
      .from(publishTaskQueue)
      .leftJoin(accounts, eq(publishTaskQueue.accountId, accounts.id))
      .leftJoin(clients, eq(accounts.clientId, clients.id))
      .where(eq(publishTaskQueue.parentId, item.id))
      .orderBy(asc(publishTaskQueue.createdAt));
    item.children = childRows.map((row) => this.mapTaskRow(row));
    return item;
  }

  /** 创建主任务，并按平台拆出子任务；子任务顺序即执行顺序（视频号先于抖音）。 */
  async createBatch(dto: CreatePublishTaskBatchDto): Promise<PublishTaskQueueItem> {
    const platforms = Array.from(new Set(dto.platforms));
    if (platforms.length === 0) {
      throw new BadRequestException('请至少选择一个发布平台');
    }

    // 视频号在前、抖音在后：先发视频号，紧接着发抖音。
    const ordered = [...platforms].sort((a, b) => {
      const rank = (p: string) => (p === 'shipinhao' ? 0 : 1);
      return rank(a) - rank(b);
    });

    const scheduledTime = toScheduledTime(dto.scheduledTime);
    const drill = dto.drill ?? false;

    // 幂等：同一 idempotencyKey 重复提交直接返回已创建任务，不产生重复任务/重复发布
    if (dto.idempotencyKey) {
      const existingGroup = await this.db
        .select({ taskId: publishWorkGroups.taskId })
        .from(publishWorkGroups)
        .where(eq(publishWorkGroups.createKey, dto.idempotencyKey))
        .limit(1);
      if (existingGroup.length > 0 && existingGroup[0].taskId) {
        return this.getById(existingGroup[0].taskId);
      }
    }
    if (dto.scheduleDate && !/^\d{4}-\d{2}-\d{2}$/.test(dto.scheduleDate)) {
      throw new BadRequestException('排期日期格式须为 YYYY-MM-DD');
    }

    // 同一视频 + 同一标题在 30 分钟内重复提交时提醒，避免手滑发两条
    if (!dto.force) {
      const recent = await this.db
        .select({
          id: publishTaskQueue.id,
          status: publishTaskQueue.status,
          createdAt: publishTaskQueue.createdAt,
        })
        .from(publishTaskQueue)
        .where(
          and(
            isNull(publishTaskQueue.parentId),
            eq(publishTaskQueue.videoPath, dto.videoPath),
            eq(publishTaskQueue.title, dto.title),
            inArray(publishTaskQueue.status, ['pending', 'running', 'pending_qr', 'success', 'scheduled']),
            sql`${publishTaskQueue.createdAt} > now() - interval '30 minutes'`,
          ),
        )
        .limit(1);
      if (recent.length > 0) {
        throw new BadRequestException(
          '同样的视频和标题刚刚已经创建过任务（30 分钟内），确认要再发一次吗？',
        );
      }
    }

    // 临时扫码发布：不绑定账号，跳过登录态预检，由代理开浏览器现场扫码
    const guest = dto.mode === 'guest';
    if (guest) {
      if (!dto.platforms?.length) {
        throw new BadRequestException('临时发布请至少选择一个平台');
      }
    } else {
      if (!dto.accountId) {
        throw new BadRequestException('请选择发布账号');
      }
      // 真发前必须确认登录态（已取消演练模式，所有任务都要校验）
      await this.assertSessionsReady(dto.accountId, ordered);
    }

    const accountId = guest ? null : dto.accountId!;
    const loginMode = guest ? 'guest' : 'account';

    const mainRows = await this.db
      .insert(publishTaskQueue)
      .values({
        accountId,
        loginMode,
        platform: ordered[0],
        platforms: ordered,
        videoPath: dto.videoPath,
        title: dto.title,
        description: dto.description ?? '',
        hashtags: normalizeHashtags(dto.hashtags),
        visibility: dto.visibility,
        scheduledTime,
        status: 'pending',
        topicId: dto.topicId ?? null,
        scriptId: dto.scriptId ?? null,
        drill,
      })
      .returning({ id: publishTaskQueue.id });

    if (mainRows.length === 0) {
      throw new BadRequestException('创建发布任务失败');
    }

    const mainId = mainRows[0].id;

    // 作品分发组：一条作品、一次排期、多平台分发；主动新增（无排期/额外标记）不抵消计划内需求
    let workGroupId: string | null = null;
    if (!guest && accountId) {
      const accountRows = await this.db
        .select({ clientId: accounts.clientId })
        .from(accounts)
        .where(eq(accounts.id, accountId))
        .limit(1);
      const isExtra = dto.isExtra ?? !dto.scheduleDate;
      try {
        const insertedGroup = await this.db
          .insert(publishWorkGroups)
          .values({
            accountId,
            clientId: accountRows[0]?.clientId ?? null,
            title: dto.title,
            scriptId: dto.scriptId ?? null,
            topicId: dto.topicId ?? null,
            taskId: mainId,
            slotDate: dto.scheduleDate ?? null,
            slotIndex: dto.scheduleSlotIndex ?? 0,
            platforms: ordered,
            isExtra,
            createKey: dto.idempotencyKey ?? null,
          })
          .returning({ id: publishWorkGroups.id });
        workGroupId = insertedGroup[0]?.id ?? null;
      } catch (error) {
        // 并发同幂等键：唯一索引冲突后返回已存在的任务
        if (dto.idempotencyKey) {
          const existed = await this.db
            .select({ taskId: publishWorkGroups.taskId })
            .from(publishWorkGroups)
            .where(eq(publishWorkGroups.createKey, dto.idempotencyKey))
            .limit(1);
          if (existed.length > 0 && existed[0].taskId) {
            // 清理本次刚建的主任务，避免重复
            await this.db.delete(publishTaskLogs).where(eq(publishTaskLogs.taskId, mainId));
            await this.db.delete(publishTaskQueue).where(eq(publishTaskQueue.id, mainId));
            return this.getById(existed[0].taskId);
          }
        }
        throw error;
      }
      if (workGroupId) {
        await this.db
          .update(publishTaskQueue)
          .set({ workGroupId })
          .where(eq(publishTaskQueue.id, mainId));
      }
    }

    for (const platform of ordered) {
      await this.db.insert(publishTaskQueue).values({
        accountId,
        loginMode,
        platform,
        platforms: [],
        parentId: mainId,
        videoPath: dto.videoPath,
        title: dto.title,
        description: dto.description ?? '',
        hashtags: normalizeHashtags(dto.hashtags),
        visibility: dto.visibility,
        scheduledTime,
        status: 'pending',
        topicId: dto.topicId ?? null,
        scriptId: dto.scriptId ?? null,
        drill,
        workGroupId,
      });
    }

    return this.getById(mainId);
  }

  async create(dto: CreatePublishTaskDto): Promise<PublishTaskQueueItem> {
    const values: typeof publishTaskQueue.$inferInsert = {
      accountId: dto.accountId ?? null,
      platform: dto.platform,
      videoPath: dto.videoPath,
      title: dto.title,
      description: dto.description ?? '',
      hashtags: normalizeHashtags(dto.hashtags),
      visibility: dto.visibility,
      scheduledTime: toScheduledTime(dto.scheduledTime),
      status: 'pending',
    };

    const inserted = await this.db
      .insert(publishTaskQueue)
      .values(values)
      .returning({ id: publishTaskQueue.id });

    if (inserted.length === 0) {
      throw new BadRequestException('创建发布任务失败');
    }

    return this.getById(inserted[0].id);
  }

  // ========== 本地程序接口 ==========

  /**
   * 崩溃自愈：把长时间停留在 running 的任务放回 pending，让代理能重新领取。
   * 只用于代理启动阶段，避免正在执行的任务被误重置。
   */
  async recoverStale(staleMinutes = 2): Promise<{ recovered: number; ids: string[] }> {
    const threshold = new Date(Date.now() - staleMinutes * 60 * 1000);
    const rows = await this.db
      .select({ id: publishTaskQueue.id })
      .from(publishTaskQueue)
      .where(
        and(
          eq(publishTaskQueue.status, 'running'),
          sql`${publishTaskQueue.updatedAt} < ${threshold.toISOString()}`,
        ),
      );

    if (rows.length === 0) {
      return { recovered: 0, ids: [] };
    }

    const ids = rows.map((row) => row.id);
    await this.db
      .update(publishTaskQueue)
      .set({ status: 'pending', failureReason: null, startedAt: null, updatedAt: new Date() })
      .where(inArray(publishTaskQueue.id, ids));

    return { recovered: ids.length, ids };
  }

  async claimTasks(dto: ClaimPublishTaskDto): Promise<{ items: PublishTaskQueueItem[] }> {
    const limit = dto.limit ?? 5;
    const platformValue: string | null = dto.platform ?? null;

    // 使用原生 SQL 实现 FOR UPDATE SKIP LOCKED 并发安全领取
    // 平台过滤用参数化：$1::text IS NULL OR platform = $1
    const claimedRows = await this.db.execute<ClaimedTaskRow>(sql`
      WITH claimed AS (
        UPDATE publish_task_queue
        SET
          status = 'running',
          started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
          attempts = attempts + 1,
          _updated_at = CURRENT_TIMESTAMP
        WHERE id IN (
          SELECT id
          FROM publish_task_queue
          WHERE status = 'pending'
            AND (${platformValue}::text IS NULL OR platform = ${platformValue}::text)
            -- 有子任务的主任务只是容器，不交给代理执行，避免重复发布
            AND NOT EXISTS (
              SELECT 1 FROM publish_task_queue c WHERE c.parent_id = publish_task_queue.id
            )
          ORDER BY _created_at ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING *
      )
      SELECT
        c.*,
        a.account_name,
        a.client_id,
        cl.client_name
      FROM claimed c
      LEFT JOIN accounts a ON c.account_id = a.id
      LEFT JOIN clients cl ON a.client_id = cl.id
      ORDER BY c._created_at ASC
    `);

    const items: PublishTaskQueueItem[] = claimedRows.map(
      (row: ClaimedTaskRow) => ({
        id: row.id,
        accountId: row.account_id ?? undefined,
        accountName: row.account_name ?? undefined,
        clientId: row.client_id ?? undefined,
        clientName: row.client_name ?? undefined,
        platform: row.platform as PublishTaskQueueItem['platform'],
        platforms: ((row.platforms as string[] | null) ?? []) as PublishTaskQueueItem['platforms'],
        drill: Boolean(row.drill),
        attempts: Number(row.attempts ?? 0),
        videoPath: row.video_path,
        title: row.title,
        description: row.description,
        hashtags: row.hashtags ?? [],
        visibility: row.visibility as PublishTaskQueueItem['visibility'],
        scheduledTime: row.scheduled_time ?? undefined,
        status: row.status as PublishTaskQueueItem['status'],
        result: (row.result as PublishTaskQueueItem['result']) ?? undefined,
        failureReason: row.failure_reason ?? undefined,
        createdAt: row._created_at,
        updatedAt: row._updated_at,
      }),
    );

    return { items };
  }

  async updateResult(
    id: string,
    dto: UpdatePublishTaskResultDto,
  ): Promise<PublishTaskQueueItem> {
    const patch: Partial<typeof publishTaskQueue.$inferInsert> = {};

    if (dto.status !== undefined) {
      if (!TASK_QUEUE_STATUSES.includes(dto.status as (typeof TASK_QUEUE_STATUSES)[number])) {
        throw new BadRequestException('无效的任务状态');
      }
      // 审计 A-5：只允许代理上报合法跃迁，避免已取消任务被回写成成功
      const currentRows = await this.db
        .select({ status: publishTaskQueue.status })
        .from(publishTaskQueue)
        .where(eq(publishTaskQueue.id, id))
        .limit(1);
      const current = currentRows[0]?.status;
      const allowed: Record<string, string[]> = {
        pending: ['running', 'failed'],
        running: ['success', 'failed', 'pending', 'pending_qr', 'scheduled', 'published'],
        pending_qr: ['running', 'failed', 'pending', 'success', 'scheduled'],
        failed: ['pending', 'running'],
        success: ['pending'],
        scheduled: ['pending', 'success'],
        published: ['pending'],
      };
      if (current && current !== dto.status && !(allowed[current] ?? []).includes(dto.status)) {
        throw new BadRequestException(`任务状态不允许从 ${current} 变为 ${dto.status}`);
      }
      patch.status = dto.status;
    }
    if (dto.result !== undefined) patch.result = dto.result;
    const guestLabel = (dto.result as { guestLabel?: unknown } | undefined)?.guestLabel;
    if (typeof guestLabel === 'string' && guestLabel.trim()) {
      patch.guestLabel = guestLabel.trim().slice(0, 255);
    }
    if (dto.failureReason !== undefined) patch.failureReason = dto.failureReason;
    patch.updatedAt = new Date();
    if (dto.status === 'running') {
      patch.startedAt = new Date();
    }
    if (dto.status && ['success', 'failed', 'scheduled', 'published'].includes(dto.status)) {
      patch.finishedAt = new Date();
    }

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('未提供可更新字段');
    }

    const updated = await this.db
      .update(publishTaskQueue)
      .set(patch)
      .where(eq(publishTaskQueue.id, id))
      .returning({ id: publishTaskQueue.id, parentId: publishTaskQueue.parentId });

    if (updated.length === 0) {
      throw new NotFoundException('发布任务不存在');
    }

    // 子任务进入终态后聚合主任务，全部成功时回写发布管理日历。
    const parentId = updated[0].parentId;
    if (parentId && dto.status && ['success', 'failed', 'pending_qr', 'scheduled', 'published'].includes(dto.status)) {
      await this.syncParentAfterChild(parentId);
    }

    return this.getById(id);
  }

  /** 取消任务：执行中或待扫码时由用户主动停止。 */
  async cancel(id: string): Promise<PublishTaskQueueItem> {
    const rows = await this.db
      .select({ id: publishTaskQueue.id, status: publishTaskQueue.status })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.id, id))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('发布任务不存在');

    const children = await this.db
      .select({ id: publishTaskQueue.id, status: publishTaskQueue.status })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.parentId, id));

    const cancellable = ['pending', 'running', 'pending_qr'];
    const targets = [rows[0], ...children].filter((row) =>
      cancellable.includes(row.status),
    );
    if (targets.length === 0) {
      throw new BadRequestException('任务已经结束，无法取消');
    }

    // 审计 A-5：取消可能同时涉及父任务和多个子任务，必须原子更新
    await this.db.transaction(async (tx) => {
      await tx
        .update(publishTaskQueue)
        .set({
          status: 'failed',
          failureReason: '用户已取消',
          finishedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(inArray(publishTaskQueue.id, targets.map((row) => row.id)));
    });

    // 取消后重新聚合一次父任务状态
    const parentId = rows[0].id;
    if (children.length > 0) {
      await this.syncParentAfterChild(parentId);
    }

    return this.getById(id);
  }

  /** 重试失败任务：只重跑失败的平台，已成功的平台不重复发布。 */
  async retry(id: string): Promise<PublishTaskQueueItem> {
    const rows = await this.db
      .select({ id: publishTaskQueue.id, status: publishTaskQueue.status })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('发布任务不存在');
    }

    const children = await this.db
      .select({
        id: publishTaskQueue.id,
        platform: publishTaskQueue.platform,
        status: publishTaskQueue.status,
      })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.parentId, id))
      .orderBy(asc(publishTaskQueue.createdAt));

    const retryable = ['failed', 'pending_qr'];

    if (children.length > 0) {
      const toRetry = children.filter((c) => retryable.includes(c.status));
      if (toRetry.length === 0) {
        throw new BadRequestException('没有失败的平台需要重试');
      }
      // 审计 A-5：子任务与父任务的重置必须原子，避免出现「父 pending、子 failed」的中间态
      await this.db.transaction(async (tx) => {
        await tx
          .update(publishTaskQueue)
          .set({
            status: 'pending',
            failureReason: null,
            result: {},
            startedAt: null,
            finishedAt: null,
            updatedAt: new Date(),
          })
          .where(inArray(publishTaskQueue.id, toRetry.map((c) => c.id)));

        await tx
          .update(publishTaskQueue)
          .set({ status: 'pending', failureReason: null, updatedAt: new Date() })
          .where(eq(publishTaskQueue.id, id));
      });

      return this.getById(id);
    }

    // 单平台老任务：直接把自己放回队列
    if (!retryable.includes(rows[0].status)) {
      throw new BadRequestException('该任务不是失败状态，无需重试');
    }
    await this.db
      .update(publishTaskQueue)
      .set({
        status: 'pending',
        failureReason: null,
        result: {},
        startedAt: null,
        finishedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(publishTaskQueue.id, id));

    return this.getById(id);
  }

  /** 删除任务：主任务连同其平台子任务和执行日志一起删除。 */
  async remove(id: string): Promise<{ deleted: number }> {
    const rows = await this.db
      .select({
        id: publishTaskQueue.id,
        parentId: publishTaskQueue.parentId,
        status: publishTaskQueue.status,
      })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('发布任务不存在');
    }

    const childRows = await this.db
      .select({ id: publishTaskQueue.id, status: publishTaskQueue.status })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.parentId, id));

    // 正在执行 / 等扫码的任务不允许删除：删了代理仍在跑，可能照样发出去
    const busy = [rows[0], ...childRows].some((row) =>
      ['running', 'pending_qr'].includes(row.status),
    );
    if (busy) {
      throw new BadRequestException(
        '任务正在执行或等待扫码，请等它结束（或让它超时失败）后再删除',
      );
    }

    const ids = [id, ...childRows.map((row) => row.id)];

    // 审计 A-5：日志和任务必须一起删，避免删一半留下孤儿数据
    await this.db.transaction(async (tx) => {
      await tx.delete(publishTaskLogs).where(inArray(publishTaskLogs.taskId, ids));
      if (childRows.length > 0) {
        await tx.delete(publishTaskQueue).where(eq(publishTaskQueue.parentId, id));
      }
      await tx.delete(publishTaskQueue).where(eq(publishTaskQueue.id, id));
    });

    return { deleted: ids.length };
  }

  /** 登录态矩阵：客户 → 账号 → 抖音/视频号 两个平台的登录状态。 */
  private readonly refreshing = new Set<string>();

  async refreshLogin(accountId: string, platform: 'douyin' | 'shipinhao') {
    const key = `${accountId}:${platform}`;
    if (this.refreshing.has(key)) return {status: 'busy'};
    this.refreshing.add(key);
    try {
      const s = accountLoginStatus;
      const [row] = await this.db.select({id: s.id, name: accounts.accountName, remark: s.remark,
        version: sql<string>`cast(${s.detectedAt} as text)`}).from(s)
        .innerJoin(accounts, eq(accounts.id, s.accountId))
        .where(and(eq(s.accountId, accountId), eq(s.platform, platform))).limit(1);
      if (!row || row.remark?.startsWith('已手动清除')) return {status: 'busy'};
      const result = await probeLogin(accountId, platform, row.name);
      if (result.status === 'busy') return {status: 'busy'};
      const changed = await this.db.update(s).set({status: result.status, detectedAt: new Date(),
        remark: result.status === 'logged_in' ? null : result.remark})
        .where(and(eq(s.id, row.id), sql`cast(${s.detectedAt} as text) is not distinct from ${row.version}`,
          sql`exists (select 1 from ${accounts} where ${accounts.id} = ${accountId} and ${accounts.accountName} = ${row.name})`))
        .returning({id: s.id});
      return {status: changed.length ? result.status : 'busy'};
    } finally { this.refreshing.delete(key); }
  }

  async getLoginMatrix() {
    const accountRows = await this.db
      .select({
        accountId: accounts.id,
        accountName: accounts.accountName,
        clientId: accounts.clientId,
        clientName: clients.clientName,
      })
      .from(accounts)
      .leftJoin(clients, eq(accounts.clientId, clients.id))
      .orderBy(asc(accounts.accountName));

    const sessionRows = await this.db
      .select({
        accountId: accountLoginStatus.accountId,
        platform: accountLoginStatus.platform,
        status: accountLoginStatus.status,
        detectedAt: accountLoginStatus.detectedAt,
        remark: accountLoginStatus.remark,
      })
      .from(accountLoginStatus);

    const byKey = new Map<string, (typeof sessionRows)[number]>();
    for (const row of sessionRows) {
      if (!row.accountId) continue;
      byKey.set(`${row.accountId}:${row.platform}`, row);
    }

    return accountRows.map((account) => {
      const pick = (platform: string) => {
        const row = byKey.get(`${account.accountId}:${platform}`);
        return row
          ? {
              status: row.status,
              detectedAt: row.detectedAt ? row.detectedAt.toISOString() : undefined,
              remark: row.remark ?? undefined,
            }
          : { status: 'unknown' as const };
      };
      return {
        accountId: account.accountId,
        accountName: account.accountName,
        clientId: account.clientId ?? undefined,
        clientName: account.clientName ?? undefined,
        douyin: pick('douyin'),
        shipinhao: pick('shipinhao'),
      };
    });
  }

  /** 发布前校验：目标账号的每个平台都必须已登录。 */
  async assertSessionsReady(accountId: string, platforms: string[]): Promise<void> {
    const rows = await this.db
      .select({ platform: accountLoginStatus.platform, status: accountLoginStatus.status })
      .from(accountLoginStatus)
      .where(eq(accountLoginStatus.accountId, accountId));

    const map = new Map(rows.map((row) => [row.platform, row.status]));
    const missing = platforms.filter((platform) => map.get(platform) !== 'logged_in');
    if (missing.length > 0) {
      const names = missing
        .map((platform) => (platform === 'douyin' ? '抖音' : '视频号'))
        .join('、');
      throw new BadRequestException(
        `账号登录态未就绪：${names}。请先到「账号登录态」页打开开关完成登录。`,
      );
    }
  }

  /**
   * 清除某账号某平台的登录态：删除该账号专属的浏览器 profile 目录，
   * 并把状态重置为 unknown。用于扫码扫错账号后重新登录。
   */
  async clearLoginSession(accountId: string, platform: string): Promise<{ cleared: boolean }> {
    // 只接受合法 uuid 与平台枚举，任何越界输入直接 400（防路径穿越 / 命令注入）
    const accountPattern = /^[0-9a-fA-F-]{8,64}$/;
    if (!accountPattern.test(accountId)) {
      throw new BadRequestException('账号 ID 不合法');
    }
    if (!['douyin', 'shipinhao'].includes(platform)) {
      throw new BadRequestException('平台参数不合法');
    }

    const base = realProjectRoot();
    const profilesRoot = resolve(base, '..', 'local-agent-working', 'browser_profiles');
    const root = resolve(profilesRoot, accountId, platform);
    // 断言删除目标一定在 browser_profiles 之内（防御 symlink / .. 拼接）
    if (!root.startsWith(profilesRoot + sep)) {
      throw new BadRequestException('登录目录不合法');
    }

    // Chrome 退出时会把内存中的 cookie 写回配置目录，必须先杀掉占用该目录的进程再删除。
    // 注意：路径作为 argv 参数传入，不拼进 PowerShell 字符串，避免单引号注入。
    try {
      if (process.platform === 'win32') {
        const script =
          'Get-CimInstance Win32_Process | Where-Object { $args[0] -and $_.CommandLine -like ("*" + $args[0] + "*") } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }';
        spawnSync('powershell.exe', ['-NoProfile', '-Command', script, root], {
          windowsHide: true,
          timeout: 15000,
        });
      } else {
        spawnSync('pkill', ['-f', root], { timeout: 15000 });
      }
    } catch {
      // 杀进程失败不阻断后续删除尝试
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 1200));

    let cleared = false;
    for (let attempt = 0; attempt < 3 && !cleared; attempt += 1) {
      try {
        await rm(root, { recursive: true, force: true });
        cleared = true;
      } catch {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 800));
      }
    }

    await this.db
      .update(accountLoginStatus)
      .set({ status: 'unknown', remark: '已手动清除，请重新扫码', detectedAt: new Date() })
      .where(
        and(
          eq(accountLoginStatus.accountId, accountId),
          eq(accountLoginStatus.platform, platform),
        ),
      );

    return { cleared: cleared && !existsSync(root) };
  }

  // ========== 登录态接口 ==========

  async reportLoginStatus(dto: ReportLoginStatusDto): Promise<AccountLoginStatusType> {
    if (dto.accountId) {
      // accountId 存在时按 (account_id, platform) upsert
      const existing = await this.db
        .select({ id: accountLoginStatus.id })
        .from(accountLoginStatus)
        .where(
          and(
            eq(accountLoginStatus.accountId, dto.accountId),
            eq(accountLoginStatus.platform, dto.platform),
          ),
        )
        .limit(1);

      if (existing.length > 0) {
        const updated = await this.db
          .update(accountLoginStatus)
          .set({
            status: dto.status,
            remark: dto.remark ?? null,
            detectedAt: new Date(),
          })
          .where(eq(accountLoginStatus.id, existing[0].id))
          .returning({ id: accountLoginStatus.id });

        return this.getLoginStatusById(updated[0].id);
      }
    }

    // accountId 不存在或未找到匹配记录时直接 insert
    const inserted = await this.db
      .insert(accountLoginStatus)
      .values({
        accountId: dto.accountId ?? null,
        platform: dto.platform,
        status: dto.status,
        remark: dto.remark ?? null,
        detectedAt: new Date(),
      })
      .returning({ id: accountLoginStatus.id });

    if (inserted.length === 0) {
      throw new BadRequestException('上报登录态失败');
    }

    return this.getLoginStatusById(inserted[0].id);
  }

  async getLoginStatusList(
    query: LoginStatusQueryDto,
  ): Promise<AccountLoginStatusListResponse> {
    const conditions = [];
    if (query.platform) {
      conditions.push(eq(accountLoginStatus.platform, query.platform));
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalResult] = await this.db
      .select({ count: count() })
      .from(accountLoginStatus)
      .where(where);

    const total = Number(totalResult.count);

    const rows = await this.db
      .select({
        id: accountLoginStatus.id,
        accountId: accountLoginStatus.accountId,
        platform: accountLoginStatus.platform,
        status: accountLoginStatus.status,
        detectedAt: accountLoginStatus.detectedAt,
        remark: accountLoginStatus.remark,
        accountName: accounts.accountName,
      })
      .from(accountLoginStatus)
      .leftJoin(accounts, eq(accountLoginStatus.accountId, accounts.id))
      .where(where)
      .orderBy(desc(accountLoginStatus.detectedAt));

    const items: AccountLoginStatusType[] = rows.map((row) => ({
      id: row.id,
      accountId: row.accountId ?? undefined,
      accountName: row.accountName ?? undefined,
      platform: row.platform as AccountLoginStatusType['platform'],
      status: row.status as AccountLoginStatusType['status'],
      detectedAt: row.detectedAt.toISOString(),
      remark: row.remark ?? undefined,
    }));

    return { items, total };
  }

  private async getLoginStatusById(id: string): Promise<AccountLoginStatusType> {
    const rows = await this.db
      .select({
        id: accountLoginStatus.id,
        accountId: accountLoginStatus.accountId,
        platform: accountLoginStatus.platform,
        status: accountLoginStatus.status,
        detectedAt: accountLoginStatus.detectedAt,
        remark: accountLoginStatus.remark,
        accountName: accounts.accountName,
      })
      .from(accountLoginStatus)
      .leftJoin(accounts, eq(accountLoginStatus.accountId, accounts.id))
      .where(eq(accountLoginStatus.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('登录态记录不存在');
    }

    const row = rows[0];
    return {
      id: row.id,
      accountId: row.accountId ?? undefined,
      accountName: row.accountName ?? undefined,
      platform: row.platform as AccountLoginStatusType['platform'],
      status: row.status as AccountLoginStatusType['status'],
      detectedAt: row.detectedAt.toISOString(),
      remark: row.remark ?? undefined,
    };
  }

  // ========== 执行日志 ==========

  async appendLog(taskId: string, level: string, message: string): Promise<void> {
    await this.db.insert(publishTaskLogs).values({
      taskId,
      level: level || 'info',
      message: message.slice(0, 4000),
    });
  }

  async getLogs(taskId: string, afterIso?: string): Promise<PublishTaskLogItem[]> {
    const conditions = [eq(publishTaskLogs.taskId, taskId)];
    if (afterIso) {
      const after = new Date(afterIso);
      if (!Number.isNaN(after.getTime())) {
        conditions.push(gt(publishTaskLogs.createdAt, after));
      }
    }
    const rows = await this.db
      .select({
        id: publishTaskLogs.id,
        taskId: publishTaskLogs.taskId,
        level: publishTaskLogs.level,
        message: publishTaskLogs.message,
        createdAt: publishTaskLogs.createdAt,
      })
      .from(publishTaskLogs)
      .where(and(...conditions))
      .orderBy(asc(publishTaskLogs.createdAt))
      .limit(500);

    return rows.map((row) => ({
      id: row.id,
      taskId: row.taskId,
      level: row.level,
      message: row.message,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** 网页点「登录检测」：只置标记，由本地代理下次轮询时真正打开浏览器检查。 */
  async requestLoginCheck(accountId: string, platform: string): Promise<AccountLoginStatusType> {
    const existing = await this.db
      .select({ id: accountLoginStatus.id })
      .from(accountLoginStatus)
      .where(
        and(
          eq(accountLoginStatus.accountId, accountId),
          eq(accountLoginStatus.platform, platform),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      await this.db
        .update(accountLoginStatus)
        .set({ checkRequested: true, updatedAt: new Date() })
        .where(eq(accountLoginStatus.id, existing[0].id));
      return this.getLoginStatusById(existing[0].id);
    }

    const inserted = await this.db
      .insert(accountLoginStatus)
      .values({
        accountId,
        platform,
        status: 'unknown',
        checkRequested: true,
        detectedAt: new Date(),
      })
      .returning({ id: accountLoginStatus.id });

    return this.getLoginStatusById(inserted[0].id);
  }

  /** 子任务终态后聚合主任务状态；全部成功/定时时回写发布管理。 */
  private async syncParentAfterChild(parentId: string): Promise<void> {
    const children = await this.db
      .select({
        id: publishTaskQueue.id,
        platform: publishTaskQueue.platform,
        status: publishTaskQueue.status,
        scheduledTime: publishTaskQueue.scheduledTime,
        failureReason: publishTaskQueue.failureReason,
      })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.parentId, parentId));

    if (children.length === 0) return;

    const failed = children.some((c) => c.status === 'failed');
    const needQr = children.some((c) => c.status === 'pending_qr');
    const finished = children.every((c) => c.status !== 'pending' && c.status !== 'running');
    const okStatuses = ['success', 'scheduled', 'published'];
    const allOk = children.every((c) => okStatuses.includes(c.status));

    let parentStatus: string = 'running';
    if (failed) parentStatus = 'failed';
    else if (needQr) parentStatus = 'pending_qr';
    else if (allOk) {
      parentStatus = children.some((c) => c.status === 'scheduled') ? 'scheduled' : 'success';
    } else if (finished) parentStatus = 'failed';

    // 父任务不执行，失败原因取子任务的，避免列表里「失败原因」为空
    let parentReason: string | null = null;
    if (parentStatus === 'failed') {
      const rows = await this.db
        .select({ reason: publishTaskQueue.failureReason })
        .from(publishTaskQueue)
        .where(eq(publishTaskQueue.parentId, parentId));
      const reasons = rows
        .map((row) => (row.reason ?? '').trim())
        .filter(Boolean);
      parentReason = reasons.slice(0, 2).join('；').slice(0, 300) || '发布失败';
    }

    // 临时发布：把子任务扫码读到的昵称回填到父任务，列表显示「临时发布 · 昵称」
    const labelRows = await this.db
      .select({ guestLabel: publishTaskQueue.guestLabel })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.parentId, parentId));
    const guestLabel = labelRows.map((row) => row.guestLabel).find(Boolean) ?? null;

    await this.db
      .update(publishTaskQueue)
      .set({
        status: parentStatus,
        failureReason: parentReason,
        guestLabel,
        finishedAt: finished || failed ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(publishTaskQueue.id, parentId));

    // 临时发布（guest）不写发布管理日历：没有账号档案，日历里无法归属
    const mainRow = await this.db
      .select({ loginMode: publishTaskQueue.loginMode, accountId: publishTaskQueue.accountId })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.id, parentId))
      .limit(1);
    const isGuest = mainRow[0]?.loginMode === 'guest' || !mainRow[0]?.accountId;

    // 只要有一个平台有终态就回写日历（含部分成功/失败），并保留各平台独立状态
    const terminal = children.filter(
      (c) => okStatuses.includes(c.status) || c.status === 'failed',
    );
    if (!isGuest && terminal.length > 0) {
      await this.syncPublishItems(parentId, terminal, allOk);
    }
    // 脚本状态只在全部平台都成功时才置为已发布
    if (allOk) {
      await this.markScriptPublished(parentId);
    }
  }

  /** 发布成功后把关联脚本标记为已发布，形成「脚本 → 发布」闭环。 */
  private async markScriptPublished(mainTaskId: string): Promise<void> {
    const rows = await this.db
      .select({ scriptId: publishTaskQueue.scriptId, drill: publishTaskQueue.drill })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.id, mainTaskId))
      .limit(1);

    if (rows.length === 0 || rows[0].drill || !rows[0].scriptId) return;

    await this.db
      .update(scripts)
      .set({ status: 'published', updatedAt: new Date() })
      .where(eq(scripts.id, rows[0].scriptId));
  }

  /** 把主任务结果写入发布管理，sourceTaskId 保证只写一次（后续只更新）。 */
  private async syncPublishItems(
    mainTaskId: string,
    children: { platform: string; status: string; scheduledTime: Date | null; failureReason?: string | null }[],
    _allOk: boolean,
  ): Promise<void> {
    const mainRows = await this.db
      .select({
        accountId: publishTaskQueue.accountId,
        topicId: publishTaskQueue.topicId,
        scriptId: publishTaskQueue.scriptId,
        title: publishTaskQueue.title,
        scheduledTime: publishTaskQueue.scheduledTime,
        drill: publishTaskQueue.drill,
      })
      .from(publishTaskQueue)
      .where(eq(publishTaskQueue.id, mainTaskId))
      .limit(1);

    if (mainRows.length === 0) return;
    const main = mainRows[0];
    // 演练不写入发布管理，避免污染真实日历。
    if (main.drill || !main.accountId) return;

    const platforms = children.map((c) => c.platform);
    const platformStatus: Record<string, string> = {};
    const isCancelled = (c: { status: string; failureReason?: string | null }) =>
      c.status === 'failed' && (c.failureReason ?? '').includes('用户已取消');
    for (const c of children) platformStatus[c.platform] = isCancelled(c) ? 'cancelled' : c.status;
    // 部分成功也算发布完成：有平台发出去就要落到日历；失败/取消平台状态独立保留
    const anyPublished = children.some(
      (c) => c.status === 'published' || c.status === 'success',
    );
    const allFailed = children.length > 0 && children.every((c) => c.status === 'failed' && !isCancelled(c));
    const allCancelled = children.length > 0 && children.every((c) => isCancelled(c));
    const status = anyPublished ? 'published' : allCancelled ? 'cancelled' : allFailed ? 'failed' : 'scheduled';

    const existing = await this.db
      .select({ id: publishItems.id })
      .from(publishItems)
      .where(eq(publishItems.sourceTaskId, mainTaskId))
      .limit(1);

    if (existing.length > 0) {
      await this.db
        .update(publishItems)
        .set({
          platforms,
          platformStatus,
          status,
          publishedTime: anyPublished ? new Date() : null,
          scheduledTime: main.scheduledTime,
          updatedAt: new Date(),
        })
        .where(eq(publishItems.id, existing[0].id));
      return;
    }

    await this.db.insert(publishItems).values({
      accountId: main.accountId,
      topicId: main.topicId,
      scriptId: main.scriptId,
      platforms,
      platformStatus,
      scheduledTime: main.scheduledTime,
      publishedTime: anyPublished ? new Date() : null,
      status,
      sourceTaskId: mainTaskId,
    });
  }

  /** 到达定时时间后，状态从「已设定时」自动流转为「已发布」。 */
  private deriveStatus(status: string, scheduledTime: Date | null): string {
    if (status === 'scheduled' && scheduledTime && scheduledTime.getTime() <= Date.now()) {
      return 'published';
    }
    return status;
  }

  private mapTaskRow(row: {
    id: string;
    accountId: string | null;
    loginMode?: string | null;
    guestLabel?: string | null;
    platform: string;
    platforms?: string[] | null;
    parentId?: string | null;
    topicId?: string | null;
    scriptId?: string | null;
    drill?: boolean;
    attempts?: number;
    startedAt?: Date | null;
    finishedAt?: Date | null;
    videoPath: string;
    title: string;
    description: string;
    hashtags: string[] | null;
    visibility: string;
    scheduledTime: Date | null;
    status: string;
    result: unknown;
    failureReason: string | null;
    createdAt: Date;
    updatedAt: Date;
    accountName: string | null;
    clientId: string | null;
    clientName: string | null;
  }): PublishTaskQueueItem {
    return {
      id: row.id,
      accountId: row.accountId ?? undefined,
      accountName: row.accountName ?? undefined,
      loginMode: (row.loginMode as 'account' | 'guest' | undefined) ?? 'account',
      guestLabel: row.guestLabel ?? undefined,
      clientId: row.clientId ?? undefined,
      clientName: row.clientName ?? undefined,
      platform: row.platform as PublishTaskQueueItem['platform'],
      platforms: (row.platforms ?? []) as PublishTaskQueueItem['platforms'],
      parentId: row.parentId ?? undefined,
      topicId: row.topicId ?? undefined,
      scriptId: row.scriptId ?? undefined,
      drill: row.drill ?? false,
      attempts: row.attempts ?? 0,
      startedAt: row.startedAt ? row.startedAt.toISOString() : undefined,
      finishedAt: row.finishedAt ? row.finishedAt.toISOString() : undefined,
      videoPath: row.videoPath,
      title: row.title,
      description: row.description,
      hashtags: row.hashtags ?? [],
      visibility: row.visibility as PublishTaskQueueItem['visibility'],
      scheduledTime: row.scheduledTime
        ? row.scheduledTime.toISOString()
        : undefined,
      status: this.deriveStatus(row.status, row.scheduledTime) as PublishTaskQueueItem['status'],
      result: (row.result as PublishTaskQueueItem['result']) ?? undefined,
      failureReason: row.failureReason ?? undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
