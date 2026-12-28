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
import { readFileSync } from 'node:fs';
import { and, asc, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';

import { LocalCapabilityService } from '@server/ai/local-capability.service';

import {
  accounts,
  clients,
  personaAccountLinks,
  personaEpisodes,
  personaQuotes,
  personaSources,
  personas,
} from '@server/database/schema';
import type {
  BindPersonaAccountsDto,
  CreatePersonaDto,
  CreatePersonaSourceDto,
  UpdateEpisodeDto,
  UpdatePersonaDto,
} from './personas.dto';

const EXTRACT_PLUGIN_ID = 'persona_episode_extractor_1';
const CARD_PLUGIN_ID = 'persona_card_builder_1';
const ANGLES_PLUGIN_ID = 'persona_topic_angles_1';

const CHUNK_SIZE = 6000;
const CARD_EPISODE_LIMIT = 60;
const CARD_QUOTE_LIMIT = 80;

interface ExtractedEpisode {
  scene: string;
  problem: string;
  action: string;
  basis: string;
  result: string;
  lesson: string;
  visibility: string;
  evidence: string;
  tags: string[];
}

interface ExtractedQuote {
  quote: string;
  context: string;
  tags: string[];
}

interface ExtractResult {
  episodes?: ExtractedEpisode[];
  quotes?: ExtractedQuote[];
}

interface CardResult {
  positioning?: string;
  summary?: string;
  values?: { point: string; evidence: string }[];
  patterns?: {
    name: string;
    situation: string;
    action: string;
    basis: string;
    evidence: string;
  }[];
  style?: {
    sentence?: string;
    words?: string[];
    catchphrases?: string[];
    taboo?: string[];
  };
}

interface AngleResult {
  angles?: { title: string; hook: string; angle: string }[];
}


@Injectable()
export class PersonasService {
  private readonly logger = new Logger(PersonasService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService)
    private readonly capabilityService: CapabilityService,
    @Inject(LocalCapabilityService)
    private readonly capability: LocalCapabilityService,
  ) {}

  // ==================== 人物 ====================

  async list(clientId?: string) {
    const rows = await this.db
      .select({
        id: personas.id,
        name: personas.name,
        role: personas.role,
        positioning: personas.positioning,
        summary: personas.summary,
        clientId: personas.clientId,
        clientName: clients.clientName,
        cardUpdatedAt: personas.cardUpdatedAt,
        updatedAt: personas.updatedAt,
        episodeCount: sql<number>`(
          select count(*)::int from persona_episodes e where e.persona_id = ${personas.id}
        )`,
        quoteCount: sql<number>`(
          select count(*)::int from persona_quotes q where q.persona_id = ${personas.id}
        )`,
        sourceCount: sql<number>`(
          select count(*)::int from persona_sources s where s.persona_id = ${personas.id}
        )`,
        accountCount: sql<number>`(
          select count(distinct aid)::int from (
            select l.account_id as aid from persona_account_links l where l.persona_id = ${personas.id}
            union
            select a.id as aid from accounts a where a.persona_id = ${personas.id}
          ) t
        )`,
      })
      .from(personas)
      .leftJoin(clients, eq(personas.clientId, clients.id))
      .where(clientId ? eq(personas.clientId, clientId) : undefined)
      .orderBy(desc(personas.updatedAt));

    return {
      items: rows.map((row) => ({
        ...row,
        cardUpdatedAt: row.cardUpdatedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  /** 人物志关联的账号（以 persona_account_links 为准，兼容旧 accounts.persona_id） */
  private async listBoundAccounts(personaId: string): Promise<{ id: string; accountName: string; clientId?: string | null; isPrimary: boolean }[]> {
    const rows = await this.db
      .select({
        id: accounts.id,
        accountName: accounts.accountName,
        clientId: accounts.clientId,
      })
      .from(personaAccountLinks)
      .innerJoin(accounts, eq(personaAccountLinks.accountId, accounts.id))
      .where(eq(personaAccountLinks.personaId, personaId));
    const legacy = await this.db
      .select({ id: accounts.id, accountName: accounts.accountName, clientId: accounts.clientId, personaId: accounts.personaId })
      .from(accounts)
      .where(eq(accounts.personaId, personaId));
    // 旧单值列只对完全没有关联行的历史账号生效；已有任意关联行的账号以关联表为准
    const legacyIdsWithoutLinks = [];
    for (const row of legacy) {
      const hasLinks = await this.db
        .select({ id: personaAccountLinks.id })
        .from(personaAccountLinks)
        .where(eq(personaAccountLinks.accountId, row.id))
        .limit(1);
      if (hasLinks.length === 0) legacyIdsWithoutLinks.push(row.id);
    }
    const primary = new Set(rows.filter((r) => r.id).map((r) => r.id));
    const linkPrimaryRows = await this.db
      .select({ accountId: personaAccountLinks.accountId, isPrimary: personaAccountLinks.isPrimary })
      .from(personaAccountLinks)
      .where(eq(personaAccountLinks.personaId, personaId));
    const primaryIds = new Set(linkPrimaryRows.filter((r) => r.isPrimary).map((r) => r.accountId));
    const merged = new Map<string, { id: string; accountName: string; clientId?: string | null; isPrimary: boolean }>();
    for (const row of rows) {
      merged.set(row.id, { id: row.id, accountName: row.accountName, clientId: row.clientId, isPrimary: primaryIds.has(row.id) });
    }
    for (const row of legacy) {
      if (!merged.has(row.id) && legacyIdsWithoutLinks.includes(row.id)) {
        merged.set(row.id, { id: row.id, accountName: row.accountName, clientId: row.clientId, isPrimary: primaryIds.has(row.id) || !Array.from(primaryIds).length });
      }
    }
    void primary;
    return Array.from(merged.values());
  }

  async create(dto: CreatePersonaDto) {
    if (dto.clientId) {
      const clientRows = await this.db.select({ id: clients.id }).from(clients).where(eq(clients.id, dto.clientId)).limit(1);
      if (clientRows.length === 0) throw new BadRequestException('所属客户不存在');
    }
    const [created] = await this.db
      .insert(personas)
      .values({
        name: dto.name.trim(),
        role: dto.role?.trim() ?? '',
        clientId: dto.clientId ?? null,
        positioning: dto.positioning?.trim() ?? '',
      })
      .returning({ id: personas.id });

    return this.getById(created.id);
  }

  async getById(id: string) {
    const rows = await this.db
      .select({
        id: personas.id,
        name: personas.name,
        role: personas.role,
        positioning: personas.positioning,
        summary: personas.summary,
        valuesJson: personas.valuesJson,
        patternsJson: personas.patternsJson,
        styleJson: personas.styleJson,
        clientId: personas.clientId,
        clientName: clients.clientName,
        cardUpdatedAt: personas.cardUpdatedAt,
        updatedAt: personas.updatedAt,
      })
      .from(personas)
      .leftJoin(clients, eq(personas.clientId, clients.id))
      .where(eq(personas.id, id))
      .limit(1);

    if (rows.length === 0) throw new NotFoundException('人物不存在');
    const row = rows[0];

    const [episodeCount, quoteCount, sourceCount, boundAccounts] = await Promise.all([
      this.db
        .select({ value: sql<number>`count(*)::int` })
        .from(personaEpisodes)
        .where(eq(personaEpisodes.personaId, id)),
      this.db
        .select({ value: sql<number>`count(*)::int` })
        .from(personaQuotes)
        .where(eq(personaQuotes.personaId, id)),
      this.db
        .select({ value: sql<number>`count(*)::int` })
        .from(personaSources)
        .where(eq(personaSources.personaId, id)),
      this.listBoundAccounts(id),
    ]);

    return {
      id: row.id,
      name: row.name,
      role: row.role,
      positioning: row.positioning,
      summary: row.summary,
      values: (row.valuesJson as unknown[]) ?? [],
      patterns: (row.patternsJson as unknown[]) ?? [],
      style: (row.styleJson as Record<string, unknown>) ?? {},
      clientId: row.clientId,
      clientName: row.clientName,
      cardUpdatedAt: row.cardUpdatedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
      episodeCount: episodeCount[0]?.value ?? 0,
      quoteCount: quoteCount[0]?.value ?? 0,
      sourceCount: sourceCount[0]?.value ?? 0,
      boundAccounts,
    };
  }

  async update(id: string, dto: UpdatePersonaDto) {
    await this.assertExists(id);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.role !== undefined) patch.role = dto.role.trim();
    if (dto.positioning !== undefined) patch.positioning = dto.positioning.trim();
    if (dto.summary !== undefined) patch.summary = dto.summary.trim();
    if (dto.clientId !== undefined) {
      const nextClient = dto.clientId || null;
      if (nextClient) {
        const clientRows = await this.db.select({ id: clients.id }).from(clients).where(eq(clients.id, nextClient)).limit(1);
        if (clientRows.length === 0) throw new BadRequestException('所属客户不存在');
      }
      // 已关联账号时不允许把人物志改到与账号不同的客户
      const bound = await this.listBoundAccounts(id);
      const conflict = bound.find((a) => a.clientId && a.clientId !== nextClient);
      if (conflict) {
        throw new BadRequestException(`人物志已关联账号「${conflict.accountName}」，与目标客户不一致，请先解除关联后再变更所属客户`);
      }
      await this.db
        .update(personaAccountLinks)
        .set({ clientId: nextClient, updatedAt: new Date() })
        .where(eq(personaAccountLinks.personaId, id));
      patch.clientId = nextClient;
    }

    await this.db.update(personas).set(patch).where(eq(personas.id, id));
    return this.getById(id);
  }

  async remove(id: string) {
    const deleted = await this.db
      .delete(personas)
      .where(eq(personas.id, id))
      .returning({ id: personas.id });
    if (deleted.length === 0) throw new NotFoundException('人物不存在');
    return { id };
  }

  // ==================== 素材与蒸馏 ====================

  async listSources(personaId: string) {
    const rows = await this.db
      .select({
        id: personaSources.id,
        title: personaSources.title,
        kind: personaSources.kind,
        mainSpeaker: personaSources.mainSpeaker,
        occurredAt: personaSources.occurredAt,
        status: personaSources.status,
        progress: personaSources.progress,
        error: personaSources.error,
        distilledAt: personaSources.distilledAt,
        createdAt: personaSources.createdAt,
        charCount: sql<number>`length(${personaSources.rawText})::int`,
      })
      .from(personaSources)
      .where(eq(personaSources.personaId, personaId))
      .orderBy(desc(personaSources.createdAt));

    return {
      items: rows.map((row) => ({
        ...row,
        occurredAt: row.occurredAt?.toISOString() ?? null,
        distilledAt: row.distilledAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async createSource(personaId: string, dto: CreatePersonaSourceDto) {
    const persona = await this.getById(personaId);
    const raw = dto.rawText.trim();
    if (raw.length < 20) throw new BadRequestException('转写文本太短，至少 20 个字');

    const [created] = await this.db
      .insert(personaSources)
      .values({
        personaId,
        title: dto.title.trim(),
        kind: dto.kind ?? 'text',
        mainSpeaker: dto.mainSpeaker?.trim() ?? '',
        occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : null,
        rawText: raw,
        status: 'pending',
        progress: '排队中',
      })
      .returning({ id: personaSources.id });

    this.logger.log(
      `人物志导入素材：persona=${persona.name}，source=${created.id}，${raw.length} 字`,
    );
    void this.distill(created.id);

    return { id: created.id, status: 'pending' };
  }


  audioOptions() { return this.capability.audioOptions(); }

  /** 上传录音/视频：先经用户确认转写服务，再转写并确认主角 */
  async createSourceFromAudio(
    personaId: string,
    file: { path: string; originalname: string; size: number } | undefined,
    dto: { title?: string; kind?: string; destination?: string; retry?: boolean },
  ) {
    if (!file) throw new BadRequestException('没有收到音频文件');
    await this.getById(personaId);

    const buffer = readFileSync(file.path);
    if (!dto.destination) throw new BadRequestException(`请先选择转写服务：${this.capability.audioOptions().join('；') || '当前没有可用服务'}`);
    const result = await this.capability.transcribe(buffer, file.originalname, dto.destination, dto.retry === true);

    const speakers = (result.speakers ?? []).map((item) => {
      const sample = result.segments.find((segment) => segment.speaker === item.speaker);
      return {
        speaker: item.speaker,
        durationMs: item.durationMs,
        count: item.count,
        preview: (sample?.text ?? '').slice(0, 60),
      };
    });

    const rawText = result.segments.length
      ? result.segments.map((item) => `[说话人${item.speaker}] ${item.text}`).join('\n')
      : result.text;

    if (rawText.trim().length < 20) {
      throw new BadRequestException('转写结果太短，可能是纯音乐或噪音，建议直接粘贴文案');
    }

    const title = (dto.title ?? file.originalname.replace(/\.[^.]+$/, '')).trim().slice(0, 200);
    const defaultSpeaker = speakers[0]?.speaker ? `说话人${speakers[0].speaker}` : '';

    const [created] = await this.db
      .insert(personaSources)
      .values({
        personaId,
        title,
        kind: dto.kind ?? 'audio',
        mainSpeaker: defaultSpeaker,
        rawText,
        speakers,
        audioPath: file.path,
        status: 'transcribed',
        progress: `已转写（${({ openai: 'OpenAI 原生', gemini: 'Gemini 原生', doubao: '豆包', deepseek: '独立转写服务' })[result.provider]}），待确认主角`,
      })
      .returning({ id: personaSources.id });

    this.logger.log(
      `人物志音频转写：persona=${personaId}，source=${created.id}，${rawText.length} 字，说话人 ${speakers.length}`,
    );

    return {
      id: created.id,
      status: 'transcribed',
      provider: result.provider,
      charCount: rawText.length,
      speakers,
      suggestedSpeaker: defaultSpeaker,
      preview: rawText.slice(0, 300),
    };
  }

  /** 确认主角后开始蒸馏 */
  async distillSource(sourceId: string, mainSpeaker?: string) {
    const rows = await this.db
      .select()
      .from(personaSources)
      .where(eq(personaSources.id, sourceId))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('素材不存在');

    if (mainSpeaker !== undefined) {
      await this.db
        .update(personaSources)
        .set({ mainSpeaker: mainSpeaker.trim().slice(0, 50), updatedAt: new Date() })
        .where(eq(personaSources.id, sourceId));
    }

    await this.db
      .update(personaSources)
      .set({ status: 'pending', progress: '排队中', error: null, updatedAt: new Date() })
      .where(eq(personaSources.id, sourceId));

    void this.distill(sourceId);
    return { id: sourceId, status: 'pending' };
  }

  async getSource(id: string) {
    const rows = await this.db
      .select()
      .from(personaSources)
      .where(eq(personaSources.id, id))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('素材不存在');
    const row = rows[0];
    return {
      id: row.id,
      personaId: row.personaId,
      title: row.title,
      status: row.status,
      progress: row.progress,
      error: row.error,
      distilledAt: row.distilledAt?.toISOString() ?? null,
      charCount: row.rawText.length,
    };
  }

  /** 后台蒸馏：切块 → 抽事件与原话 → 重建人格卡 */
  private async distill(sourceId: string): Promise<void> {
    try {
      const rows = await this.db
        .select()
        .from(personaSources)
        .where(eq(personaSources.id, sourceId))
        .limit(1);
      if (rows.length === 0) return;
      const source = rows[0];

      await this.db
        .update(personaSources)
        .set({ status: 'running', progress: '开始蒸馏', updatedAt: new Date() })
        .where(eq(personaSources.id, sourceId));

      const chunks = this.splitChunks(source.rawText, CHUNK_SIZE);
      const mainSpeaker = source.mainSpeaker.trim();

      let episodeSaved = 0;
      let quoteSaved = 0;
      const failures: string[] = [];

      for (let i = 0; i < chunks.length; i += 1) {
        await this.db
          .update(personaSources)
          .set({
            progress: `蒸馏中 ${i + 1}/${chunks.length}`,
            updatedAt: new Date(),
          })
          .where(eq(personaSources.id, sourceId));

        const prompt = [
          mainSpeaker
            ? `主人物说话人标签：${mainSpeaker}。只抽取这个标签的发言，其他人的话只作为上下文。`
            : '这段转写没有说话人标签，默认主人物是主要发言者。',
          '',
          '【转写原文】',
          chunks[i],
        ].join('\n');

        try {
          const result = (await this.capabilityService
            .load(EXTRACT_PLUGIN_ID)
            .call('textToJson', { user_prompt: prompt })) as ExtractResult;

          episodeSaved += await this.saveEpisodes(
            source.personaId,
            sourceId,
            result.episodes ?? [],
            source.occurredAt,
          );
          quoteSaved += await this.saveQuotes(
            source.personaId,
            sourceId,
            result.quotes ?? [],
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          failures.push(`第 ${i + 1} 段：${message}`);
          this.logger.warn(`人物志蒸馏失败（${sourceId} 第 ${i + 1} 段）：${message}`);
        }
      }

      await this.db
        .update(personaSources)
        .set({ progress: '归纳人格卡', updatedAt: new Date() })
        .where(eq(personaSources.id, sourceId));

      let cardError: string | null = null;
      try {
        await this.rebuildCard(source.personaId);
      } catch (error) {
        cardError = error instanceof Error ? error.message : String(error);
        this.logger.warn(`人物志人格卡重建失败：${cardError}`);
      }

      if (episodeSaved === 0 && quoteSaved === 0) {
        await this.db
          .update(personaSources)
          .set({
            status: 'failed',
            progress: '未抽取到内容',
            error: (failures.join('\n') || 'AI 未返回任何事件或原话').slice(0, 2000),
            updatedAt: new Date(),
          })
          .where(eq(personaSources.id, sourceId));
        return;
      }

      await this.db
        .update(personaSources)
        .set({
          status: 'done',
          progress: `完成：${episodeSaved} 条事件，${quoteSaved} 条原话`,
          error: [failures.join('\n'), cardError ? `人格卡：${cardError}` : '']
            .filter(Boolean)
            .join('\n')
            .slice(0, 2000) || null,
          distilledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(personaSources.id, sourceId));

      this.logger.log(
        `人物志蒸馏完成：${sourceId}，事件 ${episodeSaved}，原话 ${quoteSaved}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`人物志蒸馏异常：${message}`);
      await this.db
        .update(personaSources)
        .set({ status: 'failed', error: message.slice(0, 2000), updatedAt: new Date() })
        .where(eq(personaSources.id, sourceId));
    }
  }

  private splitChunks(raw: string, size: number): string[] {
    const lines = raw.split('\n');
    const chunks: string[] = [];
    let buffer: string[] = [];
    let length = 0;

    for (const line of lines) {
      if (length + line.length > size && buffer.length > 0) {
        chunks.push(buffer.join('\n'));
        buffer = [];
        length = 0;
      }
      buffer.push(line);
      length += line.length + 1;
    }
    if (buffer.length > 0) chunks.push(buffer.join('\n'));
    return chunks.length > 0 ? chunks : [raw];
  }

  private async saveEpisodes(
    personaId: string,
    sourceId: string,
    episodes: ExtractedEpisode[],
    occurredAt: Date | null,
  ): Promise<number> {
    let saved = 0;
    for (const item of episodes) {
      const scene = (item.scene ?? '').trim();
      const action = (item.action ?? '').trim();
      if (!scene && !action) continue;

      const exists = await this.db
        .select({ id: personaEpisodes.id })
        .from(personaEpisodes)
        .where(
          and(
            eq(personaEpisodes.personaId, personaId),
            eq(personaEpisodes.scene, scene.slice(0, 200)),
            eq(personaEpisodes.action, action),
          ),
        )
        .limit(1);
      if (exists.length > 0) continue;

      await this.db.insert(personaEpisodes).values({
        personaId,
        sourceId,
        occurredAt: occurredAt ?? null,
        scene: scene.slice(0, 200),
        problem: (item.problem ?? '').trim(),
        action,
        basis: (item.basis ?? '').trim(),
        result: (item.result ?? '').trim(),
        lesson: (item.lesson ?? '').trim(),
        visibility: ['public', 'abstract', 'internal'].includes(item.visibility)
          ? item.visibility
          : 'abstract',
        evidence: (item.evidence ?? '').trim().slice(0, 1000),
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 8) : [],
      });
      saved += 1;
    }
    return saved;
  }

  private async saveQuotes(
    personaId: string,
    sourceId: string,
    quotes: ExtractedQuote[],
  ): Promise<number> {
    let saved = 0;
    for (const item of quotes) {
      const quote = (item.quote ?? '').trim();
      if (quote.length < 6) continue;

      const exists = await this.db
        .select({ id: personaQuotes.id })
        .from(personaQuotes)
        .where(and(eq(personaQuotes.personaId, personaId), eq(personaQuotes.quote, quote)))
        .limit(1);
      if (exists.length > 0) continue;

      await this.db.insert(personaQuotes).values({
        personaId,
        sourceId,
        quote,
        context: (item.context ?? '').trim().slice(0, 500),
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 8) : [],
      });
      saved += 1;
    }
    return saved;
  }

  // ==================== 人格卡 ====================

  async rebuildCard(personaId: string) {
    const persona = await this.getById(personaId);
    const episodes = await this.db
      .select()
      .from(personaEpisodes)
      .where(eq(personaEpisodes.personaId, personaId))
      .orderBy(desc(personaEpisodes.createdAt))
      .limit(CARD_EPISODE_LIMIT);
    const quotes = await this.db
      .select()
      .from(personaQuotes)
      .where(eq(personaQuotes.personaId, personaId))
      .orderBy(desc(personaQuotes.createdAt))
      .limit(CARD_QUOTE_LIMIT);

    if (episodes.length === 0 && quotes.length === 0) {
      throw new BadRequestException('还没有素材，先导入一段转写再生成人格卡');
    }

    const episodeText = episodes
      .map(
        (item, index) =>
          `${index + 1}. 场景：${item.scene}｜问题：${item.problem}｜处理：${item.action}｜依据：${item.basis}｜结果：${item.result || '未提及'}｜提炼：${item.lesson}`,
      )
      .join('\n');
    const quoteText = quotes.map((item) => `- "${item.quote}"`).join('\n');

    const prompt = [
      `人物：${persona.name}（${persona.role || '未填写角色'}）`,
      '',
      '【事件库】',
      episodeText || '（暂无）',
      '',
      '【原话库】',
      quoteText || '（暂无）',
    ].join('\n');

    const card = (await this.capabilityService
      .load(CARD_PLUGIN_ID)
      .call('textToJson', { user_prompt: prompt })) as CardResult;

    await this.db
      .update(personas)
      .set({
        positioning: (card.positioning ?? '').trim(),
        summary: (card.summary ?? '').trim(),
        valuesJson: Array.isArray(card.values) ? card.values : [],
        patternsJson: Array.isArray(card.patterns) ? card.patterns : [],
        styleJson: card.style ?? {},
        cardUpdatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(personas.id, personaId));

    return this.getById(personaId);
  }

  // ==================== 事件 / 原话 ====================

  async listEpisodes(personaId: string, visibility?: string) {
    const conditions = [eq(personaEpisodes.personaId, personaId)];
    if (visibility && ['public', 'abstract', 'internal'].includes(visibility)) {
      conditions.push(eq(personaEpisodes.visibility, visibility));
    }

    const rows = await this.db
      .select()
      .from(personaEpisodes)
      .where(and(...conditions))
      .orderBy(desc(personaEpisodes.createdAt))
      .limit(200);

    return {
      items: rows.map((row) => ({
        id: row.id,
        sourceId: row.sourceId,
        occurredAt: row.occurredAt?.toISOString() ?? null,
        scene: row.scene,
        problem: row.problem,
        action: row.action,
        basis: row.basis,
        result: row.result,
        lesson: row.lesson,
        visibility: row.visibility,
        evidence: row.evidence,
        tags: (row.tags as string[]) ?? [],
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async updateEpisode(id: string, dto: UpdateEpisodeDto) {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (dto.visibility) patch.visibility = dto.visibility;
    if (dto.scene !== undefined) patch.scene = dto.scene.slice(0, 200);
    if (dto.action !== undefined) patch.action = dto.action;
    if (dto.basis !== undefined) patch.basis = dto.basis;
    if (dto.lesson !== undefined) patch.lesson = dto.lesson;

    const updated = await this.db
      .update(personaEpisodes)
      .set(patch)
      .where(eq(personaEpisodes.id, id))
      .returning({ id: personaEpisodes.id });
    if (updated.length === 0) throw new NotFoundException('事件不存在');
    return { id };
  }

  async removeEpisode(id: string) {
    const deleted = await this.db
      .delete(personaEpisodes)
      .where(eq(personaEpisodes.id, id))
      .returning({ id: personaEpisodes.id });
    if (deleted.length === 0) throw new NotFoundException('事件不存在');
    return { id };
  }

  async listQuotes(personaId: string) {
    const rows = await this.db
      .select()
      .from(personaQuotes)
      .where(eq(personaQuotes.personaId, personaId))
      .orderBy(desc(personaQuotes.createdAt))
      .limit(300);

    return {
      items: rows.map((row) => ({
        id: row.id,
        quote: row.quote,
        context: row.context,
        tags: (row.tags as string[]) ?? [],
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  // ==================== 事件 → 选题角度 ====================

  async generateAngles(episodeId: string) {
    const rows = await this.db
      .select()
      .from(personaEpisodes)
      .where(eq(personaEpisodes.id, episodeId))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('事件不存在');
    const episode = rows[0];

    const prompt = [
      '【事件】',
      `场景：${episode.scene}`,
      `问题：${episode.problem}`,
      `他的处理：${episode.action}`,
      `判断依据：${episode.basis}`,
      `结果：${episode.result || '未提及'}`,
      `可提炼：${episode.lesson}`,
      `原话：${episode.evidence || '无'}`,
      '',
      '可公开度：',
      episode.visibility === 'public'
        ? 'public（可直接对外讲）'
        : episode.visibility === 'internal'
          ? 'internal（仅内部，生成角度时必须抽象掉所有具体客户与金额）'
          : 'abstract（涉及具体信息，必须抽象后再讲）',
    ].join('\n');

    const result = (await this.capabilityService
      .load(ANGLES_PLUGIN_ID)
      .call('textToJson', { user_prompt: prompt })) as AngleResult;

    return {
      episodeId,
      angles: (result.angles ?? []).slice(0, 5),
    };
  }

  // ==================== 账号绑定 ====================

  async bindAccounts(personaId: string, dto: BindPersonaAccountsDto) {
    await this.assertExists(personaId);
    const personaRows = await this.db
      .select({ id: personas.id, name: personas.name, clientId: personas.clientId })
      .from(personas)
      .where(eq(personas.id, personaId))
      .limit(1);
    const persona = personaRows[0];
    if (!persona) throw new NotFoundException('人物不存在');
    const ids = [...new Set(dto.accountIds ?? [])];

    let personaClientId = persona.clientId ?? null;
    let primaryAccountId: string | null = null;

    if (ids.length > 0) {
      const accRows = await this.db
        .select({ id: accounts.id, accountName: accounts.accountName, clientId: accounts.clientId })
        .from(accounts)
        .where(inArray(accounts.id, ids));
      if (accRows.length !== ids.length) {
        throw new BadRequestException('关联的账号不存在，请刷新后重试');
      }
      if (!personaClientId) {
        const distinctClients = Array.from(new Set(accRows.map((a) => a.clientId).filter(Boolean)));
        if (distinctClients.length > 1) {
          throw new BadRequestException('该人物志尚未归属客户，且所选账号分属多个客户，请先为人物志指定所属客户或只选择同一客户的账号');
        }
        if (distinctClients.length === 1) {
          personaClientId = distinctClients[0] ?? null;
        }
      }
      if (!personaClientId) {
        throw new BadRequestException('账号尚未归属客户，请先将账号归属到客户项目后再关联人物志');
      }
      for (const acc of accRows) {
        if (acc.clientId !== personaClientId) {
          throw new BadRequestException(`账号「${acc.accountName}」所属客户与人物志不一致，不允许跨客户关联`);
        }
      }
      if (dto.primaryAccountId !== undefined && dto.primaryAccountId !== null) {
        if (!ids.includes(dto.primaryAccountId)) {
          throw new BadRequestException('主要出镜账号必须在已关联的账号中选择');
        }
        primaryAccountId = dto.primaryAccountId;
      }
      if (!personaClientId) personaClientId = ids[0] ? null : null;
      if (persona.clientId === null && personaClientId) {
        await this.db.update(personas).set({ clientId: personaClientId, updatedAt: new Date() }).where(eq(personas.id, personaId));
      }

      // 解除本人物下、但不在本次列表里的账号（仅解除本人物关联，不影响账号关联的其他人物）
      const existingLinks = await this.db
        .select({ accountId: personaAccountLinks.accountId })
        .from(personaAccountLinks)
        .where(eq(personaAccountLinks.personaId, personaId));
      const existingIds = existingLinks.map((l) => l.accountId);
      const toRemove = existingIds.filter((aid) => !ids.includes(aid));
      if (toRemove.length > 0) {
        await this.db
          .delete(personaAccountLinks)
          .where(and(eq(personaAccountLinks.personaId, personaId), inArray(personaAccountLinks.accountId, toRemove)));
      }
      // 历史旧列中属于本人物但不在本次列表的账号解绑旧列
      const legacyRemove = await this.db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.personaId, personaId), notInArray(accounts.id, ids)));
      for (const lr of legacyRemove) {
        await this.db.update(accounts).set({ personaId: null }).where(eq(accounts.id, lr.id));
      }

      // 写入新关联
      for (const aid of ids) {
        const exists = await this.db
          .select({ id: personaAccountLinks.id, isPrimary: personaAccountLinks.isPrimary })
          .from(personaAccountLinks)
          .where(and(eq(personaAccountLinks.personaId, personaId), eq(personaAccountLinks.accountId, aid)))
          .limit(1);
        if (exists.length > 0) {
          await this.db
            .update(personaAccountLinks)
            .set({ clientId: personaClientId, updatedAt: new Date() })
            .where(eq(personaAccountLinks.id, exists[0].id));
        } else {
          // 若该账号尚无主要出镜人物，则本次绑定的人物自动成为主要出镜
          const currentPrimary = await this.db
            .select({ id: personaAccountLinks.id })
            .from(personaAccountLinks)
            .where(and(eq(personaAccountLinks.accountId, aid), eq(personaAccountLinks.isPrimary, true)))
            .limit(1);
          await this.db.insert(personaAccountLinks).values({
            personaId,
            accountId: aid,
            clientId: personaClientId,
            isPrimary: currentPrimary.length === 0,
          });
        }
      }

      // 主要出镜账号切换
      if (primaryAccountId) {
        await this.db
          .update(personaAccountLinks)
          .set({ isPrimary: false, updatedAt: new Date() })
          .where(eq(personaAccountLinks.accountId, primaryAccountId));
        await this.db
          .update(personaAccountLinks)
          .set({ isPrimary: true, updatedAt: new Date() })
          .where(and(eq(personaAccountLinks.accountId, primaryAccountId), eq(personaAccountLinks.personaId, personaId)));
      }

      // 旧列镜像：每个账号的主要人物；若本人物在该账号已不再主要且账号没有其他主要人物，则清掉指向本人物的旧列
      for (const aid of ids) {
        const primaryRow = await this.db
          .select({ personaId: personaAccountLinks.personaId })
          .from(personaAccountLinks)
          .where(and(eq(personaAccountLinks.accountId, aid), eq(personaAccountLinks.isPrimary, true)))
          .limit(1);
        if (primaryRow.length > 0) {
          await this.db.update(accounts).set({ personaId: primaryRow[0].personaId }).where(eq(accounts.id, aid));
        } else {
          await this.db
            .update(accounts)
            .set({ personaId: null })
            .where(and(eq(accounts.id, aid), eq(accounts.personaId, personaId)));
        }
      }
    } else {
      // 清空本人物全部账号关联
      await this.db.delete(personaAccountLinks).where(eq(personaAccountLinks.personaId, personaId));
      await this.db.update(accounts).set({ personaId: null }).where(eq(accounts.personaId, personaId));
    }

    return this.getById(personaId);
  }

  /** 账号关联的全部人物志（主要出镜人物优先；以关联表为准，兼容旧 accounts.persona_id 单值） */
  async linkItemsForAccount(accountId: string): Promise<{ personaId: string; name: string; role: string; clientId?: string | null; clientName?: string | null; isPrimary: boolean }[]> {
    const linkRows = await this.db
      .select({
        personaId: personas.id,
        name: personas.name,
        role: personas.role,
        clientId: personas.clientId,
        clientName: clients.clientName,
        isPrimary: personaAccountLinks.isPrimary,
      })
      .from(personaAccountLinks)
      .innerJoin(personas, eq(personaAccountLinks.personaId, personas.id))
      .leftJoin(clients, eq(personas.clientId, clients.id))
      .where(eq(personaAccountLinks.accountId, accountId));
    const merged = new Map<string, { personaId: string; name: string; role: string; clientId?: string | null; clientName?: string | null; isPrimary: boolean }>();
    for (const row of linkRows) {
      merged.set(row.personaId, {
        personaId: row.personaId,
        name: row.name,
        role: row.role,
        clientId: row.clientId ?? null,
        clientName: row.clientName ?? null,
        isPrimary: row.isPrimary,
      });
    }
    // 旧单值列只作为“完全没有关联行”的历史账号兜底；存在关联表的账号以关联表为准
    const legacyRows = await this.db
      .select({ personaId: accounts.personaId })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);
    const legacyId = merged.size === 0 ? legacyRows[0]?.personaId : null;
    if (legacyId && !merged.has(legacyId)) {
      const pRows = await this.db
        .select({ id: personas.id, name: personas.name, role: personas.role, clientId: personas.clientId, clientName: clients.clientName })
        .from(personas)
        .leftJoin(clients, eq(personas.clientId, clients.id))
        .where(eq(personas.id, legacyId))
        .limit(1);
      if (pRows.length > 0) {
        merged.set(legacyId, {
          personaId: pRows[0].id,
          name: pRows[0].name,
          role: pRows[0].role,
          clientId: pRows[0].clientId ?? null,
          clientName: pRows[0].clientName ?? null,
          isPrimary: true,
        });
      }
    }
    return Array.from(merged.values()).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  }

  /** 账号对应的人物上下文（脚本生成时注入）：多个关联人物时，主要出镜人物完整上下文在前，其余为精简补充 */
  async contextForAccount(accountId: string): Promise<string | null> {
    const links = await this.linkItemsForAccount(accountId);
    if (links.length === 0) return null;
    const primary = links[0];
    const primaryText = await this.buildPersonaContext(primary.personaId);
    if (!primaryText) return null;
    const others: string[] = [];
    for (const other of links.slice(1)) {
      const brief = await this.buildPersonaBrief(other.personaId, other.name, other.role);
      if (brief) others.push(brief);
    }
    return others.length > 0
      ? `${primaryText}\n\n【同客户其他关联人物补充（非主要出镜人物，可作对比视角或配角，不要混用其口吻）】\n${others.join('\n')}`
      : primaryText;
  }

  /** 其他关联人物的精简上下文（同样只读非私密事件；不读取 internal 事件） */
  private async buildPersonaBrief(personaId: string, name: string, role: string): Promise<string> {
    const personaRows = await this.db.select().from(personas).where(eq(personas.id, personaId)).limit(1);
    if (personaRows.length === 0) return '';
    const persona = personaRows[0];
    const style = (persona.styleJson as { sentence?: string; catchphrases?: string[]; taboo?: string[] }) ?? {};
    const episodes = await this.db
      .select({ scene: personaEpisodes.scene, lesson: personaEpisodes.lesson })
      .from(personaEpisodes)
      .where(and(eq(personaEpisodes.personaId, personaId), sql`${personaEpisodes.visibility} <> 'internal'`))
      .orderBy(asc(personaEpisodes.createdAt))
      .limit(3);
    const lines = [
      `- ${name}${role ? `（${role}）` : ''}${persona.positioning ? `：${persona.positioning}` : ''}`,
      persona.summary ? `  人物概要：${persona.summary.slice(0, 120)}` : '',
      style.sentence ? `  表达风格：${style.sentence}` : '',
      episodes.length ? `  可引用事实：${episodes.map((e) => e.scene || e.lesson).filter(Boolean).slice(0, 2).join('；')}` : '',
    ].filter(Boolean);
    return lines.join('\n');
  }

  private async buildPersonaContext(personaId: string): Promise<string | null> {
    const personaRows = await this.db
      .select()
      .from(personas)
      .where(eq(personas.id, personaId))
      .limit(1);
    if (personaRows.length === 0) return null;
    const persona = personaRows[0];

    const [episodes, quotes] = await Promise.all([
      this.db
        .select()
        .from(personaEpisodes)
        .where(
          and(
            eq(personaEpisodes.personaId, personaId),
            sql`${personaEpisodes.visibility} <> 'internal'`,
          ),
        )
        .orderBy(asc(personaEpisodes.createdAt))
        .limit(8),
      this.db
        .select()
        .from(personaQuotes)
        .where(eq(personaQuotes.personaId, personaId))
        .orderBy(desc(personaQuotes.createdAt))
        .limit(12),
    ]);

    const values = (persona.valuesJson as { point: string; evidence: string }[]) ?? [];
    const patterns =
      (persona.patternsJson as {
        name: string;
        situation: string;
        action: string;
        basis: string;
        evidence: string;
      }[]) ?? [];
    const style = (persona.styleJson as {
      sentence?: string;
      words?: string[];
      catchphrases?: string[];
      taboo?: string[];
    }) ?? {};

    const lines: string[] = [
      `【人物设定】${persona.name}${persona.role ? `（${persona.role}）` : ''}`,
      persona.positioning ? `人设定位：${persona.positioning}` : '',
      persona.summary ? `人物概要：${persona.summary}` : '',
      '',
      '【他的判断标准】',
      ...values.slice(0, 8).map((item, index) => `${index + 1}. ${item.point}`),
      '',
      '【他的处事模式】',
      ...patterns.slice(0, 6).map(
        (item, index) =>
          `${index + 1}. ${item.name}：${item.situation} → ${item.action}${item.basis ? `（依据：${item.basis}）` : ''}`,
      ),
      '',
      '【原话样本（可直接化用，不要整段照抄）】',
      ...quotes.slice(0, 10).map((item) => `- "${item.quote}"`),
      '',
      '【真实案例（只能引用事实，不得编造）】',
      ...episodes.slice(0, 5).map(
        (item, index) =>
          `${index + 1}. ${item.scene}：${item.problem} → ${item.action}${item.result ? `，结果：${item.result}` : ''}`,
      ),
      '',
      '【表达风格】',
      style.sentence ? `句式：${style.sentence}` : '',
      style.words?.length ? `常用词：${style.words.join('、')}` : '',
      style.catchphrases?.length ? `口头禅：${style.catchphrases.join('、')}` : '',
      style.taboo?.length ? `不要模仿：${style.taboo.join('；')}` : '',
    ].filter((line) => line !== '');

    return lines.join('\n');
  }

  private async assertExists(id: string): Promise<void> {
    const rows = await this.db
      .select({ id: personas.id })
      .from(personas)
      .where(eq(personas.id, id))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('人物不存在');
  }
}
