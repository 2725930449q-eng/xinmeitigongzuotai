import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { BrainCircuit, Loader2, Save, ShieldCheck, PlugZap } from 'lucide-react';
import { axiosForBackend } from '@/lib/local-http';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import AsrSettingsCard from './AsrSettingsCard';

type Status = { baseUrl: string; model: string; hasApiKey: boolean; keyHint: string };
type Result = { ok: boolean; message: string; elapsedMs?: number };
const headers = { 'x-local-workbench': '1' };
function errorMessage(error: unknown) {
  if (isAxiosError(error)) {
    const message = error.response?.data?.message;
    if (typeof message === 'string') return message;
  }
  return '请求失败，请确认本地后端已启动，稍后重试。';
}
export default function AiSettingsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com');
  const [model, setModel] = useState('deepseek-chat');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState<'load' | 'save' | 'test' | null>('load');
  const [result, setResult] = useState<Result | null>(null);
  const load = async () => {
    setBusy('load'); setResult(null);
    try {
      const { data } = await axiosForBackend.get<Status>('/api/settings/ai');
      setStatus(data); setBaseUrl(data.baseUrl); setModel(data.model);
    } catch (error) { setResult({ ok: false, message: errorMessage(error) }); }
    finally { setBusy(null); }
  };
  useEffect(() => { void load(); }, []);
  const run = async (action: 'save' | 'test') => {
    setBusy(action); setResult(null);
    try {
      const payload = { baseUrl, model, apiKey };
      if (action === 'save') {
        const { data } = await axiosForBackend.put<Status>('/api/settings/ai', payload, { headers });
        setStatus(data); setBaseUrl(data.baseUrl); setModel(data.model); setApiKey('');
        setResult({ ok: true, message: '配置已保存，后续 AI 请求立即生效，无需重启。请再测试连接。' });
      } else {
        const { data } = await axiosForBackend.post<Result>('/api/settings/ai/test', payload, { headers });
        setResult({ ...data, message: data.message + (data.ok ? '。本次只测试表单内容；若尚未保存，请点击保存配置。' : '') });
      }
    } catch (error) { setResult({ ok: false, message: errorMessage(error) }); }
    finally { setBusy(null); }
  };
  return <div className="space-y-6 max-w-4xl">
    <div><h1 className="text-[28px] font-bold flex items-center gap-3"><BrainCircuit className="text-primary" />AI 接口配置</h1>
      <p className="text-muted-foreground mt-2">为方案、内容规划、选题、脚本和复盘配置文字模型。</p></div>
    <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><ShieldCheck size={18} />本机密钥状态</CardTitle></CardHeader>
      <CardContent className="space-y-2"><p>{status ? status.keyHint : busy === 'load' ? '正在读取配置…' : '配置读取失败，请重试'}</p>
        <p className="text-sm text-muted-foreground">密钥仅由本机后端保存；接口不返回完整密钥，也不会存入浏览器本地存储。当前为本机文件明文保存，不是加密保险箱，请勿分享运行数据目录或含密钥的备份。</p>
        {!status && !busy && <Button variant="outline" onClick={load}>重新读取</Button>}
      </CardContent></Card>
    <Card><CardHeader><CardTitle>文字模型连接参数</CardTitle></CardHeader><CardContent>
      <form className="space-y-5" autoComplete="off" onSubmit={e => { e.preventDefault(); void run('save'); }}>
        <fieldset disabled={Boolean(busy) || !status} className="space-y-5">
          <div className="space-y-2"><Label htmlFor="ai-base-url">API 基础地址</Label><Input id="ai-base-url" type="url" required value={baseUrl} onChange={e => { setBaseUrl(e.target.value); setResult(null); }} />
            <p className="text-xs text-muted-foreground">DeepSeek 默认：https://api.deepseek.com。使用 HTTPS；不要填写 /chat/completions 或把密钥放在地址中。</p></div>
          <div className="space-y-2"><Label htmlFor="ai-model">模型名称</Label><Input id="ai-model" required maxLength={150} value={model} onChange={e => { setModel(e.target.value); setResult(null); }} placeholder="deepseek-chat" />
            <p className="text-xs text-muted-foreground">请填写服务商提供且你的账户有权限使用的模型名称。</p></div>
          <div className="space-y-2"><Label htmlFor="ai-key">API Key</Label><Input id="ai-key" type="password" autoComplete="new-password" maxLength={4096} value={apiKey} onChange={e => { setApiKey(e.target.value); setResult(null); }} placeholder={status?.hasApiKey ? '已保存；留空保留现有密钥' : '在此输入你的密钥，不要发到聊天中'} />
            <p className="text-xs text-muted-foreground">留空保留现有密钥。更换服务商地址时需重新输入密钥。提交保存后输入框会清空。</p></div>
          <div className="flex flex-wrap gap-3"><Button type="submit"><Save size={16} />{busy === 'save' ? '正在保存…' : '保存配置'}</Button>
            <Button type="button" variant="outline" onClick={() => void run('test')}><PlugZap size={16} />{busy === 'test' ? '正在测试…' : '测试连接'}</Button></div>
        </fieldset>
        {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="animate-spin" size={16} />{busy === 'test' ? '正在发送一条简短测试消息，最长约 30 秒…' : '处理中…'}</p>}
        {result && <div role="status" aria-live="polite" className={`rounded-lg border p-4 text-sm ${result.ok ? 'border-emerald-500/40 text-emerald-300' : 'border-red-500/40 text-red-300'}`}>{result.message}{result.elapsedMs !== undefined && <span>（耗时 {(result.elapsedMs / 1000).toFixed(1)} 秒）</span>}</div>}
      </form>
    </CardContent></Card>
    <AsrSettingsCard />
<div className="text-sm text-muted-foreground space-y-2"><p>测试会向你填写的服务商发送一条简短消息，可能产生少量费用；测试成功不代表所有业务生成流程都已验收。</p>
      <p>当前页面只配置文字能力。图片识别需要另接支持图片输入的模型；联网搜索已接入本机搜索适配器（用于方案、内容规划、选题和脚本的外部趋势补充）。搜索摘要会标注为需核验参考，不会被当作已确认事实。客户资料只有在触发相应 AI 功能时，才会随请求发送给所配置服务商。</p></div>
  </div>;
}
