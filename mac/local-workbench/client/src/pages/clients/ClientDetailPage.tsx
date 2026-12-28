import React, { useEffect, useRef, useState } from 'react';
import { boundedOrganizeRequest, OrganizeWaitTimeout, ORGANIZE_WAIT_LIMIT_MS, organizeWaitMessage } from '@client/src/lib/organize-progress';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AudioMaterial } from '@client/src/components/AudioMaterial';
import { toast } from 'sonner';
import { ArrowLeft, Pencil, Upload, Trash2, FileText, Sparkles, Plus, Download, Loader2, CheckCircle2, AlertTriangle, Users, UserRound } from 'lucide-react';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Textarea } from '@client/src/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@client/src/components/ui/dialog';
import { Label } from '@client/src/components/ui/label';
import { getById, update, getDocuments, uploadDocument, deleteDocument, organizeClient, saveClientKnowledge, saveKnowledgeDocument, saveClientNotes } from '@client/src/api/clients';
import type { ClientKnowledgeSummary } from '@client/src/api/clients';
import type { ClientCreateRequest, ClientDocument, ProfilePendingDiff } from '@shared/api.interface';
import { listPersonas, createPersona, type PersonaSummary } from '@client/src/api/personas';
import { listPendingDiffs, resolvePendingDiff } from '@client/src/api/profile';
import { showConfirm } from '@client/src/lib/local-ui';

