import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '@client/src/components/ui/button';
import { Checkbox } from '@client/src/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import {
  RadioGroup,
  RadioGroupItem,
} from '@client/src/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { uploadVideo } from '@client/src/api/publish-task-queue';
import * as publishApi from '@client/src/api/publish';
import * as scriptsApi from '@client/src/api/scripts';
import {
  useAccountLoginStatusList,
  useAccountsSimple,
  useCreatePublishTaskBatch,
} from '@client/src/hooks/usePublishTaskQueue';
import { showConfirm } from '@client/src/lib/local-ui';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { logger } from '@lark-apaas/client-toolkit/logger';
import {
  TASK_QUEUE_PLATFORMS,
  TASK_QUEUE_PLATFORM_LABELS,
  LOGIN_STATUS_LABELS,
  type TaskQueuePlatform,
} from '@shared/api.interface';
import { accountPlatformLabels, decodeAccountPlatforms } from '@shared/account-platforms';

/**
 * 创建真实发布任务弹窗。
 *
 * 发布管理（日历）和本地执行队列共用这一个组件，保证两处行为完全一致：
 * - 已有账号档案 / 临时扫码发布
 * - 选账号后按账号支持的平台自动勾选，并展示各平台登录态
 * - 只列 approved 脚本，选中后带出标题与话题
 * - 抖音 30 字标题限制、定时 2 小时~14 天校验
 * - 上传视频 → 真实入队；不传视频时可选「仅保存日历计划」
 * - 演练模式默认关闭
 * - 同一视频 30 分钟内重复提交时二次确认后带 force 重试
 */

export interface CreatePublishTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 预填定时时间（YYYY-MM-DDTHH:mm），传入则默认「定时发布」 */
  defaultScheduledTime?: string;
  /** 预选账号档案 */
  defaultAccountId?: string;
  /** 从虚拟排期提醒打开时预选的平台（仅限账号可用平台） */
  defaultPlatforms?: TaskQueuePlatform[];
  /** 从虚拟排期提醒打开时预选脚本与标题 */
  defaultScriptId?: string;
  defaultTitle?: string;
  /** 关联排期槽位：日期 YYYY-MM-DD 与槽位序号（仅用户主动提交后占用需求） */
  defaultScheduleDate?: string;
  defaultScheduleSlotIndex?: number;
  /** 视觉主题：发布管理为 light，本地执行队列为 dark */
  theme?: 'light' | 'dark';
  /** 是否提供「仅保存日历计划」次按钮（只在发布管理页需要） */
  allowPlanOnly?: boolean;
  /** 创建成功（任务入队或计划保存）后回调 */
  onCreated?: (kind: 'task' | 'plan') => void;
}

