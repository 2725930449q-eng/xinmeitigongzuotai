/**
 * 多协议运行时适配（纯函数，不发起请求、不依赖 Nest，便于隔离测试）
 *
 * 支持三种协议：
 * - chat：OpenAI Chat Completions 兼容（DeepSeek、自定义、中转）
 * - responses：OpenAI Responses API（官方 GPT）
 * - gemini：Google Gemini 原生 generateContent / streamGenerateContent
 *
 * 这里的转换只做「请求体构造」「SSE 事件解析」「非流式响应文字提取」，
 * 路由（何时用原生联网、何时回退独立搜索）由调用方决定。
 */
import type { ProviderProtocol } from './protocol';

export const DEEPSEEK_ORIGIN = 'https://api.deepseek.com';
export const DEEPSEEK_DEFAULT_MODEL = 'deepseek-flash';

function officialDeepSeek(baseUrl: string): boolean {
  try { return new URL(baseUrl).origin === DEEPSEEK_ORIGIN; }
  catch { return false; } // 无效地址仍由原配置校验处理。
}

export function effectiveModel(baseUrl: string, model: string): string {
  return (model === 'deepseek-chat' || model === 'deepseek-reasoner') && officialDeepSeek(baseUrl)
    ? DEEPSEEK_DEFAULT_MODEL : model;
}

export function flashChatDefaults(baseUrl: string, model: string, thinking?: unknown) {
  if (model !== DEEPSEEK_DEFAULT_MODEL || !officialDeepSeek(baseUrl)) return {};
  // 即使精简参数重试，也保留调用方明确指定的模式。
  return { thinking: thinking ?? { type: 'disabled' } };
}

export type RuntimeProtocol = ProviderProtocol;

export interface RuntimeTarget {
  baseUrl: string;
  model: string;
  apiKey: string;
  protocol: RuntimeProtocol;
}

export interface RuntimeTokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface RuntimeCitation {
  title: string;
  url: string;
  siteName?: string | null;
}

