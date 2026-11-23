import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  forwardRef,
} from 'react';
import { logger } from '@lark-apaas/client-toolkit/logger';
import { beginEditing, endEditing, guardHtml, resetGuard } from '../doc-editor/edit-guard';
import clsx from 'clsx';
import type { ContentPlanningDoc } from '@shared/api.interface';
import type {
  DocBlock,
  DocHeadingBlock,
  DocParagraphBlock,
  DocTableBlock,
  DocListBlock,
} from './types';
import { inlineMarkdownToHtml } from '@client/src/utils/markdown';
import { planningDocToDocBlocks } from './transform';

interface PlanningDocumentProps {
  planning: ContentPlanningDoc;
  onChange?: (blocks: DocBlock[]) => void;
  autoSave?: boolean;
  revisionKey?: number | string;
  readOnly?: boolean;
  className?: string;
}

export interface PlanningDocumentHandle {
  flushAutoSave: () => void;
  getCurrentBlocks: () => DocBlock[];
  undo: () => void;
  redo: () => void;
}

const PlanningDocument = forwardRef<
  PlanningDocumentHandle,
  PlanningDocumentProps
>(
  (
    {
      planning,
      onChange,
      autoSave = true,
      revisionKey,
      readOnly = false,
      className,
    },
    ref,
  ) => {
    const [blocks, setBlocks] = useState<DocBlock[]>(() =>
      planningDocToDocBlocks(planning),
    );
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );
    const lastBlocksRef = useRef<DocBlock[]>(blocks);
  // ---- 撤销 / 重做 ----
  const [docRevision, setDocRevision] = useState(0);
  const historyRef = useRef<DocBlock[][]>([]);
  const historyIndexRef = useRef(-1);

    // planning.id 或 revisionKey 变化时重新生成文档块
    useEffect(() => {
      const nextBlocks = planningDocToDocBlocks(planning);
      setBlocks(nextBlocks);
      // 重置撤销栈：第 0 步是这篇文档的初始状态
      historyRef.current = [JSON.parse(JSON.stringify(nextBlocks)) as DocBlock[]];
      historyIndexRef.current = 0;
      resetGuard();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planning.id, revisionKey]);

    // ---- 编辑期守卫：正在编辑的块不重写 innerHTML，避免光标跳动/吞字 ----
  const handleFocusIn = useCallback((e: React.FocusEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest('[data-doc-block]');
    if (!el) return;
    const key = el.getAttribute('data-doc-block') || '';
    if (key) beginEditing(key, el.innerHTML);
  }, []);

  const handleFocusOut = useCallback(() => {
    endEditing();
  }, []);

  const pushHistory = useCallback((next: DocBlock[]) => {
    const stack = historyRef.current;
    const index = historyIndexRef.current;
    const snapshot = JSON.parse(JSON.stringify(next)) as DocBlock[];
    if (index >= 0) {
      const current = stack[index];
      if (JSON.stringify(current) === JSON.stringify(snapshot)) return;
    }
    stack.splice(index + 1);
    stack.push(snapshot);
    if (stack.length > 50) stack.shift();
    historyIndexRef.current = stack.length - 1;
  }, []);

  const applyHistory = useCallback(
    (targetIndex: number) => {
      const stack = historyRef.current;
      if (targetIndex < 0 || targetIndex >= stack.length) return false;
      historyIndexRef.current = targetIndex;
      const snapshot = JSON.parse(JSON.stringify(stack[targetIndex])) as DocBlock[];
      resetGuard();
      // 强制重建 DOM：编辑期 guard 缓存与快照相同，仅靠 state 不会触发 innerHTML 更新
      setDocRevision((v) => v + 1);
      setBlocks(snapshot);
      lastBlocksRef.current = snapshot;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      try {
        onChange?.(snapshot);
      } catch (err) {
        logger.error('[Doc] 撤销后同步失败', err);
      }
      return true;
    },
    [onChange],
  );

  const undo = useCallback(() => applyHistory(historyIndexRef.current - 1), [applyHistory]);
  const redo = useCallback(() => applyHistory(historyIndexRef.current + 1), [applyHistory]);

  const handleUndoKeys = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === 'y') {
        e.preventDefault();
        redo();
      }
    },
    [undo, redo],
  );

  // 防抖触发 onChange
    const triggerChange = useCallback(
      (nextBlocks: DocBlock[]) => {
        lastBlocksRef.current = nextBlocks;
        if (!onChange || !autoSave) return;

        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
        pushHistory(nextBlocks);
          try {
            onChange(nextBlocks);
          } catch (err) {
            logger.error('[PlanningDocument] onChange callback error', err);
          }
        }, 1000);
      },
      [onChange, autoSave],
    );

    // 暴露立即保存方法
    useImperativeHandle(
      ref,
      () => ({
        undo: () => {
        undo();
      },
      redo: () => {
        redo();
      },
      flushAutoSave: () => {
          if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
          }
          if (onChange && autoSave && lastBlocksRef.current) {
            try {
              onChange(lastBlocksRef.current);
            } catch (err) {
              logger.error('[PlanningDocument] flushAutoSave error', err);
            }
          }
        },
        getCurrentBlocks: () => lastBlocksRef.current,
      }),
      [onChange, autoSave],
    );

    // 清理定时器
    useEffect(() => {
      return () => {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
        }
      };
    }, []);

    const updateBlock = useCallback(
      (id: string, updater: (block: DocBlock) => DocBlock) => {
        setBlocks((prev: DocBlock[]) => {
          const next: DocBlock[] = prev.map((b: DocBlock) =>
            b.id === id ? updater(b) : b,
          );
          triggerChange(next);
          return next;
        });
      },
      [triggerChange],
    );

    const updateTableCell = useCallback(
      (blockId: string, rowIdx: number, colIdx: number, value: string) => {
        updateBlock(blockId, (b: DocBlock) => {
          if (b.type !== 'table') return b;
          const newRows: string[][] = b.rows.map(
            (row: string[], ri: number) =>
              ri === rowIdx
                ? row.map((cell: string, ci: number) =>
                    ci === colIdx ? value : cell,
                  )
                : row,
          );
          return { ...b, rows: newRows };
        });
      },
      [updateBlock],
    );

    const handleHeadingInput = useCallback(
      (id: string, e: React.FormEvent<HTMLDivElement>) => {
        const text = e.currentTarget.textContent ?? '';
        updateBlock(id, (b: DocBlock) =>
          b.type === 'heading' ? { ...b, text } : b,
        );
      },
      [updateBlock],
    );

    const handleParagraphInput = useCallback(
      (id: string, e: React.FormEvent<HTMLDivElement>) => {
        const text = e.currentTarget.textContent ?? '';
        updateBlock(id, (b: DocBlock) =>
          b.type === 'paragraph' ? { ...b, text } : b,
        );
      },
      [updateBlock],
    );

    const handleCellInput = useCallback(
      (blockId: string, rowIdx: number, colIdx: number, text: string) => {
        updateTableCell(blockId, rowIdx, colIdx, text);
      },
      [updateTableCell],
    );

    const handleListItemInput = useCallback(
      (blockId: string, itemIdx: number, text: string) => {
        updateBlock(blockId, (b: DocBlock) => {
          if (b.type !== 'list') return b;
          const newItems: string[] = b.items.map(
            (item: string, ii: number) => (ii === itemIdx ? text : item),
          );
          return { ...b, items: newItems };
        });
      },
      [updateBlock],
    );

    const renderedBlocks = useMemo(
      () =>
        blocks.map((block: DocBlock) => {
          switch (block.type) {
            case 'heading':
              return renderHeading(block, handleHeadingInput, readOnly);
            case 'paragraph':
              return renderParagraph(block, handleParagraphInput, readOnly);
            case 'list':
              return renderList(block, handleListItemInput, readOnly);
            case 'table':
              return renderTable(block, handleCellInput, readOnly);
            default:
              return null;
          }
        }),
      [
        blocks,
        handleHeadingInput,
        handleParagraphInput,
        handleListItemInput,
        handleCellInput,
        readOnly,
      ],
    );

    return (
    <div
      className={clsx(
        'mx-auto bg-white rounded-lg py-12 px-14',
        className,
      )}
      style={{ maxWidth: 780 }}
      onFocus={handleFocusIn}
      onBlur={handleFocusOut}
      onKeyDown={handleUndoKeys}
    >
      <div className="doc-content min-w-0" key={docRevision}>{renderedBlocks}</div>
    </div>
    );
  },
);

