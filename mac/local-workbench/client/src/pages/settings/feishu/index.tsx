import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { Settings, Shield, Database } from 'lucide-react';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Badge } from '@client/src/components/ui/badge';
import { getConfig, updateConfig, testConnection } from '@client/src/api/feishu-config';

const FeishuSettingsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [appId, setAppId] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [baseToken, setBaseToken] = useState('');
  const [showSecret, setShowSecret] = useState(false);

  const { data: config, isLoading } = useQuery({
    queryKey: ['feishu-config'],
    queryFn: () => getConfig(),
  });

  const isConfigured = config?.isConfigured ?? false;
  const displayAppId = config?.appId ?? '';
  const displayBaseToken = config?.baseToken ?? '';
  const secretSaved = config?.appSecretSaved ?? false;

  const effectiveAppId = appId || displayAppId;
  const effectiveBaseToken = baseToken || displayBaseToken;
  const secretDisplayValue = appSecret ? appSecret : secretSaved ? '••••••••' : '';

  const saveMutation = useMutation({
    mutationFn: updateConfig,
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feishu-config'] });
      toast.success('已保存');
      setAppSecret('');
      setShowSecret(false);
    },
    onError: (err: unknown) => toast.error(extractErrorMessage(err, '保存失败')),
  });

  const testMutation = useMutation({
    mutationFn: testConnection,
    retry: false,
    onSuccess: (res) => {
      if (res.success) toast.success(res.message || '连接成功');
      else toast.error(res.message || '连接失败');
    },
    onError: (err: unknown) => toast.error(extractErrorMessage(err, '连接失败')),
  });

  const handleSave = () => {
    if (!effectiveAppId.trim()) return toast.error('请输入 App ID');
    if (!isConfigured && !appSecret.trim()) return toast.error('请输入 App Secret');
    if (!effectiveBaseToken.trim()) return toast.error('请输入 Base Token');
    saveMutation.mutate({
      appId: effectiveAppId.trim(),
      appSecret: appSecret.trim(),
      baseToken: effectiveBaseToken.trim(),
    });
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className={`inline-block h-2.5 w-2.5 rounded-full ${isConfigured ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            <span className="text-sm font-medium">{isLoading ? '读取中…' : isConfigured ? '已连接' : '未配置'}</span>
            <Badge variant="outline">{isConfigured ? '正常' : '待配置'}</Badge>
          </div>
          {isConfigured && displayAppId && (
            <span className="text-xs text-muted-foreground font-mono">{displayAppId}</span>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="appId">App ID</Label>
            <Input id="appId" value={effectiveAppId} onChange={(e) => setAppId(e.target.value)} placeholder="cli_xxxxxxxx" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="appSecret">App Secret</Label>
            <div className="relative">
              <Input
                id="appSecret"
                type={showSecret ? 'text' : 'password'}
                value={secretDisplayValue}
                onFocus={() => { if (secretSaved && !appSecret) setAppSecret(''); }}
                onChange={(e) => setAppSecret(e.target.value)}
                placeholder={isConfigured ? '留空不修改' : '输入 App Secret'}
                className="pr-16"
              />
              <button
                type="button"
                onClick={() => setShowSecret(!showSecret)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground"
              >
                {showSecret ? '隐藏' : '显示'}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="baseToken">Base Token</Label>
            <Input id="baseToken" value={effectiveBaseToken} onChange={(e) => setBaseToken(e.target.value)} placeholder="bascnXXXXXXXX" />
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <Button onClick={handleSave} disabled={saveMutation.isPending}>
              <Settings size={16} />{saveMutation.isPending ? '保存中…' : '保存'}
            </Button>
            <Button variant="outline" onClick={() => testMutation.mutate()} disabled={testMutation.isPending}>
              <Shield size={16} />{testMutation.isPending ? '测试中…' : '测试连接'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default FeishuSettingsPage;
