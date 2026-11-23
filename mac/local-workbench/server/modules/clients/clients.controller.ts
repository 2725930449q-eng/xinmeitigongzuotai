import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  ServiceUnavailableException,
  Inject,
  ParseUUIDPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  CapabilityService,
  FileService,
} from '@lark-apaas/fullstack-nestjs-core';
import { Logger } from '@nestjs/common';
import { ClientsService } from './clients.service';
import { FileParserService } from './file-parser.service';
import {
  CreateClientDto,
  UpdateClientDto,
  ClientQueryDto,
  OrganizeClientDto,
  ClientKnowledgeDto,
  CreateClientDocumentDto,
} from './clients.dto';
import type {
  Client,
  ClientListResponse,
  ClientDocumentListResponse,
  ClientDocumentUploadResponse,
  ClientKbGenerateResponse,
  ClientKbSummary,
  ClientKbSyncResponse,
} from '@shared/api.interface';
import type {
  ClientProfileToStructuredKnowledgeOneInput,
  ClientProfileToStructuredKnowledgeOneOutput,
} from '@shared/plugin-types';
import { MAX_MATERIAL_CHARS, MAX_DOCUMENT_BYTES, validateClientKbSummary } from '@shared/client-materials';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { Readable } from 'node:stream';
import { Buffer } from 'node:buffer';

const KB_PLUGIN_ID = 'client_materials_organizer_1';
const IMAGE_OCR_PLUGIN_ID = 'customer_knowledge_image_ocr_1';
const MAX_PROFILE_LENGTH = MAX_MATERIAL_CHARS;

const SUPPORTED_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.xlsx',
  '.xls',
  '.pptx',
  '.txt',
  '.md',
]);

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif']);

interface UploadedFileInfo {
  originalname: string;
  mimetype: string;
  size: number;
  path: string;
  buffer?: Buffer;
}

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

@Controller('api/clients')
export class ClientsController {
  private readonly logger = new Logger(ClientsController.name);

  constructor(
    private readonly clientsService: ClientsService,
    private readonly fileParserService: FileParserService,
    @Inject(CapabilityService)
    private readonly capabilityService: CapabilityService,
    @Inject(FileService)
    private readonly fileService: FileService,
  ) {}

  @Get()
  async getList(@Query() query: ClientQueryDto): Promise<ClientListResponse> {
    return this.clientsService.getList(query);
  }

  @Get(':id')
  async getById(@Param('id', new ParseUUIDPipe()) id: string): Promise<Client> {
    return this.clientsService.getByIdWithAccounts(id);
  }

  @Post()
  async create(@Body() dto: CreateClientDto): Promise<Client> {
    return this.clientsService.create(dto);
  }

