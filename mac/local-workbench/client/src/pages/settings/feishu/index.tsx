import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { Settings, Key, Shield, Database, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Badge } from '@client/src/components/ui/badge';
import { cn } from '@/lib/utils';
import { getConfig, updateConfig, testConnection } from '@client/src/api/feishu-config';
import type { FeishuConfigUpdateRequest } from '@shared/api.interface';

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

  // Use config values as defaults when loaded
  const effectiveAppId = appId || displayAppId;
  const effectiveBaseToken = baseToken || displayBaseToken;

  const secretDisplayValue = appSecret
    ? appSecret
    : secretSaved
    ? '••••••••'
    : '';

  const saveMutation = useMutation({
    mutationFn: updateConfig,
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feishu-config'] });
      toast.success('配置保存成功');
      setAppSecret('');
      setShowSecret(false);
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '保存失败'));
    },
  });

  const testMutation = useMutation({
    mutationFn: testConnection,
    retry: false,
    onSuccess: (res) => {
      if (res.success) {
        toast.success(res.message || '连接测试成功');
      } else {
        toast.error(res.message || '连接测试失败');
      }
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '连接测试失败'));
    },
  });

  const handleSave = () => {
    if (!effectiveAppId.trim()) {
      toast.error('请输入 App ID');
      return;
    }
    if (!isConfigured && !appSecret.trim()) {
      toast.error('请输入 App Secret');
      return;
    }
    if (!effectiveBaseToken.trim()) {
      toast.error('请输入 Base Token');
      return;
    }
    saveMutation.mutate({
      appId: effectiveAppId.trim(),
      appSecret: appSecret.trim(),
      baseToken: effectiveBaseToken.trim(),
    });
  };

  const handleTestConnection = () => {
    testMutation.mutate();
  };

  return (
    <div className="p-6 space-y-6 max-w-3xl">
      {/* 页面标题 */}
      <div>
        <h1 className="text-[28px] font-bold text-foreground">飞书数据连接配置</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          配置飞书多维表格「良策知识库」连接凭证，启用数据同步能力
        </p>
      </div>

      {/* 连接状态卡片 */}
      <Card
        className={cn(
          'border-l-4',
          isConfigured ? 'border-l-emerald-500' : 'border-l-amber-500'
        )}
      >
        <CardContent className="p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                'p-2.5 rounded-lg',
                isConfigured
                  ? 'bg-emerald-500/10 text-emerald-400'
                  : 'bg-amber-500/10 text-amber-400'
              )}
            >
              {isConfigured ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium text-foreground">
                  {isConfigured ? '已连接' : '未配置'}
                </p>
                <Badge
                  variant="outline"
                  className={cn(
                    isConfigured
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                  )}
                >
                  {isConfigured ? '正常' : '待配置'}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {isLoading
                  ? '加载中...'
                  : isConfigured
                  ? '飞书多维表格「良策知识库」已成功连接'
                  : '请配置飞书应用凭证以启用数据同步'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isConfigured && displayAppId && (
              <span className="text-xs text-muted-foreground font-mono">
                {displayAppId}
              </span>
            )}
            <Shield
              size={18}
              className={cn(
                isConfigured ? 'text-emerald-400' : 'text-muted-foreground'
              )}
            />
          </div>
        </CardContent>
      </Card>

      {/* 配置表单卡片 */}
      <Card className="hover-elevate">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Database size={18} className="text-primary" />
            连接参数配置
          </CardTitle>
          <CardDescription>
            在飞书开放平台创建应用后，将 App ID、App Secret 和多维表格 Base Token 填入下方
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="appId">
              App ID <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Key
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="appId"
                value={effectiveAppId}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setAppId(e.target.value)
                }
                placeholder="cli_xxxxxxxxxxxxxxxx"
                className="pl-9"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              飞书应用的唯一标识，在飞书开放平台「凭证与基础信息」中获取
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="appSecret">
              App Secret{' '}
              <span className="text-destructive">*</span>
              {isConfigured && (
                <span className="text-xs text-muted-foreground font-normal ml-2">
                  （留空表示不修改）
                </span>
              )}
            </Label>
            <div className="relative">
              <Shield
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="appSecret"
                type={showSecret ? 'text' : 'password'}
                value={secretDisplayValue}
                onFocus={() => {
                  if (secretSaved && !appSecret) {
                    setAppSecret('');
                  }
                }}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setAppSecret(e.target.value)
                }
                placeholder={isConfigured ? '留空表示不修改' : '请输入 App Secret'}
                className="pl-9 pr-16"
              />
              <button
                type="button"
                onClick={() => setShowSecret(!showSecret)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground"
              >
                {showSecret ? '隐藏' : '显示'}
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              飞书应用的密钥，请勿泄露给第三方
              {secretSaved && (
                <span className="text-emerald-400 ml-2">
                  已保存，重新输入可覆盖
                </span>
              )}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="baseToken">
              Base Token <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Database
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="baseToken"
                value={effectiveBaseToken}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setBaseToken(e.target.value)
                }
                placeholder="bascnXXXXXXXXXXXXXXXXXXXX"
                className="pl-9"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              多维表格 Base 的唯一标识，可在表格 URL 中找到
            </p>
          </div>

          <div className="pt-2 flex flex-wrap gap-3">
            <Button onClick={handleSave} disabled={saveMutation.isPending}>
              <Settings size={16} />
              {saveMutation.isPending ? '保存中...' : '保存配置'}
            </Button>
            <Button
              variant="outline"
              onClick={handleTestConnection}
              disabled={testMutation.isPending}
            >
              {testMutation.isPending ? '测试中...' : '测试连接'}
            </Button>
          </div>

          <div className="mt-4 p-4 rounded-lg bg-muted/50 border border-border">
            <p className="text-xs text-muted-foreground leading-relaxed">
              <span className="text-amber-400 font-medium">提示：</span>
              请确保飞书应用已开通「多维表格」相关权限，并已将应用添加为「良策知识库」Base 的协作者。
              配置成功后，系统将自动同步账号档案、客户信息及各业务数据表。
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default FeishuSettingsPage;
