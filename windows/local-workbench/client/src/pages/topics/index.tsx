import React, { useState, useMemo } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Lightbulb,
  Plus,
  Sparkles,
  Calendar,
  Edit3,
  Trash2,
  FileText,
  Zap,
  Loader2,
  Search,
  ExternalLink,
  X,
  CheckSquare,
} from 'lucide-react';
import { toast } from 'sonner';
import { logger } from '@lark-apaas/client-toolkit/logger';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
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
import { Checkbox } from '@client/src/components/ui/checkbox';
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
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerFooter,
  DrawerClose,
} from '@client/src/components/ui/drawer';
import * as topicsApi from '@client/src/api/topics';
import { extractErrorMessage } from '@client/src/utils/error-message';
import * as accountsApi from '@client/src/api/accounts';
import * as clientsApi from '@client/src/api/clients';
import * as scriptsApi from '@client/src/api/scripts';
import type {
  Topic,
  ContentFormat,
  WorkflowStatus,
  Account,
  Client,
  TopicGenerateRequest,
  TopicGenerateResponse,
} from '@shared/api.interface';
import {
  CONTENT_FORMAT_LABELS,
  WORKFLOW_STATUS_LABELS,
  TOPIC_DISLIKE_REASONS,
} from '@shared/api.interface';

// ========== 颜色映射 ==========

