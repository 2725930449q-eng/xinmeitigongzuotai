/**
 * 平台无关的第三方知识库同步接口定义。
 *
 * 当前工作台默认停用一切外部同步，本文件只定义未来接入时的能力边界，
 * 不包含任何厂商 SDK、凭据、接口地址或自动同步策略。未来重新启用时，
 * 必须由用户明确授权，并支持按客户、业务类型、附件范围自主选择。
 */
export type ExternalKbSyncScope = 'client' | 'account';

export type ExternalKbAttachmentScope = 'none' | 'all' | 'selected';

/** 单次同步的选择范围（默认不同步，调用方必须显式传入） */
export interface ExternalKbSyncSelection {
  clientIds?: string[];
  accountIds?: string[];
  businessTypes?: string[];
  attachmentScope: ExternalKbAttachmentScope;
  attachmentFileNames?: string[];
}

export interface ExternalKbAttachmentPayload {
  fileName: string;
  fileType: string;
  fileSize: number;
  /** 由调用方按需读取本地文件，适配器不得主动扫描业务目录 */
  read: () => Promise<Uint8Array>;
}

export interface ExternalKbSyncPayload {
  scope: ExternalKbSyncScope;
  sourceId: string;
  title: string;
  /** 已在本地生成并保存的知识库摘要（Markdown/纯文本） */
  summaryText: string;
  /** 结构化字段映射，键为平台无关的业务字段名 */
  fields: Record<string, string>;
  attachments: ExternalKbAttachmentPayload[];
  selection: ExternalKbSyncSelection;
}

export interface ExternalKbAttachmentSyncResult {
  fileName: string;
  status: 'uploaded' | 'failed' | 'skipped';
  remoteToken?: string;
  reason?: string;
}

export interface ExternalKbSyncResult {
  success: boolean;
  providerId: string;
  operation: 'created' | 'updated' | 'dry-run';
  externalRecordId?: string;
  attachments: ExternalKbAttachmentSyncResult[];
  message?: string;
}

export interface ExternalKbSyncPolicy {
  enabled: boolean;
  /** 默认关闭；重新启用必须由用户显式确认授权 */
  requireExplicitAuthorization: boolean;
  allowedScopes: ExternalKbSyncScope[];
  defaultSelection: ExternalKbSyncSelection;
}

export const DEFAULT_EXTERNAL_KB_SYNC_POLICY: ExternalKbSyncPolicy = {
  enabled: false,
  requireExplicitAuthorization: true,
  allowedScopes: [],
  defaultSelection: { attachmentScope: 'none' },
};

/** 适配器实现契约：业务代码只依赖此接口，不直接依赖任何第三方 SDK */
export interface ExternalKbSyncProvider {
  readonly id: string;
  readonly displayName: string;
  sync(payload: ExternalKbSyncPayload): Promise<ExternalKbSyncResult>;
  testConnection?(): Promise<{ success: boolean; message: string }>;
}
