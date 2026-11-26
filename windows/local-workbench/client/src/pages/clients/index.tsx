import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { Building2, Pencil, Plus, Search, Trash2, ChevronDown, ChevronRight, Users, Filter, ArrowUpRight, LayoutGrid, List, User } from 'lucide-react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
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
import { getList, create, update, remove, getById } from '@client/src/api/clients';
import type { Client, ClientCreateRequest, Account } from '@shared/api.interface';

const emptyForm: ClientCreateRequest = {
  clientName: '',
  industry: '',
  businessProduct: '',
  targetAudience: '',
  coreSellingPoints: '',
  recentPromotionGoals: '',
  budgetResources: '',
  complianceTaboos: '',
  contactPerson: '',
  remark: '',
  currentSituation: '',
  targetResult: '',
  clientThoughts: '',
};

const VIEW_STORAGE_KEY = 'clients_view_mode';
type ViewMode = 'list' | 'card';

const ClientsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [industryFilter, setIndustryFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [form, setForm] = useState<ClientCreateRequest>(emptyForm);
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null);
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

  // 服务端分页 + 服务端搜索：一次取 100 条，搜索与行业筛选都由后端完成
  const { data, isLoading } = useQuery({
    queryKey: ['clients', searchText, industryFilter],
    queryFn: () =>
      getList({
        page: 1,
        pageSize: 100,
        keyword: searchText.trim() || undefined,
        industry: industryFilter === 'all' ? undefined : industryFilter,
      }),
  });

  const items = data?.items ?? [];

  const { data: selectedClient } = useQuery({
    queryKey: ['client-detail', selectedClientId],
    queryFn: () => getById(selectedClientId),
    enabled: !!selectedClientId,
  });

  const clientAccounts: Account[] = selectedClient?.accounts ?? [];

  const industries = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item: Client) => {
      if (item.industry) set.add(item.industry);
    });
    return Array.from(set);
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item: Client) => {
      const matchIndustry =
        industryFilter === 'all' || item.industry === industryFilter;
      const matchSearch =
        searchText.trim() === '' ||
        item.clientName.toLowerCase().includes(searchText.toLowerCase());
      return matchIndustry && matchSearch;
    });
  }, [items, industryFilter, searchText]);

  const createMutation = useMutation({
    mutationFn: create,
    retry: false,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success('客户创建成功，请在详情上传原始资料或补充文字');
      setDialogOpen(false);
      setForm(emptyForm);
      navigate(`/clients/${created.id}`);
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '创建失败'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<ClientCreateRequest> }) =>
      update(id, body),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success('客户更新成功');
      setDialogOpen(false);
      setEditingClient(null);
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '更新失败'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: remove,
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success('客户已删除');
      setDeleteTarget(null);
    },
    onError: (err: unknown) => {
      toast.error(extractErrorMessage(err, '删除失败'));
    },
  });

  const handleOpenCreate = () => {
    setEditingClient(null);
    setForm(emptyForm);
    setDialogOpen(true);
  };

  const handleOpenEdit = (client: Client) => {
    setEditingClient(client);
    setForm({
      clientName: client.clientName,
      industry: client.industry,
      businessProduct: client.businessProduct,
      targetAudience: client.targetAudience,
      coreSellingPoints: client.coreSellingPoints,
      recentPromotionGoals: client.recentPromotionGoals,
      budgetResources: client.budgetResources,
      complianceTaboos: client.complianceTaboos,
      contactPerson: client.contactPerson,
      remark: client.remark,
      currentSituation: client.currentSituation,
      targetResult: client.targetResult,
      clientThoughts: client.clientThoughts,
    });
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.clientName.trim()) {
      toast.error('请输入客户名称');
      return;
    }
    if (editingClient) {
      updateMutation.mutate({ id: editingClient.id, body: form });
    } else {
      createMutation.mutate(form);
    }
  };

  const handleDelete = () => {
    if (deleteTarget) {
      deleteMutation.mutate(deleteTarget.id);
    }
  };

  const updateField = <K extends keyof ClientCreateRequest>(
    key: K,
    value: ClientCreateRequest[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="p-6 space-y-6">
      {/* 页面标题 */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-foreground">客户信息</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            客户资料与业务信息管理
          </p>
        </div>
        <Button onClick={handleOpenCreate}>
          <Plus size={16} />
          新增客户
        </Button>
      </div>

      {/* 筛选区 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <Filter size={16} className="text-muted-foreground" />
            <span className="text-sm text-muted-foreground">行业：</span>
          </div>
          <Select value={industryFilter} onValueChange={setIndustryFilter}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="全部行业" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部行业</SelectItem>
              {industries.map((ind: string) => (
                <SelectItem key={ind} value={ind}>
                  {ind}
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
              placeholder="按客户名称搜索"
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
              <Building2 size={18} className="text-primary" />
              客户列表
              <span className="text-xs font-normal text-muted-foreground ml-2">
                共 {filteredItems.length} 个客户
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
                <TableHead>客户名称</TableHead>
                <TableHead>所属行业</TableHead>
                <TableHead>业务/产品</TableHead>
                <TableHead>核心卖点</TableHead>
                <TableHead>对接人</TableHead>
                <TableHead className="text-right">操作</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="text-center text-muted-foreground py-8"
                  >
                    加载中...
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && filteredItems.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="text-center text-muted-foreground py-8"
                  >
                    暂无数据
                  </TableCell>
                </TableRow>
              )}
              {!isLoading &&
                filteredItems.map((item: Client) => (
                  <>
                    <React.Fragment key={item.id}>
                    <TableRow
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() =>
                        setSelectedClientId(selectedClientId === item.id ? '' : item.id)
                      }
                    >
                      <TableCell className="font-medium">
                        <Link
                          to={`/clients/${item.id}`}
                          className="text-primary hover:text-primary/80 hover:underline inline-flex items-center gap-1 group"
                          onClick={(e: React.MouseEvent) => e.stopPropagation()}
                        >
                          {item.clientName}
                          <ArrowUpRight size={14} className="opacity-60 group-hover:opacity-100 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 transition-all" />
                        </Link>
                      </TableCell>
                      <TableCell>{item.industry || '-'}</TableCell>
                      <TableCell className="max-w-[200px] truncate text-muted-foreground">
                        {item.businessProduct || '-'}
                      </TableCell>
                      <TableCell className="max-w-[200px] truncate text-muted-foreground">
                        {item.coreSellingPoints || '-'}
                      </TableCell>
                      <TableCell>{item.contactPerson || '-'}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e: React.MouseEvent) => {
                              e.stopPropagation();
                              handleOpenEdit(item);
                            }}
                            aria-label={`编辑 ${item.clientName}`}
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
                                onClick={(e: React.MouseEvent) => {
                                  e.stopPropagation();
                                  setDeleteTarget(item);
                                }}
                                aria-label={`删除 ${item.clientName}`}
                                className="text-destructive hover:text-destructive"
                              >
                                <Trash2 size={14} />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>确认删除</AlertDialogTitle>
                                <AlertDialogDescription>
                                  确定要删除客户「{item.clientName}」吗？此操作不可恢复。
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
                      <TableCell className="text-right">
                        {selectedClientId === item.id ? (
                          <ChevronDown size={16} className="text-muted-foreground" />
                        ) : (
                          <ChevronRight size={16} className="text-muted-foreground" />
                        )}
                      </TableCell>
                    </TableRow>
                    {selectedClientId === item.id && (
                      <TableRow>
                        <TableCell colSpan={7} className="bg-muted/20 p-0">
                          <div className="p-4">
                            <div className="flex items-center gap-2 mb-3">
                              <Users size={16} className="text-primary" />
                              <h4 className="font-semibold text-foreground">
                                名下账号（{clientAccounts.length}）
                              </h4>
                            </div>
                            {clientAccounts.length === 0 ? (
                              <div className="text-sm text-muted-foreground py-4 text-center">
                                该客户暂未关联账号
                              </div>
                            ) : (
                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                {clientAccounts.map((acc: Account) => (
                                  <Link
                                    key={acc.id}
                                    to={`/accounts/${acc.id}`}
                                    className="p-3 rounded-lg border border-border bg-card cursor-pointer hover:bg-muted/40 hover:border-primary/40 transition-colors block"
                                  >
                                    <div className="font-medium text-foreground mb-1">
                                      {acc.accountName}
                                    </div>
                                    <div className="text-xs text-muted-foreground flex items-center gap-3">
                                      <span>{acc.platform}</span>
                                      <span>{acc.currentFollowers.toLocaleString()} 粉丝</span>
                                    </div>
                                  </Link>
                                ))}
                              </div>
                            )}
                          </div>
                          {/* 客户画像 */}
                          <div className="mt-6 pt-4 border-t border-border">
                            <div className="flex items-center gap-2 mb-3">
                              <Building2 size={16} className="text-primary" />
                              <h4 className="font-semibold text-foreground">
                                客户画像
                              </h4>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-1 gap-4">
                              <div className="space-y-1">
                                <div className="text-xs text-muted-foreground">
                                  客户现状
                                </div>
                                <div className="text-sm text-foreground whitespace-pre-wrap">
                                  {selectedClient?.currentSituation || '-'}
                                </div>
                              </div>
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                    </React.Fragment>
                  </>
                ))}
            </TableBody>
          </Table>
          ) : (
            <CardGridView
              items={filteredItems}
              isLoading={isLoading}
            />
          )}
        </CardContent>
      </Card>

      {/* 新增/编辑弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingClient ? '编辑客户' : '新增客户'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>
                  客户名称 <span className="text-destructive">*</span>
                </Label>
                <Input
                  value={form.clientName}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('clientName', e.target.value)
                  }
                  placeholder="请输入客户名称"
                  required
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>开放备注 / 资料说明（选填）</Label>
                <Textarea value={form.remark ?? ''} onChange={(e) => updateField('remark', e.target.value)} rows={4} placeholder="自由描述客户情况，或说明后续要上传的资料。无需逐项填写，创建后可在详情上传文档并整理。" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">仅客户名称必填。原始资料与分类知识在客户详情中管理。</p>
            <details className="rounded-lg border border-border p-4">
              <summary className="cursor-pointer text-sm text-muted-foreground">传统档案字段（选填，兼容保留）</summary>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
              <div className="space-y-2">
                <Label>所属行业</Label>
                <Input
                  value={form.industry}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('industry', e.target.value)
                  }
                  placeholder="如：美妆、餐饮、教育等"
                />
              </div>
              <div className="space-y-2">
                <Label>对接人</Label>
                <Input
                  value={form.contactPerson}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateField('contactPerson', e.target.value)
                  }
                  placeholder="对接人姓名"
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>业务/产品</Label>
                <Textarea
                  value={form.businessProduct}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    updateField('businessProduct', e.target.value)
                  }
                  placeholder="描述客户的核心业务或产品"
                  rows={2}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>核心卖点</Label>
                <Textarea
                  value={form.coreSellingPoints}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    updateField('coreSellingPoints', e.target.value)
                  }
                  placeholder="产品或服务的核心竞争优势"
                  rows={2}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>预算与资源</Label>
                <Textarea
                  value={form.budgetResources}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    updateField('budgetResources', e.target.value)
                  }
                  placeholder="预算范围及可投入的资源"
                  rows={2}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>客户现状</Label>
                <Textarea
                  value={form.currentSituation}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    updateField('currentSituation', e.target.value)
                  }
                  placeholder="描述客户当前的实际情况，如团队规模、内容基础、粉丝量级等"
                  rows={3}
                />
              </div>
              </div>
            </details>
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

export default ClientsPage;

interface CardGridViewProps {
  items: Client[];
  isLoading: boolean;
}

const CardGridView: React.FC<CardGridViewProps> = ({ items, isLoading }) => {
  const detailQueries = useQueries({
    queries: items.map((item: Client) => ({
      queryKey: ['client-detail', item.id],
      queryFn: () => getById(item.id),
      staleTime: 60_000,
    })),
  });

  const accountMap = new Map<string, Account[]>();
  detailQueries.forEach((q, index: number) => {
    if (q.data && items[index]) {
      accountMap.set(items[index].id, q.data.accounts ?? []);
    }
  });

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
      {items.map((item: Client, index: number) => {
        const accounts = accountMap.get(item.id);
        const accountCount = accounts?.length ?? 0;
        const accountNames = accounts?.map((a: Account) => a.accountName) ?? [];
        const accountsLoading = accounts === undefined;

        return (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: index * 0.08, ease: 'easeOut' }}
            whileHover={{ y: -4, transition: { duration: 0.25, ease: 'easeOut' } }}
            className="relative group rounded-2xl overflow-hidden"
          >
            <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-blue-500/20 via-sky-400/10 to-indigo-500/15 group-hover:from-blue-500/30 group-hover:via-sky-400/15 group-hover:to-indigo-500/25 transition-all duration-500" />
            <div className="absolute inset-0 rounded-2xl backdrop-blur-md bg-slate-900/40" />
            <div className="absolute inset-0 rounded-2xl pointer-events-none">
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/50 to-transparent" />
              <div className="absolute inset-y-0 left-0 w-px bg-gradient-to-b from-transparent via-sky-300/30 to-transparent" />
            </div>
            <Link
              to={`/clients/${item.id}`}
              className="relative block p-5 h-full"
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <h3 className="text-base font-semibold text-slate-100 flex items-center gap-1.5 group-hover:text-blue-300 transition-colors">
                  {item.clientName}
                  <ArrowUpRight
                    size={14}
                    className="opacity-70 group-hover:opacity-100 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 transition-all"
                  />
                </h3>
                {item.industry && (
                  <span className="shrink-0 text-xs px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30 backdrop-blur-sm">
                    {item.industry}
                  </span>
                )}
              </div>

              <div className="space-y-2.5 mb-4">
                {item.businessProduct && (
                  <div>
                    <div className="text-xs text-slate-400 mb-1">业务/产品</div>
                    <p className="text-sm text-slate-200 line-clamp-2">
                      {item.businessProduct}
                    </p>
                  </div>
                )}
                {item.coreSellingPoints && (
                  <div>
                    <div className="text-xs text-slate-400 mb-1">核心卖点</div>
                    <p className="text-sm text-slate-200 line-clamp-2">
                      {item.coreSellingPoints}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-500/20">
                <div className="flex items-center gap-1.5 text-sm text-slate-400">
                  <User size={14} />
                  <span>{item.contactPerson || '未设置'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs px-2 py-0.5 rounded-full bg-slate-700/50 text-slate-300 border border-slate-500/30 inline-flex items-center gap-1 backdrop-blur-sm">
                    <Users size={12} />
                    {accountsLoading ? '...' : `${accountCount} 个账号`}
                  </span>
                  {accountCount > 0 && accountNames.length > 0 && (
                    <span className="text-xs text-slate-400 truncate max-w-[120px]" title={accountNames.join('、')}>
                      {accountNames.slice(0, 2).join('、')}{accountCount > 2 ? '...' : ''}
                    </span>
                  )}
                </div>
              </div>
            </Link>
            <div className="absolute inset-0 rounded-2xl shadow-[0_0_20px_-2px_rgba(59_130_246_0)] group-hover:shadow-[0_0_30px_-2px_rgba(59_130_246_0.35)] transition-shadow duration-500 pointer-events-none" />
          </motion.div>
        );
      })}
    </div>
  );
};
