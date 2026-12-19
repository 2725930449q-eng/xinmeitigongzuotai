import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  CapabilityService,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { topics, accounts, contentPlans, planningDocuments, plans, clients, scripts, radarItems } from '@server/database/schema';
import { eq, and, desc, asc, count, isNull, isNotNull, inArray, sql } from 'drizzle-orm';
import type {
  Topic,
  TopicListResponse,
  TopicGenerateResponse,
  ContentFormat,
} from '@shared/api.interface';
import { isContentFormat } from '@shared/api.interface';
import { CreateTopicDto, UpdateTopicDto, TopicQueryDto, GenerateTopicDto } from './topics.dto';
import { AccountMemoryService } from '../account-memory/account-memory.service';
import { analyzeTopicBatchQuality } from '../scripts/quality-checker';

const TOPIC_GENERATOR_PLUGIN_ID = 'new_media_topic_generator_1';

type TopicGeneratorOutput = {
  topics: Array<{
    title: string;
    contentDirection: string;
    coreHook: string;
    recommendedFormat: string;
  }>;
};

import { WritingMethodsService } from '../writing-methods/writing-methods.service';

@Injectable()
export class TopicsService {
  private readonly logger = new Logger(TopicsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService)
    private readonly capabilityService: CapabilityService,
      @Inject(WritingMethodsService)
    private readonly writingMethods: WritingMethodsService,
    @Inject(AccountMemoryService)
    private readonly accountMemory: AccountMemoryService,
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
    }

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;

    const conditions = [];
    if (query.contentPlanId) conditions.push(eq(topics.contentPlanId, query.contentPlanId));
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
        contentPlanId: topics.contentPlanId,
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
      contentPlanId: row.contentPlanId ?? '',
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
        contentPlanId: topics.contentPlanId,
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
      contentPlanId: row.contentPlanId ?? '',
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
        contentPlanId: dto.contentPlanId ?? null,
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

    return this.detail(inserted.id);
  }

  async update(id: string, dto: UpdateTopicDto): Promise<Topic> {
    const patch: Partial<typeof topics.$inferInsert> = {};
    if (dto.contentPlanId !== undefined) patch.contentPlanId = dto.contentPlanId || null;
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
    return { updated: updated.length };
  }

  async generate(dto: GenerateTopicDto): Promise<TopicGenerateResponse> {
    const topicCount = dto.count ?? 5;

    // 1. 查询 contentPlan + 关联 plan + account
    const planRows = await this.db
      .select({
        planId: contentPlans.planId,
        accountId: contentPlans.accountId,
        stageName: contentPlans.stageName,
        contentQuota: contentPlans.contentQuota,
        contentMix: contentPlans.contentMix,
        startDate: contentPlans.startDate,
        endDate: contentPlans.endDate,
        planTitle: plans.title,
        planGoal: plans.goal,
        planSummary: plans.summary,
      })
      .from(contentPlans)
      .leftJoin(plans, eq(contentPlans.planId, plans.id))
      .where(eq(contentPlans.id, dto.contentPlanId));

    if (planRows.length === 0) {
      throw new NotFoundException('内容规划不存在');
    }

    const planRow = planRows[0];
    const planningRows = await this.db
      .select({
        title: planningDocuments.title,
        summary: planningDocuments.summary,
        publishRhythm: planningDocuments.publishRhythm,
        stagePlans: planningDocuments.stagePlans,
        contentCalendar: planningDocuments.contentCalendar,
        topicQuotas: planningDocuments.topicQuotas,
        pendingItems: planningDocuments.pendingItems,
        executionNotes: planningDocuments.executionNotes,
      })
      .from(planningDocuments)
      .where(and(eq(planningDocuments.planId, planRow.planId), eq(planningDocuments.isCurrent, true)))
      .limit(1);
    const fullPlanning = planningRows[0] ?? null;
    const accountId = planRow.accountId;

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
        clientId: accounts.clientId,
      })
      .from(accounts)
      .where(eq(accounts.id, accountId));

    const account = accountRows[0];
    const libraryRows = await this.db
      .select({ title: topics.title })
      .from(topics)
      .where(and(eq(topics.accountId, accountId), inArray(topics.status, ['approved', 'scripted'])));
    const libraryTitles = libraryRows.map((row) => row.title).filter(Boolean);

    let clientInfo: {
      clientName: string;
      industry: string;
      businessProduct: string;
      coreSellingPoints: string;
      budgetResources: string;
      currentSituation: string;
    } | null = null;
    if (account?.clientId) {
      const clientRows = await this.db
        .select({
          clientName: clients.clientName,
          industry: clients.industry,
          businessProduct: clients.businessProduct,
          coreSellingPoints: clients.coreSellingPoints,
          budgetResources: clients.budgetResources,
          currentSituation: clients.currentSituation,
        })
        .from(clients)
        .where(eq(clients.id, account.clientId))
        .limit(1);
      if (clientRows.length > 0) {
        clientInfo = clientRows[0];
      }
    }

    // 2. 组装 account_profile 和 operation_plan 字符串
    const accountProfile = this.buildAccountProfile(account, clientInfo);
    const operationPlan = fullPlanning
      ? this.buildFullOperationPlan(fullPlanning)
      : this.buildOperationPlan(planRow);
    const topicDirection = dto.topicDirection?.trim() || '客户实用内容与行业老板视角组合';
    const directionBrief = `\n\n【本批次选题方向】\n${topicDirection}\n必须围绕该方向分配选题，不得只重复产品/服务介绍。若方向包含“老板视角/行业趋势/加盟招商”，本批次必须增加面向企业老板、投资人、渠道商和潜在加盟者的内容，覆盖行业规模与趋势、商业模式、利润与成本结构、竞争格局、政策与风险、未来走向、资源合作和加盟判断；标题要有行业判断和决策价值，不能全部是物流操作技巧。`;
    const libraryBrief = libraryTitles.length > 0
      ? `\n\n【选题库已有选题（禁止重复）】\n${libraryTitles.map((title, index) => `${index + 1}. ${title}`).join('\n')}\n以上标题已经进入正式选题库。本批次不得生成完全相同或仅改标点、空格、数字写法的标题；可以围绕同一业务换角度，但必须形成新的标题和新的内容切入点。`
      : '\n\n【选题库已有选题】当前没有已保留选题，请正常创作。';
    // 联网检索：把行业、账号定位、人群都带上，并限定最近 90 天
    // DeepSeek 搜索 query 上限 128 个字符，只保留最能定位的关键词
    const searchQuery = [
      clientInfo?.industry ?? '',
      clientInfo?.businessProduct ?? '',
      account?.accountPositioning ?? '',
      account?.contentCategory ?? '',
      account?.targetAudience ?? '',
      '最新动态 趋势 案例',
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 120);

    const webSearch = (await this.capabilityService
      .load('new_media_web_search_assistant_1')
      .call('searchSummary', { query: searchQuery, after_days: 90 })) as string;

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
            sql`(${radarItems.accountId} = ${accountId} or ${radarItems.accountId} is null)`,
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

    const operationPlanWithSearch = `${operationPlan}${directionBrief}${libraryBrief}${memoryBrief}${
      methodContext ? `\n\n${methodContext}` : ''
    }${radarBrief}\n\n【联网参考（需核验，优先使用近 90 天的信息）】\n${webSearch}\n\n【时效要求】\n选题必须结合最近 3 个月的行业动态、政策或案例；不要用 2 年前的旧闻当新趋势。如果只找到旧信息，就做“常青型”选题，不要硬蹭过时热点。`;

    // 3. 调用 AI 插件生成选题
    this.logger.log(
      `开始调用 AI 选题生成插件，contentPlanId=${dto.contentPlanId}，数量=${topicCount}`,
    );

    const result = (await this.capabilityService
      .load(TOPIC_GENERATOR_PLUGIN_ID)
      .call('textToJson', {
        account_profile: accountProfile,
        operation_plan: operationPlanWithSearch,
        topic_count: String(topicCount),
        topic_direction: topicDirection,
        // 选题要发散，用高温；脚本写正文再用低温收敛
        temperature: 0.9,
      })) as TopicGeneratorOutput;

    this.logger.log(
      `AI 选题生成完成，返回 ${result.topics?.length ?? 0} 条选题`,
    );

    if (!result.topics || result.topics.length === 0) {
      throw new BadRequestException('AI 未生成任何选题，请重试');
    }

    // 4. 防止与选题库及本批次重复后再插入数据库
    const existingTitleKeys = new Set(libraryTitles.map((title) => this.normalizeTopicTitle(title)));
    const batchTitleKeys = new Set<string>();
    const filteredTopics = result.topics.filter((topic) => {
      const key = this.normalizeTopicTitle(topic.title);
      if (!key || existingTitleKeys.has(key) || batchTitleKeys.has(key)) return false;
      batchTitleKeys.add(key);
      return true;
    });
    this.logger.log(`选题去重：AI返回 ${result.topics.length} 条，过滤重复 ${result.topics.length - filteredTopics.length} 条`);
    if (filteredTopics.length === 0) {
      throw new BadRequestException('AI 返回的选题全部与选题库或本批次重复，请更换选题方向后重试');
    }

    // 5. 批量质检（黑话/AI 偏好词、同批前 4 字雷同开头）：命中时最多 1 次轻量定向补强
    let finalTopics = filteredTopics;
    const batchQuality = analyzeTopicBatchQuality(filteredTopics);
    if (batchQuality.needsRewrite) {
      this.logger.warn(`选题批量质检命中：${batchQuality.issues.join('；')}`);
      try {
        const correctionBrief = `\n\n【质检修正（定向重写）】\n上一批选题存在以下问题：${batchQuality.issues.join('；')}。\n请在保持原选题方向和数量（共 ${topicCount} 条）的前提下定向修正：黑话/AI 词换成具体说法；开头雷同的换切入角度；标题与 coreHook 必须落到具体数字、动作、反常识、冲突或决策问题；不得与选题库已有标题或本批其他标题重复。`;
        const retry = (await this.capabilityService
          .load(TOPIC_GENERATOR_PLUGIN_ID)
          .call('textToJson', {
            account_profile: accountProfile,
            operation_plan: `${operationPlanWithSearch}${correctionBrief}`,
            topic_count: String(topicCount),
            topic_direction: topicDirection,
            temperature: 0.85,
          })) as TopicGeneratorOutput;
        const retryKeys = new Set<string>();
        const retryFiltered = (retry.topics ?? []).filter((topic) => {
          const key = this.normalizeTopicTitle(topic?.title ?? '');
          if (!key || existingTitleKeys.has(key) || retryKeys.has(key)) return false;
          retryKeys.add(key);
          return true;
        });
        if (retryFiltered.length > 0) {
          const retryQuality = analyzeTopicBatchQuality(retryFiltered);
          if (
            !retryQuality.needsRewrite ||
            retryQuality.issues.length < batchQuality.issues.length
          ) {
            finalTopics = retryFiltered;
            this.logger.log(
              `选题定向补强采纳：原 ${filteredTopics.length} 条 → 修正后 ${retryFiltered.length} 条（问题 ${batchQuality.issues.length} → ${retryQuality.issues.length}）`,
            );
          }
        }
      } catch (error) {
        this.logger.warn(
          `选题定向补强失败，保留原合格结果：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } else {
      this.logger.log('选题批量质检通过：无黑话、无雷同开头');
    }

    const now = Date.now();
    const values = finalTopics.map((t, i: number) => {
      const contentFormat = this.mapContentFormat(t.recommendedFormat);
      const coreHook = this.mergeCoreHook(t.contentDirection, t.coreHook);
      const publishDate = new Date(now + (i + 1) * 24 * 60 * 60 * 1000);

      return {
        contentPlanId: dto.contentPlanId,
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

    return { topics: generatedTopics };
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
    },
    clientInfo: {
      clientName: string;
      industry: string;
      businessProduct: string;
      coreSellingPoints: string;
      budgetResources: string;
      currentSituation: string;
    } | null,
  ): string {
    const accountSection = `账号名称：${account.accountName}
平台：${account.platform}
账号定位：${account.accountPositioning}
内容垂类：${account.contentCategory}
内容类型侧重：${account.contentTypeFocus}
目标人群：${account.targetAudience}
近期推广目标：${account.recentPromotionGoals}
目标结果：${account.targetResult}
客户想法与偏好：${account.clientThoughts}
合规禁忌：${account.complianceTaboos}
人设风格：${account.personaStyle}
变现方式：${account.monetizationType}
当前粉丝量：${account.currentFollowers}
更新频率：${account.updateFrequency}
历史爆款：${account.historicalHits}
竞品账号：${account.competitorAccounts}
AI选题建议：${account.aiTopicSuggestions}`;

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

  private buildOperationPlan(planRow: {
    stageName: string;
    contentQuota: number;
    contentMix: unknown;
    startDate: string | null;
    endDate: string | null;
    planTitle: string | null;
    planGoal: string | null;
    planSummary: string | null;
  }): string {
    const contentMixStr = JSON.stringify(planRow.contentMix ?? []);
    return `方案标题：${planRow.planTitle ?? '未命名方案'}
方案目标：${planRow.planGoal ?? ''}
方案摘要：${planRow.planSummary ?? ''}
当前阶段：${planRow.stageName}
阶段内容数量：${planRow.contentQuota} 条
内容配比：${contentMixStr}
时间范围：${planRow.startDate ?? ''} 至 ${planRow.endDate ?? ''}`;
  }

  private buildFullOperationPlan(fullPlanning: {
    title: string;
    summary: string;
    publishRhythm: unknown;
    stagePlans: unknown;
    contentCalendar: string;
    topicQuotas: unknown;
    pendingItems: string;
    executionNotes: string;
  }): string {
    return `这是一个完整内容规划，不得按阶段截断或自行删减。
规划标题：${fullPlanning.title}
完整规划摘要：${fullPlanning.summary}
发布节奏：${JSON.stringify(fullPlanning.publishRhythm ?? {})}
全部阶段规划：${JSON.stringify(fullPlanning.stagePlans ?? [])}
完整内容日历：${fullPlanning.contentCalendar ?? ''}
全部选题配额：${JSON.stringify(fullPlanning.topicQuotas ?? [])}
待补充事项：${fullPlanning.pendingItems ?? ''}
执行说明：${fullPlanning.executionNotes ?? ''}

请基于以上完整规划创作选题：结合账号资料、客户资料、可用的联网/模型能力进行行业趋势与用户痛点思考；不得只围绕某一个阶段，不得丢失规划中的业务边界、平台、频率、配额和合规约束。`;
  }

  private normalizeTopicTitle(title: string): string {
    return String(title ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[“”‘’'"「」『』（）()【】[\\]{}、，。！？!?：:；;\s\-_—]/g, '')
      .trim();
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
