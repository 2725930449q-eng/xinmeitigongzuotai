import {
  useState,
  useRef,
  useEffect,
  useCallback,
} from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Sparkles,
  Bot,
  Send,
  ArrowLeft,
  GripVertical,
  Loader2,
  Trash2,
  History,
  RotateCcw,
  Eye,
  Clock,
  AlertCircle,
  Save,
} from 'lucide-react';
import { toast } from 'sonner';
import { extractErrorMessage } from '@client/src/utils/error-message';

import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import {
  Card,
  CardContent,
} from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Textarea } from '@client/src/components/ui/textarea';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@client/src/components/ui/sheet';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Markdown } from '@client/src/components/ui/markdown';
import { EditableTitle } from '@client/src/components/ui/editable-title';
import {
  PlanningDocument,
  docBlocksToPlanningPatch,
} from '@client/src/components/planning-document';
import type { DocBlock } from '@client/src/components/planning-document/types';
import type { PlanningDocumentHandle } from '@client/src/components/planning-document/PlanningDocument';

import * as planningDocs from '@client/src/api/planning-docs';
import {
  WORKFLOW_STATUS_LABELS,
  type WorkflowStatus,
  type ContentPlanningDoc,
  type ContentPlanningConversationMessage,
  type PlanningVersionSummary,
  PLANNING_VERSION_TYPE_LABELS,
  type PlanningVersionType,
} from '@shared/api.interface';
import { showConfirm } from '@client/src/lib/local-ui';

const STATUS_COLOR_MAP: Record<WorkflowStatus, string> = {
  pending: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  in_progress: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  completed: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  approved: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
  published: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  archived: 'bg-zinc-500/20 text-zinc-300 border-zinc-500/30',
};

const VERSION_TYPE_COLOR_MAP: Record<PlanningVersionType, string> = {
  initial: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  ai_iterate: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
  manual_edit: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  rollback: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
};

// 对话消息类型（本地使用）
interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
}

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

const formatDateTime = (iso: string): string => {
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
};

