import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import {
  ArrowLeft,
  Copy,
  FolderOpen,
  Loader2,
  ListChecks,
  Quote,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Users,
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
import { Textarea } from '@client/src/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@client/src/components/ui/tabs';
import {
  bindAccounts,
  distillPersonaSource,
  uploadPersonaAudio,
  personaAudioOptions,
  createSource,
  generateAngles,
  getPersona,
  listEpisodes,
  listQuotes,
  listSources,
  rebuildCard,
  removeEpisode,
  updateEpisode,
  updatePersona,
  type PersonaEpisode,
  type TopicAngle,
} from '@client/src/api/personas';
import { getList as listAccounts } from '@client/src/api/accounts';
import * as clientsApi from '@client/src/api/clients';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { cn } from '@client/src/lib/utils';

const visibilityMeta: Record<string, { label: string; className: string }> = {
  public: { label: '可直接用', className: 'tag-mint' },
  abstract: { label: '需抽象', className: 'tag-peach' },
  internal: { label: '仅内部', className: 'tag-neutral' },
};

const PersonaDetailPage = () => {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('card');
  const [importOpen, setImportOpen] = useState(false);
  const [bindOpen, setBindOpen] = useState(false);
  const [anglesOpen, setAnglesOpen] = useState(false);
  const [angles, setAngles] = useState<TopicAngle[]>([]);
  const [anglesLoading, setAnglesLoading] = useState(false);

  const [sourceTitle, setSourceTitle] = useState('');
  const [mainSpeaker, setMainSpeaker] = useState('发言人1');
  const [rawText, setRawText] = useState('');
  const [pendingSourceId, setPendingSourceId] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'text' | 'audio'>('text');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioResult, setAudioResult] = useState<{
    id: string;
    speakers: { speaker: string; durationMs: number; count: number; preview: string }[];
    suggestedSpeaker: string;
    preview: string;
    provider: string;
  } | null>(null);
  const [chosenSpeaker, setChosenSpeaker] = useState('');
  const { data: audioOptions = [] } = useQuery({ queryKey: ['persona-audio-options'], queryFn: personaAudioOptions, enabled: importOpen && importMode === 'audio' });
  const audioDestination = audioOptions[0] ?? '';
  const audioInputRef = useRef<HTMLInputElement>(null);

  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [primaryAccountId, setPrimaryAccountId] = useState<string | null>(null);
  const [clientForm, setClientForm] = useState<string>('');

  const { data: persona, isLoading } = useQuery({
    queryKey: ['persona', id],
    queryFn: () => getPersona(id),
    enabled: !!id,
    refetchInterval: pendingSourceId ? 4000 : false,
  });

  const { data: sources } = useQuery({
    queryKey: ['persona-sources', id],
    queryFn: () => listSources(id),
    enabled: !!id,
    refetchInterval: pendingSourceId ? 4000 : false,
  });

  const { data: episodes } = useQuery({
    queryKey: ['persona-episodes', id],
    queryFn: () => listEpisodes(id),
    enabled: !!id,
  });

  const { data: quotes } = useQuery({
    queryKey: ['persona-quotes', id],
    queryFn: () => listQuotes(id),
    enabled: !!id,
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounts', 'persona-bind'],
    queryFn: () => listAccounts({ page: 1, pageSize: 100 }),
    enabled: bindOpen,
  });

  const sourceItems = sources?.items ?? [];
  const episodeItems = episodes?.items ?? [];
  const quoteItems = quotes?.items ?? [];

  // 有素材在跑时，完成后自动刷新人格卡与统计
  useEffect(() => {
    const running = sourceItems.some((item) => item.status === 'running' || item.status === 'pending');
    if (pendingSourceId && !running) {
      setPendingSourceId(null);
      queryClient.invalidateQueries({ queryKey: ['persona', id] });
      queryClient.invalidateQueries({ queryKey: ['persona-episodes', id] });
      queryClient.invalidateQueries({ queryKey: ['persona-quotes', id] });
      toast.success('蒸馏完成，人格卡已更新');
    }
  }, [sourceItems, pendingSourceId, queryClient, id]);

  const { data: clientsData } = useQuery({
    queryKey: ['clients', 'persona-client-edit'],
    queryFn: () => clientsApi.getList({ pageSize: 100 }),
  });
  const clients = clientsData?.items ?? [];

  useEffect(() => {
    if (persona && bindOpen) {
      setSelectedAccounts(persona.boundAccounts.map((item) => item.id));
      setPrimaryAccountId(persona.boundAccounts.find((item) => item.isPrimary)?.id ?? null);
    }
  }, [persona, bindOpen]);

  useEffect(() => {
    if (persona) setClientForm(persona.clientId ?? '');
  }, [persona]);

  const importMutation = useMutation({
    mutationFn: () =>
      createSource(id, {
        title: sourceTitle.trim(),
        rawText: rawText.trim(),
        mainSpeaker: mainSpeaker.trim() || undefined,
      }),
    onSuccess: (result) => {
      toast.success('素材已提交，正在后台蒸馏');
      setPendingSourceId(result.id);
      setImportOpen(false);
      setSourceTitle('');
      setRawText('');
      queryClient.invalidateQueries({ queryKey: ['persona-sources', id] });
      setTab('sources');
    },
    onError: (error) => toast.error(extractErrorMessage(error, '导入素材失败')),
  });

  const audioMutation = useMutation<Awaited<ReturnType<typeof uploadPersonaAudio>>, Error, void>({
    mutationFn: () => {
      if (!window.confirm(`确认将此录音发给 ${audioDestination} 转写？可能产生费用。`)) throw new Error('录音未发送');
      const retry = audioMutation.isError && window.confirm('是否已核对账单并允许重试计费未知片段？可能重复付费。取消则只恢复确定未发送的片段。');
      return uploadPersonaAudio(id, audioFile!, sourceTitle.trim() || undefined, audioDestination, retry);
    },
    onSuccess: (result) => {
      setAudioResult(result);
      setChosenSpeaker(result.suggestedSpeaker);
      toast.success(`转写完成（${result.provider}），确认主角后开始蒸馏`);
      queryClient.invalidateQueries({ queryKey: ['persona-sources', id] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '转写失败')),
  });

  const distillMutation = useMutation({
    mutationFn: () => distillPersonaSource(audioResult!.id, chosenSpeaker),
    onSuccess: () => {
      toast.success('已提交蒸馏');
      setPendingSourceId(audioResult!.id);
      setImportOpen(false);
      setAudioFile(null);
      setAudioResult(null);
      queryClient.invalidateQueries({ queryKey: ['persona-sources', id] });
      setTab('sources');
    },
    onError: (error) => toast.error(extractErrorMessage(error, '提交蒸馏失败')),
  });

  const rebuildMutation = useMutation({
    mutationFn: () => rebuildCard(id),
    onSuccess: () => {
      toast.success('人格卡已重新生成');
      queryClient.invalidateQueries({ queryKey: ['persona', id] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '重建人格卡失败')),
  });

  const bindMutation = useMutation({
    mutationFn: () => bindAccounts(
      id,
      selectedAccounts,
      selectedAccounts.length === 0 ? null : (primaryAccountId && selectedAccounts.includes(primaryAccountId) ? primaryAccountId : undefined),
    ),
    onSuccess: () => {
      toast.success('账号绑定已更新');
      setBindOpen(false);
      queryClient.invalidateQueries({ queryKey: ['persona', id] });
      queryClient.invalidateQueries({ queryKey: ['personas'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '绑定失败')),
  });

  const updateClientMutation = useMutation({
    mutationFn: (clientId: string | null) => updatePersona(id, { clientId }),
    onSuccess: () => {
      toast.success('所属客户已更新');
      queryClient.invalidateQueries({ queryKey: ['persona', id] });
      queryClient.invalidateQueries({ queryKey: ['personas'] });
      queryClient.invalidateQueries({ queryKey: ['clients'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '更新所属客户失败')),
  });

  const visibilityMutation = useMutation({
    mutationFn: ({ episodeId, visibility }: { episodeId: string; visibility: string }) =>
      updateEpisode(episodeId, { visibility }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['persona-episodes', id] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '修改可公开度失败')),
  });

  const deleteEpisodeMutation = useMutation({
    mutationFn: (episodeId: string) => removeEpisode(episodeId),
    onSuccess: () => {
      toast.success('事件已删除');
      queryClient.invalidateQueries({ queryKey: ['persona-episodes', id] });
      queryClient.invalidateQueries({ queryKey: ['persona', id] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '删除失败')),
  });

  const handleAngles = async (episode: PersonaEpisode) => {
    setAnglesOpen(true);
    setAngles([]);
    setAnglesLoading(true);
    try {
      const result = await generateAngles(episode.id);
      setAngles(result.angles ?? []);
    } catch (error) {
      toast.error(extractErrorMessage(error, '生成选题角度失败'));
    } finally {
      setAnglesLoading(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label}已复制`);
    } catch {
      toast.error('复制失败，请手动选择文本');
    }
  };

  const styleChips = useMemo(() => {
    const style = persona?.style ?? {};
    return [
      ...(style.words ?? []).map((word) => ({ text: word, kind: '词' })),
      ...(style.catchphrases ?? []).map((word) => ({ text: word, kind: '口头禅' })),
    ];
  }, [persona]);

  if (isLoading) {
    return <div className="p-8 text-[13px] text-[#8b8b98]">加载中…</div>;
  }
  if (!persona) {
    return <div className="p-8 text-[13px] text-[#8b8b98]">人物不存在</div>;
  }

  return (
    <div className="p-6 lg:p-8">
      <Link
        to={persona.clientId ? `/clients/${persona.clientId}` : '/clients'}
        className="inline-flex items-center gap-1.5 text-[12.5px] text-[#8b8b98] hover:text-[#17171c]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {persona.clientId ? `返回客户项目${persona.clientName ? `「${persona.clientName}」` : ''}` : '返回客户项目'}
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[#7c5cfc] to-[#5b3df5] text-[15px] font-semibold text-white">
              {persona.name.charAt(0)}
            </span>
            <div>
              <h1 className="text-[22px] font-semibold tracking-tight text-[#17171c]">
                {persona.name}
              </h1>
              <div className="text-[12.5px] text-[#8b8b98]">
                {persona.role || '未填写角色'}
                {persona.clientName ? ` · ${persona.clientName}` : ' · 尚未归属客户'}
              </div>
            </div>
          </div>
          <p className="mt-3 max-w-3xl text-[13px] leading-relaxed text-[#5f5f6d]">
            {persona.positioning || '还没有人格卡，导入素材后会自动生成。'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setBindOpen(true)}>
            <Users className="mr-1 h-4 w-4" />
            绑定账号
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={rebuildMutation.isPending || episodeItems.length === 0}
            onClick={() => rebuildMutation.mutate()}
          >
            <RefreshCw className={cn('mr-1 h-4 w-4', rebuildMutation.isPending && 'animate-spin')} />
            重新生成人格卡
          </Button>
          <Button size="sm" onClick={() => setImportOpen(true)}>
            <Upload className="mr-1 h-4 w-4" />
            导入素材
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[12px] border border-[#ececf2] bg-white px-3 py-2 text-[12.5px]">
        <span className="text-[#8b8b98]">所属客户项目</span>
        <select
          value={clientForm}
          onChange={(e) => setClientForm(e.target.value)}
          className="h-8 rounded-md border border-[#e6e6ee] bg-white px-2 text-[12.5px] text-[#17171c]"
        >
          <option value="">暂不指定</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>{c.clientName}</option>
          ))}
        </select>
        <Button
          size="sm"
          variant="secondary"
          disabled={updateClientMutation.isPending || clientForm === (persona.clientId ?? '')}
          onClick={() => updateClientMutation.mutate(clientForm || null)}
        >
          {updateClientMutation.isPending ? '保存中…' : '保存归属'}
        </Button>
        <span className="text-[11.5px] text-[#9a9aa6]">人物志归属客户项目统一管理；修改归属前需先解除跨客户账号关联。</span>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-4">
        {[
          { label: '事件', value: persona.episodeCount, icon: ListChecks },
          { label: '原话', value: persona.quoteCount, icon: Quote },
          { label: '素材', value: persona.sourceCount, icon: FolderOpen },
          { label: '绑定账号', value: persona.boundAccounts.length, icon: Users },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label} className="rounded-[18px]">
              <CardContent className="flex items-center justify-between p-4">
                <div>
                  <div className="text-[11.5px] text-[#8b8b98]">{stat.label}</div>
                  <div className="mt-0.5 text-[20px] font-semibold tabular-nums text-[#17171c]">
                    {stat.value}
                  </div>
                </div>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#f4f2ff] text-[#5b3df5]">
                  <Icon className="h-4 w-4" />
                </span>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Tabs value={tab} onValueChange={setTab} className="mt-6">
        <TabsList>
          <TabsTrigger value="card">人格卡</TabsTrigger>
          <TabsTrigger value="episodes">事件 {episodeItems.length > 0 ? `(${episodeItems.length})` : ''}</TabsTrigger>
          <TabsTrigger value="quotes">原话 {quoteItems.length > 0 ? `(${quoteItems.length})` : ''}</TabsTrigger>
          <TabsTrigger value="sources">素材 {sourceItems.length > 0 ? `(${sourceItems.length})` : ''}</TabsTrigger>
        </TabsList>

        <TabsContent value="card" className="mt-4 space-y-4">
          {persona.summary ? (
            <Card className="rounded-[18px]">
              <CardContent className="p-5">
                <div className="text-[12px] font-medium text-[#8b8b98]">人物概要</div>
                <p className="mt-2 text-[13px] leading-relaxed text-[#3f3f4a]">{persona.summary}</p>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="rounded-[18px]">
              <CardContent className="p-5">
                <div className="text-[13px] font-semibold text-[#17171c]">判断标准</div>
                <div className="mt-3 space-y-3">
                  {persona.values.length === 0 ? (
                    <div className="text-[12.5px] text-[#8b8b98]">还没有，导入素材后自动生成</div>
                  ) : (
                    persona.values.map((value, index) => (
                      <div key={`${value.point}-${index}`} className="border-l-2 border-[#e6e0ff] pl-3">
                        <div className="text-[13px] font-medium text-[#17171c]">{value.point}</div>
                        {value.evidence ? (
                          <div className="mt-1 text-[11.5px] leading-relaxed text-[#8b8b98]">
                            证据：{value.evidence}
                          </div>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-[18px]">
              <CardContent className="p-5">
                <div className="text-[13px] font-semibold text-[#17171c]">表达风格</div>
                {persona.style?.sentence ? (
                  <p className="mt-3 text-[12.5px] leading-relaxed text-[#3f3f4a]">
                    {persona.style.sentence}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {styleChips.length === 0 ? (
                    <span className="text-[12.5px] text-[#8b8b98]">还没有</span>
                  ) : (
                    styleChips.map((chip) => (
                      <span key={`${chip.kind}-${chip.text}`} className="tag-pill tag-lavender">
                        {chip.text}
                      </span>
                    ))
                  )}
                </div>
                {(persona.style?.taboo ?? []).length > 0 ? (
                  <div className="mt-4">
                    <div className="text-[11.5px] text-[#8b8b98]">不要模仿</div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(persona.style?.taboo ?? []).map((item) => (
                        <span key={item} className="tag-pill tag-neutral">
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>

          <Card className="rounded-[18px]">
            <CardContent className="p-5">
              <div className="text-[13px] font-semibold text-[#17171c]">处事模式</div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {persona.patterns.length === 0 ? (
                  <div className="text-[12.5px] text-[#8b8b98]">还没有，导入素材后自动生成</div>
                ) : (
                  persona.patterns.map((pattern) => (
                    <div
                      key={pattern.name}
                      className="rounded-[14px] border border-[#f0f0f4] bg-[#fbfbfd] p-4"
                    >
                      <div className="text-[13px] font-medium text-[#17171c]">{pattern.name}</div>
                      <div className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-[#5f5f6d]">
                        {pattern.situation ? <div>情境：{pattern.situation}</div> : null}
                        {pattern.action ? <div>做法：{pattern.action}</div> : null}
                        {pattern.basis ? <div>依据：{pattern.basis}</div> : null}
                      </div>
                      {pattern.evidence ? (
                        <div className="mt-2 text-[11px] text-[#9a9aa6]">原话：{pattern.evidence}</div>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="episodes" className="mt-4 space-y-3">
          {episodeItems.length === 0 ? (
            <Card className="rounded-[18px]">
              <CardContent className="py-12 text-center text-[12.5px] text-[#8b8b98]">
                还没有事件，先导入一段素材
              </CardContent>
            </Card>
          ) : (
            episodeItems.map((episode) => {
              const meta = visibilityMeta[episode.visibility] ?? visibilityMeta.abstract;
              return (
                <Card key={episode.id} className="rounded-[18px]">
                  <CardContent className="p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-semibold text-[#17171c]">
                            {episode.scene}
                          </span>
                          <span className={cn('tag-pill', meta.className)}>{meta.label}</span>
                        </div>
                        {episode.problem ? (
                          <div className="mt-2 text-[12px] text-[#5f5f6d]">问题：{episode.problem}</div>
                        ) : null}
                        {episode.action ? (
                          <div className="mt-1 text-[12px] text-[#3f3f4a]">处理：{episode.action}</div>
                        ) : null}
                        {episode.basis ? (
                          <div className="mt-1 text-[12px] text-[#5f5f6d]">依据：{episode.basis}</div>
                        ) : null}
                        {episode.result ? (
                          <div className="mt-1 text-[12px] text-[#5f5f6d]">结果：{episode.result}</div>
                        ) : null}
                        {episode.evidence ? (
                          <div className="mt-2 rounded-lg bg-[#fbfbfd] px-3 py-2 text-[11.5px] leading-relaxed text-[#8b8b98]">
                            原话：{episode.evidence}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-shrink-0 items-center gap-1.5">
                        <select
                          value={episode.visibility}
                          onChange={(event) =>
                            visibilityMutation.mutate({
                              episodeId: episode.id,
                              visibility: event.target.value,
                            })
                          }
                          className="h-8 rounded-[8px] border border-[#e9e9f0] bg-white px-2 text-[12px] text-[#3f3f4a]"
                        >
                          <option value="public">可直接用</option>
                          <option value="abstract">需抽象</option>
                          <option value="internal">仅内部</option>
                        </select>
                        <Button size="sm" variant="secondary" onClick={() => handleAngles(episode)}>
                          <Sparkles className="mr-1 h-3.5 w-3.5" />
                          生成选题
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => deleteEpisodeMutation.mutate(episode.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#b4295a]" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        <TabsContent value="quotes" className="mt-4 grid gap-3 md:grid-cols-2">
          {quoteItems.length === 0 ? (
            <Card className="rounded-[18px] md:col-span-2">
              <CardContent className="py-12 text-center text-[12.5px] text-[#8b8b98]">
                还没有原话
              </CardContent>
            </Card>
          ) : (
            quoteItems.map((quote) => (
              <Card key={quote.id} className="rounded-[18px]">
                <CardContent className="p-4">
                  <p className="text-[13px] leading-relaxed text-[#3f3f4a]">“{quote.quote}”</p>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-[11px] text-[#9a9aa6]">{quote.context}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => copyText(quote.quote, '原话')}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="sources" className="mt-4 space-y-3">
          {sourceItems.length === 0 ? (
            <Card className="rounded-[18px]">
              <CardContent className="py-12 text-center text-[12.5px] text-[#8b8b98]">
                还没有素材，点右上角「导入素材」粘贴一段转写
              </CardContent>
            </Card>
          ) : (
            sourceItems.map((source) => (
              <Card key={source.id} className="rounded-[18px]">
                <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-[#17171c]">{source.title}</span>
                      <span
                        className={cn(
                          'tag-pill',
                          source.status === 'done'
                            ? 'tag-mint'
                            : source.status === 'failed'
                              ? 'tag-blush'
                              : 'tag-peach',
                        )}
                      >
                        {source.status === 'done'
                          ? '已完成'
                          : source.status === 'failed'
                            ? '失败'
                            : source.progress || '处理中'}
                      </span>
                    </div>
                    <div className="mt-1 text-[11.5px] text-[#8b8b98]">
                      {source.charCount} 字
                      {source.mainSpeaker ? ` · 主人物 ${source.mainSpeaker}` : ''}
                      {source.error ? ` · ${source.error.slice(0, 80)}` : ''}
                    </div>
                  </div>
                  {source.status === 'running' || source.status === 'pending' ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#7c5cfc]" />
                  ) : null}
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>
      </Tabs>

      {/* 导入素材 */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>导入素材</DialogTitle>
          </DialogHeader>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setImportMode('text')}
              className={`flex-1 rounded-[10px] border px-3 py-2 text-[13px] ${importMode === 'text' ? 'border-[#e2dcff] bg-[#f7f4ff] text-[#5b3df5]' : 'border-[#f0f0f4] bg-white text-[#5f5f6d]'}`}
            >
              粘贴转写文本
            </button>
            <button
              type="button"
              onClick={() => setImportMode('audio')}
              className={`flex-1 rounded-[10px] border px-3 py-2 text-[13px] ${importMode === 'audio' ? 'border-[#e2dcff] bg-[#f7f4ff] text-[#5b3df5]' : 'border-[#f0f0f4] bg-white text-[#5f5f6d]'}`}
            >
              上传录音 / 视频
            </button>
          </div>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="source-title">素材标题</Label>
                <Input
                  id="source-title"
                  value={sourceTitle}
                  onChange={(event) => setSourceTitle(event.target.value)}
                  placeholder="例如：12 月工作复盘会"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="source-speaker">主线人物标签</Label>
                <Input
                  id="source-speaker"
                  value={mainSpeaker}
                  onChange={(event) => setMainSpeaker(event.target.value)}
                  placeholder="例如：发言人1"
                />
                <div className="text-[11px] text-[#9a9aa6]">
                  转写里吕总对应的说话人标签，填错会把别人的话算到他头上
                </div>
              </div>
            </div>
            {importMode === 'text' ? (
            <div className="space-y-2">
              <Label htmlFor="source-text">转写文本</Label>
              <Textarea
                id="source-text"
                value={rawText}
                onChange={(event) => setRawText(event.target.value)}
                placeholder="把会议转写整段粘进来，带 [时间戳] 和 发言人1/2 更好"
                className="min-h-[260px] font-mono text-[12px]"
              />
              <div className="text-[11px] text-[#9a9aa6]">
                当前 {rawText.length} 字。几小时的会议也能贴，后台会自动切块蒸馏。
              </div>
            </div>
            ) : (
              <div className="space-y-3">
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*,video/*"
                  onChange={(event) => setAudioFile(event.target.files?.[0] ?? null)}
                  className="block w-full cursor-pointer rounded-[10px] border border-dashed border-[#e2dcff] bg-[#fbfaff] px-4 py-6 text-[12.5px] text-[#6f6f7d] file:mr-3 file:rounded-[8px] file:border-0 file:bg-[#5b3df5] file:px-3 file:py-1.5 file:text-[12px] file:text-white"
                />
                <div className="space-y-2 text-[11.5px] text-[#9a9aa6]">
                  <div>支持 mp3 / wav / m4a / mp4 等，单文件 ≤500MB。提交前确认费用及录音接收方。</div>
                  <div>{audioDestination ? `自动转写：${audioDestination}` : '请先在 AI 设置验证语音或配置独立转写。'}</div>
                </div>
                {audioMutation.isPending ? (
                  <div className="flex items-center gap-2 text-[12.5px] text-[#8b8b98]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在转写，长录音需要几分钟…
                  </div>
                ) : null}
                {audioResult ? (
                  <div className="space-y-3">
                    <div className="rounded-[10px] bg-[#fbfbfd] px-3 py-2 text-[12px] text-[#8b8b98]">
                      {audioResult.speakers.length ? `识别到 ${audioResult.speakers.length} 位说话人，请确认哪一位是主角：` : '此通道未区分说话人。仅在确认主要发言者就是主角时继续；多人访谈建议先核对逐字稿。'}
                    </div>
                    <div className="space-y-2">
                      {audioResult.speakers.map((speaker) => {
                        const value = `说话人${speaker.speaker}`;
                        const active = chosenSpeaker === value;
                        return (
                          <button
                            key={speaker.speaker}
                            type="button"
                            onClick={() => setChosenSpeaker(value)}
                            className={`w-full rounded-[10px] border px-3 py-2 text-left ${active ? 'border-[#e2dcff] bg-[#f7f4ff]' : 'border-[#f0f0f4] bg-white'}`}
                          >
                            <div className="flex items-center justify-between text-[12.5px]">
                              <span className="font-medium text-[#17171c]">{value}</span>
                              <span className="text-[11px] text-[#9a9aa6]">
                                {Math.round(speaker.durationMs / 1000)} 秒 · {speaker.count} 句
                              </span>
                            </div>
                            <div className="mt-1 line-clamp-1 text-[11.5px] text-[#8b8b98]">{speaker.preview}</div>
                          </button>
                        );
                      })}
                    </div>
                    <div className="max-h-[140px] overflow-y-auto rounded-[10px] bg-[#fbfbfd] px-3 py-2 text-[11.5px] leading-relaxed text-[#5f5f6d]">
                      {audioResult.preview}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setImportOpen(false)}>
              取消
            </Button>
            {importMode === 'text' ? (
              <Button
                size="sm"
                disabled={importMutation.isPending || !sourceTitle.trim() || rawText.trim().length < 20}
                onClick={() => importMutation.mutate()}
              >
                {importMutation.isPending ? '提交中…' : '开始蒸馏'}
              </Button>
            ) : audioResult ? (
              <Button size="sm" disabled={(audioResult.speakers.length > 0 && !chosenSpeaker) || distillMutation.isPending} onClick={() => {
                if (window.confirm('确认主角并将逐字稿交给当前全局模型蒸馏？可能产生费用。')) distillMutation.mutate();
              }}>
                {distillMutation.isPending ? '提交中…' : audioResult.speakers.length ? '确认主角并开始蒸馏' : '确认主要发言者为主角并蒸馏'}
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={!audioFile || !audioDestination || audioMutation.isPending}
                onClick={() => audioMutation.mutate()}
              >
                {audioMutation.isPending ? '转写中…' : '上传并转写'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 绑定账号 */}
      <Dialog open={bindOpen} onOpenChange={setBindOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>绑定账号</DialogTitle>
          </DialogHeader>
          <div className="text-[11.5px] text-[#9a9aa6]">
            仅可选择同客户（或尚未归属客户）的账号，不允许跨客户关联。同一人物可关联同客户下多个账号。
          </div>
          <div className="max-h-[320px] space-y-2 overflow-y-auto">
            {(accountsData?.items ?? [])
              .filter((account) => !account.clientId || !persona.clientId || account.clientId === persona.clientId)
              .map((account) => {
                const checked = selectedAccounts.includes(account.id);
                return (
                  <div
                    key={account.id}
                    className={cn(
                      'flex items-center gap-3 rounded-[12px] border px-3 py-2.5 text-[13px] transition',
                      checked
                        ? 'border-[#e2dcff] bg-[#f7f4ff]'
                        : 'border-[#f0f0f4] bg-white hover:bg-[#fafafc]',
                    )}
                  >
                    <label className="flex flex-1 cursor-pointer items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) => {
                          if (event.target.checked) {
                            setSelectedAccounts((prev) => [...prev, account.id]);
                            setPrimaryAccountId((prev) => prev ?? account.id);
                          } else {
                            setSelectedAccounts((prev) => prev.filter((aid) => aid !== account.id));
                            setPrimaryAccountId((prev) => (prev === account.id ? null : prev));
                          }
                        }}
                        className="h-4 w-4 accent-[#5b3df5]"
                      />
                      <span className="flex-1 truncate text-[#17171c]">{account.accountName}</span>
                    </label>
                    {checked && (
                      <label className="flex items-center gap-1 text-[11.5px] text-[#5b3df5] whitespace-nowrap cursor-pointer">
                        <input
                          type="radio"
                          name="persona-primary-account"
                          checked={primaryAccountId === account.id}
                          onChange={() => setPrimaryAccountId(account.id)}
                          className="accent-[#5b3df5]"
                        />
                        主要出镜
                      </label>
                    )}
                  </div>
                );
              })}
          </div>
          <div className="text-[11.5px] text-[#9a9aa6]">
            主要出镜账号生成脚本时会按该人物的完整资料与口吻写；关联的其他账号仅把该人物作为对比视角或配角，不混用口吻。人物私密内容不会作为公开脚本素材。
          </div>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setBindOpen(false)}>
              取消
            </Button>
            <Button size="sm" disabled={bindMutation.isPending} onClick={() => bindMutation.mutate()}>
              {bindMutation.isPending ? '保存中…' : '保存绑定'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 选题角度 */}
      <Dialog open={anglesOpen} onOpenChange={setAnglesOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>从这个事件生成的选题角度</DialogTitle>
          </DialogHeader>
          {anglesLoading ? (
            <div className="flex items-center gap-2 py-8 text-[13px] text-[#8b8b98]">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在生成…
            </div>
          ) : (
            <div className="space-y-3">
              {angles.map((angle, index) => (
                <div key={`${angle.title}-${index}`} className="rounded-[14px] border border-[#f0f0f4] bg-[#fbfbfd] p-4">
                  <div className="text-[13.5px] font-semibold text-[#17171c]">
                    {index + 1}. {angle.title}
                  </div>
                  <div className="mt-1.5 text-[12px] text-[#5f5f6d]">开场：{angle.hook}</div>
                  <div className="mt-1 text-[12px] text-[#5f5f6d]">角度：{angle.angle}</div>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button
              variant="secondary"
              size="sm"
              disabled={angles.length === 0}
              onClick={() =>
                copyText(
                  angles
                    .map((angle, index) => `${index + 1}. ${angle.title}\n开场：${angle.hook}\n角度：${angle.angle}`)
                    .join('\n\n'),
                  '选题角度',
                )
              }
            >
              <Copy className="mr-1 h-3.5 w-3.5" />
              复制全部
            </Button>
            <Button size="sm" onClick={() => setAnglesOpen(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default PersonaDetailPage;
