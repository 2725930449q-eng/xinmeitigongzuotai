import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Edit3,
  Trash2,
  User,
  Clock,
  Loader2,
  ChevronRight,
  Film,
} from 'lucide-react';
import { toast } from 'sonner';
import dayjs from 'dayjs';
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
import * as editingTasksApi from '@client/src/api/editing-tasks';
import * as accountsApi from '@client/src/api/accounts';
import * as scriptsApi from '@client/src/api/scripts';
import type {
  EditingTask,
  Account,
  Script,
} from '@shared/api.interface';

// ========== 状态定义 ==========

type EditingStatus = EditingTask['status'];

const KANBAN_STATUS_ORDER: EditingStatus[] = [
  'pending',
  'editing',
  'reviewing',
  'approved',
];

const STATUS_LABELS: Record<EditingStatus, string> = {
  pending: '待剪辑',
  editing: '剪辑中',
  reviewing: '待审核',
  approved: '已完成',
  rejected: '已驳回',
};

const statusColorMap: Record<EditingStatus, string> = {
  pending: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  editing: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  reviewing: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  approved: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  rejected: 'bg-red-500/20 text-red-300 border-red-500/30',
};

// 下一状态映射
const NEXT_STATUS_MAP: Partial<Record<EditingStatus, EditingStatus>> = {
  pending: 'editing',
  editing: 'reviewing',
  reviewing: 'approved',
};

const NEXT_STATUS_BUTTON_LABEL: Record<string, string> = {
  pending: '开始剪辑',
  editing: '提交审核',
  reviewing: '完成',
};

// ========== 主组件 ==========

