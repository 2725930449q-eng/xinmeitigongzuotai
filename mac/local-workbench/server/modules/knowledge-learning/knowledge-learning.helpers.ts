/**
 * 知识学习模块的纯函数工具：文件名解码、来源定位、文本分块、相关性打分、时效判定。
 * 不依赖 Nest 容器，便于隔离测试直接引用。
 */
import type { KnowledgeOriginType, KnowledgeScope, KnowledgeSourceType } from '@shared/api.interface';

/** busboy 默认按 latin1 解析 multipart 文件名，浏览器上传的是 UTF-8 字节，这里还原中文文件名。 */
export function decodeMultipartFileName(name: string): string {
  if (!name) return name;
  if (!/[\u0080-\u00ff]/.test(name)) return name;
  try {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (decoded && !decoded.includes('\uFFFD')) return decoded;
    return name;
  } catch {
    return name;
  }
}

export const SUPPORTED_EXTENSIONS: Record<string, KnowledgeSourceType> = {
  '.pdf': 'pdf',
  '.doc': 'word',
  '.docx': 'word',
  '.xls': 'excel',
  '.xlsx': 'excel',
  '.csv': 'csv',
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.txt': 'txt',
  '.mp3': 'audio',
  '.wav': 'audio',
  '.m4a': 'audio',
  '.aac': 'audio',
  '.ogg': 'audio',
  '.opus': 'audio',
  '.flac': 'audio',
  '.wma': 'audio',
  '.mp4': 'video',
  '.mov': 'video',
  '.avi': 'video',
  '.mkv': 'video',
  '.webm': 'video',
  '.m4v': 'video',
  '.flv': 'video',
};

export function sourceTypeFromFileName(fileName: string): KnowledgeSourceType | null {
  const lower = fileName.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return null;
  return SUPPORTED_EXTENSIONS[lower.slice(dot)] ?? null;
}

/** 毫秒 → mm:ss（超过 1 小时为 hh:mm:ss） */
export function formatTimeMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 把长文本切成带来源定位的文本块；PDF/音频按原分页/分段时间，纯文本按长度分块。 */
export function chunkPlainText(
  text: string,
  options: { maxChars?: number; locatorPrefix?: string; markdownHeadings?: boolean } = {},
): { locator: string; text: string }[] {
  const maxChars = options.maxChars ?? 1200;
  const cleaned = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!cleaned) return [];
  const blocks: { locator: string; text: string }[] = [];
  if (options.markdownHeadings) {
    const sections = splitMarkdownSections(cleaned);
    for (const section of sections) {
      const locator = `章节：${(section.heading || '正文').slice(0, 40)}`;
      for (const piece of splitByLength(section.body, maxChars)) {
        blocks.push({ locator, text: piece });
      }
    }
    return blocks;
  }
  const pieces = splitByLength(cleaned, maxChars);
  pieces.forEach((piece, index) => {
    blocks.push({ locator: `第${index + 1}段`, text: piece });
  });
  return blocks;
}

/** 纯文本分块时按段落边界切，尽量不截断句子。 */
export function splitByLength(text: string, maxChars: number): string[] {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const result: string[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer.trim()) result.push(buffer.trim());
    buffer = '';
  };
  for (const paragraph of paragraphs.length > 0 ? paragraphs : [text]) {
    if (paragraph.length > maxChars) {
      flush();
      for (let i = 0; i < paragraph.length; i += maxChars) {
        const piece = paragraph.slice(i, i + maxChars).trim();
        if (piece) result.push(piece);
      }
      continue;
    }
    if (buffer && buffer.length + paragraph.length + 2 > maxChars) flush();
    buffer = buffer ? `${buffer}\n\n${paragraph}` : paragraph;
  }
  flush();
  return result;
}

