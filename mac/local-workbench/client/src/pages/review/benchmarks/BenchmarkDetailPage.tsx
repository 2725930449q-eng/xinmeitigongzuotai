import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ArrowLeft,
  Plus,
  RefreshCw,
  Play,
  Heart,
  MessageSquare,
  Flame,
  Trash2,
  Pencil,
  ArrowUpRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatNumber } from '../types';
import { EmptyHint, GradientAvatar, ReviewShell, SectionCard, StatCard } from '../ui';
import {
  createBenchmarkWork,
  getBenchmark,
  removeBenchmarkWork,
  updateBenchmarkWork,
} from '@client/src/api/benchmarks';
import { extractErrorMessage } from '@client/src/utils/error-message';
import {
  BENCHMARK_PLATFORM_LABELS,
  type BenchmarkPlatform,
  type BenchmarkWork,
} from '@shared/api.interface';
import { cn } from '@client/src/lib/utils';

const PLATFORM_TONE: Record<BenchmarkPlatform, string> = {
  douyin: 'tag-blush',
  shipinhao: 'tag-mint',
  xiaohongshu: 'tag-peach',
  bilibili: 'tag-blue',
};

const EMPTY_WORK = {
  title: '',
  publishedAt: '',
  plays: '',
  likes: '',
  comments: '',
  shares: '',
  collects: '',
  durationSeconds: '',
  url: '',
  tags: '',
  hook: '',
  summary: '',
  isHighPerformance: false,
  note: '',
};

const BenchmarkDetailPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<BenchmarkWork | null>(null);
  const [workOpen, setWorkOpen] = useState(false);
  const [editingWork, setEditingWork] = useState<BenchmarkWork | null>(null);
  const [deletingWork, setDeletingWork] = useState<BenchmarkWork | null>(null);
  const [form, setForm] = useState({ ...EMPTY_WORK });
  const [filter, setFilter] = useState<'all' | 'high'>('all');

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['benchmark', id],
    queryFn: () => getBenchmark(id as string),
    enabled: !!id,
    refetchInterval: 60000,
  });

  const account = data?.account;
  const works = data?.works ?? [];
  const highWorks = works.filter((w) => w.isHighPerformance);
  const avgPlays = works.length ? Math.round(works.reduce((s, w) => s + w.plays, 0) / works.length) : 0;
  const hitCount = highWorks.length || works.filter((w) => w.plays > avgPlays).length;
  const visibleWorks = filter === 'high' ? highWorks : works;

  const openCreateWork = () => {
    setEditingWork(null);
    setForm({ ...EMPTY_WORK });
    setWorkOpen(true);
  };
  const openEditWork = (work: BenchmarkWork) => {
    setEditingWork(work);
    setForm({
      title: work.title,
      publishedAt: work.publishedAt ? work.publishedAt.slice(0, 10) : '',
      plays: work.plays ? String(work.plays) : '',
      likes: work.likes ? String(work.likes) : '',
      comments: work.comments ? String(work.comments) : '',
      shares: work.shares ? String(work.shares) : '',
      collects: work.collects ? String(work.collects) : '',
      durationSeconds: work.durationSeconds ? String(work.durationSeconds) : '',
      url: work.url,
      tags: (work.tags ?? []).join(' '),
      hook: work.hook,
      summary: work.summary,
      isHighPerformance: work.isHighPerformance,
      note: work.note,
    });
    setWorkOpen(true);
  };

  const saveWorkMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        title: form.title.trim(),
        publishedAt: form.publishedAt || undefined,
        plays: Number(form.plays) || 0,
        likes: Number(form.likes) || 0,
        comments: Number(form.comments) || 0,
        shares: Number(form.shares) || 0,
        collects: Number(form.collects) || 0,
        durationSeconds: Number(form.durationSeconds) || 0,
        url: form.url.trim(),
        tags: form.tags
          .split(/[\s,，#]+/)
          .map((t) => t.trim())
          .filter(Boolean),
        hook: form.hook.trim(),
        summary: form.summary.trim(),
        isHighPerformance: form.isHighPerformance,
        note: form.note.trim(),
      };
      if (editingWork) return updateBenchmarkWork(editingWork.id, payload);
      return createBenchmarkWork(id as string, payload);
    },
    onSuccess: () => {
      toast.success(editingWork ? '作品已更新' : '已录入对标作品');
      setWorkOpen(false);
      setEditingWork(null);
      setForm({ ...EMPTY_WORK });
      void queryClient.invalidateQueries({ queryKey: ['benchmark', id] });
      void queryClient.invalidateQueries({ queryKey: ['benchmarks'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '保存失败，请检查填写内容')),
  });

  const toggleHighMutation = useMutation({
    mutationFn: (work: BenchmarkWork) => updateBenchmarkWork(work.id, { isHighPerformance: !work.isHighPerformance }),
    onSuccess: (updated) => {
      toast.success(updated.isHighPerformance ? '已标记为高表现作品，选题/脚本将优先参考' : '已取消高表现标记');
      void queryClient.invalidateQueries({ queryKey: ['benchmark', id] });
      void queryClient.invalidateQueries({ queryKey: ['benchmarks'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '操作失败')),
  });

  const removeWorkMutation = useMutation({
    mutationFn: (workId: string) => removeBenchmarkWork(workId),
    onSuccess: () => {
      toast.success('已删除作品');
      setDeletingWork(null);
      void queryClient.invalidateQueries({ queryKey: ['benchmark', id] });
      void queryClient.invalidateQueries({ queryKey: ['benchmarks'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '删除失败')),
  });

  if (isLoading) return (
    <ReviewShell>
      <div className="text-xs text-slate-500">正在加载对标账号…</div>
    </ReviewShell>
  );
  if (!account) return (
    <ReviewShell>
      <Button variant="ghost" size="sm" onClick={() => navigate('/review/benchmarks')}>
        <ArrowLeft className="mr-1 h-4 w-4" />
        返回
      </Button>
      <div className="text-sm text-slate-500">未找到该对标账号</div>
    </ReviewShell>
  );

  return (
    <ReviewShell>
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => navigate('/review/benchmarks')}>
          <ArrowLeft className="mr-1 h-4 w-4" />
          返回对标列表
        </Button>
        <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={isFetching ? 'mr-1 h-4 w-4 animate-spin' : 'mr-1 h-4 w-4'} />
          刷新
        </Button>
      </div>

      {/* 头部横幅 */}
      <div className="relative overflow-hidden rounded-2xl border border-[#ececf1] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
        <div className="pointer-events-none absolute -left-16 -top-16 h-48 w-48 rounded-full bg-[#7c5cfc]/10 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <GradientAvatar name={account.nickname} size={56} tone="violet" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-[#17171c]">{account.nickname}</h1>
                <span className={`tag-pill ${PLATFORM_TONE[account.platform] ?? 'tag-neutral'}`}>
                  {BENCHMARK_PLATFORM_LABELS[account.platform] ?? account.platform}
                </span>
                {account.industry && <span className="tag-pill tag-neutral">{account.industry}</span>}
                {!account.isActive && <span className="tag-pill tag-neutral">已停用（不参与创作参考）</span>}
              </div>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-400">{account.bio || '暂无简介'}</p>
              <p className="mt-1.5 text-[11px] text-slate-500">
                关联运营账号：{account.clientName ? `${account.clientName} / ` : ''}{account.accountName} · {formatNumber(account.followers)} 粉丝 · 已录 {account.worksRecorded} 条作品
              </p>
              {account.remark && <p className="mt-1 text-[11px] text-slate-500">备注：{account.remark}</p>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {account.profileUrl && (
              <a
                href={account.profileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#e9e9f0] bg-white px-3 text-xs font-medium text-[#43434f] hover:border-[#dcd4ff] hover:text-[#5b3df5]"
              >
                主页链接
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
            <Button size="sm" onClick={openCreateWork}>
              <Plus className="mr-1 h-4 w-4" />
              录入对标作品
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="已录作品" value={works.length} suffix="条" />
        <StatCard label="高表现作品" value={highWorks.length} suffix="条" />
        <StatCard label="平均播放" value={avgPlays} />
        <StatCard label="高于均值 / 标记高表现" value={hitCount} suffix="条" />
      </div>

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            对标作品
            <span className="tag-pill tag-neutral">{BENCHMARK_PLATFORM_LABELS[account.platform] ?? account.platform}</span>
          </span>
        }
        extra={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#e9e9f0] bg-[#fafafc] p-0.5">
              {([['all', '全部'], ['high', '仅高表现']] as Array<['all' | 'high', string]>).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11px]',
                    filter === key ? 'bg-white font-medium text-[#5b3df5] shadow-sm' : 'text-slate-500',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500">共 {visibleWorks.length} 条</span>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visibleWorks.map((work) => (
            <div
              key={work.id}
              role="button"
              tabIndex={0}
              onClick={() => setSelected(work)}
              onKeyDown={(e) => { if (e.key === 'Enter') setSelected(work); }}
              className={cn(
                'group relative cursor-pointer rounded-2xl border bg-white p-3.5 text-left transition hover:-translate-y-0.5 hover:shadow-lg',
                work.isHighPerformance ? 'border-[#f7d9a8] bg-[#fffaf2]' : 'border-[#ececf1]',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="line-clamp-2 text-sm font-medium text-[#17171c]">{work.title}</div>
                <button
                  type="button"
                  title={work.isHighPerformance ? '取消高表现标记' : '标记为高表现作品'}
                  onClick={(e) => { e.stopPropagation(); toggleHighMutation.mutate(work); }}
                  className={cn(
                    'shrink-0 rounded-md p-1.5 transition',
                    work.isHighPerformance
                      ? 'bg-[#fff1e0] text-[#d97706]'
                      : 'text-slate-500 hover:bg-[#f5f5f9] hover:text-[#d97706]',
                  )}
                >
                  <Flame className="h-4 w-4" />
                </button>
              </div>
              {work.hook && (
                <p className="mt-1.5 line-clamp-1 text-[11px] text-[#5b3df5]">钩子：{work.hook}</p>
              )}
              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
                {work.summary || work.note || '暂无要点'}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#43434f]">
                <span className="flex items-center gap-1"><Play className="h-3 w-3" />{formatNumber(work.plays)}</span>
                <span className="flex items-center gap-1"><Heart className="h-3 w-3" />{formatNumber(work.likes)}</span>
                <span className="flex items-center gap-1"><MessageSquare className="h-3 w-3" />{formatNumber(work.comments)}</span>
                <span className="ml-auto text-slate-500">{work.publishedAt ? work.publishedAt.slice(5, 10) : '未填日期'}</span>
              </div>
              {(work.tags ?? []).length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {(work.tags ?? []).slice(0, 4).map((tag) => (
                    <span key={tag} className="tag-pill tag-neutral">#{tag}</span>
                  ))}
                </div>
              )}
              <div className="mt-2 flex items-center justify-end gap-1 border-t border-[#f0f0f4] pt-2" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => openEditWork(work)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-[#f5f5f9] hover:text-[#5b3df5]"
                >
                  <Pencil className="h-3 w-3" />编辑
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingWork(work)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-[#fff1f2] hover:text-[#e11d48]"
                >
                  <Trash2 className="h-3 w-3" />删除
                </button>
              </div>
            </div>
          ))}
        </div>
        {visibleWorks.length === 0 && (
          <EmptyHint>
            {works.length === 0
              ? '还没有录入对标作品。点右上角「录入对标作品」手动填写公开作品数据，并可将表现突出的作品标记为高表现（选题/脚本会优先参考）。'
              : '还没有标记为高表现的作品，点击作品卡片右上角火焰图标即可标记。'}
          </EmptyHint>
        )}
      </SectionCard>

      {/* 录入 / 编辑作品 */}
      <Dialog open={workOpen} onOpenChange={(v) => { setWorkOpen(v); if (!v) { setEditingWork(null); setForm({ ...EMPTY_WORK }); } }}>
        <DialogContent className="max-h-[86vh] max-w-[640px] overflow-y-auto border-[#ececf1] bg-white text-[#17171c]">
          <DialogHeader>
            <DialogTitle>{editingWork ? '编辑对标作品' : '录入对标作品'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label className="text-[12.5px]">作品标题 *</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="h-9 border-[#e9e9f0] text-[12.5px]" placeholder="对标作品标题" />
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">发布时间</Label>
                <Input type="date" value={form.publishedAt} onChange={(e) => setForm({ ...form, publishedAt: e.target.value })} className="h-9 border-[#e9e9f0] text-[12.5px]" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">作品链接</Label>
                <Input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} className="h-9 border-[#e9e9f0] text-[12.5px]" placeholder="可选" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {([
                ['plays', '播放'],
                ['likes', '点赞'],
                ['comments', '评论'],
                ['shares', '转发'],
                ['collects', '收藏'],
              ] as Array<[keyof typeof EMPTY_WORK, string]>).map(([key, label]) => (
                <div key={key} className="space-y-1.5">
                  <Label className="text-[12.5px]">{label}</Label>
                  <Input
                    type="number"
                    min={0}
                    value={String(form[key] ?? '')}
                    onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                    className="h-9 border-[#e9e9f0] text-[12.5px]"
                  />
                </div>
              ))}
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">时长（秒）</Label>
                <Input type="number" min={0} value={form.durationSeconds} onChange={(e) => setForm({ ...form, durationSeconds: e.target.value })} className="h-9 border-[#e9e9f0] text-[12.5px]" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">话题标签（空格分隔）</Label>
                <Input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} className="h-9 border-[#e9e9f0] text-[12.5px]" placeholder="如：餐饮 避坑 干货" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px]">开头钩子</Label>
              <Input value={form.hook} onChange={(e) => setForm({ ...form, hook: e.target.value })} className="h-9 border-[#e9e9f0] text-[12.5px]" placeholder="作品开头第一句 / 前 3 秒抓人的点" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px]">内容要点 / 结构拆解</Label>
              <Textarea rows={3} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} className="border-[#e9e9f0] text-[12.5px]" placeholder="作品讲了什么、结构怎么走、为什么表现好（只写参考，不照搬）" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px]">备注</Label>
              <Textarea rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className="border-[#e9e9f0] text-[12.5px]" placeholder="可选" />
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#f7d9a8] bg-[#fffaf2] px-3 py-2.5 text-[12.5px] text-[#43434f]">
              <input
                type="checkbox"
                checked={form.isHighPerformance}
                onChange={(e) => setForm({ ...form, isHighPerformance: e.target.checked })}
                className="h-4 w-4 accent-[#d97706]"
              />
              <Flame className="h-4 w-4 text-[#d97706]" />
              标记为高表现作品（选题 / 脚本创作时优先参考）
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setWorkOpen(false); setEditingWork(null); setForm({ ...EMPTY_WORK }); }}>取消</Button>
            <Button disabled={!form.title.trim() || saveWorkMutation.isPending} onClick={() => saveWorkMutation.mutate()}>
              {saveWorkMutation.isPending ? '保存中…' : editingWork ? '保存修改' : '保存作品'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 作品详情 */}
      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-[680px] border-[#ececf1] bg-white text-[#17171c]">
          <DialogHeader>
            <DialogTitle className="text-base">{selected?.title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              {selected?.isHighPerformance && (
                <span className="tag-pill tag-peach">高表现作品</span>
              )}
              {(selected?.tags ?? []).map((tag) => (
                <span key={tag} className="tag-pill tag-neutral">#{tag}</span>
              ))}
            </div>
            {selected?.hook && (
              <div className="rounded-xl border border-[#e6e0ff] bg-[#f6f3ff] p-3 text-[13px] text-[#43434f]">
                <div className="mb-1 text-[11px] font-medium text-[#5b3df5]">开头钩子</div>
                {selected.hook}
              </div>
            )}
            <p className="whitespace-pre-wrap rounded-xl border border-[#ececf1] bg-[#fafafc] p-3 text-[13px] leading-relaxed text-[#43434f]">
              {selected?.summary || '（未填写内容要点）'}
            </p>
            <div className="grid grid-cols-5 gap-3">
              <StatCard label="播放" value={selected?.plays ?? 0} />
              <StatCard label="点赞" value={selected?.likes ?? 0} />
              <StatCard label="评论" value={selected?.comments ?? 0} />
              <StatCard label="转发" value={selected?.shares ?? 0} />
              <StatCard label="收藏" value={selected?.collects ?? 0} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                发布时间 {selected?.publishedAt ? selected.publishedAt.slice(0, 16).replace('T', ' ') : '未填写'}
                {selected?.durationSeconds ? ` · 时长 ${selected.durationSeconds} 秒` : ''}
              </span>
              {selected?.url && (
                <a href={selected.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[#5b3df5] hover:underline">
                  查看作品链接 <ArrowUpRight className="h-3 w-3" />
                </a>
              )}
            </div>
            {selected?.note && <p className="text-xs text-slate-500">备注：{selected.note}</p>}
            <div className="flex items-center justify-end gap-2 border-t border-[#f0f0f4] pt-3">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => { if (selected) { setSelected(null); openEditWork(selected); } }}
              >
                <Pencil className="mr-1 h-3.5 w-3.5" />编辑
              </Button>
              <Button size="sm" onClick={() => { if (selected) { setSelected(null); toggleHighMutation.mutate(selected); } }}>
                <Flame className="mr-1 h-3.5 w-3.5" />
                {selected?.isHighPerformance ? '取消高表现' : '标记高表现'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 删除作品确认 */}
      <Dialog open={!!deletingWork} onOpenChange={(v) => !v && setDeletingWork(null)}>
        <DialogContent className="max-w-[440px] border-[#ececf1] bg-white text-[#17171c]">
          <DialogHeader>
            <DialogTitle>删除对标作品</DialogTitle>
          </DialogHeader>
          <p className="text-[13px] leading-relaxed text-[#43434f]">
            确定删除作品「{deletingWork?.title}」吗？删除后不再参与选题/脚本参考。
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeletingWork(null)}>取消</Button>
            <Button
              disabled={removeWorkMutation.isPending}
              className="bg-[#e11d48] hover:bg-[#be123c]"
              onClick={() => deletingWork && removeWorkMutation.mutate(deletingWork.id)}
            >
              {removeWorkMutation.isPending ? '删除中…' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ReviewShell>
  );
};

export default BenchmarkDetailPage;
