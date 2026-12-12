import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** 单个大模型服务商（OpenAI 兼容：{baseUrl}/chat/completions） */
export interface ProviderConfig {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

/** 工具通道：联网搜索 / 语音转写走 {baseUrl}/v1/tools/*，与对话模型解耦 */
export interface ToolsConfig {
  baseUrl: string;
  apiKey: string;
}

interface Store {
  version: 2;
  activeId: string;
  providers: ProviderConfig[];
  tools: ToolsConfig;
}

const MAX_PROVIDERS = 10;
const DEFAULT_BASE = 'https://api.deepseek.com';
const DEFAULT_MODEL = 'deepseek-chat';
const KEY_HINT_SAVED = '已保存（不显示密钥）';
const KEY_HINT_EMPTY = '未配置';

type PartialProvider = Partial<Omit<ProviderConfig, 'id'>> & { id?: string };

@Injectable()
export class AiSettingsService {
  private readonly file = join(process.cwd(), 'data', 'ai-settings.json');
  private store: Store = this.read();

  // ============ 读取 / 迁移 ============

  private envDefaults(): { baseUrl: string; model: string; apiKey: string } {
    return {
      baseUrl: (process.env.DEEPSEEK_BASE_URL || DEFAULT_BASE).replace(/\/+$/, ''),
      model: process.env.DEEPSEEK_MODEL || DEFAULT_MODEL,
      apiKey: process.env.DEEPSEEK_API_KEY ?? '',
    };
  }

