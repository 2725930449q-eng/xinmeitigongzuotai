import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Flame, Plus, RefreshCw, Sparkles, X, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { formatNumber, type HotTopic } from '../types';
import { SectionCard, EmptyHint, PageHeader, ReviewShell } from '../ui';
import { TrendsIcon } from '../icons';

const DEFAULT_KEYWORDS = ['跨境物流', '海外仓', '外贸', 'AI出海'];

const TrendsPage = () => {
  const [keywords, setKeywords] = useState<string[]>(DEFAULT_KEYWORDS);
  const [draft, setDraft] = useState('');

  const { data, refetch, isFetching } = useQuery({
    queryKey: ['review-hot-topics', keywords],
    queryFn: async () => [] as HotTopic[],
    refetchInterval: 120000,
  });

  const list = data ?? [];
  const maxHeat = useMemo(() => Math.max(1, ...list.map((t) => t.heat)), [list]);

  const addKeyword = () => {
    const value = draft.trim();
    if (!value) return;
    if (keywords.includes(value)) {
      toast.error('关键词已存在');
      return;
    }
    setKeywords([...keywords, value]);
    setDraft('');
  };

  return (
    <ReviewShell>
      <PageHeader
        title="热点采集"
        description="只采集与订阅关键词相关的热点，可一键转为选题。每 2 分钟自动刷新。"
        icon={<TrendsIcon className="h-5 w-5" />}
        actions={
          <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={isFetching ? 'mr-1 h-4 w-4 animate-spin' : 'mr-1 h-4 w-4'} />
            刷新热点
          </Button>
        }
      />

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-slate-500" />
            订阅关键词
          </span>
        }
        extra={<span className="text-[11px] text-slate-500">{keywords.length} 个</span>}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {keywords.map((keyword) => (
              <span
                key={keyword}
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-xs text-blue-200"
              >
                {keyword}
                <button
                  type="button"
                  onClick={() => setKeywords(keywords.filter((k) => k !== keyword))}
                  className="text-blue-300/60 transition hover:text-blue-200"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              placeholder="添加关键词，如：跨境物流"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addKeyword()}
              className="max-w-xs border-slate-800 bg-slate-950/60"
            />
            <Button size="sm" variant="secondary" onClick={addKeyword}>
              <Plus className="mr-1 h-4 w-4" />
              添加
            </Button>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-amber-400" />
            相关热点
          </span>
        }
        extra={<span className="text-[11px] text-slate-500">{list.length} 条</span>}
      >
        <div className="space-y-2.5">
          {list.map((topic, index) => (
            <div
              key={topic.id}
              className="group flex flex-wrap items-center gap-4 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3 transition hover:border-amber-500/30 hover:bg-slate-900/60"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-xs font-bold text-slate-300">
                {index + 1}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-slate-100">{topic.title}</span>
                  {topic.used && (
                    <Badge variant="secondary" className="bg-slate-800 text-[10px] text-slate-400">
                      已用
                    </Badge>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-400">
                    {topic.source}
                  </span>
                  <span className="flex items-center gap-1">
                    <Flame className="h-3 w-3 text-amber-400/70" />
                    热度 {formatNumber(topic.heat)}
                  </span>
                  <span>{topic.collectedAt.slice(5, 16).replace('T', ' ')}</span>
                </div>
                <div className="mt-2 h-1 w-full max-w-md overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-500"
                    style={{ width: `${Math.max(6, (topic.heat / maxHeat) * 100)}%` }}
                  />
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => toast.success('已生成选题（接入选题接口后生效）')}
              >
                <Sparkles className="mr-1 h-4 w-4" />
                生成选题
              </Button>
            </div>
          ))}
          {list.length === 0 && <EmptyHint>当前关键词下没有匹配热点，试着增加关键词。</EmptyHint>}
        </div>
      </SectionCard>

      <EmptyHint>
        暂无热点数据。接入第三方 API 后，会按订阅关键词定时拉取。
      </EmptyHint>
    </ReviewShell>
  );
};

export default TrendsPage;