/** 中转线路可能只给 Markdown 或裸链接。只解析检索结果，不访问返回的 URL。 */
export function searchEvidence(text: string, citations: RuntimeCitation[] = []) {
  const summary = text.replace(/\[span_\d+\]\((?:start|end)_span\)/gi, '').trim();
  const refs = new Map<string, RuntimeCitation>();
  function add(raw: string, title?: string) {
    if (refs.size >= 10 || !raw || raw.length > 2048) return;
    try {
      const u = new URL(raw);
      if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !u.hostname.includes('.') ||
          /(?:^|\.)(?:localhost|local|internal)$|^\d+\.\d+\.\d+\.\d+$/i.test(u.hostname)) return;
      if (!refs.has(u.href)) refs.set(u.href, { title: title?.trim().slice(0, 160) || u.hostname, url: raw });
    } catch { /* 忽略不完整的链接 */ }
  }
  for (const c of citations) add(c.url, c.title);
  for (const match of summary.matchAll(/(?:\[([^\]\n]{1,180})\]\()?(https?:\/\/[^\s<>"'`\[\]（）。，；！？、)]+)/gi)) {
    add(match[2].replace(/[.,;:!？]+$/, ''), match[1]);
  }
  return { summary, refs: Array.from(refs.values()) };
}

export interface RuntimeDelta {
  content?: string;
  reasoningContent?: string;
  toolCalls?: { index: number; id?: string; name?: string; arguments?: string }[];
  finishReason?: string | null;
  usage?: RuntimeTokenUsage;
  citations?: RuntimeCitation[];
}

export interface RuntimeMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface RuntimeToolDef {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface RuntimeRequestOptions {
  stream: boolean;
  tools?: RuntimeToolDef[];
  temperature?: number;
  /** 原生推理参数（已由 resolveThinkingParams 生成，可能是 reasoning_effort / reasoning / thinkingConfig） */
  thinkingParams?: Record<string, unknown>;
  /** 是否启用原生联网搜索（Responses: web_search；Gemini: google_search） */
  nativeWebSearch?: boolean;
  /** 是否要求 JSON 输出（textToJson） */
  jsonMode?: boolean;
  /** 是否请求流式用量（chat: stream_options.include_usage） */
  includeUsage?: boolean;
  /** 降级重试：去掉可能不被服务端接受的扩展参数 */
  relaxed?: boolean;
}

export interface RuntimeRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/* ============================ 通用工具 ============================ */

export function trimBase(baseUrl: string): string {
  return String(baseUrl || '').trim().replace(/\/+$/, '');
}

/** Gemini 原生 API 的根地址：配置里可能是 https://generativelanguage.googleapis.com 或带 /v1beta */
export function geminiRoot(baseUrl: string): string {
  const base = trimBase(baseUrl);
  if (/\/v1(beta)?$/.test(base)) return base;
  return `${base}/v1beta`;
}

function geminiModelPath(model: string): string {
  return encodeURIComponent(String(model || '').replace(/^models\//, ''));
}

/* ============================ 消息/工具转换 ============================ */

type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string };

/** 从任意 content 提取纯文字 */
export function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return content == null ? '' : String(content);
}

/** 把 content 解析成文本块 + 图片块 */
export function contentParts(content: unknown): ContentPart[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  if (!Array.isArray(content)) return content == null ? [] : [{ type: 'text', text: String(content) }];
  const parts: ContentPart[] = [];
  for (const raw of content) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item.type === 'text' && typeof item.text === 'string') {
      parts.push({ type: 'text', text: item.text });
    } else if (item.type === 'image_url') {
      const img = item.image_url as { url?: unknown } | string | undefined;
      const url = typeof img === 'string' ? img : img && typeof img.url === 'string' ? img.url : '';
      if (url) parts.push({ type: 'image', url });
    }
  }
  return parts;
}

function parseDataUrl(url: string): { mimeType: string; data: string } | null {
  const m = /^data:([^;,]+);base64,(.+)$/i.exec(url);
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
}

/* ============================ 请求体构造 ============================ */

export function buildChatRequest(
  target: RuntimeTarget,
  messages: RuntimeMessage[] | Array<{ role: string; content: unknown }>,
  options: RuntimeRequestOptions,
): RuntimeRequest {
  const model = effectiveModel(target.baseUrl, target.model);
  const body: Record<string, unknown> = {
    model,
    ...flashChatDefaults(target.baseUrl, model, options.thinkingParams?.thinking),
    messages,
    stream: options.stream,
  };
  if (options.nativeWebSearch && !options.relaxed) body.web_search_options = {};
  if (options.stream && options.includeUsage && !options.relaxed) {
    body.stream_options = { include_usage: true };
  }
  if (options.tools && options.tools.length > 0) {
    body.tools = options.tools;
    body.tool_choice = 'auto';
  }
  if (!/^(gpt-5|o[134])/.test(target.model) && typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
    body.temperature = options.temperature;
  }
  if (options.jsonMode && !options.relaxed) {
    body.response_format = { type: 'json_object' };
  }
  if (options.thinkingParams && !options.relaxed) {
    // chat 协议只保留 reasoning_effort / thinking 这类顶层参数
    for (const [k, v] of Object.entries(options.thinkingParams)) {
      if (k === 'reasoning_effort' || k === 'thinking') body[k] = v;
    }
  }
  return {
    url: `${trimBase(target.baseUrl)}/chat/completions`,
    headers: {
      Authorization: `Bearer ${target.apiKey}`,
      'Content-Type': 'application/json',
    },
    body,
  };
}

function convertResponsesInput(messages: RuntimeMessage[]): { instructions?: string; input: Record<string, unknown>[] } {
  let instructions: string | undefined;
  const input: Record<string, unknown>[] = [];
  for (const m of messages) {
    if (m.role === 'system') {
      const text = contentToText(m.content);
      instructions = instructions ? `${instructions}\n\n${text}` : text;
      continue;
    }
    if (m.role === 'tool') {
      input.push({
        type: 'function_call_output',
        call_id: m.tool_call_id ?? '',
        output: contentToText(m.content),
      });
      continue;
    }
    if (m.role === 'assistant') {
      const text = contentToText(m.content);
      if (text.trim()) input.push({ role: 'assistant', content: text });
      for (const call of m.tool_calls ?? []) {
        input.push({
          type: 'function_call',
          call_id: call.id,
          name: call.function.name,
          arguments: call.function.arguments,
        });
      }
      continue;
    }
    // user
    const parts = contentParts(m.content);
    const content = parts.map((p) =>
      p.type === 'text'
        ? { type: 'input_text', text: p.text }
        : { type: 'input_image', image_url: p.url },
    );
    input.push({ role: 'user', content: content.length === 1 && content[0].type === 'input_text' ? content[0].text : content });
  }
  return { instructions, input };
}

function convertResponsesTools(tools: RuntimeToolDef[]): Record<string, unknown>[] {
  return tools.map((t) => ({
    type: 'function',
    name: t.function.name,
    description: t.function.description,
    parameters: t.function.parameters,
    strict: false,
  }));
}

export function buildResponsesRequest(
  target: RuntimeTarget,
  messages: RuntimeMessage[] | Array<{ role: string; content: unknown }>,
  options: RuntimeRequestOptions,
): RuntimeRequest {
  const { instructions, input } = convertResponsesInput(messages as RuntimeMessage[]);
  const body: Record<string, unknown> = {
    model: target.model,
    input,
    stream: options.stream,
    store: false,
  };
  if (instructions) body.instructions = instructions;
  if (!/^(gpt-5|o[134])/.test(target.model) && typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
    body.temperature = options.temperature;
  }
  const tools: Record<string, unknown>[] = [];
  if (options.tools && options.tools.length > 0) tools.push(...convertResponsesTools(options.tools));
  if (options.nativeWebSearch && !options.relaxed) {
    tools.push({ type: 'web_search' });
    body.tool_choice = { type: 'web_search' };
  }
  if (tools.length > 0) body.tools = tools;
  if (options.jsonMode && !options.relaxed) {
    body.text = { format: { type: 'json_object' } };
  }
  if (options.thinkingParams && !options.relaxed) {
    if (options.thinkingParams.reasoning) body.reasoning = options.thinkingParams.reasoning;
  }
  return {
    url: `${trimBase(target.baseUrl)}/responses`,
    headers: {
      Authorization: `Bearer ${target.apiKey}`,
      'Content-Type': 'application/json',
    },
    body,
  };
}

/** Gemini 的 Schema 只接受部分 JSON Schema 字段，递归清理不支持的键 */
export function sanitizeGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map((item) => sanitizeGeminiSchema(item));
  if (!schema || typeof schema !== 'object') return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (['additionalProperties', '$schema', 'default', 'exclusiveMinimum', 'exclusiveMaximum', '$id', '$ref', 'definitions'].includes(k)) continue;
    if (k === 'type' && Array.isArray(v)) {
      // Gemini 用 nullable 表达可空
      const types = (v as unknown[]).filter((x) => typeof x === 'string') as string[];
      const nullable = types.includes('null');
      const real = types.find((x) => x !== 'null') ?? 'string';
      out.type = real;
      if (nullable) out.nullable = true;
      continue;
    }
    if (k === 'properties' && v && typeof v === 'object') {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) props[pk] = sanitizeGeminiSchema(pv);
      out.properties = props;
      continue;
    }
    if (k === 'items') {
      out.items = sanitizeGeminiSchema(v);
      continue;
    }
    out[k] = v;
  }
  return out;
}

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  fileData?: { mimeType: string; fileUri: string };
  functionCall?: { name: string; args: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  thought?: boolean;
}

