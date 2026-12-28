import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  KnowledgeDoc,
  KnowledgeDocDetail,
  KnowledgeDocListResponse,
  KnowledgeOriginType,
  KnowledgeScope,
  KnowledgeSearchResponse,
  KnowledgeUploadResponse,
} from '@shared/api.interface';

export interface KnowledgeListParams {
  status?: string;
  sourceType?: string;
  scope?: string;
  category?: string;
  keyword?: string;
  clientId?: string;
  accountId?: string;
}

export interface KnowledgeUploadMeta {
  title?: string;
  scope?: KnowledgeScope;
  clientId?: string;
  accountId?: string;
  personaId?: string;
  sourceOrigin?: KnowledgeOriginType;
  publisher?: string;
  sourceDate?: string;
}

export async function listDocs(params?: KnowledgeListParams): Promise<KnowledgeDocListResponse> {
  const res = await axiosForBackend.get('/api/knowledge-learning/docs', { params });
  return res.data;
}

export async function getDoc(id: string): Promise<KnowledgeDocDetail> {
  const res = await axiosForBackend.get(`/api/knowledge-learning/docs/${id}`);
  return res.data;
}

export async function knowledgeAudioOptions(): Promise<string[]> {
  return (await axiosForBackend.get('/api/knowledge-learning/audio-options')).data;
}

export async function uploadDoc(file: File, meta?: KnowledgeUploadMeta, destination?: string, retry = false): Promise<KnowledgeUploadResponse> {
  const body = new FormData();
  body.append('file', file);
  if (meta?.title) body.append('title', meta.title);
  if (meta?.scope) body.append('scope', meta.scope);
  if (meta?.clientId) body.append('clientId', meta.clientId);
  if (meta?.accountId) body.append('accountId', meta.accountId);
  if (meta?.personaId) body.append('personaId', meta.personaId);
  if (meta?.sourceOrigin) body.append('sourceOrigin', meta.sourceOrigin);
  if (meta?.publisher) body.append('publisher', meta.publisher);
  if (meta?.sourceDate) body.append('sourceDate', meta.sourceDate);
  if (destination) body.append('destination', destination);
  if (retry) body.append('retry', 'yes');
  const res = await axiosForBackend.post('/api/knowledge-learning/upload', body, { timeout: 15 * 60 * 1000 });
  return res.data;
}

export async function createTextDoc(payload: KnowledgeUploadMeta & { text: string }): Promise<KnowledgeUploadResponse> {
  const res = await axiosForBackend.post('/api/knowledge-learning/text', payload);
  return res.data;
}

export async function searchKnowledge(params: {
  q?: string;
  accountId?: string;
  clientId?: string;
  limit?: number;
  includePersona?: boolean;
}): Promise<KnowledgeSearchResponse> {
  const res = await axiosForBackend.get('/api/knowledge-learning/search', {
    params: {
      q: params.q,
      accountId: params.accountId,
      clientId: params.clientId,
      limit: params.limit,
      includePersona: params.includePersona === undefined ? undefined : String(params.includePersona),
    },
  });
  return res.data;
}

export async function updateDoc(
  id: string,
  payload: Partial<KnowledgeUploadMeta> & { sourceDate?: string },
): Promise<{ doc: KnowledgeDoc }> {
  const res = await axiosForBackend.patch(`/api/knowledge-learning/docs/${id}`, payload);
  return res.data;
}

export async function relearnDoc(id: string, destination?: string, retry = false): Promise<{ doc: KnowledgeDoc }> {
  const res = await axiosForBackend.post(`/api/knowledge-learning/docs/${id}/relearn`, { destination, retry });
  return res.data;
}

export async function disableDoc(id: string): Promise<{ doc: KnowledgeDoc }> {
  const res = await axiosForBackend.post(`/api/knowledge-learning/docs/${id}/disable`, {});
  return res.data;
}

export async function enableDoc(id: string): Promise<{ doc: KnowledgeDoc }> {
  const res = await axiosForBackend.post(`/api/knowledge-learning/docs/${id}/enable`, {});
  return res.data;
}

export async function confirmDocToGlobal(id: string): Promise<{ doc: KnowledgeDoc }> {
  const res = await axiosForBackend.post(`/api/knowledge-learning/docs/${id}/confirm-global`, {});
  return res.data;
}

export async function removeDoc(id: string): Promise<{ deleted: boolean }> {
  const res = await axiosForBackend.delete(`/api/knowledge-learning/docs/${id}`);
  return res.data;
}
