import { buildRuntimeRequest, extractNonStreamResponse, parseStreamData, httpStatusHint, dedupeCitations, type RuntimeTarget } from './provider-runtime';
import { isOfficialHost } from './protocol';
import { TosClient } from '@volcengine/tos-sdk';
import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { AiSettingsService } from './ai-settings.service';
import { audioJob, audioTarget, nativeAudio, type AudioRoute } from './audio-job';
import { AsrSettingsService, type AsrSettings } from './asr-settings.service';
import { structuredSystemPrompt, validateStructuredOutput } from './local-ai-contracts';
import {
  detectCapabilities,
  resolveThinkingParams,
  type ProviderCapabilities,
  type ProviderProtocol,
  type ThinkingMode,
} from './protocol';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: unknown;
}

type CapabilityInput = Record<string, unknown>;
type StreamChunk = {
  content?: string;
  response?: string;
  summary?: string;
  reasoningContent?: string;
};

/** 多轮对话消息（OpenAI 兼容格式；AI 助手用） */
export type AssistantPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export interface AssistantChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | AssistantPart[] | null;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

/** 函数工具定义（OpenAI tools 格式） */
export interface AssistantToolDef {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** Token 用量（按上游实际返回记录；上游未返回则不做估算） */
export interface TokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

/** 原生联网引用来源（OpenAI / Gemini 官方返回的 grounding / annotations） */
export interface NativeCitation {
  title: string;
  url: string;
  siteName?: string | null;
}

/** 流式增量：文本 / 工具调用增量 / 结束原因 / 推理摘要 / 用量 */
export interface AssistantStreamDelta {
  content?: string;
  reasoningContent?: string;
  toolCalls?: { index: number; id?: string; name?: string; arguments?: string }[];
  finishReason?: string | null;
  usage?: TokenUsage;
  citations?: NativeCitation[];
}

/** AI 助手流式对话的调用选项 */
export interface AssistantStreamOptions {
  tools?: AssistantToolDef[];
  signal?: AbortSignal;
  temperature?: number;
  /** 思考模式（auto 不传参；其余按协议映射原生推理参数） */
  thinkingMode?: ThinkingMode;
  /** 是否启用当前模型的原生联网（仅官方响应协议 + 官方域名时生效） */
  nativeWebSearch?: boolean;
}

/** 运行时全局模型信息（供 AI 助手展示模型名、判定思考模式与联网能力） */
export interface ActiveModelInfo {
  id: string;
  label: string;
  model: string;
  protocol: ProviderProtocol;
  capabilities: ProviderCapabilities;
  /** 各思考模式可用性 */
  thinking: Array<{ mode: ThinkingMode; label: string; enabled: boolean; reason?: string }>;
}

const PLUGIN_TO_ACTION: Record<string, string> = {
  new_media_operation_assistant_1: 'textGenerate',
  new_media_plan_to_json_1: 'textToJson',
  new_media_topic_generator_1: 'textToJson',
  content_review_analysis_1: 'textToJson',
  client_profile_to_structured_knowledge_1: 'textToJson',
  client_materials_organizer_1: 'textToJson',
  customer_knowledge_image_ocr_1: 'imageUnderstanding',
  new_media_web_search_assistant_1: 'searchSummary',
};

/**
 * 将妙搭 CapabilityService 的最小调用面适配到 OpenAI 兼容接口。
 * 业务模块暂时继续使用 `.load(id).call/callStream()`，以降低迁移风险。
 */
@Injectable()
export class LocalCapabilityService {
  private readonly logger = new Logger(LocalCapabilityService.name);
  constructor(
    private readonly settings: AiSettingsService,
    private readonly asrSettings: AsrSettingsService,
  ) {}

  load(pluginId: string) {
    const defaultAction = PLUGIN_TO_ACTION[pluginId] ?? 'textGenerate';
    return {
      call: (action: string, input: CapabilityInput) =>
        this.call(pluginId, action || defaultAction, input),
      callStream: (action: string, input: CapabilityInput) =>
        this.callStream(pluginId, action || defaultAction, input),
    };
  }

