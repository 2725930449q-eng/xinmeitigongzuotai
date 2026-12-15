import { useEffect, useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { Loader2, Plus, RotateCcw, Save, PlugZap, Trash2 } from 'lucide-react';
import { axiosForBackend } from '@/lib/local-http';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import AsrSettingsCard from './AsrSettingsCard';

type ProviderStatus = {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  keyHint: string;
};

type Status = {
  activeId: string;
  active: ProviderStatus | null;
  providers: ProviderStatus[];
  tools: { baseUrl: string; hasApiKey: boolean; keyHint: string };
};

type Result = { ok: boolean; message: string; elapsedMs?: number };

/** 页面里正在编辑的一行（id 为空表示还没保存的新服务商） */
type Draft = {
  id: string | null;
  label: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  hasApiKey: boolean;
};

const headers = { 'x-local-workbench': '1' };

const TEMPLATES: Record<string, Omit<Draft, 'id' | 'hasApiKey'>> = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    apiKey: '',
  },
  gemini: {
    label: 'Gemini',
    // 中转站/代理：填你手上的 OpenAI 兼容地址（到 /v1 或根路径都行，别带 /chat/completions）
    baseUrl: '',
    model: 'gemini-2.5-flash',
    apiKey: '',
  },
  custom: { label: '自定义服务商', baseUrl: '', model: '', apiKey: '' },
};

function errorMessage(error: unknown) {
  if (isAxiosError(error)) {
    // 后端统一异常格式：{ error: { code, message } }；优先展示具体校验原因
    const data = error.response?.data as
      | { message?: string; error?: { message?: string } }
      | undefined;
    const message = data?.error?.message || data?.message;
    if (typeof message === 'string' && message.trim()) return message;
    // 有 HTTP 响应但没解析出 message：说明后端在，只是报错，别误导成「后端未启动」
    if (error.response) return `请求失败（HTTP ${error.response.status}）`;
    if (error.code === 'ECONNABORTED') return '请求超时，请稍后重试。';
  }
  return '请求失败，请确认本地后端已启动。';
}

function toDrafts(status: Status): Draft[] {
  return status.providers.map((item) => ({
    id: item.id,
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
  const [busy, setBusy] = useState<'load' | 'save' | 'test' | 'switch' | 'tools' | null>('load');
  const [result, setResult] = useState<Result | null>(null);
  const [testTarget, setTestTarget] = useState<number | 'tools' | null>(null);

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
    setBusy('test');
    setTestTarget(index);
    setResult(null);
    try {
      const payload = draft.id
        ? { providerId: draft.id, ...(draft.apiKey ? { apiKey: draft.apiKey } : {}) }
        : { baseUrl: draft.baseUrl, model: draft.model, apiKey: draft.apiKey };
      const { data } = await axiosForBackend.post<Result>('/api/settings/ai/test', payload, {
        headers,
      });
      setResult({ ...data, message: `${draft.label || '服务商'}：${data.message}` });
    } catch (error) {
      setResult({ ok: false, message: errorMessage(error) });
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
          <p className="text-xs text-muted-foreground">
            可保存多个 OpenAI 兼容服务商（DeepSeek、Gemini 中转站、自定义），点单选框即切换，所有 AI
            功能立即使用当前服务商。
          </p>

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

                <div className="grid gap-3 sm:grid-cols-2">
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
                      placeholder="deepseek-chat / gemini-2.5-flash"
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
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
            这两项走 DeepSeek 的 /v1/tools 接口，和上面的对话模型分开配置。切换对话模型不会影响它们，
            换成不支持的工具商时在这里保持原来的 DeepSeek 地址和密钥即可。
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
      {result && (
        <div
          role="status"
          className={`rounded-lg border p-3 text-sm ${
            result.ok
              ? 'border-emerald-500/40 text-emerald-600'
              : 'border-red-500/40 text-red-500'
          }`}
        >
          {result.message}
          {result.elapsedMs !== undefined && <span>（{(result.elapsedMs / 1000).toFixed(1)} 秒）</span>}
        </div>
      )}

      <AsrSettingsCard />
    </div>
  );
}
