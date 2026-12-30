import { path as ffmpegBinaryPath } from '@ffmpeg-installer/ffmpeg';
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
import { and, desc, eq } from 'drizzle-orm';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { accounts, scripts, viralBreakdowns, viralPhrases, viralWorks } from '@server/database/schema';
import { LocalCapabilityService } from '@server/ai/local-capability.service';
import type { ApplyMethodDto, CreateViralTextDto, UpdateViralWorkDto } from './viral.dto';
import { WritingMethodsService } from '../writing-methods/writing-methods.service';

const BREAKDOWN_PLUGIN_ID = 'viral_breakdown_1';

/** 单段音频最大 110 秒（ASR 上限 120 秒），留余量 */
const SEGMENT_SECONDS = 110;
/** 视频文件上限 300MB */
const MAX_VIDEO_BYTES = 300 * 1024 * 1024;
/** 文案送去拆解的最大长度 */
const MAX_TRANSCRIPT_CHARS = 6000;

interface BreakdownResult {
  hookType?: string;
  hookText?: string;
  hookWhy?: string;
  structure?: { role: string; content: string; ratio: string }[];
  painPoints?: string[];
  evidence?: string[];
  emotions?: string[];
  phrases?: { text: string; usage: string }[];
  whyViral?: string;
}

@Injectable()
export class ViralService {
  private readonly logger = new Logger(ViralService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(LocalCapabilityService)
    private readonly capability: LocalCapabilityService,
    @Inject(WritingMethodsService)
    private readonly writingMethods: WritingMethodsService,
  ) {}

  private uploadRoot(): string {
    const base = process.env.LOCAL_STORAGE_DIR || join(process.cwd(), 'data', 'uploads');
    const dir = join(base, 'viral');
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    return dir;
  }

  private ffmpegPath(): string {
    // eslint-disable-next-line import/no-extraneous-dependencies
    return ffmpegBinaryPath;
  }

  // ==================== 创建 ====================

  async createText(dto: CreateViralTextDto) {
    const [created] = await this.db
      .insert(viralWorks)
      .values({
        title: dto.title.trim(),
        platform: dto.platform,
        sourceType: 'text',
        accountId: dto.accountId ?? null,
        transcript: dto.content.trim(),
        metrics: (dto.metrics ?? {}) as Record<string, unknown>,
        status: 'pending',
        progress: '待拆解',
      })
      .returning({ id: viralWorks.id });

    void this.analyze(created.id);
    return { id: created.id, status: 'pending' };
  }

  async createVideo(
    file: { path: string; originalname: string; size: number } | undefined,
    dto: { title?: string; platform?: string; accountId?: string },
  ) {
    if (!file) throw new BadRequestException('没有收到视频文件');
    if (file.size > MAX_VIDEO_BYTES) {
      rmSync(file.path, { force: true });
      throw new BadRequestException('视频超过 300MB，请压缩后再上传');
    }

    const title = (dto.title ?? file.originalname.replace(/\.[^.]+$/, '')).trim().slice(0, 300);
    const platform = ['douyin', 'shipinhao', 'xiaohongshu'].includes(dto.platform ?? '')
      ? (dto.platform as string)
      : 'other';

    const [created] = await this.db
      .insert(viralWorks)
      .values({
        title,
        platform,
        sourceType: 'video',
        accountId: dto.accountId ?? null,
        filePath: file.path,
        status: 'pending',
        progress: '排队等待转写',
      })
      .returning({ id: viralWorks.id });

    void this.transcribeAndAnalyze(created.id, file.path);
    return { id: created.id, status: 'pending' };
  }

  // ==================== 转写 ====================