  private read(): Store {
    const env = this.envDefaults();
    const fallback = (): Store => ({
      version: 2,
      activeId: 'deepseek',
      providers: [
        { id: 'deepseek', label: 'DeepSeek', baseUrl: env.baseUrl, model: env.model, apiKey: env.apiKey },
      ],
      tools: { baseUrl: env.baseUrl, apiKey: env.apiKey },
    });

    if (!existsSync(this.file)) return fallback();
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      throw new Error('本机 AI 配置无法读取，请检查 data/ai-settings.json。');
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback();
    const data = raw as Record<string, unknown>;

    // v1 老格式：{ baseUrl, model, apiKey }，迁移成一个服务商 + 工具通道
    if (data.version !== 2) {
      const baseUrl = typeof data.baseUrl === 'string' && data.baseUrl ? data.baseUrl : env.baseUrl;
      const model = typeof data.model === 'string' && data.model ? data.model : env.model;
      const apiKey = typeof data.apiKey === 'string' ? data.apiKey : env.apiKey;
      return {
        version: 2,
        activeId: 'deepseek',
        providers: [{ id: 'deepseek', label: 'DeepSeek', baseUrl, model, apiKey }],
        tools: { baseUrl, apiKey },
      };
    }

    // v2：容错解析，字段缺失时用默认值兜底
    const providersRaw = Array.isArray(data.providers) ? data.providers : [];
    const providers: ProviderConfig[] = providersRaw
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item, index) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `provider-${index + 1}`,
        label: typeof item.label === 'string' && item.label ? item.label : `服务商 ${index + 1}`,
        baseUrl: typeof item.baseUrl === 'string' && item.baseUrl ? item.baseUrl : env.baseUrl,
        model: typeof item.model === 'string' && item.model ? item.model : env.model,
        apiKey: typeof item.apiKey === 'string' ? item.apiKey : '',
      }));
    if (providers.length === 0) return fallback();

    const activeId =
      typeof data.activeId === 'string' && providers.some((item) => item.id === data.activeId)
        ? data.activeId
        : providers[0].id;

    const toolsRaw = (data.tools ?? {}) as Record<string, unknown>;
    const active = providers.find((item) => item.id === activeId) ?? providers[0];
    const tools: ToolsConfig = {
      baseUrl:
        typeof toolsRaw.baseUrl === 'string' && toolsRaw.baseUrl ? toolsRaw.baseUrl : active.baseUrl,
      apiKey:
        typeof toolsRaw.apiKey === 'string' && toolsRaw.apiKey ? toolsRaw.apiKey : active.apiKey,
    };

    return { version: 2, activeId, providers, tools };
  }

  private persist(store: Store): void {
    try {
      mkdirSync(join(process.cwd(), 'data'), { recursive: true });
      writeFileSync(this.file + '.tmp', JSON.stringify(store, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      renameSync(this.file + '.tmp', this.file);
    } catch {
      throw new ServiceUnavailableException('无法保存本机 AI 配置，请检查本地目录权限');
    }
  }

  // ============ 对外读取 ============

  /** 当前用于对话的服务商（local-capability 直接用这个） */
  current(): { baseUrl: string; model: string; apiKey: string } {
    const active =
      this.store.providers.find((item) => item.id === this.store.activeId) ?? this.store.providers[0];
    const env = this.envDefaults();
    return {
      baseUrl: (active?.baseUrl || env.baseUrl).replace(/\/+$/, ''),
      model: active?.model || env.model,
      apiKey: active?.apiKey ?? env.apiKey,
    };
  }

  /** 工具通道（联网搜索 / 语音转写），与对话模型分开 */
  tools(): { baseUrl: string; apiKey: string } {
    const env = this.envDefaults();
    const chat = this.current();
    return {
      baseUrl: (this.store.tools.baseUrl || chat.baseUrl || env.baseUrl).replace(/\/+$/, ''),
      apiKey: this.store.tools.apiKey || chat.apiKey || env.apiKey,
    };
  }

  status() {
    const active =
      this.store.providers.find((item) => item.id === this.store.activeId) ?? this.store.providers[0];
    const describe = (item: ProviderConfig) => ({
      id: item.id,
      label: item.label,
      baseUrl: item.baseUrl,
      model: item.model,
      hasApiKey: Boolean(item.apiKey),
      keyHint: item.apiKey ? KEY_HINT_SAVED : KEY_HINT_EMPTY,
    });
    const tools = this.tools();
    return {
      activeId: active?.id ?? '',
      active: active ? describe(active) : null,
      providers: this.store.providers.map(describe),
      tools: {
        baseUrl: tools.baseUrl,
        hasApiKey: Boolean(tools.apiKey),
        keyHint: tools.apiKey ? KEY_HINT_SAVED : KEY_HINT_EMPTY,
      },
    };
  }

  // ============ 校验工具 ============

  private sanitizeBaseUrl(value: unknown, current?: string): string {
    const text = String(value ?? current ?? '').trim().replace(/\/+$/, '');
    if (!text) throw new BadRequestException('请填写 API 地址');
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      throw new BadRequestException('请输入正确的 API 地址');
    }
    const isLocalhost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalhost)) {
      throw new BadRequestException('API 地址必须使用 HTTPS（本机地址除外）');
    }
    if (url.username || url.password || url.search || url.hash) {
      throw new BadRequestException('API 地址不能带密钥、查询参数或片段');
    }
    if (url.pathname.endsWith('/chat/completions')) {
      throw new BadRequestException('请填写基础地址，不要包含 /chat/completions');
    }
    return url.toString().replace(/\/+$/, '');
  }

  private sanitizeModel(value: unknown, current?: string): string {
    const model = String(value ?? current ?? '').trim();
    if (!model) throw new BadRequestException('请填写模型名称');
    if (model.length > 150 || /[\r\n]/.test(model)) throw new BadRequestException('请填写有效的模型名称');
    return model;
  }

  private sanitizeLabel(value: unknown, fallback: string): string {
    const label = String(value ?? fallback).trim();
    if (!label) throw new BadRequestException('请填写服务商名称');
    if (label.length > 40 || /[\r\n]/.test(label)) throw new BadRequestException('服务商名称过长');
    return label;
  }

  private sanitizeApiKey(value: unknown): string {
    const key = String(value ?? '').trim();
    if (key.length > 4096 || /[\r\n]/.test(key)) throw new BadRequestException('密钥格式不正确');
    return key;
  }

  // ============ 保存 ============

  /**
   * 保存配置。支持三种入参：
   * 1) v2 结构化：{ activeId, providers, tools }
   * 2) 兼容旧前端：{ baseUrl, model, apiKey }（改当前服务商）
   */
  save(input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('配置格式不正确');
    }
    const body = input as Record<string, unknown>;

    // 兼容旧格式
    if (
      !Array.isArray(body.providers) &&
      body.baseUrl === undefined &&
      body.model === undefined &&
      body.apiKey === undefined &&
      body.activeId === undefined &&
      body.tools === undefined
    ) {
      throw new BadRequestException('配置格式不正确');
    }

    let providers = this.store.providers;
    if (Array.isArray(body.providers)) {
      providers = this.resolveProviders(body.providers);
    } else if (body.baseUrl !== undefined || body.model !== undefined || body.apiKey !== undefined) {
      providers = this.applyLegacyToActive(body);
    }

    let activeId = this.store.activeId;
    if (typeof body.activeId === 'string' && body.activeId) {
      if (!providers.some((item) => item.id === body.activeId)) {
        throw new BadRequestException('要切换的服务商不存在');
      }
      activeId = body.activeId;
    }
    if (!providers.some((item) => item.id === activeId)) activeId = providers[0].id;

    const activeProvider = providers.find((item) => item.id === activeId)!;
    if (!activeProvider.apiKey) {
      throw new BadRequestException('当前服务商还没有填写 API Key，请填写后再设为当前');
    }

    let tools = this.store.tools;
    if (body.tools && typeof body.tools === 'object' && !Array.isArray(body.tools)) {
      const toolsBody = body.tools as Record<string, unknown>;
      if (toolsBody.baseUrl !== undefined || toolsBody.apiKey !== undefined) {
        const baseUrl = this.sanitizeBaseUrl(toolsBody.baseUrl, tools.baseUrl || activeProvider.baseUrl);
        // 工具通道密钥为空时会回退用当前服务商的密钥，换地址必须重新填写，避免把旧密钥发给新主机
        const effectiveToolsKey = tools.apiKey || activeProvider.apiKey;
        if (
          baseUrl &&
          tools.baseUrl &&
          new URL(baseUrl).origin !== new URL(tools.baseUrl).origin &&
          effectiveToolsKey &&
          !String(toolsBody.apiKey ?? '').trim()
        ) {
          throw new BadRequestException('更换工具通道地址时，请重新填写该通道的密钥');
        }
        tools = {
          baseUrl,
          apiKey: String(toolsBody.apiKey ?? '').trim() ? this.sanitizeApiKey(toolsBody.apiKey) : tools.apiKey,
        };
      }
    }

    const next: Store = { version: 2, activeId, providers, tools };
    this.persist(next);
    this.store = next;
    return this.status();
  }

  /** 替换服务商列表：同 id 的空密钥保留原密钥 */
  private resolveProviders(raw: unknown[]): ProviderConfig[] {
    if (raw.length === 0) throw new BadRequestException('至少保留一个服务商');
    if (raw.length > MAX_PROVIDERS) throw new BadRequestException(`最多配置 ${MAX_PROVIDERS} 个服务商`);
    const seen = new Set<string>();
    return raw.map((entry, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new BadRequestException(`第 ${index + 1} 个服务商格式不正确`);
      }
      const item = entry as PartialProvider;
      const existing = item.id ? this.store.providers.find((p) => p.id === item.id) : undefined;
      const id = existing?.id ?? (item.id?.trim() || `provider-${randomUUID().slice(0, 8)}`);
      if (seen.has(id)) throw new BadRequestException('服务商 id 重复');
      seen.add(id);
      const baseUrl = this.sanitizeBaseUrl(item.baseUrl, existing?.baseUrl);
      const incomingKey = this.sanitizeApiKey(item.apiKey);
      if (
        existing &&
        !incomingKey &&
        existing.apiKey &&
        new URL(baseUrl).origin !== new URL(existing.baseUrl).origin
      ) {
        throw new BadRequestException(`更换「${existing.label}」的地址时，请重新填写该服务商的密钥`);
      }
      return {
        id,
        label: this.sanitizeLabel(item.label, existing?.label ?? `服务商 ${index + 1}`),
        baseUrl,
        model: this.sanitizeModel(item.model, existing?.model),
        apiKey: incomingKey || existing?.apiKey || '',
      };
    });
  }

  /** 旧接口：{ baseUrl, model, apiKey } 只改当前服务商 */
  private applyLegacyToActive(body: Record<string, unknown>): ProviderConfig[] {
    const activeId = this.store.activeId;
    return this.store.providers.map((item) => {
      if (item.id !== activeId) return item;
      const baseUrl = this.sanitizeBaseUrl(body.baseUrl, item.baseUrl);
      const apiKey = this.sanitizeApiKey(body.apiKey);
      if (item.apiKey && !apiKey && new URL(baseUrl).origin !== new URL(item.baseUrl).origin) {
        throw new BadRequestException('更换服务商地址时，请重新填写该服务商的密钥，避免误发旧密钥');
      }
      return {
        ...item,
        baseUrl,
        model: this.sanitizeModel(body.model, item.model),
        apiKey: apiKey || item.apiKey,
      };
    });
  }

  // ============ 连接测试 ============

  async test(input: unknown) {
    const target = this.resolveTestTarget(input);
    if (!target.apiKey) throw new BadRequestException('请填写 API Key，或先保存密钥');
    const start = Date.now();
    try {
      const response = await fetch(`${target.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: { Authorization: `Bearer ${target.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: target.model,
          messages: [{ role: 'user', content: '请只回复：连接成功' }],
          max_tokens: 32,
          stream: false,
        }),
      });
      if (!response.ok) {
        const messages: Record<number, string> = {
          401: '密钥无效或未授权',
          402: '账户余额不足',
          403: '服务商拒绝访问，请检查权限',
          404: 'API 地址或模型不存在',
          429: '请求过于频繁，请稍后再试',
        };
        return {
          ok: false,
          message: messages[response.status] || `服务商返回错误（HTTP ${response.status}）`,
        };
      }
      const payload = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      if (!payload.choices?.[0]?.message?.content) {
        return { ok: false, message: '接口可访问，但没有收到有效的文字回复，请核对模型' };
      }
      return { ok: true, message: '文字模型连接成功', elapsedMs: Date.now() - start };
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      return {
        ok: false,
        message: ['AbortError', 'TimeoutError'].includes(name)
          ? '连接超时，请检查网络或稍后重试'
          : '无法完成连接，请检查网络、API 地址和 HTTPS 设置',
      };
    }
  }

  private resolveTestTarget(input: unknown): { baseUrl: string; model: string; apiKey: string } {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('配置格式不正确');
    }
    const body = input as Record<string, unknown>;
    const active = this.current();

    if (typeof body.providerId === 'string' && body.providerId) {
      const provider = this.store.providers.find((item) => item.id === body.providerId);
      if (!provider) throw new BadRequestException('要测试的服务商不存在');
      return {
        baseUrl: provider.baseUrl,
        model: provider.model,
        apiKey: this.sanitizeApiKey(body.apiKey) || provider.apiKey,
      };
    }

    const baseUrl = this.sanitizeBaseUrl(body.baseUrl, active.baseUrl);
    const model = this.sanitizeModel(body.model, active.model);
    let apiKey = this.sanitizeApiKey(body.apiKey);
    if (!apiKey && new URL(baseUrl).origin === new URL(active.baseUrl).origin) apiKey = active.apiKey;
    return { baseUrl, model, apiKey };
  }
}
