import type {
  AiPermissionMode,
  AiPermissionRequest,
} from '@shared/api.interface';

/**
 * 良策AI助手读取权限（后端实际执行）：
 * - basic     基础：读取内部业务信息前需授权（本次查询 / 本次会话）
 * - advanced  高级：普通业务信息直接读；重要隐私与敏感商业资料需授权
 * - open_max  开放MAX：有权访问的业务资料直接读，无需重复授权
 * 三种模式均不可读取/输出 API 密钥、账号密码、登录凭据/会话令牌、数据库连接凭据、其他项目资料。
 */
export const PERMISSION_MODES: AiPermissionMode[] = ['basic', 'advanced', 'open_max'];
export const DEFAULT_PERMISSION_MODE: AiPermissionMode = 'advanced';

export const GRANT_BASIC_READ = 'basic_read';
export const GRANT_SENSITIVE_CLIENT = 'sensitive_client';
export const GRANT_SENSITIVE_PERSONA = 'sensitive_persona';

export type GrantScope = 'this_query' | 'this_session';

export interface PermissionContext {
  mode: AiPermissionMode;
  /** 当前有效授权 key 集合（只包含与当前模式匹配且未过期/未撤销的授权） */
  grants: Set<string>;
}

export function isPermissionMode(value: unknown): value is AiPermissionMode {
  return typeof value === 'string' && (PERMISSION_MODES as string[]).includes(value);
}

export function modeRank(mode: AiPermissionMode): number {
  if (mode === 'open_max') return 3;
  if (mode === 'advanced') return 2;
  return 1;
}

/** 客户端敏感字段（重要商业资料/个人联系信息）：高级模式下需授权 */
export const SENSITIVE_CLIENT_FIELDS = ['budgetResources', 'contactPerson', 'clientThoughts'] as const;
export const SENSITIVE_CLIENT_FIELD_LABELS: Record<string, string> = {
  budgetResources: '预算与资源',
  contactPerson: '对接人',
  clientThoughts: '客户想法',
};

/** 高级模式普通业务信息可直接读取；基础模式必须先授权 */
export function needsBasicGrant(ctx: PermissionContext): boolean {
  return ctx.mode === 'basic' && !ctx.grants.has(GRANT_BASIC_READ);
}

/** 高级模式下：客户项目敏感资料（预算/对接人/客户想法）默认需授权；开放MAX与已授权时放行 */
export function hasSensitiveGrant(ctx: PermissionContext, key: string): boolean {
  return ctx.mode === 'open_max' || ctx.grants.has(key);
}

export function basicReadRequest(): AiPermissionRequest {
  return {
    key: GRANT_BASIC_READ,
    scope: 'basic_read',
    label: '读取内部业务信息',
    reason: '当前为基础权限模式，读取客户项目、账号档案、选题、脚本、发布等内部业务信息前需要你的授权。',
    allows: ['this_query', 'this_session'],
  };
}

export function sensitiveClientRequest(detail?: string): AiPermissionRequest {
  return {
    key: GRANT_SENSITIVE_CLIENT,
    scope: 'sensitive_read',
    label: '读取重要商业资料',
    reason: `以下内容属于重要商业资料或联系人信息，需授权后才能读取${detail ? `：${detail}` : '（预算与资源、对接人、客户想法）。'}`,
    allows: ['this_query', 'this_session'],
  };
}

export function sensitivePersonaRequest(detail?: string): AiPermissionRequest {
  return {
    key: GRANT_SENSITIVE_PERSONA,
    scope: 'sensitive_read',
    label: '读取人物志私密内容',
    reason: `人物志的原始事件、原话与私密资料属于重要隐私，需授权后才能读取${detail ? `（${detail}）` : ''}。`,
    allows: ['this_query', 'this_session'],
  };
}

/** 当前模式下该授权 key 是否需要用户授权 */
export function requiresGrant(ctx: PermissionContext, key: string): boolean {
  if (ctx.mode === 'open_max') return false;
  return !ctx.grants.has(key);
}

/**
 * 模型上下文中历史消息按当前权限降级：高权限下生成的消息在低权限下不回放。
 * 返回 null 表示可直接原样使用；否则返回替换后的文本。
 */
export function redactHistoryForMode(
  content: string,
  meta: { mode?: AiPermissionMode; usedSensitive?: boolean } | undefined,
  currentMode: AiPermissionMode,
  sensitiveGranted: boolean,
): string | null {
  const prevMode = meta?.mode ?? 'advanced';
  if (modeRank(prevMode) > modeRank(currentMode)) {
    return '【此前的回答是在更高的读取权限下生成的，当前权限模式不可回放其内容，已省略。如需了解请重新提问。】';
  }
  if (meta?.usedSensitive && currentMode !== 'open_max' && !sensitiveGranted) {
    return '【此前的回答包含已授权读取的敏感资料，当前权限下不再回放，已省略。如需了解请重新提问并授权。】';
  }
  return null;
}

/** 脱敏：把疑似密钥/凭据内容替换掉（工具输出与联网搜索词的最后一道防线） */
const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._\-]{16,}\b/gi,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bpostgres(?:ql)?:\/\/[^\s"']+/gi,
  /\b(?:api[_-]?key|password|passwd|secret|token)\s*[:=]\s*["']?[A-Za-z0-9._\-]{8,}/gi,
];

export function redactSecrets(text: string): string {
  let out = String(text ?? '');
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, '[已脱敏凭据]');
  }
  return out;
}

export function assertNoSecretLeak(text: string): string {
  return redactSecrets(text);
}
