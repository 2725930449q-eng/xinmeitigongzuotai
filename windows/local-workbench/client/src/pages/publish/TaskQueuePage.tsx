import { useState, useMemo } from 'react';
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Video,
  Music2,
  ExternalLink,
  Upload,
  Trash2,
  Ban,
  RotateCcw,
} from 'lucide-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

dayjs.extend(relativeTime);
import { toast } from 'sonner';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@client/src/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@client/src/components/ui/table';
import {
  RadioGroup,
  RadioGroupItem,
} from '@client/src/components/ui/radio-group';
import {
  usePublishTaskList,
  useCreatePublishTaskBatch,
  useAccountLoginStatusList,
  useAccountsSimple,
  usePublishTaskLogs,
  useRequestLoginCheck,
  useDeletePublishTask,
  useRetryPublishTask, useCancelPublishTask } from '@client/src/hooks/usePublishTaskQueue';
import * as publishTaskQueueApi from '@client/src/api/publish-task-queue';
import * as scriptsApi from '@client/src/api/scripts';
import { useQuery } from '@tanstack/react-query';
import { showConfirm } from '@client/src/lib/local-ui';
import { Checkbox } from '@client/src/components/ui/checkbox';
import {
  TASK_QUEUE_STATUSES,
  TASK_QUEUE_STATUS_LABELS,
  TASK_QUEUE_PLATFORMS,
  TASK_QUEUE_PLATFORM_LABELS,
  LOGIN_STATUS_LABELS,
  type TaskQueueStatus,
  type TaskQueuePlatform,
  type LoginStatusValue,
  type PublishTaskQueueItem,
} from '@shared/api.interface';
import { logger } from '@lark-apaas/client-toolkit/logger';
import { uploadVideo } from '@client/src/api/publish-task-queue';
import CreatePublishTaskDialog from '@client/src/components/publish/CreatePublishTaskDialog';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { accountPlatformLabels, decodeAccountPlatforms } from '@shared/account-platforms';

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 10;

/** 失败平台列表：主任务看子任务，单平台老任务看自己。 */
function failedPlatforms(item: PublishTaskQueueItem): PublishTaskQueueItem['platform'][] {
  const retryable = ['failed', 'pending_qr'];
  const children = item.children ?? [];
  if (children.length > 0) {
    return children
      .filter((c) => retryable.includes(c.status))
      .map((c) => c.platform);
  }
  return retryable.includes(item.status) ? [item.platform] : [];
}

function hasRetryable(item: PublishTaskQueueItem): boolean {
  return failedPlatforms(item).length > 0;
}

const statusBadgeVariant: Record<TaskQueueStatus, string> = {
  pending: 'secondary',
  running: 'default',
  success: 'default',
  failed: 'destructive',
  pending_qr: 'secondary',
  scheduled: 'secondary',
  published: 'default',
};

const statusBadgeClass: Record<TaskQueueStatus, string> = {
  pending: 'bg-slate-600/60 text-slate-200 border-transparent',
  running: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  success: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  failed: 'bg-red-500/20 text-red-400 border-red-500/30',
  pending_qr: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  scheduled: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
  published: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
};

const statusDotClass: Record<TaskQueueStatus, string> = {
  pending: 'bg-slate-500',
  running: 'bg-blue-400 animate-pulse',
  success: 'bg-emerald-400',
  failed: 'bg-red-400',
  pending_qr: 'bg-amber-400',
  scheduled: 'bg-indigo-400',
  published: 'bg-emerald-400',
};

const loginStatusDotClass: Record<LoginStatusValue, string> = {
  logged_in: 'bg-emerald-500',
  pending_qr: 'bg-amber-500',
  unknown: 'bg-slate-500',
};

const platformIconClass: Record<TaskQueuePlatform, string> = {
  douyin: 'text-pink-400',
  shipinhao: 'text-emerald-400',
};

function PlatformIcon({ platform }: { platform: TaskQueuePlatform }) {
  if (platform === 'douyin') {
    return <Music2 className={`w-4 h-4 ${platformIconClass[platform]}`} />;
  }
  return <Video className={`w-4 h-4 ${platformIconClass[platform]}`} />;
}

