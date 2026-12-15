import { useEffect, useState } from 'react';
import { Loader2, Mic, Save } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

interface AsrStatus {
  provider: 'deepseek' | 'doubao';
  doubao: { hasApiKey: boolean; keyHint: string; resourceId: string };
  tos: { bucket: string; region: string; endpoint: string; hasKeys: boolean };
  ready: boolean;
}

const errorMessage = (error: unknown): string => {
  const maybe = error as {
    response?: { data?: { message?: string; error?: { message?: string } }; status?: number };
    message?: string;
  };
  const data = maybe.response?.data;
  const message = data?.error?.message || data?.message;
  if (message) return message;
  if (maybe.response?.status) return `操作失败（HTTP ${maybe.response.status}）`;
  return maybe.message || '操作失败';
};

const AsrSettingsCard = () => {
  const [status, setStatus] = useState<AsrStatus | null>(null);
  const [provider, setProvider] = useState<'deepseek' | 'doubao'>('deepseek');
  const [doubaoKey, setDoubaoKey] = useState('');
  const [resourceId, setResourceId] = useState('volc.seedasr.auc');
  const [accessKeyId, setAccessKeyId] = useState('');
  const [accessKeySecret, setAccessKeySecret] = useState('');
  const [bucket, setBucket] = useState('');
  const [region, setRegion] = useState('cn-beijing');
  const [endpoint, setEndpoint] = useState('tos-cn-beijing.volces.com');
  const [busy, setBusy] = useState<'load' | 'save' | null>('load');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    setBusy('load');
    try {
      const { data } = await axiosForBackend.get<AsrStatus>('/api/settings/asr');
      setStatus(data);
      setProvider(data.provider);
      setResourceId(data.doubao.resourceId);
      setBucket(data.tos.bucket);
      setRegion(data.tos.region);
      setEndpoint(data.tos.endpoint);
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    setBusy('save');
    setMessage(null);
    try {
      const { data } = await axiosForBackend.put<AsrStatus>(
        '/api/settings/asr',
        {
          provider,
          doubao: { apiKey: doubaoKey, resourceId },
          tos: { accessKeyId, accessKeySecret, bucket, region, endpoint },
        },
        { headers: { 'x-local-workbench': '1' } },
      );
      setStatus(data);
      setDoubaoKey('');
      setAccessKeyId('');
      setAccessKeySecret('');
      setMessage({ ok: true, text: data.ready ? '已保存，豆包转写可用' : '已保存，当前使用 DeepSeek 转写' });
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Mic size={18} />
          转写服务（录音 / 视频）
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          人物志和爆款拆解上传录音时用这里的配置。DeepSeek 按 110 秒切片转写；豆包支持长音频和说话人分离。
        </p>

        <div className="space-y-2">
          <Label>转写通道</Label>
          <select
            value={provider}
            onChange={(event) => setProvider(event.target.value as 'deepseek' | 'doubao')}
            className="h-9 w-full rounded-[9px] border border-input bg-background px-2 text-sm"
          >
            <option value="deepseek">DeepSeek（默认，无需额外配置）</option>
            <option value="doubao">豆包录音文件识别（需 API Key + TOS）</option>
          </select>
        </div>

        {provider === 'doubao' ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>豆包语音 API Key</Label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={doubaoKey}
                  onChange={(event) => setDoubaoKey(event.target.value)}
                  placeholder={status?.doubao.hasApiKey ? `已保存：${status.doubao.keyHint}（留空不修改）` : '粘贴 API Key'}
                />
              </div>
              <div className="space-y-2">
                <Label>资源 ID</Label>
                <Input value={resourceId} onChange={(event) => setResourceId(event.target.value)} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>TOS Access Key ID</Label>
                <Input
                  value={accessKeyId}
                  onChange={(event) => setAccessKeyId(event.target.value)}
                  placeholder={status?.tos.hasKeys ? '已保存（留空不修改）' : 'Access Key ID'}
                />
              </div>
              <div className="space-y-2">
                <Label>TOS Secret Access Key</Label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={accessKeySecret}
                  onChange={(event) => setAccessKeySecret(event.target.value)}
                  placeholder={status?.tos.hasKeys ? '已保存（留空不修改）' : 'Secret Access Key'}
                />
              </div>
              <div className="space-y-2">
                <Label>Bucket</Label>
                <Input value={bucket} onChange={(event) => setBucket(event.target.value)} placeholder="liangce-audio" />
              </div>
              <div className="space-y-2">
                <Label>Region</Label>
                <Input value={region} onChange={(event) => setRegion(event.target.value)} placeholder="cn-beijing" />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Endpoint</Label>
                <Input value={endpoint} onChange={(event) => setEndpoint(event.target.value)} placeholder="tos-cn-beijing.volces.com" />
              </div>
            </div>
          </>
        ) : null}

        <div className="flex items-center gap-3">
          <Button type="button" onClick={() => void save()} disabled={busy !== null}>
            {busy === 'save' ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
            保存转写配置
          </Button>
          {status ? (
            <span className={`text-sm ${status.ready ? 'text-emerald-600' : 'text-muted-foreground'}`}>
              {status.ready ? '豆包配置完整' : '豆包未配置完整，当前用 DeepSeek'}
            </span>
          ) : null}
        </div>

        {message ? (
          <div
            role="status"
            className={`rounded-lg border p-3 text-sm ${message.ok ? 'border-emerald-500/40 text-emerald-600' : 'border-destructive/40 text-destructive'}`}
          >
            {message.text}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};

export default AsrSettingsCard;
