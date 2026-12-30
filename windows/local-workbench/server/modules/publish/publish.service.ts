import { loadUnifiedPublishStats } from '../ai-assistant/publish-stats';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, asc, count, desc, eq, isNull, sql } from 'drizzle-orm';
import type {
  PublishData,
  PublishItem,
  PublishListResponse,
} from '@shared/api.interface';
import { accounts, clients, publishItems, publishTaskQueue, scripts } from '@server/database/schema';
import { isCompletePublishData } from './publish-metrics';
import {
  CreatePublishDto,
  PublishQueryDto,
  UpdatePublishDto,
} from './publish.dto';

@Injectable()
export class PublishService {
  private readonly logger = new Logger(PublishService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  async actualStats(q: Record<string, string>) {
    const all = await this.db.select({ id: accounts.id, clientId: accounts.clientId }).from(accounts);
    const accountIds = all.filter(a => (!q.account || a.id === q.account) && (!q.client || a.clientId === q.client)).map(a => a.id);
    const range = q.from && q.to ? { start: new Date(`${q.from}T00:00:00+08:00`), endExclusive: new Date(Date.parse(`${q.to}T00:00:00+08:00`) + 86400000) } : null;
    if (range && !(range.start < range.endExclusive)) throw new BadRequestException('日期范围无效');
    const stats = await loadUnifiedPublishStats(this.db, { accountIds, range });
    return { works: q.platform ? stats.platformCounts[q.platform] ?? 0 : stats.works.length,
      times: q.platform ? stats.platformCounts[q.platform] ?? 0 : Object.values(stats.platformCounts).reduce((a,b) => a+b,0) };
  }

  async getList(query: PublishQueryDto): Promise<PublishListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;

    const conditions = [];
    if (query.accountId) conditions.push(eq(publishItems.accountId, query.accountId));
    if (query.status) conditions.push(eq(publishItems.status, query.status));
    if (query.clientId) conditions.push(eq(accounts.clientId, query.clientId));
    if (query.platform) conditions.push(sql`${query.platform} = ANY(${publishItems.platforms})`);

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalResult] = await this.db
      .select({ count: count() })
      .from(publishItems)
      .leftJoin(accounts, eq(publishItems.accountId, accounts.id))
      .where(where);

    const total = Number(totalResult.count);

    const rows = await this.db
      .select({
        id: publishItems.id,
        scriptId: publishItems.scriptId,
        topicId: publishItems.topicId,
        accountId: publishItems.accountId,
        platforms: publishItems.platforms,
        scheduledTime: publishItems.scheduledTime,
        publishedTime: publishItems.publishedTime,
        status: publishItems.status,
        publishData: publishItems.publishData,
        sourceTaskId: publishItems.sourceTaskId,
        createdAt: publishItems.createdAt,
        scriptTitle: scripts.title,
        // 来自发布任务（未关联脚本）的记录，用任务标题兜底，避免列表/日历标题为空
        taskTitle: publishTaskQueue.title,
        accountName: accounts.accountName,
        accountClientId: accounts.clientId,
        clientName: clients.clientName,
        platformStatus: publishItems.platformStatus,
      })
      .from(publishItems)
      .leftJoin(scripts, eq(publishItems.scriptId, scripts.id))
      .leftJoin(publishTaskQueue, eq(publishItems.sourceTaskId, publishTaskQueue.id))
      .leftJoin(accounts, eq(publishItems.accountId, accounts.id))
      .leftJoin(clients, eq(accounts.clientId, clients.id))
      .where(where)
      .orderBy(
        desc(publishItems.scheduledTime),
        desc(publishItems.createdAt),
      )
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const items: PublishItem[] = rows.map((row) => ({
      id: row.id,
      scriptId: row.scriptId ?? '',
      scriptTitle: row.scriptTitle || row.taskTitle || '',
      topicId: row.topicId ?? '',
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      clientId: row.accountClientId ?? undefined,
      clientName: row.clientName ?? undefined,
      platforms: row.platforms as PublishItem['platforms'],
      platformStatus: (row.platformStatus as PublishItem['platformStatus']) ?? undefined,
      scheduledTime: row.scheduledTime ? row.scheduledTime.toISOString() : undefined,
      publishedTime: row.publishedTime ? row.publishedTime.toISOString() : undefined,
      status: row.status as PublishItem['status'],
      publishData: (row.publishData as PublishData | undefined) ?? undefined,
      sourceTaskId: row.sourceTaskId ?? undefined,
      createdAt: row.createdAt.toISOString(),
    }));

