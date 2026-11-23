/**
 * Markdown 工具函数
 */

/**
 * 去除文本中的 Markdown 符号，返回纯文本
 * 用于卡片摘要预览等不需要渲染 Markdown 的场景
 */
export function stripMarkdown(text: string): string {
  if (!text) return '';

  let result = text;

  // 去掉代码块（```...```）
  result = result.replace(/```[\s\S]*?```/g, ' ');

  // 去掉行内代码 `code`
  result = result.replace(/`([^`]+)`/g, '$1');

  // 去掉加粗 **text** 和 __text__
  result = result.replace(/\*\*([^*]+)\*\*/g, '$1');
  result = result.replace(/__([^_]+)__/g, '$1');

  // 去掉斜体 *text* 和 _text_（注意不要误删列表符号）
  // 只处理单词内部或被文字包围的斜体
  result = result.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2');
  result = result.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1$2');

  // 去掉标题 # 符号
  result = result.replace(/^#{1,6}\s+/gm, '');

  // 去掉引用 > 符号
  result = result.replace(/^>\s?/gm, '');

  // 去掉表格分隔线（|---|---|）
  result = result.replace(/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/gm, '');

  // 去掉表格竖线（行首/行尾的 | 以及单元格分隔 |）
  // 保留单元格内容，用空格替换竖线
  result = result.replace(/^\|/gm, '');
  result = result.replace(/\|$/gm, '');
  result = result.replace(/\|/g, ' ');

  // 去掉无序列表符号（-、*、+）
  result = result.replace(/^[-*+]\s+/gm, '');

  // 去掉有序列表数字（1.、2.、10. 等）
  result = result.replace(/^\d+\.\s+/gm, '');

  // 去掉链接 [text](url) → text
  result = result.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  // 去掉图片 ![alt](url) → alt
  result = result.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');

  // 去掉水平线（---、***、___）
  result = result.replace(/^[-*_]{3,}\s*$/gm, '');

  // 合并多个连续空白为单个空格
  result = result.replace(/\s+/g, ' ');

  // 合并多个连续空行
  result = result.replace(/\n\s*\n\s*\n/g, '\n\n');

  return result.trim();
}

/**
 * 将行内 Markdown（加粗、斜体、行内代码、删除线）转换为 HTML
 * 用于 contentEditable 段落中展示简单的行内格式
 * 返回 HTML 字符串，配合 dangerouslySetInnerHTML 使用
 */
export function inlineMarkdownToHtml(text: string): string {
  if (!text) return '';

  let result = escapeHtml(text);

  // 加粗 **text**
  result = result.replace(
    /\*\*([^*]+?)\*\*/g,
    '<strong>$1</strong>',
  );

  // 加粗 __text__
  result = result.replace(
    /__([^_]+?)__/g,
    '<strong>$1</strong>',
  );

  // 斜体 *text*（避免匹配 **）
  result = result.replace(
    /(^|[^*])\*([^*\n]+?)\*(?!\*)/g,
    '$1<em>$2</em>',
  );

  // 斜体 _text_（避免匹配 __）
  result = result.replace(
    /(^|[^_])_([^_\n]+?)_(?!_)/g,
    '$1<em>$2</em>',
  );

  // 行内代码 `code`
  result = result.replace(
    /`([^`]+)`/g,
    '<code class="bg-slate-100 text-slate-800 px-1 py-0.5 rounded text-[0.9em] font-mono">$1</code>',
  );

  // 删除线 ~~text~~
  result = result.replace(
    /~~([^~]+?)~~/g,
    '<del>$1</del>',
  );

  return result;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
