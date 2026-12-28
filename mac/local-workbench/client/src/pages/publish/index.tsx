import { axiosForBackend } from '@/lib/local-http';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// 风景横幅素材：来自本地只读候选目录的 9 张横向风景图（已压缩至 1600px 宽存入静态资源）
// 来源许可待正式分发前核实；此处不展示任何营销文案 / 节日广告
import scenery01 from '@client/src/assets/publish-banners/scenery-01.jpg';
import scenery02 from '@client/src/assets/publish-banners/scenery-02.jpg';
import scenery03 from '@client/src/assets/publish-banners/scenery-03.jpg';
import scenery04 from '@client/src/assets/publish-banners/scenery-04.jpg';
import scenery05 from '@client/src/assets/publish-banners/scenery-05.jpg';
import scenery06 from '@client/src/assets/publish-banners/scenery-06.jpg';
import scenery07 from '@client/src/assets/publish-banners/scenery-07.jpg';
import scenery08 from '@client/src/assets/publish-banners/scenery-08.jpg';
import scenery09 from '@client/src/assets/publish-banners/scenery-09.jpg';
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
  Pause,
  RotateCcw,
  SkipForward,
  RefreshCw,
  AlertTriangle,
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
} from '@client/src/components/ui/alert-dialog';
import * as publish from '@client/src/api/publish';
import * as scriptsApi from '@client/src/api/scripts';
import * as accountsApi from '@client/src/api/accounts';
import * as clientsApi from '@client/src/api/clients';
import * as publishSchedule from '@client/src/api/publish-schedule';
import { Link } from 'react-router-dom';
import { usePublishTaskList, useRetryPublishTask } from '@client/src/hooks/usePublishTaskQueue';
import CreatePublishTaskDialog from '@client/src/components/publish/CreatePublishTaskDialog';
import {
  PLATFORMS,
  PLATFORM_LABELS,
  TASK_QUEUE_PLATFORMS,
  type Platform,
  type PublishItem,
  type PublishTaskQueueItem,
  type TaskQueuePlatform,
} from '@shared/api.interface';
import { logger } from '@lark-apaas/client-toolkit/logger';
import { showConfirm } from '@client/src/lib/local-ui';
import { toast } from 'sonner';

// ============================================================================
// 风景横幅轮播
// ============================================================================

interface ScenerySlide {
  src: string;
  alt: string;
  /** object-position：按主体位置设置超宽横幅裁剪焦点，避免裁掉主体 */
  position: string;
}

const SCENERY_BANNERS: ScenerySlide[] = [
  { src: scenery01, alt: '风景横幅 1', position: 'center 50%' },
  { src: scenery02, alt: '风景横幅 2', position: 'center 55%' },
  { src: scenery03, alt: '风景横幅 3', position: 'center 48%' },
  { src: scenery04, alt: '风景横幅 4', position: 'center 52%' },
  { src: scenery05, alt: '风景横幅 5', position: 'center 58%' },
  { src: scenery06, alt: '风景横幅 6', position: 'center 50%' },
  { src: scenery07, alt: '风景横幅 7', position: 'center 46%' },
  { src: scenery08, alt: '风景横幅 8', position: 'center 54%' },
  { src: scenery09, alt: '风景横幅 9', position: 'center 50%' },
];

const BANNER_INTERVAL_MS = 12_000;

