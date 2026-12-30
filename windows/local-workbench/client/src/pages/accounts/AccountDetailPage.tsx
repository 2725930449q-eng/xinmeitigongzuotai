import React, { useRef, useState, useCallback, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AudioMaterial } from '@client/src/components/AudioMaterial';
import { toast } from 'sonner';
import { extractErrorMessage } from '@client/src/utils/error-message';
import {
  ArrowLeft,
  Pencil,
  Upload,
  Trash2,
  FileText,
  Sparkles,
  Clock,
  Circle,
  Users,
  Target,
  Lightbulb,
  ShieldAlert,
  ListTodo,
  User,
  TrendingUp,
  Megaphone,
  Sliders,
  Save,
} from 'lucide-react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Textarea } from '@client/src/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@client/src/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@client/src/components/ui/table';
import { Badge } from '@client/src/components/ui/badge';
import { Label } from '@client/src/components/ui/label';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@client/src/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { showConfirm } from '@client/src/lib/local-ui';
import {
  getById,
  update,
  getDocuments,
  uploadDocument,
  deleteDocument,
  generateKbSummary,
} from '@client/src/api/accounts';
import {
  MONETIZATION_TYPES,
  MONETIZATION_TYPE_LABELS,
  TOPIC_DISLIKE_REASONS,
} from '@shared/api.interface';
import { listDislikes, updateDislike, listAdoptions } from '@client/src/api/topics';
import { listPersonas, type PersonaSummary } from '@client/src/api/personas';
import { listPendingDiffs, resolvePendingDiff } from '@client/src/api/profile';
import type {
  Account,
  AccountCreateRequest,
  AccountDocument,
  AccountKbSummary,
  AccountOperationStrategy,
  AccountPublishRule,
  Platform,
  MonetizationType,
  ProfilePendingDiff,
} from '@shared/api.interface';

import { AccountPlatformSelect } from '@client/src/components/AccountPlatformSelect';
import { decodeAccountPlatforms, accountPlatformLabels } from '@shared/account-platforms';

type AccountEditForm = AccountCreateRequest & { aiTopicSuggestions?: string };