  private get baseUrl(): string {
    return this.settings.current().baseUrl.replace(/\/+$/, '');
  }

  private get apiKey(): string {
    return this.settings.current().apiKey;
  }

  private get model(): string {
    return this.settings.current().model;
  }

  /** 当前全局模型的协议（未显式配置时由服务商按地址/模型推断；测试桩只提供 current() 时按 chat 兼容处理） */
  private get protocol(): ProviderProtocol {
    const cur = this.settings.current() as { protocol?: ProviderProtocol };
    return cur.protocol === 'responses' || cur.protocol === 'gemini' ? cur.protocol : 'chat';
  }

  /** 当前全局模型的能力与思考模式可用性（供 AI 助手与前端展示；不发起任何外部请求） */
  currentModelInfo(): ActiveModelInfo {
    const cur = this.settings.current();
    const protocol = this.protocol;
    const caps = this.settings.activeCapabilities?.() ?? detectCapabilities({ protocol, baseUrl: cur.baseUrl, model: cur.model });
    const thinking = (['auto', 'fast', 'standard', 'deep'] as ThinkingMode[]).map((mode) => {
      const r = resolveThinkingParams(mode, { ...cur, protocol });
      const label = mode === 'auto' ? '自动' : mode === 'fast' ? '快速' : mode === 'standard' ? '标准' : '深度思考';
      return { mode, label, enabled: r.enabled, ...(r.reason ? { reason: r.reason } : {}) };
    });
    const curAny = cur as { id?: string; label?: string };
    return {
      id: curAny.id ?? 'active',
      label: curAny.label ?? '当前模型',
      model: cur.model,
      protocol,
      capabilities: caps,
      thinking,
    };
  }

  /** 用户指定中转线路时，检索失败也不把查询转发到独立通道。 */
  usesRelaySearch(): boolean {
    const { baseUrl, model, protocol } = this.settings.current();
    return !isOfficialHost(baseUrl, 'openai') && !isOfficialHost(baseUrl, 'gemini') && !isOfficialHost(baseUrl, 'deepseek')
      && (protocol === 'gemini' || protocol === 'responses' || /^(gpt-|gemini-|o[134])/i.test(model));
  }

  /** 根据当前线路的能力记录和显式开关决定是否启用。 */
  private nativeWebEnabled(explicit?: boolean): boolean {
    if (explicit === false) return false;
    return this.currentModelInfo().capabilities.webSearchNative;
  }

  /** 当前模型原生联网是否可用（供 AI 助手决定是否走原生联网/回退独立搜索） */
  hasNativeWebSearch(): boolean {
    return this.nativeWebEnabled();
  }

  /**
   * 工具通道（联网搜索 / 语音转写）走 {baseUrl}/v1/tools/*，
   * 与对话模型分开配置：换了对话服务商（如 Gemini）也不影响搜索和转写。
   */
  private get toolsConfig(): { baseUrl: string; apiKey: string } {
    const settings = this.settings as unknown as {
      tools?: () => { baseUrl: string; apiKey: string };
    };
    if (typeof settings.tools === 'function') {
      const tools = settings.tools();
      return { baseUrl: tools.baseUrl.replace(/\/+$/, ''), apiKey: tools.apiKey };
    }
    return { baseUrl: '', apiKey: '' };
  }

  private async call(
    pluginId: string,
    action: string,
    input: CapabilityInput,
  ): Promise<unknown> {
    if (action === 'searchSummary' || pluginId === 'new_media_web_search_assistant_1') {
      return this.searchWeb(String(input.query ?? input.user_prompt ?? ''), Number(input.after_days ?? 0));
    }

    const messages = this.buildMessages(pluginId, action, input);
    const content = await this.requestCompletion(
        messages,
        false,
        action,
        Number(input.temperature ?? NaN),
      );
    if (action === 'textToJson') {
      return validateStructuredOutput(pluginId, this.parseJsonContent(content), input);
    }
    return { content, response: content } satisfies StreamChunk;
  }

