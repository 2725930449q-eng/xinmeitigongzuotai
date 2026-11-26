import { decodeAccountPlatforms } from '@shared/account-platforms';
import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { clients, accounts, clientDocuments } from '@server/database/schema';
import { eq, and, desc, count, ilike, or } from 'drizzle-orm';
import {
  Client,
  ClientListResponse,
  Account,
  ClientDocument,
  ClientDocumentListResponse,
  ClientKbSummary,
  ClientKbSyncResponse,
} from '@shared/api.interface';
import { FeishuApiService } from '../feishu-config/feishu-api.service';
import { FileService } from '@lark-apaas/fullstack-nestjs-core';
import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import { MAX_NOTES_CHARS, validateClientKbSummary, knowledgeMarkdown } from '@shared/client-materials';
import type {
  CreateClientDto,
  UpdateClientDto,
  ClientQueryDto,
} from './clients.dto';

@Injectable()
export class ClientsService {
  private readonly logger = new Logger(ClientsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly feishuApiService: FeishuApiService,
    private readonly fileService: FileService,
  ) {}

  private toClient(row: typeof clients.$inferSelect): Client {
    const kbSummary = row.kbSummary as unknown as ClientKbSummary | null | undefined;
    const result: Client & { kbSummary?: ClientKbSummary; kbSynced?: boolean; kbUpdatedAt?: string } = {
      id: row.id,
      clientName: row.clientName,
      industry: row.industry,
      businessProduct: row.businessProduct,
      targetAudience: row.targetAudience,
      coreSellingPoints: row.coreSellingPoints,
      recentPromotionGoals: row.recentPromotionGoals,
      budgetResources: row.budgetResources,
      complianceTaboos: row.complianceTaboos,
      contactPerson: row.contactPerson,
      remark: row.remark,
      currentSituation: row.currentSituation,
      targetResult: row.targetResult,
      clientThoughts: row.clientThoughts,
      kbSummary: kbSummary ?? undefined,
      kbSynced: row.kbSynced,
      kbUpdatedAt: row.kbUpdatedAt ? row.kbUpdatedAt.toISOString() : undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
    return result as Client;
  }

  private toClientDocument(
    row: typeof clientDocuments.$inferSelect,
  ): ClientDocument {
    return {
      id: row.id,
      clientId: row.clientId,
      fileName: row.fileName,
      fileType: row.fileType,
      fileSize: row.fileSize,
      fileUrl: row.fileUrl ?? undefined,
      filePath: row.filePath ?? undefined,
      bucketId: row.bucketId ?? undefined,
      parsedText: row.parsedText ?? undefined,
      parseStatus: row.parseStatus as ClientDocument['parseStatus'],
      parseError: row.parseError ?? undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getList(query: ClientQueryDto): Promise<ClientListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;
    const offset = (page - 1) * pageSize;

    const conditions = [];
    if (query.industry) {
      conditions.push(eq(clients.industry, query.industry));
    }

    if (query.keyword) {
      const kw = `%${query.keyword.trim()}%`;
      conditions.push(
        or(
          ilike(clients.clientName, kw),
          ilike(clients.industry, kw),
          ilike(clients.businessProduct, kw),
          ilike(clients.contactPerson, kw),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, totalResult] = await Promise.all([
      this.db
        .select()
        .from(clients)
        .where(whereClause)
        .orderBy(desc(clients.createdAt))
        .limit(pageSize)
        .offset(offset),
      this.db
        .select({ count: count() })
        .from(clients)
        .where(whereClause),
    ]);

    const total = totalResult[0]?.count ?? 0;
    const items: Client[] = rows.map((row) => this.toClient(row));

    return { items, total, page, pageSize };
  }

  async getById(id: string): Promise<Client> {
    const results = await this.db
      .select()
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);

    if (results.length === 0) {
      throw new NotFoundException('客户不存在');
    }

    return this.toClient(results[0]);
  }

  async getByIdWithAccounts(id: string): Promise<Client> {
    const clientResult = await this.db
      .select()
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);

    if (clientResult.length === 0) {
      throw new NotFoundException('客户不存在');
    }

    const accountRows = await this.db
      .select()
      .from(accounts)
      .where(eq(accounts.clientId, id))
      .orderBy(desc(accounts.createdAt));

    const accountList: Account[] = accountRows.map((row) => ({
      id: row.id,
      accountName: row.accountName,
      monetizationType: row.monetizationType as Account['monetizationType'],
      platform: (decodeAccountPlatforms(row.platform)[0] ?? row.platform) as Account['platform'],
      platforms: decodeAccountPlatforms(row.platform),
      accountPositioning: row.accountPositioning,
      contentCategory: row.contentCategory,
      contentTypeFocus: row.contentTypeFocus,
      targetAudience: row.targetAudience,
      remark: row.remark,
      currentFollowers: row.currentFollowers,
      updateFrequency: row.updateFrequency,
      personaStyle: row.personaStyle,
      historicalHits: row.historicalHits,
      competitorAccounts: row.competitorAccounts,
      aiTopicSuggestions: row.aiTopicSuggestions,
      recentPromotionGoals: row.recentPromotionGoals,
      targetResult: row.targetResult,
      clientThoughts: row.clientThoughts,
      complianceTaboos: row.complianceTaboos,
      clientId: row.clientId ?? undefined,
      clientName: clientResult[0].clientName,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));

    const client = this.toClient(clientResult[0]);
    client.accounts = accountList;
    return client;
  }

  async create(dto: CreateClientDto): Promise<Client> {
    if (typeof dto.clientName !== 'string' || !dto.clientName.trim()) throw new BadRequestException('客户名称不能为空');
    const insertData: typeof clients.$inferInsert = {
      clientName: dto.clientName.trim(),
      industry: dto.industry ?? '',
      businessProduct: dto.businessProduct ?? '',
      targetAudience: dto.targetAudience ?? '',
      coreSellingPoints: dto.coreSellingPoints ?? '',
      recentPromotionGoals: dto.recentPromotionGoals ?? '',
      budgetResources: dto.budgetResources ?? '',
      complianceTaboos: dto.complianceTaboos ?? '',
      contactPerson: dto.contactPerson ?? '',
      remark: dto.remark ?? '',
      currentSituation: dto.currentSituation ?? '',
      targetResult: dto.targetResult ?? '',
      clientThoughts: dto.clientThoughts ?? '',
    };

    const inserted = await this.db
      .insert(clients)
      .values(insertData)
      .returning();

    return this.toClient(inserted[0]);
  }

  async update(id: string, dto: UpdateClientDto): Promise<Client> {
    if (dto.clientName !== undefined && (typeof dto.clientName !== 'string' || !dto.clientName.trim())) throw new BadRequestException('客户名称不能为空');
    const patch: Partial<typeof clients.$inferInsert> = {};

    if (dto.clientName !== undefined) patch.clientName = dto.clientName.trim();
    if (dto.industry !== undefined) patch.industry = dto.industry;
    if (dto.businessProduct !== undefined)
      patch.businessProduct = dto.businessProduct;
    if (dto.targetAudience !== undefined)
      patch.targetAudience = dto.targetAudience;
    if (dto.coreSellingPoints !== undefined)
      patch.coreSellingPoints = dto.coreSellingPoints;
    if (dto.recentPromotionGoals !== undefined)
      patch.recentPromotionGoals = dto.recentPromotionGoals;
    if (dto.budgetResources !== undefined)
      patch.budgetResources = dto.budgetResources;
    if (dto.complianceTaboos !== undefined)
      patch.complianceTaboos = dto.complianceTaboos;
    if (dto.contactPerson !== undefined)
      patch.contactPerson = dto.contactPerson;
    if (dto.remark !== undefined) patch.remark = dto.remark;
    if (dto.currentSituation !== undefined)
      patch.currentSituation = dto.currentSituation;
    if (dto.targetResult !== undefined)
      patch.targetResult = dto.targetResult;
    if (dto.clientThoughts !== undefined)
      patch.clientThoughts = dto.clientThoughts;

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('未提供可更新字段');
    }

    patch.updatedAt = new Date();

    const updated = await this.db
      .update(clients)
      .set(patch)
      .where(eq(clients.id, id))
      .returning();

    if (updated.length === 0) {
      throw new NotFoundException('客户不存在');
    }

    return this.toClient(updated[0]);
  }

  async remove(id: string): Promise<{ id: string }> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException('无效的客户ID');
    }
    const deleted = await this.db
      .delete(clients)
      .where(eq(clients.id, id))
      .returning({ id: clients.id });

    if (deleted.length === 0) {
      throw new NotFoundException('客户不存在');
    }

    return { id: deleted[0].id };
  }

