import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  TrendingUp,
  Users,
  Sparkles,
  Lightbulb,
  FileText,
  Trash2,
  RotateCw,
  Play,
  ThumbsUp,
  Flame,
  Zap,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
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
import { ScrollArea } from '@client/src/components/ui/scroll-area';
import * as reviewsApi from '@client/src/api/reviews';
import type { Review } from '@shared/api.interface';
import { logger } from '@lark-apaas/client-toolkit/logger';

// ========== 状态配置 ==========
const REVIEW_STATUSES = ['draft', 'generated', 'confirmed'] as const;
type ReviewStatus = (typeof REVIEW_STATUSES)[number];

const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  draft: '草稿',
  generated: '已生成',
  confirmed: '已确认',
};

const REVIEW_STATUS_COLORS: Record<ReviewStatus, string> = {
  draft: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  generated: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  confirmed: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
};

const StatusBadge: React.FC<{ review: Review }> = ({ review }) => {
  const status: ReviewStatus = review.aiGenerated ? 'generated' : 'draft';
  return (
    <Badge variant="outline" className={REVIEW_STATUS_COLORS[status]}>
      {REVIEW_STATUS_LABELS[status]}
    </Badge>
  );
};

// ========== 指标卡组件 ==========
interface MetricCardProps {
  title: string;
  value: string | number;
  icon: React.ReactNode;
  accent?: string;
  trend?: string;
}

const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  icon,
  accent = 'text-primary',
  trend,
}) => (
  <Card>
    <CardContent className="p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-muted-foreground mb-1">{title}</p>
          <p className="text-2xl font-bold text-foreground">{value}</p>
          {trend && (
            <p className="text-xs text-emerald-400 mt-1 flex items-center gap-1">
              <TrendingUp size={12} /> {trend}
            </p>
          )}
        </div>
        <div className={`p-2.5 rounded-lg bg-primary/10 ${accent}`}>{icon}</div>
      </div>
    </CardContent>
  </Card>
);

// ========== 洞察/建议项 ==========
const InsightItem: React.FC<{ text: string; index: number }> = ({
  text,
  index,
}) => (
  <div className="flex gap-3 p-3 rounded-lg bg-background/50 border border-border/50">
    <div className="flex-shrink-0 w-6 h-6 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs font-bold">
      {index + 1}
    </div>
    <p className="text-sm text-foreground leading-relaxed">{text}</p>
  </div>
);

const SuggestionItem: React.FC<{ text: string; index: number }> = ({
  text,
  index,
}) => (
  <div className="flex gap-3 p-3 rounded-lg bg-background/50 border border-border/50">
    <div className="flex-shrink-0 w-6 h-6 rounded-full bg-violet-500/20 text-violet-400 flex items-center justify-center">
      <Lightbulb size={12} />
    </div>
    <p className="text-sm text-foreground leading-relaxed">{text}</p>
  </div>
);

// ========== AI生成弹窗 ==========
interface GenerateFormProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onGenerate: (data: {
    accountId: string;
    period: string;
    startDate: string;
    endDate: string;
  }) => void;
  loading?: boolean;
  accounts: { id: string; name: string }[];
}

