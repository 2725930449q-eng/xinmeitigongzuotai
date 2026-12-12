import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ExternalLink,
  Flame,
  Loader2,
  Radar,
  RefreshCw,
  Search,
  Server,
  Sparkles,
} from 'lucide-react';
import dayjs from 'dayjs';

import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Input } from '@client/src/components/ui/input';
import { Markdown } from '@client/src/components/ui/markdown';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import {
  getHotItem,
  getHotStats,
  listHotItems,
  type HotItem,
  type HotMetricSnapshot,
} from '@client/src/api/radar';
import { cn } from '@client/src/lib/utils';

/** 采集端支持的平台（与后端 PLATFORMS 保持一致） */
const PLATFORM_LABELS: Record<string, string> = {
  douyin: '抖音',
  sph: '视频号',
  weibo: '微博',
  zhihu: '知乎',
  toutiao: '头条',
  gzh: '公众号',
};

const PLATFORM_STYLES: Record<string, string> = {
  douyin: 'bg-[#fff1f0] text-[#d4380d] border-[#ffd6cc]',
  sph: 'bg-[#f0f7ff] text-[#0958d9] border-[#cfe5ff]',
  weibo: 'bg-[#fffbe6] text-[#ad6800] border-[#ffe58f]',
  zhihu: 'bg-[#f0f5ff] text-[#1d39c4] border-[#d6e4ff]',
  toutiao: 'bg-[#fff2e8] text-[#d4380d] border-[#ffd8bf]',
  gzh: 'bg-[#f6ffed] text-[#389e0d] border-[#d9f7be]',
};

/** 话题量字段名（采集端用 snake_case，展示时转中文） */
const TOPIC_STAT_LABELS: Record<string, string> = {
  read_count: '阅读',
  discuss_count: '讨论',
  play_count: '播放',
};

type RangeKey = 'today' | '7d' | '30d' | 'all';

const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: 'today', label: '今天' },
  { key: '7d', label: '近 7 天' },
  { key: '30d', label: '近 30 天' },
  { key: 'all', label: '全部' },
];

function formatNumber(value: number | null | undefined): string {
  if (value == null) return '-';
  if (value >= 100000000) return `${(value / 100000000).toFixed(1)} 亿`;
  if (value >= 10000) return `${(value / 10000).toFixed(1)} 万`;
  return String(value);
}

function metricChips(metrics: HotMetricSnapshot | null) {
  if (!metrics) return [];
  return [
    { label: '点赞', value: metrics.likeCount },
    { label: '评论', value: metrics.commentCount },
    { label: '收藏', value: metrics.collectCount },
    { label: '分享', value: metrics.shareCount },
    { label: '播放', value: metrics.playCount },
    { label: '阅读', value: metrics.readCount },
  ].filter((item) => item.value != null);
}

/** 采集机最近一次心跳是否在 10 分钟内 */
function agentOnline(lastSeenAt: string | undefined): boolean {
  if (!lastSeenAt) return false;
  return Date.now() - new Date(lastSeenAt).getTime() < 10 * 60 * 1000;
}

