import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { readFile, unlink } from 'node:fs/promises';
import type { KnowledgeDocListResponse, KnowledgeSearchResponse, KnowledgeUploadResponse } from '@shared/api.interface';
import { KnowledgeLearningService } from './knowledge-learning.service';
import {
  CreateTextKnowledgeDto,
  KnowledgeListQueryDto,
  RelearnKnowledgeDto,
  SearchKnowledgeQueryDto,
  UpdateKnowledgeDto,
  UploadKnowledgeDto,
} from './knowledge-learning.dto';

interface UploadedFileLike {
  path?: string;
  buffer?: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

@Controller('api/knowledge-learning')
export class KnowledgeLearningController {
  constructor(private readonly service: KnowledgeLearningService) {}

  @Get('audio-options')
  audioOptions() { return this.service.audioOptions(); }

  @Get('docs')
  async list(@Query() query: KnowledgeListQueryDto): Promise<KnowledgeDocListResponse> {
    return this.service.list(query);
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 500 * 1024 * 1024, files: 1 } }))
  async upload(
    @UploadedFile() file: UploadedFileLike | undefined,
    @Body() dto: UploadKnowledgeDto,
  ): Promise<KnowledgeUploadResponse> {
    if (!file || !file.originalname || (!Buffer.isBuffer(file.buffer) && !file.path)) {
      throw new BadRequestException('缺少上传文件');
    }
    const buffer = Buffer.isBuffer(file.buffer)
      ? file.buffer
      : await readFile(file.path!);
    try {
      return await this.service.uploadFile(
        {
          buffer,
          originalName: file.originalname,
          mimeType: file.mimetype || '',
          size: file.size || buffer.length,
        },
        dto ?? {},
      );
    } finally {
      if (file.path) await unlink(file.path).catch(() => undefined);
    }
  }

  @Post('text')
  async createText(@Body() dto: CreateTextKnowledgeDto): Promise<KnowledgeUploadResponse> {
    return this.service.createText(dto);
  }

  @Get('search')
  async search(@Query() query: SearchKnowledgeQueryDto): Promise<KnowledgeSearchResponse> {
    return this.service.search(query);
  }

  @Get('docs/:id')
  async detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.getDetail(id);
  }

  @Patch('docs/:id')
  async update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateKnowledgeDto) {
    return this.service.update(id, dto ?? {});
  }

  @Post('docs/:id/relearn')
  async relearn(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: RelearnKnowledgeDto) {
    return this.service.relearn(id, dto ?? {});
  }

  @Post('docs/:id/disable')
  async disable(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.disable(id);
  }

  @Post('docs/:id/enable')
  async enable(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.enable(id);
  }

  /** 专属资料人工确认后转为全局通用（需明确调用，上传时不会自动转） */
  @Post('docs/:id/confirm-global')
  async confirmToGlobal(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.confirmToGlobal(id);
  }

  @Delete('docs/:id')
  async remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.remove(id);
  }
}
