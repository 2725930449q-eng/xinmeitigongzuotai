import { Injectable, Logger } from '@nestjs/common';
import { AiSettingsService } from './ai-settings.service';
import { structuredSystemPrompt, validateStructuredOutput } from './local-ai-contracts';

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
  constructor(private readonly settings: AiSettingsService) {}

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
    return this.settings.current().baseUrl.replace(/\/$/, '');
  }

  private get apiKey(): string {
    return this.settings.current().apiKey;
  }

  private get model(): string {
    return this.settings.current().model;
  }

  private async call(
    pluginId: string,
    action: string,
    input: CapabilityInput,
  ): Promise<unknown> {
    if (action === 'searchSummary' || pluginId === 'new_media_web_search_assistant_1') {
      return this.searchWeb(String(input.query ?? input.user_prompt ?? ''));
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
      const summary = await this.searchWeb(String(input.query ?? input.user_prompt ?? ''));
      return (async function* searchStream() {
        yield { content: summary };
      })();
    }

    const messages = this.buildMessages(pluginId, action, input);
    return this.requestStream(messages, action, Number(input.temperature ?? NaN));
  }


  /** DeepSeek ASR：16bit PCM WAV / Ogg Opus，单次 ≤120 秒、≤8MB */
  async transcribeAudio(buffer: Buffer, filename = 'audio.wav'): Promise<string> {
    if (!this.apiKey) throw new Error('未配置 AI 密钥，无法转写音频');
    if (buffer.length === 0) throw new Error('音频内容为空');

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buffer)], { type: 'audio/wav' }), filename);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      const response = await fetch(`${this.baseUrl}/v1/tools/asr`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}` },
        body: form,
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`音频转写失败（HTTP ${response.status}）：${detail.slice(0, 200)}`);
      }
      const payload = (await response.json()) as { text?: string };
      return (payload.text ?? '').trim();
    } finally {
      clearTimeout(timer);
    }
  }

  /** 调 DeepSeek Search API，返回结构化结果（无结果返回空数组） */
  async searchItems(
    query: string,
    options: { count?: number; afterDays?: number } = {},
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

    const afterDays = options.afterDays ?? 0;
    let q = keyword;
    if (afterDays > 0) {
      const after = new Date(Date.now() - afterDays * 24 * 60 * 60 * 1000);
      q = `${keyword} after:${after.toISOString().slice(0, 10)}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(`${this.baseUrl}/v1/tools/search`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: q, count: Math.min(options.count ?? 10, 50) }),
        signal: controller.signal,
      });
      if (!response.ok) {
        this.logger.warn(`联网搜索失败：HTTP ${response.status}`);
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
        .filter((item) => item.title && item.url)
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
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  /** 给模型读的搜索摘要 */
  private async searchWeb(query: string): Promise<string> {
    const normalized = query.trim();
    if (!normalized) return '未执行联网搜索：搜索词为空。';

    this.logger.log(`开始联网搜索：${normalized.slice(0, 120)}`);
    const items = await this.searchItems(normalized, { count: 8 });
    if (items.length === 0) {
      return '联网搜索已执行，但没有取到可用结果（可能是搜索服务不可达或无匹配内容）。';
    }

    const lines = items.map((item, index) => {
      const date = item.date ? item.date.slice(0, 10) : '日期未知';
      return `${index + 1}. ${item.title}（${item.siteName ?? '来源未知'}，${date}）\n   ${item.summary || item.snippet}`;
    });
    return `联网搜索结果（请核验时间与来源，不得把摘要当作确定事实）：\n${lines.join('\n')}`;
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

  private async requestCompletion(
    messages: ChatMessage[],
    stream: boolean,
    action: string,
    temperature?: number,
  ): Promise<string> {
    if (!this.apiKey) {
      throw new Error('未配置 AI 密钥，请到「设置 → AI 接口配置」填写并测试连接。');
    }

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      Number(process.env.DEEPSEEK_TIMEOUT_MS || 120000),
    );
    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: action === 'imageUnderstanding'
            ? process.env.DEEPSEEK_VISION_MODEL || this.model
            : this.model,
          messages,
          stream,
          ...(action === 'textToJson'
            ? { response_format: { type: 'json_object' } }
            : {}),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`AI 请求失败（HTTP ${response.status}），请在 AI 接口配置页测试密钥、余额及模型权限。`);
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return payload.choices?.[0]?.message?.content || '';
    } finally {
      clearTimeout(timeout);
    }
  }

  private async *requestStream(
    messages: ChatMessage[],
    action: string,
    temperature?: number,
  ): AsyncIterable<StreamChunk> {
    if (!this.apiKey) {
      throw new Error('未配置 AI 密钥，请到「设置 → AI 接口配置」填写并测试连接。');
    }

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      Number(process.env.DEEPSEEK_TIMEOUT_MS || 120000),
    );
    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: action === 'imageUnderstanding'
            ? process.env.DEEPSEEK_VISION_MODEL || this.model
            : this.model,
          messages,
          stream: true,
        }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`AI 流式请求失败（HTTP ${response.status}），请在 AI 接口配置页测试密钥、余额及模型权限。`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === '[DONE]') continue;
          const payload = JSON.parse(raw) as {
            choices?: Array<{ delta?: { content?: string; reasoning_content?: string } }>;
          };
          const delta = payload.choices?.[0]?.delta;
          if (delta?.content || delta?.reasoning_content) {
            yield { content: delta.content || '', reasoningContent: delta.reasoning_content };
          }
        }
      }
    } finally {
      clearTimeout(timeout);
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

    this.logger.error(`结构化解析失败，原始返回前 600 字：${content.slice(0, 600)}`);
    throw new Error('AI 返回的结构化内容不是合法 JSON，本次结构化结果未采用，请重试。');
  }
}
