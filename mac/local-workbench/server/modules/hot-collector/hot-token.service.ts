import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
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
    this.hardenPermissions(file);
    this.cached = token;
    this.logger.log('已生成采集端令牌：data/hot-collector-token.txt');
    return token;
  }

  /** 审计 A-13：Windows 上把文件 ACL 收紧到当前用户，其他账户不可读 */
  private hardenPermissions(file: string): void {
    try {
      if (process.platform === 'win32') {
        const user = process.env.USERNAME;
        if (!user) return;
        const account = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${user}` : user;
        spawnSync('icacls', [file, '/inheritance:r', '/grant:r', `${account}:R`], {
          windowsHide: true,
          timeout: 5000,
        });
      } else {
        chmodSync(file, 0o600);
      }
    } catch {
      this.logger.warn('令牌文件权限收紧失败，请手动检查 data/hot-collector-token.txt 的访问权限');
    }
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
