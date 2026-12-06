import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type AsrProvider = 'deepseek' | 'doubao';

export interface AsrSettings {
  provider: AsrProvider;
  doubao: {
    apiKey: string;
    resourceId: string;
  };
  tos: {
    accessKeyId: string;
    accessKeySecret: string;
    bucket: string;
    region: string;
    endpoint: string;
  };
}

const DEFAULTS: AsrSettings = {
  provider: 'deepseek',
  doubao: { apiKey: '', resourceId: 'volc.seedasr.auc' },
  tos: { accessKeyId: '', accessKeySecret: '', bucket: '', region: 'cn-beijing', endpoint: 'tos-cn-beijing.volces.com' },
};

@Injectable()
export class AsrSettingsService {
  private readonly file = join(process.cwd(), 'data', 'asr-settings.json');
  private readonly stored: Partial<AsrSettings> = this.read();

  private read(): Partial<AsrSettings> {
    if (!existsSync(this.file)) return {};
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as Partial<AsrSettings>;
    } catch {
      throw new Error('本机转写配置无法读取，请检查 data/asr-settings.json。');
    }
  }

  current(): AsrSettings {
    return {
      provider: this.stored.provider === 'doubao' ? 'doubao' : 'deepseek',
      doubao: { ...DEFAULTS.doubao, ...(this.stored.doubao ?? {}) },
      tos: { ...DEFAULTS.tos, ...(this.stored.tos ?? {}) },
    };
  }

  /** 给前端看的脱敏状态 */
  status() {
    const c = this.current();
    return {
      provider: c.provider,
      doubao: {
        hasApiKey: Boolean(c.doubao.apiKey),
        keyHint: c.doubao.apiKey ? this.mask(c.doubao.apiKey) : '未配置',
        resourceId: c.doubao.resourceId,
      },
      tos: {
        bucket: c.tos.bucket,
        region: c.tos.region,
        endpoint: c.tos.endpoint,
        hasKeys: Boolean(c.tos.accessKeyId && c.tos.accessKeySecret),
      },
      ready: this.isDoubaoReady(c),
    };
  }

  isDoubaoReady(settings: AsrSettings = this.current()): boolean {
    return Boolean(
      settings.doubao.apiKey &&
        settings.tos.accessKeyId &&
        settings.tos.accessKeySecret &&
        settings.tos.bucket &&
        settings.tos.region &&
        settings.tos.endpoint,
    );
  }

  save(input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('配置格式不正确');
    }
    const body = input as Record<string, unknown>;
    const current = this.current();

    const provider = body.provider === 'doubao' ? 'doubao' : body.provider === 'deepseek' ? 'deepseek' : current.provider;

    const doubaoInput = (body.doubao ?? {}) as Record<string, unknown>;
    const tosInput = (body.tos ?? {}) as Record<string, unknown>;

    const doubaoApiKey = this.text(doubaoInput.apiKey, '豆包 API Key', 4096) || current.doubao.apiKey;
    const resourceId = this.text(doubaoInput.resourceId, '资源 ID', 100) || current.doubao.resourceId;

    const tos = {
      accessKeyId: this.text(tosInput.accessKeyId, 'TOS Access Key ID', 200) || current.tos.accessKeyId,
      accessKeySecret:
        this.text(tosInput.accessKeySecret, 'TOS Secret Access Key', 500) || current.tos.accessKeySecret,
      bucket: this.text(tosInput.bucket, 'Bucket', 100) || current.tos.bucket,
      region: this.text(tosInput.region, 'Region', 50) || current.tos.region,
      endpoint: this.text(tosInput.endpoint, 'Endpoint', 200) || current.tos.endpoint,
    };

    const next: AsrSettings = {
      provider,
      doubao: { apiKey: doubaoApiKey, resourceId },
      tos,
    };

    if (provider === 'doubao' && !this.isDoubaoReady(next)) {
      throw new BadRequestException('切换到豆包前，请先填齐豆包 API Key 和 TOS 配置');
    }

    try {
      mkdirSync(join(process.cwd(), 'data'), { recursive: true });
      writeFileSync(this.file + '.tmp', JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
      renameSync(this.file + '.tmp', this.file);
    } catch {
      throw new ServiceUnavailableException('无法保存本机转写配置，请检查目录权限');
    }

    Object.assign(this.stored, next);
    return this.status();
  }

  private text(value: unknown, label: string, max: number): string {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') throw new BadRequestException(`${label} 必须是文字`);
    const trimmed = value.trim();
    if (/[\r\n]/.test(trimmed)) throw new BadRequestException(`${label} 不能包含换行`);
    if (trimmed.length > max) throw new BadRequestException(`${label} 过长`);
    return trimmed;
  }

  private mask(value: string): string {
    if (value.length <= 8) return '****';
    return `${value.slice(0, 4)}****${value.slice(-4)}`;
  }
}