  async getDocuments(clientId: string): Promise<ClientDocumentListResponse> {
    const clientResult = await this.db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);
    if (clientResult.length === 0) {
      throw new NotFoundException('客户不存在');
    }

    const rows = await this.db
      .select()
      .from(clientDocuments)
      .where(eq(clientDocuments.clientId, clientId))
      .orderBy(desc(clientDocuments.createdAt));

    const items: ClientDocument[] = rows.map((row) =>
      this.toClientDocument(row),
    );
    return { items, total: items.length };
  }

  async createDocument(
    clientId: string,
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
  ): Promise<ClientDocument> {
    const inserted = await this.db
      .insert(clientDocuments)
      .values({
        clientId,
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

    return this.toClientDocument(inserted[0]);
  }

  async removeDocument(
    clientId: string,
    docId: string,
  ): Promise<{ id: string }> {
    const clientResult = await this.db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);
    if (clientResult.length === 0) {
      throw new NotFoundException('客户不存在');
    }

    const deleted = await this.db
      .delete(clientDocuments)
      .where(
        and(
          eq(clientDocuments.id, docId),
          eq(clientDocuments.clientId, clientId),
        ),
      )
      .returning({ id: clientDocuments.id, filePath: clientDocuments.filePath });

    if (deleted.length === 0) {
      throw new NotFoundException('文档不存在');
    }

    // 数据库删除成功后再清理磁盘文件，避免记录还在而文件先没了
    await this.removeStoredFile(deleted[0].filePath);
    return { id: deleted[0].id };
  }

  /** 删除本地上传目录中的文件；只处理项目 data/uploads 下的路径 */
  private async removeStoredFile(filePath?: string | null): Promise<void> {
    if (!filePath) return;
    try {
      const { unlink } = await import('node:fs/promises');
      const { resolve, join } = await import('node:path');
      const uploadsRoot = resolve(process.cwd(), 'data', 'uploads');
      const target = resolve(filePath);
      if (!target.startsWith(uploadsRoot)) return;
      await unlink(target);
    } catch {
      // 文件已不存在或不可删除，忽略即可
    }
  }

  async getByIdWithDocuments(id: string): Promise<Client> {
    const client = await this.getById(id);
    const { items } = await this.getDocuments(id);
    (client as Client & { documents?: ClientDocument[] }).documents = items;
    return client;
  }

  async getSuccessDocumentsText(clientId: string): Promise<ClientDocument[]> {
    const rows = await this.db
      .select()
      .from(clientDocuments)
      .where(
        and(
          eq(clientDocuments.clientId, clientId),
          eq(clientDocuments.parseStatus, 'success'),
        ),
      )
      .orderBy(desc(clientDocuments.createdAt));

    return rows.map((row) => this.toClientDocument(row));
  }

  /** Text-only original material. Row lock makes identical retries safe across processes. */
  async saveMaterialNotes(id: string, notes: unknown): Promise<ClientDocument> {
    if (typeof notes !== 'string' || !notes.trim() || notes.length > MAX_NOTES_CHARS) throw new BadRequestException(`补充资料需为非空文字且不超过${MAX_NOTES_CHARS}字符`);
    const text = notes;
    const name = `补充资料-${createHash('sha256').update(text).digest('hex')}.txt`;
    return this.db.transaction(async (tx) => {
      const owner = await tx.select().from(clients).where(eq(clients.id, id)).for('update');
      if (!owner.length) throw new NotFoundException('客户不存在');
      const existing = await tx.select().from(clientDocuments).where(and(eq(clientDocuments.clientId, id), eq(clientDocuments.fileName, name), eq(clientDocuments.fileType, 'txt'), eq(clientDocuments.parsedText, text)));
      if (existing.length) return this.toClientDocument(existing[0]);
      const rows = await tx.insert(clientDocuments).values({ clientId: id, fileName: name, fileType: 'txt', fileSize: Buffer.byteLength(text, 'utf8'), parsedText: text, parseStatus: 'success' }).returning();
      return this.toClientDocument(rows[0]);
    });
  }

  async createKnowledgeDocument(id: string, value: unknown): Promise<ClientDocument> {
    await this.getById(id);
    let summary: ClientKbSummary;
    try { summary = validateClientKbSummary(value); } catch (e) { throw new BadRequestException((e as Error).message); }
    const md = knowledgeMarkdown(summary);
    return this.createDocument(id, { fileName: `客户资料整理-${Date.now()}.md`, fileType: 'knowledge', fileSize: Buffer.byteLength(md, 'utf8'), parsedText: md, parseStatus: 'success' });
  }

  async updateKbSummary(
    id: string,
    summary: ClientKbSummary,
  ): Promise<Client> {
    try { summary = validateClientKbSummary(summary); } catch (e) { throw new BadRequestException((e as Error).message); }
    const updated = await this.db
      .update(clients)
      .set({
        kbSummary: summary as unknown as typeof clients.$inferInsert['kbSummary'],
        kbSynced: false,
        kbUpdatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(clients.id, id))
      .returning();

    if (updated.length === 0) {
      throw new NotFoundException('客户不存在');
    }

    return this.toClient(updated[0]);
  }

  async syncKbToFeishu(clientId: string): Promise<ClientKbSyncResponse> {
    const client = await this.getById(clientId);
    const clientWithKb = client as Client & { kbSummary?: ClientKbSummary };
    if (!clientWithKb.kbSummary) {
      return {
        success: false,
        message: '请先生成知识库摘要后再同步到飞书',
      };
    }

    const TABLE_ID = 'tblWX82RnlAyoGBJ';
    const kb = clientWithKb.kbSummary;
    const details: {
      fileUploaded?: boolean;
      recordUpdated?: boolean;
      recordCreated?: boolean;
      uploadedFiles?: string[];
      failedFiles?: Array<{ name: string; reason: string }>;
      skippedFiles?: string[];
    } = {};

    let newFileTokens: string[] = [];
    const uploadedFiles: string[] = [];
    const failedFiles: Array<{ name: string; reason: string }> = [];
    const skippedFiles: string[] = [];
    try {
      const docs = await this.getSuccessDocumentsText(clientId);
      for (const doc of docs) {
        if (!doc.filePath) {
          skippedFiles.push(`${doc.fileName}（无文件路径）`);
          continue;
        }
        try {
          let buffer: Buffer;
          if (doc.bucketId) {
            const result = await this.fileService.download(doc.filePath).asStream();
            const chunks: Uint8Array[] = [];
            for await (const chunk of result.content) {
              chunks.push(chunk);
            }
            buffer = Buffer.concat(chunks);
          } else if (fs.existsSync(doc.filePath)) {
            buffer = fs.readFileSync(doc.filePath);
          } else {
            skippedFiles.push(`${doc.fileName}（文件不可读取）`);
            continue;
          }
          const token = await this.feishuApiService.uploadFileToBitable(
            TABLE_ID,
            '',
            doc.fileName,
            doc.fileSize,
            buffer,
            doc.fileType,
          );
          newFileTokens.push(token);
          uploadedFiles.push(doc.fileName);
        } catch (uploadErr: unknown) {
          const reason = uploadErr instanceof Error ? uploadErr.message : String(uploadErr);
          failedFiles.push({ name: doc.fileName, reason });
          this.logger.warn(`上传文件 ${doc.fileName} 到飞书失败: ${reason}`);
        }
      }
      if (uploadedFiles.length > 0) {
        details.fileUploaded = true;
        details.uploadedFiles = uploadedFiles;
      }
      if (failedFiles.length > 0) {
        details.failedFiles = failedFiles;
      }
      if (skippedFiles.length > 0) {
        details.skippedFiles = skippedFiles;
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`文件上传阶段失败，继续执行记录同步: ${errMsg}`);
      details.failedFiles = [{ name: '上传流程异常', reason: errMsg }];
    }

    try {
      const existing = await this.feishuApiService.findRecordByPrimaryField(
        TABLE_ID,
        '客户名称',
        client.clientName,
      );

      const summaryText = this.formatKbSummaryText(kb);
      const todoText = kb.todoList?.map((t: { item: string; priority: string }) => `[${t.priority}] ${t.item}`).join('\n') || '';

      const fields: Record<string, unknown> = {
        '客户名称': client.clientName,
        '业务/产品': client.businessProduct,
        '目标人群': client.targetAudience,
        '核心卖点': client.coreSellingPoints,
        '近期推广目标': client.recentPromotionGoals,
        '客户现状': client.currentSituation,
        '目标结果': client.targetResult,
        '客户想法与偏好': client.clientThoughts,
        '知识库摘要': summaryText,
        '待补充项': todoText,
      };

      if (client.industry) {
        fields['所属行业'] = client.industry;
      }

      fields['备注'] = client.remark || '';

      if (newFileTokens.length > 0) {
        fields['资料附件'] = newFileTokens.map((t: string) => ({ file_token: t }));
      }

      let recordId: string;
      if (existing) {
        await this.feishuApiService.updateBitableRecord(TABLE_ID, existing.recordId, fields);
        recordId = existing.recordId;
        details.recordUpdated = true;
      } else {
        recordId = await this.feishuApiService.createBitableRecord(TABLE_ID, fields);
        details.recordCreated = true;
      }

      await this.db
        .update(clients)
        .set({
          kbSynced: true,
          kbUpdatedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(clients.id, clientId));

      return {
        success: true,
        message: existing ? '客户知识库已更新到飞书多维表格' : '已在飞书多维表格创建客户知识库记录',
        recordId,
        syncedAt: new Date().toISOString(),
        details,
      };
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);

      await this.db
        .update(clients)
        .set({
          kbSynced: false,
          updatedAt: new Date(),
        })
        .where(eq(clients.id, clientId));

      let userMessage = `同步失败: ${errMsg}`;
      if (errMsg.includes('99991672') || errMsg.includes('Permission') || errMsg.includes('权限')) {
        userMessage = `${errMsg}\n\n请确认：\n1. 在飞书开发者后台已申请 bitable:app 权限\n2. 将「良策知识库」多维表格分享给该应用（添加文档应用为协作者）\n3. 应用版本已发布并通过管理员审核`;
      } else if (errMsg.includes('字段') || errMsg.includes('field') || errMsg.includes('不存在')) {
        userMessage = `${errMsg}\n\n飞书 Base 客户信息表中缺少必要字段。请检查表中是否包含：客户名称、所属行业、业务/产品、目标人群、核心卖点、近期推广目标、客户现状、目标结果、客户想法与偏好、知识库摘要、待补充项、资料附件等字段。`;
      }

      return {
        success: false,
        message: userMessage,
        details,
      };
    }
  }

  private formatKbSummaryText(kb: ClientKbSummary): string {
    const lines: string[] = [];
    if (kb.overview) {
      lines.push('【客户概览】');
      lines.push(kb.overview);
    }
    if (kb.business) {
      lines.push('\n【业务与产品】');
      lines.push(kb.business);
    }
    if (kb.targets) {
      lines.push('\n【目标与诉求】');
      lines.push(kb.targets);
    }
    if (kb.keyInfo) {
      lines.push('\n【关键信息】');
      lines.push(kb.keyInfo);
    }
    if (kb.todoList && kb.todoList.length > 0) {
      lines.push('\n【待补充项】');
      for (const item of kb.todoList) {
        lines.push(`- [${item.priority}] ${item.item}`);
      }
    }
    return lines.join('\n');
  }
}
