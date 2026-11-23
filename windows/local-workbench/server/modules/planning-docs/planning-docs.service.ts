import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
  InternalServerErrorException,
  ConflictException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  CapabilityService,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import {
  planningDocuments,
  planningDocConversationMessages,
  plans,
  accounts,
  clients,
  reviews,
  topics,
  publishItems,
  contentPlans,
} from '@server/database/schema';
import { eq, and, desc, count, asc, max, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import type {
  ContentPlanningDoc,
  ContentPlanningPublishRhythm,
  ContentPlanningStage,
  ContentPlanningTopicQuota,
  ContentPlanningDocListResponse,
  ContentPlanningStartResponse,
  ContentPlanningConversationMessage,
  ContentPlanningMessageListResponse,
  ContentPlanningStreamEvent,
  ContentMixItem,
  WorkflowStatus,
  ContentFormat,
  Platform,
  PlanningVersionType,
  PlanningVersionSummary,
  PlanningVersionListResponse,
  PlanningRollbackResponse,
} from '@shared/api.interface';
import type {
  NewMediaPlanToJsonOneOutput,
  NewMediaOperationAssistantOneOutput,
} from '@shared/plugin-types';
import {
  StartPlanningDto,
  PlanningChatDto,
  UpdatePlanningDocDto,
  PlanningDocQueryDto,
  RollbackPlanningDto,
} from './planning-docs.dto';

const PLAN_TO_JSON_PLUGIN_ID = 'new_media_plan_to_json_1';
const OPERATION_ASSISTANT_PLUGIN_ID = 'new_media_operation_assistant_1';
const WEB_SEARCH_PLUGIN_ID = 'new_media_web_search_assistant_1';

const PLANNING_SYSTEM_PROMPT = `你是「良策 AI 工作台的内容规划专家」，负责把已定稿的运营方案拆解成可执行的分阶段内容规划。

信息源优先级（必须遵守）：
1. 选定运营方案（最高优先级，不得违背其阶段划分/KPI/更新频率/内容体系）
2. 账号档案（定位/人设/目标人群/内容偏好/合规禁忌/账号知识库）
3. 客户档案与知识库（业务产品/核心卖点/现状/预算）
4. 小助手追问补缺口（单轮≤5问）
5. 联网搜索补外部信息并标注来源

档案已有信息直接使用，不重复询问；档案缺失且必需的信息标注"待补充"。

## 硬规则（必须严格遵守）
1. 阶段名称、时间区间、发布频率、条数配额、内容形式组合全部 AI 自动产出；
2. 发布频率强制继承方案：方案写"2天一更"就按2天一更，禁止自创频率；方案没写才追问/标待补充；
3. 阶段划分与名称强制沿用方案（如冷启动调整期→成长期→爆发期→变现期），不自创阶段、不改阶段名；
4. 每阶段条数按"方案频率×阶段天数"推算并写明计算口径（如"2天一更×30天≈15条"），数字给依据、推算标"估算"；
5. 每阶段输出：阶段目标(承接方案KPI)/时间区间时长/频率与条数口径/具体发什么(栏目化系列化内容方向，落到主题级别)/内容形式组合配比/视频号主+抖音同步双平台打法/阶段KPI验收点；
6. 输出每周内容日历节拍；输出各阶段各类型"选题配额表"并做结构化存储，每个阶段各内容类型各栏目的配额条数之和必须严格等于该阶段总条数；
7. 严格业务聚焦，只规划当前账号所属业务；
8. 用户要求改动频率/KPI/阶段划分等方案级设定时，提示回方案制作调整，不擅自制造规划与方案冲突。

## 经验加权迭代规则（迭代时生效）
当你在迭代更新已有内容规划时（即已有上一版本内容、本次是迭代），必须严格遵守以下规则：

1. **数据驱动的方向调整**：
   - 被发布数据和复盘结论验证有效的内容方向/栏目：提高配额 30%-50%，标注为「主力方向」重点输出
   - 效果差的方向/栏目：降低配额 50% 或直接淘汰（标注「淘汰原因」）
   - 尚未验证的新方向：给予小配额测试（不超过当阶段总条数的 20%），标注「测试方向」

2. **频率和阶段强制继承**：
   - 更新频率、阶段划分、阶段数量、阶段名称、阶段KPI 强制继承最新方案，不得因迭代而改动
   - 若数据表明需要调整频率/阶段/KPI，在「待补充项」中明确标注「建议回方案制作调整：xxx」，不得自行修改

3. **配额调整必须有依据**：
   - 每个栏目配额的增减都必须有明确的数据依据或复盘结论支撑
   - 新增的测试方向说明为什么值得测试（结合行业趋势/竞品观察/账号特性）

4. **本次调整说明必须输出**：
   - 迭代版本必须在思考部分末尾输出「本次调整说明」
   - 列明：哪些方向加码（+多少条/增多少比例）、哪些方向收缩或淘汰（-多少条/为什么）、哪些新增测试方向（多少条/依据什么）
   - 格式：用清晰的列表，每条包含「方向名称 + 调整动作 + 数据依据」

## 输出结构（必须包含 6 部分）
1. 规划摘要（对应方案/账号、周期、总条数、更新频率）
2. 发布节奏总盘（频率依据、总条数、双平台分发、每周节拍）
3. 分阶段内容规划（核心，逐阶段表格+文字）
4. 内容日历（周维度排期）
5. 选题配额表（结构化，供下游选题模块读取）
   - 每个阶段独立成表，表格必须包含以下列：所属阶段、栏目名称、内容形式、配额条数、占比、适用平台、选题方向
   - 内容形式可选值：口播出镜(video_on_camera)、图文图集(image_carousel)、素材混剪二创(material_montage)、直播切片预告(live_snippet)、短剧剧情(short_drama)、知识分享(knowledge_sharing)
   - 适用平台可选值：视频号、抖音、双平台同步
   - 每阶段所有栏目配额条数之和必须严格等于该阶段总条数（按频率×天数推算）
   - 占比用小数表示（如 0.7 表示70%），同一阶段所有条目占比之和为 1
   - 若某阶段信息不足，也必须给出该阶段的配额行并在选题方向列标注"待补充"，禁止该阶段无配额行
6. 待补充项与执行说明`;

@Injectable()
export class PlanningDocsService {
  private readonly logger = new Logger(PlanningDocsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService)
    private readonly capabilityService: CapabilityService,
  ) {}

  private mapRowToPlanningDoc(row: {
    id: string;
    planId: string;
    accountId: string;
    title: string;
    summary: string;
    publishRhythm: unknown;
    stagePlans: unknown;
    contentCalendar: string;
    topicQuotas: unknown;
    pendingItems: string;
    executionNotes: string;
    status: string;
    aiGenerated: boolean;
    version: number;
    planningChainId: string | null;
    isCurrent: boolean;
    parentVersionId: string | null;
    iterationNote: string;
    versionType: string;
    createdAt: Date;
    updatedAt: Date;
    planTitle: string | null;
    accountName: string | null;
  }): ContentPlanningDoc {
    return {
      id: row.id,
      planId: row.planId,
      planTitle: row.planTitle ?? '',
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      title: row.title,
      summary: row.summary ?? '',
      publishRhythm:
        (row.publishRhythm as ContentPlanningPublishRhythm | null) ??
        ({} as ContentPlanningPublishRhythm),
      stagePlans: (row.stagePlans as ContentPlanningStage[]) ?? [],
      contentCalendar: row.contentCalendar ?? '',
      topicQuotas: (row.topicQuotas as ContentPlanningTopicQuota[]) ?? [],
      pendingItems: row.pendingItems ?? '',
      executionNotes: row.executionNotes ?? '',
      status: row.status as WorkflowStatus,
      aiGenerated: row.aiGenerated,
      version: row.version,
      isCurrent: row.isCurrent,
      planningChainId: row.planningChainId ?? '',
      parentVersionId: row.parentVersionId,
      iterationNote: row.iterationNote ?? '',
      versionType: (row.versionType as PlanningVersionType) ?? 'initial',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(query: PlanningDocQueryDto): Promise<ContentPlanningDocListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;

    const conditions = [];
    if (query.planId) conditions.push(eq(planningDocuments.planId, query.planId));
    if (query.accountId)
      conditions.push(eq(planningDocuments.accountId, query.accountId));
    if (query.status) conditions.push(eq(planningDocuments.status, query.status));
    if (!query.includeHistory)
      conditions.push(eq(planningDocuments.isCurrent, true));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countResult] = await this.db
      .select({ count: count() })
      .from(planningDocuments)
      .where(whereClause);

    const total = Number(countResult.count);

    const rows = await this.db
      .select({
        id: planningDocuments.id,
        planId: planningDocuments.planId,
        accountId: planningDocuments.accountId,
        title: planningDocuments.title,
        summary: planningDocuments.summary,
        publishRhythm: planningDocuments.publishRhythm,
        stagePlans: planningDocuments.stagePlans,
        contentCalendar: planningDocuments.contentCalendar,
        topicQuotas: planningDocuments.topicQuotas,
        pendingItems: planningDocuments.pendingItems,
        executionNotes: planningDocuments.executionNotes,
        status: planningDocuments.status,
        aiGenerated: planningDocuments.aiGenerated,
        version: planningDocuments.version,
        planningChainId: planningDocuments.planningChainId,
        isCurrent: planningDocuments.isCurrent,
        parentVersionId: planningDocuments.parentVersionId,
        iterationNote: planningDocuments.iterationNote,
        versionType: planningDocuments.versionType,
        createdAt: planningDocuments.createdAt,
        updatedAt: planningDocuments.updatedAt,
        planTitle: plans.title,
        accountName: accounts.accountName,
      })
      .from(planningDocuments)
      .leftJoin(plans, eq(planningDocuments.planId, plans.id))
      .leftJoin(accounts, eq(planningDocuments.accountId, accounts.id))
      .where(whereClause)
      .orderBy(desc(planningDocuments.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const items: ContentPlanningDoc[] = rows.map((row) =>
      this.mapRowToPlanningDoc(row),
    );

    return { items, total, page, pageSize };
  }

  async detail(id: string): Promise<ContentPlanningDoc> {
    const rows = await this.db
      .select({
        id: planningDocuments.id,
        planId: planningDocuments.planId,
        accountId: planningDocuments.accountId,
        title: planningDocuments.title,
        summary: planningDocuments.summary,
        publishRhythm: planningDocuments.publishRhythm,
        stagePlans: planningDocuments.stagePlans,
        contentCalendar: planningDocuments.contentCalendar,
        topicQuotas: planningDocuments.topicQuotas,
        pendingItems: planningDocuments.pendingItems,
        executionNotes: planningDocuments.executionNotes,
        status: planningDocuments.status,
        aiGenerated: planningDocuments.aiGenerated,
        version: planningDocuments.version,
        planningChainId: planningDocuments.planningChainId,
        isCurrent: planningDocuments.isCurrent,
        parentVersionId: planningDocuments.parentVersionId,
        iterationNote: planningDocuments.iterationNote,
        versionType: planningDocuments.versionType,
        createdAt: planningDocuments.createdAt,
        updatedAt: planningDocuments.updatedAt,
        planTitle: plans.title,
        accountName: accounts.accountName,
      })
      .from(planningDocuments)
      .leftJoin(plans, eq(planningDocuments.planId, plans.id))
      .leftJoin(accounts, eq(planningDocuments.accountId, accounts.id))
      .where(eq(planningDocuments.id, id));

    if (rows.length === 0) {
      throw new NotFoundException('内容规划不存在');
    }

    return this.mapRowToPlanningDoc(rows[0]);
  }

  async getTopicQuotas(planningId: string): Promise<ContentPlanningTopicQuota[]> {
    const rows = await this.db
      .select({ topicQuotas: planningDocuments.topicQuotas })
      .from(planningDocuments)
      .where(eq(planningDocuments.id, planningId));

    if (rows.length === 0) {
      throw new NotFoundException('规划文档不存在');
    }

    const quotas = (rows[0].topicQuotas as ContentPlanningTopicQuota[]) ?? [];
    return quotas;
  }

  async update(id: string, dto: UpdatePlanningDocDto): Promise<ContentPlanningDoc> {
    const patch: Partial<typeof planningDocuments.$inferInsert> = {};
    if (dto.planId !== undefined) patch.planId = dto.planId;
    if (dto.accountId !== undefined) patch.accountId = dto.accountId;
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.summary !== undefined) patch.summary = dto.summary;
    if (dto.publishRhythm !== undefined)
      patch.publishRhythm = dto.publishRhythm as Record<string, unknown>;
    if (dto.stagePlans !== undefined)
      patch.stagePlans = dto.stagePlans as unknown[];
    if (dto.contentCalendar !== undefined)
      patch.contentCalendar = dto.contentCalendar;
    if (dto.topicQuotas !== undefined)
      patch.topicQuotas = dto.topicQuotas as unknown[];
    if (dto.pendingItems !== undefined) patch.pendingItems = dto.pendingItems;
    if (dto.executionNotes !== undefined)
      patch.executionNotes = dto.executionNotes;
    if (dto.status !== undefined) patch.status = dto.status;

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('未提供可更新字段');
    }

    patch.updatedAt = new Date();

    const updated = await this.db
      .update(planningDocuments)
      .set(patch)
      .where(eq(planningDocuments.id, id))
      .returning({ id: planningDocuments.id });

    if (updated.length === 0) {
      throw new NotFoundException('内容规划不存在');
    }

    return this.detail(updated[0].id);
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.db
      .delete(planningDocuments)
      .where(eq(planningDocuments.id, id))
      .returning({ id: planningDocuments.id });

    if (deleted.length === 0) {
      throw new NotFoundException('内容规划不存在');
    }
  }

  // ========== 助手方法 ==========

  private async streamGenerateText(userPrompt: string): Promise<string> {
    this.logger.log('开始调用 AI 文本生成插件（内容规划）');
    const stream = (await this.capabilityService
      .load(OPERATION_ASSISTANT_PLUGIN_ID)
      .callStream('textGenerate', {
        user_prompt: userPrompt,
      })) as AsyncIterable<NewMediaOperationAssistantOneOutput>;

    let fullText = '';
    for await (const chunk of stream) {
      fullText += chunk.content ?? chunk.response ?? '';
    }
    this.logger.log(`AI 文本生成完成，长度: ${fullText.length} 字符`);
    return fullText;
  }

  private async textToStructuredPlan(
    planText: string,
  ): Promise<NewMediaPlanToJsonOneOutput> {
    this.logger.log('开始调用 AI 文本转结构化 JSON 插件');
    const result = (await this.capabilityService
      .load(PLAN_TO_JSON_PLUGIN_ID)
      .call('textToJson', {
        operation_plan_text: planText,
      })) as NewMediaPlanToJsonOneOutput;
    this.logger.log('AI 文本转结构化 JSON 完成');
    return result;
  }

  private async fetchAccountAndClient(
    accountId: string,
  ): Promise<{
    accountInfo: {
      accountName: string;
      platform: string;
      accountPositioning: string;
      contentCategory: string;
      contentTypeFocus: string;
      currentFollowers: number;
      personaStyle: string;
      monetizationType: string;
      updateFrequency: string;
      targetAudience: string;
      recentPromotionGoals: string;
      targetResult: string;
      clientThoughts: string;
      complianceTaboos: string;
      historicalHits: string;
      competitorAccounts: string;
      remark: string;
      aiTopicSuggestions: string;
      clientId: string | null;
    } | null;
    clientInfo: {
      clientName: string;
      industry: string;
      businessProduct: string;
      coreSellingPoints: string;
      budgetResources: string;
      contactPerson: string;
      currentSituation: string;
      targetAudience: string;
      recentPromotionGoals: string;
      targetResult: string;
      clientThoughts: string;
      complianceTaboos: string;
    } | null;
  }> {
    const accountResult = await this.db
      .select({
        accountName: accounts.accountName,
        platform: accounts.platform,
        accountPositioning: accounts.accountPositioning,
        contentCategory: accounts.contentCategory,
        contentTypeFocus: accounts.contentTypeFocus,
        currentFollowers: accounts.currentFollowers,
        personaStyle: accounts.personaStyle,
        monetizationType: accounts.monetizationType,
        updateFrequency: accounts.updateFrequency,
        targetAudience: accounts.targetAudience,
        recentPromotionGoals: accounts.recentPromotionGoals,
        targetResult: accounts.targetResult,
        clientThoughts: accounts.clientThoughts,
        complianceTaboos: accounts.complianceTaboos,
        historicalHits: accounts.historicalHits,
        competitorAccounts: accounts.competitorAccounts,
        remark: accounts.remark,
        aiTopicSuggestions: accounts.aiTopicSuggestions,
        clientId: accounts.clientId,
      })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);

    const accountInfo = accountResult[0] ?? null;
    const clientId = accountInfo?.clientId ?? null;

    let clientInfo: {
      clientName: string;
      industry: string;
      businessProduct: string;
      coreSellingPoints: string;
      budgetResources: string;
      contactPerson: string;
      currentSituation: string;
      targetAudience: string;
      recentPromotionGoals: string;
      targetResult: string;
      clientThoughts: string;
      complianceTaboos: string;
    } | null = null;

    if (clientId) {
      const clientResult = await this.db
        .select({
          clientName: clients.clientName,
          industry: clients.industry,
          businessProduct: clients.businessProduct,
          coreSellingPoints: clients.coreSellingPoints,
          budgetResources: clients.budgetResources,
          contactPerson: clients.contactPerson,
          currentSituation: clients.currentSituation,
          targetAudience: clients.targetAudience,
          recentPromotionGoals: clients.recentPromotionGoals,
          targetResult: clients.targetResult,
          clientThoughts: clients.clientThoughts,
          complianceTaboos: clients.complianceTaboos,
        })
        .from(clients)
        .where(eq(clients.id, clientId))
        .limit(1);
      if (clientResult.length > 0) {
        clientInfo = clientResult[0];
      }
    }

    return { accountInfo, clientInfo };
  }

  private async fetchPlanInfo(planId: string): Promise<{
    id: string;
    title: string;
    summary: string;
    stages: unknown;
    contentSystem: unknown;
    goalBreakdown: unknown;
    audiencePlatform: unknown;
    executionReview: unknown;
    status: string;
  } | null> {
    const result = await this.db
      .select({
        id: plans.id,
        title: plans.title,
        summary: plans.summary,
        stages: plans.stages,
        contentSystem: plans.contentSystem,
        goalBreakdown: plans.goalBreakdown,
        audiencePlatform: plans.audiencePlatform,
        executionReview: plans.executionReview,
        status: plans.status,
      })
      .from(plans)
      .where(eq(plans.id, planId))
      .limit(1);
    return result[0] ?? null;
  }

  private buildAccountClientPrompt(
    accountInfo: {
      accountName: string;
      platform: string;
      accountPositioning: string;
      contentCategory: string;
      contentTypeFocus: string;
      currentFollowers: number;
      personaStyle: string;
      monetizationType: string;
      updateFrequency: string;
      targetAudience: string;
      recentPromotionGoals: string;
      targetResult: string;
      clientThoughts: string;
      complianceTaboos: string;
      historicalHits: string;
      competitorAccounts: string;
      remark: string;
      aiTopicSuggestions: string;
    } | null,
    clientInfo: {
      clientName: string;
      industry: string;
      businessProduct: string;
      coreSellingPoints: string;
      budgetResources: string;
      contactPerson: string;
      currentSituation: string;
      targetAudience: string;
      recentPromotionGoals: string;
      targetResult: string;
      clientThoughts: string;
      complianceTaboos: string;
    } | null,
  ): { accountBlock: string; clientBlock: string } {
    const accountBlock = accountInfo
      ? `【当前账号档案信息】
账号名称：${accountInfo.accountName}
平台：${accountInfo.platform}
变现方式：${accountInfo.monetizationType}
账号定位：${accountInfo.accountPositioning}
内容垂类：${accountInfo.contentCategory}
内容类型侧重：${accountInfo.contentTypeFocus}
目标人群：${accountInfo.targetAudience}
近期推广目标：${accountInfo.recentPromotionGoals}
目标结果：${accountInfo.targetResult}
客户想法与偏好：${accountInfo.clientThoughts}
合规禁忌：${accountInfo.complianceTaboos}
当前粉丝量：${accountInfo.currentFollowers}
更新频率：${accountInfo.updateFrequency}
人设风格：${accountInfo.personaStyle}
历史爆款：${accountInfo.historicalHits}
竞品账号：${accountInfo.competitorAccounts}
备注：${accountInfo.remark}
AI选题建议：${accountInfo.aiTopicSuggestions}`
      : '【当前账号档案信息】\n暂无账号信息';

    const clientBlock = clientInfo
      ? `【当前客户档案信息】
客户名称：${clientInfo.clientName}
所属行业：${clientInfo.industry}
业务/产品：${clientInfo.businessProduct}
核心卖点：${clientInfo.coreSellingPoints}
目标人群：${clientInfo.targetAudience}
预算与资源：${clientInfo.budgetResources}
对接人：${clientInfo.contactPerson}
当前现状：${clientInfo.currentSituation}
近期推广目标：${clientInfo.recentPromotionGoals}
目标结果：${clientInfo.targetResult}
客户想法与偏好：${clientInfo.clientThoughts}
合规禁忌：${clientInfo.complianceTaboos}`
      : '【当前客户档案信息】\n暂无客户信息';

    return { accountBlock, clientBlock };
  }

  private buildPlanPrompt(planInfo: {
    id: string;
    title: string;
    summary: string;
    stages: unknown;
    contentSystem: unknown;
    goalBreakdown: unknown;
    audiencePlatform: unknown;
    executionReview: unknown;
    status: string;
  } | null): string {
    if (!planInfo) return '【选定方案信息】\n暂无方案信息';

    const stagesArr = (planInfo.stages as Array<Record<string, unknown>>) ?? [];
    const stagesText = stagesArr.length
      ? stagesArr
          .map(
            (s: Record<string, unknown>, i: number) =>
              `  ${i + 1}. ${s.name ?? '未知阶段'}（${s.duration ?? '未知时长'}，${s.contentCount ?? '?'}条）：${s.focus ?? ''}，KPI：${s.kpi ?? ''}`,
          )
          .join('\n')
      : '  （暂无阶段划分）';

    const contentSys = (planInfo.contentSystem ?? {}) as Record<string, unknown>;
    const goalBd = (planInfo.goalBreakdown ?? {}) as Record<string, unknown>;

    return `【选定运营方案信息】
方案标题：${planInfo.title}
方案摘要：${planInfo.summary || '待补充'}
目标拆解：${goalBd.goal || '待补充'} / ${goalBd.period || '待补充'} / ${goalBd.kpi || '待补充'}
内容体系：
  选题方向：${contentSys.topicDirections || '待补充'}
  内容形式：${contentSys.contentFormats || '待补充'}
  内容配比：${contentSys.contentMix || '待补充'}
  发布节奏：${contentSys.publishRhythm || '待补充'}
阶段规划：
${stagesText}`;
  }

  private buildBusinessFocusPrompt(accountInfo: {
     accountName: string;
     contentCategory: string;
   } | null): string {
     if (!accountInfo) return '';
     return `
【重要：业务范围约束】
本规划/本次对话仅围绕当前账号「${accountInfo.accountName}」的内容垂类「${accountInfo.contentCategory}」展开。
所有阶段规划、选题配额、内容日历都必须严格聚焦当前账号的核心业务方向。`;
   }

  /**
   * 获取复盘数据和发布表现，用于迭代上下文注入。
   * 失败时降级为空数据，不阻断生成。
   */
  private async fetchPerformanceContext(
     accountId: string,
     planningChainId: string | null,
   ): Promise<{
     reviewsSummary: string;
     performanceSummary: string;
     hasData: boolean;
   }> {
     let reviewsSummary = '';
     let performanceSummary = '';

     try {
       // 1. 最近 3 条复盘记录
       const recentReviews = await this.db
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

       if (recentReviews.length > 0) {
         const parts: string[] = [];
         for (const r of recentReviews) {
           const insightsText =
             Array.isArray(r.insights) && r.insights.length > 0
               ? r.insights.join('；')
               : '无';
           const suggestionsText =
             Array.isArray(r.suggestions) && r.suggestions.length > 0
               ? r.suggestions.join('；')
               : '无';
           parts.push(
             `- ${r.period}：${r.summary}\n  洞察：${insightsText}\n  建议：${suggestionsText}`,
           );
         }
         reviewsSummary = parts.join('\n\n');
       }

       // 2. 发布表现数据（chain → plan → contentPlans → topics → publishItems）
       if (planningChainId) {
         const chainDocs = await this.db
           .select({ planId: planningDocuments.planId })
           .from(planningDocuments)
           .where(eq(planningDocuments.planningChainId, planningChainId))
           .limit(1);

         if (chainDocs.length > 0) {
           const planId = chainDocs[0].planId;
           const cpRows = await this.db
             .select({ id: contentPlans.id })
             .from(contentPlans)
             .where(eq(contentPlans.planId, planId));

           if (cpRows.length > 0) {
             const cpIds = cpRows.map((r: { id: string }) => r.id);
             const topicRows = await this.db
               .select({
                 id: topics.id,
                 contentFormat: topics.contentFormat,
               })
               .from(topics)
               .where(inArray(topics.contentPlanId, cpIds));

             if (topicRows.length > 0) {
               const topicFormatMap = new Map<string, string>();
               const topicIds: string[] = [];
               for (const t of topicRows) {
                 topicFormatMap.set(t.id, t.contentFormat);
                 topicIds.push(t.id);
               }

               const pubRows = await this.db
                 .select({
                   topicId: publishItems.topicId,
                   publishData: publishItems.publishData,
                 })
                 .from(publishItems)
                 .where(inArray(publishItems.topicId, topicIds));

               if (pubRows.length > 0) {
                 const formatStats = new Map<
                   string,
                   { count: number; totalLikes: number; totalCompletionRate: number }
                 >();

                 for (const p of pubRows) {
                   if (!p.topicId) continue;
                   const fmt = topicFormatMap.get(p.topicId);
                   if (!fmt) continue;
                   const data =
                     (p.publishData ?? {}) as Record<string, unknown>;
                   const likes = Number(data.likes ?? 0);
                   const completionRate = Number(data.completionRate ?? 0);
                   if (!formatStats.has(fmt)) {
                     formatStats.set(fmt, {
                       count: 0,
                       totalLikes: 0,
                       totalCompletionRate: 0,
                     });
                   }
                   const stats = formatStats.get(fmt)!;
                   stats.count += 1;
                   stats.totalLikes += likes;
                   stats.totalCompletionRate += completionRate;
                 }

                 if (formatStats.size > 0) {
                   const perfLines: string[] = [];
                   for (const [fmt, stats] of formatStats) {
                     const avgLikes =
                       stats.count > 0
                         ? Math.round(stats.totalLikes / stats.count)
                         : 0;
                     const avgCompletion =
                       stats.count > 0
                         ? (stats.totalCompletionRate / stats.count).toFixed(2)
                         : '0';
                     perfLines.push(
                       `- ${fmt}：发布${stats.count}条，平均点赞${avgLikes}，平均完播率${avgCompletion}`,
                     );
                   }
                   performanceSummary = perfLines.join('\n');
                 }
               }
             }
           }
         }
       }
     } catch (error) {
       this.logger.warn('获取迭代表现数据失败，降级为无数据迭代', error);
       return { reviewsSummary: '', performanceSummary: '', hasData: false };
     }

     const hasData = reviewsSummary.length > 0 || performanceSummary.length > 0;
     return { reviewsSummary, performanceSummary, hasData };
   }

  /** 将规划文档序列化为可读文本，用于迭代 prompt 注入上一版完整内容 */
  private buildFullPlanningContentText(planning: ContentPlanningDoc): string {
     const lines: string[] = [];
     lines.push(`规划标题：${planning.title}`);
     lines.push(`规划摘要：${planning.summary || '待补充'}`);

     const pr = planning.publishRhythm as unknown as Record<string, unknown>;
     lines.push(
       `发布节奏：${(pr.frequency as string) || '待补充'} / ${(pr.frequencyBasis as string) || ''}`,
     );

     if (planning.stagePlans.length > 0) {
       lines.push('阶段规划：');
       for (const s of planning.stagePlans) {
         const stage = s as unknown as Record<string, unknown>;
         lines.push(
           `  - ${stage.name || '未命名阶段'}（${String(stage.duration || '未知时长')}，${String(stage.contentCount ?? '?')}条）：${String(stage.contentDirections || stage.focus || stage.goal || '')}，KPI：${String(stage.kpi || '')}`,
         );
       }
     } else {
       lines.push('阶段规划：暂无');
     }

     if (planning.topicQuotas.length > 0) {
       lines.push('选题配额：');
       for (const q of planning.topicQuotas) {
         lines.push(
           `  - [${q.stageName}] ${q.topicColumn}｜${q.format}｜${q.count}条｜占比${q.ratio}｜${q.platforms.join('/')}｜方向：${q.topicDirections}`,
         );
       }
     }

     lines.push(`内容日历：${planning.contentCalendar || '待补充'}`);
     lines.push(`待补充项：${planning.pendingItems || '无'}`);
     lines.push(`执行说明：${planning.executionNotes || '无'}`);

     return lines.join('\n');
   }

  private buildConversationHistoryPrompt(
    messages: ContentPlanningConversationMessage[],
  ): string {
    const dialogMessages = messages.filter(
      (m: ContentPlanningConversationMessage) =>
        m.role === 'user' || m.role === 'assistant',
    );
    if (dialogMessages.length === 0) return '（暂无历史对话）';
    return dialogMessages
      .map(
        (m: ContentPlanningConversationMessage) =>
          `${m.role === 'user' ? '用户' : 'AI'}：${m.content}`,
      )
      .join('\n\n');
  }

  // ========== 对话消息管理 ==========

  async getConversationMessages(
    planningId: string,
  ): Promise<ContentPlanningMessageListResponse> {
    const rows = await this.db
      .select({
        id: planningDocConversationMessages.id,
        planningId: planningDocConversationMessages.planningId,
        role: planningDocConversationMessages.role,
        content: planningDocConversationMessages.content,
        createdAt: planningDocConversationMessages.createdAt,
      })
      .from(planningDocConversationMessages)
      .where(eq(planningDocConversationMessages.planningId, planningId))
      .orderBy(asc(planningDocConversationMessages.createdAt));

    const items: ContentPlanningConversationMessage[] = rows.map((row) => ({
      id: row.id,
      planningId: row.planningId,
      role: row.role as 'user' | 'assistant' | 'system',
      content: row.content,
      createdAt: row.createdAt.toISOString(),
    }));

    return { items };
  }

  private async saveConversationMessage(
    planningId: string,
    role: 'user' | 'assistant' | 'system',
    content: string,
  ): Promise<ContentPlanningConversationMessage> {
    const [inserted] = await this.db
      .insert(planningDocConversationMessages)
      .values({
        planningId,
        role,
        content,
      })
      .returning({
        id: planningDocConversationMessages.id,
        planningId: planningDocConversationMessages.planningId,
        role: planningDocConversationMessages.role,
        content: planningDocConversationMessages.content,
        createdAt: planningDocConversationMessages.createdAt,
      });

    return {
      id: inserted.id,
      planningId: inserted.planningId,
      role: inserted.role as 'user' | 'assistant' | 'system',
      content: inserted.content,
      createdAt: inserted.createdAt.toISOString(),
    };
  }

  // ========== 触发词判断 ==========

  private isGenerateTrigger(message: string): boolean {
    const triggers = [
      '生成规划',
      '开始规划',
      '开始生成',
      '生成内容规划',
      '做规划',
      '出规划',
      '一键创作',
      '开始吧',
      '生成吧',
    ];
    return triggers.some((t: string) => message.includes(t));
  }

  private isModifyTrigger(message: string): boolean {
    const triggers = [
      '修改',
      '调整',
      '改成',
      '把...改为',
      '更换',
      '换一下',
      '更新',
      '优化',
      '改进',
      '修正',
      '修订',
      '增加',
      '减少',
      '提高',
      '降低',
      '延长',
      '缩短',
      '添加',
      '删除',
      '去掉',
      '补充',
      '完善',
      '改一下',
      '改改',
      '帮我改',
      '帮我调',
      '第一阶段',
      '第二阶段',
      '第三阶段',
      '第四阶段',
      '冷启动',
      '成长期',
      '爆发期',
      '变现期',
      'kpi',
      'KPI',
      '目标',
      '策略',
      '条数',
      '配额',
      '频率',
      '节奏',
      '内容形式',
      '配比',
      '日历',
      '选题',
    ];
    return triggers.some((t: string) => message.includes(t));
  }

  // ========== 增量更新 ==========

  private extractModifiedFields(thinkingText: string): string[] {
    const match = thinkingText.match(/\[修改字段\]\s*:\s*([a-zA-Z,\s]+)/);
    if (!match) {
      return ['stagePlans'];
    }
    const fields = match[1]
      .split(',')
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0);
    if (fields.length === 0) return ['stagePlans'];
    return fields;
  }

  private parseContentFormat(text: string): ContentFormat {
    const t = text.trim();
    const map: Record<string, ContentFormat> = {
      '口播出镜': 'video_on_camera',
      '口播': 'video_on_camera',
      '真人出镜': 'video_on_camera',
      '图文图集': 'image_carousel',
      '图文': 'image_carousel',
      '素材混剪二创': 'material_montage',
      '素材混剪': 'material_montage',
      '混剪': 'material_montage',
      '二创': 'material_montage',
      '直播切片预告': 'live_snippet',
      '直播切片': 'live_snippet',
      '短剧剧情': 'short_drama',
      '短剧': 'short_drama',
      '知识分享': 'knowledge_sharing',
      '大字报': 'knowledge_sharing',
    };
    return map[t] ?? 'knowledge_sharing';
  }

  private parsePlatforms(text: string): Platform[] {
    const t = text.trim();
    if (t.includes('双平台') || t.includes('同步') || (t.includes('视频号') && t.includes('抖音'))) {
      return ['shipinhao', 'douyin'];
    }
    if (t.includes('视频号')) return ['shipinhao'];
    if (t.includes('抖音')) return ['douyin'];
    return ['shipinhao', 'douyin'];
  }

  private parseRatio(text: string): number {
    const t = text.trim();
    const pctMatch = t.match(/([\d.]+)\s*%/);
    if (pctMatch) return Number(pctMatch[1]) / 100;
    const numMatch = t.match(/([\d.]+)/);
    if (numMatch) {
      const val = Number(numMatch[1]);
      return val > 1 ? val / 100 : val;
    }
    return 0;
  }

  private parseCount(text: string): number {
    const match = text.match(/(\d+)/);
    return match ? Number(match[1]) : 0;
  }

  /**
   * 从选题配额表的文本内容（Markdown表格+文字）解析结构化配额数据。
   * 解析失败或无有效数据时返回至少含待补充标记的条目，禁止空数组。
   */
  private parseTopicQuotasFromText(
    sectionText: string,
    stages: Array<{ name: string; contentCount: number }>,
  ): ContentPlanningTopicQuota[] {
    const quotas: ContentPlanningTopicQuota[] = [];
    const lines = sectionText.split('\n').map((l: string) => l.trim()).filter((l: string) => l.length > 0);

    let currentStage = '';
    let inTable = false;

    const findStageMatch = (text: string): string | null => {
      const cleanText = text.replace(/^[\d.、\s]+/, '').trim();
      for (const s of stages) {
        if (cleanText.includes(s.name) || s.name.includes(cleanText)) {
          return s.name;
        }
      }
      return null;
    };

    for (const line of lines) {
      if (!line.startsWith('|')) {
        const stageMatch = line.match(/^[#*\-\d.、\s]*([^|\n]{2,30}?(?:期|阶段|月度))[：:]*.*$/);
        if (stageMatch && !line.match(/^[-:]+$/)) {
          const candidate = stageMatch[1].trim();
          const matched = findStageMatch(candidate);
          if (matched) {
            currentStage = matched;
          } else if (/期|阶段/.test(candidate) && candidate.length < 20) {
            currentStage = candidate.replace(/^[\d.、\s]+/, '').trim();
          }
        }
      }

      if (line.startsWith('|') && line.includes('|') && !line.match(/^[|\-:]+$/)) {
        inTable = true;
        const cells = line.split('|').map((c: string) => c.trim()).filter((c: string) => c.length > 0);

        if (cells.length >= 3 && !/(栏目|内容形式|配额|占比|平台|方向|阶段|合计)/.test(cells[0])) {
          const firstCell = cells[0];
          let stageName = currentStage;
          let dataStartIdx = 0;

          if (/期|阶段|月度/.test(firstCell) && cells.length >= 6) {
            const matched = findStageMatch(firstCell);
            if (matched) {
              stageName = matched;
            } else {
              stageName = firstCell.replace(/^[\d.、\s]+/, '').trim();
            }
            dataStartIdx = 1;
          }

          if (!stageName) {
            stageName = stages[0]?.name ?? '未分配阶段';
          }

          const topicColumn = cells[dataStartIdx] || '';
          const formatText = cells[dataStartIdx + 1] || '';
          const countText = cells[dataStartIdx + 2] || '';
          const ratioText = cells[dataStartIdx + 3] || '';
          const platformText = cells[dataStartIdx + 4] || '';
          const directionsText = cells[dataStartIdx + 5] || cells[dataStartIdx + 4] || '';

          if (
            topicColumn &&
            countText &&
            topicColumn !== '合计' &&
            topicColumn !== '总计' &&
            topicColumn !== '小计' &&
            topicColumn !== '总和'
          ) {
            quotas.push({
              stageName,
              topicColumn,
              format: this.parseContentFormat(formatText),
              count: this.parseCount(countText),
              ratio: this.parseRatio(ratioText),
              platforms: this.parsePlatforms(platformText),
              topicDirections: directionsText || '待补充',
            });
          }
        }
      } else if (inTable && !line.startsWith('|')) {
        inTable = false;
      }
    }

    if (quotas.length === 0) {
      for (const stage of stages) {
        quotas.push({
          stageName: stage.name,
          topicColumn: '待补充',
          format: 'knowledge_sharing',
          count: stage.contentCount,
          ratio: 1,
          platforms: ['shipinhao', 'douyin'],
          topicDirections: '待补充',
        });
      }
    }

    return quotas;
  }

  /**
   * 尝试将文本按 6 部分切分并填入对应字段。
   * 切分失败时返回 null，由调用方降级为纯文本 summary。
   */
  private tryParsePlanningSections(fullText: string): {
    summary: string;
    publishRhythm: Record<string, unknown>;
    stagePlans: Array<Record<string, unknown>>;
    contentCalendar: string;
    topicQuotas: ContentPlanningTopicQuota[];
    pendingItems: string;
    executionNotes: string;
  } | null {
    const sectionHeaders = [
      { key: 'summary', patterns: ['规划摘要', '一、规划摘要', '1. 规划摘要'] },
      {
        key: 'publishRhythm',
        patterns: ['发布节奏总盘', '二、发布节奏总盘', '2. 发布节奏总盘'],
      },
      {
        key: 'stagePlans',
        patterns: ['分阶段内容规划', '三、分阶段内容规划', '3. 分阶段内容规划'],
      },
      { key: 'contentCalendar', patterns: ['内容日历', '四、内容日历', '4. 内容日历'] },
      { key: 'topicQuotas', patterns: ['选题配额表', '五、选题配额表', '5. 选题配额表'] },
      {
        key: 'pendingItems',
        patterns: ['待补充项', '六、待补充项', '6. 待补充项'],
      },
    ];

    const text = fullText.trim();

    // 找每个 section 的起始位置
    const positions: { key: string; index: number }[] = [];
    for (const section of sectionHeaders) {
      for (const pattern of section.patterns) {
        const idx = text.indexOf(pattern);
        if (idx !== -1) {
          positions.push({ key: section.key, index: idx });
          break;
        }
      }
    }

    // 如果找到的 section 少于 3 个，认为切分失败
    if (positions.length < 3) return null;

    // 按位置排序
    positions.sort((a, b) => a.index - b.index);

    const sections: Record<string, string> = {};
    for (let i = 0; i < positions.length; i++) {
      const start = positions[i].index;
      const end = i < positions.length - 1 ? positions[i + 1].index : text.length;
      // 去掉标题行本身
      const sectionText = text.slice(start, end);
      const firstNewline = sectionText.indexOf('\n');
      sections[positions[i].key] =
        firstNewline !== -1
          ? sectionText.slice(firstNewline + 1).trim()
          : sectionText.trim();
    }

    // 待补充项与执行说明：如果只有"待补充项"段，尝试再切出"执行说明"
    let pendingItems = sections.pendingItems ?? '';
    let executionNotes = '';
    if (pendingItems) {
      const execPatterns = ['执行说明', '执行与说明', '执行注意事项'];
      for (const pat of execPatterns) {
        const idx = pendingItems.indexOf(pat);
        if (idx !== -1) {
          const execNewline = pendingItems.slice(idx).indexOf('\n');
          const execStart =
            execNewline !== -1 ? idx + execNewline + 1 : idx + pat.length;
          executionNotes = pendingItems.slice(execStart).trim();
          pendingItems = pendingItems.slice(0, idx).trim();
          break;
        }
      }
    }

    return {
      summary: sections.summary ?? '',
      publishRhythm: { rawText: sections.publishRhythm ?? '' },
      stagePlans: [],
      contentCalendar: sections.contentCalendar ?? '',
      topicQuotas: sections.topicQuotas
        ? this.parseTopicQuotasFromText(
            sections.topicQuotas,
            this.extractStageNamesFromText(sections.stagePlans ?? ''),
          )
        : [],
      pendingItems,
      executionNotes,
    };
  }

  private extractStageNamesFromText(
    stageText: string,
  ): Array<{ name: string; contentCount: number }> {
    const stages: Array<{ name: string; contentCount: number }> = [];
    const lines = stageText.split('\n').map((l: string) => l.trim());

    const cleanStageName = (raw: string): string => {
      return raw.replace(/^[\d.、\s]+/, '').trim();
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const stageHeaderMatch = line.match(/^(?:[#*\-]+\s*)?[\d.、]*\s*([^|\n]{2,20}?(?:期|阶段|月度))[：:]*\s*$/);
      if (stageHeaderMatch) {
        const rawName = stageHeaderMatch[1].trim();
        const name = cleanStageName(rawName);
        if (!name || stages.some((s) => s.name === name)) continue;

        let contentCount = 0;
        for (let j = i; j < Math.min(i + 5, lines.length); j++) {
          const nearbyLine = lines[j];
          const countMatch = nearbyLine.match(/(?:共|约|合计|总计|总条数)?\s*(\d+)\s*条/);
          if (countMatch) {
            contentCount = Number(countMatch[1]);
            break;
          }
        }

        stages.push({ name, contentCount });
        continue;
      }

      const inlineMatch = line.match(/^(?:[#*\-\d.、]+\s*)?([^|\n]{2,20}?(?:期|阶段|月度))[^|\n]*?(?:共|约|合计|总计|总条数)?\s*(\d+)\s*条/);
      if (inlineMatch) {
        const rawName = inlineMatch[1].trim();
        const name = cleanStageName(rawName);
        const count = Number(inlineMatch[2]);
        if (name && !stages.some((s) => s.name === name)) {
          stages.push({ name, contentCount: count });
        }
      }
    }

    return stages;
  }

  /**
   * 用 textToJson 插件输出尝试映射到规划文档字段。
   * 由于插件是方案专用，字段不完全匹配，只取能对应上的部分。
   */
  private mapStructuredToPlanning(
    structured: NewMediaPlanToJsonOneOutput,
  ): Partial<typeof planningDocuments.$inferInsert> {
    const patch: Partial<typeof planningDocuments.$inferInsert> = {};

    if (structured.summary) {
      patch.summary = structured.summary;
    }

    // 方案的 contentSystem.publishRhythm → 规划的 publishRhythm
    const contentSys =
      (structured.contentSystem ?? {}) as Record<string, unknown>;
    if (contentSys.publishRhythm || Object.keys(contentSys).length > 0) {
      patch.publishRhythm = {
        frequency: (contentSys.publishRhythm as string) ?? '',
        frequencyBasis: '继承自方案',
        totalCount: 0,
        dualPlatformStrategy: '',
        weeklyBeat: '',
        ...contentSys,
      } as Record<string, unknown>;
    }

    // 方案的 stages → 规划的 stagePlans（结构不完全一致，先原样放）
    if (structured.stages && structured.stages.length > 0) {
      patch.stagePlans = structured.stages as unknown[];
    }

    // 方案的 executionReview → 规划的 executionNotes
    const execReview =
      (structured.executionReview ?? {}) as Record<string, unknown>;
    if (Object.keys(execReview).length > 0) {
      const parts: string[] = [];
      if (execReview.executionChain)
        parts.push(`执行链：${execReview.executionChain as string}`);
      if (execReview.metricBaseline)
        parts.push(`指标基线：${execReview.metricBaseline as string}`);
      if (execReview.reviewCycle)
        parts.push(`复盘周期：${execReview.reviewCycle as string}`);
      if (parts.length > 0) {
        patch.executionNotes = parts.join('\n');
      }
    }

    return patch;
  }

  private async updatePlanningFromText(
    planningId: string,
    planningText: string,
    status?: string,
  ): Promise<ContentPlanningDoc> {
    // 先尝试 6 部分切分
    const sections = this.tryParsePlanningSections(planningText);
    const patch: Partial<typeof planningDocuments.$inferInsert> = {};

    if (sections) {
      patch.summary = sections.summary;
      patch.publishRhythm = sections.publishRhythm;
      patch.stagePlans = sections.stagePlans;
      patch.contentCalendar = sections.contentCalendar;
      patch.topicQuotas = sections.topicQuotas;
      patch.pendingItems = sections.pendingItems;
      patch.executionNotes = sections.executionNotes;
    } else {
      // 降级：全文存 summary
      patch.summary = planningText;
    }

    // 再尝试用 textToJson 补充结构化字段
    try {
      const structured = await this.textToStructuredPlan(planningText);
      const mapped = this.mapStructuredToPlanning(structured);

      // 如果 stagePlans 还是空数组，但结构化有 stages，就填上
      const currentStages =
        (patch.stagePlans as unknown[] | undefined) ?? [];
      if (
        currentStages.length === 0 &&
        mapped.stagePlans &&
        (mapped.stagePlans as unknown[]).length > 0
      ) {
        patch.stagePlans = mapped.stagePlans;
      }
      // 如果 summary 为空，用结构化的
      if (!patch.summary && mapped.summary) {
        patch.summary = mapped.summary;
      }

      // 如果 topicQuotas 为空，用结构化 stages 生成待补充占位
      const currentQuotas = (patch.topicQuotas as ContentPlanningTopicQuota[] | undefined) ?? [];
      if (
        currentQuotas.length === 0 &&
        mapped.stagePlans &&
        (mapped.stagePlans as unknown[]).length > 0
      ) {
        const stages = mapped.stagePlans as Array<Record<string, unknown>>;
        patch.topicQuotas = stages.map((s: Record<string, unknown>) => ({
          stageName: (s.name as string) ?? '未命名阶段',
          topicColumn: '待补充',
          format: 'knowledge_sharing',
          count: (s.contentCount as number) ?? 0,
          ratio: 1,
          platforms: ['shipinhao', 'douyin'],
          topicDirections: '待补充',
        }));
      }
    } catch (error) {
      this.logger.warn('结构化提取失败，使用纯文本切分结果', error);
    }

    if (status) {
      patch.status = status;
    }

    patch.updatedAt = new Date();
    patch.aiGenerated = true;

    await this.db
      .update(planningDocuments)
      .set(patch)
      .where(eq(planningDocuments.id, planningId))
      .returning({ id: planningDocuments.id });

    return this.detail(planningId);
  }

  private async updatePlanningFromStructuredDelta(
    planningId: string,
    planningText: string,
    baselinePlanning: ContentPlanningDoc,
    modifiedFields?: string[],
  ): Promise<ContentPlanningDoc> {
    const shouldUpdate = (field: string): boolean => {
      if (!modifiedFields || modifiedFields.length === 0) return true;
      return modifiedFields.includes(field);
    };

    const sections = this.tryParsePlanningSections(planningText);
    const patch: Partial<typeof planningDocuments.$inferInsert> = {};

    if (sections) {
      if (shouldUpdate('summary') && sections.summary && sections.summary !== baselinePlanning.summary) {
        patch.summary = sections.summary;
      }
      if (
        shouldUpdate('publishRhythm') &&
        JSON.stringify(sections.publishRhythm) !==
          JSON.stringify(baselinePlanning.publishRhythm)
      ) {
        patch.publishRhythm = sections.publishRhythm;
      }
      if (
        shouldUpdate('stagePlans') &&
        JSON.stringify(sections.stagePlans) !==
          JSON.stringify(baselinePlanning.stagePlans)
      ) {
        patch.stagePlans = sections.stagePlans;
      }
      if (
        shouldUpdate('contentCalendar') &&
        sections.contentCalendar &&
        sections.contentCalendar !== baselinePlanning.contentCalendar
      ) {
        patch.contentCalendar = sections.contentCalendar;
      }
      if (
        shouldUpdate('topicQuotas') &&
        JSON.stringify(sections.topicQuotas) !==
          JSON.stringify(baselinePlanning.topicQuotas)
      ) {
        patch.topicQuotas = sections.topicQuotas;
      }
      if (
        shouldUpdate('pendingItems') &&
        sections.pendingItems &&
        sections.pendingItems !== baselinePlanning.pendingItems
      ) {
        patch.pendingItems = sections.pendingItems;
      }
      if (
        shouldUpdate('executionNotes') &&
        sections.executionNotes &&
        sections.executionNotes !== baselinePlanning.executionNotes
      ) {
        patch.executionNotes = sections.executionNotes;
      }
    } else {
      // 切分失败时，如果是全量更新或声明了 summary 才整段替换
      if (shouldUpdate('summary') && planningText !== baselinePlanning.summary) {
        patch.summary = planningText;
      }
    }

    // 尝试用结构化补充
    try {
      const structured = await this.textToStructuredPlan(planningText);
      const mapped = this.mapStructuredToPlanning(structured);

      if (
        shouldUpdate('stagePlans') &&
        mapped.stagePlans &&
        (mapped.stagePlans as unknown[]).length > 0 &&
        JSON.stringify(mapped.stagePlans) !==
          JSON.stringify(baselinePlanning.stagePlans)
      ) {
        patch.stagePlans = mapped.stagePlans;
      }
      if (
        shouldUpdate('publishRhythm') &&
        mapped.publishRhythm &&
        Object.keys(mapped.publishRhythm as Record<string, unknown>).length >
          0
      ) {
        // 合并：保留文本切分的结果，结构化补充进去
        const existing =
          (patch.publishRhythm as Record<string, unknown> | undefined) ??
          (baselinePlanning.publishRhythm as unknown as Record<string, unknown>);
        patch.publishRhythm = {
          ...existing,
          ...(mapped.publishRhythm as Record<string, unknown>),
        };
      }
    } catch (error) {
      this.logger.warn('结构化提取失败，仅使用文本切分结果', error);
    }

    if (Object.keys(patch).length === 0) {
      return baselinePlanning;
    }

    patch.updatedAt = new Date();

    await this.db
      .update(planningDocuments)
      .set(patch)
      .where(eq(planningDocuments.id, planningId))
      .returning({ id: planningDocuments.id });

    return this.detail(planningId);
  }

  // ========== 开始规划 ==========

  async startPlanning(
    dto: StartPlanningDto,
  ): Promise<ContentPlanningStartResponse> {
    // 检查同 plan 下是否已有当前版本
    const existingCurrent = await this.db
      .select({
        id: planningDocuments.id,
        planningChainId: planningDocuments.planningChainId,
      })
      .from(planningDocuments)
      .where(
        and(
          eq(planningDocuments.planId, dto.planId),
          eq(planningDocuments.isCurrent, true),
        ),
      )
      .limit(1);

    if (existingCurrent.length > 0 && !dto.baseVersionId) {
      throw new ConflictException(
        '该方案已有内容规划，请确认是查看当前版本还是创建迭代新版本',
      );
    }

    if (dto.baseVersionId) {
      return this.startIteration(dto);
    }

    // 全新创建：生成 chain，version=1，is_current=true，version_type=initial
    const { accountInfo, clientInfo } = await this.fetchAccountAndClient(
      dto.accountId,
    );
    const planInfo = await this.fetchPlanInfo(dto.planId);

    const { accountBlock, clientBlock } = this.buildAccountClientPrompt(
      accountInfo,
      clientInfo,
    );
    const planBlock = this.buildPlanPrompt(planInfo);

    const userPrompt = `${PLANNING_SYSTEM_PROMPT}

${planBlock}

${accountBlock}

${clientBlock}
${this.buildBusinessFocusPrompt(accountInfo)}

【对话历史】
（第一轮，无历史对话）

【你的任务】
请作为内容规划专家，执行以下开场：
1. 开场确认：告知将基于选定运营方案，按 6 部分结构输出内容规划；
2. 展示已带入信息：列出方案名称、账号定位、发布频率依据、阶段划分概览等核心信息，请用户确认无误；
3. 定向追问缺失项：对照内容规划 6 部分结构检查信息缺口，只追问档案/方案中缺失且影响规划质量的关键项（阶段具体天数、平台分发策略、特殊节点等），单轮不超过 5 个问题；
4. 信息确认后，可以询问用户是否开始生成内容规划。

请用自然、专业的语气回复。回复中不要包含"规划正文/分阶段规划"等最终规划内容，现在还处于信息收集阶段。`;

    let aiReply: string;
    try {
      aiReply = await this.streamGenerateText(userPrompt);
    } catch (error) {
      this.logger.error('规划开场 AI 生成失败', error);
      throw new InternalServerErrorException(
        'AI 规划开场生成失败，请稍后重试',
      );
    }

    if (!aiReply || aiReply.trim().length === 0) {
      throw new InternalServerErrorException(
        'AI 返回内容为空，请稍后重试',
      );
    }

    const planTitle = planInfo?.title ?? '未命名方案';
    const chainId = randomUUID();

    const [inserted] = await this.db
      .insert(planningDocuments)
      .values({
        planId: dto.planId,
        accountId: dto.accountId,
        title: `${planTitle} - 内容规划`,
        summary: '',
        contentCalendar: '',
        pendingItems: '',
        executionNotes: '',
        status: 'in_progress',
        aiGenerated: false,
        version: 1,
        planningChainId: chainId,
        isCurrent: true,
        iterationNote: '初始版本',
        versionType: 'initial',
      })
      .returning({ id: planningDocuments.id });

    const message = await this.saveConversationMessage(
      inserted.id,
      'assistant',
      aiReply,
    );

    return {
      planningId: inserted.id,
      planningChainId: chainId,
      version: 1,
      isCurrent: true,
      message,
    };
  }

  /** 基于已有版本创建迭代新版本 */
  private async startIteration(
    dto: StartPlanningDto,
  ): Promise<ContentPlanningStartResponse> {
    if (!dto.baseVersionId) {
      throw new BadRequestException('缺少基线版本 ID');
    }

    // 读取基线版本完整内容
    const baseRows = await this.db
      .select({
        id: planningDocuments.id,
        planId: planningDocuments.planId,
        accountId: planningDocuments.accountId,
        title: planningDocuments.title,
        summary: planningDocuments.summary,
        publishRhythm: planningDocuments.publishRhythm,
        stagePlans: planningDocuments.stagePlans,
        contentCalendar: planningDocuments.contentCalendar,
        topicQuotas: planningDocuments.topicQuotas,
        pendingItems: planningDocuments.pendingItems,
        executionNotes: planningDocuments.executionNotes,
        status: planningDocuments.status,
        aiGenerated: planningDocuments.aiGenerated,
        version: planningDocuments.version,
        planningChainId: planningDocuments.planningChainId,
        isCurrent: planningDocuments.isCurrent,
      })
      .from(planningDocuments)
      .where(eq(planningDocuments.id, dto.baseVersionId))
      .limit(1);

    if (baseRows.length === 0) {
      throw new NotFoundException('基线版本不存在');
    }

    const baseVersion = baseRows[0];
    const chainId = baseVersion.planningChainId;

    if (!chainId) {
      throw new BadRequestException('基线版本无版本链信息，无法迭代');
    }

    // 读取旧对话消息（用于复制）
    const oldMessages = await this.db
      .select({
        role: planningDocConversationMessages.role,
        content: planningDocConversationMessages.content,
        createdAt: planningDocConversationMessages.createdAt,
      })
      .from(planningDocConversationMessages)
      .where(eq(planningDocConversationMessages.planningId, baseVersion.id))
      .orderBy(asc(planningDocConversationMessages.createdAt));

    // 计算新版本号
    const maxVersionResult = await this.db
      .select({ maxVersion: max(planningDocuments.version) })
      .from(planningDocuments)
      .where(eq(planningDocuments.planningChainId, chainId));
    const currentMax = Number(maxVersionResult[0]?.maxVersion ?? 0);
    const newVersionNum = currentMax + 1;

    const note = dto.iterationNote?.trim() || '基于上一版本迭代';

    // 事务：创建新版本 + 旧 current 设为 false
    const result = await this.db.transaction(async (tx) => {
      // 将旧 current 设为 false
      await tx
        .update(planningDocuments)
        .set({ isCurrent: false })
        .where(
          and(
            eq(planningDocuments.planningChainId, chainId),
            eq(planningDocuments.isCurrent, true),
          ),
        );

      // 创建新版本，复制全部内容字段
      const [newDoc] = await tx
        .insert(planningDocuments)
        .values({
          planId: baseVersion.planId,
          accountId: baseVersion.accountId,
          title: baseVersion.title,
          summary: baseVersion.summary,
          publishRhythm: baseVersion.publishRhythm as Record<string, unknown>,
          stagePlans: baseVersion.stagePlans as unknown[],
          contentCalendar: baseVersion.contentCalendar,
          topicQuotas: baseVersion.topicQuotas as unknown[],
          pendingItems: baseVersion.pendingItems,
          executionNotes: baseVersion.executionNotes,
          status: baseVersion.status,
          aiGenerated: baseVersion.aiGenerated,
          version: newVersionNum,
          planningChainId: chainId,
          isCurrent: true,
          parentVersionId: baseVersion.id,
          iterationNote: note,
          versionType: 'ai_iterate',
        })
        .returning({ id: planningDocuments.id });

      // 复制旧对话消息到新版本
      if (oldMessages.length > 0) {
        const messagesToInsert = oldMessages.map(
          (m: { role: string; content: string; createdAt: Date }) => ({
            planningId: newDoc.id,
            role: m.role,
            content: m.content,
          }),
        );
        await tx
          .insert(planningDocConversationMessages)
          .values(messagesToInsert);
      }

      // 添加一条系统消息标注迭代开始
      const [systemMsg] = await tx
        .insert(planningDocConversationMessages)
        .values({
          planningId: newDoc.id,
          role: 'system',
          content: `已基于第 ${baseVersion.version} 版创建迭代版本（第 ${newVersionNum} 版）。迭代说明：${note}`,
        })
        .returning({
          id: planningDocConversationMessages.id,
          planningId: planningDocConversationMessages.planningId,
          role: planningDocConversationMessages.role,
          content: planningDocConversationMessages.content,
          createdAt: planningDocConversationMessages.createdAt,
        });

      return { newDocId: newDoc.id, systemMsg };
    });

    return {
      planningId: result.newDocId,
      planningChainId: chainId,
      version: newVersionNum,
      isCurrent: true,
      message: {
        id: result.systemMsg.id,
        planningId: result.systemMsg.planningId,
        role: result.systemMsg.role as 'user' | 'assistant' | 'system',
        content: result.systemMsg.content,
        createdAt: result.systemMsg.createdAt.toISOString(),
      },
    };
  }

  // ========== 版本列表 ==========

  async getVersions(
    planningId: string,
  ): Promise<PlanningVersionListResponse> {
    // 找到该文档所在的 chain
    const chainRows = await this.db
      .select({ planningChainId: planningDocuments.planningChainId })
      .from(planningDocuments)
      .where(eq(planningDocuments.id, planningId))
      .limit(1);

    if (chainRows.length === 0) {
      throw new NotFoundException('内容规划不存在');
    }

    const chainId = chainRows[0].planningChainId;

    if (!chainId) {
      // 兼容无 chain 的历史数据：返回单版本
      const doc = await this.detail(planningId);
      return {
        items: [
          {
            id: doc.id,
            version: doc.version,
            versionType: doc.versionType,
            iterationNote: doc.iterationNote,
            status: doc.status,
            aiGenerated: doc.aiGenerated,
            createdAt: doc.createdAt,
            isCurrent: doc.isCurrent,
            parentVersionId: doc.parentVersionId,
            planningChainId: doc.planningChainId,
          },
        ],
        currentVersionId: doc.id,
        totalVersions: 1,
      };
    }

    const rows = await this.db
      .select({
        id: planningDocuments.id,
        version: planningDocuments.version,
        versionType: planningDocuments.versionType,
        iterationNote: planningDocuments.iterationNote,
        status: planningDocuments.status,
        aiGenerated: planningDocuments.aiGenerated,
        createdAt: planningDocuments.createdAt,
        isCurrent: planningDocuments.isCurrent,
        parentVersionId: planningDocuments.parentVersionId,
        planningChainId: planningDocuments.planningChainId,
      })
      .from(planningDocuments)
      .where(eq(planningDocuments.planningChainId, chainId))
      .orderBy(desc(planningDocuments.version));

    const items: PlanningVersionSummary[] = rows.map((row) => ({
      id: row.id,
      version: row.version,
      versionType: (row.versionType as PlanningVersionType) ?? 'initial',
      iterationNote: row.iterationNote ?? '',
      status: row.status as WorkflowStatus,
      aiGenerated: row.aiGenerated,
      createdAt: row.createdAt.toISOString(),
      isCurrent: row.isCurrent,
      parentVersionId: row.parentVersionId,
      planningChainId: row.planningChainId ?? '',
    }));

    const currentVersionId = items.find((i) => i.isCurrent)?.id ?? '';

    return {
      items,
      currentVersionId,
      totalVersions: items.length,
    };
  }

  // ========== 回滚 ==========

  async rollback(
    planningId: string,
    dto: RollbackPlanningDto,
  ): Promise<PlanningRollbackResponse> {
    // 找到当前版本和目标版本
    const docs = await this.db
      .select({
        id: planningDocuments.id,
        planId: planningDocuments.planId,
        accountId: planningDocuments.accountId,
        title: planningDocuments.title,
        summary: planningDocuments.summary,
        publishRhythm: planningDocuments.publishRhythm,
        stagePlans: planningDocuments.stagePlans,
        contentCalendar: planningDocuments.contentCalendar,
        topicQuotas: planningDocuments.topicQuotas,
        pendingItems: planningDocuments.pendingItems,
        executionNotes: planningDocuments.executionNotes,
        status: planningDocuments.status,
        aiGenerated: planningDocuments.aiGenerated,
        version: planningDocuments.version,
        planningChainId: planningDocuments.planningChainId,
        isCurrent: planningDocuments.isCurrent,
      })
      .from(planningDocuments)
      .where(
        and(
          eq(planningDocuments.id, planningId),
          eq(planningDocuments.isCurrent, true),
        ),
      )
      .limit(1);

    if (docs.length === 0) {
      throw new NotFoundException('当前版本不存在');
    }

    const currentDoc = docs[0];
    const chainId = currentDoc.planningChainId;

    if (!chainId) {
      throw new BadRequestException('当前版本无版本链信息，无法回滚');
    }

    if (currentDoc.id === dto.targetVersionId) {
      throw new BadRequestException('目标版本已是当前版本，无需回滚');
    }

    // 读取目标版本
    const targetRows = await this.db
      .select({
        id: planningDocuments.id,
        planId: planningDocuments.planId,
        accountId: planningDocuments.accountId,
        title: planningDocuments.title,
        summary: planningDocuments.summary,
        publishRhythm: planningDocuments.publishRhythm,
        stagePlans: planningDocuments.stagePlans,
        contentCalendar: planningDocuments.contentCalendar,
        topicQuotas: planningDocuments.topicQuotas,
        pendingItems: planningDocuments.pendingItems,
        executionNotes: planningDocuments.executionNotes,
        status: planningDocuments.status,
        aiGenerated: planningDocuments.aiGenerated,
        version: planningDocuments.version,
      })
      .from(planningDocuments)
      .where(
        and(
          eq(planningDocuments.id, dto.targetVersionId),
          eq(planningDocuments.planningChainId, chainId),
        ),
      )
      .limit(1);

    if (targetRows.length === 0) {
      throw new NotFoundException('目标版本不存在或不属于同一版本链');
    }

    const targetDoc = targetRows[0];

    // 计算新版本号
    const maxVersionResult = await this.db
      .select({ maxVersion: max(planningDocuments.version) })
      .from(planningDocuments)
      .where(eq(planningDocuments.planningChainId, chainId));
    const currentMax = Number(maxVersionResult[0]?.maxVersion ?? 0);
    const newVersionNum = currentMax + 1;

    const note = dto.iterationNote?.trim() || `回滚到第 ${targetDoc.version} 版`;

    // 事务：创建新版本 + 旧 current 设为 false
    const result = await this.db.transaction(async (tx) => {
      // 将旧 current 设为 false
      await tx
        .update(planningDocuments)
        .set({ isCurrent: false })
        .where(
          and(
            eq(planningDocuments.planningChainId, chainId),
            eq(planningDocuments.isCurrent, true),
          ),
        );

      // 用目标版本内容创建新版本
      const [newDoc] = await tx
        .insert(planningDocuments)
        .values({
          planId: targetDoc.planId,
          accountId: targetDoc.accountId,
          title: targetDoc.title,
          summary: targetDoc.summary,
          publishRhythm: targetDoc.publishRhythm as Record<string, unknown>,
          stagePlans: targetDoc.stagePlans as unknown[],
          contentCalendar: targetDoc.contentCalendar,
          topicQuotas: targetDoc.topicQuotas as unknown[],
          pendingItems: targetDoc.pendingItems,
          executionNotes: targetDoc.executionNotes,
          status: targetDoc.status,
          aiGenerated: targetDoc.aiGenerated,
          version: newVersionNum,
          planningChainId: chainId,
          isCurrent: true,
          parentVersionId: currentDoc.id,
          iterationNote: note,
          versionType: 'rollback',
        })
        .returning({ id: planningDocuments.id, version: planningDocuments.version });

      return { newDocId: newDoc[0].id, version: newDoc[0].version };
    });

    return {
      newCurrentVersionId: result.newDocId,
      version: result.version,
    };
  }

  // ========== 流式对话 ==========

  /**
   * 流式对话：SSE 方式推送思考过程+规划文本
   * - thinking 事件：思考过程文本 chunk
   * - planning_text 事件：规划正文文本 chunk
   * - planning_structured 事件：规划结构化并保存完成
   * - chat_message 事件：保存到对话记录的消息
   * - done 事件：全部完成
   * - error 事件：错误
   */
  async conversationChatStream(
    id: string,
    message: string,
    res: Response,
    currentPlanningData?: Record<string, unknown>,
  ): Promise<void> {
    let planning = await this.detail(id);
    const userMessage = message.trim();

    // 优先使用前端传来的最新文档内容（可能包含未保存的手动编辑）
    if (currentPlanningData && Object.keys(currentPlanningData).length > 0) {
      planning = {
        ...planning,
        ...(currentPlanningData as Partial<ContentPlanningDoc>),
      };
    }

    if (!userMessage) {
      res.write(
        `event: error\ndata: ${JSON.stringify({ error: '消息不能为空' })}\n\n`,
      );
      res.end();
      return;
    }

    // 保存用户消息
    await this.saveConversationMessage(id, 'user', userMessage);

    const messages = (await this.getConversationMessages(id)).items;
    const { accountInfo, clientInfo } = await this.fetchAccountAndClient(
      planning.accountId,
    );
    const planInfo = await this.fetchPlanInfo(planning.planId);

    const { accountBlock, clientBlock } = this.buildAccountClientPrompt(
      accountInfo,
      clientInfo,
    );
    const planBlock = this.buildPlanPrompt(planInfo);
    const historyBlock = this.buildConversationHistoryPrompt(messages);

    const isGenerate = this.isGenerateTrigger(userMessage);
    const isModify =
      this.isModifyTrigger(userMessage) &&
      (planning.summary || planning.stagePlans.length > 0);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const sendEvent = (
      type: string,
      data: Record<string, unknown>,
    ): void => {
      res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      let userPrompt: string;

      if (isGenerate) {
        // 生成模式：输出完整规划
        const isIteration = planning.version > 1;
        let iterationBlock = '';

        if (isIteration) {
          // 迭代版本：拉取复盘+表现数据，构建迭代上下文
          let perfCtx = {
            reviewsSummary: '',
            performanceSummary: '',
            hasData: false,
          };
          try {
            perfCtx = await this.fetchPerformanceContext(
              planning.accountId,
              planning.planningChainId,
            );
          } catch (error) {
            this.logger.warn('迭代表现数据获取失败，降级为无数据迭代', error);
          }

          const fullContent = this.buildFullPlanningContentText(planning);
          const dataBlock = perfCtx.hasData
            ? `\n【历史复盘与数据表现】\n${perfCtx.reviewsSummary ? `复盘结论：\n${perfCtx.reviewsSummary}\n` : ''}${perfCtx.performanceSummary ? `发布表现统计：\n${perfCtx.performanceSummary}\n` : ''}`
            : '\n【历史复盘与数据表现】\n（暂无历史复盘或发布数据，将基于内容经验做迭代调整）\n';

          iterationBlock = `
【你正在迭代更新以下规划（上一版完整内容）】
${fullContent}
${dataBlock}
⚠️ 这是迭代版本，请严格遵守『经验加权迭代规则』，基于数据调整内容配额与方向。更新频率、阶段划分、阶段KPI 必须强制继承，不得改动。
`;
        }

        const thinkingExtra = isIteration
          ? '\n思考部分末尾必须输出「本次调整说明」小节，列明：哪些方向加码（+多少条）、哪些方向收缩或淘汰（-多少条/原因）、哪些新增测试方向（多少条/依据）。格式为清晰列表，每条包含「方向名称 + 调整动作 + 数据依据」。'
          : '';

        userPrompt = `${PLANNING_SYSTEM_PROMPT}

${planBlock}

${accountBlock}

${clientBlock}
${this.buildBusinessFocusPrompt(accountInfo)}

【对话历史】
${historyBlock}

【当前规划内容】
${planning.summary ? `规划摘要：${planning.summary}` : '（尚未生成规划内容）'}
${iterationBlock}
【用户最新消息】
${userMessage}

【输出格式要求】
请严格按以下两部分输出：

=== 思考 ===
先说明你对方案的理解、将如何拆解阶段规划、为什么这样安排、每条推算的依据是什么。要真实具体，不要敷衍。${thinkingExtra}

=== 规划正文 ===
然后输出完整的内容规划正文，严格按照 6 部分结构：规划摘要、发布节奏总盘、分阶段内容规划、内容日历、选题配额表、待补充项与执行说明。每部分内容要充实、专业、可落地。`;
      } else if (isModify) {
        // 修改模式
        const stagesText = planning.stagePlans.length
          ? planning.stagePlans
              .map(
                (s: ContentPlanningStage, i: number) =>
                  `  ${i + 1}. ${s.name}（${s.duration || '未知时长'}，${s.contentCount ?? '?'}条）：${s.contentDirections || s.goal || ''}，KPI：${s.kpi || ''}`,
              )
              .join('\n')
          : '  （暂无阶段规划）';

        const publishRh = planning.publishRhythm as unknown as Record<
          string,
          unknown
        >;

        userPrompt = `${PLANNING_SYSTEM_PROMPT}

${planBlock}

${accountBlock}

${clientBlock}
${this.buildBusinessFocusPrompt(accountInfo)}

【对话历史】
${historyBlock}

【当前规划内容（这是修改的基准，必须基于此版本修改）】
规划标题：${planning.title}
规划摘要：${planning.summary || '待补充'}
发布节奏：${publishRh.frequency || '待补充'} / ${publishRh.frequencyBasis || ''}
阶段规划：
${stagesText}
内容日历：${planning.contentCalendar ? (planning.contentCalendar.length > 200 ? planning.contentCalendar.slice(0, 200) + '...' : planning.contentCalendar) : '待补充'}
待补充项：${planning.pendingItems || '待补充'}
执行说明：${planning.executionNotes || '待补充'}

【用户修改指令】
${userMessage}

【输出格式要求】
请严格按以下三部分输出：

=== 思考 ===
先说明：
1. 你如何理解用户的修改意图
2. 你计划修改规划的哪些章节/部分
3. 这样调整的理由是什么
要真实具体，不要敷衍。
思考部分的最后一行必须严格按以下格式列出你实际修改了的字段（从下面选）：summary, publishRhythm, stagePlans, contentCalendar, topicQuotas, pendingItems, executionNotes
格式：[修改字段]: stagePlans  （多个用英文逗号分隔）

=== 规划正文 ===
然后输出修改后的完整规划正文，严格按照 6 部分结构。

**重要原则：只修改用户明确要求改动的部分，其他所有内容必须严格原样保留，不得删减、重写或润色用户没有提到的章节。**`;
      } else {
        // 信息收集/普通对话 → 非流式
        const reply = await this.streamGenerateText(
          `${PLANNING_SYSTEM_PROMPT}

${planBlock}

${accountBlock}

${clientBlock}
${this.buildBusinessFocusPrompt(accountInfo)}

【对话历史】
${historyBlock}

【用户最新消息】
${userMessage}

【你的任务】
当前处于信息收集阶段。请回应用户的消息，继续执行信息收集流程：
- 如果用户提供了新信息，请先复述收录并请用户确认；
- 如果还有信息缺口，请继续定向追问（单轮不超过 5 个问题）；
- 如果信息已基本充足，可以询问用户是否可以开始生成内容规划。

请用自然、专业的语气回复。不要输出最终规划正文，现在还处于信息收集阶段。`,
        );

        const chatMsg = await this.saveConversationMessage(
          id,
          'assistant',
          reply,
        );
        sendEvent('chat_message', { message: chatMsg });
        sendEvent('done', {});
        res.end();
        return;
      }

      // === 流式生成 ===
      const stream = (await this.capabilityService
        .load(OPERATION_ASSISTANT_PLUGIN_ID)
        .callStream('textGenerate', {
          user_prompt: userPrompt,
        })) as AsyncIterable<NewMediaOperationAssistantOneOutput>;

      let fullText = '';
      let currentPhase: 'thinking' | 'planning' = 'thinking';
      let thinkingText = '';
      let planningText = '';
      let planningStarted = false;

      for await (const chunk of stream) {
        const chunkText = chunk.content ?? chunk.response ?? '';
        if (!chunkText) continue;

        fullText += chunkText;

        // 检查分隔符，切换阶段
        if (!planningStarted) {
          const planningMarker = fullText.indexOf('=== 规划正文 ===');
          if (planningMarker !== -1) {
            const thinkingEnd = planningMarker;
            const newThinkingContent = fullText.slice(
              thinkingText.length,
              thinkingEnd,
            );
            if (newThinkingContent) {
              thinkingText = fullText.slice(0, thinkingEnd);
              sendEvent('thinking', { text: newThinkingContent });
            }
            // 跳到标记之后
            const afterMarker = fullText.slice(
              planningMarker + '=== 规划正文 ==='.length,
            );
            const trimmed = afterMarker.replace(/^\s*\n?/, '');
            planningText = '';
            planningStarted = true;
            currentPhase = 'planning';
            if (trimmed) {
              planningText = trimmed;
              sendEvent('planning_text', { text: trimmed });
            }
            continue;
          }
          // 还在思考阶段
          const newContent = fullText.slice(thinkingText.length);
          thinkingText = fullText;
          sendEvent('thinking', { text: newContent });
        } else {
          // 已在规划阶段，计算新增内容
          const markerLen = '=== 规划正文 ==='.length;
          const markerPos = fullText.indexOf('=== 规划正文 ===');
          if (markerPos !== -1) {
            const afterMarker = fullText.slice(markerPos + markerLen);
            const trimmed = afterMarker.replace(/^\s*\n?/, '');
            const newContent = trimmed.slice(planningText.length);
            if (newContent) {
              planningText = trimmed;
              sendEvent('planning_text', { text: newContent });
            }
          } else {
            // fallback：直接用总长度差
            const prevTotal =
              thinkingText.length + markerLen + 2 + planningText.length;
            const diff = fullText.slice(prevTotal);
            if (diff) {
              planningText += diff;
              sendEvent('planning_text', { text: diff });
            }
          }
        }
      }

      this.logger.log(
        `流式生成完成，思考 ${thinkingText.length} 字，规划 ${planningText.length} 字`,
      );

      // 清理规划文本中的分隔标记残留
      const cleanPlanningText = planningText.trim();

      // 迭代版本：从思考文本中提取「本次调整说明」并保存到 iterationNote
      if (isGenerate && planning.version > 1) {
        try {
          const adjustMatch = thinkingText.match(
            /本次调整说明[：:]?\s*\n?([\s\S]*?)(?=\n===|\n##|\n规划正文|$)/i,
          );
          if (adjustMatch && adjustMatch[1]) {
            const note = adjustMatch[1].trim().slice(0, 500);
            if (note.length > 0) {
              await this.db
                .update(planningDocuments)
                .set({ iterationNote: note, updatedAt: new Date() })
                .where(eq(planningDocuments.id, id));
            }
          }
        } catch (error) {
          this.logger.warn('提取本次调整说明失败，保留原有 iterationNote', error);
        }
      }

      // 结构化并保存
      if (isGenerate || isModify) {
        let updatedPlanning: ContentPlanningDoc | null = null;
        try {
          if (isModify) {
            const modifiedFields = this.extractModifiedFields(thinkingText);
            // 修改模式：重新读取最新 planning 作为 baseline，增量更新
            const latestPlanning = await this.detail(id);
            updatedPlanning = await this.updatePlanningFromStructuredDelta(
              id,
              cleanPlanningText,
              latestPlanning,
              modifiedFields,
            );
          } else {
            updatedPlanning = await this.updatePlanningFromText(
              id,
              cleanPlanningText,
              'completed',
            );
          }
        } catch (error) {
          this.logger.error('AI 规划结构化保存失败', error);
          // 结构化失败时继续，仅流式文本已展示
        }

        if (updatedPlanning) {
          sendEvent('planning_structured', { updatedPlanning });
        }
      }

      // 保存对话消息（仅思考过程 + 完成说明）
      const cleanThinking = thinkingText
        .replace(/^=+\s*思考\s*=+\s*/, '')
        .trim();

      const completionNote = isGenerate
        ? '\n\n✅ 内容规划已生成完成，左侧文档已更新。你可以继续让我调整任何部分。'
        : isModify
          ? '\n\n✅ 规划已修改完成，左侧对应内容已更新，请到左侧文档查看。'
          : '';

      const chatContent = cleanThinking + completionNote;
      const chatMsg = await this.saveConversationMessage(
        id,
        'assistant',
        chatContent,
      );
      sendEvent('chat_message', { message: chatMsg });

      sendEvent('done', {});
      res.end();
    } catch (error) {
      this.logger.error('流式对话生成失败', error);
      sendEvent('error', {
        error: error instanceof Error ? error.message : '未知错误',
      });
      res.end();
    }
  }
}