function convertGeminiContents(messages: RuntimeMessage[]): {
  systemInstruction?: { parts: { text: string }[] };
  contents: Array<{ role: 'user' | 'model'; parts: GeminiPart[] }>;
} {
  const systemTexts: string[] = [];
  const contents: Array<{ role: 'user' | 'model'; parts: GeminiPart[] }> = [];
  const callIdToName = new Map<string, string>();
  for (const m of messages) {
    if (m.role === 'system') {
      systemTexts.push(contentToText(m.content));
      continue;
    }
    if (m.role === 'tool') {
      const name = callIdToName.get(m.tool_call_id ?? '') ?? 'tool';
      let response: Record<string, unknown>;
      try {
        const parsed = JSON.parse(contentToText(m.content) || '{}');
        response = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : { result: parsed };
      } catch {
        response = { result: contentToText(m.content) };
      }
      // Gemini 要求 functionResponse.response 是对象
      contents.push({ role: 'user', parts: [{ functionResponse: { name, response } }] });
      continue;
    }
    if (m.role === 'assistant') {
      const parts: GeminiPart[] = [];
      const text = contentToText(m.content);
      if (text.trim()) parts.push({ text });
      for (const call of m.tool_calls ?? []) {
        callIdToName.set(call.id, call.function.name);
        let args: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(call.function.arguments || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
        } catch {
          args = {};
        }
        parts.push({ functionCall: { name: call.function.name, args } });
      }
      if (parts.length > 0) contents.push({ role: 'model', parts });
      continue;
    }
    // user
    const parts: GeminiPart[] = [];
    for (const p of contentParts(m.content)) {
      if (p.type === 'text') parts.push({ text: p.text });
      else {
        const dataUrl = parseDataUrl(p.url);
        if (dataUrl) parts.push({ inlineData: { mimeType: dataUrl.mimeType, data: dataUrl.data } });
        else parts.push({ fileData: { mimeType: 'image/jpeg', fileUri: p.url } });
      }
    }
    contents.push({ role: 'user', parts });
  }
  return {
    ...(systemTexts.length > 0 ? { systemInstruction: { parts: systemTexts.map((text) => ({ text })) } } : {}),
    contents,
  };
}

