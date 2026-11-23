import type { Plan, PlanStage, PlanGoalBreakdown, PlanAudiencePlatform, PlanContentSystem, PlanExecutionReview } from '@shared/api.interface';
import type { DocBlock, DocHeadingBlock, DocParagraphBlock, DocTableBlock, DocListBlock } from './types';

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

const makeTable = (header: string[], rows: string[][]): DocTableBlock => ({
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
    trimmed.split('|').length >= 3;
}

/**
 * 判断一行是否为 Markdown 表格分隔行（|---|---| 格式）
 */
function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') && !trimmed.match(/^[:\-]/)) return false;
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(trimmed);
}

/**
 * 将 Markdown 表格行拆分为单元格数组
 */
function parseTableRow(line: string): string[] {
  let trimmed = line.trim();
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
          // 还没看到分隔行，又是表格行→把之前的 header 当第一行数据，这行当新表头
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

    // 检测新表格的开始：一行是表格行，且不是分隔行，先假设是表头
    if (tableHeader === null && isTableLine(line) && !isTableSeparator(line)) {
      flushParagraph();
      flushList();
      tableHeader = parseTableRow(line);
      tableSeparatorSeen = false;
      tableRows = [];
      continue;
    }

    const orderedMatch = line.match(/^(\d+)\.\s+(.+)$/);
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
      flushList();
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

const STAGE_TABLE_HEADER = ['阶段名称', '时长', '重点方向', '内容数量', 'KPI'];

/**
 * 将 Plan 对象转换为文档块数组（Word 风格文档结构）
 */
export function planToDocBlocks(plan: Plan): DocBlock[] {
  const blocks: DocBlock[] = [];

  // 一级标题：方案标题
  blocks.push(makeHeading(1, plan.title));

  // 一、方案摘要
  blocks.push(makeHeading(2, '一、方案摘要'));
  if (plan.summary) {
    blocks.push(...textToBlocks(plan.summary));
  } else {
    blocks.push(makeParagraph('（待补充）'));
  }

  // 二、目标拆解
  blocks.push(makeHeading(2, '二、目标拆解'));
  const gb = plan.goalBreakdown;
  if (gb) {
    blocks.push(makeParagraph(`整体目标：${gb.goal || '（待补充）'}`));
    blocks.push(makeParagraph(`周期：${gb.period || '（待补充）'}`));
    blocks.push(makeParagraph(`核心 KPI：${gb.kpi || '（待补充）'}`));
    blocks.push(
      makeTable(
        ['目标', '周期', '核心 KPI'],
        [[gb.goal || '', gb.period || '', gb.kpi || '']],
      ),
    );
  }

  // 三、受众与平台适配
  blocks.push(makeHeading(2, '三、受众与平台适配'));
  const ap = plan.audiencePlatform;
  if (ap) {
    blocks.push(makeHeading(3, '微信生态策略'));
    blocks.push(...textToBlocks(ap.wechatStrategy || ''));
    blocks.push(makeHeading(3, '抖音平台策略'));
    blocks.push(...textToBlocks(ap.douyinStrategy || ''));
  }

  // 四、内容体系
  blocks.push(makeHeading(2, '四、内容体系'));
  const cs = plan.contentSystem;
  if (cs) {
    blocks.push(makeHeading(3, '选题方向'));
    blocks.push(...textToBlocks(cs.topicDirections || ''));
    blocks.push(makeHeading(3, '内容形式'));
    blocks.push(...textToBlocks(cs.contentFormats || ''));
    blocks.push(makeHeading(3, '内容配比'));
    blocks.push(...textToBlocks(cs.contentMix || ''));
    blocks.push(makeHeading(3, '发布节奏'));
    blocks.push(...textToBlocks(cs.publishRhythm || ''));
  }

  // 五、阶段规划
  blocks.push(makeHeading(2, '五、阶段规划'));
  const stages = plan.stages ?? [];
  if (stages.length > 0) {
    const rows: string[][] = stages.map((s: PlanStage) => [
      s.name,
      s.duration,
      s.focus,
      String(s.contentCount),
      s.kpi,
    ]);
    blocks.push(makeTable(STAGE_TABLE_HEADER, rows));
  } else {
    blocks.push(makeParagraph('（暂无阶段规划）'));
  }

  // 六、执行与复盘计划
  blocks.push(makeHeading(2, '六、执行与复盘计划'));
  const er = plan.executionReview;
  if (er) {
    blocks.push(makeHeading(3, '执行链路'));
    blocks.push(...textToBlocks(er.executionChain || ''));
    blocks.push(makeHeading(3, '指标基线'));
    blocks.push(...textToBlocks(er.metricBaseline || ''));
    blocks.push(makeHeading(3, '复盘周期'));
    blocks.push(...textToBlocks(er.reviewCycle || ''));
  }

  return blocks;
}

// 章节关键词匹配
const SECTION_MATCHERS = {
  summary: /^一、方案摘要/,
  goalBreakdown: /^二、目标拆解/,
  audiencePlatform: /^三、受众与平台适配/,
  contentSystem: /^四、内容体系/,
  stages: /^五、阶段规划/,
  executionReview: /^六、执行与复盘计划/,
} as const;

const SUBSECTION_MATCHERS = {
  // 受众与平台适配子节
  wechatStrategy: /^微信生态策略/,
  douyinStrategy: /^抖音平台策略/,
  // 内容体系子节
  topicDirections: /^选题方向/,
  contentFormats: /^内容形式/,
  contentMix: /^内容配比/,
  publishRhythm: /^发布节奏/,
  // 执行与复盘子节
  executionChain: /^执行链路/,
  metricBaseline: /^指标基线/,
  reviewCycle: /^复盘周期/,
} as const;

/**
 * 从文档块数组反向解析出 Plan 部分字段
 * 解析基于章节标题匹配，解析失败的字段不返回
 */
export function docBlocksToPlanPatch(blocks: DocBlock[]): Partial<Plan> {
  const patch: Partial<Plan> = {};

  // 找第一个一级标题作为 title
  const firstH1 = blocks.find(
    (b: DocBlock): b is DocHeadingBlock => b.type === 'heading' && b.level === 1,
  );
  if (firstH1?.text) {
    patch.title = firstH1.text;
  }

  // 按 section 分段解析
  const sections = splitBySection(blocks);

  // 一、方案摘要
  if (sections.summary) {
    const parts: string[] = [];
    for (const block of sections.summary) {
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
    if (parts.length > 0) {
      patch.summary = parts.join('\n');
    }
  }

  // 二、目标拆解
  if (sections.goalBreakdown) {
    const breakdown = parseGoalBreakdown(sections.goalBreakdown);
    if (breakdown) {
      patch.goalBreakdown = breakdown;
    }
  }

  // 三、受众与平台适配
  if (sections.audiencePlatform) {
    const ap = parseAudiencePlatform(sections.audiencePlatform);
    if (ap) {
      patch.audiencePlatform = ap;
    }
  }

  // 四、内容体系
  if (sections.contentSystem) {
    const cs = parseContentSystem(sections.contentSystem);
    if (cs) {
      patch.contentSystem = cs;
    }
  }

  // 五、阶段规划
  if (sections.stages) {
    const stages = parseStages(sections.stages);
    if (stages) {
      patch.stages = stages;
    }
  }

  // 六、执行与复盘计划
  if (sections.executionReview) {
    const er = parseExecutionReview(sections.executionReview);
    if (er) {
      patch.executionReview = er;
    }
  }

  return patch;
}

interface SectionBlocks {
  summary?: DocBlock[];
  goalBreakdown?: DocBlock[];
  audiencePlatform?: DocBlock[];
  contentSystem?: DocBlock[];
  stages?: DocBlock[];
  executionReview?: DocBlock[];
}

function splitBySection(blocks: DocBlock[]): SectionBlocks {
  const sections: SectionBlocks = {};
  let currentKey: keyof SectionBlocks | null = null;

  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 2) {
      let matched: keyof SectionBlocks | null = null;
      if (SECTION_MATCHERS.summary.test(block.text)) matched = 'summary';
      else if (SECTION_MATCHERS.goalBreakdown.test(block.text)) matched = 'goalBreakdown';
      else if (SECTION_MATCHERS.audiencePlatform.test(block.text)) matched = 'audiencePlatform';
      else if (SECTION_MATCHERS.contentSystem.test(block.text)) matched = 'contentSystem';
      else if (SECTION_MATCHERS.stages.test(block.text)) matched = 'stages';
      else if (SECTION_MATCHERS.executionReview.test(block.text)) matched = 'executionReview';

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

function parseGoalBreakdown(sectionBlocks: DocBlock[]): PlanGoalBreakdown | null {
  // 优先从表格取：第一行三列分别为 goal / period / kpi
  const table = sectionBlocks.find(
    (b: DocBlock): b is DocTableBlock => b.type === 'table' && b.header.length >= 3,
  );
  if (table && table.rows.length > 0) {
    const row = table.rows[0];
    return {
      goal: row[0] ?? '',
      period: row[1] ?? '',
      kpi: row[2] ?? '',
    };
  }

  // 回退：从段落中提取"整体目标：xxx"、"周期：xxx"、"核心 KPI：xxx"
  const goal = extractField(sectionBlocks, /整体目标[：:]/);
  const period = extractField(sectionBlocks, /周期[：:]/);
  const kpi = extractField(sectionBlocks, /核心 KPI[：:]/i);

  if (goal || period || kpi) {
    return { goal, period, kpi };
  }
  return null;
}

function parseAudiencePlatform(sectionBlocks: DocBlock[]): PlanAudiencePlatform | null {
  const { wechatStrategy, douyinStrategy } = parseSubsections(sectionBlocks, {
    wechatStrategy: SUBSECTION_MATCHERS.wechatStrategy,
    douyinStrategy: SUBSECTION_MATCHERS.douyinStrategy,
  });

  if (wechatStrategy || douyinStrategy) {
    return {
      wechatStrategy: wechatStrategy ?? '',
      douyinStrategy: douyinStrategy ?? '',
    };
  }
  return null;
}

function parseContentSystem(sectionBlocks: DocBlock[]): PlanContentSystem | null {
  const { topicDirections, contentFormats, contentMix, publishRhythm } =
    parseSubsections(sectionBlocks, {
      topicDirections: SUBSECTION_MATCHERS.topicDirections,
      contentFormats: SUBSECTION_MATCHERS.contentFormats,
      contentMix: SUBSECTION_MATCHERS.contentMix,
      publishRhythm: SUBSECTION_MATCHERS.publishRhythm,
    });

  if (topicDirections || contentFormats || contentMix || publishRhythm) {
    return {
      topicDirections: topicDirections ?? '',
      contentFormats: contentFormats ?? '',
      contentMix: contentMix ?? '',
      publishRhythm: publishRhythm ?? '',
    };
  }
  return null;
}

function parseStages(sectionBlocks: DocBlock[]): PlanStage[] | null {
  const table = sectionBlocks.find(
    (b: DocBlock): b is DocTableBlock => b.type === 'table' && b.header.length >= 5,
  );
  if (!table || table.rows.length === 0) return null;

  const stages: PlanStage[] = table.rows
    .filter((row: string[]) => row.some((cell: string) => cell.trim() !== ''))
    .map((row: string[]) => ({
      name: row[0] ?? '',
      duration: row[1] ?? '',
      focus: row[2] ?? '',
      contentCount: parseInt(row[3] ?? '0', 10) || 0,
      kpi: row[4] ?? '',
    }));

  return stages.length > 0 ? stages : null;
}

function parseExecutionReview(sectionBlocks: DocBlock[]): PlanExecutionReview | null {
  const { executionChain, metricBaseline, reviewCycle } = parseSubsections(sectionBlocks, {
    executionChain: SUBSECTION_MATCHERS.executionChain,
    metricBaseline: SUBSECTION_MATCHERS.metricBaseline,
    reviewCycle: SUBSECTION_MATCHERS.reviewCycle,
  });

  if (executionChain || metricBaseline || reviewCycle) {
    return {
      executionChain: executionChain ?? '',
      metricBaseline: metricBaseline ?? '',
      reviewCycle: reviewCycle ?? '',
    };
  }
  return null;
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
        result[currentKey] = existing ? `${existing}\n${text}` : text;
      }
    }
  }

  return result;
}

function extractField(sectionBlocks: DocBlock[], pattern: RegExp): string {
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
