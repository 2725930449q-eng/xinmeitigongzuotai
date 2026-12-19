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
import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import {
  accountDocuments,
  accountMemories,
  accounts,
  clientDocuments,
  reviews,
  scripts,
  topics,
} from '@server/database/schema';
import {
  ACCOUNT_MEMORY_CATEGORIES,
  CONTENT_FORMAT_LABELS,
  type AccountMemory,
  type AccountMemoryCategory,
  type AccountMemoryStatus,
  type AccountMemorySource,
  type ContentFormat,
} from '@shared/api.interface';
import type { CreateAccountMemoryDto, UpdateAccountMemoryDto } from './account-memory.dto';
import { extractScriptBody } from '../scripts/quality-checker';

const EXTRACT_MEMORY_PLUGIN_ID = 'account_memory_extractor_1';

/** 四层上下文各层字数上限与总上限（防止稀释人设与事实） */
const FACT_MAX_CHARS = 700;
const LEDGER_MAX_CHARS = 900;
const REVIEW_MAX_CHARS = 500;
const CARDS_MAX_CHARS = 500;
const CONTEXT_MAX_CHARS = 2600;

export interface BuildContextOptions {
  /** topic：选题生成；script：脚本生成/改稿 */
  mode: 'topic' | 'script';
  /** 排除当前脚本自身（避免把它当成“近期已写过”） */
  excludeScriptId?: string;
  /** 只取指定的生效记忆卡分类（不传=全部） */
  cardCategories?: AccountMemoryCategory[];
  /** 是否包含事实底座（默认 true） */
  includeFacts?: boolean;
  /** 是否包含近 30 天滚动台账（默认 true） */
  includeLedger?: boolean;
  /** 是否包含复盘沉淀（默认 true） */
  includeReviews?: boolean;
}

export interface ExtractedMemoryCandidate {
  category: AccountMemoryCategory;
  content: string;
  reason?: string;
}

