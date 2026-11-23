import type {
  ContentPlanningDoc,
  ContentPlanningPublishRhythm,
  ContentPlanningStage,
  ContentPlanningTopicQuota,
  ContentMixItem,
  ContentFormat,
  Platform,
} from '@shared/api.interface';
import type {
  DocBlock,
  DocHeadingBlock,
  DocParagraphBlock,
  DocTableBlock,
  DocListBlock,
} from './types';
import { logger } from '@lark-apaas/client-toolkit/logger';

let blockIdCounter = 0;
const genId = (): string => {
  blockIdCounter += 1;
  return `blk_${Date.now()}_${blockIdCounter}`;
};

const makeHeading = (level: 1 | 2 | 3, text: string): DocHeadingBlock => ({
  id: genId(),
  type: 'heading',
  level,
  text,
});

const makeParagraph = (text: string): DocParagraphBlock => ({
  id: genId(),
  type: 'paragraph',
  text,
});

const makeTable = (
  header: string[],
  rows: string[][],
): DocTableBlock => ({
  id: genId(),
  type: 'table',
  header,
  rows,
});

const makeList = (
  ordered: boolean,
  items: string[],
): DocListBlock => ({
  id: genId(),
  type: 'list',
  ordered,
  items,
});

/**
 * 判断一行是否为 Markdown 表格行（以 | 开头和结尾，或包含多个 |）
 */
function isTableLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  return (trimmed.startsWith('|') && trimmed.endsWith('|')) ||
    (trimmed.split('|').length >= 3);
}

/**
 * 判断一行是否为 Markdown 表格分隔行（|---|---| 格式）
 */
function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') && !trimmed.match(/^[:\-]/)) return false;
  // 分隔行只包含 |、-、: 和空白
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(trimmed);
}

/**
 * 将 Markdown 表格行拆分为单元格数组
 */
function parseTableRow(line: string): string[] {
  let trimmed = line.trim();
  // 去掉首尾的 |
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell: string) => cell.trim());
}

/**
 * 将一段可能包含 Markdown 列表和表格的纯文本拆分为 DocBlock 数组
 * 支持：普通段落、无序列表（- / * / +）、有序列表（1. / 2.）、
 * Markdown 表格（| header | + | --- | + | cell |）
 * 各类型交替时自动拆成多个 block
 */
function textToBlocks(text: string): DocBlock[] {
  if (!text || !text.trim()) return [makeParagraph('（待补充）')];

  const lines: string[] = text.split('\n');
  const blocks: DocBlock[] = [];
  let currentParaLines: string[] = [];
  let currentListItems: string[] = [];
  let currentListOrdered = false;
  // 表格解析状态
  let tableHeader: string[] | null = null;
  let tableRows: string[][] = [];
  let tableSeparatorSeen = false;

  const flushParagraph = (): void => {
    if (currentParaLines.length > 0) {
      const paraText = currentParaLines
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (paraText) {
        blocks.push(makeParagraph(paraText));
      }
      currentParaLines = [];
    }
  };

  const flushList = (): void => {
    if (currentListItems.length > 0) {
      blocks.push(makeList(currentListOrdered, currentListItems));
      currentListItems = [];
      currentListOrdered = false;
    }
  };

  const flushTable = (): void => {
    if (tableHeader && tableHeader.length > 0 && tableRows.length > 0) {
      blocks.push(makeTable(tableHeader, tableRows));
    } else if (tableHeader && tableHeader.length > 0) {
      // 只有表头没有数据行，也渲染为表格（一行空表）
      blocks.push(makeTable(tableHeader, tableRows));
    }
    tableHeader = null;
    tableRows = [];
    tableSeparatorSeen = false;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      // 空行：结束当前所有 block
      flushParagraph();
      flushList();
      flushTable();
      continue;
    }

    // 表格处理：已在表格解析状态中，或当前行是表格分隔行
    if (tableHeader !== null) {
      // 正在解析表格
      if (isTableLine(line)) {
        if (!tableSeparatorSeen && isTableSeparator(line)) {
          tableSeparatorSeen = true;
          continue;
        }
        if (tableSeparatorSeen && !isTableSeparator(line)) {
          // 数据行
          tableRows.push(parseTableRow(line));
          continue;
        }
        if (!tableSeparatorSeen) {
          // 还没看到分隔行，又是表格行→可能是多行表头？直接当数据行处理
          // 重置：把之前的 header 当第一行数据，这行当第二行
          tableRows.push(tableHeader);
          tableHeader = parseTableRow(line);
          continue;
        }
      } else {
        // 非表格行，结束表格
        flushTable();
        // 继续下面的段落/列表判断
      }
    }

    // 检测新表格的开始：一行是表格行，且下一行可能是分隔行
    // （我们只看当前行，如果当前行是表格行，先假设是表头）
    if (tableHeader === null && isTableLine(line) && !isTableSeparator(line)) {
      flushParagraph();
      flushList();
      tableHeader = parseTableRow(line);
      tableSeparatorSeen = false;
      tableRows = [];
      continue;
    }

    // 有序列表：数字 + . + 空格
    const orderedMatch = line.match(/^(\d+)\.\s+(.+)$/);
    // 无序列表：-/*/+ + 空格
    const unorderedMatch = line.match(/^[-*+]\s+(.+)$/);

    if (orderedMatch) {
      flushParagraph();
      flushTable();
      if (currentListItems.length > 0 && !currentListOrdered) {
        flushList();
      }
      currentListOrdered = true;
      currentListItems.push(orderedMatch[2]!);
    } else if (unorderedMatch) {
      flushParagraph();
      flushTable();
      if (currentListItems.length > 0 && currentListOrdered) {
        flushList();
      }
      currentListOrdered = false;
      currentListItems.push(unorderedMatch[1]!);
    } else {
      // 普通文本行
      flushList();
      flushTable();
      currentParaLines.push(line);
    }
  }

  flushParagraph();
  flushList();
  flushTable();

  if (blocks.length === 0) {
    return [makeParagraph('（待补充）')];
  }
  return blocks;
}

