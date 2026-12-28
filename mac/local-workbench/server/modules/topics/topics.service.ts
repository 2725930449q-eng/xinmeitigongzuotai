import { PersonasService } from '../personas/personas.service';
import { ViralService } from '../viral/viral.service';
import {
  Injectable,
  Inject,
  Optional,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  CapabilityService,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { topics, accounts, clients, scripts, radarItems, topicAdoptionRecords, topicDislikes } from '@server/database/schema';
import { eq, and, desc, asc, count, isNotNull, inArray, sql } from 'drizzle-orm';
import type {
  Topic,
  TopicListResponse,
  TopicGenerateResponse,
  ContentFormat,
} from '@shared/api.interface';
import { isContentFormat } from '@shared/api.interface';
import { CreateTopicDto, UpdateTopicDto, TopicQueryDto, GenerateTopicDto } from './topics.dto';
import { AccountMemoryService } from '../account-memory/account-memory.service';
import { analyzeTopicBatchQuality, normalizeTopicOpening } from '../scripts/quality-checker';
import { buildComplianceRedlineInfo, mergeComplianceTaboos } from '@server/common/compliance-taboos';
import type { AccountOperationStrategy, TopicDislikeRecord, TopicAdoptionRecord } from '@shared/api.interface';

const TOPIC_GENERATOR_PLUGIN_ID = 'new_media_topic_generator_1';

/** 单次批量选题请求最多调用选题模型的次数（首次 1 次 + 质检重写 1 次 + 补足 2 次），严格封顶，禁止无限循环 */
export const TOPIC_MODEL_CALL_LIMIT = 4;
/** 质检定向重写最多轮次 */
export const TOPIC_QUALITY_REWRITE_ROUNDS = 1;
/** 重复/质量问题导致数量不足时，最多补足生成轮次 */
export const TOPIC_TOP_UP_ROUNDS = 2;
/** 单次调用向模型请求的选题条数上限（与结构化契约 1..50 对齐） */
export const TOPIC_SINGLE_CALL_MAX = 50;

type TopicGeneratorOutput = {
  topics: Array<{
    title: string;
    contentDirection: string;
    coreHook: string;
    recommendedFormat: string;
  }>;
};

/** 规范化后的候选题（兼容 AI 返回的驼峰/下划线字段名） */
type GeneratedTopicCandidate = {
  title: string;
  contentDirection: string;
  coreHook: string;
  recommendedFormat: string;
};

import { WritingMethodsService } from '../writing-methods/writing-methods.service';
import { KnowledgeLearningService } from '../knowledge-learning/knowledge-learning.service';
import { BenchmarksService } from '../benchmarks/benchmarks.service';

@Injectable()
export class TopicsService {
  private readonly logger = new Logger(TopicsService.name);
  /** 防并发重复生成：同一账号同一时间只允许一个批量生成任务运行 */
  private readonly generatingAccounts = new Set<string>();

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService)
    private readonly capabilityService: CapabilityService,
      @Inject(WritingMethodsService)
    private readonly writingMethods: WritingMethodsService,
    @Inject(AccountMemoryService)
    private readonly accountMemory: AccountMemoryService,
    @Optional()
    @Inject(KnowledgeLearningService)
    private readonly knowledgeLearning?: KnowledgeLearningService,
    @Optional()
    @Inject(BenchmarksService)
    private readonly benchmarks?: BenchmarksService,
    @Optional() @Inject(PersonasService) private readonly personas?: PersonasService,
    @Optional() @Inject(ViralService) private readonly viral?: ViralService,
  ) {}

  async list(query: TopicQueryDto): Promise<TopicListResponse> {
    // 历史数据兼容：已有脚本的选题自动标记为 scripted，避免继续出现在选题库或创作候选中。
    const scriptedRows = await this.db
      .select({ topicId: scripts.topicId })
      .from(scripts)
      .where(isNotNull(scripts.topicId));
    const scriptedTopicIds = scriptedRows.map((row) => row.topicId).filter((id): id is string => Boolean(id));
    if (scriptedTopicIds.length > 0) {
      await this.db.update(topics).set({ status: 'scripted' }).where(inArray(topics.id, scriptedTopicIds));
      await this.recordAdoption(scriptedTopicIds, 'scripted', 'auto_scripted');
    }

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;

    const conditions = [];
    if (query.accountId) conditions.push(eq(topics.accountId, query.accountId));
    if (query.status) conditions.push(eq(topics.status, query.status));
    if (query.contentFormat) conditions.push(eq(topics.contentFormat, query.contentFormat));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countResult] = await this.db
      .select({ count: count() })
      .from(topics)
      .where(whereClause);

    const total = Number(countResult.count);

    const rows = await this.db
      .select({
        id: topics.id,
        accountId: topics.accountId,
        title: topics.title,
        contentFormat: topics.contentFormat,
        coreHook: topics.coreHook,
        suggestedPublishTime: topics.suggestedPublishTime,
        status: topics.status,
        aiGenerated: topics.aiGenerated,
        createdAt: topics.createdAt,
        accountName: accounts.accountName,
      })
      .from(topics)
      .leftJoin(accounts, eq(topics.accountId, accounts.id))
      .where(whereClause)
      .orderBy(
        sql`CASE WHEN ${topics.suggestedPublishTime} IS NULL THEN 1 ELSE 0 END`,
        asc(topics.suggestedPublishTime),
        desc(topics.createdAt),
      )
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const items: Topic[] = rows.map((row) => ({
      id: row.id,
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      title: row.title,
      contentFormat: row.contentFormat as Topic['contentFormat'],
      coreHook: row.coreHook,
      suggestedPublishTime: row.suggestedPublishTime
        ? row.suggestedPublishTime.toISOString()
        : '',
      status: row.status as Topic['status'],
      aiGenerated: row.aiGenerated,
      createdAt: row.createdAt.toISOString(),
    }));

    return { items, total, page, pageSize };
  }

  async detail(id: string): Promise<Topic> {
    const rows = await this.db
      .select({
        id: topics.id,
        accountId: topics.accountId,
        title: topics.title,
        contentFormat: topics.contentFormat,
        coreHook: topics.coreHook,
        suggestedPublishTime: topics.suggestedPublishTime,
        status: topics.status,
        aiGenerated: topics.aiGenerated,
        createdAt: topics.createdAt,
        accountName: accounts.accountName,
      })
      .from(topics)
      .leftJoin(accounts, eq(topics.accountId, accounts.id))
      .where(eq(topics.id, id));

    if (rows.length === 0) {
      throw new NotFoundException('选题不存在');
    }

    const row = rows[0];
    return {
      id: row.id,
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      title: row.title,
      contentFormat: row.contentFormat as Topic['contentFormat'],
      coreHook: row.coreHook,
      suggestedPublishTime: row.suggestedPublishTime
        ? row.suggestedPublishTime.toISOString()
        : '',
      status: row.status as Topic['status'],
      aiGenerated: row.aiGenerated,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async create(dto: CreateTopicDto): Promise<Topic> {
    const [inserted] = await this.db
      .insert(topics)
      .values({
        accountId: dto.accountId,
        title: dto.title,
        contentFormat: dto.contentFormat ?? 'video_on_camera',
        coreHook: dto.coreHook ?? '',
        suggestedPublishTime: dto.suggestedPublishTime
          ? new Date(dto.suggestedPublishTime)
          : null,
        status: dto.status ?? 'pending',
        aiGenerated: false,
      })
      .returning({ id: topics.id });

    if (['approved', 'scripted', 'published'].includes(dto.status ?? '')) {
      await this.recordAdoption([inserted.id], dto.status!, 'create');
    }
    return this.detail(inserted.id);
  }

  async update(id: string, dto: UpdateTopicDto): Promise<Topic> {
    const patch: Partial<typeof topics.$inferInsert> = {};
    if (dto.accountId !== undefined) patch.accountId = dto.accountId;
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.contentFormat !== undefined) patch.contentFormat = dto.contentFormat;
    if (dto.coreHook !== undefined) patch.coreHook = dto.coreHook;
    if (dto.suggestedPublishTime !== undefined) {
      patch.suggestedPublishTime = dto.suggestedPublishTime
        ? new Date(dto.suggestedPublishTime)
        : null;
    }
    if (dto.status !== undefined) patch.status = dto.status;

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('未提供可更新字段');
    }

    const updated = await this.db
      .update(topics)
      .set(patch)
      .where(eq(topics.id, id))
      .returning({ id: topics.id });

    if (updated.length === 0) {
      throw new NotFoundException('选题不存在');
    }
    if (dto.status && ['approved', 'scripted', 'published'].includes(dto.status)) {
      await this.recordAdoption([updated[0].id], dto.status, 'update');
    }
    return this.detail(updated[0].id);
  }

  async remove(id: string): Promise<void> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException('无效的选题ID');
    }

    const deleted = await this.db
      .delete(topics)
      .where(eq(topics.id, id))
      .returning({ id: topics.id });

    if (deleted.length === 0) {
      throw new NotFoundException('选题不存在');
    }
  }

  async bulkRemove(ids: string[]): Promise<{ deleted: number }> {
    const uniqueIds = [...new Set(ids)].filter(Boolean);
    if (uniqueIds.length === 0) return { deleted: 0 };
    const deleted = await this.db
      .delete(topics)
      .where(inArray(topics.id, uniqueIds))
      .returning({ id: topics.id });
    return { deleted: deleted.length };
  }

  async bulkStatus(dto: { ids: string[]; status: string }): Promise<{ updated: number }> {
    const ids = [...new Set(dto.ids)].filter(Boolean);
    if (ids.length === 0) return { updated: 0 };
    const updated = await this.db
      .update(topics)
      .set({ status: dto.status })
      .where(inArray(topics.id, ids))
      .returning({ id: topics.id });
    if (['approved', 'scripted', 'published'].includes(dto.status)) {
      await this.recordAdoption(updated.map((r) => r.id), dto.status, 'bulk_status');
    }
    return { updated: updated.length };
  }

  /** 批量不喜欢：移出候选（仅移除候选行）并保存负面样本、明确原因与文字去重记录 */
  async bulkDislike(dto: {
    ids: string[];
    reasons?: string[];
    customNote?: string;
  }): Promise<{ disliked: number }> {
    const ids = [...new Set(dto.ids)].filter(Boolean);
    if (ids.length === 0) return { disliked: 0 };
    const rows = await this.db
      .select({
        id: topics.id,
        accountId: topics.accountId,
        title: topics.title,
        contentFormat: topics.contentFormat,
        coreHook: topics.coreHook,
        suggestedPublishTime: topics.suggestedPublishTime,
        status: topics.status,
        aiGenerated: topics.aiGenerated,
        createdAt: topics.createdAt,
      })
      .from(topics)
      .where(inArray(topics.id, ids));
    if (rows.length === 0) return { disliked: 0 };

    const accountIds = [...new Set(rows.map((r) => r.accountId))];
    const accountRows = await this.db
      .select({ id: accounts.id, clientId: accounts.clientId })
      .from(accounts)
      .where(inArray(accounts.id, accountIds));
    const clientMap = new Map(accountRows.map((a) => [a.id, a.clientId ?? null]));

    // 原因可不填：只记录用户明确选择的原因，不推断/编造原因
    const reasons = Array.isArray(dto.reasons)
      ? Array.from(new Set(dto.reasons.map((r) => String(r ?? '').trim()).filter(Boolean)))
      : [];
    const customNote = (dto.customNote ?? '').trim().slice(0, 1000);

    for (const row of rows) {
      const normalized = this.normalizeTopicTitle(row.title);
      await this.db.insert(topicDislikes).values({
        accountId: row.accountId,
        clientId: clientMap.get(row.accountId) ?? null,
        topicId: row.id,
        title: row.title,
        normalizedTitle: normalized,
        rawTopic: {
          title: row.title,
          contentFormat: row.contentFormat,
          coreHook: row.coreHook,
          suggestedPublishTime: row.suggestedPublishTime
            ? row.suggestedPublishTime.toISOString()
            : null,
          status: row.status,
          aiGenerated: row.aiGenerated,
          createdAt: row.createdAt.toISOString(),
        },
        reasons,
        customNote,
        source: 'bulk_dislike',
        active: true,
      });
    }

    // 普通候选（pending）移出候选列表；已采用/已有脚本的选题不被误删
    const removable = rows.filter((r) => r.status === 'pending').map((r) => r.id);
    if (removable.length > 0) {
      await this.db.delete(topics).where(inArray(topics.id, removable));
    }
    return { disliked: rows.length };
  }

  async listDislikes(accountId?: string, includeRevoked = false): Promise<{ items: TopicDislikeRecord[] }> {
    const conditions = [];
    if (accountId) conditions.push(eq(topicDislikes.accountId, accountId));
    if (!includeRevoked) conditions.push(eq(topicDislikes.active, true));
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const rows = await this.db
      .select()
      .from(topicDislikes)
      .where(where)
      .orderBy(desc(topicDislikes.createdAt))
      .limit(500);
    return {
      items: rows.map((row) => ({
        id: row.id,
        accountId: row.accountId,
        clientId: row.clientId ?? undefined,
        topicId: row.topicId ?? undefined,
        title: row.title,
        normalizedTitle: row.normalizedTitle,
        reasons: Array.isArray(row.reasons) ? (row.reasons as string[]) : [],
        customNote: row.customNote ?? '',
        source: row.source,
        active: row.active,
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : undefined,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  async listAdoptions(accountId?: string): Promise<{ items: TopicAdoptionRecord[] }> {
    const rows = accountId
      ? await this.db.select().from(topicAdoptionRecords)
        .where(eq(topicAdoptionRecords.accountId, accountId))
        .orderBy(desc(topicAdoptionRecords.createdAt)).limit(500)
      : await this.db.select().from(topicAdoptionRecords)
        .orderBy(desc(topicAdoptionRecords.createdAt)).limit(500);
    return {
      items: rows.map((row) => ({
        id: row.id,
        accountId: row.accountId,
        clientId: row.clientId ?? undefined,
        topicId: row.topicId ?? undefined,
        title: row.title,
        status: row.status,
        source: row.source,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** 修改不喜欢记录备注 / 撤销不喜欢（撤销后恢复为候选选题，负面记忆与排除条件失效） */
  async updateDislike(
    id: string,
    dto: { customNote?: string; active?: boolean },
  ): Promise<{ record: TopicDislikeRecord; restoredTopicId?: string }> {
    const rows = await this.db
      .select()
      .from(topicDislikes)
      .where(eq(topicDislikes.id, id))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('不喜欢记录不存在');
    const rec = rows[0];
    const patch: Partial<typeof topicDislikes.$inferInsert> = { updatedAt: new Date() };
    if (dto.customNote !== undefined) patch.customNote = dto.customNote.trim().slice(0, 1000);
    let restoredTopicId: string | undefined;
    if (dto.active !== undefined && dto.active !== rec.active) {
      patch.active = dto.active;
      patch.revokedAt = dto.active ? null : new Date();
      if (dto.active === false) {
        // 恢复候选（如原候选仍存在或已存在同标题同账号选题则不重复创建）
        const raw = (rec.rawTopic ?? {}) as Record<string, unknown>;
        const existing = await this.db
          .select({ id: topics.id, title: topics.title })
          .from(topics)
          .where(eq(topics.accountId, rec.accountId));
        const exists = existing.some((t) => this.normalizeTopicTitle(t.title) === rec.normalizedTitle);
        if (!exists) {
          const inserted = await this.db
            .insert(topics)
            .values({
              accountId: rec.accountId,
              title: rec.title,
              contentFormat: typeof raw.contentFormat === 'string' ? raw.contentFormat : 'video_on_camera',
              coreHook: typeof raw.coreHook === 'string' ? raw.coreHook : '',
              suggestedPublishTime: new Date(),
              status: 'pending',
              aiGenerated: true,
            })
            .returning({ id: topics.id });
          restoredTopicId = inserted[0]?.id;
        }
      }
    }
    const updated = await this.db
      .update(topicDislikes)
      .set(patch)
      .where(eq(topicDislikes.id, id))
      .returning();
    const row = updated[0];
    return {
      record: {
        id: row.id,
        accountId: row.accountId,
        clientId: row.clientId ?? undefined,
        topicId: row.topicId ?? undefined,
        title: row.title,
        normalizedTitle: row.normalizedTitle,
        reasons: Array.isArray(row.reasons) ? (row.reasons as string[]) : [],
        customNote: row.customNote ?? '',
        source: row.source,
        active: row.active,
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : undefined,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
      restoredTopicId,
    };
  }

  /** 标题文字标准化：全角半角/大小写/空白/无意义标点归并；保留数字与有意义符号（3.5 与 35 不误判） */
  normalizeTopicTitle(title: string): string {
    const s = String(title ?? '').normalize('NFKC').toLowerCase();
    let out = '';
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (/[\p{L}\p{N}]/u.test(ch)) {
        out += ch;
      } else if (ch === '.' && /\d/.test(s[i - 1] ?? '') && /\d/.test(s[i + 1] ?? '')) {
        out += ch;
      } else if (ch === '%' || ch === '+' || ch === '#' || ch === '&') {
        out += ch;
      }
    }
    return out;
  }

  /** 近期人工标记不喜欢样本（仅作负向参考，禁止推断原因或封锁整个主题/行业） */
  private async buildDislikeBrief(accountId: string): Promise<string> {
    try {
      const rows = await this.db
        .select({
          title: topicDislikes.title,
          reasons: topicDislikes.reasons,
          customNote: topicDislikes.customNote,
        })
        .from(topicDislikes)
        .where(and(eq(topicDislikes.accountId, accountId), eq(topicDislikes.active, true)))
        .orderBy(desc(topicDislikes.createdAt))
        .limit(15);
      if (rows.length === 0) return '';
      const lines = rows.map((row, idx) => {
        const reasons = Array.isArray(row.reasons)
          ? row.reasons.map((r) => String(r ?? '').trim()).filter(Boolean)
          : [];
        const note = (row.customNote ?? '').trim();
        const reasonParts: string[] = [];
        if (reasons.length > 0) reasonParts.push(`明确原因：${reasons.join('、')}`);
        if (note) reasonParts.push(`补充说明：${note}`);
        const detail = reasonParts.length > 0
          ? reasonParts.join('；')
          : '未填写原因（禁止编造原因，也禁止推断禁止该主题）';
        return `${idx + 1}. 「${row.title}」—— ${detail}`;
      });
      const joined = lines.join('\n').slice(0, 800);
      return `\n\n【近期人工标记不喜欢的样本（仅供参考）】\n${joined}\n使用边界：不得再生成与上述完全相同的标题；如填写了原因，仅针对具体角度/表达/问题改进；不得扩大为禁止某行业、业务、受众或主题方向，不得改写账号定位或主力栏目，不得升级为合规禁忌。`;
    } catch (error) {
      this.logger.warn(`读取不喜欢样本失败（按无样本继续）：${error instanceof Error ? error.message : String(error)}`);
      return '';
    }
  }

  /** 历史文字去重集合：保留候选 + 已确认采用 + 已采用历史记录 + 生效中的不喜欢样本 */
  private async collectHistoryTitleKeys(accountId: string): Promise<Set<string>> {
    const keys = new Set<string>();
    const topicRows = await this.db
      .select({ title: topics.title })
      .from(topics)
      .where(eq(topics.accountId, accountId));
    for (const row of topicRows) {
      const k = this.normalizeTopicTitle(row.title);
      if (k) keys.add(k);
    }
    const adopted = await this.db
      .select({ title: topicAdoptionRecords.title })
      .from(topicAdoptionRecords)
      .where(eq(topicAdoptionRecords.accountId, accountId));
    for (const row of adopted) {
      const k = this.normalizeTopicTitle(row.title);
      if (k) keys.add(k);
    }
    const disliked = await this.db
      .select({ title: topicDislikes.title })
      .from(topicDislikes)
      .where(and(eq(topicDislikes.accountId, accountId), eq(topicDislikes.active, true)));
    for (const row of disliked) {
      const k = this.normalizeTopicTitle(row.title);
      if (k) keys.add(k);
    }
    return keys;
  }

  /** 记录历史采用（移出候选列表也不丢去重依据） */
  private async recordAdoption(topicIds: string[], status: string, source = 'topic'): Promise<void> {
    const ids = [...new Set(topicIds)].filter(Boolean);
    if (ids.length === 0) return;
    const rows = await this.db
      .select({ id: topics.id, accountId: topics.accountId, title: topics.title })
      .from(topics)
      .where(inArray(topics.id, ids));
    if (rows.length === 0) return;
    const accountIds = [...new Set(rows.map((r) => r.accountId))];
    const accountRows = await this.db
      .select({ id: accounts.id, clientId: accounts.clientId })
      .from(accounts)
      .where(inArray(accounts.id, accountIds));
    const clientMap = new Map(accountRows.map((a) => [a.id, a.clientId]));
    for (const row of rows) {
      const normalized = this.normalizeTopicTitle(row.title);
      if (!normalized) continue;
      const existing = await this.db
        .select({ id: topicAdoptionRecords.id })
        .from(topicAdoptionRecords)
        .where(and(
          eq(topicAdoptionRecords.accountId, row.accountId),
          eq(topicAdoptionRecords.normalizedTitle, normalized),
        ))
        .limit(1);
      if (existing.length > 0) {
        await this.db
          .update(topicAdoptionRecords)
          .set({ status, topicId: row.id, title: row.title, updatedAt: new Date() })
          .where(eq(topicAdoptionRecords.id, existing[0].id));
      } else {
        await this.db.insert(topicAdoptionRecords).values({
          accountId: row.accountId,
          clientId: clientMap.get(row.accountId) ?? null,
          topicId: row.id,
          title: row.title,
          normalizedTitle: normalized,
          status,
          source,
        });
      }
    }
  }

  async generate(dto: GenerateTopicDto): Promise<TopicGenerateResponse> {
    const topicCount = dto.count ?? 50;
    const accountId = dto.accountId?.trim() || '';
    if (!accountId) {
      throw new BadRequestException('请选择所属账号（accountId）');
    }
    if (this.generatingAccounts.has(accountId)) {
      throw new ConflictException('该账号正在生成选题，请等待当前批次完成后再提交');
    }
    this.generatingAccounts.add(accountId);
    try {
      return await this.runGenerate(dto, accountId, topicCount);
    } finally {
      this.generatingAccounts.delete(accountId);
    }
  }

  private async runGenerate(
    dto: GenerateTopicDto,
    accountId: string,
    topicCount: number,
  ): Promise<TopicGenerateResponse> {

    const accountRows = await this.db
      .select({
        accountName: accounts.accountName,
        platform: accounts.platform,
        accountPositioning: accounts.accountPositioning,
        contentCategory: accounts.contentCategory,
        contentTypeFocus: accounts.contentTypeFocus,
        targetAudience: accounts.targetAudience,
        personaStyle: accounts.personaStyle,
        monetizationType: accounts.monetizationType,
        currentFollowers: accounts.currentFollowers,
        updateFrequency: accounts.updateFrequency,
        historicalHits: accounts.historicalHits,
        competitorAccounts: accounts.competitorAccounts,
        aiTopicSuggestions: accounts.aiTopicSuggestions,
        recentPromotionGoals: accounts.recentPromotionGoals,
        targetResult: accounts.targetResult,
        clientThoughts: accounts.clientThoughts,
        complianceTaboos: accounts.complianceTaboos,
        operationStrategy: accounts.operationStrategy,
        differentiation: accounts.differentiation,
        conversionGuide: accounts.conversionGuide,
        appearanceBoundary: accounts.appearanceBoundary,
        competitionTrend: accounts.competitionTrend,
        clientId: accounts.clientId,
      })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);

    const account = accountRows[0];
    if (!account) {
      throw new NotFoundException('账号不存在');
    }
    const libraryRows = await this.db
      .select({ title: topics.title })
      .from(topics)
      .where(and(eq(topics.accountId, accountId), inArray(topics.status, ['pending', 'approved', 'scripted', 'published'])));
    const libraryTitles = libraryRows.map((row) => row.title).filter(Boolean);

    let clientInfo: {
      clientName: string;
      industry: string;
      businessProduct: string;
      coreSellingPoints: string;
      budgetResources: string;
      currentSituation: string;
      complianceTaboos: string;
    } | null = null;
    if (account.clientId) {
      const clientRows = await this.db
        .select({
          clientName: clients.clientName,
          industry: clients.industry,
          businessProduct: clients.businessProduct,
          coreSellingPoints: clients.coreSellingPoints,
          budgetResources: clients.budgetResources,
          currentSituation: clients.currentSituation,
          complianceTaboos: clients.complianceTaboos,
        })
        .from(clients)
        .where(eq(clients.id, account.clientId))
        .limit(1);
      if (clientRows.length > 0) {
        clientInfo = clientRows[0];
      }
    }

    // 2. 创作依据：账号档案 + 客户资料 + 内容创作策略（仅 A 块）+ 双层合规；不再读取独立立项方案
    const accountProfile = this.buildAccountProfile(account, clientInfo);
    const operationPlan = this.buildStrategyPlan(account);
    // 本次创作补充要求：选填，默认留空；清除任何固定行业/老板视角/物流操作等硬编码默认方向
    const topicDirection = dto.topicDirection?.trim() || '';
    const directionBrief = topicDirection
      ? `\n\n【本次创作补充要求（选填，仅影响当前批次）】\n${topicDirection}\n仅在本批次内作为补充输入，不改变账号定位与历史偏好；如与合规红线冲突，以合规红线为准。`
      : '';
    const libraryBrief = libraryTitles.length > 0
      ? `\n\n【历史选题标题（仅做文字去重参考，不是禁止主题）】\n${libraryTitles.slice(0, 200).map((title, index) => `${index + 1}. ${title}`).join('\n')}\n本批次不得生成与以上标题文字相同（忽略空格、全半角、大小写与常见标点差异）的标题；同一主题/观点可以用不同表达、切入角度、案例或延伸方向重新创作。`
      : '';
    // 创作只使用授权范围内的既有资料；不把账号定位、客户画像或历史内容作为外部搜索词。
    const persona = await this.personas?.contextForAccount(accountId);
    const phrases = await this.viral?.phrasesForPrompt(6, accountId);
    const creativeBrief = [persona ? `【本账号人物志】\n${persona}` : '', phrases].filter(Boolean).join('\n');
    // 热点雷达里与本账号/客户相关的近期热点，一并作为选题信号
    let radarBrief = '';
    try {
      const radarRows = await this.db
        .select({
          title: radarItems.title,
          siteName: radarItems.siteName,
          publishedAt: radarItems.publishedAt,
          relevance: radarItems.relevance,
        })
        .from(radarItems)
        .where(
          and(
            eq(radarItems.status, 'new'),
            sql`${radarItems.createdAt} > now() - interval '21 days'`,
            sql`(${radarItems.accountId} = ${accountId} or ${radarItems.accountId} is null) AND (${radarItems.clientId} IS NULL OR ${radarItems.clientId} = ${account?.clientId ?? null}::uuid)`,
          ),
        )
        .orderBy(desc(radarItems.relevance))
        .limit(8);

      if (radarRows.length > 0) {
        radarBrief = `\n\n【近 21 天热点雷达（按相关度，可作为选题由头）】\n${radarRows
          .map((row, index) => {
            const date = row.publishedAt ? row.publishedAt.toISOString().slice(0, 10) : '日期未知';
            return `${index + 1}. ${row.title}（${row.siteName || '来源未知'}，${date}）`;
          })
          .join('\n')}`;
      }
    } catch (error) {
      this.logger.warn(
        `读取热点雷达失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
    let methodContext = '';
    try {
      methodContext = await this.writingMethods.resolveText(accountId, account?.clientId ?? undefined);
    } catch (error) {
      this.logger.warn(
        `读取方法论失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // 四层账号记忆（事实底座 / 近30天台账 / 复盘沉淀 / 可编辑记忆卡），失败降级为空
    let accountMemoryContext = '';
    try {
      accountMemoryContext = await this.accountMemory.buildContext(accountId, { mode: 'topic' });
      if (accountMemoryContext) {
        this.logger.log(`选题注入账号记忆上下文：${accountMemoryContext.length} 字`);
      }
    } catch (error) {
      this.logger.warn(
        `读取账号记忆失败（选题按无记忆生成）：${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const memoryBrief = accountMemoryContext
      ? `\n\n【账号记忆（事实底座 / 近30天台账 / 复盘沉淀 / 可编辑记忆卡；据此避免重复与违背禁忌）】\n${accountMemoryContext}`
      : '';

    const dislikeBrief = await this.buildDislikeBrief(accountId);

    // 阶段四：知识学习沉淀 + 同行业对标账号/高表现作品，均按与当前任务的相关性检索，无数据不阻塞
    const knowledgeQuery = [
      account.accountPositioning,
      account.contentCategory,
      account.targetAudience,
      clientInfo?.industry ?? '',
      clientInfo?.businessProduct ?? '',
      topicDirection,
    ]
      .filter(Boolean)
      .join(' ');
    let knowledgeContext = '';
    if (this.knowledgeLearning) {
      try {
        knowledgeContext = await this.knowledgeLearning.promptContextFor({
          queryText: knowledgeQuery,
          accountId,
          clientId: account.clientId ?? undefined,
          top: 4,
        });
      } catch (error) {
        this.logger.warn(
          `检索知识学习沉淀失败（选题继续）：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    let benchmarkContext = '';
    if (this.benchmarks) {
      try {
        benchmarkContext = await this.benchmarks.promptContextFor({
          accountId,
          clientId: account.clientId ?? undefined,
          queryText: knowledgeQuery,
          top: 5,
        });
      } catch (error) {
        this.logger.warn(
          `读取对标账号参考失败（选题继续）：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    const knowledgeBrief = knowledgeContext ? `\n\n${knowledgeContext}` : '';
    const benchmarkBrief = benchmarkContext ? `\n\n${benchmarkContext}` : '';

    const operationPlanWithSearch = `${operationPlan}${directionBrief}${dislikeBrief}${libraryBrief}${memoryBrief}${
      methodContext ? `\n\n${methodContext}` : ''
    }${knowledgeBrief}${benchmarkBrief}${radarBrief}\n${creativeBrief}\n\n【时效要求】\n选题必须结合最近 3 个月的行业动态、政策或案例；不要用 2 年前的旧闻当新趋势。如果只找到旧信息，就做“常青型”选题，不要硬蹭过时热点。`;

    // 3. 调用 AI 插件生成选题（有明确调用次数上限，禁止无限循环；任何一次调用失败都不丢已有有效结果）
    const requestedCount = topicCount;
    const targetCount = Math.max(1, Math.min(topicCount, TOPIC_SINGLE_CALL_MAX));
    // 去重仅做标题文字级（不语义去重，同主题不同角度允许保留）：历史保留候选 + 历史采用 + 生效中的不喜欢
    const usedKeys = await this.collectHistoryTitleKeys(accountId);
    let modelCalls = 0;
    let duplicatesFiltered = 0;
    let qualityFiltered = 0;
    let replacedByRewrite = 0;
    let topUpFailures = 0;

    const callTopicModel = async (
      extraBrief: string,
      count: number,
      temperature: number,
    ): Promise<GeneratedTopicCandidate[]> => {
      if (modelCalls >= TOPIC_MODEL_CALL_LIMIT) return [];
      modelCalls += 1;
      const output = (await this.capabilityService
        .load(TOPIC_GENERATOR_PLUGIN_ID)
        .call('textToJson', {
          account_profile: accountProfile,
          operation_plan: `${operationPlanWithSearch}${extraBrief}`,
          topic_count: String(Math.max(1, Math.min(count, TOPIC_SINGLE_CALL_MAX))),
          topic_direction: topicDirection || '',
          // 选题要发散，用高温；脚本写正文再用低温收敛
          temperature,
        })) as TopicGeneratorOutput;
      return this.normalizeTopicCandidates(output);
    };

    this.logger.log(
      `开始调用 AI 选题生成插件，accountId=${accountId}，数量=${targetCount}`,
    );
    // 首次调用失败直接报错（此时还没有任何有效内容可保留）
    const firstBatch = await callTopicModel('', targetCount, 0.9);
    this.logger.log(`AI 选题生成完成（第 1 次调用），返回 ${firstBatch.length} 条选题`);
    if (firstBatch.length === 0) {
      throw new BadRequestException('AI 未生成任何选题，请重试');
    }

    // 4. 首批文字去重：只过滤重复标题，保留其余全部有效选题（不语义去重）
    let finalTopics: GeneratedTopicCandidate[] = [];
    for (const candidate of firstBatch) {
      const key = this.normalizeTopicTitle(candidate.title);
      if (!key || usedKeys.has(key)) {
        duplicatesFiltered += 1;
        continue;
      }
      usedKeys.add(key);
      finalTopics.push(candidate);
    }
    this.logger.log(
      `首批选题去重：AI返回 ${firstBatch.length} 条，保留 ${finalTopics.length} 条，过滤重复 ${firstBatch.length - finalTopics.length} 条`,
    );

    // 5. 批量质检（黑话/AI 偏好词、同批前 4 字雷同开头）：命中时最多 1 次轻量定向重写，
    //    重写结果只按需替换命中问题的条目或补充数量缺口，绝不用重写结果整体覆盖首批有效选题。
    const preQuality = this.detectTopicProblems(finalTopics);
    if (preQuality.bad.size > 0 && modelCalls < TOPIC_MODEL_CALL_LIMIT) {
      this.logger.warn(`选题批量质检命中待修正 ${preQuality.bad.size} 条：${preQuality.issues.join('；')}`);
      try {
        const correctionBrief = `\n\n【质检修正（定向重写）】\n上一批选题存在以下问题：${preQuality.issues.join('；')}。\n只需针对需要修正的选题，定向重写 ${preQuality.bad.size} 条替代选题：黑话/AI 词换成具体说法；开头雷同的换切入角度；标题与 coreHook 必须落到具体数字、动作、反常识、冲突或决策问题；不得与选题库已有标题或本批其他标题重复（同一主题可用不同表达、不同切入角度）。`;
        const rawRewrite = await callTopicModel(correctionBrief, preQuality.bad.size, 0.85);
        const usableRewrite: GeneratedTopicCandidate[] = [];
        const rewritePrefixSeen = new Set<string>();
        for (const candidate of rawRewrite) {
          const key = this.normalizeTopicTitle(candidate.title);
          if (!key || usedKeys.has(key)) {
            duplicatesFiltered += 1;
            continue;
          }
          // 重写结果自身命中黑话/AI 词的不采纳；同一开头前缀在重写结果中只保留 1 条
          if (this.hasTopicBlackWord(candidate)) {
            qualityFiltered += 1;
            continue;
          }
          const prefix = normalizeTopicOpening(candidate.title);
          if (prefix.length >= 4 && rewritePrefixSeen.has(prefix)) {
            qualityFiltered += 1;
            continue;
          }
          if (prefix.length >= 4) rewritePrefixSeen.add(prefix);
          usedKeys.add(key);
          usableRewrite.push(candidate);
        }
        if (usableRewrite.length > 0) {
          // 仅替换命中问题的条目：能替换几条换几条，换不满的保留原条目（不凭空丢失数量）
          const replaceTargets = preQuality.ordered.slice(0, usableRewrite.length);
          const replacedSet = new Set<number>(replaceTargets);
          const kept = finalTopics.filter((_, idx) => !replacedSet.has(idx));
          finalTopics = [...kept, ...usableRewrite.slice(0, replaceTargets.length)];
          replacedByRewrite = replaceTargets.length;
          // 重写结果比问题条目多出来的部分，用于填补首批去重留下的数量缺口
          const deficitAfterReplace = targetCount - finalTopics.length;
          if (deficitAfterReplace > 0 && usableRewrite.length > replaceTargets.length) {
            finalTopics = finalTopics.concat(
              usableRewrite.slice(replaceTargets.length, replaceTargets.length + deficitAfterReplace),
            );
          }
          this.logger.log(
            `选题质检定向替换：替换 ${replacedByRewrite} 条，保留首批有效 ${kept.length} 条，重写有效 ${usableRewrite.length} 条，当前共 ${finalTopics.length} 条`,
          );
        } else {
          this.logger.warn('选题质检重写未产生可用新标题（重复或质量不合格），保留首批有效选题不动');
        }
      } catch (error) {
        this.logger.warn(
          `选题质检重写失败，保留首批有效结果：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } else if (preQuality.bad.size === 0) {
      this.logger.log('选题批量质检通过：无黑话、无雷同开头');
    }

    // 6. 数量不足（首批重复 / 重写未补满）时有限次数补充生成：轮次与模型总调用次数双重封顶
    let topUpRounds = 0;
    while (
      finalTopics.length < targetCount &&
      topUpRounds < TOPIC_TOP_UP_ROUNDS &&
      modelCalls < TOPIC_MODEL_CALL_LIMIT
    ) {
      topUpRounds += 1;
      const deficit = targetCount - finalTopics.length;
      const want = Math.min(deficit, TOPIC_SINGLE_CALL_MAX);
      try {
        const topUpBrief = `\n\n【补充生成（第 ${topUpRounds} 次）】\n前面生成的选题中，部分标题与历史选题或本批其他标题文字重复、或已用于替换质检问题条目，当前还缺 ${deficit} 条。请补充生成 ${want} 条全新的候选选题：不得与历史选题或本批其他标题文字重复（忽略空格、全半角、大小写与常见标点）；同一主题允许用不同表达、不同切入角度重新创作；不得为凑数重复输出同一标题。`;
        const rawTopUp = await callTopicModel(topUpBrief, want, 0.9);
        if (rawTopUp.length === 0) break;
        let added = 0;
        for (const candidate of rawTopUp) {
          if (finalTopics.length >= targetCount) break;
          const key = this.normalizeTopicTitle(candidate.title);
          if (!key || usedKeys.has(key)) {
            duplicatesFiltered += 1;
            continue;
          }
          if (this.hasTopicBlackWord(candidate)) {
            qualityFiltered += 1;
            continue;
          }
          usedKeys.add(key);
          finalTopics.push(candidate);
          added += 1;
        }
        this.logger.log(
          `选题补足第 ${topUpRounds} 次：返回 ${rawTopUp.length} 条，有效新增 ${added} 条，当前 ${finalTopics.length}/${targetCount}，累计模型调用 ${modelCalls} 次`,
        );
      } catch (error) {
        topUpFailures += 1;
        this.logger.warn(
          `选题补足第 ${topUpRounds} 次失败（保留已有有效结果，继续后续有限重试）：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (finalTopics.length === 0) {
      throw new BadRequestException(
        `AI 返回的选题标题均与历史/本批文字重复，已累计调用模型 ${modelCalls} 次（含有限次补充生成）仍未能得到不重复的新选题（0 条）。请调整本次创作补充要求后重试。`,
      );
    }

    const now = Date.now();
    const values = finalTopics.map((t, i: number) => {
      const contentFormat = this.mapContentFormat(t.recommendedFormat);
      const coreHook = this.mergeCoreHook(t.contentDirection, t.coreHook);
      const publishDate = new Date(now + (i + 1) * 24 * 60 * 60 * 1000);

      return {
        accountId,
        title: t.title || '未命名选题',
        contentFormat,
        coreHook,
        suggestedPublishTime: publishDate,
        status: 'pending' as const,
        aiGenerated: true,
      };
    });

    const inserted = await this.db
      .insert(topics)
      .values(values)
      .returning({ id: topics.id });

    const generatedTopics: Topic[] = await Promise.all(
      inserted.map((row: { id: string }) => this.detail(row.id)),
    );

    const remainingQualityIssues = this.detectTopicProblems(finalTopics).issues;
    const warnings: string[] = [];
    if (finalTopics.length < requestedCount) {
      warnings.push(
        `目标 ${requestedCount} 条，实际生成 ${finalTopics.length} 条：重复过滤 ${duplicatesFiltered} 条${
          qualityFiltered > 0 ? `，质量过滤 ${qualityFiltered} 条` : ''
        }${topUpFailures > 0 ? `，补足重试失败 ${topUpFailures} 次` : ''}，已达到补充生成上限（最多 ${TOPIC_MODEL_CALL_LIMIT} 次模型调用）`,
      );
    }
    if (remainingQualityIssues.length > 0) {
      warnings.push(`仍有质检提示未消除：${remainingQualityIssues.slice(0, 3).join('；')}`);
    }

    return {
      topics: generatedTopics,
      count: generatedTopics.length,
      requestedCount,
      duplicatesFiltered,
      qualityFiltered,
      replacedByRewrite,
      remainingQualityIssues,
      modelCalls,
      warnings,
    };
  }

  /** 规范化模型返回的候选题（兼容驼峰/下划线字段名，过滤空标题） */
  private normalizeTopicCandidates(output: TopicGeneratorOutput | null | undefined): GeneratedTopicCandidate[] {
    const rawList = Array.isArray(output?.topics) ? output!.topics : [];
    const pick = (item: Record<string, unknown>, ...keys: string[]): string => {
      for (const k of keys) {
        const v = item[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return '';
    };
    const out: GeneratedTopicCandidate[] = [];
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as unknown as Record<string, unknown>;
      const title = pick(item, 'title');
      if (!title) continue;
      out.push({
        title,
        contentDirection: pick(item, 'contentDirection', 'content_direction'),
        coreHook: pick(item, 'coreHook', 'core_hook'),
        recommendedFormat:
          pick(item, 'recommendedFormat', 'recommended_format', 'contentFormat', 'content_format') ||
          'video_on_camera',
      });
    }
    return out;
  }

  /** 单条候选是否命中黑话/AI 偏好词 */
  private hasTopicBlackWord(candidate: GeneratedTopicCandidate): boolean {
    return analyzeTopicBatchQuality([{ title: candidate.title, coreHook: candidate.coreHook }]).blackWordHits.length > 0;
  }

  /**
   * 找出候选中质检命中的条目：黑话/AI 词命中 + 同前缀开头雷同（每组前缀保留第 1 条，其余视为待替换）。
   * ordered 为替换优先级：先替换黑话命中项，再替换雷同开头项。
   */
  private detectTopicProblems(list: GeneratedTopicCandidate[]): { bad: Set<number>; ordered: number[]; issues: string[] } {
    if (list.length === 0) return { bad: new Set<number>(), ordered: [], issues: [] };
    const quality = analyzeTopicBatchQuality(list.map((t) => ({ title: t.title, coreHook: t.coreHook })));
    const bad = new Set<number>();
    const blackIndexes: number[] = [];
    for (const hit of quality.blackWordHits) {
      if (!bad.has(hit.index)) {
        bad.add(hit.index);
        blackIndexes.push(hit.index);
      }
    }
    const openingIndexes: number[] = [];
    for (const group of quality.similarOpenings) {
      for (const idx of group.indexes.slice(1)) {
        if (!bad.has(idx)) {
          bad.add(idx);
          openingIndexes.push(idx);
        }
      }
    }
    return { bad, ordered: [...blackIndexes, ...openingIndexes], issues: quality.issues };
  }

  private buildAccountProfile(
    account: {
      accountName: string;
      platform: string;
      accountPositioning: string;
      contentCategory: string;
      contentTypeFocus: string;
      targetAudience: string;
      personaStyle: string;
      monetizationType: string;
      currentFollowers: number;
      updateFrequency: string;
      historicalHits: string;
      competitorAccounts: string;
      aiTopicSuggestions: string;
      recentPromotionGoals: string;
      targetResult: string;
      clientThoughts: string;
      complianceTaboos: string;
      operationStrategy?: unknown;
      differentiation?: string;
      conversionGuide?: string;
      appearanceBoundary?: string;
      competitionTrend?: string;
    },
    clientInfo: {
      clientName: string;
      industry: string;
      businessProduct: string;
      coreSellingPoints: string;
      budgetResources: string;
      currentSituation: string;
      complianceTaboos?: string;
    } | null,
  ): string {
    const redline = buildComplianceRedlineInfo(clientInfo?.complianceTaboos, account.complianceTaboos);
    const mergedTaboos = mergeComplianceTaboos(clientInfo?.complianceTaboos, account.complianceTaboos);
    const accountSection = `账号名称：${account.accountName}
平台：${account.platform}
账号定位：${account.accountPositioning}
内容垂类：${account.contentCategory}
内容类型侧重：${account.contentTypeFocus}
目标人群：${account.targetAudience}
近期推广目标：${account.recentPromotionGoals}
目标结果：${account.targetResult}
客户想法与偏好：${account.clientThoughts}
合规与品牌禁忌红线（合并客户级+账号级，严格遵守不得触碰）：${mergedTaboos || '暂无'}
  - 客户级合规禁忌：${redline.clientComplianceTaboos || '无'}
  - 账号级合规禁忌：${redline.accountComplianceTaboos || '无'}
人设风格：${account.personaStyle}
变现方式：${account.monetizationType}
当前粉丝量：${account.currentFollowers}
历史爆款：${account.historicalHits}
竞品账号：${account.competitorAccounts}
AI选题建议：${account.aiTopicSuggestions}
差异化特点与信任背书：${account.differentiation || '未填写'}
商业转化目标及引导方式：${account.conversionGuide || '未填写'}
出镜与配合边界：${account.appearanceBoundary || '未填写'}
竞争与趋势：${account.competitionTrend || '未填写'}`;

    const clientSection = clientInfo
      ? `

【客户公司背景】
客户名称：${clientInfo.clientName}
所属行业：${clientInfo.industry}
业务/产品：${clientInfo.businessProduct}
核心卖点：${clientInfo.coreSellingPoints}
预算与资源：${clientInfo.budgetResources}
当前现状：${clientInfo.currentSituation}`
      : '';

    return accountSection + clientSection;
  }

  /**
   * 内容创作策略（A 块）进入选题提示词：只包含 pillarMix / formatMix / validationFocus。
   * 发布频率与偏好发布时间属于发布排期规则（B 块），不进入选题/脚本提示词，也不使用 updateFrequency 兜底。
   * formatMix 只作内容呈现偏好参考，不强制限制本批选题数量。
   */
  private buildStrategyPlan(account: {
    operationStrategy?: unknown;
  }): string {
    const raw = (account.operationStrategy && typeof account.operationStrategy === 'object'
      ? account.operationStrategy
      : {}) as AccountOperationStrategy;
    const pillars = (raw.pillarMix || '').trim();
    const formats = (raw.formatMix || '').trim();
    const focus = (raw.validationFocus || '').trim();
    const phase = (raw.phaseFocus || '').trim();
    const lines = [
      pillars ? `主力栏目与粗配比：${pillars}` : '',
      formats ? `内容形式偏好（仅作呈现形式参考，不限制本批选题数量）：${formats}` : '',
      phase ? `阶段性重点：${phase}` : '',
      focus ? `近期创作调整要求：${focus}` : '',
    ].filter(Boolean);
    if (lines.length === 0) return '【内容创作策略】账号尚未填写内容创作策略，本次按账号档案、客户资料与账号运营策略创作。';
    return [
      '【内容创作策略（人工填写）】',
      ...lines,
      '',
      '以上内容创作策略与账号档案、客户资料、账号运营策略、双层合规禁忌共同作为创作依据；不要使用任何固定行业默认主题或未填写的排期规则。',
    ].join('\n');
  }

  private mapContentFormat(recommendedFormat: string): ContentFormat {
    const lower = recommendedFormat.trim().toLowerCase();
    // 常见中文/英文映射
    const mapping: Record<string, ContentFormat> = {
      '口播出镜': 'video_on_camera',
      '口播': 'video_on_camera',
      'video_on_camera': 'video_on_camera',
      '图文图集': 'image_carousel',
      '图文': 'image_carousel',
      'image_carousel': 'image_carousel',
      '素材混剪二创': 'material_montage',
      '素材混剪': 'material_montage',
      '混剪': 'material_montage',
      'material_montage': 'material_montage',
      '直播切片预告': 'live_snippet',
      '直播切片': 'live_snippet',
      'live_snippet': 'live_snippet',
      '短剧剧情': 'short_drama',
      '短剧': 'short_drama',
      'short_drama': 'short_drama',
      '知识分享': 'knowledge_sharing',
      'knowledge_sharing': 'knowledge_sharing',
    };
    if (mapping[lower]) return mapping[lower];
    if (isContentFormat(lower)) return lower;
    return 'video_on_camera';
  }

  private mergeCoreHook(
    contentDirection: string,
    coreHook: string,
  ): string {
    const direction = contentDirection?.trim();
    const hook = coreHook?.trim();
    if (direction && hook) {
      return `【内容方向】\n${direction}\n\n【核心看点】\n${hook}`;
    }
    return direction || hook || '';
  }
}
