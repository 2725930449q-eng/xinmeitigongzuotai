import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ExternalLink, Loader2, RefreshCw, ShieldAlert, ShieldCheck, Stethoscope } from 'lucide-react';

import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { Switch } from '@client/src/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@client/src/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@client/src/components/ui/table';
import * as api from '@client/src/api/publish-task-queue';
import { showConfirm } from '@client/src/lib/local-ui';
import type { LoginMatrixItem } from '@client/src/api/publish-task-queue';

const PLATFORMS = [
  { key: 'douyin' as const, label: '抖音' },
  { key: 'shipinhao' as const, label: '视频号' },
];

const LoginStatusPage = () => {
  const queryClient = useQueryClient();

  const { data: rows, isLoading } = useQuery({
    queryKey: ['publish-login-matrix'],
    queryFn: api.getLoginMatrix,
    // 打开开关后需要等扫码完成，这里持续刷新
    refetchInterval: 4000,
  });

  const [checking, setChecking] = useState('');
  const refresh = useMutation({
    mutationFn: async () => {
      const current = await api.getLoginMatrix();
      const jobs = current.flatMap(row => PLATFORMS.filter(({key}) => {
        const s = row[key];
        return (s.detectedAt || s.status !== 'unknown' || s.remark) && !s.remark?.startsWith('已手动清除');
      }).map(({key}) => ({id: row.accountId, key})));
      let skipped = 0, failed = 0, detail = '';
      for (const [index, job] of jobs.entries()) {
        setChecking(`${job.id}:${job.key}`);
        setProgress(`${index + 1}/${jobs.length}`);
        try {
          const status = await api.refreshLogin(job.id, job.key);
          if (status === 'busy') skipped++;
          else if (!['logged_in', 'pending_qr', 'unknown'].includes(status)) failed++;
        } catch (error) {
          failed++;
          const row = current.find(item => item.accountId === job.id);
          detail ||= `${row?.accountName || '当前账号'} · ${job.key === 'douyin' ? '抖音' : '视频号'}：${error instanceof Error ? error.message : '检测请求失败'}`;
        }
      }
      return { total: jobs.length, skipped, failed, detail };
    },
    onSuccess: ({total, skipped, failed, detail}) => {
      if (!total) toast.info('暂无可检测的登录记录');
      else if (skipped || failed) toast.warning(`未更新：占用或状态已变 ${skipped} 项，检测异常 ${failed} 项。${detail || '请关闭对应后台窗口后再刷新'}`);
      else toast.success(`已完成 ${total} 项检测，请查看各账号状态`);
    },
    onError: () => toast.error('读取登录记录失败，请重试'),
    onSettled: async () => {
      setChecking(''); setProgress('');
      await queryClient.invalidateQueries({queryKey: ['publish-login-matrix']});
    },
  });
  const [progress, setProgress] = useState('');

  const loginMutation = useMutation({
    mutationFn: (body: { accountId: string; platform: string }) =>
      api.startLoginSession(body),
    onSuccess: (result) => {
      // 后端只在真的拉起进程时返回 running=true；否则把原因显示出来，别让用户干等
      if (!result?.running) {
        toast.error(result?.error || '未能启动登录浏览器，请点「环境自检」查看原因');
        return;
      }
      toast.success('已打开浏览器，请在其中完成扫码登录');
      void queryClient.invalidateQueries({ queryKey: ['publish-login-matrix'] });
    },
    onError: (error: unknown) => {
      const message =
        (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error
          ?.message ||
        (error instanceof Error ? error.message : '');
      toast.error(message || '启动登录失败，请点「环境自检」查看原因', {
        duration: 8000,
      });
    },
  });

  const [envOpen, setEnvOpen] = useState(false);
  const { data: envInfo, isFetching: envLoading, refetch: refetchEnv } = useQuery({
    queryKey: ['publish-agent-env'],
    queryFn: api.getAgentEnv,
    enabled: envOpen,
    refetchInterval: envOpen ? 5000 : false,
  });

  const dashboardMutation = useMutation({
    mutationFn: (body: { accountId: string; platform: string }) =>
      api.openDashboardSession(body),
    onSuccess: (result) => {
      if (!result?.running) {
        toast.error(result?.error || '未能打开平台后台浏览器，请点「环境自检」查看原因');
        return;
      }
      toast.success('已打开对应平台后台浏览器');
    },
    onError: (error: unknown) => {
      const message =
        (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error
          ?.message ||
        (error instanceof Error ? error.message : '');
      toast.error(message || '打开后台失败，请点「环境自检」查看原因', {
        duration: 8000,
      });
    },
  });

  const clearMutation = useMutation({
    mutationFn: (body: { accountId: string; platform: string }) =>
      api.clearLoginSession(body),
    onSuccess: (result) => {
      if (!result?.cleared) {
        toast.error('登录目录占用或清除未完成，请关闭对应后台窗口后重试');
        return;
      }
      toast.success('已清除该平台的登录状态，可重新扫码');
      void queryClient.invalidateQueries({ queryKey: ['publish-login-matrix'] });
    },
    onError: () => toast.error('清除失败，请稍后再试'),
  });

  const toggle = (row: LoginMatrixItem, platform: 'douyin' | 'shipinhao', next: boolean) => {
    if (!next) {
      // 关闭开关只做界面提示，不主动清除 cookie，避免误删登录态
      toast.info('如需退出登录，请在浏览器中手动退出对应账号');
      return;
    }
    if (row[platform].status === 'logged_in') return;
    loginMutation.mutate({ accountId: row.accountId, platform });
  };

  const readyCount = (rows ?? []).reduce(
    (sum, row) =>
      sum +
      PLATFORMS.filter((p) => row[p.key].status === 'logged_in').length,
    0,
  );
  const totalCount = (rows ?? []).length * PLATFORMS.length;

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">账号登录态</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            每个账号的抖音和视频号使用独立的浏览器配置，互不影响。打开开关会弹出浏览器，扫码成功后开关自动变为已登录。
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="secondary" className="gap-1">
            <ShieldCheck className="h-3.5 w-3.5" />
            已登录 {readyCount}/{totalCount}
          </Badge>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEnvOpen(true);
              void refetchEnv();
            }}
          >
            <Stethoscope className="mr-1 h-4 w-4" />
            环境自检
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={refresh.isPending || loginMutation.isPending || clearMutation.isPending || dashboardMutation.isPending}
            onClick={() => refresh.mutate()}
          >
            <RefreshCw className={`mr-1 h-4 w-4 ${refresh.isPending ? 'animate-spin' : ''}`} />
            {refresh.isPending ? `检测中 ${progress}` : '刷新'}
          </Button>
        </div>
      </div>

      <Card className="bg-card">
        <CardHeader className="pb-2">
          <CardTitle className="text-lg">登录态总览</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              加载中…
            </div>
          ) : !rows || rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              暂无账号档案，请先到「账号档案」创建
            </div>
          ) : (
            <div className="overflow-hidden rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>客户</TableHead>
                    <TableHead>账号</TableHead>
                    {PLATFORMS.map((p) => (
                      <TableHead key={p.key} className="w-[260px]">
                        {p.label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.accountId}>
                      <TableCell className="text-sm text-muted-foreground">
                        {row.clientName || '-'}
                      </TableCell>
                      <TableCell className="text-sm font-medium">
                        {row.accountName}
                      </TableCell>
                      {PLATFORMS.map((p) => {
                        const session = row[p.key];
                        const loggedIn = session.status === 'logged_in';
                        const inspecting = checking === `${row.accountId}:${p.key}`;
                        const mismatch = /^(账号|昵称)不匹配/.test(session.remark || '') || /不一致|不符/.test(session.remark || '');
                        const pending =
                          loginMutation.isPending &&
                          loginMutation.variables?.accountId === row.accountId &&
                          loginMutation.variables?.platform === p.key;
                        const openingDashboard =
                          dashboardMutation.isPending &&
                          dashboardMutation.variables?.accountId === row.accountId &&
                          dashboardMutation.variables?.platform === p.key;
                        return (
                          <TableCell key={p.key}>
                            <div className="flex flex-wrap items-center gap-2">
                              <Switch
                                disabled={inspecting || pending}
                                checked={loggedIn}
                                onCheckedChange={(next) => toggle(row, p.key, next)}
                              />
                              <span
                                className={`text-xs ${
                                  loggedIn ? 'text-emerald-400' : 'text-muted-foreground'
                                }`}
                              >
                                {inspecting ? '检测中…' : pending ? '正在打开…' : loggedIn ? '已登录'
                                  : mismatch ? '昵称不匹配'
                                  : session.status === 'pending_qr' ? '待扫码'
                                  : session.remark?.includes('昵称识别失败') ? '昵称识别失败'
                                  : session.remark && !session.remark.startsWith('已手动清除') ? '识别失败' : '未登录'}
                              </span>
                              {session.remark && !pending && !inspecting && !loggedIn && (
                                <span
                                  className={`w-full text-[11px] leading-snug ${
                                    mismatch || /识别失败|档案|启动失败/.test(session.remark)
                                      ? 'text-rose-400'
                                      : 'text-muted-foreground'
                                  }`}
                                >
                                  {session.remark}
                                </span>
                              )}
                              {!loggedIn && !pending && (
                                <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                              )}
                              {!inspecting && !pending && (loggedIn || mismatch || session.remark?.includes('昵称识别失败')) && (
                                <>
                                  {loggedIn && <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-xs"
                                    disabled={openingDashboard}
                                    onClick={() => {
                                      dashboardMutation.mutate({
                                        accountId: row.accountId,
                                        platform: p.key,
                                      });
                                    }}
                                  >
                                    {openingDashboard ? (
                                      <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                    ) : (
                                      <ExternalLink className="mr-1 h-3 w-3" />
                                    )}
                                    查看后台
                                  </Button>}
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-xs text-muted-foreground"
                                    disabled={clearMutation.isPending}
                                    onClick={async () => {
                                      if (!(await showConfirm(`将「${row.accountName}」的${p.label}本机登录目录移入废纸篓，之后需重新扫码。只想核验状态请取消并点「刷新」。确认清除吗？`))) {
                                        return;
                                      }
                                      clearMutation.mutate({
                                        accountId: row.accountId,
                                        platform: p.key,
                                      });
                                    }}
                                  >
                                    清除后重登
                                  </Button>
                                </>
                              )}
                            </div>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            提示：发布真发任务前会校验这里的登录态，未登录的平台会被拦截。
          </p>
        </CardContent>
      </Card>
      <Dialog open={envOpen} onOpenChange={setEnvOpen}>
        <DialogContent className="max-h-[86vh] overflow-y-auto sm:max-w-[720px]">
          <DialogHeader>
            <DialogTitle>环境自检</DialogTitle>
          </DialogHeader>
          {envLoading && !envInfo ? (
            <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              检查中…
            </div>
          ) : !envInfo ? (
            <p className="py-6 text-sm text-muted-foreground">读取失败，请稍后重试</p>
          ) : (
            <div className="space-y-3 text-sm">
              <div className="rounded-md border border-border">
                <EnvRow
                  label="部署形态"
                  ok
                  value={envInfo.layout === 'portable' ? '便携版（自带 Python）' : '源码部署（venv）'}
                />
                <EnvRow
                  label="Python"
                  ok={Boolean(envInfo.python.path)}
                  value={
                    envInfo.python.path
                      ? `${envInfo.python.path}（${envInfo.python.source}）`
                      : '未找到：源码部署需要 venv，便携版需要包内 python/python.exe'
                  }
                />
                <EnvRow
                  label="Chrome"
                  ok={Boolean(envInfo.chrome.path)}
                  value={envInfo.chrome.path || '未安装 Chrome（Playwright 用系统 Chrome 发作品）'}
                />
                <EnvRow
                  label="内置浏览器"
                  ok={Boolean(envInfo.browsers.path)}
                  value={
                    envInfo.browsers.path ||
                    '无（便携版包内 browsers/ 缺失时会依赖系统 Chrome）'
                  }
                  mono
                />
                <EnvRow
                  label="发布代理"
                  ok={envInfo.agent.running}
                  value={envInfo.agent.running ? `运行中（pid ${envInfo.agent.pid}）` : '未运行'}
                />
                <EnvRow label="部署根目录" ok value={envInfo.deploymentRoot} mono />
                <EnvRow label="代理目录" ok value={envInfo.agentRoot} mono />
              </div>
              <div className="rounded-md border border-border bg-muted/30 p-3 text-xs leading-6">
                <div className="font-medium text-foreground">排查日志（把下面路径的文件发给技术）</div>
                <div className="mt-1 font-mono break-all">{envInfo.logs.login}</div>
                <div className="font-mono break-all">{envInfo.logs.supervisor}</div>
                <div className="mt-2 text-muted-foreground">
                  点开关后若提示失败，先看「环境自检」里哪一项是红的；Python / Chrome 缺失时浏览器无法打开。
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

function EnvRow({
  label,
  value,
  ok,
  mono,
}: {
  label: string;
  value: string;
  ok: boolean;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 border-b border-border px-3 py-2 last:border-b-0">
      <span className="w-[88px] shrink-0 text-muted-foreground">{label}</span>
      <span className={ok ? 'text-emerald-500' : 'text-rose-500'}>{ok ? '✓' : '✗'}</span>
      <span className={`min-w-0 flex-1 break-all ${mono ? 'font-mono text-xs' : ''}`}>{value}</span>
    </div>
  );
}

export default LoginStatusPage;