  private async transcribeAndAnalyze(workId: string, videoPath: string): Promise<void> {
    const workDir = join(this.uploadRoot(), `work-${createHash('sha1').update(workId).digest('hex').slice(0, 12)}`);

    try {
      await this.updateStatus(workId, 'transcribing', '抽取音频');
      if (!existsSync(workDir)) mkdirSync(workDir, { recursive: true });

      const wavPath = join(workDir, 'audio.wav');
      const extract = spawnSync(
        this.ffmpegPath(),
        ['-y', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wavPath],
        { timeout: 15 * 60 * 1000, windowsHide: true },
      );
      if (extract.status !== 0 || !existsSync(wavPath)) {
        throw new Error(
          `音频抽取失败：${(extract.stderr?.toString() ?? '').split('\n').slice(-3).join(' ').slice(0, 300)}`,
        );
      }

      await this.updateStatus(workId, 'transcribing', '切分音频');
      const segmentPattern = join(workDir, 'seg-%03d.wav');
      const split = spawnSync(
        this.ffmpegPath(),
        ['-y', '-i', wavPath, '-f', 'segment', '-segment_time', String(SEGMENT_SECONDS), '-c', 'copy', segmentPattern],
        { timeout: 10 * 60 * 1000, windowsHide: true },
      );
      if (split.status !== 0) throw new Error('音频切分失败');

      const segments = readdirSync(workDir)
        .filter((name) => /^seg-\d+\.wav$/.test(name))
        .sort();

      if (segments.length === 0) throw new Error('没有切出任何音频片段，可能是纯静音视频');

      const parts: string[] = [];
      for (let i = 0; i < segments.length; i += 1) {
        await this.updateStatus(workId, 'transcribing', `转写中 ${i + 1}/${segments.length}`);
        const buffer = readFileSync(join(workDir, segments[i]));
        if (buffer.length > 8 * 1024 * 1024) {
          this.logger.warn(`音频片段 ${segments[i]} 超过 8MB，跳过`);
          continue;
        }
        const result = await this.capability.transcribeViralPiece(buffer);
        if (result.segments.length > 0) {
          parts.push(
            result.segments
              .map((item) => `[说话人${item.speaker}] ${item.text}`)
              .join('\n'),
          );
        } else if (result.text) {
          parts.push(result.text);
        }
      }

      const transcript = parts.join('\n').trim();
      if (!transcript) {
        throw new Error('转写结果为空，可能是纯音乐或环境噪音，建议直接粘贴文案');
      }

      await this.db
        .update(viralWorks)
        .set({ transcript, updatedAt: new Date() })
        .where(eq(viralWorks.id, workId));

      await this.analyze(workId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`爆款视频拆解失败（${workId}）：${message}`);
      await this.db
        .update(viralWorks)
        .set({ status: 'failed', progress: '失败', error: message.slice(0, 2000), updatedAt: new Date() })
        .where(eq(viralWorks.id, workId));
    } finally {
      try {
        rmSync(workDir, { recursive: true, force: true });
      } catch {
        /* 清理失败忽略 */
      }
    }
  }

  // ==================== 拆解 ====================

  async analyze(workId: string): Promise<{ id: string }> {
    const rows = await this.db.select().from(viralWorks).where(eq(viralWorks.id, workId)).limit(1);
    if (rows.length === 0) throw new NotFoundException('作品不存在');
    const work = rows[0];

    const transcript = work.transcript.trim();
    if (transcript.length < 20) {
      throw new BadRequestException('文案太短，先补充文案或视频转写内容');
    }

    await this.updateStatus(workId, 'analyzing', '拆解中');

    const metrics = (work.metrics as Record<string, unknown>) ?? {};
    const metricText = Object.entries(metrics)
      .filter(([, value]) => value !== '' && value !== null && value !== undefined)
      .map(([key, value]) => `${key}=${String(value)}`)
      .join('，');

    const prompt = [
      '【作品信息】',
      `标题：${work.title || '未填写'}`,
      `平台：${work.platform || '未知'}`,
      metricText ? `数据：${metricText}` : '数据：未提供',
      '',
      '【文案】',
      transcript.slice(0, MAX_TRANSCRIPT_CHARS),
      transcript.length > MAX_TRANSCRIPT_CHARS ? '\n（文案过长，已截断）' : '',
    ]
      .filter(Boolean)
      .join('\n');

    const result = (await this.capability
      .load(BREAKDOWN_PLUGIN_ID)
      .call('textToJson', { user_prompt: prompt, temperature: 0.5 })) as BreakdownResult;

    await this.db.delete(viralBreakdowns).where(eq(viralBreakdowns.workId, workId));
    await this.db.insert(viralBreakdowns).values({
      workId,
      hookType: (result.hookType ?? '').slice(0, 50),
      hookText: result.hookText ?? '',
      hookWhy: result.hookWhy ?? '',
      structure: Array.isArray(result.structure) ? result.structure : [],
      painPoints: Array.isArray(result.painPoints) ? result.painPoints : [],
      evidence: Array.isArray(result.evidence) ? result.evidence : [],
      emotions: Array.isArray(result.emotions) ? result.emotions : [],
      phrases: Array.isArray(result.phrases) ? result.phrases : [],
      whyViral: result.whyViral ?? '',
    });

    await this.savePhrases(workId, result.hookType ?? '', result.phrases ?? []);

    await this.db
      .update(viralWorks)
      .set({ status: 'done', progress: '拆解完成', error: null, updatedAt: new Date() })
      .where(eq(viralWorks.id, workId));

    this.logger.log(`爆款拆解完成：${workId}`);
    return { id: workId };
  }

