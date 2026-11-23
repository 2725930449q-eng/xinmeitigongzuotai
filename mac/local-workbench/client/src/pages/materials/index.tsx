import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Search,
  Eye,
  Edit3,
  Trash2,
  Image as ImageIcon,
  Video,
  Music,
  FileText,
  Folder,
  Play,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardContent,
} from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import {
  Dialog,
  DialogContent,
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
import * as materialsApi from '@client/src/api/materials';
import * as accountsApi from '@client/src/api/accounts';
import * as scriptsApi from '@client/src/api/scripts';
import type {
  Material,
  MaterialType,
  Account,
  Script,
} from '@shared/api.interface';
import {
  MATERIAL_TYPES,
  MATERIAL_TYPE_LABELS,
} from '@shared/api.interface';
import { Image } from '@client/src/components/ui/image';

// ========== 颜色映射 ==========

const typeColorMap: Record<MaterialType, string> = {
  image: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  video: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  audio: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  text: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
  other: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
};

const typeIconMap: Record<MaterialType, React.ReactNode> = {
  image: <ImageIcon size={32} />,
  video: <Video size={32} />,
  audio: <Music size={32} />,
  text: <FileText size={32} />,
  other: <Folder size={32} />,
};

type MaterialStatus = Material['status'];

const MATERIAL_STATUS_LABELS: Record<MaterialStatus, string> = {
  pending: '待审核',
  ready: '已通过',
  in_use: '使用中',
  archived: '已归档',
};

const statusColorMap: Record<MaterialStatus, string> = {
  pending: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30',
  ready: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  in_use: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  archived: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
};

const statusOptions: MaterialStatus[] = ['pending', 'ready', 'in_use', 'archived'];

// ========== 主组件 ==========

const MaterialsPage: React.FC = () => {
  const queryClient = useQueryClient();

  // 筛选状态
  const [accountId, setAccountId] = useState<string>('');
  const [type, setType] = useState<string>('');
  const [status, setStatus] = useState<string>('');
  const [keyword, setKeyword] = useState<string>('');

  // 弹窗状态
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<Material | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingMaterialId, setDeletingMaterialId] = useState<string | null>(null);
  const [previewMaterial, setPreviewMaterial] = useState<Material | null>(null);

  // 表单状态
  const [formAccountId, setFormAccountId] = useState('');
  const [formTopicId, setFormTopicId] = useState('');
  const [formScriptId, setFormScriptId] = useState('');
  const [formName, setFormName] = useState('');
  const [formType, setFormType] = useState<MaterialType>('image');
  const [formUrl, setFormUrl] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formStatus, setFormStatus] = useState<MaterialStatus>('pending');

  // 查询
  const { data: materialsData, isLoading: materialsLoading } = useQuery({
    queryKey: ['materials', { accountId, type, status, keyword }],
    queryFn: () =>
      materialsApi.getList({
        accountId: accountId || undefined,
        type: type || undefined,
        status: status || undefined,
        keyword: keyword || undefined,
        pageSize: 100,
      }),
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.getList({ pageSize: 100 }),
  });

  const { data: scriptsData } = useQuery({
    queryKey: ['scripts'],
    queryFn: () => scriptsApi.getList({ pageSize: 100 }),
  });

  const accounts: Account[] = accountsData?.items ?? [];
  const scripts: Script[] = scriptsData?.items ?? [];
  const materials: Material[] = materialsData?.items ?? [];

  // 根据账号过滤脚本选项
  const filteredScripts: Script[] = useMemo(() => {
    if (!formAccountId) return scripts;
    return scripts.filter((s: Script) => s.accountId === formAccountId);
  }, [scripts, formAccountId]);

  // Mutations
  const createMutation = useMutation({
    mutationFn: (data: materialsApi.MaterialCreateRequest) =>
      materialsApi.create(data),
    onSuccess: () => {
      toast.success('素材创建成功');
      setEditDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['materials'] });
    },
    onError: () => {
      toast.error('素材创建失败');
    },
    retry: false,
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; data: materialsApi.MaterialUpdateRequest }) =>
      materialsApi.update(data.id, data.data),
    onSuccess: () => {
      toast.success('素材更新成功');
      setEditDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['materials'] });
    },
    onError: () => {
      toast.error('素材更新失败');
    },
    retry: false,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => materialsApi.remove(id),
    onSuccess: () => {
      toast.success('素材删除成功');
      setDeleteDialogOpen(false);
      setDeletingMaterialId(null);
      queryClient.invalidateQueries({ queryKey: ['materials'] });
    },
    onError: () => {
      toast.error('素材删除失败');
    },
    retry: false,
  });

  const resetForm = () => {
    setFormAccountId('');
    setFormTopicId('');
    setFormScriptId('');
    setFormName('');
    setFormType('image');
    setFormUrl('');
    setFormDescription('');
    setFormStatus('pending');
    setEditingMaterial(null);
  };

  const openCreateDialog = () => {
    resetForm();
    setEditDialogOpen(true);
  };

  const openEditDialog = (material: Material) => {
    setEditingMaterial(material);
    setFormAccountId(material.accountId);
    setFormTopicId(material.topicId ?? '');
    setFormScriptId(material.scriptId ?? '');
    setFormName(material.name);
    setFormType(material.type);
    setFormUrl(material.url ?? '');
    setFormDescription(material.description ?? '');
    setFormStatus(material.status);
    setEditDialogOpen(true);
  };

  const handleSubmit = () => {
    if (!formAccountId) {
      toast.error('请选择所属账号');
      return;
    }
    if (!formName.trim()) {
      toast.error('请输入素材名称');
      return;
    }

    const payload: materialsApi.MaterialCreateRequest = {
      accountId: formAccountId,
      topicId: formTopicId || undefined,
      scriptId: formScriptId || undefined,
      name: formName.trim(),
      type: formType,
      url: formUrl || undefined,
      description: formDescription || undefined,
      status: formStatus,
    };

    if (editingMaterial) {
      updateMutation.mutate({ id: editingMaterial.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const handleDelete = (id: string) => {
    setDeletingMaterialId(id);
    setDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (deletingMaterialId) {
      deleteMutation.mutate(deletingMaterialId);
    }
  };

  const handlePreview = (material: Material) => {
    setPreviewMaterial(material);
  };

  const getScriptTitle = (scriptId?: string): string => {
    if (!scriptId) return '';
    const script = scripts.find((s: Script) => s.id === scriptId);
    return script?.title ?? '';
  };

  // 渲染缩略图
  const renderThumbnail = (material: Material) => {
    if (material.type === 'image' && material.url) {
      return (
        <Image
          src={material.url}
          alt={material.name}
          className="w-full h-40 object-cover"
          onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
            const target = e.currentTarget;
            target.style.display = 'none';
            const parent = target.parentElement;
            if (parent) {
              const fallback = parent.querySelector(
                '[data-fallback="true"]',
              ) as HTMLElement | null;
              if (fallback) fallback.style.display = 'flex';
            }
          }}
        />
      );
    }
    if (material.type === 'video' && material.url) {
      return (
        <div className="relative w-full h-40 bg-slate-800/50 flex items-center justify-center">
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-14 h-14 rounded-full bg-black/50 flex items-center justify-center backdrop-blur-sm border border-white/10">
              <Play size={24} className="text-white ml-1" fill="white" />
            </div>
          </div>
          <div
            data-fallback="true"
            className="absolute inset-0 flex items-center justify-center text-purple-400"
          >
            {typeIconMap[material.type]}
          </div>
        </div>
      );
    }
    return (
      <div className="w-full h-40 flex items-center justify-center text-muted-foreground bg-slate-800/50">
        {typeIconMap[material.type]}
      </div>
    );
  };

  const isSubmitting = createMutation.isPending || updateMutation.isPending;
  const isDeleting = deleteMutation.isPending;

  return (
    <div className="p-6 space-y-6">
      {/* 页面标题 */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[28px] font-bold text-foreground">素材管理</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            素材清单登记与状态跟踪
          </p>
        </div>
      </div>

      {/* 顶部工具栏 */}
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-5">
          {/* 账号筛选 */}
          <div className="flex items-center gap-2">
            <Label className="text-sm text-muted-foreground whitespace-nowrap">
              账号
            </Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger className="w-[140px]">
                <SelectValue placeholder="全部账号" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((account: Account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {account.accountName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 类型筛选 */}
          <div className="flex items-center gap-2">
            <Label className="text-sm text-muted-foreground whitespace-nowrap">
              类型
            </Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="w-[120px]">
                <SelectValue placeholder="全部类型" />
              </SelectTrigger>
              <SelectContent>
                {MATERIAL_TYPES.map((t: MaterialType) => (
                  <SelectItem key={t} value={t}>
                    {MATERIAL_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 状态筛选 */}
          <div className="flex items-center gap-2">
            <Label className="text-sm text-muted-foreground whitespace-nowrap">
              状态
            </Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-[120px]">
                <SelectValue placeholder="全部状态" />
              </SelectTrigger>
              <SelectContent>
                {statusOptions.map((s: MaterialStatus) => (
                  <SelectItem key={s} value={s}>
                    {MATERIAL_STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 搜索框 */}
          <div className="flex-1 flex items-center gap-2 min-w-[200px]">
            <Label className="text-sm text-muted-foreground whitespace-nowrap">
              搜索
            </Label>
            <div className="relative flex-1 max-w-md">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                placeholder="按名称搜索..."
                value={keyword}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setKeyword(e.target.value)
                }
                className="pl-9"
              />
            </div>
          </div>

          {/* 新增按钮 */}
          <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={openCreateDialog}>
                <Plus size={16} />
                新增素材
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[520px]">
              <DialogHeader>
                <DialogTitle>
                  {editingMaterial ? '编辑素材' : '新增素材'}
                </DialogTitle>
              </DialogHeader>
              <div className="grid grid-cols-2 gap-4 py-2">
                <div className="space-y-2">
                  <Label>所属账号 <span className="text-destructive">*</span></Label>
                  <Select
                    value={formAccountId}
                    onValueChange={(val: string) => {
                      setFormAccountId(val);
                      setFormScriptId('');
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="请选择账号" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((account: Account) => (
                        <SelectItem key={account.id} value={account.id}>
                          {account.accountName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>素材名称 <span className="text-destructive">*</span></Label>
                  <Input
                    value={formName}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setFormName(e.target.value)
                    }
                    placeholder="请输入素材名称"
                  />
                </div>
                <div className="space-y-2">
                  <Label>关联选题</Label>
                  <Select value={formTopicId} onValueChange={setFormTopicId}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="可选" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">无</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>关联脚本</Label>
                  <Select value={formScriptId} onValueChange={setFormScriptId}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="可选" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">无</SelectItem>
                      {filteredScripts.map((script: Script) => (
                        <SelectItem key={script.id} value={script.id}>
                          {script.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>类型</Label>
                  <Select
                    value={formType}
                    onValueChange={(val: string) =>
                      setFormType(val as MaterialType)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MATERIAL_TYPES.map((t: MaterialType) => (
                        <SelectItem key={t} value={t}>
                          {MATERIAL_TYPE_LABELS[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>状态</Label>
                  <Select
                    value={formStatus}
                    onValueChange={(val: string) =>
                      setFormStatus(val as MaterialStatus)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {statusOptions.map((s: MaterialStatus) => (
                        <SelectItem key={s} value={s}>
                          {MATERIAL_STATUS_LABELS[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 col-span-2">
                  <Label>素材链接</Label>
                  <Input
                    value={formUrl}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setFormUrl(e.target.value)
                    }
                    placeholder="请输入素材URL"
                  />
                </div>
                <div className="space-y-2 col-span-2">
                  <Label>描述</Label>
                  <Textarea
                    value={formDescription}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      setFormDescription(e.target.value)
                    }
                    placeholder="请输入素材描述"
                    rows={3}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => setEditDialogOpen(false)}
                >
                  取消
                </Button>
                <Button onClick={handleSubmit} disabled={isSubmitting}>
                  {isSubmitting && <Loader2 size={16} className="animate-spin" />}
                  {editingMaterial ? '保存修改' : '创建素材'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardContent>
      </Card>

      {/* 素材网格 */}
      {materialsLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 size={32} className="animate-spin text-primary" />
        </div>
      ) : materials.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-muted-foreground">
            <Folder size={48} className="mb-3 opacity-50" />
            <p>暂无素材</p>
          </CardContent>
        </Card>
      ) : (
        <div
          className="grid gap-4"
          style={{
            gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
          }}
          data-ai-section-type="card-list"
        >
          {materials.map((material: Material) => (
            <Card
              key={material.id}
              className="group overflow-hidden hover-elevate transition-all duration-300 hover:-translate-y-0.5"
            >
              {/* 缩略图区域 */}
              <div className="relative overflow-hidden">
                {renderThumbnail(material)}
                {/* hover 操作遮罩 */}
                <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center gap-2">
                  <Button
                    size="icon"
                    variant="secondary"
                    onClick={() => handlePreview(material)}
                    aria-label="预览"
                  >
                    <Eye size={16} />
                  </Button>
                  <Button
                    size="icon"
                    variant="secondary"
                    onClick={() => openEditDialog(material)}
                    aria-label="编辑"
                  >
                    <Edit3 size={16} />
                  </Button>
                  <Button
                    size="icon"
                    variant="destructive"
                    onClick={() => handleDelete(material.id)}
                    aria-label="删除"
                  >
                    <Trash2 size={16} />
                  </Button>
                </div>
              </div>
              {/* 底部信息 */}
              <div className="p-4 space-y-2">
                <h3
                  className="font-medium text-sm text-foreground truncate"
                  title={material.name}
                >
                  {material.name}
                </h3>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    variant="outline"
                    className={typeColorMap[material.type]}
                  >
                    {MATERIAL_TYPE_LABELS[material.type]}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={statusColorMap[material.status]}
                  >
                    {MATERIAL_STATUS_LABELS[material.status]}
                  </Badge>
                </div>
                {material.scriptId && (
                  <p className="text-xs text-muted-foreground truncate">
                    关联脚本：{getScriptTitle(material.scriptId)}
                  </p>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* 预览弹窗 */}
      <Dialog
        open={!!previewMaterial}
        onOpenChange={(open: boolean) => {
          if (!open) setPreviewMaterial(null);
        }}
      >
        <DialogContent className="sm:max-w-[600px]">
          {previewMaterial && (
            <>
              <DialogHeader>
                <DialogTitle>{previewMaterial.name}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="bg-slate-800/50 rounded-md overflow-hidden flex items-center justify-center min-h-[240px]">
                  {previewMaterial.type === 'image' && previewMaterial.url ? (
                    <Image
                      src={previewMaterial.url}
                      alt={previewMaterial.name}
                      className="max-w-full max-h-[400px] object-contain"
                    />
                  ) : previewMaterial.type === 'video' ? (
                    <div className="flex flex-col items-center gap-3 text-purple-400 py-8">
                      <Video size={64} />
                      <p className="text-sm text-muted-foreground">
                        视频素材（{previewMaterial.url ?? '未设置链接'}）
                      </p>
                    </div>
                  ) : previewMaterial.type === 'audio' ? (
                    <div className="flex flex-col items-center gap-3 text-emerald-400 py-8">
                      <Music size={64} />
                      <p className="text-sm text-muted-foreground">
                        音频素材（{previewMaterial.url ?? '未设置链接'}）
                      </p>
                    </div>
                  ) : previewMaterial.type === 'text' ? (
                    <div className="flex flex-col items-center gap-3 text-orange-400 py-8 w-full px-4">
                      <FileText size={64} />
                      <p className="text-sm text-muted-foreground">文案素材</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3 text-slate-400 py-8">
                      <Folder size={64} />
                      <p className="text-sm text-muted-foreground">其他素材</p>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className={typeColorMap[previewMaterial.type]}
                  >
                    {MATERIAL_TYPE_LABELS[previewMaterial.type]}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={statusColorMap[previewMaterial.status]}
                  >
                    {MATERIAL_STATUS_LABELS[previewMaterial.status]}
                  </Badge>
                </div>
                {previewMaterial.description && (
                  <p className="text-sm text-muted-foreground">
                    {previewMaterial.description}
                  </p>
                )}
                {previewMaterial.url && (
                  <p className="text-xs text-muted-foreground break-all">
                    链接：{previewMaterial.url}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => setPreviewMaterial(null)}
                >
                  关闭
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* 删除确认弹窗 */}
      <AlertDialog
        open={deleteDialogOpen}
        onOpenChange={(open: boolean) => {
          if (!open) setDeleteDialogOpen(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>
              删除后不可恢复，确定要删除这个素材吗？
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
              disabled={isDeleting}
            >
              {isDeleting && <Loader2 size={16} className="animate-spin" />}
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default MaterialsPage;