function truncateChars(text: string, max: number): string {
  if (!text) return '';
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** 按行裁剪到字数上限，保留整行可读性 */
function clipLines(lines: string[], max: number): string {
  const out: string[] = [];
  let used = 0;
  for (const line of lines) {
    const remain = max - used;
    if (remain <= 0) break;
    if (line.length <= remain) {
      out.push(line);
      used += line.length + 1;
    } else {
      out.push(`${line.slice(0, Math.max(0, remain - 1))}…`);
      break;
    }
  }
  return out.join('\n');
}

@Injectable()
export class AccountMemoryService {
  private readonly logger = new Logger(AccountMemoryService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService) private readonly capabilityService: CapabilityService,
  ) {}

  // ============================================================
  // 记忆卡 CRUD（账号归属强校验，防止越权修改别的账号）
  // ============================================================

  private toMemory(row: typeof accountMemories.$inferSelect): AccountMemory {
    return {
      id: row.id,
      accountId: row.accountId,
      category: row.category as AccountMemoryCategory,
      content: row.content,
      source: row.source as AccountMemorySource,
      sourceId: row.sourceId ?? null,
      status: row.status as AccountMemoryStatus,
      pinned: row.pinned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async assertAccountExists(accountId: string): Promise<void> {
    const rows = await this.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);
    if (rows.length === 0) {
      throw new NotFoundException('账号不存在');
    }
  }

  async list(accountId: string, status?: string): Promise<AccountMemory[]> {
    await this.assertAccountExists(accountId);
    const conditions = [eq(accountMemories.accountId, accountId)];
    if (status) conditions.push(eq(accountMemories.status, status));
    const rows = await this.db
      .select()
      .from(accountMemories)
      .where(and(...conditions))
      .orderBy(desc(accountMemories.pinned), desc(accountMemories.updatedAt));
    return rows.map((row) => this.toMemory(row));
  }

  async create(accountId: string, dto: CreateAccountMemoryDto): Promise<AccountMemory> {
    await this.assertAccountExists(accountId);
    const content = (dto.content ?? '').trim();
    if (!content) throw new BadRequestException('记忆内容不能为空');
    const rows = await this.db
      .insert(accountMemories)
      .values({
        accountId,
        category: dto.category,
        content,
        source: 'manual',
        status: 'active',
        pinned: Boolean(dto.pinned),
      })
      .returning();
    return this.toMemory(rows[0]);
  }

  async update(
    accountId: string,
    id: string,
    dto: UpdateAccountMemoryDto,
  ): Promise<AccountMemory> {
    await this.assertAccountExists(accountId);
    const existing = await this.db
      .select({ id: accountMemories.id })
      .from(accountMemories)
      .where(and(eq(accountMemories.id, id), eq(accountMemories.accountId, accountId)))
      .limit(1);
    if (existing.length === 0) {
      throw new NotFoundException('账号记忆不存在');
    }

    const patch: Partial<typeof accountMemories.$inferInsert> = {};
    if (dto.category !== undefined) patch.category = dto.category;
    if (dto.content !== undefined) {
      const content = dto.content.trim();
      if (!content) throw new BadRequestException('记忆内容不能为空');
      patch.content = content;
    }
    if (dto.pinned !== undefined) patch.pinned = dto.pinned;
    if (dto.status !== undefined) patch.status = dto.status;

    if (Object.keys(patch).length === 0) {
      const rows = await this.db
        .select()
        .from(accountMemories)
        .where(and(eq(accountMemories.id, id), eq(accountMemories.accountId, accountId)))
        .limit(1);
      return this.toMemory(rows[0]);
    }

    patch.updatedAt = new Date();
    const rows = await this.db
      .update(accountMemories)
      .set(patch)
      .where(and(eq(accountMemories.id, id), eq(accountMemories.accountId, accountId)))
      .returning();
    if (rows.length === 0) {
      throw new NotFoundException('账号记忆不存在');
    }
    return this.toMemory(rows[0]);
  }

  async remove(accountId: string, id: string): Promise<void> {
    await this.assertAccountExists(accountId);
    const deleted = await this.db
      .delete(accountMemories)
      .where(and(eq(accountMemories.id, id), eq(accountMemories.accountId, accountId)))
      .returning({ id: accountMemories.id });
    if (deleted.length === 0) {
      throw new NotFoundException('账号记忆不存在');
    }
  }

  // ============================================================
  // 四层账号记忆上下文（事实底座 / 近30天台账 / 复盘沉淀 / 可编辑记忆卡）
  // 任意子查询失败都降级为空串，绝不阻塞主流程。
  // ============================================================

  private async buildFacts(accountId: string): Promise<string> {
    try {
      const accountRows = await this.db
        .select({ clientId: accounts.clientId })
        .from(accounts)
        .where(eq(accounts.id, accountId))
        .limit(1);
      const clientId = accountRows[0]?.clientId ?? null;

      type DocRow = { fileName: string | null; fileType: string | null; parsedText: string | null };
      const pickDoc = async (rows: DocRow[]): Promise<DocRow | null> => {
        const knowledge = rows.find(
          (row) => row.fileType === 'knowledge' && (row.parsedText ?? '').trim().length > 0,
        );
        if (knowledge) return knowledge;
        return rows.find((row) => (row.parsedText ?? '').trim().length > 0) ?? null;
      };

      let doc: DocRow | null = null;
      if (clientId) {
        const clientRows = await this.db
          .select({
            fileName: clientDocuments.fileName,
            fileType: clientDocuments.fileType,
            parsedText: clientDocuments.parsedText,
          })
          .from(clientDocuments)
          .where(
            and(
              eq(clientDocuments.clientId, clientId),
              eq(clientDocuments.parseStatus, 'success'),
            ),
          )
          .orderBy(desc(clientDocuments.createdAt))
          .limit(5);
        doc = await pickDoc(clientRows);
      }
      if (!doc) {
        const accountDocRows = await this.db
          .select({
            fileName: accountDocuments.fileName,
            fileType: accountDocuments.fileType,
            parsedText: accountDocuments.parsedText,
          })
          .from(accountDocuments)
          .where(
            and(
              eq(accountDocuments.accountId, accountId),
              eq(accountDocuments.parseStatus, 'success'),
            ),
          )
          .orderBy(desc(accountDocuments.createdAt))
          .limit(5);
        doc = await pickDoc(accountDocRows);
      }

      if (!doc || !(doc.parsedText ?? '').trim()) return '';
      const body = (doc.parsedText ?? '').replace(/\s+/g, ' ').trim();
      const text = `【事实底座（最高优先级，资料原文；${doc.fileName ?? '整理文档'}）】\n${body}`;
      return truncateChars(text, FACT_MAX_CHARS);
    } catch (error) {
      this.logger.warn(
        `读取事实底座失败，已降级为空：${error instanceof Error ? error.message : String(error)}`,
      );
      return '';
    }
  }

  private async buildLedger(accountId: string, excludeScriptId?: string): Promise<string> {
    const blocks: string[] = [];
    let used = 0;

    // 1) 近 30 天选题：通过/已写数量、形式分布、被淘汰（archived）标题
    try {
      const topicRows = await this.db
        .select({
          title: topics.title,
          status: topics.status,
          contentFormat: topics.contentFormat,
        })
        .from(topics)
        .where(
          and(
            eq(topics.accountId, accountId),
            sql`${topics.createdAt} > now() - interval '30 days'`,
          ),
        );

      if (topicRows.length > 0) {
        const adopted = topicRows.filter((row) =>
          ['approved', 'scripted', 'published'].includes(row.status),
        );
        const dropped = topicRows.filter((row) => row.status === 'archived');
        const formatCount = new Map<string, number>();
        for (const row of adopted) {
          const label =
            CONTENT_FORMAT_LABELS[row.contentFormat as ContentFormat] ?? row.contentFormat;
          formatCount.set(label, (formatCount.get(label) ?? 0) + 1);
        }
        const formatText =
          [...formatCount.entries()].map(([label, count]) => `${label}${count}条`).join('、') ||
          '暂无';
        const topicLines = [
          `【近30天选题概况】已通过/已写脚本 ${adopted.length} 条；内容形式分布：${formatText}`,
        ];
        if (dropped.length > 0) {
          const titles = dropped
            .slice(0, 10)
            .map((row) => `「${row.title}」`)
            .join('、');
          topicLines.push(`已淘汰/未采纳选题（避免重复类似角度）：${titles}`);
        }
        const topicBlock = clipLines(topicLines, 340);
        blocks.push(topicBlock);
        used += topicBlock.length + 1;
      }
    } catch (error) {
      this.logger.warn(
        `读取近30天选题台账失败，已跳过：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // 2) 近 30 天已写脚本（排除 in_progress/failed 与当前脚本自身，最多 12 条）
    try {
      const conditions = [
        eq(scripts.accountId, accountId),
        sql`${scripts.createdAt} > now() - interval '30 days'`,
        notInArray(scripts.status, ['in_progress', 'failed']),
      ];
      if (excludeScriptId) conditions.push(sql`${scripts.id} <> ${excludeScriptId}`);
      const scriptRows = await this.db
        .select({
          title: scripts.title,
          hook: scripts.hook,
          summary: scripts.summary,
          content: scripts.content,
          createdAt: scripts.createdAt,
        })
        .from(scripts)
        .where(and(...conditions))
        .orderBy(desc(scripts.createdAt))
        .limit(12);

      if (scriptRows.length > 0) {
        const remaining = LEDGER_MAX_CHARS - used;
        if (remaining > 80) {
          const lines = [
            '【近30天已写脚本（近期已写过，禁止雷同开头、重复案例或照抄结构）】',
            ...scriptRows.map((row) => {
              const date = row.createdAt.toISOString().slice(5, 10);
              const title = (row.title ?? '').trim().slice(0, 40);
              const hook = (row.hook ?? '').trim().replace(/\s+/g, ' ').slice(0, 30) || '无';
              const fallbackBody = extractScriptBody(row.content ?? '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 70);
              const summary = (row.summary ?? '').trim() || fallbackBody || '无摘要';
              return `- [${date}] ${title}｜钩子：${hook}｜摘要：${summary}`;
            }),
          ];
          blocks.push(clipLines(lines, remaining));
          used += remaining;
        }
      }
    } catch (error) {
      this.logger.warn(
        `读取近30天脚本台账失败，已跳过：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return truncateChars(blocks.join('\n'), LEDGER_MAX_CHARS);
  }

  private async buildReviews(accountId: string): Promise<string> {
    try {
      const rows = await this.db
        .select({
          period: reviews.period,
          summary: reviews.summary,
          insights: reviews.insights,
          suggestions: reviews.suggestions,
        })
        .from(reviews)
        .where(eq(reviews.accountId, accountId))
        .orderBy(desc(reviews.createdAt))
        .limit(3);
      if (rows.length === 0) return '';
      const lines: string[] = ['【最近复盘沉淀】'];
      for (const row of rows) {
        const insights =
          Array.isArray(row.insights) && row.insights.length > 0
            ? row.insights.join('；')
            : '无';
        const suggestions =
          Array.isArray(row.suggestions) && row.suggestions.length > 0
            ? row.suggestions.join('；')
            : '无';
        lines.push(`- [${row.period}] ${row.summary}｜洞察：${insights}｜建议：${suggestions}`);
      }
      return truncateChars(clipLines(lines, REVIEW_MAX_CHARS), REVIEW_MAX_CHARS);
    } catch (error) {
      this.logger.warn(
        `读取复盘沉淀失败，已跳过：${error instanceof Error ? error.message : String(error)}`,
      );
      return '';
    }
  }

  private async buildCards(
    accountId: string,
    categories?: AccountMemoryCategory[],
  ): Promise<string> {
    try {
      const conditions = [
        eq(accountMemories.accountId, accountId),
        eq(accountMemories.status, 'active'),
      ];
      if (categories && categories.length > 0) {
        conditions.push(inArray(accountMemories.category, categories));
      }
      const rows = await this.db
        .select()
        .from(accountMemories)
        .where(and(...conditions))
        .orderBy(desc(accountMemories.pinned), desc(accountMemories.updatedAt))
        .limit(40);
      if (rows.length === 0) return '';

      const lines: string[] = ['【可编辑账号记忆卡（已人工确认生效，优先级高于方法论）】'];
      for (const category of ACCOUNT_MEMORY_CATEGORIES) {
        const group = rows.filter((row) => row.category === category);
        if (group.length === 0) continue;
        const labelMap: Record<string, string> = {
          strategy: '阶段策略',
          preference: '表达偏好',
          taboo: '禁用话题或词',
          fact: '业务事实补充',
          diff_learning: '改稿沉淀',
        };
        lines.push(`## ${labelMap[category] ?? category}`);
        for (const row of group) {
          const text = truncateChars(row.content.replace(/\s+/g, ' ').trim(), 120);
          lines.push(`- ${row.pinned ? '★ ' : ''}${text}`);
        }
      }
      return clipLines(lines, CARDS_MAX_CHARS);
    } catch (error) {
      this.logger.warn(
        `读取账号记忆卡失败，已跳过：${error instanceof Error ? error.message : String(error)}`,
      );
      return '';
    }
  }

  /** 汇总四层账号记忆，严格控制总长 ≤2600 字；各子层失败自动降级 */
  async buildContext(accountId: string, opts: BuildContextOptions): Promise<string> {
    try {
      if (!accountId) return '';
      const parts: string[] = [];
      if (opts.includeFacts !== false) {
        const facts = await this.buildFacts(accountId);
        if (facts) parts.push(facts);
      }
      if (opts.includeLedger !== false) {
        const ledger = await this.buildLedger(accountId, opts.excludeScriptId);
        if (ledger) parts.push(ledger);
      }
      if (opts.includeReviews !== false) {
        const reviewsText = await this.buildReviews(accountId);
        if (reviewsText) parts.push(reviewsText);
      }
      const cards = await this.buildCards(accountId, opts.cardCategories);
      if (cards) parts.push(cards);
      return truncateChars(parts.join('\n\n'), CONTEXT_MAX_CHARS);
    } catch (error) {
      this.logger.warn(
        `构建账号记忆上下文失败，已降级为空：${error instanceof Error ? error.message : String(error)}`,
      );
      return '';
    }
  }

  // ============================================================
  // 改稿 Diff 学习（二期）：AI 初稿 vs 审核终稿 → 0-3 条待确认记忆
  // ============================================================

  /** 调 account_memory_extractor_1 提炼，去重后写入 pending；不抛异常（失败返回空） */
  async extractMemoriesFromDiff(params: {
    accountId: string;
    scriptId: string;
    draft: string;
    finalContent: string;
  }): Promise<AccountMemory[]> {
    const draft = (params.draft ?? '').trim();
    const finalContent = (params.finalContent ?? '').trim();
    if (!draft || !finalContent) return [];

    let rawMemories: Array<{ category?: string; content?: string; reason?: string }> = [];
    try {
      const result = (await this.capabilityService
        .load(EXTRACT_MEMORY_PLUGIN_ID)
        .call('textToJson', {
          ai_draft: draft.slice(0, 6000),
          final_draft: finalContent.slice(0, 6000),
        })) as { memories?: Array<{ category?: string; content?: string; reason?: string }> };
      rawMemories = Array.isArray(result?.memories) ? result.memories : [];
    } catch (error) {
      this.logger.warn(
        `改稿记忆提炼失败（不影响审核）：${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }

    const allowed = new Set<string>(['preference', 'taboo', 'strategy']);
    const candidates: Array<{ category: AccountMemoryCategory; content: string }> = [];
    for (const item of rawMemories) {
      const category = String(item?.category ?? '').trim();
      const content = String(item?.content ?? '').trim().slice(0, 60);
      if (!allowed.has(category) || !content) continue;
      if (candidates.some((candidate) => candidate.content === content)) continue;
      candidates.push({ category: category as AccountMemoryCategory, content });
      if (candidates.length >= 3) break;
    }
    if (candidates.length === 0) return [];

    const normalize = (value: string) =>
      value
        .replace(/[\s，。！？、,.;:：!?；"'“”‘’（）()]/g, '')
        .toLowerCase();

    let existingRows: Array<{ content: string }> = [];
    try {
      existingRows = await this.db
        .select({ content: accountMemories.content })
        .from(accountMemories)
        .where(eq(accountMemories.accountId, params.accountId));
    } catch (error) {
      this.logger.warn(
        `读取已有账号记忆失败：${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
    const existingKeys = existingRows.map((row) => normalize(row.content)).filter(Boolean);

    const inserted: AccountMemory[] = [];
    for (const candidate of candidates) {
      const key = normalize(candidate.content);
      if (!key) continue;
      const duplicated = existingKeys.some(
        (existing) =>
          existing === key ||
          (existing.length >= 6 && (existing.includes(key) || key.includes(existing))),
      );
      if (duplicated) continue;
      try {
        const rows = await this.db
          .insert(accountMemories)
          .values({
            accountId: params.accountId,
            category: candidate.category,
            content: candidate.content,
            source: 'script_diff',
            sourceId: params.scriptId,
            status: 'pending',
            pinned: false,
          })
          .returning();
        if (rows.length > 0) {
          existingKeys.push(key);
          inserted.push(this.toMemory(rows[0]));
        }
      } catch (error) {
        this.logger.warn(
          `写入待确认记忆失败：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (inserted.length > 0) {
      this.logger.log(`改稿学习：为账号 ${params.accountId} 生成 ${inserted.length} 条待确认记忆`);
    }
    return inserted;
  }
}