export function buildGeminiRequest(
  target: RuntimeTarget,
  messages: RuntimeMessage[] | Array<{ role: string; content: unknown }>,
  options: RuntimeRequestOptions,
): RuntimeRequest {
  const { systemInstruction, contents } = convertGeminiContents(messages as RuntimeMessage[]);
  const generationConfig: Record<string, unknown> = {};
  if (typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
    generationConfig.temperature = options.temperature;
  }
  if (Object.keys(generationConfig).length === 0) generationConfig.maxOutputTokens = 8192;
  if (options.jsonMode && !options.relaxed) generationConfig.responseMimeType = 'application/json';
  if (options.thinkingParams?.thinkingConfig && !options.relaxed) {
    generationConfig.thinkingConfig = options.thinkingParams.thinkingConfig;
  }
  const body: Record<string, unknown> = { contents, generationConfig };
  if (systemInstruction) body.systemInstruction = systemInstruction;
  const tools: Record<string, unknown>[] = [];
  if (options.tools && options.tools.length > 0) {
    tools.push({
      functionDeclarations: options.tools.map((t) => ({
        name: t.function.name,
        description: t.function.description,
        parameters: sanitizeGeminiSchema(t.function.parameters),
      })),
    });
  }
  if (options.nativeWebSearch && !options.relaxed) tools.push({ google_search: {} });
  if (tools.length > 0) body.tools = tools;
  const root = geminiRoot(target.baseUrl);
  const action = options.stream ? ':streamGenerateContent?alt=sse' : ':generateContent';
  return {
    url: `${root}/models/${geminiModelPath(target.model)}${action}`,
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': target.apiKey,
    },
    body,
  };
}

export function buildRuntimeRequest(
  target: RuntimeTarget,
  messages: RuntimeMessage[] | Array<{ role: string; content: unknown }>,
  options: RuntimeRequestOptions,
): RuntimeRequest {
  if (target.protocol === 'responses') return buildResponsesRequest(target, messages, options);
  if (target.protocol === 'gemini') return buildGeminiRequest(target, messages, options);
  return buildChatRequest(target, messages, options);
}

/* ============================ 非流式响应提取 ============================ */

function normalizeUsage(raw: unknown): RuntimeTokenUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, unknown>;
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const prompt = num(u.prompt_tokens) ?? num(u.input_tokens) ?? num(u.promptTokenCount);
  const completion = num(u.completion_tokens) ?? num(u.output_tokens) ?? num(u.candidatesTokenCount);
  const total = num(u.total_tokens) ?? num(u.totalTokenCount);
  if (prompt === undefined && completion === undefined && total === undefined) return undefined;
  return {
    ...(prompt !== undefined ? { promptTokens: prompt } : {}),
    ...(completion !== undefined ? { completionTokens: completion } : {}),
    ...(total !== undefined ? { totalTokens: total } : {}),
  };
}