    return { items, total, page, pageSize };
  }

  async getById(id: string): Promise<PublishItem> {
    const rows = await this.db
      .select({
        id: publishItems.id,
        scriptId: publishItems.scriptId,
        topicId: publishItems.topicId,
        accountId: publishItems.accountId,
        platforms: publishItems.platforms,
        scheduledTime: publishItems.scheduledTime,
        publishedTime: publishItems.publishedTime,
        status: publishItems.status,
        publishData: publishItems.publishData,
        sourceTaskId: publishItems.sourceTaskId,
        createdAt: publishItems.createdAt,
        scriptTitle: scripts.title,
        taskTitle: publishTaskQueue.title,
        accountName: accounts.accountName,
        accountClientId: accounts.clientId,
        clientName: clients.clientName,
        platformStatus: publishItems.platformStatus,
      })
      .from(publishItems)
      .leftJoin(scripts, eq(publishItems.scriptId, scripts.id))
      .leftJoin(publishTaskQueue, eq(publishItems.sourceTaskId, publishTaskQueue.id))
      .leftJoin(accounts, eq(publishItems.accountId, accounts.id))
      .leftJoin(clients, eq(accounts.clientId, clients.id))
      .where(eq(publishItems.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('发布记录不存在');
    }

    const row = rows[0];
    return {
      id: row.id,
      scriptId: row.scriptId ?? '',
      scriptTitle: row.scriptTitle || row.taskTitle || '',
      topicId: row.topicId ?? '',
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      clientId: row.accountClientId ?? undefined,
      clientName: row.clientName ?? undefined,
      platforms: row.platforms as PublishItem['platforms'],
      platformStatus: (row.platformStatus as PublishItem['platformStatus']) ?? undefined,
      scheduledTime: row.scheduledTime ? row.scheduledTime.toISOString() : undefined,
      publishedTime: row.publishedTime ? row.publishedTime.toISOString() : undefined,
      status: row.status as PublishItem['status'],
      publishData: (row.publishData as PublishData | undefined) ?? undefined,
      sourceTaskId: row.sourceTaskId ?? undefined,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async create(dto: CreatePublishDto): Promise<PublishItem> {
    this.validateMetrics(dto.publishData);
    const values: typeof publishItems.$inferInsert = {
      scriptId: dto.scriptId ?? null,
      topicId: dto.topicId ?? null,
      accountId: dto.accountId,
      platforms: dto.platforms ?? [],
      scheduledTime: dto.scheduledTime ? new Date(dto.scheduledTime) : null,
      status: dto.status ?? 'draft',
      publishData: dto.publishData ?? null,
    };

    const inserted = await this.db
      .insert(publishItems)
      .values(values)
      .returning({ id: publishItems.id });

    if (inserted.length === 0) {
      throw new BadRequestException('创建失败');
    }

    return this.getById(inserted[0].id);
  }

  private validateMetrics(data: unknown) {
    if (data !== undefined && data !== null && !isCompletePublishData(data)) {
      throw new BadRequestException('效果数据须完整填写播放、点赞、评论、分享、涨粉和完播率；数量为非负整数，完播率为0到1。缺失数据请留空，不要填模拟值。');
    }
  }

  async update(id: string, dto: UpdatePublishDto): Promise<PublishItem> {
    this.validateMetrics(dto.publishData);
    const patch: Partial<typeof publishItems.$inferInsert> = {};

    if (dto.scriptId !== undefined) patch.scriptId = dto.scriptId;
    if (dto.topicId !== undefined) patch.topicId = dto.topicId;
    if (dto.accountId !== undefined) patch.accountId = dto.accountId;
    if (dto.platforms !== undefined) patch.platforms = dto.platforms;
    if (dto.scheduledTime !== undefined) {
      patch.scheduledTime = dto.scheduledTime ? new Date(dto.scheduledTime) : null;
    }
    if (dto.status !== undefined) patch.status = dto.status;
    if (dto.publishData !== undefined) patch.publishData = dto.publishData;

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('未提供可更新字段');
    }

    const updated = await this.db
      .update(publishItems)
      .set(patch)
      .where(eq(publishItems.id, id))
      .returning({ id: publishItems.id });

    if (updated.length === 0) {
      throw new NotFoundException('发布记录不存在');
    }

    return this.getById(id);
  }

  async remove(id: string): Promise<void> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException('无效的发布记录ID');
    }
    const deleted = await this.db
      .delete(publishItems)
      .where(eq(publishItems.id, id))
      .returning({ id: publishItems.id });

    if (deleted.length === 0) {
      throw new NotFoundException('发布记录不存在');
    }
  }

  async approve(id: string): Promise<PublishItem> {
    const current = await this.db
      .select({ status: publishItems.status })
      .from(publishItems)
      .where(eq(publishItems.id, id))
      .limit(1);

    if (current.length === 0) {
      throw new NotFoundException('发布记录不存在');
    }

    if (current[0].status !== 'pending_approval') {
      throw new ConflictException('只有待审核状态的内容才能确认发布');
    }

    const updated = await this.db
      .update(publishItems)
      .set({ status: 'approved' })
      .where(eq(publishItems.id, id))
      .returning({ id: publishItems.id });

    if (updated.length === 0) {
      throw new NotFoundException('发布记录不存在');
    }

    return this.getById(id);
  }

  async markPublished(id: string): Promise<PublishItem> {
    const current = await this.db
      .select({
        status: publishItems.status,
        publishData: publishItems.publishData,
        scriptId: publishItems.scriptId,
      })
      .from(publishItems)
      .where(eq(publishItems.id, id))
      .limit(1);

    if (current.length === 0) {
      throw new NotFoundException('发布记录不存在');
    }

    // 标记已发布只改变状态，不生成模拟播放/互动指标。已有数据保持不变。
    const updated = await this.db.transaction(async (tx) => {
      const result = await tx
        .update(publishItems)
        .set({
          status: 'published',
          publishedTime: new Date(),
        })
        .where(eq(publishItems.id, id))
        .returning({ id: publishItems.id });

      if (result.length === 0) {
        throw new NotFoundException('发布记录不存在');
      }

      if (current[0].scriptId) {
        await tx
          .update(scripts)
          .set({ status: 'published' })
          .where(eq(scripts.id, current[0].scriptId));
      }

      return result;
    });

    if (updated.length === 0) {
      throw new NotFoundException('发布记录不存在');
    }

    return this.getById(id);
  }
}
