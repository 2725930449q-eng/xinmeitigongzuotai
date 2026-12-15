import React, { useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Edit3,
  Zap,
  Calendar,
  Clock,
  FileText,
  Loader2,
  User,
  Folder,
  Layers,
} from 'lucide-react';
import { toast } from 'sonner';
import { logger } from '@lark-apaas/client-toolkit/logger';
import { Card, CardContent, CardHeader } from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import * as topicsApi from '@client/src/api/topics';
import * as contentPlansApi from '@client/src/api/content-plans';
import * as accountsApi from '@client/src/api/accounts';
import { extractErrorMessage } from '@client/src/utils/error-message';
import type {
  Topic,
  ContentFormat,
  WorkflowStatus,
  ContentPlan,
  Account,
} from '@shared/api.interface';
import {
  CONTENT_FORMAT_LABELS,
  WORKFLOW_STATUS_LABELS,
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

const TopicDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [editDialogOpen, setEditDialogOpen] = useState(false);

  // 返回列表：优先回到带筛选参数的来源地址；直接刷新详情页则安全回退
  const goBack = () => {
    const from = location.state as { fromPath?: string; fromSearch?: string } | null;
    if (from?.fromPath) {
      navigate(`${from.fromPath}${from.fromSearch || ''}`);
      return;
    }
    if (window.history.length > 1) navigate(-1);
    else navigate('/topics');
  };

  // 表单状态
  const [formContentPlanId, setFormContentPlanId] = useState('');
  const [formAccountId, setFormAccountId] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formFormat, setFormFormat] = useState<ContentFormat>('video_on_camera');
  const [formCoreHook, setFormCoreHook] = useState('');
  const [formPublishTime, setFormPublishTime] = useState('');
  const [formStatus, setFormStatus] = useState<WorkflowStatus>('pending');

  const { data: topic, isLoading, error } = useQuery({
    queryKey: ['topic', id],
    queryFn: () => {
      if (!id) throw new Error('选题ID不存在');
      return topicsApi.getById(id);
    },
    enabled: !!id,
  });

  const { data: contentPlansData } = useQuery({
    queryKey: ['content-plans'],
    queryFn: () => contentPlansApi.getList({ pageSize: 100 }),
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.getList({ pageSize: 100 }),
  });

  const contentPlans: ContentPlan[] = contentPlansData?.items ?? [];
  const accounts: Account[] = accountsData?.items ?? [];

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; data: topicsApi.TopicUpdateRequest }) =>
      topicsApi.update(data.id, data.data),
    onSuccess: () => {
      toast.success('选题更新成功');
      setEditDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ['topic', id] });
      queryClient.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: (err: unknown) => {
      const msg = extractErrorMessage(err, '选题更新失败');
      toast.error(msg);
      logger.error('选题更新失败', err);
    },
    retry: false,
  });

  const contentPlanName = topic
    ? contentPlans.find((p: ContentPlan) => p.id === topic.contentPlanId)
        ?.stageName || topic.contentPlanId
    : '';

  const openEditDialog = () => {
    if (!topic) return;
    setFormContentPlanId(topic.contentPlanId);
    setFormAccountId(topic.accountId);
    setFormTitle(topic.title);
    setFormFormat(topic.contentFormat);
    setFormCoreHook(topic.coreHook);
    setFormPublishTime(
      topic.suggestedPublishTime ? topic.suggestedPublishTime.slice(0, 16) : '',
    );
    setFormStatus(topic.status);
    setEditDialogOpen(true);
  };

  const handleSubmit = () => {
    if (!id) return;
    if (!formContentPlanId) {
      toast.error('请选择所属规划');
      return;
    }
    if (!formTitle.trim()) {
      toast.error('请输入标题');
      return;
    }

    const payload: topicsApi.TopicUpdateRequest = {
      contentPlanId: formContentPlanId,
      title: formTitle.trim(),
      contentFormat: formFormat,
      coreHook: formCoreHook,
      suggestedPublishTime: formPublishTime
        ? new Date(formPublishTime).toISOString()
        : '',
      status: formStatus,
    };

    updateMutation.mutate({ id, data: payload });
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

  if (isLoading) {
    return (
      <div className="p-6 flex items-center justify-center py-20">
        <Loader2 size={32} className="animate-spin text-primary" />
      </div>
    );
  }

  if (error || !topic) {
    return (
      <div className="p-6">
        <Button
          variant="ghost"
          onClick={goBack}
          className="mb-6"
        >
          <ArrowLeft size={16} />
          返回
        </Button>
        <Card>
          <CardContent className="py-20 flex flex-col items-center justify-center">
            <p className="text-muted-foreground">
              {error ? '加载失败，请稍后重试' : '选题不存在'}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* 顶部操作栏 */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={goBack}
            aria-label="返回"
          >
            <ArrowLeft size={20} />
          </Button>
          <div>
            <h1 className="text-[28px] font-bold text-foreground">选题详情</h1>
            <p className="text-muted-foreground mt-1 text-sm">
              查看与编辑选题的完整信息
            </p>
          </div>
        </div>
        <Button onClick={openEditDialog}>
          <Edit3 size={16} />
          编辑
        </Button>
      </div>

      {/* 选题概览 */}
      <Card>
        <CardHeader className="pb-4">
          <h2 className="text-[18px] font-semibold text-foreground">选题概览</h2>
        </CardHeader>
        <CardContent className="space-y-4">
          <h3 className="text-2xl font-bold text-foreground leading-tight">
            {topic.title}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={statusColorMap[topic.status]}
            >
              {WORKFLOW_STATUS_LABELS[topic.status]}
            </Badge>
            <Badge
              variant="outline"
              className={formatColorMap[topic.contentFormat]}
            >
              {CONTENT_FORMAT_LABELS[topic.contentFormat]}
            </Badge>
            {topic.aiGenerated && (
              <span
                className="inline-flex items-center gap-1 text-xs text-purple-300 bg-purple-500/20 px-2 py-0.5 rounded border border-purple-500/30"
                title="AI 生成"
              >
                <Zap size={12} />
                AI 生成
              </span>
            )}
            <Badge variant="outline" className="border-slate-600 text-slate-300">
              <User size={12} className="mr-1" />
              {topic.accountName}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* 基本信息 */}
      <Card>
        <CardHeader className="pb-4">
          <h2 className="text-[18px] font-semibold text-foreground">基本信息</h2>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Folder size={16} className="text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">所属规划</p>
                <p className="text-sm text-foreground font-medium">
                  {contentPlanName}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                <User size={16} className="text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">所属账号</p>
                <p className="text-sm text-foreground font-medium">
                  {topic.accountName}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Layers size={16} className="text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">内容形式</p>
                <p className="text-sm text-foreground font-medium">
                  {CONTENT_FORMAT_LABELS[topic.contentFormat]}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Calendar size={16} className="text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">建议发布时间</p>
                <p className="text-sm text-foreground font-medium">
                  {topic.suggestedPublishTime
                    ? formatDateTime(topic.suggestedPublishTime)
                    : '-'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Clock size={16} className="text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">创建时间</p>
                <p className="text-sm text-foreground font-medium">
                  {formatDateTime(topic.createdAt)}
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 核心看点 */}
      <Card>
        <CardHeader className="pb-4">
          <h2 className="text-[18px] font-semibold text-foreground">核心看点</h2>
        </CardHeader>
        <CardContent>
          {topic.coreHook ? (
            <div className="bg-primary/5 rounded-lg p-5 border border-primary/10">
              <p className="text-sm text-foreground leading-7 whitespace-pre-wrap">
                {topic.coreHook}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">暂无核心看点</p>
          )}
        </CardContent>
      </Card>

      {/* 关联脚本 */}
      <Card>
        <CardHeader className="pb-4">
          <h2 className="text-[18px] font-semibold text-foreground">关联脚本</h2>
        </CardHeader>
        <CardContent>
          <div className="py-10 flex flex-col items-center justify-center">
            <FileText
              size={40}
              className="text-muted-foreground mb-3 opacity-30"
            />
            <p className="text-muted-foreground text-sm">暂无关联脚本</p>
          </div>
        </CardContent>
      </Card>

      {/* 编辑弹窗 */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>编辑选题</DialogTitle>
            <DialogDescription>修改选题的基本信息</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
            <div className="space-y-2">
              <Label>所属规划 *</Label>
              <Select
                value={formContentPlanId}
                onValueChange={setFormContentPlanId}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择内容规划" />
                </SelectTrigger>
                <SelectContent>
                  {contentPlans.map((plan: ContentPlan) => (
                    <SelectItem key={plan.id} value={plan.id}>
                      {plan.stageName} — {plan.accountName}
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
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default TopicDetailPage;
