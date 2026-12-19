import React, { useMemo, useState } from 'react';
import blackFridayImg from '@client/src/assets/publish-banners/black-friday.jpg';
import springFestivalImg from '@client/src/assets/publish-banners/spring-festival.jpg';
import christmasImg from '@client/src/assets/publish-banners/christmas.jpg';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  List,
  ChevronLeft,
  ChevronRight,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  Send,
  Play,
  ThumbsUp,
  X,
} from 'lucide-react';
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
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
  DialogClose,
} from '@client/src/components/ui/dialog';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerClose,
} from '@client/src/components/ui/drawer';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Input } from '@client/src/components/ui/input';
import { Checkbox } from '@client/src/components/ui/checkbox';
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
  Tabs,
  TabsList,
  TabsTrigger,
} from '@client/src/components/ui/tabs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@client/src/components/ui/alert-dialog';
import * as publish from '@client/src/api/publish';
import * as scriptsApi from '@client/src/api/scripts';
import * as accounts from '@client/src/api/accounts';
import { Link } from 'react-router-dom';
import { usePublishTaskList } from '@client/src/hooks/usePublishTaskQueue';
import CreatePublishTaskDialog from '@client/src/components/publish/CreatePublishTaskDialog';
import {
  PLATFORMS,
  PLATFORM_LABELS,
  TASK_QUEUE_STATUS_LABELS,
  type Platform,
  type PublishItem,
  type PublishTaskQueueItem,
  type TaskQueuePlatform,
  type TaskQueueStatus,
} from '@shared/api.interface';
import { logger } from '@lark-apaas/client-toolkit/logger';
import { showConfirm } from '@client/src/lib/local-ui';
import { toast } from 'sonner';
import { Image } from '@client/src/components/ui/image';

// ========== 节日库 ==========
const FESTIVAL_MAP: Record<string, { emoji: string; name: string }> = {
  '1-1': { emoji: '🎉', name: '元旦' },
  '2-17': { emoji: '🧧', name: '春节' },
  '2-14': { emoji: '💝', name: '情人节' },
  '3-8': { emoji: '🌸', name: '妇女节' },
  '3-12': { emoji: '🌳', name: '植树节' },
  '4-4': { emoji: '🌿', name: '清明' },
  '5-1': { emoji: '💪', name: '劳动节' },
  '5-4': { emoji: '🎓', name: '青年节' },
  '5-11': { emoji: '👩', name: '母亲节' },
  '6-19': { emoji: '👨', name: '父亲节' },
  '6-10': { emoji: '🐲', name: '端午' },
  '7-1': { emoji: '🎖️', name: '建党节' },
  '7-15': { emoji: '🛒', name: 'PrimeDay' },
  '8-1': { emoji: '🎖️', name: '建军节' },
  '8-19': { emoji: '💕', name: '七夕' },
  '9-10': { emoji: '📚', name: '教师节' },
  '9-25': { emoji: '🥮', name: '中秋' },
  '10-1': { emoji: '🇨🇳', name: '国庆' },
  '10-11': { emoji: '👴', name: '重阳' },
  '10-31': { emoji: '🎃', name: '万圣节' },
  '11-7': { emoji: '❄️', name: '立冬' },
  '11-27': { emoji: '🛍️', name: '黑五' },
  '12-2': { emoji: '💻', name: '网一' },
  '12-25': { emoji: '🎄', name: '圣诞' },
  '12-22': { emoji: '🥟', name: '冬至' },
};

function getFestival(month: number, day: number) {
  return FESTIVAL_MAP[`${month + 1}-${day}`];
}

// ========== 色块颜色 ==========
const STATUS_BAR_COLORS: Record<string, string> = {
  draft: '#6b7280',
  pending_approval: '#f59e0b',
  approved: '#3b82f6',
  scheduled: '#f59e0b',
  published: '#10b981',
  failed: '#ef4444',
};

const PLATFORM_BAR_COLORS: Record<string, string> = {
  douyin: '#000000',
  shipinhao: '#10b981',
  xiaohongshu: '#ef4444',
  bilibili: '#ec4899',
};

const PLATFORM_EMOJIS: Record<string, string> = {
  douyin: '🎵',
  shipinhao: '▶',
  xiaohongshu: '📕',
  bilibili: '📺',
};

const FESTIVAL_TINTS: Record<string, string> = {
  '2-17': 'rgba(220, 38, 38, 0.08)',
  '11-27': 'rgba(99, 102, 241, 0.10)',
  '12-2': 'rgba(99, 102, 241, 0.10)',
  '12-25': 'rgba(22, 163, 74, 0.10)',
};
const DEFAULT_FESTIVAL_TINT = 'rgba(245, 158, 11, 0.06)';

