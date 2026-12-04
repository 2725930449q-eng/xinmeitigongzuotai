/** 脚本分段读取：脚本正文用【标题】【正文】【标签】【剪映指令】分段。 */

export const SCRIPT_SECTIONS = {
  title: '标题',
  body: '正文',
  tags: '标签',
  jianying: '剪映指令',
} as const;

/**
 * 取出某个分段的内容。
 * 兼容老脚本：没有【剪映指令】段时返回空字符串。
 */
export function extractScriptSection(content: string | null | undefined, name: string): string {
  if (!content) return '';
  const pattern = new RegExp(`【${name}】([\\s\\S]*?)(?=\\n?【[^】]+】|$)`);
  const match = content.match(pattern);
  return (match?.[1] ?? '').trim();
}

/** 是否有剪映指令段 */
export function hasJianyingInstruction(content: string | null | undefined): boolean {
  return extractScriptSection(content, SCRIPT_SECTIONS.jianying).length > 0;
}
