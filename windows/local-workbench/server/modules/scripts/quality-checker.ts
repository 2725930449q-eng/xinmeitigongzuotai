/**
 * 脚本质量五维检查（纯 TypeScript，无任何外部依赖与子进程）。
 *
 * 转写自 zhuque_heuristic_check.py 的核心思路：分数 0-100，**越低越像人写**。
 * 五个维度（权重）：
 *   1. burstiness 句长方差（0.28）—— 人写句子长短交错，AI 句子长度过于均匀
 *   2. perplexity 重复子串（0.24）—— 高频复读 8/12 字以上的中文片段
 *   3. vocab      AI 偏好词与禁用句式（0.22）
 *   4. punct      破折号、提示语冒号、英文引号（0.13）
 *   5. logic      显性逻辑连词密度 + 相邻句同构（0.13）
 *
 * 大字报 / 图集（big_text_poster / image_carousel）跳过 burstiness，按其余权重归一化。
 */

import {
  BANNED_PATTERNS,
  BANNED_PHRASES,
  checkBanned,
  isVisualShortCopyType,
  scanCompliance,
} from './writing-rules';

export interface ScriptQualityOptions {
  /** 内容形式，决定是否跳过句长方差等口播向检查 */
  scriptType?: string | null;
  /** 账号合规禁忌（原文，拆词匹配） */
  complianceTaboos?: string | null;
}

export interface ScriptQualityScores {
  burstiness: number;
  perplexity: number;
  vocab: number;
  punct: number;
  logic: number;
}

export interface ScriptQualityResult {
  /** 综合 AI 味分（0-100，越低越像人写） */
  composite: number;
  scores: ScriptQualityScores;
  bannedHits: string[];
  complianceHits: string[];
  suggestions: string[];
  needsRepair: boolean;
}

export const QUALITY_WEIGHTS = {
  burstiness: 0.28,
  perplexity: 0.24,
  vocab: 0.22,
  punct: 0.13,
  logic: 0.13,
} as const;

/** 口播稿综合分达到该阈值（且正文 ≥ 80 字）就需要定向修补 */
export const REPAIR_COMPOSITE_THRESHOLD = 45;
export const REPAIR_MIN_BODY_CHARS = 80;
/** 修补稿硬禁词减少时，综合分最多允许变差多少（未大幅恶化的容忍度） */
export const REPAIR_ADOPT_TOLERANCE = 10;

/**
 * 修补稿采纳规则：只有修补后 composite 更低，
 * 或硬禁词命中数严格减少且综合分未大幅恶化（≤ before + 10），才采纳新版；否则保留原稿。
 */
export function shouldAdoptRepairResult(
  before: ScriptQualityResult,
  after: ScriptQualityResult,
): boolean {
  if (after.composite < before.composite) return true;
  return (
    after.bannedHits.length < before.bannedHits.length &&
    after.composite <= before.composite + REPAIR_ADOPT_TOLERANCE
  );
}

const LOGIC_CONNECTORS = [
  '因此',
  '所以',
  '然而',
  '但是',
  '此外',
  '同时',
  '而且',
  '并且',
  '首先',
  '其次',
  '最后',
  '总之',
  '综上',
  '由此可见',
  '换言之',
  '与此同时',
];

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function countOccurrences(text: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const index = text.indexOf(needle, from);
    if (index === -1) break;
    count += 1;
    from = index + needle.length;
  }
  return count;
}

/**
 * 只提取 `【正文】` 段内容参与打分，避免【标题】/【标签】/【剪映指令】污染统计。
 * 若没有【】标记则退回全文；有【】标记但没有【正文】段时尽量剥离带标记小节后的剩余正文。
 */
export function extractScriptBody(content: string): string {
  const text = String(content ?? '').replace(/\r\n/g, '\n');
  const match = text.match(/【正文】([\s\S]*?)(?=【[^】]+】|$)/);
  if (match) return match[1].trim();
  if (!/【[^】]+】/.test(text)) return text.trim();
  const stripped = text.replace(/【[^】]+】[\s\S]*?(?=【[^】]+】|$)/g, ' ').trim();
  return stripped || text.trim();
}

