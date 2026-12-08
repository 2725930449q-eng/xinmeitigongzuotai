import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { Loader2, Save, PlugZap } from 'lucide-react';
import { axiosForBackend } from '@/lib/local-http';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import AsrSettingsCard from './AsrSettingsCard';

type Status = { baseUrl: string; model: string; hasApiKey: boolean; keyHint: string };
type Result = { ok: boolean; message: string; elapsedMs?: number };
const headers = { 'x-local-workbench': '1' };

function errorMessage(error: unknown) {
  if (isAxiosError(error)) {
    const message = error.response?.data?.message;
    if (typeof message === 'string') return message;
  }
  return '请求失败，请确认本地后端已启动。';
}

export default function AiSettingsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com');
  const [model, setModel] = useState('deepseek-chat');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState<'load' | 'save' | 'test' | null>('load');
  const [result, setResult] = useState<Result | null>(null);

  const load = async () => {
    setBusy('load');
    setResult(null);
    try {
      const { data } = await axiosForBackend.get<Status>('/api/settings/ai');
      setStatus(data);
      setBaseUrl(data.baseUrl);
      setModel(data.model);
    } catch (error) {
      setResult({ ok: false, message: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };
  useEffect(() => { void load(); }, []);

  const run = async (action: 'save' | 'test') => {
    setBusy(action);
    setResult(null);
    try {
      const payload = { baseUrl, model, apiKey };
      if (action === 'save') {
        const { data } = await axiosForBackend.put<Status>('/api/settings/ai', payload, { headers });
        setStatus(data);
        setBaseUrl(data.baseUrl);
        setModel(data.model);
        setApiKey('');
        setResult({ ok: true, message: '已保存，立即生效。' });
      } else {
        const { data } = await axiosForBackend.post<Result>('/api/settings/ai/test', payload, { headers });
        setResult(data);
      }
    } catch (error) {
      setResult({ ok: false, message: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="p-5 space-y-5">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              {status ? status.keyHint : busy === 'load' ? '读取中…' : '读取失败'}
            </span>
            {!status && !busy && (
              <Button variant="outline" size="sm" onClick={() => void load()}>重新读取</Button>
            )}
          </div>

          <form className="space-y-4" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void run('save'); }}>
            <fieldset disabled={Boolean(busy) || !status} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="ai-base-url">API 地址</Label>
                <Input id="ai-base-url" type="url" required value={baseUrl}
                  onChange={(e) => { setBaseUrl(e.target.value); setResult(null); }} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ai-model">模型</Label>
                <Input id="ai-model" required maxLength={150} value={model}
                  onChange={(e) => { setModel(e.target.value); setResult(null); }} placeholder="deepseek-chat" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ai-key">API Key</Label>
                <Input id="ai-key" type="password" autoComplete="new-password" maxLength={4096} value={apiKey}
                  onChange={(e) => { setApiKey(e.target.value); setResult(null); }}
                  placeholder={status?.hasApiKey ? '已保存，留空不修改' : '输入密钥'} />
              </div>
              <div className="flex flex-wrap gap-3">
                <Button type="submit" disabled={busy === 'save'}>
                  <Save size={16} />{busy === 'save' ? '保存中…' : '保存'}
                </Button>
                <Button type="button" variant="outline" disabled={busy === 'test'} onClick={() => void run('test')}>
                  <PlugZap size={16} />{busy === 'test' ? '测试中…' : '测试连接'}
                </Button>
              </div>
            </fieldset>

            {busy && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="animate-spin" size={16} />处理中…
              </p>
            )}
            {result && (
              <div role="status" className={`rounded-lg border p-3 text-sm ${result.ok ? 'border-emerald-500/40 text-emerald-400' : 'border-red-500/40 text-red-400'}`}>
                {result.message}
                {result.elapsedMs !== undefined && <span>（{(result.elapsedMs / 1000).toFixed(1)} 秒）</span>}
              </div>
            )}
          </form>
        </CardContent>
      </Card>

      <AsrSettingsCard />
    </div>
  );
}
