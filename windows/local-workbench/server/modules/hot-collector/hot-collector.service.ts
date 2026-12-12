import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';

import {
  collectorAgents,
  hotArchive,
  hotDetails,
  hotItemMetrics,
  hotItems,
  hotRuns,
} from '@server/database/schema';

const PLATFORMS = new Set(['weibo', 'zhihu', 'toutiao', 'douyin', 'gzh', 'sph']);

/** 归档批次限制：单条 ≤8MB，单批 ≤50 条（采集端按 16MB 序列化控制） */
const ARCHIVE_MAX_ITEM_BYTES = 8 * 1024 * 1024;
const ARCHIVE_MAX_ITEMS = 50;
/** 已开放落盘的 kind；image 预留枚举但暂不收 */
const ARCHIVE_KINDS = new Set(['html', 'markdown', 'json', 'image']);
const ARCHIVE_EXT: Record<string, string> = {
  html: 'html',
  markdown: 'md',
  json: 'json',
};

/** 归档根目录：<工作台 data>/hot-archive（便携版由 LOCAL_STORAGE_DIR 指到部署根 data） */
function archiveRoot(): string {
  const storage = process.env.LOCAL_STORAGE_DIR;
  if (storage) {
    // LOCAL_STORAGE_DIR 形如 <root>/data/uploads，归档放到同级的 data/hot-archive
    return resolve(process.cwd(), storage, '..', 'hot-archive');
  }
  return resolve(process.cwd(), 'data', 'hot-archive');
}

/** externalId 可能带日期/斜杠，落盘时做安全化处理 */
function safeSegment(value: string): string {
  return value.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
}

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