const emptyForm: AccountEditForm = {
  accountName: '',
  platforms: [],
  monetizationType: 'ecommerce',
  accountPositioning: '',
  contentCategory: '',
  contentTypeFocus: '',
  targetAudience: '',
  recentPromotionGoals: '',
  targetResult: '',
  clientThoughts: '',
  complianceTaboos: '',
  remark: '',
  currentFollowers: 0,
  updateFrequency: '',
  personaStyle: '',
  historicalHits: '',
  competitorAccounts: '',
  aiTopicSuggestions: '',
  differentiation: '',
  conversionGuide: '',
  appearanceBoundary: '',
  competitionTrend: '',
  platformStrategy: '',
  personaIds: [],
  primaryPersonaId: null,
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function getFileTypeName(type: string): string {
  const map: Record<string, string> = {
    pdf: 'PDF',
    doc: 'Word',
    docx: 'Word',
    xls: 'Excel',
    xlsx: 'Excel',
    ppt: 'PPT',
    pptx: 'PPT',
    txt: 'TXT',
    md: 'Markdown',
    jpg: '图片',
    jpeg: '图片',
    png: '图片',
    gif: '图片',
    webp: '图片',
  };
  const ext = type.toLowerCase();
  return map[ext] || type || '文件';
}

function getExtFromFileName(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function getParseStatusLabel(
  status: 'pending' | 'success' | 'failed',
): string {
  const map: Record<string, string> = {
    pending: '解析中',
    success: '已解析',
    failed: '解析失败',
  };
  return map[status] || status;
}

function getParseStatusVariant(
  status: 'pending' | 'success' | 'failed',
): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (status === 'success') return 'default';
  if (status === 'failed') return 'destructive';
  return 'secondary';
}

const AccountDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editForm, setEditForm] = useState<AccountEditForm>(emptyForm);
  const [isDragOver, setIsDragOver] = useState(false);
  const [strategyForm, setStrategyForm] = useState<AccountOperationStrategy>({
    publishFrequency: '',
    publishTimeSlots: '',
    pillarMix: '',
    formatMix: '',
    validationFocus: '',
    phaseFocus: '',
    goalPeriod: '',
    publishRhythmNote: '',
  });
  const [publishRuleForm, setPublishRuleForm] = useState<AccountPublishRule>({});
  const [timeSlotsInput, setTimeSlotsInput] = useState('');
  const [dislikeNoteDraft, setDislikeNoteDraft] = useState<Record<string, string>>({});

  // Tab 顺序固定：1 账号档案 2 运营策略 3 资料文件 4 账号知识库（独立立项方案已取消，旧 ?tab=plan 回退账号档案）
  const allowedTabs = ['profile', 'strategy', 'documents', 'knowledge'] as const;
  const tabParam = searchParams.get('tab') || 'profile';
  const activeTab = (allowedTabs as readonly string[]).includes(tabParam) ? tabParam : 'profile';

  const handleTabChange = (nextTab: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', nextTab);
      return next;
    }, { replace: true });
  };

  const accountId = id || '';

  const { data: account, isLoading: accountLoading } = useQuery({
    queryKey: ['account-detail', accountId],
    queryFn: () => getById(accountId),
    enabled: !!accountId,
  });

  useEffect(() => {
    if (!account) return;
    // 不再用 updateFrequency / contentTypeFocus 兜底回填，避免把旧展示值当成用户确认的新规则
    setStrategyForm({
      publishFrequency: account.operationStrategy?.publishFrequency || '',
      publishTimeSlots: account.operationStrategy?.publishTimeSlots || '',
      pillarMix: account.operationStrategy?.pillarMix || '',
      formatMix: account.operationStrategy?.formatMix || '',
      validationFocus: account.operationStrategy?.validationFocus || '',
      phaseFocus: account.operationStrategy?.phaseFocus || '',
      goalPeriod: account.operationStrategy?.goalPeriod || '',
      publishRhythmNote: account.operationStrategy?.publishRhythmNote || '',
    });
    const rule = account.publishRule ?? {};
    setPublishRuleForm(rule);
    setTimeSlotsInput((rule.timeSlots ?? []).join(', '));
  }, [account]);

  const { data: dislikeData } = useQuery({
    queryKey: ['topic-dislikes', accountId, 'all'],
    queryFn: () => listDislikes(accountId, true),
    enabled: !!accountId,
  });
  const { data: adoptionData } = useQuery({
    queryKey: ['topic-adoptions', accountId],
    queryFn: () => listAdoptions(accountId),
    enabled: !!accountId,
  });

  // 人物志列表：名称回显用全量，关联选择仅限同客户或未归属客户的人物
  const { data: allPersonasData } = useQuery({
    queryKey: ['personas', 'account-edit'],
    queryFn: () => listPersonas(),
    enabled: !!account,
  });
  const allPersonas: PersonaSummary[] = allPersonasData?.items ?? [];
  const personaNameMap = new Map(allPersonas.map((p) => [p.id, p.name]));
  const sameClientPersonas = allPersonas.filter(
    (p) =>
      (p.clientId === account?.clientId || !p.clientId) &&
      ((account?.personaIds ?? []).includes(p.id) || p.clientId === account?.clientId),
  );

  // 合并历史立项方案时产生的待确认差异
  const { data: diffData } = useQuery({
    queryKey: ['profile-diffs', 'account', accountId],
    queryFn: () => listPendingDiffs({ accountId, status: 'pending' }),
    enabled: !!accountId,
  });
  const pendingDiffs: ProfilePendingDiff[] = diffData?.items ?? [];
  const resolveDiffMutation = useMutation({
    mutationFn: (payload: { id: string; action: 'adopt' | 'keep' | 'ignore' }) =>
      resolvePendingDiff(payload.id, payload.action),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile-diffs'] });
      queryClient.invalidateQueries({ queryKey: ['account-detail', accountId] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success('差异已处理');
    },
    onError: (err: unknown) => toast.error(extractErrorMessage(err, '处理失败')),
  });

  const updateDislikeMutation = useMutation({
    mutationFn: (payload: { id: string; customNote?: string; active?: boolean }) =>
      updateDislike(payload.id, { customNote: payload.customNote, active: payload.active }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['topic-dislikes', accountId] });
      queryClient.invalidateQueries({ queryKey: ['topics'] });
      toast.success(res.record.active ? '不喜欢记录已更新' : '已撤销不喜欢并恢复为候选选题');
    },
    onError: (err: unknown) => toast.error(extractErrorMessage(err, '操作失败')),
  });

  const { data: docsData, isLoading: docsLoading } = useQuery({
    queryKey: ['account-documents', accountId],
    queryFn: () => getDocuments(accountId),
    enabled: !!accountId,
  });

  const documents: AccountDocument[] = docsData?.items ?? [];

  const updateMutation = useMutation({
    mutationFn: (body: Partial<AccountEditForm>) =>
      update(accountId, body),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account-detail', accountId] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      toast.success('账号信息更新成功');
      setEditDialogOpen(false);
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '更新失败'));
    },
  });

  const updateStrategyMutation = useMutation({
    mutationFn: (payload: { strategy: AccountOperationStrategy; rule: AccountPublishRule }) =>
      update(accountId, { operationStrategy: payload.strategy, publishRule: payload.rule }),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account-detail', accountId] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['accounts-all'] });
      queryClient.invalidateQueries({ queryKey: ['publish-schedule'] });
      toast.success('运营策略已保存');
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '保存运营策略失败'));
    },
  });

  const handleSaveStrategy = (e: React.FormEvent) => {
    e.preventDefault();
    const slots = timeSlotsInput
      .split(/[,，\s]+/)
      .map((t) => t.trim())
      .filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
    const rule: AccountPublishRule = { ...publishRuleForm, timeSlots: slots };
    // 仅保存内容创作策略三参数；旧 publishFrequency/publishTimeSlots 原样保留，不参与创作
    const strategy: AccountOperationStrategy = {
      publishFrequency: strategyForm.publishFrequency ?? '',
      publishTimeSlots: strategyForm.publishTimeSlots ?? '',
      pillarMix: (strategyForm.pillarMix ?? '').trim(),
      formatMix: (strategyForm.formatMix ?? '').trim(),
      validationFocus: (strategyForm.validationFocus ?? '').trim(),
      phaseFocus: (strategyForm.phaseFocus ?? '').trim(),
      goalPeriod: (strategyForm.goalPeriod ?? '').trim(),
      publishRhythmNote: (strategyForm.publishRhythmNote ?? '').trim(),
    };
    updateStrategyMutation.mutate({ strategy, rule });
  };

  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadDocument(accountId, file),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account-documents', accountId] });
      toast.success('文件上传成功');
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '上传失败'));
    },
  });

  const deleteDocMutation = useMutation({
    mutationFn: (docId: string) => deleteDocument(accountId, docId),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account-documents', accountId] });
      toast.success('文件已删除');
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '删除失败'));
    },
  });

  const kbMutation = useMutation({
    mutationFn: () => generateKbSummary(accountId),
    retry: false,
    onSuccess: () => {
      toast.success('知识库总结生成成功');
      queryClient.invalidateQueries({ queryKey: ['account-detail', accountId] });
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '生成失败'));
    },
  });


  const kbSummary: AccountKbSummary | null =
    kbMutation.data?.summary ?? account?.kbSummary ?? null;

  const handleOpenEdit = useCallback(() => {
    if (!account) return;
    setEditForm({
      accountName: account.accountName,
      platforms: decodeAccountPlatforms(account.platforms ?? account.platform),
      monetizationType: account.monetizationType,
      accountPositioning: account.accountPositioning,
      contentCategory: account.contentCategory,
      contentTypeFocus: account.contentTypeFocus,
      targetAudience: account.targetAudience,
      recentPromotionGoals: account.recentPromotionGoals,
      targetResult: account.targetResult,
      clientThoughts: account.clientThoughts,
      complianceTaboos: account.complianceTaboos,
      remark: account.remark,
      currentFollowers: account.currentFollowers,
      updateFrequency: account.updateFrequency,
      personaStyle: account.personaStyle,
      historicalHits: account.historicalHits,
      competitorAccounts: account.competitorAccounts,
      aiTopicSuggestions: account.aiTopicSuggestions,
      differentiation: account.differentiation ?? '',
      conversionGuide: account.conversionGuide ?? '',
      appearanceBoundary: account.appearanceBoundary ?? '',
      competitionTrend: account.competitionTrend ?? '',
      platformStrategy: account.platformStrategy ?? '',
      personaIds: account.personaIds ?? [],
      primaryPersonaId: account.primaryPersonaId ?? null,
      clientId: account.clientId,
    });
    setEditDialogOpen(true);
  }, [account]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editForm.accountName.trim()) {
      toast.error('请输入账号名称');
      return;
    }
    if (!editForm.platforms?.length) { toast.error('请至少选择一个平台'); return; }
    const personaIds = editForm.personaIds ?? [];
    if (personaIds.length > 0 && !account?.clientId) {
      toast.error('账号尚未归属客户，请先设置所属客户后再关联人物志');
      return;
    }
    const primary = editForm.primaryPersonaId && personaIds.includes(editForm.primaryPersonaId)
      ? editForm.primaryPersonaId
      : null;
    updateMutation.mutate({
      ...editForm,
      personaIds,
      // 已选人物但未指定主人物时传 undefined，由后端保留现有主人物或默认第一个
      primaryPersonaId: personaIds.length === 0 ? null : (primary ?? undefined),
    });
  };

  const updateField = <K extends keyof AccountEditForm>(
    key: K,
    value: AccountEditForm[K],
  ) => {
    setEditForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleFileSelect = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    uploadMutation.mutate(file);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = e.dataTransfer.files;
    handleFileSelect(files);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDeleteDoc = async (doc: AccountDocument) => {
    if (await showConfirm(`确定要删除文件「${doc.fileName}」吗？`)) {
      deleteDocMutation.mutate(doc.id);
    }
  };

  const handleGenerateKb = () => {
    kbMutation.mutate();
  };

  if (accountLoading) {
    return <div className="p-6 text-muted-foreground">加载中...</div>;
  }

  if (!account) {
    return (
      <div className="p-6">
        <div className="text-muted-foreground mb-4">
          账号不存在或加载失败
        </div>
        <Button variant="outline" onClick={() => navigate('/accounts')}>
          返回账号列表
        </Button>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-4">
      {/* 顶部面包屑 */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/accounts')}
            aria-label="返回账号列表"
          >
            <ArrowLeft size={18} />
          </Button>
          <div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                className="cursor-pointer hover:text-foreground"
                onClick={() => navigate('/accounts')}
              >
                账号列表
              </span>
              <span>/</span>
            </div>
            <h1 className="text-[22px] font-bold text-foreground mt-1">
              {account.accountName}
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              {accountPlatformLabels(account.platforms ?? account.platform)}
              {account.clientName ? ` · 客户：${account.clientName}` : ''}
            </p>
          </div>
        </div>
      </div>

      {/* Tab 导航（固定顺序：1 账号档案 / 2 运营策略 / 3 资料文件 / 4 账号知识库） */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <TabsList className="mb-2">
          <TabsTrigger value="profile">1. 账号档案</TabsTrigger>
          <TabsTrigger value="strategy">2. 运营策略</TabsTrigger>
          <TabsTrigger value="documents">3. 资料文件</TabsTrigger>
          <TabsTrigger value="knowledge">4. 账号知识库</TabsTrigger>
        </TabsList>

        {/* Tab 1：账号档案 */}
        <TabsContent value="profile" className="space-y-4 mt-0">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <User size={18} className="text-primary" />
                  基本信息
                </CardTitle>
                <Button size="sm" onClick={handleOpenEdit}>
                  <Pencil size={14} />
                  编辑
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <InfoItem label="账号名称" value={account.accountName} />
                <InfoItem
                  label="平台"
                  value={
                    accountPlatformLabels(account.platforms ?? account.platform)
                  }
                />
                <InfoItem
                  label="变现方式"
                  value={
                    MONETIZATION_TYPE_LABELS[
                      account.monetizationType as MonetizationType
                    ] || account.monetizationType
                  }
                />
                <InfoItem
                  label="当前粉丝量"
                  value={account.currentFollowers?.toLocaleString('zh-CN') + ' 粉'}
                />
                <InfoItem label="更新频率" value={account.updateFrequency} />
                <InfoItem label="所属客户" value={account.clientName} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Target size={18} className="text-primary" />
                定位与内容
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <InfoItem label="账号定位" value={account.accountPositioning} />
                <InfoItem label="内容垂类" value={account.contentCategory} />
                <InfoItem
                  label="内容类型侧重"
                  value={account.contentTypeFocus}
                />
                <InfoItem label="人设风格" value={account.personaStyle} />
              </div>
              <InfoItem label="竞品账号" value={account.competitorAccounts} full />
              <InfoItem label="历史爆款" value={account.historicalHits} full />
              <InfoItem label="差异化特点与信任背书" value={account.differentiation} full />
              <InfoItem label="平台适配与平台运营策略" value={account.platformStrategy} full />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Megaphone size={18} className="text-primary" />
                受众与目标
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <InfoItem label="目标人群" value={account.targetAudience} full />
              <InfoItem
                label="近期推广目标"
                value={account.recentPromotionGoals}
                full
              />
              <InfoItem label="目标结果" value={account.targetResult} full />
              <InfoItem
                label="客户想法与偏好"
                value={account.clientThoughts}
                full
              />
              <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/25 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-amber-300 flex items-center gap-1.5">
                    <ShieldAlert size={14} />
                    <span>客户级合规禁忌（只读继承自客户档案）</span>
                  </div>
                  {account.clientId && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs text-amber-300 hover:text-amber-200"
                      onClick={() => navigate(`/clients/${account.clientId}`)}
                    >
                      去客户档案维护
                    </Button>
                  )}
                </div>
                <div className="text-sm text-foreground break-words whitespace-pre-wrap">
                  {account.clientComplianceTaboos?.trim()
                    ? account.clientComplianceTaboos
                    : '暂未在所属客户档案中填写（可点击右侧按钮前往客户档案维护）'}
                </div>
              </div>
              <InfoItem label="账号级合规禁忌" value={account.complianceTaboos} full />
              <InfoItem label="商业转化目标及引导方式" value={account.conversionGuide} full />
              <InfoItem label="出镜与配合边界" value={account.appearanceBoundary} full />
              <InfoItem label="竞争与趋势" value={account.competitionTrend} full />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <Users size={18} className="text-primary" />
                  关联人物志
                </CardTitle>
                {account.clientId ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate(`/clients/${account.clientId}`)}
                  >
                    去客户项目维护人物志
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">请先在编辑账号中归属客户后再关联人物志</span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                同一人物可关联同客户下的多个账号；主要出镜人物会以其口吻参与脚本创作，其余关联人物仅作对比视角或配角，人物私密内容不会作为公开脚本素材。
              </p>
            </CardHeader>
            <CardContent>
              {(account.personaIds ?? []).length === 0 ? (
                <div className="text-sm text-muted-foreground">暂未关联人物志，可点击右上角前往客户项目「人物志」或点击编辑本账号进行关联。</div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {(account.personaIds ?? []).map((pid) => (
                    <Badge key={pid} variant="outline" className={pid === account.primaryPersonaId ? 'border-primary text-primary' : ''}>
                      {pid === account.primaryPersonaId ? '主要出镜 · ' : ''}{personaNameMap.get(pid) ?? pid}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {pendingDiffs.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <ShieldAlert size={18} className="text-amber-600" />
                  历史立项方案合并差异待确认（{pendingDiffs.length}）
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-1">
                  合并时发现原立项方案与现有账号档案内容不一致，系统未自动覆盖。请选择采用方案内容、保留现有人工内容或忽略。
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                {pendingDiffs.map((d) => (
                  <div key={d.id} className="rounded-md border border-amber-300 bg-amber-50/60 p-3 space-y-2 text-xs">
                    <div className="font-medium text-slate-800">{d.fieldLabel || d.fieldKey}</div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <div className="rounded bg-white/70 p-2 whitespace-pre-wrap break-words">
                        <div className="text-muted-foreground mb-1">原立项方案内容</div>
                        {d.sourceValue || '（空）'}
                      </div>
                      <div className="rounded bg-white/70 p-2 whitespace-pre-wrap break-words">
                        <div className="text-muted-foreground mb-1">当前账号档案内容</div>
                        {d.currentValue || '（空）'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={resolveDiffMutation.isPending}
                        onClick={() => resolveDiffMutation.mutate({ id: d.id, action: 'adopt' })}
                      >
                        采用方案内容
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={resolveDiffMutation.isPending}
                        onClick={() => resolveDiffMutation.mutate({ id: d.id, action: 'keep' })}
                      >
                        保留现有内容
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={resolveDiffMutation.isPending}
                        onClick={() => resolveDiffMutation.mutate({ id: d.id, action: 'ignore' })}
                      >
                        忽略
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Lightbulb size={18} className="text-primary" />
                其他
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <InfoItem
                label="AI 选题建议"
                value={account.aiTopicSuggestions}
                full
              />
              <InfoItem label="备注" value={account.remark} full />
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3：运营策略（A 内容创作策略 + B 发布排期规则 + 人工创作偏好与排除记录） */}
        <TabsContent value="strategy" className="space-y-4 mt-0">
          <form onSubmit={handleSaveStrategy} className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Sliders size={18} className="text-primary" />
                  A. 内容创作策略
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-1">
                  用于 AI 选题创作与脚本生成：主力栏目参与选题；内容形式偏好服务脚本与呈现，不强制限制本批选题数量；近期创作调整要求由人工填写。
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="pillarMix">主力栏目及内容方向</Label>
                    <Textarea
                      id="pillarMix"
                      value={strategyForm.pillarMix ?? ''}
                      onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                        setStrategyForm((prev) => ({ ...prev, pillarMix: e.target.value }))
                      }
                      placeholder="例如：栏目一 50% / 栏目二 30% / 转化案例 20%"
                      rows={3}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="formatMix">内容呈现形式偏好</Label>
                    <Textarea
                      id="formatMix"
                      value={strategyForm.formatMix ?? ''}
                      onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                        setStrategyForm((prev) => ({ ...prev, formatMix: e.target.value }))
                      }
                      placeholder="例如：真人口播 70% / 图文图集 20% / 混剪 10%"
                      rows={3}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="validationFocus">近期创作调整要求</Label>
                  <Textarea
                    id="validationFocus"
                    value={strategyForm.validationFocus ?? ''}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      setStrategyForm((prev) => ({ ...prev, validationFocus: e.target.value }))
                    }
                    placeholder="选填：例如近期希望多测试的开场方式或表达调整"
                    rows={3}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phaseFocus">阶段性重点（人工维护，参与选题与脚本创作）</Label>
                  <Textarea
                    id="phaseFocus"
                    value={strategyForm.phaseFocus ?? ''}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      setStrategyForm((prev) => ({ ...prev, phaseFocus: e.target.value }))
                    }
                    placeholder="选填：当前阶段的重点方向、需要重点验证的内容"
                    rows={3}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="goalPeriod">目标周期（仅展示，不进入文案提示词）</Label>
                  <Input
                    id="goalPeriod"
                    value={strategyForm.goalPeriod ?? ''}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setStrategyForm((prev) => ({ ...prev, goalPeriod: e.target.value }))
                    }
                    placeholder="例如：90天（3个月）"
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Clock size={18} className="text-primary" />
                  B. 发布排期规则
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-1">
                  仅服务发布日历的「需排期」提醒与真实发布任务时间建议，不会自动创建发布任务或发布作品。
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label>排期方式</Label>
                    <Select
                      value={publishRuleForm.mode ?? ''}
                      onValueChange={(v: string) => setPublishRuleForm((prev) => ({ ...prev, mode: v as AccountPublishRule['mode'] }))}
                    >
                      <SelectTrigger><SelectValue placeholder="请选择排期方式" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="daily_count">每天 N 条</SelectItem>
                        <SelectItem value="interval_days">每 N 天 M 条</SelectItem>
                        <SelectItem value="weekly_days">每周指定日期</SelectItem>
                        <SelectItem value="weekly_count">每周 N 条</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="effectiveDate">生效日期</Label>
                    <Input
                      id="effectiveDate"
                      type="date"
                      value={publishRuleForm.effectiveDate ?? ''}
                      onChange={(e) => setPublishRuleForm((prev) => ({ ...prev, effectiveDate: e.target.value || undefined }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="timeSlots">偏好发布时间（可多个，逗号分隔）</Label>
                    <Input
                      id="timeSlots"
                      value={timeSlotsInput}
                      onChange={(e) => setTimeSlotsInput(e.target.value)}
                      placeholder="例如：12:00, 19:30"
                    />
                  </div>
                </div>

                {(publishRuleForm.mode === 'daily_count') && (
                  <div className="space-y-2 max-w-xs">
                    <Label>每天发布条数</Label>
                    <Input type="number" min={1} max={99}
                      value={publishRuleForm.dailyCount ?? 1}
                      onChange={(e) => setPublishRuleForm((prev) => ({ ...prev, dailyCount: Math.max(1, Number(e.target.value) || 1) }))}
                    />
                  </div>
                )}
                {(publishRuleForm.mode === 'interval_days') && (
                  <div className="grid grid-cols-2 gap-4 max-w-md">
                    <div className="space-y-2">
                      <Label>每 N 天</Label>
                      <Input type="number" min={1} max={365}
                        value={publishRuleForm.intervalDays ?? 2}
                        onChange={(e) => setPublishRuleForm((prev) => ({ ...prev, intervalDays: Math.max(1, Number(e.target.value) || 1) }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>每次作品条数</Label>
                      <Input type="number" min={1} max={99}
                        value={publishRuleForm.intervalCount ?? 1}
                        onChange={(e) => setPublishRuleForm((prev) => ({ ...prev, intervalCount: Math.max(1, Number(e.target.value) || 1) }))}
                      />
                    </div>
                  </div>
                )}
                {(publishRuleForm.mode === 'weekly_days') && (
                  <div className="space-y-2">
                    <Label>每周发布日（可多选）</Label>
                    <div className="flex flex-wrap gap-3">
                      {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                        const label = ['一', '二', '三', '四', '五', '六', '日'][d - 1];
                        const checked = (publishRuleForm.weeklyDays ?? []).includes(d);
                        return (
                          <label key={d} className="flex items-center gap-1 text-sm">
                            <input type="checkbox" checked={checked}
                              onChange={(e) => {
                                const cur = new Set(publishRuleForm.weeklyDays ?? []);
                                if (e.target.checked) cur.add(d); else cur.delete(d);
                                setPublishRuleForm((prev) => ({ ...prev, weeklyDays: Array.from(cur).sort() }));
                              }}
                            />
                            周{label}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
                {(publishRuleForm.mode === 'weekly_count') && (
                  <div className="space-y-3">
                    <div className="space-y-2 max-w-xs">
                      <Label>每周发布条数</Label>
                      <Input type="number" min={1} max={99}
                        value={publishRuleForm.weeklyCount ?? 3}
                        onChange={(e) => setPublishRuleForm((prev) => ({ ...prev, weeklyCount: Math.max(1, Number(e.target.value) || 1) }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>明确执行日（选填；不选则按周均匀分布）</Label>
                      <div className="flex flex-wrap gap-3">
                        {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                          const label = ['一', '二', '三', '四', '五', '六', '日'][d - 1];
                          const checked = (publishRuleForm.weeklyExecDays ?? []).includes(d);
                          return (
                            <label key={d} className="flex items-center gap-1 text-sm">
                              <input type="checkbox" checked={checked}
                                onChange={(e) => {
                                  const cur = new Set(publishRuleForm.weeklyExecDays ?? []);
                                  if (e.target.checked) cur.add(d); else cur.delete(d);
                                  setPublishRuleForm((prev) => ({ ...prev, weeklyExecDays: Array.from(cur).sort() }));
                                }}
                              />
                              周{label}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label>适用发布平台</Label>
                  <div className="flex flex-wrap gap-3">
                    {([['douyin', '抖音'], ['shipinhao', '视频号'], ['xiaohongshu', '小红书'], ['bilibili', 'B站']] as Array<[Platform, string]>).map(([p, label]) => {
                      const checked = (publishRuleForm.platforms ?? []).includes(p);
                      return (
                        <label key={p} className="flex items-center gap-1 text-sm">
                          <input type="checkbox" checked={checked}
                            onChange={(e) => {
                              const cur = new Set<Platform>(publishRuleForm.platforms ?? []);
                              if (e.target.checked) cur.add(p); else cur.delete(p);
                              setPublishRuleForm((prev) => ({ ...prev, platforms: Array.from(cur) }));
                            }}
                          />
                          {label}
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="publishRhythmNote">发布节奏说明（仅展示，不进入文案提示词）</Label>
                  <Input
                    id="publishRhythmNote"
                    value={strategyForm.publishRhythmNote ?? ''}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setStrategyForm((prev) => ({ ...prev, publishRhythmNote: e.target.value }))
                    }
                    placeholder="选填：来自原立项方案的发布节奏说明，排期以本页发布规则为准"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-6">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox"
                      checked={publishRuleForm.reminderEnabled !== false}
                      onChange={(e) => setPublishRuleForm((prev) => ({ ...prev, reminderEnabled: e.target.checked }))}
                    />
                    启用自动排期提醒
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox"
                      checked={publishRuleForm.paused === true}
                      onChange={(e) => setPublishRuleForm((prev) => ({ ...prev, paused: e.target.checked }))}
                    />
                    暂停未来排期（不影响历史记录与已创建任务）
                  </label>
                </div>
              </CardContent>
            </Card>

            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                发布排期规则仅用于发布日历提醒，不会自动创建正式任务或发布作品。
              </span>
              <Button type="submit" disabled={updateStrategyMutation.isPending}>
                <Save size={15} />
                {updateStrategyMutation.isPending ? '保存中...' : '保存运营策略'}
              </Button>
            </div>
          </form>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldAlert size={18} className="text-primary" />
                创作偏好与排除记录
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                查看历史不喜欢记录与原因、修改人工反馈说明、撤销不喜欢并恢复候选；撤销后相关负面记忆与排除条件失效。已确认采用的选题仍按历史采用记录去重。
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="text-sm font-medium mb-2">历史不喜欢记录（{(dislikeData?.items ?? []).length}）</div>
                {(dislikeData?.items ?? []).length === 0 ? (
                  <div className="text-xs text-muted-foreground">暂无不喜欢记录</div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {(dislikeData?.items ?? []).map((item) => (
                      <div key={item.id} className={`rounded-md border p-3 ${item.active ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200 bg-slate-50 opacity-70'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-sm font-medium text-slate-800">{item.title}</div>
                          <Badge variant="outline" className={item.active ? 'text-amber-700 border-amber-300' : 'text-slate-500'}>
                            {item.active ? '生效中' : '已撤销'}
                          </Badge>
                        </div>
                        <div className="text-xs text-slate-600 mt-1">
                          原因：{item.reasons.length > 0 ? item.reasons.join('、') : '未填写（仅作为标题文字去重与负面样本，不推断主题禁令）'}
                          {item.customNote ? `｜补充：${item.customNote}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">
                          {new Date(item.createdAt).toLocaleString('zh-CN')} · 来源 {item.source}
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <Input
                            className="h-8 text-xs"
                            value={dislikeNoteDraft[item.id] ?? item.customNote ?? ''}
                            onChange={(e) => setDislikeNoteDraft((prev) => ({ ...prev, [item.id]: e.target.value }))}
                            placeholder="修改人工反馈说明（可不填原因）"
                          />
                          <Button size="sm" variant="outline"
                            onClick={() => updateDislikeMutation.mutate({ id: item.id, customNote: dislikeNoteDraft[item.id] ?? item.customNote ?? '' })}
                          >
                            保存说明
                          </Button>
                          {item.active && (
                            <Button size="sm" variant="outline"
                              onClick={() => updateDislikeMutation.mutate({ id: item.id, active: false })}
                            >
                              撤销并恢复候选
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div className="text-sm font-medium mb-2">历史已采用记录（{(adoptionData?.items ?? []).length}）</div>
                {(adoptionData?.items ?? []).length === 0 ? (
                  <div className="text-xs text-muted-foreground">暂无历史采用记录</div>
                ) : (
                  <div className="space-y-1 max-h-56 overflow-y-auto text-xs text-slate-700">
                    {(adoptionData?.items ?? []).slice(0, 100).map((item) => (
                      <div key={item.id} className="flex justify-between gap-2 border-b border-slate-100 py-1">
                        <span>{item.title}</span>
                        <span className="text-slate-500 whitespace-nowrap">{item.status} · {item.source}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2：资料文件 */}
        <TabsContent value="documents" className="space-y-4 mt-0">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <FileText size={18} className="text-primary" />
                  资料文件
                  <span className="text-xs font-normal text-muted-foreground ml-1">
                    ({documents.length} 个文件)
                  </span>
                </CardTitle>
                <Button
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadMutation.isPending}
                >
                  <Upload size={14} />
                  {uploadMutation.isPending ? '上传中...' : '上传文件'}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <AudioMaterial key={accountId} disabled={uploadMutation.isPending} save={file=>uploadMutation.mutateAsync(file)} />
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.pdf,.xlsx,.pptx,.txt,.md,.png,.jpg,.jpeg,.gif"
                className="hidden"
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  handleFileSelect(e.target.files)
                }
              />

              {/* 拖拽上传区 */}
              <div
                className={`border-dashed border-2 rounded-lg p-8 text-center cursor-pointer transition-colors ${
                  isDragOver
                    ? 'border-primary bg-primary/5'
                    : 'border-border/50 hover:border-border hover:bg-muted/20'
                }`}
                onClick={() => fileInputRef.current?.click()}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
              >
                <Upload
                  size={32}
                  className={`mx-auto mb-3 ${
                    isDragOver ? 'text-primary' : 'text-muted-foreground'
                  }`}
                />
                <div className="text-sm text-foreground font-medium">
                  拖拽文件到此处，或点击上传
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  支持格式：Word / PDF / Excel / PPT / TXT / MD / 图片（20MB以内）
                </div>
              </div>

              {/* 文件列表 */}
              {docsLoading ? (
                <div className="text-center text-muted-foreground py-8 text-sm">
                  加载中...
                </div>
              ) : documents.length === 0 ? (
                <div className="text-center text-muted-foreground py-8 text-sm">
                  暂无上传文件
                </div>
              ) : (
                <div className="rounded-md border border-border overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>文件名</TableHead>
                        <TableHead className="w-20">类型</TableHead>
                        <TableHead className="w-24">大小</TableHead>
                        <TableHead className="w-24">解析状态</TableHead>
                        <TableHead className="w-40">上传时间</TableHead>
                        <TableHead className="w-20 text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {documents.map((doc: AccountDocument) => (
                        <TableRow key={doc.id}>
                          <TableCell className="font-medium break-words whitespace-normal">
                            {doc.fileName}
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="text-[11px]">
                              {getFileTypeName(getExtFromFileName(doc.fileName))}
                            </Badge>
                          </TableCell>
                          <TableCell>{formatFileSize(doc.fileSize)}</TableCell>
                          <TableCell>
                            <Badge
                              variant={getParseStatusVariant(doc.parseStatus)}
                              className="text-[11px]"
                            >
                              {getParseStatusLabel(doc.parseStatus)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-muted-foreground text-xs">
                            {formatDateTime(doc.createdAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteDoc(doc)}
                              disabled={deleteDocMutation.isPending}
                              aria-label={`删除 ${doc.fileName}`}
                              className="text-destructive hover:text-destructive"
                            >
                              <Trash2 size={14} />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3：账号知识库 */}
        <TabsContent value="knowledge" className="space-y-4 mt-0">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Sparkles size={18} className="text-primary" />
                账号知识库
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* 状态行 */}
              <div className="flex items-center gap-4 text-sm">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Clock size={14} />
                  <span>
                    最后更新：
                    {kbMutation.data
                      ? '刚刚'
                      : account.kbUpdatedAt
                        ? formatDateTime(account.kbUpdatedAt)
                        : '尚未生成'}
                  </span>
                </div>
              </div>

              {/* 主按钮 */}
              <div className="flex items-center gap-3 flex-wrap">
                <Button
                  onClick={handleGenerateKb}
                  disabled={kbMutation.isPending}
                  className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 border-0"
                >
                  <Sparkles size={16} />
                  {kbMutation.isPending ? '正在生成总结...' : '一键总结整理'}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                基于账号档案信息 + 已上传资料文件，AI 自动整理成结构化知识库
              </p>


              {/* 摘要内容 */}
              {kbSummary && (
                <div className="space-y-4 pt-4 border-t border-border">
                  {/* 账号概览 */}
                  <div className="p-4 rounded-lg bg-muted/20 border border-border/50">
                    <h3 className="text-[15px] font-semibold text-foreground mb-2 flex items-center gap-2">
                      <FileText size={16} className="text-primary" />
                      账号概览
                    </h3>
                    <p className="text-sm text-foreground/90 break-words whitespace-pre-wrap">
                      {kbSummary.overview || '暂无'}
                    </p>
                  </div>

                  {/* 定位与人设 */}
                  <div className="p-4 rounded-lg bg-muted/20 border border-border/50">
                    <h3 className="text-[15px] font-semibold text-foreground mb-2 flex items-center gap-2">
                      <User size={16} className="text-primary" />
                      定位与人设
                    </h3>
                    <p className="text-sm text-foreground/90 break-words whitespace-pre-wrap">
                      {kbSummary.positioning || '暂无'}
                    </p>
                  </div>

                  {/* 受众与内容偏好 */}
                  <div className="p-4 rounded-lg bg-muted/20 border border-border/50">
                    <h3 className="text-[15px] font-semibold text-foreground mb-2 flex items-center gap-2">
                      <Users size={16} className="text-primary" />
                      受众与内容偏好
                    </h3>
                    <p className="text-sm text-foreground/90 break-words whitespace-pre-wrap">
                      {kbSummary.audience || '暂无'}
                    </p>
                  </div>

                  {/* 目标与KPI */}
                  <div className="p-4 rounded-lg bg-muted/20 border border-border/50">
                    <h3 className="text-[15px] font-semibold text-foreground mb-2 flex items-center gap-2">
                      <TrendingUp size={16} className="text-primary" />
                      目标与KPI
                    </h3>
                    <p className="text-sm text-foreground/90 break-words whitespace-pre-wrap">
                      {kbSummary.goals || '暂无'}
                    </p>
                  </div>

                  {/* 合规禁忌 */}
                  <div className="p-4 rounded-lg bg-muted/20 border border-border/50">
                    <h3 className="text-[15px] font-semibold text-foreground mb-2 flex items-center gap-2">
                      <ShieldAlert size={16} className="text-destructive" />
                      合规禁忌
                    </h3>
                    <p className="text-sm text-foreground/90 break-words whitespace-pre-wrap">
                      {kbSummary.compliance || '暂无'}
                    </p>
                  </div>

                  {/* 待补充项 */}
                  <div className="p-4 rounded-lg bg-muted/20 border border-border/50">
                    <h3 className="text-[15px] font-semibold text-foreground mb-3 flex items-center gap-2">
                      <ListTodo size={16} className="text-primary" />
                      待补充项
                    </h3>
                    {kbSummary.todoList && kbSummary.todoList.length > 0 ? (
                      <ul className="space-y-2">
                        {kbSummary.todoList.map((todo, idx: number) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-sm text-foreground/90"
                          >
                            <Circle
                              size={14}
                              className="mt-1 flex-shrink-0 text-primary"
                            />
                            <span className="break-words">
                              {todo.item}
                              {todo.priority && (
                                <span className="text-xs text-muted-foreground ml-2">
                                  （{todo.priority}）
                                </span>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground">暂无</p>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 编辑弹窗 */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>编辑账号档案</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* 基本信息 */}
            <div className="space-y-2">
              <div className="text-sm font-medium text-foreground">
                基本信息
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>
                    账号名称 <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    value={editForm.accountName}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      updateField('accountName', e.target.value)
                    }
                    placeholder="请输入账号名称"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <AccountPlatformSelect value={editForm.platforms} onChange={value => updateField('platforms', value)} />
                </div>
                <div className="space-y-2">
                  <Label>变现方式</Label>
                  <Select
                    value={editForm.monetizationType}
                    onValueChange={(v: string) =>
                      updateField('monetizationType', v as MonetizationType)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="选择变现方式" />
                    </SelectTrigger>
                    <SelectContent>
                      {MONETIZATION_TYPES.map((t: MonetizationType) => (
                        <SelectItem key={t} value={t}>
                          {MONETIZATION_TYPE_LABELS[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>当前粉丝量</Label>
                  <Input
                    type="number"
                    value={String(editForm.currentFollowers)}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      updateField(
                        'currentFollowers',
                        Number(e.target.value) || 0,
                      )
                    }
                    placeholder="粉丝数量"
                  />
                </div>
                <div className="space-y-2">
                  <Label>更新频率</Label>
                  <Input
                    value={editForm.updateFrequency}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      updateField('updateFrequency', e.target.value)
                    }
                    placeholder="如：每周3更、日更等"
                  />
                </div>
              </div>
            </div>

            {/* 定位与内容 */}
            <div className="space-y-2">
              <div className="text-sm font-medium text-foreground">
                定位与内容
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 md:col-span-2">
                  <Label>账号定位</Label>
                  <Textarea
                    value={editForm.accountPositioning}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('accountPositioning', e.target.value)
                    }
                    placeholder="账号的核心定位与差异化"
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>内容垂类</Label>
                  <Input
                    value={editForm.contentCategory}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      updateField('contentCategory', e.target.value)
                    }
                    placeholder="如：美妆、美食、知识等"
                  />
                </div>
                <div className="space-y-2">
                  <Label>内容类型侧重</Label>
                  <Input
                    value={editForm.contentTypeFocus}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      updateField('contentTypeFocus', e.target.value)
                    }
                    placeholder="口播/图文/混剪/直播等"
                  />
                </div>
                <div className="space-y-2">
                  <Label>人设风格</Label>
                  <Input
                    value={editForm.personaStyle}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      updateField('personaStyle', e.target.value)
                    }
                    placeholder="账号人设与内容风格"
                  />
                </div>
                <div className="space-y-2">
                  <Label>竞品账号</Label>
                  <Input
                    value={editForm.competitorAccounts}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      updateField('competitorAccounts', e.target.value)
                    }
                    placeholder="同赛道对标账号"
                  />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label>历史爆款</Label>
                  <Textarea
                    value={editForm.historicalHits}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('historicalHits', e.target.value)
                    }
                    placeholder="历史爆款内容盘点"
                    rows={2}
                  />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label>差异化特点与信任背书</Label>
                  <Textarea
                    value={editForm.differentiation}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('differentiation', e.target.value)
                    }
                    placeholder="账号与同赛道相比的差异化特点、信任背书（资质、案例、经历等）"
                    rows={3}
                  />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label>平台适配与平台运营策略</Label>
                  <Textarea
                    value={editForm.platformStrategy}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('platformStrategy', e.target.value)
                    }
                    placeholder="不同平台的表达与运营侧重点，例如【抖音】…【视频号】…"
                    rows={3}
                  />
                </div>
              </div>
            </div>

            {/* 受众与目标 */}
            <div className="space-y-2">
              <div className="text-sm font-medium text-foreground">
                受众与目标
              </div>
              <div className="space-y-2">
                <div className="space-y-2">
                  <Label>目标人群</Label>
                  <Textarea
                    value={editForm.targetAudience}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('targetAudience', e.target.value)
                    }
                    placeholder="目标受众画像描述"
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>近期推广目标</Label>
                  <Textarea
                    value={editForm.recentPromotionGoals}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('recentPromotionGoals', e.target.value)
                    }
                    placeholder="近期推广目标"
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>目标结果</Label>
                  <Textarea
                    value={editForm.targetResult}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('targetResult', e.target.value)
                    }
                    placeholder="希望达成的具体目标"
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>客户想法与偏好</Label>
                  <Textarea
                    value={editForm.clientThoughts}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('clientThoughts', e.target.value)
                    }
                    placeholder="客户的想法、偏好、对内容风格的倾向等"
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>合规禁忌</Label>
                  <Textarea
                    value={editForm.complianceTaboos}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('complianceTaboos', e.target.value)
                    }
                    placeholder="行业合规要求及内容禁忌"
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>商业转化目标及引导方式</Label>
                  <Textarea
                    value={editForm.conversionGuide}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('conversionGuide', e.target.value)
                    }
                    placeholder="商业转化目标、转化路径与内容中的引导方式"
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>出镜与配合边界</Label>
                  <Textarea
                    value={editForm.appearanceBoundary}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('appearanceBoundary', e.target.value)
                    }
                    placeholder="人物出镜方式与配合边界，例如是否露脸、可拍摄的场景与限制"
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>竞争与趋势</Label>
                  <Textarea
                    value={editForm.competitionTrend}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('competitionTrend', e.target.value)
                    }
                    placeholder="赛道竞争情况与内容趋势判断"
                    rows={2}
                  />
                </div>
              </div>
            </div>

            {/* 关联人物志（仅同客户人物可选；同一人物可关联同客户多个账号） */}
            <div className="space-y-2">
              <div className="text-sm font-medium text-foreground">关联人物志</div>
              {!account?.clientId ? (
                <p className="text-xs text-muted-foreground">账号尚未归属客户，请先设置所属客户后再关联人物志。</p>
              ) : sameClientPersonas.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  该客户下暂无人物志，请到客户项目详情页的「人物志」入口新建。
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {sameClientPersonas.map((p) => {
                      const checked = (editForm.personaIds ?? []).includes(p.id);
                      return (
                        <label key={p.id} className="flex items-start gap-2 rounded-md border border-border p-2 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={checked}
                            onChange={(e) => {
                              const cur = new Set(editForm.personaIds ?? []);
                              if (e.target.checked) cur.add(p.id); else cur.delete(p.id);
                              const nextIds = Array.from(cur);
                              setEditForm((prev) => ({
                                ...prev,
                                personaIds: nextIds,
                                primaryPersonaId: prev.primaryPersonaId && nextIds.includes(prev.primaryPersonaId)
                                  ? prev.primaryPersonaId
                                  : null,
                              }));
                            }}
                          />
                          <span>
                            <span className="font-medium">{p.name}</span>
                            {p.role ? <span className="text-xs text-muted-foreground ml-1">（{p.role}）</span> : null}
                            {p.positioning ? (
                              <span className="block text-xs text-muted-foreground line-clamp-2">{p.positioning}</span>
                            ) : null}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {(editForm.personaIds ?? []).length > 0 && (
                    <div className="space-y-1">
                      <Label>主要出镜人物</Label>
                      <Select
                        value={editForm.primaryPersonaId ?? '__auto__'}
                        onValueChange={(v: string) =>
                          updateField('primaryPersonaId', v === '__auto__' ? null : v)
                        }
                      >
                        <SelectTrigger><SelectValue placeholder="请选择主要出镜人物" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__auto__">默认（关联列表中的第一位）</SelectItem>
                          {sameClientPersonas
                            .filter((p) => (editForm.personaIds ?? []).includes(p.id))
                            .map((p) => (
                              <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        主要出镜人物会以其口吻参与脚本创作；其余关联人物只作对比视角或配角，不混用口吻。
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 其他 */}
            <div className="space-y-2">
              <div className="text-sm font-medium text-foreground">其他</div>
              <div className="space-y-2">
                <div className="space-y-2">
                  <Label>AI 选题建议</Label>
                  <Textarea
                    value={editForm.aiTopicSuggestions}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('aiTopicSuggestions', e.target.value)
                    }
                    placeholder="AI 生成的选题方向建议"
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>备注</Label>
                  <Textarea
                    value={editForm.remark}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      updateField('remark', e.target.value)
                    }
                    placeholder="其他补充信息"
                    rows={2}
                  />
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditDialogOpen(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? '保存中...' : '保存'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

interface InfoItemProps {
  label: string;
  value: string | number | undefined;
  full?: boolean;
}

function InfoItem({ label, value, full }: InfoItemProps) {
  return (
    <div
      className={`p-3 rounded-lg bg-muted/30 border border-border/50 ${
        full ? '' : ''
      }`}
    >
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      <div className="text-sm text-foreground break-words whitespace-pre-wrap">
        {value !== undefined && value !== null && value !== ''
          ? String(value)
          : '-'}
      </div>
    </div>
  );
}

export default AccountDetailPage;
