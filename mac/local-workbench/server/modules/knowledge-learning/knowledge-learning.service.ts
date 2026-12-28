import {
  BadRequestException,
  ConflictException,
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
import { sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { join, normalize, relative } from 'node:path';
import {
  KNOWLEDGE_ORIGIN_LABELS,
  KNOWLEDGE_SCOPE_LABELS,
  KNOWLEDGE_STATUS_LABELS,
  type KnowledgeCategory,
  type KnowledgeConflict,
  type KnowledgeDoc,
  type KnowledgeDocDetail,
  type KnowledgeDocListResponse,
  type KnowledgeItem,
  type KnowledgeOriginType,
  type KnowledgeScope,
  type KnowledgeSearchHit,
  type KnowledgeSearchResponse,
  type KnowledgeSourceType,
  type KnowledgeStatus,
  type KnowledgeTextBlock,
  type KnowledgeUploadResponse,
} from '@shared/api.interface';
import { LocalCapabilityService } from '@server/ai/local-capability.service';
import { LocalFileService } from '@server/files/local-file.service';
import { AccountFileParserService } from '@server/modules/accounts/file-parser.service';
import type {
  CreateTextKnowledgeDto,
  KnowledgeListQueryDto,
  RelearnKnowledgeDto,
  SearchKnowledgeQueryDto,
  UpdateKnowledgeDto,
  UploadKnowledgeDto,
} from './knowledge-learning.dto';
import {
  ORIGIN_LABELS,
  SCOPE_LABELS,
  chunkPlainText,
  decodeMultipartFileName,
  formatTimeMs,
  inspectWav,
  isStaleDate,
  isoString,
  parseJsonArray,
  scoreKnowledgeItem,
  sourceTypeFromFileName,
  splitByLength,
  toDateOnly,
  normalizeText,
  tokenize,
} from './knowledge-learning.helpers';

const DISTILL_PLUGIN_ID = 'knowledge_learning_distiller_1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RAW_TEXT_CHARS = 300000;
const MAX_DOC_CHARS_FOR_LEARN = 26000;
const MAX_KB_CHARS = 1024 * 1024;
const QUIET_LEARN = ['1', 'true', 'yes', 'on'].includes(String(process.env.KNOWLEDGE_LEARN_QUIET ?? '').toLowerCase());

interface DocRow {
  id: string;
  title: string;
  source_type: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  file_path: string | null;
  file_hash: string | null;
  char_count: number;
  raw_text: string;
  text_blocks: unknown;
  scope: string;
  scope_confirmed: boolean;
  client_id: string | null;
  account_id: string | null;
  persona_id: string | null;
  source_origin: string;
  publisher: string;
  source_date: unknown;
  status: string;
  progress: string;
  error: string;
  parse_note: string;
  summary: string;
  categories: unknown;
  conflicts: unknown;
  duration_seconds: number;
  attempts: number;
  learned_at: unknown;
  created_at: unknown;
  updated_at: unknown;
  client_name?: string | null;
  account_name?: string | null;
}

interface ItemRow {
  id: string;
  doc_id: string;
  category: string;
  title: string;
  content: string;
  applicable_scene: string;
  source_locator: string;
  origin_type: string;
  source_date: unknown;
  tags: unknown;
  created_at: unknown;
}

interface DistillOutput {
  summary: string;
  categories: { name: string; description: string }[];
  items: { category: string; title: string; content: string; applicableScene: string; sourceLocator: string; tags: string[] }[];
  conflicts: { topic: string; detail: string; suggestion: string }[];
}

interface UploadedFileInput {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  size: number;
}

function toRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === 'object' && Array.isArray((result as { rows?: unknown[] }).rows)) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value === undefined || value === null ? '' : String(value).trim();
}

function asScope(value: unknown): KnowledgeScope {
  return value === 'client' || value === 'account' || value === 'persona' ? value : 'global';
}

function asOrigin(value: unknown): KnowledgeOriginType {
  return value === 'platform_rule' || value === 'course_view' || value === 'personal_experience'
    ? value
    : 'unknown';
}

function asStatus(value: unknown): KnowledgeStatus {
  return value === 'pending' || value === 'processing' || value === 'completed' || value === 'failed' || value === 'disabled'
    ? value
    : 'pending';
}

function mapItem(row: ItemRow): KnowledgeItem {
  return {
    id: row.id,
    docId: row.doc_id,
    category: row.category ?? '',
    title: row.title ?? '',
    content: row.content ?? '',
    applicableScene: row.applicable_scene ?? '',
    sourceLocator: row.source_locator ?? '',
    originType: asOrigin(row.origin_type),
    sourceDate: toDateOnly(row.source_date),
    tags: parseJsonArray<string>(row.tags).filter((tag) => typeof tag === 'string'),
    createdAt: isoString(row.created_at) ?? '',
  };
}

function mapDoc(row: DocRow): KnowledgeDoc {
  return {
    id: row.id,
    title: row.title,
    sourceType: (row.source_type || 'txt') as KnowledgeSourceType,
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size ?? 0),
    fileHash: row.file_hash ?? null,
    charCount: Number(row.char_count ?? 0),
    clientName: row.client_name ?? undefined,
    accountName: row.account_name ?? undefined,
    scope: asScope(row.scope),
    scopeConfirmed: row.scope_confirmed !== false,
    clientId: row.client_id ?? null,
    accountId: row.account_id ?? null,
    personaId: row.persona_id ?? null,
    sourceOrigin: asOrigin(row.source_origin),
    publisher: row.publisher ?? '',
    sourceDate: toDateOnly(row.source_date),
    status: asStatus(row.status),
    progress: row.progress ?? '',
    error: row.error ?? '',
    parseNote: row.parse_note ?? '',
    summary: row.summary ?? '',
    categories: parseJsonArray<KnowledgeCategory>(row.categories),
    conflicts: parseJsonArray<KnowledgeConflict>(row.conflicts),
    durationSeconds: Number(row.duration_seconds ?? 0),
    attempts: Number(row.attempts ?? 0),
    learnedAt: isoString(row.learned_at),
    createdAt: isoString(row.created_at) ?? '',
    updatedAt: isoString(row.updated_at) ?? '',
  };
}

