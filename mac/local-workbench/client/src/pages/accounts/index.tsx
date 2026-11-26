import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { extractErrorMessage } from '@client/src/utils/error-message';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Users,
  Filter,
  LayoutGrid,
  List,
  ArrowUpRight,
  Hash,
} from 'lucide-react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Badge } from '@client/src/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@client/src/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@client/src/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Textarea } from '@client/src/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@client/src/components/ui/table';
import { Label } from '@client/src/components/ui/label';
import { getList, create, update, remove } from '@client/src/api/accounts';
import { getList as getClientList } from '@client/src/api/clients';
import {
  PLATFORMS,
  PLATFORM_LABELS,
  MONETIZATION_TYPES,
  MONETIZATION_TYPE_LABELS,
} from '@shared/api.interface';
import type {
  Account,
  Platform,
  MonetizationType,
  AccountCreateRequest,
  Client,
} from '@shared/api.interface';

const VIEW_STORAGE_KEY = 'accounts_view_mode';
type ViewMode = 'list' | 'card';

const platformColorMap: Record<Platform, string> = {
  douyin: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  shipinhao: 'bg-green-500/20 text-green-400 border-green-500/30',
  xiaohongshu: 'bg-red-500/20 text-red-400 border-red-500/30',
  bilibili: 'bg-pink-500/20 text-pink-400 border-pink-500/30',
};

const platformGradientMap: Record<Platform, string> = {
  douyin: 'from-blue-500/25 via-cyan-400/10 to-indigo-500/20',
  shipinhao: 'from-green-500/25 via-emerald-400/10 to-teal-500/20',
  xiaohongshu: 'from-red-500/25 via-rose-400/10 to-pink-500/20',
  bilibili: 'from-pink-500/25 via-fuchsia-400/10 to-purple-500/20',
};

const platformHoverGradientMap: Record<Platform, string> = {
  douyin: 'group-hover:from-blue-500/35 group-hover:via-cyan-400/15 group-hover:to-indigo-500/30',
  shipinhao: 'group-hover:from-green-500/35 group-hover:via-emerald-400/15 group-hover:to-teal-500/30',
  xiaohongshu: 'group-hover:from-red-500/35 group-hover:via-rose-400/15 group-hover:to-pink-500/30',
  bilibili: 'group-hover:from-pink-500/35 group-hover:via-fuchsia-400/15 group-hover:to-purple-500/30',
};

const platformGlowMap: Record<Platform, string> = {
  douyin: 'group-hover:shadow-[0_0_30px_-2px_rgba(59_130_246_0.35)]',
  shipinhao: 'group-hover:shadow-[0_0_30px_-2px_rgba(16_185_129_0.35)]',
  xiaohongshu: 'group-hover:shadow-[0_0_30px_-2px_rgba(239_68_68_0.35)]',
  bilibili: 'group-hover:shadow-[0_0_30px_-2px_rgba(236_72_153_0.35)]',
};

const formatNumber = (num: number): string =>
  num.toLocaleString('zh-CN');

const formatFollowers = (num: number): string => {
  if (num >= 10000) {
    return `${(num / 10000).toFixed(1)}w`;
  }
  return num.toLocaleString('zh-CN');
};

import { AccountPlatformSelect } from '@client/src/components/AccountPlatformSelect';
import { decodeAccountPlatforms } from '@shared/account-platforms';

const emptyForm: AccountCreateRequest = {
  accountName: '',
  platforms: [],
  monetizationType: 'ecommerce',
  accountPositioning: '',
  contentCategory: '',
  contentTypeFocus: '',
  targetAudience: '',
  currentFollowers: 0,
  updateFrequency: '',
  personaStyle: '',
  historicalHits: '',
  competitorAccounts: '',
  remark: '',
};

const AccountsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [form, setForm] = useState<AccountCreateRequest>(emptyForm);
  const [deleteTarget, setDeleteTarget] = useState<Account | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem(VIEW_STORAGE_KEY) : null;
    return saved === 'card' ? 'card' : 'list';
  });

  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  // 服务端分页 + 服务端搜索
  const { data, isLoading } = useQuery({
    queryKey: ['accounts', searchText, platformFilter, clientFilter],
    queryFn: () =>
      getList({
        page: 1,
        pageSize: 100,
        keyword: searchText.trim() || undefined,
        platform: platformFilter === 'all' ? undefined : platformFilter,
        clientId: clientFilter === 'all' ? undefined : clientFilter,
      }),
  });

  const { data: clientsData } = useQuery({
    queryKey: ['clients-all'],
    queryFn: () => getClientList({ page: 1, pageSize: 100 }),
  });

  const items = data?.items ?? [];
  const clientList: Client[] = clientsData?.items ?? [];

  const filteredItems = useMemo(() => {
    return items.filter((item: Account) => {
      const matchPlatform =
        platformFilter === 'all' || decodeAccountPlatforms(item.platforms ?? item.platform).some(platform => platform === platformFilter);
      const matchClient =
        clientFilter === 'all' || item.clientId === clientFilter;
      const matchSearch =
        searchText.trim() === '' ||
        item.accountName.toLowerCase().includes(searchText.toLowerCase());
      return matchPlatform && matchClient && matchSearch;
    });
  }, [items, platformFilter, clientFilter, searchText]);

  const createMutation = useMutation({
    mutationFn: create,
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      toast.success('账号创建成功');
      setDialogOpen(false);
      setForm(emptyForm);
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '创建失败'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<AccountCreateRequest> }) =>
      update(id, body),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      toast.success('账号更新成功');
      setDialogOpen(false);
      setEditingAccount(null);
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '更新失败'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: remove,
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      toast.success('账号已删除');
      setDeleteTarget(null);
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '删除失败'));
    },
  });

  const handleOpenCreate = () => {
    setEditingAccount(null);
    setForm(emptyForm);
    setDialogOpen(true);
  };

  const handleOpenEdit = (account: Account) => {
    setEditingAccount(account);
    setForm({
      accountName: account.accountName,
      platforms: decodeAccountPlatforms(account.platforms ?? account.platform),
      monetizationType: account.monetizationType,
      accountPositioning: account.accountPositioning,
      contentCategory: account.contentCategory,
      contentTypeFocus: account.contentTypeFocus,
      targetAudience: account.targetAudience,
      currentFollowers: account.currentFollowers,
      updateFrequency: account.updateFrequency,
      personaStyle: account.personaStyle,
      historicalHits: account.historicalHits,
      competitorAccounts: account.competitorAccounts,
      remark: account.remark,
      clientId: account.clientId,
    });
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.accountName.trim()) {
      toast.error('请输入账号名称');
      return;
    }
    if (!form.platforms?.length) { toast.error('请至少选择一个平台'); return; }
    if (editingAccount) {
      updateMutation.mutate({ id: editingAccount.id, body: form });
    } else {
      createMutation.mutate(form);
    }
  };

  const handleDelete = () => {
    if (deleteTarget) {
      deleteMutation.mutate(deleteTarget.id);
    }
  };

  const updateField = <K extends keyof AccountCreateRequest>(
    key: K,
    value: AccountCreateRequest[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="p-6 space-y-6">
      {/* 页面标题 */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-foreground">账号档案</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            管理所有运营账号的基础信息
          </p>
        </div>
        <Button onClick={handleOpenCreate}>
          <Plus size={16} />
          新增账号
        </Button>
      </div>

      {/* 筛选区 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <Filter size={16} className="text-muted-foreground" />
            <span className="text-sm text-muted-foreground">平台：</span>
          </div>
          <Select value={platformFilter} onValueChange={setPlatformFilter}>
            <SelectTrigger className="w-[160px]">
              <SelectValue placeholder="全部平台" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部平台</SelectItem>
              {PLATFORMS.map((p: Platform) => (
                <SelectItem key={p} value={p}>
                  {PLATFORM_LABELS[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">客户：</span>
          </div>
          <Select value={clientFilter} onValueChange={setClientFilter}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="全部客户" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部客户</SelectItem>
              {clientList.map((c: Client) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.clientName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative flex-1 min-w-[200px] max-w-md ml-auto">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              placeholder="按账号名称搜索"
              value={searchText}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(e.target.value)
              }
              className="pl-9"
            />
          </div>
        </CardContent>
      </Card>

      {/* 数据区 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <Users size={18} className="text-primary" />
              账号列表
              <span className="text-xs font-normal text-muted-foreground ml-2">
                共 {filteredItems.length} 个账号
              </span>
            </CardTitle>
            <div className="flex items-center bg-muted/50 rounded-md p-0.5">
              <Button
                variant={viewMode === 'list' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => handleViewModeChange('list')}
                className="h-7 px-2"
                aria-label="列表视图"
              >
                <List size={16} />
              </Button>
              <Button
                variant={viewMode === 'card' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => handleViewModeChange('card')}
                className="h-7 px-2"
                aria-label="卡片视图"
              >
                <LayoutGrid size={16} />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className={viewMode === 'card' ? 'p-4' : 'p-0'}>
          {viewMode === 'list' ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>账号名称</TableHead>
                  <TableHead>平台</TableHead>
                  <TableHead className="text-right">粉丝量</TableHead>
                  <TableHead>内容垂类</TableHead>
                  <TableHead>所属客户</TableHead>
                  <TableHead>创建时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading && (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="text-center text-muted-foreground py-8"
                    >
                      加载中...
                    </TableCell>
                  </TableRow>
                )}
                {!isLoading && filteredItems.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="text-center text-muted-foreground py-8"
                    >
                      暂无数据
                    </TableCell>
                  </TableRow>
                )}
                {!isLoading &&
                  filteredItems.map((item: Account) => (
                    <TableRow key={item.id} className="cursor-pointer hover:bg-muted/40">
                      <TableCell className="font-medium">
                        <Link
                          to={`/accounts/${item.id}`}
                          className="text-primary hover:text-primary/80 hover:underline inline-flex items-center gap-1 group"
                        >
                          {item.accountName}
                          <ArrowUpRight
                            size={14}
                            className="opacity-60 group-hover:opacity-100 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 transition-all"
                          />
                        </Link>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">{decodeAccountPlatforms(item.platforms ?? item.platform).map(platform => <Badge key={platform} className={platformColorMap[platform]} variant="outline">{PLATFORM_LABELS[platform]}</Badge>)}</div>
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {formatNumber(item.currentFollowers)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {item.contentCategory || '-'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {item.clientName || '-'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {item.createdAt ? new Date(item.createdAt).toLocaleDateString('zh-CN') : '-'}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenEdit(item)}
                            aria-label={`编辑 ${item.accountName}`}
                          >
                            <Pencil size={14} />
                          </Button>
                          <AlertDialog
                            open={deleteTarget?.id === item.id}
                            onOpenChange={(open: boolean) => {
                              if (!open) setDeleteTarget(null);
                            }}
                          >
                            <AlertDialogTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeleteTarget(item)}
                                aria-label={`删除 ${item.accountName}`}
                                className="text-destructive hover:text-destructive"
                              >
                                <Trash2 size={14} />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>确认删除</AlertDialogTitle>
                                <AlertDialogDescription>
                                  确定要删除账号「{item.accountName}」吗？此操作不可恢复。
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>取消</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={handleDelete}
                                  className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
                                >
                                  确认删除
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          ) : (
            <CardGridView items={filteredItems} isLoading={isLoading} />
          )}
        </CardContent>
      </Card>

      {/* 新增/编辑弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingAccount ? '编辑账号' : '新增账号'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>
                  账号名称 <span className="text-destructive">*</span>
                </Label>
                <Input
                  value={form.accountName}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('accountName', e.target.value)
                  }
                  placeholder="请输入账号名称"
                  required
                />
              </div>
              <div className="space-y-2">
                <AccountPlatformSelect value={form.platforms} onChange={value => updateField('platforms', value)} />
              </div>
              <div className="space-y-2">
                <Label>所属客户</Label>
                <Select
                  value={form.clientId || ''}
                  onValueChange={(val: string) =>
                    updateField('clientId', val || undefined)
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="选择所属客户（可选）" />
                  </SelectTrigger>
                  <SelectContent>
                    {clientList.map((c: Client) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.clientName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>
                  变现方式 <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={form.monetizationType}
                  onValueChange={(val: string) =>
                    updateField('monetizationType', val as MonetizationType)
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="选择变现方式" />
                  </SelectTrigger>
                  <SelectContent>
                    {MONETIZATION_TYPES.map((m: MonetizationType) => (
                      <SelectItem key={m} value={m}>
                        {MONETIZATION_TYPE_LABELS[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>内容垂类</Label>
                <Input
                  value={form.contentCategory}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('contentCategory', e.target.value)
                  }
                  placeholder="如：美妆、美食、科技等"
                />
              </div>
              <div className="space-y-2">
                <Label>
                  当前粉丝量 <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="number"
                  value={form.currentFollowers}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('currentFollowers', Number(e.target.value))
                  }
                  placeholder="0"
                />
              </div>
              <div className="space-y-2">
                <Label>更新频率</Label>
                <Input
                  value={form.updateFrequency}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('updateFrequency', e.target.value)
                  }
                  placeholder="如：每周3更、日更等"
                />
              </div>
              <div className="space-y-2">
                <Label>人设风格</Label>
                <Input
                  value={form.personaStyle}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('personaStyle', e.target.value)
                  }
                  placeholder="账号人设描述"
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>账号定位</Label>
                <Input
                  value={form.accountPositioning}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('accountPositioning', e.target.value)
                  }
                  placeholder="一句话描述账号定位"
                />
              </div>
              <div className="space-y-2">
                <Label>内容类型侧重</Label>
                <Input
                  value={form.contentTypeFocus}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('contentTypeFocus', e.target.value)
                  }
                  placeholder="如：口播、图文、混剪等"
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>目标人群</Label>
                <Textarea
                  value={form.targetAudience}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    updateField('targetAudience', e.target.value)
                  }
                  placeholder="描述目标受众画像"
                  rows={2}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>历史爆款</Label>
                <Textarea
                  value={form.historicalHits}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    updateField('historicalHits', e.target.value)
                  }
                  placeholder="列举历史爆款内容"
                  rows={2}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>竞品账号</Label>
                <Textarea
                  value={form.competitorAccounts}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    updateField('competitorAccounts', e.target.value)
                  }
                  placeholder="主要竞品账号分析"
                  rows={2}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>备注</Label>
                <Textarea
                  value={form.remark}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    updateField('remark', e.target.value)
                  }
                  placeholder="其他补充信息"
                  rows={2}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                取消
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {createMutation.isPending || updateMutation.isPending
                  ? '保存中...'
                  : '保存'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AccountsPage;

interface CardGridViewProps {
  items: Account[];
  isLoading: boolean;
}

const CardGridView: React.FC<CardGridViewProps> = ({ items, isLoading }) => {
  if (isLoading) {
    return (
      <div className="text-center text-muted-foreground py-12">
        加载中...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="text-center text-muted-foreground py-12">
        暂无数据
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {items.map((item: Account, index: number) => (
        <motion.div
          key={item.id}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: index * 0.08, ease: 'easeOut' }}
          whileHover={{ y: -4, transition: { duration: 0.25, ease: 'easeOut' } }}
          className="relative group rounded-2xl overflow-hidden"
        >
          <div
            className={`absolute inset-0 rounded-2xl bg-gradient-to-br ${platformGradientMap[item.platform]} ${platformHoverGradientMap[item.platform]} transition-all duration-500`}
          />
          <div className="absolute inset-0 rounded-2xl backdrop-blur-md bg-slate-900/40" />
          <div className="absolute inset-0 rounded-2xl pointer-events-none">
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/50 to-transparent" />
            <div className="absolute inset-y-0 left-0 w-px bg-gradient-to-b from-transparent via-sky-300/30 to-transparent" />
          </div>
          <Link
            to={`/accounts/${item.id}`}
            className="relative block p-5 h-full"
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <h3 className="text-base font-semibold text-slate-100 flex items-center gap-1.5 group-hover:text-blue-300 transition-colors">
                {item.accountName}
                <ArrowUpRight
                  size={14}
                  className="opacity-70 group-hover:opacity-100 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 transition-all"
                />
              </h3>
              <div className="flex flex-wrap justify-end gap-1 max-w-[55%]">{decodeAccountPlatforms(item.platforms ?? item.platform).map(platform => <Badge key={platform} className={platformColorMap[platform]} variant="outline">{PLATFORM_LABELS[platform]}</Badge>)}</div>
            </div>

            <div className="space-y-2.5 mb-4">
              {item.accountPositioning && (
                <div>
                  <div className="text-xs text-slate-400 mb-1">账号定位</div>
                  <p className="text-sm text-slate-200 line-clamp-2">
                    {item.accountPositioning}
                  </p>
                </div>
              )}
              {item.contentCategory && (
                <div className="flex items-center gap-2">
                  <Hash size={12} className="text-slate-400" />
                  <span className="text-xs text-slate-300">
                    {item.contentCategory}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-500/20">
              <div className="flex items-center gap-1.5 text-sm text-slate-400">
                <Users size={14} />
                <span>{formatFollowers(item.currentFollowers)} 粉丝</span>
              </div>
              <div className="text-xs text-slate-400 truncate max-w-[140px]" title={item.clientName}>
                {item.clientName || '未关联客户'}
              </div>
            </div>
          </Link>
          <div
            className={`absolute inset-0 rounded-2xl shadow-[0_0_20px_-2px_rgba(59_130_246_0)] ${platformGlowMap[item.platform]} transition-shadow duration-500 pointer-events-none`}
          />
        </motion.div>
      ))}
    </div>
  );
};
