import { Injectable, Inject, Logger } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { feishuConfig } from '@server/database/schema';
import { eq } from 'drizzle-orm';
import type {
  FeishuConfigResponse,
  FeishuConnectionTestResponse,
} from '@shared/api.interface';
import type { FeishuConfigUpdateDto } from './feishu-config.dto';
import { FeishuApiService } from './feishu-api.service';

@Injectable()
export class FeishuConfigService {
  private readonly logger = new Logger(FeishuConfigService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly feishuApiService: FeishuApiService,
  ) {}

  async getConfig(): Promise<FeishuConfigResponse> {
    const results = await this.db.select().from(feishuConfig).limit(1);
    if (results.length === 0) {
      return { isConfigured: false };
    }
    const config = results[0];
    return {
      isConfigured: config.isConfigured,
      appId: config.appId,
      baseToken: config.baseToken,
      appSecretSaved: !!config.appSecret,
    };
  }

  async saveConfig(dto: FeishuConfigUpdateDto): Promise<FeishuConfigResponse> {
    const trimmedAppId = dto.appId.trim();
    const trimmedAppSecret = dto.appSecret.trim();
    const trimmedBaseToken = dto.baseToken.trim();

    const results = await this.db.select().from(feishuConfig).limit(1);

    if (results.length > 0) {
      const existing = results[0];
      const patch: {
        appId: string;
        appSecret?: string;
        baseToken: string;
        isConfigured: boolean;
      } = {
        appId: trimmedAppId,
        baseToken: trimmedBaseToken,
        isConfigured: true,
      };
      if (trimmedAppSecret) {
        patch.appSecret = trimmedAppSecret;
      }
      await this.db
        .update(feishuConfig)
        .set(patch)
        .where(eq(feishuConfig.id, existing.id));
    } else {
      await this.db.insert(feishuConfig).values({
        appId: trimmedAppId,
        appSecret: trimmedAppSecret,
        baseToken: trimmedBaseToken,
        isConfigured: true,
      });
    }

    return {
      isConfigured: true,
      appId: trimmedAppId,
      baseToken: trimmedBaseToken,
      appSecretSaved: true,
    };
  }

  async testConnection(): Promise<FeishuConnectionTestResponse> {
    const configResult = await this.getConfig();
    if (!configResult.isConfigured) {
      return {
        success: false,
        message: '请先保存飞书配置后再测试连接',
        tables: [],
      };
    }

    const tokenResult = await this.feishuApiService.testConnection();
    if (!tokenResult.success) {
      return {
        success: false,
        message: tokenResult.message,
        tables: [],
      };
    }

    let tables: string[] = [];
    try {
      const tableList = await this.feishuApiService.listBitableTables();
      tables = tableList.map((t) => `${t.name} (${t.tableId})`);
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);
      return {
        success: true,
        message: `${tokenResult.message}，但读取多维表格列表失败: ${errMsg}。请确认应用已被添加为「良策知识库」Base 的协作者。`,
        tables: [],
      };
    }

    return {
      success: true,
      message: `${tokenResult.message}，已读取到 ${tables.length} 个数据表`,
      tables,
    };
  }
}
