import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import { ViralService } from './viral.service';
import {
  ApplyMethodDto,
  CreateViralTextDto,
  CreateViralVideoDto,
  FromScriptDto,
  UpdateViralWorkDto,
} from './viral.dto';

const ALLOWED_VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.flv', '.wmv']);

@Controller('api/viral-works')
export class ViralController {
  constructor(private readonly viral: ViralService) {}

  @Get()
  async list() {
    return this.viral.list();
  }

  @Get('phrases')
  async phrases() {
    return this.viral.phrases();
  }

  /** 粘贴文案直接拆解 */
  @Post('text')
  async createText(@Body() dto: CreateViralTextDto) {
    return this.viral.createText(dto);
  }

  /** 上传视频：抽音频 → 转写 → 拆解 */
  @Post('video')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, callback) => {
          const base = process.env.LOCAL_STORAGE_DIR || join(process.cwd(), 'data', 'uploads');
          const dir = join(base, 'viral');
          try {
            mkdirSync(dir, { recursive: true });
            callback(null, dir);
          } catch (error) {
            callback(error as Error, dir);
          }
        },
        filename: (_req, file, callback) => {
          callback(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`);
        },
      }),
      limits: { fileSize: 300 * 1024 * 1024 },
      fileFilter: (_req, file, callback) => {
        const ext = extname(file.originalname).toLowerCase();
        if (!ALLOWED_VIDEO.has(ext)) {
          callback(new Error('只支持常见视频格式：mp4 / mov / m4v / webm / mkv / avi / flv / wmv'), false);
          return;
        }
        callback(null, true);
      },
    }),
  )
  async createVideo(
    @UploadedFile() file: { path: string; originalname: string; size: number },
    @Body() dto: CreateViralVideoDto,
  ) {
    return this.viral.createVideo(file, dto);
  }

  /** 从自己的脚本一键拆解 */
  @Post('from-script')
  async fromScript(@Body() dto: FromScriptDto) {
    return this.viral.createFromScript(dto.scriptId);
  }

  @Get(':id')
  async getById(@Param('id') id: string) {
    return this.viral.getById(id);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateViralWorkDto) {
    return this.viral.update(id, dto);
  }

  @Post(':id/apply-to-method')
  async applyToMethod(@Param('id') id: string, @Body() dto: ApplyMethodDto) {
    return this.viral.applyToMethod(id, dto);
  }

  @Post(':id/analyze')
  async analyze(@Param('id') id: string) {
    return this.viral.analyze(id);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return this.viral.remove(id);
  }
}
