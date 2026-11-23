import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpCircle, RefreshCw, Loader2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { checkUpdate, getUpdaterStatus, startUpgrade } from '@client/src/api/updater';

const CHECK_INTERVAL_MS = 30 * 60 * 1000;

/**
 * 版本徽标：显示当前版本；有新版本时提示，可一键升级。
 * 升级过程中轮询状态，完成后提示刷新。
 */
const VersionBadge = () => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const pollRef = useRef<number | null>(null);

  const statusQuery = useQuery({
    queryKey: ['updater-status'],
    queryFn: getUpdaterStatus,
    refetchInterval: CHECK_INTERVAL_MS,
    refetchOnWindowFocus: false,
  });

  const checkMutation = useMutation({
    mutationFn: checkUpdate,
    onSuccess: (data) => {
      queryClient.setQueryData(['updater-status'], data);
      if (data.updateAvailable) {
        toast.success(`发现新版本 v${data.latestVersion}`);
      } else {
        toast.success(`已是最新版本 v${data.currentVersion}`);
      }
    },
    onError: () => toast.error('检查更新失败，请确认网络能访问 GitHub'),
  });

  const upgradeMutation = useMutation({
    mutationFn: startUpgrade,
    onSuccess: (data) => {
      if (!data.upgrading) {
        toast.info(data.message || '暂时无法升级');
        return;
      }
      setUpgrading(true);
      setProgressText(data.message || '正在升级…');
      startPolling();
    },
    onError: () => toast.error('升级启动失败'),
  });

  const stopPolling = () => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const startPolling = () => {
    stopPolling();
    pollRef.current = window.setInterval(async () => {
      try {
        const status = await getUpdaterStatus();
        if (status.upgrading) {
          setProgressText(status.message || '正在升级…');
          return;
        }
        // 升级结束：成功或失败
        stopPolling();
        setUpgrading(false);
        if (status.lastUpgradeResult?.startsWith('成功')) {
          setProgressText('升级完成，正在重启服务…');
          toast.success('升级完成，页面即将刷新');
          window.setTimeout(() => window.location.reload(), 4000);
        } else {
          setProgressText(status.lastUpgradeResult || '升级未完成');
          toast.error(status.lastUpgradeResult || '升级失败，已回滚');
        }
        void queryClient.invalidateQueries({ queryKey: ['updater-status'] });
      } catch {
        // 升级中服务会短暂断开，属正常
        setProgressText('服务正在重启，请稍候…');
      }
    }, 3000);
  };

  useEffect(() => () => stopPolling(), []);

  const status = statusQuery.data;
  const current = status?.currentVersion ?? '';
  const hasUpdate = Boolean(status?.updateAvailable);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          hasUpdate
            ? 'mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25'
            : 'mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] text-muted-foreground hover:bg-sidebar-accent/50'
        }
        title={hasUpdate ? `可升级到 v${status?.latestVersion}` : '查看版本'}
      >
        {hasUpdate ? <ArrowUpCircle className="h-3.5 w-3.5" /> : null}
        {hasUpdate ? `v${status?.latestVersion} 可更新` : `v${current || '—'}`}
      </button>

      <Dialog open={open} onOpenChange={(next) => !upgrading && setOpen(next)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>工作台版本</DialogTitle>
          </DialogHeader>

          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-xl border px-3 py-2">
              <span className="text-muted-foreground">当前版本</span>
              <span className="font-medium tabular-nums">v{current || '未知'}</span>
            </div>

            {hasUpdate && (
              <div className="flex items-center justify-between rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2">
                <span className="text-amber-200">可升级到</span>
                <span className="font-medium tabular-nums text-amber-200">
                  v{status?.latestVersion}
                </span>
              </div>
            )}

            {!status?.enabled && (
              <div className="flex items-start gap-2 rounded-xl border border-dashed px-3 py-2 text-xs text-muted-foreground">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                当前目录不是从 GitHub 克隆的仓库，无法在线升级。用 git clone 部署的机器才支持。
              </div>
            )}

            {progressText && (
              <div className="flex items-start gap-2 rounded-xl border px-3 py-2 text-xs">
                {upgrading ? (
                  <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                )}
                <span className="leading-relaxed">{progressText}</span>
              </div>
            )}

            {!upgrading && (
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                升级只更新程序代码，不会影响本机已有数据；升级前会自动备份数据库。
              </p>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="ghost"
              onClick={() => checkMutation.mutate()}
              disabled={checkMutation.isPending || upgrading}
            >
              <RefreshCw
                className={checkMutation.isPending ? 'mr-1 h-4 w-4 animate-spin' : 'mr-1 h-4 w-4'}
              />
              检查更新
            </Button>
            {hasUpdate ? (
              <Button onClick={() => upgradeMutation.mutate()} disabled={upgrading}>
                {upgrading ? '升级中…' : `升级到 v${status?.latestVersion}`}
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setOpen(false)}>
                关闭
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default VersionBadge;