function splitSentences(body: string): string[] {
  return body
    .replace(/【[^】]*】/g, ' ')
    .split(/[。！？!?；;\n]+/)
    .map((sentence) => sentence.replace(/[\s"“”"'‘’（）()]/g, ''))
    .filter((sentence) => sentence.length > 0);
}

function sentenceVariance(sentences: string[]): number {
  if (sentences.length === 0) return 0;
  const lengths = sentences.map((sentence) => sentence.length);
  const mean = lengths.reduce((sum, len) => sum + len, 0) / lengths.length;
  const variance = lengths.reduce((sum, len) => sum + (len - mean) ** 2, 0) / lengths.length;
  return Number.isFinite(variance) ? variance : 0;
}

/** 句长方差：<5 高危（100 分）、>=25 安全（0 分），中间线性插值 */
function scoreBurstiness(body: string): { score: number; variance: number; sentenceCount: number } {
  const sentences = splitSentences(body);
  const variance = sentenceVariance(sentences);
  if (sentences.length < 2) return { score: 100, variance, sentenceCount: sentences.length };
  let score = 0;
  if (variance < 5) score = 100;
  else if (variance < 25) score = ((25 - variance) / (25 - 5)) * 100;
  return { score: clampScore(score), variance, sentenceCount: sentences.length };
}

function normalizeForGrams(body: string): string {
  return body.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').toLowerCase();
}

/** 重复出现（次数 ≥2）的纯中文 n-gram 种类集合 */
function repeatedNgrams(text: string, n: number): Set<string> {
  const counts = new Map<string, number>();
  for (let i = 0; i + n <= text.length; i += 1) {
    const gram = text.slice(i, i + n);
    if (!/^[\u4e00-\u9fa5]+$/.test(gram)) continue;
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  const repeated = new Set<string>();
  for (const [gram, count] of counts.entries()) {
    if (count >= 2) repeated.add(gram);
  }
  return repeated;
}

function scorePerplexity(body: string): { score: number; repeated12: number; repeated8: number } {
  const normalized = normalizeForGrams(body);
  if (normalized.length < 8) return { score: 0, repeated12: 0, repeated8: 0 };
  const repeated12 = repeatedNgrams(normalized, 12);
  const repeated8 = repeatedNgrams(normalized, 8);
  // 12 字重复已经隐含 5 个左右的 8 字重复，8 字重复只做补足，避免过度放大
  const raw = repeated12.size * 25 + Math.max(0, repeated8.size - repeated12.size * 5) * 5;
  return { score: clampScore(raw), repeated12: repeated12.size, repeated8: repeated8.size };
}

function scoreVocab(body: string): {
  score: number;
  phraseHits: string[];
  patternHits: string[];
  occurrences: number;
} {
  const phraseHits: string[] = [];
  let occurrences = 0;
  for (const phrase of BANNED_PHRASES) {
    const count = countOccurrences(body, phrase);
    if (count > 0) {
      phraseHits.push(phrase);
      occurrences += count;
    }
  }
  const patternHits: string[] = [];
  for (const item of BANNED_PATTERNS) {
    const matches = body.match(item.pattern);
    if (matches && matches.length > 0) patternHits.push(item.label);
  }
  const bodyLength = Math.max(1, body.replace(/\s/g, '').length);
  const densityPerThousand = (occurrences / bodyLength) * 1000;
  const score = clampScore(
    phraseHits.length * 10 +
      occurrences * 4 +
      patternHits.length * 15 +
      Math.min(densityPerThousand * 2, 20),
  );
  return { score, phraseHits, patternHits, occurrences };
}

function scorePunct(body: string): {
  score: number;
  dashCount: number;
  cueColonCount: number;
  asciiQuoteCount: number;
} {
  const dashCount = (body.match(/——/g) ?? []).length;
  const cueColonCount = (
    body.match(/(?:核心是|原因在于|结论是|关键在于|本质是|重点是|逻辑是)[：:]/g) ?? []
  ).length;
  const asciiQuoteCount = (body.match(/["']/g) ?? []).length;
  const score = clampScore(dashCount * 30 + cueColonCount * 25 + asciiQuoteCount * 4);
  return { score, dashCount, cueColonCount, asciiQuoteCount };
}

function scoreLogic(body: string): {
  score: number;
  connectorCount: number;
  sameShapePairs: number;
} {
  let connectorCount = 0;
  for (const connector of LOGIC_CONNECTORS) {
    connectorCount += countOccurrences(body, connector);
  }
  const bodyLength = Math.max(1, body.replace(/\s/g, '').length);
  const densityPerThousand = (connectorCount / bodyLength) * 1000;

  const sentences = splitSentences(body);
  let sameShapePairs = 0;
  for (let i = 0; i < sentences.length - 1; i += 1) {
    const a = sentences[i];
    const b = sentences[i + 1];
    if (Math.max(a.length, b.length) < 12) continue;
    const commasA = (a.match(/[，,]/g) ?? []).length;
    const commasB = (b.match(/[，,]/g) ?? []).length;
    if (commasA !== commasB) continue;
    const tolerance = Math.max(4, Math.round(Math.max(a.length, b.length) * 0.2));
    if (Math.abs(a.length - b.length) <= tolerance) sameShapePairs += 1;
  }

  const score = clampScore(Math.min(densityPerThousand * 10, 45) + sameShapePairs * 12);
  return { score, connectorCount, sameShapePairs };
}

/** 五维去 AI 味评分（0-100，越低越像人写） */
export function analyzeScriptQuality(
  content: string,
  options: ScriptQualityOptions = {},
): ScriptQualityResult {
  const body = extractScriptBody(content);
  const visual = isVisualShortCopyType(options.scriptType);

  const burstiness = scoreBurstiness(body);
  const perplexity = scorePerplexity(body);
  const vocab = scoreVocab(body);
  const punct = scorePunct(body);
  const logic = scoreLogic(body);

  const scores: ScriptQualityScores = {
    burstiness: visual ? 0 : burstiness.score,
    perplexity: perplexity.score,
    vocab: vocab.score,
    punct: punct.score,
    logic: logic.score,
  };

  let compositeRaw: number;
  if (visual) {
    // 大字报/图集：跳过 burstiness，其余按权重归一化
    const totalWeight =
      QUALITY_WEIGHTS.perplexity + QUALITY_WEIGHTS.vocab + QUALITY_WEIGHTS.punct + QUALITY_WEIGHTS.logic;
    compositeRaw =
      (scores.perplexity * QUALITY_WEIGHTS.perplexity +
        scores.vocab * QUALITY_WEIGHTS.vocab +
        scores.punct * QUALITY_WEIGHTS.punct +
        scores.logic * QUALITY_WEIGHTS.logic) /
      totalWeight;
  } else {
    compositeRaw =
      scores.burstiness * QUALITY_WEIGHTS.burstiness +
      scores.perplexity * QUALITY_WEIGHTS.perplexity +
      scores.vocab * QUALITY_WEIGHTS.vocab +
      scores.punct * QUALITY_WEIGHTS.punct +
      scores.logic * QUALITY_WEIGHTS.logic;
  }
  const composite = clampScore(compositeRaw);

  const bannedHits = checkBanned(body);
  const complianceHits = scanCompliance(body, options.complianceTaboos);

  const suggestions: string[] = [];
  if (!visual && burstiness.sentenceCount >= 2 && burstiness.variance < 5) {
    suggestions.push('句子长度过于均匀：穿插 3-8 字短句/停顿，不要每句一样长');
  }
  if (perplexity.score > 0) {
    suggestions.push(
      `存在重复片段（重复 12 字片段 ${perplexity.repeated12} 个、8 字片段 ${perplexity.repeated8} 个）：换说法，避免复读`,
    );
  }
  if (vocab.phraseHits.length > 0) {
    suggestions.push(`命中套话/黑话：${vocab.phraseHits.slice(0, 12).join('、')}`);
  }
  if (vocab.patternHits.length > 0) {
    suggestions.push(`命中禁用句式：${vocab.patternHits.join('、')}`);
  }
  if (punct.dashCount > 0) {
    suggestions.push('出现破折号——：改成句号或直接换句，禁止揭晓式破折号');
  }
  if (punct.cueColonCount > 0) {
    suggestions.push('出现提示语冒号（核心是：/原因在于：/结论是：）：去掉提示语直接说');
  }
  if (punct.asciiQuoteCount > 0) {
    suggestions.push('出现英文直引号：统一使用中文引号，不要中英文引号混用');
  }
  if (logic.sameShapePairs > 0) {
    suggestions.push('相邻句长度与逗号数同构：打破对仗式排比，改成自然长短句');
  }
  if (logic.connectorCount >= 3) {
    suggestions.push('显性逻辑连词（然而/因此/此外…）偏多：删掉连接词，直接用事实推进');
  }
  if (complianceHits.length > 0) {
    suggestions.push(`合规提醒（仅标注，不擅自改写事实）：${complianceHits.join('、')}`);
  }

  const bodyLength = body.replace(/\s/g, '').length;
  const needsRepair =
    bannedHits.length > 0 ||
    (!visual && composite >= REPAIR_COMPOSITE_THRESHOLD && bodyLength >= REPAIR_MIN_BODY_CHARS);

  return {
    composite,
    scores,
    bannedHits,
    complianceHits,
    suggestions,
    needsRepair,
  };
}

/** 选题批量质检：黑话/AI 偏好词 + 同批雷同开头（前 4 字重复 ≥3 次） */
export interface TopicBatchQualityInput {
  title?: string | null;
  coreHook?: string | null;
}

export interface TopicBatchQualityResult {
  blackWordHits: Array<{ index: number; field: 'title' | 'coreHook'; word: string }>;
  similarOpenings: Array<{ prefix: string; count: number; indexes: number[] }>;
  issues: string[];
  needsRewrite: boolean;
}

/** 选题标题里额外禁用的营销情绪词/英文黑话 */
export const TOPIC_EXTRA_BLACK_WORDS = [
  '绝绝子',
  '破防',
  '震惊',
  '震撼',
  '炸裂',
  '天花板',
  '王炸',
  '封神',
  '吊打',
  '完胜',
  'matrix',
];

export function normalizeTopicOpening(title: string): string {
  return Array.from(
    String(title ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s“”‘’"'「」『』（）()【】[\]{}、，。！？!?：:；;\-_—…]/g, ''),
  )
    .slice(0, 4)
    .join('');
}

export function analyzeTopicBatchQuality(topics: TopicBatchQualityInput[]): TopicBatchQualityResult {
  const blackWords = [...BANNED_PHRASES, ...TOPIC_EXTRA_BLACK_WORDS];
  const blackWordHits: TopicBatchQualityResult['blackWordHits'] = [];

  topics.forEach((topic, index) => {
    for (const field of ['title', 'coreHook'] as const) {
      const raw = String(topic?.[field] ?? '');
      if (!raw) continue;
      const lower = raw.toLowerCase();
      for (const word of blackWords) {
        const needle = /^[a-z]+$/.test(word) ? lower : raw;
        if (needle.includes(word)) {
          blackWordHits.push({ index, field, word });
        }
      }
    }
  });

  const prefixMap = new Map<string, number[]>();
  topics.forEach((topic, index) => {
    const prefix = normalizeTopicOpening(String(topic?.title ?? ''));
    if (prefix.length < 4) return;
    const list = prefixMap.get(prefix) ?? [];
    list.push(index);
    prefixMap.set(prefix, list);
  });
  const similarOpenings: TopicBatchQualityResult['similarOpenings'] = [];
  for (const [prefix, indexes] of prefixMap.entries()) {
    if (indexes.length >= 3) similarOpenings.push({ prefix, count: indexes.length, indexes });
  }

  const issues: string[] = [];
  const uniqueHits = new Map<string, { field: string; word: string; indexes: Set<number> }>();
  for (const hit of blackWordHits) {
    const key = `${hit.field}:${hit.word}`;
    const entry = uniqueHits.get(key) ?? { field: hit.field, word: hit.word, indexes: new Set<number>() };
    entry.indexes.add(hit.index);
    uniqueHits.set(key, entry);
  }
  for (const entry of uniqueHits.values()) {
    const fieldLabel = entry.field === 'title' ? '标题' : '核心看点';
    issues.push(
      `${fieldLabel}命中黑话/AI 词「${entry.word}」（第 ${[...entry.indexes].map((i) => i + 1).join('、')} 条）`,
    );
  }
  for (const opening of similarOpenings) {
    issues.push(
      `开头雷同：「${opening.prefix}」重复出现 ${opening.count} 次（第 ${opening.indexes.map((i) => i + 1).join('、')} 条）`,
    );
  }

  return {
    blackWordHits,
    similarOpenings,
    issues,
    needsRewrite: blackWordHits.length > 0 || similarOpenings.length > 0,
  };
}

/**
 * 脚本结构化摘要（≤120 字）：确定性本地提取，不消耗 API。
 * 优先取【标题】+【正文】前 80 字。
 */
export function buildScriptSummary(content: string, fallbackTitle?: string | null): string {
  const text = String(content ?? '');
  const titleMatch = text.match(/【标题】\s*([^\n【]+)/);
  const title =
    (titleMatch?.[1] ?? '')
      .replace(/^["'“”《》\s]+|["'“”《》\s]+$/g, '')
      .trim() || String(fallbackTitle ?? '').trim();
  const body = extractScriptBody(text).replace(/\s+/g, ' ').trim();
  const parts: string[] = [];
  if (title) parts.push(title.slice(0, 40));
  if (body) parts.push(body.slice(0, 80));
  const summary = parts.join('｜').replace(/\s+/g, ' ').trim();
  return summary.slice(0, 120);
}