export function splitMarkdownSections(text: string): { heading: string; body: string }[] {
  const lines = text.split('\n');
  const sections: { heading: string; body: string }[] = [];
  let current: { heading: string; lines: string[] } = { heading: '', lines: [] };
  const push = () => {
    const body = current.lines.join('\n').trim();
    if (body || current.heading) sections.push({ heading: current.heading, body });
  };
  for (const line of lines) {
    const match = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (match) {
      push();
      current = { heading: match[2].trim(), lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  push();
  return sections.filter((s) => s.body || s.heading);
}

/** WAV 头部解析：判断是否为 16bit PCM 并估算时长（用于 DeepSeek 转写通道的前置能力检查）。 */
export function inspectWav(buffer: Buffer): { ok: boolean; durationSeconds?: number; reason?: string } {
  if (buffer.length < 44) return { ok: false, reason: '音频文件过短或不是有效的 WAV 文件' };
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return { ok: false, reason: '文件不是标准 WAV 格式（缺少 RIFF/WAVE 头）' };
  }
  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataSize = 0;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ' && offset + 24 <= buffer.length) {
      audioFormat = buffer.readUInt16LE(offset + 8);
      channels = buffer.readUInt16LE(offset + 10);
      sampleRate = buffer.readUInt32LE(offset + 12);
      bitsPerSample = buffer.readUInt16LE(offset + 22);
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, buffer.length - offset - 8);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  if (audioFormat !== 1) {
    return { ok: false, reason: '当前本地转写通道只支持 16bit PCM WAV（未压缩）' };
  }
  if (bitsPerSample !== 16) {
    return { ok: false, reason: `当前本地转写通道只支持 16bit PCM WAV（该文件为 ${bitsPerSample || '未知'}bit）` };
  }
  if (!channels || !sampleRate) return { ok: false, reason: 'WAV 文件头缺少声道/采样率信息' };
  const bytesPerSecond = sampleRate * channels * (bitsPerSample / 8);
  const durationSeconds = bytesPerSecond > 0 ? dataSize / bytesPerSecond : 0;
  return { ok: true, durationSeconds };
}

/** 检索/打分的文本归一化：小写、压缩空白 */
export function normalizeText(text: string): string {
  return (text || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * 从中文/英文混合文本提取检索词元：中文取二元组 + 连续段，英文数字取长度>=2的单词。
 * 去重后返回，最多 limit 个。
 */
export function tokenize(text: string, limit = 60): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  const tokens = new Set<string>();
  // 英文/数字词
  for (const word of norm.match(/[a-z0-9]{2,}/g) ?? []) {
    if (word.length <= 20) tokens.add(word);
  }
  // 中文连续段 → 二元组（并保留 2-4 字片段）
  for (const run of norm.match(/[\u4e00-\u9fff]{2,}/g) ?? []) {
    for (let i = 0; i < run.length - 1; i += 1) {
      tokens.add(run.slice(i, i + 2));
      if (i + 3 <= run.length && run.length <= 12) tokens.add(run.slice(i, i + 3));
    }
  }
  // 常见标点/虚词二元组无意义，这里只做极简过滤
  const stop = new Set(['的的', '了了', '是是', '在在', '和和', '与与', '及及', '或或', '这这', '那那', '我们', '你们', '他们', '一个', '可以', '以及', '进行', '通过', '如果', '因为', '所以', '但是']);
  return [...tokens].filter((t) => !stop.has(t)).slice(0, limit);
}

export interface ScoreFields {
  title: string;
  content: string;
  category: string;
  applicableScene: string;
  tags: string[];
  docTitle: string;
  docSummary: string;
}

export interface ScoreWeights {
  title: number;
  tags: number;
  category: number;
  scene: number;
  content: number;
  docTitle: number;
  docSummary: number;
}

const DEFAULT_WEIGHTS: ScoreWeights = {
  title: 4,
  tags: 3,
  category: 2.5,
  scene: 2,
  content: 1,
  docTitle: 2,
  docSummary: 1.5,
};

/** 计算一条知识条目与检索词的相关性得分（词元命中次数 × 字段权重）。 */
export function scoreKnowledgeItem(
  tokens: string[],
  fields: ScoreFields,
  weights: ScoreWeights = DEFAULT_WEIGHTS,
): number {
  if (tokens.length === 0) return 0;
  const title = normalizeText(fields.title);
  const tags = normalizeText(fields.tags.join(' '));
  const category = normalizeText(fields.category);
  const scene = normalizeText(fields.applicableScene);
  const content = normalizeText(fields.content);
  const docTitle = normalizeText(fields.docTitle);
  const docSummary = normalizeText(fields.docSummary);
  let score = 0;
  for (const token of tokens) {
    if (title.includes(token)) score += weights.title;
    if (tags.includes(token)) score += weights.tags;
    if (category.includes(token)) score += weights.category;
    if (scene.includes(token)) score += weights.scene;
    if (content.includes(token)) score += weights.content;
    if (docTitle.includes(token)) score += weights.docTitle;
    if (docSummary.includes(token)) score += weights.docSummary;
  }
  return score;
}

export const ORIGIN_LABELS: Record<KnowledgeOriginType, string> = {
  platform_rule: '平台官方规则',
  course_view: '课程观点',
  personal_experience: '个人经验',
  unknown: '未注明来源性质',
};

export const SCOPE_LABELS: Record<KnowledgeScope, string> = {
  global: '全局通用',
  client: '客户专属',
  account: '账号专属',
  persona: '个人私密',
};

/** 资料日期是否过旧（超过 months 个月），用于过时提示 */
export function isStaleDate(sourceDate: string | null | undefined, months = 18): boolean {
  if (!sourceDate) return false;
  const date = new Date(`${String(sourceDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return false;
  const threshold = new Date();
  threshold.setMonth(threshold.getMonth() - months);
  return date.getTime() < threshold.getTime();
}

export function toDateOnly(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value).trim();
  const m = text.match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
}

export function isoString(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed as T[];
    } catch {
      /* ignore */
    }
  }
  return [];
}
