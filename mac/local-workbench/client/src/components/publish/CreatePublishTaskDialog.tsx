import { useEffect, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@client/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { Checkbox } from '@client/src/components/ui/checkbox';
import {
  RadioGroup,
  RadioGroupItem,
} from '@client/src/components/ui/radio-group';
import { useQuery } from '@tanstack/react-query';
import {
  useAccountsSimple,
  useCreatePublishTaskBatch,
} from '@client/src/hooks/usePublishTaskQueue';
import * as scriptsApi from '@client/src/api/scripts';
import { uploadVideo } from '@client/src/api/publish-task-queue';
import * as publishApi from '@client/src/api/publish';
import { showConfirm } from '@client/src/lib/local-ui';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { logger } from '@lark-apaas/client-toolkit/logger';
import {
  TASK_QUEUE_PLATFORMS,
  TASK_QUEUE_PLATFORM_LABELS,
  type TaskQueuePlatform,
} from '@shared/api.interface';
import { accountPlatformLabels, decodeAccountPlatforms } from '@shared/account-platforms';

export interface CreatePublishTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** dark = 本地执行队列（深色）；light = 发布管理（浅色） */
  theme?: 'light' | 'dark';
  /** 是否显示「暂不传视频，仅保存日历计划」次按钮（发布管理用） */
  allowPlanOnly?: boolean;
  /** 从日历某天打开时预填的定时时间（YYYY-MM-DDTHH:mm） */
  defaultScheduledTime?: string;
  /** 预选账号 */
  defaultAccountId?: string;
  /** 任务创建成功 / 日历计划保存成功后的回调 */
  onCreated?: () => void;
}

