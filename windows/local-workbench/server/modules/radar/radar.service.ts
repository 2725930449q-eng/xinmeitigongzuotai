import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  CapabilityService,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';

import {
  accounts,
  clients,
  radarItems,
  radarKeywords,
  topics,
} from '@server/database/schema';
import { LocalCapabilityService } from '@server/ai/local-capability.service';
import type {
  CollectRadarDto,
  CreateRadarKeywordDto,
  RadarItemQueryDto,
  ToTopicDto,
  UpdateRadarItemDto,
  UpdateRadarKeywordDto,
} from './radar.dto';

const ANGLES_PLUGIN_ID = 'radar_topic_angles_1';

interface AngleResult {
  angles?: { title: string; hook: string; angle: string }[];
}

@Injectable()
export class RadarService {
  private readonly logger = new Logger(RadarService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(LocalCapabilityService)
    private readonly capability: LocalCapabilityService,
  ) {}

  // ==================== 关键词 ====================

  async listKeywords() {
    const rows = await this.db
      .select({
        id: radarKeywords.id,
        keyword: radarKeywords.keyword,
        clientId: radarKeywords.clientId,
        accountId: radarKeywords.accountId,
        enabled: radarKeywords.enabled,
        lastRunAt: radarKeywords.lastRunAt,
        lastRunCount: radarKeywords.lastRunCount,
        clientName: clients.clientName,
        accountName: accounts.accountName,
        itemCount: sql<number>`(
          select count(*)::int from radar_items i where i.keyword_id = ${radarKeywords.id}
        )`,
      })
      .from(radarKeywords)
      .leftJoin(clients, eq(radarKeywords.clientId, clients.id))
      .leftJoin(accounts, eq(radarKeywords.accountId, accounts.id))
      .orderBy(desc(radarKeywords.createdAt));

    return {
      items: rows.map((row) => ({
        ...row,
        lastRunAt: row.lastRunAt?.toISOString() ?? null,
      })),
    };
  }

  async createKeyword(dto: CreateRadarKeywordDto) {
    const keyword = dto.keyword.trim();
    if (!keyword) throw new BadRequestException('关键词不能为空');

    const exists = await this.db
      .select({ id: radarKeywords.id })
      .from(radarKeywords)
      .where(eq(radarKeywords.keyword, keyword))
      .limit(1);
    if (exists.length > 0) throw new BadRequestException('这个关键词已经订阅过了');

    const [created] = await this.db
      .insert(radarKeywords)
      .values({
        keyword,
        clientId: dto.clientId ?? null,
        accountId: dto.accountId ?? null,
      })
      .returning({ id: radarKeywords.id });

    return { id: created.id };
  }

  async updateKeyword(id: string, dto: UpdateRadarKeywordDto) {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (dto.keyword !== undefined) patch.keyword = dto.keyword.trim();
    if (dto.clientId !== undefined) patch.clientId = dto.clientId || null;
    if (dto.accountId !== undefined) patch.accountId = dto.accountId || null;
    if (dto.enabled !== undefined) patch.enabled = dto.enabled;

    const updated = await this.db
      .update(radarKeywords)
      .set(patch)
      .where(eq(radarKeywords.id, id))
      .returning({ id: radarKeywords.id });
    if (updated.length === 0) throw new NotFoundException('关键词不存在');
    return { id };
  }

  async removeKeyword(id: string) {
    const deleted = await this.db
      .delete(radarKeywords)
      .where(eq(radarKeywords.id, id))
      .returning({ id: radarKeywords.id });
    if (deleted.length === 0) throw new NotFoundException('关键词不存在');
    return { id };
  }

  // ==================== 采集 ====================

  async collect(dto: CollectRadarDto) {
    const conditions = [eq(radarKeywords.enabled, true)];
    if (dto.keywordIds && dto.keywordIds.length > 0) {
      conditions.push(inArray(radarKeywords.id, dto.keywordIds));
    }

    const keywords = await this.db
      .select()
      .from(radarKeywords)
      .where(and(...conditions));

    if (keywords.length === 0) {
      throw new BadRequestException('没有启用的关键词，先添加一个再采集');
    }

    const days = dto.days ?? 7;
    const startedAt = Date.now();
    let inserted = 0;
    let fetched = 0;
    const failures: string[] = [];

    for (const keyword of keywords) {
      try {
        const results = await this.capability.searchItems(`${keyword.keyword} 行业 新闻 动态`, {
          count: 10,
          afterDays: days,
        });
        fetched += results.length;

        const candidates = results.filter(
          (item) => item.rerankScore === 0 || item.rerankScore >= 1,
        );
        if (candidates.length === 0) {
          await this.db
            .update(radarKeywords)
            .set({ lastRunAt: new Date(), lastRunCount: 0, updatedAt: new Date() })
            .where(eq(radarKeywords.id, keyword.id));
          continue;
        }

        const hashes = candidates.map((item) =>
          createHash('sha256').update(item.url).digest('hex'),
        );
        const existingRows = await this.db
          .select({ id: radarItems.id, urlHash: radarItems.urlHash })
          .from(radarItems)
          .where(inArray(radarItems.urlHash, hashes));
        const existingMap = new Map(existingRows.map((row) => [row.urlHash, row.id]));

        for (const item of candidates) {
          const urlHash = createHash('sha256').update(item.url).digest('hex');
          const relevance = Math.min(1, Math.max(0, item.rerankScore / 3));

          const existingId = existingMap.get(urlHash);
          if (existingId) {
            await this.db
              .update(radarItems)
              .set({
                rerankScore: item.rerankScore.toFixed(2),
                relevance: relevance.toFixed(2),
                title: item.title.slice(0, 500),
                summary: item.summary,
                snippet: item.snippet,
                updatedAt: new Date(),
              })
              .where(eq(radarItems.id, existingId));
            continue;
          }

          await this.db.insert(radarItems).values({
            keywordId: keyword.id,
            clientId: keyword.clientId,
            accountId: keyword.accountId,
            title: item.title.slice(0, 500),
            url: item.url,
            urlHash,
            snippet: item.snippet,
            summary: item.summary,
            siteName: (item.siteName ?? '').slice(0, 200),
            publishedAt: item.date ? new Date(item.date) : null,
            rerankScore: item.rerankScore.toFixed(2),
            authority: item.authority,
            relevance: relevance.toFixed(2),
            status: 'new',
          });
          inserted += 1;
        }

        await this.db
          .update(radarKeywords)
          .set({
            lastRunAt: new Date(),
            lastRunCount: results.length,
            updatedAt: new Date(),
          })
          .where(eq(radarKeywords.id, keyword.id));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(`${keyword.keyword}：${message}`);
        this.logger.warn(`热点采集失败（${keyword.keyword}）：${message}`);
      }
    }

    this.logger.log(
      `热点采集完成：关键词 ${keywords.length} 个，拉取 ${fetched} 条，新增 ${inserted} 条，耗时 ${Date.now() - startedAt}ms`,
    );

    return {
      keywords: keywords.length,
      fetched,
      inserted,
      skipped: fetched - inserted,
      failures,
    };
  }

