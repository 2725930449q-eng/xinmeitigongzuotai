import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { KeyRound, Save, ShieldCheck, PlugZap } from 'lucide-react';
import {
  getApiConfig,
  saveApiConfig,
  pingApiConfig,
} from '@client/src/api/review-api-config';

const DataApiSettingsPage = () => {
  const [baseUrl, setBaseUrl] = useState('');
  const [token, setToken] = useState('');
  const [hasToken, setHasToken] = useState(false);
  const [tokenMasked, setTokenMasked] = useState('');
  const [saving, setSaving] = useState(false);
  const [pinging, setPinging] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const config = await getApiConfig();
        setBaseUrl(config.baseUrl);
        setHasToken(config.hasToken);
        setTokenMasked(config.tokenMasked);
      } catch {
        // 首次使用没有配置，忽略
      }
    })();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const config = await saveApiConfig({ baseUrl, token });
      setHasToken(config.hasToken);
      setTokenMasked(config.tokenMasked);
      setToken('');
      toast.success('配置已保存到本地数据库');
    } catch {
      toast.error('保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handlePing = async () => {
    setPinging(true);
    try {
      const result = await pingApiConfig();
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    } catch {
      toast.error('连通性检查失败');
    } finally {
      setPinging(false);
    }
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-2xl font-semibold text-slate-100">数据 API 配置</h1>
        <p className="mt-1 text-sm text-slate-400">
          用于采集账号数据、对标账号作品与平台热点。密钥保存在本地数据库，不会上传。
        </p>
      </div>

      <Card className="bg-slate-800/50 border-slate-700/50">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-medium text-slate-100">
            <KeyRound className="h-4 w-4 text-slate-400" />
            平台接入
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2">
            <Label>数据平台</Label>
            <Input value="怪客 GUAIKEI（抖音公开数据 / 视频号创作者数据）" disabled />
            <p className="text-xs text-slate-500">
              控制台：
              <a
                href="https://www.guaikei.com/user/api"
                target="_blank"
                rel="noreferrer"
                className="text-blue-400 hover:underline ml-1"
              >
                guaikei.com/user/api
              </a>
              <span className="ml-2 text-slate-600">接口文档：Apifox 项目「API」</span>
            </p>
          </div>

          <div className="grid gap-2">
            <Label>接口地址（Base URL）</Label>
            <Input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.example.com（在怪客控制台里查看）"
            />
          </div>

          <div className="grid gap-2">
            <Label>API 密钥（Bearer Token）</Label>
            <Input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={hasToken ? `已保存：${tokenMasked}（留空表示不修改）` : '粘贴你的 token'}
            />
            <p className="text-xs text-slate-500">
              只存在本机数据库；调用时放在请求头 <code className="text-slate-400">Authorization: Bearer</code>。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={handleSave} disabled={saving}>
              <Save className="h-4 w-4 mr-1" />
              {saving ? '保存中…' : '保存'}
            </Button>
            <Button variant="secondary" onClick={handlePing} disabled={pinging}>
              <PlugZap className="h-4 w-4 mr-1" />
              {pinging ? '检查中…' : '测试连接'}
            </Button>
            {hasToken ? (
              <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-300">
                已配置密钥
              </Badge>
            ) : (
              <Badge variant="secondary" className="bg-amber-500/15 text-amber-300">
                未配置密钥
              </Badge>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="bg-slate-800/30 border-dashed border-slate-700">
        <CardContent className="flex items-start gap-2 py-4 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 mt-0.5 shrink-0" />
          「测试连接」只会发一个空参数的探测请求，不消耗有效调用；真正的采集需要你在账号详情页手动点「作品更新」。
        </CardContent>
      </Card>
    </div>
  );
};

export default DataApiSettingsPage;