PlanningDocument.displayName = 'PlanningDocument';

// ---- 渲染函数 ----

function renderHeading(
  block: DocHeadingBlock,
  onInput: (id: string, e: React.FormEvent<HTMLDivElement>) => void,
  readOnly?: boolean,
): React.ReactNode {
  const isLevel1 = block.level === 1;
  const isLevel2 = block.level === 2;
  const isLevel3 = block.level === 3;

  const className = clsx(
    'doc-heading outline-none focus:outline-none',
    isLevel1 &&
      'text-[24px] font-bold text-slate-800 leading-tight pb-3 mb-6 border-b border-slate-200',
    isLevel2 &&
      'text-[18px] font-semibold text-slate-800 mt-8 mb-3 leading-snug',
    isLevel3 &&
      'text-[16px] font-semibold text-slate-700 mt-6 mb-2 leading-snug',
  );

  return (
    <div
      key={block.id}
      className={className}
      contentEditable={!readOnly}
      suppressContentEditableWarning
      onInput={(e) => !readOnly && onInput(block.id, e)}
      data-placeholder={isLevel1 ? '规划标题' : ''}
      data-doc-block={block.id}
      dangerouslySetInnerHTML={{
        __html: guardHtml(block.id, inlineMarkdownToHtml(block.text) || '\u00A0'),
      }}
    />
  );
}