  // ==================== 列表 ====================

  async listItems(query: RadarItemQueryDto) {
    const conditions = [];
    if (query.status) conditions.push(eq(radarItems.status, query.status));
    if (query.keywordId) conditions.push(eq(radarItems.keywordId, query.keywordId));
    if (query.days) {
      const from = new Date(Date.now() - query.days * 24 * 60 * 60 * 1000);
      conditions.push(gte(radarItems.createdAt, from));
    }

    const rows = await this.db
      .select({
        id: radarItems.id,
        title: radarItems.title,
        url: radarItems.url,
        snippet: radarItems.snippet,
        summary: radarItems.summary,
        siteName: radarItems.siteName,
        publishedAt: radarItems.publishedAt,
        rerankScore: radarItems.rerankScore,
        authority: radarItems.authority,
        relevance: radarItems.relevance,
        status: radarItems.status,
        createdAt: radarItems.createdAt,
        keyword: radarKeywords.keyword,
        clientName: clients.clientName,
        accountName: accounts.accountName,
      })
      .from(radarItems)
      .leftJoin(radarKeywords, eq(radarItems.keywordId, radarKeywords.id))
      .leftJoin(clients, eq(radarItems.clientId, clients.id))
      .leftJoin(accounts, eq(radarItems.accountId, accounts.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(radarItems.relevance), desc(radarItems.createdAt))
      .limit(query.limit ?? 60);

    return {
      items: rows.map((row) => ({
        ...row,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        rerankScore: row.rerankScore ? Number(row.rerankScore) : 0,
        relevance: Number(row.relevance),
      })),
    };
  }

  async updateItem(id: string, dto: UpdateRadarItemDto) {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (dto.status) patch.status = dto.status;

    const updated = await this.db
      .update(radarItems)
      .set(patch)
      .where(eq(radarItems.id, id))
      .returning({ id: radarItems.id });
    if (updated.length === 0) throw new NotFoundException('热点不存在');
    return { id };
  }

  // ==================== 转选题 ====================

  async generateAngles(itemId: string) {
    const rows = await this.db
      .select()
      .from(radarItems)
      .where(eq(radarItems.id, itemId))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('热点不存在');
    const item = rows[0];

    const prompt = [
      '【热点新闻】',
      `标题：${item.title}`,
      `来源：${item.siteName || '未知'}｜发布时间：${item.publishedAt ? item.publishedAt.toISOString().slice(0, 10) : '未知'}`,
      `摘要：${item.summary || item.snippet || '无'}`,
      '',
      '请基于这条新闻生成 5 个短视频选题角度。',
    ].join('\n');

    const result = (await this.capability
      .load(ANGLES_PLUGIN_ID)
      .call('textToJson', { user_prompt: prompt, temperature: 0.9 })) as AngleResult;

    return { itemId, angles: (result.angles ?? []).slice(0, 5) };
  }

  async toTopic(itemId: string, dto: ToTopicDto) {
    const rows = await this.db
      .select()
      .from(radarItems)
      .where(eq(radarItems.id, itemId))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('热点不存在');
    const item = rows[0];

    const accountRows = await this.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.id, dto.accountId))
      .limit(1);
    if (accountRows.length === 0) throw new NotFoundException('账号不存在');

    const [created] = await this.db
      .insert(topics)
      .values({
        contentPlanId: dto.contentPlanId ?? null,
        accountId: dto.accountId,
        title: dto.title.trim().slice(0, 255),
        contentFormat: dto.contentFormat ?? 'video_on_camera',
        coreHook: (dto.coreHook ?? item.summary ?? item.snippet ?? '').slice(0, 2000),
        status: 'pending',
        aiGenerated: false,
      })
      .returning({ id: topics.id });

    await this.db
      .update(radarItems)
      .set({ status: 'used', updatedAt: new Date() })
      .where(eq(radarItems.id, itemId));

    this.logger.log(`热点转选题：${item.title.slice(0, 40)} → topic=${created.id}`);
    return { topicId: created.id };
  }
}
