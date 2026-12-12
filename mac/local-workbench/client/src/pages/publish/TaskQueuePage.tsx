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
/** 从脚本正文里提取话题：优先读【标签】段，其次全文找 #话题。 */
function extractTags(content: string): string {
  // 1) 新格式：独立的【标签】段
  const section = content.match(/【标签】([\s\S]*?)(?=【|$)/);
  if (section) {
    const body = section[1] ?? '';
    const hashed = Array.from(body.matchAll(/#([\u4e00-\u9fa5A-Za-z0-9_]{2,20})/g)).map((m) => m[1]);
    const plain = body
      .replace(/#/g, ' ')
      .split(/[\s,，、;；]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && t.length <= 20 && !/^标签$/.test(t));
    const picked = hashed.length > 0 ? hashed : plain;
    if (picked.length > 0) {
      return Array.from(new Set(picked)).slice(0, 8).join(',');
    }
  }

  // 2) 老格式：全文里的 #话题
  const tags = Array.from(content.matchAll(/#([\u4e00-\u9fa5A-Za-z0-9_]{2,20})/g)).map((m) => m[1]);
  return Array.from(new Set(tags)).slice(0, 8).join(',');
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

  // ========== 表单状态 ==========
  const [formAccountId, setFormAccountId] = useState<string>('');
  // account = 用账号档案发布（原有流程）；guest = 临时扫码发布，不建档案、不留登录态
  const [publishMode, setPublishMode] = useState<'account' | 'guest'>('account');
  const [formVisibility, setFormVisibility] = useState<'public' | 'private'>('public');
  const [formPlatforms, setFormPlatforms] = useState<TaskQueuePlatform[]>(['shipinhao', 'douyin']);
  const [logTask, setLogTask] = useState<PublishTaskQueueItem | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formHashtags, setFormHashtags] = useState('');
  const [formScheduledTime, setFormScheduledTime] = useState('');
  const [formVideoPath, setFormVideoPath] = useState('');
  const [formScriptId, setFormScriptId] = useState('');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'scheduled'>('now');
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoFileName, setVideoFileName] = useState('');

  const { data: accounts } = useAccountsSimple();
  const selectedAccount = accounts?.find(account => account.id === formAccountId);
  const accountPlatforms = selectedAccount ? decodeAccountPlatforms(selectedAccount.platforms ?? selectedAccount.platform) : [];
  const isGuestMode = publishMode === 'guest';
  const availableTaskPlatforms = isGuestMode
    ? TASK_QUEUE_PLATFORMS
    : selectedAccount
      ? TASK_QUEUE_PLATFORMS.filter(platform => accountPlatforms.includes(platform))
      : TASK_QUEUE_PLATFORMS;
  const { data: loginStatusData, isLoading: loginLoading } =
    useAccountLoginStatusList();

  // 只列「已创作完成」的脚本，避免把未审核内容发出去
  const { data: approvedScriptsData } = useQuery({
    queryKey: ['publish-approved-scripts', formAccountId],
    queryFn: () =>
      scriptsApi.getList({
        pageSize: 100,
        status: 'approved',
        accountId: formAccountId || undefined,
      }),
    enabled: !!formAccountId,
  });
  const approvedScripts = approvedScriptsData?.items ?? [];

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
  const batchMutation = useCreatePublishTaskBatch();
  const loginCheckMutation = useRequestLoginCheck();
  const deleteMutation = useDeletePublishTask();
  const retryMutation = useRetryPublishTask();
  const cancelMutation = useCancelPublishTask();

  const totalPages = listData
    ? Math.max(1, Math.ceil(listData.total / DEFAULT_PAGE_SIZE))
    : 1;

  const resetForm = () => {
    setPublishMode('account');
    setFormVisibility('public');
    setFormAccountId('');
    setFormPlatforms(['shipinhao', 'douyin']);
    setFormTitle('');
    setFormHashtags('');
    setFormScheduledTime('');
    setFormVideoPath('');
    setFormScriptId('');
    setScheduleMode('now');
    setVideoProgress(0);
    setVideoFileName('');
  };

  const handleVideoSelected = async (file: File | undefined) => {
    if (!file) return;
    const maxBytes = 2 * 1024 * 1024 * 1024;
    if (file.size > maxBytes) {
      toast.error('视频超过 2GB，请压缩后再上传');
      return;
    }
    setVideoUploading(true);
    setVideoProgress(0);
    setVideoFileName(file.name);
    try {
      const result = await uploadVideo(file, setVideoProgress);
      // 代理需要本机绝对路径，这里直接使用后端返回值。
      setFormVideoPath(result.absolutePath);
      setVideoProgress(100);
      toast.success(`视频已上传：${result.originalName}`);
    } catch (error) {
      logger.error('视频上传失败', error);
      setVideoFileName('');
      setVideoProgress(0);
      toast.error(extractErrorMessage(error, '视频上传失败，请重试'));
    } finally {
      setVideoUploading(false);
    }
  };

  const handleAccountChange = (accountId: string) => {
    setFormAccountId(accountId);
    const account = accounts?.find((a) => a.id === accountId);
    const platforms = account ? decodeAccountPlatforms(account.platforms ?? account.platform) : [];
    const usable = TASK_QUEUE_PLATFORMS.filter((p) => platforms.includes(p));
    // 选账号后默认勾选该账号支持的全部平台。
    setFormPlatforms(usable);
  };

  const handleScriptChange = (id: string) => {
    setFormScriptId(id);
    const script = approvedScripts.find((item) => item.id === id);
    if (!script) return;
    // 标题、话题直接从脚本带出，用户仍可微调
    setFormTitle((script.title ?? '').slice(0, 30));
    const tags = extractTags(script.content ?? '');
    setFormHashtags(tags);
    if (!tags) {
      // 老格式脚本没有【标签】段，提醒用户补，避免发出去没有任何话题
      toast.warning('该脚本没有标签，请在下方手动补充，或重新生成脚本');
    }
  };

  const handleSubmit = () => {
    if (!isGuestMode && !formAccountId) {
      toast.error('请选择账号档案');
      return;
    }
    if (formPlatforms.length === 0) {
      toast.error('请至少选择一个发布平台');
      return;
    }
    if (!formTitle.trim()) {
      toast.error('请输入标题');
      return;
    }
    // 抖音「作品描述」限 30 字；视频号不使用标题（短标题留空）。
    if (formPlatforms.includes('douyin') && formTitle.trim().length > 30) {
      toast.error('抖音标题（作品描述）最多 30 字，请精简后再提交');
      return;
    }
    if (!formVideoPath.trim()) {
      toast.error('请先上传发布视频');
      return;
    }
    // 立即发布不需要定时时间；选定时就必须填。
    if (scheduleMode === 'scheduled' && !formScheduledTime) {
      toast.error('请选择定时发布时间');
      return;
    }
    const effectiveScheduledTime = scheduleMode === 'scheduled' ? formScheduledTime : undefined;
    // 抖音定时发布要求 2 小时之后、14 天以内（按实测规格）。
    if (effectiveScheduledTime && formPlatforms.includes('douyin')) {
      const target = new Date(effectiveScheduledTime).getTime();
      const min = Date.now() + 2 * 60 * 60 * 1000;
      const max = Date.now() + 14 * 24 * 60 * 60 * 1000;
      if (target < min || target > max) {
        toast.error('抖音定时发布需设置在 2 小时之后、14 天以内');
        return;
      }
    }

    // 支持 "#a #b" / "a,b" / "a、b" 等写法，拆成独立标签后提交
    const hashtags = formHashtags
      .split(/[\s,，、;；#＃]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const buildPayload = (force = false) => ({
      ...(isGuestMode ? { mode: 'guest' as const } : { accountId: formAccountId }),
      platforms: formPlatforms,
      title: formTitle.trim(),
      hashtags: hashtags.length > 0 ? hashtags : undefined,
      visibility: (isGuestMode ? formVisibility : 'public') as 'public' | 'private',
      scheduledTime: effectiveScheduledTime,
      videoPath: formVideoPath.trim(),
      scriptId: isGuestMode ? undefined : formScriptId || undefined,
      drill: false,
      ...(force ? { force: true } : {}),
    });

    const submit = (force = false) => {
      batchMutation.mutate(buildPayload(force), {
        onSuccess: (task) => {
          toast.success(
            `任务已创建，将依次发布到 ${task.children?.length ?? formPlatforms.length} 个平台`,
          );
          setDialogOpen(false);
          resetForm();
        },
        onError: async (err) => {
          logger.error('创建任务失败', err);
          const message = extractErrorMessage(err, '创建任务失败，请重试');
          // 同一视频 30 分钟内重复提交：确认后带 force 再试一次
          if (!force && message.includes('确认要再发一次')) {
            const ok = await showConfirm(
              `${message}\n\n点击「确定」继续创建，「取消」放弃。`,
            );
            if (ok) submit(true);
            return;
          }
          toast.error(message);
        },
      });
    };

    submit(false);
  };

  return (
    <div className="p-6 space-y-5 bg-slate-900 min-h-screen">
      {/* 页面标题 */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-100">本地执行队列</h1>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button data-ai-section-type="button">
              <Plus className="w-4 h-4 mr-2" />
              新建任务
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[560px] bg-slate-800 border-slate-700 text-slate-100">
            <DialogHeader>
              <DialogTitle className="text-lg font-semibold">
                新建发布任务
              </DialogTitle>
            </DialogHeader>
            <div className="grid gap-4 py-3 max-h-[70vh] overflow-y-auto pr-1">
              <div className="grid gap-2">
                <Label>发布对象</Label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPublishMode('account')}
                    className={`flex-1 rounded-md border px-3 py-2 text-sm transition ${
                      !isGuestMode
                        ? 'border-[#7c5cfc] bg-[#f4f1ff] text-[#5b3df5]'
                        : 'border-[#e6e6ec] bg-white text-[#5f5f6d] hover:bg-[#f7f7fa]'
                    }`}
                  >
                    已有账号档案
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPublishMode('guest');
                      setFormAccountId('');
                      setFormScriptId('');
                    }}
                    className={`flex-1 rounded-md border px-3 py-2 text-sm transition ${
                      isGuestMode
                        ? 'border-[#7c5cfc] bg-[#f4f1ff] text-[#5b3df5]'
                        : 'border-[#e6e6ec] bg-white text-[#5f5f6d] hover:bg-[#f7f7fa]'
                    }`}
                  >
                    临时扫码发布
                  </button>
                </div>
                {isGuestMode && (
                  <p className="text-xs text-[#b4581b]">
                    不创建客户与账号档案。创建后会依次打开浏览器，请当场扫码登录；
                    每个平台都要扫一次，发布完成后不保留登录态（每个平台最长等 10 分钟）。
                  </p>
                )}
              </div>
              {!isGuestMode && (
              <div className="grid gap-2">
                <Label htmlFor="account">选择账号</Label>
                <Select
                  value={formAccountId}
                  onValueChange={handleAccountChange}
                >
                  <SelectTrigger id="account">
                    <SelectValue placeholder="选择账号（可选）" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts?.map((account) => (
                      <SelectItem key={account.id} value={account.id}>
                        {account.accountName}（
                        {accountPlatformLabels(account.platforms ?? account.platform)}
                        ）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              )}

              <div className="grid gap-2">
                <Label>发布平台（可多选，按视频号→抖音顺序执行）</Label>
                <div className="flex flex-wrap gap-4 rounded-md border border-slate-700 px-3 py-2">
                  {TASK_QUEUE_PLATFORMS.map((p) => {
                    const privateBlocksSph = isGuestMode && formVisibility === 'private' && p === 'shipinhao';
                    const disabled = !availableTaskPlatforms.includes(p) || privateBlocksSph;
                    return (
                      <label
                        key={p}
                        className={`flex items-center gap-2 text-sm ${
                          disabled ? 'cursor-not-allowed text-slate-600' : 'cursor-pointer text-slate-200'
                        }`}
                      >
                        <Checkbox
                          checked={formPlatforms.includes(p)}
                          disabled={disabled}
                          onCheckedChange={(checked) => {
                            setFormPlatforms((prev) =>
                              checked
                                ? [...prev, p]
                                : prev.filter((item) => item !== p),
                            );
                          }}
                        />
                        {TASK_QUEUE_PLATFORM_LABELS[p]}
                      </label>
                    );
                  })}
                </div>
                <p className="text-xs text-slate-400">
                  一条视频可同时发到视频号和抖音：先发视频号，发完立即发抖音；两个平台都成功才算完成。
                </p>
                {selectedAccount && availableTaskPlatforms.length === 0 && (
                  <p className="text-xs text-amber-400">
                    该账号未配置抖音或视频号，无法创建发布任务。
                  </p>
                )}
              </div>

              {isGuestMode && (
                <div className="grid gap-2">
                  <Label>可见范围</Label>
                  <Select
                    value={formVisibility}
                    onValueChange={(value) => {
                      const next = value as 'public' | 'private';
                      setFormVisibility(next);
                      // 视频号暂不支持「仅自己可见」，选私密时自动去掉视频号
                      if (next === 'private') {
                        setFormPlatforms((prev) => prev.filter((item) => item !== 'shipinhao'));
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="public">公开</SelectItem>
                      <SelectItem value="private">仅自己可见（仅抖音）</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-slate-400">
                    选「仅自己可见」时只能发抖音：视频号暂不支持该选项。
                  </p>
                </div>
              )}

              {!isGuestMode && (
              <div className="grid gap-2">
                <Label>选择脚本（已创作完成）</Label>
                <Select value={formScriptId} onValueChange={handleScriptChange}>
                  <SelectTrigger>
                    <SelectValue placeholder={approvedScripts.length ? '选择一条已审核脚本，自动带出标题和描述' : '该账号暂无已创作完成的脚本'} />
                  </SelectTrigger>
                  <SelectContent>
                    {approvedScripts.map((script) => (
                      <SelectItem key={script.id} value={script.id}>
                        {script.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-slate-400">
                  选中后自动填充标题、视频描述和话题；发布成功后该脚本状态变为「已发布」。
                </p>
              </div>
              )}

              <div className="grid gap-2">
                <Label htmlFor="title">
                  标题（抖音「作品描述」） <span className="text-red-400">*</span>
                </Label>
                <Input
                  id="title"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="请输入作品标题"
                />
                <p
                  className={`text-xs ${
                    formPlatforms.includes('douyin') && formTitle.length > 30
                      ? 'text-red-400'
                      : 'text-slate-400'
                  }`}
                >
                  {formTitle.length}/30
                  {formPlatforms.includes('douyin')
                    ? '（抖音标题上限 30 字）'
                    : ''}
                  {' · '}视频号：标题与话题合并写入「视频描述」，短标题留空
                </p>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="hashtags">话题标签</Label>
                <Input
                  id="hashtags"
                  value={formHashtags}
                  onChange={(e) => setFormHashtags(e.target.value)}
                  placeholder="多个标签用英文逗号分隔，无需输入 #，如：AI出海,落地"
                />
                <p className="text-xs text-slate-400">
                  发布时会自动补上 # 前缀，例如「AI出海」→ #AI出海。
                </p>
              </div>

              <div className="grid gap-2">
                <Label>发布方式</Label>
                <RadioGroup
                  value={scheduleMode}
                  onValueChange={(v) => setScheduleMode(v as 'now' | 'scheduled')}
                  className="flex flex-row gap-6"
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="now" id="mode-now" />
                    <Label htmlFor="mode-now" className="font-normal">立即发布</Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="scheduled" id="mode-scheduled" />
                    <Label htmlFor="mode-scheduled" className="font-normal">定时发布</Label>
                  </div>
                </RadioGroup>
                {scheduleMode === 'scheduled' && (
                  <Input
                    id="scheduledTime"
                    type="datetime-local"
                    value={formScheduledTime}
                    onChange={(e) => setFormScheduledTime(e.target.value)}
                  />
                )}
                <p className="text-xs text-slate-400">
                  {scheduleMode === 'now'
                    ? '立即发布：上传后马上发出去。'
                    : '定时发布：上传后由平台在指定时间自动发出（抖音需 2 小时后、14 天内）。'}
                </p>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="videoFile">
                  发布视频 <span className="text-red-400">*</span>
                </Label>
                <input
                  id="videoFile"
                  type="file"
                  accept="video/mp4,video/quicktime,video/x-msvideo,video/x-matroska,.mp4,.mov,.m4v,.avi,.mkv,.flv,.wmv"
                  className="hidden"
                  disabled={videoUploading}
                  onChange={(event) => {
                    void handleVideoSelected(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
                <label
                  htmlFor="videoFile"
                  className={`flex items-center justify-between gap-3 rounded-md border border-dashed px-3 py-3 text-sm ${
                    videoUploading
                      ? 'cursor-wait border-slate-600 text-slate-400'
                      : 'cursor-pointer border-slate-600 text-slate-200 hover:border-blue-500 hover:text-blue-300'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {videoUploading ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4 shrink-0" />
                    )}
                    <span className="truncate">
                      {videoUploading
                        ? `上传中 ${videoProgress}%`
                        : videoFileName || '点击选择视频（支持 mp4/mov，最大 2GB）'}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {formVideoPath ? '已就绪' : '未选择'}
                  </span>
                </label>
                {videoUploading && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-700">
                    <div
                      className="h-full bg-blue-500 transition-all"
                      style={{ width: `${videoProgress}%` }}
                    />
                  </div>
                )}
                {formVideoPath && (
                  <p className="truncate text-xs text-slate-500" title={formVideoPath}>
                    已保存到本机：{formVideoPath}
                  </p>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="secondary"
                onClick={() => {
                  setDialogOpen(false);
                  resetForm();
                }}
              >
                取消
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={batchMutation.isPending || videoUploading}
              >
                {batchMutation.isPending && (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                )}
                创建并发布
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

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