function renderParagraph(
  block: DocParagraphBlock,
  onInput: (id: string, e: React.FormEvent<HTMLDivElement>) => void,
  readOnly?: boolean,
): React.ReactNode {
  return (
    <div
      key={block.id}
      className="doc-paragraph outline-none focus:outline-none text-[15px] leading-[1.75] text-slate-700 mb-3 break-words whitespace-pre-wrap"
      contentEditable={!readOnly}
      suppressContentEditableWarning
      onInput={(e) => !readOnly && onInput(block.id, e)}
      data-doc-block={block.id}
      dangerouslySetInnerHTML={{
        __html: guardHtml(block.id, inlineMarkdownToHtml(block.text) || '\u00A0'),
      }}
    />
  );
}

function renderList(
  block: DocListBlock,
  onItemInput: (blockId: string, itemIdx: number, text: string) => void,
  readOnly?: boolean,
): React.ReactNode {
  const ListTag = block.ordered ? 'ol' : 'ul';
  const listClassName = clsx(
    'pl-6 space-y-1',
    block.ordered ? 'list-decimal' : 'list-disc',
  );
  return (
    <div
      key={block.id}
      className="doc-list-wrapper text-[15px] leading-[1.75] text-slate-700 mb-3"
    >
      <ListTag className={listClassName}>
        {block.items.map((item: string, ii: number) => (
          <li key={ii} className="marker:text-slate-400">
            <div
              className="outline-none focus:outline-none inline-block min-w-[1ch]"
              contentEditable={!readOnly}
              suppressContentEditableWarning
              onInput={(e) =>
                !readOnly &&
                onItemInput(
                  block.id,
                  ii,
                  e.currentTarget.textContent ?? '',
                )
              }
              data-doc-block={`${block.id}#${ii}`}
              dangerouslySetInnerHTML={{
                __html: guardHtml(`${block.id}#${ii}`, inlineMarkdownToHtml(item) || '\u00A0'),
              }}
            />
          </li>
        ))}
      </ListTag>
    </div>
  );
}

function renderTable(
  block: DocTableBlock,
  onCellInput: (
    blockId: string,
    rowIdx: number,
    colIdx: number,
    text: string,
  ) => void,
  readOnly?: boolean,
): React.ReactNode {
  return (
    <div
      key={block.id}
      className="doc-table-wrapper my-5 overflow-x-auto"
    >
      <table className="doc-table w-full border-collapse text-[14px] text-slate-700">
        <thead>
          <tr className="bg-slate-50">
            {block.header.map((h: string, ci: number) => (
              <th
                key={ci}
                className="border border-slate-200 px-3 py-2 text-left font-semibold text-slate-600 text-[13px]"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row: string[], ri: number) => (
            <tr
              key={ri}
              className={ri % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}
            >
              {row.map((cell: string, ci: number) => (
                <td
                  key={ci}
                  className="border border-slate-200 px-3 py-2 align-top"
                >
                  <div
                    className="outline-none focus:outline-none min-h-[20px]"
                    contentEditable={!readOnly}
                    suppressContentEditableWarning
                    onInput={(e) =>
                      !readOnly &&
                      onCellInput(
                        block.id,
                        ri,
                        ci,
                        e.currentTarget.textContent ?? '',
                      )
                    }
                    data-doc-block={`${block.id}#${ri}#${ci}`}
                    dangerouslySetInnerHTML={{
                      __html: guardHtml(`${block.id}#${ri}#${ci}`, inlineMarkdownToHtml(cell) || '\u00A0'),
                    }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default PlanningDocument;
