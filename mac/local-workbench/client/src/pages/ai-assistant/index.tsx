import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  Globe,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Pencil,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';

import { Button } from '@client/src/components/ui/button';
import { Card } from '@client/src/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { Textarea } from '@client/src/components/ui/textarea';
import type { AiWebSearchMode, AiThinkingMode } from '@shared/api.interface';
import * as aiApi from '@client/src/api/ai-assistant';
import { getApiErrorMessage } from '@client/src/lib/api-error';
import { cn } from '@client/src/lib/utils';
import {
  AI_PERMISSION_MODE_DESCRIPTIONS,
  AI_PERMISSION_MODE_LABELS,
  type AiChangeProposal,
  type AiConversation,
  type AiJumpLink,
  type AiMessage,
  type AiMessageMeta,
  type AiPermissionMode,
  type AiPermissionRequest,
  type AiSourceRef,
  type AiUploadResult,
} from '@shared/api.interface';

const EXAMPLE_QUESTIONS: { group: string; items: string[] }[] = [
  {
    group: '发布与进度',
    items: [
      '示例企业这个月发布作品数是多少？',
      '哪些账号最近三天没发布？',
      '梳理各客户工作进度和今天需处理的事',
    ],
  },
  {
    group: '选题与脚本',
    items: [
      '示例讲师跨境录脚本数是多少？并依次列出',
      '哪些选题已采用未写脚本？',
      '哪些脚本已定稿未发布？',
      '查找跨境物流脚本',
    ],
  },
  {
    group: '资料与运营',
    items: [
      '示例企业客户项目信息齐全度缺哪些？',
      '示例企业账号档案还有哪些未填项？',
      '最近哪个账号内容储备不足？',
    ],
  },
];

const SOURCE_STYLE: Record<string, { label: string; className: string }> = {
  business: { label: '内部业务数据', className: 'bg-[#f0f5ff] text-[#1d39c4] border-[#d6e4ff]' },
  knowledge: { label: '知识库/方法论', className: 'bg-[#f6ffed] text-[#389e0d] border-[#d9f7be]' },
  web: { label: '联网公开信息', className: 'bg-[#fffbe6] text-[#ad6800] border-[#ffe58f]' },
  upload: { label: '上传文件', className: 'bg-[#f9f0ff] text-[#722ed1] border-[#efdbff]' },
  model: { label: 'AI 模型通用知识', className: 'bg-[#f5f5f5] text-[#595959] border-[#e5e5e5]' },
};

const PERMISSION_ICON: Record<AiPermissionMode, typeof ShieldAlert> = {
  basic: ShieldAlert,
  advanced: ShieldCheck,
  open_max: ShieldCheck,
};

function formatClock(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function newKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function visibleText(value: string) {
  return value.replace(/\[Tool\s+Result\s+Name\s*:[^\]\r\n]*(?:\]|$)/gi, '').replace(/\[?\bspan_\d+\b\]?|\((?:start|end)_span\)/gi, '').trim();
}
function ExternalCitations({ citations }: { citations: NonNullable<AiMessageMeta['citations']> }) {
  const seen = new Set<string>();
  citations = citations.filter(c => {
    try {
      const link = new URL(c.url);
      if (!/^https?:$/.test(link.protocol) || link.username || link.password || seen.has(link.href) || /^(?:null|undefined|localhost)$/i.test(link.hostname)) return false;
      seen.add(link.href);
      return true;
    } catch { return false; }
  });
  if (!citations.length) return null;
  return <div className="mt-2 flex flex-wrap gap-1.5"><span className="text-[11px] text-muted-foreground">引用：</span>{citations.map((c) => <a key={c.url} href={c.url} target="_blank" rel="noreferrer" className="max-w-[260px] truncate rounded-md border border-[#ffe58f] bg-[#fffbe6] px-2 py-[2px] text-[11px] text-[#ad6800] hover:underline" title={c.url}>{c.title || c.url}</a>)}</div>;
}
function ProcessSummary({ meta }: { meta: AiMessageMeta }) {
  const steps = meta.processLog ?? [];
  if (!steps.length && !meta.reasoningSummary && !meta.usage && !meta.model && !meta.toolTrace?.length && !meta.actualThinking && !meta.elapsedMs) return null;
  return <details className="mt-2 text-[11px] text-muted-foreground">
    <summary className="cursor-pointer">过程记录</summary>
    <div className="mt-1 space-y-1 rounded-lg bg-slate-50 p-2">
      {meta.model && <div>{meta.model.label}</div>}
      {meta.actualThinking && <div>思考：{meta.actualThinking} · 联网：{meta.searchStatus ?? '未执行'}</div>}
      {steps.map((s,i) => <div key={i}>{s.status === 'error' ? '失败' : '完成'} · {visibleText(s.label)}{s.durationMs !== undefined ? `（${s.durationMs} ms）` : ''}</div>)}
      {meta.reasoningSummary && <div>推理摘要：{visibleText(meta.reasoningSummary)}</div>}
      {meta.elapsedMs != null && <div>耗时：{meta.elapsedMs} ms</div>}
      {meta.usage?.totalTokens != null && <div>Token：{meta.usage.totalTokens}</div>}
      <ToolTrace meta={meta} />
    </div>
  </details>;
}

function SourceChips({ sources }: { sources: AiSourceRef[] }) {
  sources = sources.filter(s => s.label?.trim() && s.kind !== 'model' && (s.count == null || s.count > 0) && !/暂无|未找到|无结果|未命中|未执行|未发送|待确认|未获得|未配置|失败/.test(s.label));
  if (!sources.length) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] text-muted-foreground">来源：</span>
      {sources.map((s, i) => {
        const style = SOURCE_STYLE[s.kind] ?? SOURCE_STYLE.model;
        return (
          <span
            key={`${s.kind}-${s.label}-${i}`}
            title={[s.detail, s.count !== undefined ? `共 ${s.count} 条` : ''].filter(Boolean).join('；')}
            className={cn(
              'inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2 py-[1px] text-[11px]',
              style.className,
            )}
          >
            {s.label}
            {s.count !== undefined ? `（${s.count}）` : ''}
          </span>
        );
      })}
    </div>
  );
}

function JumpLinks({ links }: { links: AiJumpLink[] }) {
  if (!links.length) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] text-muted-foreground">查看原页面：</span>
      {links.map((l) => (
        <Link
          key={l.path}
          to={l.path}
          className="inline-flex max-w-full items-center gap-1 truncate rounded-md border border-[#e4e0ff] bg-[#f7f5ff] px-2 py-[2px] text-[11.5px] text-[#5b3df5] hover:bg-[#efeaff]"
        >
          {l.label}
          <ChevronRight className="h-3 w-3 flex-shrink-0" />
        </Link>
      ))}
    </div>
  );
}

