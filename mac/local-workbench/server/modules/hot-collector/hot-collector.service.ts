import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';

import {
  collectorAgents,
  hotDetails,
  hotItemMetrics,
  hotItems,
  hotRuns,
} from '@server/database/schema';

const PLATFORMS = new Set(['weibo', 'zhihu', 'toutiao', 'douyin', 'gzh', 'sph']);

/** itemKind 只接受 content / topic，其他值一律按 content 处理（向前兼容） */
function normalizeItemKind(value: unknown): string {
  const kind = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return kind === 'topic' ? 'topic' : 'content';
}

export interface IngestItem {
  externalId: string;
  rank?: number | null;
  title: string;
  url?: string;
  heat?: number | null;
  summary?: string;
  author?: string | null;
  publishedAt?: string | null;
  tags?: string[];
  /** content = 作品；topic = 话题。缺省 content */
  itemKind?: string;
  /** 话题量，如 { read_count, discuss_count }；内部键名由采集端定义 */
  topicStats?: Record<string, unknown> | null;
  raw?: Record<string, unknown>;
}

export interface IngestMetric {
  platform: string;
  externalId: string;
  capturedAt: string;
  likeCount?: number | null;
  collectCount?: number | null;
  commentCount?: number | null;
  shareCount?: number | null;
  playCount?: number | null;
  readCount?: number | null;
  /** 爆款评分 { score, level, components }，阶段 9 前为 null */
  viralScore?: Record<string, unknown> | null;
}

export interface IngestDetail {
  platform: string;
  externalId: string;
  contentMarkdown?: string;
  contentHash?: string;
  author?: string | null;
  publishedAt?: string | null;
  images?: string[];
  /** 话题型条目的代表作 { title, url, externalId } */
  topWork?: Record<string, unknown> | null;
  fetchedAt?: string;
}

@Injectable()
export class HotCollectorService {
  private readonly logger = new Logger(HotCollectorService.name);

  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  private platform(value: string): string {
    if (!PLATFORMS.has(value)) throw new BadRequestException(`不支持的平台：${value}`);
    return value;
  }

  async ingestItems(body: {
    agentId?: string;
    platform: string;
    listType?: string;
    capturedAt?: string;
    items?: IngestItem[];
  }) {
    const platform = this.platform(body.platform);
    const listType = body.listType || 'hot';
    const items = Array.isArray(body.items) ? body.items : [];
    const capturedAt = body.capturedAt ? new Date(body.capturedAt) : new Date();

    const run = await this.db
      .insert(hotRuns)
      .values({
        agentId: body.agentId || '',
        platform,
        listType,
        itemCount: items.length,
        status: 'success',
        finishedAt: new Date(),
      })
      .returning({ id: hotRuns.id });

    let accepted = 0;
    for (const item of items) {
      if (!item?.externalId || !item?.title) continue;
      const publishedAt = item.publishedAt ? new Date(item.publishedAt) : null;
      await this.db
        .insert(hotItems)
        .values({
          platform,
          listType,
          externalId: String(item.externalId).slice(0, 200),
          rank: item.rank ?? null,
          title: String(item.title).slice(0, 500),
          url: item.url || '',
          heat: item.heat ?? null,
          summary: item.summary || '',
          author: item.author || null,
          publishedAt,
          lastSeenAt: capturedAt,
          tags: item.tags || [],
            itemKind: normalizeItemKind(item.itemKind),
            topicStats: item.topicStats ?? null,
          raw: item.raw || {},
        })
        .onConflictDoUpdate({
          target: [hotItems.platform, hotItems.externalId],
          set: {
            listType,
            rank: item.rank ?? null,
            title: String(item.title).slice(0, 500),
            url: item.url || '',
            heat: item.heat ?? null,
            summary: item.summary || '',
            author: item.author || null,
            publishedAt,
            lastSeenAt: capturedAt,
            tags: item.tags || [],
            itemKind: normalizeItemKind(item.itemKind),
            topicStats: item.topicStats ?? null,
            raw: item.raw || {},
          },
        });
      accepted += 1;
    }

    await this.db
      .update(hotRuns)
      .set({ itemCount: accepted })
      .where(eq(hotRuns.id, run[0].id));

    return { accepted, duplicates: items.length - accepted, runId: run[0].id };
  }

  async ingestMetrics(body: { metrics?: IngestMetric[] }) {
    const metrics = Array.isArray(body.metrics) ? body.metrics : [];
    let accepted = 0;
    for (const metric of metrics) {
      if (!metric?.platform || !metric?.externalId || !metric?.capturedAt) continue;
      this.platform(metric.platform);
      await this.db
        .insert(hotItemMetrics)
        .values({
          platform: metric.platform,
          externalId: String(metric.externalId).slice(0, 200),
          capturedAt: new Date(metric.capturedAt),
          likeCount: metric.likeCount ?? null,
          collectCount: metric.collectCount ?? null,
          commentCount: metric.commentCount ?? null,
          shareCount: metric.shareCount ?? null,
          playCount: metric.playCount ?? null,
          readCount: metric.readCount ?? null,
          viralScore: metric.viralScore ?? null,
        })
        .onConflictDoNothing({
          target: [hotItemMetrics.platform, hotItemMetrics.externalId, hotItemMetrics.capturedAt],
        });
      accepted += 1;
    }
    return { accepted };
  }