const STAGE_TABLE_HEADER = [
  '阶段名称',
  '阶段目标',
  '时长',
  '频次',
  '内容数量',
  '内容方向',
  'KPI',
];

const TOPIC_QUOTA_TABLE_HEADER = [
  '所属阶段',
  '栏目名称',
  '内容形式',
  '配额条数',
  '占比',
  '适用平台',
  '选题方向',
];

/**
 * 将 ContentPlanningDoc 对象转换为文档块数组（Word 风格文档结构）
 */
export function planningDocToDocBlocks(
  doc: ContentPlanningDoc,
): DocBlock[] {
  try {
    return planningDocToDocBlocksImpl(doc);
  } catch (err) {
    logger.warn('[planning-document] 文档结构解析失败，降级为纯文本显示', String(err));
    return [
      { id: genId(), type: 'heading', level: 1, text: doc.title || '内容规划' },
      { id: genId(), type: 'paragraph', text: doc.summary || '（文档解析异常，请刷新重试）' },
    ];
  }
}

function planningDocToDocBlocksImpl(
  doc: ContentPlanningDoc,
): DocBlock[] {
  const blocks: DocBlock[] = [];

  // 一级标题：规划标题
  blocks.push(makeHeading(1, doc.title || '内容规划'));

  // 一、规划摘要
  blocks.push(makeHeading(2, '一、规划摘要'));
  if (doc.summary) {
    blocks.push(...textToBlocks(doc.summary));
  } else {
    blocks.push(makeParagraph('（待补充）'));
  }

  // 二、发布节奏总盘
  blocks.push(makeHeading(2, '二、发布节奏总盘'));
  const pr = doc.publishRhythm;
  const hasStructuredRhythm =
    pr && (pr.frequency || pr.totalCount || pr.weeklyBeat);
  if (hasStructuredRhythm) {
    blocks.push(makeParagraph(`发布频次：${pr.frequency || '（待补充）'}`));
    blocks.push(
      makeParagraph(`频次依据：${pr.frequencyBasis || '（待补充）'}`),
    );
    blocks.push(
      makeParagraph(`周期内容总量：${pr.totalCount ?? '（待补充）'} 条`),
    );
    blocks.push(
      makeParagraph(`双平台策略：${pr.dualPlatformStrategy || '（待补充）'}`),
    );
    blocks.push(makeParagraph(`周度节奏：${pr.weeklyBeat || '（待补充）'}`));
  } else if (doc.summary) {
    // 降级：从 summary 中提取相关段落（fallback，保持文档有内容）
    blocks.push(makeParagraph('（结构化数据尚未生成，详见规划摘要）'));
  } else {
    blocks.push(makeParagraph('（待补充）'));
  }

  // 三、分阶段内容规划
  blocks.push(makeHeading(2, '三、分阶段内容规划'));
  const stages = doc.stagePlans ?? [];
  if (stages.length > 0) {
    const rows: string[][] = stages.map((s: ContentPlanningStage) => [
      s.name,
      s.goal,
      s.duration,
      s.frequency,
      String(s.contentCount),
      s.contentDirections,
      s.kpi,
    ]);
    blocks.push(makeTable(STAGE_TABLE_HEADER, rows));
  } else if (doc.summary) {
    blocks.push(
      makeParagraph('（结构化阶段规划尚未生成，详见规划摘要）'),
    );
  } else {
    blocks.push(makeParagraph('（暂无分阶段内容规划）'));
  }

  // 四、内容日历
  blocks.push(makeHeading(2, '四、内容日历'));
  if (doc.contentCalendar) {
    blocks.push(...textToBlocks(doc.contentCalendar));
  } else {
    blocks.push(makeParagraph('（待补充）'));
  }

  // 五、选题配额表
  blocks.push(makeHeading(2, '五、选题配额表'));
  const quotas = doc.topicQuotas ?? [];
  if (quotas.length > 0) {
    const rows: string[][] = quotas.map((q: ContentPlanningTopicQuota) => [
      q.stageName,
      q.topicColumn,
      q.format,
      String(q.count),
      q.ratio > 0 ? `${Math.round(q.ratio * 100)}%` : '-',
      q.platforms.length > 1 ? '双平台同步' : q.platforms.includes('shipinhao') ? '视频号' : '抖音',
      q.topicDirections,
    ]);
    blocks.push(makeTable(TOPIC_QUOTA_TABLE_HEADER, rows));
  } else if (doc.summary) {
    blocks.push(makeParagraph('（结构化选题配额尚未生成，详见规划摘要）'));
  } else {
    blocks.push(makeParagraph('（暂无选题配额数据）'));
  }

  // 六、待补充项与执行说明
  blocks.push(makeHeading(2, '六、待补充项与执行说明'));
  const hasPending = !!doc.pendingItems;
  const hasNotes = !!doc.executionNotes;
  if (hasPending || hasNotes) {
    if (hasPending) {
      blocks.push(makeHeading(3, '待补充项'));
      blocks.push(...textToBlocks(doc.pendingItems));
    }
    if (hasNotes) {
      blocks.push(makeHeading(3, '执行说明'));
      blocks.push(...textToBlocks(doc.executionNotes));
    }
  } else {
    blocks.push(makeParagraph('（待补充）'));
  }

  return blocks;
}