  /** 拆解出的句式去重入库 */
  private async savePhrases(
    workId: string,
    hookType: string,
    phrases: { text?: string; usage?: string }[],
  ): Promise<number> {
    let saved = 0;
    for (const phrase of phrases) {
      const text = (phrase.text ?? '').trim();
      if (text.length < 4) continue;
      const usage = (phrase.usage ?? '').trim();

      const existing = await this.db
        .select({ id: viralPhrases.id, workId: viralPhrases.workId })
        .from(viralPhrases)
        .where(eq(viralPhrases.text, text))
        .limit(1);

      if (existing.length > 0) {
        if (existing[0].workId !== workId) continue; // 历史表按全文唯一，禁止覆盖其他作品
        await this.db
          .update(viralPhrases)
          .set({ usage, hookType: hookType.slice(0, 50), updatedAt: new Date() })
          .where(eq(viralPhrases.id, existing[0].id));
        continue;
      }

      await this.db.insert(viralPhrases).values({
        workId,
        text,
        usage,
        hookType: hookType.slice(0, 50),
      });
      saved += 1;
    }
    return saved;
  }

  /** 从自己的脚本一键拆解 */
  async createFromScript(scriptId: string) {
    const rows = await this.db
      .select({
        id: scripts.id,
        title: scripts.title,
        content: scripts.content,
        accountId: scripts.accountId,
        performance: scripts.performance,
        accountName: accounts.accountName,
        platform: accounts.platform,
      })
      .from(scripts)
      .leftJoin(accounts, eq(scripts.accountId, accounts.id))
      .where(eq(scripts.id, scriptId))
      .limit(1);

    if (rows.length === 0) throw new NotFoundException('脚本不存在');
    const script = rows[0];
    if (!script.content.trim()) throw new BadRequestException('这篇脚本还没有正文，无法拆解');

    const platformMap: Record<string, string> = {
      douyin: 'douyin',
      shipinhao: 'shipinhao',
      xiaohongshu: 'xiaohongshu',
    };

    const [created] = await this.db
      .insert(viralWorks)
      .values({
        title: script.title.slice(0, 300),
        platform: platformMap[script.platform ?? ''] ?? 'other',
        sourceType: 'text',
        accountId: script.accountId,
        scriptId: script.id,
        transcript: script.content,
        metrics: (script.performance as Record<string, unknown>) ?? {},
        status: 'pending',
        progress: '待拆解',
      })
      .returning({ id: viralWorks.id });

    void this.analyze(created.id);
    return { id: created.id };
  }

