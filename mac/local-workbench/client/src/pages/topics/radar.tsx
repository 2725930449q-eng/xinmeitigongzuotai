import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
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
  collectRadar,
  createKeyword,
  generateAngles,
  listItems,
  listKeywords,
  removeKeyword,
  toTopic,
  updateItem,
  updateKeyword,
  type RadarAngle,
  type RadarItem,
} from '@client/src/api/radar';
import { getList as listAccounts } from '@client/src/api/accounts';
import { getList as listClients } from '@client/src/api/clients';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { cn } from '@client/src/lib/utils';

const statusLabels: Record<string, string> = {
  new: '新热点',
  used: '已用',
  ignored: '已忽略',
};

function scoreClass(score: number): string {
  if (score >= 0.8) return 'tag-mint';
  if (score >= 0.6) return 'tag-lavender';
  return 'tag-neutral';
}

const RadarPage = () => {
  const queryClient = useQueryClient();
  const [keywordInput, setKeywordInput] = useState('');
  const [clientId, setClientId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [status, setStatus] = useState('new');
  const [days, setDays] = useState(30);

  const [angleItem, setAngleItem] = useState<RadarItem | null>(null);
  const [angles, setAngles] = useState<RadarAngle[]>([]);
  const [anglesLoading, setAnglesLoading] = useState(false);
  const [pickedAngle, setPickedAngle] = useState<RadarAngle | null>(null);
  const [topicAccountId, setTopicAccountId] = useState('');

  const { data: keywordData } = useQuery({ queryKey: ['radar-keywords'], queryFn: listKeywords });
  const { data: itemData, isFetching } = useQuery({
    queryKey: ['radar-items', status, days],
    queryFn: () => listItems({ status: status === 'all' ? undefined : status, days, limit: 80 }),
  });
  const { data: accountsData } = useQuery({
    queryKey: ['accounts', 'radar'],
    queryFn: () => listAccounts({ page: 1, pageSize: 100 }),
  });
  const { data: clientsData } = useQuery({
    queryKey: ['clients', 'radar'],
    queryFn: () => listClients({ page: 1, pageSize: 100 }),
  });

  const keywords = keywordData?.items ?? [];
  const items = itemData?.items ?? [];
  const accounts = accountsData?.items ?? [];
  const clients = clientsData?.items ?? [];

  const stats = useMemo(
    () => ({
      keywords: keywords.length,
      items: items.length,
      fresh: items.filter((item) => item.status === 'new').length,
    }),
    [keywords, items],
  );

  const createKeywordMutation = useMutation({
    mutationFn: () =>
      createKeyword({
        keyword: keywordInput.trim(),
        clientId: clientId || undefined,
        accountId: accountId || undefined,
      }),
    onSuccess: () => {
      toast.success('关键词已添加');
      setKeywordInput('');
      queryClient.invalidateQueries({ queryKey: ['radar-keywords'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '添加关键词失败')),
  });

  const removeKeywordMutation = useMutation({
    mutationFn: (id: string) => removeKeyword(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['radar-keywords'] });
      queryClient.invalidateQueries({ queryKey: ['radar-items'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '删除关键词失败')),
  });

  const toggleKeywordMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      updateKeyword(id, { enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['radar-keywords'] }),
    onError: (error) => toast.error(extractErrorMessage(error, '更新关键词失败')),
  });

  const collectMutation = useMutation({
    mutationFn: () => collectRadar({ days: 14 }),
    onSuccess: (result) => {
      if (result.fetched === 0) {
        toast.warning('采集完成，但没有取到结果，稍后再试或换个关键词');
      } else {
        toast.success(`采集完成：拉取 ${result.fetched} 条，新增 ${result.inserted} 条`);
      }
      queryClient.invalidateQueries({ queryKey: ['radar-items'] });
      queryClient.invalidateQueries({ queryKey: ['radar-keywords'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '采集失败')),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, next }: { id: string; next: 'new' | 'used' | 'ignored' }) =>
      updateItem(id, { status: next }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['radar-items'] }),
    onError: (error) => toast.error(extractErrorMessage(error, '更新失败')),
  });

  const openAngles = async (item: RadarItem) => {
    setAngleItem(item);
    setAngles([]);
    setPickedAngle(null);
    setTopicAccountId(accounts[0]?.id ?? '');
    setAnglesLoading(true);
    try {
      const result = await generateAngles(item.id);
      setAngles(result.angles ?? []);
    } catch (error) {
      toast.error(extractErrorMessage(error, '生成选题角度失败'));
    } finally {
      setAnglesLoading(false);
    }
  };

  const toTopicMutation = useMutation({
    mutationFn: () =>
      toTopic(angleItem!.id, {
        accountId: topicAccountId,
        title: pickedAngle!.title,
        coreHook: `${pickedAngle!.angle}\n开场钩子：${pickedAngle!.hook}`,
      }),
    onSuccess: () => {
      toast.success('已加入选题库，可以去选题页查看');
      queryClient.invalidateQueries({ queryKey: ['radar-items'] });
      setAngleItem(null);
    },
    onError: (error) => toast.error(extractErrorMessage(error, '转选题失败')),
  });

  return (
    <div className="p-6 lg:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-semibold tracking-tight text-[#17171c]">
            <Radar className="h-5 w-5 text-[#5b3df5]" />
            热点雷达
          </h1>
          <p className="mt-1.5 text-[13px] text-[#6f6f7d]">
            订阅关键词，自动抓全网热点，打分排序后一键转成选题。数据来自 DeepSeek 搜索。
          </p>
        </div>
        <Button size="sm" disabled={collectMutation.isPending || keywords.length === 0} onClick={() => collectMutation.mutate()}>
          <RefreshCw className={cn('mr-1 h-4 w-4', collectMutation.isPending && 'animate-spin')} />
          {collectMutation.isPending ? '采集中…' : '采集最新热点'}
        </Button>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        {[
          { label: '订阅关键词', value: stats.keywords },
          { label: '当前列表', value: stats.items },
          { label: '未处理热点', value: stats.fresh },
        ].map((stat) => (
          <Card key={stat.label} className="rounded-[18px]">
            <CardContent className="p-5">
              <div className="text-[12px] text-[#8b8b98]">{stat.label}</div>
              <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#17171c]">{stat.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-5 rounded-[18px]">
        <CardContent className="p-5">
          <div className="text-[13px] font-semibold text-[#17171c]">订阅关键词</div>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1 space-y-1.5">
              <Label htmlFor="radar-keyword" className="text-[11.5px] text-[#8b8b98]">
                关键词
              </Label>
              <Input
                id="radar-keyword"
                value={keywordInput}
                onChange={(event) => setKeywordInput(event.target.value)}
                placeholder="例如：跨境物流 AI、外贸获客"
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && keywordInput.trim()) createKeywordMutation.mutate();
                }}
              />
            </div>
            <div className="w-[170px] space-y-1.5">
              <Label className="text-[11.5px] text-[#8b8b98]">关联客户（可选）</Label>
              <select
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
              >
                <option value="">不指定</option>
                {clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.clientName}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-[170px] space-y-1.5">
              <Label className="text-[11.5px] text-[#8b8b98]">关联账号（可选）</Label>
              <select
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
                className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
              >
                <option value="">不指定</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.accountName}
                  </option>
                ))}
              </select>
            </div>
            <Button
              size="sm"
              disabled={!keywordInput.trim() || createKeywordMutation.isPending}
              onClick={() => createKeywordMutation.mutate()}
            >
              <Plus className="mr-1 h-4 w-4" />
              添加
            </Button>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {keywords.length === 0 ? (
              <span className="text-[12.5px] text-[#8b8b98]">还没有关键词，先加一个</span>
            ) : (
              keywords.map((keyword) => (
                <span
                  key={keyword.id}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px]',
                    keyword.enabled
                      ? 'border-[#e6e0ff] bg-[#f7f4ff] text-[#5b3df5]'
                      : 'border-[#f0f0f4] bg-[#fafafc] text-[#9a9aa6]',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => toggleKeywordMutation.mutate({ id: keyword.id, enabled: !keyword.enabled })}
                    title={keyword.enabled ? '暂停订阅' : '恢复订阅'}
                  >
                    {keyword.keyword}
                  </button>
                  <span className="text-[10.5px] opacity-70">{keyword.itemCount}</span>
                  <button
                    type="button"
                    onClick={() => removeKeywordMutation.mutate(keyword.id)}
                    title="删除"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="h-8 rounded-[8px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
        >
          <option value="all">全部状态</option>
          <option value="new">新热点</option>
          <option value="used">已用</option>
          <option value="ignored">已忽略</option>
        </select>
        <select
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
          className="h-8 rounded-[8px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
        >
          <option value={7}>近 7 天采集</option>
          <option value={14}>近 14 天采集</option>
          <option value={30}>近 30 天采集</option>
        </select>
        {isFetching ? <Loader2 className="h-4 w-4 animate-spin text-[#7c5cfc]" /> : null}
      </div>

      <div className="mt-4 space-y-3">
        {items.length === 0 ? (
          <Card className="rounded-[18px]">
            <CardContent className="py-14 text-center text-[12.5px] text-[#8b8b98]">
              还没有热点。添加关键词后点「采集最新热点」。
            </CardContent>
          </Card>
        ) : (
          items.map((item) => (
            <Card key={item.id} className="rounded-[18px]">
              <CardContent className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn('tag-pill', scoreClass(item.relevance))}>
                        相关度 {(item.relevance * 100).toFixed(0)}
                      </span>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[14px] font-semibold text-[#17171c] hover:text-[#5b3df5]"
                      >
                        {item.title}
                        <ExternalLink className="ml-1 inline h-3.5 w-3.5" />
                      </a>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-[#8b8b98]">
                      <span>{item.siteName || '来源未知'}</span>
                      <span>·</span>
                      <span>
                        {item.publishedAt
                          ? new Date(item.publishedAt).toLocaleDateString('zh-CN')
                          : '发布时间未知'}
                      </span>
                      {item.keyword ? (
                        <>
                          <span>·</span>
                          <span>{item.keyword}</span>
                        </>
                      ) : null}
                      <span className={cn('tag-pill', item.status === 'used' ? 'tag-mint' : item.status === 'ignored' ? 'tag-neutral' : 'tag-peach')}>
                        {statusLabels[item.status]}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-[12.5px] leading-relaxed text-[#5f5f6d]">
                      {item.summary || item.snippet}
                    </p>
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => openAngles(item)}>
                      <Sparkles className="mr-1 h-3.5 w-3.5" />
                      生成选题
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => statusMutation.mutate({ id: item.id, next: 'ignored' })}
                      title="忽略"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[#b4295a]" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <Dialog open={!!angleItem} onOpenChange={(open) => !open && setAngleItem(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>从这条热点生成选题</DialogTitle>
          </DialogHeader>
          {anglesLoading ? (
            <div className="flex items-center gap-2 py-10 text-[13px] text-[#8b8b98]">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在生成 5 个角度…
            </div>
          ) : (
            <div className="space-y-2">
              {angles.map((angle, index) => {
                const picked = pickedAngle?.title === angle.title;
                return (
                  <button
                    key={`${angle.title}-${index}`}
                    type="button"
                    onClick={() => setPickedAngle(angle)}
                    className={cn(
                      'w-full rounded-[14px] border p-4 text-left transition',
                      picked
                        ? 'border-[#e2dcff] bg-[#f7f4ff]'
                        : 'border-[#f0f0f4] bg-[#fbfbfd] hover:border-[#e8e8ef]',
                    )}
                  >
                    <div className="text-[13.5px] font-semibold text-[#17171c]">
                      {index + 1}. {angle.title}
                    </div>
                    <div className="mt-1 text-[12px] text-[#5f5f6d]">开场：{angle.hook}</div>
                    <div className="mt-0.5 text-[12px] text-[#5f5f6d]">角度：{angle.angle}</div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-end gap-2 pt-2">
            <div className="flex-1 space-y-1.5">
              <Label className="text-[11.5px] text-[#8b8b98]">加入哪个账号的选题库</Label>
              <select
                value={topicAccountId}
                onChange={(event) => setTopicAccountId(event.target.value)}
                className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
              >
                <option value="">选择账号</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.accountName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setAngleItem(null)}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={!pickedAngle || !topicAccountId || toTopicMutation.isPending}
              onClick={() => toTopicMutation.mutate()}
            >
              {toTopicMutation.isPending ? '加入中…' : '加入选题库'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default RadarPage;
