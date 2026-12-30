/**
 * 客户级 + 账号级双层合规与品牌禁忌合并工具。
 *
 * 规则：
 * - 按换行、中英文逗号、分号、顿号拆词并保序去重（忽略“无/暂无/没有/none”等占位值）
 * - 同时保留结构化分组文本（供方案只读引用与提示词注入）和扁平合并字符串（供合规扫描）
 */

const EMPTY_PLACEHOLDER_RE = /^(无|暂无|没有|无特殊要求|无禁忌|none|n\/a|-)$/i;

export function normalizeComplianceText(raw?: string | null): string {
  const text = String(raw ?? '').trim();
  if (!text || EMPTY_PLACEHOLDER_RE.test(text)) return '';
  return text;
}

export function splitComplianceItems(raw?: string | null): string[] {
  const text = normalizeComplianceText(raw);
  if (!text) return [];
  return text
    .split(/[\n\r,，、;；。｜|]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && !EMPTY_PLACEHOLDER_RE.test(item));
}

/** 合并客户级 + 账号级禁忌为去重字符串（供 scanCompliance / 提示词统一使用） */
export function mergeComplianceTaboos(
  clientTaboos?: string | null,
  accountTaboos?: string | null,
): string {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const part of [clientTaboos, accountTaboos]) {
    for (const item of splitComplianceItems(part)) {
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  return merged.join('、');
}

export interface ComplianceRedlineInfo {
  clientComplianceTaboos: string;
  accountComplianceTaboos: string;
  merged: string;
}

export function buildComplianceRedlineInfo(
  clientTaboos?: string | null,
  accountTaboos?: string | null,
): ComplianceRedlineInfo {
  const c = normalizeComplianceText(clientTaboos);
  const a = normalizeComplianceText(accountTaboos);
  return {
    clientComplianceTaboos: c,
    accountComplianceTaboos: a,
    merged: mergeComplianceTaboos(c, a),
  };
}

/** 生成方案/提示词只读附注文本（禁止 AI 编造或改写） */
export function formatComplianceRedlineBlock(
  clientTaboos?: string | null,
  accountTaboos?: string | null,
): string {
  const info = buildComplianceRedlineInfo(clientTaboos, accountTaboos);
  const lines = ['【合规与品牌禁忌红线（只读自动引用，来自客户档案与账号档案，禁止编造或双写编辑）】'];
  lines.push(`- 客户级合规禁忌：${info.clientComplianceTaboos || '（暂未在客户档案填写）'}`);
  lines.push(`- 账号级合规禁忌：${info.accountComplianceTaboos || '（暂未在账号档案填写）'}`);
  return lines.join('\n');
}
