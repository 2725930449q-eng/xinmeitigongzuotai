import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Plus, RefreshCw, ArrowUpRight, Users2 } from 'lucide-react';
import { BenchmarkIcon } from '../icons';
import { PLATFORM_LABEL, formatNumber, type BenchmarkAccount } from '../types';
import { GradientAvatar, PlatformPill, SectionCard, EmptyHint, PageHeader, ReviewShell } from '../ui';

const BenchmarksPage = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<'douyin' | 'shipinhao'>('douyin');
  const [url, setUrl] = useState('');

  const { data, refetch, isFetching } = useQuery({
    queryKey: ['review-benchmarks'],
    queryFn: async () => [] as BenchmarkAccount[],
    refetchInterval: 60000,
  });

  return (
    <ReviewShell>
      <PageHeader
        title="对标账号"
        description="粘贴对标账号主页链接，通过第三方 API 采集公开资料与作品数据。"
        icon={<BenchmarkIcon className="h-5 w-5" />}
        actions={
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={isFetching ? 'mr-1 h-4 w-4 animate-spin' : 'mr-1 h-4 w-4'} />
            刷新
          </Button>
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="mr-1 h-4 w-4" />
            添加对标账号
          </Button>
        </div>
        }
      />

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <Users2 className="h-4 w-4 text-slate-500" />
            对标列表
          </span>
        }
        extra={<span className="text-[11px] text-slate-500">{data?.length ?? 0} 个账号</span>}
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {(data ?? []).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(`/review/benchmarks/${item.id}`)}
              className="group relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-left transition hover:-translate-y-0.5 hover:border-violet-500/40 hover:shadow-xl hover:shadow-violet-950/20"
            >
              <div className="flex items-center gap-3">
                <GradientAvatar name={item.nickname} size={44} tone="violet" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-slate-50">
                      {item.nickname}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-600 transition group-hover:text-violet-400" />
                  </div>
                  <div className="mt-1">
                    <PlatformPill platform={item.platform} />
                  </div>
                </div>
              </div>

              <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-400">{item.bio}</p>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 px-3 py-2">
                  <div className="text-[11px] text-slate-500">粉丝</div>
                  <div className="text-sm font-semibold tabular-nums text-slate-100">
                    {formatNumber(item.followers)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 px-3 py-2">
                  <div className="text-[11px] text-slate-500">作品</div>
                  <div className="text-sm font-semibold tabular-nums text-slate-100">
                    {item.worksCount}
                  </div>
                </div>
              </div>

              <div className="mt-3 text-[11px] text-slate-600">
                更新于 {item.updatedAt.slice(5, 16).replace('T', ' ')}
              </div>
            </button>
          ))}
        </div>
        {(data ?? []).length === 0 && <EmptyHint>还没有对标账号，点右上角「添加对标账号」。</EmptyHint>}
      </SectionCard>

      <EmptyHint>
        还没有添加对标账号。添加后会调用第三方 API 采集公开资料与作品数据。
      </EmptyHint>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="border-slate-800 bg-slate-900 text-slate-100 sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle>添加对标账号</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/60 p-1">
              {(['douyin', 'shipinhao'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={
                    platform === p
                      ? 'rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-medium text-slate-100'
                      : 'px-4 py-1.5 text-xs text-slate-400 hover:text-slate-200'
                  }
                >
                  {PLATFORM_LABEL[p]}
                </button>
              ))}
            </div>
            <Input
              placeholder="粘贴主页链接，如 https://www.douyin.com/user/..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="border-slate-800 bg-slate-950/60"
            />
            <p className="text-xs text-slate-500">
              提交后会调用数据 API 拉取该账号的公开资料与作品，采集失败会给出原因。
            </p>
            <Badge variant="secondary" className="bg-amber-500/15 text-amber-300">
              接口接入中，当前为演示
            </Badge>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              disabled={!url.trim()}
              onClick={() => {
                setOpen(false);
                setUrl('');
              }}
            >
              开始采集
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ReviewShell>
  );
};

export default BenchmarksPage;
