import React, { useRef, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { extractErrorMessage } from '@client/src/utils/error-message';
import {
  ArrowLeft,
  Pencil,
  Upload,
  Trash2,
  FileText,
  Sparkles,
  CheckCircle2,
  Clock,
  Circle,
  UploadCloud,
  Users,
  Target,
  Lightbulb,
  ShieldAlert,
  ListTodo,
  User,
  Hash,
  TrendingUp,
  Megaphone,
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
  syncKbToFeishu,
} from '@client/src/api/accounts';
import {
  MONETIZATION_TYPES,
  MONETIZATION_TYPE_LABELS,
} from '@shared/api.interface';
import type {
  Account,
  AccountCreateRequest,
  AccountDocument,
  AccountKbSummary,
  MonetizationType,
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
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editForm, setEditForm] = useState<AccountEditForm>(emptyForm);
  const [isDragOver, setIsDragOver] = useState(false);

  const accountId = id || '';

  const { data: account, isLoading: accountLoading } = useQuery({
    queryKey: ['account-detail', accountId],
    queryFn: () => getById(accountId),
    enabled: !!accountId,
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

  const syncMutation = useMutation({
    mutationFn: () => syncKbToFeishu(accountId),
    retry: false,
    onSuccess: (data) => {
      if (data.success) {
        toast.success(data.message || '同步成功');
      } else {
        toast.error(data.message || '同步失败');
      }
      queryClient.invalidateQueries({ queryKey: ['account-detail', accountId] });
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '同步失败'));
    },
  });

  const kbSummary: AccountKbSummary | null =
    kbMutation.data?.summary ?? account?.kbSummary ?? null;
  const kbSynced = account?.kbSynced ?? false;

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
    updateMutation.mutate(editForm);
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
        <div className="flex items-center gap-3">
          {kbSynced ? (
            <Badge
              variant="secondary"
              className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30"
            >
              <CheckCircle2 size={12} className="mr-1" />
              已沉淀
            </Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              <Clock size={12} className="mr-1" />
              未沉淀
            </Badge>
          )}
          <Button
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isPending || !kbSummary}
            variant="outline"
            className="border-emerald-600/50 text-emerald-400 hover:bg-emerald-600/10 hover:text-emerald-300"
          >
            <UploadCloud size={16} />
            {syncMutation.isPending ? '同步中...' : '同步飞书'}
          </Button>
        </div>
      </div>

      {/* Tab 导航 */}
      <Tabs defaultValue="profile" className="w-full">
        <TabsList className="mb-2">
          <TabsTrigger value="profile">账号档案</TabsTrigger>
          <TabsTrigger value="documents">资料文件</TabsTrigger>
          <TabsTrigger value="knowledge">账号知识库</TabsTrigger>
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
              <InfoItem label="合规禁忌" value={account.complianceTaboos} full />
            </CardContent>
          </Card>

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
                <div className="flex items-center gap-2">
                  {kbSynced ? (
                    <>
                      <CheckCircle2 size={14} className="text-emerald-500" />
                      <span className="text-emerald-500">已沉淀</span>
                    </>
                  ) : (
                    <>
                      <Clock size={14} className="text-muted-foreground" />
                      <span className="text-muted-foreground">未沉淀</span>
                    </>
                  )}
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
                <Button
                  onClick={() => syncMutation.mutate()}
                  disabled={syncMutation.isPending || !kbSummary}
                  variant="outline"
                  className="border-emerald-600/50 text-emerald-400 hover:bg-emerald-600/10 hover:text-emerald-300"
                >
                  <UploadCloud size={16} />
                  {syncMutation.isPending ? '正在同步...' : '同步到飞书'}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                基于账号档案信息 + 已上传资料文件，AI 自动整理成结构化知识库，可同步到飞书多维表格
              </p>

              {/* 同步结果展示 */}
              {syncMutation.data && (
                <div className="p-4 rounded-lg bg-muted/30 border border-border/50 space-y-2">
                  <div className="text-sm font-medium">
                    {syncMutation.data.success
                      ? '同步成功'
                      : '同步失败'}
                    {syncMutation.data.status === 'created' && '（新建记录）'}
                    {syncMutation.data.status === 'updated' && '（更新记录）'}
                  </div>
                  {syncMutation.data.uploadedFiles &&
                    syncMutation.data.uploadedFiles.length > 0 && (
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          已上传文件：
                        </div>
                        <ul className="text-xs text-foreground/80 space-y-0.5">
                          {syncMutation.data.uploadedFiles.map(
                            (f: string, idx: number) => (
                              <li key={idx}>✓ {f}</li>
                            ),
                          )}
                        </ul>
                      </div>
                    )}
                  {syncMutation.data.failedFiles &&
                    syncMutation.data.failedFiles.length > 0 && (
                      <div>
                        <div className="text-xs text-destructive mb-1">
                          失败文件：
                        </div>
                        <ul className="text-xs text-destructive/80 space-y-0.5">
                          {syncMutation.data.failedFiles.map(
                            (
                              f: { fileName: string; error: string },
                              idx: number,
                            ) => (
                              <li key={idx}>
                                ✗ {f.fileName}：{f.error}
                              </li>
                            ),
                          )}
                        </ul>
                      </div>
                    )}
                  {syncMutation.data.skippedFiles &&
                    syncMutation.data.skippedFiles.length > 0 && (
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          跳过文件：
                        </div>
                        <ul className="text-xs text-muted-foreground space-y-0.5">
                          {syncMutation.data.skippedFiles.map(
                            (f: string, idx: number) => (
                              <li key={idx}>— {f}</li>
                            ),
                          )}
                        </ul>
                      </div>
                    )}
                </div>
              )}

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
              </div>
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
