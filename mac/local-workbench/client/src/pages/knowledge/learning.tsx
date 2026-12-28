import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  FileText,
  Globe2,
  Loader2,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';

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
import {
  KNOWLEDGE_ORIGIN_LABELS,
  KNOWLEDGE_SCOPE_LABELS,
  KNOWLEDGE_SOURCE_TYPE_LABELS,
  KNOWLEDGE_STATUS_LABELS,
  type KnowledgeDoc,
  type KnowledgeDocDetail,
  type KnowledgeOriginType,
  type KnowledgeScope,
  type KnowledgeSourceType,
} from '@shared/api.interface';
import {
  confirmDocToGlobal,
  createTextDoc,
  disableDoc,
  enableDoc,
  getDoc,
  listDocs,
  relearnDoc,
  removeDoc,
  searchKnowledge,
  updateDoc,
  uploadDoc,
  knowledgeAudioOptions,
  type KnowledgeUploadMeta,
} from '@client/src/api/knowledge-learning';
import { getList as listAccounts } from '@client/src/api/accounts';
import { getList as listClients } from '@client/src/api/clients';
import { listPersonas } from '@client/src/api/personas';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { cn } from '@client/src/lib/utils';

const MAX_UPLOAD_BYTES = 1024 * 1024;
const ACCEPT_EXTENSIONS =
  '.pdf,.doc,.docx,.xls,.xlsx,.csv,.md,.markdown,.txt,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac';

const statusClass: Record<string, string> = {
  pending: 'tag-peach',
  processing: 'tag-peach',
  completed: 'tag-mint',
  failed: 'tag-blush',
  disabled: 'tag-neutral',
};

const originClass: Record<string, string> = {
  platform_rule: 'tag-blue',
  course_view: 'tag-lavender',
  personal_experience: 'tag-mint',
  unknown: 'tag-neutral',
};

const scopeClass: Record<string, string> = {
  global: 'tag-blue',
  client: 'tag-lavender',
  account: 'tag-mint',
  persona: 'tag-blush',
};

const sourceIcon = (type: KnowledgeSourceType) => {
  if (type === 'audio') return Volume2;
  if (type === 'video') return PlayCircle;
  if (type === 'pdf' || type === 'word' || type === 'text' || type === 'markdown' || type === 'txt') return FileText;
  return BookOpenCheck;
};

const formatSize = (bytes: number) => {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
};

const formatTime = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const defaultMeta = (): KnowledgeUploadMeta & { text: string } => ({
  title: '',
  scope: 'global',
  clientId: '',
  accountId: '',
  personaId: '',
  sourceOrigin: 'unknown',
  publisher: '',
  sourceDate: '',
  text: '',
});

