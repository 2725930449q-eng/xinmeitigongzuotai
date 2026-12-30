/**
 * 大模型协议与能力识别（按 实际协议 × 模型 × 接口，不只看服务商名字）
 *
 * 协议：
 * - chat：OpenAI Chat Completions 兼容（DeepSeek、DeepSeek 中转、Gemini 中转、自定义、多数中转站的 GPT）
 * - responses：OpenAI Responses API（OpenAI 官方 GPT；部分中转可能尚未开放）
 * - gemini：Google Gemini 原生 generateContent API（Generative Language API）
 *
 * 能力（保存配置/连接测试/实际调用按此判断）：
 * - chat：文字对话（全部）
 * - stream：流式输出（全部）
 * - tools：函数工具调用（chat 兼容一般认为支持，但需看模型；responses/gemini 支持）
 * - webSearchNative：原生联网能力由协议适配与具体线路专项检测共同决定；未检测的第三方线路保持未知/关闭。
 * - vision：图片理解（按模型名判断：gpt-4o/gpt-4.1/gpt-5/o4、gemini 全系、deepseek-vl 等；中转可用性无法确认）
 * - asrNative：原生语音转写（OpenAI 官方 whisper-1/gpt-4o-transcribe/gpt-4o-mini-transcribe 走 /v1/audio/transcriptions；Gemini 原生支持音频输入理解但返回的是模型回答，仅在官方主域名时启用为「音频理解转写」）
 * - reasoning：原生推理/思考强度参数（OpenAI Responses 的 reasoning.effort；Chat 的 reasoning_effort/thinking；Gemini 原生 thinkingConfig；DeepSeek deepseek-reasoner 原生思考）
 * - usage：流式最后返回 token 用量（OpenAI stream_options.include_usage；Gemini 流式 usageMetadata；DeepSeek 流式默认带 usage）
 * - jsonMode：response_format json_object / Gemini responseMimeType
 */

export type ProviderProtocol = 'chat' | 'responses' | 'gemini';

export const PROVIDER_PROTOCOLS: ProviderProtocol[] = ['chat', 'responses', 'gemini'];

export const PROTOCOL_LABELS: Record<ProviderProtocol, string> = {
  chat: 'OpenAI Chat Completions 兼容',
  responses: 'OpenAI Responses API',
  gemini: 'Gemini 原生 API',
};

/** 思考模式：自动 / 快速 / 标准 / 深度 */
export type ThinkingMode = 'auto' | 'fast' | 'standard' | 'deep';

export const THINKING_MODES: ThinkingMode[] = ['auto', 'fast', 'standard', 'deep'];

export const THINKING_MODE_LABELS: Record<ThinkingMode, string> = {
  auto: '自动',
  fast: '快速',
  standard: '标准',
  deep: '深度思考',
};

export const THINKING_MODE_DESCRIPTIONS: Record<ThinkingMode, string> = {
  auto: '由模型自行决定是否推理，不额外传参',
  fast: '关闭或最低限度推理，优先响应速度',
  standard: '中等强度推理（模型支持时开启）',
  deep: '最高强度推理，适合复杂分析与多步任务',
};

/** 联网模式：关闭 / 自动 / 开启 */
export type WebSearchMode = 'off' | 'auto' | 'on';

export const WEB_SEARCH_MODES: WebSearchMode[] = ['off', 'auto', 'on'];

export const WEB_SEARCH_MODE_LABELS: Record<WebSearchMode, string> = {
  off: '关闭',
  auto: '自动',
  on: '开启',
};

export interface ProviderCapabilities {
  chat: boolean;
  stream: boolean;
  tools: boolean;
  jsonMode: boolean;
  vision: boolean;
  /** 模型官方原生联网搜索（OpenAI Responses web_search / Gemini google_search） */
  webSearchNative: boolean;
  /** 原生语音转写（OpenAI 官方 audio/transcriptions；Gemini 原生音频理解转写） */
  asrNative: boolean;
  /** 是否支持推理强度参数 */
  reasoning: boolean;
  /** 流式是否返回 token 用量 */
  usage: boolean;
  /** 说明（哪些能力未启用及原因） */
  notes: string[];
}

const KNOWN_HOSTS: Array<{ key: string; host: RegExp; protocol: ProviderProtocol; label: string }> = [
  { key: 'openai', host: /^api\.openai\.com$/i, protocol: 'responses', label: 'OpenAI 官方' },
  { key: 'gemini', host: /^generativelanguage\.googleapis\.com$/i, protocol: 'gemini', label: 'Google Gemini 官方' },
  { key: 'deepseek', host: /^api\.deepseek\.com$/i, protocol: 'chat', label: 'DeepSeek 官方' },
  { key: 'anthropic', host: /^api\.anthropic\.com$/i, protocol: 'chat', label: 'Anthropic 官方（需兼容网关）' },
];

