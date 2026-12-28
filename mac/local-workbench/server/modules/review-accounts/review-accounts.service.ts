import { scriptHasRealPublishSql } from '../ai-assistant/publish-stats';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { DRIZZLE_DATABASE } from '@lark-apaas/fullstack-nestjs-core';
import { accountPosts, accounts, clients, reviewAccountBindings, reviewSyncJobs, topics } from '@server/database/schema';

export interface ReviewAccountBindingItem {
  id: string;
  accountId: string;
  accountName: string;
  clientId: string | null;
  clientName: string | null;
  platform: string;
  profileUrl: string;
  nickname: string | null;
  avatar: string | null;
  followers: number;
  lastSyncedAt: Date | null;
}

export interface UpsertBindingDto {
  accountId: string;
  douyinUrl?: string;
  shipinhaoUrl?: string;
}

const PLATFORMS = ['douyin', 'shipinhao'] as const;


/** 清洗用户粘贴的内容：抖音取链接或 sec_uid，视频号取 sph 短号或 finder username。 */
function normalizeProfileValue(platform: string, raw: string): string {
  const value = (raw ?? '').trim();
  if (!value) return '';

  // 取第一个"像目标"的片段，去掉分享文案尾巴（如 " 1@2.com"）
  const tokens = value.split(/\s+/);

  if (platform === 'douyin') {
    const url = tokens.find((t) => /https?:\/\//i.test(t));
    if (url) return url.replace(/[），,。;；]+$/, '');
    const secUid = tokens.find((t) => /^MS4wLjAB/.test(t));
    return secUid ?? value;
  }

  const sph = value.match(/sph[A-Za-z0-9_-]{6,}/);
  if (sph) return sph[0];
  const finder = value.match(/v2_[0-9A-Za-z]+@finder/);
  if (finder) return finder[0];
  return value;
}

@Injectable()
export class ReviewAccountsService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /** 绑定列表：账号档案 + 客户 + 平台链接。 */
  async list(): Promise<{ items: ReviewAccountBindingItem[] }> {
    const rows = await this.db
      .select({
        id: reviewAccountBindings.id,
        accountId: reviewAccountBindings.accountId,
        accountName: accounts.accountName,
        clientId: reviewAccountBindings.clientId,
        clientName: clients.clientName,
        platform: reviewAccountBindings.platform,
        profileUrl: reviewAccountBindings.profileUrl,
        nickname: reviewAccountBindings.nickname,
        avatar: reviewAccountBindings.avatar,
        followers: reviewAccountBindings.followers,
        lastSyncedAt: reviewAccountBindings.lastSyncedAt,
      })
      .from(reviewAccountBindings)
      .leftJoin(accounts, eq(accounts.id, reviewAccountBindings.accountId))
      .leftJoin(clients, eq(clients.id, reviewAccountBindings.clientId))
      .orderBy(desc(reviewAccountBindings.updatedAt));

    return {
      items: rows.map((row) => ({
        ...row,
        accountName: row.accountName ?? '未命名账号',
      })),
    };
  }

  /** 采集异常时把最近一条进行中的任务标记为失败。 */
  async markLatestJobFailed(accountId: string, reason: string) {
    const rows = await this.db
      .select({ id: reviewSyncJobs.id })
      .from(reviewSyncJobs)
      .where(and(eq(reviewSyncJobs.accountId, accountId), eq(reviewSyncJobs.status, 'running')))
      .orderBy(desc(reviewSyncJobs.startedAt))
      .limit(1);
    if (rows.length === 0) return;
    await this.db
      .update(reviewSyncJobs)
      .set({ status: 'failed', phase: 'error', message: reason.slice(0, 500), finishedAt: new Date() })
      .where(eq(reviewSyncJobs.id, rows[0].id));
  }

  /** 采集任务记录（用于展示进度与历史日志）。 */
  async listJobs(accountId: string, limit = 20) {
    const rows = await this.db
      .select()
      .from(reviewSyncJobs)
      .where(eq(reviewSyncJobs.accountId, accountId))
      .orderBy(desc(reviewSyncJobs.startedAt))
      .limit(limit);

    return {
      items: rows.map((row) => ({
        id: row.id,
        platform: row.platform,
        rangeStart: row.rangeStart,
        rangeEnd: row.rangeEnd,
        status: row.status,
        phase: row.phase,
        message: row.message,
        logs: row.logs ?? [],
        postsFetched: row.postsFetched,
        postsInRange: row.postsInRange,
        postsAdded: row.postsAdded,
        postsSkipped: row.postsSkipped,
        cost: row.cost,
        startedAt: row.startedAt,
        finishedAt: row.finishedAt,
      })),
    };
  }

  /** 已采集的作品列表。 */
  async listPosts(accountId: string, platform?: string) {
    const conditions = [eq(accountPosts.accountId, accountId)];
    if (platform) conditions.push(eq(accountPosts.platform, platform));

    const rows = await this.db
      .select()
      .from(accountPosts)
      .where(and(...conditions))
      .orderBy(desc(accountPosts.publishedAt))
      .limit(200);

    const now = Date.now();
    const topicIds = rows.map((row) => row.topicId).filter((v): v is string => Boolean(v));
    const topicMap = new Map<string, string>();
    if (topicIds.length > 0) {
      const topicRows = await this.db
        .select({ id: topics.id, title: topics.title })
        .from(topics)
        .where(inArray(topics.id, topicIds));
      for (const topic of topicRows) topicMap.set(topic.id, topic.title);
    }

    return {
      items: rows.map((row) => ({
        id: row.id,
        platform: row.platform,
        platformPostId: row.platformPostId,
        title: row.title,
        content: row.content,
        tags: row.tags,
        coverUrl: row.coverUrl,
        publishedAt: row.publishedAt,
        plays: row.plays,
        likes: row.likes,
        comments: row.comments,
        shares: row.shares,
        collects: row.collects,
        topicId: row.topicId,
        topicTitle: row.topicId ? topicMap.get(row.topicId) ?? '' : '',
        linkStatus: row.linkStatus,
        // 实时计算发布状态：定时时间未到 → 定时发布中（过点自动变已发布，刷新即可）
        publishStatus: (() => {
          const raw = row.raw as Record<string, unknown> | null;
          const rawPublishAt = typeof raw?.publish_at === 'string' ? raw.publish_at : null;
          const effective = rawPublishAt
            ? new Date(rawPublishAt).getTime()
            : row.publishedAt
              ? new Date(row.publishedAt).getTime()
              : 0;
          return effective > now ? 'scheduled' : 'published';
        })(),
        // 该数据源是否提供对应指标（列表接口只有点赞）
        hasPlays: Boolean((row.raw as Record<string, unknown> | null)?.play_count),
        hasComments: Boolean((row.raw as Record<string, unknown> | null)?.comment_count),
      })),
    };
  }

  /** 该账号可关联的选题：只包含「已有脚本且脚本已发布/已定时发布」的选题。 */
  async topicOptions(accountId: string) {
    const rows = await this.db.execute<{
      id: string;
      title: string;
      script_id: string;
      script_title: string;
      script_status: string;
      task_status: string | null;
    }>(sql`
      SELECT DISTINCT ON (t.id)
        t.id::text AS id,
        t.title,
        s.id::text AS script_id,
        s.title AS script_title,
        s.status AS script_status,
        CASE WHEN ${scriptHasRealPublishSql(sql`s.id`)} THEN 'success' ELSE 'scheduled' END AS task_status
      FROM topics t
      JOIN scripts s ON s.topic_id = t.id AND s.account_id = t.account_id
      LEFT JOIN publish_task_queue q ON q.script_id = s.id AND q.account_id = s.account_id AND NOT q.drill AND q.status='scheduled'
      WHERE t.account_id = ${accountId}
        AND (${scriptHasRealPublishSql(sql`s.id`)} OR q.id IS NOT NULL)
      ORDER BY t.id, s._updated_at DESC
    `);
    const list = Array.isArray(rows) ? rows : (rows as unknown as { rows: typeof rows }).rows;

    return {
      items: (list as Array<Record<string, string | null>>).map((row) => ({
        id: String(row.id),
        title: String(row.title ?? ''),
        scriptId: String(row.script_id ?? ''),
        scriptTitle: String(row.script_title ?? ''),
        // 定时发布 / 已发布，用于在列表里提示
        publishLabel:
          row.task_status === 'scheduled'
            ? '定时发布'
            : row.task_status === 'success' || row.script_status === 'published'
              ? '已发布'
              : '发布中',
      })),
    };
  }

  /** 把作品关联到某个选题（传空则取消关联）。 */
  async linkTopic(accountId: string, postId: string, topicId?: string | null) {
    const rows = await this.db
      .select({ id: accountPosts.id })
      .from(accountPosts)
      .where(and(eq(accountPosts.id, postId), eq(accountPosts.accountId, accountId)))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('作品不存在');

    await this.db
      .update(accountPosts)
      .set({
        topicId: topicId || null,
        linkStatus: topicId ? 'linked' : 'unlinked',
        updatedAt: new Date(),
      })
      .where(eq(accountPosts.id, postId));

    return { ok: true };
  }

  /** 账号详情：账号档案信息 + 该账号的平台绑定。 */
  async detailByAccount(accountId: string): Promise<{
    account: {
      id: string;
      accountName: string;
      clientId: string | null;
      clientName: string | null;
      positioning: string;
      contentCategory: string;
      personaStyle: string;
      followers: number;
    };
    bindings: ReviewAccountBindingItem[];
  }> {
    const rows = await this.db
      .select({
        id: accounts.id,
        accountName: accounts.accountName,
        clientId: accounts.clientId,
        clientName: clients.clientName,
        positioning: accounts.accountPositioning,
        contentCategory: accounts.contentCategory,
        personaStyle: accounts.personaStyle,
        followers: accounts.currentFollowers,
      })
      .from(accounts)
      .leftJoin(clients, eq(clients.id, accounts.clientId))
      .where(eq(accounts.id, accountId))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('账号档案不存在');
    }

    const all = await this.list();
    return {
      account: rows[0],
      bindings: all.items.filter((item) => item.accountId === accountId),
    };
  }

  /** 新建/更新某个账号的平台链接；传空串表示删除该平台的绑定。 */
  async upsert(dto: UpsertBindingDto): Promise<{ items: ReviewAccountBindingItem[] }> {
    if (!dto.accountId) {
      throw new BadRequestException('请选择要绑定的账号');
    }

    const accountRows = await this.db
      .select({ id: accounts.id, clientId: accounts.clientId })
      .from(accounts)
      .where(eq(accounts.id, dto.accountId))
      .limit(1);

    if (accountRows.length === 0) {
      throw new NotFoundException('账号档案不存在');
    }
    const clientId = accountRows[0].clientId;

    const urlMap: Record<(typeof PLATFORMS)[number], string> = {
      douyin: normalizeProfileValue('douyin', dto.douyinUrl ?? ''),
      shipinhao: normalizeProfileValue('shipinhao', dto.shipinhaoUrl ?? ''),
    };

    for (const platform of PLATFORMS) {
      const url = urlMap[platform];
      if (url) {
        await this.db
          .insert(reviewAccountBindings)
          .values({ accountId: dto.accountId, clientId, platform, profileUrl: url })
          .onConflictDoUpdate({
            target: [reviewAccountBindings.accountId, reviewAccountBindings.platform],
            set: { profileUrl: url, clientId, updatedAt: new Date() },
          });
      } else {
        await this.db
          .delete(reviewAccountBindings)
          .where(
            and(
              eq(reviewAccountBindings.accountId, dto.accountId),
              eq(reviewAccountBindings.platform, platform),
            ),
          );
      }
    }

    return this.list();
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    const rows = await this.db
      .select({ id: reviewAccountBindings.id })
      .from(reviewAccountBindings)
      .where(eq(reviewAccountBindings.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('绑定不存在');
    }

    await this.db.delete(reviewAccountBindings).where(inArray(reviewAccountBindings.id, [id]));
    return { deleted: true };
  }
}
