import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { accounts, clients, accountDocuments, personas, personaAccountLinks } from '@server/database/schema';
import { eq, and, desc, count, sql, ilike, or, inArray } from 'drizzle-orm';
import { decodeAccountPlatforms, encodeAccountPlatforms } from '@shared/account-platforms';
import type {
  Account,
  AccountListResponse,
  AccountOperationStrategy,
  AccountPublishRule,
  AccountCreateRequest,
  AccountUpdateRequest,
  AccountDocument,
  AccountDocumentListResponse,
  AccountKbSummary,
} from '@shared/api.interface';
import type {
  CreateAccountDto,
  UpdateAccountDto,
  AccountQueryDto,
} from './accounts.dto';

@Injectable()
export class AccountsService {
  private readonly logger = new Logger(AccountsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  private encodePlatforms(dto: { platforms?: unknown; platform?: unknown }): string {
    try { return encodeAccountPlatforms(dto.platforms, dto.platform); }
    catch (error) { throw new BadRequestException((error as Error).message); }
  }

  private normalizeStrategy(raw: unknown): AccountOperationStrategy {
    const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const pick = (key: keyof AccountOperationStrategy): string => {
      const val = obj[key];
      return typeof val === 'string' ? val.trim() : '';
    };
    return {
      publishFrequency: pick('publishFrequency'),
      publishTimeSlots: pick('publishTimeSlots'),
      pillarMix: pick('pillarMix'),
      formatMix: pick('formatMix'),
      validationFocus: pick('validationFocus'),
      phaseFocus: pick('phaseFocus'),
      goalPeriod: pick('goalPeriod'),
      publishRhythmNote: pick('publishRhythmNote'),
    };
  }

  private normalizePublishRule(raw: unknown): AccountPublishRule {
    const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const out: AccountPublishRule = {};
    const modes = ['daily_count', 'interval_days', 'weekly_days', 'weekly_count'];
    if (typeof obj.mode === 'string' && modes.includes(obj.mode)) {
      out.mode = obj.mode as AccountPublishRule['mode'];
    }
    const posInt = (v: unknown, max = 99): number | undefined => {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
      return Number.isFinite(n) ? Math.max(1, Math.min(max, Math.round(n))) : undefined;
    };
    if (posInt(obj.dailyCount) !== undefined) out.dailyCount = posInt(obj.dailyCount);
    if (posInt(obj.intervalDays, 365) !== undefined) out.intervalDays = posInt(obj.intervalDays, 365);
    if (posInt(obj.intervalCount) !== undefined) out.intervalCount = posInt(obj.intervalCount);
    if (posInt(obj.weeklyCount, 99) !== undefined) out.weeklyCount = posInt(obj.weeklyCount, 99);
    const dayList = (v: unknown): number[] | undefined => {
      if (!Array.isArray(v)) return undefined;
      const arr = Array.from(new Set(v.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 7)))
        .sort((a, b) => a - b);
      return arr.length ? arr : undefined;
    };
    if (dayList(obj.weeklyDays)) out.weeklyDays = dayList(obj.weeklyDays);
    if (dayList(obj.weeklyExecDays)) out.weeklyExecDays = dayList(obj.weeklyExecDays);
    if (Array.isArray(obj.timeSlots)) {
      const slots = Array.from(new Set(obj.timeSlots
        .map((t) => String(t ?? '').trim())
        .filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))));
      if (slots.length) out.timeSlots = slots;
    }
    if (typeof obj.effectiveDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.effectiveDate.trim())) {
      out.effectiveDate = obj.effectiveDate.trim();
    }
    if (Array.isArray(obj.platforms)) {
      const ps = Array.from(new Set(obj.platforms
        .map((x) => String(x))
        .filter((x) => ['douyin', 'shipinhao', 'xiaohongshu', 'bilibili'].includes(x)))) as AccountPublishRule['platforms'];
      if (ps?.length) out.platforms = ps;
    }
    if (typeof obj.reminderEnabled === 'boolean') out.reminderEnabled = obj.reminderEnabled;
    if (typeof obj.paused === 'boolean') out.paused = obj.paused;
    return out;
  }

  private toAccount(
    row: Omit<typeof accounts.$inferSelect, 'personaId' | 'operationStrategy' | 'kbSynced'> & {
      personaId?: string | null;
      operationStrategy?: unknown;
      clientName?: string | null;
      clientComplianceTaboos?: string | null;
      personaIds?: string[];
      primaryPersonaId?: string | null;
    },
  ): Account {
    const kbSummary = row.kbSummary as unknown as AccountKbSummary | null | undefined;
    const operationStrategy = this.normalizeStrategy(row.operationStrategy);
    const publishRule = this.normalizePublishRule((row as { publishRule?: unknown }).publishRule);
    return {
      id: row.id,
      accountName: row.accountName,
      monetizationType: row.monetizationType as Account['monetizationType'],
      platform: (decodeAccountPlatforms(row.platform)[0] ?? row.platform) as Account['platform'],
      platforms: decodeAccountPlatforms(row.platform),
      accountPositioning: row.accountPositioning,
      contentCategory: row.contentCategory,
      contentTypeFocus: row.contentTypeFocus,
      targetAudience: row.targetAudience,
      recentPromotionGoals: row.recentPromotionGoals,
      targetResult: row.targetResult,
      clientThoughts: row.clientThoughts,
      complianceTaboos: row.complianceTaboos,
      clientComplianceTaboos: row.clientComplianceTaboos ?? undefined,
      operationStrategy,
      publishRule,
      remark: row.remark,
      currentFollowers: row.currentFollowers,
      // 不再用策略卡兜底成真实发布频率，避免把旧/兜底展示值当成用户确认的排期规则
      updateFrequency: row.updateFrequency || '',
      personaStyle: row.personaStyle,
      historicalHits: row.historicalHits,
      competitorAccounts: row.competitorAccounts,
      aiTopicSuggestions: row.aiTopicSuggestions,
      differentiation: (row as { differentiation?: string }).differentiation ?? '',
      conversionGuide: (row as { conversionGuide?: string }).conversionGuide ?? '',
      appearanceBoundary: (row as { appearanceBoundary?: string }).appearanceBoundary ?? '',
      competitionTrend: (row as { competitionTrend?: string }).competitionTrend ?? '',
      platformStrategy: (row as { platformStrategy?: string }).platformStrategy ?? '',
      personaIds: (row as { personaIds?: string[] }).personaIds ?? [],
      primaryPersonaId: (row as { primaryPersonaId?: string | null }).primaryPersonaId ?? null,
      clientId: row.clientId ?? undefined,
      clientName: row.clientName ?? undefined,
      kbSummary: kbSummary ?? undefined,
      kbUpdatedAt: row.kbUpdatedAt ? row.kbUpdatedAt.toISOString() : undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toAccountDocument(
    row: typeof accountDocuments.$inferSelect,
  ): AccountDocument {
    return {
      id: row.id,
      accountId: row.accountId,
      fileName: row.fileName,
      fileType: row.fileType,
      fileSize: row.fileSize,
      fileUrl: row.fileUrl ?? undefined,
      filePath: row.filePath ?? undefined,
      bucketId: row.bucketId ?? undefined,
      parsedText: row.parsedText ?? undefined,
      parseStatus: row.parseStatus as AccountDocument['parseStatus'],
      parseError: row.parseError ?? undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getList(query: AccountQueryDto): Promise<AccountListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;
    const offset = (page - 1) * pageSize;

    const conditions = [];
    if (query.platform) {
      conditions.push(sql`${query.platform} = ANY(string_to_array(${accounts.platform}, ','))`);
    }
    if (query.monetizationType) {
      conditions.push(eq(accounts.monetizationType, query.monetizationType));
    }
    if (query.clientId) {
      conditions.push(eq(accounts.clientId, query.clientId));
    }

    if (query.keyword) {
      const kw = `%${query.keyword.trim()}%`;
      conditions.push(
        or(
          ilike(accounts.accountName, kw),
          ilike(accounts.contentCategory, kw),
          ilike(accounts.accountPositioning, kw),
          ilike(clients.clientName, kw),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, totalResult] = await Promise.all([
      this.db
        .select({
          id: accounts.id,
          accountName: accounts.accountName,
          monetizationType: accounts.monetizationType,
          platform: accounts.platform,
          accountPositioning: accounts.accountPositioning,
          contentCategory: accounts.contentCategory,
          contentTypeFocus: accounts.contentTypeFocus,
          targetAudience: accounts.targetAudience,
          recentPromotionGoals: accounts.recentPromotionGoals,
          targetResult: accounts.targetResult,
          clientThoughts: accounts.clientThoughts,
          complianceTaboos: accounts.complianceTaboos,
          remark: accounts.remark,
          currentFollowers: accounts.currentFollowers,
          updateFrequency: accounts.updateFrequency,
          personaStyle: accounts.personaStyle,
          historicalHits: accounts.historicalHits,
          competitorAccounts: accounts.competitorAccounts,
          aiTopicSuggestions: accounts.aiTopicSuggestions,
          differentiation: accounts.differentiation,
          conversionGuide: accounts.conversionGuide,
          appearanceBoundary: accounts.appearanceBoundary,
          competitionTrend: accounts.competitionTrend,
          platformStrategy: accounts.platformStrategy,
          clientId: accounts.clientId,
          createdAt: accounts.createdAt,
          createdBy: accounts.createdBy,
          updatedAt: accounts.updatedAt,
          updatedBy: accounts.updatedBy,
          kbSummary: accounts.kbSummary,
          operationStrategy: accounts.operationStrategy,
          publishRule: accounts.publishRule,
          kbUpdatedAt: accounts.kbUpdatedAt,
          clientName: clients.clientName,
          clientComplianceTaboos: clients.complianceTaboos,
        })
        .from(accounts)
        .leftJoin(clients, eq(accounts.clientId, clients.id))
        .where(whereClause)
        .orderBy(desc(accounts.createdAt))
        .limit(pageSize)
        .offset(offset),
      this.db
        .select({ count: count() })
        .from(accounts)
        .leftJoin(clients, eq(accounts.clientId, clients.id))
        .where(whereClause),
    ]);

    const total = totalResult[0]?.count ?? 0;
    const linksMap = await this.getPersonaLinksMap(rows.map((row) => row.id));
    const items: Account[] = rows.map((row) => {
      const links = linksMap.get(row.id);
      return this.toAccount({
        ...row,
        personaIds: links?.personaIds ?? [],
        primaryPersonaId: links?.primaryPersonaId ?? null,
      });
    });

    return { items, total, page, pageSize };
  }

  async getById(id: string): Promise<Account> {
    const results = await this.db
      .select({
        id: accounts.id,
        accountName: accounts.accountName,
        monetizationType: accounts.monetizationType,
        platform: accounts.platform,
        accountPositioning: accounts.accountPositioning,
        contentCategory: accounts.contentCategory,
        contentTypeFocus: accounts.contentTypeFocus,
        targetAudience: accounts.targetAudience,
        recentPromotionGoals: accounts.recentPromotionGoals,
        targetResult: accounts.targetResult,
        clientThoughts: accounts.clientThoughts,
        complianceTaboos: accounts.complianceTaboos,
        remark: accounts.remark,
        currentFollowers: accounts.currentFollowers,
        updateFrequency: accounts.updateFrequency,
        personaStyle: accounts.personaStyle,
        historicalHits: accounts.historicalHits,
        competitorAccounts: accounts.competitorAccounts,
        aiTopicSuggestions: accounts.aiTopicSuggestions,
        differentiation: accounts.differentiation,
        conversionGuide: accounts.conversionGuide,
        appearanceBoundary: accounts.appearanceBoundary,
        competitionTrend: accounts.competitionTrend,
        platformStrategy: accounts.platformStrategy,
        clientId: accounts.clientId,
        createdAt: accounts.createdAt,
        createdBy: accounts.createdBy,
        updatedAt: accounts.updatedAt,
        updatedBy: accounts.updatedBy,
        kbSummary: accounts.kbSummary,
        operationStrategy: accounts.operationStrategy,
        publishRule: accounts.publishRule,
        kbUpdatedAt: accounts.kbUpdatedAt,
        clientName: clients.clientName,
        clientComplianceTaboos: clients.complianceTaboos,
      })
      .from(accounts)
      .leftJoin(clients, eq(accounts.clientId, clients.id))
      .where(eq(accounts.id, id))
      .limit(1);

    if (results.length === 0) {
      throw new NotFoundException('账号不存在');
    }

    const linksMap = await this.getPersonaLinksMap([id]);
    const links = linksMap.get(id);
    return this.toAccount({
      ...results[0],
      personaIds: links?.personaIds ?? [],
      primaryPersonaId: links?.primaryPersonaId ?? null,
    });
  }

  /** 批量读取账号关联的人物志（以 persona_account_links 为准，并兼容旧 accounts.persona_id 单值） */
  private async getPersonaLinksMap(
    accountIds: string[],
  ): Promise<Map<string, { personaIds: string[]; primaryPersonaId: string | null }>> {
    const map = new Map<string, { personaIds: string[]; primaryPersonaId: string | null }>();
    if (accountIds.length === 0) return map;
    const linkRows = await this.db
      .select({
        accountId: personaAccountLinks.accountId,
        personaId: personaAccountLinks.personaId,
        isPrimary: personaAccountLinks.isPrimary,
      })
      .from(personaAccountLinks)
      .where(inArray(personaAccountLinks.accountId, accountIds));
    for (const row of linkRows) {
      if (!map.has(row.accountId)) map.set(row.accountId, { personaIds: [], primaryPersonaId: null });
      const entry = map.get(row.accountId)!;
      if (!entry.personaIds.includes(row.personaId)) entry.personaIds.push(row.personaId);
      if (row.isPrimary) entry.primaryPersonaId = row.personaId;
    }
    // 兼容历史未迁移的旧单值绑定：仅当账号尚无任何关联记录时采用（已有 links 的账号以关联表为准，旧列只是主要出镜人物镜像）
    const legacyRows = await this.db
      .select({ id: accounts.id, personaId: accounts.personaId })
      .from(accounts)
      .where(inArray(accounts.id, accountIds));
    for (const row of legacyRows) {
      if (!row.personaId) continue;
      if (map.has(row.id)) continue;
      map.set(row.id, { personaIds: [row.personaId], primaryPersonaId: row.personaId });
    }
    return map;
  }

  /**
   * 校验并解析账号关联的人物志选择（不写库，供 create 预校验与 sync 落库共用）：
   * - 人物志必须存在；
   * - 不允许跨客户：人物志所属客户必须为空或与账号一致；人物志未指定客户时自动归属账号客户；
   * - 账号未归属客户时不能关联人物志；
   * - 同一账号至多一个主要出镜人物（primaryPersonaId 必须在关联列表内）。
   */
  private async resolvePersonaLinks(
    accountId: string | null,
    personaIds: string[] | undefined,
    primaryPersonaId: string | null | undefined,
    accountClientId: string | null,
  ): Promise<{ nextIds: string[]; finalPrimary: string | null; needClient: string[]; existingIds: string[] }> {
    if (personaIds === undefined && primaryPersonaId === undefined) {
      return { nextIds: [], finalPrimary: null, needClient: [], existingIds: [] };
    }
    let existingIds: string[] = [];
    let existingPrimary: string | null = null;
    if (accountId) {
      const existing = await this.db
        .select({ personaId: personaAccountLinks.personaId, isPrimary: personaAccountLinks.isPrimary })
        .from(personaAccountLinks)
        .where(eq(personaAccountLinks.accountId, accountId));
      existingIds = existing.map((e) => e.personaId);
      existingPrimary = existing.find((e) => e.isPrimary)?.personaId ?? null;
    }
    let nextIds: string[];
    if (personaIds === undefined) {
      // 仅调整主要出镜人物（未传 personaIds）时，沿用账号现有全部关联（以关联表为准，兼容旧单值列）
      nextIds = accountId ? ((await this.getPersonaLinksMap([accountId])).get(accountId)?.personaIds ?? []) : [];
    } else {
      nextIds = Array.from(new Set(personaIds.filter(Boolean)));
    }
    let finalPrimary: string | null = null;
    let needClient: string[] = [];
    if (nextIds.length > 0) {
      if (!accountClientId) {
        throw new BadRequestException('账号尚未归属客户，请先将账号归属到客户项目后再关联人物志');
      }
      const personaRows = await this.db
        .select({ id: personas.id, name: personas.name, clientId: personas.clientId })
        .from(personas)
        .where(inArray(personas.id, nextIds));
      if (personaRows.length !== nextIds.length) {
        throw new BadRequestException('关联的人物志不存在，请刷新后重试');
      }
      for (const pr of personaRows) {
        if (pr.clientId && pr.clientId !== accountClientId) {
          throw new BadRequestException(`人物志「${pr.name}」属于其他客户，不允许跨客户关联`);
        }
      }
      needClient = personaRows.filter((pr) => !pr.clientId).map((pr) => pr.id);
      if (primaryPersonaId !== undefined && primaryPersonaId !== null) {
        if (!nextIds.includes(primaryPersonaId)) {
          throw new BadRequestException('主要出镜人物必须在已关联的人物志中选择');
        }
        finalPrimary = primaryPersonaId;
      } else if (primaryPersonaId === null) {
        finalPrimary = nextIds[0] ?? null;
      } else if (existingPrimary && nextIds.includes(existingPrimary)) {
        finalPrimary = existingPrimary;
      } else {
        finalPrimary = nextIds[0] ?? null;
      }
    } else if (primaryPersonaId) {
      throw new BadRequestException('取消全部关联后不能保留主要出镜人物');
    }
    return { nextIds, finalPrimary, needClient, existingIds };
  }

  /** 同步账号关联的人物志（以 persona_account_links 为准，accounts.persona_id 仅作主要出镜人物兼容镜像） */
  private async syncPersonaLinks(
    accountId: string,
    personaIds: string[] | undefined,
    primaryPersonaId: string | null | undefined,
    accountClientId: string | null,
  ): Promise<void> {
    if (personaIds === undefined && primaryPersonaId === undefined) return;
    const { nextIds, finalPrimary, needClient, existingIds } = await this.resolvePersonaLinks(
      accountId,
      personaIds,
      primaryPersonaId,
      accountClientId,
    );
    if (needClient.length > 0 && accountClientId) {
      await this.db
        .update(personas)
        .set({ clientId: accountClientId, updatedAt: new Date() })
        .where(inArray(personas.id, needClient));
    }

    await this.db
      .update(personaAccountLinks)
      .set({ isPrimary: false, updatedAt: new Date() })
      .where(eq(personaAccountLinks.accountId, accountId));

    const toRemove = existingIds.filter((pid) => !nextIds.includes(pid));
    if (toRemove.length > 0) {
      await this.db
        .delete(personaAccountLinks)
        .where(and(eq(personaAccountLinks.accountId, accountId), inArray(personaAccountLinks.personaId, toRemove)));
    }
    for (const pid of nextIds) {
      if (existingIds.includes(pid)) {
        await this.db
          .update(personaAccountLinks)
          .set({ isPrimary: pid === finalPrimary, clientId: accountClientId, updatedAt: new Date() })
          .where(and(eq(personaAccountLinks.accountId, accountId), eq(personaAccountLinks.personaId, pid)));
      } else {
        await this.db.insert(personaAccountLinks).values({
          personaId: pid,
          accountId,
          clientId: accountClientId,
          isPrimary: pid === finalPrimary,
        });
      }
    }
    await this.db
      .update(accounts)
      .set({ personaId: finalPrimary })
      .where(eq(accounts.id, accountId));
  }

  async getByIdWithDocuments(id: string): Promise<Account> {
    const account = await this.getById(id);
    const { items } = await this.getDocuments(id);
    (account as Account & { documents?: AccountDocument[] }).documents = items;
    return account;
  }

  async create(dto: CreateAccountDto): Promise<Account> {
    const normalizedStrategy = dto.operationStrategy
      ? this.normalizeStrategy(dto.operationStrategy)
      : this.normalizeStrategy(dto.updateFrequency ? { publishFrequency: dto.updateFrequency } : {});
    const insertData: typeof accounts.$inferInsert = {
      accountName: dto.accountName,
      monetizationType: dto.monetizationType,
      platform: this.encodePlatforms(dto),
      accountPositioning: dto.accountPositioning ?? '',
      contentCategory: dto.contentCategory ?? '',
      contentTypeFocus: dto.contentTypeFocus ?? '',
      targetAudience: dto.targetAudience ?? '',
      recentPromotionGoals: dto.recentPromotionGoals ?? '',
      targetResult: dto.targetResult ?? '',
      clientThoughts: dto.clientThoughts ?? '',
      complianceTaboos: dto.complianceTaboos ?? '',
      remark: dto.remark ?? '',
      currentFollowers: dto.currentFollowers,
      updateFrequency: (dto.updateFrequency ?? '').slice(0, 100),
      personaStyle: dto.personaStyle ?? '',
      historicalHits: dto.historicalHits ?? '',
      competitorAccounts: dto.competitorAccounts ?? '',
      aiTopicSuggestions: dto.aiTopicSuggestions ?? '',
      differentiation: dto.differentiation ?? '',
      conversionGuide: dto.conversionGuide ?? '',
      appearanceBoundary: dto.appearanceBoundary ?? '',
      competitionTrend: dto.competitionTrend ?? '',
      platformStrategy: dto.platformStrategy ?? '',
      operationStrategy: normalizedStrategy as unknown as Record<string, unknown>,
      publishRule: this.normalizePublishRule(dto.publishRule) as unknown as Record<string, unknown>,
      clientId: dto.clientId ?? null,
    };

    if (dto.personaIds !== undefined || dto.primaryPersonaId !== undefined) {
      // 先校验人物志选择，避免校验失败时残留已插入的账号行
      await this.resolvePersonaLinks(null, dto.personaIds, dto.primaryPersonaId, dto.clientId ?? null);
    }

    const inserted = await this.db
      .insert(accounts)
      .values(insertData)
      .returning();

    if (dto.personaIds !== undefined || dto.primaryPersonaId !== undefined) {
      await this.syncPersonaLinks(inserted[0].id, dto.personaIds, dto.primaryPersonaId, inserted[0].clientId);
    }

    return this.getById(inserted[0].id);
  }

  async update(id: string, dto: UpdateAccountDto): Promise<Account> {
    const patch: Partial<typeof accounts.$inferInsert> = {};

    if (dto.accountName !== undefined) patch.accountName = dto.accountName;
    if (dto.monetizationType !== undefined)
      patch.monetizationType = dto.monetizationType;
    if (dto.platform !== undefined || dto.platforms !== undefined) patch.platform = this.encodePlatforms(dto);
    if (dto.accountPositioning !== undefined)
      patch.accountPositioning = dto.accountPositioning;
    if (dto.contentCategory !== undefined)
      patch.contentCategory = dto.contentCategory;
    if (dto.contentTypeFocus !== undefined)
      patch.contentTypeFocus = dto.contentTypeFocus;
    if (dto.targetAudience !== undefined)
      patch.targetAudience = dto.targetAudience;
    if (dto.recentPromotionGoals !== undefined)
      patch.recentPromotionGoals = dto.recentPromotionGoals;
    if (dto.targetResult !== undefined)
      patch.targetResult = dto.targetResult;
    if (dto.clientThoughts !== undefined)
      patch.clientThoughts = dto.clientThoughts;
    if (dto.complianceTaboos !== undefined)
      patch.complianceTaboos = dto.complianceTaboos;
    if (dto.remark !== undefined) patch.remark = dto.remark;
    if (dto.currentFollowers !== undefined)
      patch.currentFollowers = dto.currentFollowers;
    if (dto.updateFrequency !== undefined)
      patch.updateFrequency = dto.updateFrequency;
    if (dto.personaStyle !== undefined) patch.personaStyle = dto.personaStyle;
    if (dto.historicalHits !== undefined)
      patch.historicalHits = dto.historicalHits;
    if (dto.competitorAccounts !== undefined)
      patch.competitorAccounts = dto.competitorAccounts;
    if (dto.aiTopicSuggestions !== undefined)
      patch.aiTopicSuggestions = dto.aiTopicSuggestions;
    if (dto.differentiation !== undefined) patch.differentiation = dto.differentiation;
    if (dto.conversionGuide !== undefined) patch.conversionGuide = dto.conversionGuide;
    if (dto.appearanceBoundary !== undefined) patch.appearanceBoundary = dto.appearanceBoundary;
    if (dto.competitionTrend !== undefined) patch.competitionTrend = dto.competitionTrend;
    if (dto.platformStrategy !== undefined) patch.platformStrategy = dto.platformStrategy;
    if (dto.clientId !== undefined) {
      const nextClientId = dto.clientId || null;
      const linked = await this.db
        .select({ name: personas.name, clientId: personas.clientId })
        .from(personaAccountLinks)
        .innerJoin(personas, eq(personaAccountLinks.personaId, personas.id))
        .where(eq(personaAccountLinks.accountId, id));
      const conflict = linked.find((p) => p.clientId && p.clientId !== nextClientId);
      if (conflict) {
        throw new BadRequestException(`账号已关联人物志「${conflict.name}」，与目标客户不一致，请先解除关联后再变更所属客户`);
      }
      patch.clientId = nextClientId;
      await this.db
        .update(personaAccountLinks)
        .set({ clientId: nextClientId, updatedAt: new Date() })
        .where(eq(personaAccountLinks.accountId, id));
    }
    if (dto.operationStrategy !== undefined) {
      const existingRows = await this.db
        .select({ operationStrategy: accounts.operationStrategy })
        .from(accounts)
        .where(eq(accounts.id, id))
        .limit(1);
      if (existingRows.length === 0) {
        throw new NotFoundException('账号不存在');
      }
      const prevStrategy = this.normalizeStrategy(existingRows[0].operationStrategy);
      const mergedStrategy: AccountOperationStrategy = {
        publishFrequency:
          dto.operationStrategy?.publishFrequency !== undefined
            ? dto.operationStrategy.publishFrequency.trim()
            : prevStrategy.publishFrequency,
        publishTimeSlots:
          dto.operationStrategy?.publishTimeSlots !== undefined
            ? dto.operationStrategy.publishTimeSlots.trim()
            : prevStrategy.publishTimeSlots,
        pillarMix:
          dto.operationStrategy?.pillarMix !== undefined
            ? dto.operationStrategy.pillarMix.trim()
            : prevStrategy.pillarMix,
        formatMix:
          dto.operationStrategy?.formatMix !== undefined
            ? dto.operationStrategy.formatMix.trim()
            : prevStrategy.formatMix,
        validationFocus:
          dto.operationStrategy?.validationFocus !== undefined
            ? dto.operationStrategy.validationFocus.trim()
            : prevStrategy.validationFocus,
        phaseFocus:
          dto.operationStrategy?.phaseFocus !== undefined
            ? dto.operationStrategy.phaseFocus.trim()
            : prevStrategy.phaseFocus ?? '',
        goalPeriod:
          dto.operationStrategy?.goalPeriod !== undefined
            ? dto.operationStrategy.goalPeriod.trim()
            : prevStrategy.goalPeriod ?? '',
        publishRhythmNote:
          dto.operationStrategy?.publishRhythmNote !== undefined
            ? dto.operationStrategy.publishRhythmNote.trim()
            : prevStrategy.publishRhythmNote ?? '',
      };
      patch.operationStrategy = mergedStrategy as unknown as Record<string, unknown>;
    }
    if (dto.publishRule !== undefined) {
      patch.publishRule = this.normalizePublishRule(dto.publishRule) as unknown as Record<string, unknown>;
    }

    const hasLinksUpdate = dto.personaIds !== undefined || dto.primaryPersonaId !== undefined;
    if (Object.keys(patch).length === 0 && !hasLinksUpdate) {
      throw new BadRequestException('未提供可更新字段');
    }

    let updated: (typeof accounts.$inferSelect)[] = [];
    if (Object.keys(patch).length > 0) {
      patch.updatedAt = new Date();
      updated = await this.db
        .update(accounts)
        .set(patch)
        .where(eq(accounts.id, id))
        .returning();
      if (updated.length === 0) {
        throw new NotFoundException('账号不存在');
      }
    }
    const current = updated[0] ?? (await this.db.select().from(accounts).where(eq(accounts.id, id)).limit(1))[0];
    if (!current) throw new NotFoundException('账号不存在');
    if (hasLinksUpdate) {
      await this.syncPersonaLinks(id, dto.personaIds, dto.primaryPersonaId, current.clientId);
    }

    return this.getById(id);
  }

  async remove(id: string): Promise<{ id: string }> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException('无效的账号ID');
    }
    const deleted = await this.db
      .delete(accounts)
      .where(eq(accounts.id, id))
      .returning({ id: accounts.id });

    if (deleted.length === 0) {
      throw new NotFoundException('账号不存在');
    }

    return { id: deleted[0].id };
  }

  async getDocuments(accountId: string): Promise<AccountDocumentListResponse> {
    const accountResult = await this.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);
    if (accountResult.length === 0) {
      throw new NotFoundException('账号不存在');
    }

    const rows = await this.db
      .select()
      .from(accountDocuments)
      .where(eq(accountDocuments.accountId, accountId))
      .orderBy(desc(accountDocuments.createdAt));

    const items: AccountDocument[] = rows.map((row) =>
      this.toAccountDocument(row),
    );
    return { items, total: items.length };
  }

  async createDocument(
    accountId: string,
    data: {
      fileName: string;
      fileType: string;
      fileSize: number;
      fileUrl?: string;
      filePath?: string;
      bucketId?: string;
      parsedText?: string;
      parseStatus: 'pending' | 'success' | 'failed';
      parseError?: string;
    },
  ): Promise<AccountDocument> {
    const inserted = await this.db
      .insert(accountDocuments)
      .values({
        accountId,
        fileName: data.fileName,
        fileType: data.fileType,
        fileSize: data.fileSize,
        fileUrl: data.fileUrl,
        filePath: data.filePath,
        bucketId: data.bucketId,
        parsedText: data.parsedText,
        parseStatus: data.parseStatus,
        parseError: data.parseError,
      })
      .returning();

    return this.toAccountDocument(inserted[0]);
  }

  async removeDocument(
    accountId: string,
    docId: string,
  ): Promise<{ id: string }> {
    const accountResult = await this.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);
    if (accountResult.length === 0) {
      throw new NotFoundException('账号不存在');
    }

    const deleted = await this.db
      .delete(accountDocuments)
      .where(
        and(
          eq(accountDocuments.id, docId),
          eq(accountDocuments.accountId, accountId),
        ),
      )
      .returning({ id: accountDocuments.id, filePath: accountDocuments.filePath });

    if (deleted.length === 0) {
      throw new NotFoundException('文档不存在');
    }

    await this.removeStoredFile(deleted[0].filePath);
    return { id: deleted[0].id };
  }

  /** 删除本地上传目录中的文件；只处理项目 data/uploads 下的路径 */
  private async removeStoredFile(filePath?: string | null): Promise<void> {
    if (!filePath) return;
    try {
      const { unlink } = await import('node:fs/promises');
      const { resolve } = await import('node:path');
      const uploadsRoot = resolve(process.cwd(), 'data', 'uploads');
      const target = resolve(filePath);
      if (!target.startsWith(uploadsRoot)) return;
      await unlink(target);
    } catch {
      // 忽略
    }
  }

  async getSuccessDocumentsText(accountId: string): Promise<AccountDocument[]> {
    const rows = await this.db
      .select()
      .from(accountDocuments)
      .where(
        and(
          eq(accountDocuments.accountId, accountId),
          eq(accountDocuments.parseStatus, 'success'),
        ),
      )
      .orderBy(desc(accountDocuments.createdAt));

    return rows.map((row) => this.toAccountDocument(row));
  }

  async updateKbSummary(
    id: string,
    summary: AccountKbSummary,
  ): Promise<Account> {
    const updated = await this.db
      .update(accounts)
      .set({
        kbSummary: summary as unknown as typeof accounts.$inferInsert['kbSummary'],
        kbUpdatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(accounts.id, id))
      .returning();

    if (updated.length === 0) {
      throw new NotFoundException('账号不存在');
    }

    return this.toAccount(updated[0]);
  }

}
