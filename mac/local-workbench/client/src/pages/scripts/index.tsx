import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  Plus,
  Sparkles,
  Edit3,
  Trash2,
  Zap,
  Loader2,
  Search,
  Clock,
  Film,
  Upload,
  Scissors,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  CardFooter,
} from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@client/src/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Input } from '@client/src/components/ui/input';
import { Textarea } from '@client/src/components/ui/textarea';
import { Label } from '@client/src/components/ui/label';
import { Separator } from '@client/src/components/ui/separator';
import { ScrollArea } from '@client/src/components/ui/scroll-area';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@client/src/components/ui/alert-dialog';
import { Markdown } from '@client/src/components/ui/markdown';
import * as scriptsApi from '@client/src/api/scripts';
import * as topicsApi from '@client/src/api/topics';
import * as accountsApi from '@client/src/api/accounts';
import type {
  Script,
  Topic,
  ContentFormat,
  WorkflowStatus,
  Account,
  ScriptStatus,
} from '@shared/api.interface';
import {
  CONTENT_FORMAT_LABELS,
  WORKFLOW_STATUS_LABELS,
  SCRIPT_STATUSES,
  SCRIPT_STATUS_LABELS,
} from '@shared/api.interface';

// ========== 颜色映射 ==========

const scriptTypeColorMap: Record<ContentFormat, string> = {
  video_on_camera: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  image_carousel: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  material_montage: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  live_snippet: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
  short_drama: 'bg-pink-500/20 text-pink-300 border-pink-500/30',
  knowledge_sharing: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
  big_text_poster: '📢',
};

const statusColorMap: Record<WorkflowStatus, string> = {
  pending: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  in_progress: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  completed: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
  approved: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  published: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  archived: 'bg-slate-600/20 text-slate-400 border-slate-600/30',
};

// 脚本三态专用徽标颜色（与脚本记录页一致）
const scriptStatusColorMap: Record<ScriptStatus, string> = {
  pending: 'bg-slate-500/10 text-slate-300 border-slate-500/40',
  in_progress: 'bg-blue-500/10 text-blue-300 border-blue-500/40',
  failed: 'bg-red-500/10 text-red-300 border-red-500/40',
  approved: 'bg-amber-500/10 text-amber-300 border-amber-500/40',
  published: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/40',
};

const isScriptStatus = (status: string): status is ScriptStatus =>
  (SCRIPT_STATUSES as readonly string[]).includes(status);

const getScriptStatusBadgeClass = (status: string): string => {
  if (isScriptStatus(status)) {
    return scriptStatusColorMap[status];
  }
  return statusColorMap[status as WorkflowStatus] ?? statusColorMap.pending;
};

const getScriptStatusLabel = (status: string): string => {
  if (isScriptStatus(status)) {
    return SCRIPT_STATUS_LABELS[status];
  }
  return WORKFLOW_STATUS_LABELS[status as WorkflowStatus] ?? status;
};

const scriptTypeOptions: ContentFormat[] = [
  'video_on_camera',
  'image_carousel',
  'material_montage',
  'live_snippet',
];

const statusOptions: WorkflowStatus[] = [
  'pending',
  'in_progress',
  'approved',
  'published',
  'archived',
];

// ========== 主组件 ==========