  private async callStream(
    pluginId: string,
    action: string,
    input: CapabilityInput,
  ): Promise<AsyncIterable<StreamChunk>> {
    if (action === 'searchSummary' || pluginId === 'new_media_web_search_assistant_1') {
      const summary = await this.searchWeb(String(input.query ?? input.user_prompt ?? ''), Number(input.after_days ?? 0));
      return (async function* searchStream() {
        yield { content: summary };
      })();
    }

    const messages = this.buildMessages(pluginId, action, input);
    return this.requestStream(messages, action, Number(input.temperature ?? NaN));
  }

  // ============ 良策AI助手：多轮流式对话（支持工具调用与外部取消） ============

  /** 以多轮消息调用当前模型并流式返回增量；signal 用于“停止生成”取消上游请求 */
  async *streamAssistantChat(messages: AssistantChatMessage[], options: AssistantStreamOptions = {}): AsyncIterable<AssistantStreamDelta> {
    yield* this.streamRuntime(messages, options);
  }

  /** 工具/联网通道是否可用（用于如实告知“联网不可用”） */
  hasToolsKey(): boolean {
    return Boolean(this.toolsConfig.apiKey);
  }

  /** 联网搜索并返回结构化条目（AI 助手使用；仅“调用成功但无结果”返回空数组，服务不可用/认证失败会抛出错误） */
  async webSearchItems(query: string, options: { count?: number; afterDays?: number; signal?: AbortSignal } = {}) {
    return this.searchItems(query, { ...options, throwOnError: true });
  }

  /** 联网搜索摘要文本（供模型阅读；不可用时返回明确说明） */
  async webSearchSummary(query: string, afterDays = 0): Promise<string> {
    return this.searchWeb(query, afterDays);
  }


