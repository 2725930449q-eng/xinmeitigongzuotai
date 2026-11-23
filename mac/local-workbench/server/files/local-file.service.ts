import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, normalize, relative } from 'node:path';
import { Readable } from 'node:stream';

interface UploadOptions {
  fileName: string;
  contentType?: string;
}

/** 单人模式文件存储：将附件保存到项目外的本地 data/uploads 目录。 */
@Injectable()
export class LocalFileService {
  private readonly root = normalize(
    process.env.LOCAL_STORAGE_DIR || join(process.cwd(), 'data', 'uploads'),
  );

  async upload(buffer: Buffer, options: UploadOptions) {
    const safeName = options.fileName.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
    const filePath = join(randomUUID(), safeName);
    const absolutePath = this.resolveInsideRoot(filePath);
    await mkdir(join(absolutePath, '..'), { recursive: true });
    await writeFile(absolutePath, buffer);
    return {
      filePath,
      bucketID: 'local',
      downloadURL: this.publicUrl(filePath),
    };
  }

  from(_bucketId: string) {
    return this;
  }

  download(filePath: string) {
    const absolutePath = this.resolveInsideRoot(filePath);
    return {
      asStream: async () => ({
        content: createReadStream(absolutePath),
      }),
    };
  }

  async createSignedUrl(filePath: string, _expiresInSeconds = 3600) {
    return this.publicUrl(filePath);
  }

  private resolveInsideRoot(filePath: string): string {
    const candidate = normalize(join(this.root, filePath));
    const rel = relative(this.root, candidate);
    if (rel.startsWith('..') || rel.includes(`..${'\\'}`) || rel.includes(`..${'/'}`)) {
      throw new Error('非法文件路径');
    }
    return candidate;
  }

  private publicUrl(filePath: string): string {
    const encoded = filePath
      .split(/[\\/]/)
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return `${process.env.LOCAL_PUBLIC_BASE_URL || 'http://127.0.0.1:3000'}/local-files/${encoded}`;
  }
}
