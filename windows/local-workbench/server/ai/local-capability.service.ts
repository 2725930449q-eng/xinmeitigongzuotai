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

  private async searchWeb(query: string): Promise<string> {
    const normalized = query.trim();
    if (!normalized) return '未执行联网搜索：搜索词为空。';
    this.logger.log(`开始联网搜索：${normalized.slice(0, 120)}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(normalized)}`, {
        headers: { 'User-Agent': 'Liangce-Local-Workbench/1.0' },
        signal: controller.signal,
      });
      if (!response.ok) return `联网搜索失败：搜索服务返回 HTTP ${response.status}。`;
      const html = await response.text();
      const results: string[] = [];
      const pattern = /<a[^>]+class="result__a"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(html)) && results.length < 8) {
        const clean = (value: string) => value.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim();
        const title = clean(match[1]);
        const snippet = clean(match[2]);
        if (title && snippet) results.push(`${results.length + 1}. ${title}\n   ${snippet}`);
      }
      return results.length > 0
        ? `联网搜索结果（请核验时间与来源，不得把搜索摘要当作确定事实）：\n${results.join('\n')}`
        : '联网搜索已执行，但未找到可用结果。';
    } catch (error) {
      this.logger.warn(`联网搜索失败：${error instanceof Error ? error.message : String(error)}`);
      return '联网搜索失败，以下内容不得声称已完成联网核验。';
    } finally {
      clearTimeout(timer);
    }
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
