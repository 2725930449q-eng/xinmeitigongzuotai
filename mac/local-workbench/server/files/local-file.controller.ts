import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { readFile, unlink } from 'node:fs/promises';
import { LocalFileService } from './local-file.service';

interface LocalUploadedFile {
  path?: string;
  buffer?: Buffer;
  originalname: string;
  mimetype: string;
}

@Controller('api/local-files')
export class LocalFileController {
  constructor(private readonly localFileService: LocalFileService) {}

  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1 } }))
  async upload(@UploadedFile() file?: LocalUploadedFile) {
    if (!file || !file.originalname || (!Buffer.isBuffer(file.buffer) && !file.path)) {
      throw new BadRequestException('缺少上传文件');
    }

    try {
      const result = await this.localFileService.upload(
        // Multer 默认使用内存存储，buffer 是正常的上传结果；仅磁盘存储才有 path。
        file.buffer ?? await readFile(file.path!),
        {
          fileName: file.originalname,
          contentType: file.mimetype,
        },
      );

      return {
        download_url: result.downloadURL,
        file_path: result.filePath,
        bucket_id: result.bucketID,
      };
    } finally {
      if (file.path) await unlink(file.path).catch(() => undefined);
    }
  }
}