export interface IngestArchive {
  platform: string;
  externalId: string;
  /** html | markdown | json（image 预留，暂不收） */
  kind: string;
  capturedAt: string;
  /** 原始内容 base64；HTML 传解压后的明文 */
  contentBase64: string;
  contentSha256?: string;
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
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    for (const item of items) {
      if (!item?.externalId || !item?.title) {
        skipped += 1;
        continue;
      }
      const publishedAt = item.publishedAt ? new Date(item.publishedAt) : null;
      // 审计 A-8：用 upsert 的 xmax 判断新增/更新，避免「先查再写」的计数竞态
      const upserted = await this.db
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
        })
        // 审计 A-8：xmax = 0 表示本次是插入，否则是更新，计数不再依赖先查后写
        .returning({ id: hotItems.id, isInsert: sql<boolean>`(xmax = 0)` });
      accepted += 1;
      if (upserted.length > 0 && upserted[0].isInsert) inserted += 1;
      else updated += 1;
    }

    await this.db
      .update(hotRuns)
      .set({ itemCount: accepted })
      .where(eq(hotRuns.id, run[0].id));

    return {
      accepted,
      inserted,
      updated,
      skipped,
      // 兼容旧字段：duplicates 语义 = 未通过校验的条数
      duplicates: skipped,
      runId: run[0].id,
    };
  }

  async ingestMetrics(body: { metrics?: IngestMetric[] }) {
    const metrics = Array.isArray(body.metrics) ? body.metrics : [];
    let accepted = 0;
    let inserted = 0;
    let skipped = 0;
    for (const metric of metrics) {
      if (!metric?.platform || !metric?.externalId || !metric?.capturedAt) {
        skipped += 1;
        continue;
      }
      this.platform(metric.platform);
      const rows = await this.db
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
        })
        .returning({ id: hotItemMetrics.id });
      if (rows.length > 0) {
        inserted += 1;
        accepted += 1;
      } else {
        skipped += 1;
      }
    }
    return { accepted, inserted, skipped };
  }

  async ingestDetail(body: { detail?: IngestDetail }) {
    const detail = body.detail;
    if (!detail?.platform || !detail?.externalId) {
      throw new BadRequestException('缺少 detail.platform 或 detail.externalId');
    }
    this.platform(detail.platform);
    const fetchedAt = detail.fetchedAt ? new Date(detail.fetchedAt) : new Date();
    const publishedAt = detail.publishedAt ? new Date(detail.publishedAt) : null;
    const existed = await this.db
      .select({ id: hotDetails.id })
      .from(hotDetails)
      .where(
        and(
          eq(hotDetails.platform, detail.platform),
          eq(hotDetails.externalId, String(detail.externalId).slice(0, 200)),
        ),
      )
      .limit(1);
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
    return {
      ok: true,
      accepted: 1,
      inserted: existed.length > 0 ? 0 : 1,
      updated: existed.length > 0 ? 1 : 0,
      skipped: 0,
    };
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


  /**
   * 归档批量上传：原样落盘，不解析正文。
   * 幂等键 (platform, externalId, kind, capturedAt)；单条 ≤8MB，单批 ≤50 条。
   */
  async ingestArchiveBatch(body: { agentId?: string; archives?: IngestArchive[] }) {
    const archives = Array.isArray(body.archives) ? body.archives : [];
    if (archives.length > ARCHIVE_MAX_ITEMS) {
      throw new BadRequestException(`单批最多 ${ARCHIVE_MAX_ITEMS} 条归档`);
    }

    const root = archiveRoot();
    const failures: { index: number; reason: string }[] = [];
    let inserted = 0;
    let updated = 0;

    for (let index = 0; index < archives.length; index += 1) {
      const item = archives[index];
      try {
        if (!item?.platform || !item?.externalId) {
          throw new Error('缺少 platform 或 externalId');
        }
        this.platform(item.platform);
        const kind = String(item.kind || '').toLowerCase();
        if (!ARCHIVE_KINDS.has(kind)) {
          throw new Error(`不支持的 kind：${item.kind}`);
        }
        if (kind === 'image') {
          throw new Error('image 通道暂未开放，请先走 html / markdown / json');
        }
        if (!item.capturedAt) throw new Error('缺少 capturedAt');
        const capturedAt = new Date(item.capturedAt);
        if (Number.isNaN(capturedAt.getTime())) {
          throw new Error('capturedAt 不是合法时间');
        }

        const base64 = String(item.contentBase64 || '').replace(/^data:[^,]*,/, '');
        if (!base64) throw new Error('缺少 contentBase64');
        const buffer = Buffer.from(base64, 'base64');
        if (buffer.length === 0) throw new Error('contentBase64 解码为空');
        if (buffer.length > ARCHIVE_MAX_ITEM_BYTES) {
          throw new Error(`单条内容超过 8MB（当前 ${(buffer.length / 1024 / 1024).toFixed(1)}MB）`);
        }

        const sha = createHash('sha256').update(buffer).digest('hex');
        const expected = String(item.contentSha256 || '').trim().toLowerCase();
        if (expected && expected !== sha) {
          throw new Error('contentSha256 与内容不一致');
        }

        // 目录按 +08:00 的日期分：data/hot-archive/<platform>/<YYYYMMDD>/
        const day = new Date(capturedAt.getTime() + 8 * 3600 * 1000)
          .toISOString()
          .slice(0, 10)
          .replace(/-/g, '');
        const ext = ARCHIVE_EXT[kind];
        const fileName =
          `${safeSegment(String(item.externalId))}_` +
          `${capturedAt.toISOString().replace(/[:.]/g, '-')}.${ext}`;
        const dir = join(root, item.platform, day);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, fileName), buffer);

        const relativePath = `hot-archive/${item.platform}/${day}/${fileName}`;
        const existed = await this.db
          .select({ id: hotArchive.id })
          .from(hotArchive)
          .where(
            and(
              eq(hotArchive.platform, item.platform),
              eq(hotArchive.externalId, String(item.externalId).slice(0, 200)),
              eq(hotArchive.kind, kind),
              eq(hotArchive.capturedAt, capturedAt),
            ),
          )
          .limit(1);

        await this.db
          .insert(hotArchive)
          .values({
            platform: item.platform,
            externalId: String(item.externalId).slice(0, 200),
            kind,
            path: relativePath,
            bytes: buffer.length,
            sha256: sha,
            contentSha256: sha,
            capturedAt,
          })
          .onConflictDoUpdate({
            target: [hotArchive.platform, hotArchive.externalId, hotArchive.kind, hotArchive.capturedAt],
            set: { path: relativePath, bytes: buffer.length, sha256: sha, contentSha256: sha },
          });

        if (existed.length > 0) updated += 1;
        else inserted += 1;
      } catch (error) {
        failures.push({
          index,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return {
      accepted: inserted + updated,
      inserted,
      updated,
      failed: failures.length,
      failures,
    };
  }

  async listHot(query: { platform?: string; date?: string; days?: number; limit?: number }) {
    // 审计 A-8：入参严格校验，避免 NaN/非法日期进 SQL
    if (query.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(query.date)) {
      throw new BadRequestException('date 必须是 YYYY-MM-DD');
    }
    if (query.days !== undefined && (!Number.isFinite(query.days) || query.days < 1 || query.days > 365)) {
      throw new BadRequestException('days 取值 1-365');
    }
    if (query.limit !== undefined && (!Number.isFinite(query.limit) || query.limit < 1)) {
      throw new BadRequestException('limit 必须是正数');
    }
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
          .where(
            and(
              inArray(hotItemMetrics.externalId, rows.map((row) => row.externalId)),
              // 审计 A-8：按平台集合过滤，避免不同平台同 externalId 串指标
              inArray(
                hotItemMetrics.platform,
                Array.from(new Set(rows.map((row) => row.platform))),
              ),
            ),
          )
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
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException('date 必须是 YYYY-MM-DD');
    }
    // 审计 A-8：默认日期按北京时间（+08:00），不能用 UTC 的 toISOString
    const day =
      date ||
      new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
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
