import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Inject } from '@nestjs/common';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { DRIZZLE_DATABASE } from '@lark-apaas/fullstack-nestjs-core';
import { sql } from 'drizzle-orm';

export interface ApiConfigView {
  provider: string;
  baseUrl: string;
  tokenMasked: string;
  hasToken: boolean;
}

import { reviewApiConfig } from '@server/database/schema';

@Injectable()
export class ReviewApiConfigService {
  private readonly logger = new Logger(ReviewApiConfigService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  async get(): Promise<ApiConfigView> {
    const rows = await this.db.select().from(reviewApiConfig).limit(1);
    const row = rows[0];
    const token = row?.token ?? '';
    return {
      provider: row?.provider ?? 'guaikei',
      baseUrl: row?.baseUrl || 'https://www.guaikei.com',
      tokenMasked: token ? `${token.slice(0, 4)}****${token.slice(-4)}` : '',
      hasToken: Boolean(token),
    };
  }

  /** 内部使用：拿到明文配置。 */
  async getRaw(): Promise<{ baseUrl: string; token: string; provider: string }> {
    const rows = await this.db.select().from(reviewApiConfig).limit(1);
    const row = rows[0];
    return {
      baseUrl: ((row?.baseUrl ?? '').trim() || 'https://www.guaikei.com').replace(/\/+$/, ''),
      token: (row?.token ?? '').trim(),
      provider: row?.provider ?? 'guaikei',
    };
  }

  async save(input: { baseUrl?: string; token?: string }): Promise<ApiConfigView> {
    const baseUrl = (input.baseUrl ?? '').trim().replace(/\/+$/, '');
    const token = (input.token ?? '').trim();

    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
      throw new BadRequestException('接口地址需要以 http:// 或 https:// 开头');
    }

    const rows = await this.db.select({ id: reviewApiConfig.id }).from(reviewApiConfig).limit(1);
    if (rows.length === 0) {
      await this.db.insert(reviewApiConfig).values({ baseUrl, token });
    } else {
      const patch: Record<string, unknown> = { baseUrl, updatedAt: new Date() };
      // 前端留空表示"不修改"，避免每次保存都要重新粘贴 token
      if (token) patch.token = token;
      await this.db.update(reviewApiConfig).set(patch).where(eq(reviewApiConfig.id, rows[0].id));
    }
    return this.get();
  }

  /** 连通性检查：打真实端点，看鉴权是否有效（不创建任务、不消耗采集）。 */
  async ping(): Promise<{ ok: boolean; status?: number; message: string }> {
    const { baseUrl, token } = await this.getRaw();
    if (!baseUrl) return { ok: false, message: '还没有填写接口地址' };
    if (!token) return { ok: false, message: '还没有填写 API 密钥' };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const query = new URLSearchParams({ url: '', limit: '1', _: String(Date.now()) });
      const res = await fetch(`${baseUrl}/api/douyin/post/info?${query.toString()}`, {
        method: 'GET',
        headers: { TOKEN: token, Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const text = await res.text();
      let errcode: number | undefined;
      try {
        errcode = (JSON.parse(text) as { errcode?: number }).errcode;
      } catch {
        errcode = undefined;
      }

      if (res.status === 404) {
        return { ok: false, status: 404, message: '接口地址不对（404）' };
      }
      if (errcode === 401 || errcode === 403) {
        return { ok: false, status: res.status, message: '接口可达，但密钥无效' };
      }
      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          message: `连接成功（errcode=${errcode ?? '无'}）`,
        };
      }
      return { ok: false, status: res.status, message: `接口返回 HTTP ${res.status}` };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`接口连通性检查失败: ${message}`);
      return { ok: false, message: `连接失败：${message}` };
    }
  }
}
