import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  OnModuleInit,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  CapabilityService,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { scripts, topics, accounts, clients, contentPlans, plans, planningDocuments, accountPosts } from '@server/database/schema';
import type { Script, ScriptListResponse, ContentFormat } from '@shared/api.interface';
import { CONTENT_FORMAT_LABELS } from '@shared/api.interface';
import { PersonasService } from '../personas/personas.service';
import { WritingMethodsService } from '../writing-methods/writing-methods.service';
import { ViralService } from '../viral/viral.service';
import { buildHookTypeList, buildWritingRules, checkBanned, BANNED_PHRASES } from './writing-rules';
import { parseEditInstruction } from './edit-instruction';
import type { CreateScriptDto, UpdateScriptDto, ScriptQueryDto } from './scripts.dto';
import type { NewMediaOperationAssistantOneOutput } from '@shared/plugin-types';

const OPERATION_ASSISTANT_PLUGIN_ID = 'new_media_operation_assistant_1';
const WEB_SEARCH_PLUGIN_ID = 'new_media_web_search_assistant_1';
const HOOK_PLUGIN_ID = 'script_hook_generator_1';
/** 写正文用低温收敛，出钩子用高温发散 */
const SCRIPT_TEMPERATURE = 0.6;
const HOOK_TEMPERATURE = 0.95;