/** 从脚本正文里提取话题：优先读【标签】段，其次全文找 #话题。 */
function extractTags(content: string): string {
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
  const tags = Array.from(content.matchAll(/#([\u4e00-\u9fa5A-Za-z0-9_]{2,20})/g)).map((m) => m[1]);
  return Array.from(new Set(tags)).slice(0, 8).join(',');
}

/**
 * 新建发布任务弹窗（本地执行队列 / 发布管理共用）。
 * - 默认真实发布（drill 固定 false）
 * - allowPlanOnly=true 时可只保存日历计划（不传视频）
 */
export default function CreatePublishTaskDialog({
  open,
  onOpenChange,
  theme = 'light',
  allowPlanOnly = false,
  defaultScheduledTime = '',
  defaultAccountId = '',
  onCreated,
}: CreatePublishTaskDialogProps) {
  const isDark = theme === 'dark';
  const dialogCls = isDark
    ? 'sm:max-w-[560px] bg-slate-800 border-slate-700 text-slate-100'
    : 'sm:max-w-[560px]';
  const boxCls = isDark ? 'border-slate-700' : 'border-border';
  const textCls = isDark ? 'text-slate-200' : 'text-foreground';
  const mutedCls = isDark ? 'text-slate-400' : 'text-muted-foreground';
  const disabledCls = isDark ? 'text-slate-600' : 'text-muted-foreground opacity-50';
  const faintCls = isDark ? 'text-slate-500' : 'text-muted-foreground';
  const trackCls = isDark ? 'bg-slate-700' : 'bg-muted';

  // ========== 表单状态 ==========
  const [formAccountId, setFormAccountId] = useState<string>('');
  const [publishMode, setPublishMode] = useState<'account' | 'guest'>('account');
  const [formVisibility, setFormVisibility] = useState<'public' | 'private'>('public');
  const [formPlatforms, setFormPlatforms] = useState<TaskQueuePlatform[]>(['shipinhao', 'douyin']);
  const [formTitle, setFormTitle] = useState('');
  const [formHashtags, setFormHashtags] = useState('');
  const [formScheduledTime, setFormScheduledTime] = useState('');
  const [formVideoPath, setFormVideoPath] = useState('');
  const [formScriptId, setFormScriptId] = useState('');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'scheduled'>('now');
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoFileName, setVideoFileName] = useState('');
  const [planSaving, setPlanSaving] = useState(false);

  const { data: accounts } = useAccountsSimple();
  const selectedAccount = accounts?.find((account) => account.id === formAccountId);
  const accountPlatforms = selectedAccount
    ? decodeAccountPlatforms(selectedAccount.platforms ?? selectedAccount.platform)
    : [];
  const isGuestMode = publishMode === 'guest';
  const availableTaskPlatforms = isGuestMode
    ? TASK_QUEUE_PLATFORMS
    : selectedAccount
      ? TASK_QUEUE_PLATFORMS.filter((platform) => accountPlatforms.includes(platform))
      : TASK_QUEUE_PLATFORMS;

  const { data: approvedScriptsData } = useQuery({
    queryKey: ['publish-approved-scripts', formAccountId],
    queryFn: () =>
      scriptsApi.getList({
        pageSize: 100,
        status: 'approved',
        accountId: formAccountId || undefined,
      }),
    enabled: !!formAccountId && open,
  });
  const approvedScripts = approvedScriptsData?.items ?? [];

  const batchMutation = useCreatePublishTaskBatch();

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

  // 打开时按来源预填（日历某天 → 定时 18:00；指定账号）
  useEffect(() => {
    if (!open) return;
    if (defaultScheduledTime) {
      setScheduleMode('scheduled');
      setFormScheduledTime(defaultScheduledTime);
    }
    if (defaultAccountId) {
      setFormAccountId(defaultAccountId);
      const account = (accounts ?? []).find((a) => a.id === defaultAccountId);
      const platforms = account
        ? decodeAccountPlatforms(account.platforms ?? account.platform)
        : [];
      const usable = TASK_QUEUE_PLATFORMS.filter((p) => platforms.includes(p));
      if (usable.length > 0) setFormPlatforms(usable);
    }
    // 只在打开瞬间用来源值初始化，避免后续重渲染覆盖用户输入
  }, [open, defaultScheduledTime, defaultAccountId, accounts?.length]);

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
    const platforms = account
      ? decodeAccountPlatforms(account.platforms ?? account.platform)
      : [];
    const usable = TASK_QUEUE_PLATFORMS.filter((p) => platforms.includes(p));
    setFormPlatforms(usable);
  };

  const handleScriptChange = (id: string) => {
    setFormScriptId(id);
    const script = approvedScripts.find((item) => item.id === id);
    if (!script) return;
    setFormTitle((script.title ?? '').slice(0, 30));
    const tags = extractTags(script.content ?? '');
    setFormHashtags(tags);
    if (!tags) {
      toast.warning('该脚本没有标签，请在下方手动补充，或重新生成脚本');
    }
  };

  /** 定时发布时间校验（抖音 2 小时之后、14 天以内） */
  const validateScheduled = (time: string, platforms: TaskQueuePlatform[]): boolean => {
    if (!time) return true;
    if (platforms.includes('douyin')) {
      const target = new Date(time).getTime();
      const min = Date.now() + 2 * 60 * 60 * 1000;
      const max = Date.now() + 14 * 24 * 60 * 60 * 1000;
      if (target < min || target > max) {
        toast.error('抖音定时发布需设置在 2 小时之后、14 天以内');
        return false;
      }
    }
    return true;
  };

  const buildHashtags = () =>
    formHashtags
      .split(/[\s,，、;；#＃]+/)
      .map((t) => t.trim())
      .filter(Boolean);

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
    if (formPlatforms.includes('douyin') && formTitle.trim().length > 30) {
      toast.error('抖音标题（作品描述）最多 30 字，请精简后再提交');
      return;
    }
    if (!formVideoPath.trim()) {
      toast.error('请先上传发布视频');
      return;
    }
    if (scheduleMode === 'scheduled' && !formScheduledTime) {
      toast.error('请选择定时发布时间');
      return;
    }
    const effectiveScheduledTime = scheduleMode === 'scheduled' ? formScheduledTime : undefined;
    if (effectiveScheduledTime && !validateScheduled(effectiveScheduledTime, formPlatforms)) {
      return;
    }

    const hashtags = buildHashtags();
    const buildPayload = (force = false) => ({
      ...(isGuestMode ? { mode: 'guest' as const } : { accountId: formAccountId }),
      platforms: formPlatforms,
      title: formTitle.trim(),
      hashtags: hashtags.length > 0 ? hashtags : undefined,
      visibility: (isGuestMode ? formVisibility : 'public') as 'public' | 'private',
      scheduledTime: effectiveScheduledTime,
      videoPath: formVideoPath.trim(),
      scriptId: isGuestMode ? undefined : formScriptId || undefined,
      // 真实发布：不再默认演练
      drill: false,
      ...(force ? { force: true } : {}),
    });

    const submit = (force = false) => {
      batchMutation.mutate(buildPayload(force), {
        onSuccess: (task) => {
          toast.success(
            `任务已创建，将依次发布到 ${task.children?.length ?? formPlatforms.length} 个平台`,
          );
          onOpenChange(false);
          resetForm();
          onCreated?.();
        },
        onError: async (err) => {
          logger.error('创建任务失败', err);
          const message = extractErrorMessage(err, '创建任务失败，请重试');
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

  /** 仅保存日历计划：不传视频，写入发布管理（publish_items），不进执行队列 */
  const handleSavePlan = async () => {
    if (isGuestMode) {
      toast.error('仅保存日历计划需要选择已有账号档案');
      return;
    }
    if (!formAccountId) {
      toast.error('请选择账号档案');
      return;
    }
    if (formPlatforms.length === 0) {
      toast.error('请至少选择一个发布平台');
      return;
    }
    if (!formScriptId) {
      toast.error('仅保存日历计划需要先选择脚本（日历按脚本标题展示）');
      return;
    }
    if (scheduleMode !== 'scheduled' || !formScheduledTime) {
      toast.error('仅保存日历计划需要选择「定时发布」并填写计划时间');
      return;
    }
    if (!validateScheduled(formScheduledTime, formPlatforms)) return;

    setPlanSaving(true);
    try {
      await publishApi.create({
        scriptId: formScriptId,
        accountId: formAccountId,
        platforms: formPlatforms,
        scheduledTime: formScheduledTime,
        status: 'scheduled',
      });
      toast.success('已保存到发布日历（不会进入执行队列）');
      onOpenChange(false);
      resetForm();
      onCreated?.();
    } catch (error) {
      logger.error('保存日历计划失败', error);
      toast.error(extractErrorMessage(error, '保存日历计划失败，请重试'));
    } finally {
      setPlanSaving(false);
    }
  };

  const handleClose = (next: boolean) => {
    onOpenChange(next);
    if (!next) resetForm();
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className={dialogCls}>
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">新建发布任务</DialogTitle>
        </DialogHeader>
        <div className="grid max-h-[70vh] gap-4 overflow-y-auto py-3 pr-1">
          <div className="grid gap-2">
            <Label>发布对象</Label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPublishMode('account')}
                className={`flex-1 rounded-md border px-3 py-2 text-sm transition ${
                  !isGuestMode
                    ? 'border-[#7c5cfc] bg-[#f4f1ff] text-[#5b3df5]'
                    : `${boxCls} bg-transparent ${textCls} hover:bg-[#f7f7fa]`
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
                    : `${boxCls} bg-transparent ${textCls} hover:bg-[#f7f7fa]`
                }`}
              >
                临时扫码发布
              </button>
            </div>
            {isGuestMode && (
              <p className="text-xs text-[#b4581b]">
                不创建客户与账号档案。创建后会依次打开浏览器，请当场扫码登录（每个平台最长等 10 分钟），
                发布完成后不保留登录态。
              </p>
            )}
          </div>

          {!isGuestMode && (
            <div className="grid gap-2">
              <Label htmlFor="account">选择账号</Label>
              <Select value={formAccountId} onValueChange={handleAccountChange}>
                <SelectTrigger id="account" className="min-w-full">
                  <SelectValue placeholder="选择账号" />
                </SelectTrigger>
                <SelectContent>
                  {accounts?.map((account) => (
                    <SelectItem key={account.id} value={account.id}>
                      {account.accountName}（
                      {accountPlatformLabels(account.platforms ?? account.platform)}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid gap-2">
            <Label>发布平台</Label>
            <div className={`flex flex-wrap gap-4 rounded-md border px-3 py-2 ${boxCls}`}>
              {TASK_QUEUE_PLATFORMS.map((p) => {
                const privateBlocksSph = isGuestMode && formVisibility === 'private' && p === 'shipinhao';
                const disabled = !availableTaskPlatforms.includes(p) || privateBlocksSph;
                return (
                  <label
                    key={p}
                    className={`flex items-center gap-2 text-sm ${
                      disabled ? `cursor-not-allowed ${disabledCls}` : `cursor-pointer ${textCls}`
                    }`}
                  >
                    <Checkbox
                      checked={formPlatforms.includes(p)}
                      disabled={disabled}
                      onCheckedChange={(checked) => {
                        setFormPlatforms((prev) =>
                          checked ? [...prev, p] : prev.filter((item) => item !== p),
                        );
                      }}
                    />
                    {TASK_QUEUE_PLATFORM_LABELS[p]}
                  </label>
                );
              })}
            </div>
            {selectedAccount && availableTaskPlatforms.length === 0 && (
              <p className="text-xs text-amber-500">该账号未配置抖音或视频号，无法创建发布任务。</p>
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
                  if (next === 'private') {
                    setFormPlatforms((prev) => prev.filter((item) => item !== 'shipinhao'));
                  }
                }}
              >
                <SelectTrigger className="min-w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="public">公开</SelectItem>
                  <SelectItem value="private">仅自己可见（仅抖音）</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {!isGuestMode && (
            <div className="grid gap-2">
              <Label>选择脚本（已创作完成）</Label>
              <Select value={formScriptId} onValueChange={handleScriptChange}>
                <SelectTrigger className="min-w-full">
                  <SelectValue
                    placeholder={
                      approvedScripts.length
                        ? '选择一条已审核脚本，自动带出标题和话题'
                        : '该账号暂无已创作完成的脚本'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {approvedScripts.map((script) => (
                    <SelectItem key={script.id} value={script.id}>
                      {script.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="title">
              标题 <span className="text-red-400">*</span>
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
                  : mutedCls
              }`}
            >
              {formTitle.length}/30
              {formPlatforms.includes('douyin') ? '（抖音标题上限 30 字）' : ''}
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="hashtags">话题标签</Label>
            <Input
              id="hashtags"
              value={formHashtags}
              onChange={(e) => setFormHashtags(e.target.value)}
              placeholder="多个标签用英文逗号分隔，如：AI出海,落地"
            />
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
                <Label htmlFor="mode-now" className="font-normal">
                  立即发布
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="scheduled" id="mode-scheduled" />
                <Label htmlFor="mode-scheduled" className="font-normal">
                  定时发布
                </Label>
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
                  ? `cursor-wait ${boxCls} ${mutedCls}`
                  : `cursor-pointer ${boxCls} ${textCls} hover:border-blue-500 hover:text-blue-300`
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
              <span className={`shrink-0 text-xs ${faintCls}`}>
                {formVideoPath ? '已就绪' : '未选择'}
              </span>
            </label>
            {videoUploading && (
              <div className={`h-1.5 w-full overflow-hidden rounded-full ${trackCls}`}>
                <div
                  className="h-full bg-blue-500 transition-all"
                  style={{ width: `${videoProgress}%` }}
                />
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
              resetForm();
            }}
          >
            取消
          </Button>
          {allowPlanOnly && (
            <Button
              variant="outline"
              onClick={() => void handleSavePlan()}
              disabled={planSaving || batchMutation.isPending || videoUploading}
              title="不传视频，只在发布日历登记计划，不进执行队列"
            >
              {planSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              暂不传视频，仅保存日历计划
            </Button>
          )}
          <Button onClick={handleSubmit} disabled={batchMutation.isPending || videoUploading}>
            {batchMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            创建并发布
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
