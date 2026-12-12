import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  CalendarClock,
  Layers,
  Target,
  Trash2,
  Edit3,
  ArrowRight,
  FileText,
  Bot,
  Send,
  X,
  ChevronUp,
  CheckCircle2,
  MessageSquare,
  Users,
  BarChart3,
  ArrowLeft,
  Save,
  RotateCcw,
  GripVertical,
  Loader2,
  Globe,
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
import { Input } from '@client/src/components/ui/input';
import { Textarea } from '@client/src/components/ui/textarea';
import { Label } from '@client/src/components/ui/label';
import { Switch } from '@client/src/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Markdown } from '@client/src/components/ui/markdown';
import { stripMarkdown } from '@client/src/utils/markdown';
import { EditableTitle } from '@client/src/components/ui/editable-title';
import { PlanDocument, docBlocksToPlanPatch } from '@client/src/components/plan-document';
import type { DocBlock } from '@client/src/components/plan-document/types';
import type { PlanDocumentHandle } from '@client/src/components/plan-document/PlanDocument';
import { planToDocBlocks } from '@client/src/components/plan-document/transform';

import * as plans from '@client/src/api/plans';
import * as accountsApi from '@client/src/api/accounts';
import * as clientsApi from '@client/src/api/clients';
import {
  WORKFLOW_STATUSES,
  WORKFLOW_STATUS_LABELS,
  type Plan,
  type WorkflowStatus,
  type PlanAssistantMessage,
  type PlanStage,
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

// 对话消息类型（本地使用，兼容 PlanConversationMessage 结构）
interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  modificationSummary?: string;
}

const PlansPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  // ===== 视图判断 =====
  const mode = searchParams.get('mode');
  const chatPlanId = searchParams.get('planId') || '';
  const isChatView = mode === 'chat' && chatPlanId;

  // ===== 通用状态 =====
  const [accountFilter, setAccountFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);

  // ===== 列表视图：AI 助手浮动面板状态 =====
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantMessages, setAssistantMessages] = useState<PlanAssistantMessage[]>([]);
  const [assistantInput, setAssistantInput] = useState('');
  const [enableWebSearch, setEnableWebSearch] = useState(true);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // ===== 生成方案表单状态 =====
  const [genAccountId, setGenAccountId] = useState('');
  const [genClientId, setGenClientId] = useState('');
  const [genTitle, setGenTitle] = useState('');
  const [genIndustry, setGenIndustry] = useState('');

  const selectedId = searchParams.get('planId') || '';

  // ===== 会话视图状态 =====
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatPlan, setChatPlan] = useState<Plan | null>(null);
  const [docRevision, setDocRevision] = useState(0);
  const [editMode, setEditMode] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editGoalBreakdown, setEditGoalBreakdown] = useState({ goal: '', period: '', kpi: '' });
  const [editAudiencePlatform, setEditAudiencePlatform] = useState({ wechatStrategy: '', douyinStrategy: '' });
  const [editContentSystem, setEditContentSystem] = useState({
    topicDirections: '',
    contentFormats: '',
    contentMix: '',
    publishRhythm: '',
  });
  const [editStages, setEditStages] = useState<PlanStage[]>([]);
  const [editExecutionReview, setEditExecutionReview] = useState({
    executionChain: '',
    metricBaseline: '',
    reviewCycle: '',
  });
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // ===== 分栏宽度（对话区比例，默认 42%） =====
  const [leftWidthPct, setLeftWidthPct] = useState(42);
  const isDraggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // ===== 流式对话状态 =====
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamThinkingText, setStreamThinkingText] = useState('');
  const [streamPlanText, setStreamPlanText] = useState('');
  const [planPreviewError, setPlanPreviewError] = useState('');
  const streamAbortRef = useRef<AbortController | null>(null);
  const docRef = useRef<PlanDocumentHandle>(null);
  const isSavingRef = useRef(false);
  const chatPlanRef = useRef<Plan | null>(null);

  // 路由复用时清空旧方案内存，返回/切换方案必须重新读取服务器。
  useEffect(() => {
    setChatPlan(null);
    setChatMessages([]);
    setStreamThinkingText('');
    setStreamPlanText('');
    setPlanPreviewError('');
  }, [chatPlanId]);

  // ===== Query: plans 列表 =====
  const { data: plansData, isLoading: plansLoading } = useQuery({
    queryKey: ['plans', accountFilter, statusFilter],
    queryFn: () =>
      plans.getList({
        page: 1,
        pageSize: 100,
        accountId: accountFilter || undefined,
        status: statusFilter || undefined,
      }),
    enabled: !isChatView,
  });

  // ===== Query: 单方案详情（会话视图用） =====
  const { data: chatPlanDetail, isLoading: chatPlanLoading } = useQuery({
    queryKey: ['plan-detail', chatPlanId],
    queryFn: () => plans.getById(chatPlanId),
    enabled: isChatView && !!chatPlanId && !chatPlan,
    refetchOnMount: 'always',
  });

  // 当 chatPlanDetail 加载完成且 chatPlan 为空时，初始化 chatPlan
  useEffect(() => {
    if (chatPlanDetail && !chatPlan) {
      setChatPlan(chatPlanDetail);
    }
  }, [chatPlanDetail, chatPlan]);

  // 同步 chatPlan 到 ref，供异步操作中获取最新值
  useEffect(() => {
    chatPlanRef.current = chatPlan;
  }, [chatPlan]);

  // ===== Query: 会话历史消息 =====
  const { data: conversationMessages, isLoading: messagesLoading } = useQuery({
    queryKey: ['conversation-messages', chatPlanId],
    queryFn: () => plans.getConversationMessages(chatPlanId),
    enabled: isChatView && !!chatPlanId,
  });

  // 历史消息加载完成后写入 chatMessages
  useEffect(() => {
    if (conversationMessages?.items && conversationMessages.items.length > 0) {
      setChatMessages(
        conversationMessages.items.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          createdAt: m.createdAt,
        })),
      );
    }
  }, [conversationMessages]);

  // 进入会话视图时初始化欢迎消息（仅当没有历史消息时）
  useEffect(() => {
    if (
      isChatView &&
      chatMessages.length === 0 &&
      chatPlan &&
      !messagesLoading &&
      !conversationMessages?.items?.length
    ) {
      setChatMessages([
        {
          id: 'welcome',
          role: 'assistant',
          content: `这是方案「${chatPlan.title}」的对话空间。你可以让我修改方案的任何部分，或补充信息后重新生成。`,
          createdAt: new Date().toISOString(),
        },
      ]);
    }
  }, [isChatView, chatPlan, chatMessages.length, messagesLoading, conversationMessages]);

  // ===== Query: accounts =====
  const { data: accountsData } = useQuery({
    queryKey: ['accounts-all'],
    queryFn: () => accountsApi.getList({ page: 1, pageSize: 100 }),
  });

  // ===== Query: clients =====
  const { data: clientsData } = useQuery({
    queryKey: ['clients-all'],
    queryFn: () => clientsApi.getList({ page: 1, pageSize: 100 }),
  });

  const planList: Plan[] = plansData?.items || [];

  const selectedPlan = useMemo(
    () => planList.find((p: Plan) => p.id === selectedId) ?? null,
    [planList, selectedId],
  );

  const accountOptions = accountsData?.items ?? [];
  const clientOptions = clientsData?.items ?? [];

  // ===== Mutation: 普通生成方案 =====
  const generateMutation = useMutation({
    mutationFn: () =>
      plans.generate({
        accountId: genAccountId,
        clientId: genClientId || undefined,
        title: genTitle,
        industry: genIndustry || undefined,
      }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['plans'] });
      setGenerateDialogOpen(false);
      setGenAccountId('');
      setGenClientId('');
      setGenTitle('');
      setGenIndustry('');
      if (data.plan?.id) {
        setSearchParams({ planId: data.plan.id });
      }
      toast.success('方案生成成功');
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '方案生成失败'));
    },
  });

  // ===== Mutation: 重命名方案 =====
  const renamePlanMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      plans.update(id, { title }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['plans'] });
      toast.success('方案名称已更新');
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '重命名失败'));
    },
    retry: false,
  });

  const handleRenamePlan = useCallback(
    (id: string, newTitle: string): Promise<void> => {
      return new Promise((resolve, reject) => {
        renamePlanMutation.mutate(
          { id, title: newTitle },
          {
            onSuccess: () => resolve(),
            onError: (err: unknown) => reject(err),
          },
        );
      });
    },
    [renamePlanMutation],
  );

  // ===== Mutation: 删除方案 =====
  const deleteMutation = useMutation({
    mutationFn: (id: string) => plans.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['plans'] });
      setSearchParams({});
      toast.success('方案已删除');
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '删除失败'));
    },
  });

  // ===== Mutation: AI 助手对话（列表视图浮动面板） =====
  const assistantMutation = useMutation({
    mutationFn: ({
      planId,
      message,
      enableWebSearch: webSearch,
      history: msgHistory,
    }: {
      planId: string;
      message: string;
      enableWebSearch?: boolean;
      history?: PlanAssistantMessage[];
    }) => plans.assistantChat(planId, message, webSearch, msgHistory as unknown as Array<Record<string, unknown>>),
    onSuccess: (data) => {
      setAssistantMessages((prev) => [...prev, data.message]);
      if (data.updatedPlan) {
        void queryClient.invalidateQueries({ queryKey: ['plans'] });
      }
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, 'AI 助手响应失败'));
    },
  });

  // ===== Mutation: 开始会话 =====
  const startConversationMutation = useMutation({
    mutationFn: () =>
      plans.startConversation({
        accountId: genAccountId,
        clientId: genClientId || undefined,
        industry: genIndustry || undefined,
      }),
    onSuccess: (data) => {
      setGenerateDialogOpen(false);
      setGenAccountId('');
      setGenClientId('');
      setGenTitle('');
      setGenIndustry('');
      // 初始化会话消息
      setChatMessages([
        {
          id: 'welcome-' + data.planId,
          role: data.message.role,
          content: data.message.content,
          createdAt: data.message.createdAt,
        },
      ]);
      setChatPlan(null);
      setEditMode(false);
      // 跳转到会话视图
      setSearchParams({ mode: 'chat', planId: data.planId });
      toast.success('会话已开始');
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '开始会话失败'));
    },
  });

  // ===== 流式对话处理 =====
  const handleStreamChat = useCallback(
    async (message: string) => {
      if (!chatPlanId || isStreaming) return;

      // 先添加用户消息
      const userMsg: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: message,
        createdAt: new Date().toISOString(),
      };
      setChatMessages((prev) => [...prev, userMsg]);

      // 先 flush 自动保存，等待保存完成，确保数据库是最新的
      docRef.current?.flushAutoSave();

      // 等待自动保存完成（最多等 3 秒）
      const waitStart = Date.now();
      while (isSavingRef.current && Date.now() - waitStart < 3000) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      // 重置流式状态
      setIsStreaming(true);
      setPlanPreviewError('');
      setStreamThinkingText('');
      setStreamPlanText('');

      // 添加占位的助手消息（流式填充）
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
        await plans.conversationChatStream(
          chatPlanId,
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
            onPlanText: (text: string) => {
              // 正文只进左侧文档预览，不重复灌入右侧聊天气泡。
              setStreamPlanText((prev) => prev + text);
            },
            onPlanStructured: (plan: Plan) => {
              setChatPlan(plan);
              setDocRevision((r: number) => r + 1);
              void queryClient.invalidateQueries({ queryKey: ['plans'] });
              void queryClient.invalidateQueries({
                queryKey: ['plan-detail', chatPlanId],
              });
            },
            onChatMessage: (savedMsg) => {
              setChatMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        id: savedMsg.id,
                        content: savedMsg.content,
                        role: savedMsg.role as 'assistant',
                        createdAt: savedMsg.createdAt,
                      }
                    : m,
                ),
              );
            },
            onDone: () => {
              setIsStreaming(false);
              setStreamThinkingText('');
              setStreamPlanText('');
            },
            onError: (error: string) => {
              toast.error(error || 'AI 响应失败');
              setIsStreaming(false);
              setStreamThinkingText('');
              setPlanPreviewError(error || '正文尚未确认保存；原方案保持不变。');
              setChatMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId && !m.content
                    ? { ...m, content: '⚠️ 响应失败，请重试' }
                    : m,
                ),
              );
            },
          },
          { plan: chatPlanRef.current ?? undefined },
        );
      } catch (error) {
        toast.error(extractErrorMessage(error, 'AI 响应失败'));
        setIsStreaming(false);
        setStreamThinkingText('');
        setPlanPreviewError('请求未完成，正文尚未确认保存；原方案保持不变。');
      }
    },
    [chatPlanId, isStreaming, queryClient],
  );

  // ===== Mutation: 确认生成方案 =====
  const conversationGenerateMutation = useMutation({
    mutationFn: () => plans.conversationGenerate(chatPlanId),
    onSuccess: (data) => {
      setChatPlan(data.plan);
      setDocRevision((r: number) => r + 1);
      void queryClient.invalidateQueries({ queryKey: ['plans'] });
      void queryClient.invalidateQueries({ queryKey: ['plan-detail', chatPlanId] });
      setChatMessages((prev) => [
        ...prev,
        {
          id: `system-${Date.now()}`,
          role: 'system',
          content: '✅ 方案已生成，左侧文档已更新。你可以继续让我调整任何部分。',
          createdAt: new Date().toISOString(),
        },
      ]);
      toast.success('方案生成成功');
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '方案生成失败'));
    },
  });

  // ===== Mutation: 更新方案（编辑模式保存） =====
  const updatePlanMutation = useMutation({
    mutationFn: () =>
      plans.update(chatPlanId, {
        title: editTitle,
        // @ts-expect-error 扩展字段，后端支持
        summary: editSummary,
        goalBreakdown: editGoalBreakdown,
        audiencePlatform: editAudiencePlatform,
        contentSystem: editContentSystem,
        stages: editStages,
        executionReview: editExecutionReview,
      }),
    onSuccess: (data) => {
      setChatPlan(data);
      void queryClient.invalidateQueries({ queryKey: ['plans'] });
      void queryClient.invalidateQueries({ queryKey: ['plan-detail', chatPlanId] });
      setEditMode(false);
      toast.success('方案已保存');
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '保存失败'));
    },
  });

  // ===== Mutation: 文档自动保存 =====
  const autoSaveMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) => {
      isSavingRef.current = true;
      return plans.update(chatPlanId, patch as any);
    },
    onSuccess: (data) => {
      setChatPlan(data);
      void queryClient.invalidateQueries({ queryKey: ['plans'] });
      void queryClient.invalidateQueries({ queryKey: ['plan-detail', chatPlanId] });
    },
    onError: (error: unknown) => {
      toast.error(extractErrorMessage(error, '自动保存失败'));
    },
    onSettled: () => {
      isSavingRef.current = false;
    },
  });

  const handleDocChange = (blocks: DocBlock[]): void => {
    if (!chatPlan) return;
    const patch = docBlocksToPlanPatch(blocks);
    if (Object.keys(patch).length === 0) return;
    setChatPlan((previous) => previous ? { ...previous, ...patch } as Plan : previous);
    autoSaveMutation.mutate(patch as Record<string, unknown>);
  };

  const savePlanNowMutation = useMutation({
    mutationFn: async () => {
      if (!chatPlan) throw new Error('方案尚未加载完成');
      const latestBlocks = docRef.current?.getCurrentBlocks();
      const latestPatch = latestBlocks ? docBlocksToPlanPatch(latestBlocks) : {};
      docRef.current?.flushAutoSave();
      return plans.update(chatPlanId, {
        title: chatPlan.title,
        ...latestPatch,
        ...(Object.keys(latestPatch).length === 0 ? {
          summary: chatPlan.summary,
          goalBreakdown: chatPlan.goalBreakdown,
          audiencePlatform: chatPlan.audiencePlatform,
          contentSystem: chatPlan.contentSystem,
          stages: chatPlan.stages,
          executionReview: chatPlan.executionReview,
        } : {}),
      } as any);
    },
    onSuccess: (data) => {
      setChatPlan(data);
      void queryClient.invalidateQueries({ queryKey: ['plans'] });
      void queryClient.invalidateQueries({ queryKey: ['plan-detail', chatPlanId] });
      toast.success('方案已保存，返回后可继续打开');
    },
    onError: (error: unknown) => toast.error(extractErrorMessage(error, '方案保存失败，当前编辑仍保留')),
    retry: false,
  });

  // ===== 处理函数 =====

  const handleAccountChange = (accountId: string): void => {
    setGenAccountId(accountId);
    const account = accountOptions.find(
      (acc) => acc.id === accountId,
    );
    if (account?.clientId) {
      setGenClientId(account.clientId);
    }
  };

  const handleGenerate = (): void => {
    if (!genAccountId) {
      toast.error('请选择账号');
      return;
    }
    if (!genTitle.trim()) {
      toast.error('请输入方案标题');
      return;
    }
    generateMutation.mutate();
  };

  const handleStartConversation = (): void => {
    if (!genAccountId) {
      toast.error('请选择账号');
      return;
    }
    startConversationMutation.mutate();
  };

  const handleSelectPlan = (id: string): void => {
    setSearchParams({ mode: 'chat', planId: id });
  };

  const handleBackToList = (): void => {
    setSearchParams({});
    setChatMessages([]);
    setChatPlan(null);
    setEditMode(false);
  };

  const handleDeletePlan = async (id: string): Promise<void> => {
    if (await showConfirm('确定要删除该方案吗？')) {
      deleteMutation.mutate(id);
    }
  };

  const handleGoToPlanning = (planId: string): void => {
    navigate(`/planning?planId=${planId}`);
  };

  const handleOpenAssistant = (): void => {
    setAssistantOpen(true);
    if (assistantMessages.length === 0) {
      setAssistantMessages([
        {
          id: 'welcome',
          role: 'assistant',
          content:
            '你好！我是方案 AI 小助手 👋\n\n我精通《新媒体账号内容方案制作标准》的 8 个角度，可以帮你：\n• 调整方案目标与 KPI\n• 优化内容策略与选题方向\n• 修改阶段规划的时长/数量/重点\n• 补充平台适配策略\n• 完善执行与复盘机制\n\n直接告诉我你想怎么改，我会给出专业建议。',
          createdAt: new Date().toISOString(),
        },
      ]);
    }
  };

  const handleSendAssistantMessage = (e: React.FormEvent): void => {
    e.preventDefault();
    const msg = assistantInput.trim();
    if (!msg || !selectedId || assistantMutation.isPending) return;

    setAssistantMessages((prev) => [
      ...prev,
      {
        id: `user_${Date.now()}`,
        role: 'user',
        content: msg,
        createdAt: new Date().toISOString(),
      },
    ]);
    setAssistantInput('');
    assistantMutation.mutate({
      planId: selectedId,
      message: msg,
      enableWebSearch,
      history: assistantMessages,
    });
  };

  // ===== 会话视图：发送消息 =====
  const handleSendChatMessage = (): void => {
    const msg = chatInput.trim();
    if (!msg || isStreaming) return;

    setChatInput('');
    void handleStreamChat(msg);
  };

  const handleChatKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendChatMessage();
    }
  };

  // ===== 会话视图：生成方案 =====
  const handleGenerateInChat = (): void => {
    if (isStreaming) return;
    void handleStreamChat('请按8个标准角度生成完整的新媒体运营方案');
  };

  // ===== 编辑模式 =====
  const enterEditMode = (): void => {
    if (!chatPlan) return;
    setEditTitle(chatPlan.title);
    setEditSummary(chatPlan.summary);
    setEditGoalBreakdown({
      goal: chatPlan.goalBreakdown?.goal ?? '',
      period: chatPlan.goalBreakdown?.period ?? '',
      kpi: chatPlan.goalBreakdown?.kpi ?? '',
    });
    setEditAudiencePlatform({
      wechatStrategy: chatPlan.audiencePlatform?.wechatStrategy ?? '',
      douyinStrategy: chatPlan.audiencePlatform?.douyinStrategy ?? '',
    });
    setEditContentSystem({
      topicDirections: chatPlan.contentSystem?.topicDirections ?? '',
      contentFormats: chatPlan.contentSystem?.contentFormats ?? '',
      contentMix: chatPlan.contentSystem?.contentMix ?? '',
      publishRhythm: chatPlan.contentSystem?.publishRhythm ?? '',
    });
    setEditStages(chatPlan.stages ? [...chatPlan.stages] : []);
    setEditExecutionReview({
      executionChain: chatPlan.executionReview?.executionChain ?? '',
      metricBaseline: chatPlan.executionReview?.metricBaseline ?? '',
      reviewCycle: chatPlan.executionReview?.reviewCycle ?? '',
    });
    setEditMode(true);
  };

  const cancelEditMode = (): void => {
    setEditMode(false);
  };

  const saveEditMode = (): void => {
    updatePlanMutation.mutate();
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
      const clamped = Math.max(30, Math.min(60, pct));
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
  }, [chatMessages, isStreaming, isChatView]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [assistantMessages, assistantMutation.isPending]);

  // ========== 渲染 ==========

  // ====== 会话视图 ======
  if (isChatView) {
    return (
      <div className="p-6 h-full flex flex-col">
        {/* 顶部标题栏 */}
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleBackToList}
              aria-label="返回方案列表"
            >
              <ArrowLeft size={18} />
            </Button>
            {chatPlan?.status && (
              <Badge
                className={STATUS_COLOR_MAP[chatPlan.status]}
                variant="outline"
              >
                {WORKFLOW_STATUS_LABELS[chatPlan.status]}
              </Badge>
            )}
            <span className="text-[18px] font-semibold text-foreground">方案制作</span>
          </div>
          <div className="flex items-center gap-2">
            {chatPlan && (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => docRef.current?.undo()}
                  title="撤销（Ctrl+Z）"
                >
                  <RotateCcw size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => docRef.current?.redo()}
                  title="重做（Ctrl+Shift+Z）"
                >
                  <RotateCcw size={16} className="scale-x-[-1]" />
                </Button>
              </>
            )}
            {chatPlan && (
              <Button
                variant="outline"
                onClick={() => savePlanNowMutation.mutate()}
                disabled={savePlanNowMutation.isPending || autoSaveMutation.isPending || isStreaming}
                title="立即保存当前方案"
              >
                <Save size={16} />
                {savePlanNowMutation.isPending ? '保存中…' : '保存方案'}
              </Button>
            )}
            {chatPlan && chatPlan.status === 'completed' && (
              <Button
                variant="outline"
                onClick={() => handleGoToPlanning(chatPlan.id)}
              >
                生成内容规划
                <ArrowRight size={16} />
              </Button>
            )}
            {chatPlan && (
              <Button
                variant="outline"
                className="text-red-400 hover:text-red-300 border-red-500/30"
                onClick={() => handleDeletePlan(chatPlan.id)}
                disabled={deleteMutation.isPending}
              >
                <Trash2 size={16} />
                删除
              </Button>
            )}
          </div>
        </div>

        {/* 左右分栏 */}
        <div
          ref={containerRef}
          className="flex gap-0 flex-1 min-h-0 md:flex-row-reverse flex-col"
        >
          {/* 右栏：AI 对话区 */}
          <Card
            className="flex flex-col flex-shrink-0 rounded-none md:rounded-r-lg md:rounded-l-none rounded-t-lg md:border-b-0 border-b"
            style={{ width: `calc(${leftWidthPct}% - 3px)`, minWidth: 0 }}
          >
            {/* AI 助手 header */}
            <div className="px-5 py-4 border-b border-border flex items-center gap-3 flex-shrink-0 rounded-md">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center">
                <Bot size={20} className="text-white" />
              </div>
              <div>
                <div className="font-semibold text-foreground">AI 方案助手</div>
                <div className="text-xs text-muted-foreground">
                  对话式生成与修改你的运营方案
                </div>
              </div>
            </div>

            {/* 消息列表 */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.role !== 'user' && (
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center flex-shrink-0 mr-2 mt-0.5">
                      {msg.role === 'system' ? (
                        <CheckCircle2 size={14} className="text-white" />
                      ) : (
                        <Bot size={14} className="text-white" />
                      )}
                    </div>
                  )}
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                      msg.role === 'user'
                        ? 'bg-primary text-primary-foreground rounded-br-sm whitespace-pre-wrap'
                        : msg.role === 'system'
                          ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 rounded-bl-sm text-xs'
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

            {/* 快捷操作 */}
            <div className="px-4 pt-2 pb-1 flex-shrink-0">
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-center gap-2 border-violet-500/30 text-violet-300 hover:bg-violet-500/10"
                onClick={handleGenerateInChat}
                disabled={conversationGenerateMutation.isPending}
              >
                <Sparkles size={14} />
                {conversationGenerateMutation.isPending
                  ? '正在生成方案...'
                  : '生成完整方案（按 8 个标准角度）'}
              </Button>
            </div>

            {/* 输入区 */}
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
                  disabled={
                    !chatInput.trim() || isStreaming
                  }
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
          </Card>

          {/* 拖拽条 */}
          <div
            className="hidden md:flex w-[6px] cursor-col-resize items-center justify-center bg-muted/50 hover:bg-primary/20 transition-colors flex-shrink-0"
            onMouseDown={handleDragStart}
            role="separator"
            aria-label="调整宽度"
          >
            <GripVertical size={16} className="text-muted-foreground" />
          </div>

          {/* 左栏：方案内容区（Word 文档风格） */}
          <div className="flex-1 flex flex-col min-w-0">
            {/* 方案文档内容 */}
            <div className="flex-1 overflow-y-auto">
              {chatPlanLoading && !chatPlan && !isStreaming ? (
                <div className="text-center text-muted-foreground py-16">
                  加载中...
                </div>
              ) : (isStreaming || planPreviewError) && streamPlanText ? (
                /* 流式生成中：Markdown 实时预览 */
                <div className="pt-2">
                  <div
                    className="mx-auto bg-white rounded-lg py-12 px-14"
                    style={{ maxWidth: 780 }}
                  >
                    <Markdown className="streaming-markdown prose prose-slate max-w-none prose-p:my-3 prose-p:leading-[1.75] prose-headings:text-slate-800 prose-ul:my-3 prose-ol:my-3 prose-li:my-1 prose-table:my-5 prose-th:bg-slate-50 prose-th:border prose-th:px-3 prose-th:py-2 prose-th:text-left prose-th:text-slate-600 prose-th:text-[13px] prose-th:font-semibold prose-td:border prose-td:px-3 prose-td:py-2 prose-td:align-top prose-tr:even:bg-slate-50/50">
                      {streamPlanText}
                    </Markdown>
                    {isStreaming && <span className="inline-block w-2 h-5 bg-blue-500 ml-0.5 align-middle animate-pulse" />}
                  </div>
                  <div className="text-center text-xs text-muted-foreground mt-4">
                    {planPreviewError ? `⚠️ ${planPreviewError} 当前仅为未保存预览，可先复制正文；刷新或离开页面会丢失此预览，原方案及对话不删除。` : 'AI 正在生成方案正文，保存成功后会明确确认…'}
                    {planPreviewError && <Button variant="outline" size="sm" className="ml-2" onClick={() => { setPlanPreviewError(''); setStreamPlanText(''); }}>查看原已保存方案</Button>}
                  </div>
                </div>
              ) : chatPlan && chatPlan.summary ? (
                <div className="pt-2">
                  <PlanDocument
                    ref={docRef}
                    plan={chatPlan}
                    onChange={handleDocChange}
                    autoSave={true}
                    revisionKey={docRevision}
                  />
                </div>
              ) : (
                /* 空态：方案还未生成 */
                <div className="h-full flex items-center justify-center">
                  <div className="text-center max-w-md">
                    <div className="w-20 h-20 rounded-full bg-gradient-to-br from-violet-500/20 to-blue-500/20 flex items-center justify-center mx-auto mb-5">
                      <Sparkles size={32} className="text-violet-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-foreground mb-2">
                      等待 AI 生成方案
                    </h3>
                    <p className="text-sm text-muted-foreground mb-6">
                      在右侧与 AI 小助手对话，描述你的需求和目标。
                      当你准备好时，点击下方按钮按 8 个标准角度生成完整方案。
                    </p>
                    <Button
                      onClick={handleGenerateInChat}
                      disabled={conversationGenerateMutation.isPending || isStreaming}
                      className="gap-2"
                    >
                      <Sparkles size={16} />
                      {conversationGenerateMutation.isPending
                        ? '正在生成中...'
                        : '生成完整方案'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ====== 列表视图（原有布局） ======
  return (
    <div className="p-6 h-full flex flex-col">
      <div className="mb-6">
        <h1 className="text-[28px] font-bold text-foreground">方案制作</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          AI 根据账号档案与客户信息生成完整运营方案
        </p>
      </div>

      <div className="flex gap-4 flex-1 min-h-0">
        {/* 左侧列表区 */}
        <Card className="w-[380px] flex flex-col flex-shrink-0">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg">方案列表</CardTitle>
              <Dialog open={generateDialogOpen} onOpenChange={setGenerateDialogOpen}>
                <DialogTrigger asChild>
                  <Button size="sm">
                    <Sparkles size={16} />
                    AI 生成方案
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>AI 生成运营方案</DialogTitle>
                    <DialogDescription>
                      基于账号档案和客户信息，AI 一键生成完整的运营方案
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-2">
                    <div className="space-y-2">
                      <Label>
                        选择账号 <span className="text-red-500">*</span>
                      </Label>
                      <Select
                        value={genAccountId}
                        onValueChange={handleAccountChange}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="请选择账号" />
                        </SelectTrigger>
                        <SelectContent>
                          {accountOptions.map((acc) => (
                            <SelectItem key={acc.id} value={acc.id}>
                              {acc.accountName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>选择客户（可选）</Label>
                      <Select value={genClientId} onValueChange={setGenClientId}>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="请选择客户" />
                        </SelectTrigger>
                        <SelectContent>
                          {clientOptions.map((cli) => (
                            <SelectItem key={cli.id} value={cli.id}>
                              {cli.clientName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>
                        方案标题 <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        value={genTitle}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setGenTitle(e.target.value)
                        }
                        placeholder="请输入方案标题"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>行业/补充说明</Label>
                      <Textarea
                        value={genIndustry}
                        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                          setGenIndustry(e.target.value)
                        }
                        placeholder="可填写行业特点、业务背景、特殊要求等，帮助 AI 生成更精准的方案"
                        rows={3}
                      />
                    </div>
                    <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-3 text-xs text-blue-300 flex items-start gap-2">
                      <Sparkles size={14} className="mt-0.5 flex-shrink-0" />
                      <span>
                        将按《新媒体账号内容方案制作标准》的 8 个标准角度生成方案：账号定位 / 客户与业务 / 受众洞察 / 平台适配 / 目标与指标 / 内容策略 / 竞争与趋势 / 执行与验证
                      </span>
                    </div>
                    {/* 选择生成模式 */}
                    {(startConversationMutation.isPending || generateMutation.isPending) && (
                      <div className="bg-primary/10 border border-primary/20 rounded-lg p-3 flex items-center gap-3">
                        <Loader2 className="animate-spin text-primary" size={18} />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium text-foreground">
                            {startConversationMutation.isPending ? '正在准备对话…' : 'AI 正在生成方案…'}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            AI 正在根据账号信息和需求生成内容，预计需要 10-30 秒，请稍候
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <Button
                        variant="outline"
                        onClick={handleStartConversation}
                        disabled={startConversationMutation.isPending || generateMutation.isPending}
                        className="flex-col h-auto py-3 gap-1"
                      >
                        {startConversationMutation.isPending ? (
                          <>
                            <Loader2 className="animate-spin" size={16} />
                            <span className="text-sm font-medium">准备中…</span>
                          </>
                        ) : (
                          <>
                            <span className="text-sm font-medium">对话式生成</span>
                            <span className="text-[10px] text-muted-foreground">
                              边聊边调整，逐步完善
                            </span>
                          </>
                        )}
                      </Button>
                      <Button
                        onClick={handleGenerate}
                        disabled={startConversationMutation.isPending || generateMutation.isPending}
                        className="flex-col h-auto py-3 gap-1"
                      >
                        {generateMutation.isPending ? (
                          <>
                            <Loader2 className="animate-spin" size={16} />
                            <span className="text-sm font-medium">生成中…</span>
                          </>
                        ) : (
                          <>
                            <span className="text-sm font-medium">一键生成</span>
                            <span className="text-[10px] opacity-80">
                              直接生成完整方案
                            </span>
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          </CardHeader>

          <div className="px-6 pb-4 flex gap-2">
            <Select value={accountFilter} onValueChange={setAccountFilter}>
              <SelectTrigger className="flex-1 h-8">
                <SelectValue placeholder="全部账号" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">全部账号</SelectItem>
                {accountOptions.map((acc) => (
                  <SelectItem key={acc.id} value={acc.id}>
                    {acc.accountName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="flex-1 h-8">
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

          <CardContent className="flex-1 overflow-y-auto pt-0">
            {plansLoading ? (
              <div className="text-center text-muted-foreground py-8">加载中...</div>
            ) : planList.length === 0 ? (
              <div className="text-center text-muted-foreground py-8">
                暂无方案数据
              </div>
            ) : (
              <div className="space-y-3">
                {planList.map((plan: Plan, index: number) => (
                  <motion.div
                    key={plan.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.35,
                      delay: index * 0.05,
                      ease: 'easeOut',
                    }}
                    whileHover={{
                      y: -2,
                      transition: { duration: 0.2, ease: 'easeOut' },
                    }}
                    onClick={() => handleSelectPlan(plan.id)}
                    className={`relative group rounded-xl overflow-hidden cursor-pointer transition-all ${
                      selectedId === plan.id
                        ? 'ring-2 ring-primary/60 shadow-lg shadow-primary/10'
                        : ''
                    }`}
                  >
                    <div
                      className={`absolute inset-0 rounded-xl bg-gradient-to-br transition-all duration-500 ${
                        selectedId === plan.id
                          ? 'from-blue-500/30 via-indigo-500/20 to-violet-500/30'
                          : 'from-blue-600/15 via-indigo-600/5 to-violet-600/15 group-hover:from-blue-500/25 group-hover:via-indigo-500/15 group-hover:to-violet-500/25'
                      }`}
                    />
                    <div className="absolute inset-0 rounded-xl backdrop-blur-md bg-slate-900/40" />
                    <div className="absolute inset-0 rounded-xl pointer-events-none">
                      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/40 to-transparent" />
                      <div className="absolute inset-y-0 left-0 w-px bg-gradient-to-b from-transparent via-sky-300/25 to-transparent" />
                    </div>
                    <div className="relative p-4">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <h3 className="font-medium text-slate-100 text-sm flex-1 min-w-0 group-hover:text-blue-300 transition-colors">
                          <EditableTitle
                            value={plan.title}
                            onSave={(newTitle: string) =>
                              handleRenamePlan(plan.id, newTitle)
                            }
                            maxLength={30}
                            className="w-full"
                            iconSize={14}
                            stopPropagation={true}
                          />
                        </h3>
                        <Badge
                          className={STATUS_COLOR_MAP[plan.status]}
                          variant="outline"
                        >
                          {WORKFLOW_STATUS_LABELS[plan.status]}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-400 mb-2">
                        {plan.accountName}
                      </p>
                      <div className="flex items-center justify-between text-xs">
                        <Badge
                          variant="outline"
                          className="gap-1 h-5 px-1.5 text-[10px] border-blue-400/30 text-blue-300 bg-blue-500/10"
                        >
                          <Layers size={10} />
                          {plan.stages?.length || 0} 个阶段
                        </Badge>
                        <span className="flex items-center gap-1 text-slate-400">
                          <CalendarClock size={10} />
                          {formatDate(plan.createdAt)}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* 右侧详情区 */}
        <Card className="flex-1 flex flex-col min-w-0 relative">
          {selectedPlan ? (
            <>
              <CardContent className="flex-1 overflow-y-auto pt-6 pb-32">
                {/* 基本信息卡 */}
                <div className="mb-6">
                  <div className="flex items-start justify-between mb-4">
                    <div className="min-w-0 max-w-full">
                      <h2 className="text-xl font-semibold text-foreground mb-2 max-w-full">
                        <EditableTitle
                          value={selectedPlan.title}
                          onSave={(newTitle: string) =>
                            handleRenamePlan(selectedPlan.id, newTitle)
                          }
                          maxLength={30}
                          className="w-full"
                          iconSize={18}
                        />
                      </h2>
                      <div className="flex items-center gap-3 flex-wrap">
                        <Badge
                          className={STATUS_COLOR_MAP[selectedPlan.status]}
                          variant="outline"
                        >
                          {WORKFLOW_STATUS_LABELS[selectedPlan.status]}
                        </Badge>
                        <span className="text-sm text-muted-foreground">
                          关联账号：{selectedPlan.accountName}
                        </span>
                        {selectedPlan.clientName && (
                          <span className="text-sm text-muted-foreground">
                            关联客户：{selectedPlan.clientName}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <Card className="bg-muted/30 border-border">
                    <CardContent className="pt-4">
                      <div className="flex items-start gap-3">
                        <FileText size={18} className="text-primary mt-0.5 flex-shrink-0" />
                        <div>
                          <div className="text-xs text-muted-foreground mb-1">
                            方案摘要
                          </div>
                          <p className="text-sm text-foreground">
                            {selectedPlan.summary
                              ? stripMarkdown(selectedPlan.summary) || '暂无摘要'
                              : '暂无摘要'}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* 操作按钮区 */}
                <div className="flex items-center gap-2 mb-6">
                  <Button onClick={() => handleGoToPlanning(selectedPlan.id)}>
                    生成内容规划
                    <ArrowRight size={16} />
                  </Button>
                  <Button variant="outline" onClick={() => handleSelectPlan(selectedPlan.id)}>
                    <Edit3 size={16} />
                    进入对话编辑
                  </Button>
                  <Button
                    variant="outline"
                    className="text-red-400 hover:text-red-300 border-red-500/30"
                    onClick={() => handleDeletePlan(selectedPlan.id)}
                    disabled={deleteMutation.isPending}
                  >
                    <Trash2 size={16} />
                    删除
                  </Button>
                </div>

                {/* 目标拆解卡 */}
                <Card className="mb-6">
                  <CardContent className="pt-4">
                    <div className="flex items-center gap-2 mb-4">
                      <Target size={18} className="text-primary" />
                      <h3 className="text-base font-semibold text-foreground">
                        目标拆解
                      </h3>
                    </div>
                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          整体目标
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.goalBreakdown?.goal || '待补充'}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          执行周期
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.goalBreakdown?.period || '待补充'}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          整体 KPI
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.goalBreakdown?.kpi || '待补充'}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* 受众与平台适配卡 */}
                <Card className="mb-6">
                  <CardContent className="pt-4">
                    <div className="flex items-center gap-2 mb-4">
                      <Users size={18} className="text-primary" />
                      <h3 className="text-base font-semibold text-foreground">
                        受众与平台适配
                      </h3>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          视频号策略
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.audiencePlatform?.wechatStrategy || '待补充'}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          抖音策略
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.audiencePlatform?.douyinStrategy || '待补充'}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* 内容体系卡 */}
                <Card className="mb-6">
                  <CardContent className="pt-4">
                    <div className="flex items-center gap-2 mb-4">
                      <Layers size={18} className="text-primary" />
                      <h3 className="text-base font-semibold text-foreground">
                        内容体系
                      </h3>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          选题方向
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.contentSystem?.topicDirections || '待补充'}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          内容形式
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.contentSystem?.contentFormats || '待补充'}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          内容配比
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.contentSystem?.contentMix || '待补充'}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          发布节奏
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.contentSystem?.publishRhythm || '待补充'}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* 阶段规划卡 */}
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-4">
                    <CalendarClock size={18} className="text-primary" />
                    <h3 className="text-base font-semibold text-foreground">
                      阶段规划
                    </h3>
                    <Badge variant="outline" className="ml-auto">
                      {selectedPlan.stages?.length || 0} 个阶段
                    </Badge>
                  </div>

                  <div className="relative">
                    <div className="absolute left-[11px] top-2 bottom-2 w-px bg-border" />
                    <div className="space-y-4">
                      {selectedPlan.stages?.map((stage, index: number) => (
                        <div key={index} className="relative pl-8">
                          <div className="absolute left-0 top-3 w-[22px] h-[22px] rounded-full bg-primary/20 border-2 border-primary flex items-center justify-center text-[10px] font-bold text-primary">
                            {index + 1}
                          </div>
                          <Card className="border-border">
                            <CardContent className="pt-4 pb-4">
                              <div className="flex items-center justify-between mb-3">
                                <h4 className="font-semibold text-foreground">
                                  {stage.name}
                                </h4>
                                <Badge variant="outline" className="text-xs">
                                  {stage.duration}
                                </Badge>
                              </div>
                              <div className="grid grid-cols-3 gap-4 text-sm">
                                <div>
                                  <div className="text-xs text-muted-foreground mb-1">
                                    重点方向
                                  </div>
                                  <p className="text-foreground line-clamp-2">
                                    {stage.focus}
                                  </p>
                                </div>
                                <div>
                                  <div className="text-xs text-muted-foreground mb-1">
                                    内容数量
                                  </div>
                                  <p className="text-foreground font-semibold">
                                    {stage.contentCount} 条
                                  </p>
                                </div>
                                <div>
                                  <div className="text-xs text-muted-foreground mb-1">
                                    KPI
                                  </div>
                                  <p className="text-foreground line-clamp-2">
                                    {stage.kpi}
                                  </p>
                                </div>
                              </div>
                            </CardContent>
                          </Card>
                        </div>
                      ))}

                      {(!selectedPlan.stages || selectedPlan.stages.length === 0) && (
                        <div className="text-center text-muted-foreground py-8 pl-8">
                          暂无阶段数据
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 执行与复盘卡 */}
                <Card className="mb-6">
                  <CardContent className="pt-4">
                    <div className="flex items-center gap-2 mb-4">
                      <BarChart3 size={18} className="text-primary" />
                      <h3 className="text-base font-semibold text-foreground">
                        执行与复盘
                      </h3>
                    </div>
                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          执行链
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.executionReview?.executionChain || '待补充'}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          指标基线
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.executionReview?.metricBaseline || '待补充'}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">
                          复盘周期
                        </div>
                        <p className="text-sm text-foreground">
                          {selectedPlan.executionReview?.reviewCycle || '待补充'}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </CardContent>

              {/* AI 小助手浮动面板 */}
              {assistantOpen ? (
                <div className="absolute bottom-0 left-0 right-0 border-t border-border bg-card shadow-2xl rounded-t-xl flex flex-col max-h-[60%] z-10">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-border flex-shrink-0">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center">
                        <Bot size={16} className="text-white" />
                      </div>
                      <div>
                        <div className="font-semibold text-foreground text-sm">
                          AI 小助手
                        </div>
                        <div className="text-xs text-muted-foreground">
                          智能修改方案内容
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setAssistantOpen(false)}
                      aria-label="收起助手"
                    >
                      <ChevronUp size={16} />
                    </Button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {assistantMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        {msg.role === 'assistant' && (
                          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center flex-shrink-0 mr-2 mt-0.5">
                            <Bot size={14} className="text-white" />
                          </div>
                        )}
                        <div
                          className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm whitespace-pre-wrap ${
                            msg.role === 'user'
                              ? 'bg-primary text-primary-foreground rounded-br-sm'
                              : 'bg-muted text-foreground rounded-bl-sm'
                          }`}
                        >
                          {msg.content}
                          {msg.modificationSummary && (
                            <div className="mt-2 pt-2 border-t border-border/30 text-xs flex items-start gap-1.5">
                              <CheckCircle2
                                size={14}
                                className="text-emerald-400 flex-shrink-0 mt-0.5"
                              />
                              <span className="text-emerald-300">
                                {msg.modificationSummary}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                    {assistantMutation.isPending && (
                      <div className="flex justify-start">
                        <div className="w-7 h-7 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center flex-shrink-0 mr-2">
                          <Bot size={14} className="text-white" />
                        </div>
                        <div className="bg-muted rounded-2xl rounded-bl-sm px-4 py-2 text-sm text-muted-foreground">
                          正在思考修改方案...
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  <form
                    onSubmit={handleSendAssistantMessage}
                    className="p-3 border-t border-border flex flex-col gap-2 flex-shrink-0"
                  >
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Globe size={14} />
                      <span>联网搜索</span>
                      <Switch
                        checked={enableWebSearch}
                        onCheckedChange={setEnableWebSearch}
                        aria-label="联网搜索"
                      />
                      <span className="text-[11px] opacity-70">
                        {enableWebSearch ? '已开启，回答将引用最新网络信息' : '已关闭，仅使用方案上下文'}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <Input
                        value={assistantInput}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setAssistantInput(e.target.value)
                        }
                        placeholder="告诉 AI 你想怎么改方案..."
                        className="flex-1"
                        disabled={assistantMutation.isPending}
                      />
                      <Button
                        type="submit"
                        disabled={
                          !assistantInput.trim() || assistantMutation.isPending
                        }
                        aria-label="发送消息"
                      >
                        {assistantMutation.isPending ? (
                          <Loader2 className="animate-spin" size={16} />
                        ) : (
                          <Send size={16} />
                        )}
                      </Button>
                    </div>
                  </form>
                </div>
              ) : (
                <button
                  onClick={handleOpenAssistant}
                  className="absolute bottom-4 right-4 flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white rounded-full shadow-lg shadow-violet-500/30 transition-all hover:scale-105 z-10"
                >
                  <MessageSquare size={16} />
                  <span className="text-sm font-medium">AI 小助手</span>
                </button>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center">
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
                  <FileText size={28} className="text-primary" />
                </div>
                <h3 className="text-base font-medium text-foreground mb-2">
                  选择方案查看详情
                </h3>
                <p className="text-sm text-muted-foreground">
                  从左侧列表中选择一个方案，查看完整信息与阶段规划
                </p>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export default PlansPage;