const formatColorMap: Record<ContentFormat, string> = {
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

const formatOptions: ContentFormat[] = [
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

const TopicsPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const isLibraryPage = location.pathname === '/topics/library';
  const queryClient = useQueryClient();

  // 筛选状态（与 URL 查询参数双向同步，刷新/从详情返回都保留筛选）
  const [searchParams, setSearchParams] = useSearchParams();

  const accountId = searchParams.get('account') ?? '';
  const contentFormat = searchParams.get('format') ?? '';
  const status = searchParams.get('status') ?? '';
  const keyword = searchParams.get('keyword') ?? '';

  // 弹窗状态
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [scriptGenerateDialogOpen, setScriptGenerateDialogOpen] = useState(false);
  const [scriptGenerateType, setScriptGenerateType] = useState<ContentFormat>('video_on_camera');
  const [scriptGenerateAngle, setScriptGenerateAngle] = useState('');
  const [scriptGenerateDuration, setScriptGenerateDuration] = useState('60');
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<Topic | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingTopicId, setDeletingTopicId] = useState<string | null>(null);

  // 抽屉状态
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState<Topic | null>(null);
  const [drawerEditMode, setDrawerEditMode] = useState(false);

  // 表单状态
  const [formAccountId, setFormAccountId] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formFormat, setFormFormat] = useState<ContentFormat>('video_on_camera');
  const [formCoreHook, setFormCoreHook] = useState('');
  const [formPublishTime, setFormPublishTime] = useState('');
  const [formStatus, setFormStatus] = useState<WorkflowStatus>('pending');

  // 生成弹窗状态
  const [genClientId, setGenClientId] = useState('');
  const [genAccountId, setGenAccountId] = useState('');
  const [genCount, setGenCount] = useState(50);
  const [genTopicDirection, setGenTopicDirection] = useState('');
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [dislikeDialogOpen, setDislikeDialogOpen] = useState(false);
  const [dislikeReasons, setDislikeReasons] = useState<string[]>([]);
  const [dislikeNote, setDislikeNote] = useState('');

  // 查询
  const { data: topicsData, isLoading: topicsLoading } = useQuery({
    queryKey: ['topics', { accountId, status: isLibraryPage ? status || 'approved' : status || 'pending', keyword }],
    queryFn: () =>
      topicsApi.getList({
        accountId: accountId || undefined,
        status: (isLibraryPage ? status || 'approved' : status || 'pending') || undefined,
        keyword: keyword || undefined,
        pageSize: 100,
      }),
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.getList({ pageSize: 100 }),
  });
  const { data: clientsData } = useQuery({
    queryKey: ['clients'],
    queryFn: () => clientsApi.getList({ pageSize: 100 }),
  });

  const accounts: Account[] = accountsData?.items ?? [];
  const clients: Client[] = clientsData?.items ?? [];
  const generationAccounts = genClientId ? accounts.filter((account) => account.clientId === genClientId) : accounts;
  const selectedGenAccount = useMemo(
    () => accounts.find((acc) => acc.id === genAccountId),
    [accounts, genAccountId],
  );
  const allTopics: Topic[] = topicsData?.items ?? [];

  // 筛选写回 URL：replace 保证翻页/切筛选不污染浏览器历史
  const updateFilterParams = (updates: Record<string, string>) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        Object.entries(updates).forEach(([key, value]) => {
          if (value) {
            next.set(key, value);
          } else {
            next.delete(key);
          }
        });
        return next;
      },
      { replace: true },
    );
  };

  const handleAccountChange = (value: string) => {
    updateFilterParams({ account: value });
  };

  // 客户端过滤：内容形式（API 不支持该筛选参数）
  const topics: Topic[] = useMemo(() => {
    if (!contentFormat) return allTopics;
    return allTopics.filter((t: Topic) => t.contentFormat === contentFormat);
  }, [allTopics, contentFormat]);

  // Mutations
  const generateMutation = useMutation({
    mutationFn: (data: TopicGenerateRequest) =>
      topicsApi.generate(data),
    onSuccess: (data: TopicGenerateResponse) => {
      const actual = typeof data.count === 'number' ? data.count : (data.topics?.length ?? 0);
      const requested = typeof data.requestedCount === 'number' ? data.requestedCount : genCount;
      if (actual < requested) {
        toast.warning(
          `已生成 ${actual} 条有效选题（目标 ${requested} 条，重复过滤 ${data.duplicatesFiltered ?? 0} 条${data.qualityFiltered ? `，质量过滤 ${data.qualityFiltered} 条` : ''}）。已保留全部有效内容，未凑数；可调整补充要求后再次生成。`,
          { duration: 8000 },
        );
      } else if (Array.isArray(data.warnings) && data.warnings.length > 0) {
        toast.warning(`已生成 ${actual} 条选题，但${data.warnings[0]}`, { duration: 8000 });
      } else {
        toast.success(`选题生成成功，共 ${actual} 条`);
      }
      setGenerateDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '选题生成失败'));
    },
    retry: false,
  });

  const batchScriptMutation = useMutation({
    mutationFn: () => scriptsApi.generateBatch({
      topicIds: selectedTopicIds,
      scriptType: scriptGenerateType,
      angle: scriptGenerateAngle.trim() || undefined,
      durationSeconds: Number(scriptGenerateDuration) || undefined,
    }),
    onSuccess: (result) => {
      toast.success(`已提交 ${result.created} 条脚本到后台创作`);
      setScriptGenerateDialogOpen(false);
      setSelectedTopicIds([]);
      queryClient.invalidateQueries({ queryKey: ['topics'] });
      navigate('/scripts/records');
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '批量脚本创作提交失败')),
    retry: false,
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) => topicsApi.bulkRemove(ids),
    onSuccess: (data) => {
      toast.success(`已删除 ${data.deleted} 条候选选题（仅移出当前候选，不产生负面偏好）`);
      setSelectedTopicIds([]);
      queryClient.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '批量处理失败')),
    retry: false,
  });

  const bulkKeepMutation = useMutation({
    mutationFn: (ids: string[]) => topicsApi.bulkStatus(ids, 'approved'),
    onSuccess: (data) => {
      toast.success(`已保留 ${data.updated} 条选题`);
      setSelectedTopicIds([]);
      queryClient.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '批量保留失败')),
    retry: false,
  });

  const bulkDislikeMutation = useMutation({
    mutationFn: (payload: { ids: string[]; reasons: string[]; customNote: string }) =>
      topicsApi.bulkDislike(payload.ids, payload.reasons, payload.customNote),
    onSuccess: (data) => {
      toast.success(`已将 ${data.disliked} 条选题标记为不喜欢并移出候选`);
      setSelectedTopicIds([]);
      setDislikeDialogOpen(false);
      setDislikeReasons([]);
      setDislikeNote('');
      queryClient.invalidateQueries({ queryKey: ['topics'] });
      queryClient.invalidateQueries({ queryKey: ['topic-dislikes'] });
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '批量不喜欢失败')),
    retry: false,
  });

  const createMutation = useMutation({
    mutationFn: (data: topicsApi.TopicCreateRequest) => topicsApi.create(data),
    onSuccess: () => {
      toast.success('选题创建成功');
      setEditDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: () => {
      toast.error('选题创建失败');
    },
    retry: false,
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; data: topicsApi.TopicUpdateRequest }) =>
      topicsApi.update(data.id, data.data),
    onSuccess: () => {
      toast.success('选题更新成功');
      setEditDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: () => {
      toast.error('选题更新失败');
    },
    retry: false,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => topicsApi.remove(id),
    onSuccess: () => {
      toast.success('选题删除成功');
      setDeleteDialogOpen(false);
      setDeletingTopicId(null);
      queryClient.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: (error: unknown) => {
      const msg = extractErrorMessage(error, '选题删除失败');
      toast.error(msg);
    },
    retry: false,
  });

  const resetForm = () => {
    setFormAccountId('');
    setFormTitle('');
    setFormFormat('video_on_camera');
    setFormCoreHook('');
    setFormPublishTime('');
    setFormStatus('pending');
    setEditingTopic(null);
  };

  const openCreateDialog = () => {
    resetForm();
    setEditDialogOpen(true);
  };

  const openEditDialog = (topic: Topic) => {
    setEditingTopic(topic);
    setFormAccountId(topic.accountId);
    setFormTitle(topic.title);
    setFormFormat(topic.contentFormat);
    setFormCoreHook(topic.coreHook);
    setFormPublishTime(topic.suggestedPublishTime
      ? topic.suggestedPublishTime.slice(0, 16)
      : '');
    setFormStatus(topic.status);
    setEditDialogOpen(true);
  };

  const openDrawer = (topic: Topic) => {
    setSelectedTopic(topic);
    setDrawerEditMode(false);
    setDrawerOpen(true);
  };

  const enterDrawerEditMode = () => {
    if (!selectedTopic) return;
    setFormAccountId(selectedTopic.accountId);
    setFormTitle(selectedTopic.title);
    setFormFormat(selectedTopic.contentFormat);
    setFormCoreHook(selectedTopic.coreHook);
    setFormPublishTime(
      selectedTopic.suggestedPublishTime
        ? selectedTopic.suggestedPublishTime.slice(0, 16)
        : '',
    );
    setFormStatus(selectedTopic.status);
    setDrawerEditMode(true);
  };

  const handleDrawerSubmit = () => {
    if (!selectedTopic) return;
    if (!formAccountId) {
      toast.error('请选择所属账号');
      return;
    }
    if (!formTitle.trim()) {
      toast.error('请输入标题');
      return;
    }

    const payload: topicsApi.TopicCreateRequest = {
      accountId: formAccountId,
      title: formTitle.trim(),
      contentFormat: formFormat,
      coreHook: formCoreHook,
      suggestedPublishTime: formPublishTime
        ? new Date(formPublishTime).toISOString()
        : '',
      status: formStatus,
    };

    updateMutation.mutate(
      { id: selectedTopic.id, data: payload },
      {
        onSuccess: () => {
          setDrawerEditMode(false);
          queryClient
            .fetchQuery({
              queryKey: ['topic', selectedTopic.id],
              queryFn: () => topicsApi.getById(selectedTopic.id),
            })
            .then((updated: Topic) => {
              setSelectedTopic(updated);
            })
            .catch((err: unknown) => {
              logger.error('刷新选题详情失败', err);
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

  const handleSubmit = () => {
    if (!formAccountId) {
      toast.error('请选择所属账号');
      return;
    }
    if (!formTitle.trim()) {
      toast.error('请输入标题');
      return;
    }

    const payload: topicsApi.TopicCreateRequest = {
      accountId: formAccountId,
      title: formTitle.trim(),
      contentFormat: formFormat,
      coreHook: formCoreHook,
      suggestedPublishTime: formPublishTime
        ? new Date(formPublishTime).toISOString()
        : '',
      status: formStatus,
    };

    if (editingTopic) {
      updateMutation.mutate({ id: editingTopic.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const handleGenerate = () => {
    if (!genAccountId) {
      toast.error('请选择账号');
      return;
    }
    if (genCount < 1 || genCount > 200) {
      toast.error('生成数量应为 1-200 条');
      return;
    }
    generateMutation.mutate({
      accountId: genAccountId,
      count: genCount,
      topicDirection: genTopicDirection.trim() || undefined,
    });
  };

  const toggleTopicSelection = (id: string, checked: boolean) => {
    setSelectedTopicIds((ids) => checked ? [...new Set([...ids, id])] : ids.filter((item) => item !== id));
  };

  const selectAllVisible = (checked: boolean) => {
    setSelectedTopicIds(checked ? topics.map((topic) => topic.id) : []);
  };

  const bulkKeep = () => {
    if (selectedTopicIds.length === 0) {
      toast.error('请先勾选要保留的候选选题');
      return;
    }
    bulkKeepMutation.mutate(selectedTopicIds);
  };

  const bulkDelete = () => {
    if (selectedTopicIds.length === 0) {
      toast.error('请先勾选要删除的候选选题');
      return;
    }
    bulkDeleteMutation.mutate(selectedTopicIds);
  };

  const openDislikeDialog = () => {
    if (selectedTopicIds.length === 0) {
      toast.error('请先勾选不喜欢的候选选题');
      return;
    }
    setDislikeReasons([]);
    setDislikeNote('');
    setDislikeDialogOpen(true);
  };

  const confirmDislike = () => {
    if (selectedTopicIds.length === 0) return;
    bulkDislikeMutation.mutate({
      ids: selectedTopicIds,
      reasons: dislikeReasons,
      customNote: dislikeNote.trim(),
    });
  };

  const openDeleteDialog = (id: string) => {
    setDeletingTopicId(id);
    setDeleteDialogOpen(true);
  };

  const handleDelete = () => {
    if (deletingTopicId) {
      deleteMutation.mutate(deletingTopicId);
    }
  };

  const handleGenerationClientChange = (id: string) => {
    setGenClientId(id);
    setGenAccountId('');
  };

  const handleGenerationAccountChange = (id: string) => {
    setGenAccountId(id);
  };

  return (
    <div className="p-6 space-y-6">
      {/* 页面标题 */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[28px] font-bold text-foreground">{isLibraryPage ? '选题库' : '选题创作'}</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            先批量生成候选，再人工筛选沉淀到选题库
          </p>
        </div>
      </div>

      {/* 顶部工具栏 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            {/* 账号筛选 */}
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground whitespace-nowrap">
                账号
              </Label>
              <Select value={accountId} onValueChange={handleAccountChange}>
                <SelectTrigger size="sm" className="w-36">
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
            </div>

            {/* 内容形式筛选 */}
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground whitespace-nowrap">
                内容形式
              </Label>
              <Select value={contentFormat} onValueChange={(value: string) => updateFilterParams({ format: value })}>
                <SelectTrigger size="sm" className="w-32">
                  <SelectValue placeholder="全部形式" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部形式</SelectItem>
                  {formatOptions.map((fmt: ContentFormat) => (
                    <SelectItem key={fmt} value={fmt}>
                      {CONTENT_FORMAT_LABELS[fmt]}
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
              <Select value={status} onValueChange={(value: string) => updateFilterParams({ status: value })}>
                <SelectTrigger size="sm" className="w-28">
                  <SelectValue placeholder="全部状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部状态</SelectItem>
                  {statusOptions.map((st: WorkflowStatus) => (
                    <SelectItem key={st} value={st}>
                      {WORKFLOW_STATUS_LABELS[st]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* 搜索 */}
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                placeholder="搜索选题标题..."
                value={keyword}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  updateFilterParams({ keyword: e.target.value })
                }
                className="pl-9 h-9"
              />
            </div>
          </div>

          {/* 右侧按钮 */}
          <div className="flex items-center gap-2">
            <Dialog open={isLibraryPage ? false : generateDialogOpen} onOpenChange={setGenerateDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="default" onClick={() => isLibraryPage && setScriptGenerateDialogOpen(true)}>
                  <Sparkles size={16} />
                   {isLibraryPage ? '批量 AI 生成脚本' : '批量 AI 生成选题'}
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <Sparkles size={20} className="text-accent" />
                    {isLibraryPage ? '批量 AI 生成脚本' : '批量 AI 生成选题'}
                  </DialogTitle>
                  <DialogDescription>
                    自动读取账号档案（定位、人群、内容创作策略）、客户资料、双层合规红线与历史偏好记忆
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label>选择客户项目</Label>
                      <Select value={genClientId || '__all__'} onValueChange={(v) => handleGenerationClientChange(v === '__all__' ? '' : v)}>
                        <SelectTrigger><SelectValue placeholder="全部客户" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__all__">全部客户</SelectItem>
                          {clients.map((client) => <SelectItem key={client.id} value={client.id}>{client.clientName}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>选择账号 *</Label>
                      <Select value={genAccountId} onValueChange={handleGenerationAccountChange}>
                        <SelectTrigger><SelectValue placeholder="请选择账号" /></SelectTrigger>
                        <SelectContent>
                          {generationAccounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.accountName}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {selectedGenAccount && (
                    <details className="rounded-lg border border-slate-300 bg-slate-50/80 p-3 text-xs" open>
                      <summary className="cursor-pointer font-medium text-slate-800 flex items-center justify-between">
                        <span>当前创作依据（定位 / 人群 / 主力栏目 / 转化）</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={() => {
                            setGenerateDialogOpen(false);
                            navigate(`/accounts/${selectedGenAccount.id}?tab=strategy`);
                          }}
                        >
                          去设置策略
                        </Button>
                      </summary>
                      <div className="mt-2 space-y-1 text-slate-700">
                        <div>账号定位：{selectedGenAccount.accountPositioning || '未填写'}</div>
                        <div>目标人群：{selectedGenAccount.targetAudience || '未填写'}</div>
                        <div>主力栏目：{selectedGenAccount.operationStrategy?.pillarMix || '未填写'}</div>
                        <div>商业转化引导：{selectedGenAccount.conversionGuide || '未填写'}</div>
                        <div className="text-muted-foreground">创作仅依据账号档案与客户资料；发布频率与发布时间不进入创作提示词。</div>
                      </div>
                    </details>
                  )}

                  <div className="space-y-2">
                    <Label>本次创作补充要求（选填）</Label>
                    <Textarea
                      value={genTopicDirection}
                      onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setGenTopicDirection(e.target.value)}
                      placeholder="默认留空：将按账号档案与资料创作；如有临时要求可在此填写，仅影响本批次"
                      rows={2}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>生成数量</Label>
                    <Input
                      type="number"
                      min={1} max={200}
                      value={genCount}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGenCount(Number(e.target.value))}
                    />
                    <p className="text-xs text-muted-foreground">默认 50 条（候选选题数量，不代表发布排期次数）</p>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setGenerateDialogOpen(false)}>取消</Button>
                  <Button onClick={handleGenerate} disabled={generateMutation.isPending || !genAccountId}>
                    {generateMutation.isPending ? (<><Loader2 size={16} className="animate-spin" />生成中...</>) : (<><Sparkles size={16} />开始生成</>)}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog open={dislikeDialogOpen} onOpenChange={setDislikeDialogOpen}>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle>批量不喜欢（{selectedTopicIds.length} 条）</DialogTitle>
                  <DialogDescription>
                    不喜欢会移出候选并保存负面样本与标题文字去重记录；原因可不选直接确认，系统不会推断未填写的主题禁令。
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-3 py-2">
                  <div className="space-y-2">
                    <Label>不喜欢原因（可多选，可不选）</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {TOPIC_DISLIKE_REASONS.map((reason) => {
                        const checked = dislikeReasons.includes(reason);
                        return (
                          <label key={reason} className="flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setDislikeReasons((prev) => e.target.checked ? [...new Set([...prev, reason])] : prev.filter((r) => r !== reason));
                              }}
                            />
                            {reason}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>其他补充说明（选填）</Label>
                    <Textarea value={dislikeNote} onChange={(e) => setDislikeNote(e.target.value)} placeholder="可补充具体问题，仅用于改善角度与表达" rows={2} />
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setDislikeDialogOpen(false)}>取消</Button>
                  <Button onClick={confirmDislike} disabled={bulkDislikeMutation.isPending}>
                    {bulkDislikeMutation.isPending ? '处理中...' : '确认不喜欢'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog open={scriptGenerateDialogOpen} onOpenChange={setScriptGenerateDialogOpen}>
               <DialogContent className="max-w-md"><DialogHeader><DialogTitle>批量 AI 生成脚本</DialogTitle><DialogDescription>已选择 {selectedTopicIds.length} 个选题，将使用同一套脚本要求提交后台创作。</DialogDescription></DialogHeader><div className="space-y-4 py-4"><div className="space-y-2"><Label>呈现类型</Label><Select value={scriptGenerateType} onValueChange={(value) => setScriptGenerateType(value as ContentFormat)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(CONTENT_FORMAT_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label>思考角度</Label><Input value={scriptGenerateAngle} onChange={(event) => setScriptGenerateAngle(event.target.value)} placeholder="选填：例如特定的切入角度或表达要求" /></div><div className="space-y-2"><Label>口播时长（秒）</Label><Input type="number" min={15} max={600} value={scriptGenerateDuration} onChange={(event) => setScriptGenerateDuration(event.target.value)} /></div></div><DialogFooter><Button variant="outline" onClick={() => setScriptGenerateDialogOpen(false)}>取消</Button><Button disabled={selectedTopicIds.length === 0 || batchScriptMutation.isPending} onClick={() => batchScriptMutation.mutate()}>{batchScriptMutation.isPending ? '后台提交中…' : '开始创作'}</Button></DialogFooter></DialogContent></Dialog>

             <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="secondary" onClick={openCreateDialog}>
                  <Plus size={16} />
                  新增选题
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>
                    {editingTopic ? '编辑选题' : '新增选题'}
                  </DialogTitle>
                  <DialogDescription>
                    填写选题基本信息
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
                  <div className="space-y-2">
                    <Label>所属账号 *</Label>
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
                    <Label>标题 *</Label>
                    <Input
                      placeholder="输入选题标题"
                      value={formTitle}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        setFormTitle(e.target.value)
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>内容形式</Label>
                    <Select
                      value={formFormat}
                      onValueChange={(v: string) =>
                        setFormFormat(v as ContentFormat)
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="选择内容形式" />
                      </SelectTrigger>
                      <SelectContent>
                        {formatOptions.map((fmt: ContentFormat) => (
                          <SelectItem key={fmt} value={fmt}>
                            {CONTENT_FORMAT_LABELS[fmt]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>核心看点</Label>
                    <Textarea
                      placeholder="输入核心看点..."
                      value={formCoreHook}
                      onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                        setFormCoreHook(e.target.value)
                      }
                      rows={4}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>建议发布时间</Label>
                    <Input
                      type="datetime-local"
                      value={formPublishTime}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        setFormPublishTime(e.target.value)
                      }
                    />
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
          </div>
        </CardContent>
      </Card>

      {/* 候选池操作栏 */}
      {!isLibraryPage && !topicsLoading && topics.length > 0 && (
        <Card>
          <CardContent className="p-3 flex flex-wrap items-center gap-3">
            <Checkbox
              checked={selectedTopicIds.length === topics.length && topics.length > 0}
              onCheckedChange={(checked) => selectAllVisible(checked === true)}
              aria-label="全选当前列表"
            />
            <span className="text-sm text-muted-foreground">
              已选 {selectedTopicIds.length} 条 · 候选默认待筛选，保留后进入选题库
            </span>
            <Button size="sm" variant="outline" onClick={bulkKeep} disabled={bulkKeepMutation.isPending || bulkDeleteMutation.isPending || selectedTopicIds.length === 0}>
              <CheckSquare size={14} /> 批量导入选题库
            </Button>
            <Button size="sm" variant="outline" onClick={openDislikeDialog} disabled={bulkDislikeMutation.isPending || bulkKeepMutation.isPending || bulkDeleteMutation.isPending || selectedTopicIds.length === 0}>
              <X size={14} /> 批量不喜欢
            </Button>
            <Button size="sm" variant="outline" className="text-destructive" onClick={bulkDelete} disabled={bulkDeleteMutation.isPending || bulkKeepMutation.isPending || selectedTopicIds.length === 0}>
              <Trash2 size={14} /> 删除
            </Button>
          </CardContent>
        </Card>
      )}

      {/* 卡片网格 */}
      {topicsLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 size={32} className="animate-spin text-primary" />
        </div>
      ) : topics.length === 0 ? (
        <Card>
          <CardContent className="py-20 flex flex-col items-center justify-center">
            <Lightbulb size={48} className="text-muted-foreground mb-4 opacity-30" />
            <p className="text-muted-foreground">暂无选题，点击「批量 AI 生成脚本」或「新增选题」开始</p>
          </CardContent>
        </Card>
      ) : (
        <div className={isLibraryPage ? 'grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-3' : 'space-y-2'}>
          {topics.map((topic: Topic) => (
            <Card
              key={topic.id}
              className={isLibraryPage ? 'hover-elevate transition-all duration-200 hover:-translate-y-0.5 flex flex-col cursor-pointer' : 'flex flex-row items-center gap-4 rounded-lg border border-border px-4 py-3'}
              onClick={isLibraryPage ? () => openDrawer(topic) : undefined}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selectedTopicIds.includes(topic.id)}
                      onCheckedChange={(checked) => toggleTopicSelection(topic.id, checked === true)}
                      aria-label={`选择候选：${topic.title}`}
                    />
                    <span className="text-xs text-muted-foreground">候选</span>
                  </div>
                  <Badge
                    variant="outline"
                    className={formatColorMap[topic.contentFormat]}
                  >
                    {CONTENT_FORMAT_LABELS[topic.contentFormat]}
                  </Badge>
                  <div className="flex items-center gap-1.5">
                    {topic.aiGenerated && (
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
                      className={statusColorMap[topic.status]}
                    >
                      {WORKFLOW_STATUS_LABELS[topic.status]}
                    </Badge>
                  </div>
                </div>
                <h3 className="text-base font-semibold text-foreground leading-snug line-clamp-2">
                  {topic.title}
                </h3>
              </CardHeader>
              <CardContent className="pb-3 flex-1">
                {topic.coreHook && (
                  <p className="text-sm text-muted-foreground line-clamp-2 mb-3">
                    {topic.coreHook}
                  </p>
                )}
                {topic.suggestedPublishTime && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Calendar size={14} />
                    {new Date(topic.suggestedPublishTime).toLocaleString(
                      'zh-CN',
                      {
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      },
                    )}
                  </div>
                )}
              </CardContent>
              <CardFooter className="pt-2 border-t border-border flex items-center justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs"
                  onClick={(e: React.MouseEvent) => {
                     e.stopPropagation();
                     navigate(`/scripts/records?topicId=${encodeURIComponent(topic.id)}&generate=1`);
                   }}
                >
                  <FileText size={14} />
                  生成脚本
                </Button>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    onClick={(e: React.MouseEvent) => {
                      e.stopPropagation();
                      openEditDialog(topic);
                    }}
                    aria-label="编辑"
                  >
                    <Edit3 size={14} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    onClick={(e: React.MouseEvent) => {
                      e.stopPropagation();
                      openDeleteDialog(topic.id);
                    }}
                    aria-label="删除"
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {/* 选题详情抽屉 */}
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
          {selectedTopic && !drawerEditMode && (
            <>
              <DrawerHeader className="border-b border-border px-6 py-5">
                <div className="flex items-start justify-between gap-3">
                  <DrawerTitle className="text-xl font-bold text-foreground leading-tight">
                    {selectedTopic.title}
                  </DrawerTitle>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {selectedTopic.aiGenerated && (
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
                      className={statusColorMap[selectedTopic.status]}
                    >
                      {WORKFLOW_STATUS_LABELS[selectedTopic.status]}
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
                  <div className="space-y-3">
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        所属账号
                      </span>
                      <span className="text-sm text-foreground">
                        {selectedTopic.accountName}
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        内容形式
                      </span>
                      <span className="text-sm text-foreground">
                        {CONTENT_FORMAT_LABELS[selectedTopic.contentFormat]}
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        建议发布
                      </span>
                      <span className="text-sm text-foreground">
                        {selectedTopic.suggestedPublishTime
                          ? formatDateTime(selectedTopic.suggestedPublishTime)
                          : '-'}
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2 items-start">
                      <span className="text-xs text-muted-foreground pt-0.5">
                        创建时间
                      </span>
                      <span className="text-sm text-foreground">
                        {formatDateTime(selectedTopic.createdAt)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 核心看点 */}
                <div>
                  <h3 className="text-sm font-semibold text-foreground mb-3">
                    核心看点
                  </h3>
                  {selectedTopic.coreHook ? (
                    <div className="bg-primary/5 rounded-lg p-4 border border-primary/10">
                      <p className="text-sm text-foreground leading-7 whitespace-pre-wrap">
                        {selectedTopic.coreHook}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">暂无核心看点</p>
                  )}
                </div>
              </div>

              <DrawerFooter className="border-t border-border px-6 py-4 flex-row justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    navigate(`/topics/${selectedTopic.id}`, {
                      state: { fromPath: location.pathname, fromSearch: location.search },
                    })
                  }
                >
                  <ExternalLink size={14} />
                  查看完整详情
                </Button>
                <Button onClick={enterDrawerEditMode}>
                  <Edit3 size={14} />
                  编辑
                </Button>
              </DrawerFooter>
            </>
          )}

          {selectedTopic && drawerEditMode && (
            <>
              <DrawerHeader className="border-b border-border px-6 py-5">
                <div className="flex items-center justify-between">
                  <DrawerTitle className="text-lg font-semibold">
                    编辑选题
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
                  <Label>所属账号 *</Label>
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
                  <Label>标题 *</Label>
                  <Input
                    placeholder="输入选题标题"
                    value={formTitle}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setFormTitle(e.target.value)
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>内容形式</Label>
                  <Select
                    value={formFormat}
                    onValueChange={(v: string) =>
                      setFormFormat(v as ContentFormat)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="选择内容形式" />
                    </SelectTrigger>
                    <SelectContent>
                      {formatOptions.map((fmt: ContentFormat) => (
                        <SelectItem key={fmt} value={fmt}>
                          {CONTENT_FORMAT_LABELS[fmt]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>核心看点</Label>
                  <Textarea
                    placeholder="输入核心看点..."
                    value={formCoreHook}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      setFormCoreHook(e.target.value)
                    }
                    rows={5}
                  />
                </div>
                <div className="space-y-2">
                  <Label>建议发布时间</Label>
                  <Input
                    type="datetime-local"
                    value={formPublishTime}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setFormPublishTime(e.target.value)
                    }
                  />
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

      {/* 删除确认 */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>
              删除后不可恢复，确定要删除这个选题吗？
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

export default TopicsPage;