export default function RadarPage() {
  const [range, setRange] = useState<RangeKey>('today');
  const [platform, setPlatform] = useState<string>('all');
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<HotItem | null>(null);

  const listParams = useMemo(() => {
    const params: { platform?: string; date?: string; days?: number; limit?: number } = {
      limit: 200,
    };
    if (platform !== 'all') params.platform = platform;
    if (range === 'today') params.date = dayjs().format('YYYY-MM-DD');
    if (range === '7d') params.days = 7;
    if (range === '30d') params.days = 30;
    return params;
  }, [platform, range]);

  const {
    data: items = [],
    isFetching,
    isError,
    refetch,
    dataUpdatedAt,
  } = useQuery({
    queryKey: ['hot-radar', listParams],
    queryFn: () => listHotItems(listParams),
    // 数据由采集机定时推送，页面 60 秒自动刷新一次
    refetchInterval: 60 * 1000,
  });

  const { data: stats } = useQuery({
    queryKey: ['hot-radar-stats'],
    queryFn: getHotStats,
    refetchInterval: 60 * 1000,
  });

  const { data: detail, isFetching: detailLoading } = useQuery({
    queryKey: ['hot-radar-detail', selected?.platform, selected?.externalId],
    queryFn: () => getHotItem(selected!.platform, selected!.externalId),
    enabled: Boolean(selected),
  });

  const filtered = useMemo(() => {
    const word = keyword.trim().toLowerCase();
    if (!word) return items;
    return items.filter((item) => {
      const haystack = [item.title, item.summary, item.author ?? '', ...(item.tags ?? [])]
        .join(' ')
        .toLowerCase();
      return haystack.includes(word);
    });
  }, [items, keyword]);

  const platformCount = new Set(items.map((item) => item.platform)).size;
  const onlineAgents = (stats?.agents ?? []).filter((agent) => agentOnline(agent.lastSeenAt)).length;
  const latestSeen = items.reduce<string | null>((acc, item) => {
    if (!acc) return item.lastSeenAt;
    return new Date(item.lastSeenAt) > new Date(acc) ? item.lastSeenAt : acc;
  }, null);

  return (
    <div className="p-6 lg:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-semibold tracking-tight text-[#17171c]">
            <Radar className="h-5 w-5 text-[#5b3df5]" />
            热点雷达
          </h1>
          <p className="mt-1.5 text-[13px] text-[#6f6f7d]">
            数据由采集机推送：外网机器定时抓取后写入这里，这台工作台只负责展示和取用。
          </p>
        </div>
        <Button variant="secondary" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={cn('mr-1 h-4 w-4', isFetching && 'animate-spin')} />
          刷新
        </Button>
      </div>

      {isError && (
        <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          热点数据加载失败，请确认本地服务与采集接口正常后点右上角「刷新」重试。
        </div>
      )}

      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: '当前列表条目', value: String(items.length), icon: Flame },
          { label: '覆盖平台', value: String(platformCount), icon: Radar },
          {
            label: '采集机在线',
            value: stats?.agents?.length ? `${onlineAgents} / ${stats.agents.length}` : '0',
            icon: Server,
          },
          {
            label: '最近采集',
            value: latestSeen ? dayjs(latestSeen).format('MM-DD HH:mm') : '-',
            icon: Sparkles,
          },
        ].map((stat) => (
          <Card key={stat.label} className="rounded-[18px]">
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <div className="text-[12px] text-[#8b8b98]">{stat.label}</div>
                <stat.icon className="h-4 w-4 text-[#b9b9c6]" />
              </div>
              <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#17171c]">
                {stat.value}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-5 rounded-[18px]">
        <CardContent className="flex flex-wrap items-center gap-3 p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setRange(option.key)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-[12.5px] transition',
                  range === option.key
                    ? 'border-[#7c5cfc] bg-[#f4f1ff] text-[#5b3df5]'
                    : 'border-[#e6e6ec] bg-white text-[#5f5f6d] hover:bg-[#f7f7fa]',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>

          <Select value={platform} onValueChange={setPlatform}>
            <SelectTrigger className="h-9 w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部平台</SelectItem>
              {Object.entries(PLATFORM_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative ml-auto w-[240px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#b0b0bd]" />
            <Input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜标题、摘要、作者、标签"
              className="h-9 pl-9"
            />
          </div>
          <div className="text-[11.5px] text-[#9a9aa8]">
            更新于 {dataUpdatedAt ? dayjs(dataUpdatedAt).format('HH:mm:ss') : '-'}
          </div>
        </CardContent>
      </Card>

      {isFetching && items.length === 0 ? (
        <div className="mt-10 flex items-center justify-center gap-2 text-[13px] text-[#8b8b98]">
          <Loader2 className="h-4 w-4 animate-spin" />
          加载中...
        </div>
      ) : filtered.length === 0 ? (
        <Card className="mt-5 rounded-[18px]">
          <CardContent className="px-6 py-16 text-center">
            <Radar className="mx-auto h-8 w-8 text-[#c9c9d6]" />
            <div className="mt-3 text-[14px] font-medium text-[#3f3f4d]">暂无采集数据</div>
            <p className="mt-1 text-[12.5px] text-[#8b8b98]">
              采集机推送成功后，这里会出现条目。当前筛选下没有数据，也可以切到「近 7 天」或「全部」看看。
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="mt-5 space-y-3">
          {filtered.map((item) => {
            const chips = metricChips(item.metrics);
            return (
              <Card key={item.id} className="rounded-[18px]">
                <CardContent className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {item.rank != null && (
                          <span className="rounded-md bg-[#f4f1ff] px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-[#5b3df5]">
                            #{item.rank}
                          </span>
                        )}
                        <span
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[11.5px]',
                            PLATFORM_STYLES[item.platform] ??
                              'border-[#e6e6ec] bg-[#f7f7fa] text-[#5f5f6d]',
                          )}
                        >
                          {PLATFORM_LABELS[item.platform] ?? item.platform}
                        </span>
                        {item.itemKind === 'topic' && (
                          <span className="rounded-full border border-[#e9d5ff] bg-[#faf5ff] px-2 py-0.5 text-[11.5px] text-[#7e22ce]">
                            话题
                          </span>
                        )}
                        {item.heat != null && (
                          <span className="flex items-center gap-1 text-[11.5px] text-[#d4380d]">
                            <Flame className="h-3.5 w-3.5" />
                            {formatNumber(item.heat)}
                          </span>
                        )}
                        {item.metrics?.viralScore && (
                          <span
                            className={cn(
                              'rounded-md px-2 py-0.5 text-[11.5px] font-medium',
                              item.metrics.viralScore.level === 'viral'
                                ? 'bg-[#fff1f0] text-[#cf1322]'
                                : item.metrics.viralScore.level === 'potential'
                                  ? 'bg-[#fffbe6] text-[#d48806]'
                                  : 'bg-[#f7f7fa] text-[#5f5f6d]',
                            )}
                            title="采集端计算的爆款评分"
                          >
                            爆款分 {item.metrics.viralScore.score}
                          </span>
                        )}
                        <a
                          href={item.url || '#'}
                          target="_blank"
                          rel="noreferrer"
                          className="truncate text-[15px] font-semibold text-[#17171c] hover:text-[#5b3df5]"
                        >
                          {item.title}
                        </a>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#8b8b98]">
                        {item.author && <span>{item.author}</span>}
                        {item.publishedAt && (
                          <span>发布 {dayjs(item.publishedAt).format('MM-DD HH:mm')}</span>
                        )}
                        <span>采集 {dayjs(item.lastSeenAt).format('MM-DD HH:mm')}</span>
                        {(item.tags ?? []).slice(0, 4).map((tag) => (
                          <span key={tag} className="rounded bg-[#f7f7fa] px-1.5 py-0.5">
                            {tag}
                          </span>
                        ))}
                      </div>
                      {item.summary && (
                        <p className="mt-2 line-clamp-2 text-[13px] leading-6 text-[#5f5f6d]">
                          {item.summary}
                        </p>
                      )}
                      {item.itemKind === 'topic' && item.topicStats && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {Object.entries(item.topicStats).map(([key, value]) => (
                            <span
                              key={key}
                              className="rounded-md bg-[#faf5ff] px-2 py-0.5 text-[11.5px] text-[#7e22ce]"
                            >
                              {TOPIC_STAT_LABELS[key] ?? key} {formatNumber(value)}
                            </span>
                          ))}
                        </div>
                      )}
                      {chips.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {chips.map((chip) => (
                            <span
                              key={chip.label}
                              className="rounded-md bg-[#f7f7fa] px-2 py-0.5 text-[11.5px] text-[#5f5f6d]"
                            >
                              {chip.label} {formatNumber(chip.value)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setSelected(item)}>
                        详情
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        asChild
                        disabled={!item.url}
                        title="打开原文"
                      >
                        <a href={item.url || '#'} target="_blank" rel="noreferrer">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-h-[86vh] overflow-y-auto sm:max-w-[760px]">
          <DialogHeader>
            <DialogTitle className="pr-6 text-[16px] leading-6">{selected?.title}</DialogTitle>
          </DialogHeader>

          {selected && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6f6f7d]">
                <span
                  className={cn(
                    'rounded-full border px-2 py-0.5 text-[11.5px]',
                    PLATFORM_STYLES[selected.platform] ??
                      'border-[#e6e6ec] bg-[#f7f7fa] text-[#5f5f6d]',
                  )}
                >
                  {PLATFORM_LABELS[selected.platform] ?? selected.platform}
                </span>
                {selected.author && <span>{selected.author}</span>}
                {selected.publishedAt && (
                  <span>发布 {dayjs(selected.publishedAt).format('YYYY-MM-DD HH:mm')}</span>
                )}
                <span>首次采集 {dayjs(selected.firstSeenAt).format('MM-DD HH:mm')}</span>
                {selected.url && (
                  <a
                    href={selected.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-[#5b3df5] hover:underline"
                  >
                    原文 <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {detail?.detail?.topWork && (detail.detail.topWork as { title?: string; url?: string }).title && (
                <a
                  href={(detail.detail.topWork as { url?: string }).url || '#'}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-lg border border-[#ececf2] bg-[#fafafc] px-3 py-2 text-[12.5px] hover:border-[#d9d3ff]"
                >
                  <span className="truncate text-[#3f3f4d]">
                    话题代表作：{(detail.detail.topWork as { title?: string }).title}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#8b8b98]" />
                </a>
              )}

              {detailLoading ? (
                <div className="flex items-center gap-2 py-6 text-[13px] text-[#8b8b98]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  加载详情...
                </div>
              ) : (
                <>
                  {detail?.detail?.images && detail.detail.images.length > 0 && (
                    <div className="grid grid-cols-3 gap-2">
                      {detail.detail.images.slice(0, 9).map((src) => (
                        <img
                          key={src}
                          src={src}
                          alt=""
                          className="h-24 w-full rounded-lg object-cover"
                          loading="lazy"
                        />
                      ))}
                    </div>
                  )}

                  {detail?.detail?.contentMarkdown ? (
                    <Markdown className="text-[13.5px] leading-7 text-[#3f3f4d]">
                      {detail.detail.contentMarkdown}
                    </Markdown>
                  ) : selected.summary ? (
                    <p className="whitespace-pre-wrap text-[13.5px] leading-7 text-[#3f3f4d]">
                      {selected.summary}
                    </p>
                  ) : (
                    <p className="text-[13px] text-[#8b8b98]">
                      采集端还没有推送这条的正文，先看原文链接。
                    </p>
                  )}

                  {(detail?.metrics?.length ?? 0) > 1 && (
                    <div>
                      <div className="mb-2 text-[12.5px] font-medium text-[#3f3f4d]">
                        指标变化（最近 {detail!.metrics.length} 次）
                      </div>
                      <div className="overflow-hidden rounded-lg border border-[#ececf2]">
                        <table className="w-full text-[12px]">
                          <thead className="bg-[#fafafc] text-[#8b8b98]">
                            <tr>
                              <th className="px-3 py-2 text-left font-normal">采集时间</th>
                              <th className="px-3 py-2 text-right font-normal">点赞</th>
                              <th className="px-3 py-2 text-right font-normal">评论</th>
                              <th className="px-3 py-2 text-right font-normal">收藏</th>
                              <th className="px-3 py-2 text-right font-normal">分享</th>
                              <th className="px-3 py-2 text-right font-normal">爆款分</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail!.metrics.slice(0, 12).map((metric) => (
                              <tr key={metric.capturedAt} className="border-t border-[#f2f2f6]">
                                <td className="px-3 py-1.5 text-[#6f6f7d]">
                                  {dayjs(metric.capturedAt).format('MM-DD HH:mm')}
                                </td>
                                <td className="px-3 py-1.5 text-right tabular-nums">
                                  {formatNumber(metric.likeCount)}
                                </td>
                                <td className="px-3 py-1.5 text-right tabular-nums">
                                  {formatNumber(metric.commentCount)}
                                </td>
                                <td className="px-3 py-1.5 text-right tabular-nums">
                                  {formatNumber(metric.collectCount)}
                                </td>
                                <td className="px-3 py-1.5 text-right tabular-nums">
                                  {formatNumber(metric.shareCount)}
                                </td>
                                <td className="px-3 py-1.5 text-right tabular-nums">
                                  {metric.viralScore ? metric.viralScore.score : '-'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