const ScriptsPage: React.FC = () => {
  const queryClient = useQueryClient();

  // 筛选状态
  const [topicFilter, setTopicFilter] = useState<string>('');
  const [accountFilter, setAccountFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [searchKeyword, setSearchKeyword] = useState<string>('');

  // 选中脚本
  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(null);

  // 弹窗状态
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingScript, setEditingScript] = useState<Script | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingScriptId, setDeletingScriptId] = useState<string | null>(null);

  // 表单状态
  const [formTopicId, setFormTopicId] = useState('');
  const [formAccountId, setFormAccountId] = useState('');
  const [formScriptType, setFormScriptType] = useState<ContentFormat>('video_on_camera');
  const [formTitle, setFormTitle] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formDuration, setFormDuration] = useState<string>('');
  const [formShotCount, setFormShotCount] = useState<string>('');
  const [formStatus, setFormStatus] = useState<WorkflowStatus>('pending');

  // 生成弹窗状态
  const [genTopicId, setGenTopicId] = useState('');
  const [genScriptType, setGenScriptType] = useState<ContentFormat>('video_on_camera');
  const [genAngle, setGenAngle] = useState('');
  const [genDuration, setGenDuration] = useState('60');

  // 查询
  const { data: scriptsData, isLoading: scriptsLoading } = useQuery({
    queryKey: [
      'scripts',
      {
        topicId: topicFilter,
        accountId: accountFilter,
        keyword: searchKeyword,
      },
    ],
    queryFn: () =>
      scriptsApi.getList({
        topicId: topicFilter || undefined,
        accountId: accountFilter || undefined,
        status: undefined,
        keyword: searchKeyword || undefined,
        pageSize: 100,
      }),
  });

  const { data: topicsData } = useQuery({
    queryKey: ['topics-select'],
    queryFn: () => topicsApi.getList({ pageSize: 100, status: 'approved' }),
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.getList({ pageSize: 100 }),
  });

  const allScripts: Script[] = scriptsData?.items ?? [];
  const topics: Topic[] = topicsData?.items ?? [];
  const accounts: Account[] = accountsData?.items ?? [];

  // 客户端过滤：脚本类型（API 不支持该筛选参数）
  const scripts: Script[] = useMemo(() => {
    if (!typeFilter) return allScripts;
    return allScripts.filter((s: Script) => s.scriptType === typeFilter);
  }, [allScripts, typeFilter]);

  const selectedScript: Script | undefined = useMemo(
    () => scripts.find((s: Script) => s.id === selectedScriptId),
    [scripts, selectedScriptId],
  );

  // 选中第一个脚本
  React.useEffect(() => {
    if (!selectedScriptId && scripts.length > 0) {
      setSelectedScriptId(scripts[0].id);
    }
  }, [scripts, selectedScriptId]);

  // Mutations
  const generateMutation = useMutation({
    mutationFn: (data: { topicId: string; scriptType?: ContentFormat; angle?: string; durationSeconds?: number }) =>
      scriptsApi.generate(data),
    onSuccess: (res) => {
      toast.success('脚本生成成功');
      setGenerateDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ['scripts'] });
      // 选中新生成的脚本
      setSelectedScriptId(res.script.id);
    },
    onError: () => {
      toast.error('脚本生成失败');
    },
    retry: false,
  });

  const createMutation = useMutation({
    mutationFn: (data: scriptsApi.ScriptCreateRequest) =>
      scriptsApi.create(data),
    onSuccess: (res) => {
      toast.success('脚本创建成功');
      setEditDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['scripts'] });
      setSelectedScriptId(res.id);
    },
    onError: () => {
      toast.error('脚本创建失败');
    },
    retry: false,
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; data: scriptsApi.ScriptUpdateRequest }) =>
      scriptsApi.update(data.id, data.data),
    onSuccess: () => {
      toast.success('脚本更新成功');
      setEditDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['scripts'] });
    },
    onError: () => {
      toast.error('脚本更新失败');
    },
    retry: false,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => scriptsApi.remove(id),
    onSuccess: () => {
      toast.success('脚本删除成功');
      setDeleteDialogOpen(false);
      if (deletingScriptId === selectedScriptId) {
        setSelectedScriptId(null);
      }
      setDeletingScriptId(null);
      queryClient.invalidateQueries({ queryKey: ['scripts'] });
    },
    onError: () => {
      toast.error('脚本删除失败');
    },
    retry: false,
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) =>
      scriptsApi.update(id, { status: 'approved' }),
    onSuccess: () => {
      toast.success('脚本已确认');
      queryClient.invalidateQueries({ queryKey: ['scripts'] });
    },
    onError: () => {
      toast.error('脚本确认失败');
    },
    retry: false,
  });

  const resetForm = () => {
    setFormTopicId('');
    setFormAccountId('');
    setFormScriptType('video_on_camera');
    setFormTitle('');
    setFormContent('');
    setFormDuration('');
    setFormShotCount('');
    setFormStatus('pending');
    setEditingScript(null);
  };

  const openCreateDialog = () => {
    resetForm();
    // 如果有选中的选题，默认带上
    if (topicFilter) {
      setFormTopicId(topicFilter);
    }
    setEditDialogOpen(true);
  };

  const openEditDialog = (script: Script) => {
    setEditingScript(script);
    setFormTopicId(script.topicId);
    setFormAccountId(script.accountId);
    setFormScriptType(script.scriptType);
    setFormTitle(script.title);
    setFormContent(script.content);
    setFormDuration(script.durationSeconds ? String(script.durationSeconds) : '');
    setFormShotCount(script.shotCount ? String(script.shotCount) : '');
    setFormStatus(script.status as WorkflowStatus);
    setEditDialogOpen(true);
  };

  const handleSubmit = () => {
    if (!formTopicId) {
      toast.error('请选择关联选题');
      return;
    }
    if (!formTitle.trim()) {
      toast.error('请输入标题');
      return;
    }

    const payload: scriptsApi.ScriptCreateRequest = {
      topicId: formTopicId,
      scriptType: formScriptType,
      title: formTitle.trim(),
      content: formContent,
      durationSeconds: formDuration ? Number(formDuration) : undefined,
      shotCount: formShotCount ? Number(formShotCount) : undefined,
      status: formStatus,
    };

    if (editingScript) {
      updateMutation.mutate({ id: editingScript.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const handleGenerate = () => {
    if (!genTopicId) {
      toast.error('请选择选题');
      return;
    }
    generateMutation.mutate({ topicId: genTopicId, scriptType: genScriptType, angle: genAngle.trim() || undefined, durationSeconds: Number(genDuration) || undefined });
  };

  const openDeleteDialog = (id: string) => {
    setDeletingScriptId(id);
    setDeleteDialogOpen(true);
  };

  const handleDelete = () => {
    if (deletingScriptId) {
      deleteMutation.mutate(deletingScriptId);
    }
  };

  const formatDuration = (seconds?: number): string => {
    if (!seconds) return '';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`;
  };

  return (
    <div className="p-6 h-[calc(100vh-0px)] flex flex-col">
      {/* 页面标题 */}
      <div className="mb-6 flex-shrink-0">
        <h1 className="text-[28px] font-bold text-foreground">脚本管理</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          AI 按选题自动生成多类型脚本
        </p>
      </div>

      {/* 左右布局 */}
      <div className="flex-1 flex gap-4 min-h-0">
        {/* 左侧列表 */}
        <Card className="w-80 flex-shrink-0 flex flex-col">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">脚本列表</CardTitle>
          </CardHeader>
          <CardContent className="pb-3 space-y-3">
            {/* 筛选器 */}
            <div className="space-y-2">
              <Select value={topicFilter} onValueChange={setTopicFilter}>
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue placeholder="全部选题" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部选题</SelectItem>
                  {topics.map((topic: Topic) => (
                    <SelectItem key={topic.id} value={topic.id}>
                      {topic.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={accountFilter} onValueChange={setAccountFilter}>
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue placeholder="全部账号" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部账号</SelectItem>
                  {accounts.map((acc: Account) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.accountName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue placeholder="全部类型" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部类型</SelectItem>
                  {scriptTypeOptions.map((st: ContentFormat) => (
                    <SelectItem key={st} value={st}>
                      {CONTENT_FORMAT_LABELS[st]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <Input
                  placeholder="搜索脚本..."
                  value={searchKeyword}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSearchKeyword(e.target.value)
                  }
                  className="pl-9 h-9"
                />
              </div>
            </div>

            <Button
              variant="default"
              className="w-full"
              onClick={() => setGenerateDialogOpen(true)}
            >
              <Sparkles size={16} />
              AI 生成脚本
            </Button>

            <Button
              variant="secondary"
              className="w-full"
              onClick={openCreateDialog}
            >
              <Plus size={16} />
              新增脚本
            </Button>
          </CardContent>

          <Separator />

          {/* 脚本列表 */}
          <ScrollArea className="flex-1">
            <div className="p-3 space-y-2">
              {scriptsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 size={20} className="animate-spin text-primary" />
                </div>
              ) : scripts.length === 0 ? (
                <div className="text-center py-8">
                  <FileText
                    size={32}
                    className="text-muted-foreground mx-auto mb-2 opacity-30"
                  />
                  <p className="text-sm text-muted-foreground">
                    暂无脚本
                  </p>
                </div>
              ) : (
                scripts.map((script: Script) => (
                  <div
                    key={script.id}
                    onClick={() => setSelectedScriptId(script.id)}
                    className={`p-3 rounded-lg cursor-pointer transition-all border ${
                      selectedScriptId === script.id
                        ? 'bg-primary/10 border-primary/40'
                        : 'bg-transparent border-transparent hover:bg-accent/5 hover:border-border'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <h4 className="text-sm font-medium text-foreground line-clamp-2 flex-1">
                        {script.title}
                      </h4>
                      {script.aiGenerated && (
                        <Zap
                          size={14}
                          className="text-purple-400 flex-shrink-0 mt-0.5"
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${scriptTypeColorMap[script.scriptType]}`}
                      >
                        {CONTENT_FORMAT_LABELS[script.scriptType]}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${statusColorMap[script.status]}`}
                      >
                        {WORKFLOW_STATUS_LABELS[script.status]}
                      </Badge>
                      {script.durationSeconds && (
                        <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                          <Clock size={10} />
                          {formatDuration(script.durationSeconds)}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </ScrollArea>
        </Card>

        {/* 右侧详情 */}
        <Card className="flex-1 flex flex-col min-w-0">
          {selectedScript ? (
            <>
              {/* 顶部标题栏 */}
              <CardHeader className="pb-4 flex flex-row items-center justify-between space-y-0">
                <div className="flex items-center gap-3 min-w-0">
                  <h2 className="text-lg font-semibold text-foreground truncate">
                    {selectedScript.title}
                  </h2>
                  <Badge
                    variant="outline"
                    className={getScriptStatusBadgeClass(selectedScript.status)}
                  >
                    {getScriptStatusLabel(selectedScript.status)}
                  </Badge>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {selectedScript.status !== 'approved' && (
                    <Button
                      size="sm"
                      onClick={() => approveMutation.mutate(selectedScript.id)}
                      disabled={approveMutation.isPending}
                    >
                      {approveMutation.isPending ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          确认中...
                        </>
                      ) : (
                        <>
                          <Check size={14} />
                          确认脚本
                        </>
                      )}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openEditDialog(selectedScript)}
                  >
                    <Edit3 size={14} />
                    编辑
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => openDeleteDialog(selectedScript.id)}
                  >
                    <Trash2 size={14} />
                    删除
                  </Button>
                </div>
              </CardHeader>

              <Separator />

              {/* 基本信息 */}
              <CardContent className="pt-4 pb-4">
                <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">脚本类型：</span>
                    <Badge
                      variant="outline"
                      className={
                        scriptTypeColorMap[selectedScript.scriptType]
                      }
                    >
                      {CONTENT_FORMAT_LABELS[selectedScript.scriptType]}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">关联选题：</span>
                    <span className="text-foreground">
                      {selectedScript.topicTitle}
                    </span>
                  </div>
                  {selectedScript.durationSeconds !== undefined && (
                    <div className="flex items-center gap-2">
                      <Clock size={14} className="text-muted-foreground" />
                      <span className="text-foreground">
                        {formatDuration(selectedScript.durationSeconds)}
                      </span>
                    </div>
                  )}
                  {selectedScript.shotCount !== undefined && (
                    <div className="flex items-center gap-2">
                      <Film size={14} className="text-muted-foreground" />
                      <span className="text-foreground">
                        {selectedScript.shotCount} 个镜头
                      </span>
                    </div>
                  )}
                  {selectedScript.aiGenerated && (
                    <div className="flex items-center gap-1.5 text-purple-300 bg-purple-500/20 px-2 py-0.5 rounded text-xs border border-purple-500/30">
                      <Zap size={12} />
                      AI 生成
                    </div>
                  )}
                </div>
              </CardContent>

              <Separator />

              {/* 脚本内容 */}
              <div className="flex-1 min-h-0 p-6">
                <div className="h-full overflow-y-auto pr-2">
                  {selectedScript.content ? (
                    <div className="prose prose-invert max-w-none text-sm leading-relaxed">
                      <Markdown>{selectedScript.content}</Markdown>
                    </div>
                  ) : (
                    <div className="text-center py-12">
                      <FileText
                        size={40}
                        className="text-muted-foreground mx-auto mb-3 opacity-30"
                      />
                      <p className="text-muted-foreground">暂无脚本内容</p>
                    </div>
                  )}
                </div>
              </div>

              <Separator />

              {/* 底部操作 */}
              <CardFooter className="pt-4 pb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-xs">
                    {selectedScript.accountName}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm">
                    <Upload size={14} />
                    发布到素材
                  </Button>
                  <Button variant="default" size="sm">
                    <Scissors size={14} />
                    创建剪辑任务
                  </Button>
                </div>
              </CardFooter>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center">
                <FileText
                  size={48}
                  className="text-muted-foreground mx-auto mb-4 opacity-30"
                />
                <p className="text-muted-foreground">
                  选择左侧脚本查看详情
                </p>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* AI 生成弹窗 */}
      <Dialog open={generateDialogOpen} onOpenChange={setGenerateDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles size={20} className="text-accent" />
              AI 生成脚本
            </DialogTitle>
            <DialogDescription>
              基于选题内容智能生成对应类型脚本
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>选择选题 *</Label>
              <Select value={genTopicId} onValueChange={setGenTopicId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择一个选题" />
                </SelectTrigger>
                <SelectContent>
                  {topics.map((topic: Topic) => (
                    <SelectItem key={topic.id} value={topic.id}>
                      {topic.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>脚本类型</Label>
              <Select
                value={genScriptType}
                onValueChange={(v: string) =>
                  setGenScriptType(v as ContentFormat)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择脚本类型" />
                </SelectTrigger>
                <SelectContent>
                  {scriptTypeOptions.map((st: ContentFormat) => (
                    <SelectItem key={st} value={st}>
                      {CONTENT_FORMAT_LABELS[st]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setGenerateDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              onClick={handleGenerate}
              disabled={generateMutation.isPending || !genTopicId}
            >
              {generateMutation.isPending ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  生成中...
                </>
              ) : (
                <>
                  <Sparkles size={16} />
                  开始生成
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新增/编辑弹窗 */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingScript ? '编辑脚本' : '新增脚本'}
            </DialogTitle>
            <DialogDescription>
              填写脚本基本信息
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
            <div className="space-y-2">
              <Label>关联选题 *</Label>
              <Select value={formTopicId} onValueChange={setFormTopicId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择选题" />
                </SelectTrigger>
                <SelectContent>
                  {topics.map((topic: Topic) => (
                    <SelectItem key={topic.id} value={topic.id}>
                      {topic.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>所属账号</Label>
              <Select
                value={formAccountId}
                onValueChange={setFormAccountId}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择账号" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((acc: Account) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.accountName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>脚本类型</Label>
              <Select
                value={formScriptType}
                onValueChange={(v: string) =>
                  setFormScriptType(v as ContentFormat)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择脚本类型" />
                </SelectTrigger>
                <SelectContent>
                  {scriptTypeOptions.map((st: ContentFormat) => (
                    <SelectItem key={st} value={st}>
                      {CONTENT_FORMAT_LABELS[st]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>标题 *</Label>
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
              <Textarea
                placeholder="输入脚本内容..."
                value={formContent}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                  setFormContent(e.target.value)
                }
                rows={6}
                className="font-mono text-sm"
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
                  setFormStatus(v as WorkflowStatus)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择状态" />
                </SelectTrigger>
                <SelectContent>
                  {statusOptions.map((st: WorkflowStatus) => (
                    <SelectItem key={st} value={st}>
                      {WORKFLOW_STATUS_LABELS[st]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setEditDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={createMutation.isPending || updateMutation.isPending}
            >
              {createMutation.isPending || updateMutation.isPending ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  保存中...
                </>
              ) : (
                '保存'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>
              删除后不可恢复，确定要删除这个脚本吗？
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
              onClick={handleDelete}
            >
              {deleteMutation.isPending ? '删除中...' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default ScriptsPage;
