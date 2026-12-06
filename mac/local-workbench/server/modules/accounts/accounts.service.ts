import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { accounts, clients, accountDocuments } from '@server/database/schema';
import { eq, and, desc, count, sql, ilike, or } from 'drizzle-orm';
import { decodeAccountPlatforms, encodeAccountPlatforms } from '@shared/account-platforms';
import { FeishuApiService } from '../feishu-config/feishu-api.service';
import { FileService } from '@lark-apaas/fullstack-nestjs-core';
import * as fs from 'node:fs';
import type {
  Account,
  AccountListResponse,
  AccountCreateRequest,
  AccountUpdateRequest,
  AccountDocument,
  AccountDocumentListResponse,
  AccountKbSummary,
  AccountSyncFeishuResponse,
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
    private readonly feishuApiService: FeishuApiService,
    private readonly fileService: FileService,
  ) {}

  private encodePlatforms(dto: { platforms?: unknown; platform?: unknown }): string {
    try { return encodeAccountPlatforms(dto.platforms, dto.platform); }
    catch (error) { throw new BadRequestException((error as Error).message); }
  }

  private toAccount(
    row: Omit<typeof accounts.$inferSelect, 'personaId'> & {
      personaId?: string | null;
      clientName?: string | null;
    },
  ): Account {
    const kbSummary = row.kbSummary as unknown as AccountKbSummary | null | undefined;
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
      remark: row.remark,
      currentFollowers: row.currentFollowers,
      updateFrequency: row.updateFrequency,
      personaStyle: row.personaStyle,
      historicalHits: row.historicalHits,
      competitorAccounts: row.competitorAccounts,
      aiTopicSuggestions: row.aiTopicSuggestions,
      clientId: row.clientId ?? undefined,
      clientName: row.clientName ?? undefined,
      kbSummary: kbSummary ?? undefined,
      kbSynced: row.kbSynced,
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
          clientId: accounts.clientId,
          createdAt: accounts.createdAt,
          createdBy: accounts.createdBy,
          updatedAt: accounts.updatedAt,
          updatedBy: accounts.updatedBy,
          kbSummary: accounts.kbSummary,
          kbSynced: accounts.kbSynced,
          kbUpdatedAt: accounts.kbUpdatedAt,
          clientName: clients.clientName,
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
    const items: Account[] = rows.map((row) => this.toAccount(row));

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
        clientId: accounts.clientId,
        createdAt: accounts.createdAt,
        createdBy: accounts.createdBy,
        updatedAt: accounts.updatedAt,
        updatedBy: accounts.updatedBy,
        kbSummary: accounts.kbSummary,
        kbSynced: accounts.kbSynced,
        kbUpdatedAt: accounts.kbUpdatedAt,
        clientName: clients.clientName,
      })
      .from(accounts)
      .leftJoin(clients, eq(accounts.clientId, clients.id))
      .where(eq(accounts.id, id))
      .limit(1);

    if (results.length === 0) {
      throw new NotFoundException('账号不存在');
    }

    return this.toAccount(results[0]);
  }

  async getByIdWithDocuments(id: string): Promise<Account> {
    const account = await this.getById(id);
    const { items } = await this.getDocuments(id);
    (account as Account & { documents?: AccountDocument[] }).documents = items;
    return account;
  }

  async create(dto: CreateAccountDto): Promise<Account> {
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
      updateFrequency: dto.updateFrequency ?? '',
      personaStyle: dto.personaStyle ?? '',
      historicalHits: dto.historicalHits ?? '',
      competitorAccounts: dto.competitorAccounts ?? '',
      aiTopicSuggestions: dto.aiTopicSuggestions ?? '',
      clientId: dto.clientId ?? null,
    };

    const inserted = await this.db
      .insert(accounts)
      .values(insertData)
      .returning();

    return this.toAccount(inserted[0]);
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
    if (dto.clientId !== undefined) patch.clientId = dto.clientId || null;

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('未提供可更新字段');
    }

    patch.updatedAt = new Date();

    const updated = await this.db
      .update(accounts)
      .set(patch)
      .where(eq(accounts.id, id))
      .returning();

    if (updated.length === 0) {
      throw new NotFoundException('账号不存在');
    }

    return this.toAccount(updated[0]);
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
        kbSynced: false,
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

  async syncKbToFeishu(accountId: string): Promise<AccountSyncFeishuResponse> {
    const account = await this.getById(accountId);
    const accountWithKb = account as Account & { kbSummary?: AccountKbSummary };
    if (!accountWithKb.kbSummary) {
      return {
        success: false,
        status: 'created',
        message: '请先生成知识库摘要后再同步到飞书',
      };
    }

    const TABLE_ID = 'tblLvqGdP5Qj7wXKb';
    const CLIENT_TABLE_ID = 'tblWX82RnlAyoGBJ';
    const kb = accountWithKb.kbSummary;

    const uploadedFiles: string[] = [];
    const failedFiles: { fileName: string; error: string }[] = [];
    const skippedFiles: string[] = [];

    let newFileTokens: string[] = [];
    try {
      const docs = await this.getSuccessDocumentsText(accountId);
      for (const doc of docs) {
        if (!doc.filePath) {
          skippedFiles.push(`${doc.fileName}（无文件路径）`);
          continue;
        }
        try {
          let buffer: Buffer;
          if (doc.bucketId) {
            const result = await this.fileService
              .from(doc.bucketId)
              .download(doc.filePath)
              .asStream();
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
          failedFiles.push({ fileName: doc.fileName, error: reason });
          this.logger.warn(`上传文件 ${doc.fileName} 到飞书失败: ${reason}`);
        }
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`文件上传阶段失败，继续执行记录同步: ${errMsg}`);
      failedFiles.push({ fileName: '上传流程异常', error: errMsg });
    }

    try {
      const existing = await this.feishuApiService.findRecordByPrimaryField(
        TABLE_ID,
        '账号名称',
        account.accountName,
      );

      const summaryText = this.formatKbSummaryText(kb);
      const todoText = kb.todoList?.map((t: { item: string; priority: string }) => `[${t.priority}] ${t.item}`).join('\n') || '';

      const fields: Record<string, unknown> = {
        '账号名称': account.accountName,
        '目标人群': account.targetAudience,
        '近期推广目标': account.recentPromotionGoals,
        '目标结果': account.targetResult,
        '客户想法与偏好': account.clientThoughts,
        '合规禁忌': account.complianceTaboos,
        '知识库摘要': summaryText,
        '待补充项': todoText,
      };

      if (account.accountPositioning) {
        fields['账号定位'] = account.accountPositioning;
      }
      if (account.contentCategory) {
        fields['内容垂类'] = account.contentCategory;
      }
      if (account.personaStyle) {
        fields['人设风格'] = account.personaStyle;
      }

      fields['备注'] = account.remark || '';

      if (newFileTokens.length > 0) {
        fields['资料附件'] = newFileTokens.map((t: string) => ({ file_token: t }));
      }

      // 查找所属客户记录
      if (account.clientId && account.clientName) {
        try {
          const clientRecord = await this.feishuApiService.findRecordByPrimaryField(
            CLIENT_TABLE_ID,
            '客户名称',
            account.clientName,
          );
          if (clientRecord) {
            fields['所属客户'] = [{ record_id: clientRecord.recordId }];
          }
        } catch (lookupErr: unknown) {
          const reason = lookupErr instanceof Error ? lookupErr.message : String(lookupErr);
          this.logger.warn(`查找客户飞书记录失败，跳过所属客户关联: ${reason}`);
        }
      }

      let recordId: string;
      let status: 'created' | 'updated';
      if (existing) {
        await this.feishuApiService.updateBitableRecord(TABLE_ID, existing.recordId, fields);
        recordId = existing.recordId;
        status = 'updated';
      } else {
        recordId = await this.feishuApiService.createBitableRecord(TABLE_ID, fields);
        status = 'created';
      }

      await this.db
        .update(accounts)
        .set({
          kbSynced: true,
          kbUpdatedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(accounts.id, accountId));

      return {
        success: true,
        recordId,
        status,
        uploadedFiles,
        failedFiles,
        skippedFiles,
        message: status === 'updated'
          ? '账号知识库已更新到飞书多维表格'
          : '已在飞书多维表格创建账号知识库记录',
      };
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);

      await this.db
        .update(accounts)
        .set({
          kbSynced: false,
          updatedAt: new Date(),
        })
        .where(eq(accounts.id, accountId));

      let userMessage = `同步失败: ${errMsg}`;
      if (errMsg.includes('99991672') || errMsg.includes('Permission') || errMsg.includes('权限')) {
        userMessage = `${errMsg}\n\n请确认：\n1. 在飞书开发者后台已申请 bitable:app 权限\n2. 将「良策知识库」多维表格分享给该应用（添加文档应用为协作者）\n3. 应用版本已发布并通过管理员审核`;
      } else if (errMsg.includes('字段') || errMsg.includes('field') || errMsg.includes('不存在')) {
        userMessage = `${errMsg}\n\n飞书 Base 账号档案表中缺少必要字段。请检查表中是否包含：账号名称、目标人群、近期推广目标、目标结果、客户想法与偏好、合规禁忌、知识库摘要、待补充项、资料附件、所属客户等字段。`;
      }

      return {
        success: false,
        status: 'created',
        uploadedFiles,
        failedFiles,
        skippedFiles,
        message: userMessage,
      };
    }
  }

  private formatKbSummaryText(kb: AccountKbSummary): string {
    const lines: string[] = [];
    if (kb.overview) {
      lines.push('【账号概览】');
      lines.push(kb.overview);
    }
    if (kb.positioning) {
      lines.push('\n【账号定位与人设】');
      lines.push(kb.positioning);
    }
    if (kb.audience) {
      lines.push('\n【目标受众】');
      lines.push(kb.audience);
    }
    if (kb.goals) {
      lines.push('\n【目标与KPI】');
      lines.push(kb.goals);
    }
    if (kb.compliance) {
      lines.push('\n【合规与禁忌】');
      lines.push(kb.compliance);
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