  async ingestDetail(body: { detail?: IngestDetail }) {
    const detail = body.detail;
    if (!detail?.platform || !detail?.externalId) {
      throw new BadRequestException('缺少 detail.platform 或 detail.externalId');
    }
    this.platform(detail.platform);
    const fetchedAt = detail.fetchedAt ? new Date(detail.fetchedAt) : new Date();
    const publishedAt = detail.publishedAt ? new Date(detail.publishedAt) : null;
    await this.db
      .insert(hotDetails)
      .values({
        platform: detail.platform,
        externalId: String(detail.externalId).slice(0, 200),
        contentMarkdown: detail.contentMarkdown || '',
        contentHash: detail.contentHash || '',
        author: detail.author || null,
        publishedAt,
        images: detail.images || [],
        topWork: detail.topWork ?? null,
        fetchedAt,
      })
      .onConflictDoUpdate({
        target: [hotDetails.platform, hotDetails.externalId],
        set: {
          contentMarkdown: detail.contentMarkdown || '',
          contentHash: detail.contentHash || '',
          author: detail.author || null,
          publishedAt,
          images: detail.images || [],
          topWork: detail.topWork ?? null,
          fetchedAt,
        },
      });
    return { ok: true };
  }

  async heartbeat(body: {
    agentId?: string;
    version?: string;
    sentAt?: string;
    /** 采集端配置版本 "cfg-<sha256 前 12 位>" */
    configVersion?: string;
    stats?: Record<string, unknown>;
  }) {
    const agentId = String(body.agentId || '').trim();
    if (!agentId) throw new BadRequestException('缺少 agentId');
    const lastSeenAt = body.sentAt ? new Date(body.sentAt) : new Date();
    await this.db
      .insert(collectorAgents)
      .values({
        agentId,
        version: body.version || '',
        lastSeenAt,
        configVersion: (body.configVersion || '').slice(0, 64),
        stats: body.stats || {},
      })
      .onConflictDoUpdate({
        target: [collectorAgents.agentId],
        set: {
          version: body.version || '',
          lastSeenAt,
          configVersion: (body.configVersion || '').slice(0, 64),
          stats: body.stats || {},
        },
      });
    return { ok: true };
  }

  async listHot(query: { platform?: string; date?: string; days?: number; limit?: number }) {
    const conditions = [];
    if (query.platform) conditions.push(eq(hotItems.platform, this.platform(query.platform)));
    if (query.date) {
      const from = new Date(`${query.date}T00:00:00+08:00`);
      const to = new Date(from.getTime() + 24 * 60 * 60 * 1000);
      conditions.push(gte(hotItems.lastSeenAt, from), lt(hotItems.lastSeenAt, to));
    } else if (query.days && query.days > 0) {
      // 最近 N 天：按采集时间倒推，供「近 7 天 / 近 30 天」使用
      conditions.push(
        gte(hotItems.lastSeenAt, new Date(Date.now() - query.days * 24 * 60 * 60 * 1000)),
      );
    }
    const rows = await this.db
      .select()
      .from(hotItems)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(hotItems.lastSeenAt), hotItems.rank)
      .limit(Math.min(query.limit ?? 200, 500));

    const metrics = rows.length
      ? await this.db
          .select()
          .from(hotItemMetrics)
          .where(inArray(hotItemMetrics.externalId, rows.map((row) => row.externalId)))
      : [];
    const latest = new Map<string, (typeof metrics)[number]>();
    for (const metric of metrics) {
      const key = `${metric.platform}:${metric.externalId}`;
      const current = latest.get(key);
      if (!current || metric.capturedAt > current.capturedAt) latest.set(key, metric);
    }
    return rows.map((row) => ({
      ...row,
      metrics: latest.get(`${row.platform}:${row.externalId}`) || null,
    }));
  }

  async getItem(platform: string, externalId: string) {
    this.platform(platform);
    const items = await this.db
      .select()
      .from(hotItems)
      .where(and(eq(hotItems.platform, platform), eq(hotItems.externalId, externalId)))
      .limit(1);
    if (!items.length) return null;
    const details = await this.db
      .select()
      .from(hotDetails)
      .where(and(eq(hotDetails.platform, platform), eq(hotDetails.externalId, externalId)))
      .limit(1);
    const metrics = await this.db
      .select()
      .from(hotItemMetrics)
      .where(and(eq(hotItemMetrics.platform, platform), eq(hotItemMetrics.externalId, externalId)))
      .orderBy(desc(hotItemMetrics.capturedAt))
      .limit(50);
    return { item: items[0], detail: details[0] || null, metrics };
  }

  async stats(date?: string) {
    const day = date || new Date().toISOString().slice(0, 10);
    const from = new Date(`${day}T00:00:00+08:00`);
    const to = new Date(from.getTime() + 24 * 60 * 60 * 1000);
    const rows = await this.db
      .select({
        platform: hotItems.platform,
        count: sql<number>`count(*)::int`,
      })
      .from(hotItems)
      .where(and(gte(hotItems.lastSeenAt, from), lt(hotItems.lastSeenAt, to)))
      .groupBy(hotItems.platform);
    const agents = await this.db.select().from(collectorAgents);
    return { date: day, platforms: rows, agents };
  }
}