  @Patch(':id')
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateClientDto,
  ): Promise<Client> {
    return this.clientsService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id', new ParseUUIDPipe()) id: string): Promise<{ id: string }> {
    return this.clientsService.remove(id);
  }

  @Get(':id/documents')
  async getDocuments(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<ClientDocumentListResponse> {
    return this.clientsService.getDocuments(id);
  }

  @Post(':id/documents/upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES } }))
  async uploadDocument(
    @Param('id', new ParseUUIDPipe()) id: string,
    @UploadedFile() file: UploadedFileInfo,
  ): Promise<ClientDocumentUploadResponse> {
    if (!file) {
      throw new BadRequestException('未上传文件');
    }

    const ext = path.extname(file.originalname).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) {
      throw new BadRequestException(
        ext === '.doc' ? '不支持旧版.doc，请转换为.docx后上传' : `不支持的文件格式: ${ext || file.originalname}；图片/扫描件请先OCR转换为文字`,
      );
    }

    await this.clientsService.getById(id);

    const fileType = getFileType(file.originalname);
    let parseStatus: 'pending' | 'success' | 'failed' = 'success';
    let parseError: string | undefined;
    let parsedText: string | undefined;
    let filePath: string | undefined;
    let bucketId: string | undefined;
    let fileUrl: string | undefined;

    const buffer = file.buffer ?? fs.readFileSync(file.path);
    if (buffer.length > MAX_DOCUMENT_BYTES) throw new BadRequestException('文件超过25MB限制');
    // Persist before parsing: never advertise a temporary upload path as a download URL.
    const upload = await this.fileService.upload(buffer, { fileName: file.originalname, contentType: file.mimetype });
    filePath = upload.filePath;
    bucketId = upload.bucketID;
    fileUrl = upload.downloadURL;
    try {
      parsedText = await this.fileParserService.parseFile(buffer, file.originalname, file.mimetype);
      if (!parsedText.trim()) throw new Error('文档未提取到文字，请提供含文字的文件；扫描件需先OCR');
    } catch (err) {
      parseStatus = 'failed';
      parseError = err instanceof Error ? err.message : '文件解析失败';
    }

    const doc = await this.clientsService.createDocument(id, {
      fileName: file.originalname,
      fileType,
      fileSize: file.size,
      fileUrl,
      filePath,
      bucketId,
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

  @Post(':id/documents')
  async createDocument(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreateClientDocumentDto,
  ): Promise<ClientDocumentUploadResponse> {
    const ext = path.extname(dto.fileName).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) {
      throw new BadRequestException(
        ext === '.doc' ? '不支持旧版.doc，请转换为.docx后上传' : `不支持的文件格式: ${ext || dto.fileName}`,
      );
    }

    await this.clientsService.getById(id);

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
      let bytes = 0;
      for await (const chunk of content as unknown as Readable) {
        bytes += chunk.length;
        if (bytes > MAX_DOCUMENT_BYTES) throw new BadRequestException('文件超过25MB限制');
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      buffer = Buffer.concat(chunks);
    } catch (err) {
      throw new BadRequestException(
        '文件下载失败: ' + (err instanceof Error ? err.message : String(err)),
      );
    }

    const mimeType = this.getMimeType(ext, dto.fileName);

    try {
      parsedText = await this.fileParserService.parseFile(buffer, dto.fileName, mimeType);
      if (!parsedText.trim()) throw new Error('文档未提取到文字，请提供含文字的文件；扫描件需先OCR');
    } catch (err) {
      parseStatus = 'failed';
      parseError = err instanceof Error ? err.message : '文件解析失败';
    }
    const downloadUrl = await this.fileService.from(dto.bucketId).createSignedUrl(dto.filePath, 3600);

    const doc = await this.clientsService.createDocument(id, {
      fileName: dto.fileName,
      fileType,
      fileSize: buffer.length,
      fileUrl: downloadUrl,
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
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('docId', new ParseUUIDPipe()) docId: string,
  ): Promise<{ id: string }> {
    return this.clientsService.removeDocument(id, docId);
  }

  @Post(':id/materials/notes')
  async saveNotes(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: OrganizeClientDto) {
    return this.clientsService.saveMaterialNotes(id, dto.notes);
  }

  @Patch(':id/knowledge')
  async updateKnowledge(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ClientKnowledgeDto): Promise<Client> {
    return this.clientsService.updateKbSummary(id, dto.summary);
  }

  @Post(':id/knowledge/document')
  async knowledgeDocument(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ClientKnowledgeDto) {
    return this.clientsService.createKnowledgeDocument(id, dto.summary);
  }

  @Post(':id/organize')
  async organize(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: OrganizeClientDto = {}): Promise<{ summary: ClientKbSummary }> {
    const client = await this.clientsService.getById(id);
    // Commit original notes before AI so failures and validation errors cannot lose material.
    if (dto.notes !== undefined) await this.clientsService.saveMaterialNotes(id, dto.notes);
    const docs = (await this.clientsService.getSuccessDocumentsText(id))
      .filter(doc => doc.fileType !== 'knowledge' && doc.parsedText?.trim());
    const fieldLabels: Array<[string, string]> = [
      ['客户名称', client.clientName],
      ['所属行业', client.industry],
      ['业务/产品', client.businessProduct],
      ['目标人群', client.targetAudience],
      ['核心卖点', client.coreSellingPoints],
      ['近期推广目标', client.recentPromotionGoals],
      ['预算与资源', client.budgetResources],
      ['合规禁忌', client.complianceTaboos],
      ['对接人', client.contactPerson],
      ['备注', client.remark],
      ['当前现状', client.currentSituation],
      ['目标结果', client.targetResult],
      ['客户想法', client.clientThoughts],
    ];

    const seen = new Set<string>();
    const sources: string[] = [];
    const materials: { source: string; text: string }[] = [];
    for (const doc of docs) {
      const text = doc.parsedText!;
      const source = `${doc.fileName} (${doc.id})`;
      sources.push(source);
      // Only exact duplicate documents are removed; conflicting claims stay intact.
      if (!seen.has(text)) { materials.push({ source, text }); seen.add(text); }
    }
    const legacyFields = fieldLabels.filter(([, value]) => value?.trim());
    if (!materials.length && !legacyFields.some(([label]) => label !== '客户名称')) throw new BadRequestException('暂无可整理资料，请先上传文档或补充客户资料');
    if (legacyFields.length) sources.push('旧客户字段（兼容）');
    const profileText = JSON.stringify({ materials, legacyFields });
    if (profileText.length > MAX_PROFILE_LENGTH) throw new BadRequestException(`资料总长度超过${MAX_PROFILE_LENGTH}字符，请拆分资料后重试；未截断，补充文字已保存`);
    let result: unknown;
    try {
      result = await this.capabilityService.load(KB_PLUGIN_ID).call('textToJson', { client_profile_text: profileText });
    } catch {
      // 不回显供应商错误体或资料正文；向用户说明原始资料与已有分类仍安全。
      throw new ServiceUnavailableException('AI 整理未完成，请检查 AI 接口配置、模型权限或稍后重试；原始资料已保留，已有分类未覆盖。');
    }
    let summary: ClientKbSummary;
    try { summary = validateClientKbSummary(result); } catch (err) { throw new BadRequestException((err as Error).message); }
    // Provenance is server-authored, not a model claim.
    summary.sources = sources;
    await this.clientsService.updateKbSummary(id, summary);
    return { summary };
  }

  @Post(':id/generate-kb')
  async generateKb(@Param('id', new ParseUUIDPipe()) id: string): Promise<ClientKbGenerateResponse> {
    const { summary } = await this.organize(id, {});
    return { summary, kbSynced: false };
  }

  @Post(':id/sync-to-feishu')
  async syncKbToFeishu(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<ClientKbSyncResponse> {
    return this.clientsService.syncKbToFeishu(id);
  }
}