const PlanningDocPage: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const planningId = id || '';

  // ===== 状态 =====
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [currentPlanning, setCurrentPlanning] =
    useState<ContentPlanningDoc | null>(null);
  const [docRevision, setDocRevision] = useState(0);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // ===== 分栏宽度（左侧文档区比例，默认 58%） =====
  const [leftWidthPct, setLeftWidthPct] = useState(58);
  const isDraggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // ===== 流式对话状态 =====
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamThinkingText, setStreamThinkingText] = useState('');
  const [streamPlanningText, setStreamPlanningText] = useState('');
  const docRef = useRef<PlanningDocumentHandle>(null);
  const isSavingRef = useRef(false);
  const planningRef = useRef<ContentPlanningDoc | null>(null);

  // ===== 版本历史状态 =====
  const [versionSheetOpen, setVersionSheetOpen] = useState(false);
  const [viewingVersionId, setViewingVersionId] = useState<string | null>(null);
  const [rollbackDialogOpen, setRollbackDialogOpen] = useState(false);
  const [rollbackTargetVersion, setRollbackTargetVersion] =
    useState<PlanningVersionSummary | null>(null);
  const [rollbackNote, setRollbackNote] = useState('');

  // 路由复用同一组件时，必须按新规划重新读取，不能沿用上一份内存状态。
  useEffect(() => {
    setCurrentPlanning(null);
    setViewingVersionId(null);
    setChatMessages([]);
    setStreamThinkingText('');
    setStreamPlanningText('');
    if (planningId) void queryClient.invalidateQueries({ queryKey: ['planning-doc-detail', planningId] });
  }, [planningId, queryClient]);

  // ===== Query: 规划详情 =====
  const { data: planningDetail, isLoading: planningLoading } = useQuery({
    queryKey: ['planning-doc-detail', planningId],
    queryFn: () => planningDocs.getById(planningId),
    enabled: !!planningId && !currentPlanning,
    refetchOnMount: 'always',
  });

  useEffect(() => {
    if (planningDetail && !currentPlanning) {
      setCurrentPlanning(planningDetail);
    }
  }, [planningDetail, currentPlanning]);

  // 同步到 ref
  useEffect(() => {
    planningRef.current = currentPlanning;
  }, [currentPlanning]);

  // ===== Query: 会话历史消息 =====
  const { data: conversationMessages, isLoading: messagesLoading } = useQuery({
    queryKey: ['planning-conversation-messages', planningId],
    queryFn: () => planningDocs.getConversationMessages(planningId),
    enabled: !!planningId,
  });

  useEffect(() => {
    if (conversationMessages?.items && conversationMessages.items.length > 0) {
      setChatMessages(
        conversationMessages.items.map(
          (m: ContentPlanningConversationMessage) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            createdAt: m.createdAt,
          }),
        ),
      );
    }
  }, [conversationMessages]);

  // 初始化欢迎消息
  useEffect(() => {
    if (
      chatMessages.length === 0 &&
      currentPlanning &&
      !messagesLoading &&
      !conversationMessages?.items?.length
    ) {
      setChatMessages([
        {
          id: 'welcome',
          role: 'assistant',
          content: `这是内容规划「${currentPlanning.title}」的对话空间。你可以让我调整规划的任何部分，比如调整发布节奏、增减阶段、修改配额等。`,
          createdAt: new Date().toISOString(),
        },
      ]);
    }
  }, [
    chatMessages.length,
    currentPlanning,
    messagesLoading,
    conversationMessages,
  ]);

  // ===== Query: 版本列表 =====
  const { data: versionList, isLoading: versionsLoading } = useQuery({
    queryKey: ['planning-doc-versions', planningId],
    queryFn: () => planningDocs.getVersions(planningId),
    enabled: !!planningId,
  });

  // ===== Query: 查看指定历史版本详情 =====
  const {
    data: historyPlanning,
    isLoading: historyLoading,
  } = useQuery({
    queryKey: ['planning-doc-detail', viewingVersionId],
    queryFn: () => planningDocs.getById(viewingVersionId!),
    enabled: !!viewingVersionId && viewingVersionId !== planningId,
  });

  // 当前展示的规划文档（当前版本或历史版本）
  const displayedPlanning = viewingVersionId
    ? viewingVersionId === planningId
      ? currentPlanning
      : historyPlanning
    : currentPlanning;
  const isViewingHistory = !!viewingVersionId && viewingVersionId !== planningId;

  // ===== Mutation: 回滚版本 =====
  const rollbackMutation = useMutation({
    mutationFn: ({
      targetVersionId,
      note,
    }: {
      targetVersionId: string;
      note?: string;
    }) => planningDocs.rollbackVersion(planningId, targetVersionId, note),
    onSuccess: (data) => {
      toast.success(`已回滚，新版本 v${data.version} 已生效`);
      setRollbackDialogOpen(false);
      setRollbackTargetVersion(null);
      setRollbackNote('');
      setVersionSheetOpen(false);
      setViewingVersionId(null);
      // 跳转到新的 current 版本
      navigate(`/planning/${data.newCurrentVersionId}`, { replace: true });
      // 刷新版本列表缓存
      void queryClient.invalidateQueries({
        queryKey: ['planning-doc-versions'],
      });
      void queryClient.invalidateQueries({
        queryKey: ['planning-doc-detail'],
      });
      void queryClient.invalidateQueries({ queryKey: ['planning-docs'] });
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '回滚失败'));
    },
    retry: false,
  });

  // ===== 版本操作 =====
  const handleViewVersion = (versionId: string): void => {
    setViewingVersionId(versionId);
    setVersionSheetOpen(false);
  };

  const handleReturnToCurrent = (): void => {
    setViewingVersionId(null);
  };

  const handleOpenRollbackDialog = (version: PlanningVersionSummary): void => {
    setRollbackTargetVersion(version);
    setRollbackNote('');
    setRollbackDialogOpen(true);
  };

  const handleConfirmRollback = (): void => {
    if (!rollbackTargetVersion) return;
    rollbackMutation.mutate({
      targetVersionId: rollbackTargetVersion.id,
      note: rollbackNote.trim() || undefined,
    });
  };

  // ===== Mutation: 重命名规划 =====
  const renameMutation = useMutation({
    mutationFn: (title: string) =>
      planningDocs.update(planningId, { title }),
    onSuccess: (data) => {
      setCurrentPlanning(data);
      void queryClient.invalidateQueries({
        queryKey: ['planning-doc-detail', planningId],
      });
      void queryClient.invalidateQueries({ queryKey: ['planning-docs'] });
      toast.success('规划名称已更新');
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '重命名失败'));
    },
    retry: false,
  });

  const handleRename = useCallback(
    (newTitle: string): Promise<void> => {
      return new Promise((resolve, reject) => {
        renameMutation.mutate(newTitle, {
          onSuccess: () => resolve(),
          onError: (err: unknown) => reject(err),
        });
      });
    },
    [renameMutation],
  );

  // ===== Mutation: 删除规划 =====
  const deleteMutation = useMutation({
    mutationFn: (pid: string) => planningDocs.remove(pid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['planning-docs'] });
      toast.success('规划已删除');
      navigate('/planning');
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '删除失败'));
    },
  });

  // ===== Mutation: 文档自动保存 =====
  const autoSaveMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) => {
      isSavingRef.current = true;
      return planningDocs.update(planningId, patch);
    },
    onSuccess: (data) => {
      setCurrentPlanning(data);
      void queryClient.invalidateQueries({
        queryKey: ['planning-doc-detail', planningId],
      });
      void queryClient.invalidateQueries({ queryKey: ['planning-docs'] });
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '自动保存失败'));
    },
    onSettled: () => {
      isSavingRef.current = false;
    },
  });

  const handleDocChange = (blocks: DocBlock[]): void => {
    if (!currentPlanning) return;
    const patch = docBlocksToPlanningPatch(blocks);
    if (Object.keys(patch).length === 0) return;
    // 先更新内存副本，再做防抖保存；显式保存按钮可以读取到最新编辑。
    setCurrentPlanning((previous) => previous ? { ...previous, ...patch } as ContentPlanningDoc : previous);
    autoSaveMutation.mutate(patch as Record<string, unknown>);
  };

  const savePlanningMutation = useMutation({
    mutationFn: async () => {
      if (!currentPlanning) throw new Error('规划尚未加载完成');
      const latestBlocks = docRef.current?.getCurrentBlocks();
      const latestPatch = latestBlocks ? docBlocksToPlanningPatch(latestBlocks) : {};
      docRef.current?.flushAutoSave();
      return planningDocs.update(planningId, {
        title: currentPlanning.title,
        ...latestPatch,
        ...(Object.keys(latestPatch).length === 0 ? {
          summary: currentPlanning.summary,
          publishRhythm: currentPlanning.publishRhythm,
          stagePlans: currentPlanning.stagePlans,
          contentCalendar: currentPlanning.contentCalendar,
          topicQuotas: currentPlanning.topicQuotas,
          pendingItems: currentPlanning.pendingItems,
          executionNotes: currentPlanning.executionNotes,
          status: currentPlanning.status,
        } : {}),
      });
    },
    onSuccess: (data) => {
      setCurrentPlanning(data);
      void queryClient.invalidateQueries({ queryKey: ['planning-doc-detail', planningId] });
      void queryClient.invalidateQueries({ queryKey: ['planning-docs'] });
      toast.success('内容规划已保存，返回后可继续打开');
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '内容规划保存失败，当前编辑仍保留')),
    retry: false,
  });

  // ===== 流式对话处理 =====
  const handleStreamChat = useCallback(
    async (message: string) => {
      if (!planningId || isStreaming) return;

      // 先添加用户消息
      const userMsg: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: message,
        createdAt: new Date().toISOString(),
      };
      setChatMessages((prev) => [...prev, userMsg]);

      // flush 自动保存
      docRef.current?.flushAutoSave();

      // 等待自动保存完成（最多等 3 秒）
      const waitStart = Date.now();
      while (isSavingRef.current && Date.now() - waitStart < 3000) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      // 重置流式状态
      setIsStreaming(true);
      setStreamThinkingText('');
      setStreamPlanningText('');

      // 添加占位的助手消息
      const assistantMsgId = `assistant-stream-${Date.now()}`;
      setChatMessages((prev) => [
        ...prev,
        {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          createdAt: new Date().toISOString(),
        },
      ]);

      try {
        await planningDocs.conversationChatStream(
          planningId,
          message,
          {
            onThinking: (text: string) => {
              setStreamThinkingText((prev) => prev + text);
              setChatMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, content: m.content + text }
                    : m,
                ),
              );
            },
            onPlanningText: (text: string) => {
              setStreamPlanningText((prev) => prev + text);
            },
            onPlanningStructured: (planning: ContentPlanningDoc) => {
              setCurrentPlanning(planning);
              setDocRevision((r: number) => r + 1);
              void queryClient.invalidateQueries({
                queryKey: ['planning-docs'],
              });
              void queryClient.invalidateQueries({
                queryKey: ['planning-doc-detail', planningId],
              });
            },
            onChatMessage: (savedMsg) => {
              setChatMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        id: savedMsg.id,
                        role: savedMsg.role as 'assistant',
                        content: savedMsg.content,
                        createdAt: savedMsg.createdAt,
                      }
                    : m,
                ),
              );
            },
            onDone: () => {
              setIsStreaming(false);
              setStreamThinkingText('');
              setStreamPlanningText('');
            },
            onError: (error: string) => {
              toast.error(error || 'AI 响应失败');
              setIsStreaming(false);
              setStreamThinkingText('');
              setStreamPlanningText('');
              setChatMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId && !m.content
                    ? { ...m, content: '⚠️ 响应失败，请重试' }
                    : m,
                ),
              );
            },
          },
          { planning: planningRef.current ?? undefined },
        );
      } catch (error) {
        toast.error(extractErrorMessage(error, 'AI 响应失败'));
        setIsStreaming(false);
        setStreamThinkingText('');
        setStreamPlanningText('');
      }
    },
    [planningId, isStreaming, queryClient],
  );

  // ===== 发送消息 =====
  const handleSendChatMessage = (): void => {
    const msg = chatInput.trim();
    if (!msg || isStreaming) return;
    setChatInput('');
    void handleStreamChat(msg);
  };

  const handleChatKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
  ): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendChatMessage();
    }
  };

  const handleBackToList = (): void => {
    navigate('/planning');
  };

  const handleDelete = async (): Promise<void> => {
    if (await showConfirm('确定要删除该内容规划吗？')) {
      deleteMutation.mutate(planningId);
    }
  };

  // ===== 拖拽分栏 =====
  const handleDragStart = (): void => {
    isDraggingRef.current = true;
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent): void => {
      if (!isDraggingRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.max(40, Math.min(75, pct));
      setLeftWidthPct(clamped);
    };

    const handleMouseUp = (): void => {
      isDraggingRef.current = false;
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  // 自动滚动到底部
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, isStreaming]);

  const status = (currentPlanning?.status || 'pending') as WorkflowStatus;
  const currentVersion = versionList?.items?.find(
    (v: PlanningVersionSummary) => v.isCurrent,
  );
  const viewingVersion = isViewingHistory
    ? versionList?.items?.find(
        (v: PlanningVersionSummary) => v.id === viewingVersionId,
      )
    : currentVersion;

  return (
    <div className="p-6 h-full flex flex-col">
      {/* 顶部标题栏 */}
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-3 flex-wrap">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleBackToList}
            aria-label="返回规划列表"
          >
            <ArrowLeft size={18} />
          </Button>
          <Badge
            className={STATUS_COLOR_MAP[status]}
            variant="outline"
          >
            {WORKFLOW_STATUS_LABELS[status]}
          </Badge>
          {isViewingHistory ? (
            <span className="text-[18px] font-semibold text-foreground">
              {displayedPlanning?.title || '内容规划'}
            </span>
          ) : (
            <EditableTitle
              value={currentPlanning?.title || '内容规划'}
              onSave={handleRename}
              maxLength={30}
              className="text-[18px] font-semibold text-foreground"
              iconSize={18}
            />
          )}
          {currentPlanning?.planTitle && (
            <span className="text-sm text-muted-foreground">
              所属方案：{currentPlanning.planTitle}
            </span>
          )}
          {/* 版本信息 */}
          {(viewingVersion || currentPlanning) && (
            <div className="flex items-center gap-2 ml-1">
              <Badge
                variant="outline"
                className={
                  viewingVersion
                    ? viewingVersion.isCurrent
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                }
              >
                v{viewingVersion?.version ?? currentPlanning?.version ?? 1} ·{' '}
                {viewingVersion?.isCurrent ?? true ? '当前版本' : '历史版本'}
              </Badge>
              <Badge
                variant="outline"
                className={
                  VERSION_TYPE_COLOR_MAP[
                    (viewingVersion?.versionType ??
                      currentPlanning?.versionType) || 'initial'
                  ]
                }
              >
                {
                  PLANNING_VERSION_TYPE_LABELS[
                    (viewingVersion?.versionType ??
                      currentPlanning?.versionType) || 'initial'
                  ]
                }
              </Badge>
              <Sheet open={versionSheetOpen} onOpenChange={setVersionSheetOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                  >
                    <History size={14} />
                    历史版本
                    {versionList?.totalVersions !== undefined && (
                      <span className="text-xs text-muted-foreground">
                        ({versionList.totalVersions})
                      </span>
                    )}
                  </Button>
                </SheetTrigger>
                <SheetContent className="w-[420px] sm:max-w-[420px] p-0 flex flex-col">
                  <SheetHeader className="px-5 py-4 border-b border-b-border">
                    <SheetTitle className="flex items-center gap-2 text-base">
                      <History size={18} />
                      版本历史（共{' '}
                      {versionList?.totalVersions ?? 0} 个版本）
                    </SheetTitle>
                  </SheetHeader>
                  <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
                    {versionsLoading && (
                      <div className="text-center text-muted-foreground py-8">
                        加载中...
                      </div>
                    )}
                    {!versionsLoading &&
                      versionList?.items?.map(
                        (v: PlanningVersionSummary) => (
                          <div
                            key={v.id}
                            className={`rounded-lg border p-3 transition-colors ${
                              v.isCurrent
                                ? 'border-emerald-500/40 bg-emerald-500/5'
                                : 'border-border hover:border-primary/40 hover:bg-muted/30'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-foreground">
                                  v{v.version}
                                </span>
                                <Badge
                                  variant="outline"
                                  className={
                                    VERSION_TYPE_COLOR_MAP[v.versionType]
                                  }
                                  style={{ fontSize: 11, padding: '0 6px' }}
                                >
                                  {
                                    PLANNING_VERSION_TYPE_LABELS[
                                      v.versionType
                                    ]
                                  }
                                </Badge>
                                {v.isCurrent && (
                                  <Badge
                                    variant="outline"
                                    className="bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                    style={{ fontSize: 11, padding: '0 6px' }}
                                  >
                                    当前
                                  </Badge>
                                )}
                              </div>
                            </div>
                            {v.iterationNote && (
                              <p className="text-sm text-foreground/80 mb-1.5 line-clamp-2">
                                {v.iterationNote}
                              </p>
                            )}
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-muted-foreground flex items-center gap-1">
                                <Clock size={12} />
                                {formatDateTime(v.createdAt)}
                              </span>
                              <div className="flex items-center gap-1">
                                {!v.isCurrent && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-2 text-xs gap-1"
                                      onClick={() => handleViewVersion(v.id)}
                                    >
                                      <Eye size={12} />
                                      查看
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-2 text-xs gap-1 text-amber-400 hover:text-amber-300"
                                      onClick={() =>
                                        handleOpenRollbackDialog(v)
                                      }
                                    >
                                      <RotateCcw size={12} />
                                      回滚
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        ),
                      )}
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          {currentPlanning && !isViewingHistory && (
            <Button
              variant="outline"
              onClick={() => savePlanningMutation.mutate()}
              disabled={savePlanningMutation.isPending || autoSaveMutation.isPending || isStreaming}
              title="立即保存当前内容规划"
            >
              <Save size={16} />
              {savePlanningMutation.isPending ? '保存中…' : '保存规划'}
            </Button>
          )}
          {currentPlanning && !isViewingHistory && (
            <Button
              variant="outline"
              className="text-red-400 hover:text-red-300 border-red-500/30"
              onClick={handleDelete}
              disabled={deleteMutation.isPending}
            >
              <Trash2 size={16} />
              删除
            </Button>
          )}
        </div>
      </div>

      {/* 历史版本提示条 */}
      {isViewingHistory && (
        <div className="mb-3 rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2 text-blue-300">
            <AlertCircle size={16} />
            <span className="text-sm">
              正在查看历史版本 v{viewingVersion?.version} · 不是当前生效版本
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={handleReturnToCurrent}>
            返回当前版本
          </Button>
        </div>
      )}

      {/* 左右分栏 */}
      <div
        ref={containerRef}
        className="flex gap-0 flex-1 min-h-0"
      >
        {/* 左栏：文档区（Word 风格） */}
        <div
          className="flex flex-col min-w-0 flex-shrink-0"
          style={{ width: `calc(${leftWidthPct}% - 3px)` }}
        >
          <div className="flex-1 overflow-y-auto overflow-x-hidden min-w-0">
            {planningLoading && !currentPlanning && !isStreaming && !isViewingHistory ? (
              <div className="text-center text-muted-foreground py-16">
                加载中...
              </div>
            ) : isViewingHistory && historyLoading ? (
              <div className="text-center text-muted-foreground py-16">
                加载历史版本...
              </div>
            ) : isStreaming && streamPlanningText && !isViewingHistory ? (
              /* 流式生成中：Markdown 实时预览 */
              <div className="pt-2">
                <div
                  className="mx-auto bg-white rounded-lg py-12 px-14"
                  style={{ maxWidth: 780 }}
                >
                  <Markdown className="streaming-markdown prose prose-slate max-w-none prose-p:my-3 prose-p:leading-[1.75] prose-headings:text-slate-800 prose-ul:my-3 prose-ol:my-3 prose-li:my-1 prose-table:my-5 prose-th:bg-slate-50 prose-th:border prose-th:px-3 prose-th:py-2 prose-th:text-left prose-th:text-slate-600 prose-th:text-[13px] prose-th:font-semibold prose-td:border prose-td:px-3 prose-td:py-2 prose-td:align-top prose-tr:even:bg-slate-50/50">
                    {streamPlanningText}
                  </Markdown>
                  <span className="inline-block w-2 h-5 bg-blue-500 ml-0.5 align-middle animate-pulse" />
                </div>
                <div className="text-center text-xs text-muted-foreground mt-4">
                  AI 正在生成规划内容，结构化后自动保存...
                </div>
              </div>
            ) : displayedPlanning && displayedPlanning.summary ? (
              <div className="pt-2">
                <PlanningDocument
                  ref={isViewingHistory ? undefined : docRef}
                  planning={displayedPlanning}
                  onChange={isViewingHistory ? undefined : handleDocChange}
                  autoSave={!isViewingHistory}
                  revisionKey={isViewingHistory ? viewingVersionId : docRevision}
                  readOnly={isViewingHistory}
                />
              </div>
            ) : (
              /* 空态 */
              <div className="h-full flex items-center justify-center">
                <div className="text-center max-w-md">
                  <div className="w-20 h-20 rounded-full bg-gradient-to-br from-violet-500/20 to-blue-500/20 flex items-center justify-center mx-auto mb-5">
                    <Sparkles size={32} className="text-violet-400" />
                  </div>
                  <h3 className="text-lg font-semibold text-foreground mb-2">
                    等待 AI 生成内容规划
                  </h3>
                  <p className="text-sm text-muted-foreground mb-6">
                    在右侧与 AI 小助手对话，描述你的需求。
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 拖拽条 */}
        <div
          className="flex w-[6px] cursor-col-resize items-center justify-center bg-muted/50 hover:bg-primary/20 transition-colors flex-shrink-0"
          onMouseDown={handleDragStart}
          role="separator"
          aria-label="调整宽度"
        >
          <GripVertical size={16} className="text-muted-foreground" />
        </div>

        {/* 右栏：AI 对话区 */}
        <Card className="flex flex-col flex-1 min-w-0 rounded-l-none rounded-r-lg">
          {/* AI 助手 header */}
          <div className="px-5 py-4 border-b border-border flex items-center gap-3 flex-shrink-0">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center">
              <Bot size={20} className="text-white" />
            </div>
            <div>
              <div className="font-semibold text-foreground">
                AI 内容规划助手
              </div>
              <div className="text-xs text-muted-foreground">
                对话式生成与修改你的内容规划
              </div>
            </div>
          </div>

          {/* 消息列表 */}
          {isViewingHistory ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <div className="text-center max-w-xs">
                <div className="w-14 h-14 rounded-full bg-muted/50 flex items-center justify-center mx-auto mb-4">
                  <History size={24} className="text-muted-foreground" />
                </div>
                <h4 className="text-sm font-semibold text-foreground mb-2">
                  历史版本不支持对话
                </h4>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  历史版本仅支持查看，如需调整请回滚为当前版本后再进行对话。
                </p>
                {viewingVersion && !viewingVersion.isCurrent && (
                  <Button
                    className="mt-4"
                    size="sm"
                    onClick={() => handleOpenRollbackDialog(viewingVersion)}
                  >
                    <RotateCcw size={14} className="mr-1.5" />
                    回滚到此版本
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {msg.role !== 'user' && (
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center flex-shrink-0 mr-2 mt-0.5">
                      <Bot size={14} className="text-white" />
                    </div>
                  )}
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                      msg.role === 'user'
                        ? 'bg-primary text-primary-foreground rounded-br-sm whitespace-pre-wrap'
                        : 'bg-muted text-foreground rounded-bl-sm'
                    }`}
                  >
                    {msg.role === 'assistant' ? (
                      <Markdown className="prose prose-sm prose-invert max-w-none prose-p:my-1.5 prose-li:my-0.5 prose-headings:text-foreground">
                        {msg.content}
                      </Markdown>
                    ) : (
                      <span className="whitespace-pre-wrap">{msg.content}</span>
                    )}
                  </div>
                </div>
              ))}
              {isStreaming && streamThinkingText === '' && (
                <div className="flex justify-start">
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center flex-shrink-0 mr-2">
                    <Bot size={14} className="text-white" />
                  </div>
                  <div className="bg-muted rounded-2xl rounded-bl-sm px-4 py-3 text-sm text-muted-foreground">
                    正在思考中...
                  </div>
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>
          )}

          {/* 输入区 */}
          {!isViewingHistory && (
            <div className="p-3 border-t border-border flex-shrink-0">
              <div className="flex gap-2 items-end">
                <Textarea
                  value={chatInput}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    setChatInput(e.target.value)
                  }
                  onKeyDown={handleChatKeyDown}
                  placeholder="告诉 AI 你的想法... (Enter 发送, Shift+Enter 换行)"
                  className="flex-1 resize-none min-h-[44px] max-h-[120px]"
                  rows={2}
                  disabled={isStreaming}
                />
                <Button
                  onClick={handleSendChatMessage}
                  disabled={!chatInput.trim() || isStreaming}
                  aria-label="发送消息"
                  className="h-10"
                >
                  {isStreaming ? (
                    <Loader2 className="animate-spin" size={16} />
                  ) : (
                    <Send size={16} />
                  )}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* 回滚确认对话框 */}
      <Dialog open={rollbackDialogOpen} onOpenChange={setRollbackDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RotateCcw size={18} className="text-amber-400" />
              确认回滚版本
            </DialogTitle>
            <DialogDescription>
              回滚将创建一个新版本并设为当前版本，现有内容不会被删除。
            </DialogDescription>
          </DialogHeader>
          {rollbackTargetVersion && (
            <div className="space-y-4">
              <div className="rounded-lg border border-border p-4 bg-muted/30 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">当前版本</span>
                  <span className="font-medium text-foreground">
                    v{currentVersion?.version ?? '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">回滚到</span>
                  <span className="font-medium text-amber-300">
                    v{rollbackTargetVersion.version}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">版本类型</span>
                  <Badge
                    variant="outline"
                    className={
                      VERSION_TYPE_COLOR_MAP[
                        rollbackTargetVersion.versionType
                      ]
                    }
                    style={{ fontSize: 11, padding: '0 6px' }}
                  >
                    {
                      PLANNING_VERSION_TYPE_LABELS[
                        rollbackTargetVersion.versionType
                      ]
                    }
                  </Badge>
                </div>
                {rollbackTargetVersion.iterationNote && (
                  <div className="pt-2 border-t border-border/60">
                    <span className="text-xs text-muted-foreground block mb-1">
                      迭代说明
                    </span>
                    <p className="text-sm text-foreground/80">
                      {rollbackTargetVersion.iterationNote}
                    </p>
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">
                  回滚说明（可选）
                </label>
                <Textarea
                  value={rollbackNote}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    setRollbackNote(e.target.value)
                  }
                  placeholder="填写本次回滚的原因或说明..."
                  className="resize-none min-h-[80px]"
                  rows={3}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRollbackDialogOpen(false)}
              disabled={rollbackMutation.isPending}
            >
              取消
            </Button>
            <Button
              onClick={handleConfirmRollback}
              disabled={rollbackMutation.isPending}
              className="bg-amber-600 hover:bg-amber-500 text-white"
            >
              {rollbackMutation.isPending ? (
                <>
                  <Loader2 className="animate-spin mr-2" size={14} />
                  回滚中...
                </>
              ) : (
                <>
                  <RotateCcw size={14} className="mr-1.5" />
                  确认回滚
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default PlanningDocPage;