// 章节关键词匹配
const SECTION_MATCHERS = {
  summary: /^一、规划摘要/,
  publishRhythm: /^二、发布节奏总盘/,
  stagePlans: /^三、分阶段内容规划/,
  contentCalendar: /^四、内容日历/,
  topicQuotas: /^五、选题配额表/,
  pendingAndNotes: /^六、待补充项与执行说明/,
} as const;

const SUBSECTION_MATCHERS = {
  pendingItems: /^待补充项/,
  executionNotes: /^执行说明/,
} as const;

/**
 * 从文档块数组反向解析出 ContentPlanningDoc 部分字段
 * 解析基于章节标题匹配，解析失败的字段不返回
 */
export function docBlocksToPlanningPatch(
  blocks: DocBlock[],
): Partial<ContentPlanningDoc> {
  const patch: Partial<ContentPlanningDoc> = {};

  // 找第一个一级标题作为 title
  const firstH1 = blocks.find(
    (b: DocBlock): b is DocHeadingBlock =>
      b.type === 'heading' && b.level === 1,
  );
  if (firstH1?.text) {
    patch.title = firstH1.text;
  }

  // 按 section 分段解析
  const sections = splitBySection(blocks);

  // 一、规划摘要
  if (sections.summary) {
    const text = collectParagraphs(sections.summary);
    if (text) patch.summary = text;
  }

  // 二、发布节奏总盘
  if (sections.publishRhythm) {
    const rhythm = parsePublishRhythm(sections.publishRhythm);
    if (rhythm) patch.publishRhythm = rhythm;
  }

  // 三、分阶段内容规划
  if (sections.stagePlans) {
    const stages = parseStagePlans(sections.stagePlans);
    if (stages) patch.stagePlans = stages;
  }

  // 四、内容日历
  if (sections.contentCalendar) {
    const text = collectParagraphs(sections.contentCalendar);
    if (text) patch.contentCalendar = text;
  }

  // 五、选题配额表
  if (sections.topicQuotas) {
    const quotas = parseTopicQuotas(sections.topicQuotas);
    if (quotas) patch.topicQuotas = quotas;
  }

  // 六、待补充项与执行说明
  if (sections.pendingAndNotes) {
    const { pendingItems, executionNotes } = parsePendingAndNotes(
      sections.pendingAndNotes,
    );
    if (pendingItems !== null) patch.pendingItems = pendingItems;
    if (executionNotes !== null) patch.executionNotes = executionNotes;
  }

  return patch;
}