function ToolTrace({ meta }: { meta: AiMessageMeta }) {
  const [open, setOpen] = useState(false);
  const trace = meta.toolTrace ?? [];
  if (!trace.length) return null;
  const okCount = trace.filter((t) => t.ok).length;
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"
      >
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        查询过程：共 {trace.length} 步，成功 {okCount} 步
      </button>
      {open && (
        <div className="mt-1.5 space-y-1 rounded-lg border border-[#ececf1] bg-[#fafafc] p-2">
          {trace.map((t, i) => (
            <div key={`${t.name}-${i}`} className="flex items-start gap-2 text-[11.5px]">
              <span
                className={cn(
                  'mt-[5px] h-1.5 w-1.5 flex-shrink-0 rounded-full',
                  t.ok ? 'bg-[#52c41a]' : 'bg-[#ff4d4f]',
                )}
              />
              <div className="min-w-0 flex-1">
                <span className="font-medium text-foreground">{t.label}</span>
                {t.argsSummary ? <span className="ml-1 text-muted-foreground">（{t.argsSummary}）</span> : null}
                {t.count !== undefined ? <span className="ml-1 text-[#5b3df5]">→ {t.count} 条</span> : null}
                {t.error ? <span className="ml-1 text-[#cf1322]">{t.error}</span> : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface ProposalCardProps {
  proposal: AiChangeProposal;
  busy: boolean;
  onConfirm: (p: AiChangeProposal) => void;
  onCancel: (p: AiChangeProposal) => void;
  onUndo: (p: AiChangeProposal) => void;
  onAdjust: (p: AiChangeProposal) => void;
}

function ProposalCard({ proposal, busy, onConfirm, onCancel, onUndo, onAdjust }: ProposalCardProps) {
  const statusText: Record<string, { label: string; cls: string }> = {
    pending: { label: '待确认', cls: 'bg-[#fff7e6] text-[#ad4e00] border-[#ffd591]' },
    executed: { label: '已执行', cls: 'bg-[#f6ffed] text-[#389e0d] border-[#b7eb8f]' },
    cancelled: { label: '已取消', cls: 'bg-[#f5f5f5] text-[#595959] border-[#d9d9d9]' },
    stale: { label: '已失效', cls: 'bg-[#fff1f0] text-[#cf1322] border-[#ffa39e]' },
    failed: { label: '执行失败', cls: 'bg-[#fff1f0] text-[#cf1322] border-[#ffa39e]' },
    undone: { label: '已撤销', cls: 'bg-[#f5f5f5] text-[#595959] border-[#d9d9d9]' },
  };
  const st = statusText[proposal.status] ?? { label: proposal.status, cls: 'bg-[#f5f5f5] text-[#595959] border-[#d9d9d9]' };
  const pending = proposal.status === 'pending';
  const result = proposal.result as
    | {
        executed?: { targetLabel: string; fieldLabel: string; after: string }[];
        verification?: { text: string }[];
        errors?: string[];
        undo?: { reverted?: { targetLabel: string; fieldLabel: string }[]; errors?: string[] };
      }
    | undefined;
  return (
    <div className="mt-3 rounded-xl border border-[#d9d0ff] bg-[#fbfaff] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#3b2bb0]">
            <Pencil className="h-3.5 w-3.5" />
            {proposal.title || '修改建议'}
            <span className={cn('rounded-full border px-1.5 py-[0px] text-[10.5px] font-normal', st.cls)}>{st.label}</span>
          </div>
          {proposal.summary ? (
            <div className="mt-1 whitespace-pre-wrap text-[12px] text-muted-foreground">{proposal.summary}</div>
          ) : null}
        </div>
        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <span>涉及 {proposal.items.length} 条字段修改</span>
        </div>
      </div>

      <div className="mt-2 space-y-2">
        {proposal.items.map((item, i) => (
          <div key={`${item.targetId}-${item.fieldKey}-${i}`} className="rounded-lg border border-[#ece8ff] bg-white p-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
              <span className="font-medium text-foreground">{item.targetLabel}</span>
              {item.clientName ? <span className="text-muted-foreground">所属客户：{item.clientName}</span> : null}
              {item.accountName ? <span className="text-muted-foreground">所属账号：{item.accountName}</span> : null}
            </div>
            <div className="mt-1 text-[12px] text-[#5b3df5]">修改字段：{item.fieldLabel}</div>
            <div className="mt-2 grid gap-2 md:grid-cols-2">
              <div className="rounded-md border border-[#ffd8d6] bg-[#fff8f7] p-2">
                <div className="mb-1 text-[11px] font-medium text-[#cf1322]">修改前</div>
                <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-[12px] text-foreground">
                  {item.before || <span className="text-muted-foreground">（空）</span>}
                </div>
              </div>
              <div className="rounded-md border border-[#c8f0c0] bg-[#f8fff5] p-2">
                <div className="mb-1 text-[11px] font-medium text-[#389e0d]">修改后</div>
                <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-[12px] text-foreground">
                  {item.after || <span className="text-muted-foreground">（空）</span>}
                </div>
              </div>
            </div>
            {item.reason ? <div className="mt-1.5 text-[11.5px] text-muted-foreground">依据：{item.reason}</div> : null}
          </div>
        ))}
      </div>

      {pending && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={busy} onClick={() => onConfirm(proposal)}>
            {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1 h-3.5 w-3.5" />}
            确认修改
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onAdjust(proposal)}>
            继续调整
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onCancel(proposal)}>
            <X className="mr-1 h-3.5 w-3.5" />
            取消
          </Button>
          <span className="text-[11px] text-muted-foreground">确认前不会修改任何正式数据</span>
        </div>
      )}

      {proposal.error ? (
        <div className="mt-2 rounded-md border border-[#ffa39e] bg-[#fff1f0] px-2 py-1.5 text-[11.5px] text-[#cf1322]">
          {proposal.error}
        </div>
      ) : null}

      {proposal.status === 'executed' && result?.verification?.length ? (
        <div className="mt-2 rounded-md border border-[#b7eb8f] bg-[#f6ffed] p-2">
          <div className="mb-1 text-[11.5px] font-medium text-[#389e0d]">执行结果（已重新查询核对）</div>
          {result.verification.map((v, i) => (
            <div key={i} className="text-[11.5px] text-foreground">
              · {v.text}
            </div>
          ))}
          <div className="mt-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onUndo(proposal)}>
              <Undo2 className="mr-1 h-3.5 w-3.5" />
              撤销修改
            </Button>
            <span className="ml-2 text-[11px] text-muted-foreground">撤销前会核对当前值，若已被人工改动则不会覆盖</span>
          </div>
        </div>
      ) : null}

      {proposal.status === 'undone' && result?.undo?.reverted?.length ? (
        <div className="mt-2 rounded-md border border-[#d9d9d9] bg-[#fafafa] p-2 text-[11.5px] text-foreground">
          已撤销 {result.undo.reverted.length} 项修改，内容已恢复为修改前的值。
        </div>
      ) : null}
    </div>
  );
}

function PermissionCard({
  request,
  resolved,
  busy,
  onGrant,
}: {
  request: AiPermissionRequest;
  resolved?: boolean;
  busy: boolean;
  onGrant: (scope: 'this_query' | 'this_session') => void;
}) {
  return (
    <div className="mt-2 rounded-xl border border-[#ffe0a3] bg-[#fffaf0] p-3">
      <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#ad4e00]">
        <ShieldAlert className="h-4 w-4" />
        {request.label}
        {resolved ? <span className="ml-1 text-[11px] font-normal text-[#389e0d]">已授权</span> : null}
      </div>
      <div className="mt-1 text-[12px] text-muted-foreground">{request.reason}</div>
      {!resolved && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {request.allows.includes('this_query') && (
            <Button size="sm" disabled={busy} onClick={() => onGrant('this_query')}>
              本次查询授权
            </Button>
          )}
          {request.allows.includes('this_session') && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onGrant('this_session')}>
              本次会话授权
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

interface AttachItem {
  key: string;
  file: File;
  audio: boolean;
  progress: number;
  preview?: string;
  error?: string;
  result?: AiUploadResult;
}
type Preview = {src:string; name:string};
function HistoryPicture({conversationId,attachment,onPreview}: {
  conversationId:string; attachment:{id:string;fileName:string}; onPreview:(p:Preview) => void;
}) {
  const src = `/api/ai-assistant/conversations/${encodeURIComponent(conversationId)}/images/${encodeURIComponent(attachment.id)}`;
  const [failed,setFailed] = useState(false);
  if (failed) return <span className="text-xs">{attachment.fileName} · 原图暂不可用</span>;
  return <button type="button" onClick={() => onPreview({src,name:attachment.fileName})} aria-label={`放大 ${attachment.fileName}`}>
    <img loading="lazy" alt={attachment.fileName} src={src} onError={() => setFailed(true)} className="size-20 rounded-lg object-cover" />
  </button>;
}

const AiAssistantPage = () => {
  const { conversationId: routeConversationId } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [conversation, setConversation] = useState<AiConversation | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [showStop, setShowStop] = useState(false);
  const [attachments, setAttachments] = useState<AttachItem[]>([]);
  const uploading = attachments.some(a => !a.result && !a.error);
  const blocked = attachments.some(a => !a.result);
  const audioBusy = attachments.some(a => a.audio && !a.result && !a.error);
  const [renameTarget, setRenameTarget] = useState<AiConversation | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AiConversation | null>(null);
  const [proposalBusy, setProposalBusy] = useState<string | null>(null);
  const [grantBusy, setGrantBusy] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [pendingGrant, setPendingGrant] = useState<{ request: AiPermissionRequest; messageId?: string | null } | null>(null);
  const [pendingWebSearchMode, setPendingWebSearchMode] = useState<AiWebSearchMode>('off');
  const [pendingThinkingMode, setPendingThinkingMode] = useState<AiThinkingMode>('auto');
  const [pendingPermissionMode, setPendingPermissionMode] = useState<AiPermissionMode>('advanced');
  const abortRef = useRef<(() => void) | null>(null);
  const startStreamRef = useRef<
    (conversationId: string, payload: aiApi.ChatPayload, existingUserMsg?: AiMessage) => void
  >(() => undefined);
  const autoSendRef = useRef<{
    conversationId: string;
    content: string;
    uploadIds: string[];
    webSearchMode: AiWebSearchMode;
    thinkingMode: AiThinkingMode;
    userMsg: AiMessage;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const draftGeneration = useRef(0);
  const previews = useRef(new Set<string>());
  useEffect(() => {
    const next = new Set(attachments.flatMap(a => a.preview ? [a.preview] : []));
    for (const url of previews.current) if (!next.has(url)) URL.revokeObjectURL(url);
    previews.current = next;
  }, [attachments]);
  useEffect(() => () => {
    draftGeneration.current++;
    for (const url of previews.current) URL.revokeObjectURL(url);
  }, []);
  const [modelState, setModelState] = useState<{ activeId: string; providers: aiApi.AssistantProvider[] } | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const draftKey = `xiaoyao.ai.draft.${routeConversationId ?? 'new'}`;

  useEffect(() => { void aiApi.assistantModels().then(setModelState).catch(() => setModelState(null)); }, []);
  const switchGlobalModel = async (id: string) => {
    setModelBusy(true);
    try { await aiApi.switchModel(id); const next = await aiApi.assistantModels(); setModelState(next); setPendingThinkingMode('auto'); toast.success(`全局模型已切换：${next.providers.find((p) => p.id === next.activeId)?.label ?? id}（后续请求生效）`); }
    catch (error) { toast.error(getApiErrorMessage(error, '切换模型失败')); }
    finally { setModelBusy(false); }
  };

  /* -------------------- 左侧会话列表 -------------------- */
  const refreshConversations = useCallback(async () => {
    try {
      const res = await aiApi.listConversations();
      setConversations(res.items);
      return res.items;
    } catch {
      return [];
    }
  }, []);

  const loadConversation = useCallback(async (id: string) => {
    setLoadingMessages(true);
    try {
      const res = await aiApi.listMessages(id);
      setMessages(res.items);
      setConversation(res.conversation);
      // 恢复未处理的授权请求（最后一条助手消息仍带 permissionRequest）
      const last = res.items[res.items.length - 1];
      if (last && last.role === 'assistant' && last.meta?.permissionRequest) {
        setPendingGrant({ request: last.meta.permissionRequest, messageId: last.id });
      } else {
        setPendingGrant(null);
      }
    } catch (error) {
      toast.error(getApiErrorMessage(error, '加载对话失败'));
      setMessages([]);
      setConversation(null);
      navigate('/ai-assistant', { replace: true });
    } finally {
      setLoadingMessages(false);
    }
  }, [navigate]);

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations]);

  useEffect(() => {
    draftGeneration.current++;
    setPreview(null);
    setCreating(false);
    if (routeConversationId) {
      const auto = autoSendRef.current && autoSendRef.current.conversationId === routeConversationId ? autoSendRef.current : null;
      if (auto) {
        autoSendRef.current = null;
        // 新建会话后的首条消息：加载空对话后直接进入发送流程
        setMessages([auto.userMsg]);
        setConversation(null);
        setPendingGrant(null);
        setAttachments([]);
        void aiApi
          .getConversation(routeConversationId)
          .then((c) => setConversation(c))
          .catch(() => undefined);
        setTimeout(() => {
          startStreamRef.current(
            routeConversationId,
            {
              content: auto.content,
              ...(auto.uploadIds.length ? { uploadIds: auto.uploadIds } : {}),
              webSearchMode: auto.webSearchMode,
              thinkingMode: auto.thinkingMode,
            },
            auto.userMsg,
          );
        }, 20);
        return;
      }
      abortRef.current?.();
      abortRef.current = null;
      setStreaming(false);
      setShowStop(false);
      setStreamingText('');
      setPendingGrant(null);
      setAttachments([]);
      void loadConversation(routeConversationId);
    } else {
      setMessages([]);
      setConversation(null);
      setPendingGrant(null);
      setAttachments([]);
    }
    try {
      setInput(window.localStorage.getItem(`xiaoyao.ai.draft.${routeConversationId ?? 'new'}`) ?? '');
    } catch {
      setInput('');
    }
  }, [routeConversationId, loadConversation]);

  useEffect(() => {
    try {
      window.localStorage.setItem(draftKey, input);
    } catch {
      /* ignore */
    }
  }, [input, draftKey]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, streamingText, pendingGrant]);

  useEffect(() => () => abortRef.current?.(), []);

  /* -------------------- 会话操作 -------------------- */
  const handleNewConversation = async () => {
    abortRef.current?.();
    abortRef.current = null;
    setStreaming(false);
    setShowStop(false);
    setStreamingText('');
    setPendingGrant(null);
    draftGeneration.current++;
    setCreating(false);
    setAttachments([]);
    // 新建对话时清空上次留在「新对话」草稿中的输入，避免旧问题被带入下一轮
    setInput('');
    try {
      window.localStorage.removeItem('xiaoyao.ai.draft.new');
    } catch {
      /* ignore */
    }
    setPendingWebSearchMode('off');
    setPendingThinkingMode('auto');
    setPendingPermissionMode('advanced');
    navigate('/ai-assistant');
    inputRef.current?.focus();
  };

  const handleRename = async () => {
    if (!renameTarget) return;
    const title = renameValue.trim();
    if (!title) {
      toast.error('对话标题不能为空');
      return;
    }
    try {
      const updated = await aiApi.updateConversation(renameTarget.id, { title });
      setConversations((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
      if (conversation?.id === updated.id) setConversation(updated);
      setRenameTarget(null);
      toast.success('已重命名');
    } catch (error) {
      toast.error(getApiErrorMessage(error, '重命名失败'));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await aiApi.deleteConversation(deleteTarget.id);
      setConversations((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      if (conversation?.id === deleteTarget.id || routeConversationId === deleteTarget.id) {
        abortRef.current?.();
        navigate('/ai-assistant');
        setMessages([]);
        setConversation(null);
        setPendingGrant(null);
      }
      setDeleteTarget(null);
      toast.success('对话已删除');
    } catch (error) {
      toast.error(getApiErrorMessage(error, '删除失败'));
    }
  };

  const changePermission = async (mode: AiPermissionMode) => {
    if (!conversation) {
      // 尚未创建会话：先记录为待生效权限，创建会话时随请求提交
      setPendingPermissionMode(mode);
      toast.success(`已选择「${AI_PERMISSION_MODE_LABELS[mode]}」权限，将在本次对话创建时生效`);
      return;
    }
    try {
      const updated = await aiApi.updateConversation(conversation.id, { permissionMode: mode });
      setConversation(updated);
      setConversations((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
      setPendingGrant(null);
      toast.success(`已切换为「${AI_PERMISSION_MODE_LABELS[mode]}」权限${mode === 'open_max' ? '' : '，此前的临时授权已失效'}`);
    } catch (error) {
      toast.error(getApiErrorMessage(error, '切换权限失败'));
    }
  };

  const changeWebSearchMode = async (value: AiWebSearchMode) => {
    if (!conversation) {
      setPendingWebSearchMode(value);
      return;
    }
    try {
      const updated = await aiApi.updateConversation(conversation.id, { webSearchMode: value });
      setConversation(updated);
      setConversations((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
    } catch (error) {
      toast.error(getApiErrorMessage(error, '设置联网搜索失败'));
    }
  };
  const changeThinkingMode = async (value: AiThinkingMode) => {
    if (!conversation) { setPendingThinkingMode(value); return; }
    try {
      const updated = await aiApi.updateConversation(conversation.id, { thinkingMode: value });
      setConversation(updated);
      setConversations((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
    } catch (error) { toast.error(getApiErrorMessage(error, '设置思考模式失败')); }
  };
  /* -------------------- 附件 -------------------- */
  const processFile = async (item: AttachItem, retry = false) => {
    const generation = draftGeneration.current;
    const patch = (fields: Partial<AttachItem>) => setAttachments(list => list.map(a => a.key === item.key ? {...a, ...fields} : a));
    const progress = (value: number) => patch({progress: Math.min(100, value)});
    patch({error: undefined, progress: 0});
    try {
      let file = item.file;
      if (item.audio) {
        const [target] = await aiApi.assistantAudioOptions();
        if (generation !== draftGeneration.current) return;
        if (!target) throw new Error('暂无可用转写线路，请前往 AI 设置验证或配置。');
        const native = modelState?.providers.find(p => p.id === modelState.activeId)?.audioDestination;
        const warning = retry ? '请先核对上次账单，未知片段重试可能重复计费。' : '可能产生费用。';
        if (!window.confirm(`${target === native ? '当前模型' : '独立转写服务'}：${target}\n确认外发「${file.name}」进行转写？${warning}逐字稿将作为待发送附件，不会自动发给对话模型。`)) {
          setAttachments(list => list.filter(a => a.key !== item.key));
          return;
        }
        const result = await aiApi.transcribeAssistantAudio(file, target, retry, progress);
        if (generation !== draftGeneration.current) return;
        file = new File([result.text], `${file.name}.逐字稿.txt`, {type:'text/plain'});
      }
      const result = await aiApi.uploadAttachment(file, routeConversationId, progress);
      if (result.parseStatus !== 'success') throw new Error(result.parseError || '未能读取附件');
      patch({result, progress: 100});
    } catch (e) {
      patch({error: getApiErrorMessage(e, e instanceof Error ? e.message : '上传失败，请重试')});
    }
  };
  const addFiles = (files: File[]) => {
    if (!files.length || streaming || creating || modelBusy) return;
    if (files.length + attachments.length > 12) return void toast.error('每次最多添加 12 个附件');
    const isImage = (f: File) => /^image\//i.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name);
    const images = [...attachments.map(a => a.file), ...files].filter(isImage);
    if (images.some(f => f.size > 10 * 1024 ** 2) || images.reduce((s,f) => s+f.size,0) > 20 * 1024 ** 2) return void toast.error('图片单张最多 10 MB，合计最多 20 MB');
    const items = files.map((file): AttachItem => ({key:newKey(),file,progress:0,
      audio: /^(audio|video)\//i.test(file.type) || /\.(wav|mp3|m4a|ogg|flac|webm|mp4|mov|aac|amr|aiff|mkv)$/i.test(file.name),
      preview: isImage(file) && /^(image\/(png|jpeg|webp))?$/i.test(file.type) ? URL.createObjectURL(file) : undefined,
    }));
    setAttachments(old => [...old,...items]);
    for (const item of items.filter(i => !i.audio)) void processFile(item);
    const generation = draftGeneration.current;
    void (async () => {
      for (const item of items.filter(i => i.audio)) {
        if (generation !== draftGeneration.current) break;
        await processFile(item);
      }
    })();
  };


  /* -------------------- 流式对话 -------------------- */
  const finishStream = useCallback(() => {
    setStreaming(false);
    setShowStop(false);
    abortRef.current = null;
    setStreamingText('');
    void refreshConversations();
  }, [refreshConversations]);

  const startStream = useCallback(
    (
      conversationId: string,
      payload: aiApi.ChatPayload,
      existingUserMsg?: AiMessage,
    ) => {
      const placeholderId = `local-${newKey()}`;
      setStreaming(true);
      setShowStop(true);
      setStreamingText('');
      setPendingGrant(null);
      const localAssistant: AiMessage = {
        id: placeholderId,
        conversationId,
        role: 'assistant',
        content: '',
        meta: {},
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => {
        // 续写已有会话时不能用当前用户消息覆盖历史消息；否则界面会只剩本轮，
        // 虽然后端仍保留上下文，用户会误以为 AI 丢失了第一句话。
        const base = existingUserMsg
          ? prev.some((m) => m.id === existingUserMsg.id)
            ? prev
            : [...prev, existingUserMsg]
          : prev;
        return [...base, localAssistant];
      });
      const trace: NonNullable<AiMessageMeta['toolTrace']> = [];
      const processLog: NonNullable<AiMessageMeta['processLog']> = [];
      let reasoningSummary = '';
      let citations: NonNullable<AiMessageMeta['citations']> = [];
      let realMessageId: string | null = null;
      const abort = aiApi.streamChat(conversationId, payload, {
        onEvent: (ev) => {
          const type = String(ev.type ?? '');
          if (type === 'user_message') {
            /* 已在本地乐观插入 */
          } else if (type === 'assistant_start') {
            realMessageId = String(ev.messageId ?? '');
          } else if (type === 'delta') {
            const chunk = String(ev.content ?? '');
            setStreamingText((prev) => prev + chunk);
            setMessages((prev) =>
              prev.map((m) => (m.id === placeholderId || (realMessageId && m.id === realMessageId) ? { ...m, content: m.content + chunk } : m)),
            );
          } else if (type === 'reasoning') {
            reasoningSummary += String(ev.content ?? '');
            setMessages((prev) => prev.map((m) => m.id === placeholderId ? { ...m, meta: { ...m.meta, reasoningSummary } } : m));
          } else if (type === 'process') {
            const step = ev.step as NonNullable<AiMessageMeta['processLog']>[number];
            if (step) {
              const idx = processLog.findIndex((x) => x.label === step.label && x.status === 'running');
              if (idx >= 0) processLog[idx] = step; else processLog.push(step);
              setMessages((prev) => prev.map((m) => m.id === placeholderId ? { ...m, meta: { ...m.meta, processLog: [...processLog] } } : m));
            }
          } else if (type === 'citations') {
            const next = ev.citations as NonNullable<AiMessageMeta['citations']>;
            if (Array.isArray(next)) {
              citations = [...citations, ...next.filter((x) => !citations.some((y) => y.url === x.url))];
              setMessages((prev) => prev.map((m) => m.id === placeholderId ? { ...m, meta: { ...m.meta, citations, webSearchChannel: ev.webSearchChannel as AiMessageMeta['webSearchChannel'] } } : m));
            }
          } else if (type === 'tool') {
            const item = ev.item as NonNullable<AiMessageMeta['toolTrace']>[number];
            if (item) {
              trace.push(item);
              setMessages((prev) => prev.map((m) => (m.id === placeholderId ? { ...m, meta: { ...m.meta, toolTrace: [...trace] } } : m)));
            }
          } else if (type === 'proposal') {
            const proposal = ev.proposal as AiChangeProposal;
            if (proposal) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === placeholderId ? { ...m, meta: { ...m.meta, proposals: [...(m.meta.proposals ?? []), proposal] } } : m,
                ),
              );
            }
          } else if (type === 'permission_request') {
            const request = ev.request as AiPermissionRequest;
            if (request) {
              setPendingGrant({ request, messageId: String(ev.messageId ?? realMessageId ?? '') || null });
              setShowStop(false);
            }
          } else if (type === 'error') {
            toast.error(String(ev.message ?? '生成回答时出错'));
          } else if (type === 'done') {
            const message = ev.message as AiMessage | undefined;
            if (message) {
              setMessages((prev) => prev.map((m) => (m.id === placeholderId ? message : m)));
            }
            if (ev.conversation) setConversation(ev.conversation as AiConversation);
            if (ev.stopped) toast.info('已停止生成');
            finishStream();
          }
        },
        onError: (message) => {
          toast.error(message);
          setMessages((prev) => prev.filter((m) => m.id !== placeholderId));
          finishStream();
        },
        onClose: () => {
          setShowStop(false);
          // 兜底：停止生成/连接中断时可能收不到 done 事件，确保 streaming 状态最终复位，
          // 避免界面停在「正在生成…」且发送按钮被禁用；done 已处理过时重复调用是幂等的。
          finishStream();
        },
      });
      abortRef.current = abort;
    },
    [finishStream],
  );
  useEffect(() => {
    startStreamRef.current = startStream;
  }, [startStream]);

  const handleSend = async (overrideText?: string) => {
    if (streaming || creating || modelBusy || blocked || (routeConversationId && conversation?.id !== routeConversationId)) return;
    const content = (overrideText ?? input).trim() || (attachments.length ? '请分析所附资料。' : '');
    if (content.length > 200000) { toast.error('消息超过 20 万字，请分段发送；完整内容仍在输入框中'); return; }
    if (!content) {
      toast.error('请输入问题内容');
      return;
    }
    const okAttach = attachments.map(a => a.result!);
    let conv = conversation;
    const userMsgBase = {
      role: 'user' as const,
      content,
      meta: okAttach.length ? { attachments: okAttach.map(({id,fileName,charCount,mimeType}) => ({id,fileName,charCount,mimeType})) } : {},
      createdAt: new Date().toISOString(),
    };
    if (!conv) {
      const generation = draftGeneration.current;
      setCreating(true);
      try {
        conv = await aiApi.createConversation({ webSearchMode: pendingWebSearchMode, thinkingMode: thinkingMode, permissionMode: pendingPermissionMode });
      } catch (error) {
        setCreating(false);
        toast.error(getApiErrorMessage(error, '创建对话失败'));
        return;
      }
      if (generation !== draftGeneration.current) return;
      setCreating(false);
      const convId = conv.id;
      setConversation(conv);
      setConversations((prev) => [conv as AiConversation, ...prev]);
      const userMsg: AiMessage = { id: `local-user-${newKey()}`, conversationId: convId, ...userMsgBase };
      autoSendRef.current = {
        conversationId: convId,
        content,
        uploadIds: okAttach.map((a) => a.id),
        webSearchMode: pendingWebSearchMode,
        thinkingMode,
        userMsg,
      };
      setMessages([userMsg]);
      setInput('');
      setAttachments([]);
      setPendingGrant(null);
      navigate(`/ai-assistant/${convId}`, { replace: true });
      return;
    }
    const userMsg: AiMessage = { id: `local-user-${newKey()}`, conversationId: conv.id, ...userMsgBase };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    const uploadIds = okAttach.map((a) => a.id);
    const webSearchMode = conv.webSearchMode ?? (conv.webSearch ? 'on' : 'off');
    const sendThinking = availableThinking.some(t => t.enabled && t.mode === conv.thinkingMode) ? conv.thinkingMode : 'auto';
    setAttachments([]);
    setPendingGrant(null);
    startStream(conv.id, { content, ...(uploadIds.length ? { uploadIds } : {}), webSearchMode, thinkingMode: sendThinking }, userMsg);
  };

  const handleStop = async () => {
    if (!conversation) return;
    try {
      await aiApi.stopGeneration(conversation.id);
    } catch {
      /* ignore */
    }
    abortRef.current?.();
  };

  /* -------------------- 授权 -------------------- */
  const handleGrant = async (scope: 'this_query' | 'this_session') => {
    if (!conversation || !pendingGrant) return;
    setGrantBusy(true);
    try {
      await aiApi.grantPermission(conversation.id, {
        key: pendingGrant.request.key,
        scope,
        ...(pendingGrant.messageId ? { messageId: pendingGrant.messageId } : {}),
      });
      setPendingGrant(null);
      toast.success(scope === 'this_query' ? '已授权本次查询，继续完成回答' : '已授权本次会话，继续完成回答');
      // 继续原问题（不重复保存用户消息）
      startStream(conversation.id, { resume: true, webSearchMode: conversation.webSearchMode, thinkingMode });
    } catch (error) {
      toast.error(getApiErrorMessage(error, '授权失败'));
    } finally {
      setGrantBusy(false);
    }
  };

  /* -------------------- 修改建议操作 -------------------- */
  const replaceProposal = (updated: AiChangeProposal) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (!m.meta?.proposals?.some((p) => p.id === updated.id)) return m;
        return { ...m, meta: { ...m.meta, proposals: m.meta.proposals.map((p) => (p.id === updated.id ? updated : p)) } };
      }),
    );
  };

  const handleConfirmProposal = async (p: AiChangeProposal) => {
    if (proposalBusy) return;
    setProposalBusy(p.id);
    try {
      const updated = await aiApi.confirmProposal(p.id, {
        idempotencyKey: `${p.id}:${newKey()}`.slice(0, 120),
        ...(p.messageId ? { messageId: p.messageId } : {}),
      });
      replaceProposal(updated);
      toast.success('修改已执行，并已重新查询核对');
    } catch (error) {
      toast.error(getApiErrorMessage(error, '执行修改失败'));
      try {
        const latest = await aiApi.getProposal(p.id);
        replaceProposal(latest);
      } catch {
        /* ignore */
      }
    } finally {
      setProposalBusy(null);
    }
  };

  const handleCancelProposal = async (p: AiChangeProposal) => {
    if (proposalBusy) return;
    setProposalBusy(p.id);
    try {
      const updated = await aiApi.cancelProposal(p.id);
      replaceProposal(updated);
      toast.success('已取消该修改建议，未修改任何数据');
    } catch (error) {
      toast.error(getApiErrorMessage(error, '取消失败'));
    } finally {
      setProposalBusy(null);
    }
  };

  const handleUndoProposal = async (p: AiChangeProposal) => {
    if (proposalBusy) return;
    setProposalBusy(p.id);
    try {
      const updated = await aiApi.undoProposal(p.id, { idempotencyKey: `${p.id}:undo:${newKey()}`.slice(0, 120) });
      replaceProposal(updated);
      toast.success('已撤销AI修改，内容已恢复');
    } catch (error) {
      toast.error(getApiErrorMessage(error, '撤销失败'));
      try {
        const latest = await aiApi.getProposal(p.id);
        replaceProposal(latest);
      } catch {
        /* ignore */
      }
    } finally {
      setProposalBusy(null);
    }
  };

  const handleAdjustProposal = (p: AiChangeProposal) => {
    const text = `请继续调整刚才的修改建议「${p.title}」，我的调整意见：`;
    setInput(text);
    inputRef.current?.focus();
  };

  /* -------------------- 渲染辅助 -------------------- */
  const permissionMode: AiPermissionMode = conversation?.permissionMode ?? pendingPermissionMode;
  const webSearchMode: AiWebSearchMode = conversation?.webSearchMode ?? pendingWebSearchMode;
  const availableThinking = modelState?.providers.find(p => p.id === modelState.activeId)?.thinking ?? [];
  const selectedThinking = conversation?.thinkingMode ?? pendingThinkingMode;
  const thinkingMode: AiThinkingMode = availableThinking.some(t => t.mode === selectedThinking && t.enabled) ? selectedThinking : 'auto';
  const PermissionIcon = PERMISSION_ICON[permissionMode];

  const activeMessages = useMemo(() => messages, [messages]);

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('已复制回答');
    } catch {
      toast.error('复制失败，请手动选择文字复制');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  };

  const autoGrow = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  };

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden max-[940px]:flex-col">
      {/* 左侧会话栏 */}
      <aside className="flex w-[260px] flex-shrink-0 flex-col border-r border-[#ececf1] bg-white/70 max-[940px]:h-[104px] max-[940px]:w-full">
        <div className="flex items-center justify-between gap-2 px-3 py-3">
          <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-foreground">
            <Bot className="h-4 w-4 text-[#5b3df5]" />
            历史对话
          </div>
          <Button size="sm" onClick={() => void handleNewConversation()}>
            <MessageSquarePlus className="mr-1 h-3.5 w-3.5" />
            新建对话
          </Button>
        </div>
        <div className="app-scroll min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">
          {conversations.length === 0 && (
            <div className="px-2 py-6 text-center text-[12px] text-muted-foreground">还没有历史对话</div>
          )}
          {conversations.map((c) => {
            const active = c.id === routeConversationId;
            return (
              <div
                key={c.id}
                className={cn(
                  'group rounded-lg border px-2.5 py-2 transition-colors',
                  active ? 'border-[#d9d0ff] bg-[#f5f2ff]' : 'border-transparent hover:bg-[#f7f7fa]',
                )}
              >
                <button
                  type="button"
                  className="block w-full text-left"
                  onClick={() => {
                    if (c.id !== routeConversationId) navigate(`/ai-assistant/${c.id}`);
                  }}
                >
                  <div className="truncate text-[12.5px] font-medium text-foreground">{c.title || '新对话'}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="flex-shrink-0">{formatClock(c.updatedAt)}</span>
                    <span className="truncate">{c.lastMessagePreview || ''}</span>
                  </div>
                </button>
                <div className="mt-1.5 flex items-center gap-1">
                  <span className="rounded-full bg-[#f0f0f5] px-1.5 py-[0px] text-[10px] text-[#595959]">
                    {AI_PERMISSION_MODE_LABELS[c.permissionMode]}
                  </span>
                  {c.webSearchMode && c.webSearchMode !== 'off' ? (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-[#fffbe6] px-1.5 py-[0px] text-[10px] text-[#ad6800]">
                      <Globe className="h-2.5 w-2.5" />
                      {c.webSearchMode === 'auto' ? '自动联网' : '联网'}
                    </span>
                  ) : null}
                  <span className="flex-1" />
                  <button
                    type="button"
                    className="rounded p-1 text-muted-foreground hover:bg-white hover:text-foreground"
                    title="重命名"
                    onClick={() => {
                      setRenameTarget(c);
                      setRenameValue(c.title);
                    }}
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    className="rounded p-1 text-muted-foreground hover:bg-white hover:text-[#cf1322]"
                    title="删除"
                    onClick={() => setDeleteTarget(c)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* 主聊天区 */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col"
        onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(Array.from(e.dataTransfer.files)); } }}>
        {/* 顶部工具条 */}
        <div className="@container shrink-0 border-b border-[#ececf1] bg-white/80 px-3 py-2">
          <div className="flex flex-nowrap items-center gap-2 whitespace-nowrap">
            <div className="hidden min-w-0 flex-1 items-center gap-2 @min-[704px]:flex">
              <Sparkles className="h-4 w-4 shrink-0 text-[#5b3df5]" />
              <span className="shrink-0 text-[13.5px] font-semibold text-foreground">良策AI助手</span>
              {conversation ? <span className="hidden truncate text-[12px] text-muted-foreground @min-[760px]:block" title={conversation.title}>· {conversation.title}</span> : null}
            </div>
            <div role="group" aria-label="对话设置" className="ml-auto flex min-w-0 flex-nowrap items-center gap-2 overflow-x-auto py-1 px-1 [&>div]:shrink-0 @max-[520px]:gap-1 @max-[520px]:[&>div>svg]:hidden">
          {modelState?.providers.length ? <Select value={modelState.activeId} onValueChange={(value) => void switchGlobalModel(value)} disabled={modelBusy || audioBusy || streaming}><SelectTrigger aria-label="切换全局大模型" size="sm" className="w-[148px] shrink-0 gap-1 px-2 text-[11px] @max-[560px]:w-[104px] @max-[460px]:w-[80px]" title="切换全局大模型（所有业务共用）"><SelectValue><span className="truncate">{modelState.providers.find(p => p.id === modelState.activeId)?.model}</span></SelectValue></SelectTrigger><SelectContent>{modelState.providers.map((provider) => <SelectItem key={provider.id} value={provider.id} disabled={!provider.hasApiKey} className="text-[11px]">{provider.label} · {provider.model}{!provider.hasApiKey ? '（未配置密钥）' : ''}</SelectItem>)}</SelectContent></Select> : null}
          <div className="flex items-center gap-1.5">
            <PermissionIcon className="h-3.5 w-3.5 text-[#5b3df5]" />
            <span className="text-[12px] text-muted-foreground @max-[460px]:hidden">读取权限</span>
            <Select value={permissionMode} onValueChange={(v) => void changePermission(v as AiPermissionMode)}>
              <SelectTrigger aria-label="读取权限" size="sm" className="w-[96px] gap-1 px-2 text-[12px] @max-[460px]:w-[84px] @max-[460px]:px-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['basic', 'advanced', 'open_max'] as AiPermissionMode[]).map((m) => (
                  <SelectItem key={m} value={m} className="text-[12px]">
                    {AI_PERMISSION_MODE_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-1.5">
            <Globe className={cn('h-3.5 w-3.5', webSearchMode !== 'off' ? 'text-[#ad6800]' : 'text-muted-foreground')} />
            <span className="text-[12px] text-muted-foreground">联网</span>
            <Select value={webSearchMode} onValueChange={(v) => void changeWebSearchMode(v as AiWebSearchMode)}>
              <SelectTrigger aria-label="联网" size="sm" className="w-[72px] gap-1 px-2 text-[12px] @max-[460px]:w-[56px] @max-[460px]:px-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="off" className="text-[12px]">关闭</SelectItem>
                <SelectItem value="auto" className="text-[12px]">自动</SelectItem>
                <SelectItem value="on" className="text-[12px]">开启</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-muted-foreground">思考</span>
            <Select value={thinkingMode} onValueChange={(v) => void changeThinkingMode(v as AiThinkingMode)}>
              <SelectTrigger aria-label="思考" size="sm" className="w-[72px] gap-1 px-2 text-[12px] @max-[460px]:w-[56px] @max-[460px]:px-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="auto" className="text-[12px]">自动</SelectItem>
                {modelState?.providers.find((p) => p.id === modelState.activeId)?.thinking.filter((item) => item.mode !== 'auto').map((item) => <SelectItem key={item.mode} value={item.mode} disabled={!item.enabled} className="text-[12px]">{item.mode === 'fast' ? '快速' : item.mode === 'standard' ? '标准' : '深度'}{!item.enabled ? `（${item.reason || '当前模型不支持'}）` : ''}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
            </div>
          </div>
        </div>
        <details className="px-4 py-1 text-[11.5px] text-muted-foreground">
          <summary className="cursor-pointer">权限与模型说明</summary>
          {AI_PERMISSION_MODE_DESCRIPTIONS[permissionMode]}。三种模式均不可读取或输出 API 密钥、账号密码、登录凭据、数据库凭据等其他项目资料。当前模型：{modelState?.providers.find((p) => p.id === modelState.activeId)?.label ?? '读取中'}；思考能力按模型配置限制。
        </details>

        {/* 消息区 */}
        <div ref={scrollRef} className="app-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {loadingMessages ? (
            <div className="flex items-center justify-center py-16 text-[13px] text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在加载对话…
            </div>
          ) : activeMessages.length === 0 && !streaming ? (
            <div className="mx-auto max-w-3xl">
              <div className="mt-6 flex flex-col items-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#7c5cfc] to-[#5b3df5] text-white shadow-sm">
                  <Sparkles className="h-6 w-6" />
                </div>
                <div className="mt-3 text-[18px] font-semibold text-foreground">我是良策AI助手，可以帮你查询和分析工作台数据</div>
                <div className="mt-1.5 max-w-xl text-[12.5px] text-muted-foreground">
                  查询客户项目与账号档案、选题脚本状态、真实发布数据与发布日历、热点雷达与对标作品、内容方法论；
                  也能基于真实资料给出修改建议，经你确认后才会写入。以下示例可直接点击提问：
                </div>
              </div>
              <div className="mt-6 grid gap-3 md:grid-cols-3">
                {EXAMPLE_QUESTIONS.map((g) => (
                  <Card key={g.group} className="rounded-xl border-[#ececf1] bg-white p-3 shadow-none">
                    <div className="mb-2 text-[12px] font-semibold text-[#5b3df5]">{g.group}</div>
                    <div className="space-y-1.5">
                      {g.items.map((q) => (
                        <button
                          key={q}
                          type="button"
                          className="block w-full rounded-lg border border-[#ececf1] bg-[#fafafc] px-2.5 py-1.5 text-left text-[12px] text-foreground transition-colors hover:border-[#d9d0ff] hover:bg-[#f5f2ff]"
                          onClick={() => {
                            setInput(q);
                            inputRef.current?.focus();
                          }}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-4">
              {activeMessages.map((m) => {
                if (m.role === 'user') {
                  return (
                    <div key={m.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-br from-[#7c5cfc] to-[#5b3df5] px-3.5 py-2.5 text-[13px] text-white shadow-sm">
                        {m.meta?.attachments?.length ? (
                          <div className="mb-1.5 flex flex-wrap gap-1">
                            {m.meta.attachments.map((a) => a.mimeType?.startsWith('image/') ? (
                              <HistoryPicture key={a.id} conversationId={m.conversationId} attachment={a} onPreview={setPreview} />
                            ) : (
                              <span
                                key={a.id}
                                className="inline-flex items-center gap-1 rounded-md bg-white/20 px-1.5 py-[1px] text-[11px]"
                              >
                                <FileText className="h-3 w-3" />
                                {a.fileName}（{a.charCount} 字）
                              </span>
                            ))}
                          </div>
                        ) : null}
                        <div className="whitespace-pre-wrap break-words">{m.content}</div>
                      </div>
                    </div>
                  );
                }
                const meta = m.meta ?? {};
                const showCursor = streaming && m.id === activeMessages[activeMessages.length - 1]?.id;
                return (
                  <div key={m.id} className="flex items-start gap-2.5">
                    <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-[#f0ebff] text-[#5b3df5]">
                      <Bot className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="rounded-2xl rounded-tl-md border border-[#ececf1] bg-white px-3.5 py-2.5 shadow-sm">
                        {m.content ? (
                          <Markdown className="prose-sm max-w-none text-[13px] leading-relaxed [&_p]:my-1 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0.5 [&_h1]:text-[15px] [&_h2]:text-[14px] [&_h3]:text-[13.5px] [&_table]:text-[12px]">
                            {visibleText(m.content)}
                          </Markdown>
                        ) : streaming && showCursor ? (
                          <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            正在思考与查询…
                          </div>
                        ) : null}
                        {showCursor && m.content ? (
                          <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse bg-[#5b3df5] align-middle" />
                        ) : null}
                        {meta.stopped ? (
                          <div className="mt-2 text-[11px] text-muted-foreground">（已停止生成）</div>
                        ) : null}
                        {meta.permissionRequest ? (
                          <PermissionCard
                            request={meta.permissionRequest}
                            resolved={Boolean(meta.permissionResolved)}
                            busy={grantBusy}
                            onGrant={(scope) => void handleGrant(scope)}
                          />
                        ) : null}
                        <ProcessSummary meta={meta} />
                        <ExternalCitations citations={meta.citations ?? []} />
                        <SourceChips sources={meta.sources ?? []} />
                        <JumpLinks links={meta.jumpLinks ?? []} />
                        {(meta.proposals ?? []).map((p) => (
                          <ProposalCard
                            key={p.id}
                            proposal={p}
                            busy={proposalBusy === p.id}
                            onConfirm={(x) => void handleConfirmProposal(x)}
                            onCancel={(x) => void handleCancelProposal(x)}
                            onUndo={(x) => void handleUndoProposal(x)}
                            onAdjust={handleAdjustProposal}
                          />
                        ))}
                      </div>
                      {!showCursor && m.content ? (
                        <div className="mt-1 flex items-center gap-2 pl-1">
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                            onClick={() => void handleCopy(m.content)}
                          >
                            <Copy className="h-3 w-3" />
                            复制回答
                          </button>
                          <span className="text-[11px] text-muted-foreground">{formatClock(m.createdAt)}</span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {pendingGrant && !activeMessages.some((m) => m.meta?.permissionRequest && !m.meta?.permissionResolved) ? (
                <div className="ml-9">
                  <PermissionCard request={pendingGrant.request} busy={grantBusy} onGrant={(scope) => void handleGrant(scope)} />
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* 输入区 */}
        <div className="border-t border-[#ececf1] bg-white px-4 py-3">
          <div className="mx-auto max-w-3xl">
            {attachments.length > 0 && (
              <div className="mb-2 flex max-h-44 flex-wrap gap-2 overflow-auto">
                {attachments.map(item => (
                  <div key={item.key} className="flex max-w-full items-center gap-2 rounded-xl bg-slate-50 p-2 text-xs">
                    {item.preview ? <button type="button" onClick={() => setPreview({src:item.preview!, name:item.file.name})} aria-label={`放大 ${item.file.name}`}>
                      <img alt={item.file.name} className="size-12 rounded-lg object-cover" src={item.preview} />
                    </button> : <FileText className="size-4 shrink-0" />}
                    <div className="min-w-0 max-w-52"><div className="truncate" title={item.file.name}>{item.file.name}</div>
                      {item.error ? <div className="break-words text-red-600">{item.error} <button type="button" className="underline" disabled={uploading} onClick={() => void processFile(item, true)}>重试</button></div>
                        : <div className="text-muted-foreground">{item.result ? item.audio ? '逐字稿已就绪' : '已就绪' : item.progress < 100 ? `上传 ${item.progress}%` : item.audio ? '转写中…' : '处理中…'}</div>}
                    </div>
                    <button type="button" aria-label={`移除 ${item.file.name}`} disabled={item.audio && !item.error && !item.result} onClick={() => setAttachments(old => old.filter(a => a.key !== item.key))}><X className="size-4" /></button>
                  </div>
                ))}
              </div>
            )}
            <Dialog open={!!preview} onOpenChange={open => { if (!open) setPreview(null); }}>
              <DialogContent className="sm:max-w-[90vw]">
                <DialogTitle className="truncate pr-6">{preview?.name}</DialogTitle>
                <DialogDescription className="sr-only">图片预览</DialogDescription>
                {preview && <img src={preview.src} alt={preview.name} className="mx-auto max-h-[80vh] object-contain" />}
              </DialogContent>
            </Dialog>
            <div className="flex items-end gap-2 rounded-2xl border border-[#e4e4ea] bg-[#fafafc] px-2.5 py-2 focus-within:border-[#b8a6ff]">
              <input ref={fileRef} type="file" multiple className="hidden"
                accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp,audio/*,video/*,.m4a,.wav,.mp3,.flac,.amr,.aac,.ogg,.webm,.mp4,.txt,.md,.csv,.json,.pdf,.doc,.docx,.xls,.xlsx,.pptx"
                onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
              <Button type="button" size="icon" variant="ghost" className="size-8 shrink-0" title="添加图片、录音或文档" aria-label="添加附件" disabled={streaming || creating || modelBusy} onClick={() => fileRef.current?.click()}>
                <Paperclip className="size-4" />
              </Button>
              <Textarea
                ref={inputRef}
                value={input}
                placeholder="输入问题，或粘贴、拖入图片和文件…"
                onPaste={event => {
                  const files = Array.from(event.clipboardData.files).filter(f => f.type.startsWith('image/'));
                  if (files.length) { event.preventDefault(); addFiles(files); }
                }}
                rows={1}
                className="min-h-[36px] max-h-[200px] flex-1 resize-none border-0 bg-transparent px-1 py-1.5 text-[13px] shadow-none focus-visible:ring-0"
                onChange={(e) => {
                  setInput(e.target.value);
                  autoGrow(e.target);
                }}
                onKeyDown={handleKeyDown}
                disabled={streaming || creating}
              />
              {streaming && showStop ? (
                <Button type="button" size="sm" variant="outline" className="mb-0.5 flex-shrink-0" onClick={() => void handleStop()}>
                  <Square className="mr-1 h-3 w-3" />
                  停止生成
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  className="mb-0.5 flex-shrink-0"
                  disabled={streaming || creating || modelBusy || blocked || (!input.trim() && !attachments.length)}
                  onClick={() => void handleSend()}
                >
                  {streaming ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1 h-3.5 w-3.5" />}
                  发送
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 重命名弹窗 */}
      <Dialog open={Boolean(renameTarget)} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>重命名对话</DialogTitle>
            <DialogDescription>给这段对话起一个便于查找的名称。</DialogDescription>
          </DialogHeader>
          <Input
            value={renameValue}
            maxLength={100}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRename();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>
              取消
            </Button>
            <Button onClick={() => void handleRename()}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认弹窗 */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>删除对话</DialogTitle>
            <DialogDescription>
              确定删除对话「{deleteTarget?.title || '新对话'}」吗？删除后对话将不再显示（不影响业务数据）。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()}>
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AiAssistantPage;
