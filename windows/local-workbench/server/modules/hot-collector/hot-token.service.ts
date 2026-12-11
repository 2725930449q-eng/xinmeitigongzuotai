import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 采集端令牌：首次启动自动生成，保存在 data/hot-collector-token.txt。
 * 采集端用它调用 /openapi/hot-* 接口。
 */
@Injectable()
export class HotTokenService {
  private readonly logger = new Logger(HotTokenService.name);
  private cached: string | null = null;

  private file(): string {
    return join(process.cwd(), 'data', 'hot-collector-token.txt');
  }

  getToken(): string {
    if (this.cached) return this.cached;
    const file = this.file();
    if (existsSync(file)) {
      this.cached = readFileSync(file, 'utf8').trim();
      if (this.cached) return this.cached;
    }
    mkdirSync(join(process.cwd(), 'data'), { recursive: true });
    const token = randomBytes(24).toString('hex');
    writeFileSync(file, token, { encoding: 'utf8', mode: 0o600 });
    this.cached = token;
    this.logger.log('已生成采集端令牌：data/hot-collector-token.txt');
    return token;
  }

  verify(header?: string): void {
    const match = /^Bearer\s+(.+)$/i.exec(header || '');
    if (!match) throw new UnauthorizedException('缺少采集令牌');
    const expected = Buffer.from(this.getToken());
    const actual = Buffer.from(match[1].trim());
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new UnauthorizedException('采集令牌无效');
    }
  }
}