export interface ProtocolInference {
  /** 是否为已知官方主域名（只有官方域名才能确认原生联网/原生转写等官方特性） */
  official: boolean;
  officialKind: string | null;
  /** 推荐协议（未显式配置时使用） */
  suggested: ProviderProtocol | null;
  /** 建议的协议（含按模型名推断） */
  reason: string;
}

/**
 * 推断官方主域名与推荐协议。
 * 注意：第三方中转站（非官方域名）无法确认官方特有能力，不默认启用原生联网/原生转写。
 */
export function inferProtocol(baseUrl: string, model?: string): ProtocolInference {
  let host = '';
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    return { official: false, officialKind: null, suggested: null, reason: '地址无法解析' };
  }
  const m = String(model ?? '').trim().toLowerCase();
  for (const h of KNOWN_HOSTS) {
    if (h.host.test(host)) {
      // Gemini 官方域名支持原生协议；但如果地址带 /v1beta/openai 这类兼容路径，则是 OpenAI 兼容协议
      let suggested: ProviderProtocol = h.protocol;
      try {
        const path = new URL(baseUrl).pathname.toLowerCase();
        if (h.key === 'gemini' && (path.includes('/openai') || path.includes('chat/completions'))) suggested = 'chat';
        if (h.key === 'openai' && path.includes('/chat')) suggested = 'chat';
      } catch {
        /* ignore */
      }
      return { official: true, officialKind: h.key, suggested, reason: `识别为${h.label}，默认使用${PROTOCOL_LABELS[suggested]}` };
    }
  }
  // 中转/自建：按模型名给建议
  if (/^gpt-|^o[1-9]|^chatgpt-/.test(m)) {
    return { official: false, officialKind: null, suggested: 'chat', reason: '中转/自定义地址上的 GPT 模型：默认走 Chat Completions 兼容协议；若中转已开放 Responses API 可手动切换' };
  }
  if (/gemini/.test(m)) {
    return { official: false, officialKind: null, suggested: 'chat', reason: '中转/自定义地址上的 Gemini 模型：默认走 Chat Completions 兼容协议；如中转支持原生接口可手动切换' };
  }
  return { official: false, officialKind: null, suggested: 'chat', reason: '非官方已知域名，默认按 OpenAI 兼容协议处理（原生联网/原生转写不启用）' };
}

export function isOfficialHost(baseUrl: string, kind: 'openai' | 'gemini' | 'deepseek'): boolean {
  try {
    const host = new URL(baseUrl).hostname;
    return KNOWN_HOSTS.find((h) => h.key === kind)?.host.test(host) ?? false;
  } catch {
    return false;
  }
}

export type CapabilityTarget = {
  protocol: ProviderProtocol; baseUrl: string; model: string;
  checkedSearch?: boolean; checkedAudio?: boolean; checkedModes?: ThinkingMode[];
};
export function searchOnlyModel(model:string) {
  return /^gpt-(5-search-api|4o(-mini)?-search-preview)(-|$)/i.test(model);
}
// 能构造请求不等于线路可用。中转按项目检测，不能借用另一项的结果。
export function availableAdapters(opts:CapabilityTarget) {
  const model = opts.model.trim().toLowerCase();
  const google = opts.protocol === 'gemini';
  const gModel = /^gemini-(2|3|4-hydrogen)/.test(model) && !/image|tts/.test(model);
  const googleHost = isOfficialHost(opts.baseUrl,'gemini');
  const openaiHost = isOfficialHost(opts.baseUrl,'openai');
  const compatible = /^https:\/\//i.test(opts.baseUrl) && !isOfficialHost(opts.baseUrl,'deepseek') && !(google ? openaiHost : googleHost);
  return {
    chat: !searchOnlyModel(model),
    search: compatible && (google ? gModel : opts.protocol === 'responses' || (openaiHost ? searchOnlyModel(model) : /^(gpt-|gemini-|o[134])/.test(model))),
    audio: compatible && (google ? gModel : /^(whisper-1|gpt-)/.test(model) && !searchOnlyModel(model)),
    thinking: compatible && (google ? /^(gemini-2\.5-(flash|pro)|gemini-4-hydrogen)(-|$)/.test(model) && !/lite|image|audio/.test(model) : /^(o3|o4-mini|gpt-5)(-|\.|$)/.test(model) && !/chat|pro|search/.test(model)),
  };
}
export function detectCapabilities(opts: CapabilityTarget): ProviderCapabilities {
  const protocol = opts.protocol;
  const model = String(opts.model || '').trim().toLowerCase();
  const baseUrl = opts.baseUrl;
  const notes: string[] = [];
  const officialOpenAI = isOfficialHost(baseUrl, 'openai');
  const officialGemini = isOfficialHost(baseUrl, 'gemini');
  const officialDeepSeek = isOfficialHost(baseUrl, 'deepseek');

  let vision = false;
  if (protocol === 'gemini') vision = /gemini/.test(model) || !model;
  else if (/gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|gpt-6|o3|o4|vision|-vl|vl-|deepseek-vl|glm-4v|qwen.*vl|qwen.*vision|claude-3|claude-4|claude-sonnet|claude-opus/.test(model)) vision = true;

  const adapters = availableAdapters(opts);
  const official = protocol === 'gemini' ? officialGemini : officialOpenAI;
  const reasoning = adapters.thinking && (opts.checkedModes !== undefined ? opts.checkedModes.length > 0 : official);
  const webSearchNative = adapters.search && (opts.checkedSearch ?? (official && (protocol !== 'chat' || searchOnlyModel(model))));
  const asrNative = adapters.audio && (opts.checkedAudio ?? (official && !/^gemini-/.test(model) === !officialGemini));
  if (!reasoning) notes.push('未确认可调强度，仅开放自动模式。');
  if (!webSearchNative) notes.push('原生联网未启用；仅可回退到已配置的独立搜索。');
  if (!official && /gemini/.test(model) && protocol === 'chat') notes.push('Chat 检测使用 web_search_options。Google 搜索与思考等级请另存 Gemini 原生配置后分项检测。');

  const jsonMode = officialOpenAI || officialGemini || officialDeepSeek;

  return {
    chat: true,
    stream: true,
    tools: true,
    jsonMode,
    vision,
    webSearchNative,
    asrNative,
    reasoning,
    usage: true,
    notes,
  };
}

