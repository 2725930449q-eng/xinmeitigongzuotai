import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  Plan,
  PlanListResponse,
  PlanGenerateRequest,
  PlanGenerateResponse,
  PlanAssistantChatRequest,
  PlanAssistantChatResponse,
  PlanConversationMessage,
  PlanConversationMessageListResponse,
  PlanStreamEvent,
} from '@shared/api.interface';

export interface PlanListParams {
  page?: number;
  pageSize?: number;
  accountId?: string;
  status?: string;
  keyword?: string;
}

export interface PlanCreateRequest {
  accountId: string;
  clientId?: string;
  title: string;
  goal: string;
  stages: Array<{
    name: string;
    duration: string;
    focus: string;
    contentCount: number;
    kpi: string;
  }>;
  status?: string;
}

export type PlanUpdateRequest = Partial<PlanCreateRequest>;

// 会话消息类型（使用 shared 的 PlanConversationMessage）
export type { PlanConversationMessage };

export interface StartConversationRequest {
  accountId: string;
  clientId?: string;
  industry?: string;
}

export interface StartConversationResponse {
  planId: string;
  message: PlanConversationMessage;
}

export interface ConversationChatResponse {
  message: PlanConversationMessage;
  updatedPlan?: Plan;
}

export async function getList(
  params?: PlanListParams,
): Promise<PlanListResponse> {
  try {
    const res = await axiosForBackend.get('/api/plans', { params });
    return res.data;
  } catch (error) {
    logger.error('获取方案列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<Plan> {
  try {
    const res = await axiosForBackend.get(`/api/plans/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取方案详情失败', error);
    throw error;
  }
}

export async function create(data: PlanCreateRequest): Promise<Plan> {
  try {
    const res = await axiosForBackend.post('/api/plans', data);
    return res.data;
  } catch (error) {
    logger.error('创建方案失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: PlanUpdateRequest,
): Promise<Plan> {
  try {
    const res = await axiosForBackend.patch(`/api/plans/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新方案失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/plans/${id}`);
  } catch (error) {
    logger.error('删除方案失败', error);
    throw error;
  }
}

export async function generate(
  data: PlanGenerateRequest,
): Promise<PlanGenerateResponse> {
  try {
    const res = await axiosForBackend.post('/api/plans/generate', data);
    return res.data;
  } catch (error) {
    logger.error('生成方案失败', error);
    throw error;
  }
}

export async function assistantChat(
  planId: string,
  message: string,
  enableWebSearch?: boolean,
  history?: Array<Record<string, unknown>>,
): Promise<PlanAssistantChatResponse> {
  try {
    const body: Record<string, unknown> = { message };
    if (enableWebSearch !== undefined) body.enableWebSearch = enableWebSearch;
    if (history && history.length > 0) body.history = history;
    const res = await axiosForBackend.post(
      `/api/plans/${planId}/assistant/chat`,
      body,
    );
    return res.data;
  } catch (error) {
    logger.error('AI 助手对话失败', error);
    throw error;
  }
}

// ========== 会话模式接口 ==========

export async function startConversation(
  data: StartConversationRequest,
): Promise<StartConversationResponse> {
  try {
    const res = await axiosForBackend.post(
      '/api/plans/conversation/start',
      data,
    );
    return res.data;
  } catch (error) {
    logger.error('开始方案会话失败', error);
    throw error;
  }
}

export async function conversationChat(
  planId: string,
  message: string,
  currentPlanData?: Plan,
): Promise<ConversationChatResponse> {
  try {
    const res = await axiosForBackend.post(
      `/api/plans/conversation/${planId}/chat`,
      { message, currentPlanData },
    );
    return res.data;
  } catch (error) {
    logger.error('会话对话失败', error);
    throw error;
  }
}

export async function conversationGenerate(
  planId: string,
): Promise<{ plan: Plan }> {
  try {
    const res = await axiosForBackend.post(
      `/api/plans/conversation/${planId}/generate`,
    );
    return res.data;
  } catch (error) {
    logger.error('会话生成方案失败', error);
    throw error;
  }
}

export async function getConversationMessages(
  planId: string,
): Promise<PlanConversationMessageListResponse> {
  try {
    const res = await axiosForBackend.get(
      `/api/plans/conversation/${planId}/messages`,
    );
    return res.data;
  } catch (error) {
    logger.error('获取会话消息失败', error);
    throw error;
  }
}

export interface StreamChatCallbacks {
  onThinking?: (text: string) => void;
  onPlanText?: (text: string) => void;
  onPlanStructured?: (plan: Plan) => void;
  onChatMessage?: (message: PlanConversationMessage) => void;
  onDone?: () => void;
  onError?: (error: string) => void;
}

export interface StreamChatOptions {
  plan?: Plan;
}

export async function conversationChatStream(
  planId: string,
  message: string,
  callbacks: StreamChatCallbacks,
  options?: StreamChatOptions,
): Promise<void> {
  const abortController = new AbortController();

  const csrfToken =
    (typeof window !== 'undefined' &&
      (window as unknown as { csrfToken?: string }).csrfToken) ||
    '';

  // 从当前路径提取 basePath（形如 /app/<appId>）
  let basePath = '';
  if (typeof window !== 'undefined') {
    const match = window.location.pathname.match(/^(\/app\/[^/]+)/);
    if (match) basePath = match[1];
  }
  const streamUrl = `${basePath}/api/plans/conversation/${planId}/chat/stream`;

  try {
    const response = await fetch(streamUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'X-Suda-Csrf-Token': csrfToken } : {}),
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        message,
        currentPlanData: options?.plan
          ? JSON.parse(JSON.stringify(options.plan))
          : undefined,
      }),
      signal: abortController.signal,
    });

    if (!response.ok) {
      const errorText = await response.text();
      callbacks.onError?.(`HTTP ${response.status}: ${errorText}`);
      return;
    }

    const reader = response.body?.getReader();
    if (!reader) {
      callbacks.onError?.('无法获取响应流');
      return;
    }

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // 解析 SSE 事件（event: xxx\ndata: {...}\n\n）
      let eventEndIndex: number;
      while ((eventEndIndex = buffer.indexOf('\n\n')) !== -1) {
        const rawEvent = buffer.slice(0, eventEndIndex);
        buffer = buffer.slice(eventEndIndex + 2);

        const lines = rawEvent.split('\n');
        let eventType = '';
        let eventData = '';

        for (const line of lines) {
          if (line.startsWith('event: ')) {
            eventType = line.slice(7);
          } else if (line.startsWith('data: ')) {
            eventData += line.slice(6);
          }
        }

        if (!eventType) continue;

        try {
          const data = eventData ? JSON.parse(eventData) : {};
          switch (eventType) {
            case 'thinking':
              callbacks.onThinking?.(data.text || '');
              break;
            case 'plan_text':
              callbacks.onPlanText?.(data.text || '');
              break;
            case 'plan_structured':
              if (data.updatedPlan) callbacks.onPlanStructured?.(data.updatedPlan);
              break;
            case 'chat_message':
              if (data.message) callbacks.onChatMessage?.(data.message);
              break;
            case 'done':
              callbacks.onDone?.();
              break;
            case 'error':
              callbacks.onError?.(data.error || '未知错误');
              break;
          }
        } catch (parseErr) {
          logger.error('流式事件解析失败', parseErr, rawEvent);
        }
      }
    }
  } catch (error) {
    if ((error as Error).name === 'AbortError') return;
    logger.error('流式对话失败', error);
    callbacks.onError?.(error instanceof Error ? error.message : '流式对话失败');
  }
}
