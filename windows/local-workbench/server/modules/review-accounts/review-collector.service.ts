import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { DRIZZLE_DATABASE } from '@lark-apaas/fullstack-nestjs-core';
import { and, eq, sql } from 'drizzle-orm';
import { accountPosts, reviewAccountBindings, reviewSyncJobs } from '@server/database/schema';
import { ReviewApiConfigService } from './review-api-config.service';

interface GuaikeiResponse {
  errcode?: number;
  errmsg?: string;
  msg?: string;
  data?: unknown;
  cost?: number;
}

export interface CollectResult {
  ok: boolean;
  accountId: string;
  platform: string;
  user?: { nickname?: string; followerCount?: number; avatar?: string };
  /** 接口返回的作品数 */
  postsFetched: number;
  /** 落在时间区间内的作品数 */
  postsInRange: number;
  /** 工作台已存在、被跳过的作品数 */
  postsSkipped: number;
  /** 本次新增的作品数 */
  postsAdded: number;
  cost?: number;
  message: string;
  jobId?: string;
}

@Injectable()
export class ReviewCollectorService {
  private readonly logger = new Logger(ReviewCollectorService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly configService: ReviewApiConfigService,
  ) {}

  private async call(
    method: 'POST' | 'GET',
    path: string,
    params: Record<string, string>,
    body?: Record<string, unknown>,
  ): Promise<GuaikeiResponse> {
    const { baseUrl, token } = await this.configService.getRaw();
    if (!baseUrl) throw new BadRequestException('还没有配置接口地址');
    if (!token) throw new BadRequestException('还没有配置 API 密钥');

    const query = new URLSearchParams({ ...params, skill_name: 'liangce-workbench', _: String(Date.now()) });
    const url = `${baseUrl}${path}?${query.toString()}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          TOKEN: token,
          Authorization: `Bearer ${token}`,
        },
        body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        throw new BadRequestException(`接口返回 HTTP ${res.status}：${text.slice(0, 200)}`);
      }
      return JSON.parse(text) as GuaikeiResponse;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 抖音：建任务 → 轮询 → 拿 user + post。 */
  /** 追加一条执行日志到任务记录。 */
  private async logJob(
    jobId: string,
    phase: string,
    message: string,
    patch: Partial<typeof reviewSyncJobs.$inferInsert> = {},
  ): Promise<void> {
    const rows = await this.db
      .select({ logs: reviewSyncJobs.logs })
      .from(reviewSyncJobs)
      .where(eq(reviewSyncJobs.id, jobId))
      .limit(1);
    const existing = (rows[0]?.logs as Array<Record<string, unknown>> | undefined) ?? [];
    const nextLogs = [
      ...existing,
      { phase, message, at: new Date().toISOString() },
    ].slice(-200);
    await this.db
      .update(reviewSyncJobs)
      .set({ phase, message, logs: nextLogs, ...patch })
      .where(eq(reviewSyncJobs.id, jobId));
  }

  async collectDouyin(
    accountId: string,
    opts: { limit?: number; startDate?: string; endDate?: string } = {},
  ): Promise<CollectResult> {
    const jobRows = await this.db
      .insert(reviewSyncJobs)
      .values({
        accountId,
        platform: 'douyin',
        rangeStart: opts.startDate || null,
        rangeEnd: opts.endDate || null,
        status: 'running',
        phase: 'start',
        message: '开始采集',
      })
      .returning({ id: reviewSyncJobs.id });
    const jobId = jobRows[0].id;
    await this.logJob(jobId, 'start', `开始采集（区间 ${opts.startDate ?? '不限'} ~ ${opts.endDate ?? '不限'}）`);

    const bindingRows = await this.db
      .select()
      .from(reviewAccountBindings)
      .where(
        and(
          eq(reviewAccountBindings.accountId, accountId),
          eq(reviewAccountBindings.platform, 'douyin'),
        ),
      )
      .limit(1);

    if (bindingRows.length === 0) {
      throw new BadRequestException('该账号还没有绑定抖音');
    }
    const profileUrl = bindingRows[0].profileUrl;
    // 接口只支持「条数」，不支持按日期过滤；这里拉一批再按时间段筛选。
    // 按次计费，与条数无关，所以默认多拉一些以覆盖目标区间。
    const limit = String(Math.min(Math.max(opts.limit ?? 200, 1), 500));
    const startTs = opts.startDate ? new Date(`${opts.startDate}T00:00:00+08:00`).getTime() : null;
    const endTs = opts.endDate ? new Date(`${opts.endDate}T23:59:59+08:00`).getTime() : null;

    // 1) 创建任务
    await this.logJob(jobId, 'create', `已提交采集任务（扫描上限 ${limit} 条）`);
    const created = await this.call('POST', '/api/douyin/post/url', {}, { url: profileUrl, limit });
    if (created.errcode && created.errcode !== 0 && created.errcode !== 1) {
      throw new BadRequestException(`创建采集任务失败：${created.errmsg ?? created.msg ?? created.errcode}`);
    }

    // 2) 轮询结果（errcode=1 表示处理中）
    let payload: GuaikeiResponse | null = null;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 3000));
      const res = await this.call('GET', '/api/douyin/post/info', { url: profileUrl, limit });
      if (res.errcode === 1) {
        await this.logJob(jobId, 'polling', `任务处理中…（第 ${attempt + 1} 次）`);
        continue;
      }
      if (res.errcode === 0) {
        payload = res;
        break;
      }
      throw new BadRequestException(`采集失败：${res.errmsg ?? res.msg ?? res.errcode}`);
    }

    if (!payload) {
      throw new BadRequestException('采集超时（任务一直在处理中）');
    }

    await this.logJob(jobId, 'fetched', `接口返回作品 ${Array.isArray((payload.data as { post?: unknown[] })?.post) ? ((payload.data as { post: unknown[] }).post.length) : 0} 条`);
    const data = (payload.data ?? {}) as {
      user?: Record<string, unknown>;
      post?: Array<Record<string, unknown>>;
    };
    const user = (data.user ?? {}) as Record<string, unknown>;
    const posts = Array.isArray(data.post) ? data.post : [];

    const nickname = String(user.nickname ?? user.name ?? '');
    const followerCount = Number(user.follower_count ?? user.followerCount ?? 0) || 0;
    const avatar = String(user.avatar ?? user.avatar_url ?? '');

    // 3) 更新绑定信息
    await this.db
      .update(reviewAccountBindings)
      .set({
        nickname: nickname || bindingRows[0].nickname,
        followers: followerCount || bindingRows[0].followers,
        avatar: avatar || bindingRows[0].avatar,
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(reviewAccountBindings.id, bindingRows[0].id));

    // 4) 按时间区间筛选 + 跳过工作台已有作品
    const existingRows = await this.db
      .select({ postId: accountPosts.platformPostId })
      .from(accountPosts)
      .where(and(eq(accountPosts.accountId, accountId), eq(accountPosts.platform, 'douyin')));
    const existingIds = new Set(existingRows.map((row) => row.postId));

    const inRange = posts.filter((item) => {
      const ts = Number(item.create_time ?? 0) * 1000;
      if (!ts) return true;
      if (startTs !== null && ts < startTs) return false;
      if (endTs !== null && ts > endTs) return false;
      return true;
    });

    await this.logJob(jobId, 'filter', `区间内 ${inRange.length} 条，已有 ${existingIds.size} 条记录`);
    let added = 0;
    let skipped = 0;

    for (const item of inRange) {
      const postId = String(item.aweme_id ?? item.awemeId ?? item.id ?? '');
      if (!postId) continue;
      // 该接口只提供点赞数；播放/评论/转发/收藏需要在作品详情接口里才有
      const plays = Number(item.play_count ?? 0) || 0;
      const likes = Number(item.digg_count ?? item.like_count ?? 0) || 0;
      const comments = Number(item.comment_count ?? 0) || 0;
      const shares = Number(item.share_count ?? 0) || 0;
      const collects = Number(item.collect_count ?? 0) || 0;

      if (existingIds.has(postId)) {
        // 工作台已有：只刷新互动数字，不重复入库
        skipped += 1;
        await this.db
          .update(accountPosts)
          .set({ plays, likes, comments, shares, collects, updatedAt: new Date() })
          .where(
            and(
              eq(accountPosts.accountId, accountId),
              eq(accountPosts.platform, 'douyin'),
              eq(accountPosts.platformPostId, postId),
            ),
          );
        continue;
      }
      added += 1;
      const title = String(item.desc ?? item.title ?? '').slice(0, 500);
      // 怪客作品列表字段：digg_count / video_cover / create_time，扁平结构
      const cover = String(item.video_cover ?? item.cover ?? '');
      const createTime = Number(item.create_time ?? 0);

      await this.db
        .insert(accountPosts)
        .values({
          accountId,
          platform: 'douyin',
          platformPostId: postId,
          title,
          content: title,
          coverUrl: cover || null,
          publishedAt: createTime ? new Date(createTime * 1000) : null,
          plays,
          likes,
          comments,
          shares,
          collects,
          raw: item,
        })
        .onConflictDoUpdate({
          target: [accountPosts.accountId, accountPosts.platform, accountPosts.platformPostId],
          set: {
            plays: sql`excluded.plays`,
            likes: sql`excluded.likes`,
            comments: sql`excluded.comments`,
            shares: sql`excluded.shares`,
            collects: sql`excluded.collects`,
            updatedAt: new Date(),
          },
        });
    }

    const summary = `时间段内 ${inRange.length} 条，新增 ${added} 条，跳过已有 ${skipped} 条`;
    await this.logJob(jobId, 'done', summary, {
      status: 'success',
      postsFetched: posts.length,
      postsInRange: inRange.length,
      postsAdded: added,
      postsSkipped: skipped,
      cost: payload.cost !== undefined ? String(payload.cost) : null,
      finishedAt: new Date(),
    });

    return {
      ok: true,
      accountId,
      platform: 'douyin',
      user: { nickname, followerCount, avatar },
      postsFetched: posts.length,
      postsInRange: inRange.length,
      postsSkipped: skipped,
      postsAdded: added,
      cost: payload.cost,
      message: summary,
      jobId,
    };
  }
}