function extractAnnotations(output: unknown): RuntimeCitation[] {
  const citations: RuntimeCitation[] = [];
  if (!Array.isArray(output)) return citations;
  for (const item of output as Array<Record<string, unknown>>) {
    const content = Array.isArray(item.content) ? (item.content as Array<Record<string, unknown>>) : [];
    for (const c of content) {
      const annotations = Array.isArray(c.annotations) ? (c.annotations as Array<Record<string, unknown>>) : [];
      for (const a of annotations) {
        if (!a || (a.type && a.type !== 'url_citation')) continue;
        const link = (a.url_citation ?? a) as Record<string,unknown>;
        const url = typeof link.url === 'string' ? link.url : '';
        if (!url) continue;
        const title = typeof link.title === 'string' && link.title ? link.title : url;
        citations.push({ title, url });
      }
    }
  }
  return dedupeCitations(citations);
}

function extractGeminiGrounding(payload: Record<string, unknown>): RuntimeCitation[] {
  const citations: RuntimeCitation[] = [];
  const candidates = Array.isArray(payload.candidates) ? (payload.candidates as Array<Record<string, unknown>>) : [];
  for (const c of candidates) {
    const meta = c.groundingMetadata as Record<string, unknown> | undefined;
    const chunks = meta && Array.isArray(meta.groundingChunks) ? (meta.groundingChunks as Array<Record<string, unknown>>) : [];
    for (const chunk of chunks) {
      const web = chunk.web as Record<string, unknown> | undefined;
      if (web && typeof web.uri === 'string' && web.uri) {
        citations.push({
          title: typeof web.title === 'string' && web.title ? web.title : web.uri,
          url: web.uri,
        });
      }
    }
  }
  return dedupeCitations(citations);
}

export function dedupeCitations(list: RuntimeCitation[]): RuntimeCitation[] {
  const seen = new Set<string>();
  const out: RuntimeCitation[] = [];
  for (const c of list) {
    if (!c.url || seen.has(c.url)) continue;
    try { const u = new URL(c.url); if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) continue; } catch { continue; }
    seen.add(c.url);
    out.push(c);
  }
  return out;
}

/** 从非流式响应提取文字 + 用量 + 引用 */
export function extractNonStreamResponse(
  protocol: RuntimeProtocol,
  payload: unknown,
): { text: string; reasoning?: string; usage?: RuntimeTokenUsage; citations?: RuntimeCitation[] } {
  const p = (payload ?? {}) as Record<string, unknown>;
  if (protocol === 'responses') {
    const output = Array.isArray(p.output) ? (p.output as Array<Record<string, unknown>>) : [];
    const texts: string[] = [];
    const reasoning: string[] = [];
    for (const item of output) {
      if (item.type === 'reasoning' && Array.isArray(item.summary)) for (const part of item.summary) if (part?.type === 'summary_text' && typeof part.text === 'string') reasoning.push(part.text);
      const content = Array.isArray(item.content) ? (item.content as Array<Record<string, unknown>>) : [];
      for (const c of content) {
        if (typeof c.text === 'string') {
          if (item.type === 'message' && c.type === 'output_text') texts.push(c.text);
        }
      }
    }
    const text = typeof p.output_text === 'string' && p.output_text ? p.output_text : texts.join('');
    return {
      text,
      ...(reasoning.length ? { reasoning: reasoning.join('') } : {}),
      usage: normalizeUsage(p.usage),
      citations: extractAnnotations(p.output),
    };
  }
  if (protocol === 'gemini') {
    const candidates = Array.isArray(p.candidates) ? (p.candidates as Array<Record<string, unknown>>) : [];
    const content = (candidates[0]?.content ?? {}) as Record<string, unknown>;
    const parts = Array.isArray(content.parts) ? (content.parts as Array<Record<string, unknown>>) : [];
    const text = parts.filter((x) => x.thought !== true).map((x) => (typeof x.text === 'string' ? x.text : '')).join('');
    const reasoning = parts.filter((x) => x.thought === true).map((x) => (typeof x.text === 'string' ? x.text : '')).join('');
    return {
      text,
      ...(reasoning ? { reasoning } : {}),
      usage: normalizeUsage(p.usageMetadata),
      citations: extractGeminiGrounding(p),
    };
  }
  const choices = Array.isArray(p.choices) ? (p.choices as Array<Record<string, unknown>>) : [];
  const message = (choices[0]?.message ?? {}) as Record<string, unknown>;
  return {
    text: typeof message.content === 'string' ? message.content : '',
    citations: extractAnnotations([{ content: [message] }]),

    usage: normalizeUsage(p.usage),
  };
}