const LearningPage = () => {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [keyword, setKeyword] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchAccountId, setSearchAccountId] = useState('');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<'file' | 'text'>('file');
  const [meta, setMeta] = useState(defaultMeta());
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const { data: audioOptions = [] } = useQuery({ queryKey: ['knowledge-audio-options'], queryFn: knowledgeAudioOptions, enabled: uploadOpen && uploadMode === 'file' && !!pickedFile && /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(pickedFile.name) });
  const audioDestination = audioOptions[0] ?? '';
  const [dragOver, setDragOver] = useState(false);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'items' | 'raw' | 'info'>('items');
  const [deleting, setDeleting] = useState<KnowledgeDoc | null>(null);

  const { data, isFetching, refetch } = useQuery({
    queryKey: ['knowledge-learning', statusFilter, keyword],
    queryFn: () =>
      listDocs({
        status: statusFilter || undefined,
        keyword: keyword || undefined,
      }),
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return items.some((item) => item.status === 'pending' || item.status === 'processing') ? 3000 : false;
    },
  });

  const { data: detail, isFetching: detailLoading } = useQuery({
    queryKey: ['knowledge-learning-detail', detailId],
    queryFn: () => getDoc(detailId!),
    enabled: !!detailId,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'pending' || status === 'processing' ? 2000 : false;
    },
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounts', 'knowledge-learning'],
    queryFn: () => listAccounts({ page: 1, pageSize: 100 }),
  });
  const { data: clientsData } = useQuery({
    queryKey: ['clients', 'knowledge-learning'],
    queryFn: () => listClients({ page: 1, pageSize: 100 }),
  });
  const { data: personasData } = useQuery({
    queryKey: ['personas', 'knowledge-learning'],
    queryFn: () => listPersonas(),
  });
  const accounts = accountsData?.items ?? [];
  const clients = clientsData?.items ?? [];
  const personas = personasData?.items ?? [];

  const { data: searchResult, isFetching: searching } = useQuery({
    queryKey: ['knowledge-learning-search', searchInput, searchAccountId],
    queryFn: () => searchKnowledge({ q: searchInput, accountId: searchAccountId || undefined, limit: 12 }),
    enabled: !!searchInput,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['knowledge-learning'] });
    queryClient.invalidateQueries({ queryKey: ['knowledge-learning-detail'] });
    queryClient.invalidateQueries({ queryKey: ['knowledge-learning-search'] });
  };

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (uploadMode === 'file') {
        if (!pickedFile) throw new Error('请先选择要上传的资料文件');
        const isAudio = /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(pickedFile.name);
        if (isAudio && !window.confirm(`确认将录音交给 ${audioDestination} 转写，并将逐字稿交给当前全局模型学习？可能产生费用。`)) throw new Error('已取消，录音未发送');
        return uploadDoc(pickedFile, meta, isAudio ? audioDestination : undefined);
      }
      if (!meta.text.trim()) throw new Error('请先粘贴要学习的文本内容');
      return createTextDoc({ ...meta, text: meta.text });
    },
    onSuccess: (result) => {
      if (result.duplicate) {
        toast.info('这份文件之前已经上传过，直接复用已有资料，不重复学习、不重复消耗');
      } else {
        toast.success('资料已提交，正在自动学习（解析 → 分类 → 提炼可应用方法）');
      }
      setUploadOpen(false);
      setPickedFile(null);
  
      setMeta(defaultMeta());
      invalidate();
      setDetailId(result.doc.id);
      setDetailTab('items');
    },
    onError: (error) => toast.error(extractErrorMessage(error, '上传失败')),
  });

  const relearnMutation = useMutation({
    mutationFn: async (id: string) => {
      const doc = detail?.id === id ? detail : docs.find(d => d.id === id);
      if (doc?.sourceType !== 'audio') return relearnDoc(id);
      if (doc.charCount) {
        const interrupted = doc.status === 'processing';
        const warning = interrupted ? '上次提炼可能已计费，请先核对账单。' : '';
        if (!window.confirm(`${warning}确认把已有逐字稿交给当前模型重新学习？可能产生费用，不会重新转写录音。`)) throw new Error('已取消，逐字稿未发送');
        return relearnDoc(id, undefined, interrupted);
      }
      const routes = await knowledgeAudioOptions();
      if (!routes.length) throw new Error('未配置转写服务，录音不会发送');
      const route = routes[0];
      if (!window.confirm(`确认向 ${route} 提交原录音并继续转写？若线路已更换将重新处理。逐字稿交给当前模型学习，可能计费。`)) throw new Error('未确认，已取消');
      const retry = !!doc.error?.includes('计费') && window.confirm('请先核对账单。确认重试计费未知片段？可能重复付费。');
      return relearnDoc(id,route,retry);
    },
    onSuccess: () => {
      toast.success('已重新开始学习');
      invalidate();
    },
    onError: (error) => toast.error(extractErrorMessage(error, '重新学习失败')),
  });

  const disableMutation = useMutation({
    mutationFn: (id: string) => disableDoc(id),
    onSuccess: () => {
      toast.success('已停用，该资料不再参与选题/脚本检索');
      invalidate();
    },
    onError: (error) => toast.error(extractErrorMessage(error, '停用失败')),
  });

  const enableMutation = useMutation({
    mutationFn: (id: string) => enableDoc(id),
    onSuccess: () => {
      toast.success('已恢复启用');
      invalidate();
    },
    onError: (error) => toast.error(extractErrorMessage(error, '恢复失败')),
  });

  const confirmGlobalMutation = useMutation({
    mutationFn: (id: string) => confirmDocToGlobal(id),
    onSuccess: () => {
      toast.success('已确认转为全局通用，其他客户/账号的创作也会按相关性引用');
      invalidate();
    },
    onError: (error) => toast.error(extractErrorMessage(error, '转全局失败')),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => removeDoc(id),
    onSuccess: () => {
      toast.success('资料已删除，原文件已清理');
      setDeleting(null);
      if (detailId) setDetailId(null);
      invalidate();
    },
    onError: (error) => toast.error(extractErrorMessage(error, '删除失败')),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; body: Partial<KnowledgeUploadMeta> }) => updateDoc(payload.id, payload.body),
    onSuccess: () => {
      toast.success('资料信息已更新');
      invalidate();
    },
    onError: (error) => toast.error(extractErrorMessage(error, '保存失败')),
  });

  const docs = data?.items ?? [];
  const counts = data?.counts ?? {};
  const selectedAccount = accounts.find((a) => a.id === searchAccountId);

  const filterTabs = useMemo(
    () => [
      { key: '', label: '全部', count: counts.all ?? 0 },
      { key: 'completed', label: '已完成', count: counts.completed ?? 0 },
      { key: 'processing', label: '学习中', count: (counts.processing ?? 0) + (counts.pending ?? 0) },
      { key: 'failed', label: '学习失败', count: counts.failed ?? 0 },
      { key: 'disabled', label: '已停用', count: counts.disabled ?? 0 },
    ],
    [counts],
  );

  const handlePickFile = (file: File | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    const ext = lower.slice(lower.lastIndexOf('.'));
    const isAudio = /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(file.name);
    if (file.size > (isAudio ? 500 * 1024 * 1024 : MAX_UPLOAD_BYTES)) {
      toast.error(isAudio ? '单个录音不能超过 500MB' : '单个资料文件不能超过 1MB，请拆分或压缩后再上传');
      return;
    }
    if (['.mp4', '.mov', '.avi', '.mkv', '.webm', '.m4v', '.flv'].includes(ext)) {
      toast.error('视频学习能力暂未开放（已预留），请上传音频或整理成文字资料后再学习');
      return;
    }
    const acceptList = ACCEPT_EXTENSIONS.split(',');
    if (!acceptList.includes(ext)) {
      toast.error('不支持的文件类型。支持：PDF、Word、Excel、CSV、Markdown、TXT、常见音频');
      return;
    }
    setPickedFile(file);

    if (!meta.title) setMeta((prev) => ({ ...prev, title: file.name.replace(/\.[^.]+$/, '') }));
  };

  const metaValid = useMemo(() => {
    if (meta.scope === 'client') return !!meta.clientId;
    if (meta.scope === 'account') return !!meta.accountId;
    if (meta.scope === 'persona') return !!meta.personaId;
    return true;
  }, [meta]);

  const renderMetaForm = () => (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-[11.5px] text-[#8b8b98]">资料标题</Label>
          <Input
            value={meta.title ?? ''}
            onChange={(event) => setMeta({ ...meta, title: event.target.value })}
            placeholder="不填则使用文件名"
            maxLength={200}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-[11.5px] text-[#8b8b98]">来源性质（决定引用时的可信度提示）</Label>
          <select
            value={meta.sourceOrigin}
            onChange={(event) => setMeta({ ...meta, sourceOrigin: event.target.value as KnowledgeOriginType })}
            className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
          >
            {(Object.keys(KNOWLEDGE_ORIGIN_LABELS) as KnowledgeOriginType[]).map((key) => (
              <option key={key} value={key}>
                {KNOWLEDGE_ORIGIN_LABELS[key]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-[11.5px] text-[#8b8b98]">作用范围</Label>
          <select
            value={meta.scope}
            onChange={(event) => setMeta({ ...meta, scope: event.target.value as KnowledgeScope })}
            className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
          >
            {(Object.keys(KNOWLEDGE_SCOPE_LABELS) as KnowledgeScope[]).map((key) => (
              <option key={key} value={key}>
                {KNOWLEDGE_SCOPE_LABELS[key]}
              </option>
            ))}
          </select>
        </div>
        {meta.scope === 'client' ? (
          <div className="space-y-1.5">
            <Label className="text-[11.5px] text-[#8b8b98]">所属客户</Label>
            <select
              value={meta.clientId}
              onChange={(event) => setMeta({ ...meta, clientId: event.target.value })}
              className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
            >
              <option value="">选择客户</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.clientName}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {meta.scope === 'account' ? (
          <div className="space-y-1.5">
            <Label className="text-[11.5px] text-[#8b8b98]">所属账号</Label>
            <select
              value={meta.accountId}
              onChange={(event) => setMeta({ ...meta, accountId: event.target.value })}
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
        ) : null}
        {meta.scope === 'persona' ? (
          <div className="space-y-1.5">
            <Label className="text-[11.5px] text-[#8b8b98]">所属人物志</Label>
            <select
              value={meta.personaId}
              onChange={(event) => setMeta({ ...meta, personaId: event.target.value })}
              className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
            >
              <option value="">选择人物志</option>
              {personas.map((persona) => (
                <option key={persona.id} value={persona.id}>
                  {persona.name}
                  {persona.clientName ? `（${persona.clientName}）` : ''}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label className="text-[11.5px] text-[#8b8b98]">发布者 / 来源</Label>
          <Input
            value={meta.publisher ?? ''}
            onChange={(event) => setMeta({ ...meta, publisher: event.target.value })}
            placeholder="例如：抖音电商学习中心 / 某课程"
            maxLength={100}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-[11.5px] text-[#8b8b98]">资料日期（用于判断新旧）</Label>
          <Input
            type="date"
            value={meta.sourceDate ?? ''}
            onChange={(event) => setMeta({ ...meta, sourceDate: event.target.value })}
          />
        </div>
      </div>
      {meta.scope !== 'global' ? (
        <div className="flex items-start gap-2 rounded-[12px] border border-[#ffe2c6] bg-[#fff8f1] px-3 py-2 text-[12px] leading-relaxed text-[#a05a1f]">
          <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>
            这是一份「{KNOWLEDGE_SCOPE_LABELS[meta.scope as KnowledgeScope]}」资料：默认只会被对应的客户/账号/人物志在创作时按相关性引用，
            不会自动进入全局通用；如需给其他客户或账号参考，需要在资料详情里由你人工确认「转为全局通用」。
          </span>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="p-6 lg:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#17171c]">知识学习</h1>
          <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-[#6f6f7d]">
            上传资料 → 自动解析与转写 → 自动分类、提炼可应用方法与出处 → 完成后供选题、脚本和 AI 检索调用。
            内容方法论仍保留在左侧「内容方法论」中，这里专注资料的沉淀与复用。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={cn('mr-1 h-4 w-4', isFetching && 'animate-spin')} />
            刷新
          </Button>
          <Button size="sm" onClick={() => setUploadOpen(true)}>
            <Upload className="mr-1 h-4 w-4" />
            上传资料
          </Button>
        </div>
      </div>

      {/* 检索：验证「按相关性检索」与作用域隔离 */}
      <Card className="mt-5 rounded-[18px]">
        <CardContent className="p-5">
          <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-[#17171c]">
            <Search className="h-4 w-4 text-[#5b3df5]" />
            按相关性检索已沉淀的方法
            <span className="text-[11.5px] font-normal text-[#8b8b98]">
              选题、脚本、AI 助手调用知识库时使用的是同一套相关性检索与作用域过滤
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="按标题 / 分类 / 原文 / 方法关键词筛选列表…"
              className="h-8 w-[260px] rounded-[8px] text-[12.5px]"
            />
            <span className="text-[11.5px] text-[#8b8b98]">或</span>
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="输入一个创作主题，测试相关性检索（如：开头钩子、算账、避坑）"
              className="h-8 flex-1 min-w-[240px] rounded-[8px] text-[12.5px]"
            />
            <select
              value={searchAccountId}
              onChange={(event) => setSearchAccountId(event.target.value)}
              className="h-8 rounded-[8px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
            >
              <option value="">按全部可检索范围（全局）</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  按账号检索：{account.accountName}
                </option>
              ))}
            </select>
          </div>
          {searchInput ? (
            <div className="mt-3 rounded-[14px] border border-[#f0f0f4] bg-[#fbfbfd] p-4">
              <div className="flex items-center gap-2 text-[12px] text-[#8b8b98]">
                {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                检索「{searchInput}」
                {selectedAccount ? `（账号：${selectedAccount.accountName}，含其客户/人物志专属资料）` : '（仅全局 + 无归属的通用资料）'}
                {searchResult ? `，命中 ${searchResult.total} 条` : ''}
              </div>
              {searchResult && searchResult.items.length === 0 ? (
                <div className="mt-2 text-[12px] text-[#8b8b98]">没有检索到已完成的资料条目。可以先上传资料完成学习后再试。</div>
              ) : null}
              <div className="mt-3 space-y-2">
                {(searchResult?.items ?? []).map((hit) => (
                  <div key={hit.item.id} className="rounded-[12px] border border-[#f0f0f4] bg-white px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="tag-pill tag-mint">相关度 {hit.score}</span>
                      <span className="tag-pill tag-lavender">{hit.item.category || '未分类'}</span>
                      <span className={cn('tag-pill', scopeClass[hit.doc.scope])}>
                        {KNOWLEDGE_SCOPE_LABELS[hit.doc.scope] ?? hit.doc.scope}
                      </span>
                      <span className={cn('tag-pill', originClass[hit.item.originType])}>
                        {KNOWLEDGE_ORIGIN_LABELS[hit.item.originType]}
                      </span>
                      <span className="text-[13px] font-semibold text-[#17171c]">{hit.item.title}</span>
                    </div>
                    <div className="mt-1.5 text-[12.5px] leading-relaxed text-[#3f3f4c]">{hit.item.content}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-[#8b8b98]">
                      <span>
                        来源《{hit.doc.title}》{hit.item.sourceLocator ? `｜${hit.item.sourceLocator}` : ''}
                      </span>
                      {hit.doc.sourceDate ? <span>｜资料日期 {hit.doc.sourceDate}</span> : null}
                      {hit.item.applicableScene ? <span>｜适用：{hit.item.applicableScene}</span> : null}
                      <button
                        type="button"
                        className="text-[#5b3df5] hover:underline"
                        onClick={() => {
                          setDetailId(hit.doc.id);
                          setDetailTab('items');
                        }}
                      >
                        查看资料
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* 状态筛选 */}
      <div className="mt-5 flex flex-wrap items-center gap-1.5">
        {filterTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={cn(
              'rounded-full px-3 py-1.5 text-[12px] transition',
              statusFilter === tab.key
                ? 'bg-[#5b3df5] text-white'
                : 'bg-white text-[#5f5f6d] ring-1 ring-inset ring-[#e9e9f0] hover:bg-[#f7f7fa]',
            )}
          >
            {tab.label} {tab.count > 0 ? `(${tab.count})` : ''}
          </button>
        ))}
      </div>

      {/* 资料列表 */}
      <div className="mt-4 space-y-3">
        {docs.length === 0 && !isFetching ? (
          <Card className="rounded-[18px]">
            <CardContent className="flex flex-col items-center justify-center gap-3 p-10 text-center">
              <BookOpenCheck className="h-10 w-10 text-[#c9c9d6]" />
              <div className="text-[13px] text-[#8b8b98]">
                还没有学习资料。上传 PDF、Word、Excel/CSV、Markdown、TXT、音频，或粘贴文字，系统会自动学习并沉淀成可调用的方法。
              </div>
              <Button size="sm" onClick={() => setUploadOpen(true)}>
                <Upload className="mr-1 h-4 w-4" />
                上传第一份资料
              </Button>
            </CardContent>
          </Card>
        ) : null}
        {docs.map((doc) => {
          const Icon = sourceIcon(doc.sourceType);
          const busy = doc.status === 'pending' || doc.status === 'processing';
          return (
            <Card key={doc.id} className="rounded-[18px]">
              <CardContent className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      setDetailId(doc.id);
                      setDetailTab('items');
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Icon className="h-4 w-4 text-[#5b3df5]" />
                      <span className="text-[14px] font-semibold text-[#17171c]">{doc.title}</span>
                      <span className={cn('tag-pill', statusClass[doc.status])}>
                        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                        {KNOWLEDGE_STATUS_LABELS[doc.status]}
                      </span>
                      <span className="tag-pill tag-neutral">{KNOWLEDGE_SOURCE_TYPE_LABELS[doc.sourceType]}</span>
                      <span className={cn('tag-pill', scopeClass[doc.scope])}>{KNOWLEDGE_SCOPE_LABELS[doc.scope]}</span>
                      <span className={cn('tag-pill', originClass[doc.sourceOrigin])}>
                        {KNOWLEDGE_ORIGIN_LABELS[doc.sourceOrigin]}
                      </span>
                      {doc.scope !== 'global' && !doc.scopeConfirmed ? (
                        <span className="tag-pill tag-peach">专属 · 未确认转全局</span>
                      ) : null}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#8b8b98]">
                      <span>{doc.fileName || '粘贴文本'}</span>
                      <span>{formatSize(doc.fileSize)}</span>
                      {doc.charCount > 0 ? <span>{doc.charCount} 字</span> : null}
                      {doc.clientName ? <span>客户：{doc.clientName}</span> : null}
                      {doc.accountName ? <span>账号：{doc.accountName}</span> : null}
                      {doc.sourceDate ? <span>资料日期：{doc.sourceDate}</span> : null}
                      <span>{formatTime(doc.createdAt)}</span>
                    </div>
                    {doc.summary ? (
                      <div className="mt-2 line-clamp-2 text-[12.5px] leading-relaxed text-[#5f5f6d]">{doc.summary}</div>
                    ) : null}
                    {busy ? (
                      <div className="mt-2 flex items-center gap-2 text-[12px] text-[#b4581b]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {doc.progress || '排队中…'}
                      </div>
                    ) : null}
                    {doc.parseNote ? (
                      <div className="mt-2 flex items-start gap-1.5 text-[12px] leading-relaxed text-[#a05a1f]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                        {doc.parseNote}
                      </div>
                    ) : null}
                    {doc.status === 'failed' && doc.error ? (
                      <div className="mt-2 flex items-start gap-1.5 rounded-[10px] bg-[#fff4f6] px-2.5 py-2 text-[12px] leading-relaxed text-[#b4295a]">
                        <XCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                        {doc.error}
                      </div>
                    ) : null}
                    {doc.categories.length > 0 ? (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {doc.categories.slice(0, 6).map((category) => (
                          <span key={category.name} className="tag-pill tag-lavender">
                            {category.name}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </button>
                  <div className="flex flex-shrink-0 flex-wrap items-center gap-1.5">
                    {doc.status === 'failed' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => relearnMutation.mutate(doc.id)}
                        disabled={relearnMutation.isPending}
                      >
                        <RefreshCw className="mr-1 h-3.5 w-3.5" />
                        重试学习
                      </Button>
                    ) : null}
                    {doc.status === 'disabled' ? (
                      <Button size="sm" variant="secondary" onClick={() => enableMutation.mutate(doc.id)}>
                        <PlayCircle className="mr-1 h-3.5 w-3.5" />
                        恢复启用
                      </Button>
                    ) : null}
                    {doc.status === 'completed' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => disableMutation.mutate(doc.id)}
                        title="停用：保留资料但不参与选题/脚本检索"
                      >
                        停用
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => setDeleting(doc)} title="删除资料">
                      <Trash2 className="h-3.5 w-3.5 text-[#b4295a]" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* 上传 / 粘贴资料 */}
      <Dialog open={uploadOpen} onOpenChange={(open) => !open && setUploadOpen(false)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>上传资料并自动学习</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-1.5 rounded-full bg-[#f4f4f8] p-1 text-[12px] w-fit">
            <button
              type="button"
              onClick={() => setUploadMode('file')}
              className={cn('rounded-full px-3 py-1.5', uploadMode === 'file' ? 'bg-white font-medium text-[#17171c] shadow-sm' : 'text-[#6f6f7d]')}
            >
              上传文件
            </button>
            <button
              type="button"
              onClick={() => setUploadMode('text')}
              className={cn('rounded-full px-3 py-1.5', uploadMode === 'text' ? 'bg-white font-medium text-[#17171c] shadow-sm' : 'text-[#6f6f7d]')}
            >
              粘贴文本
            </button>
          </div>
          <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1">
            {uploadMode === 'file' ? (
              <div>
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragOver(false);
                    handlePickFile(event.dataTransfer.files?.[0] ?? null);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={cn(
                    'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed px-4 py-8 text-center transition',
                    dragOver ? 'border-[#5b3df5] bg-[#f6f3ff]' : 'border-[#dcdce6] bg-[#fbfbfd] hover:border-[#b9a8ff]',
                  )}
                >
                  <Upload className="h-7 w-7 text-[#5b3df5]" />
                  {pickedFile ? (
                    <>
                      <div className="text-[13px] font-medium text-[#17171c]">{pickedFile.name}</div>
                      <div className="text-[11.5px] text-[#8b8b98]">
                        {formatSize(pickedFile.size)} · 点击可重新选择
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[13px] text-[#3f3f4c]">点击选择文件，或把文件拖到这里</div>
                      <div className="text-[11.5px] text-[#8b8b98]">
                        支持 PDF、Word（doc/docx）、Excel（xls/xlsx）、CSV、Markdown、TXT、音频（mp3/wav/m4a/aac/ogg/flac），单个不超过 500MB；
                        视频学习暂未开放（已预留）
                      </div>
                    </>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPT_EXTENSIONS}
                  className="hidden"
                  onChange={(event) => {
                    handlePickFile(event.target.files?.[0] ?? null);
                    event.target.value = '';
                  }}
                />
                {pickedFile && /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(pickedFile.name) ? <p className="mt-2 text-xs text-muted-foreground">{audioDestination ? `自动转写：${audioDestination}` : '请先在 AI 设置验证语音或配置独立转写。'}</p> : null}
                <div className="mt-2 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[#8b8b98]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                  <span>
                    同一份文件（内容相同）重复上传时不会重复保存、不会重复学习重复消耗；音频原文件会保存在本机，转写与提炼不会写入任何人物志；
                    音频先解码并按 90 秒自动分段；自动匹配线路，提交前确认费用和接收方，计费状态未知时不会自动重试。
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label className="text-[11.5px] text-[#8b8b98]">粘贴要学习的文本（文章、课程笔记、平台规则等）</Label>
                <Textarea
                  value={meta.text}
                  onChange={(event) => setMeta({ ...meta, text: event.target.value })}
                  className="min-h-[180px] text-[12.5px]"
                  placeholder="把资料原文粘贴到这里…"
                />
              </div>
            )}
            {renderMetaForm()}
          </div>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setUploadOpen(false)}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={uploadMutation.isPending || !metaValid || (uploadMode === 'file' ? !pickedFile || (/\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(pickedFile.name) && !audioDestination) : !meta.text.trim())}
              onClick={() => uploadMutation.mutate()}
            >
              {uploadMutation.isPending ? (
                <>
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                  提交中…
                </>
              ) : (
                <>
                  <ClipboardPaste className="mr-1 h-4 w-4" />
                  开始学习
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 资料详情 */}
      <Dialog
        open={!!detailId}
        onOpenChange={(open) => {
          if (!open) setDetailId(null);
        }}
      >
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span className="truncate">{detail?.title ?? '资料详情'}</span>
              {detail ? (
                <>
                  <span className={cn('tag-pill', statusClass[detail.status])}>
                    {KNOWLEDGE_STATUS_LABELS[detail.status]}
                  </span>
                  <span className="tag-pill tag-neutral">{KNOWLEDGE_SOURCE_TYPE_LABELS[detail.sourceType]}</span>
                  <span className={cn('tag-pill', scopeClass[detail.scope])}>{KNOWLEDGE_SCOPE_LABELS[detail.scope]}</span>
                </>
              ) : null}
            </DialogTitle>
          </DialogHeader>
          {detailLoading && !detail ? (
            <div className="flex items-center gap-2 py-10 text-[13px] text-[#8b8b98]">
              <Loader2 className="h-4 w-4 animate-spin" />
              加载中…
            </div>
          ) : null}
          {detail ? (
            <div className="max-h-[66vh] space-y-4 overflow-y-auto pr-1">
              {(detail.status === 'pending' || detail.status === 'processing') ? (
                <div className="flex items-center gap-2 rounded-[12px] border border-[#ffe2c6] bg-[#fff8f1] px-3 py-2.5 text-[12.5px] text-[#a05a1f]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {detail.progress || '排队中…'}（完成后自动刷新）
                </div>
              ) : null}
              {detail.status === 'failed' ? (
                <div className="flex items-start gap-2 rounded-[12px] border border-[#ffd7e1] bg-[#fff4f6] px-3 py-2.5 text-[12.5px] leading-relaxed text-[#b4295a]">
                  <XCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                  <div className="flex-1">
                    <div className="font-medium">学习失败</div>
                    <div className="mt-1">{detail.error || '未知错误'}</div>
                    {detail.parseNote ? <div className="mt-1 text-[#a05a1f]">{detail.parseNote}</div> : null}
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => relearnMutation.mutate(detail.id)}>
                    重试
                  </Button>
                </div>
              ) : null}
              {detail.parseNote ? (
                <div className="flex items-start gap-2 rounded-[12px] border border-[#ffe2c6] bg-[#fff8f1] px-3 py-2 text-[12px] leading-relaxed text-[#a05a1f]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                  {detail.parseNote}
                </div>
              ) : null}

              {detail.scope !== 'global' && detail.status !== 'processing' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] px-3 py-2.5">
                  <div className="flex items-start gap-2 text-[12px] leading-relaxed text-[#5f5f6d]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#a05a1f]" />
                    <span>
                      这是一份「{KNOWLEDGE_SCOPE_LABELS[detail.scope]}」资料（{detail.scopeConfirmed ? '已确认' : '尚未确认转全局'}）：
                      默认只对 {detail.clientName || detail.accountName || '所属对象'} 可用。
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => confirmGlobalMutation.mutate(detail.id)}
                    disabled={confirmGlobalMutation.isPending}
                  >
                    <Globe2 className="mr-1 h-3.5 w-3.5" />
                    {detail.scopeConfirmed ? '保持为全局' : '确认转为全局通用'}
                  </Button>
                </div>
              ) : null}

              <div className="flex items-center gap-1.5 rounded-full bg-[#f4f4f8] p-1 text-[12px] w-fit">
                {(
                  [
                    { key: 'items', label: `可应用方法（${detail.items.length}）` },
                    { key: 'raw', label: '原文与定位' },
                    { key: 'info', label: '资料信息' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setDetailTab(tab.key)}
                    className={cn(
                      'rounded-full px-3 py-1.5',
                      detailTab === tab.key ? 'bg-white font-medium text-[#17171c] shadow-sm' : 'text-[#6f6f7d]',
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {detailTab === 'items' ? (
                <div className="space-y-3">
                  {detail.summary ? (
                    <div className="rounded-[14px] border border-[#f0f0f4] bg-[#fbfbfd] p-4">
                      <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#17171c]">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#0f8a63]" />
                        资料摘要
                      </div>
                      <div className="mt-1.5 text-[12.5px] leading-relaxed text-[#3f3f4c]">{detail.summary}</div>
                    </div>
                  ) : null}
                  {detail.categories.length > 0 ? (
                    <div>
                      <div className="text-[12px] font-semibold text-[#17171c]">自动分类</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {detail.categories.map((category) => (
                          <div key={category.name} className="rounded-[12px] border border-[#f0f0f4] bg-white px-3 py-2">
                            <div className="text-[12.5px] font-medium text-[#17171c]">{category.name}</div>
                            {category.description ? (
                              <div className="mt-0.5 text-[11.5px] text-[#8b8b98]">{category.description}</div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {detail.conflicts.length > 0 ? (
                    <div className="rounded-[14px] border border-[#ffe2c6] bg-[#fff8f1] p-4">
                      <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#a05a1f]">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        冲突 / 过时提示（引用时请注意来源日期与来源性质）
                      </div>
                      <div className="mt-2 space-y-2">
                        {detail.conflicts.map((conflict, index) => (
                          <div key={`${conflict.topic}-${index}`} className="text-[12.5px] leading-relaxed text-[#5f3a12]">
                            <span className="font-medium">{conflict.topic}：</span>
                            {conflict.detail}
                            {conflict.suggestion ? <div className="mt-0.5 text-[12px] text-[#a05a1f]">建议：{conflict.suggestion}</div> : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {detail.items.length === 0 ? (
                    <div className="rounded-[14px] border border-dashed border-[#e2e2ea] px-4 py-6 text-center text-[12.5px] text-[#8b8b98]">
                      {detail.status === 'completed'
                        ? '这份资料没有沉淀出可应用的方法条目（可能原文偏资讯或信息量较少），原文仍可查看与检索。'
                        : '学习完成后会在这里列出自动提炼的可应用方法与出处。'}
                    </div>
                  ) : null}
                  {detail.items.map((item) => (
                    <div key={item.id} className="rounded-[14px] border border-[#f0f0f4] bg-white p-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="tag-pill tag-lavender">{item.category || '未分类'}</span>
                        <span className="text-[13px] font-semibold text-[#17171c]">{item.title}</span>
                        {item.sourceLocator ? (
                          <span className="tag-pill tag-blue">
                            <Clock className="h-3 w-3" />
                            {item.sourceLocator}
                          </span>
                        ) : null}
                        <span className={cn('tag-pill', originClass[item.originType])}>
                          {KNOWLEDGE_ORIGIN_LABELS[item.originType]}
                        </span>
                        {item.sourceDate ? <span className="tag-pill tag-neutral">{item.sourceDate}</span> : null}
                      </div>
                      <div className="mt-2 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[#3f3f4c]">{item.content}</div>
                      {item.applicableScene ? (
                        <div className="mt-1.5 text-[11.5px] text-[#8b8b98]">适用场景：{item.applicableScene}</div>
                      ) : null}
                      {item.tags.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {item.tags.map((tag) => (
                            <span key={tag} className="tag-pill tag-neutral">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {detailTab === 'raw' ? (
                <div className="space-y-3">
                  {detail.sourceType === 'audio' && detail.durationSeconds > 0 ? (
                    <div className="text-[12px] text-[#8b8b98]">
                      音频时长约 {Math.floor(detail.durationSeconds / 60)} 分 {detail.durationSeconds % 60} 秒
                    </div>
                  ) : null}
                  {detail.textBlocks.length > 0 ? (
                    <div className="space-y-2">
                      {detail.textBlocks.map((block, index) => (
                        <div key={`${block.locator}-${index}`} className="rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] px-3 py-2.5">
                          <div className="tag-pill tag-blue mb-1.5">{block.locator}</div>
                          <div className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-[#3f3f4c]">{block.text}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="whitespace-pre-wrap rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] p-4 text-[12.5px] leading-relaxed text-[#3f3f4c]">
                      {detail.rawText || '暂无原文（可能尚未完成解析）'}
                    </div>
                  )}
                </div>
              ) : null}

              {detailTab === 'info' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-[11.5px] text-[#8b8b98]">资料标题</Label>
                    <Input
                      defaultValue={detail.title}
                      key={`title-${detail.id}`}
                      onBlur={(event) => {
                        const value = event.target.value.trim();
                        if (value && value !== detail.title) updateMutation.mutate({ id: detail.id, body: { title: value } });
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11.5px] text-[#8b8b98]">来源性质</Label>
                    <select
                      value={detail.sourceOrigin}
                      onChange={(event) =>
                        updateMutation.mutate({
                          id: detail.id,
                          body: { sourceOrigin: event.target.value as KnowledgeOriginType },
                        })
                      }
                      className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
                    >
                      {(Object.keys(KNOWLEDGE_ORIGIN_LABELS) as KnowledgeOriginType[]).map((key) => (
                        <option key={key} value={key}>
                          {KNOWLEDGE_ORIGIN_LABELS[key]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11.5px] text-[#8b8b98]">发布者 / 来源</Label>
                    <Input
                      defaultValue={detail.publisher}
                      key={`publisher-${detail.id}`}
                      onBlur={(event) => {
                        const value = event.target.value.trim();
                        if (value !== detail.publisher) updateMutation.mutate({ id: detail.id, body: { publisher: value } });
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11.5px] text-[#8b8b98]">资料日期</Label>
                    <Input
                      type="date"
                      defaultValue={detail.sourceDate ?? ''}
                      key={`date-${detail.id}`}
                      onChange={(event) =>
                        updateMutation.mutate({ id: detail.id, body: { sourceDate: event.target.value } })
                      }
                    />
                  </div>
                  <div className="space-y-1 rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] p-3 text-[12px] leading-relaxed text-[#5f5f6d] sm:col-span-2">
                    <div>原始文件：{detail.fileName || '粘贴文本'}（{formatSize(detail.fileSize)}）</div>
                    <div>字数：{detail.charCount} · 条目数：{detail.items.length} · 重试次数：{detail.attempts}</div>
                    <div>创建时间：{formatTime(detail.createdAt)} · 完成时间：{formatTime(detail.learnedAt)}</div>
                    <div>作用范围：{KNOWLEDGE_SCOPE_LABELS[detail.scope]}{detail.clientName ? `（客户：${detail.clientName}）` : ''}{detail.accountName ? `（账号：${detail.accountName}）` : ''}</div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter className="flex-wrap gap-2">
            {detail ? (
              <>
                {detail.status === 'completed' ? (
                  <Button size="sm" variant="ghost" onClick={() => disableMutation.mutate(detail.id)}>
                    停用
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" onClick={() => relearnMutation.mutate(detail.id)} disabled={(detail.status === 'processing' && detail.sourceType !== 'audio') || detail.status === 'disabled' || relearnMutation.isPending}>
                  <RefreshCw className="mr-1 h-3.5 w-3.5" />
                  重新学习
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleting(detail)}>
                  <Trash2 className="mr-1 h-3.5 w-3.5 text-[#b4295a]" />
                  删除
                </Button>
              </>
            ) : null}
            <Button size="sm" variant="secondary" onClick={() => setDetailId(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>删除这份学习资料？</DialogTitle>
          </DialogHeader>
          <div className="text-[12.5px] leading-relaxed text-[#5f5f6d]">
            「{deleting?.title}」的学习结果（分类、可应用方法）将不再可检索，原始文件会从本机清理。历史记录会保留删除标记，但不会出现在列表和创作依据中。
          </div>
          <DialogFooter>
            <Button size="sm" variant="secondary" onClick={() => setDeleting(null)}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={removeMutation.isPending}
              onClick={() => deleting && removeMutation.mutate(deleting.id)}
            >
              {removeMutation.isPending ? '删除中…' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default LearningPage;
