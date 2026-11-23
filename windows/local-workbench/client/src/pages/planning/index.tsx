import React, { useMemo, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles,
  CalendarDays,
  Layers,
  ArrowRight,
  FileText,
  User,
  Building2,
  ChevronRight,
  Loader2,
  CheckCircle2,
  RotateCcw,
  Eye,
  AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { extractErrorMessage } from '@client/src/utils/error-message';

import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@client/src/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@client/src/components/ui/dialog';
import { Label } from '@client/src/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { EditableTitle } from '@client/src/components/ui/editable-title';

import * as planningDocsApi from '@client/src/api/planning-docs';
import * as plansApi from '@client/src/api/plans';
import * as accountsApi from '@client/src/api/accounts';
import * as clientsApi from '@client/src/api/clients';
import { stripMarkdown } from '@client/src/utils/markdown';
import {
  WORKFLOW_STATUSES,
  WORKFLOW_STATUS_LABELS,
  type ContentPlanningDoc,
  type WorkflowStatus,
  type Account,
  type Client,
  type Plan,
} from '@shared/api.interface';

const STATUS_COLOR_MAP: Record<WorkflowStatus, string> = {
  pending: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  in_progress: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  completed: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  approved: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
  published: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  archived: 'bg-zinc-500/20 text-zinc-300 border-zinc-500/30',
};

const formatDate = (iso: string): string => {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return iso;
  }
};

// 三步弹窗的当前步骤
type WizardStep = 'client' | 'account' | 'plan' | 'conflict';

const PlanningPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // 筛选状态
  const [planFilter, setPlanFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  // 弹窗状态
  const [dialogOpen, setDialogOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<WizardStep>('client');

  // 三步选择的表单状态
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');

  // 冲突视图状态
  const [conflictBaseVersionId, setConflictBaseVersionId] = useState('');
  const [iterationNote, setIterationNote] = useState('');

  // 409 状态码判断
  const isConflictError = (error: unknown): boolean => {
    return (
      typeof error === 'object' &&
      error !== null &&
      'response' in error &&
      typeof (error as { response?: { status?: number } }).response ===
        'object' &&
      (error as { response: { status?: number } }).response?.status === 409
    );
  };

  // ===== Query: 规划文档列表 =====
  const { data: docsData, isLoading } = useQuery({
    queryKey: ['planning-docs', planFilter, statusFilter],
    queryFn: () =>
      planningDocsApi.getList({
        page: 1,
        pageSize: 100,
        planId: planFilter || undefined,
        status: statusFilter || undefined,
      }),
  });

  // ===== Query: 方案列表（用于筛选下拉 + 三步弹窗第三步） =====
  const { data: plansData } = useQuery({
    queryKey: ['plans-all-for-planning'],
    queryFn: () => plansApi.getList({ page: 1, pageSize: 100 }),
  });

  // ===== Query: 账号列表 =====
  const { data: accountsData } = useQuery({
    queryKey: ['accounts-all-for-planning'],
    queryFn: () => accountsApi.getList({ page: 1, pageSize: 100 }),
  });

  // ===== Query: 客户列表 =====
  const { data: clientsData } = useQuery({
    queryKey: ['clients-all-for-planning'],
    queryFn: () => clientsApi.getList({ page: 1, pageSize: 100 }),
  });

  const planOptions = plansData?.items ?? [];
  const accountOptions = accountsData?.items ?? [];
  const clientOptions = clientsData?.items ?? [];
  const items: ContentPlanningDoc[] = docsData?.items || [];

  // 根据客户过滤账号
  const filteredAccounts = useMemo(() => {
    if (!selectedClientId) return accountOptions;
    return accountOptions.filter(
      (a: Account) => a.clientId === selectedClientId,
    );
  }, [accountOptions, selectedClientId]);

  // 根据账号过滤方案（已完成/已确认的方案）
  const filteredPlans = useMemo(() => {
    if (!selectedAccountId) return [];
    return planOptions.filter(
      (p: Plan) =>
        p.accountId === selectedAccountId &&
        (p.status === 'approved' || p.status === 'completed'),
    );
  }, [planOptions, selectedAccountId]);

  // ===== Mutation: 重命名规划文档 =====
  const renameDocMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      planningDocsApi.update(id, { title }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['planning-docs'] });
      toast.success('规划名称已更新');
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '重命名失败'));
    },
    retry: false,
  });

  const handleRenameDoc = useCallback(
    (id: string, newTitle: string): Promise<void> => {
      return new Promise((resolve, reject) => {
        renameDocMutation.mutate(
          { id, title: newTitle },
          {
            onSuccess: () => resolve(),
            onError: (err: unknown) => reject(err),
          },
        );
      });
    },
    [renameDocMutation],
  );

  // 从列表中找到当前方案的 current 版本 id
  const findCurrentDocByPlanId = useCallback(
    (planId: string): ContentPlanningDoc | undefined => {
      return items.find(
        (doc: ContentPlanningDoc) =>
          doc.planId === planId && doc.isCurrent === true,
      );
    },
    [items],
  );

  // ===== Mutation: 开始规划（首次） =====
  const startPlanningMutation = useMutation({
    mutationFn: () =>
      planningDocsApi.startPlanning({
        planId: selectedPlanId,
        accountId: selectedAccountId,
      }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['planning-docs'] });
      setDialogOpen(false);
      resetWizard();
      if (data.planningId) {
        navigate(`/planning/${data.planningId}`);
      }
      toast.success('内容规划已开始');
    },
    onError: (error: unknown) => {
      if (isConflictError(error)) {
        // 409 冲突：从列表找 current 版本，切换到冲突视图
        const existing = findCurrentDocByPlanId(selectedPlanId);
        if (existing) {
          setConflictBaseVersionId(existing.id);
          setWizardStep('conflict');
        } else {
          // 列表里没找到（分页问题），降级为普通报错
          toast.error(extractErrorMessage(error, '该方案已有内容规划'));
        }
      } else {
        toast.error(extractErrorMessage(error, '开始内容规划失败'));
      }
    },
  });

  // ===== Mutation: 迭代创建新版本 =====
  const iteratePlanningMutation = useMutation({
    mutationFn: () =>
      planningDocsApi.startPlanning({
        planId: selectedPlanId,
        accountId: selectedAccountId,
        baseVersionId: conflictBaseVersionId,
        iterationNote: iterationNote.trim() || undefined,
      }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['planning-docs'] });
      setDialogOpen(false);
      resetWizard();
      if (data.planningId) {
        navigate(`/planning/${data.planningId}`);
      }
      toast.success(`迭代版本 v${data.version} 已创建`);
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '创建迭代版本失败'));
    },
  });

  const resetWizard = (): void => {
    setWizardStep('client');
    setSelectedClientId('');
    setSelectedAccountId('');
    setSelectedPlanId('');
    setConflictBaseVersionId('');
    setIterationNote('');
  };

  const handleViewCurrentVersion = (): void => {
    if (conflictBaseVersionId) {
      setDialogOpen(false);
      resetWizard();
      navigate(`/planning/${conflictBaseVersionId}`);
    }
  };

  const handleIterateNewVersion = (): void => {
    iteratePlanningMutation.mutate();
  };

  const handleOpenDialog = (): void => {
    resetWizard();
    setDialogOpen(true);
  };

  const handleNextFromClient = (): void => {
    if (!selectedClientId) {
      toast.error('请选择客户');
      return;
    }
    setWizardStep('account');
  };

  const handleNextFromAccount = (): void => {
    if (!selectedAccountId) {
      toast.error('请选择账号');
      return;
    }
    setWizardStep('plan');
  };

  const handleStartPlanning = (): void => {
    if (!selectedPlanId) {
      toast.error('请选择已定稿的方案');
      return;
    }
    startPlanningMutation.mutate();
  };

  const handleGoToDoc = (docId: string): void => {
    navigate(`/planning/${docId}`);
  };

  const stepInfo: Record<WizardStep, { label: string; icon: React.ElementType }> = {
    client: { label: '选择客户', icon: Building2 },
    account: { label: '选择账号', icon: User },
    plan: { label: '选择方案', icon: FileText },
    conflict: { label: '已有规划', icon: AlertCircle },
  };

  return (
    <div className="p-6 h-full flex flex-col">
      {/* 页面标题 */}
      <div className="mb-6">
        <h1 className="text-[28px] font-bold text-foreground">内容规划</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          基于已定稿方案，AI 生成结构化内容规划（发布节奏、分阶段规划、选题配额等）
        </p>
      </div>

      {/* 顶部筛选 + 一键创作按钮 */}
      <Card className="mb-4">
        <CardContent className="pt-4 pb-4">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-2">
              <Label className="whitespace-nowrap">方案筛选：</Label>
              <Select value={planFilter} onValueChange={setPlanFilter}>
                <SelectTrigger className="w-[260px]">
                  <SelectValue placeholder="全部方案" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部方案</SelectItem>
                  {planOptions.map((p: Plan) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Label className="whitespace-nowrap">状态筛选：</Label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-[160px]">
                  <SelectValue placeholder="全部状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部状态</SelectItem>
                  {WORKFLOW_STATUSES.map((s: WorkflowStatus) => (
                    <SelectItem key={s} value={s}>
                      {WORKFLOW_STATUS_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="ml-auto">
              <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogTrigger asChild>
                  <Button
                    onClick={handleOpenDialog}
                    className="bg-gradient-to-r from-violet-500 to-blue-500 hover:from-violet-600 hover:to-blue-600 text-white shadow-lg shadow-violet-500/20 px-6"
                  >
                    <Sparkles size={18} />
                    一键创作内容规划
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>一键创作内容规划</DialogTitle>
                    <DialogDescription>
                      选择客户、账号和已定稿方案，AI 自动生成完整内容规划
                    </DialogDescription>
                  </DialogHeader>

                  {/* 步骤指示器（冲突视图不展示三步指示器） */}
                  {wizardStep !== 'conflict' && (
                    <div className="flex items-center justify-between py-2 px-1">
                      {(['client', 'account', 'plan'] as WizardStep[]).map(
                        (step, idx) => {
                          const stepData = stepInfo[step];
                          const StepIcon = stepData.icon;
                          const isActive = wizardStep === step;
                          const isDone =
                            (wizardStep === 'account' &&
                              step === 'client') ||
                            (wizardStep === 'plan' && step !== 'plan');
                          return (
                            <React.Fragment key={step}>
                              <div className="flex flex-col items-center gap-1">
                                <div
                                  className={`w-10 h-10 rounded-full flex items-center justify-center ${
                                    isActive
                                      ? 'bg-primary text-primary-foreground'
                                      : isDone
                                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                        : 'bg-muted text-muted-foreground'
                                  }`}
                                >
                                  {isDone ? (
                                    <CheckCircle2 size={18} />
                                  ) : (
                                    <StepIcon size={18} />
                                  )}
                                </div>
                                <span
                                  className={`text-xs ${
                                    isActive
                                      ? 'text-foreground font-medium'
                                      : 'text-muted-foreground'
                                  }`}
                                >
                                  {stepData.label}
                                </span>
                              </div>
                              {idx < 2 && (
                                <div className="flex-1 h-px bg-border mx-2 mb-6" />
                              )}
                            </React.Fragment>
                          );
                        },
                      )}
                    </div>
                  )}

                  {/* 步骤内容 */}
                  <div className="py-4 min-h-[200px]">
                    {wizardStep === 'client' && (
                      <div className="space-y-3">
                        <Label>
                          选择客户 <span className="text-red-500">*</span>
                        </Label>
                        <Select
                          value={selectedClientId}
                          onValueChange={setSelectedClientId}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="请选择客户" />
                          </SelectTrigger>
                          <SelectContent>
                            {clientOptions.map((c: Client) => (
                              <SelectItem key={c.id} value={c.id}>
                                {c.clientName}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          选择要为哪个客户生成内容规划
                        </p>
                      </div>
                    )}

                    {wizardStep === 'account' && (
                      <div className="space-y-3">
                        <Label>
                          选择账号 <span className="text-red-500">*</span>
                        </Label>
                        <Select
                          value={selectedAccountId}
                          onValueChange={setSelectedAccountId}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="请选择账号" />
                          </SelectTrigger>
                          <SelectContent>
                            {filteredAccounts.length === 0 ? (
                              <div className="px-3 py-4 text-sm text-muted-foreground text-center">
                                该客户下暂无账号
                              </div>
                            ) : (
                              filteredAccounts.map((a: Account) => (
                                <SelectItem key={a.id} value={a.id}>
                                  {a.accountName}
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          选择该客户下的具体运营账号
                        </p>
                      </div>
                    )}

                    {wizardStep === 'plan' && (
                      <div className="space-y-3">
                        <Label>
                          选择已定稿方案 <span className="text-red-500">*</span>
                        </Label>
                        <Select
                          value={selectedPlanId}
                          onValueChange={setSelectedPlanId}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="请选择方案" />
                          </SelectTrigger>
                          <SelectContent>
                            {filteredPlans.length === 0 ? (
                              <div className="px-3 py-4 text-sm text-muted-foreground text-center">
                                该账号下暂无已定稿方案
                              </div>
                            ) : (
                              filteredPlans.map((p: Plan) => (
                                <SelectItem key={p.id} value={p.id}>
                                  {p.title}
                                  <span className="text-xs text-muted-foreground ml-2">
                                    [{WORKFLOW_STATUS_LABELS[p.status]}]
                                  </span>
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          仅展示已完成或已确认（已定稿）的方案
                        </p>
                      </div>
                    )}

                    {wizardStep === 'conflict' && (
                      <div className="space-y-4 py-2">
                        <div className="flex items-start gap-3 p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg">
                          <AlertCircle
                            size={20}
                            className="text-amber-400 mt-0.5 flex-shrink-0"
                          />
                          <div>
                            <div className="text-sm font-medium text-amber-200">
                              该方案已有内容规划版本
                            </div>
                            <div className="text-xs text-amber-300/70 mt-1">
                              请选择是查看当前版本，还是基于现有版本创建迭代新版本
                            </div>
                          </div>
                        </div>

                        <div className="text-sm text-foreground font-medium">
                          你希望：
                        </div>

                        {/* 查看当前版本 */}
                        <button
                          type="button"
                          onClick={handleViewCurrentVersion}
                          disabled={iteratePlanningMutation.isPending}
                          className="w-full text-left p-4 rounded-lg border border-slate-600 bg-slate-800/50 hover:border-blue-400/50 hover:bg-slate-800 transition-all group disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400 group-hover:bg-blue-500/30 transition-colors">
                              <Eye size={18} />
                            </div>
                            <div className="flex-1">
                              <div className="text-sm font-medium text-foreground group-hover:text-blue-300 transition-colors">
                                查看当前版本
                              </div>
                              <div className="text-xs text-muted-foreground mt-0.5">
                                打开已有的内容规划文档
                              </div>
                            </div>
                            <ChevronRight
                              size={16}
                              className="text-muted-foreground group-hover:text-blue-400 transition-colors"
                            />
                          </div>
                        </button>

                        {/* AI 迭代新版本 */}
                        <button
                          type="button"
                          onClick={handleIterateNewVersion}
                          disabled={iteratePlanningMutation.isPending}
                          className="w-full text-left p-4 rounded-lg border border-violet-500/40 bg-violet-500/10 hover:border-violet-400/60 hover:bg-violet-500/15 transition-all group disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-violet-500/30 flex items-center justify-center text-violet-300 group-hover:bg-violet-500/40 transition-colors">
                              <Sparkles size={18} />
                            </div>
                            <div className="flex-1">
                              <div className="text-sm font-medium text-foreground group-hover:text-violet-200 transition-colors">
                                AI 迭代新版本
                              </div>
                              <div className="text-xs text-muted-foreground mt-0.5">
                                基于当前版本，AI 生成迭代优化后的新版规划
                              </div>
                            </div>
                            <ChevronRight
                              size={16}
                              className="text-muted-foreground group-hover:text-violet-300 transition-colors"
                            />
                          </div>
                        </button>

                        {/* 迭代说明输入 */}
                        <div className="space-y-2">
                          <Label className="text-xs text-muted-foreground">
                            迭代说明（可选）
                          </Label>
                          <input
                            type="text"
                            value={iterationNote}
                            onChange={(e) => setIterationNote(e.target.value)}
                            placeholder="例如：调整 Q4 内容节奏、增加短视频比例"
                            className="w-full px-3 py-2 bg-slate-800 border border-slate-600 rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-violet-500/50 focus:border-violet-500/50"
                            disabled={iteratePlanningMutation.isPending}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {(startPlanningMutation.isPending ||
                    iteratePlanningMutation.isPending) && (
                    <div className="bg-primary/10 border border-primary/20 rounded-lg p-3 flex items-center gap-3 mb-2">
                      <Loader2
                        className="animate-spin text-primary"
                        size={18}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-foreground">
                          {iteratePlanningMutation.isPending
                            ? 'AI 正在生成迭代版本…'
                            : 'AI 正在生成内容规划…'}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          预计需要 10-30 秒，请稍候
                        </div>
                      </div>
                    </div>
                  )}

                  {wizardStep !== 'conflict' && (
                    <DialogFooter className="gap-2">
                      {wizardStep !== 'client' && (
                        <Button
                          variant="outline"
                          onClick={() => {
                            if (wizardStep === 'account')
                              setWizardStep('client');
                            else if (wizardStep === 'plan')
                              setWizardStep('account');
                          }}
                          disabled={startPlanningMutation.isPending}
                        >
                          上一步
                        </Button>
                      )}
                      {wizardStep !== 'plan' ? (
                        <Button
                          onClick={
                            wizardStep === 'client'
                              ? handleNextFromClient
                              : handleNextFromAccount
                          }
                          disabled={startPlanningMutation.isPending}
                        >
                          下一步
                          <ChevronRight size={16} />
                        </Button>
                      ) : (
                        <Button
                          onClick={handleStartPlanning}
                          disabled={
                            startPlanningMutation.isPending || !selectedPlanId
                          }
                          className="bg-gradient-to-r from-violet-500 to-blue-500 hover:from-violet-600 hover:to-blue-600"
                        >
                          {startPlanningMutation.isPending ? (
                            <>
                              <Loader2 className="animate-spin" size={16} />
                              生成中...
                            </>
                          ) : (
                            <>
                              <Sparkles size={16} />
                              一键创作内容规划
                            </>
                          )}
                        </Button>
                      )}
                    </DialogFooter>
                  )}
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 内容规划文档卡片列表 */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="text-center text-muted-foreground py-12">
            加载中...
          </div>
        ) : items.length === 0 ? (
          <div className="text-center text-muted-foreground py-12">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <Layers size={28} className="text-primary" />
            </div>
            <h3 className="text-base font-medium text-foreground mb-2">
              暂无内容规划
            </h3>
            <p className="text-sm text-muted-foreground mb-4">
              点击「一键创作内容规划」开始 AI 生成
            </p>
            <Button
              onClick={handleOpenDialog}
              className="bg-gradient-to-r from-violet-500 to-blue-500 hover:from-violet-600 hover:to-blue-600"
            >
              <Sparkles size={16} />
              一键创作内容规划
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {items.map((doc: ContentPlanningDoc, index: number) => (
              <motion.div
                key={doc.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.4,
                  delay: index * 0.08,
                  ease: 'easeOut',
                }}
                whileHover={{
                  y: -4,
                  transition: { duration: 0.25, ease: 'easeOut' },
                }}
                className="relative group rounded-2xl overflow-hidden cursor-pointer"
                onClick={() => handleGoToDoc(doc.id)}
              >
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-blue-600/20 via-indigo-600/10 to-violet-600/20 group-hover:from-blue-500/30 group-hover:via-indigo-500/20 group-hover:to-violet-500/30 transition-all duration-500" />
                <div className="absolute inset-0 rounded-2xl backdrop-blur-md bg-slate-900/40" />
                <div className="absolute inset-0 rounded-2xl pointer-events-none">
                  <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/50 to-transparent" />
                  <div className="absolute inset-y-0 left-0 w-px bg-gradient-to-b from-transparent via-sky-300/30 to-transparent" />
                </div>
                <div className="relative p-5 h-full flex flex-col">
                  {/* 标题行 */}
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <h3 className="text-base font-semibold text-slate-100 flex-1 min-w-0 group-hover:text-blue-300 transition-colors">
                      <EditableTitle
                        value={doc.title}
                        onSave={(newTitle: string) =>
                          handleRenameDoc(doc.id, newTitle)
                        }
                        maxLength={30}
                        className="w-full"
                        iconSize={14}
                        stopPropagation={true}
                      />
                    </h3>
                    <Badge
                      className={STATUS_COLOR_MAP[doc.status]}
                      variant="outline"
                    >
                      {WORKFLOW_STATUS_LABELS[doc.status]}
                    </Badge>
                  </div>

                  {/* 版本 + 迭代说明 */}
                  <div className="mb-3">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge
                        variant="outline"
                        className="h-5 px-2 text-[10px] gap-1 border-sky-400/30 text-sky-300 bg-sky-500/10"
                      >
                        <RotateCcw size={10} />
                        v{doc.version} · 当前版本
                      </Badge>
                    </div>
                    {doc.iterationNote && (
                      <p className="text-xs text-slate-400 italic line-clamp-1">
                        「{doc.iterationNote}」
                      </p>
                    )}
                  </div>

                  {/* 元信息 */}
                  <div className="space-y-1 mb-3">
                    <div className="text-xs text-slate-400 flex items-center gap-1">
                      <FileText size={12} />
                      方案：{doc.planTitle}
                    </div>
                    <div className="text-xs text-slate-400 flex items-center gap-1">
                      <User size={12} />
                      账号：{doc.accountName}
                    </div>
                  </div>

                  {/* 摘要 */}
                  <div className="text-sm text-slate-300 line-clamp-2 mb-4 flex-1">
                    {doc.summary
                      ? stripMarkdown(doc.summary) || '（暂无摘要）'
                      : '（暂无摘要）'}
                  </div>

                  {/* 指标 chip */}
                  <div className="flex items-center gap-2 mb-4 flex-wrap">
                    <Badge
                      variant="outline"
                      className="gap-1 h-6 px-2 text-[11px] border-blue-400/30 text-blue-300 bg-blue-500/10"
                    >
                      <Layers size={10} />
                      {doc.stagePlans?.length || 0} 个阶段
                    </Badge>
                    {doc.publishRhythm?.totalCount !== undefined && (
                      <Badge
                        variant="outline"
                        className="gap-1 h-6 px-2 text-[11px] border-violet-400/30 text-violet-300 bg-violet-500/10"
                      >
                        <CalendarDays size={10} />
                        {doc.publishRhythm.totalCount} 条内容
                      </Badge>
                    )}
                  </div>

                  {/* 操作按钮 */}
                  <div className="flex items-center gap-2 pt-3 border-t border-slate-500/20">
                    <Button
                      size="sm"
                      className="flex-1"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleGoToDoc(doc.id);
                      }}
                    >
                      查看详情
                      <ArrowRight size={14} />
                    </Button>
                  </div>
                </div>
                <div className="absolute inset-0 rounded-2xl shadow-[0_0_20px_-2px_rgba(99_102_241_0)] group-hover:shadow-[0_0_30px_-2px_rgba(99_102_241_0.35)] transition-shadow duration-500 pointer-events-none" />
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default PlanningPage;