type Category = { title: string; content: string };
type UploadState = { key: number; name: string; status: 'waiting' | 'uploading' | 'success' | 'failed'; message: string };
const legacyFields: { key: keyof ClientCreateRequest; label: string }[] = [
  { key: 'industry', label: '所属行业' }, { key: 'contactPerson', label: '对接人' },
  { key: 'businessProduct', label: '业务/产品' }, { key: 'targetAudience', label: '目标人群' },
  { key: 'coreSellingPoints', label: '核心卖点' }, { key: 'recentPromotionGoals', label: '近期推广目标' },
  { key: 'budgetResources', label: '预算与资源' }, { key: 'complianceTaboos', label: '合规禁忌' },
  { key: 'currentSituation', label: '客户现状' }, { key: 'targetResult', label: '目标结果' },
  { key: 'clientThoughts', label: '客户想法' },
];
const emptyForm: ClientCreateRequest = { clientName: '', industry: '', businessProduct: '', targetAudience: '', coreSellingPoints: '', recentPromotionGoals: '', remark: '' };
function categoriesFrom(summary: ClientKnowledgeSummary): Category[] {
  if (Array.isArray(summary.categories)) return summary.categories.map((c) => ({ ...c }));
  return [
    { title: '客户概览', content: summary.overview || '' }, { title: '业务与产品', content: summary.business || '' },
    { title: '目标与诉求', content: summary.targets || '' }, { title: '关键信息', content: summary.keyInfo || '' },
    { title: '待补充项', content: (summary.todoList || []).map((t) => `${t.item}${t.priority ? `（${t.priority}）` : ''}`).join('\n') },
  ].filter((c) => c.content);
}
function downloadDocument(doc: ClientDocument) {
  if (doc.parsedText) {
    const knowledge = doc.fileType === 'knowledge';
    const ext = knowledge ? '.md' : '.txt';
    const url = URL.createObjectURL(new Blob([doc.parsedText], { type: knowledge ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = doc.fileName.toLowerCase().endsWith(ext) ? doc.fileName : `${doc.fileName}${ext}`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

const ClientDetailPage: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  // Remount local drafts and upload state when navigating between customers.
  return <ClientWorkspace key={id} clientId={id} />;
};
const ClientWorkspace: React.FC<{ clientId: string }> = ({ clientId }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadLock = useRef(false);
  const uploadSequence = useRef(0);
  const [uploading, setUploading] = useState(false);
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [notes, setNotes] = useState('');
  const [draft, setDraft] = useState<{ base: ClientKnowledgeSummary; categories: Category[] } | null>(null);
  const [notice, setNotice] = useState('');
  const [organizeStatus, setOrganizeStatus] = useState<'idle' | 'waiting' | 'success' | 'error' | 'timeout'>('idle');
  const [organizeStartedAt, setOrganizeStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [organizeError, setOrganizeError] = useState('');
  const [readingResult, setReadingResult] = useState(false);
  const organizeRequest = useRef<AbortController | null>(null);
  const organizeClickLock = useRef(false);
  useEffect(() => () => { organizeRequest.current?.abort(); }, []);
  useEffect(() => {
    if (organizeStatus !== 'waiting' || organizeStartedAt === null) return;
    const tick = () => setElapsedSeconds(Math.floor((Date.now() - organizeStartedAt) / 1000));
    tick(); const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [organizeStatus, organizeStartedAt]);
  const [editOpen, setEditOpen] = useState(false);
  const [personaOpen, setPersonaOpen] = useState(false);
  const [personaName, setPersonaName] = useState('');
  const [personaRole, setPersonaRole] = useState('');
  const [editForm, setEditForm] = useState<ClientCreateRequest>(emptyForm);
  const { data: client, isLoading, isError } = useQuery({ queryKey: ['client-detail', clientId], queryFn: () => getById(clientId), enabled: !!clientId });
  const { data: docsData, isLoading: docsLoading, isError: docsError } = useQuery({ queryKey: ['client-documents', clientId], queryFn: () => getDocuments(clientId), enabled: !!clientId });
  const documents = docsData?.items ?? [];
  // 该客户的人物志（不在客户下复制人物数据，仅建立归属）与方案合并差异
  const { data: personasData, isLoading: personasLoading } = useQuery({
    queryKey: ['personas', 'client', clientId],
    queryFn: () => listPersonas(clientId),
    enabled: !!clientId,
  });
  const clientPersonas: PersonaSummary[] = personasData?.items ?? [];
  const { data: diffData } = useQuery({
    queryKey: ['profile-diffs', 'client', clientId],
    queryFn: () => listPendingDiffs({ clientId, status: 'pending' }),
    enabled: !!clientId,
  });
  const clientDiffs: ProfilePendingDiff[] = diffData?.items ?? [];
  const resolveDiffMutation = useMutation({
    mutationFn: (payload: { id: string; action: 'adopt' | 'keep' | 'ignore' }) =>
      resolvePendingDiff(payload.id, payload.action),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile-diffs'] });
      queryClient.invalidateQueries({ queryKey: ['client-detail', clientId] });
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      toast.success('差异已处理');
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '处理失败')),
  });
  const createPersonaMutation = useMutation({
    mutationFn: () => createPersona({ name: personaName.trim(), role: personaRole.trim(), clientId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['personas'] });
      setPersonaOpen(false);
      setPersonaName('');
      setPersonaRole('');
      toast.success('人物已创建，接下来可导入访谈、录音或逐字稿');
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '创建人物失败')),
  });
  // Persisted customer data, not mutation output, is the source of truth after refresh.
  const persisted = client?.kbSummary as ClientKnowledgeSummary | undefined;
  const categories = draft?.categories ?? (persisted ? categoriesFrom(persisted) : []);
  const summary = (): ClientKnowledgeSummary => ({ ...(draft?.base ?? persisted ?? { overview: '', business: '', targets: '', keyInfo: '', todoList: [] }), categories });
  const refreshDocuments = () => queryClient.invalidateQueries({ queryKey: ['client-documents', clientId] });
  const busy = uploading;
  const organizeMutation = useMutation({
    mutationFn: async (submittedNotes: string) => {
      const controller = new AbortController(); organizeRequest.current = controller;
      setOrganizeStartedAt(Date.now()); setElapsedSeconds(0); setOrganizeError(''); setOrganizeStatus('waiting');
      return boundedOrganizeRequest((signal) => organizeClient(clientId, submittedNotes || undefined, signal), controller);
    }, retry: false,
    onSuccess: (data, submittedNotes) => {
      setOrganizeStatus('success');
      setDraft(null);
      queryClient.setQueryData(['client-detail', clientId], (old: typeof client) => old ? { ...old, kbSummary: data.summary } : old);
      queryClient.invalidateQueries({ queryKey: ['client-detail', clientId] });
      refreshDocuments();
      setNotes((current) => current === submittedNotes ? '' : current);
      setNotice('整理完成，分类已保存到客户，可继续编辑；如需文档请另点「存为沉淀文档」。');
      toast.success('资料整理完成，分类已保存');
    },
    onError: (error: unknown) => {
      const timedOut = error instanceof OrganizeWaitTimeout || (error as { code?: string })?.code === 'ECONNABORTED';
      const message = timedOut ? new OrganizeWaitTimeout().message : extractErrorMessage(error, '整理未完成，请检查 AI 配置或网络后再试。');
      setOrganizeStatus(timedOut ? 'timeout' : 'error'); setOrganizeError(message);
      refreshDocuments(); setNotice('补充文字仍保留，原始资料不会删除。未收到成功确认时，建议先重新读取已保存结果。'); toast.error(timedOut ? '等待超时，已停止等待' : '整理未完成');
    },
    onSettled: () => { organizeRequest.current = null; organizeClickLock.current = false; },
  });
  const saveMutation = useMutation({
    mutationFn: () => saveClientKnowledge(clientId, summary()), retry: false,
    onSuccess: (saved) => { queryClient.setQueryData(['client-detail', clientId], saved); setDraft(null); setNotice('分类已保存到客户档案，刷新后仍可查看；未创建沉淀文档。'); toast.success('分类保存成功'); },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '保存失败，编辑内容已保留')),
  });
  const documentMutation = useMutation({
    mutationFn: () => saveKnowledgeDocument(clientId, summary()), retry: false,
    onSuccess: () => { refreshDocuments(); setNotice('已创建客户沉淀文档，可在下方文档区下载 Markdown；此操作不会替代「保存分类」。'); toast.success('沉淀文档创建成功'); },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '创建沉淀文档失败')),
  });
  const notesMutation = useMutation({
    mutationFn: (submittedNotes: string) => saveClientNotes(clientId, submittedNotes), retry: false,
    onSuccess: (_, submittedNotes) => { refreshDocuments(); setNotes((current) => current === submittedNotes ? '' : current); setNotice('文字已保存为原始 TXT 资料，未发送 AI；可在原始资料区下载。'); toast.success('文字资料已保存'); },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '文字保存失败，输入仍保留')),
  });
  const knowledgeBusy = organizeMutation.isPending || saveMutation.isPending || documentMutation.isPending || notesMutation.isPending;
  const editMutation = useMutation({ mutationFn: () => update(clientId, editForm), retry: false,
    onSuccess: (saved) => { queryClient.setQueryData(['client-detail', clientId], saved); queryClient.invalidateQueries({ queryKey: ['clients'] }); setEditOpen(false); toast.success('客户信息已保存'); },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '保存失败')),
  });
  const deleteMutation = useMutation({ mutationFn: (docId: string) => deleteDocument(clientId, docId), retry: false,
    onSuccess: () => { refreshDocuments(); toast.success('文档已删除'); }, onError: (error: unknown) => toast.error(extractErrorMessage(error, '删除失败')),
  });
  const changeCategories = (next: Category[]) => { setNotice('有未保存的分类修改'); setDraft({ base: draft?.base ?? persisted ?? summary(), categories: next }); };
  const selectFiles = async (files: FileList | null) => {
    if (!files?.length || uploadLock.current || knowledgeBusy) return;
    const selected = Array.from(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
    uploadLock.current = true; setUploading(true);
    const batch = selected.map((file) => ({ file, key: ++uploadSequence.current }));
    setUploads((old) => [...old, ...batch.map(({ file, key }): UploadState => ({ key, name: file.name, status: 'waiting', message: '等待上传' }))]);
    const status = (key: number, value: Partial<UploadState>) => setUploads((old) => old.map((s) => s.key === key ? { ...s, ...value } : s));
    try {
      for (const { file, key } of batch) {
        const ext = file.name.split('.').pop()?.toLowerCase();
        if (!ext || !['pdf', 'docx', 'xlsx', 'xls', 'pptx', 'txt', 'md'].includes(ext)) {
          status(key, { status: 'failed', message: ext === 'doc' ? '.doc 暂不支持，请转换为 .docx 后上传' : '不支持此格式，请使用 PDF、DOCX、XLSX、XLS、PPTX、TXT 或 MD' }); continue;
        }
        status(key, { status: 'uploading', message: '正在上传并解析…' });
        try {
          const result = await uploadDocument(clientId, file);
          status(key, { status: result.parseStatus === 'failed' ? 'failed' : 'success', message: result.parseStatus === 'failed' ? '原始文件已保存，但解析失败，请查看下方原因；扫描 PDF 需先 OCR' : result.parseStatus === 'pending' ? '原始文件已保存，等待解析' : '上传并解析成功' });
        } catch (error) { status(key, { status: 'failed', message: extractErrorMessage(error, '上传失败，请重新选择文件重试') }); }
      }
    } finally { uploadLock.current = false; setUploading(false); refreshDocuments(); }
  };
  const organize = async () => {
    if (organizeClickLock.current || knowledgeBusy || readingResult) return;
    if (notes.length > 30000) { toast.error('补充文字不能超过 30000 字，请拆分为文档上传'); return; }
    organizeClickLock.current = true;
    try {
      if (draft && !(await showConfirm('重新整理将替换尚未保存的分类编辑，是否继续？'))) { organizeClickLock.current = false; return; }
      setNotice(''); organizeMutation.mutate(notes);
    } catch { organizeClickLock.current = false; }
  };
  const readSavedResult = async () => {
    if (readingResult || organizeMutation.isPending) return;
    if (draft && !(await showConfirm('重新读取会替换尚未保存的分类编辑，是否继续？'))) return;
    setReadingResult(true);
    try {
      const saved = await getById(clientId);
      queryClient.setQueryData(['client-detail', clientId], saved); setDraft(null); refreshDocuments();
      setNotice('已重新读取服务器当前保存的分类。这不是新的整理请求，也不能据此确认上一次请求是否仍在运行。');
      toast.success('已读取当前保存结果');
    } catch (error) { toast.error(extractErrorMessage(error, '重新读取失败，请稍后再试')); }
    finally { setReadingResult(false); }
  };
  if (isLoading) return <div className="p-6 text-muted-foreground">加载中…</div>;
  if (!client) return <div className="p-6 space-y-4"><p>{isError ? '客户加载失败，请稍后重试' : '客户不存在'}</p><Button onClick={() => navigate('/clients')}>返回客户列表</Button></div>;
  const originalDocs = documents.filter((doc) => doc.fileType !== 'knowledge');
  const knowledgeDocs = documents.filter((doc) => doc.fileType === 'knowledge');
  const renderDoc = (doc: ClientDocument) => <div key={doc.id} className="rounded-lg border border-border p-3 flex flex-wrap items-start justify-between gap-3">
    <div className="min-w-0 flex-1"><div className="text-sm font-medium break-all">{doc.fileName}</div><p className="text-xs text-muted-foreground mt-1">{doc.fileType} · {(doc.fileSize / 1024).toFixed(1)} KB · {new Date(doc.createdAt).toLocaleString('zh-CN')}</p>
      <p className={`text-xs mt-1 whitespace-pre-wrap ${doc.parseStatus === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}>{doc.parseStatus === 'success' ? '解析完成' : doc.parseStatus === 'pending' ? '等待解析' : `解析失败：${doc.parseError || '未提取到正文，请转换格式；扫描 PDF 需先 OCR'}`}</p>
      {doc.fileType !== 'knowledge' && doc.parsedText && <details className="mt-2 text-xs"><summary className="cursor-pointer text-muted-foreground">查看提取文本</summary><pre className="mt-2 whitespace-pre-wrap break-words max-h-64 overflow-y-auto">{doc.parsedText}</pre></details>}
    </div><div className="flex gap-1">
      {doc.parsedText && (doc.fileType === 'knowledge' || !doc.fileUrl) ? <Button size="sm" variant="outline" onClick={() => downloadDocument(doc)}><Download size={14} />{doc.fileType === 'knowledge' ? '下载 Markdown' : '下载 TXT'}</Button> : doc.fileUrl && /^(https?:\/\/|\/(?!\/))/.test(doc.fileUrl) ? <Button size="sm" variant="outline" asChild><a href={doc.fileUrl} target="_blank" rel="noopener noreferrer">下载原始文件</a></Button> : null}
      <Button size="sm" variant="ghost" aria-label={`删除 ${doc.fileName}`} disabled={deleteMutation.isPending || knowledgeBusy || busy} onClick={async () => { if (await showConfirm(`确定删除「${doc.fileName}」？原始资料删除后无法恢复。`)) deleteMutation.mutate(doc.id); }}><Trash2 size={14} /></Button>
    </div></div>;
  return <div className="p-6 space-y-4">
    <div className="flex items-start justify-between gap-4"><div className="flex gap-3 items-center"><Button variant="ghost" size="icon" aria-label="返回客户列表" onClick={() => navigate('/clients')}><ArrowLeft size={18} /></Button><div><h1 className="text-[22px] font-bold">{client.clientName}</h1><p className="text-sm text-muted-foreground">上传原始资料 → 补充文字 → 整理分类 → 编辑保存 / 沉淀文档</p></div></div><Button variant="outline" disabled={knowledgeBusy || busy} onClick={() => { const form = { ...emptyForm, clientName: client.clientName, remark: client.remark }; legacyFields.forEach(({ key }) => { form[key] = client[key] ?? ''; }); setEditForm(form); setEditOpen(true); }}><Pencil size={14} />编辑基本信息</Button></div>
    <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><Upload size={18} />原始资料与文字补充</CardTitle></CardHeader><CardContent className="space-y-4">
      <AudioMaterial key={clientId} disabled={busy || knowledgeBusy} save={async file=>{const result=await uploadDocument(clientId,file); refreshDocuments(); if(result.parseStatus==='failed') throw new Error('逐字稿已保存，资料解析失败，请检查原文件');}} />
      <input ref={fileInputRef} type="file" multiple accept=".pdf,.docx,.xlsx,.xls,.pptx,.txt,.md" className="hidden" disabled={busy || knowledgeBusy} onChange={(e) => void selectFiles(e.target.files)} />
      <div className={`rounded-lg border-2 border-dashed p-6 text-center ${isDragOver ? 'border-primary bg-primary/5' : 'border-border'}`} onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }} onDragLeave={() => setIsDragOver(false)} onDrop={(e) => { e.preventDefault(); setIsDragOver(false); void selectFiles(e.dataTransfer.files); }}>
        <Button variant="outline" onClick={() => fileInputRef.current?.click()} disabled={busy || knowledgeBusy}><Upload size={16} />{busy ? '正在逐个上传…' : '选择多个文件 / 拖拽到此处'}</Button><p className="text-xs text-muted-foreground mt-3">支持 PDF、DOCX、XLSX、XLS、PPTX、TXT、MD。原始文件保留，不因整理被覆盖。</p><p className="text-xs text-amber-400 mt-2">.doc 请先转换为 .docx；扫描 PDF 的 OCR 尚未接通，请先 OCR 为可选中文字的 PDF 或文本。</p>
      </div>
      {uploads.length > 0 && <div className="space-y-2" aria-live="polite">{uploads.map((item) => <div key={item.key} className="rounded border border-border p-2 text-sm"><span className="break-all">{item.name}</span><span className={`block text-xs mt-1 ${item.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}>{item.status === 'failed' ? '失败 · ' : ''}{item.message}</span></div>)}</div>}
      <div className="space-y-2"><Label htmlFor="client-notes">文字补充（自由描述，可选）</Label><Textarea id="client-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} placeholder="粘贴沟通记录、需求、背景或补充说明，无需按固定字段填写。" /><p className="text-xs text-muted-foreground">{notes.length} / 30000 字。点击整理时将先持久保存为原始 TXT 资料；失败时输入不会清空。</p></div>
      <p className="text-xs text-muted-foreground">点击「一键整理清洗」会将客户已有档案、资料正文及补充文字发送给已配置的 AI 服务。请确认资料可以发送；扫描件等解析失败的资料不等于已被 AI 阅读。</p>
      <div className="flex flex-wrap gap-3"><Button variant="outline" disabled={busy || knowledgeBusy || !notes.trim() || notes.length > 30000} onClick={() => notesMutation.mutate(notes)}>{notesMutation.isPending ? '正在保存文字…' : '保存文字资料（不调用 AI）'}</Button><Button onClick={() => void organize()} disabled={busy || knowledgeBusy || readingResult || editMutation.isPending || notes.length > 30000} aria-busy={organizeMutation.isPending}>{organizeMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}{organizeMutation.isPending ? `正在等待结果 · ${elapsedSeconds}秒` : '一键整理清洗'}</Button></div>
      {organizeStatus !== 'idle' && <div className={`rounded-lg border p-4 space-y-2 ${organizeStatus === 'success' ? 'border-emerald-500/40 bg-emerald-500/5' : organizeStatus === 'waiting' ? 'border-blue-500/40 bg-blue-500/5' : 'border-amber-500/40 bg-amber-500/5'}`}>
        <div className="flex items-center gap-2 font-medium" role="status" aria-live="polite">
          {organizeStatus === 'waiting' ? <Loader2 size={18} className="animate-spin text-blue-400" /> : organizeStatus === 'success' ? <CheckCircle2 size={18} className="text-emerald-400" /> : <AlertTriangle size={18} className="text-amber-400" />}
          {organizeStatus === 'waiting' ? '整理请求进行中，尚未返回' : organizeStatus === 'success' ? '整理完成 · 分类已保存' : organizeStatus === 'timeout' ? '等待已超时 · 已退出等待状态' : '本次整理未完成'}
        </div>
        {organizeStatus === 'waiting' ? <>
          <p className="text-sm tabular-nums">已等待 {elapsedSeconds} 秒 / 最长 {ORGANIZE_WAIT_LIMIT_MS / 1000} 秒</p>
          <p className="text-sm text-muted-foreground" role="status">{organizeWaitMessage(elapsedSeconds)}</p>
          <p className="text-xs text-muted-foreground">计时只表示本页等待时长，不代表模型实际进度。超过上限会自动结束等待，不会一直卡在「整理中」。</p>
        </> : organizeStatus === 'success' ? <p className="text-sm text-muted-foreground">服务器已确认保存，下方分类可编辑；不会自动创建沉淀文档。</p> : <>
          <p className="text-sm whitespace-pre-wrap">{organizeError}</p>
          <p className="text-xs text-muted-foreground">原始资料和本页补充文字仍保留。断网或超时不等于服务器已取消，先读取结果再决定是否重试。</p>
          <Button variant="outline" size="sm" disabled={readingResult || knowledgeBusy} onClick={() => void readSavedResult()}>{readingResult && <Loader2 size={14} className="animate-spin" />}{readingResult ? '正在读取…' : '重新读取已保存结果（不调用 AI）'}</Button>
        </>}
      </div>}
      {notesMutation.isError && <p role="alert" className="text-sm text-destructive">{extractErrorMessage(notesMutation.error, '文字保存失败，输入已保留')}</p>}
      {organizeMutation.isError && <p role="alert" className="text-sm text-destructive">{extractErrorMessage(organizeMutation.error, '整理失败，请检查 AI 配置后重试')}</p>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><Users size={18} />人物志（该客户名下 {clientPersonas.length} 人）</CardTitle></CardHeader><CardContent className="space-y-3">
      <p className="text-xs text-muted-foreground">同一客户可有多个人物；人物志归属客户项目统一管理，同一人物可被同客户下多个账号关联并设置主要出镜人物。脚本创作时主要出镜人物按本人资料与口吻参与，其余人物只作对比视角或配角，人物私密内容不会作为公开脚本素材。</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => { setPersonaName(''); setPersonaRole(''); setPersonaOpen(true); }}><Plus size={14} />新建人物志</Button>
        <Button size="sm" variant="ghost" asChild><Link to="/knowledge/personas">查看全部人物志</Link></Button>
      </div>
      {personasLoading ? <p className="text-sm text-muted-foreground">加载中…</p> : clientPersonas.length === 0 ? <p className="text-sm text-muted-foreground">该客户暂无人物志。点击「新建人物志」创建后，可上传访谈、录音或逐字稿提取人物事件、原话与表达风格。</p> : (
        <div className="grid gap-3 md:grid-cols-2">
          {clientPersonas.map((p) => (
            <Link key={p.id} to={`/knowledge/personas/${p.id}`} className="rounded-lg border border-border p-3 hover:border-primary/50 transition-colors block">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium flex items-center gap-1.5"><UserRound size={14} />{p.name}{p.role ? <span className="text-xs text-muted-foreground font-normal">（{p.role}）</span> : null}</div>
                <span className="text-[11px] text-muted-foreground whitespace-nowrap">已关联 {p.accountCount} 个账号</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{p.positioning || p.summary || '尚未生成人物卡，点击进入导入素材'}</p>
              <div className="flex flex-wrap gap-2 mt-2 text-[11px] text-muted-foreground">
                <span>{p.episodeCount} 事件</span><span>{p.quoteCount} 原话</span><span>{p.sourceCount} 素材</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </CardContent></Card>
    {clientDiffs.length > 0 && <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><AlertTriangle size={18} className="text-amber-500" />历史立项方案合并差异待确认（{clientDiffs.length}）</CardTitle></CardHeader><CardContent className="space-y-3">
      <p className="text-xs text-muted-foreground">合并历史立项方案时发现与现有人工资料不一致，系统未自动覆盖。请选择采用方案内容、保留现有内容或忽略。</p>
      {clientDiffs.map((d) => <div key={d.id} className="rounded-md border border-amber-300 bg-amber-50/60 p-3 space-y-2 text-xs">
        <div className="font-medium text-slate-800">{d.fieldLabel || d.fieldKey}</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div className="rounded bg-white/70 p-2 whitespace-pre-wrap break-words"><div className="text-muted-foreground mb-1">原立项方案内容</div>{d.sourceValue || '（空）'}</div>
          <div className="rounded bg-white/70 p-2 whitespace-pre-wrap break-words"><div className="text-muted-foreground mb-1">当前人工内容</div>{d.currentValue || '（空）'}</div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" disabled={resolveDiffMutation.isPending} onClick={() => resolveDiffMutation.mutate({ id: d.id, action: 'adopt' })}>采用方案内容</Button>
          <Button size="sm" variant="outline" disabled={resolveDiffMutation.isPending} onClick={() => resolveDiffMutation.mutate({ id: d.id, action: 'keep' })}>保留现有内容</Button>
          <Button size="sm" variant="ghost" disabled={resolveDiffMutation.isPending} onClick={() => resolveDiffMutation.mutate({ id: d.id, action: 'ignore' })}>忽略</Button>
        </div>
      </div>)}
    </CardContent></Card>}
    <Card><CardHeader><CardTitle className="text-base">分类知识 · 可编辑</CardTitle></CardHeader><CardContent className="space-y-4">
      {!persisted && !draft && <p className="text-sm text-muted-foreground">尚未整理。上传资料或补充文字后，一键生成分类内容框。</p>}
      {categories.map((category, index) => <div key={index} className="rounded-lg border border-border p-4 space-y-3"><div className="flex gap-2"><Input aria-label={`分类 ${index + 1} 标题`} value={category.title} disabled={knowledgeBusy} onChange={(e) => changeCategories(categories.map((c, i) => i === index ? { ...c, title: e.target.value } : c))} /><Button variant="ghost" size="icon" aria-label={`删除分类 ${index + 1}`} disabled={knowledgeBusy} onClick={() => changeCategories(categories.filter((_, i) => i !== index))}><Trash2 size={16} /></Button></div><Textarea aria-label={`分类 ${index + 1} 内容`} value={category.content} rows={6} disabled={knowledgeBusy} onChange={(e) => changeCategories(categories.map((c, i) => i === index ? { ...c, content: e.target.value } : c))} /></div>)}
      <div className="flex flex-wrap gap-3"><Button variant="outline" disabled={knowledgeBusy} onClick={() => changeCategories([...categories, { title: '新分类', content: '' }])}><Plus size={16} />添加分类</Button><Button disabled={knowledgeBusy || busy || !draft} onClick={() => saveMutation.mutate()}>{saveMutation.isPending ? '保存中…' : '保存分类'}</Button><Button variant="outline" disabled={knowledgeBusy || busy || (!persisted && !draft)} onClick={() => documentMutation.mutate()}><FileText size={16} />{documentMutation.isPending ? '正在创建…' : '存为沉淀文档'}</Button></div>
      <p className="text-xs text-muted-foreground">分类内容为本页主知识，编辑分类不覆盖原有兼容字段。保存分类：更新客户下可持续编辑的知识。存为沉淀文档：将当前内容另存为 Markdown 快照，不替代分类保存，不删除原始资料。</p>
      {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
      {(saveMutation.isError || documentMutation.isError) && <p role="alert" className="text-sm text-destructive">{extractErrorMessage(saveMutation.error || documentMutation.error, '操作失败，内容仍保留，请重试')}</p>}
      {(draft?.base ?? persisted)?.sources?.length ? <details><summary className="text-xs text-muted-foreground cursor-pointer">资料来源</summary><ul className="text-xs whitespace-pre-wrap break-words">{(draft?.base ?? persisted)?.sources?.map((s, i) => <li key={i}>{s}</li>)}</ul></details> : null}
    </CardContent></Card>
    <Card><CardHeader><CardTitle className="text-base">原始资料（{originalDocs.length}）</CardTitle></CardHeader><CardContent className="space-y-3">{docsLoading ? <p>加载中…</p> : docsError ? <p role="alert" className="text-destructive">资料加载失败，请刷新重试</p> : originalDocs.length ? originalDocs.map(renderDoc) : <p className="text-sm text-muted-foreground">暂无资料，先上传文档或补充文字。</p>}</CardContent></Card>
    <Card><CardHeader><CardTitle className="text-base">客户沉淀文档（{knowledgeDocs.length}）</CardTitle></CardHeader><CardContent className="space-y-3">{knowledgeDocs.length ? knowledgeDocs.map(renderDoc) : <p className="text-sm text-muted-foreground">尚未创建沉淀文档。分类整理完成后可单独存为文档。</p>}</CardContent></Card>
    <details className="rounded-lg border border-border bg-card p-4"><summary className="cursor-pointer text-sm text-muted-foreground">传统档案字段（兼容保留）与名下账号</summary><div className="grid md:grid-cols-2 gap-4 mt-4">{[{ key: 'remark' as const, label: '开放备注 / 资料说明' }, ...legacyFields].map(({ key, label }) => <div key={key}><p className="text-xs text-muted-foreground">{label}</p><p className="text-sm whitespace-pre-wrap break-words">{client[key] || '未填写'}</p></div>)}</div><div className="mt-4 text-sm">名下账号（{client.accounts?.length ?? 0}）<div className="flex flex-wrap gap-3 mt-2">{client.accounts?.map((account) => <Link className="text-primary hover:underline" key={account.id} to={`/accounts/${account.id}`}>{account.accountName}</Link>)}</div></div></details>
    <Dialog open={personaOpen} onOpenChange={setPersonaOpen}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>新建人物志</DialogTitle></DialogHeader><div className="space-y-4"><p className="text-xs text-muted-foreground">人物将归属到当前客户「{client.clientName}」，创建后可进入人物志详情页上传访谈、录音或逐字稿。</p><div className="space-y-2"><Label htmlFor="client-persona-name">姓名</Label><Input id="client-persona-name" value={personaName} onChange={(e) => setPersonaName(e.target.value)} placeholder="例如：吕总" /></div><div className="space-y-2"><Label htmlFor="client-persona-role">角色</Label><Input id="client-persona-role" value={personaRole} onChange={(e) => setPersonaRole(e.target.value)} placeholder="例如：创始人 / 出镜人" /></div></div><DialogFooter><Button variant="outline" type="button" onClick={() => setPersonaOpen(false)}>取消</Button><Button type="button" disabled={!personaName.trim() || createPersonaMutation.isPending} onClick={() => createPersonaMutation.mutate()}>{createPersonaMutation.isPending ? '创建中…' : '创建'}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={editOpen} onOpenChange={setEditOpen}><DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>编辑客户基本信息</DialogTitle></DialogHeader><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!editForm.clientName.trim()) { toast.error('请输入客户名称'); return; } editMutation.mutate(); }}><div className="space-y-2"><Label>客户名称 *</Label><Input required value={editForm.clientName} onChange={(e) => setEditForm({ ...editForm, clientName: e.target.value })} /></div><div className="space-y-2"><Label>开放备注 / 资料说明</Label><Textarea rows={4} value={editForm.remark ?? ''} onChange={(e) => setEditForm({ ...editForm, remark: e.target.value })} /></div><details className="border border-border rounded p-3"><summary className="text-sm cursor-pointer text-muted-foreground">传统档案字段（选填）</summary><div className="grid md:grid-cols-2 gap-4 mt-4">{legacyFields.map(({ key, label }) => <div className="space-y-2" key={key}><Label>{label}</Label><Textarea value={editForm[key] ?? ''} onChange={(e) => setEditForm({ ...editForm, [key]: e.target.value })} rows={3} /></div>)}</div></details><DialogFooter><Button variant="outline" type="button" onClick={() => setEditOpen(false)}>取消</Button><Button type="submit" disabled={editMutation.isPending}>{editMutation.isPending ? '保存中…' : '保存'}</Button></DialogFooter></form></DialogContent></Dialog>
  </div>;
};
export default ClientDetailPage;
