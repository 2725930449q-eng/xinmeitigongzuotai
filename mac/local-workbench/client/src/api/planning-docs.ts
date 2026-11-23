import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  ContentPlanningDoc,
  ContentPlanningDocListResponse,
  ContentPlanningStartRequest,
  ContentPlanningStartResponse,
  ContentPlanningMessageListResponse,
  ContentPlanningConversationMessage,
  ContentPlanningTopicQuota,
  PlanningVersionListResponse,
  PlanningRollbackResponse,
} from '@shared/api.interface';

export interface PlanningDocListParams {
  page?: number;
  pageSize?: number;
  planId?: string;
  accountId?: string;
  status?: string;
}

export type PlanningDocUpdateRequest = Partial<{
  title: string;
  summary: string;
  publishRhythm: unknown;
  stagePlans: unknown;
  contentCalendar: string;
  topicQuotas: unknown;
  pendingItems: string;
  executionNotes: string;
  status: string;
}>;

export async function getList(
  params?: PlanningDocListParams,
): Promise<ContentPlanningDocListResponse> {
  try {
    const res = await axiosForBackend.get('/api/planning-docs', { params });
    return res.data;
  } catch (error) {
    logger.error('获取内容规划文档列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<ContentPlanningDoc> {
  try {
    const res = await axiosForBackend.get(`/api/planning-docs/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取内容规划文档详情失败', error);
    throw error;
  }
}

export async function getTopicQuotas(
  planningId: string,
): Promise<{ items: ContentPlanningTopicQuota[] }> {
  try {
    const res = await axiosForBackend.get(
      `/api/planning-docs/${planningId}/topic-quotas`,
    );
    return res.data;
  } catch (error) {
    logger.error('获取选题配额失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: PlanningDocUpdateRequest,
): Promise<ContentPlanningDoc> {
  try {
    const res = await axiosForBackend.patch(`/api/planning-docs/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新内容规划文档失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/planning-docs/${id}`);
  } catch (error) {
    logger.error('删除内容规划文档失败', error);
    throw error;
  }
}

export async function getVersions(
  planningId: string,
): Promise<PlanningVersionListResponse> {
  try {
    const res = await axiosForBackend.get(
      `/api/planning-docs/${planningId}/versions`,
    );
    return res.data;
  } catch (error) {
    logger.error('获取版本列表失败', error);
    throw error;
  }
}

export async function rollbackVersion(
  planningId: string,
  targetVersionId: string,
  iterationNote?: string,
): Promise<PlanningRollbackResponse> {
  try {
    const res = await axiosForBackend.post(
      `/api/planning-docs/${planningId}/rollback`,
      { targetVersionId, iterationNote },
    );
    return res.data;
  } catch (error) {
    logger.error('回滚版本失败', error);
    throw error;
  }
}

export async function startPlanning(
  data: ContentPlanningStartRequest,
): Promise<ContentPlanningStartResponse> {
  try {
    const res = await axiosForBackend.post(
      '/api/planning-docs/start',
      data,
    );
    return res.data;
  } catch (error) {
    logger.error('开始内容规划失败', error);
    throw error;
  }
}

export async function getConversationMessages(
  planningId: string,
): Promise<ContentPlanningMessageListResponse> {
  try {
    const res = await axiosForBackend.get(
      `/api/planning-docs/conversation/${planningId}/messages`,
    );
    return res.data;
  } catch (error) {
    logger.error('获取对话消息失败', error);
    throw error;
  }
}

// ========== 流式对话 ==========

export interface StreamChatCallbacks {
  onThinking?: (text: string) => void;
  onPlanningText?: (text: string) => void;
  onPlanningStructured?: (planning: ContentPlanningDoc) => void;
  onChatMessage?: (message: ContentPlanningConversationMessage) => void;
  onDone?: () => void;
  onError?: (error: string) => void;
}

export interface StreamChatOptions {
  planning?: ContentPlanningDoc;
}

export async function conversationChatStream(
  planningId: string,
  message: string,
  callbacks: StreamChatCallbacks,
  options?: StreamChatOptions,
): Promise<void> {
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
  const streamUrl = `${basePath}/api/planning-docs/conversation/${planningId}/chat/stream`;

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
        currentPlanningData: options?.planning
          ? JSON.parse(JSON.stringify(options.planning))
          : undefined,
      }),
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
            case 'planning_text':
              callbacks.onPlanningText?.(data.text || '');
              break;
            case 'planning_structured':
              if (data.updatedPlanning)
                callbacks.onPlanningStructured?.(data.updatedPlanning);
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
