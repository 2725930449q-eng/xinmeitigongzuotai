import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  ArrowLeft,
  DownloadCloud,
  RefreshCw,
  Sparkles,
  Play,
  Heart,
  MessageSquare,
} from 'lucide-react';
import { PLATFORM_LABEL, formatNumber, type WorkCard } from '../types';
import {
  CoverPlaceholder,
  GradientAvatar,
  PlatformPill,
  SectionCard,
  StatCard,
  EmptyHint,
  ReviewShell,
} from '../ui';

const BenchmarkDetailPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<WorkCard | null>(null);

  const { data } = useQuery({
    queryKey: ['review-benchmark', id],
    queryFn: async () => null, // 暂无数据，接入 API 后按 id 请求
  });

  const works = useMemo<WorkCard[]>(() => [], []);
  const avgPlays = works.length
    ? Math.round(works.reduce((s, w) => s + w.plays, 0) / works.length)
    : 0;
  const hitCount = works.filter((w) => w.plays > avgPlays).length;

  if (!data) return <div className="text-slate-400">未找到该对标账号</div>;

  return (
    <ReviewShell>
      <Button variant="ghost" size="sm" onClick={() => navigate('/review/benchmarks')}>
        <ArrowLeft className="mr-1 h-4 w-4" />
        返回
      </Button>

      {/* 头部横幅 */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-violet-950/40 p-5">
        <div className="absolute -left-16 -top-16 h-48 w-48 rounded-full bg-violet-500/10 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <GradientAvatar name={data.nickname} size={56} tone="violet" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-50">{data.nickname}</h1>
                <PlatformPill platform={data.platform} size="md" />
              </div>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-400">{data.bio}</p>
              <p className="mt-1.5 text-[11px] text-slate-500">
                {formatNumber(data.followers)} 粉丝 · {data.worksCount} 作品 · 更新于{' '}
                {data.updatedAt.slice(5, 16).replace('T', ' ')}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary">
              <DownloadCloud className="mr-1 h-4 w-4" />
              作品更新
            </Button>
            <Button size="sm" variant="secondary">
              <RefreshCw className="mr-1 h-4 w-4" />
              数据更新
            </Button>
            <Button size="sm" className="bg-violet-600 hover:bg-violet-500">
              <Sparkles className="mr-1 h-4 w-4" />
              AI 分析
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="采集作品" value={works.length} suffix="条" />
        <StatCard label="平均播放" value={avgPlays} />
        <StatCard label="高于均值" value={hitCount} suffix="条" />
      </div>

      <SectionCard
        title={`公开作品 · ${PLATFORM_LABEL[data.platform]}`}
        extra={<span className="text-[11px] text-slate-500">共 {works.length} 条</span>}
      >
        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {works.map((work) => (
            <button
              key={work.id}
              type="button"
              onClick={() => setSelected(work)}
              className="group overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60 text-left transition hover:-translate-y-0.5 hover:border-violet-500/40 hover:shadow-lg hover:shadow-violet-950/20"
            >
              <div className="p-2">
                <CoverPlaceholder seed={work.id} />
              </div>
              <div className="px-3.5 pb-3.5">
                <div className="line-clamp-2 text-sm font-medium text-slate-100">{work.title}</div>
                <div className="mt-3 flex items-center gap-4 text-[11px] text-slate-400">
                  <span className="flex items-center gap-1">
                    <Play className="h-3 w-3" />
                    {formatNumber(work.plays)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Heart className="h-3 w-3" />
                    {formatNumber(work.likes)}
                  </span>
                  <span className="flex items-center gap-1">
                    <MessageSquare className="h-3 w-3" />
                    {formatNumber(work.comments)}
                  </span>
                  <span className="ml-auto text-slate-500">{work.publishedAt.slice(5, 10)}</span>
                </div>
              </div>
            </button>
          ))}
        </div>
        {works.length === 0 && <EmptyHint>还没有采集到作品。</EmptyHint>}
      </SectionCard>

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="border-slate-800 bg-slate-900 text-slate-100 sm:max-w-[680px]">
          <DialogHeader>
            <DialogTitle className="text-base">{selected?.title}</DialogTitle>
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
              {selected?.content}
            </p>
            <div className="grid grid-cols-3 gap-3">
              <StatCard label="播放" value={selected?.plays ?? 0} />
              <StatCard label="点赞" value={selected?.likes ?? 0} />
              <StatCard label="评论" value={selected?.comments ?? 0} />
            </div>
            <div className="text-xs text-slate-500">
              发布时间 {selected?.publishedAt.slice(0, 16).replace('T', ' ')}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </ReviewShell>
  );
};

export default BenchmarkDetailPage;
