import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, ClipboardCopy, Download, Loader2, Save, Sparkles, Flame } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Badge } from '@client/src/components/ui/badge';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import * as scriptsApi from '@client/src/api/scripts';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { extractScriptSection, SCRIPT_SECTIONS } from '@client/src/utils/script-sections';
import { CONTENT_FORMAT_LABELS, SCRIPT_STATUS_LABELS, type Script, type ScriptStatus } from '@shared/api.interface';
import EditInstructionPanel from '@client/src/components/EditInstructionPanel';
import { fromScript } from '@client/src/api/viral';
import ScriptPerformanceCard from '@client/src/components/ScriptPerformanceCard';

const statusClass: Record<string, string> = {
  in_progress: 'border-blue-400/40 text-blue-300',
  failed: 'border-red-400/40 text-red-300',
  pending: 'border-amber-400/40 text-amber-300',
  approved: 'border-emerald-400/40 text-emerald-300',
  published: 'border-purple-400/40 text-purple-300',
};

export default function ScriptEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [script, setScript] = useState<Script | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [angle, setAngle] = useState('');
  const [aiInstruction, setAiInstruction] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['script-editor', id],
    queryFn: () => scriptsApi.getById(id!),
    enabled: Boolean(id),
    refetchInterval: (query) => query.state.data?.status === 'in_progress' ? 2500 : false,
  });

  useEffect(() => {
    if (data) {
      setScript(data); setTitle(data.title); setContent(data.content);
    }
  }, [data]);

  const updateMutation = useMutation({
    mutationFn: () => scriptsApi.update(id!, { title, content, status: 'pending' }),
    onSuccess: (next) => { setScript(next); toast.success('脚本已保存，等待审核'); queryClient.invalidateQueries({ queryKey: ['script-records'] }); },
    onError: (e) => toast.error(extractErrorMessage(e, '保存失败')),
  });

  const approveMutation = useMutation({
    mutationFn: () => scriptsApi.update(id!, { status: 'approved' }),
    onSuccess: (next) => { setScript(next); toast.success('已确认脚本完成'); queryClient.invalidateQueries({ queryKey: ['script-records'] }); },
    onError: (e) => toast.error(extractErrorMessage(e, '确认失败')),
  });

  const aiMutation = useMutation({
    mutationFn: () => scriptsApi.aiEdit(id!, aiInstruction),
    onSuccess: (result) => { setScript(result.script); setTitle(result.script.title); setContent(result.script.content); setAiInstruction(''); toast.success('AI 修改完成，请人工审核'); queryClient.invalidateQueries({ queryKey: ['script-records'] }); },
    onError: (e) => toast.error(extractErrorMessage(e, 'AI 修改失败')),
  });

  const fromScriptMutation = useMutation({
    mutationFn: () => fromScript(script!.id),
    onSuccess: (result) => {
      toast.success('已提交拆解，正在分析');
      navigate(`/knowledge/viral/${result.id}`);
    },
    onError: (error) => toast.error(extractErrorMessage(error, '拆解失败')),
    retry: false,
  });

  const copyJianying = async () => {
    const section = extractScriptSection(content, SCRIPT_SECTIONS.jianying);
    if (!section) {
      toast.error('这个脚本还没有【剪映指令】段，重新生成一次即可带上');
      return;
    }
    try {
      await navigator.clipboard.writeText(section);
      toast.success('剪映指令已复制，可直接粘到剪映助手');
    } catch {
      toast.error('复制失败，请手动选中文本复制');
    }
  };

  const exportOral = () => {
    if (!script) return;
    const match = content.match(/【口播逐字稿】([\s\S]*)/);
    const text = (match?.[1] ?? content).trim();
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${title || script.title}-口播逐字稿.txt`; a.click(); URL.revokeObjectURL(url);
  };

  if (isLoading || !script) return <div className="p-8 flex items-center gap-2"><Loader2 className="animate-spin" />正在读取脚本…</div>;
  const status = String(script.status);
  return <div className="p-6 space-y-6 max-w-[1400px]">
    <div className="flex items-center justify-between gap-4"><div className="flex items-center gap-3"><Button variant="ghost" onClick={() => {
        // 从列表带过来的来源路径+筛选优先；直接刷新详情页导致 state 丢失时回退列表
        const from = location.state as { fromPath?: string; fromSearch?: string } | null;
        if (from?.fromPath) navigate(`${from.fromPath}${from.fromSearch || ''}`);
        else navigate('/scripts/records');
      }}><ArrowLeft size={16} />返回脚本记录</Button><h1 className="text-2xl font-bold">脚本编辑</h1><Badge variant="outline" className={statusClass[status]}>{SCRIPT_STATUS_LABELS[status as ScriptStatus] ?? status}</Badge></div><div className="flex gap-2"><Button variant="outline" disabled={fromScriptMutation.isPending} onClick={() => fromScriptMutation.mutate()}><Flame size={16} /> 拆解这条</Button><Button variant="outline" onClick={copyJianying}><ClipboardCopy size={16} />复制剪映指令</Button><Button variant="outline" onClick={exportOral}><Download size={16} />导出口播逐字稿</Button>{status !== 'approved' && <Button onClick={() => approveMutation.mutate()} disabled={approveMutation.isPending}><Check size={16} />确认已修改完毕</Button>}</div></div>
    {status === 'in_progress' && <Card className="border-blue-500/30"><CardContent className="py-4 text-blue-300">后台正在创作脚本，页面会自动刷新进度。创作完成后可在此审核。</CardContent></Card>}
    {status === 'failed' && <Card className="border-red-500/30"><CardContent className="py-4 text-red-300">本次脚本创作失败，可以返回记录页重新发起创作。</CardContent></Card>}
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <Card><CardHeader><CardTitle>脚本信息</CardTitle></CardHeader><CardContent className="space-y-4"><div><Label>标题</Label><Input className="mt-2" value={title} onChange={(e) => setTitle(e.target.value)} /></div><div><Label>关联选题</Label><p className="mt-2 text-sm text-muted-foreground">{script.topicTitle || '选题已删除'}</p></div><div><Label>账号</Label><p className="mt-2 text-sm text-muted-foreground">{script.accountName || '-'}</p></div><div><Label>呈现类型</Label><p className="mt-2 text-sm text-muted-foreground">{CONTENT_FORMAT_LABELS[script.scriptType] ?? script.scriptType}</p></div><div><Label>时长</Label><p className="mt-2 text-sm text-muted-foreground">{script.durationSeconds ? `${script.durationSeconds} 秒` : '-'}</p></div><Button className="w-full" onClick={() => updateMutation.mutate()} disabled={updateMutation.isPending}><Save size={16} />保存人工修改</Button></CardContent></Card>
      <div className="space-y-6"><ScriptPerformanceCard performance={script.performance} /><EditInstructionPanel content={content} instruction={script.editInstruction} /><Card><CardHeader><CardTitle>完整脚本内容</CardTitle></CardHeader><CardContent><textarea className="min-h-[620px] w-full rounded-md border border-input bg-background px-4 py-3 text-sm leading-7" value={content} onChange={(e) => setContent(e.target.value)} /></CardContent></Card><Card><CardHeader><CardTitle className="flex items-center gap-2"><Sparkles size={18} />AI 修改</CardTitle></CardHeader><CardContent className="space-y-3"><textarea className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={aiInstruction} onChange={(e) => setAiInstruction(e.target.value)} placeholder="告诉 AI 要调整的思路和具体位置，例如：加强老板视角，补充行业趋势，并同步修改口播逐字稿。" /><Button onClick={() => aiMutation.mutate()} disabled={!aiInstruction.trim() || aiMutation.isPending}><Sparkles size={16} />{aiMutation.isPending ? 'AI 修改中…' : '让 AI 修改完整脚本'}</Button></CardContent></Card></div>
    </div>
  </div>;
}
