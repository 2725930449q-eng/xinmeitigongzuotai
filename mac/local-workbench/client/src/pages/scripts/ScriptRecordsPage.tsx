import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import {
  FileText,
  Zap,
  Loader2,
  Search,
  Clock,
  Film,
  X,
  Check,
  Edit3,
  Sparkles,
  Download,
  Trash2,
  ClipboardCopy, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { logger } from '@lark-apaas/client-toolkit/logger';
import {
  Card,
  CardContent,
} from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Input } from '@client/src/components/ui/input';
import { Checkbox } from '@client/src/components/ui/checkbox';
import { Label } from '@client/src/components/ui/label';
import { Separator } from '@client/src/components/ui/separator';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@client/src/components/ui/dialog';
import { ScrollArea } from '@client/src/components/ui/scroll-area';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerFooter,
  DrawerClose,
} from '@client/src/components/ui/drawer';
import { Markdown } from '@client/src/components/ui/markdown';
import * as scriptsApi from '@client/src/api/scripts';
import * as accountsApi from '@client/src/api/accounts';
import * as clientsApi from '@client/src/api/clients';
import * as topicsApi from '@client/src/api/topics';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { extractScriptSection, SCRIPT_SECTIONS } from '@client/src/utils/script-sections';
import type {
  Script,
  Account,
  Client,
  ScriptStatus,
  Topic,
  ContentFormat,
} from '@shared/api.interface';
import {
  SCRIPT_STATUSES,
  SCRIPT_STATUS_LABELS,
  CONTENT_FORMAT_LABELS,
} from '@shared/api.interface';

// ========== 脚本状态三态颜色映射（与原脚本页保持一致的视觉语义） ==========
const scriptStatusColorMap: Record<ScriptStatus, string> = {
  pending: 'bg-amber-500/10 text-amber-300 border-amber-500/40',
  in_progress: 'bg-blue-500/10 text-blue-300 border-blue-500/40',
  failed: 'bg-red-500/10 text-red-300 border-red-500/40',
  approved: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/40',
  published: 'bg-purple-500/10 text-purple-300 border-purple-500/40',
};

const isScriptStatus = (status: string): status is ScriptStatus =>
  (SCRIPT_STATUSES as readonly string[]).includes(status);

const getStatusBadgeClass = (status: string): string => {
  if (isScriptStatus(status)) {
    return scriptStatusColorMap[status];
  }
  return 'bg-slate-500/10 text-slate-300 border-slate-500/40';
};

const getStatusLabel = (status: string): string => {
  if (isScriptStatus(status)) {
    return SCRIPT_STATUS_LABELS[status];
  }
  return status;
};

// ========== 主组件 ==========

const ScriptRecordsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generateTopicId, setGenerateTopicId] = useState(searchParams.get('topicId') ?? '');
  const [generateType, setGenerateType] = useState<ContentFormat>('video_on_camera');
  const [generateAngle, setGenerateAngle] = useState('');
  const [generateDuration, setGenerateDuration] = useState('60');
  const [aiEditOpen, setAiEditOpen] = useState(false);
  const [aiEditInstruction, setAiEditInstruction] = useState('');

  // 筛选状态（与 URL 查询参数双向同步）
  const clientFilter = searchParams.get('client') ?? '';
  const accountFilter = searchParams.get('account') ?? '';
  const statusFilter = searchParams.get('status') ?? '';
  const searchKeyword = searchParams.get('keyword') ?? '';

  const updateFilterParam = (key: string, value: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) {
          next.set(key, value);
        } else {
          next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  };
  const [selectedScriptIds, setSelectedScriptIds] = useState<string[]>([]);

  // 抽屉状态
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedScript, setSelectedScript] = useState<Script | null>(null);
  const [drawerEditMode, setDrawerEditMode] = useState(false);

  // 编辑表单状态（仅抽屉内编辑用）
  const [formTitle, setFormTitle] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formDuration, setFormDuration] = useState<string>('');
  const [formShotCount, setFormShotCount] = useState<string>('');
  const [formStatus, setFormStatus] = useState<ScriptStatus>('pending');

  // 查询
  const { data: scriptsData, isLoading: scriptsLoading } = useQuery({
    queryKey: [
      'script-records',
      {
        accountId: accountFilter,
        status: statusFilter,
        keyword: searchKeyword,
      },
    ],
    queryFn: () =>
      scriptsApi.getList({
        accountId: accountFilter || undefined,
        status: statusFilter || undefined,
        keyword: searchKeyword || undefined,
        pageSize: 50,
      }),
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounts-select'],
    queryFn: () => accountsApi.getList({ pageSize: 100 }),
  });

  const { data: clientsData } = useQuery({
    queryKey: ['clients-select'],
    queryFn: () => clientsApi.getList({ pageSize: 100 }),
  });

  const { data: topicsData } = useQuery({
    queryKey: ['script-topics-select'],
    queryFn: () => topicsApi.getList({ pageSize: 100, status: 'approved' }),
  });
  const topics: Topic[] = topicsData?.items ?? [];

  useEffect(() => {
    if (searchParams.get('generate') === '1' && generateTopicId) {
      setGenerateOpen(true);
    }
  }, [searchParams, generateTopicId]);

  const allScripts: Script[] = scriptsData?.items ?? [];
  const accounts: Account[] = accountsData?.items ?? [];
  const clients: Client[] = clientsData?.items ?? [];

  // 账号 → 客户 映射
  const accountClientMap = useMemo(() => {
    const map = new Map<string, Client>();
    accounts.forEach((acc: Account) => {
      if (acc.clientId) {
        const client = clients.find((c: Client) => c.id === acc.clientId);
        if (client) {
          map.set(acc.id, client);
        }
      }
    });
    return map;
  }, [accounts, clients]);

  /**
   * 切换客户时同步收拾账号筛选：
   * 账号是按客户过滤后展示的，若 URL 里残留的账号不属于新客户，
   * 列表会因为「账号 ID 存在 + 客户不匹配」直接变空，所以这里一并清掉。
   */
  const handleClientChange = (value: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) {
          next.set('client', value);
        } else {
          next.delete('client');
        }
        const currentAccount = next.get('account');
        if (value && currentAccount) {
          const account = accounts.find((acc: Account) => acc.id === currentAccount);
          if (!account || account.clientId !== value) {
            next.delete('account');
          }
        }
        return next;
      },
      { replace: true },
    );
  };

  // 客户筛选后对应的账号 ID 列表
  const filteredAccountIdsByClient = useMemo(() => {
    if (!clientFilter) return null;
    return accounts
      .filter((acc: Account) => acc.clientId === clientFilter)
      .map((acc: Account) => acc.id);
  }, [accounts, clientFilter]);

  // 客户端过滤：客户维度 + 关键词
  const scripts: Script[] = useMemo(() => {
    let result = allScripts;
    if (filteredAccountIdsByClient) {
      result = result.filter((s: Script) =>
        filteredAccountIdsByClient.includes(s.accountId),
      );
    }
    return result;
  }, [allScripts, filteredAccountIdsByClient]);

  // Mutations
  const syncPerformanceMutation = useMutation({
    mutationFn: () => scriptsApi.syncPerformance(),
    onSuccess: (result) => {
      if (result.scanned === 0) {
        toast.info('没有待回填的脚本（都已有数据，或还没有采集作品）');
      } else if (result.updated === 0) {
        toast.warning(`扫描 ${result.scanned} 篇，没有匹配到作品。先去复盘模块采集自己账号的作品`);
      } else {
        toast.success(`已回填 ${result.updated} 篇脚本的作品数据`);
      }
      queryClient.invalidateQueries({ queryKey: ['scripts'] });
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '同步作品数据失败')),
    retry: false,
  });

  const generateMutation = useMutation({
    mutationFn: () => scriptsApi.generate({
      topicId: generateTopicId,
      scriptType: generateType,
      angle: generateAngle.trim() || undefined,
      durationSeconds: Number(generateDuration) || undefined,
    }),
    onSuccess: () => {
      toast.success('已提交后台创作，请在脚本记录查看进度');
      setGenerateOpen(false);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('generate');
          next.delete('topicId');
          return next;
        },
        { replace: true },
      );
      queryClient.invalidateQueries({ queryKey: ['script-records'] });
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '脚本创作提交失败')),
    retry: false,
  });

  const aiEditMutation = useMutation({
    mutationFn: () => {
      if (!selectedScript) throw new Error('请先选择脚本');
      return scriptsApi.aiEdit(selectedScript.id, aiEditInstruction);
    },
    onSuccess: (result) => {
      toast.success('AI 修改完成，请继续人工审核');
      setAiEditOpen(false);
      setAiEditInstruction('');
      setSelectedScript(result.script);
      queryClient.invalidateQueries({ queryKey: ['script-records'] });
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, 'AI 修改失败')),
    retry: false,
  });

  const updateMutation = useMutation({
    mutationFn: (data: {
      id: string;
      data: scriptsApi.ScriptUpdateRequest;
    }) => scriptsApi.update(data.id, data.data),
    onSuccess: () => {
      toast.success('脚本更新成功');
      queryClient.invalidateQueries({ queryKey: ['script-records'] });
    },
    onError: (error: unknown) => {
      const msg = extractErrorMessage(error, '脚本更新失败');
      toast.error(msg);
    },
    retry: false,
  });

  const statusUpdateMutation = useMutation({
    mutationFn: (data: { id: string; status: ScriptStatus }) =>
      scriptsApi.update(data.id, { status: data.status }),
    onSuccess: (_, variables) => {
      toast.success(`状态已更新为「${SCRIPT_STATUS_LABELS[variables.status]}」`);
      queryClient.invalidateQueries({ queryKey: ['script-records'] });
      // 刷新抽屉内数据
      if (selectedScript && selectedScript.id === variables.id) {
        setSelectedScript({ ...selectedScript, status: variables.status });
      }
    },
    onError: (error: unknown) => {
      const msg = extractErrorMessage(error, '状态更新失败');
      toast.error(msg);
    },
    retry: false,
  });

  const deleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const results = await Promise.allSettled(ids.map((scriptId) => scriptsApi.remove(scriptId)));
      return {
        deletedIds: ids.filter((_, index) => results[index].status === 'fulfilled'),
        failedCount: results.filter((result) => result.status === 'rejected').length,
      };
    },
    onSuccess: ({ deletedIds, failedCount }) => {
      if (deletedIds.length) toast.success(`已永久删除 ${deletedIds.length} 条脚本`);
      if (failedCount) toast.error(`${failedCount} 条删除失败，请重试`);
      setSelectedScriptIds((current) => current.filter((id) => !deletedIds.includes(id)));
      queryClient.invalidateQueries({ queryKey: ['script-records'] });
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '删除脚本失败')),
    retry: false,
  });

  const toggleScript = (id: string, checked: boolean) => setSelectedScriptIds((current) => checked ? [...new Set([...current, id])] : current.filter((item) => item !== id));
  const exportScripts = (items: Script[]) => {
    if (items.length === 0) { toast.error('请先选择脚本'); return; }
    const text = items.map((item) => {
      const match = item.content.match(/【口播逐字稿】([\s\S]*)/);
      return `# ${item.title}\n\n${(match?.[1] ?? item.content).trim()}`;
    }).join('\n\n====================\n\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `口播逐字稿-${new Date().toISOString().slice(0, 10)}.txt`; anchor.click(); URL.revokeObjectURL(url);
  };

  const openDrawer = (script: Script) => {
    navigate(`/scripts/records/${script.id}`, {
      state: { fromSearch: location.search },
    });
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
  };

  const enterDrawerEditMode = () => {
    if (!selectedScript) return;
    setFormTitle(selectedScript.title);
    setFormContent(selectedScript.content);
    setFormDuration(
      selectedScript.durationSeconds
        ? String(selectedScript.durationSeconds)
        : '',
    );
    setFormShotCount(
      selectedScript.shotCount ? String(selectedScript.shotCount) : '',
    );
    const st = isScriptStatus(selectedScript.status)
      ? selectedScript.status
      : 'pending';
    setFormStatus(st);
    setDrawerEditMode(true);
  };

  const handleStatusChange = (status: string) => {
    if (!selectedScript) return;
    if (!isScriptStatus(status)) return;
    statusUpdateMutation.mutate({ id: selectedScript.id, status });
  };

  const handleApprove = () => {
    if (!selectedScript) return;
    statusUpdateMutation.mutate({ id: selectedScript.id, status: 'approved' });
  };

  const handleDrawerSubmit = () => {
    if (!selectedScript) return;
    if (!formTitle.trim()) {
      toast.error('请输入标题');
      return;
    }

    const payload: scriptsApi.ScriptUpdateRequest = {
      title: formTitle.trim(),
      content: formContent,
      durationSeconds: formDuration ? Number(formDuration) : undefined,
      shotCount: formShotCount ? Number(formShotCount) : undefined,
      status: formStatus,
    };

    updateMutation.mutate(
      { id: selectedScript.id, data: payload },
      {
        onSuccess: () => {
          setDrawerEditMode(false);
          // 刷新抽屉内数据
          queryClient
            .fetchQuery({
              queryKey: ['script', selectedScript.id],
              queryFn: () => scriptsApi.getById(selectedScript.id),
            })
            .then((updated: Script) => {
              setSelectedScript(updated);
            })
            .catch((err: unknown) => {
              logger.error('刷新脚本详情失败', err);
            });
        },
      },
    );
  };

  const formatDateTime = (isoString: string): string => {
    if (!isoString) return '-';
    return new Date(isoString).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const formatDuration = (seconds?: number): string => {
    if (!seconds) return '-';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`;
  };

  const copyJianyingDraft = async () => {
    if (!selectedScript) return;
    const section = extractScriptSection(selectedScript.content, SCRIPT_SECTIONS.jianying);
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

  const exportOralDraft = () => {
    if (!selectedScript) return;
    const match = selectedScript.content.match(/【口播逐字稿】([\s\S]*)/);
    const text = (match?.[1] ?? selectedScript.content).trim();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${selectedScript.title}-口播逐字稿.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const getClientName = (accountId: string): string => {
    const client = accountClientMap.get(accountId);
    return client?.clientName ?? '-';
  };

  return (
    <div className="h-full min-h-0 p-6 flex flex-col gap-6 overflow-hidden">
      {/* 页面标题 */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[28px] font-bold text-foreground">脚本记录</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            浏览、筛选和确认所有脚本记录
          </p>
        </div>
        <div className="flex items-center gap-2"><Button variant="outline" onClick={() => syncPerformanceMutation.mutate()} disabled={syncPerformanceMutation.isPending}><RefreshCw size={16} /> {syncPerformanceMutation.isPending ? '同步中…' : '同步作品数据'}</Button><Button onClick={() => setGenerateOpen(true)}><Sparkles size={16} /> 创作脚本</Button></div>
      </div>

      {/* 顶部筛选器 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            {/* 客户筛选 */}
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground whitespace-nowrap">
                客户
              </Label>
              <Select value={clientFilter} onValueChange={handleClientChange}>
                <SelectTrigger size="sm" className="w-40">
                  <SelectValue placeholder="全部客户" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部客户</SelectItem>
                  {clients.map((client: Client) => (
                    <SelectItem key={client.id} value={client.id}>
                      {client.clientName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* 账号筛选 */}
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground whitespace-nowrap">
                账号
              </Label>
              <Select value={accountFilter} onValueChange={(value) => updateFilterParam('account', value)}>
                <SelectTrigger size="sm" className="w-36">
                  <SelectValue placeholder="全部账号" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部账号</SelectItem>
                  {accounts
                    .filter((acc: Account) =>
                      clientFilter ? acc.clientId === clientFilter : true,
                    )
                    .map((acc: Account) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.accountName}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            {/* 状态筛选 */}
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground whitespace-nowrap">
                状态
              </Label>
              <Select value={statusFilter} onValueChange={(value) => updateFilterParam('status', value)}>
                <SelectTrigger size="sm" className="w-32">
                  <SelectValue placeholder="全部状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部状态</SelectItem>
                  {SCRIPT_STATUSES.map((st: ScriptStatus) => (
                    <SelectItem key={st} value={st}>
                      {SCRIPT_STATUS_LABELS[st]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* 关键词搜索 */}
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                placeholder="搜索脚本标题..."
                value={searchKeyword}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  updateFilterParam('keyword', e.target.value)
                }
                className="pl-9 h-9"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {scripts.length > 0 && <Card><CardContent className="p-3 flex items-center gap-3"><Checkbox checked={selectedScriptIds.length === scripts.length} onCheckedChange={(checked) => setSelectedScriptIds(checked ? scripts.map((item) => item.id) : [])} /><span className="text-sm">全选 / 已选 {selectedScriptIds.length} 条</span><Button size="sm" variant="outline" onClick={() => exportScripts(scripts.filter((item) => selectedScriptIds.includes(item.id)))} disabled={selectedScriptIds.length === 0}><Download size={14} />批量导出口播逐字稿</Button><Button size="sm" variant="destructive" onClick={() => deleteMutation.mutate(selectedScriptIds)} disabled={deleteMutation.isPending || selectedScriptIds.length === 0}><Trash2 size={14} />删除选中脚本</Button></CardContent></Card>}

      {/* 脚本列表 */}
      <Card className="flex-1 min-h-0 overflow-hidden">
        {scriptsLoading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 size={28} className="animate-spin text-primary" />
          </div>
        ) : scripts.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center">
            <FileText
              size={48}
              className="text-muted-foreground mb-4 opacity-30"
            />
            <p className="text-muted-foreground">暂无脚本记录</p>
          </div>
        ) : (
          <ScrollArea className="h-full w-full">
            <div className="divide-y divide-border">
              {scripts.map((script: Script) => (
                <div
                  key={script.id}
                  onClick={() => openDrawer(script)}
                  className="px-5 py-3.5 cursor-pointer transition-all hover:bg-accent/5 flex items-center gap-4"
                >
                  <div onClick={(event) => event.stopPropagation()} className="flex-shrink-0"><Checkbox checked={selectedScriptIds.includes(script.id)} onCheckedChange={(checked) => toggleScript(script.id, checked === true)} aria-label={`选择脚本：${script.title}`} /></div>
                   {/* 左侧：标题 + 关联选题 */}
                  <div className="basis-[42%] min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <h3 className="text-sm font-medium text-foreground truncate">
                        {script.title}
                      </h3>
                      {script.aiGenerated && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[10px] text-purple-300 bg-purple-500/20 px-1.5 py-0.5 rounded border border-purple-500/30 flex-shrink-0"
                          title="AI 生成"
                        >
                          <Zap size={10} />
                          AI
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      选题：{script.topicTitle}
                    </p>
                  </div>

                  {/* 中间：账号 + 客户 */}
                  <div className="hidden md:flex flex-1 items-center justify-center gap-10 min-w-0">
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground mb-0.5">
                        账号
                      </p>
                      <p className="text-sm text-foreground truncate max-w-[140px]">
                        {script.accountName}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground mb-0.5">
                        客户
                      </p>
                      <p className="text-sm text-foreground truncate max-w-[140px]">
                        {getClientName(script.accountId)}
                      </p>
                    </div>
                  </div>

                  {/* 右侧：时间 + 状态 */}
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <div className="text-right hidden sm:block">
                      <p className="text-xs text-muted-foreground mb-0.5">
                        更新时间
                      </p>
                      <p className="text-xs text-foreground whitespace-nowrap">
                        {formatDateTime(script.createdAt)}
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className={getStatusBadgeClass(script.status)}
                    >
                      {getStatusLabel(script.status)}

                     <div onClick={(event) => event.stopPropagation()} className="flex items-center gap-1">
                       <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => exportScripts([script])} aria-label="导出口播逐字稿"><Download size={14} /></Button>
                       <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => deleteMutation.mutate([script.id])} aria-label="删除脚本"><Trash2 size={14} /></Button>
                     </div>
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </Card>

      {/* 脚本详情抽屉 */}
      <Drawer
        open={drawerOpen}
        onOpenChange={(open: boolean) => {
          setDrawerOpen(open);
          if (!open) {
            setDrawerEditMode(false);
          }
        }}
        direction="right"
      >
        <DrawerContent className="sm:max-w-[45vw] w-full h-full border-l-0 bg-background">
          {selectedScript && !drawerEditMode && (
            <>
              <DrawerHeader className="border-b border-border px-6 py-5">
                <div className="flex items-start justify-between gap-3">
                  <DrawerTitle className="text-xl font-bold text-foreground leading-tight">
                    {selectedScript.title}
                  </DrawerTitle>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {selectedScript.aiGenerated && (
                      <span
                        className="inline-flex items-center gap-1 text-xs text-purple-300 bg-purple-500/20 px-1.5 py-0.5 rounded border border-purple-500/30"
                        title="AI 生成"
                      >
                        <Zap size={12} />
                        AI
                      </span>
                    )}
                    <Badge
                      variant="outline"
                      className={getStatusBadgeClass(selectedScript.status)}
                    >
                      {getStatusLabel(selectedScript.status)}
                    </Badge>
                  </div>
                </div>
              </DrawerHeader>

              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
                {/* 基本信息 */}
                <div>
                  <h3 className="text-sm font-semibold text-foreground mb-3">
                    基本信息
                  </h3>
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        关联选题
                      </span>
                      <span className="text-sm text-foreground">
                        {selectedScript.topicTitle}
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        所属账号
                      </span>
                      <span className="text-sm text-foreground">
                        {selectedScript.accountName}
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        所属客户
                      </span>
                      <span className="text-sm text-foreground">
                        {getClientName(selectedScript.accountId)}
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        脚本类型
                      </span>
                      <span className="text-sm text-foreground">
                        {CONTENT_FORMAT_LABELS[selectedScript.scriptType]}
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        时长
                      </span>
                      <span className="text-sm text-foreground flex items-center gap-1">
                        <Clock size={12} className="text-muted-foreground" />
                        {formatDuration(selectedScript.durationSeconds)}
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        镜头数
                      </span>
                      <span className="text-sm text-foreground flex items-center gap-1">
                        <Film size={12} className="text-muted-foreground" />
                        {selectedScript.shotCount ?? '-'} 个
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        创建时间
                      </span>
                      <span className="text-sm text-foreground">
                        {formatDateTime(selectedScript.createdAt)}
                      </span>
                    </div>
                  </div>
                </div>

                <Separator />

                {/* 脚本内容 */}
                <div>
                  <h3 className="text-sm font-semibold text-foreground mb-3">
                    脚本内容
                  </h3>
                  {selectedScript.content ? (
                    <div className="bg-primary/5 rounded-lg p-4 border border-primary/10">
                      <div className="prose prose-invert max-w-none text-sm leading-relaxed">
                        <Markdown>{selectedScript.content}</Markdown>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">暂无脚本内容</p>
                  )}
                </div>
              </div>

              <DrawerFooter className="border-t border-border px-6 py-4 flex-row items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Label className="text-xs text-muted-foreground whitespace-nowrap">
                    状态
                  </Label>
                  <Select
                    value={selectedScript.status}
                    onValueChange={handleStatusChange}
                  >
                    <SelectTrigger size="sm" className="w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SCRIPT_STATUSES.map((st: ScriptStatus) => (
                        <SelectItem key={st} value={st}>
                          {SCRIPT_STATUS_LABELS[st]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2">
                  {isScriptStatus(selectedScript.status) &&
                    selectedScript.status !== 'approved' && (
                      <Button
                        onClick={handleApprove}
                        disabled={statusUpdateMutation.isPending}
                      >
                        <Check size={14} />
                        确认脚本
                      </Button>
                    )}
                  <Button variant="outline" onClick={() => setAiEditOpen(true)}>
                    <Sparkles size={14} />
                    AI 修改
                  </Button>
                  <Button variant="outline" onClick={copyJianyingDraft}>
                    <ClipboardCopy size={14} />
                    复制剪映指令
                  </Button>
                  <Button variant="outline" onClick={exportOralDraft}>
                    导出口播逐字稿
                  </Button>
                  <Button variant="outline" onClick={enterDrawerEditMode}>
                    <Edit3 size={14} />
                    编辑
                  </Button>
                </div>
              </DrawerFooter>
            </>
          )}

          {selectedScript && drawerEditMode && (
            <>
              <DrawerHeader className="border-b border-border px-6 py-5">
                <div className="flex items-center justify-between">
                  <DrawerTitle className="text-lg font-semibold">
                    编辑脚本
                  </DrawerTitle>
                  <DrawerClose asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      aria-label="关闭"
                    >
                      <X size={16} />
                    </Button>
                  </DrawerClose>
                </div>
              </DrawerHeader>

              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
                <div className="space-y-2">
                  <Label>标题</Label>
                  <Input
                    placeholder="输入脚本标题"
                    value={formTitle}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setFormTitle(e.target.value)
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>脚本内容</Label>
                  <textarea
                    placeholder="输入脚本内容..."
                    value={formContent}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      setFormContent(e.target.value)
                    }
                    rows={12}
                    className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/20 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-16 w-full rounded-md border bg-transparent px-3 py-2 text-sm transition-[color,box-shadow] outline-none focus-visible:ring-[3px] enabled:hover:border-primary disabled:cursor-not-allowed disabled:opacity-50 md:text-sm font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>时长（秒）</Label>
                    <Input
                      type="number"
                      placeholder="例如 60"
                      value={formDuration}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        setFormDuration(e.target.value)
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>镜头数</Label>
                    <Input
                      type="number"
                      placeholder="例如 8"
                      value={formShotCount}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        setFormShotCount(e.target.value)
                      }
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>状态</Label>
                  <Select
                    value={formStatus}
                    onValueChange={(v: string) =>
                      setFormStatus(v as ScriptStatus)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="选择状态" />
                    </SelectTrigger>
                    <SelectContent>
                      {SCRIPT_STATUSES.map((st: ScriptStatus) => (
                        <SelectItem key={st} value={st}>
                          {SCRIPT_STATUS_LABELS[st]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <DrawerFooter className="border-t border-border px-6 py-4 flex-row justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDrawerEditMode(false)}
                >
                  取消
                </Button>
                <Button
                  onClick={handleDrawerSubmit}
                  disabled={updateMutation.isPending}
                >
                  {updateMutation.isPending ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      保存中...
                    </>
                  ) : (
                    '保存'
                  )}
                </Button>
              </DrawerFooter>
            </>
          )}
        </DrawerContent>
      </Drawer>

      <Dialog open={aiEditOpen} onOpenChange={setAiEditOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>AI 修改脚本</DialogTitle><DialogDescription>说明要调整的思路、段落或表达方式，AI 会返回完整脚本并保留口播逐字稿。</DialogDescription></DialogHeader>
          <div className="py-4"><Label>修改要求</Label><textarea className="mt-2 min-h-32 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={aiEditInstruction} onChange={(e) => setAiEditInstruction(e.target.value)} placeholder="例如：把开场改得更有冲击力，增加老板关心的利润风险，并同步修改逐字稿。" /></div>
          <DialogFooter><Button variant="outline" onClick={() => setAiEditOpen(false)}>取消</Button><Button disabled={!aiEditInstruction.trim() || aiEditMutation.isPending} onClick={() => aiEditMutation.mutate()}>{aiEditMutation.isPending ? 'AI 修改中…' : '开始 AI 修改'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={generateOpen} onOpenChange={setGenerateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Sparkles size={20} />创作脚本</DialogTitle>
            <DialogDescription>从选题库选择选题，填写创作要求后提交后台创作。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2"><Label>指定选题</Label>
              <Select value={generateTopicId} onValueChange={setGenerateTopicId}>
                <SelectTrigger><SelectValue placeholder="选择已导入选题库的选题" /></SelectTrigger>
                <SelectContent>{topics.map((topic) => <SelectItem key={topic.id} value={topic.id}>{topic.title}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label>呈现类型</Label>
              <Select value={generateType} onValueChange={(value) => setGenerateType(value as ContentFormat)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(CONTENT_FORMAT_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label>思考角度</Label><Input value={generateAngle} onChange={(e) => setGenerateAngle(e.target.value)} placeholder="例如：老板视角、行业趋势、招商加盟" /></div>
            <div className="space-y-2"><Label>口播时长（秒）</Label><Input type="number" min={15} max={600} value={generateDuration} onChange={(e) => setGenerateDuration(e.target.value)} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setGenerateOpen(false)}>取消</Button><Button disabled={!generateTopicId || generateMutation.isPending} onClick={() => generateMutation.mutate()}>{generateMutation.isPending ? '后台创作中…' : '开始创作'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ScriptRecordsPage;