  /** 把拆解结论并进方法论 */
  async applyToMethod(workId: string, dto: ApplyMethodDto) {
    const rows = await this.db
      .select()
      .from(viralBreakdowns)
      .where(eq(viralBreakdowns.workId, workId))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('这条作品还没有拆解结果');
    const breakdown = rows[0];

    // 只沉淀"经验/原理"，不把单条爆款的结构写成可套模板——
    // 硬套结构会限制表达，真正该学的是它为什么有效。
    const structureBrief = ((breakdown.structure as { role?: string; ratio?: string }[]) ?? [])
      .filter((item) => (item.role ?? '').trim())
      .slice(0, 8)
      .map((item) => `${item.role}${item.ratio ? ` ${item.ratio}` : ''}`)
      .join(' → ');

    const notes = [
      breakdown.hookWhy ? `钩子经验：${breakdown.hookWhy}` : '',
      breakdown.whyViral ? `爆款原理：${breakdown.whyViral}` : '',
      structureBrief ? `它的推进方式（仅供参考，不要照搬）：${structureBrief}` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const result = await this.writingMethods.appendFromBreakdown({
      scope: dto.scope,
      clientId: dto.clientId,
      accountId: dto.accountId,
      hookType: breakdown.hookType,
      notes,
    });

    this.logger.log(
      `拆解结论已写入方法论：work=${workId} scope=${dto.scope} 新增钩子=${result.addedHooks} 结构=${result.addedStructures}`,
    );
    return result;
  }

  /** 句式库（供写作引用与前端展示） */
  async phraseLibrary(limit = 100) {
    const rows = await this.db
      .select({
        id: viralPhrases.id,
        text: viralPhrases.text,
        usage: viralPhrases.usage,
        hookType: viralPhrases.hookType,
        workId: viralPhrases.workId,
        createdAt: viralPhrases.createdAt,
        workTitle: viralWorks.title,
      })
      .from(viralPhrases)
      .leftJoin(viralWorks, eq(viralPhrases.workId, viralWorks.id))
      .where(eq(viralPhrases.enabled, true))
      .orderBy(desc(viralPhrases.createdAt))
      .limit(limit);

    return {
      items: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** 写作时可引用的句式（限制条数，避免提示词膨胀） */
  async phrasesForPrompt(limit = 8, accountId?: string): Promise<string> {
    if (!accountId) return '';
    const rows = await this.db
      .select({ text: viralPhrases.text, usage: viralPhrases.usage })
      .from(viralPhrases)
      .innerJoin(viralWorks, eq(viralWorks.id, viralPhrases.workId))
      .where(and(eq(viralPhrases.enabled, true), eq(viralWorks.accountId, accountId)))
      .orderBy(desc(viralPhrases.createdAt))
      .limit(limit);

    if (rows.length === 0) return '';
    return [
      '## 可复用句式（只学句型，不要照抄内容）',
      ...rows.map((row) => `- ${row.text}${row.usage ? `（用法：${row.usage}）` : ''}`),
    ].join('\n');
  }

  private async updateStatus(workId: string, status: string, progress: string) {
    await this.db
      .update(viralWorks)
      .set({ status, progress, updatedAt: new Date() })
      .where(eq(viralWorks.id, workId));
  }

  // ==================== 查询 ====================

  async list() {
    const rows = await this.db
      .select({
        id: viralWorks.id,
        title: viralWorks.title,
        platform: viralWorks.platform,
        sourceType: viralWorks.sourceType,
        status: viralWorks.status,
        progress: viralWorks.progress,
        error: viralWorks.error,
        scriptId: viralWorks.scriptId,
        createdAt: viralWorks.createdAt,
        transcriptLength: viralWorks.transcript,
      })
      .from(viralWorks)
      .orderBy(desc(viralWorks.createdAt))
      .limit(200);

    const breakdowns = await this.db.select().from(viralBreakdowns);
    const byWork = new Map(breakdowns.map((item) => [item.workId, item]));

    return {
      items: rows.map((row) => {
        const breakdown = byWork.get(row.id);
        return {
          id: row.id,
          title: row.title,
          platform: row.platform,
          sourceType: row.sourceType,
          status: row.status,
          progress: row.progress,
          error: row.error,
          createdAt: row.createdAt.toISOString(),
          charCount: row.transcriptLength.length,
          hookType: breakdown?.hookType ?? '',
          hookText: breakdown?.hookText ?? '',
        };
      }),
    };
  }

  async getById(id: string) {
    const rows = await this.db.select().from(viralWorks).where(eq(viralWorks.id, id)).limit(1);
    if (rows.length === 0) throw new NotFoundException('作品不存在');
    const work = rows[0];

    const breakdownRows = await this.db
      .select()
      .from(viralBreakdowns)
      .where(eq(viralBreakdowns.workId, id))
      .limit(1);
    const breakdown = breakdownRows[0] ?? null;

    return {
      id: work.id,
      title: work.title,
      platform: work.platform,
      sourceType: work.sourceType,
      accountId: work.accountId,
      status: work.status,
      progress: work.progress,
      error: work.error,
      transcript: work.transcript,
      metrics: work.metrics as Record<string, unknown>,
      createdAt: work.createdAt.toISOString(),
      updatedAt: work.updatedAt.toISOString(),
      breakdown: breakdown
        ? {
            id: breakdown.id,
            hookType: breakdown.hookType,
            hookText: breakdown.hookText,
            hookWhy: breakdown.hookWhy,
            structure: breakdown.structure as unknown[],
            painPoints: breakdown.painPoints as string[],
            evidence: breakdown.evidence as string[],
            emotions: breakdown.emotions as string[],
            phrases: breakdown.phrases as { text: string; usage: string }[],
            whyViral: breakdown.whyViral,
          }
        : null,
    };
  }

  async update(id: string, dto: UpdateViralWorkDto) {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (dto.title !== undefined) patch.title = dto.title.trim().slice(0, 300);
    if (dto.platform !== undefined) patch.platform = dto.platform;
    if (dto.transcript !== undefined) patch.transcript = dto.transcript.trim();
    if (dto.metrics !== undefined) patch.metrics = dto.metrics;

    const updated = await this.db
      .update(viralWorks)
      .set(patch)
      .where(eq(viralWorks.id, id))
      .returning({ id: viralWorks.id });
    if (updated.length === 0) throw new NotFoundException('作品不存在');
    return { id };
  }

  async remove(id: string) {
    const rows = await this.db.select().from(viralWorks).where(eq(viralWorks.id, id)).limit(1);
    if (rows.length === 0) throw new NotFoundException('作品不存在');
    if (rows[0].filePath) {
      try {
        rmSync(rows[0].filePath, { force: true });
      } catch {
        /* 文件可能已被删除 */
      }
    }
    await this.db.delete(viralWorks).where(eq(viralWorks.id, id));
    return { id };
  }

  /** 兼容旧接口：句式库 */
  async phrases() {
    return this.phraseLibrary();
  }
}