@Injectable()
export class ScriptsService implements OnModuleInit {
  private readonly logger = new Logger(ScriptsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService)
    private readonly capabilityService: CapabilityService,
    @Inject(PersonasService)
    private readonly personasService: PersonasService,
    @Inject(WritingMethodsService)
    private readonly writingMethods: WritingMethodsService,
    @Inject(ViralService)
    private readonly viralService: ViralService,
  ) {}

  /** 后台创作并发上限：避免一次批量生成把本机 CPU/网络打满 */
  private runningGenerations = 0;
  private readonly maxConcurrentGenerations = 2;
  private readonly generationQueue: Array<() => void> = [];

  private async acquireGenerationSlot(): Promise<void> {
    if (this.runningGenerations < this.maxConcurrentGenerations) {
      this.runningGenerations += 1;
      return;
    }
    await new Promise<void>((resolve) => this.generationQueue.push(resolve));
    this.runningGenerations += 1;
  }

  private releaseGenerationSlot(): void {
    this.runningGenerations = Math.max(0, this.runningGenerations - 1);
    const next = this.generationQueue.shift();
    if (next) next();
  }

  /**
   * 启动自愈：上次进程退出时仍在「创作中」的脚本不会有人再更新，
   * 标记为失败让用户能重试，而不是一直显示进行中。
   */
  async onModuleInit(): Promise<void> {
    try {
      const stale = await this.db
        .update(scripts)
        .set({
          status: 'failed',
          content: '脚本创作因服务重启中断，请在脚本记录里重试。',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(scripts.status, 'in_progress'),
            sql`${scripts.updatedAt} < now() - interval '5 minutes'`,
          ),
        )
        .returning({ id: scripts.id });

      if (stale.length > 0) {
        this.logger.warn(`启动自愈：${stale.length} 个中断的脚本创作已标记为失败`);
      }
    } catch (error) {
      this.logger.warn(`启动自愈失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }


  async findAll(query: ScriptQueryDto): Promise<ScriptListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;
    const offset = (page - 1) * pageSize;

    const conditions = [];
    if (query.topicId) conditions.push(eq(scripts.topicId, query.topicId));
    if (query.accountId) conditions.push(eq(scripts.accountId, query.accountId));
    if (query.status) conditions.push(eq(scripts.status, query.status));
    if (query.scriptType) conditions.push(eq(scripts.scriptType, query.scriptType));

    const hasClientFilter = !!query.clientId;
    const needsAccountsJoin = hasClientFilter;
    const hasConditions = conditions.length > 0 || hasClientFilter;

    const baseQuery = this.db
      .select()
      .from(scripts)
      .leftJoin(topics, eq(scripts.topicId, topics.id))
      .leftJoin(accounts, eq(scripts.accountId, accounts.id))
      .where(
        hasConditions
          ? and(
              ...conditions,
              ...(hasClientFilter ? [eq(accounts.clientId, query.clientId!)] : []),
            )
          : undefined,
      )
      .orderBy(desc(scripts.createdAt))
      .limit(pageSize)
      .offset(offset);

    const countQuery = needsAccountsJoin
      ? this.db
          .select({ count: count() })
          .from(scripts)
          .leftJoin(accounts, eq(scripts.accountId, accounts.id))
          .where(
            and(
              ...conditions,
              ...(hasClientFilter ? [eq(accounts.clientId, query.clientId!)] : []),
            ),
          )
      : this.db
          .select({ count: count() })
          .from(scripts)
          .where(conditions.length > 0 ? and(...conditions) : undefined);

    const [totalResult, rows] = await Promise.all([countQuery, baseQuery]);

    const total = totalResult[0]?.count ?? 0;

    const items: Script[] = rows.map((row) => ({
      id: row.scripts.id,
      topicId: row.scripts.topicId ?? '',
      topicTitle: row.topics?.title ?? '',
      accountId: row.scripts.accountId,
      accountName: row.accounts?.accountName ?? '',
      scriptType: row.scripts.scriptType as Script['scriptType'],
      title: row.scripts.title,
      content: row.scripts.content,
      durationSeconds: row.scripts.durationSeconds ?? undefined,
      shotCount: row.scripts.shotCount ?? undefined,
      editInstruction: (row.scripts.editInstruction as Record<string, string>) ?? {},
      hook: row.scripts.hook ?? undefined,
      performance: (row.scripts.performance as Record<string, unknown>) ?? {},
      status: row.scripts.status as Script['status'],
      aiGenerated: row.scripts.aiGenerated,
      createdAt: row.scripts.createdAt.toISOString(),
    }));

    return { items, total, page, pageSize };
  }

  async findOne(id: string): Promise<Script> {
    const rows = await this.db
      .select()
      .from(scripts)
      .leftJoin(topics, eq(scripts.topicId, topics.id))
      .leftJoin(accounts, eq(scripts.accountId, accounts.id))
      .where(eq(scripts.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('脚本不存在');
    }

    const row = rows[0];
    return {
      id: row.scripts.id,
      topicId: row.scripts.topicId ?? '',
      topicTitle: row.topics?.title ?? '',
      accountId: row.scripts.accountId,
      accountName: row.accounts?.accountName ?? '',
      scriptType: row.scripts.scriptType as Script['scriptType'],
      title: row.scripts.title,
      content: row.scripts.content,
      durationSeconds: row.scripts.durationSeconds ?? undefined,
      shotCount: row.scripts.shotCount ?? undefined,
      editInstruction: (row.scripts.editInstruction as Record<string, string>) ?? {},
      hook: row.scripts.hook ?? undefined,
      performance: (row.scripts.performance as Record<string, unknown>) ?? {},
      status: row.scripts.status as Script['status'],
      aiGenerated: row.scripts.aiGenerated,
      createdAt: row.scripts.createdAt.toISOString(),
    };
  }

  async create(dto: CreateScriptDto): Promise<Script> {
    const inserted = await this.db
      .insert(scripts)
      .values({
        topicId: dto.topicId,
        accountId: dto.accountId,
        scriptType: dto.scriptType ?? 'video_on_camera',
        title: dto.title,
        content: dto.content ?? '',
        durationSeconds: dto.durationSeconds,
        shotCount: dto.shotCount,
        status: dto.status ?? 'pending',
        aiGenerated: false,
      })
      .returning({ id: scripts.id });

    return this.findOne(inserted[0].id);
  }

  async update(id: string, dto: UpdateScriptDto): Promise<Script> {
    const patch: Partial<typeof scripts.$inferInsert> = {};
    if (dto.topicId !== undefined) patch.topicId = dto.topicId;
    if (dto.accountId !== undefined) patch.accountId = dto.accountId;
    if (dto.scriptType !== undefined) patch.scriptType = dto.scriptType;
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.content !== undefined) patch.content = dto.content;
    if (dto.durationSeconds !== undefined) patch.durationSeconds = dto.durationSeconds;
    if (dto.shotCount !== undefined) patch.shotCount = dto.shotCount;
    if (dto.status !== undefined) patch.status = dto.status;

    if (Object.keys(patch).length === 0) {
      return this.findOne(id);
    }

    const updated = await this.db
      .update(scripts)
      .set(patch)
      .where(eq(scripts.id, id))
      .returning({ id: scripts.id });

    if (updated.length === 0) {
      throw new NotFoundException('脚本不存在');
    }

    return this.findOne(updated[0].id);
  }

  async remove(id: string): Promise<void> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException('无效的脚本ID');
    }
    const deleted = await this.db
      .delete(scripts)
      .where(eq(scripts.id, id))
      .returning({ id: scripts.id });

    if (deleted.length === 0) {
      throw new NotFoundException('脚本不存在');
    }
  }

  async generateBatch(dto: { topicIds: string[]; scriptType?: string; angle?: string; durationSeconds?: number }): Promise<{ created: number; scripts: Script[] }> {
    const uniqueTopicIds = [...new Set(dto.topicIds)];
    if (uniqueTopicIds.length === 0) throw new BadRequestException('请至少选择一个选题');
    const results = await Promise.all(uniqueTopicIds.map((topicId) => this.generate({ topicId, scriptType: dto.scriptType, angle: dto.angle, durationSeconds: dto.durationSeconds })));
    return { created: results.length, scripts: results.map((result) => result.script) };
  }

  async generate(dto: { topicId: string; scriptType?: string; angle?: string; durationSeconds?: number }): Promise<{ script: Script }> {
    const topicRows = await this.db
      .select({ id: topics.id, title: topics.title, contentFormat: topics.contentFormat, accountId: topics.accountId })
      .from(topics)
      .where(eq(topics.id, dto.topicId))
      .limit(1);
    if (topicRows.length === 0) throw new NotFoundException('选题不存在');
    const topic = topicRows[0];
    const [draft] = await this.db.insert(scripts).values({
      topicId: topic.id,
      accountId: topic.accountId,
      scriptType: dto.scriptType ?? topic.contentFormat ?? 'video_on_camera',
      title: topic.title,
      content: '脚本后台创作中，请在脚本记录查看进度。',
      status: 'in_progress',
      aiGenerated: true,
    }).returning({ id: scripts.id });
    await this.db.update(topics).set({ status: 'scripted' }).where(eq(topics.id, topic.id));
    void this.runGenerationWithLimit(dto, draft.id);
    return { script: await this.findOne(draft.id) };
  }


  /** 带并发上限地执行后台创作 */
  private async runGenerationWithLimit(
    dto: { topicId: string; scriptType?: string; angle?: string; durationSeconds?: number },
    draftId: string,
  ): Promise<void> {
    await this.acquireGenerationSlot();
    try {
      await this.generateInBackground(dto, draftId);
    } finally {
      this.releaseGenerationSlot();
    }
  }

  /** 调用流式生成，返回完整正文 */
  private async streamScript(prompt: string, temperature: number): Promise<string> {
    const stream = (await this.capabilityService
      .load(OPERATION_ASSISTANT_PLUGIN_ID)
      .callStream('textGenerate', {
        user_prompt: prompt,
        temperature,
      })) as AsyncIterable<NewMediaOperationAssistantOneOutput>;

    let content = '';
    for await (const chunk of stream) {
      content += chunk.content ?? chunk.response ?? '';
    }
    return content;
  }

  /** 先出 5 个开场钩子，选第一个（没有就用 null 退回自由发挥） */
  private async pickOpeningHook(args: {
    topicTitle: string;
    coreHook: string;
    account: {
      accountName: string;
      accountPositioning: string;
      targetAudience: string;
      personaStyle: string;
    } | null;
    clientInfo: { businessProduct: string; coreSellingPoints: string; industry: string } | null;
    personaContext: string | null;
  }): Promise<string | null> {
    try {
      const prompt = [
        '请为下面这条短视频选题生成 5 个开场钩子。',
        '',
        '【选题】',
        `标题：${args.topicTitle}`,
        `核心看点：${args.coreHook || '无'}`,
        args.account
          ? `账号：${args.account.accountName}（${args.account.accountPositioning}）｜人群：${args.account.targetAudience}`
          : '',
        args.clientInfo
          ? `业务：${args.clientInfo.businessProduct}｜行业：${args.clientInfo.industry}`
          : '',
        args.personaContext ? `\n【人物设定（摘要）】\n${args.personaContext.slice(0, 800)}` : '',
        '',
        '【可用的钩子类型】',
        buildHookTypeList(),
        '',
        '【硬性要求】',
        '1. 每个钩子不超过 22 个字，必须能直接念出来；',
        '2. 第一句就要抓人，不许寒暄、不许自我介绍；',
        `3. 禁止出现这些词：${BANNED_PHRASES.slice(0, 30).join('、')}；`,
        '4. 5 个钩子的切入角度必须明显不同，不要只换词。',
      ]
        .filter(Boolean)
        .join('\n');

      const result = (await this.capabilityService
        .load(HOOK_PLUGIN_ID)
        .call('textToJson', { user_prompt: prompt, temperature: HOOK_TEMPERATURE })) as {
        hooks?: { type: string; text: string; why: string }[];
      };

      const hooks = (result.hooks ?? []).filter((item) => (item.text ?? '').trim().length > 0);
      if (hooks.length === 0) return null;
      this.logger.log(`钩子候选：${hooks.map((item) => item.text).join(' / ')}`);
      return hooks[0].text.trim();
    } catch (error) {
      this.logger.warn(
        `钩子生成失败，退回自由开头：${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  /**
   * 把复盘采集到的作品数据回填到脚本。
   * 匹配规则：同账号 + 标题完全一致，或一方包含另一方（长度≥8 字）。
   */
  async syncPerformance(accountId?: string): Promise<{
    scanned: number;
    matched: number;
    updated: number;
  }> {
    const scriptConditions = [sql`${scripts.performance} = '{}'::jsonb`];
    if (accountId) scriptConditions.push(eq(scripts.accountId, accountId));

    const pending = await this.db
      .select({
        id: scripts.id,
        accountId: scripts.accountId,
        title: scripts.title,
      })
      .from(scripts)
      .where(and(...scriptConditions))
      .limit(500);

    if (pending.length === 0) {
      return { scanned: 0, matched: 0, updated: 0 };
    }

    const accountIds = [...new Set(pending.map((item) => item.accountId))];
    const posts = await this.db
      .select()
      .from(accountPosts)
      .where(inArray(accountPosts.accountId, accountIds))
      .limit(2000);

    const normalize = (value: string) =>
      value.replace(/[\s#，。！？、,.!?"'“”‘’]/g, '').toLowerCase();

    let matched = 0;
    let updated = 0;

    for (const script of pending) {
      const scriptTitle = normalize(script.title);
      if (scriptTitle.length < 4) continue;

      const hit = posts.find((post) => {
        if (post.accountId !== script.accountId) return false;
        const postTitle = normalize(post.title ?? '');
        if (postTitle.length < 4) return false;
        if (postTitle === scriptTitle) return true;
        const shorter = postTitle.length <= scriptTitle.length ? postTitle : scriptTitle;
        const longer = postTitle.length <= scriptTitle.length ? scriptTitle : postTitle;
        return shorter.length >= 8 && longer.includes(shorter);
      });

      if (!hit) continue;
      matched += 1;

      const score = Math.round(
        hit.plays * 0.5 + hit.likes * 5 + hit.comments * 10 + hit.shares * 15 + hit.collects * 8,
      );
      const performance = {
        plays: hit.plays,
        likes: hit.likes,
        comments: hit.comments,
        shares: hit.shares,
        collects: hit.collects,
        score,
        postId: hit.id,
        platform: hit.platform,
        publishedAt: hit.publishedAt ? hit.publishedAt.toISOString() : null,
        syncedAt: new Date().toISOString(),
      };

      await this.db
        .update(scripts)
        .set({ performance, performanceUpdatedAt: new Date(), updatedAt: new Date() })
        .where(eq(scripts.id, script.id));

      if (!hit.scriptId) {
        await this.db
          .update(accountPosts)
          .set({ scriptId: script.id, linkStatus: 'linked', updatedAt: new Date() })
          .where(eq(accountPosts.id, hit.id));
      }
      updated += 1;
    }

    this.logger.log(
      `脚本数据回流：扫描 ${pending.length}，匹配 ${matched}，更新 ${updated}`,
    );
    return { scanned: pending.length, matched, updated };
  }

  /** 表现最好的脚本（供复盘看板与 few-shot 样本） */
  async insights(accountId?: string) {
    const conditions = [sql`${scripts.performance} <> '{}'::jsonb`];
    if (accountId) conditions.push(eq(scripts.accountId, accountId));

    const rows = await this.db
      .select({
        id: scripts.id,
        title: scripts.title,
        hook: scripts.hook,
        accountId: scripts.accountId,
        performance: scripts.performance,
        performanceUpdatedAt: scripts.performanceUpdatedAt,
        accountName: accounts.accountName,
      })
      .from(scripts)
      .leftJoin(accounts, eq(scripts.accountId, accounts.id))
      .where(and(...conditions))
      .orderBy(
        desc(sql`coalesce((${scripts.performance}->>'score')::numeric, 0)`),
        desc(scripts.performanceUpdatedAt),
      )
      .limit(20);

    const items = rows.map((row) => {
      const performance = (row.performance as Record<string, unknown>) ?? {};
      return {
        id: row.id,
        title: row.title,
        hook: row.hook,
        accountId: row.accountId,
        accountName: row.accountName,
        plays: Number(performance.plays ?? 0),
        likes: Number(performance.likes ?? 0),
        comments: Number(performance.comments ?? 0),
        shares: Number(performance.shares ?? 0),
        score: Number(performance.score ?? 0),
        syncedAt: row.performanceUpdatedAt?.toISOString() ?? null,
      };
    });

    const total = items.length;
    const avgScore = total > 0 ? Math.round(items.reduce((sum, item) => sum + item.score, 0) / total) : 0;

    return { total, avgScore, items };
  }

  /** 取同账号表现最好的几篇，作为写作样本（只学结构，不许抄） */
  private async topSamples(accountId: string, limit = 2): Promise<string> {
    const rows = await this.db
      .select({ title: scripts.title, hook: scripts.hook, content: scripts.content, performance: scripts.performance })
      .from(scripts)
      .where(and(eq(scripts.accountId, accountId), sql`${scripts.performance} <> '{}'::jsonb`))
      .orderBy(desc(sql`coalesce((${scripts.performance}->>'score')::numeric, 0)`))
      .limit(limit);

    if (rows.length === 0) return '';

    const blocks = rows.map((row) => {
      const body = row.content.replace(/【[^】]+】/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260);
      return `- 标题：${row.title}\n  钩子：${row.hook ?? '无'}\n  开头：${body}`;
    });

    return [
      '## 同账号历史表现最好的脚本（只学语感和表达方式；不要套用它的结构，不要复用它的案例和句子）',
      ...blocks,
    ].join('\n');
  }

  private async generateInBackground(dto: { topicId: string; scriptType?: string; angle?: string; durationSeconds?: number }, draftId: string): Promise<void> {
    try {
    // 1. 查询选题 + 账号信息
    const topicRows = await this.db
      .select({
        id: topics.id,
        title: topics.title,
        contentFormat: topics.contentFormat,
        coreHook: topics.coreHook,
        contentPlanId: topics.contentPlanId,
        accountId: topics.accountId,
      })
      .from(topics)
      .where(eq(topics.id, dto.topicId))
      .limit(1);

    if (topicRows.length === 0) {
      throw new NotFoundException('选题不存在');
    }

    const topic = topicRows[0];
    const planningRows = topic.contentPlanId
      ? await this.db
          .select({
            planTitle: plans.title,
            planSummary: plans.summary,
            planningTitle: planningDocuments.title,
            planningSummary: planningDocuments.summary,
            publishRhythm: planningDocuments.publishRhythm,
            stagePlans: planningDocuments.stagePlans,
            contentCalendar: planningDocuments.contentCalendar,
            topicQuotas: planningDocuments.topicQuotas,
            executionNotes: planningDocuments.executionNotes,
          })
          .from(contentPlans)
          .leftJoin(plans, eq(contentPlans.planId, plans.id))
          .leftJoin(planningDocuments, and(eq(planningDocuments.planId, contentPlans.planId), eq(planningDocuments.isCurrent, true)))
          .where(eq(contentPlans.id, topic.contentPlanId))
          .limit(1)
      : [];
    const planning = planningRows[0] ?? null;
    const scriptType = (dto.scriptType ??
      topic.contentFormat ??
      'video_on_camera') as ContentFormat;

    const accountRows = await this.db
      .select({
        accountName: accounts.accountName,
        platform: accounts.platform,
        accountPositioning: accounts.accountPositioning,
        contentCategory: accounts.contentCategory,
        targetAudience: accounts.targetAudience,
        personaStyle: accounts.personaStyle,
        recentPromotionGoals: accounts.recentPromotionGoals,
        clientThoughts: accounts.clientThoughts,
        complianceTaboos: accounts.complianceTaboos,
        clientId: accounts.clientId,
      })
      .from(accounts)
      .where(eq(accounts.id, topic.accountId))
      .limit(1);

    const account = accountRows[0];

    let clientInfo: {
      businessProduct: string;
      coreSellingPoints: string;
      industry: string;
    } | null = null;
    if (account?.clientId) {
      const clientRows = await this.db
        .select({
          businessProduct: clients.businessProduct,
          coreSellingPoints: clients.coreSellingPoints,
          industry: clients.industry,
        })
        .from(clients)
        .where(eq(clients.id, account.clientId))
        .limit(1);
      if (clientRows.length > 0) {
        clientInfo = clientRows[0];
      }
    }

    // 2. 取账号绑定的人物志（没有就返回 null，不影响原流程）
    let personaContext: string | null = null;
    try {
      personaContext = await this.personasService.contextForAccount(topic.accountId);
    } catch (error) {
      this.logger.warn(
        `读取人物志失败，按通用模式生成：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // 方法论：按「账号 > 客户 > 系统」解析，取最具体的一层
    let methodContext = '';
    try {
      methodContext = await this.writingMethods.resolveText(topic.accountId);
    } catch (error) {
      this.logger.warn(
        `读取方法论失败，按默认规则生成：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // 3. 取爆款拆解沉淀的句式（只学句型）
    let phrasesContext = '';
    try {
      phrasesContext = await this.viralService.phrasesForPrompt(8);
      if (phrasesContext) {
        this.logger.log(`已注入句式：${phrasesContext.split('\n').filter((line) => line.startsWith('- ')).length} 条`);
      }
    } catch (error) {
      this.logger.warn(
        `读取句式库失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // 4. 取同账号表现最好的脚本做样本（没有就是空字符串）
    let samplesContext = '';
    try {
      samplesContext = await this.topSamples(topic.accountId, 2);
      if (samplesContext) {
        this.logger.log(`已注入优质样本：${samplesContext.split('\n').filter((l) => l.startsWith('- 标题')).length} 篇`);
      }
    } catch (error) {
      this.logger.warn(
        `读取优质样本失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // 4. 先出钩子（高温发散），再按钩子写正文（低温收敛）
    const hook = await this.pickOpeningHook({
      topicTitle: topic.title,
      coreHook: topic.coreHook ?? '',
      account,
      clientInfo,
      personaContext,
    });

    const userPrompt = this.buildScriptPrompt(
      topic.title,
      topic.coreHook ?? '',
      scriptType,
      account,
      clientInfo,
      dto.angle,
      dto.durationSeconds,
      planning,
      personaContext,
      hook,
      methodContext,
      samplesContext,
      phrasesContext,
    );

    const webSearch = (await this.capabilityService
      .load(WEB_SEARCH_PLUGIN_ID)
      .call('searchSummary', { query: `${topic.title} ${clientInfo?.industry ?? ''} 行业热点 用户痛点` })) as string;
    const enrichedPrompt = `${userPrompt}\n\n【联网参考（需核验）】\n${webSearch}`;

    this.logger.log(
      `开始调用 AI 脚本生成插件，topicId=${dto.topicId}，类型=${scriptType}，钩子=${hook ?? '自动'}`,
    );

    let content = await this.streamScript(enrichedPrompt, SCRIPT_TEMPERATURE);
    if (!content.trim()) {
      throw new BadRequestException('AI 生成脚本内容为空，请重试');
    }

    // 命中套话就整篇重写一次（只改词不算重写）
    const banned = checkBanned(content);
    if (banned.length > 0) {
      this.logger.log(
        `脚本命中套话 ${banned.length} 处（${banned.slice(0, 6).join('、')}），重写一次`,
      );
      const retryPrompt = `${enrichedPrompt}\n\n【重写要求】\n上一版出现了这些套话：${banned.join('、')}。请整篇重写：一个都不许再出现，开头、句式、结尾都要换，不要只替换几个词。`;
      const retried = await this.streamScript(retryPrompt, SCRIPT_TEMPERATURE - 0.05);
      if (retried.trim()) {
        content = retried;
        const stillBanned = checkBanned(content);
        this.logger.log(
          stillBanned.length > 0
            ? `重写后仍命中 ${stillBanned.length} 处：${stillBanned.slice(0, 6).join('、')}`
            : '重写后已无套话',
        );
      }
    }

    this.logger.log(`AI 脚本生成完成，长度: ${content.length} 字符`);

    // 4. 估算时长和镜头数（按内容长度粗估）
    const charCount = content.length;
    // 平均每秒 3-4 字口播
    const durationSeconds = Math.max(30, Math.round(charCount / 3.5));
    // 每约 100 字一个镜头
    const shotCount = Math.max(3, Math.round(charCount / 100));

    const editInstruction = parseEditInstruction(content);

    await this.db
      .update(scripts)
      .set({
        content,
        durationSeconds,
        shotCount,
        editInstruction: editInstruction as unknown as Record<string, unknown>,
        hook: hook ? hook.slice(0, 255) : null,
        status: 'pending',
      })
      .where(eq(scripts.id, draftId));
    this.logger.log(`脚本后台创作完成，scriptId=${draftId}`);
    } catch (error) {
      this.logger.error(`脚本后台创作失败，scriptId=${draftId}`, error);
      await this.db.update(scripts).set({
        status: 'failed',
        content: `脚本创作失败：${error instanceof Error ? error.message : '请稍后重试'}`,
      }).where(eq(scripts.id, draftId));
    }
  }

  async aiEdit(id: string, instruction: string): Promise<{ script: Script }> {
    const script = await this.findOne(id);
    const request = instruction.trim();
    if (!request) throw new BadRequestException('请输入希望 AI 调整的内容');
    const prompt = `你是脚本编辑专家。请在不改变选题核心事实、账号定位和合规边界的前提下，按用户要求修改脚本。\n\n原脚本：\n${script.content}\n\n用户修改要求：\n${request}\n\n要求：保留标题、内容结构、标签、剪映指令、思考角度和完整口播逐字稿；如果修改影响逐字稿或画面重点，必须同步更新【剪映指令】。只输出修改后的完整脚本，不要解释修改过程。`;
    const stream = (await this.capabilityService.load(OPERATION_ASSISTANT_PLUGIN_ID).callStream('textGenerate', { user_prompt: prompt })) as AsyncIterable<NewMediaOperationAssistantOneOutput>;
    let content = '';
    for await (const chunk of stream) content += chunk.content ?? chunk.response ?? '';
    if (!content.trim()) throw new BadRequestException('AI 修改结果为空，请重试');
    const updated = await this.db.update(scripts).set({ content, status: 'pending' }).where(eq(scripts.id, id)).returning({ id: scripts.id });
    if (updated.length === 0) throw new NotFoundException('脚本不存在');
    return { script: await this.findOne(id) };
  }

  private buildScriptPrompt(
    topicTitle: string,
    coreHook: string,
    scriptType: ContentFormat,
    account?: {
      accountName: string;
      platform: string;
      accountPositioning: string;
      contentCategory: string;
      targetAudience: string;
      personaStyle: string;
      recentPromotionGoals: string;
      clientThoughts: string;
      complianceTaboos: string;
    },
    clientInfo?: {
      businessProduct: string;
      coreSellingPoints: string;
      industry: string;
    } | null,
    angle?: string,
    durationSeconds?: number,
    planning?: {
      planTitle: string | null;
      planSummary: string | null;
      planningTitle: string | null;
      planningSummary: string | null;
      publishRhythm: unknown;
      stagePlans: unknown;
      contentCalendar: string | null;
      topicQuotas: unknown;
      executionNotes: string | null;
    } | null,
    personaContext?: string | null,
    hook?: string | null,
    methodContext?: string | null,
    samplesContext?: string | null,
    phrasesContext?: string | null,
  ): string {
    const typeLabel =
      CONTENT_FORMAT_LABELS[scriptType] ?? '短视频';
    const accountInfo = account
      ? `
账号名称：${account.accountName}
平台：${account.platform}
账号定位：${account.accountPositioning}
内容垂类：${account.contentCategory}
目标人群：${account.targetAudience}
人设风格：${account.personaStyle}
近期推广目标：${account.recentPromotionGoals}
客户想法与偏好：${account.clientThoughts}
合规禁忌：${account.complianceTaboos}`
      : '';
    const clientSection = clientInfo
      ? `
业务/产品：${clientInfo.businessProduct}
核心卖点：${clientInfo.coreSellingPoints}
所属行业：${clientInfo.industry}`
      : '';

    const planningInfo = planning
      ? `

## 所属方案与完整内容规划（必须全部参考）
方案：${planning.planTitle ?? ''}
方案摘要：${planning.planSummary ?? ''}
规划：${planning.planningTitle ?? ''}
规划摘要：${planning.planningSummary ?? ''}
发布节奏：${JSON.stringify(planning.publishRhythm ?? {})}
全部阶段：${JSON.stringify(planning.stagePlans ?? [])}
内容日历：${planning.contentCalendar ?? ''}
选题配额：${JSON.stringify(planning.topicQuotas ?? [])}
执行说明：${planning.executionNotes ?? ''}`
      : '';

    // 正文形态按内容形式区分：大字报=画面文字，其余=口播逐字稿
    const isBigText = scriptType === 'big_text_poster';
    const isCarousel = scriptType === 'image_carousel';
    const bodyInstruction = isBigText
      ? '大字报画面文字：按屏分段，每行是一屏的大字文案，短句、有冲击力，不要口播稿、不要旁白。'
      : isCarousel
        ? '图集正文：按图片顺序分行写出每张图上的文字。'
        : '口播逐字稿：从开头到结尾可以直接照读的完整文字，分段书写；不要提纲、不要分镜、不要画面描述。';
    const bodyRule = isBigText
      ? '正文必须是画面上呈现的大字文案，短句直给，一屏传达一个意思。'
      : isCarousel
        ? '正文按图序写清每张图的文字。'
        : `正文必须是完整口播逐字稿${durationSeconds ? `，约 ${durationSeconds} 秒口播量` : ''}，能直接照读。`;

    return `请为以下选题生成一份${typeLabel}类型的短视频脚本。${planningInfo}

## 选题信息
- 标题：${topicTitle}
- 核心看点/内容方向：${coreHook || '无'}
- 用户指定选题角度：${angle || '请结合选题和完整规划判断最佳角度'}
- 用户指定内容时长：${durationSeconds ? `${durationSeconds}秒` : '根据平台和选题合理安排'}${accountInfo}${clientSection}
${personaContext ? `\n## 人物设定（这是账号出镜人，必须按他的判断标准和口吻写）\n${personaContext}\n` : ''}
${hook ? `\n## 开场钩子（第一句必须用它，可微调语序，不得改变意思）\n"${hook}"\n` : ''}
\n${buildWritingRules()}\n

## 输出格式（只输出这四部分，不要分镜表、不要时间码、不要表格）
请严格按以下四段输出，用【】标记：

【标题】
一句话标题，不超过 30 字，直接、有信息量，不要书名号。

【正文】
${bodyInstruction}

【标签】
5-8 个话题标签，全部以 # 开头，用空格分隔，例如：#AI出海 #跨境物流 #外贸获客

【剪映指令】
按下面 5 个固定小标题逐行写，每行一句到三句，可以直接粘贴给「剪映助手 / 豆包工作剪映插件」：
素材处理：删掉哪些（语气词、停顿、重复、读错），保留哪些镜头
字幕：字号、位置、描边或底色
重点强调：哪几句放大、加花字或加音效
声音：背景音乐风格与音量、是否降噪
节奏画幅：整体语速氛围、横屏还是竖屏
不要分镜表、不要时间码、不要序号列表。

## 创作要求
1. ${bodyRule}
2. 语言口语化，符合短视频表达习惯，避免书面腔和长句；
3. 贴合账号人设风格、目标人群和客户业务；
4. 正文要让观众听完/看完能拿到具体信息，不要空话套话；
5. 不得违背方案、内容规划、账号档案、客户资料和合规禁忌；联网参考只能作为补充，无法核验的事实要标注待核实；
6. 【剪映指令】必须与正文内容一致，只描述剪辑做法，不得新增正文里没有的观点或数据。
7. 如果提供了【人物设定】：观点必须符合这个人的判断标准，语言要贴近他的表达习惯；原话样本可以化用，但不得整段照抄，不得编造他没有说过的话或没有经历过的案例。
8. 如果提供了【开场钩子】：正文第一句必须直接使用它，不许在它前面加任何铺垫。

请直接输出这四部分内容，不要任何额外说明、不要 Markdown 代码块。`;
  }
}
