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
    onSuccess: (result, job) => {
      if (!result.cleared) {
        toast.error(result.remark || '未能完成清除，请先关闭对应窗口');
        return;
      }
      setNotes((prev) => ({ ...prev, [`${job.accountId}:${job.platform}`]: '' }));
      toast.success('已清除该平台的登录状态，可重新扫码');
      void queryClient.invalidateQueries({ queryKey: ['publish-login-matrix'] });
    },
    onError: () => toast.error('清除失败，请稍后再试'),
  });

  const [progress, setProgress] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const refresh = useMutation({
    mutationFn: async () => {
      const jobs = (rows ?? []).flatMap((row) => PLATFORMS.flatMap(({ key }) => {
        const s = row[key];
        return (s.detectedAt || s.status !== 'unknown' || s.remark) && !s.remark?.startsWith('已手动清除')
          ? [{ accountId: row.accountId, platform: key }] : [];
      }));
      let busy = 0, failed = 0, mismatch = 0, pending = 0;
      setNotes({});
      for (const [i, job] of jobs.entries()) {
        setProgress(`${i + 1}/${jobs.length}`);
        const key = `${job.accountId}:${job.platform}`;
        try {
          const result = await api.refreshLogin(job);
          if (result.status === 'busy' || result.inconclusive) {
            if (result.status === 'busy') busy++; else failed++;
            setNotes((prev) => ({ ...prev, [key]: result.remark }));
          } else if (result.status === 'unknown') mismatch++;
          else if (result.status === 'pending_qr') pending++;
        } catch {
          failed++;
          setNotes((prev) => ({ ...prev, [key]: '检测请求失败，请稍后重试' }));
        }
      }
      return jobs.length ? `共 ${jobs.length} 项：待扫码 ${pending}，未通过 ${mismatch}，跳过 ${busy}，检测失败 ${failed}` : '没有可检测的记录，请先扫码登录';
    },
    onSuccess: (message) => { toast.info(message, { duration: 8000 }); },
    onSettled: () => {
      setProgress('');
      void queryClient.invalidateQueries({ queryKey: ['publish-login-matrix'] });
    },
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
            打开开关扫码，平台昵称与账号档案一致后才显示已登录。刷新会逐个检测已有记录，不会清除登录数据。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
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
            disabled={isLoading || refresh.isPending || clearMutation.isPending}
            onClick={() => refresh.mutate()}
          >
            <RefreshCw className={`mr-1 h-4 w-4 ${refresh.isPending ? 'animate-spin' : ''}`} />
            <span aria-live="polite">{refresh.isPending ? `检测中… ${progress}` : '刷新'}</span>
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
                        const note = notes[`${row.accountId}:${p.key}`];
                        const loggedIn = session.status === 'logged_in';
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
                                disabled={refresh.isPending || pending || clearMutation.isPending}
                                checked={loggedIn}
                                onCheckedChange={(next) => toggle(row, p.key, next)}
                              />
                              <span
                                className={`text-xs ${
                                  loggedIn ? 'text-emerald-400' : 'text-muted-foreground'
                                }`}
                              >
                                {pending
                                  ? '等待扫码…'
                                  : loggedIn
                                     ? (note ? '上次已登录' : '已登录')
                                    : session.status === 'pending_qr'
                                      ? '待扫码'
                                       : '未核验'}
                              </span>
                              {note && <span className="w-full text-xs text-amber-600">{note}（保留上次状态）</span>}
                              {session.remark && !pending && (
                                <span
                                  className={`w-full text-[11px] leading-snug ${
                                    /不一致|不符|不匹配|识别失败|档案/.test(session.remark)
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
                              {(loggedIn || (session.detectedAt && !session.remark?.startsWith('已手动清除'))) && (
                                <>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-xs"
                                    disabled={openingDashboard || refresh.isPending || clearMutation.isPending}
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
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-xs text-muted-foreground"
                                    disabled={clearMutation.isPending || refresh.isPending || pending}
                                    onClick={async () => {
                                      if (!(await showConfirm(`将删除「${row.accountName}」的${p.label}本地登录数据，之后必须重新扫码。仅检查状态请取消并点“刷新”。确定清除吗？`))) {
                                        return;
                                      }
                                      clearMutation.mutate({
                                        accountId: row.accountId,
                                        platform: p.key,
                                      });
                                    }}
                                  >
                                    清除登录数据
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