const SceneryBanner: React.FC = () => {
  const [index, setIndex] = useState(0);
  // 用户主动暂停：移开鼠标不得自动恢复
  const [userPaused, setUserPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [pageVisible, setPageVisible] = useState(() =>
    typeof document === 'undefined' ? true : !document.hidden,
  );
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReducedMotion(mq.matches);
    apply();
    if (mq.addEventListener) mq.addEventListener('change', apply);
    else mq.addListener(apply);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', apply);
      else mq.removeListener(apply);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // 自动轮播条件：未主动暂停、未悬停、页面可见、未开启减少动态效果
  const autoplay = !userPaused && !hovering && pageVisible && !reducedMotion;

  useEffect(() => {
    if (!autoplay) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % SCENERY_BANNERS.length);
    }, BANNER_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [autoplay, index]);

  const goPrev = useCallback(() => {
    setIndex((prev) => (prev - 1 + SCENERY_BANNERS.length) % SCENERY_BANNERS.length);
  }, []);
  const goNext = useCallback(() => {
    setIndex((prev) => (prev + 1) % SCENERY_BANNERS.length);
  }, []);

  const activeFailed = Boolean(failed[index]);

  return (
    <div
      className="relative mb-4 overflow-hidden rounded-[14px] border border-[#c9cede] bg-[#e9eef6]"
      style={{ height: '112px' }}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      data-testid="publish-scenery-banner"
      aria-roledescription="轮播"
      aria-label="风景横幅"
    >
      {/* 加载失败 / 过渡底色降级 */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(110deg, #dfe9f5 0%, #eef2f8 45%, #dde7f3 100%)',
        }}
      />
      {SCENERY_BANNERS.map((slide, i) => (
        <img
          key={slide.src}
          src={slide.src}
          alt={slide.alt}
          loading={i === 0 ? 'eager' : 'lazy'}
          draggable={false}
          onError={() => setFailed((prev) => ({ ...prev, [i]: true }))}
          className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${
            reducedMotion ? '' : 'transition-opacity duration-700 ease-out'
          } ${i === index && !failed[i] ? 'opacity-100' : 'opacity-0'}`}
          style={{ objectPosition: slide.position }}
          aria-hidden={i !== index}
        />
      ))}
      {activeFailed && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#4b5565]">
          横幅图片加载失败，已使用纯色背景
        </div>
      )}

      {/* 控制条：仅图标按钮，不叠加营销文案 */}
      <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
        <button
          type="button"
          onClick={goPrev}
          aria-label="上一张横幅"
          title="上一张"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-[#b9c0d2] bg-white/90 text-[#2b3140] shadow-sm hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b3df5]"
        >
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          onClick={() => setUserPaused((v) => !v)}
          aria-label={userPaused ? '恢复自动轮播' : '暂停自动轮播'}
          aria-pressed={userPaused}
          title={
            reducedMotion
              ? '系统已开启减少动态效果，自动轮播关闭（可手动切换）'
              : userPaused
                ? '恢复自动轮播'
                : '暂停自动轮播'
          }
          className="flex h-7 w-7 items-center justify-center rounded-md border border-[#b9c0d2] bg-white/90 text-[#2b3140] shadow-sm hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b3df5]"
        >
          {userPaused ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button
          type="button"
          onClick={goNext}
          aria-label="下一张横幅"
          title="下一张"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-[#b9c0d2] bg-white/90 text-[#2b3140] shadow-sm hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b3df5]"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      {/* 指示点 */}
      <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5">
        {SCENERY_BANNERS.map((slide, i) => (
          <button
            key={slide.src}
            type="button"
            aria-label={`切换到第 ${i + 1} 张横幅`}
            onClick={() => setIndex(i)}
            className={`h-1.5 rounded-full border border-black/10 transition-all ${
              i === index ? 'w-4 bg-white' : 'w-1.5 bg-white/70 hover:bg-white'
            }`}
          />
        ))}
      </div>
    </div>
  );
};

// ============================================================================
// 类型与状态映射
// ============================================================================

type PlatformState =
  | 'needs_schedule'
  | 'scheduled'
  | 'in_progress'
  | 'published'
  | 'failed'
  | 'cancelled'
  | 'skipped';

type CardStatus =
  | 'needs_schedule'
  | 'skipped'
  | 'scheduled'
  | 'in_progress'
  | 'published'
  | 'partial'
  | 'failed'
  | 'overdue'
  | 'cancelled'
  | 'draft'
  | 'pending_approval'
  | 'approved';

interface CardSlotInfo {
  accountId: string;
  date: string;
  slotIndex: number;
  skipped: boolean;
  time?: string;
}

interface UnifiedCard {
  key: string;
  dateKey: string;
  /** 展示时间 HH:mm */
  timeText: string;
  /** 计划发布时间（ISO，来自正式记录/任务） */
  scheduledTime?: string;
  /** 实际发布时间 */
  publishedTime?: string;
  /** 用于逾期判断的时间戳 */
  sortTime: number;
  title: string;
  projectId?: string;
  projectName: string;
  accountId: string;
  accountName: string;
  platforms: Platform[];
  platformStates: Partial<Record<Platform, PlatformState>>;
  status: CardStatus;
  slot?: CardSlotInfo;
  taskId?: string;
  publishItem?: PublishItem;
  isExtra?: boolean;
}

const PLATFORM_STATE_LABELS: Record<PlatformState, string> = {
  needs_schedule: '需排期',
  scheduled: '待发布',
  in_progress: '发布中',
  published: '已发布',
  failed: '发布失败',
  cancelled: '已取消',
  skipped: '已跳过',
};

/** 平台状态标识符号：不只靠颜色 */
const PLATFORM_STATE_MARK: Record<PlatformState, string> = {
  needs_schedule: '需',
  scheduled: '待',
  in_progress: '发',
  published: '✓',
  failed: '✕',
  cancelled: '取',
  skipped: '跳',
};

const PLATFORM_SHORT: Record<Platform, string> = {
  douyin: '抖',
  shipinhao: '视',
  xiaohongshu: '红',
  bilibili: 'B',
};

const CARD_STATUS_LABEL: Record<CardStatus, string> = {
  needs_schedule: '需排期',
  skipped: '已跳过',
  scheduled: '待发布',
  in_progress: '发布中',
  published: '已发布',
  partial: '部分成功',
  failed: '发布失败',
  overdue: '已逾期',
  cancelled: '已取消',
  draft: '草稿',
  pending_approval: '待确认发布',
  approved: '待发布',
};

const CARD_STATUS_STYLE: Record<CardStatus, string> = {
  needs_schedule: 'pub-card-needs',
  skipped: 'pub-card-skipped',
  scheduled: 'pub-card-scheduled',
  in_progress: 'pub-card-progress',
  published: 'pub-card-published',
  partial: 'pub-card-partial',
  failed: 'pub-card-failed',
  overdue: 'pub-card-overdue',
  cancelled: 'pub-card-cancelled',
  draft: 'pub-card-muted',
  pending_approval: 'pub-card-partial',
  approved: 'pub-card-scheduled',
};

const CARD_STATUS_BADGE: Record<CardStatus, string> = {
  needs_schedule: 'bg-[#fff4e5] text-[#9a4a05] border-[#e8b06a]',
  skipped: 'bg-[#f1f2f5] text-[#4b5565] border-[#aeb4c2]',
  scheduled: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#93b4f5]',
  in_progress: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#93b4f5]',
  published: 'bg-[#e9f8ef] text-[#166534] border-[#7cc79a]',
  partial: 'bg-[#fff4e5] text-[#9a4a05] border-[#e8b06a]',
  failed: 'bg-[#fdecec] text-[#b42318] border-[#eba3a3]',
  overdue: 'bg-[#fdecec] text-[#b42318] border-[#eba3a3]',
  cancelled: 'bg-[#f1f2f5] text-[#4b5565] border-[#aeb4c2]',
  draft: 'bg-[#f1f2f5] text-[#3f4756] border-[#aeb4c2]',
  pending_approval: 'bg-[#fff4e5] text-[#9a4a05] border-[#e8b06a]',
  approved: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#93b4f5]',
};

const PLATFORM_STATE_BADGE: Record<PlatformState, string> = {
  needs_schedule: 'bg-[#fff4e5] text-[#9a4a05] border-[#e8b06a]',
  scheduled: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#93b4f5]',
  in_progress: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#93b4f5]',
  published: 'bg-[#e9f8ef] text-[#166534] border-[#7cc79a]',
  failed: 'bg-[#fdecec] text-[#b42318] border-[#eba3a3]',
  cancelled: 'bg-[#f1f2f5] text-[#4b5565] border-[#aeb4c2]',
  skipped: 'bg-[#f1f2f5] text-[#4b5565] border-[#aeb4c2]',
};

const STATUS_PRIORITY: Record<CardStatus, number> = {
  overdue: 0,
  failed: 1,
  needs_schedule: 2,
  partial: 3,
  in_progress: 4,
  scheduled: 5,
  pending_approval: 6,
  approved: 6,
  draft: 7,
  skipped: 8,
  cancelled: 9,
  published: 10,
};

const STATUS_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '全部状态' },
  { value: 'needs_schedule', label: '需排期' },
  { value: 'overdue', label: '已逾期' },
  { value: 'scheduled', label: '待发布' },
  { value: 'in_progress', label: '发布中' },
  { value: 'published', label: '已发布' },
  { value: 'partial', label: '部分成功' },
  { value: 'failed', label: '发布失败' },
  { value: 'skipped', label: '已跳过' },
  { value: 'cancelled', label: '已取消' },
  { value: 'pending_approval', label: '待确认发布' },
  { value: 'draft', label: '草稿' },
];

const ALL_VALUE = '__all__';

// ============================================================================
// 工具函数
// ============================================================================

function mapRawPlatformState(raw?: string): PlatformState | undefined {
  if (!raw) return undefined;
  switch (raw) {
    case 'pending':
    case 'scheduled':
    case 'approved':
      return 'scheduled';
    case 'running':
    case 'pending_qr':
      return 'in_progress';
    case 'success':
    case 'published':
      return 'published';
    case 'failed':
    case 'error':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    case 'skipped':
      return 'skipped';
    case 'needs_schedule':
      return 'needs_schedule';
    default:
      return undefined;
  }
}

function mapItemPlatformState(status: PublishItem['status']): PlatformState {
  if (status === 'published') return 'published';
  if (status === 'failed') return 'failed';
  if (status === 'cancelled') return 'cancelled';
  return 'scheduled';
}

function deriveCardStatus(
  platforms: Platform[],
  states: Partial<Record<Platform, PlatformState>>,
  skipped = false,
): CardStatus {
  if (skipped) return 'skipped';
  if (platforms.length === 0) return 'needs_schedule';
  const list = platforms.map((p) => states[p] ?? 'needs_schedule');
  const count = (s: PlatformState) => list.filter((x) => x === s).length;
  const published = count('published');
  const failed = count('failed');
  const missing = count('needs_schedule');
  const cancelled = count('cancelled');
  const active = count('in_progress');
  if (published > 0) return published === list.length ? 'published' : 'partial';
  if (failed > 0) return 'failed';
  if (missing > 0) return 'needs_schedule';
  if (cancelled > 0) return cancelled === list.length ? 'cancelled' : 'needs_schedule';
  if (active > 0) return 'in_progress';
  return 'scheduled';
}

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
  const totalCells = Math.ceil(days.length / 7) * 7;
  const remaining = totalCells - days.length;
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

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map((v) => Number(v));
  return new Date(y, (m || 1) - 1, d || 1);
}

function formatHm(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatDateTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function shortProjectName(name?: string): string {
  if (!name) return '未归属';
  const trimmed = name.trim();
  if (trimmed.length <= 3) return trimmed;
  return trimmed.slice(0, 2) + '…';
}

// ============================================================================
// 旧版表单（编辑/登记日历计划；真实发布仍走 CreatePublishTaskDialog）
// ============================================================================

const PUBLISH_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'scheduled',
  'published',
  'failed',
] as const;
type LegacyPublishStatus = (typeof PUBLISH_STATUSES)[number];

const LEGACY_STATUS_LABELS: Record<LegacyPublishStatus, string> = {
  draft: '草稿',
  pending_approval: '待确认发布',
  approved: '已确认',
  scheduled: '已排期',
  published: '已发布',
  failed: '发布失败',
};

const LEGACY_STATUS_COLORS: Record<string, string> = {
  draft: 'bg-[#f1f2f5] text-[#3f4756] border-[#aeb4c2]',
  pending_approval: 'bg-[#fff4e5] text-[#9a4a05] border-[#e8b06a]',
  approved: 'bg-[#e8f7fb] text-[#0e6380] border-[#7fc4d8]',
  scheduled: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#93b4f5]',
  published: 'bg-[#e9f8ef] text-[#166534] border-[#7cc79a]',
  failed: 'bg-[#fdecec] text-[#b42318] border-[#eba3a3]',
  cancelled: 'bg-[#f1f2f5] text-[#4b5565] border-[#aeb4c2]',
};

const PLATFORM_BADGE_COLORS: Record<Platform, string> = {
  douyin: 'bg-[#eef4ff] text-[#1e3a8a] border-[#a9bce8]',
  shipinhao: 'bg-[#e9f8ef] text-[#166534] border-[#7cc79a]',
  xiaohongshu: 'bg-[#fdeef2] text-[#9f1239] border-[#e3a6b8]',
  bilibili: 'bg-[#fdeef8] text-[#86198f] border-[#dfa6dd]',
};

const LegacyStatusBadge: React.FC<{ status: string }> = ({ status }) => (
  <Badge variant="outline" className={LEGACY_STATUS_COLORS[status] ?? LEGACY_STATUS_COLORS.draft}>
    {LEGACY_STATUS_LABELS[status as LegacyPublishStatus] ?? status}
  </Badge>
);

const PlatformBadge: React.FC<{ platform: Platform }> = ({ platform }) => (
  <Badge variant="outline" className={PLATFORM_BADGE_COLORS[platform]}>
    {PLATFORM_LABELS[platform]}
  </Badge>
);

interface PublishFormProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing?: PublishItem | null;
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
    queryFn: () => accountsApi.getList({ pageSize: 100 }),
    enabled: open,
  });

  const [form, setForm] = useState<publish.PublishCreateRequest>({
    scriptId: '',
    accountId: '',
    platforms: [],
    scheduledTime: '',
    status: 'draft',
  });

  useEffect(() => {
    if (editing) {
      setForm({
        scriptId: editing.scriptId,
        accountId: editing.accountId,
        platforms: editing.platforms,
        scheduledTime: editing.scheduledTime ? editing.scheduledTime.slice(0, 16) : '',
        status: editing.status as LegacyPublishStatus,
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
          <DialogTitle>{editing ? '编辑发布计划' : '新增发布计划'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>关联账号</Label>
            <Select value={form.accountId} onValueChange={(v) => setForm({ ...form, accountId: v })}>
              <SelectTrigger className="w-full border-[#c9cdd9]">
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
            <Select value={form.scriptId} onValueChange={(v) => setForm({ ...form, scriptId: v })}>
              <SelectTrigger className="w-full border-[#c9cdd9]">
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
                <label key={p} className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={form.platforms.includes(p)}
                    onCheckedChange={() => togglePlatform(p)}
                  />
                  <span className="text-sm text-foreground">{PLATFORM_LABELS[p]}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label>计划发布时间</Label>
            <Input
              type="datetime-local"
              value={form.scheduledTime}
              onChange={(e) => setForm({ ...form, scheduledTime: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>状态</Label>
            <Select
              value={form.status}
              onValueChange={(v) => setForm({ ...form, status: v as LegacyPublishStatus })}
            >
              <SelectTrigger className="w-full border-[#c9cdd9]">
                <SelectValue placeholder="选择状态" />
              </SelectTrigger>
              <SelectContent>
                {PUBLISH_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {LEGACY_STATUS_LABELS[s]}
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
                    {item.scheduledTime ? new Date(item.scheduledTime).toLocaleString('zh-CN') : '未设置'}
                  </div>
                  <div className="text-sm text-muted-foreground">账号：{item.accountName}</div>
                </CardContent>
              </Card>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction onClick={() => onConfirm(item.id)} disabled={loading}>
            {loading ? '确认中...' : '确认发布'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

// ============================================================================
// 页面样式（加深边框 / 提升对比度 / 今天与选中可辨）
// ============================================================================

const PublishStyles = () => (
  <style>{`
  .pub-page { color: #1c2230; }
  .pub-cal-cell {
    background: #ffffff;
    border: 1px solid #c9cedb;
    border-radius: 12px;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.05);
    transition: box-shadow 0.18s ease, border-color 0.18s ease, background-color 0.18s ease;
    overflow: hidden;
  }
  .pub-cal-cell:hover { border-color: #8f7af0; box-shadow: 0 2px 10px rgba(91, 61, 245, 0.16); }
  .pub-cal-cell.is-outside { background: #f4f5f8; border-color: #dcdfe8; }
  .pub-cal-cell.is-outside .pub-day-num { color: #69707f; }
  .pub-cal-cell.is-today { border-color: #5b3df5; box-shadow: 0 0 0 2px #d9d0ff; }
  .pub-cal-cell.is-selected { border-color: #3f2bc4; background: #f1edff; box-shadow: 0 0 0 2px #b9a8ff inset; }
  .pub-cal-cell.is-today.is-selected { box-shadow: 0 0 0 2px #5b3df5, 0 0 0 4px #d9d0ff; background: #f1edff; }
  .pub-today-badge { background: #5b3df5; color: #ffffff; border-radius: 999px; font-size: 10px; line-height: 1; padding: 2px 5px; font-weight: 600; }
  .pub-mini-card {
    display: flex; flex-direction: column; align-items: stretch; justify-content: center;
    width: 100%; min-height: 38px; padding: 3px 5px; border-radius: 7px;
    border-width: 1px; border-style: solid; text-align: left; gap: 1px;
    transition: filter 0.15s ease, box-shadow 0.15s ease;
  }
  .pub-mini-card:hover { filter: brightness(0.98); box-shadow: 0 1px 4px rgba(16,24,40,0.14); }
  .pub-mini-card:focus-visible { outline: 2px solid #5b3df5; outline-offset: 1px; }
  .pub-card-needs { border-style: dashed !important; border-color: #c2711a !important; background: #fff8ed; }
  .pub-card-skipped { border-style: dashed !important; border-color: #8a93a5 !important; background: #f4f5f8; }
  .pub-card-scheduled { border-color: #4f7ee8; background: #f2f6ff; }
  .pub-card-progress { border-color: #2f6fe0; background: #eaf2ff; }
  .pub-card-published { border-color: #3f9a68; background: #eefaf2; }
  .pub-card-partial { border-color: #c2711a; background: #fff7ec; }
  .pub-card-failed { border-color: #d14343; background: #fdf0f0; }
  .pub-card-overdue { border-color: #c92a2a; background: #fdecec; }
  .pub-card-cancelled { border-color: #9aa1b0; background: #f3f4f7; }
  .pub-card-muted { border-color: #9aa1b0; background: #f5f6f9; }
  .pub-pulse-dot { animation: pubPulse 1.4s ease-in-out infinite; }
  @keyframes pubPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }
  @media (prefers-reduced-motion: reduce) {
    .pub-cal-cell, .pub-mini-card { transition: none !important; }
    .pub-pulse-dot { animation: none; }
  }
  .pub-filter-select { border-color: #b9c0d2 !important; }
  `}</style>
);

// ============================================================================
// 单日详情抽屉
// ============================================================================

const DayDetailDrawer: React.FC<{
  date: Date | null;
  cards: UnifiedCard[];
  onClose: () => void;
  onAdd: () => void;
  renderActions: (card: UnifiedCard) => React.ReactNode;
}> = ({ date, cards, onClose, onAdd, renderActions }) => {
  if (!date) return null;
  const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const today = new Date();
  const isToday = isSameDay(date, today);
  const platformCount = cards.reduce((sum, card) => sum + card.platforms.length, 0);
  const needsCount = cards.filter(
    (card) =>
      card.status === 'needs_schedule' ||
      card.status === 'overdue' ||
      card.platforms.some((p) => (card.platformStates[p] ?? 'needs_schedule') === 'needs_schedule'),
  ).length;

  return (
    <Drawer open={!!date} onOpenChange={(v) => !v && onClose()} direction="right">
      <DrawerContent
        className="h-full max-h-none w-full rounded-none border-l border-[#c9cedb] sm:max-w-[520px]"
        style={{ background: '#ffffff' }}
      >
        <DrawerHeader className="border-b border-[#dfe2ea] pb-3">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold text-[#171b26]">{date.getDate()}</span>
                <span className="text-sm text-[#4b5565]">
                  {date.getFullYear()}年{date.getMonth() + 1}月 · {weekDays[date.getDay()]}
                </span>
                {isToday && <span className="pub-today-badge">今天</span>}
              </div>
              <div className="mt-1 text-xs text-[#4b5565]">
                排期卡 {cards.length} 条 · 目标平台 {platformCount} 个次
                {needsCount > 0 ? ` · 含待安排 ${needsCount} 条` : ''}
              </div>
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
          <Button variant="outline" className="mb-3 w-full border-[#b9c0d2]" onClick={onAdd}>
            <Plus size={16} />
            新增发布到这天
          </Button>
          {cards.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14">
              <Calendar size={40} className="mb-2 text-[#9aa1b0]" />
              <p className="text-sm text-[#4b5565]">这天还没有排期或作品</p>
            </div>
          ) : (
            <div className="space-y-3">
              {cards.map((card) => (
                <div
                  key={card.key}
                  className="rounded-lg border border-[#d5d9e3] bg-white p-3"
                  data-testid="day-detail-card"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className={CARD_STATUS_BADGE[card.status]}>
                      {CARD_STATUS_LABEL[card.status]}
                    </Badge>
                    <span className="text-xs font-medium text-[#1c2230]">
                      项目：{card.projectName}
                    </span>
                    <span className="text-xs text-[#3f4756]">账号：{card.accountName}</span>
                    {card.isExtra && (
                      <Badge variant="outline" className="border-[#b9c0d2] text-[#4b5565]">
                        额外发布
                      </Badge>
                    )}
                  </div>
                  <p className="mt-2 text-sm font-semibold text-[#171b26] break-words">
                    {card.title}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {card.platforms.map((p) => {
                      const state = card.platformStates[p] ?? 'needs_schedule';
                      return (
                        <div
                          key={p}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#e2e5ed] bg-[#fafbfd] px-2 py-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <PlatformBadge platform={p} />
                            <Badge variant="outline" className={PLATFORM_STATE_BADGE[state]}>
                              {PLATFORM_STATE_LABELS[state]}
                            </Badge>
                          </div>
                          <div className="text-[11px] text-[#4b5565]">
                            计划：
                            {card.scheduledTime
                              ? formatDateTime(card.scheduledTime)
                              : `${card.dateKey}${card.timeText ? ` ${card.timeText}` : ''}`}
                            {state === 'published' && card.publishedTime
                              ? ` · 实际：${formatDateTime(card.publishedTime)}`
                              : ''}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">{renderActions(card)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
};

// ============================================================================
// 主页面
// ============================================================================

const PublishPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [currentMonth, setCurrentMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [projectFilter, setProjectFilter] = useState<string>('');
  const [accountFilter, setAccountFilter] = useState<string>('');
  const [platformFilter, setPlatformFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PublishItem | null>(null);
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [approveItem, setApproveItem] = useState<PublishItem | null>(null);

  // 新增发布 / 需排期按钮：复用真实发布任务弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaults, setCreateDefaults] = useState<{
    scheduledTime?: string;
    accountId?: string;
    platforms?: TaskQueuePlatform[];
    scriptId?: string;
    title?: string;
    scheduleDate?: string;
    scheduleSlotIndex?: number;
  }>({});

  const monthDays = useMemo(
    () => getMonthDays(currentMonth.year, currentMonth.month),
    [currentMonth.year, currentMonth.month],
  );
  const rangeFrom = useMemo(() => formatDateKey(monthDays[0]), [monthDays]);
  const rangeTo = useMemo(() => formatDateKey(monthDays[monthDays.length - 1]), [monthDays]);

  // ---- 数据查询（统一在前端组装为作品卡，月历 / 列表 / 详情 / 统计共用） ----
  const { data: publishData, isLoading: publishLoading } = useQuery({
    queryKey: ['publish', { pageSize: 100 }],
    queryFn: () => publish.getList({ pageSize: 100 }),
  });
  const { data: queueData } = usePublishTaskList({ page: 1, pageSize: 100 });
  const { data: accountsData } = useQuery({
    queryKey: ['accounts', { pageSize: 100 }],
    queryFn: () => accountsApi.getList({ pageSize: 100 }),
  });
  const { data: clientsData } = useQuery({
    queryKey: ['clients', { pageSize: 100 }],
    queryFn: () => clientsApi.getList({ pageSize: 100 }),
  });
  const { data: scheduleData } = useQuery({
    queryKey: ['publish-schedule', rangeFrom, rangeTo],
    queryFn: () => publishSchedule.getSlots({ from: rangeFrom, to: rangeTo }),
    refetchInterval: 60_000,
  });

  const publishItems = useMemo(
    () => publishData?.items ?? [],
    [publishData],
  );

  const accountMap = useMemo(() => {
    const map = new Map<string, { accountName: string; clientId?: string; clientName?: string }>();
    (accountsData?.items ?? []).forEach((a) => {
      map.set(a.id, { accountName: a.accountName, clientId: a.clientId, clientName: a.clientName });
    });
    return map;
  }, [accountsData]);

  const clientMap = useMemo(() => {
    const map = new Map<string, string>();
    (clientsData?.items ?? []).forEach((c) => map.set(c.id, c.clientName));
    return map;
  }, [clientsData]);

  const allCards = useMemo<UnifiedCard[]>(() => {
    const now = Date.now();
    const cards: UnifiedCard[] = [];
    const cardByTaskId = new Map<string, UnifiedCard>();
    const usedTaskIds = new Set<string>();

    const resolveProject = (accountId: string, clientId?: string, clientName?: string) => {
      const acc = accountMap.get(accountId);
      const pid = clientId ?? acc?.clientId;
      const pname =
        clientName ?? acc?.clientName ?? (pid ? clientMap.get(pid) : undefined) ?? '未归属项目';
      return { projectId: pid, projectName: pname };
    };

    // 1) 发布管理正式记录
    for (const item of publishItems) {
      const when = item.scheduledTime || item.publishedTime || item.createdAt;
      const whenDate = when ? new Date(when) : null;
      if (!whenDate || Number.isNaN(whenDate.getTime())) continue;
      const dateKey = formatDateKey(whenDate);
      const platforms = item.platforms.filter((p): p is Platform =>
        (PLATFORMS as readonly string[]).includes(p),
      );
      const rawStatus = (item.platformStatus ?? {}) as Record<string, string>;
      const states: Partial<Record<Platform, PlatformState>> = {};
      for (const p of platforms) {
        const mapped = mapRawPlatformState(rawStatus[p]);
        states[p] = mapped ?? mapItemPlatformState(item.status);
      }
      let status = deriveCardStatus(platforms, states);
      // 兼容旧记录的状态（草稿 / 待确认等）
      if (platforms.length === 0) {
        status =
          item.status === 'published'
            ? 'published'
            : item.status === 'failed'
              ? 'failed'
              : item.status === 'cancelled'
                ? 'cancelled'
                : item.status === 'draft'
                  ? 'draft'
                  : item.status === 'pending_approval'
                    ? 'pending_approval'
                    : 'scheduled';
      }
      const { projectId, projectName } = resolveProject(item.accountId, item.clientId, item.clientName);
      const accountName = item.accountName || accountMap.get(item.accountId)?.accountName || '未知账号';
      const card: UnifiedCard = {
        key: `pub:${item.id}`,
        dateKey,
        timeText: formatHm(item.scheduledTime || item.publishedTime || item.createdAt),
        scheduledTime: item.scheduledTime,
        publishedTime: item.publishedTime,
        sortTime: whenDate.getTime(),
        title: item.scriptTitle || '未命名作品',
        projectId,
        projectName,
        accountId: item.accountId,
        accountName,
        platforms,
        platformStates: states,
        status,
        taskId: item.sourceTaskId,
        publishItem: item,
      };
      cards.push(card);
      if (card.taskId) cardByTaskId.set(card.taskId, card);
    }

    // 2) 虚拟排期槽位（不与已有正式任务重复：优先合并到同任务卡片）
    const slots = scheduleData?.slots ?? [];
    for (const slot of slots) {
      const platforms = (slot.platforms?.length ? slot.platforms : []).filter((p): p is Platform =>
        (PLATFORMS as readonly string[]).includes(p),
      );
      const { projectId, projectName } = resolveProject(slot.accountId, slot.clientId, slot.clientName);
      const accountName =
        slot.accountName || accountMap.get(slot.accountId)?.accountName || '未知账号';

      if (slot.taskId && cardByTaskId.has(slot.taskId)) {
        // 已有正式记录：合并平台覆盖（同作品多平台 → 一张卡）
        const card = cardByTaskId.get(slot.taskId)!;
        const mergedPlatforms = Array.from(new Set<Platform>([...card.platforms, ...platforms]));
        mergedPlatforms.sort((a, b) => PLATFORMS.indexOf(a) - PLATFORMS.indexOf(b));
        const states: Partial<Record<Platform, PlatformState>> = {};
        for (const p of mergedPlatforms) {
          const fromSlot = mapRawPlatformState(slot.platformStatus?.[p]);
          const fromItem = card.platformStates[p];
          states[p] = fromSlot ?? fromItem ?? 'needs_schedule';
        }
        card.platforms = mergedPlatforms;
        card.platformStates = states;
        card.slot = {
          accountId: slot.accountId,
          date: slot.date,
          slotIndex: slot.slotIndex,
          skipped: slot.skipped,
          time: slot.time,
        };
        card.title = card.title || slot.title || '未命名作品';
        if (!card.timeText && slot.time) card.timeText = slot.time;
        card.status = deriveCardStatus(mergedPlatforms, states, false);
        usedTaskIds.add(slot.taskId);
        continue;
      }

      if (slot.taskId) {
        // 任务存在但尚未回写日历：以槽位平台状态生成作品卡
        const states: Partial<Record<Platform, PlatformState>> = {};
        for (const p of platforms) {
          states[p] = mapRawPlatformState(slot.platformStatus?.[p]) ?? 'needs_schedule';
        }
        const card: UnifiedCard = {
          key: `slot:${slot.accountId}:${slot.date}:${slot.slotIndex}`,
          dateKey: slot.date,
          timeText: slot.time ?? '',
          sortTime: parseDateKey(slot.date).getTime() + (slot.time ? timeToMinutes(slot.time) * 60000 : 0),
          title: slot.title || '未命名作品',
          projectId,
          projectName,
          accountId: slot.accountId,
          accountName,
          platforms,
          platformStates: states,
          status: deriveCardStatus(platforms, states, false),
          slot: {
            accountId: slot.accountId,
            date: slot.date,
            slotIndex: slot.slotIndex,
            skipped: slot.skipped,
            time: slot.time,
          },
          taskId: slot.taskId,
          isExtra: false,
        };
        cards.push(card);
        cardByTaskId.set(slot.taskId, card);
        usedTaskIds.add(slot.taskId);
        continue;
      }

      // 无任务：需排期提醒 / 已跳过
      const isSkipped = slot.derivedStatus === 'skipped' || slot.skipped;
      const states: Partial<Record<Platform, PlatformState>> = {};
      for (const p of platforms) {
        states[p] = isSkipped ? 'skipped' : 'needs_schedule';
      }
      const card: UnifiedCard = {
        key: `remind:${slot.accountId}:${slot.date}:${slot.slotIndex}`,
        dateKey: slot.date,
        timeText: slot.time ?? '',
        sortTime: parseDateKey(slot.date).getTime() + (slot.time ? timeToMinutes(slot.time) * 60000 : 0),
        title: `${slot.clientName ?? projectName} · ${accountName} 排期需求`,
        projectId,
        projectName,
        accountId: slot.accountId,
        accountName,
        platforms,
        platformStates: states,
        status: isSkipped ? 'skipped' : 'needs_schedule',
        slot: {
          accountId: slot.accountId,
          date: slot.date,
          slotIndex: slot.slotIndex,
          skipped: isSkipped,
          time: slot.time,
        },
        isExtra: false,
      };
      cards.push(card);
    }

    // 3) 本地执行队列：尚未回写日历、也不属于任何排期槽位的活跃任务
    const activeTaskStatuses = ['pending', 'running', 'pending_qr', 'scheduled'];
    for (const task of (queueData?.items ?? []) as PublishTaskQueueItem[]) {
      if (task.parentId) continue;
      if (task.loginMode === 'guest' || !task.accountId) continue;
      if (cardByTaskId.has(task.id) || usedTaskIds.has(task.id)) continue;
      if (publishItems.some((it) => it.sourceTaskId === task.id)) continue;
      if (!activeTaskStatuses.includes(task.status)) continue;
      const platforms: Platform[] = [...task.platforms];
      if (platforms.length === 0) continue;
      const when = task.scheduledTime || task.createdAt;
      const d = new Date(when);
      if (Number.isNaN(d.getTime())) continue;
      const dateKey = formatDateKey(d);
      const states: Partial<Record<Platform, PlatformState>> = {};
      for (const p of platforms) {
        states[p] =
          task.status === 'running' || task.status === 'pending_qr'
            ? 'in_progress'
            : 'scheduled';
      }
      const { projectId, projectName } = resolveProject(task.accountId, task.clientId, task.clientName);
      cards.push({
        key: `task:${task.id}`,
        dateKey,
        timeText: formatHm(when),
        scheduledTime: task.scheduledTime,
        sortTime: d.getTime(),
        title: task.title || '未命名作品',
        projectId,
        projectName,
        accountId: task.accountId,
        accountName: task.accountName || accountMap.get(task.accountId)?.accountName || '未知账号',
        platforms,
        platformStates: states,
        status: deriveCardStatus(platforms, states, false),
        taskId: task.id,
        isExtra: true,
      });
    }

    // 逾期判断：已过计划时间仍未完成（不改变各平台状态）
    for (const card of cards) {
      if (
        card.status === 'needs_schedule' ||
        card.status === 'scheduled' ||
        card.status === 'in_progress' ||
        card.status === 'pending_approval' ||
        card.status === 'approved'
      ) {
        const limit = card.sortTime > 0 ? card.sortTime + 60_000 : 0;
        if (limit > 0 && limit < now && card.status !== 'needs_schedule') {
          // 仅当所有平台都尚未发布/已完成时才标记逾期
          const anyDone = card.platforms.some((p) => {
            const st = card.platformStates[p];
            return st === 'published' || st === 'cancelled' || st === 'skipped';
          });
          if (!anyDone) card.status = 'overdue';
        } else if (card.status === 'needs_schedule' && card.dateKey < formatDateKey(new Date(now))) {
          card.status = 'overdue';
        }
      }
    }

    return cards;
  }, [publishItems, scheduleData, queueData, accountMap, clientMap]);

  // 项目筛选项（来自客户表）
  const projectOptions = useMemo(() => {
    const map = new Map<string, string>();
    (clientsData?.items ?? []).forEach((c) => map.set(c.id, c.clientName));
    // 兼容未加载到客户表但排期/记录中出现的项目
    for (const card of allCards) {
      if (card.projectId && !map.has(card.projectId)) map.set(card.projectId, card.projectName);
    }
    return Array.from(map.entries());
  }, [clientsData, allCards]);

  // 账号筛选项：按所选项目联动
  const accountOptions = useMemo(() => {
    const map = new Map<string, string>();
    (accountsData?.items ?? []).forEach((a) => {
      if (projectFilter && a.clientId !== projectFilter) return;
      map.set(a.id, a.accountName);
    });
    for (const card of allCards) {
      if (projectFilter && card.projectId !== projectFilter) continue;
      if (!map.has(card.accountId)) map.set(card.accountId, card.accountName);
    }
    return Array.from(map.entries());
  }, [accountsData, allCards, projectFilter]);

  const handleProjectChange = (value: string) => {
    const next = value === ALL_VALUE ? '' : value;
    setProjectFilter(next);
    if (next && accountFilter) {
      const acc = accountMap.get(accountFilter);
      const belongs = acc?.clientId === next ||
        allCards.some((c) => c.accountId === accountFilter && c.projectId === next);
      if (!belongs) setAccountFilter('');
    }
  };

  // 筛选（月历 / 列表 / 统计统一使用）
  const filteredCards = useMemo(() => {
    return allCards.filter((card) => {
      if (projectFilter && card.projectId !== projectFilter) return false;
      if (accountFilter && card.accountId !== accountFilter) return false;
      if (platformFilter && !card.platforms.includes(platformFilter as Platform)) return false;
      if (statusFilter && card.status !== statusFilter) return false;
      return true;
    });
  }, [allCards, projectFilter, accountFilter, platformFilter, statusFilter]);

  const cardsByDay = useMemo(() => {
    const map = new Map<string, UnifiedCard[]>();
    for (const card of filteredCards) {
      const arr = map.get(card.dateKey) ?? [];
      arr.push(card);
      map.set(card.dateKey, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => {
        const p = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
        if (p !== 0) return p;
        const t = a.sortTime - b.sortTime;
        if (t !== 0) return t;
        return a.key.localeCompare(b.key);
      });
    }
    return map;
  }, [filteredCards]);

  const monthKeys = useMemo(() => new Set(monthDays.map((d) => formatDateKey(d))), [monthDays]);

  const actualParams = { account: accountFilter, client: projectFilter, platform: platformFilter, ...(view === 'calendar' ? { from: rangeFrom, to: rangeTo } : {}) };
  const actual = useQuery({ queryKey: ['publish', 'actual-stats', actualParams],
    queryFn: async () => (await axiosForBackend.get<{ works: number; times: number }>('/api/publish/actual-stats', { params: actualParams })).data,
    refetchInterval: 30000 });
  // 统计：区分「作品数量」与「平台发布次数」
  const stats = useMemo(() => {
    const source =
      view === 'calendar' ? filteredCards.filter((c) => monthKeys.has(c.dateKey)) : filteredCards;
    const works = source.length;
    const platformCount = source.reduce((sum, card) => sum + card.platforms.length, 0);
    const needs = source.filter(
      (c) =>
        c.status === 'needs_schedule' ||
        c.status === 'overdue' ||
        c.platforms.some((p) => (c.platformStates[p] ?? 'needs_schedule') === 'needs_schedule'),
    ).length;
    const published = source.filter((c) => c.status === 'published').length;
    const abnormal = source.filter(
      (c) =>
        c.status === 'failed' ||
        c.status === 'partial' ||
        c.platforms.some((p) => c.platformStates[p] === 'failed'),
    ).length;
    return { works, platformCount, needs, published, abnormal };
  }, [filteredCards, monthKeys, view]);

  // ---- 变更操作 ----
  const retryMutation = useRetryPublishTask();
  const skipMutation = useMutation({
    mutationFn: (params: { accountId: string; date: string; slotIndex: number }) =>
      publishSchedule.skipSlot(params),
    onSuccess: () => {
      toast.success('已跳过本次排期提醒（可撤销）');
      void queryClient.invalidateQueries({ queryKey: ['publish-schedule'] });
    },
    onError: (error) => {
      logger.error('跳过排期失败', error);
      toast.error('跳过失败，请重试');
    },
  });
  const unskipMutation = useMutation({
    mutationFn: (params: { accountId: string; date: string; slotIndex: number }) =>
      publishSchedule.unskipSlot(params),
    onSuccess: () => {
      toast.success('已撤销跳过，恢复需排期提醒');
      void queryClient.invalidateQueries({ queryKey: ['publish-schedule'] });
    },
    onError: (error) => {
      logger.error('撤销跳过失败', error);
      toast.error('撤销跳过失败，请重试');
    },
  });

  const createMutation = useMutation({
    mutationFn: (d: publish.PublishCreateRequest) => publish.create(d),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['publish'] });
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
      void queryClient.invalidateQueries({ queryKey: ['publish'] });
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
      void queryClient.invalidateQueries({ queryKey: ['publish'] });
      toast.success('已删除发布记录');
    },
    onError: (error) => logger.error('删除发布失败', error),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => publish.approve(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['publish'] });
      setApproveItem(null);
    },
    onError: (error) => logger.error('确认发布失败', error),
  });

  const prevMonth = () => {
    setCurrentMonth((prev) => {
      const m = prev.month - 1;
      return m < 0 ? { year: prev.year - 1, month: 11 } : { year: prev.year, month: m };
    });
  };

  const nextMonth = () => {
    setCurrentMonth((prev) => {
      const m = prev.month + 1;
      return m > 11 ? { year: prev.year + 1, month: 0 } : { year: prev.year, month: m };
    });
  };

  const goToday = () => {
    const now = new Date();
    setCurrentMonth({ year: now.getFullYear(), month: now.getMonth() });
    setSelectedDay(now);
  };

  const handleFormSubmit = (formData: publish.PublishCreateRequest) => {
    if (editingItem) {
      updateMutation.mutate({ id: editingItem.id, data: formData });
      return;
    }
    createMutation.mutate(formData);
  };

  const handleEdit = (item: PublishItem) => {
    setEditingItem(item);
    setFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (await showConfirm('确定删除该发布记录？不会自动取消已创建的本地执行任务。')) {
      deleteMutation.mutate(id);
    }
  };

  const openCreateForDate = (date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    setCreateDefaults({ scheduledTime: `${y}-${m}-${d}T18:00` });
    setCreateOpen(true);
  };

  // 点击需排期卡片 / 安排未排期平台：复用真实发布任务弹窗并预填
  const openScheduleDialog = (card: UnifiedCard, onlyPlatforms?: Platform[]) => {
    const targetPlatforms = (onlyPlatforms?.length ? onlyPlatforms : card.platforms).filter((p) =>
      (TASK_QUEUE_PLATFORMS as readonly string[]).includes(p),
    ) as TaskQueuePlatform[];
    const slot = card.slot;
    const date = slot?.date ?? card.dateKey;
    const time = card.timeText || '18:00';
    const script = card.publishItem?.scriptId || undefined;
    setCreateDefaults({
      accountId: card.accountId,
      platforms: targetPlatforms.length > 0 ? targetPlatforms : undefined,
      scheduledTime: `${date}T${time}`,
      scheduleDate: slot ? slot.date : card.dateKey,
      scheduleSlotIndex: slot ? slot.slotIndex : 0,
      scriptId: script,
      title: card.publishItem ? card.title : undefined,
    });
    setSelectedDay(null);
    setCreateOpen(true);
  };

  const handleSkip = (card: UnifiedCard) => {
    if (!card.slot) return;
    skipMutation.mutate({
      accountId: card.slot.accountId,
      date: card.slot.date,
      slotIndex: card.slot.slotIndex,
    });
  };

  const handleUnskip = (card: UnifiedCard) => {
    if (!card.slot) return;
    unskipMutation.mutate({
      accountId: card.slot.accountId,
      date: card.slot.date,
      slotIndex: card.slot.slotIndex,
    });
  };

  const handleRetry = async (card: UnifiedCard) => {
    if (!card.taskId) return;
    const ok = await showConfirm(
      '仅重试失败或明确未完成的平台，已发布成功的平台不会重复发布。确认重试？',
    );
    if (!ok) return;
    retryMutation.mutate(card.taskId, {
      onSuccess: () => {
        toast.success('已重新排队失败平台（已成功平台不重复发布）');
        void queryClient.invalidateQueries({ queryKey: ['publish'] });
        void queryClient.invalidateQueries({ queryKey: ['publish-schedule'] });
      },
      onError: (error) => {
        logger.error('重试失败', error);
        toast.error('重试失败，请稍后重试');
      },
    });
  };

  // 卡片操作按钮（月历详情抽屉与列表视图共用，保证一致）
  const renderActions = (card: UnifiedCard) => {
    const item = card.publishItem;
    const missingPlatforms = card.platforms.filter(
      (p) => (card.platformStates[p] ?? 'needs_schedule') === 'needs_schedule',
    );
    const hasFailedPlatform = card.platforms.some((p) => card.platformStates[p] === 'failed');
    const buttons: React.ReactNode[] = [];

    // 需排期提醒 / 有未安排平台 / 已跳过
    if (card.status === 'skipped' && card.slot) {
      buttons.push(
        <Button
          key="unskip"
          size="sm"
          variant="outline"
          className="border-[#b9c0d2]"
          onClick={() => handleUnskip(card)}
        >
          <RotateCcw size={14} />
          撤销跳过
        </Button>,
      );
    } else if (card.status === 'needs_schedule' || card.status === 'overdue') {
      if (card.platforms.length > 0) {
        buttons.push(
          <Button key="schedule" size="sm" onClick={() => openScheduleDialog(card, missingPlatforms.length ? missingPlatforms : card.platforms)}>
            <Plus size={14} />
            {missingPlatforms.length > 0 && missingPlatforms.length < card.platforms.length
              ? '安排未排期平台'
              : '去排期'}
          </Button>,
        );
      }
      if (card.slot) {
        buttons.push(
          <Button
            key="skip"
            size="sm"
            variant="outline"
            className="border-[#b9c0d2]"
            onClick={() => handleSkip(card)}
          >
            <SkipForward size={14} />
            跳过本次
          </Button>,
        );
      }
    } else if (card.status === 'failed' || card.status === 'partial' || hasFailedPlatform) {
      // 仍有未安排平台（部分覆盖）时允许继续补排
      if (missingPlatforms.length > 0 && card.slot) {
        buttons.push(
          <Button key="fill" size="sm" onClick={() => openScheduleDialog(card, missingPlatforms)}>
            <Plus size={14} />
            安排未排期平台
          </Button>,
        );
      }
      if (card.taskId && hasFailedPlatform) {
        buttons.push(
          <Button
            key="retry"
            size="sm"
            variant="outline"
            className="border-[#e0a3a3] text-[#b42318]"
            onClick={() => void handleRetry(card)}
            disabled={retryMutation.isPending}
          >
            <RefreshCw size={14} />
            重试失败平台
          </Button>,
        );
      }
    }

    if (card.taskId && card.status !== 'needs_schedule') {
      buttons.push(
        <Link
          key="queue"
          to="/publish/task-queue"
          className="inline-flex h-8 items-center gap-1 rounded-md border border-[#b9c0d2] bg-white px-2.5 text-xs text-[#1c2230] hover:bg-[#f4f5f8]"
        >
          <AlertTriangle size={13} />
          查看执行任务
        </Link>,
      );
    }

    // 兼容旧记录操作
    if (item) {
      if (item.status === 'pending_approval') {
        buttons.push(
          <Button key="approve" size="sm" onClick={() => setApproveItem(item)}>
            <CheckCircle2 size={14} />
            确认
          </Button>,
        );
      }
      if (item.status === 'scheduled' && !item.sourceTaskId) {
        buttons.push(
          <Button
            key="publish"
            size="sm"
            variant="outline"
            className="border-[#b9c0d2]"
            onClick={() => {
              void publish
                .publish(item.id)
                .then(() => queryClient.invalidateQueries({ queryKey: ['publish'] }));
            }}
          >
            <Send size={14} />
            标记发布
          </Button>,
        );
      }
      buttons.push(
        <Button
          key="edit"
          size="sm"
          variant="outline"
          className="border-[#b9c0d2]"
          onClick={() => {
            setSelectedDay(null);
            handleEdit(item);
          }}
        >
          <Edit2 size={14} />
          编辑
        </Button>,
        <Button
          key="delete"
          size="sm"
          variant="outline"
          className="border-[#e0a3a3] text-[#b42318]"
          onClick={() => void handleDelete(item.id)}
        >
          <Trash2 size={14} />
          删除
        </Button>,
      );
    }
    return buttons;
  };

  const today = new Date();
  const selectedCards = selectedDay ? cardsByDay.get(formatDateKey(selectedDay)) ?? [] : [];

  return (
    <div className="pub-page p-5 xl:p-6 space-y-4">
      <PublishStyles />

      {/* 页面标题 */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold text-[#171b26]">发布管理</h1>
          <p className="mt-1.5 max-w-3xl text-sm text-[#4b5565]">
            按账号发布规则提醒需排期的作品，一条作品可多平台分发并独立跟踪各平台状态。
            需排期仅为提醒，不会自动建任务或自动发布；正式任务由你确认作品后主动提交到本地执行队列。
          </p>
        </div>
        <Button
          onClick={() => {
            setCreateDefaults({});
            setCreateOpen(true);
          }}
        >
          <Plus size={16} />
          新增发布
        </Button>
      </div>

      {/* 视图切换 + 筛选 */}
      <Card className="border-[#c9cedb]">
        <CardContent className="flex flex-wrap items-center gap-3 p-3">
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
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="pub-filter-project" className="whitespace-nowrap text-sm text-[#3f4756]">
                项目
              </Label>
              <Select value={projectFilter || ALL_VALUE} onValueChange={handleProjectChange}>
                <SelectTrigger id="pub-filter-project" size="sm" className="pub-filter-select w-[150px]">
                  <SelectValue placeholder="全部项目" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>全部项目</SelectItem>
                  {projectOptions.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-1.5">
              <Label htmlFor="pub-filter-account" className="whitespace-nowrap text-sm text-[#3f4756]">
                账号
              </Label>
              <Select
                value={accountFilter || ALL_VALUE}
                onValueChange={(v) => setAccountFilter(v === ALL_VALUE ? '' : v)}
              >
                <SelectTrigger id="pub-filter-account" size="sm" className="pub-filter-select w-[150px]">
                  <SelectValue placeholder="全部账号" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>全部账号</SelectItem>
                  {accountOptions.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-1.5">
              <Label htmlFor="pub-filter-platform" className="whitespace-nowrap text-sm text-[#3f4756]">
                平台
              </Label>
              <Select
                value={platformFilter || ALL_VALUE}
                onValueChange={(v) => setPlatformFilter(v === ALL_VALUE ? '' : v)}
              >
                <SelectTrigger id="pub-filter-platform" size="sm" className="pub-filter-select w-[120px]">
                  <SelectValue placeholder="全部平台" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>全部平台</SelectItem>
                  {PLATFORMS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {PLATFORM_LABELS[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-1.5">
              <Label htmlFor="pub-filter-status" className="whitespace-nowrap text-sm text-[#3f4756]">
                状态
              </Label>
              <Select
                value={statusFilter || ALL_VALUE}
                onValueChange={(v) => setStatusFilter(v === ALL_VALUE ? '' : v)}
              >
                <SelectTrigger id="pub-filter-status" size="sm" className="pub-filter-select w-[140px]">
                  <SelectValue placeholder="全部状态" />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_FILTER_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value || ALL_VALUE} value={opt.value || ALL_VALUE}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 统计条：作品数量 vs 平台发布次数 */}
      <div
        className="grid grid-cols-2 gap-3 md:grid-cols-5"
        data-testid="publish-stats"
      >
        {[
          { label: '实际发布作品', value: actual.data?.works ?? '—', hint: actual.isError ? '统计读取失败' : '按成功时间去重，不受卡片状态筛选影响' },
          { label: '平台发布次数', value: actual.data?.times ?? '—', hint: '只计实际成功平台，含部分成功' },
          { label: '需排期 / 逾期', value: stats.needs, hint: '点击卡片可去排期或跳过' },
          { label: '排期卡片', value: stats.works, hint: `目标平台合计 ${stats.platformCount} 个次` },
          { label: '失败 / 部分成功', value: stats.abnormal, hint: '仅重试失败平台' },
        ].map((s) => (
          <div key={s.label} className="rounded-lg border border-[#c9cedb] bg-white px-3 py-2">
            <div className="text-xs text-[#4b5565]">{s.label}</div>
            <div className="mt-0.5 text-xl font-bold text-[#171b26]">{s.value}</div>
            <div className="text-[11px] text-[#5b6475]">{s.hint}</div>
          </div>
        ))}
      </div>

      {/* 主体 */}
      {publishLoading ? (
        <div className="py-16 text-center text-[#4b5565]">加载中...</div>
      ) : view === 'calendar' ? (
        <Card className="border-[#c9cedb]">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
            <CardTitle className="text-lg text-[#171b26]">
              {currentMonth.year}年 {currentMonth.month + 1}月
            </CardTitle>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="border-[#b9c0d2]" onClick={goToday}>
                回到今天
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="border-[#b9c0d2]"
                onClick={prevMonth}
                aria-label="上个月"
              >
                <ChevronLeft size={16} />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="border-[#b9c0d2]"
                onClick={nextMonth}
                aria-label="下个月"
              >
                <ChevronRight size={16} />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0">
            <SceneryBanner />

            <div className="mb-1.5 grid grid-cols-7 gap-2 text-center text-xs font-semibold text-[#3f4756]">
              {['日', '一', '二', '三', '四', '五', '六'].map((d) => (
                <div key={d} className="rounded-md bg-[#f1f3f8] py-1.5">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-2">
              {monthDays.map((d, idx) => {
                const isCurrentMonth = d.getMonth() === currentMonth.month;
                const isToday = isSameDay(d, today);
                const key = formatDateKey(d);
                const dayCards = cardsByDay.get(key) ?? [];
                const total = dayCards.length;
                const maxVisible = total > 3 ? 2 : 3;
                const visibleCards = dayCards.slice(0, maxVisible);
                const extra = total - visibleCards.length;
                const isSelected = selectedDay ? isSameDay(d, selectedDay) : false;

                return (
                  <div
                    key={idx}
                    onClick={() => setSelectedDay(d)}
                    className={`pub-cal-cell relative flex h-[160px] cursor-pointer flex-col p-1.5 ${
                      isCurrentMonth ? '' : 'is-outside'
                    } ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}`}
                    data-date={key}
                    data-today={isToday ? 'true' : undefined}
                    data-selected={isSelected ? 'true' : undefined}
                  >
                    <div className="flex shrink-0 items-center justify-between">
                      <div className="flex items-center gap-1">
                        <span
                          className={`pub-day-num flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1 text-[13px] font-semibold ${
                            isToday ? 'bg-[#5b3df5] text-white' : 'text-[#1c2230]'
                          }`}
                        >
                          {d.getDate()}
                        </span>
                        {isToday && <span className="pub-today-badge">今天</span>}
                      </div>
                      {total > 0 && (
                        <span className="text-[10px] font-medium text-[#4b5565]">{total} 条</span>
                      )}
                    </div>

                    <div className="mt-1 flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
                      {visibleCards.map((card) => (
                        <button
                          key={card.key}
                          type="button"
                          className={`pub-mini-card ${CARD_STATUS_STYLE[card.status]}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDay(d);
                          }}
                          title={`${card.title}\n项目：${card.projectName} · 账号：${card.accountName}\n平台：${card.platforms
                            .map(
                              (p) =>
                                `${PLATFORM_LABELS[p]}（${PLATFORM_STATE_LABELS[card.platformStates[p] ?? 'needs_schedule']}）`,
                            )
                            .join('、')}\n时间：${card.dateKey} ${card.timeText || '未设时间'}\n状态：${CARD_STATUS_LABEL[card.status]}`}
                        >
                          <span className="flex min-w-0 items-center gap-1">
                            <span className="shrink-0 text-[10px] font-semibold leading-[14px] text-[#3f4756]">
                              {shortProjectName(card.projectName)}
                            </span>
                            <span className="truncate text-[11px] font-semibold leading-[14px] text-[#171b26]">
                              {card.accountName}
                            </span>
                          </span>
                          <span className="flex min-w-0 items-center gap-1">
                            <span
                              className={`shrink-0 rounded border px-1 text-[10px] font-semibold leading-[13px] ${CARD_STATUS_BADGE[card.status]}`}
                            >
                              {CARD_STATUS_LABEL[card.status]}
                            </span>
                            <span className="flex min-w-0 items-center gap-0.5 overflow-hidden">
                              {card.platforms.map((p) => {
                                const st = card.platformStates[p] ?? 'needs_schedule';
                                return (
                                  <span
                                    key={p}
                                    className={`inline-flex shrink-0 items-center rounded border px-0.5 text-[9px] font-semibold leading-[12px] ${PLATFORM_STATE_BADGE[st]}`}
                                    title={`${PLATFORM_LABELS[p]}：${PLATFORM_STATE_LABELS[st]}`}
                                  >
                                    {PLATFORM_SHORT[p]}
                                    {PLATFORM_STATE_MARK[st]}
                                  </span>
                                );
                              })}
                            </span>
                            <span className="ml-auto shrink-0 text-[10px] leading-[13px] tabular-nums text-[#3f4756]">
                              {card.timeText || '--:--'}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>

                    {extra > 0 && (
                      <button
                        type="button"
                        className="mt-0.5 shrink-0 rounded border border-[#b9c0d2] bg-white px-1 py-0.5 text-[10px] font-semibold text-[#3f2bc4] hover:bg-[#f1edff]"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDay(d);
                        }}
                      >
                        +{extra} 条 · 查看全部
                      </button>
                    )}
                    {total === 0 && (
                      <div className="flex flex-1 items-center justify-center">
                        <Plus size={14} className="text-transparent" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-[#c9cedb]">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#f4f5f8]">
                  <TableHead className="text-[#2b3140]">项目名称</TableHead>
                  <TableHead className="text-[#2b3140]">账号昵称</TableHead>
                  <TableHead className="text-[#2b3140]">作品标题</TableHead>
                  <TableHead className="text-[#2b3140]">平台与独立状态</TableHead>
                  <TableHead className="text-[#2b3140]">计划发布时间</TableHead>
                  <TableHead className="text-[#2b3140]">实际发布时间</TableHead>
                  <TableHead className="text-[#2b3140]">状态</TableHead>
                  <TableHead className="text-[#2b3140]">数据概览</TableHead>
                  <TableHead className="text-right text-[#2b3140]">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredCards.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-12 text-center text-[#4b5565]">
                      当前筛选下暂无发布数据
                    </TableCell>
                  </TableRow>
                ) : (
                  [...filteredCards]
                    .sort((a, b) => b.sortTime - a.sortTime || a.key.localeCompare(b.key))
                    .map((card) => {
                      const item = card.publishItem;
                      const planned =
                        card.scheduledTime
                          ? new Date(card.scheduledTime).toLocaleString('zh-CN', { hour12: false })
                          : `${card.dateKey}${card.timeText ? ` ${card.timeText}` : ''}`;
                      const actual = card.publishedTime
                        ? new Date(card.publishedTime).toLocaleString('zh-CN', { hour12: false })
                        : '-';
                      return (
                        <TableRow key={card.key}>
                          <TableCell className="font-medium text-[#1c2230]">
                            {card.projectName}
                            {card.isExtra && (
                              <span className="ml-1 text-[10px] text-[#4b5565]">额外</span>
                            )}
                          </TableCell>
                          <TableCell className="text-[#2b3140]">{card.accountName}</TableCell>
                          <TableCell className="max-w-[240px] truncate font-medium text-[#171b26]" title={card.title}>
                            {card.title}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {card.platforms.map((p) => {
                                const st = card.platformStates[p] ?? 'needs_schedule';
                                return (
                                  <span
                                    key={p}
                                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${PLATFORM_STATE_BADGE[st]}`}
                                  >
                                    {PLATFORM_LABELS[p]} · {PLATFORM_STATE_LABELS[st]}
                                  </span>
                                );
                              })}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm text-[#2b3140]">{planned}</TableCell>
                          <TableCell className="text-sm text-[#2b3140]">{actual}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className={CARD_STATUS_BADGE[card.status]}>
                              {CARD_STATUS_LABEL[card.status]}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {item?.publishData ? (
                              <div className="flex gap-3 text-xs text-[#3f4756]">
                                <span className="flex items-center gap-1">
                                  <Play size={12} /> {item.publishData.views}
                                </span>
                                <span className="flex items-center gap-1">
                                  <ThumbsUp size={12} /> {item.publishData.likes}
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-[#5b6475]">-</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {renderActions(card)}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* 单日详情抽屉 */}
      <DayDetailDrawer
        date={selectedDay}
        cards={selectedCards}
        onClose={() => setSelectedDay(null)}
        onAdd={() => selectedDay && openCreateForDate(selectedDay)}
        renderActions={renderActions}
      />

      {/* 新增/编辑发布计划（旧记录编辑） */}
      <PublishForm
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editingItem}
        onSubmit={handleFormSubmit}
        submitting={createMutation.isPending || updateMutation.isPending}
      />

      {/* 创建真实发布任务：顶部新增 / 需排期卡片 / 单日新增共用 */}
      <CreatePublishTaskDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        defaultScheduledTime={createDefaults.scheduledTime}
        defaultAccountId={createDefaults.accountId}
        defaultPlatforms={createDefaults.platforms}
        defaultScriptId={createDefaults.scriptId}
        defaultTitle={createDefaults.title}
        defaultScheduleDate={createDefaults.scheduleDate}
        defaultScheduleSlotIndex={createDefaults.scheduleSlotIndex}
      />

      {/* 确认发布弹窗（旧记录兼容） */}
      <ApproveDialog
        item={approveItem}
        onClose={() => setApproveItem(null)}
        onConfirm={(id) => approveMutation.mutate(id)}
        loading={approveMutation.isPending}
      />
    </div>
  );
};

function timeToMinutes(hm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

export default PublishPage;
