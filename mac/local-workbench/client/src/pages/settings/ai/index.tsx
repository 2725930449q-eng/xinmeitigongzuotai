import { useEffect, useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { Loader2, Plus, RotateCcw, Save, PlugZap, Trash2 } from 'lucide-react';
import { axiosForBackend } from '@/lib/local-http';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { checkAssistantAudio, assistantAudioOptions } from '@/api/ai-assistant';
import AsrSettingsCard from './AsrSettingsCard';

type ProviderProtocol = 'chat' | 'responses' | 'gemini';

type ProviderCapabilities = {
  webSearchNative?: boolean;
  asrNative?: boolean;
  reasoning?: boolean;
  vision?: boolean;
  tools?: boolean;
  notes?: string[];
};

type ProviderStatus = {
  audioDestination?: string | null;
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  protocol: ProviderProtocol;
  protocolLabel?: string;
  capabilities?: ProviderCapabilities;
  adapters?: { chat: boolean; search: boolean; audio: boolean; thinking: boolean };
  thinking?: Array<{ mode: string; label: string; enabled: boolean; reason?: string }>;
  capabilityChecks?: {
    search?: { at: string; ok: boolean; note: string } | null;
    audio?: { at: string; ok: boolean; note: string } | null;
    modes?: Partial<Record<'fast' | 'standard' | 'deep', { at: string; ok: boolean; note: string }>>;
  } | null;
  hasApiKey: boolean;
  keyHint: string;
};

type Status = {
  activeId: string;
  active: ProviderStatus | null;
  providers: ProviderStatus[];
  tools: { baseUrl: string; hasApiKey: boolean; keyHint: string };
};

type Result = { index?: number; ok: boolean; message: string; sections?: Array<{ label: string; ok: boolean | null; detail: string }> };

/** 页面里正在编辑的一行（id 为空表示还没保存的新服务商） */
type Draft = {
  id: string | null;
  protocol: ProviderProtocol;
  label: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  hasApiKey: boolean;
};

const headers = { 'x-local-workbench': '1' };

const TEMPLATES: Record<string, Omit<Draft, 'id' | 'hasApiKey'>> = {
  gpt: { label: 'GPT（官方）', protocol: 'responses', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1', apiKey: '' },
  gptRelay: { label: 'GPT（中转）', protocol: 'chat', baseUrl: '', model: 'gpt-4.1', apiKey: '' },
  google: { label: 'Gemini（官方）', protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash', apiKey: '' },
  deepseek: {
    protocol: 'chat',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    apiKey: '',
  },
  gemini: {
    label: 'Gemini（中转）', protocol: 'chat',
    // 中转站/代理：填你手上的 OpenAI 兼容地址（到 /v1 或根路径都行，别带 /chat/completions）
    baseUrl: '',
    model: 'gemini-2.5-flash',
    apiKey: '',
  },
  custom: { label: '自定义服务商', protocol: 'chat', baseUrl: '', model: '', apiKey: '' },
};

function errorMessage(error: unknown) {
  if (isAxiosError(error)) {
    const data = error.response?.data as
      | { error?: { message?: string }; message?: string }
      | undefined;
    const message = data?.error?.message || data?.message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return '请求失败，请确认本地后端已启动。';
}

function toDrafts(status: Status): Draft[] {
  return status.providers.map((item) => ({
    id: item.id,
    protocol: item.protocol ?? 'chat',
    label: item.label,
    baseUrl: item.baseUrl,
    model: item.model,
    apiKey: '',
    hasApiKey: item.hasApiKey,
  }));
}

export default function AiSettingsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [activeId, setActiveId] = useState('');
  const [toolsBaseUrl, setToolsBaseUrl] = useState('');
  const [toolsApiKey, setToolsApiKey] = useState('');
  const [audioNote, setAudioNote] = useState('');
  const [audioRoutes, setAudioRoutes] = useState<string[]>([]);
  const target = status?.active;
  useEffect(() => {
    let valid = true;
    setAudioNote('');
    void assistantAudioOptions().then(items => { if (valid) setAudioRoutes(items); }).catch(() => { if (valid) setAudioRoutes([]); });
    return () => { valid = false; };
  }, [status]);
  const verifyAudio = async () => {
    if (!target?.audioDestination || busy || !window.confirm(`向已保存线路 ${target.audioDestination} 发送一段固定测试语音，可能计费。不会发送业务录音。确认验证？`)) return;
    setBusy('audio'); setAudioNote('');
    try {
      const checked = await checkAssistantAudio(target.id, target.audioDestination);
      const routes = await assistantAudioOptions();
      setAudioRoutes(routes);
      setAudioNote(checked.ok && routes[0] === target.audioDestination ? '测试语音已正确转写，当前模型优先。' : checked.ok ? '线路已变化，请刷新。' : checked.note);
    } catch (err) { setAudioNote(errorMessage(err) + ' 请先核对账单再重试。'); }
    finally { setBusy(null); }
  };
  const [busy, setBusy] = useState<'audio' | 'load' | 'save' | 'test' | 'switch' | 'tools' | null>('load');
  const [result, setResult] = useState<Result | null>(null);
  const [testTarget, setTestTarget] = useState<number | null>(null);

  const applyStatus = (data: Status) => {
    setStatus(data);
    setDrafts(toDrafts(data));
    setActiveId(data.activeId);
    setToolsBaseUrl(data.tools.baseUrl);
    setToolsApiKey('');
  };

  const load = async () => {
    setBusy('load');
    setResult(null);
    try {
      const { data } = await axiosForBackend.get<Status>('/api/settings/ai');
      applyStatus(data);
    } catch (error) {
      setResult({ ok: false, message: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const updateDraft = (index: number, patch: Partial<Draft>) => {
    setDrafts((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    setResult(null);
  };

  const addProvider = (template: keyof typeof TEMPLATES) => {
    setDrafts((prev) => [
      ...prev,
      { id: null, ...TEMPLATES[template], hasApiKey: false },
    ]);
    setResult(null);
  };

  const removeDraft = (index: number) => {
    setDrafts((prev) => prev.filter((_, i) => i !== index));
    setResult(null);
  };

  const saveProviders = async () => {
    setBusy('save');
    setResult(null);
    try {
      const payload = {
        providers: drafts.map((item) => ({
          ...(item.id ? { id: item.id } : {}),
          label: item.label,
          protocol: item.protocol,
          baseUrl: item.baseUrl,
          model: item.model,
          ...(item.apiKey ? { apiKey: item.apiKey } : {}),
        })),
        ...(activeId ? { activeId } : {}),
      };
      const { data } = await axiosForBackend.put<Status>('/api/settings/ai', payload, { headers });
      applyStatus(data);
      setResult({ ok: true, message: '已保存并立即生效。' });
    } catch (error) {
      setResult({ ok: false, message: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const switchActive = async (id: string) => {
    if (!id || id === activeId) return;
    setBusy('switch');
    setResult(null);
    try {
      const { data } = await axiosForBackend.put<Status>(
        '/api/settings/ai',
        { activeId: id },
        { headers },
      );
      applyStatus(data);
      setResult({ ok: true, message: `已切换到「${data.active?.label ?? id}」。` });
    } catch (error) {
      setResult({ ok: false, message: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const testProvider = async (index: number) => {
    const draft = drafts[index];
    if (!draft.baseUrl.trim() || !draft.model.trim() || (!draft.hasApiKey && !draft.apiKey.trim())) {
      setResult({ index, ok: false, message: '请填写接口地址、模型和对应的密钥。' });
      return;
    }
    if (!window.confirm(`测试 ${draft.model} 的基础、联网和标准思考。最多发送 3 次请求，服务商可能计费。继续吗？`)) return;
    setBusy('test');
    setTestTarget(index);
    setResult(null);
    try {
      const { data } = await axiosForBackend.post<Result>('/api/settings/ai/test', {
        unified: true, confirmed: true, providerId: draft.id,
        protocol: draft.protocol, baseUrl: draft.baseUrl, model: draft.model,
        ...(draft.apiKey ? { apiKey: draft.apiKey } : {}),
      }, { headers, timeout: 110000 });
      setResult({ ...data, index });
    } catch (error) {
      setResult({ index, ok: false, message: errorMessage(error) });
    } finally {
      setBusy(null);
      setTestTarget(null);
    }
  };

  const saveTools = async () => {
    setBusy('tools');
    setResult(null);
    try {
      const { data } = await axiosForBackend.put<Status>(
        '/api/settings/ai',
        {
          tools: {
            ...(toolsBaseUrl ? { baseUrl: toolsBaseUrl } : {}),
            ...(toolsApiKey ? { apiKey: toolsApiKey } : {}),
          },
        },
        { headers },
      );
      applyStatus(data);
      setResult({ ok: true, message: '工具通道已保存（只影响联网搜索和语音转写）。' });
    } catch (error) {
      setResult({ ok: false, message: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const activeLabel = useMemo(
    () => status?.providers.find((item) => item.id === status.activeId)?.label ?? status?.active?.label,
    [status],
  );

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">对话模型</CardTitle>
            <span className="text-xs text-muted-foreground">
              {status ? `当前：${activeLabel ?? '未配置'}` : busy === 'load' ? '读取中…' : '读取失败'}
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          <p className="text-xs text-muted-foreground">测试仅使用当前填写的线路，不会切换模型。</p>

          {drafts.length === 0 && (
            <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              还没有服务商配置，从下面添加一个。
            </div>
          )}

          <div className="space-y-3">
            {drafts.map((draft, index) => (
              <div
                key={draft.id ?? `new-${index}`}
                className={`space-y-3 rounded-lg border p-4 ${
                  draft.id && draft.id === activeId ? 'border-primary/50 bg-primary/5' : ''
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="active-provider"
                      checked={Boolean(draft.id) && draft.id === activeId}
                      disabled={!draft.id || busy !== null}
                      onChange={() => draft.id && void switchActive(draft.id)}
                    />
                    设为当前
                  </label>
                  <Input
                    value={draft.label}
                    maxLength={40}
                    onChange={(e) => updateDraft(index, { label: e.target.value })}
                    placeholder="服务商名称"
                    className="w-[160px]"
                  />
                  {draft.id === null && (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      未保存
                    </span>
                  )}
                  <div className="ml-auto flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => void testProvider(index)}
                    >
                      {testTarget === index ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <PlugZap size={14} />
                      )}
                      测试
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-red-500"
                      disabled={drafts.length <= 1 || busy !== null}
                      onClick={() => removeDraft(index)}
                    >
                      <Trash2 size={14} />
                      删除
                    </Button>
                  </div>
                </div>

                {result?.index === index && (
                  <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    {result.ok || !result.sections ? (
                      <span className={result.ok ? 'text-emerald-600' : 'text-red-500'}>{result.message}</span>
                    ) : result.sections.map(section => (
                      <span key={section.label} className={section.ok === null ? 'text-muted-foreground' : section.ok ? 'text-emerald-600' : 'text-red-500'}>
                        {section.label}：{section.detail}
                      </span>
                    ))}
                  </div>
                )}
                <fieldset disabled={busy === 'test'} className="grid min-w-0 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor={`protocol-${index}`}>接口协议</Label>
                    <select id={`protocol-${index}`} className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                      value={draft.protocol} disabled={busy !== null}
                      onChange={(e) => updateDraft(index, { protocol: e.target.value as ProviderProtocol })}>
                      <option value="chat">Chat Completions 兼容（含 DeepSeek）</option>
                      <option value="responses">OpenAI Responses API</option>
                      <option value="gemini">Gemini 原生 API</option>
                    </select>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>API 地址</Label>
                    <Input
                      value={draft.baseUrl}
                      onChange={(e) => updateDraft(index, { baseUrl: e.target.value })}
                      placeholder="https://api.deepseek.com（中转站填到 /v1 或根路径）"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>模型</Label>
                    <Input
                      value={draft.model}
                      maxLength={150}
                      onChange={(e) => updateDraft(index, { model: e.target.value })}
                      placeholder="deepseek-flash / gemini-2.5-flash"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>API Key</Label>
                    <Input
                      type="password"
                      autoComplete="new-password"
                      maxLength={4096}
                      value={draft.apiKey}
                      onChange={(e) => updateDraft(index, { apiKey: e.target.value })}
                      placeholder={draft.hasApiKey ? '已保存，留空不修改' : '输入密钥'}
                    />
                  </div>
                </fieldset>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {['gpt', 'gptRelay', 'google'].map(key => (
              <Button key={key} type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => addProvider(key)}>
                <Plus size={14} />{TEMPLATES[key].label}
              </Button>
            ))}
            <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => addProvider('deepseek')}>
              <Plus size={14} />DeepSeek
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => addProvider('gemini')}>
              <Plus size={14} />Gemini（中转）
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => addProvider('custom')}>
              <Plus size={14} />自定义
            </Button>
            <div className="ml-auto flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" disabled={busy !== null} onClick={() => void load()}>
                <RotateCcw size={14} />重新读取
              </Button>
              <Button type="button" disabled={busy !== null} onClick={() => void saveProviders()}>
                <Save size={16} />{busy === 'save' ? '保存中…' : '保存'}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">工具通道（联网搜索 / 语音转写）</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-5">
          <p className="text-xs text-muted-foreground">
            GPT 和 Gemini 中转线路使用自身联网服务，无需在这里另配搜索。
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>工具通道地址</Label>
              <Input
                value={toolsBaseUrl}
                onChange={(e) => {
                  setToolsBaseUrl(e.target.value);
                  setResult(null);
                }}
                placeholder="https://api.deepseek.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label>工具通道 API Key</Label>
              <Input
                type="password"
                autoComplete="new-password"
                maxLength={4096}
                value={toolsApiKey}
                onChange={(e) => {
                  setToolsApiKey(e.target.value);
                  setResult(null);
                }}
                placeholder={status?.tools.hasApiKey ? '已保存，留空不修改' : '输入密钥'}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void saveTools()}>
              <Save size={14} />{busy === 'tools' ? '保存中…' : '保存工具通道'}
            </Button>
            <span className="text-xs text-muted-foreground">
              {status?.tools.keyHint}
            </span>
          </div>
        </CardContent>
      </Card>

      {busy && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="animate-spin" size={16} />处理中…
        </p>
      )}
      {result && result.index === undefined && (
        <div
          role="status"
          className={`rounded-lg border p-3 text-sm ${
            result.ok
              ? 'border-emerald-500/40 text-emerald-600'
              : 'border-red-500/40 text-red-500'
          }`}
        >
          {result.message}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
        <div className="min-w-0 flex-1 text-sm">
          <strong>语音转写</strong> · {target?.model || '未配置模型'}
          <p className="mt-1 break-all text-xs text-muted-foreground">{audioRoutes[0] ? `默认：${audioRoutes[0]}` : target?.audioDestination ? '暂无可用线路，请先验证当前模型或配置独立转写。' : '当前模型未提供可验证的语音线路，请配置独立转写。'}</p>
          <p className="text-xs text-muted-foreground">优先使用已验证的原生能力，独立服务须确认后才会接收录音。</p>
          {audioNote && <p role="status" className="mt-1 text-xs">{audioNote}</p>}
        </div>
        <Button type="button" variant="outline" disabled={!target?.audioDestination || busy !== null} onClick={() => void verifyAudio()}>{busy === 'audio' ? '验证中…' : '验证语音'}</Button>
      </div>
      <AsrSettingsCard />
    </div>
  );
}