function getFestivalTint(monthPlusOne: number, day: number): string | null {
  const key = `${monthPlusOne}-${day}`;
  if (FESTIVAL_TINTS[key]) return FESTIVAL_TINTS[key];
  if (FESTIVAL_MAP[key]) return DEFAULT_FESTIVAL_TINT;
  return null;
}

function getScheduledTimeLabel(time?: string): string {
  if (!time) return '';
  const d = new Date(time);
  if (Number.isNaN(d.getTime())) return '';
  // 按本机时区展示（原先直接截 ISO 的 UTC 时间，东八区会少 8 小时）
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

// 取任务主色：按状态（待发/已发/草稿）
function getTaskBarColor(status: string): string {
  if (status === 'published') return STATUS_BAR_COLORS.published;
  if (status === 'draft' || status === 'failed') return STATUS_BAR_COLORS.draft;
  return STATUS_BAR_COLORS.scheduled;
}

interface BarItem {
  color: string;
  platformCount: number;
}

// 队列任务在日历上也要能看出来：颜色按执行状态区分
const QUEUE_ACTIVE_STATUSES: TaskQueueStatus[] = [
  'pending',
  'running',
  'pending_qr',
  'scheduled',
];

const QUEUE_BAR_COLORS: Record<string, string> = {
  pending: '#6b7280',
  running: '#3b82f6',
  pending_qr: '#f59e0b',
  scheduled: '#6366f1',
};

// 同状态下整条同色，多平台时中间用白竖线分隔（最多2段）
function getBarSegments(item: PublishItem): BarItem {
  const color = getTaskBarColor(item.status);
  const platformCount = Math.min(item.platforms.length, 2);
  return { color, platformCount: platformCount || 1 };
}

// ========== 月份横幅类型 ==========
interface MonthBannerConfig {
  image: string;
  title: string;
  subtitle: string;
  titleColor: string;
}

const MONTH_BANNERS: Record<string, MonthBannerConfig> = {
  '2026-1': { image: springFestivalImg, title: '新春大吉', subtitle: '新年新航程', titleColor: '#fbbf24' },
  '2026-2': { image: springFestivalImg, title: '新春大吉', subtitle: '新年新航程', titleColor: '#fbbf24' },
  '2026-10': { image: blackFridayImg, title: '黑五购物季', subtitle: '跨境物流保驾护航', titleColor: '#ffffff' },
  '2026-11': { image: blackFridayImg, title: '黑五购物季', subtitle: '跨境物流保驾护航', titleColor: '#ffffff' },
  '2026-12': { image: christmasImg, title: '圣诞快乐', subtitle: '跨境旺季时效不打烊', titleColor: '#ffffff' },
};

const MonthBanner: React.FC<{ config: MonthBannerConfig }> = ({ config }) => {
  return (
    <div
      className="relative mb-3 flex items-center gap-3 overflow-hidden rounded-[14px] border border-[#f0f0f4] bg-[#fbfbff] px-5"
      style={{ height: '76px' }}
    >
      <Image
        src={config.image}
        alt={config.title}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.08]"
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, #ffffff 10%, rgba(255,255,255,0.94) 52%, rgba(255,255,255,0.72) 100%)',
        }}
      />
      <span className="relative text-[17px] font-semibold tracking-wide text-[#17171c]">
        {config.title}
      </span>
      <span className="relative text-[12.5px] text-[#6f6f7d]">
        {config.subtitle}
      </span>
    </div>
  );
};

// ========== 日历格子CSS样式 ==========
const CalendarCellStyles = () => (
  <style>{`
  .publish-cal-cell {
    background: #ffffff;
    border: 1px solid #efeff4;
    border-radius: 14px;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
    transition: box-shadow 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
  }
  .publish-cal-cell:hover {
    transform: translateY(-2px);
    border-color: #e2dcff;
    box-shadow: 0 2px 4px rgba(16, 24, 40, 0.04), 0 12px 26px -18px rgba(91, 61, 245, 0.45);
  }
  .publish-cal-cell.opacity-40 {
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }
  .publish-cal-cell.opacity-40:hover {
    transform: none;
    box-shadow: none;
    border-color: transparent;
  }
`}</style>
);