interface SectionBlocks {
  summary?: DocBlock[];
  publishRhythm?: DocBlock[];
  stagePlans?: DocBlock[];
  contentCalendar?: DocBlock[];
  topicQuotas?: DocBlock[];
  pendingAndNotes?: DocBlock[];
}

function splitBySection(blocks: DocBlock[]): SectionBlocks {
  const sections: SectionBlocks = {};
  let currentKey: keyof SectionBlocks | null = null;

  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 2) {
      let matched: keyof SectionBlocks | null = null;
      if (SECTION_MATCHERS.summary.test(block.text)) matched = 'summary';
      else if (SECTION_MATCHERS.publishRhythm.test(block.text))
        matched = 'publishRhythm';
      else if (SECTION_MATCHERS.stagePlans.test(block.text))
        matched = 'stagePlans';
      else if (SECTION_MATCHERS.contentCalendar.test(block.text))
        matched = 'contentCalendar';
      else if (SECTION_MATCHERS.topicQuotas.test(block.text))
        matched = 'topicQuotas';
      else if (SECTION_MATCHERS.pendingAndNotes.test(block.text))
        matched = 'pendingAndNotes';

      if (matched) {
        currentKey = matched;
        sections[currentKey] = [];
        continue;
      }
    }

    if (currentKey && sections[currentKey]) {
      sections[currentKey]!.push(block);
    }
  }

  return sections;
}

function collectParagraphs(sectionBlocks: DocBlock[]): string {
  const parts: string[] = [];
  for (const block of sectionBlocks) {
    if (block.type === 'paragraph' && block.text) {
      parts.push(block.text);
    } else if (block.type === 'list') {
      for (let i = 0; i < block.items.length; i += 1) {
        const item = block.items[i];
        if (!item) continue;
        if (block.ordered) {
          parts.push(`${i + 1}. ${item}`);
        } else {
          parts.push(`- ${item}`);
        }
      }
    }
  }
  return parts.join('\n');
}

function extractField(
  sectionBlocks: DocBlock[],
  pattern: RegExp,
): string {
  for (const block of sectionBlocks) {
    if (block.type === 'paragraph' && pattern.test(block.text)) {
      return block.text.replace(pattern, '').trim();
    }
    if (block.type === 'list') {
      for (const item of block.items) {
        if (pattern.test(item)) {
          return item.replace(pattern, '').trim();
        }
      }
    }
  }
  return '';
}

function parsePublishRhythm(
  sectionBlocks: DocBlock[],
): ContentPlanningPublishRhythm | null {
  const frequency = extractField(sectionBlocks, /发布频次[：:]/);
  const frequencyBasis = extractField(sectionBlocks, /频次依据[：:]/);
  const totalCountStr = extractField(
    sectionBlocks,
    /周期内容总量[：:]/,
  ).replace(/\s*条\s*$/, '');
  const totalCount = parseInt(totalCountStr, 10) || 0;
  const dualPlatformStrategy = extractField(
    sectionBlocks,
    /双平台策略[：:]/,
  );
  const weeklyBeat = extractField(sectionBlocks, /周度节奏[：:]/);

  if (
    frequency ||
    frequencyBasis ||
    totalCount ||
    dualPlatformStrategy ||
    weeklyBeat
  ) {
    return {
      frequency: frequency || '',
      frequencyBasis: frequencyBasis || '',
      totalCount,
      dualPlatformStrategy: dualPlatformStrategy || '',
      weeklyBeat: weeklyBeat || '',
    };
  }
  return null;
}

