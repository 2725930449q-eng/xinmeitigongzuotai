import { Injectable, Inject, Logger } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { feishuConfig } from '@server/database/schema';
import * as lark from '@larksuiteoapi/node-sdk';

export interface BitableRecord {
  recordId: string;
  fields: Record<string, unknown>;
}

export interface BitableSearchResult {
  items: BitableRecord[];
  hasMore: boolean;
  total?: number;
}

@Injectable()
export class FeishuApiService {
  private readonly logger = new Logger(FeishuApiService.name);
  private client: lark.Client | null = null;
  private lastConfigKey = '';

  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  private async getClient(): Promise<lark.Client> {
    const config = await this.getConfig();
    if (!config) {
      throw new Error('飞书配置尚未完成，请先在设置页配置 App ID 和 App Secret');
    }
    const configKey = `${config.appId}:${config.appSecret}`;
    if (this.client && this.lastConfigKey === configKey) {
      return this.client;
    }
    this.client = new lark.Client({
      appId: config.appId,
      appSecret: config.appSecret,
      appType: lark.AppType.SelfBuild,
      domain: lark.Domain.Feishu,
    });
    this.lastConfigKey = configKey;
    return this.client;
  }

  private async getConfig(): Promise<{ appId: string; appSecret: string; baseToken: string } | null> {
    const results = await this.db.select().from(feishuConfig).limit(1);
    if (results.length === 0 || !results[0].isConfigured) {
      return null;
    }
    const c = results[0];
    return {
      appId: c.appId.trim(),
      appSecret: c.appSecret.trim(),
      baseToken: c.baseToken.trim(),
    };
  }

  async getBaseToken(): Promise<string> {
    const config = await this.getConfig();
    if (!config) {
      throw new Error('飞书配置尚未完成');
    }
    return config.baseToken;
  }

  async testConnection(): Promise<{ success: boolean; message: string; appName?: string }> {
    try {
      await this.listBitableTables();
      return {
        success: true,
        message: '飞书应用连接成功，多维表格可正常访问',
      };
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);
      if (errMsg.includes('99991672') || errMsg.includes('Permission')) {
        return {
          success: false,
          message: `${errMsg}。请在飞书开发者后台申请 bitable:app 权限，并将「良策知识库」多维表格分享给该应用（添加文档应用）。`,
        };
      }
      if (errMsg.includes('99991671') || errMsg.includes('invalid') || errMsg.includes('10003')) {
        return {
          success: false,
          message: `凭据无效: ${errMsg}。请检查 App ID 和 App Secret 是否正确。`,
        };
      }
      return {
        success: false,
        message: `连接测试失败: ${errMsg}`,
      };
    }
  }

  async listBitableTables(): Promise<{ tableId: string; name: string }[]> {
    const client = await this.getClient();
    const baseToken = await this.getBaseToken();
    const res = await client.bitable.appTable.list({
      path: { app_token: baseToken },
      params: { page_size: 100 },
    });
    if (res.code !== 0) {
      throw new Error(`获取多维表格列表失败 [${res.code}]: ${res.msg}`);
    }
    return (res.data?.items ?? []).map((t: { table_id: string; name: string }) => ({
      tableId: t.table_id,
      name: t.name,
    }));
  }

  async listBitableFields(tableId: string): Promise<Array<{ fieldId: string; fieldName: string; type: number; isPrimary: boolean; property?: unknown }>> {
    const client = await this.getClient();
    const baseToken = await this.getBaseToken();
    const res = await client.bitable.appTableField.list({
      path: { app_token: baseToken, table_id: tableId },
      params: { page_size: 100 },
    });
    if (res.code !== 0) {
      throw new Error(`获取字段列表失败 [${res.code}]: ${res.msg}`);
    }
    return (res.data?.items ?? []).map((f: { field_id: string; field_name: string; type: number; is_primary: boolean; property?: unknown }) => ({
      fieldId: f.field_id,
      fieldName: f.field_name,
      type: f.type,
      isPrimary: f.is_primary,
      property: f.property,
    }));
  }

  async searchBitableRecords(
    tableId: string,
    filter?: {
      conjunction: 'and' | 'or';
      conditions: Array<{ field_name: string; operator: string; value?: string[] }>;
    },
    fieldNames?: string[],
    pageSize = 20,
  ): Promise<BitableSearchResult> {
    const client = await this.getClient();
    const baseToken = await this.getBaseToken();
    const res = await client.bitable.appTableRecord.search({
      path: { app_token: baseToken, table_id: tableId },
      params: { page_size: pageSize },
      data: {
        ...(fieldNames && fieldNames.length > 0 ? { field_names: fieldNames } : {}),
        ...(filter ? { filter: filter as { conjunction: 'and' | 'or'; conditions?: Array<{ field_name: string; operator: 'is'; value?: string[] }> } } : {}),
      },
    });
    if (res.code !== 0) {
      throw new Error(`查询多维表格记录失败 [${res.code}]: ${res.msg}`);
    }
    return {
      items: (res.data?.items ?? []).map((item: { record_id: string; fields: Record<string, unknown> }) => ({
        recordId: item.record_id,
        fields: item.fields,
      })),
      hasMore: res.data?.has_more ?? false,
      total: res.data?.total,
    };
  }

  async createBitableRecord(tableId: string, fields: Record<string, unknown>): Promise<string> {
    const client = await this.getClient();
    const baseToken = await this.getBaseToken();
    const res = await client.bitable.appTableRecord.create({
      path: { app_token: baseToken, table_id: tableId },
      data: { fields },
    });
    if (res.code !== 0) {
      throw new Error(`创建多维表格记录失败 [${res.code}]: ${res.msg}`);
    }
    return res.data?.record?.record_id ?? '';
  }

  async updateBitableRecord(tableId: string, recordId: string, fields: Record<string, unknown>): Promise<void> {
    const client = await this.getClient();
    const baseToken = await this.getBaseToken();
    const res = await client.bitable.appTableRecord.update({
      path: { app_token: baseToken, table_id: tableId, record_id: recordId },
      data: { fields },
    });
    if (res.code !== 0) {
      throw new Error(`更新多维表格记录失败 [${res.code}]: ${res.msg}`);
    }
  }

  async uploadFileToBitable(
    tableId: string,
    fieldName: string,
    fileName: string,
    fileSize: number,
    fileContent: Buffer,
    fileType: string,
  ): Promise<string> {
    const client = await this.getClient();
    const baseToken = await this.getBaseToken();

    const uploadResult = await client.drive.media.uploadAll({
      data: {
        file_name: fileName,
        parent_type: 'bitable_file',
        parent_node: baseToken,
        size: fileSize,
        file: fileContent,
      },
    });

    const fileToken = uploadResult.file_token;
    if (!fileToken) {
      throw new Error('上传文件失败: 未获取到 file_token');
    }
    return fileToken;
  }

  async findRecordByPrimaryField(tableId: string, primaryFieldName: string, value: string): Promise<BitableRecord | null> {
    const result = await this.searchBitableRecords(
      tableId,
      {
        conjunction: 'and',
        conditions: [{ field_name: primaryFieldName, operator: 'is', value: [value] }],
      },
      undefined,
      1,
    );
    return result.items.length > 0 ? result.items[0] : null;
  }
}