// ========== 右侧滑卡 ==========
const DaySlideCard: React.FC<{
  date: Date | null;
  items: PublishItem[];
  /** 本地执行队列里当天尚未回写日历的任务 */
  queueItems: PublishTaskQueueItem[];
  onClose: () => void;
  onAdd: () => void;
  onView: (item: PublishItem) => void;
}> = ({ date, items, queueItems, onClose, onAdd, onView }) => {
  if (!date) return null;
  const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const festival = getFestival(date.getMonth(), date.getDate());
  const totalCount = items.length + queueItems.length;

  return (
    <Drawer open={!!date} onOpenChange={(v) => !v && onClose()} direction="right">
      <DrawerContent className="h-full max-h-none rounded-none border-l border-border/50" style={{ background: '#ffffff' }}>
        <DrawerHeader className="pb-4 border-b border-border/40">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-baseline gap-3">
                <span className="text-4xl font-bold text-foreground">{date.getDate()}</span>
                <span className="text-muted-foreground">{weekDays[date.getDay()]}</span>
              </div>
              {festival && (
                <div className="text-sm text-muted-foreground mt-1">
                  {festival.emoji} {festival.name}
                </div>
              )}
            </div>
            <DrawerClose asChild>
              <Button variant="ghost" size="icon" aria-label="关闭">
                <X size={18} />
              </Button>
            </DrawerClose>
          </div>
          <DrawerTitle className="sr-only">
            {date.getMonth() + 1}月{date.getDate()}日 发布安排
          </DrawerTitle>
        </DrawerHeader>
        <div className="flex-1 overflow-y-auto p-4">
          {totalCount === 0 ? (
            <div className="flex flex-col items-center justify-center py-16">
              <Calendar size={48} className="text-muted-foreground/40 mb-3" />
              <p className="text-muted-foreground text-sm mb-6">这天还没有排期</p>
              <Button onClick={onAdd}>
                <Plus size={16} />
                新增发布到这天
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <Button variant="outline" className="w-full" onClick={onAdd}>
                <Plus size={16} />
                新增发布到这天
              </Button>
              {queueItems.map((task) => (
                <div
                  key={`queue-${task.id}`}
                  className="p-3 rounded-lg bg-card/60 border border-dashed border-border/60 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: QUEUE_BAR_COLORS[task.status] ?? '#6b7280' }}
                      />
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                        {TASK_QUEUE_STATUS_LABELS[task.status]}
                      </span>
                      <span className="text-[11px] text-muted-foreground">执行队列</span>
                    </div>
                    <div className="flex gap-1">
                      {task.platforms.map((p) => (
                        <span
                          key={p}
                          className="text-[10px] px-1.5 py-0.5 rounded text-white font-medium"
                          style={{ backgroundColor: PLATFORM_BAR_COLORS[p] ?? '#6b7280' }}
                        >
                          {PLATFORM_LABELS[p]}
                        </span>
                      ))}
                    </div>
                  </div>
                  <p className="text-sm text-foreground font-medium line-clamp-2">
                    {task.title || '未命名作品'}
                  </p>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      {task.scheduledTime
                        ? `定时 ${new Date(task.scheduledTime).toLocaleTimeString('zh-CN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`
                        : '立即执行'}
                    </span>
                    <Link
                      to="/publish/task-queue"
                      className="text-xs text-[#5b3df5] hover:underline"
                    >
                      去队列查看
                    </Link>
                  </div>
                </div>
              ))}
              {items.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-lg bg-card/60 border border-border/50 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{ backgroundColor: getTaskBarColor(item.status) }}
                    />
                    <div className="flex gap-1">
                      {item.platforms.map((p) => (
                        <span
                          key={p}
                          className="text-[10px] px-1.5 py-0.5 rounded text-white font-medium"
                          style={{ backgroundColor: PLATFORM_BAR_COLORS[p] ?? '#6b7280' }}
                        >
                          {PLATFORM_LABELS[p]}
                        </span>
                      ))}
                    </div>
                  </div>
                  <p className="text-sm text-foreground font-medium line-clamp-2">
                    {item.scriptTitle || '未命名发布'}
                  </p>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      {item.scheduledTime
                        ? new Date(item.scheduledTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
                        : item.publishedTime
                          ? `已发布于 ${new Date(item.publishedTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
                          : '未设置时间'}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => onView(item)}>
                      查看
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
};

// ========== 状态配置 ==========
const PUBLISH_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'scheduled',
  'published',
  'failed',
] as const;
type PublishStatus = (typeof PUBLISH_STATUSES)[number];

const PUBLISH_STATUS_LABELS: Record<PublishStatus, string> = {
  draft: '草稿',
  pending_approval: '待确认发布',
  approved: '已确认',
  scheduled: '已排期',
  published: '已发布',
  failed: '发布失败',
};

const PUBLISH_STATUS_COLORS: Record<PublishStatus, string> = {
  draft: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  pending_approval: 'bg-[#fff4e5] text-[#b4581b] border-[#ffe6c7]',
  approved: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
  scheduled: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  published: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  failed: 'bg-red-500/20 text-red-300 border-red-500/30',
};

// 日历边框色
const PUBLISH_STATUS_BORDER: Record<PublishStatus, string> = {
  draft: 'border-l-4 border-l-slate-500',
  pending_approval: 'border-l-4 border-l-amber-500',
  approved: 'border-l-4 border-l-cyan-500',
  scheduled: 'border-l-4 border-l-blue-500',
  published: 'border-l-4 border-l-emerald-500',
  failed: 'border-l-4 border-l-red-500',
};

// ========== 平台颜色 ==========
const PLATFORM_COLORS: Record<Platform, string> = {
  douyin: 'bg-sky-900/60 text-sky-200 border-sky-700/50',
  shipinhao: 'bg-emerald-900/60 text-emerald-200 border-emerald-700/50',
  xiaohongshu: 'bg-rose-900/60 text-rose-200 border-rose-700/50',
  bilibili: 'bg-pink-900/60 text-pink-200 border-pink-700/50',
};

const StatusBadge: React.FC<{ status: PublishStatus }> = ({ status }) => (
  <Badge variant="outline" className={PUBLISH_STATUS_COLORS[status]}>
    {PUBLISH_STATUS_LABELS[status]}
  </Badge>
);

const PlatformBadge: React.FC<{ platform: Platform }> = ({ platform }) => (
  <Badge variant="outline" className={PLATFORM_COLORS[platform]}>
    {PLATFORM_LABELS[platform]}
  </Badge>
);

// ========== 日期工具 ==========
function getMonthDays(year: number, month: number): Date[] {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const days: Date[] = [];
  const startPadding = firstDay.getDay();
  for (let i = startPadding - 1; i >= 0; i--) {
    days.push(new Date(year, month, -i));
  }
  for (let i = 1; i <= lastDay.getDate(); i++) {
    days.push(new Date(year, month, i));
  }
  const remaining = 42 - days.length;
  for (let i = 1; i <= remaining; i++) {
    days.push(new Date(year, month + 1, i));
  }
  return days;
}

function isSameDay(d1: Date, d2: Date): boolean {
  return (
    d1.getFullYear() === d2.getFullYear() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getDate() === d2.getDate()
  );
}

function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ========== 发布表单弹窗 ==========
interface PublishFormProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing?: PublishItem | null;
  /** 只负责登记/编辑日历计划，真实发布走 CreatePublishTaskDialog */
  onSubmit: (data: publish.PublishCreateRequest, extra: { title?: string }) => void;
  submitting?: boolean;
}

const PublishForm: React.FC<PublishFormProps> = ({
  open,
  onOpenChange,
  editing,
  onSubmit,
  submitting,
}) => {
  const { data: scriptsData } = useQuery({
    queryKey: ['scripts', { pageSize: 100 }],
    queryFn: () => scriptsApi.getList({ pageSize: 100 }),
    enabled: open,
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounts', { pageSize: 100 }],
    queryFn: () => accounts.getList({ pageSize: 100 }),
    enabled: open,
  });

  const [form, setForm] = useState<publish.PublishCreateRequest>({
    scriptId: '',
    accountId: '',
    platforms: [],
    scheduledTime: '',
    status: 'draft',
  });

  React.useEffect(() => {
    if (editing) {
      setForm({
        scriptId: editing.scriptId,
        accountId: editing.accountId,
        platforms: editing.platforms,
        scheduledTime: editing.scheduledTime
          ? editing.scheduledTime.slice(0, 16)
          : '',
        status: editing.status,
      });
    } else {
      setForm({
        scriptId: '',
        accountId: '',
        platforms: [],
        scheduledTime: '',
        status: 'draft',
      });
    }
  }, [editing, open]);

  const togglePlatform = (p: Platform) => {
    setForm((prev) => ({
      ...prev,
      platforms: prev.platforms.includes(p)
        ? prev.platforms.filter((x) => x !== p)
        : [...prev.platforms, p],
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.scriptId) return;
    if (!form.accountId) return;
    onSubmit(form, {
      title: scriptsData?.items?.find((s) => s.id === form.scriptId)?.title,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {editing ? '编辑发布任务' : '新增发布任务'}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>关联账号</Label>
            <Select
              value={form.accountId}
              onValueChange={(v) => setForm({ ...form, accountId: v })}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="选择账号" />
              </SelectTrigger>
              <SelectContent>
                {accountsData?.items.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.accountName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>关联脚本</Label>
            <Select
              value={form.scriptId}
              onValueChange={(v) => setForm({ ...form, scriptId: v })}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="选择脚本" />
              </SelectTrigger>
              <SelectContent>
                {scriptsData?.items.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>平台</Label>
            <div className="flex flex-wrap gap-3">
              {PLATFORMS.map((p) => (
                <label
                  key={p}
                  className="flex items-center gap-2 cursor-pointer"
                >
                  <Checkbox
                    checked={form.platforms.includes(p)}
                    onCheckedChange={() => togglePlatform(p)}
                  />
                  <span className="text-sm text-foreground">
                    {PLATFORM_LABELS[p]}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>计划发布时间</Label>
            <Input
              type="datetime-local"
              value={form.scheduledTime}
              onChange={(e) =>
                setForm({ ...form, scheduledTime: e.target.value })
              }
            />
          </div>

          <div className="space-y-2">
            <Label>状态</Label>
            <Select
              value={form.status}
              onValueChange={(v) => setForm({ ...form, status: v })}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="选择状态" />
              </SelectTrigger>
              <SelectContent>
                {PUBLISH_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {PUBLISH_STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                取消
              </Button>
            </DialogClose>
            <Button type="submit" disabled={submitting}>
              {submitting ? '保存中...' : '保存'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ========== 确认发布弹窗 ==========
const ApproveDialog: React.FC<{
  item: PublishItem | null;
  onClose: () => void;
  onConfirm: (id: string) => void;
  loading?: boolean;
}> = ({ item, onClose, onConfirm, loading }) => {
  if (!item) return null;
  return (
    <AlertDialog open={!!item} onOpenChange={(v) => !v && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认发布</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3">
              <p>确认以下内容可以发布吗？确认后将进入已排期状态。</p>
              <Card>
                <CardContent className="p-4 space-y-2">
                  <div className="font-medium text-foreground">
                    {item.scriptTitle || '未命名发布'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {item.platforms.map((p) => (
                      <PlatformBadge key={p} platform={p} />
                    ))}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    计划发布时间：
                    {item.scheduledTime
                      ? new Date(item.scheduledTime).toLocaleString('zh-CN')
                      : '未设置'}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    账号：{item.accountName}
                  </div>
                </CardContent>
              </Card>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => onConfirm(item.id)}
            disabled={loading}
          >
            {loading ? '确认中...' : '确认发布'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

// ========== 主页面 ==========
const PublishPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [currentMonth, setCurrentMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [accountFilter, setAccountFilter] = useState<string>('');
  const [platformFilter, setPlatformFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PublishItem | null>(null);
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [approveItem, setApproveItem] = useState<PublishItem | null>(null);
  // 新增发布：走真实发布任务弹窗（与本地执行队列同一个组件）
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaults, setCreateDefaults] = useState<{
    scheduledTime?: string;
    accountId?: string;
  }>({});

  // 查询
  const { data, isLoading } = useQuery({
    queryKey: ['publish', { accountFilter, platformFilter, statusFilter }],
    queryFn: () =>
      publish.getList({
        pageSize: 100,
        accountId: accountFilter || undefined,
        platform: platformFilter || undefined,
        status: statusFilter || undefined,
      }),
  });

  const items = data?.items ?? [];

  // 本地执行队列：还没回写日历的任务也要在日历上能看到
  const { data: queueData } = usePublishTaskList({ page: 1, pageSize: 100 });

  const sourceTaskIds = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      if (item.sourceTaskId) set.add(item.sourceTaskId);
    });
    return set;
  }, [items]);

  // 「草稿 / 已发布」与队列活跃态互斥，选中时队列任务不再混进日历
  const queueHiddenByStatus = statusFilter === 'draft' || statusFilter === 'published';

  const queueTasks = useMemo(() => {
    if (queueHiddenByStatus) return [];
    return (queueData?.items ?? []).filter((task) => {
      // 子任务跟着主任务走，主任务已回写日历的也不再重复显示
      if (task.parentId) return false;
      if (!QUEUE_ACTIVE_STATUSES.includes(task.status)) return false;
      if (sourceTaskIds.has(task.id)) return false;
      // 与顶部账号/平台筛选保持一致，否则筛选后日历里会混入其它账号的队列任务
      if (accountFilter && task.accountId !== accountFilter) return false;
      if (platformFilter && !task.platforms.includes(platformFilter as TaskQueuePlatform)) {
        return false;
      }
      return true;
    });
  }, [queueData, sourceTaskIds, queueHiddenByStatus, accountFilter, platformFilter]);

  const queueByDay = useMemo(() => {
    const map = new Map<string, PublishTaskQueueItem[]>();
    queueTasks.forEach((task) => {
      const when = task.scheduledTime || task.createdAt;
      if (!when) return;
      const key = formatDateKey(new Date(when));
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(task);
    });
    return map;
  }, [queueTasks]);

  // 账号筛选项：以账号表为准，再补齐日历里出现但账号表没覆盖的（例如已删档案的历史排期）。
  // 只用发布项推导会导致「筛了某账号后下拉里只剩这个账号」，切不回去。
  const { data: accountsData } = useQuery({
    queryKey: ['accounts', { pageSize: 100 }],
    queryFn: () => accounts.getList({ pageSize: 100 }),
  });

  const accountOptions = useMemo(() => {
    const map = new Map<string, string>();
    (accountsData?.items ?? []).forEach((account) => {
      map.set(account.id, account.accountName);
    });
    items.forEach((item) => {
      if (!map.has(item.accountId)) map.set(item.accountId, item.accountName);
    });
    return Array.from(map.entries());
  }, [items, accountsData]);

  // Mutations
  const createMutation = useMutation({
    mutationFn: (d: publish.PublishCreateRequest) => publish.create(d),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['publish'] });
      setFormOpen(false);
      setEditingItem(null);
      toast.success('发布计划已保存');
    },
    onError: (error) => {
      logger.error('创建发布失败', error);
      toast.error('保存失败，请稍后重试');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: publish.PublishUpdateRequest }) =>
      publish.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['publish'] });
      setFormOpen(false);
      setEditingItem(null);
      toast.success('发布计划已更新');
    },
    onError: (error) => {
      logger.error('更新发布失败', error);
      toast.error('更新失败，请稍后重试');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => publish.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['publish'] });
    },
    onError: (error) => logger.error('删除发布失败', error),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => publish.approve(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['publish'] });
      setApproveItem(null);
    },
    onError: (error) => logger.error('确认发布失败', error),
  });

  // 按日期分组
  const itemsByDay = useMemo(() => {
    const map = new Map<string, PublishItem[]>();
    items.forEach((item) => {
      // 立即发布 / 执行队列回写的记录没有 scheduledTime，用实际发布时间兜底（再兜底创建时间），
      // 否则「已发布」记录在日历上会消失
      const when = item.scheduledTime || item.publishedTime || item.createdAt;
      const dateStr = when ? formatDateKey(new Date(when)) : '';
      if (!dateStr) return;
      if (!map.has(dateStr)) map.set(dateStr, []);
      map.get(dateStr)!.push(item);
    });
    return map;
  }, [items]);

  const monthDays = getMonthDays(currentMonth.year, currentMonth.month);
  const today = new Date();

  const prevMonth = () => {
    setCurrentMonth((prev) => {
      const m = prev.month - 1;
      return m < 0
        ? { year: prev.year - 1, month: 11 }
        : { year: prev.year, month: m };
    });
  };

  const nextMonth = () => {
    setCurrentMonth((prev) => {
      const m = prev.month + 1;
      return m > 11
        ? { year: prev.year + 1, month: 0 }
        : { year: prev.year, month: m };
    });
  };

  const handleFormSubmit = (
    formData: publish.PublishCreateRequest,
    extra: { title?: string },
  ) => {
    if (editingItem) {
      updateMutation.mutate({ id: editingItem.id, data: formData });
      return;
    }
    // 真实发布走 CreatePublishTaskDialog，这里只登记/编辑日历计划
    createMutation.mutate(formData);
  };

  const handleEdit = (item: PublishItem) => {
    setEditingItem(item);
    setSelectedDay(null);
    setFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (await showConfirm('确定删除该发布任务？')) {
      deleteMutation.mutate(id);
    }
  };

  const dayItems = selectedDay
    ? itemsByDay.get(formatDateKey(selectedDay)) ?? []
    : [];

  const dayQueueItems = selectedDay
    ? queueByDay.get(formatDateKey(selectedDay)) ?? []
    : [];

  const bannerKey = `${currentMonth.year}-${currentMonth.month + 1}`;
  const monthBanner = MONTH_BANNERS[bannerKey];

  const handleOpenAddForm = (presetDate?: Date, accountId?: string) => {
    setEditingItem(null);
    if (presetDate) {
      const y = presetDate.getFullYear();
      const m = String(presetDate.getMonth() + 1).padStart(2, '0');
      const d = String(presetDate.getDate()).padStart(2, '0');
      setCreateDefaults({ scheduledTime: `${y}-${m}-${d}T18:00`, accountId });
    } else {
      setCreateDefaults({ accountId });
    }
    setSelectedDay(null);
    setCreateOpen(true);
  };

  return (
    <div className="p-6 space-y-6">
      <CalendarCellStyles />
      {/* 页面标题 */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-[28px] font-bold text-foreground">发布管理</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            多平台发布计划管理。标记发布仅更新状态，不自动发布或生成效果指标；未采集不等于零，历史指标请核实来源。
          </p>
        </div>
        <Button onClick={() => handleOpenAddForm()}>
          <Plus size={16} />
          新增发布
        </Button>
      </div>

      {/* 筛选栏 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center gap-4">
          <Tabs value={view} onValueChange={(v) => setView(v as 'calendar' | 'list')} className="w-auto">
            <TabsList>
              <TabsTrigger value="calendar" className="gap-1.5">
                <Calendar size={14} />
                日历视图
              </TabsTrigger>
              <TabsTrigger value="list" className="gap-1.5">
                <List size={14} />
                列表视图
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex-1" />

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Label className="text-sm text-muted-foreground whitespace-nowrap">
                账号
              </Label>
              <Select value={accountFilter} onValueChange={setAccountFilter}>
                <SelectTrigger size="sm" className="w-[140px]">
                  <SelectValue placeholder="全部" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部</SelectItem>
                  {accountOptions.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Label className="text-sm text-muted-foreground whitespace-nowrap">
                平台
              </Label>
              <Select value={platformFilter} onValueChange={setPlatformFilter}>
                <SelectTrigger size="sm" className="w-[120px]">
                  <SelectValue placeholder="全部" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部</SelectItem>
                  {PLATFORMS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {PLATFORM_LABELS[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Label className="text-sm text-muted-foreground whitespace-nowrap">
                状态
              </Label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger size="sm" className="w-[140px]">
                  <SelectValue placeholder="全部" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部</SelectItem>
                  {PUBLISH_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {PUBLISH_STATUS_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 主体 */}
      {isLoading ? (
        <div className="text-center py-16 text-muted-foreground">加载中...</div>
      ) : view === 'calendar' ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-lg">
              {currentMonth.year}年 {currentMonth.month + 1}月
            </CardTitle>
            <div className="flex gap-2">
              <Button variant="outline" size="icon" onClick={prevMonth}>
                <ChevronLeft size={16} />
              </Button>
              <Button variant="outline" size="icon" onClick={nextMonth}>
                <ChevronRight size={16} />
              </Button>
            </div>
          </CardHeader>
          <CardContent style={{ padding: '24px' }}>
            {monthBanner && <MonthBanner config={monthBanner} />}
            <div className="grid grid-cols-7 text-center text-xs text-muted-foreground mb-2" style={{ gap: '14px' }}>
              {['日', '一', '二', '三', '四', '五', '六'].map((d) => (
                <div key={d} className="py-2 font-medium">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7" style={{ gap: '14px' }}>
              {monthDays.map((d, idx) => {
                const isCurrentMonth =
                  d.getMonth() === currentMonth.month;
                const isToday = isSameDay(d, today);
                const key = formatDateKey(d);
                const dayList = itemsByDay.get(key) ?? [];
                const dayQueue = queueByDay.get(key) ?? [];
                const festival = getFestival(d.getMonth(), d.getDate());

                const barItems: BarItem[] = [];
                let totalSegs = 0;
                const pushBar = (color: string, count: number) => {
                  if (totalSegs >= 2) return;
                  const usable = Math.min(count, 2 - totalSegs);
                  barItems.push({ color, platformCount: usable });
                  totalSegs += usable;
                };
                for (const item of dayList) {
                  const segs = getBarSegments(item);
                  pushBar(segs.color, segs.platformCount);
                }
                for (const task of dayQueue) {
                  pushBar(
                    QUEUE_BAR_COLORS[task.status] ?? '#6b7280',
                    Math.min(task.platforms.length, 2) || 1,
                  );
                }
                const totalCount = dayList.length + dayQueue.length;
                const festivalTint = festival ? getFestivalTint(d.getMonth() + 1, d.getDate()) : null;
                const firstItem = dayList[0];
                const firstTask = !firstItem ? dayQueue[0] : undefined;
                const cellTitle = firstItem
                  ? firstItem.scriptTitle || firstTask?.title || '未命名发布'
                  : firstTask?.title || '';
                const cellTime = firstItem
                  ? firstItem.scheduledTime ?? firstItem.publishedTime ?? firstItem.createdAt
                  : firstTask?.scheduledTime ?? firstTask?.createdAt;

                const cellStyle: React.CSSProperties = isCurrentMonth ? {} : { opacity: 0.45 };

                const extraCount = totalCount > 1 ? totalCount - 1 : 0;

                return (
                  <div
                    key={idx}
                    onClick={() => setSelectedDay(d)}
                    className={`relative h-[124px] p-2.5 cursor-pointer publish-cal-cell overflow-hidden ${isCurrentMonth ? '' : 'opacity-40'}`}
                    style={cellStyle}
                  >
                    {festivalTint && (
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          background: `radial-gradient(ellipse at top, ${festivalTint} 0%, transparent 70%)`,
                        }}
                      />
                    )}
                    <div className="flex items-start justify-between">
                      <div
                        className={`flex items-center justify-center rounded-full ${isToday ? 'border border-[#7c5cfc] bg-[#f4f1ff] font-semibold text-[#5b3df5]' : 'border border-transparent'}`}
                        style={{ width: '22px', height: '22px' }}
                      >
                        <span
                          className={`text-[13px] font-medium ${isToday ? 'text-[#5b3df5]' : 'text-[#3f3f4a]'}`}
                          style={{ lineHeight: 1 }}
                        >
                          {d.getDate()}
                        </span>
                      </div>
                      {extraCount > 0 && (
                        <span className="text-[10px] text-muted-foreground font-medium">+{extraCount}</span>
                      )}
                    </div>
                    {festival && (
                      <div className="text-[10px] text-slate-500 mt-2.5 truncate relative">
                        {festival.emoji} {festival.name}
                      </div>
                    )}
                    {(firstItem || firstTask) && (
                      <div className="mt-1.5 relative">
                        <div
                          className="text-[12px] text-slate-400 truncate"
                          title={cellTitle}
                        >
                          {(() => {
                            const label = cellTitle;
                            return label.length > 8 ? label.slice(0, 8) + '…' : label;
                          })()}
                        </div>
                        <div className="flex items-center gap-1 mt-1">
                          <div className="flex items-center gap-0.5">
                            {(firstItem?.platforms ?? firstTask?.platforms ?? []).map((p) => (
                              <span key={p} className="text-[8px] leading-none" style={{ fontSize: '8px' }}>
                                {PLATFORM_EMOJIS[p] || '•'}
                              </span>
                            ))}
                          </div>
                          {getScheduledTimeLabel(cellTime) && (
                            <span className="text-[10px] text-slate-600 leading-none">
                              {getScheduledTimeLabel(cellTime)}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                    {barItems.length > 0 && (
                      <div className="absolute bottom-1 left-1 right-1 flex h-1 gap-0">
                        {barItems.map((bar, bi) => (
                          <div
                            key={bi}
                            className="relative flex-1"
                            style={{ backgroundColor: bar.color, borderRadius: bi === 0 ? '2px 0 0 2px' : bi === barItems.length - 1 ? '0 2px 2px 0' : '0' }}
                          >
                            {bar.platformCount >= 2 && (
                              <div
                                className="absolute top-0 bottom-0 left-1/2 w-px bg-white/70"
                                style={{ transform: 'translateX(-50%)' }}
                              />
                            )}
                            {barItems.length > 1 && bi < barItems.length - 1 && bar.platformCount < 2 && (
                              <div
                                className="absolute top-0 bottom-0 right-0 w-px bg-white/30"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>脚本标题</TableHead>
                  <TableHead>平台</TableHead>
                  <TableHead>计划发布时间</TableHead>
                  <TableHead>实际发布时间</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>数据概览</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="text-center py-12 text-muted-foreground"
                    >
                      暂无发布数据
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">
                        {item.scriptTitle || '未命名发布'}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {item.platforms.map((p) => (
                            <PlatformBadge key={p} platform={p} />
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {item.scheduledTime
                          ? new Date(item.scheduledTime).toLocaleString(
                              'zh-CN'
                            )
                          : '-'}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {item.publishedTime
                          ? new Date(item.publishedTime).toLocaleString(
                              'zh-CN'
                            )
                          : '-'}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          status={item.status as PublishStatus}
                        />
                      </TableCell>
                      <TableCell>
                        {item.publishData ? (
                          <div className="flex gap-3 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <Play size={12} /> {item.publishData.views}
                            </span>
                            <span className="flex items-center gap-1">
                              <ThumbsUp size={12} /> {item.publishData.likes}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">
                            -
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          {item.status === 'pending_approval' && (
                            <Button
                              size="sm"
                              onClick={() => setApproveItem(item)}
                            >
                              <CheckCircle2 size={14} />
                              确认
                            </Button>
                          )}
                          {item.status === 'scheduled' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                publish
                                  .publish(item.id)
                                  .then(() =>
                                    queryClient.invalidateQueries({
                                      queryKey: ['publish'],
                                    })
                                  );
                              }}
                            >
                              <Send size={14} />
                              标记发布
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleEdit(item)}
                          >
                            <Edit2 size={14} />
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => handleDelete(item.id)}
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* 新增/编辑弹窗 */}
      <PublishForm
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editingItem}
        onSubmit={handleFormSubmit}
        submitting={createMutation.isPending || updateMutation.isPending}
      />

      {/* 日详情右侧滑卡 */}
      <DaySlideCard
        date={selectedDay}
        items={dayItems}
        queueItems={dayQueueItems}
        onClose={() => setSelectedDay(null)}
        onAdd={() => selectedDay && handleOpenAddForm(selectedDay)}
        onView={handleEdit}
      />

      {/* 新增发布：真实发布任务（与本地执行队列同一个弹窗） */}
      <CreatePublishTaskDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        defaultScheduledTime={createDefaults.scheduledTime}
        defaultAccountId={createDefaults.accountId}
      />

      {/* 确认发布弹窗 */}
      <ApproveDialog
        item={approveItem}
        onClose={() => setApproveItem(null)}
        onConfirm={(id) => approveMutation.mutate(id)}
        loading={approveMutation.isPending}
      />
    </div>
  );
};

export default PublishPage;
