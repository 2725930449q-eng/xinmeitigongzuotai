import type { ClientKbSummary } from './api.interface';

export const MAX_MATERIAL_CHARS = 60000;
export const MAX_NOTES_CHARS = 30000;
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

/** Runtime validation shared by manual confirmation and the dedicated AI contract. No coercion/truncation. */
export function validateClientKbSummary(value: unknown): ClientKbSummary {
  const fail = (field: string): never => { throw new Error(`客户知识库格式无效：${field}`); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('summary');
  const v = value as Record<string, unknown>;
  for (const key of ['overview', 'business', 'targets', 'keyInfo']) if (typeof v[key] !== 'string') fail(key);
  if (!Array.isArray(v.todoList) || v.todoList.length > 100) fail('todoList');
  const todoList = (v.todoList as unknown[]).map((item) => {
    const t = item as Record<string, unknown>;
    if (!t || typeof t.item !== 'string' || !t.item.trim() || !['高', '中', '低'].includes(t.priority as string)) fail('todoList.item/priority');
    return { item: t.item as string, priority: t.priority as string };
  });
  if (!Array.isArray(v.categories) || !v.categories.length || v.categories.length > 50) fail('categories（需1-50个分类）');
  const titles = new Set<string>();
  const categories = (v.categories as unknown[]).map((item) => {
    const c = item as Record<string, unknown>;
    if (!c || typeof c.title !== 'string' || !c.title.trim() || c.title.length > 100 || /[\r\n]/.test(c.title) || typeof c.content !== 'string' || !c.content.trim()) fail('categories.title/content');
    const title = (c.title as string).trim();
    if (titles.has(title)) fail('分类标题重复');
    titles.add(title);
    return { title, content: c.content as string };
  });
  if (v.sources !== undefined && (!Array.isArray(v.sources) || v.sources.length > 500 || v.sources.some((s) => typeof s !== 'string' || !s.trim() || s.length > 500))) fail('sources');
  const summary: ClientKbSummary = { overview: v.overview as string, business: v.business as string, targets: v.targets as string, keyInfo: v.keyInfo as string, todoList, categories, ...(v.sources !== undefined ? { sources: v.sources as string[] } : {}) };
  if (JSON.stringify(summary).length > MAX_MATERIAL_CHARS) fail(`总长度超过${MAX_MATERIAL_CHARS}字符，请分批整理`);
  return summary;
}

export function knowledgeMarkdown(summary: ClientKbSummary): string {
  return ['# 客户资料整理', ...summary.categories!.map(c => `## ${c.title}\n\n${c.content}`), '## 兼容摘要', `### 客户概览\n${summary.overview}`, `### 业务与产品\n${summary.business}`, `### 目标与诉求\n${summary.targets}`, `### 关键信息\n${summary.keyInfo}`, '## 待补充项', ...summary.todoList.map(t => `- [${t.priority}] ${t.item}`), '## 来源', ...(summary.sources ?? []).map(s => `- ${s}`)].join('\n\n') + '\n';
}