const EditingPage: React.FC = () => {
  const queryClient = useQueryClient();

  // 筛选状态
  const [accountId, setAccountId] = useState<string>('');
  const [scriptId, setScriptId] = useState<string>('');
  const [assignee, setAssignee] = useState<string>('');

  // 弹窗状态
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<EditingTask | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);

  // 表单状态
  const [formScriptId, setFormScriptId] = useState('');
  const [formAccountId, setFormAccountId] = useState('');
  const [formTaskName, setFormTaskName] = useState('');
  const [formAssignee, setFormAssignee] = useState('');
  const [formDeadline, setFormDeadline] = useState('');
  const [formStatus, setFormStatus] = useState<EditingStatus>('pending');
  const [formRemark, setFormRemark] = useState('');

  // 查询
  const { data: tasksData, isLoading: tasksLoading } = useQuery({
    queryKey: ['editing-tasks', { accountId, scriptId, assignee }],
    queryFn: () =>
      editingTasksApi.getList({
        accountId: accountId || undefined,
        scriptId: scriptId || undefined,
        assignee: assignee || undefined,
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
  const allTasks: EditingTask[] = tasksData?.items ?? [];

  // 根据账号过滤脚本
  const filteredScripts: Script[] = useMemo(() => {
    if (!formAccountId) return scripts;
    return scripts.filter((s: Script) => s.accountId === formAccountId);
  }, [scripts, formAccountId]);

  // 按状态分组
  const tasksByStatus = useMemo(() => {
    const grouped: Record<EditingStatus, EditingTask[]> = {
      pending: [],
      editing: [],
      reviewing: [],
      approved: [],
      rejected: [],
    };
    for (const task of allTasks) {
      if (grouped[task.status]) {
        grouped[task.status].push(task);
      }
    }
    return grouped;
  }, [allTasks]);

  // Mutations
  const createMutation = useMutation({
    mutationFn: (data: editingTasksApi.EditingTaskCreateRequest) =>
      editingTasksApi.create(data),
    onSuccess: () => {
      toast.success('剪辑任务创建成功');
      setEditDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['editing-tasks'] });
    },
    onError: () => {
      toast.error('剪辑任务创建失败');
    },
    retry: false,
  });

  const updateMutation = useMutation({
    mutationFn: (data: {
      id: string;
      data: editingTasksApi.EditingTaskUpdateRequest;
    }) => editingTasksApi.update(data.id, data.data),
    onSuccess: () => {
      toast.success('剪辑任务更新成功');
      setEditDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['editing-tasks'] });
    },
    onError: () => {
      toast.error('剪辑任务更新失败');
    },
    retry: false,
  });

  const statusUpdateMutation = useMutation({
    mutationFn: (data: { id: string; status: string }) =>
      editingTasksApi.update(data.id, { status: data.status }),
    onSuccess: () => {
      toast.success('状态更新成功');
      queryClient.invalidateQueries({ queryKey: ['editing-tasks'] });
    },
    onError: () => {
      toast.error('状态更新失败');
    },
    retry: false,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => editingTasksApi.remove(id),
    onSuccess: () => {
      toast.success('剪辑任务删除成功');
      setDeleteDialogOpen(false);
      setDeletingTaskId(null);
      queryClient.invalidateQueries({ queryKey: ['editing-tasks'] });
    },
    onError: () => {
      toast.error('剪辑任务删除失败');
    },
    retry: false,
  });

  const resetForm = () => {
    setFormScriptId('');
    setFormAccountId('');
    setFormTaskName('');
    setFormAssignee('');
    setFormDeadline('');
    setFormStatus('pending');
    setFormRemark('');
    setEditingTask(null);
  };

  const openCreateDialog = () => {
    resetForm();
    setEditDialogOpen(true);
  };

  const openEditDialog = (task: EditingTask) => {
    setEditingTask(task);
    setFormScriptId(task.scriptId);
    setFormAccountId(task.accountId);
    setFormTaskName(task.taskName);
    setFormAssignee(task.assignee ?? '');
    setFormDeadline(task.deadline ? task.deadline.slice(0, 16) : '');
    setFormStatus(task.status);
    setFormRemark(task.remark ?? '');
    setEditDialogOpen(true);
  };

  const handleSubmit = () => {
    if (!formScriptId) {
      toast.error('请选择所属脚本');
      return;
    }
    if (!formAccountId) {
      toast.error('请选择所属账号');
      return;
    }
    if (!formTaskName.trim()) {
      toast.error('请输入任务名称');
      return;
    }

    const payload: editingTasksApi.EditingTaskCreateRequest = {
      scriptId: formScriptId,
      accountId: formAccountId,
      taskName: formTaskName.trim(),
      assignee: formAssignee || undefined,
      deadline: formDeadline ? new Date(formDeadline).toISOString() : undefined,
      status: formStatus,
      remark: formRemark || undefined,
    };

    if (editingTask) {
      updateMutation.mutate({ id: editingTask.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const handleAdvanceStatus = (task: EditingTask) => {
    const nextStatus = NEXT_STATUS_MAP[task.status];
    if (!nextStatus) return;
    statusUpdateMutation.mutate({ id: task.id, status: nextStatus });
  };

  const handleDelete = (id: string) => {
    setDeletingTaskId(id);
    setDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (deletingTaskId) {
      deleteMutation.mutate(deletingTaskId);
    }
  };

  const getScriptTitle = (sid: string): string => {
    const script = scripts.find((s: Script) => s.id === sid);
    return script?.title ?? '';
  };

  const isOverdue = (deadline?: string): boolean => {
    if (!deadline) return false;
    return dayjs(deadline).isBefore(dayjs());
  };

  const formatDeadline = (deadline?: string): string => {
    if (!deadline) return '';
    return dayjs(deadline).format('MM-DD HH:mm');
  };

  const isSubmitting = createMutation.isPending || updateMutation.isPending;
  const isDeleting = deleteMutation.isPending;

  // 列颜色
  const columnAccentMap: Record<EditingStatus, string> = {
    pending: 'border-l-slate-500',
    editing: 'border-l-blue-500',
    reviewing: 'border-l-amber-500',
    approved: 'border-l-emerald-500',
    rejected: 'border-l-red-500',
  };

  return (
    <div className="p-6 space-y-6">
      {/* 页面标题 */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[28px] font-bold text-foreground">剪辑任务</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            剪辑任务派发与进度跟踪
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

          {/* 脚本筛选 */}
          <div className="flex items-center gap-2">
            <Label className="text-sm text-muted-foreground whitespace-nowrap">
              脚本
            </Label>
            <Select value={scriptId} onValueChange={setScriptId}>
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder="全部脚本" />
              </SelectTrigger>
              <SelectContent>
                {scripts.map((script: Script) => (
                  <SelectItem key={script.id} value={script.id}>
                    {script.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 负责人筛选 */}
          <div className="flex items-center gap-2 flex-1 min-w-[160px]">
            <Label className="text-sm text-muted-foreground whitespace-nowrap">
              负责人
            </Label>
            <Input
              placeholder="输入负责人姓名"
              value={assignee}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setAssignee(e.target.value)
              }
              className="max-w-[180px]"
            />
          </div>

          {/* 新建按钮 */}
          <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={openCreateDialog}>
                <Plus size={16} />
                新建剪辑任务
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[520px]">
              <DialogHeader>
                <DialogTitle>
                  {editingTask ? '编辑剪辑任务' : '新建剪辑任务'}
                </DialogTitle>
              </DialogHeader>
              <div className="grid grid-cols-2 gap-4 py-2">
                <div className="space-y-2">
                  <Label>
                    所属账号 <span className="text-destructive">*</span>
                  </Label>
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
                  <Label>
                    所属脚本 <span className="text-destructive">*</span>
                  </Label>
                  <Select value={formScriptId} onValueChange={setFormScriptId}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="请选择脚本" />
                    </SelectTrigger>
                    <SelectContent>
                      {filteredScripts.map((script: Script) => (
                        <SelectItem key={script.id} value={script.id}>
                          {script.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 col-span-2">
                  <Label>
                    任务名称 <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    value={formTaskName}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setFormTaskName(e.target.value)
                    }
                    placeholder="请输入任务名称"
                  />
                </div>
                <div className="space-y-2">
                  <Label>负责人</Label>
                  <Input
                    value={formAssignee}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setFormAssignee(e.target.value)
                    }
                    placeholder="可选"
                  />
                </div>
                <div className="space-y-2">
                  <Label>截止时间</Label>
                  <Input
                    type="datetime-local"
                    value={formDeadline}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setFormDeadline(e.target.value)
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>状态</Label>
                  <Select
                    value={formStatus}
                    onValueChange={(val: string) =>
                      setFormStatus(val as EditingStatus)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {KANBAN_STATUS_ORDER.map((s: EditingStatus) => (
                        <SelectItem key={s} value={s}>
                          {STATUS_LABELS[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 col-span-2">
                  <Label>备注</Label>
                  <Textarea
                    value={formRemark}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      setFormRemark(e.target.value)
                    }
                    placeholder="请输入备注"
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
                  {isSubmitting && (
                    <Loader2 size={16} className="animate-spin" />
                  )}
                  {editingTask ? '保存修改' : '创建任务'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardContent>
      </Card>

      {/* 看板布局 */}
      {tasksLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 size={32} className="animate-spin text-primary" />
        </div>
      ) : (
        <div
          className="grid gap-4"
          style={{
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          }}
        >
          {KANBAN_STATUS_ORDER.map((columnStatus: EditingStatus) => {
            const columnTasks = tasksByStatus[columnStatus] ?? [];
            return (
              <div
                key={columnStatus}
                className={`flex flex-col bg-card/50 rounded-lg border border-card-border border-l-4 ${columnAccentMap[columnStatus]}`}
              >
                {/* 列标题 */}
                <div className="flex items-center justify-between p-4 pb-3">
                  <div className="flex items-center gap-2">
                    <Film size={16} className="text-muted-foreground" />
                    <h3 className="font-semibold text-sm text-foreground">
                      {STATUS_LABELS[columnStatus]}
                    </h3>
                    <Badge variant="secondary" className="text-xs min-w-[24px] justify-center">
                      {columnTasks.length}
                    </Badge>
                  </div>
                </div>

                {/* 任务卡片列表 */}
                <div className="flex-1 px-3 pb-3 space-y-3 overflow-y-auto max-h-[calc(100vh-280px)]">
                  {columnTasks.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-8 text-muted-foreground text-xs">
                      <Film size={24} className="mb-2 opacity-30" />
                      暂无任务
                    </div>
                  ) : (
                    columnTasks.map((task: EditingTask) => {
                      const nextStatus = NEXT_STATUS_MAP[task.status];
                      const buttonLabel =
                        NEXT_STATUS_BUTTON_LABEL[task.status] ?? '';
                      const overdue = isOverdue(task.deadline);

                      return (
                        <Card
                          key={task.id}
                          className="hover-elevate transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
                          onClick={() => openEditDialog(task)}
                        >
                          <CardContent className="p-3 space-y-2">
                            {/* 任务名称 */}
                            <h4
                              className="font-medium text-sm text-foreground line-clamp-2"
                              title={task.taskName}
                            >
                              {task.taskName}
                            </h4>

                            {/* 关联脚本 */}
                            <p className="text-xs text-muted-foreground truncate">
                              {getScriptTitle(task.scriptId)}
                            </p>

                            {/* 负责人 + 截止时间 */}
                            <div className="flex items-center gap-3 text-xs">
                              {task.assignee && (
                                <div className="flex items-center gap-1 text-muted-foreground">
                                  <User size={12} />
                                  <span>{task.assignee}</span>
                                </div>
                              )}
                              {task.deadline && (
                                <div
                                  className={`flex items-center gap-1 ${overdue ? 'text-red-400 font-medium' : 'text-muted-foreground'}`}
                                >
                                  <Clock size={12} />
                                  <span>{formatDeadline(task.deadline)}</span>
                                </div>
                              )}
                            </div>

                            {/* 状态 Badge */}
                            <Badge
                              variant="outline"
                              className={statusColorMap[task.status]}
                            >
                              {STATUS_LABELS[task.status]}
                            </Badge>

                            {/* 备注 */}
                            {task.remark && (
                              <p
                                className="text-xs text-muted-foreground truncate"
                                title={task.remark}
                              >
                                {task.remark}
                              </p>
                            )}

                            {/* 底部操作 */}
                            <div className="flex items-center gap-1 pt-1 border-t border-border/50">
                              {nextStatus && (
                                <Button
                                  size="sm"
                                  variant="default"
                                  className="flex-1 text-xs h-7"
                                  onClick={(
                                    e: React.MouseEvent<HTMLButtonElement>,
                                  ) => {
                                    e.stopPropagation();
                                    handleAdvanceStatus(task);
                                  }}
                                  disabled={statusUpdateMutation.isPending}
                                >
                                  {buttonLabel}
                                  <ChevronRight size={14} />
                                </Button>
                              )}
                              {!nextStatus && (
                                <div className="flex-1" />
                              )}
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                onClick={(
                                  e: React.MouseEvent<HTMLButtonElement>,
                                ) => {
                                  e.stopPropagation();
                                  openEditDialog(task);
                                }}
                                aria-label="编辑"
                              >
                                <Edit3 size={14} />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-destructive hover:text-destructive"
                                onClick={(
                                  e: React.MouseEvent<HTMLButtonElement>,
                                ) => {
                                  e.stopPropagation();
                                  handleDelete(task.id);
                                }}
                                aria-label="删除"
                              >
                                <Trash2 size={14} />
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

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
              删除后不可恢复，确定要删除这个剪辑任务吗？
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

export default EditingPage;