  /** DeepSeek ASR：16bit PCM WAV / Ogg Opus，单次 ≤120 秒、≤8MB */
  async transcribeAudio(buffer: Buffer, filename = 'audio.wav', tools = this.toolsConfig): Promise<string> {
    if (!tools.apiKey) throw new Error('未配置工具通道密钥，无法转写音频');
    if (buffer.length === 0) throw new Error('音频内容为空');

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buffer)], { type: 'audio/wav' }), filename);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      const response = await fetch(`${tools.baseUrl}/v1/tools/asr`, { redirect: 'error',
        method: 'POST',
        headers: { Authorization: `Bearer ${tools.apiKey}` },
        body: form,
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`音频转写失败（HTTP ${response.status}）`);
      }
      const payload = (await response.json()) as { text?: string };
      return (payload.text ?? '').trim();
    } finally {
      clearTimeout(timer);
    }
  }


  private audioRoutes(): AudioRoute[] {
    const routes: AudioRoute[] = [];
    const cur = this.settings.current();
    if (cur.apiKey && this.currentModelInfo().capabilities.asrNative && /^https:/i.test(cur.baseUrl)) {
      const route = audioTarget({ ...cur, protocol: this.protocol });
      routes.push({provider:route.provider, destination:route.destination, send:wav=>nativeAudio(route,cur.apiKey,wav)});
    }
    const config = this.asrSettings.current();
    if (config.provider === 'doubao' && this.asrSettings.isDoubaoReady(config)) {
      routes.push({provider:'doubao',destination:`豆包 + TOS ${config.tos.bucket} / ${config.tos.endpoint}`,send:wav=>this.transcribeWithDoubao(wav,config)});
    } else if (this.toolsConfig.apiKey && /^https:/i.test(this.toolsConfig.baseUrl)) {
      const tools=this.toolsConfig;
      routes.push({provider:'deepseek',destination:`独立转写 / ${new URL(tools.baseUrl).origin}`,send:async wav=>({text:await this.transcribeAudio(wav,'part.wav',tools)})});
    }
    return routes;
  }
  audioOptions() { return this.audioRoutes().map(r=>r.destination); }
  async transcribe(buffer:Buffer, _filename='audio.wav', consent?:string, retry=false) {
    const routes=this.audioRoutes();
    return audioJob(buffer,routes.find(r=>r.destination===consent),consent,retry);
  }
  // 既有爆款拆解只沿用原先设置的独立通道，不改变其录音去向。
  async transcribeViralPiece(buffer:Buffer) {
    const route=this.audioRoutes().find(r=>r.provider==='doubao'||r.provider==='deepseek');
    if(!route) throw new Error('未配置独立转写');
    const part=await route.send(buffer);
    return {...part,segments:part.segments??[]};
  }

  /** 豆包录音文件识别 2.0：上传 TOS → 提交 → 轮询 → 删对象 */
  async transcribeWithDoubao(
    buffer: Buffer,
    config: AsrSettings,
  ): Promise<{
    text: string;
    segments: { speaker: string; startMs: number; endMs: number; text: string }[];
    speakers: { speaker: string; durationMs: number; count: number }[];
  }> {

    const tos = new TosClient({
      accessKeyId: config.tos.accessKeyId,
      accessKeySecret: config.tos.accessKeySecret,
      endpoint: config.tos.endpoint,
      region: config.tos.region,
      secure: true,
    });

    const key = `asr/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.wav`;
    const requestId = randomUUID();

    await tos.putObject({ bucket: config.tos.bucket, key, body: buffer });
    const url = tos.getPreSignedUrl({ bucket: config.tos.bucket, key, expires: 3600 });

    const headers = {
      'X-Api-Key': config.doubao.apiKey,
      'X-Api-Resource-Id': config.doubao.resourceId || 'volc.seedasr.auc',
      'X-Api-Request-Id': requestId,
      'X-Api-Sequence': '-1',
      'Content-Type': 'application/json',
    };

    try {
      const submit = await fetch('https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          user: { uid: 'liangce-workbench' },
          audio: { url, format: 'wav' },
          request: { model_name: 'bigmodel', enable_speaker_info: true, show_utterances: true },
        }),
      });
      const submitCode = submit.headers.get('x-api-status-code');
      if (submitCode !== '20000000') {
        throw new Error(
          `豆包提交失败（${submitCode ?? submit.status}）：${submit.headers.get('x-api-message') ?? ''}`,
        );
      }

      const deadline = Date.now() + 10 * 60 * 1000;
      let payload: {
        result?: {
          text?: string;
          utterances?: { text?: string; start_time?: number; end_time?: number; additions?: { speaker?: string } }[];
        };
      } | null = null;

      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const query = await fetch('https://openspeech.bytedance.com/api/v3/auc/bigmodel/query', {
          method: 'POST',
          headers: { ...headers },
          body: '{}',
        });
        const code = query.headers.get('x-api-status-code');
        if (code === '20000000') {
          payload = (await query.json()) as typeof payload;
          break;
        }
        if (code && !['20000001', '20000002'].includes(code)) {
          throw new Error(`豆包识别失败（${code}）：${query.headers.get('x-api-message') ?? ''}`);
        }
      }

      if (!payload) throw new Error('豆包识别超时（超过 10 分钟）');

      const utterances = payload.result?.utterances ?? [];
      const segments = utterances
        .filter((item) => (item.text ?? '').trim())
        .map((item) => ({
          speaker: item.additions?.speaker ?? '1',
          startMs: item.start_time ?? 0,
          endMs: item.end_time ?? 0,
          text: (item.text ?? '').trim(),
        }));

      const grouped = new Map<string, { durationMs: number; count: number }>();
      for (const segment of segments) {
        const row = grouped.get(segment.speaker) ?? { durationMs: 0, count: 0 };
        row.durationMs += Math.max(0, segment.endMs - segment.startMs);
        row.count += 1;
        grouped.set(segment.speaker, row);
      }
      const speakers = [...grouped.entries()]
        .map(([speaker, value]) => ({ speaker, ...value }))
        .sort((a, b) => b.durationMs - a.durationMs);

      return {
        text: (payload.result?.text ?? segments.map((item) => item.text).join('')).trim(),
        segments,
        speakers,
      };
    } finally {
      try {
        await tos.deleteObject({ bucket: config.tos.bucket, key });
      } catch {
        // 临时对象删除失败不影响转写结果
      }
    }
  }

  /** 调 DeepSeek Search API，返回结构化结果（无结果返回空数组；throwOnError=true 时网络/认证/HTTP 错误直接抛出，用于区分“不可用”与“无结果”） */
  async searchItems(
    query: string,
    options: { count?: number; afterDays?: number; throwOnError?: boolean; signal?: AbortSignal } = {},
  ): Promise<
    {
      title: string;
      url: string;
      snippet: string;
      summary: string;
      date: string | null;
      siteName: string | null;
      rerankScore: number;
      authority: number | null;
    }[]
  > {
    const keyword = query.trim();
    if (!keyword) return [];
    if (!this.hasToolsKey()) { if (options.throwOnError) throw new Error('未配置独立搜索密钥'); return []; }

    const afterDays = options.afterDays ?? 0;
    // DeepSeek 要求 query 不超过 128 字符，after: 后缀也要算进去
    const suffix =
      afterDays > 0
        ? ` after:${new Date(Date.now() - afterDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)}`
        : '';
    const base = keyword.length + suffix.length > 124
      ? keyword.slice(0, Math.max(20, 124 - suffix.length))
      : keyword;
    const q = `${base.trim()}${suffix}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const tools = this.toolsConfig;
    try {
      const response = await fetch(`${tools.baseUrl}/v1/tools/search`, { redirect: 'error',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tools.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: q, count: Math.min(options.count ?? 10, 50) }),
        signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        this.logger.warn(
          `联网搜索失败：HTTP ${response.status}，query 长度 ${q.length}`,
        );
        if (options.throwOnError) {
          throw new Error(`联网搜索服务返回错误（HTTP ${response.status}）`);
        }
        return [];
      }
      const payload = (await response.json()) as {
        results?: {
          title?: string;
          url?: string;
          snippet?: string;
          summary?: string;
          date?: string | null;
          site_name?: string | null;
          rerank_score?: number;
          authority?: number;
        }[];
      };
      return (payload.results ?? [])
        .filter((item) => item.title && item.url && dedupeCitations([{ title: item.title, url: item.url }]).length)
        .map((item) => ({
          title: String(item.title),
          url: String(item.url),
          snippet: item.snippet ?? '',
          summary: item.summary ?? '',
          date: item.date ?? null,
          siteName: item.site_name ?? null,
          rerankScore: typeof item.rerank_score === 'number' ? item.rerank_score : 0,
          authority: typeof item.authority === 'number' ? item.authority : null,
        }));
    } catch (error) {
      this.logger.warn(
        `联网搜索失败：${error instanceof Error ? error.message : String(error)}`,
      );
      if (options.throwOnError) {
        const msg = error instanceof Error ? error.message : String(error);
        throw new Error(msg.includes('联网搜索') ? msg : `联网搜索服务调用失败：${msg}`);
      }
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  /** 给模型读的搜索摘要 */
  private async searchWeb(query: string, afterDays = 0): Promise<string> {
    const normalized = query.trim();
    if (!normalized) return '未执行联网搜索：搜索词为空。';

    if (!this.hasToolsKey()) return '未执行联网搜索：未配置独立搜索密钥。';
    const items = await this.searchItems(normalized, {
      count: 10,
      afterDays: Number.isFinite(afterDays) && afterDays > 0 ? afterDays : 0,
    });
    if (items.length === 0) {
      return '联网搜索已执行，但没有取到可用结果（可能是搜索服务不可达或无匹配内容）。';
    }

    const lines = items.map((item, index) => {
      const date = item.date ? item.date.slice(0, 10) : '日期未知';
      return `${index + 1}. ${item.title}（${item.siteName ?? '来源未知'}，${date}）\n   ${item.summary || item.snippet}`;
    });
    const sorted = [...items].sort((a, b) => {
      const da = a.date ? Date.parse(a.date) : 0;
      const db = b.date ? Date.parse(b.date) : 0;
      return db - da;
    });
    const fresh = sorted.filter((item) => {
      if (!item.date) return false;
      return Date.now() - Date.parse(item.date) <= 180 * 24 * 60 * 60 * 1000;
    });

    return [
      '联网搜索结果（按发布时间从新到旧；请核验时间与来源，不得把摘要当作确定事实）：',
      fresh.length > 0 ? `其中近 180 天内的有 ${fresh.length} 条，优先使用这些。` : '未取到近 180 天内的结果，注意不要引用过时信息。',
      lines.join('\n'),
    ].join('\n');
  }

  private buildMessages(
    pluginId: string,
    action: string,
    input: CapabilityInput,
  ): ChatMessage[] {
    const rawPrompt = this.pickPrompt(input);
    const system =
      action === 'textToJson'
        ? structuredSystemPrompt(pluginId)
        : '你是良策 AI 工作台的本地 AI 助手。请使用中文，严格依据用户输入，不编造未提供的事实。';

    if (action === 'imageUnderstanding' && Array.isArray(input.image_url)) {
      const urls = input.image_url.filter((value): value is string => typeof value === 'string');
      return [
        { role: 'system', content: system },
        {
          role: 'user',
          content: [
            { type: 'text', text: rawPrompt || '请识别图片中的文字和结构化信息。' },
            ...urls.map((url) => ({ type: 'image_url', image_url: { url } })),
          ],
        },
      ];
    }

    const prefix = pluginId ? `能力：${pluginId}\n` : '';
    return [
      { role: 'system', content: system },
      { role: 'user', content: `${prefix}${rawPrompt}` },
    ];
  }

  private pickPrompt(input: CapabilityInput): string {
    const preferredKeys = [
      'user_prompt',
      'operation_plan_text',
      'client_profile_text',
      'operation_text',
      'text',
      'prompt',
    ];
    for (const key of preferredKeys) {
      const value = input[key];
      if (typeof value === 'string' && value.trim()) return value;
    }
    return JSON.stringify(input, null, 2);
  }

  private target(): RuntimeTarget {
    const config = this.settings.current();
    if (!config.apiKey) throw new Error('请先在设置中配置当前模型的 API Key');
    return { ...config, protocol: config.protocol ?? 'chat' };
  }

  private async complete(target: RuntimeTarget, messages: ChatMessage[] | AssistantChatMessage[], options: { jsonMode?: boolean; temperature?: number; nativeWebSearch?: boolean }, signal?: AbortSignal) {
    const req = buildRuntimeRequest(target, messages, { ...options, stream: false });
    const timeout = AbortSignal.timeout(Number(process.env.DEEPSEEK_TIMEOUT_MS || 120000));
    const response = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), redirect: 'error', signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
    if (!response.ok) throw new Error(`HTTP ${response.status}：${httpStatusHint(response.status)}`);
    const payload = await response.json().catch(() => null);
    if (!payload || payload.error || ['incomplete','failed'].includes(payload.status) || payload.candidates?.[0]?.finishReason === 'MAX_TOKENS' || payload.choices?.[0]?.finish_reason === 'length') throw new Error('模型未返回完整结果');
    const result = extractNonStreamResponse(target.protocol, payload);
    if (!result.text.trim()) throw new Error('模型没有返回有效正文');
    return result;
  }

  private async requestCompletion(messages: ChatMessage[], _stream: boolean, action: string, temperature?: number): Promise<string> {
    return (await this.complete(this.target(), messages, { jsonMode: action === 'textToJson', temperature })).text;
  }

  private async *requestStream(messages: ChatMessage[], action: string, temperature?: number): AsyncIterable<StreamChunk> {
    for await (const d of this.streamRuntime(messages, { temperature }, action === 'textToJson')) if (d.content) yield { content: d.content };
  }

  private async *streamRuntime(messages: ChatMessage[] | AssistantChatMessage[], options: AssistantStreamOptions, jsonMode = false): AsyncIterable<AssistantStreamDelta> {
    const target = this.target();
    // 检索预请求与统一测试使用相同的非流式协议，避免中转的 SSE 分片丢失来源。主对话仍流式。
    if (options.nativeWebSearch && this.usesRelaySearch()) {
      const result = await this.complete(target, messages, { nativeWebSearch: true }, options.signal);
      yield { content: result.text, citations: result.citations, usage: result.usage, finishReason: 'stop' };
      return;
    }
    const thinking = resolveThinkingParams(options.thinkingMode ?? 'auto', target);
    if (!thinking.enabled) throw new Error(thinking.reason);
    const req = buildRuntimeRequest(target, messages, {
      stream: true,
      temperature: options.temperature,
      tools: options.tools,
      jsonMode,
      thinkingParams: thinking.params,
      nativeWebSearch: options.nativeWebSearch,
      includeUsage: isOfficialHost(target.baseUrl, 'openai') || isOfficialHost(target.baseUrl, 'deepseek'),
    });
    const timeout = AbortSignal.timeout(Number(process.env.DEEPSEEK_STREAM_TIMEOUT_MS || 180000));
    const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
    signal.throwIfAborted();
    const response = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), redirect: 'error', signal });
    if (!response.ok || !response.body) {
      const imageFailure = messages.some(m => Array.isArray(m.content)) && [400, 413, 415, 422].includes(response.status);
      throw new Error(`HTTP ${response.status}：${imageFailure ? '当前模型线路未接受图片，请检查视觉支持及图片大小。未切换模型。' : httpStatusHint(response.status)}`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder(), state = { geminiCallIndex: 0 };
    let buffer = '', end = false, received = false;
    const allowSummary = (target.protocol === 'responses' && isOfficialHost(target.baseUrl,'openai')) || (target.protocol === 'gemini' && isOfficialHost(target.baseUrl,'gemini') && !!thinking.params?.thinkingConfig);
    try {
      while (true) {
        const { done, value } = await reader.read();
        signal.throwIfAborted();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split(/\r?\n/);
        buffer = done ? '' : lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (raw === '[DONE]') { end = true; continue; }
          for (const d of parseStreamData(target.protocol, raw, state)) {
            if (!allowSummary) delete d.reasoningContent;
            if (d.finishReason) {
              if (!['stop','tool_calls','function_call'].includes(d.finishReason)) throw new Error('模型输出被中断或超过长度限制');
              end = true;
            }
            if (d.content || d.reasoningContent || d.toolCalls?.length) received = true;
            yield d;
          }
        }
        if (done) break;
      }
      if (!received || !end) throw new Error('模型响应为空或连接提前断开，已保留收到的部分');
    } finally {
      await reader.cancel().catch(() => undefined); reader.releaseLock();
    }
  }

  private parseJsonContent(content: string): unknown {
    const cleaned = content
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');

    const attempt = (text: string): unknown | null => {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    };

    const direct = attempt(cleaned);
    if (direct !== null) return direct;

    // 模型有时会在 JSON 前后加说明文字：截取第一个 { 到最后一个 } 再试
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      const slice = cleaned.slice(start, end + 1);
      const sliced = attempt(slice);
      if (sliced !== null) return sliced;

      // 去掉对象/数组末尾多余的逗号再试一次
      const repaired = slice.replace(/,\s*([}\]])/g, '$1');
      const fixed = attempt(repaired);
      if (fixed !== null) return fixed;
    }

    // 审计 A-12：AI 返回内容可能包含用户资料，日志只记录长度和摘要，不落原文
    this.logger.error(`结构化解析失败：返回长度 ${content.length}`);
    throw new Error('AI 返回的结构化内容不是合法 JSON，本次结构化结果未采用，请重试。');
  }
}