@Injectable()
export class KnowledgeLearningService {
  private readonly logger = new Logger(KnowledgeLearningService.name);
  private readonly storageRoot = normalize(
    process.env.LOCAL_STORAGE_DIR || join(process.cwd(), 'data', 'uploads'),
  );
  private readonly learningJobs = new Set<string>();
  private readonly audioDestinations = new Map<string, string>();
  private readonly confirmedRetries = new Set<string>();

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService)
    private readonly capabilityService: CapabilityService,
    @Inject(LocalCapabilityService)
    private readonly capability: LocalCapabilityService,
    @Inject(LocalFileService)
    private readonly localFiles: LocalFileService,
    @Inject(AccountFileParserService)
    private readonly parser: AccountFileParserService,
  ) {}

  audioOptions() { return this.capability.audioOptions(); }

  /* ==================== 列表 / 详情 ==================== */

  async list(query: KnowledgeListQueryDto): Promise<KnowledgeDocListResponse> {
    const conditions: ReturnType<typeof sql>[] = [sql`d.deleted_at IS NULL`];
    const status = str(query.status);
    if (status) conditions.push(sql`d.status = ${status}`);
    const sourceType = str(query.sourceType);
    if (sourceType) conditions.push(sql`d.source_type = ${sourceType}`);
    const scope = str(query.scope);
    if (scope) conditions.push(sql`d.scope = ${scope}`);
    const category = str(query.category);
    if (category) {
      conditions.push(sql`EXISTS (SELECT 1 FROM knowledge_items i WHERE i.doc_id = d.id AND i.category = ${category})`);
    }
    const keyword = str(query.keyword);
    if (keyword) {
      const like = `%${keyword}%`;
      conditions.push(sql`(d.title ILIKE ${like} OR d.file_name ILIKE ${like} OR d.summary ILIKE ${like}
        OR d.raw_text ILIKE ${like}
        OR EXISTS (SELECT 1 FROM knowledge_items i WHERE i.doc_id = d.id AND (i.title ILIKE ${like} OR i.content ILIKE ${like} OR i.category ILIKE ${like} OR i.applicable_scene ILIKE ${like})))`);
    }
    if (query.clientId) conditions.push(sql`d.client_id = ${query.clientId}::uuid`);
    if (query.accountId) conditions.push(sql`d.account_id = ${query.accountId}::uuid`);
    const where = sql.join(conditions, sql` AND `);
    const rows = toRows<DocRow>(await this.db.execute(sql`
      SELECT d.*, c.client_name, a.account_name
      FROM knowledge_docs d
      LEFT JOIN clients c ON c.id = d.client_id
      LEFT JOIN accounts a ON a.id = d.account_id
      WHERE ${where}
      ORDER BY d.created_at DESC
      LIMIT 200
    `));
    const countRows = toRows<{ status: string; n: number }>(await this.db.execute(sql`
      SELECT status, count(*)::int AS n FROM knowledge_docs WHERE deleted_at IS NULL GROUP BY status
    `));
    const counts: Record<string, number> = { all: 0 };
    for (const row of countRows) {
      counts[row.status] = Number(row.n);
      counts.all += Number(row.n);
    }
    return { items: rows.map(mapDoc), total: rows.length, counts };
  }

  async getDetail(id: string): Promise<KnowledgeDocDetail> {
    const rows = toRows<DocRow>(await this.db.execute(sql`
      SELECT d.*, c.client_name, a.account_name
      FROM knowledge_docs d
      LEFT JOIN clients c ON c.id = d.client_id
      LEFT JOIN accounts a ON a.id = d.account_id
      WHERE d.id = ${id}::uuid AND d.deleted_at IS NULL
      LIMIT 1
    `));
    if (rows.length === 0) throw new NotFoundException('知识资料不存在或已删除');
    const itemRows = toRows<ItemRow>(await this.db.execute(sql`
      SELECT * FROM knowledge_items WHERE doc_id = ${id}::uuid ORDER BY created_at ASC, title ASC
    `));
    const doc = mapDoc(rows[0]);
    return {
      ...doc,
      rawText: rows[0].raw_text ?? '',
      textBlocks: parseJsonArray<KnowledgeTextBlock>(rows[0].text_blocks),
      items: itemRows.map(mapItem),
    };
  }

  /* ==================== 上传 / 粘贴文本 ==================== */

  async uploadFile(file: UploadedFileInput, dto: UploadKnowledgeDto): Promise<KnowledgeUploadResponse> {
    if (!file.buffer || file.buffer.length === 0) throw new BadRequestException('上传的文件为空');
    const isAudio = /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(file.originalName);
    if (file.buffer.length > (isAudio ? 500*1024*1024 : MAX_KB_CHARS)) throw new BadRequestException(isAudio ? '单个录音不能超过 500MB' : '单个资料文件不能超过 1MB');
    const fileName = (decodeMultipartFileName(file.originalName) || '未命名文件').slice(0, 200);
    const sourceType = sourceTypeFromFileName(fileName);
    if (!sourceType) {
      throw new BadRequestException(
        '不支持的文件类型。支持：PDF、Word（doc/docx）、Excel（xls/xlsx）、CSV、Markdown、TXT、常见音频（mp3/wav/m4a/aac/ogg/flac）；视频学习暂未开放。',
      );
    }
    if (sourceType === 'video') {
      throw new BadRequestException('视频学习能力暂未开放（已预留），请先上传音视频中的音频，或整理成文字资料后再学习。');
    }
    if (sourceType === 'audio' && !dto.destination) throw new BadRequestException(`请先选择转写服务，录音不会自动发送。可用服务：${this.capability.audioOptions().join('；') || '无'}`);
    const fileHash = createHash('sha256').update(file.buffer).digest('hex');
    const existing = toRows<DocRow>(await this.db.execute(sql`
      SELECT * FROM knowledge_docs WHERE file_hash = ${fileHash} AND deleted_at IS NULL LIMIT 1
    `));
    if (existing.length > 0 && !dto.force) {
      this.logger.log(`知识学习：同一文件已存在，跳过重复保存与学习（${fileName}）`);
      return { doc: mapDoc(existing[0]), duplicate: true };
    }
    // 已存在同内容文件但用户要求强制新建时，新记录不再写入 file_hash，避免触发「同内容仅一条」的唯一索引
    const storedHash = existing.length > 0 ? null : fileHash;
    const stored = await this.localFiles.upload(file.buffer, {
      fileName,
      contentType: file.mimeType || 'application/octet-stream',
    });
    const scopeInfo = await this.resolveScopeInput(dto);
    const title = (dto.title?.trim() || fileName.replace(/\.[^.]+$/, '')).slice(0, 300);
    const sourceDate = this.normalizeDate(dto.sourceDate);
    const rows = toRows<DocRow>(await this.db.execute(sql`
      INSERT INTO knowledge_docs (
        title, source_type, file_name, mime_type, file_size, file_path, file_hash,
        scope, scope_confirmed, client_id, account_id, persona_id,
        source_origin, publisher, source_date, status, progress, duration_seconds
      ) VALUES (
        ${title}, ${sourceType}, ${fileName}, ${file.mimeType || ''}, ${file.buffer.length}, ${stored.filePath}, ${storedHash},
        ${scopeInfo.scope}, ${scopeInfo.scopeConfirmed}, ${scopeInfo.clientId}, ${scopeInfo.accountId}, ${scopeInfo.personaId},
        ${asOrigin(dto.sourceOrigin)}, ${(dto.publisher ?? '').trim().slice(0, 200)}, ${sourceDate}, 'pending', '排队中', 0
      )
      RETURNING *
    `));
    const doc = mapDoc(rows[0]);
    if (sourceType === 'audio' && dto.destination) this.audioDestinations.set(doc.id, dto.destination);
    this.logger.log(`知识学习：已接收 ${sourceType} 资料「${title}」（${file.buffer.length} 字节），开始自动学习`);
    this.scheduleLearning(doc.id);
    return { doc };
  }

  async createText(dto: CreateTextKnowledgeDto): Promise<KnowledgeUploadResponse> {
    const text = (dto.text ?? '').replace(/\r\n/g, '\n').trim();
    if (text.length < 10) throw new BadRequestException('粘贴的文本内容太短（至少 10 个字）');
    if (text.length > MAX_RAW_TEXT_CHARS) throw new BadRequestException('粘贴的文本过长，请分段保存为 txt 或 Markdown 文件上传');
    const scopeInfo = await this.resolveScopeInput(dto);
    const title = (dto.title?.trim() || `粘贴文本 ${new Date().toLocaleString('zh-CN', { hour12: false })}`).slice(0, 300);
    const blocks = chunkPlainText(text, { maxChars: 1500, markdownHeadings: false });
    const rows = toRows<DocRow>(await this.db.execute(sql`
      INSERT INTO knowledge_docs (
        title, source_type, file_name, mime_type, file_size, file_hash, char_count, raw_text, text_blocks,
        scope, scope_confirmed, client_id, account_id, persona_id,
        source_origin, publisher, source_date, status, progress, duration_seconds
      ) VALUES (
        ${title}, 'text', '', 'text/plain', ${Buffer.byteLength(text, 'utf8')}, NULL, ${text.length}, ${text}, ${JSON.stringify(blocks)}::jsonb,
        ${scopeInfo.scope}, ${scopeInfo.scopeConfirmed}, ${scopeInfo.clientId}, ${scopeInfo.accountId}, ${scopeInfo.personaId},
        ${asOrigin(dto.sourceOrigin)}, ${(dto.publisher ?? '').trim().slice(0, 200)}, ${this.normalizeDate(dto.sourceDate)}, 'pending', '排队中', 0
      )
      RETURNING *
    `));
    const doc = mapDoc(rows[0]);
    this.scheduleLearning(doc.id);
    return { doc };
  }

  /* ==================== 生命周期：重试 / 停用 / 删除 / 转全局 ==================== */

  async relearn(id: string, _dto?: RelearnKnowledgeDto): Promise<{ doc: KnowledgeDoc }> {
    const rows = toRows<DocRow>(await this.db.execute(sql`
      SELECT * FROM knowledge_docs WHERE id = ${id}::uuid AND deleted_at IS NULL LIMIT 1
    `));
    if (rows.length === 0) throw new NotFoundException('知识资料不存在或已删除');
    const current = rows[0];
    const isAudio = current.source_type === 'audio';
    const audioResume = isAudio && !current.raw_text?.trim();
    if (this.learningJobs.has(id) || (current.status === 'processing' && !isAudio)) throw new ConflictException('该资料正在学习中，请等待当前任务完成');
    // 重启后可能已写完逐字稿，但上次提炼是否计费未知。只恢复提炼，不重发音频。
    if (isAudio && !audioResume && current.status === 'processing' && _dto?.retry !== true) {
      throw new BadRequestException('上次提炼计费状态未知，请核对后确认重新学习逐字稿');
    }
    if (audioResume && current.status !== 'disabled') {
      const destination = _dto?.destination;
      if (!destination || !this.capability.audioOptions().includes(destination)) throw new BadRequestException('请重新确认原转写服务后恢复');
      this.audioDestinations.set(id, destination);
      if (_dto?.retry === true) this.confirmedRetries.add(id); else this.confirmedRetries.delete(id);
    }
    if (current.status === 'disabled') throw new BadRequestException('该资料已停用，请先恢复启用后再重新学习');
    if (!current.raw_text?.trim() && !current.file_path) {
      throw new BadRequestException('该资料没有可用的原文或原文件，无法重新学习，请删除后重新上传');
    }
    const updated = toRows<DocRow>(await this.db.execute(sql`
      UPDATE knowledge_docs
      SET status = 'pending', progress = '排队中', error = '', attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP
      WHERE id = ${id}::uuid
      RETURNING *
    `));
    this.scheduleLearning(id);
    return { doc: mapDoc(updated[0]) };
  }

  async disable(id: string): Promise<{ doc: KnowledgeDoc }> {
    const rows = toRows<DocRow>(await this.db.execute(sql`
      SELECT * FROM knowledge_docs WHERE id = ${id}::uuid AND deleted_at IS NULL LIMIT 1
    `));
    if (rows.length === 0) throw new NotFoundException('知识资料不存在或已删除');
    if (rows[0].status === 'processing') throw new ConflictException('该资料正在学习中，请等待完成或失败后再停用');
    const updated = toRows<DocRow>(await this.db.execute(sql`
      UPDATE knowledge_docs
      SET status = 'disabled', progress = '已停用（不参与选题/脚本检索）', updated_at = CURRENT_TIMESTAMP
      WHERE id = ${id}::uuid
      RETURNING *
    `));
    return { doc: mapDoc(updated[0]) };
  }

  async enable(id: string): Promise<{ doc: KnowledgeDoc }> {
    const rows = toRows<DocRow>(await this.db.execute(sql`
      SELECT * FROM knowledge_docs WHERE id = ${id}::uuid AND deleted_at IS NULL LIMIT 1
    `));
    if (rows.length === 0) throw new NotFoundException('知识资料不存在或已删除');
    if (rows[0].status !== 'disabled') throw new BadRequestException('只有已停用的资料可以恢复启用');
    const learnedAt = rows[0].learned_at ? '已完成（已恢复启用）' : '排队中';
    const nextStatus = rows[0].learned_at ? 'completed' : 'pending';
    const updated = toRows<DocRow>(await this.db.execute(sql`
      UPDATE knowledge_docs
      SET status = ${nextStatus}, progress = ${learnedAt}, updated_at = CURRENT_TIMESTAMP
      WHERE id = ${id}::uuid
      RETURNING *
    `));
    if (nextStatus === 'pending') this.scheduleLearning(id);
    return { doc: mapDoc(updated[0]) };
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    const rows = toRows<DocRow>(await this.db.execute(sql`
      SELECT id, status, file_path FROM knowledge_docs WHERE id = ${id}::uuid AND deleted_at IS NULL LIMIT 1
    `));
    if (rows.length === 0) throw new NotFoundException('知识资料不存在或已删除');
    // 软删除：保留历史记录，仅标记删除时间；学习条目随资料一起不可见（查询统一过滤 deleted_at）
    await this.db.execute(sql`
      UPDATE knowledge_docs SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ${id}::uuid
    `);
    // 清理本地原文件（仅限知识学习保存的文件，清理失败不影响删除结果）
    if (rows[0].file_path && rows[0].status !== 'processing') {
      const absolute = normalize(join(this.storageRoot, rows[0].file_path));
      const rel = relative(this.storageRoot, absolute);
      if (!rel.startsWith('..')) {
        await unlink(absolute).catch(() => undefined);
      }
    }
    return { deleted: true };
  }

  async update(id: string, dto: UpdateKnowledgeDto): Promise<{ doc: KnowledgeDoc }> {
    const rows = toRows<DocRow>(await this.db.execute(sql`
      SELECT * FROM knowledge_docs WHERE id = ${id}::uuid AND deleted_at IS NULL LIMIT 1
    `));
    if (rows.length === 0) throw new NotFoundException('知识资料不存在或已删除');
    const current = mapDoc(rows[0]);
    const nextTitle = typeof dto.title === 'string' && dto.title.trim() ? dto.title.trim().slice(0, 300) : current.title;
    const nextOrigin = dto.sourceOrigin ? asOrigin(dto.sourceOrigin) : current.sourceOrigin;
    const nextPublisher = typeof dto.publisher === 'string' ? dto.publisher.trim().slice(0, 200) : current.publisher;
    const nextDate = dto.sourceDate !== undefined ? this.normalizeDate(dto.sourceDate) : current.sourceDate;
    // 作用域变更走统一校验；scopeConfirmed 只能经由「确认转全局」接口或调回全局时设置
    let scope = dto.scope ? asScope(dto.scope) : current.scope;
    let clientId = dto.clientId !== undefined ? (dto.clientId || null) : current.clientId;
    let accountId = dto.accountId !== undefined ? (dto.accountId || null) : current.accountId;
    let personaId = dto.personaId !== undefined ? (dto.personaId || null) : current.personaId;
    let scopeConfirmed = current.scopeConfirmed;
    if (current.scope !== 'global' && dto.scope === 'global') {
      // 专属资料不允许经普通编辑直接变为全局通用，必须走「确认转为全局」明确操作
      throw new BadRequestException('专属资料转为全局通用，请使用「确认转为全局」操作');
    }
    if (dto.scope !== undefined || dto.clientId !== undefined || dto.accountId !== undefined || dto.personaId !== undefined) {
      const resolved = await this.resolveScopeInput({
        scope,
        clientId: clientId ?? undefined,
        accountId: accountId ?? undefined,
        personaId: personaId ?? undefined,
      }, id);
      scope = resolved.scope;
      clientId = resolved.clientId;
      accountId = resolved.accountId;
      personaId = resolved.personaId;
      scopeConfirmed = resolved.scopeConfirmed;
    }
    const updated = toRows<DocRow>(await this.db.execute(sql`
      UPDATE knowledge_docs SET
        title = ${nextTitle},
        scope = ${scope},
        scope_confirmed = ${scopeConfirmed},
        client_id = ${clientId},
        account_id = ${accountId},
        persona_id = ${personaId},
        source_origin = ${nextOrigin},
        publisher = ${nextPublisher},
        source_date = ${nextDate},
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ${id}::uuid
      RETURNING *
    `));
    if (nextOrigin !== current.sourceOrigin || nextDate !== current.sourceDate) {
      // 来源性质 / 日期变化时同步到已沉淀条目，保证检索结果里的来源信息一致
      await this.db.execute(sql`
        UPDATE knowledge_items SET origin_type = ${nextOrigin}, source_date = ${nextDate} WHERE doc_id = ${id}::uuid
      `);
    }
    return { doc: mapDoc(updated[0]) };
  }

  /** 专属资料经人工确认后转为全局通用，允许被所有客户/账号的创作依据检索 */
  async confirmToGlobal(id: string): Promise<{ doc: KnowledgeDoc }> {
    const rows = toRows<DocRow>(await this.db.execute(sql`
      SELECT * FROM knowledge_docs WHERE id = ${id}::uuid AND deleted_at IS NULL LIMIT 1
    `));
    if (rows.length === 0) throw new NotFoundException('知识资料不存在或已删除');
    if (rows[0].scope === 'global') throw new BadRequestException('该资料已经是全局通用');
    if (rows[0].status === 'processing') throw new ConflictException('该资料正在学习中，请等待完成后再操作');
    const updated = toRows<DocRow>(await this.db.execute(sql`
      UPDATE knowledge_docs
      SET scope = 'global', scope_confirmed = true, client_id = NULL, account_id = NULL, persona_id = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ${id}::uuid
      RETURNING *
    `));
    this.logger.log(`知识学习：资料 ${id} 经人工确认转为全局通用`);
    return { doc: mapDoc(updated[0]) };
  }

  /* ==================== 检索（全局调用） ==================== */

  async search(query: SearchKnowledgeQueryDto, priorityText = ''): Promise<KnowledgeSearchResponse> {
    const q = (query.q ?? '').trim();
    const tokens = tokenize(q);
    const includePersona = String(query.includePersona ?? 'true') !== 'false' && String(query.includePersona ?? 'true') !== '0';
    const accountIds = query.accountId ? [query.accountId] : [];
    const clientIds = new Set<string>();
    if (query.clientId && !query.accountId) clientIds.add(query.clientId);
    if (query.accountId) {
      const clientRows = toRows<{ client_id: string | null }>(await this.db.execute(sql`
        SELECT client_id FROM accounts WHERE id = ${query.accountId}::uuid LIMIT 1
      `));
      if (clientRows[0]?.client_id) clientIds.add(clientRows[0].client_id);
    }
    const allowed = await this.resolveAllowedScope({ accountIds, clientIds, includePersona });
    const docs = toRows<DocRow>(await this.db.execute(sql`
      SELECT * FROM knowledge_docs
      WHERE deleted_at IS NULL AND status = 'completed'
      ORDER BY created_at DESC
      LIMIT 500
    `));
    const allowedDocs = docs.filter((doc) => this.isDocAllowed(mapDoc(doc), allowed));
    if (allowedDocs.length === 0) return { items: [], total: 0, query: q };
    const docMap = new Map(allowedDocs.map((doc) => [doc.id, mapDoc(doc)]));
    const itemRows = toRows<ItemRow>(await this.db.execute(sql`
      SELECT i.* FROM knowledge_items i
      JOIN knowledge_docs d ON d.id = i.doc_id
      WHERE d.deleted_at IS NULL AND d.status = 'completed'
      ORDER BY i.created_at ASC
      LIMIT 3000
    `));
    const scored: KnowledgeSearchHit[] = [];
    for (const row of itemRows) {
      const doc = docMap.get(row.doc_id);
      if (!doc) continue;
      const item = mapItem(row);
      const score = tokens.length === 0 ? 1 : scoreKnowledgeItem(tokens, {
        title: item.title,
        content: item.content,
        category: item.category,
        applicableScene: item.applicableScene,
        tags: item.tags,
        docTitle: doc.title,
        docSummary: doc.summary,
      });
      if (score <= 0) continue;
      scored.push({
        item,
        doc: {
          id: doc.id,
          title: doc.title,
          sourceType: doc.sourceType,
          scope: doc.scope,
          clientId: doc.clientId,
          accountId: doc.accountId,
          personaId: doc.personaId,
          sourceOrigin: doc.sourceOrigin,
          sourceDate: doc.sourceDate,
          publisher: doc.publisher,
        },
        score: Math.round(score * 100) / 100,
      });
    }
    // 只在通过归属过滤的候选内优先排本轮点名的方法/资料，保留原始分数和注入阈值。
    const instruction = normalizeText(priorityText);
    const named = new Set<string>();
    if (instruction) {
      for (const hit of scored) {
        const titles = [hit.item.title, hit.doc.title].map(normalizeText);
        if (titles.some(title => title.length >= 2 && instruction.includes(title))) named.add(hit.item.id);
      }
    }
    scored.sort((a, b) => Number(named.has(b.item.id)) - Number(named.has(a.item.id))
      || b.score - a.score || a.item.title.localeCompare(b.item.title));
    const limit = Math.max(1, Math.min(30, Number(query.limit) || 10));
    return { items: scored.slice(0, limit), total: scored.length, query: q };
  }

  /**
   * 为选题 / 脚本等创作任务按相关性检索知识学习方法，返回可注入提示词的文本。
   * - 不做全量无差别注入：只取与当前主题相关的前 top 条；
   * - 仅 completed 且未停用、未删除；scope 过滤按 global + 当前客户/账号（persona 必须经人工确认且为当前账号关联人物）；
   * - 每条带来源定位、来源性质、资料日期、是否过时提示，冲突提示一并带出。
   */
  async promptContextFor(input: {
    queryText: string;
    priorityText?: string;
    accountId?: string | null;
    clientId?: string | null;
    top?: number;
  }): Promise<string> {
    try {
      const queryText = (input.queryText ?? '').trim();
      if (!queryText) return '';
      const top = Math.max(1, Math.min(6, input.top ?? 4));
      const tokens = tokenize(queryText, 80);
      if (tokens.length === 0) return '';
      const result = await this.search({
        q: queryText,
        accountId: input.accountId ?? undefined,
        clientId: input.clientId ?? undefined,
        limit: 20,
        includePersona: 'true',
      }, input.priorityText);
      if (result.items.length === 0) return '';
      // 阈值：至少命中 2 个不同词元或得分 ≥ 6，避免只命中单个泛词就注入
      const picked = result.items.filter((hit) => hit.score >= 6).slice(0, top);
      if (picked.length === 0) return '';
      const lines: string[] = [];
      const conflicts: string[] = [];
      for (const hit of picked) {
        const item = hit.item;
        const doc = hit.doc;
        const origin = ORIGIN_LABELS[item.originType] ?? ORIGIN_LABELS.unknown;
        const date = item.sourceDate || doc.sourceDate;
        const stale = isStaleDate(date);
        const locator = item.sourceLocator || '原文';
        lines.push(
          `- 【${origin}｜${SCOPE_LABELS[doc.scope] ?? doc.scope}｜${date || '日期未注明'}${stale ? '｜可能过时，请核验' : ''}】${item.title}：${item.content}${item.applicableScene ? `（适用：${item.applicableScene}）` : ''}——来源《${doc.title}》${locator}`,
        );
        const detail = await this.getDetail(doc.id);
        for (const conflict of detail.conflicts) {
          conflicts.push(`- ${conflict.topic}：${conflict.detail}${conflict.suggestion ? `（建议：${conflict.suggestion}）` : ''}`);
        }
      }
      if (lines.length === 0) return '';
      const parts = [
        '## 知识学习沉淀（按与当前任务的相关性检索；含来源性质/日期/出处，冲突时以合规红线与账号事实为准，过时或未确认的信息需标注待核验）',
        ...lines,
      ];
      if (conflicts.length > 0) {
        parts.push('### 资料冲突 / 过时提示（引用时注意取舍并说明来源日期）', ...Array.from(new Set(conflicts)).slice(0, 5));
      }
      return parts.join('\n');
    } catch (error) {
      this.logger.warn(`检索知识学习沉淀失败（继续生成）：${error instanceof Error ? error.message : String(error)}`);
      return '';
    }
  }

  /* ==================== 学习流程 ==================== */

  private scheduleLearning(docId: string): void {
    if (QUIET_LEARN) {
      // 隔离测试模式：不自动调用真实大模型/转写，由测试显式调用 processLearning
      return;
    }
    if (this.learningJobs.has(docId)) return;
    this.learningJobs.add(docId);
    void this.processLearning(docId)
      .catch((error) => {
        this.logger.error(`知识学习后台失败（doc=${docId}）：${error instanceof Error ? error.message : String(error)}`);
      })
      .finally(() => {
        this.learningJobs.delete(docId);
      });
  }

  /** 等待进行中的学习任务结束（测试/诊断用） */
  async waitForIdle(timeoutMs = 5000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (this.learningJobs.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return this.learningJobs.size === 0;
  }

  /**
   * 执行学习任务（幂等：由 pending / failed / 重试触发；processing 状态不重复启动）。
   * 流程：读取原文/原文件 → 音频转写 → 解析能力检查（扫描件提示）→ LLM 结构化提炼 → 写回分类/方法/冲突。
   */
  async processLearning(docId: string): Promise<void> {
    if (!UUID_RE.test(docId)) throw new BadRequestException('资料 ID 无效');
    const claimed = toRows<DocRow>(await this.db.execute(sql`
      UPDATE knowledge_docs
      SET status = 'processing', progress = '准备学习', error = '', updated_at = CURRENT_TIMESTAMP
      WHERE id = ${docId}::uuid AND deleted_at IS NULL AND status IN ('pending', 'failed')
      RETURNING *
    `));
    if (claimed.length === 0) return;
    const doc = mapDoc(claimed[0]);
    const rawRow = toRows<{ raw_text: string; file_path: string | null }>(await this.db.execute(sql`
      SELECT raw_text, file_path FROM knowledge_docs WHERE id = ${docId}::uuid LIMIT 1
    `));
    const storedRawText = rawRow[0]?.raw_text ?? '';
    const filePath = rawRow[0]?.file_path ?? null;
    const parseNotes: string[] = [];
    let rawText = storedRawText;
    let textBlocks = parseJsonArray<KnowledgeTextBlock>(claimed[0].text_blocks);
    let durationSeconds = doc.durationSeconds;
    try {
      // 1) 音频：原文件逐字转写（不写人物志表，只写知识学习自己的记录）
      if (doc.sourceType === 'audio') {
        if (!rawText.trim()) {
          if (!filePath) throw new Error('未找到原始音频文件，无法转写');
          const absolute = normalize(join(this.storageRoot, filePath));
          const rel = relative(this.storageRoot, absolute);
          if (rel.startsWith('..')) throw new Error('音频文件路径非法');
          const buffer = await readFile(absolute);
          await this.setProgress(docId, '正在转写音频…');
          const destination = this.audioDestinations.get(doc.id);
          this.audioDestinations.delete(doc.id);
          const transcribed = await this.transcribeAudioForKnowledge(buffer, doc.fileName, parseNotes, destination, this.confirmedRetries.delete(doc.id));
          rawText = transcribed.text;
          durationSeconds = transcribed.durationSeconds || durationSeconds;
          textBlocks = transcribed.blocks;
          if (parseNotes.length > 0) {
            await this.db.execute(sql`
              UPDATE knowledge_docs SET parse_note = ${parseNotes.join('；')} WHERE id = ${docId}::uuid
            `);
          }
        } else if (textBlocks.length === 0) {
          textBlocks = chunkPlainText(rawText, { maxChars: 1200 });
        }
      }
      // 2) 文档：若尚未解析（如上一轮失败），重新解析并做扫描件能力检查
      if (doc.sourceType !== 'audio' && !rawText.trim()) {
        if (doc.sourceType === 'text') throw new Error('粘贴文本为空，无法学习');
        if (!filePath) throw new Error('未找到原始文件，无法解析');
        const absolute = normalize(join(this.storageRoot, filePath));
        const rel = relative(this.storageRoot, absolute);
        if (rel.startsWith('..')) throw new Error('文件路径非法');
        const buffer = await readFile(absolute);
        await this.setProgress(docId, '正在解析文件内容…');
        const parsed = await this.parseDocumentForKnowledge(doc, buffer, parseNotes);
        rawText = parsed.text;
        textBlocks = parsed.blocks;
      }
      if (!rawText.trim()) {
        throw new Error(
          doc.sourceType === 'pdf'
            ? '未能从 PDF 中提取到文字：这可能是扫描件或纯图片 PDF，当前本地环境不支持 OCR 文字识别，请提供可复制文字的版本或先把内容转为文字再上传。'
            : '未能从资料中提取到文字（可能是空文件、纯图片或加密文件），当前不支持 OCR。',
        );
      }
      if (doc.sourceType !== 'audio' && textBlocks.length === 0) {
        textBlocks = doc.sourceType === 'markdown' || doc.sourceType === 'txt' || doc.sourceType === 'text'
          ? chunkPlainText(rawText, { maxChars: 1200, markdownHeadings: doc.sourceType === 'markdown' })
          : chunkPlainText(rawText, { maxChars: 1200 });
      }
      const charCount = rawText.length;
      await this.db.execute(sql`
        UPDATE knowledge_docs SET raw_text = ${rawText}, text_blocks = ${JSON.stringify(textBlocks)}::jsonb,
          char_count = ${charCount}, duration_seconds = ${durationSeconds}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${docId}::uuid
      `);
      // 3) 扫描件提示推断：PDF 有页但文字很少，标记可能为扫描件（已完成但需人工留意）
      if (doc.sourceType === 'pdf' && parseNotes.length === 0) {
        const pages = textBlocks.length;
        const charsPerPage = pages > 0 ? charCount / pages : charCount;
        if (charCount < 200 || charsPerPage < 30) {
          parseNotes.push('PDF 提取到的文字很少，可能是扫描件或图片型 PDF（当前不支持 OCR），学习结果可能不完整');
        }
      }
      // 4) 结构化提炼
      await this.setProgress(docId, '正在提炼可应用方法与分类…');
      const distilled = await this.distill(doc, rawText, textBlocks, parseNotes);
      await this.writeLearningResult(docId, doc, distilled, parseNotes, charCount);
      this.logger.log(`知识学习完成：${doc.title}，条目 ${distilled.items.length} 条，分类 ${distilled.categories.length} 个`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`知识学习失败：${doc.title}：${message.slice(0, 300)}`);
      const pngNote = parseNotes.length > 0 ? parseNotes.join('；') : null;
      await this.db.execute(sql`
        UPDATE knowledge_docs
        SET status = 'failed', progress = '学习失败', error = ${message.slice(0, 1000)},
            parse_note = COALESCE(${pngNote}, parse_note), updated_at = CURRENT_TIMESTAMP
        WHERE id = ${docId}::uuid AND deleted_at IS NULL
      `);
    }
  }

  private async setProgress(docId: string, text: string): Promise<void> {
    await this.db.execute(sql`
      UPDATE knowledge_docs SET progress = ${text.slice(0, 200)}, updated_at = CURRENT_TIMESTAMP WHERE id = ${docId}::uuid
    `);
  }

  /** 音频转写：使用统一原生优先、显式服务路由，并保留完整逐字稿与进度。 */
  private async transcribeAudioForKnowledge(
    buffer: Buffer,
    fileName: string,
    notes: string[],
    destination?: string,
    retry = false,
  ): Promise<{ text: string; durationSeconds: number; blocks: KnowledgeTextBlock[] }> {
    const options=this.capability.audioOptions();
    if(!options.length) throw new Error('未配置可用转写服务；录音已保留，未发送');
    if(!destination) throw new Error(`请先选择转写服务（不会自动发送录音）：${options.join('；')}`);
    const result = await this.capability.transcribe(buffer,fileName,destination,retry);
    const label = {openai:'OpenAI 原生',gemini:'Gemini 原生',deepseek:'DeepSeek 转写通道',doubao:'豆包录音文件识别通道'}[result.provider];
    notes.push(`音频逐字转写由 ${label} 完成；原始录音与完整逐字稿均保留`);
    const text=(result.text??'').trim();
    if(!text) throw new Error('音频转写结果为空；原录音与分段进度已保留');
    const blocks:KnowledgeTextBlock[]=[];
    const durationSeconds = Math.ceil(result.durationSeconds || (result.segments.at(-1)?.endMs ?? 0)/1000);
    if (result.segments.length) {
      let start=0, end=0, group='';
      const flush=()=>{ if(group) blocks.push({locator:formatTimeMs(start),text:`[${formatTimeMs(start)}-${formatTimeMs(end)}] ${group}`}); group=''; };
      for(const s of result.segments) {
        const line=`[说话人${s.speaker}] ${s.text}`;
        if (group.length + line.length > 1000) flush();
        if(!group) start=s.startMs;
        end=s.endMs; group += (group?'\n':'')+line;
      }
      flush();
    } else {
      const pieces=splitByLength(text,1000);
      pieces.forEach((piece,index)=>blocks.push({locator:`约${formatTimeMs(durationSeconds*1000*index/pieces.length)}`,text:piece}));
    }
    return {text,durationSeconds,blocks};
  }

  /** 解析文档并做能力检查（PDF 分页保留页码、扫描件提示） */
  private async parseDocumentForKnowledge(
    doc: KnowledgeDoc,
    buffer: Buffer,
    notes: string[],
  ): Promise<{ text: string; blocks: KnowledgeTextBlock[] }> {
    const ext = doc.fileName.toLowerCase().slice(doc.fileName.lastIndexOf('.'));
    let text = '';
    let blocks: KnowledgeTextBlock[] = [];
    let pdfPages = 0;
    if (ext === '.pdf') {
      const { PDFParse, VerbosityLevel } = await import('pdf-parse');
      const parser = new PDFParse({ data: new Uint8Array(buffer), verbosity: VerbosityLevel.ERRORS });
      try {
        const result = await parser.getText();
        pdfPages = result.pages?.length ?? result.total ?? 0;
        const pageResults = (result.pages ?? [])
          .map((page: { num?: number; text?: string }, index: number) => ({
            num: page.num ?? index + 1,
            text: (page.text ?? '').trim(),
          }))
          .filter((page: { text: string }) => page.text.length > 0);
        if (pageResults.length > 0) {
          text = pageResults.map((page: { num: number; text: string }) => `第${page.num}页\n${page.text}`).join('\n\n');
          blocks = pageResults.map((page: { num: number; text: string }) => ({
            locator: `第${page.num}页`,
            text: page.text,
          }));
        } else {
          // pdf-parse v2 在无分页文本时会返回带 `-- 1 of 1 --` 页码标记的文本，去掉标记后再判断是否为空
          text = (result.text ?? '').replace(/^-- \d+ of \d+ --$/gm, '').trim();
        }
        if (pdfPages > 0 && pageResults.length === 0) {
          notes.push(`该 PDF 共 ${pdfPages} 页但未提取到可选择文字，疑似扫描件/图片型 PDF（当前不支持 OCR 文字识别）`);
        } else if (pdfPages >= 5 && pageResults.length < Math.ceil(pdfPages / 3)) {
          notes.push(`该 PDF 共 ${pdfPages} 页，仅 ${pageResults.length} 页提取到文字，其余可能是扫描图片页（当前不支持 OCR）`);
        }
      } finally {
        await parser.destroy();
      }
    } else if (ext === '.csv') {
      text = buffer.toString('utf-8').replace(/^\uFEFF/, '');
      // CSV 首行作为表头提示
      const firstLine = text.split(/\r?\n/)[0]?.trim().slice(0, 200) ?? '';
      if (firstLine) blocks = chunkPlainText(text, { maxChars: 1500 });
    } else if (ext === '.md' || ext === '.markdown') {
      text = buffer.toString('utf-8');
      blocks = chunkPlainText(text, { maxChars: 1200, markdownHeadings: true });
    } else {
      text = await this.parser.parseFile(buffer, doc.fileName, doc.mimeType || 'application/octet-stream');
    }
    text = (text ?? '').replace(/\r\n/g, '\n').trim();
    return { text, blocks };
  }

  /** 调用结构化契约提炼：摘要 + 自动分类 + 可应用方法（带出处）+ 冲突提示 */
  private async distill(
    doc: KnowledgeDoc,
    rawText: string,
    textBlocks: KnowledgeTextBlock[],
    notes: string[],
  ): Promise<DistillOutput> {
    const locatorBlocks = (textBlocks.length > 0 ? textBlocks : chunkPlainText(rawText, { maxChars: 1200 }))
      .map((block) => `〈${block.locator}〉\n${block.text}`)
      .join('\n\n');
    let material = locatorBlocks.slice(0, MAX_DOC_CHARS_FOR_LEARN);
    if (locatorBlocks.length > MAX_DOC_CHARS_FOR_LEARN) {
      // 超长资料按前中后三段采样，保证覆盖资料的主要部分，同时控制 token 与费用
      const head = locatorBlocks.slice(0, 12000);
      const middleStart = Math.floor((locatorBlocks.length - 8000) / 2);
      const middle = locatorBlocks.slice(middleStart, middleStart + 8000);
      const tail = locatorBlocks.slice(-6000);
      material = `${head}\n\n〔中间部分节选〕\n${middle}\n\n〔末尾部分节选〕\n${tail}`;
      notes.push(`资料篇幅较长，本次学习只分析了带定位文本 ${locatorBlocks.length} 字中的开头 12000、中间 8000 和末尾 6000 字（可能重叠），不是全文提炼；已保留提取原文。`);
    }
    const userPrompt = [
      `资料标题：${doc.title}`,
      `资料类型：${doc.sourceType}`,
      `来源性质：${ORIGIN_LABELS[doc.sourceOrigin]}`,
      `发布者：${doc.publisher || '未注明'}`,
      `资料日期：${doc.sourceDate || '未注明'}`,
      `原文（带来源定位块）：\n${material}`,
    ].join('\n');
    const output = (await this.capabilityService
      .load(DISTILL_PLUGIN_ID)
      .call('textToJson', {
        user_prompt: userPrompt,
        title: doc.title,
        source_type: doc.sourceType,
        source_origin: doc.sourceOrigin,
        publisher: doc.publisher,
        source_date: doc.sourceDate ?? '',
        temperature: 0.2,
      })) as DistillOutput;
    const categories = (output.categories ?? [])
      .map((c) => ({ name: str(c?.name).slice(0, 40), description: str(c?.description).slice(0, 200) }))
      .filter((c) => c.name);
    const categoryNames = new Set(categories.map((c) => c.name));
    const items = (output.items ?? [])
      .map((item) => {
        const category = str(item?.category);
        return {
          category: (categoryNames.has(category) ? category : category || categories[0]?.name || '未分类').slice(0, 100),
          title: str(item?.title).slice(0, 300),
          content: str(item?.content).slice(0, 4000),
          applicableScene: str(item?.applicableScene).slice(0, 500),
          sourceLocator: this.normalizeLocator(item?.sourceLocator, textBlocks),
          tags: (Array.isArray(item?.tags) ? item.tags : []).map((t) => str(t)).filter(Boolean).slice(0, 6),
        };
      })
      .filter((item) => item.title && item.content);
    const conflicts = (output.conflicts ?? [])
      .map((c) => ({
        topic: str(c?.topic).slice(0, 100),
        detail: str(c?.detail).slice(0, 500),
        suggestion: str(c?.suggestion).slice(0, 300),
      }))
      .filter((c) => c.topic && c.detail);
    if (categories.length === 0) {
      categories.push({ name: '未分类', description: '自动分类未生成，按原文沉淀方法' });
    }
    return {
      summary: str(output.summary).slice(0, 1200),
      categories,
      items,
      conflicts,
    };
  }

  private normalizeLocator(locator: unknown, blocks: KnowledgeTextBlock[]): string {
    const value = str(locator).slice(0, 200);
    if (value) return value;
    // 模型未给出处时，用文本块的首个定位兜底，不编造
    return blocks[0]?.locator ?? '原文';
  }

  private async writeLearningResult(
    docId: string,
    doc: KnowledgeDoc,
    output: DistillOutput,
    parseNotes: string[],
    charCount: number,
  ): Promise<void> {
    // 事务内替换条目，避免半写状态；已停用/已删除的资料不覆盖状态
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`DELETE FROM knowledge_items WHERE doc_id = ${docId}::uuid`);
      for (const item of output.items) {
        await tx.execute(sql`
          INSERT INTO knowledge_items (doc_id, category, title, content, applicable_scene, source_locator, origin_type, source_date, tags)
          VALUES (${docId}::uuid, ${item.category}, ${item.title}, ${item.content}, ${item.applicableScene}, ${item.sourceLocator}, ${doc.sourceOrigin}, ${doc.sourceDate}, ${JSON.stringify(item.tags)}::jsonb)
        `);
      }
      await tx.execute(sql`
        UPDATE knowledge_docs SET
          status = CASE WHEN status = 'disabled' THEN 'disabled' ELSE 'completed' END,
          progress = CASE WHEN status = 'disabled' THEN progress ELSE '已完成' END,
          error = '',
          summary = ${output.summary},
          categories = ${JSON.stringify(output.categories)}::jsonb,
          conflicts = ${JSON.stringify(output.conflicts)}::jsonb,
          parse_note = ${parseNotes.join('；')},
          char_count = ${charCount},
          learned_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ${docId}::uuid AND deleted_at IS NULL
      `);
    });
  }

  /* ==================== 作用域与查询辅助 ==================== */

  /**
   * 统一的作用域校验：
   * - global：清空归属；
   * - client / account / persona：必须带对应 ID 且存在，persona 还必须与客户/账号一致；
   * - scope_confirmed：global 恒为 true；专属资料为 false（须经人工确认才能转全局）。
   */
  async resolveScopeInput(
    input: { scope?: string; clientId?: string | null; accountId?: string | null; personaId?: string | null },
    _currentDocId?: string,
  ): Promise<{ scope: KnowledgeScope; scopeConfirmed: boolean; clientId: string | null; accountId: string | null; personaId: string | null }> {
    const scope = asScope(input.scope ?? 'global');
    const clientId = input.clientId ? String(input.clientId) : null;
    const accountId = input.accountId ? String(input.accountId) : null;
    let personaId = input.personaId ? String(input.personaId) : null;
    if (scope === 'global') {
      return { scope, scopeConfirmed: true, clientId: null, accountId: null, personaId: null };
    }
    if (scope === 'client') {
      if (!clientId || !UUID_RE.test(clientId)) throw new BadRequestException('客户专属资料需要选择所属客户');
      const rows = toRows<{ id: string; client_name: string }>(await this.db.execute(sql`
        SELECT id, client_name FROM clients WHERE id = ${clientId}::uuid LIMIT 1
      `));
      if (rows.length === 0) throw new BadRequestException('所属客户不存在');
      // 客户专属资料不挂账号/人物志
      return { scope, scopeConfirmed: false, clientId, accountId: null, personaId: null };
    }
    if (scope === 'account') {
      if (!accountId || !UUID_RE.test(accountId)) throw new BadRequestException('账号专属资料需要选择所属账号');
      const rows = toRows<{ id: string; client_id: string | null }>(await this.db.execute(sql`
        SELECT id, client_id FROM accounts WHERE id = ${accountId}::uuid LIMIT 1
      `));
      if (rows.length === 0) throw new BadRequestException('所属账号不存在');
      // 账号专属资料统一挂到账号所属客户（账号为空时模型传入的客户不采用），避免归属混乱
      const accountClientId = rows[0].client_id ?? clientId ?? null;
      return { scope, scopeConfirmed: false, clientId: accountClientId, accountId, personaId: null };
    }
    // persona 个人私密：必须关联人物志；专属客户/账号仅用于限制可见范围，非全局
    if (!personaId || !UUID_RE.test(personaId)) throw new BadRequestException('个人私密资料需要选择所属人物志');
    const personaRows = toRows<{ id: string; client_id: string | null }>(await this.db.execute(sql`
      SELECT id, client_id FROM personas WHERE id = ${personaId}::uuid LIMIT 1
    `));
    if (personaRows.length === 0) throw new BadRequestException('所属人物志不存在');
    const personaClientId = personaRows[0].client_id ?? clientId ?? null;
    if (accountId) {
      const linkRows = toRows<{ id: string }>(await this.db.execute(sql`
        SELECT id FROM persona_account_links WHERE persona_id = ${personaId}::uuid AND account_id = ${accountId}::uuid LIMIT 1
      `));
      if (linkRows.length === 0) {
        // 也允许账号与人物志同属一个客户
        const accountRows = toRows<{ client_id: string | null }>(await this.db.execute(sql`
          SELECT client_id FROM accounts WHERE id = ${accountId}::uuid LIMIT 1
        `));
        const sameClient = accountRows[0]?.client_id && accountRows[0].client_id === personaRows[0].client_id;
        if (!sameClient) throw new BadRequestException('所选账号与人物志不属于同一客户，不能绑定为个人私密资料');
      }
    }
    return { scope, scopeConfirmed: false, clientId: personaClientId, accountId, personaId };
  }

  /** 计算某次查询/创作允许的知识范围（storage 侧过滤，避免读取不相关客户的专属资料） */
  async resolveAllowedScope(input: {
    accountIds: string[];
    clientIds: Set<string>;
    includePersona: boolean;
  }): Promise<{ accountIds: Set<string>; clientIds: Set<string>; personaIds: Set<string>; includePersona: boolean }> {
    const accountIds = new Set(input.accountIds.filter(Boolean));
    const clientIds = new Set(Array.from(input.clientIds).filter(Boolean));
    const personaIds = new Set<string>();
    if (accountIds.size > 0) {
      const ids = Array.from(accountIds);
      const rows = toRows<{ persona_id: string }>(await this.db.execute(sql`
        SELECT persona_id FROM persona_account_links WHERE account_id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
      `));
      for (const row of rows) personaIds.add(row.persona_id);
    }
    // 客户下的人物志：仅在明确客户范围时纳入，且必须由 includePersona 控制
    if (!accountIds.size && input.includePersona && clientIds.size > 0) {
      const ids = Array.from(clientIds);
      const rows = toRows<{ id: string }>(await this.db.execute(sql`
        SELECT id FROM personas WHERE client_id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
      `));
      for (const row of rows) personaIds.add(row.id);
    }
    return { accountIds, clientIds, personaIds, includePersona: input.includePersona };
  }

  /** 判定一条资料是否允许进入当前查询/创作：global 全部；专属仅对应客户/账号/人物志 */
  isDocAllowed(
    doc: Pick<KnowledgeDoc, 'scope' | 'scopeConfirmed' | 'clientId' | 'accountId' | 'personaId'>,
    allowed: { accountIds: Set<string>; clientIds: Set<string>; personaIds: Set<string>; includePersona: boolean },
  ): boolean {
    if (doc.scope === 'global') return true;
    // 未经人工确认的专属资料一律不进入任何全局/跨客户调用；即使是自己的客户/账号，也允许（属主可见），但转全局必须确认
    // 注：scopeConfirmed=false 仅限制「转全局」，不限制属主范围可见
    if (doc.scope === 'client') return !!doc.clientId && allowed.clientIds.has(doc.clientId);
    if (doc.scope === 'account') return !!doc.accountId && allowed.accountIds.has(doc.accountId);
    if (doc.scope === 'persona') {
      if (!allowed.includePersona || (doc.accountId && allowed.accountIds.size > 0 && !allowed.accountIds.has(doc.accountId)) || (doc.clientId && !allowed.clientIds.has(doc.clientId))) return false;
      return !!doc.personaId && allowed.personaIds.has(doc.personaId);
    }
    return false;
  }

  private getAsrProvider(): 'deepseek' | 'doubao' {
    try {
      const service = (this.capability as unknown as { asrSettings?: { current?: () => { provider?: string }; isDoubaoReady?: (s: unknown) => boolean } })?.asrSettings;
      if (service?.current && service?.isDoubaoReady) {
        const config = service.current();
        if (config.provider === 'doubao' && service.isDoubaoReady(config)) return 'doubao';
      }
    } catch {
      /* ignore */
    }
    return 'deepseek';
  }

  private normalizeDate(value: string | null | undefined): string | null {
    const text = String(value ?? '').trim();
    if (!text) return null;
    const match = text.match(/^\d{4}-\d{2}-\d{2}/);
    if (!match) throw new BadRequestException('资料日期格式应为 YYYY-MM-DD');
    const date = new Date(`${match[0]}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('资料日期无效');
    return match[0];
  }
}

/** 从音频文件名/头部估算时长（非 WAV 格式仅能给粗略值 0） */
function durationSecondsFromFile(buffer: Buffer, fileName: string): number {
  if (fileName.toLowerCase().endsWith('.wav')) {
    const info = inspectWav(buffer);
    return info.ok && info.durationSeconds ? Math.round(info.durationSeconds) : 0;
  }
  return 0;
}