/** 从脚本正文里提取话题：优先读【标签】段，其次全文找 #话题。 */
export function extractTags(content: string): string {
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

/** 把 "#a #b" / "a,b" / "a、b" 拆成独立标签 */
function parseHashtags(value: string): string[] {
  return value
    .split(/[\s,，、;；#＃]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

const CreatePublishTaskDialog = ({
  open,
  onOpenChange,
  defaultScheduledTime,
  defaultAccountId,
  defaultPlatforms,
  defaultScriptId,
  defaultTitle,
  defaultScheduleDate,
  defaultScheduleSlotIndex,
  theme = 'light',
  allowPlanOnly = true,
  onCreated,
}: CreatePublishTaskDialogProps) => {
  const isDark = theme === 'dark';
  const queryClient = useQueryClient();

  const [publishMode, setPublishMode] = useState<'account' | 'guest'>('account');
  const [formVisibility, setFormVisibility] = useState<'public' | 'private'>('public');
  const [formAccountId, setFormAccountId] = useState('');
  const [formPlatforms, setFormPlatforms] = useState<TaskQueuePlatform[]>([
    'shipinhao',
    'douyin',
  ]);
  const [formTitle, setFormTitle] = useState('');
  const [formHashtags, setFormHashtags] = useState('');
  const [formScheduledTime, setFormScheduledTime] = useState('');
  const [formVideoPath, setFormVideoPath] = useState('');
  const [formScriptId, setFormScriptId] = useState('');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'scheduled'>('now');
  const drill = false;
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoFileName, setVideoFileName] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);
  // 每次打开生成一次幂等键：重复点击/网络重试都命中同一作品分发组，不重复建任务
  const idempotencyKeyRef = useRef<string | undefined>(undefined);

  const { data: accounts } = useAccountsSimple();
  const { data: loginStatusData } = useAccountLoginStatusList();
  const batchMutation = useCreatePublishTaskBatch();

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

  /** 选中账号后，各平台当前登录态（没有记录按未知处理） */
  const loginStatusMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of loginStatusData?.items ?? []) {
      if (row.accountId === formAccountId) {
        map.set(row.platform, row.status);
      }
    }
    return map;
  }, [loginStatusData, formAccountId]);

  // 只列「已创作完成」的脚本，避免把未审核内容发出去
  const { data: approvedScriptsData } = useQuery({
    queryKey: ['publish-approved-scripts', formAccountId],
    queryFn: () =>
      scriptsApi.getList({
        pageSize: 100,
        status: 'approved',
        accountId: formAccountId || undefined,
      }),
    enabled: open && !isGuestMode && !!formAccountId,
  });
  const approvedScripts = approvedScriptsData?.items ?? [];

  // 每次打开都按入参重置，避免上次的残留状态
  useEffect(() => {
    if (!open) return;
    setPublishMode('account');
    setFormVisibility('public');
    setFormAccountId(defaultAccountId ?? '');
    setFormPlatforms(
      defaultPlatforms && defaultPlatforms.length > 0
        ? defaultPlatforms
        : ['shipinhao', 'douyin'],
    );
    setFormScriptId(defaultScriptId ?? '');
    setFormTitle((defaultTitle ?? '').slice(0, 30));
    setFormHashtags('');
    setFormVideoPath('');
    setVideoFileName('');
    setVideoProgress(0);
    setScheduleMode(defaultScheduledTime || defaultScheduleDate ? 'scheduled' : 'now');
    setFormScheduledTime(
      defaultScheduledTime ?? (defaultScheduleDate ? `${defaultScheduleDate}T18:00` : ''),
    );
    idempotencyKeyRef.current = defaultScheduleDate
      ? (typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `slot-${defaultScheduleDate}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
      : undefined;
  }, [
    open,
    defaultAccountId,
    defaultScheduledTime,
    defaultPlatforms,
    defaultScriptId,
    defaultTitle,
    defaultScheduleDate,
  ]);

  // 预选账号存在时，按账号支持平台收敛默认勾选（已显式传入平台时不覆盖）
  useEffect(() => {
    if (!open || !defaultAccountId || !accounts) return;
    if (defaultPlatforms && defaultPlatforms.length > 0) return;
    const account = accounts.find((item) => item.id === defaultAccountId);
    if (!account) return;
    const platforms = decodeAccountPlatforms(account.platforms ?? account.platform);
    const usable = TASK_QUEUE_PLATFORMS.filter((p) => platforms.includes(p));
    if (usable.length > 0) setFormPlatforms(usable);
  }, [open, defaultAccountId, defaultPlatforms, accounts]);

  const handleAccountChange = (accountId: string) => {
    setFormAccountId(accountId);
    setFormScriptId('');
    const account = accounts?.find((item) => item.id === accountId);
    const platforms = account
      ? decodeAccountPlatforms(account.platforms ?? account.platform)
      : [];
    // 选账号后默认勾选该账号支持的全部平台
    setFormPlatforms(TASK_QUEUE_PLATFORMS.filter((p) => platforms.includes(p)));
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
      toast.warning('该脚本没有标签，请在下方手动补充，或重新生成脚本');
    }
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
      setFormVideoPath('');
      toast.error(extractErrorMessage(error, '视频上传失败，请重试'));
    } finally {
      setVideoUploading(false);
    }
  };

  /** 校验公共部分，返回 true 表示可继续 */
  const validateCommon = (requireVideo: boolean): boolean => {
    if (!isGuestMode && !formAccountId) {
      toast.error('请选择账号档案，或切换为临时扫码发布');
      return false;
    }
    if (formPlatforms.length === 0) {
      toast.error('请至少选择一个发布平台');
      return false;
    }
    if (!formTitle.trim()) {
      toast.error('请输入标题');
      return false;
    }
    // 抖音「作品描述」限 30 字；视频号不使用标题（短标题留空）。
    if (formPlatforms.includes('douyin') && formTitle.trim().length > 30) {
      toast.error('抖音标题（作品描述）最多 30 字，请精简后再提交');
      return false;
    }
    if (requireVideo && !formVideoPath.trim()) {
      toast.error('请先上传发布视频，或改用「仅保存日历计划」');
      return false;
    }
    return true;
  };

  /** 真实入队：创建并发布 */
  const handleCreateAndPublish = () => {
    if (!validateCommon(true)) return;
    // 立即发布不需要定时时间；选定时就必须填。
    if (scheduleMode === 'scheduled' && !formScheduledTime) {
      toast.error('请选择定时发布时间');
      return;
    }
    const effectiveScheduledTime =
      scheduleMode === 'scheduled' ? formScheduledTime : undefined;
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

    const hashtags = parseHashtags(formHashtags);
    const buildPayload = (force = false) => ({
      ...(isGuestMode ? { mode: 'guest' as const } : { accountId: formAccountId }),
      platforms: formPlatforms,
      title: formTitle.trim(),
      hashtags: hashtags.length > 0 ? hashtags : undefined,
      visibility: (isGuestMode ? formVisibility : 'public') as 'public' | 'private',
      scheduledTime: effectiveScheduledTime,
      videoPath: formVideoPath.trim(),
      scriptId: isGuestMode ? undefined : formScriptId || undefined,
      drill,
      // 从排期提醒进入：绑定槽位与作品分发组（用户主动提交才落库占用需求）
      ...(defaultScheduleDate && !isGuestMode
        ? {
            scheduleDate: defaultScheduleDate,
            scheduleSlotIndex: defaultScheduleSlotIndex ?? 0,
            idempotencyKey: idempotencyKeyRef.current,
          }
        : {}),
      ...(force ? { force: true } : {}),
    });

    const submit = (force = false) => {
      batchMutation.mutate(buildPayload(force), {
        onSuccess: (task) => {
          toast.success(
            `任务已创建，将依次发布到 ${task.children?.length ?? formPlatforms.length} 个平台`,
          );
          void queryClient.invalidateQueries({ queryKey: ['publish'] });
          void queryClient.invalidateQueries({ queryKey: ['publish-task-queue'] });
          void queryClient.invalidateQueries({ queryKey: ['publish-items'] });
          void queryClient.invalidateQueries({ queryKey: ['publish-schedule'] });
          onOpenChange(false);
          onCreated?.('task');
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

  /** 只登记日历排期，不进执行队列 */
  const handleSavePlanOnly = async () => {
    if (isGuestMode) {
      toast.error('临时扫码发布不能只存计划，请切换到「已有账号档案」');
      return;
    }
    if (!validateCommon(false)) return;
    if (scheduleMode !== 'scheduled' || !formScheduledTime) {
      toast.error('仅保存日历计划需要选择「定时发布」并填写计划时间');
      return;
    }
    setSavingPlan(true);
    try {
      await publishApi.create({
        accountId: formAccountId,
        scriptId: formScriptId || undefined,
        platforms: formPlatforms,
        scheduledTime: formScheduledTime,
        status: 'scheduled',
      });
      toast.success('已保存到日历（不会自动发布）');
      void queryClient.invalidateQueries({ queryKey: ['publish'] });
      void queryClient.invalidateQueries({ queryKey: ['publish-items'] });
      onOpenChange(false);
      onCreated?.('plan');
    } catch (error) {
      logger.error('保存发布计划失败', error);
      toast.error(extractErrorMessage(error, '保存计划失败，请重试'));
    } finally {
      setSavingPlan(false);
    }
  };

  // ---- 主题化样式 ----
  const textMain = isDark ? 'text-slate-100' : 'text-foreground';
  const textSub = isDark ? 'text-slate-400' : 'text-muted-foreground';
  const boxBorder = isDark ? 'border-slate-700' : 'border-border';
  const contentClass = isDark
    ? 'sm:max-w-[560px] bg-slate-800 border-slate-700 text-slate-100'
    : 'sm:max-w-[560px]';
  const inputClass = isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : '';
  const fileLabelClass = videoUploading
    ? isDark
      ? 'cursor-wait border-slate-600 text-slate-400'
      : 'cursor-wait border-border text-muted-foreground'
    : isDark
      ? 'cursor-pointer border-slate-600 text-slate-200 hover:border-blue-500 hover:text-blue-300'
      : 'cursor-pointer border-border text-muted-foreground hover:border-primary';

  const modeButtonClass = (active: boolean) =>
    `flex-1 rounded-md border px-3 py-2 text-sm transition ${
      active
        ? 'border-[#7c5cfc] bg-[#f4f1ff] text-[#5b3df5]'
        : isDark
          ? 'border-slate-600 bg-slate-900 text-slate-300 hover:bg-slate-700'
          : 'border-[#e6e6ec] bg-white text-[#5f5f6d] hover:bg-[#f7f7fa]'
    }`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={contentClass}>
        <DialogHeader>
          <DialogTitle className={`text-lg font-semibold ${textMain}`}>
            新建发布任务
          </DialogTitle>
        </DialogHeader>

        <div className="grid gap-4 py-3 max-h-[70vh] overflow-y-auto pr-1">
          {defaultScheduleDate && (
            <div className="rounded-md border border-[#f1c78a] bg-[#fff8ee] px-3 py-2 text-xs text-[#8a4b0f]">
              已关联排期需求：{defaultScheduleDate} 第 {(defaultScheduleSlotIndex ?? 0) + 1} 次
              {defaultPlatforms && defaultPlatforms.length > 0
                ? `（${defaultPlatforms.map((p) => TASK_QUEUE_PLATFORM_LABELS[p]).join('、')}）`
                : ''}
              。只有点击「创建并发布」才会创建正式发布任务并占用该排期；弹窗内修改不会自动发布。
            </div>
          )}
          <div className="grid gap-2">
            <Label className={textMain}>发布对象</Label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPublishMode('account')}
                className={modeButtonClass(!isGuestMode)}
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
                className={modeButtonClass(isGuestMode)}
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
              <Label htmlFor="create-task-account" className={textMain}>
                选择账号
              </Label>
              <Select value={formAccountId} onValueChange={handleAccountChange}>
                <SelectTrigger id="create-task-account" className={inputClass}>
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
            <Label className={textMain}>
              发布平台（可多选，按视频号→抖音顺序执行）
            </Label>
            <div className={`flex flex-wrap gap-4 rounded-md border px-3 py-2 ${boxBorder}`}>
              {TASK_QUEUE_PLATFORMS.map((p) => {
                const privateBlocksSph =
                  isGuestMode && formVisibility === 'private' && p === 'shipinhao';
                const disabled =
                  !availableTaskPlatforms.includes(p) || privateBlocksSph;
                const status = loginStatusMap.get(p);
                return (
                  <label
                    key={p}
                    className={`flex items-center gap-2 text-sm ${
                      disabled
                        ? isDark
                          ? 'cursor-not-allowed text-slate-600'
                          : 'cursor-not-allowed text-muted-foreground/50'
                        : isDark
                          ? 'cursor-pointer text-slate-200'
                          : 'cursor-pointer text-foreground'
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
                    <span>{TASK_QUEUE_PLATFORM_LABELS[p]}</span>
                    {status && (
                      <span
                        className={`text-[11px] ${
                          status === 'logged_in'
                            ? 'text-emerald-500'
                            : status === 'pending_qr'
                              ? 'text-amber-500'
                              : isDark
                                ? 'text-slate-500'
                                : 'text-muted-foreground'
                        }`}
                      >
                        {status === 'logged_in' ? '已登录' : LOGIN_STATUS_LABELS[status]}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            {!isGuestMode && selectedAccount && availableTaskPlatforms.length === 0 && (
              <p className="text-xs text-amber-500">
                该账号未配置抖音或视频号，无法创建发布任务。
              </p>
            )}
            {!isGuestMode && selectedAccount && availableTaskPlatforms.length > 0 && (
              <p className={`text-xs ${textSub}`}>
                当前账号登录态：
                {availableTaskPlatforms
                  .map((p) => {
                    const status = loginStatusMap.get(p);
                    const label = status
                      ? status === 'logged_in'
                        ? '已登录'
                        : LOGIN_STATUS_LABELS[status]
                      : '未检测';
                    return `${TASK_QUEUE_PLATFORM_LABELS[p]} ${label}`;
                  })
                  .join(' · ')}
              </p>
            )}
          </div>

          {isGuestMode && (
            <div className="grid gap-2">
              <Label className={textMain}>可见范围</Label>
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
                <SelectTrigger className={inputClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="public">公开</SelectItem>
                  <SelectItem value="private">仅自己可见（仅抖音）</SelectItem>
                </SelectContent>
              </Select>
              <p className={`text-xs ${textSub}`}>
                选「仅自己可见」时只能发抖音：视频号暂不支持该选项。
              </p>
            </div>
          )}

          {!isGuestMode && (
            <div className="grid gap-2">
              <Label className={textMain}>选择脚本（已创作完成）</Label>
              <Select value={formScriptId} onValueChange={handleScriptChange}>
                <SelectTrigger className={inputClass}>
                  <SelectValue
                    placeholder={
                      approvedScripts.length
                        ? '选择一条已审核脚本，自动带出标题和描述'
                        : formAccountId
                          ? '该账号暂无已创作完成的脚本'
                          : '请先选择账号'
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
            <Label htmlFor="create-task-title" className={textMain}>
              标题 <span className="text-red-500">*</span>
            </Label>
            <Input
              id="create-task-title"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="请输入作品标题"
              className={inputClass}
            />
            <p
              className={`text-xs ${
                formPlatforms.includes('douyin') && formTitle.length > 30
                  ? 'text-red-500'
                  : textSub
              }`}
            >
              {formTitle.length}/30
              {formPlatforms.includes('douyin') ? '（抖音标题上限 30 字）' : ''}
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="create-task-hashtags" className={textMain}>
              话题标签
            </Label>
            <Input
              id="create-task-hashtags"
              value={formHashtags}
              onChange={(e) => setFormHashtags(e.target.value)}
              placeholder="多个标签用英文逗号分隔，无需输入 #，如：AI出海,落地"
              className={inputClass}
            />
          </div>

          <div className="grid gap-2">
            <Label className={textMain}>发布方式</Label>
            <RadioGroup
              value={scheduleMode}
              onValueChange={(v) => setScheduleMode(v as 'now' | 'scheduled')}
              className="flex flex-row gap-6"
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="now" id="create-task-mode-now" />
                <Label htmlFor="create-task-mode-now" className="font-normal">
                  立即发布
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="scheduled" id="create-task-mode-scheduled" />
                <Label htmlFor="create-task-mode-scheduled" className="font-normal">
                  定时发布
                </Label>
              </div>
            </RadioGroup>
            {scheduleMode === 'scheduled' && (
              <>
                <Input
                  id="create-task-scheduled-time"
                  type="datetime-local"
                  value={formScheduledTime}
                  onChange={(e) => setFormScheduledTime(e.target.value)}
                  className={inputClass}
                />
                <p className={`text-xs ${textSub}`}>
                  定时发布：上传后由平台在指定时间自动发出（抖音需 2 小时后、14 天内）。
                </p>
              </>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="create-task-video" className={textMain}>
              发布视频 <span className="text-red-500">*</span>
            </Label>
            <input
              id="create-task-video"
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
              htmlFor="create-task-video"
              className={`flex items-center justify-between gap-3 rounded-md border border-dashed px-3 py-3 text-sm ${fileLabelClass}`}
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
              <span className={`shrink-0 text-xs ${textSub}`}>
                {formVideoPath ? '已就绪' : '未选择'}
              </span>
            </label>
            {videoUploading && (
              <div
                className={`h-1.5 w-full overflow-hidden rounded-full ${
                  isDark ? 'bg-slate-700' : 'bg-muted'
                }`}
              >
                <div
                  className="h-full bg-blue-500 transition-all"
                  style={{ width: `${videoProgress}%` }}
                />
              </div>
            )}
            {formVideoPath && (
              <p className={`truncate text-xs ${textSub}`} title={formVideoPath}>
                已保存到本机：{formVideoPath}
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={batchMutation.isPending || savingPlan}
          >
            取消
          </Button>
          {!isGuestMode && allowPlanOnly && (
            <Button
              variant="outline"
              onClick={() => void handleSavePlanOnly()}
              disabled={batchMutation.isPending || savingPlan || videoUploading}
              title="还没准备好视频时，先只在日历上占一个排期"
            >
              {savingPlan && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              暂不传视频，仅保存日历计划
            </Button>
          )}
          <Button
            onClick={handleCreateAndPublish}
            disabled={batchMutation.isPending || videoUploading || savingPlan}
          >
            {batchMutation.isPending && (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            )}
            创建并发布
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CreatePublishTaskDialog;