/* ============================ 流式事件解析 ============================ */

/**
 * 解析一条 SSE 的 data 负载（已去掉 `data:` 前缀和首尾空白），返回 0~N 个增量。
 * 无法解析或与内容无关的事件返回空数组（由下一步 continue）。
 */
export function parseStreamData(protocol: RuntimeProtocol, raw: string, state: { geminiCallIndex: number; sawFunctionCall?: boolean }): RuntimeDelta[] {
  if (!raw || raw === '[DONE]') return [];
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error('AI 流式数据不完整');
  }
  if (payload?.error) throw new Error('AI 流式请求失败');
  if (!payload || typeof payload !== 'object') return [];
  if (protocol === 'responses') return parseResponsesEvent(payload);
  if (protocol === 'gemini') return parseGeminiChunk(payload, state);
  return parseChatChunk(payload);
}

function parseChatChunk(payload: Record<string, unknown>): RuntimeDelta[] {
  const out: RuntimeDelta = {};
  const choices = Array.isArray(payload.choices) ? (payload.choices as Array<Record<string, unknown>>) : [];
  const choice = choices[0] as Record<string, unknown> | undefined;
  if (choice) {
    const delta = (choice.delta ?? choice.message ?? {}) as Record<string, unknown>;
    if (typeof delta.content === 'string' && delta.content) out.content = delta.content;
    const refs = extractAnnotations([{ content: [delta, choice.message ?? {}, choice] }]);
    if (refs.length) out.citations = refs;
    const toolCalls = delta.tool_calls;
    if (Array.isArray(toolCalls) && toolCalls.length > 0) {
      out.toolCalls = toolCalls.map((tc, idx) => {
        const item = tc as Record<string, unknown>;
        const fn = (item.function ?? {}) as Record<string, unknown>;
        return {
          index: typeof item.index === 'number' ? item.index : idx,
          ...(typeof item.id === 'string' ? { id: item.id } : {}),
          ...(typeof fn.name === 'string' ? { name: fn.name } : {}),
          ...(typeof fn.arguments === 'string' ? { arguments: fn.arguments } : {}),
        };
      });
    }
    if (typeof choice.finish_reason === 'string' && choice.finish_reason) out.finishReason = choice.finish_reason;
  }
  const usage = normalizeUsage(payload.usage);
  if (usage) out.usage = usage;
  // DeepSeek 在最后一帧 choices 为空时单独返回 usage
  return Object.keys(out).length > 0 ? [out] : [];
}

function parseResponsesEvent(payload: Record<string, unknown>): RuntimeDelta[] {
  const type = typeof payload.type === 'string' ? payload.type : '';
  if (type === 'response.output_text.delta') {
    const delta = typeof payload.delta === 'string' ? payload.delta : '';
    return delta ? [{ content: delta }] : [];
  }
  if (type === 'response.reasoning_summary_text.delta') {
    const delta = typeof payload.delta === 'string' ? payload.delta : '';
    return delta ? [{ reasoningContent: delta }] : [];
  }
  if (type === 'response.output_item.added') {
    const item = (payload.item ?? {}) as Record<string, unknown>;
    if (item.type === 'function_call') {
      const callIndex = typeof payload.output_index === 'number' ? payload.output_index : 0;
      return [
        {
          toolCalls: [
            {
              index: callIndex,
              id: typeof item.call_id === 'string' ? item.call_id : typeof item.id === 'string' ? item.id : undefined,
              name: typeof item.name === 'string' ? item.name : undefined,
              arguments: typeof item.arguments === 'string' ? item.arguments : '',
            },
          ],
        },
      ];
    }
    return [];
  }
  if (type === 'response.function_call_arguments.delta') {
    const delta = typeof payload.delta === 'string' ? payload.delta : '';
    if (!delta) return [];
    // 用 output_index 对应工具调用序号
    const callIndex = typeof payload.output_index === 'number' ? payload.output_index : 0;
    return [{ toolCalls: [{ index: callIndex, arguments: delta }] }];
  }
  if (type === 'response.output_text.annotation.added') {
    const ann = (payload.annotation ?? {}) as Record<string, unknown>;
    const url = typeof ann.url === 'string' ? ann.url : '';
    if (!url || !dedupeCitations([{url, title: url}]).length) return [];
    return [{ citations: [{ title: typeof ann.title === 'string' && ann.title ? ann.title : url, url }] }];
  }
  if (type === 'response.completed' || type === 'response.incomplete' || type === 'response.done') {
    const response = (payload.response ?? {}) as Record<string, unknown>;
    const out: RuntimeDelta = {};
    const usage = normalizeUsage(response.usage);
    if (usage) out.usage = usage;
    const citations = extractAnnotations(response.output);
    if (citations.length) out.citations = citations;
    const output = Array.isArray(response.output) ? (response.output as Array<Record<string, unknown>>) : [];
    const hasCall = output.some((item) => item.type === 'function_call');
    out.finishReason = hasCall ? 'tool_calls' : type === 'response.incomplete' ? 'length' : 'stop';
    return [out];
  }
  if (type === 'response.failed' || type === 'error') throw new Error('AI 流式请求失败');
  return [];
}

