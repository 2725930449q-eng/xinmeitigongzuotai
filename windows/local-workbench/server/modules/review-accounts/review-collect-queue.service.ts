import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { DRIZZLE_DATABASE } from '@lark-apaas/fullstack-nestjs-core';
import { and, desc, eq, sql } from 'drizzle-orm';
import { accountPosts, reviewCollectJobs } from '@server/database/schema';

export interface LocalCollectPost {
  platformPostId: string;
  title?: string;
  content?: string;
  coverUrl?: string;
  publishedAt?: string;
  plays?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  collects?: number;
  tags?: string[];
}

@Injectable()
export class ReviewCollectQueueService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /** 工作台侧：创建一条本地采集任务（由本地代理执行）。 */
  async enqueue(
    accountId: string,
    platform = 'douyin',
    mode: 'full' | 'refresh' = 'full',
    startDate?: string,
    endDate?: string,
  ) {
    const rows = await this.db
      .insert(reviewCollectJobs)
      .values({
        accountId,
        platform,
        mode,
        rangeStart: startDate || null,
        rangeEnd: endDate || null,
        status: 'pending',
        message: mode === 'refresh' ? '等待本地代理刷新数据' : '等待本地代理执行',
      })
      .returning({ id: reviewCollectJobs.id });
    return { jobId: rows[0].id, status: 'pending' };
  }

  async status(accountId: string, jobId: string) {
    const rows = await this.db
      .select()
      .from(reviewCollectJobs)
      .where(and(eq(reviewCollectJobs.id, jobId), eq(reviewCollectJobs.accountId, accountId)))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('采集任务不存在');
    const job = rows[0];
    return {
      id: job.id,
      status: job.status,
      message: job.message,
      postsAdded: job.postsAdded,
      postsUpdated: job.postsUpdated,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
    };
  }

  /** 代理侧：追加执行进度日志。 */
  async progress(jobId: string, phase: string, message: string) {
    const rows = await this.db
      .select({ logs: reviewCollectJobs.logs })
      .from(reviewCollectJobs)
      .where(eq(reviewCollectJobs.id, jobId))
      .limit(1);
    const existing = (rows[0]?.logs as Array<Record<string, unknown>> | undefined) ?? [];
    const next = [...existing, { phase, message, at: new Date().toISOString() }].slice(-100);
    await this.db
      .update(reviewCollectJobs)
      .set({ logs: next, message: message.slice(0, 300) })
      .where(eq(reviewCollectJobs.id, jobId));
    return { ok: true };
  }

  /** 代理侧：领取一条待执行任务。 */
  async claim(platform = 'douyin') {
    const rows = await this.db.execute<{
      id: string;
      account_id: string;
      platform: string;
      account_name: string | null;
      range_start: string | null;
      range_end: string | null;
    }>(sql`
      WITH picked AS (
        UPDATE review_collect_jobs
        SET status = 'running', claimed_at = CURRENT_TIMESTAMP,
            logs = COALESCE(logs, '[]'::jsonb) || jsonb_build_object('phase','claim','message','本地代理已领取任务','at', to_char(CURRENT_TIMESTAMP,'YYYY-MM-DD"T"HH24:MI:SS'))
        WHERE id IN (
          SELECT id FROM review_collect_jobs
          WHERE status = 'pending'
            AND (${platform} = '' OR platform = ${platform})
          ORDER BY started_at ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        )
        RETURNING *
      )
      SELECT p.id, p.account_id, p.platform, p.range_start, p.range_end, a.account_name
      FROM picked p
      LEFT JOIN accounts a ON a.id = p.account_id
    `);
    const list = Array.isArray(rows) ? rows : (rows as unknown as { rows: typeof rows }).rows;
    const row = (list as unknown as Array<{
      id: string;
      account_id: string;
      platform: string;
      account_name: string | null;
      range_start: string | null;
      range_end: string | null;
    }>)[0];
    if (!row) return { items: [] as Array<{ id: string; accountId: string; platform: string; accountName: string }> };
    return {
      items: [
        {
          id: row.id,
          accountId: row.account_id,
          platform: row.platform,
          accountName: row.account_name ?? '',
          startDate: row.range_start ? String(row.range_start).slice(0, 10) : '',
          endDate: row.range_end ? String(row.range_end).slice(0, 10) : '',
        },
      ],
    };
  }

  /** 代理侧：回写采集结果。 */
  async report(
    jobId: string,
    payload: { ok: boolean; message?: string; posts?: LocalCollectPost[] },
  ) {
    const jobRows = await this.db
      .select({ accountId: reviewCollectJobs.accountId, platform: reviewCollectJobs.platform, mode: reviewCollectJobs.mode })
      .from(reviewCollectJobs)
      .where(eq(reviewCollectJobs.id, jobId))
      .limit(1);
    if (jobRows.length === 0) throw new BadRequestException('采集任务不存在');
    const { accountId, platform } = jobRows[0];
    const refreshOnly = jobRows[0].mode === 'refresh';

    if (!payload.ok) {
      await this.db
        .update(reviewCollectJobs)
        .set({
          status: 'failed',
          message: (payload.message ?? '采集失败').slice(0, 500),
          finishedAt: new Date(),
        })
        .where(eq(reviewCollectJobs.id, jobId));
      return { ok: true, saved: 0 };
    }

    const existingRows = await this.db
      .select({ postId: accountPosts.platformPostId })
      .from(accountPosts)
      .where(and(eq(accountPosts.accountId, accountId), eq(accountPosts.platform, platform)));
    const existingIds = new Set(existingRows.map((r) => r.postId));

    let added = 0;
    let updated = 0;

    for (const post of payload.posts ?? []) {
      if (!post.platformPostId) continue;
      // 数据更新模式：只刷新已有作品，不新增
      if (refreshOnly && !existingIds.has(post.platformPostId)) continue;
      const values = {
        accountId,
        platform,
        platformPostId: post.platformPostId,
        title: (post.title ?? '').slice(0, 500),
        content: (post.content ?? post.title ?? '').slice(0, 5000),
        tags: post.tags ?? [],
        coverUrl: post.coverUrl ?? null,
        publishedAt: post.publishedAt ? new Date(post.publishedAt) : null,
        plays: post.plays ?? 0,
        likes: post.likes ?? 0,
        comments: post.comments ?? 0,
        shares: post.shares ?? 0,
        collects: post.collects ?? 0,
        // 本地抓取有完整指标，写入 raw 让前端知道播放/评论可用
        raw: {
          source: 'local',
          scheduled: Boolean((post as { scheduled?: boolean }).scheduled),
          publish_at: (post as { scheduledAt?: string | null }).scheduledAt ?? null,
          play_count: post.plays ?? 0,
          digg_count: post.likes ?? 0,
          comment_count: post.comments ?? 0,
          share_count: post.shares ?? 0,
          collect_count: post.collects ?? 0,
        },
        updatedAt: new Date(),
      };

      await this.db
        .insert(accountPosts)
        .values(values)
        .onConflictDoUpdate({
          target: [accountPosts.accountId, accountPosts.platform, accountPosts.platformPostId],
          set: {
            title: sql`excluded.title`,
            content: sql`excluded.content`,
            coverUrl: sql`excluded.cover_url`,
            publishedAt: sql`excluded.published_at`,
            plays: sql`excluded.plays`,
            likes: sql`excluded.likes`,
            comments: sql`excluded.comments`,
            shares: sql`excluded.shares`,
            collects: sql`excluded.collects`,
            raw: sql`excluded.raw`,
            updatedAt: new Date(),
          },
        });

      if (existingIds.has(post.platformPostId)) updated += 1;
      else added += 1;
    }

    await this.db
      .update(reviewCollectJobs)
      .set({
        status: 'success',
        message: (payload.message ?? `新增 ${added} 条，更新 ${updated} 条`).slice(0, 500),
        postsAdded: added,
        postsUpdated: updated,
        finishedAt: new Date(),
      })
      .where(eq(reviewCollectJobs.id, jobId));

    return { ok: true, saved: added + updated, added, updated };
  }

/** 本地采集任务历史。 */
  async listJobs(accountId: string, limit = 20) {
    const rows = await this.db
      .select()
      .from(reviewCollectJobs)
      .where(eq(reviewCollectJobs.accountId, accountId))
      .orderBy(desc(reviewCollectJobs.startedAt))
      .limit(limit);
    return {
      items: rows.map((row) => ({
        id: row.id,
        platform: row.platform,
        mode: row.mode,
        logs: row.logs ?? [],
        rangeStart: row.rangeStart,
        rangeEnd: row.rangeEnd,
        status: row.status,
        message: row.message,
        postsAdded: row.postsAdded,
        postsUpdated: row.postsUpdated,
        startedAt: row.startedAt,
        finishedAt: row.finishedAt,
      })),
    };
  }
}
