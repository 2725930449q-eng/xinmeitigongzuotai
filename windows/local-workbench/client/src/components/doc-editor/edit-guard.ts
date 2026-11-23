/**
 * 可编辑文档的「编辑期保护」。
 *
 * 问题背景：文档块是 contentEditable + dangerouslySetInnerHTML。
 * 用户每敲一个字，状态更新 → 重新渲染 → innerHTML 被整体重写，
 * 导致光标跳回开头、换行被吃掉、Markdown 二次转换后错位吞字。
 *
 * 解决：记录「当前正在编辑的块」，
 * 该块在编辑期间始终返回它开始编辑时的那份 HTML（字符串不变 → React 不重写 DOM），
 * 失焦后再与最新状态同步。
 */

let editingKey: string | null = null;
const htmlCache = new Map<string, string>();

/** 开始编辑某个块：缓存它当前的 HTML。 */
export function beginEditing(key: string, html: string): void {
  editingKey = key;
  htmlCache.set(key, html);
}

/** 结束编辑。 */
export function endEditing(): void {
  editingKey = null;
}

/** 渲染时决定该用哪份 HTML：编辑中的块用缓存，其它块用最新内容。 */
export function guardHtml(key: string, html: string): string {
  if (editingKey === key) {
    return htmlCache.get(key) ?? html;
  }
  return html;
}

/** 撤销/重做或整篇替换后调用，强制所有块按状态重绘。 */
export function resetGuard(): void {
  editingKey = null;
  htmlCache.clear();
}

/** 生成列表项的稳定 key（避免用下标导致删项后错位）。 */
export function itemKey(index: number, text: string): string {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return `${index}-${hash}`;
}