const GenerateDialog: React.FC<GenerateFormProps> = ({
  open,
  onOpenChange,
  onGenerate,
  loading,
  accounts,
}) => {
  const [accountId, setAccountId] = useState('');
  const [period, setPeriod] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  React.useEffect(() => {
    if (open) {
      if (accounts.length > 0 && !accountId) {
        setAccountId(accounts[0].id);
      }
    }
  }, [open, accounts]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountId || !period || !startDate || !endDate) return;
    onGenerate({ accountId, period, startDate, endDate });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles size={18} className="text-violet-400" />
            AI 生成复盘
          </DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="py-12 flex flex-col items-center gap-4">
            <div className="relative">
              <div className="w-16 h-16 rounded-full bg-violet-500/20 flex items-center justify-center">
                <Bot size={32} className="text-violet-400" />
              </div>
              <div className="absolute inset-0 rounded-full border-2 border-violet-500/30 border-t-violet-400 animate-spin" />
            </div>
            <p className="text-foreground font-medium">AI 正在生成复盘报告</p>
            <p className="text-sm text-muted-foreground">
              正在分析发布数据、提炼洞察与建议...
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>选择账号</Label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择账号" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>周期名称</Label>
              <Input
                placeholder="如：2026年第43周"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>开始日期</Label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>结束日期</Label>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  取消
                </Button>
              </DialogClose>
              <Button type="submit">
                <Sparkles size={14} />
                开始生成
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

// ========== 列表项 ==========
interface ReviewListItemProps {
  review: Review;
  active: boolean;
  onClick: () => void;
}

const ReviewListItem: React.FC<ReviewListItemProps> = ({
  review,
  active,
  onClick,
}) => {
  const data = review.dataAnalysis;
  return (
    <div
      onClick={onClick}
      className={`p-3 rounded-lg cursor-pointer transition-colors border ${
        active
          ? 'bg-primary/10 border-primary/40'
          : 'bg-card/50 border-card-border hover:bg-accent/50'
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="font-medium text-foreground text-sm truncate">
          {review.period}
        </div>
        <StatusBadge review={review} />
      </div>
      <div className="text-xs text-muted-foreground mb-2">
        {review.accountName}
      </div>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <FileText size={11} /> {data?.contentCount || 0}条
        </span>
        <span className="flex items-center gap-1 text-amber-400">
          <Flame size={11} /> {data?.hitCount || 0}爆款
        </span>
        {review.aiGenerated && (
          <Badge
            variant="outline"
            className="text-[10px] px-1.5 py-0 bg-violet-500/10 text-violet-300 border-violet-500/30 h-5"
          >
            <Sparkles size={10} className="mr-0.5" />
            AI生成
          </Badge>
        )}
      </div>
    </div>
  );
};

// ========== 详情面板 ==========
interface ReviewDetailProps {
  review: Review | null;
  onRegenerate: () => void;
  onDelete: () => void;
}

const ReviewDetail: React.FC<ReviewDetailProps> = ({
  review,
  onRegenerate,
  onDelete,
}) => {
  if (!review) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground">
        <div className="text-center">
          <FileText size={48} className="mx-auto mb-4 opacity-30" />
          <p>选择左侧复盘记录查看详情</p>
        </div>
      </div>
    );
  }

  const data = review.dataAnalysis;
  const hitRate =
    data?.contentCount > 0
      ? ((data.hitCount / data.contentCount) * 100).toFixed(1) + '%'
      : '-';

  return (
    <ScrollArea className="h-full">
      <div className="p-6 space-y-6">
        {/* 顶部 */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h2 className="text-xl font-bold text-foreground">
                {review.period}
              </h2>
              <StatusBadge review={review} />
              {review.aiGenerated && (
                <Badge
                  variant="outline"
                  className="bg-violet-500/10 text-violet-300 border-violet-500/30"
                >
                  <Sparkles size={12} className="mr-1" />
                  AI生成
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              账号：{review.accountName}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onRegenerate}>
              <RotateCw size={14} />
              重新生成
            </Button>
            <Button variant="destructive" size="sm" onClick={onDelete}>
              <Trash2 size={14} />
              删除
            </Button>
          </div>
        </div>

        {/* 数据概览 */}
        <div>
          <h3 className="text-base font-semibold text-foreground mb-3">
            数据概览
          </h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              title="发布内容数"
              value={data?.contentCount ?? 0}
              icon={<FileText size={18} />}
              accent="text-blue-400"
            />
            <MetricCard
              title="总播放量"
              value={
                data?.totalViews ? data.totalViews.toLocaleString() : 0
              }
              icon={<Play size={18} />}
              accent="text-sky-400"
            />
            <MetricCard
              title="总点赞量"
              value={data?.totalLikes ? data.totalLikes.toLocaleString() : 0}
              icon={<ThumbsUp size={18} />}
              accent="text-pink-400"
            />
            <MetricCard
              title="涨粉数"
              value={data?.followersGained ?? 0}
              icon={<Users size={18} />}
              accent="text-emerald-400"
            />
          </div>
        </div>

        {/* 数据详情 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">数据详情</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">完播率</p>
                <p className="text-lg font-bold text-foreground">
                  {data?.avgCompletionRate !== undefined
                    ? (data.avgCompletionRate * 100).toFixed(1) + '%'
                    : '-'}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">评论数</p>
                <p className="text-lg font-bold text-foreground">
                  {data?.totalComments ?? 0}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">分享数</p>
                <p className="text-lg font-bold text-foreground">
                  {data?.totalShares ?? 0}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">爆款率</p>
                <p className="text-lg font-bold text-amber-400">{hitRate}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 核心洞察 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Zap size={16} className="text-amber-400" />
              核心洞察
            </CardTitle>
          </CardHeader>
          <CardContent>
            {review.insights && review.insights.length > 0 ? (
              <div className="space-y-2">
                {review.insights.map((insight, idx) => (
                  <InsightItem key={idx} text={insight} index={idx} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">暂无洞察数据</p>
            )}
          </CardContent>
        </Card>

        {/* 优化建议 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Lightbulb size={16} className="text-violet-400" />
              迭代建议
            </CardTitle>
          </CardHeader>
          <CardContent>
            {review.suggestions && review.suggestions.length > 0 ? (
              <div className="space-y-2">
                {review.suggestions.map((s, idx) => (
                  <SuggestionItem key={idx} text={s} index={idx} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">暂无建议数据</p>
            )}
          </CardContent>
        </Card>

        {/* 总结 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <FileText size={16} className="text-primary" />
              总结
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">
              {review.summary || '暂无总结'}
            </p>
          </CardContent>
        </Card>
      </div>
    </ScrollArea>
  );
};

// ========== 主页面 ==========
const ReviewPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [accountFilter, setAccountFilter] = useState<string>('');
  const [periodFilter, setPeriodFilter] = useState<string>('');
  const [generateOpen, setGenerateOpen] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['reviews', { accountFilter, periodFilter }],
    queryFn: () =>
      reviewsApi.getList({
        pageSize: 100,
        accountId: accountFilter || undefined,
        period: periodFilter || undefined,
      }),
  });

  const reviews = data?.items ?? [];

  // 账号列表
  const accounts = useMemo(() => {
    const map = new Map<string, string>();
    reviews.forEach((r) => {
      map.set(r.accountId, r.accountName);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [reviews]);

  const selectedReview = useMemo(
    () => reviews.find((r) => r.id === selectedId) || null,
    [reviews, selectedId]
  );

  // 默认选中第一个
  React.useEffect(() => {
    if (!selectedId && reviews.length > 0) {
      setSelectedId(reviews[0].id);
    }
  }, [reviews, selectedId]);

  const generateMutation = useMutation({
    mutationFn: (data: {
      accountId: string;
      period: string;
      startDate: string;
      endDate: string;
    }) => reviewsApi.generate(data),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      setGenerateOpen(false);
      setSelectedId(res.review.id);
    },
    onError: (error) => logger.error('生成复盘失败', error),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => reviewsApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      setDeleteConfirmId(null);
      setSelectedId(null);
    },
    onError: (error) => logger.error('删除复盘失败', error),
  });

  const handleGenerate = (data: {
    accountId: string;
    period: string;
    startDate: string;
    endDate: string;
  }) => {
    generateMutation.mutate(data);
  };

  return (
    <div className="h-full min-h-0 p-0">
      <div className="flex h-full min-w-0">
        {/* 左侧列表 */}
        <div className="w-80 shrink-0 border-r border-border flex flex-col bg-card/30">
          <div className="p-4 border-b border-border">
            <h1 className="text-xl font-bold text-foreground mb-1">复盘迭代</h1>
            <p className="text-xs text-muted-foreground">
              AI 基于已录入指标分析；缺失数据不能当成零，历史指标来源需人工核实。
            </p>
          </div>

          <div className="p-4 space-y-3 border-b border-border">
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">账号筛选</Label>
              <Select
                value={accountFilter}
                onValueChange={setAccountFilter}
              >
                <SelectTrigger size="sm">
                  <SelectValue placeholder="全部账号" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部账号</SelectItem>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">周期筛选</Label>
              <Input
                placeholder="输入周期关键词"
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="h-8 text-sm"
              />
            </div>
            <Button
              className="w-full"
              onClick={() => setGenerateOpen(true)}
              disabled={accounts.length === 0}
            >
              <Sparkles size={14} />
              AI 生成复盘
            </Button>
          </div>

          <ScrollArea className="flex-1 p-3">
            <div className="space-y-2">
              {isLoading ? (
                <div className="text-center py-8 text-muted-foreground text-sm">
                  加载中...
                </div>
              ) : reviews.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground text-sm">
                  暂无复盘记录
                </div>
              ) : (
                reviews.map((review) => (
                  <ReviewListItem
                    key={review.id}
                    review={review}
                    active={review.id === selectedId}
                    onClick={() => setSelectedId(review.id)}
                  />
                ))
              )}
            </div>
          </ScrollArea>
        </div>

        {/* 右侧详情 */}
        <div className="flex-1 overflow-hidden">
          <ReviewDetail
            review={selectedReview}
            onRegenerate={() => {
              if (selectedReview) {
                // 重新生成 - 使用相同账号和周期
                generateMutation.mutate({
                  accountId: selectedReview.accountId,
                  period: selectedReview.period,
                  startDate: '2026-01-01',
                  endDate: '2026-12-31',
                });
              }
            }}
            onDelete={() => {
              if (selectedReview) {
                setDeleteConfirmId(selectedReview.id);
              }
            }}
          />
        </div>
      </div>

      {/* 生成弹窗 */}
      <GenerateDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        onGenerate={handleGenerate}
        loading={generateMutation.isPending}
        accounts={accounts}
      />

      {/* 删除确认 */}
      <AlertDialog
        open={!!deleteConfirmId}
        onOpenChange={(v) => !v && setDeleteConfirmId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除复盘</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除这条复盘记录吗？删除后无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteConfirmId) {
                  deleteMutation.mutate(deleteConfirmId);
                }
              }}
              className="bg-destructive hover:bg-destructive/90"
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default ReviewPage;
