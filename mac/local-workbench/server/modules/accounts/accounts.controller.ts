import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  BadRequestException,
  Inject,
} from '@nestjs/common';
import {
  CapabilityService,
  FileService,
} from '@lark-apaas/fullstack-nestjs-core';
import { Logger } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { AccountFileParserService } from './file-parser.service';
import {
  CreateAccountDto,
  UpdateAccountDto,
  AccountQueryDto,
  CreateAccountDocumentDto,
} from './accounts.dto';
import type {
  Account,
  AccountListResponse,
  AccountDocumentListResponse,
  AccountKbSummary,
  AccountSyncFeishuResponse,
} from '@shared/api.interface';
import type {
  ClientProfileToStructuredKnowledgeOneInput,
  ClientProfileToStructuredKnowledgeOneOutput,
} from '@shared/plugin-types';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { Buffer } from 'node:buffer';

const KB_PLUGIN_ID = 'client_profile_to_structured_knowledge_1';
const IMAGE_OCR_PLUGIN_ID = 'customer_knowledge_image_ocr_1';
const MAX_PROFILE_LENGTH = 12000;

const SUPPORTED_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.doc',
  '.xlsx',
  '.xls',
  '.pptx',
  '.txt',
  '.md',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
]);

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif']);

function getFileType(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (ext === '.docx' || ext === '.doc') return 'docx';
  if (ext === '.xlsx' || ext === '.xls') return 'xlsx';
  if (ext === '.pptx') return 'pptx';
  if (ext === '.txt' || ext === '.md') return 'txt';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  return 'other';
}

@Controller('api/accounts')
export class AccountsController {
  private readonly logger = new Logger(AccountsController.name);

  constructor(
    private readonly accountsService: AccountsService,
    private readonly fileParserService: AccountFileParserService,
    @Inject(CapabilityService)
    private readonly capabilityService: CapabilityService,
    @Inject(FileService)
    private readonly fileService: FileService,
  ) {}

  @Get()
  async getList(@Query() query: AccountQueryDto): Promise<AccountListResponse> {
    return this.accountsService.getList(query);
  }

  @Get(':id')
  async getById(@Param('id') id: string): Promise<Account> {
    return this.accountsService.getByIdWithDocuments(id);
  }

  @Post()
  async create(@Body() dto: CreateAccountDto): Promise<Account> {
    return this.accountsService.create(dto);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateAccountDto,
  ): Promise<Account> {
    return this.accountsService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<{ id: string }> {
    return this.accountsService.remove(id);
  }

  @Get(':id/documents')
  async getDocuments(
    @Param('id') id: string,
  ): Promise<AccountDocumentListResponse> {
    return this.accountsService.getDocuments(id);
  }

  @Post(':id/documents')
  async createDocument(
    @Param('id') id: string,
    @Body() dto: CreateAccountDocumentDto,
  ): Promise<{
    id: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    fileUrl?: string;
    parseStatus: 'pending' | 'success' | 'failed';
  }> {
    const ext = path.extname(dto.fileName).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) {
      throw new BadRequestException(
        `不支持的文件格式: ${ext || dto.fileName}`,
      );
    }

    await this.accountsService.getById(id);

    const fileType = getFileType(dto.fileName);
    let parseStatus: 'pending' | 'success' | 'failed' = 'success';
    let parseError: string | undefined;
    let parsedText: string | undefined;

    let buffer: Buffer;
    try {
      const { content } = await this.fileService
        .from(dto.bucketId)
        .download(dto.filePath)
        .asStream();
      const chunks: Buffer[] = [];
      for await (const chunk of content as unknown as Readable) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      buffer = Buffer.concat(chunks);
    } catch (err) {
      throw new BadRequestException(
        '文件下载失败: ' + (err instanceof Error ? err.message : String(err)),
      );
    }

    const mimeType = this.getMimeType(ext, dto.fileName);

    if (IMAGE_EXTENSIONS.has(ext)) {
      if (dto.bucketId && dto.filePath) {
        try {
          const signedUrl = await this.fileService
            .from(dto.bucketId)
            .createSignedUrl(dto.filePath, 3600);
          const stream = (await this.capabilityService
            .load(IMAGE_OCR_PLUGIN_ID)
            .callStream('imageUnderstanding', {
              image_url: [signedUrl],
            })) as AsyncIterable<{
            content?: string;
            response?: string;
            reasoningContent?: string;
          }>;

          let fullText = '';
          for await (const chunk of stream) {
            fullText += chunk.content ?? chunk.response ?? '';
          }
          parsedText = fullText;
          parseStatus = 'success';
        } catch (err) {
          parseStatus = 'failed';
          parseError =
            err instanceof Error ? err.message : '图片OCR识别失败';
          this.logger.error(
            `图片OCR识别失败: ${dto.fileName}`,
            parseError,
          );
        }
      }
    } else {
      try {
        parsedText = await this.fileParserService.parseFile(
          buffer,
          dto.fileName,
          mimeType,
        );
      } catch (err) {
        parseStatus = 'failed';
        parseError =
          err instanceof Error ? err.message : '文件解析失败';
      }
    }

    const doc = await this.accountsService.createDocument(id, {
      fileName: dto.fileName,
      fileType,
      fileSize: dto.fileSize,
      fileUrl: dto.fileUrl,
      filePath: dto.filePath,
      bucketId: dto.bucketId,
      parsedText,
      parseStatus,
      parseError,
    });

    return {
      id: doc.id,
      fileName: doc.fileName,
      fileType: doc.fileType,
      fileSize: doc.fileSize,
      fileUrl: doc.fileUrl,
      parseStatus: doc.parseStatus,
    };
  }