function parseStagePlans(
  sectionBlocks: DocBlock[],
): ContentPlanningStage[] | null {
  const table = sectionBlocks.find(
    (b: DocBlock): b is DocTableBlock =>
      b.type === 'table' && b.header.length >= 5,
  );
  if (!table || table.rows.length === 0) return null;

  const stages: ContentPlanningStage[] = table.rows
    .filter((row: string[]) => row.some((cell: string) => cell.trim() !== ''))
    .map((row: string[]) => ({
      name: row[0] ?? '',
      goal: row[1] ?? '',
      duration: row[2] ?? '',
      days: 0,
      frequency: row[3] ?? '',
      contentCount: parseInt(row[4] ?? '0', 10) || 0,
      countCalculation: '',
      contentDirections: row[5] ?? '',
      contentMix: [] as ContentMixItem[],
      dualPlatformApproach: '',
      kpi: row[6] ?? '',
    }));

  return stages.length > 0 ? stages : null;
}

function parsePlatforms(text: string): Platform[] {
  const t = text.trim();
  if (t.includes('双平台') || t.includes('同步') || (t.includes('视频号') && t.includes('抖音'))) {
    return ['shipinhao', 'douyin'];
  }
  if (t.includes('视频号')) return ['shipinhao'];
  if (t.includes('抖音')) return ['douyin'];
  return ['shipinhao', 'douyin'];
}

function parseTopicQuotas(
  sectionBlocks: DocBlock[],
): ContentPlanningTopicQuota[] | null {
  const table = sectionBlocks.find(
    (b: DocBlock): b is DocTableBlock =>
      b.type === 'table' && b.header.length >= 3,
  );
  if (!table || table.rows.length === 0) return null;

  const quotas: ContentPlanningTopicQuota[] = table.rows
    .filter((row: string[]) => row.some((cell: string) => cell.trim() !== ''))
    .map((row: string[]) => ({
      stageName: row[0] ?? '',
      topicColumn: row[1] ?? '',
      format: (row[2] ?? '') as ContentFormat,
      count: parseInt(row[3] ?? '0', 10) || 0,
      ratio: parseFloat(row[4] ?? '0') || 0,
      platforms: parsePlatforms(row[5] ?? ''),
      topicDirections: row[6] ?? row[5] ?? '',
    }));

  return quotas.length > 0 ? quotas : null;
}

function parsePendingAndNotes(sectionBlocks: DocBlock[]): {
  pendingItems: string | null;
  executionNotes: string | null;
} {
  const { pendingItems, executionNotes } = parseSubsections(sectionBlocks, {
    pendingItems: SUBSECTION_MATCHERS.pendingItems,
    executionNotes: SUBSECTION_MATCHERS.executionNotes,
  });

  return {
    pendingItems,
    executionNotes,
  };
}

/**
 * 按 h3 子标题将段落分配到对应子字段
 */
function parseSubsections(
  sectionBlocks: DocBlock[],
  matchers: Record<string, RegExp>,
): Record<string, string | null> {
  const result: Record<string, string | null> = {};
  for (const key of Object.keys(matchers)) {
    result[key] = null;
  }

  let currentKey: string | null = null;

  for (const block of sectionBlocks) {
    if (block.type === 'heading' && block.level === 3) {
      let matched: string | null = null;
      for (const [key, re] of Object.entries(matchers)) {
        if (re.test(block.text)) {
          matched = key;
          break;
        }
      }
      currentKey = matched;
      continue;
    }

    if (currentKey && (block.type === 'paragraph' || block.type === 'list')) {
      let text = '';
      if (block.type === 'paragraph') {
        text = block.text;
      } else {
        text = block.items
          .map((item: string, i: number) =>
            block.ordered ? `${i + 1}. ${item}` : `- ${item}`,
          )
          .join('\n');
      }
      if (text) {
        const existing = result[currentKey];
        result[currentKey] = existing
          ? `${existing}\n${text}`
          : text;
      }
    }
  }

  return result;
}