/**
 * 思考模式 → 各协议的原生参数。返回 { enabled: false, reason } 表示该模式在此模型不可用（禁用并说明原因）。
 * - auto：不传任何思考/推理参数，让模型自行决定
 * - fast / standard / deep：按协议映射原生强度
 */
export function resolveThinkingParams(
  mode: ThinkingMode,
  opts: CapabilityTarget,
): { enabled: boolean; reason?: string; params?: Record<string, unknown> } {
  const cap = detectCapabilities(opts);
  const protocol = opts.protocol;
  const model = String(opts.model || '').toLowerCase();
  const officialOpenAI = isOfficialHost(opts.baseUrl, 'openai');
  const officialDeepSeek = isOfficialHost(opts.baseUrl, 'deepseek');

  if (mode === 'auto') return { enabled: true, params: {} };
  if (!cap.reasoning || (opts.checkedModes !== undefined && !opts.checkedModes.includes(mode))) {
    return { enabled: false, reason: `当前模型（${opts.model}）未声明支持思考/推理强度参数，${THINKING_MODE_LABELS[mode]}模式已禁用；可使用「自动」。` };
  }
  if (protocol === 'responses') {
    const effort = mode === 'fast' ? 'low' : mode === 'standard' ? 'medium' : 'high';
    return { enabled: true, params: { reasoning: { effort, summary: 'auto' } } };
  }
  if (protocol === 'gemini') {
    if (/^gemini-4-hydrogen(?:-|$)/.test(model)) {
      const thinkingLevel = mode === 'fast' ? 'LOW' : mode === 'standard' ? 'MEDIUM' : 'HIGH';
      return { enabled: true, params: { thinkingConfig: { thinkingLevel, includeThoughts: true } } };
    }
    // Gemini 2.5：thinkingBudget；快速=0（flash 可关），标准=-1 动态，深度=高预算
    const flash = /flash/.test(model);
    const budget = mode === 'fast' ? (flash ? 0 : 128) : mode === 'standard' ? -1 : flash ? 24576 : 32768;
    return { enabled: true, params: { thinkingConfig: { thinkingBudget: budget, includeThoughts: true } } };
  }
  const effort = mode === 'fast' ? 'low' : mode === 'standard' ? 'medium' : 'high';
  return { enabled: true, params: { reasoning_effort: effort } };
}

/** 思考模式可用性列表（给前端展示：哪些模式禁用及原因） */
export function thinkingAvailability(opts: CapabilityTarget): Array<{ mode: ThinkingMode; label: string; enabled: boolean; reason?: string }> {
  return THINKING_MODES.map((mode) => {
    const r = resolveThinkingParams(mode, opts);
    return { mode, label: THINKING_MODE_LABELS[mode], enabled: r.enabled, reason: r.reason };
  });
}

/** 解析「实际使用的模型」：对话可临时覆盖模型（快捷切换只改当前对话/本轮覆盖，不改变全局设置） */
export function resolveThinkingSummary(mode: ThinkingMode, opts: CapabilityTarget): string {
  const r = resolveThinkingParams(mode, opts);
  if (!r.enabled) return `未启用（${r.reason ?? '模型不支持'}）`;
  if (mode === 'auto') return '自动（不传推理参数）';
  return `已启用（${JSON.stringify(r.params ?? {})}）`;
}
