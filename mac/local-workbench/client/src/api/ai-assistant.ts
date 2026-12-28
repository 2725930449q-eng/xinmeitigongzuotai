import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  AiChangeProposal,
  AiChangeProposalListResponse,
  AiConversation,
  AiConversationListResponse,
  AiMessageListResponse,
  AiPermissionMode,
  AiThinkingMode,
  AiWebSearchMode,
  AiUploadResult,
} from '@shared/api.interface';

export interface ChatModes { webSearch?: boolean; webSearchMode?: AiWebSearchMode; thinkingMode?: AiThinkingMode }
export type ChatPayload = ChatModes & { content?: string; uploadIds?: string[]; clientRequestId?: string; resume?: boolean };
export async function checkAssistantAudio(providerId: string, destination: string): Promise<{ok:boolean;note:string}> {
  return (await axiosForBackend.post('/api/settings/ai/check', {providerId, destination, kind: 'audio', confirmed:true}, {headers:{'X-Local-Workbench':'1'},timeout:190000})).data;
}
export interface AssistantProvider {
  audioDestination?: string | null;
  capabilities?: {vision?: boolean};
  id: string; label: string; model: string; hasApiKey: boolean;
  thinking: { mode: AiThinkingMode; enabled: boolean; reason?: string }[];
}
export async function assistantModels(): Promise<{ activeId: string; providers: AssistantProvider[] }> {
  return (await axiosForBackend.get('/api/settings/ai')).data;
}
export async function switchModel(id: string) {
  await axiosForBackend.post('/api/settings/ai/switch', { id }, { headers: { 'X-Local-Workbench': '1' } });
}

export async function listConversations(): Promise<AiConversationListResponse> {
  const res = await axiosForBackend.get('/api/ai-assistant/conversations');
  return res.data;
}

export async function createConversation(payload: {
  title?: string;
  permissionMode?: AiPermissionMode;
} & ChatModes = {}): Promise<AiConversation> {
  const res = await axiosForBackend.post('/api/ai-assistant/conversations', payload);
  return res.data;
}

export async function getConversation(id: string): Promise<AiConversation> {
  const res = await axiosForBackend.get(`/api/ai-assistant/conversations/${id}`);
  return res.data;
}

export async function updateConversation(
  id: string,
  payload: { title?: string; permissionMode?: AiPermissionMode } & ChatModes,
): Promise<AiConversation> {
  const res = await axiosForBackend.patch(`/api/ai-assistant/conversations/${id}`, payload);
  return res.data;
}

export async function deleteConversation(id: string): Promise<{ id: string }> {
  const res = await axiosForBackend.delete(`/api/ai-assistant/conversations/${id}`);
  return res.data;
}

export async function listMessages(id: string): Promise<AiMessageListResponse> {
  const res = await axiosForBackend.get(`/api/ai-assistant/conversations/${id}/messages`);
  return res.data;
}

export async function grantPermission(
  id: string,
  payload: { key: string; scope: 'this_query' | 'this_session'; messageId?: string },
): Promise<{ ok: boolean; key: string; scope: string }> {
  const res = await axiosForBackend.post(`/api/ai-assistant/conversations/${id}/grants`, payload);
  return res.data;
}

export async function stopGeneration(id: string): Promise<{ stopped: boolean }> {
  const res = await axiosForBackend.post(`/api/ai-assistant/conversations/${id}/stop`, {});
  return res.data;
}

export async function assistantAudioOptions(): Promise<string[]> {
  return (await axiosForBackend.get('/api/ai-assistant/audio-options')).data;
}
export async function transcribeAssistantAudio(file: File, destination: string, retry = false, onProgress?: (percent: number) => void): Promise<{ text: string; provider: string; durationSeconds: number }> {
  const body = new FormData(); body.append('file', file); body.append('destination', destination); if (retry) body.append('retry', 'yes');
  return (await axiosForBackend.post('/api/ai-assistant/transcribe', body, { headers: { 'X-Local-Workbench': '1', 'Content-Type': 'multipart/form-data' }, timeout: 0, onUploadProgress: e => onProgress?.(Math.round(100 * e.loaded / (e.total || file.size))) })).data;
}
export async function uploadAttachment(file: File, conversationId?: string, onProgress?: (percent: number) => void): Promise<AiUploadResult> {
  const body = new FormData();
  body.append('file', file);
  const res = await axiosForBackend.post(
    `/api/ai-assistant/uploads${conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : ''}`,
    body,
    { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000, onUploadProgress: e => onProgress?.(Math.round(100 * e.loaded / (e.total || file.size))) },
  );
  return res.data;
}

export async function getProposal(id: string): Promise<AiChangeProposal> {
  const res = await axiosForBackend.get(`/api/ai-assistant/proposals/${id}`);
  return res.data;
}

export async function listProposals(conversationId: string, status?: string): Promise<AiChangeProposalListResponse> {
  const res = await axiosForBackend.get('/api/ai-assistant/proposals', { params: { conversationId, status } });
  return res.data;
}

export async function confirmProposal(
  id: string,
  payload: { idempotencyKey?: string; messageId?: string },
): Promise<AiChangeProposal> {
  const res = await axiosForBackend.post(`/api/ai-assistant/proposals/${id}/confirm`, payload);
  return res.data;
}

export async function cancelProposal(id: string): Promise<AiChangeProposal> {
  const res = await axiosForBackend.post(`/api/ai-assistant/proposals/${id}/cancel`, {});
  return res.data;
}

export async function undoProposal(id: string, payload: { idempotencyKey?: string } = {}): Promise<AiChangeProposal> {
  const res = await axiosForBackend.post(`/api/ai-assistant/proposals/${id}/undo`, payload);
  return res.data;
}

export async function listChangeLogs(conversationId: string, limit = 100) {
  const res = await axiosForBackend.get(`/api/ai-assistant/conversations/${conversationId}/change-logs`, {
    params: { limit },
  });
  return res.data;
}

export interface ChatStreamHandlers {
  onEvent: (event: Record<string, unknown>) => void;
  onError?: (message: string) => void;
  onClose?: () => void;
}

/**
 * 流式对话：POST 后逐段读取 SSE（data: {...}\n\n）。
 * 返回中止函数（停止生成时调用）。
 */
export function streamChat(
  conversationId: string,
  payload: ChatPayload,
  handlers: ChatStreamHandlers,
): () => void {
  const controller = new AbortController();
  const run = async () => {
    try {
      const response = await fetch(`/api/ai-assistant/conversations/${conversationId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        let detail = '';
        try {
          const text = await response.text();
          const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
          detail = parsed?.error?.message || parsed?.message || text.slice(0, 200);
        } catch {
          /* ignore */
        }
        handlers.onError?.(detail || `请求失败（HTTP ${response.status}）`);
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() ?? '';
        for (const block of blocks) {
          for (const line of block.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue;
            const raw = line.slice(5).trim();
            if (!raw) continue;
            try {
              handlers.onEvent(JSON.parse(raw) as Record<string, unknown>);
            } catch {
              /* ignore malformed chunk */
            }
          }
        }
      }
      if (buffer.trim()) {
        for (const line of buffer.split(/\r?\n/)) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          try {
            handlers.onEvent(JSON.parse(raw) as Record<string, unknown>);
          } catch {
            /* ignore */
          }
        }
      }
    } catch (error) {
      const e = error as { name?: string; message?: string };
      if (e?.name !== 'AbortError') handlers.onError?.(e?.message || '流式连接中断');
    } finally {
      handlers.onClose?.();
    }
  };
  void run();
  return () => controller.abort();
}