const TaskQueuePage = () => {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [page, setPage] = useState<number>(DEFAULT_PAGE);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [logTask, setLogTask] = useState<PublishTaskQueueItem | null>(null);
  const { data: accounts } = useAccountsSimple();

  const query = useMemo(() => {
    const q: Record<string, string | number> = {
      page,
      pageSize: DEFAULT_PAGE_SIZE,
    };
    if (statusFilter !== 'all') q.status = statusFilter;
    if (platformFilter !== 'all') q.platform = platformFilter;
    if (accountFilter !== 'all') q.accountId = accountFilter;
    if (sourceFilter !== 'all') q.loginMode = sourceFilter;
    return q;
  }, [page, statusFilter, platformFilter, accountFilter, sourceFilter]);

  const { data: listData, isLoading: listLoading } = usePublishTaskList(query);
  const loginCheckMutation = useRequestLoginCheck();
  const deleteMutation = useDeletePublishTask();
  const retryMutation = useRetryPublishTask();
  const cancelMutation = useCancelPublishTask();

  const totalPages = listData
    ? Math.max(1, Math.ceil(listData.total / DEFAULT_PAGE_SIZE))
    : 1;

  return (
    <div className="p-6 space-y-5 bg-slate-900 min-h-screen">
      {/* 页面标题 */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-100">本地执行队列</h1>
        <Button data-ai-section-type="button" onClick={() => setDialogOpen(true)}>
          <Plus className="w-4 h-4 mr-2" />
          新建任务
        </Button>
      </div>

      <CreatePublishTaskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        theme="dark"
      />

      {/* 筛选区 */}
      <Card className="bg-slate-800 border-slate-700/50">
        <CardContent className="p-5">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-2">
              <Label className="text-sm text-slate-400 whitespace-nowrap">
                状态
              </Label>
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter(v);
                  setPage(DEFAULT_PAGE);
                }}
              >
                <SelectTrigger className="w-[140px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部</SelectItem>
                  {TASK_QUEUE_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {TASK_QUEUE_STATUS_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Label className="text-sm text-slate-400 whitespace-nowrap">
                平台
              </Label>
              <Select
                value={platformFilter}
                onValueChange={(v) => {
                  setPlatformFilter(v);
                  setPage(DEFAULT_PAGE);
                }}
              >
                <SelectTrigger className="w-[140px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部</SelectItem>
                  {TASK_QUEUE_PLATFORMS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {TASK_QUEUE_PLATFORM_LABELS[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Label className="text-sm text-slate-400 whitespace-nowrap">
                账号
              </Label>
              <Select
                value={accountFilter}
                onValueChange={(v) => {
                  setAccountFilter(v);
                  setPage(DEFAULT_PAGE);
                }}
              >
                <SelectTrigger className="w-[200px]">
                  <SelectValue placeholder="全部账号" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部账号</SelectItem>
                  {accounts?.map((account) => (
                    <SelectItem key={account.id} value={account.id}>
                      {account.accountName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Label className="text-sm text-slate-400 whitespace-nowrap">来源</Label>
              <Select
                value={sourceFilter}
                onValueChange={(v) => {
                  setSourceFilter(v);
                  setPage(DEFAULT_PAGE);
                }}
              >
                <SelectTrigger className="w-[140px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部来源</SelectItem>
                  <SelectItem value="account">账号发布</SelectItem>
                  <SelectItem value="guest">临时发布</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 任务列表表格 */}
      <Card className="bg-slate-800 border-slate-700/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-lg font-semibold text-slate-100">
            任务列表
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {listLoading ? (
            <div className="flex items-center justify-center py-16 text-slate-400">
              <Loader2 className="w-6 h-6 mr-2 animate-spin" />
              加载中...
            </div>
          ) : !listData?.items?.length ? (
            <div className="text-center py-16 text-slate-500">
              暂无发布任务
            </div>
          ) : (
            <>
              <div className="rounded-md border border-slate-700/50 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent border-slate-700/50">
                      <TableHead className="text-slate-400">顺序</TableHead>
                      <TableHead className="text-slate-400">平台</TableHead>
                      <TableHead className="text-slate-400">账号</TableHead>
                      <TableHead className="text-slate-400">客户</TableHead>
                      <TableHead className="text-slate-400">标题</TableHead>
                      <TableHead className="text-slate-400">定时时间</TableHead>
                      <TableHead className="text-slate-400">状态</TableHead>
                      <TableHead className="text-slate-400">结果/失败原因</TableHead>
                      <TableHead className="text-slate-400">创建时间</TableHead>
                      <TableHead className="text-slate-400">日志</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {listData.items.map((item, index) => (
                      <TableRow
                        key={item.id}
                        className="border-slate-700/30 hover:bg-slate-700/50"
                      >
                        <TableCell className="text-slate-500 text-sm">
                          #{index + 1}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(item.children && item.children.length > 0
                              ? item.children
                              : [item]
                            ).map((child) => (
                              <span
                                key={child.id}
                                className="flex items-center gap-1 rounded border border-slate-700 px-1.5 py-0.5 text-xs text-slate-300"
                                title={`${TASK_QUEUE_PLATFORM_LABELS[child.platform]}：${TASK_QUEUE_STATUS_LABELS[child.status as TaskQueueStatus]}`}
                              >
                                <PlatformIcon platform={child.platform} />
                                {TASK_QUEUE_PLATFORM_LABELS[child.platform]}
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    statusDotClass[child.status as TaskQueueStatus]
                                  }`}
                                />
                              </span>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-slate-300 text-sm">
                          {item.accountName ||
                    (item.loginMode === 'guest'
                      ? item.guestLabel
                        ? `临时发布 · ${item.guestLabel}`
                        : '临时发布'
                      : '-')}
                        </TableCell>
                        <TableCell className="text-slate-300 text-sm">
                          {item.clientName || '-'}
                        </TableCell>
                        <TableCell className="text-slate-200 text-sm font-medium max-w-[200px] truncate">
                          {item.title}
                        </TableCell>
                        <TableCell className="text-slate-400 text-sm">
                          {item.scheduledTime
                            ? dayjs(item.scheduledTime).format(
                                'YYYY-MM-DD HH:mm',
                              )
                            : '立即执行'}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              statusBadgeVariant[
                                item.status as TaskQueueStatus
                              ] as 'default' | 'secondary' | 'destructive'
                            }
                            className={
                              statusBadgeClass[item.status as TaskQueueStatus]
                            }
                          >
                            {
                              TASK_QUEUE_STATUS_LABELS[
                                item.status as TaskQueueStatus
                              ]
                            }
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-[220px]">
                          {item.status === 'success' && item.result?.workUrl ? (
                            <a
                              href={item.result.workUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 text-sm text-blue-400 hover:text-blue-300 transition-colors truncate"
                            >
                              <span className="truncate">
                                {item.result.workTitle || '查看作品'}
                              </span>
                              <ExternalLink className="w-3 h-3 flex-shrink-0" />
                            </a>
                          ) : item.status === 'failed' && item.failureReason ? (
                            <span className="text-xs text-red-400 leading-tight block max-w-[220px] truncate">
                              {item.failureReason}
                            </span>
                          ) : (
                            <span className="text-slate-500 text-sm">-</span>
                          )}
                        </TableCell>
                        <TableCell className="text-slate-500 text-xs">
                          {dayjs(item.createdAt).format('YYYY-MM-DD HH:mm')}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setLogTask(item)}
                            >
                              查看
                            </Button>
                            {['pending', 'running', 'pending_qr'].includes(item.status) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-slate-300 hover:text-white"
                                disabled={cancelMutation.isPending}
                                title="取消任务；若在等扫码，会同时关闭浏览器"
                                onClick={async () => {
                                  const ok = await showConfirm(
                                    '确定取消这条任务吗？如果正在等待扫码，浏览器会被关闭。',
                                  );
                                  if (!ok) return;
                                  cancelMutation.mutate(item.id, {
                                    onSuccess: () => toast.success('任务已取消'),
                                    onError: (err: unknown) => toast.error(extractErrorMessage(err, '取消失败')),
                                  });
                                }}
                              >
                                <Ban className="h-4 w-4" />
                              </Button>
                            )}
                            {hasRetryable(item) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-amber-300 hover:text-amber-200"
                                disabled={retryMutation.isPending}
                                title="只重跑失败的平台"
                                onClick={() => {
                                  const failed = failedPlatforms(item);
                                  const names = failed
                                    .map((p) => TASK_QUEUE_PLATFORM_LABELS[p])
                                    .join('、');
                                  retryMutation.mutate(item.id, {
                                    onSuccess: () =>
                                      toast.success(`已重新排入队列：${names}`),
                                    onError: (err: unknown) =>
                                      toast.error(
                                        err instanceof Error ? err.message : '重试失败',
                                      ),
                                  });
                                }}
                              >
                                <RotateCcw className="h-4 w-4" />
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-red-400 hover:text-red-300"
                              disabled={deleteMutation.isPending}
                              onClick={async () => {
                                const count = item.children?.length ?? 0;
                                const ok = await showConfirm(
                                  count > 0
                                    ? `确定删除这条任务及其 ${count} 条平台子任务吗？删除后不可恢复。`
                                    : '确定删除这条任务吗？删除后不可恢复。',
                                );
                                if (!ok) return;
                                deleteMutation.mutate(item.id, {
                                  onSuccess: () => toast.success('任务已删除'),
                                  onError: (err: unknown) => {
                                    const message = extractErrorMessage(err, '删除失败，请重试');
                                    toast.error(
                                      message.includes('正在执行')
                                        ? `${message}（可先用左侧取消按钮停止任务）`
                                        : message,
                                    );
                                  },
                                });
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* 分页 */}
              <div className="flex items-center justify-between mt-4">
                <div className="text-sm text-slate-400">
                  共 {listData?.total ?? 0} 条记录
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1 || listLoading}
                  >
                    <ChevronLeft className="w-4 h-4 mr-1" />
                    上一页
                  </Button>
                  <span className="text-sm text-slate-300 px-3">
                    {page} / {totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setPage((p) => Math.min(totalPages, p + 1))
                    }
                    disabled={page >= totalPages || listLoading}
                  >
                    下一页
                    <ChevronRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!logTask} onOpenChange={(open) => !open && setLogTask(null)}>
        <DialogContent className="sm:max-w-[720px] bg-slate-800 border-slate-700 text-slate-100">
          <DialogHeader>
            <DialogTitle>
              执行日志
              {logTask && (
                <span className="ml-2 text-sm font-normal text-slate-400">
                  {TASK_QUEUE_PLATFORM_LABELS[logTask.platform]} · {logTask.title}
                </span>
              )}
            </DialogTitle>
          </DialogHeader>
          {logTask && <TaskLogPanel task={logTask} />}
        </DialogContent>
      </Dialog>
    </div>
  );
};

/** 日志面板：先拉一次任务最新状态，执行中才持续轮询，避免开框时的旧状态一直显示"执行中"。 */
const TaskLogPanel = ({ task }: { task: PublishTaskQueueItem }) => {
  const { data: detail } = useQuery({
    queryKey: ['publish-task-detail', task.id],
    queryFn: () => publishTaskQueueApi.getTaskDetail(task.id),
    // 未结束就继续查，结束自动停
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'running' || status === 'pending' ? 2500 : false;
    },
  });

  const current = detail ?? task;

  // 主任务下有多条平台子任务时，自动跟随当前正在执行的那条，
  // 否则用户点开时若正跑视频号，却看到抖音的"暂无日志"。
  const children = current.children ?? [];
  const activeChild =
    children.find((c) => c.status === 'running') ??
    children[children.length - 1];
  const target = children.length > 0 ? activeChild : current;

  const active = target.status === 'running' || target.status === 'pending';
  const { data: logs, isLoading } = usePublishTaskLogs(target.id, active);

  const platformLabel = children.length > 0
    ? `（当前：${TASK_QUEUE_PLATFORM_LABELS[target.platform]}）`
    : '';

  return (
    <div className="max-h-[60vh] overflow-y-auto rounded-md border border-slate-700 bg-slate-950 p-3 font-mono text-xs leading-relaxed">
      {platformLabel && (
        <div className="mb-2 text-slate-400">{platformLabel}</div>
      )}
      {isLoading && <div className="text-slate-500">加载中…</div>}
      {!isLoading && (!logs || logs.length === 0) && (
        <div className="text-slate-500">
          暂无日志。任务开始执行后，本地代理会实时上报。
        </div>
      )}
      {(logs ?? []).map((log) => (
        <div
          key={log.id}
          className={
            log.level === 'error'
              ? 'text-red-400'
              : log.level === 'warn'
                ? 'text-amber-300'
                : 'text-slate-300'
          }
        >
          <span className="text-slate-600">
            {dayjs(log.createdAt).format('HH:mm:ss')}{' '}
          </span>
          {log.message}
        </div>
      ))}
      {active && (
        <div className="mt-2 flex items-center gap-2 text-slate-500">
          <Loader2 className="h-3 w-3 animate-spin" /> 正在执行，日志自动刷新…
        </div>
      )}
    </div>
  );
};

export default TaskQueuePage;