function parseGeminiChunk(payload: Record<string, unknown>, state: { geminiCallIndex: number; sawFunctionCall?: boolean }): RuntimeDelta[] {
  const out: RuntimeDelta = {};
  if (payload.error) throw new Error('Gemini 流式请求失败');
  const candidates = Array.isArray(payload.candidates) ? (payload.candidates as Array<Record<string, unknown>>) : [];
  const candidate = candidates[0] as Record<string, unknown> | undefined;
  if (candidate) {
    const content = (candidate.content ?? {}) as Record<string, unknown>;
    const parts = Array.isArray(content.parts) ? (content.parts as Array<Record<string, unknown>>) : [];
    for (const part of parts) {
      if (part.functionCall && typeof part.functionCall === 'object') {
        const fc = part.functionCall as { name?: unknown; args?: unknown };
        const idx = state.geminiCallIndex++;
        state.sawFunctionCall = true;
        out.toolCalls = [
          ...(out.toolCalls ?? []),
          {
            index: idx,
            id: `call_gemini_${idx}`,
            name: typeof fc.name === 'string' ? fc.name : '',
            arguments: JSON.stringify(fc.args ?? {}),
          },
        ];
      }
      if (typeof part.text === 'string' && part.text) {
        if (part.thought === true) out.reasoningContent = (out.reasoningContent ?? '') + part.text;
        else out.content = (out.content ?? '') + part.text;
      }
    }
    const finish = candidate.finishReason;
    if (typeof finish === 'string' && finish) {
      out.finishReason = finish === 'STOP' ? (state.sawFunctionCall ? 'tool_calls' : 'stop') : finish === 'MAX_TOKENS' ? 'length' : finish.toLowerCase();
    }
    const citations = extractGeminiGrounding(payload);
    if (citations.length) out.citations = citations;
  }
  const usage = normalizeUsage(payload.usageMetadata);
  if (usage) out.usage = usage;
  return Object.keys(out).length > 0 ? [out] : [];
}

/* ============================ 错误信息友好化 ============================ */

export function httpStatusHint(status: number): string {
  if (status === 400) return '请求参数或模型名称不被服务端接受';
  if (status === 401) return '密钥无效或未授权';
  if (status === 402) return '账户余额不足';
  if (status === 403) return '服务商拒绝访问，请检查权限';
  if (status === 404) return 'API 地址或模型不存在';
  if (status === 429) return '请求过于频繁，请稍后再试';
  return `服务商返回错误（HTTP ${status}）`;
}

/** 判断服务端是否因不支持的扩展参数拒绝（用于自动降级重试一次） */
export function isParamRejection(status: number, detail: string): boolean {
  if (status !== 400 && status !== 422) return false;
  return /stream_options|reasoning_effort|reasoning\.effort|thinkingConfig|thinking_budget|response_format|responseMimeType|google_search|web_search|include_usage|unknown.*param|unrecognized|extra inputs|额外|不支持.*参数/i.test(detail);
}