  private getMimeType(ext: string, fileName: string): string {
    const map: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.doc': 'application/msword',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.xls': 'application/vnd.ms-excel',
      '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      '.txt': 'text/plain',
      '.md': 'text/markdown',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
    };
    return map[ext] || 'application/octet-stream';
  }

  @Delete(':id/documents/:docId')
  async removeDocument(
    @Param('id') id: string,
    @Param('docId') docId: string,
  ): Promise<{ id: string }> {
    return this.accountsService.removeDocument(id, docId);
  }

  @Post(':id/generate-kb')
  async generateKb(
    @Param('id') id: string,
  ): Promise<{ summary: AccountKbSummary; kbSynced: boolean }> {
    const account = await this.accountsService.getById(id);
    const docs = await this.accountsService.getSuccessDocumentsText(id);

    const fieldLabels: Array<[string, string]> = [
      ['账号名称', account.accountName],
      ['平台', account.platforms.join('、')],
      ['账号定位', account.accountPositioning],
      ['内容垂类', account.contentCategory],
      ['内容类型侧重', account.contentTypeFocus],
      ['目标人群', account.targetAudience],
      ['近期推广目标', account.recentPromotionGoals],
      ['目标结果', account.targetResult],
      ['客户想法与偏好', account.clientThoughts],
      ['合规禁忌', account.complianceTaboos],
      ['人设风格', account.personaStyle],
      ['当前粉丝量', String(account.currentFollowers)],
      ['备注', account.remark],
    ];

    let profileText = '【账号基本信息】\n';
    for (const [label, value] of fieldLabels) {
      if (value) {
        profileText += `${label}：${value}\n`;
      }
    }

    if (docs.length > 0) {
      profileText += '\n【账号文档资料】\n';
      for (const doc of docs) {
        profileText += `\n--- ${doc.fileName} ---\n`;
        profileText += (doc.parsedText ?? '') + '\n';
      }
    }

    if (profileText.length > MAX_PROFILE_LENGTH) {
      profileText = profileText.slice(0, MAX_PROFILE_LENGTH);
    }

    const result =
      (await this.capabilityService
        .load(KB_PLUGIN_ID)
        .call('textToJson', {
          client_profile_text: profileText,
        } as ClientProfileToStructuredKnowledgeOneInput)) as ClientProfileToStructuredKnowledgeOneOutput;

    const summary: AccountKbSummary = {
      overview: result.overview ?? '',
      positioning: result.business ?? '',
      audience: result.keyInfo ?? '',
      goals: result.targets ?? '',
      compliance: '',
      todoList: Array.isArray(result.todoList)
        ? result.todoList.map((item: unknown) => {
            const obj = item as { item?: string; priority?: string };
            return {
              item: obj.item ?? '',
              priority: obj.priority ?? '',
            };
          })
        : [],
    };

    const updated = await this.accountsService.updateKbSummary(id, summary);
    const updatedWithKb = updated as Account & {
      kbSummary?: AccountKbSummary;
      kbSynced?: boolean;
    };

    return {
      summary,
      kbSynced: updatedWithKb.kbSynced ?? false,
    };
  }

  @Post(':id/sync-to-feishu')
  async syncKbToFeishu(
    @Param('id') id: string,
  ): Promise<AccountSyncFeishuResponse> {
    return this.accountsService.syncKbToFeishu(id);
  }
}
