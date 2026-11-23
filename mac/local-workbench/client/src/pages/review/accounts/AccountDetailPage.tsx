import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  ArrowLeft,
  DownloadCloud,
  RefreshCw,
  Play,
  Heart,
  MessageSquare,
  Link2,
  Link2Off,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  getAccountDetail,
  collectLocal,
  collectLocalStatus,
  listAccountPosts,
  listLocalJobs,
  listTopicOptions,
  linkPostTopic,
  type CollectedPost,
} from '@client/src/api/review-accounts';
import {
  CoverPlaceholder,
  GradientAvatar,
  PlatformPill,
  SectionCard,
  StatCard,
  EmptyHint,
  ReviewShell,
} from '../ui';
import { PLATFORM_LABEL, formatNumber, type ReviewPlatform } from '../types';

type Range = 'day' | 'week' | 'month' | 'all';

const RANGE_MS: Record<Range, number> = {
  day: 24 * 3600 * 1000,
  week: 7 * 24 * 3600 * 1000,
  month: 30 * 24 * 3600 * 1000,
  all: Number.MAX_SAFE_INTEGER,
};

const fmtDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const AccountDetailPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [range, setRange] = useState<Range>('week');
  const [platform, setPlatform] = useState<ReviewPlatform>('douyin');
  const [selected, setSelected] = useState<CollectedPost | null>(null);
  const [linkTarget, setLinkTarget] = useState<CollectedPost | null>(null);
  const [topicKeyword, setTopicKeyword] = useState('');

  const [collectOpen, setCollectOpen] = useState(false);
  const [collectMode, setCollectMode] = useState<'full' | 'refresh'>('full');
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [rangeStart, setRangeStart] = useState(fmtDate(monthStart));
  const [rangeEnd, setRangeEnd] = useState(fmtDate(now));

  const { data, isLoading } = useQuery({
    queryKey: ['review-account-detail', id],
    queryFn: () => getAccountDetail(id as string),
    enabled: !!id,
  });

  const postsQuery = useQuery({
    queryKey: ['review-account-posts', id, platform],
    queryFn: () => listAccountPosts(id as string, platform),
    enabled: !!id,
  });

  const jobsQuery = useQuery({
    queryKey: ['review-collect-jobs', id],
    queryFn: () => listLocalJobs(id as string),
    enabled: !!id,
    refetchInterval: 5000,
  });

  const collectMutation = useMutation({
    mutationFn: () =>
      collectLocal(id as string, platform, {
        mode: collectMode,
        startDate: rangeStart || undefined,
        endDate: rangeEnd || undefined,
      }),
    onSuccess: async (result) => {
      setCollectOpen(false);
      toast.info('已提交采集任务，正在打开浏览器抓取…');
      for (let i = 0; i < 60; i += 1) {
        await new Promise((r) => setTimeout(r, 3000));
        const job = await collectLocalStatus(id as string, result.jobId);
        if (job.status === 'success') {
          toast.success(`采集完成：新增 ${job.postsAdded} 条，更新 ${job.postsUpdated} 条`);
          void queryClient.invalidateQueries({ queryKey: ['review-account-posts'] });
          void queryClient.invalidateQueries({ queryKey: ['review-collect-jobs'] });
          return;
        }
        if (job.status === 'failed') {
          toast.error(`采集失败：${job.message}`);
          return;
        }
      }
      toast.error('采集超时，请稍后刷新查看记录');
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : '采集失败');
    },
  });

  const topicsQuery = useQuery({
    queryKey: ['review-topic-options', id],
    queryFn: () => listTopicOptions(id as string),
    enabled: !!id && !!linkTarget,
  });

  const linkMutation = useMutation({
    mutationFn: ({ postId, topicId }: { postId: string; topicId: string | null }) =>
      linkPostTopic(id as string, postId, topicId),
    onSuccess: () => {
      toast.success('已更新关联');
      setLinkTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['review-account-posts'] });
    },
    onError: () => toast.error('关联失败'),
  });

  const posts = postsQuery.data?.items ?? [];

  const scoped = useMemo(() => {
    if (range === 'all') return posts;
    const since = Date.now() - RANGE_MS[range];
    return posts.filter(
      (p) => p.publishedAt && new Date(p.publishedAt).getTime() >= since,
    );
  }, [posts, range]);

  const totals = useMemo(
    () => ({
      plays: scoped.reduce((s, p) => s + p.plays, 0),
      likes: scoped.reduce((s, p) => s + p.likes, 0),
      comments: scoped.reduce((s, p) => s + p.comments, 0),
    }),
    [scoped],
  );

  if (isLoading) {
    return (
      <ReviewShell>
        <div className="text-sm text-slate-400">加载中…</div>
      </ReviewShell>
    );
  }

  if (!data) {
    return (
      <ReviewShell>
        <div className="text-sm text-slate-400">未找到该账号</div>
      </ReviewShell>
    );
  }

  const account = data.account;
  const bindings = data.bindings;
  const currentBinding = bindings.find((b) => b.platform === platform);
  const canCollect = Boolean(currentBinding);

  return (
    <ReviewShell>
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate('/review/accounts')}>
          <ArrowLeft className="mr-1 h-4 w-4" />
          返回
        </Button>
      </div>

      {/* 账号横幅 */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950/40 p-5">
        <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-blue-500/10 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <GradientAvatar name={account.accountName} size={56} tone="blue" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-50">
                  {account.accountName}
                </h1>
                <PlatformPill platform={platform} size="md" />
              </div>
              <p className="mt-1 text-xs text-slate-400">{account.clientName ?? '未归属客户'}</p>
              <p className="mt-1 text-[11px] text-slate-500">
                {account.contentCategory || '未填垂类'}
                {currentBinding?.followers ? ` · ${formatNumber(currentBinding.followers)} 粉丝` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-2 flex rounded-xl border border-slate-800 bg-slate-950/60 p-1">
              {(['douyin', 'shipinhao'] as ReviewPlatform[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={
                    platform === p
                      ? 'rounded-lg bg-blue-500/20 px-3 py-1.5 text-xs font-medium text-blue-200'
                      : 'px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200'
                  }
                >
                  {PLATFORM_LABEL[p]}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={!canCollect || collectMutation.isPending}
              onClick={() => {
                setCollectMode('full');
                setCollectOpen(true);
              }}
            >
              <DownloadCloud
                className={collectMutation.isPending ? 'mr-1 h-4 w-4 animate-pulse' : 'mr-1 h-4 w-4'}
              />
              作品更新
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!canCollect || collectMutation.isPending}
              onClick={() => {
                setCollectMode('refresh');
                setCollectOpen(true);
              }}
            >
              <RefreshCw className="mr-1 h-4 w-4" />
              数据更新
            </Button>
          </div>
        </div>
      </div>

      {/* 平台绑定 */}
      <SectionCard
        title="平台绑定"
        extra={<span className="text-[11px] text-slate-500">{bindings.length} 个平台</span>}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {(['douyin', 'shipinhao'] as ReviewPlatform[]).map((p) => {
            const row = bindings.find((b) => b.platform === p);
            return (
              <div key={p} className="rounded-xl border border-slate-800 bg-slate-950/40 px-3 py-3">
                <div className="flex items-center justify-between">
                  <PlatformPill platform={p} />
                  {row?.followers ? (
                    <span className="text-xs tabular-nums text-slate-300">
                      {formatNumber(row.followers)} 粉
                    </span>
                  ) : (
                    <Badge variant="secondary" className="bg-slate-800 text-[10px] text-slate-400">
                      待采集
                    </Badge>
                  )}
                </div>
                <div className="mt-2 break-all text-xs text-slate-400">
                  {row?.profileUrl ?? '未绑定'}
                </div>
              </div>
            );
          })}
        </div>

      </SectionCard>

      {/* 指标 */}
      <div className="space-y-3">
        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/60 p-1">
          {(
            [
              ['day', '今日'],
              ['week', '本周'],
              ['month', '本月'],
              ['all', '全部'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setRange(value)}
              className={
                range === value
                  ? 'rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-medium text-slate-100'
                  : 'px-4 py-1.5 text-xs text-slate-400 hover:text-slate-200'
              }
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="播放量" value={totals.plays} icon={<Play className="h-4 w-4" />} />
          <StatCard label="点赞" value={totals.likes} icon={<Heart className="h-4 w-4" />} tone="violet" />
          <StatCard
            label="评论"
            value={totals.comments}
            icon={<MessageSquare className="h-4 w-4" />}
            tone="emerald"
          />
          <StatCard label="作品数" value={scoped.length} suffix="条" tone="amber" />
        </div>
      </div>

      {/* 采集记录 */}
      {(jobsQuery.data?.items?.length ?? 0) > 0 && (
        <SectionCard
          title="采集记录"
          extra={<span className="text-[11px] text-slate-500">最近 20 次</span>}
        >
          <div className="space-y-2">
            {(jobsQuery.data?.items ?? []).slice(0, 8).map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span
                    className={
                      job.status === 'success'
                        ? 'text-emerald-300'
                        : job.status === 'running'
                          ? 'text-blue-300'
                          : job.status === 'pending'
                            ? 'text-amber-300'
                            : 'text-rose-300'
                    }
                  >
                    {job.status === 'success'
                      ? '✅'
                      : job.status === 'running'
                        ? '⏳'
                        : job.status === 'pending'
                          ? '🕒'
                          : '❌'}
                  </span>
                  <span className="text-slate-400">{job.startedAt.slice(5, 16).replace('T', ' ')}</span>
                  <span className="text-slate-500">
                    {job.mode === 'refresh' ? '数据更新' : '作品更新'} · {job.rangeStart ?? '不限'} ~{' '}
                    {job.rangeEnd ?? '不限'}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-slate-300">
                  <span>新增 {job.postsAdded}</span>
                  <span className="text-slate-500">更新 {job.postsUpdated}</span>
                  {job.message && (
                    <span className="max-w-[240px] truncate text-slate-500">{job.message}</span>
                  )}
                  {job.logs?.length > 0 && (
                    <details className="text-slate-500">
                      <summary className="cursor-pointer select-none hover:text-slate-300">
                        日志
                      </summary>
                      <div className="mt-2 space-y-1 rounded-lg bg-slate-950/60 p-2 font-mono text-[11px] leading-relaxed">
                        {job.logs.map((line, i) => (
                          <div key={`${line.at}-${i}`}>
                            <span className="text-slate-600">{line.at.slice(11, 19)}</span>{' '}
                            <span className="text-blue-300">[{line.phase}]</span>{' '}
                            <span className="text-slate-300">{line.message}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* 作品 */}
      <SectionCard
        title={`${range === 'all' ? '全部' : range === 'month' ? '本月' : range === 'week' ? '本周' : '今日'}作品 · ${PLATFORM_LABEL[platform]}`}
        extra={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => postsQuery.refetch()}
            disabled={postsQuery.isFetching}
          >
            <RefreshCw className={postsQuery.isFetching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
          </Button>
        }
      >
        {scoped.length === 0 ? (
          <EmptyHint>
            {currentBinding
              ? '还没有采集到作品。点上方「作品更新」拉取该平台数据。'
              : `该账号还没有绑定${PLATFORM_LABEL[platform]}。`}
          </EmptyHint>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {scoped.map((post) => (
              <button
                key={post.id}
                type="button"
                onClick={() => setSelected(post)}
                className="group overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60 text-left transition hover:-translate-y-0.5 hover:border-blue-500/40 hover:shadow-lg hover:shadow-blue-950/20"
              >
                <div className="p-2">
                  {post.coverUrl ? (
                    <img
                      src={post.coverUrl}
                      alt=""
                      className="aspect-[3/4] w-full rounded-xl object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <CoverPlaceholder seed={post.id} />
                  )}
                </div>
                <div className="px-3 pb-3">
                  <div className="line-clamp-2 text-[13px] font-medium leading-snug text-slate-100">
                    {post.title || '（无标题）'}
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-400">
                    <span className="flex items-center gap-1">
                      <Play className="h-3 w-3" />
                      {formatNumber(post.plays)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Heart className="h-3 w-3" />
                      {formatNumber(post.likes)}
                    </span>
                    <span className="flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" />
                      {formatNumber(post.comments)}
                    </span>
                    <span className="ml-auto text-slate-500">
                      {post.publishedAt?.slice(5, 10) ?? ''}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant="secondary"
                      className={
                        post.publishStatus === 'scheduled'
                          ? 'bg-amber-500/15 text-[10px] text-amber-300'
                          : 'bg-emerald-500/15 text-[10px] text-emerald-300'
                      }
                    >
                      {post.publishStatus === 'scheduled' ? '定时发布中' : '已发布'}
                    </Badge>
                    {post.publishStatus === 'published' &&
                      post.plays === 0 &&
                      post.likes === 0 && (
                        <Badge
                          variant="secondary"
                          className="bg-blue-500/15 text-[10px] text-blue-200"
                          title="作品已发出但库里还没有互动数据，点「数据更新」拉取"
                        >
                          ⏰ 待更新数据
                        </Badge>
                      )}
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setLinkTarget(post);
                        setTopicKeyword('');
                      }}
                      className={
                        post.topicId
                          ? 'inline-flex items-center gap-1 rounded-md bg-blue-500/15 px-2 py-0.5 text-[10px] text-blue-200 hover:bg-blue-500/25'
                          : 'inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400 hover:bg-slate-700'
                      }
                    >
                      {post.topicId ? <Link2 className="h-3 w-3" /> : <Link2Off className="h-3 w-3" />}
                      {post.topicId ? (post.topicTitle || '已关联选题') : '关联选题'}
                    </button>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </SectionCard>

      {/* 采集弹窗 */}
      <Dialog open={collectOpen} onOpenChange={setCollectOpen}>
        <DialogContent className="border-slate-800 bg-slate-900 text-slate-100 sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>
              {collectMode === 'full' ? '作品更新（新增作品）' : '数据更新（刷新已有作品）'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-slate-400">
              {collectMode === 'full'
                ? '抓取所选时间段内的作品；工作台已有的只更新数字，不重复入库。'
                : '只刷新工作台已有作品的播放/点赞/评论，不新增作品。'}
              使用该账号的抖音登录态抓取，不消耗 API 费用。
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label>开始日期</Label>
                <Input type="date" value={rangeStart} onChange={(e) => setRangeStart(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label>结束日期</Label>
                <Input type="date" value={rangeEnd} onChange={(e) => setRangeEnd(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { label: '本月', from: -1 },
                { label: '近 7 天', from: 7 },
                { label: '近 30 天', from: 30 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const end = new Date();
                    const start =
                      preset.from === -1
                        ? new Date(end.getFullYear(), end.getMonth(), 1)
                        : new Date(end.getTime() - preset.from * 24 * 3600 * 1000);
                    setRangeStart(fmtDate(start));
                    setRangeEnd(fmtDate(end));
                  }}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-slate-500"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCollectOpen(false)}>
              取消
            </Button>
            <Button
              onClick={() => collectMutation.mutate()}
              disabled={collectMutation.isPending || !rangeStart || !rangeEnd}
            >
              {collectMutation.isPending ? '提交中…' : '开始采集'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 关联选题 */}
      <Dialog open={!!linkTarget} onOpenChange={(open) => !open && setLinkTarget(null)}>
        <DialogContent className="border-slate-800 bg-slate-900 text-slate-100 sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle className="text-base">关联选题</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="line-clamp-2 text-xs text-slate-400">{linkTarget?.title}</p>
            <Input
              value={topicKeyword}
              onChange={(event) => setTopicKeyword(event.target.value)}
              placeholder="搜索选题标题"
            />
            <div className="max-h-[320px] space-y-1.5 overflow-y-auto">
              {(topicsQuery.data?.items ?? [])
                .filter((topic) => !topicKeyword || topic.title.includes(topicKeyword))
                .map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() =>
                      linkTarget && linkMutation.mutate({ postId: linkTarget.id, topicId: topic.id })
                    }
                    className={
                      linkTarget?.topicId === topic.id
                        ? 'w-full rounded-lg border border-blue-400/60 bg-blue-500/15 px-3 py-2 text-left text-xs text-blue-100'
                        : 'w-full rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2 text-left text-xs text-slate-300 hover:border-slate-600'
                    }
                  >
                    {topic.title}
                  </button>
                ))}
              {(topicsQuery.data?.items ?? []).length === 0 && (
                <div className="py-6 text-center text-xs text-slate-500">
                  该账号还没有选题，先去「选题」模块创建。
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setLinkTarget(null)}>
              关闭
            </Button>
            {linkTarget?.topicId && (
              <Button
                variant="secondary"
                onClick={() =>
                  linkTarget && linkMutation.mutate({ postId: linkTarget.id, topicId: null })
                }
              >
                取消关联
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 作品详情 */}
      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="border-slate-800 bg-slate-900 text-slate-100 sm:max-w-[680px]">
          <DialogHeader>
            <DialogTitle className="text-base">{selected?.title || '（无标题）'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              {(selected?.tags ?? []).map((tag) => (
                <Badge key={tag} variant="secondary" className="bg-slate-800 text-slate-300">
                  #{tag}
                </Badge>
              ))}
            </div>
            <p className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-slate-300">
              {selected?.content || '（无文案）'}
            </p>
            <div className="grid grid-cols-3 gap-3">
              <StatCard label="播放" value={selected?.plays ?? 0} />
              <StatCard label="点赞" value={selected?.likes ?? 0} />
              <StatCard label="评论" value={selected?.comments ?? 0} />
            </div>
            <div className="text-xs text-slate-500">
              发布时间 {selected?.publishedAt?.slice(0, 16).replace('T', ' ') ?? '未知'}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </ReviewShell>
  );
};

export default AccountDetailPage;
