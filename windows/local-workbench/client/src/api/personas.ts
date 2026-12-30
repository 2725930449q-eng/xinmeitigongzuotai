import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

export interface PersonaSummary {
  id: string;
  name: string;
  role: string;
  positioning: string;
  summary: string;
  clientId: string | null;
  clientName: string | null;
  cardUpdatedAt: string | null;
  updatedAt: string;
  episodeCount: number;
  quoteCount: number;
  sourceCount: number;
  accountCount: number;
}

export interface PersonaValue {
  point: string;
  evidence: string;
}

export interface PersonaPattern {
  name: string;
  situation: string;
  action: string;
  basis: string;
  evidence: string;
}

export interface PersonaStyle {
  sentence?: string;
  words?: string[];
  catchphrases?: string[];
  taboo?: string[];
}

export interface PersonaDetail {
  id: string;
  name: string;
  role: string;
  positioning: string;
  summary: string;
  values: PersonaValue[];
  patterns: PersonaPattern[];
  style: PersonaStyle;
  clientId: string | null;
  clientName: string | null;
  cardUpdatedAt: string | null;
  updatedAt: string;
  episodeCount: number;
  quoteCount: number;
  sourceCount: number;
  boundAccounts: { id: string; accountName: string; clientId?: string | null; isPrimary?: boolean }[];
}

export interface PersonaSource {
  id: string;
  title: string;
  kind: string;
  mainSpeaker: string;
  occurredAt: string | null;
  status: string;
  progress: string;
  error: string | null;
  distilledAt: string | null;
  createdAt: string;
  charCount: number;
}

export interface PersonaEpisode {
  id: string;
  sourceId: string | null;
  occurredAt: string | null;
  scene: string;
  problem: string;
  action: string;
  basis: string;
  result: string;
  lesson: string;
  visibility: 'public' | 'abstract' | 'internal';
  evidence: string;
  tags: string[];
  createdAt: string;
}

export interface PersonaQuote {
  id: string;
  quote: string;
  context: string;
  tags: string[];
  createdAt: string;
}

export interface TopicAngle {
  title: string;
  hook: string;
  angle: string;
}

async function request<T>(fn: () => Promise<{ data: T }>, label: string): Promise<T> {
  try {
    const res = await fn();
    return res.data;
  } catch (error) {
    logger.error(label, error);
    throw error;
  }
}

export const listPersonas = (clientId?: string) =>
  request<{ items: PersonaSummary[] }>(
    () => axiosForBackend.get('/api/personas', { params: clientId ? { clientId } : undefined }),
    '获取人物列表失败',
  );

export const getPersona = (id: string) =>
  request<PersonaDetail>(() => axiosForBackend.get(`/api/personas/${id}`), '获取人物失败');

export const createPersona = (body: { name: string; role?: string; clientId?: string; positioning?: string }) =>
  request<PersonaDetail>(() => axiosForBackend.post('/api/personas', body), '创建人物失败');

export const updatePersona = (id: string, body: Record<string, unknown>) =>
  request<PersonaDetail>(() => axiosForBackend.patch(`/api/personas/${id}`, body), '更新人物失败');

export const deletePersona = (id: string) =>
  request<{ id: string }>(() => axiosForBackend.delete(`/api/personas/${id}`), '删除人物失败');

export const listSources = (id: string) =>
  request<{ items: PersonaSource[] }>(
    () => axiosForBackend.get(`/api/personas/${id}/sources`),
    '获取素材失败',
  );

export const createSource = (
  id: string,
  body: { title: string; rawText: string; mainSpeaker?: string; occurredAt?: string },
) =>
  request<{ id: string; status: string }>(
    () => axiosForBackend.post(`/api/personas/${id}/sources`, body),
    '导入素材失败',
  );

export const getSource = (sourceId: string) =>
  request<PersonaSource>(() => axiosForBackend.get(`/api/personas/sources/${sourceId}`), '获取素材状态失败');

export const listEpisodes = (id: string, visibility?: string) =>
  request<{ items: PersonaEpisode[] }>(
    () => axiosForBackend.get(`/api/personas/${id}/episodes`, { params: visibility ? { visibility } : undefined }),
    '获取事件失败',
  );

export const updateEpisode = (episodeId: string, body: Record<string, unknown>) =>
  request<{ id: string }>(() => axiosForBackend.patch(`/api/personas/episodes/${episodeId}`, body), '更新事件失败');

export const removeEpisode = (episodeId: string) =>
  request<{ id: string }>(() => axiosForBackend.delete(`/api/personas/episodes/${episodeId}`), '删除事件失败');

export const listQuotes = (id: string) =>
  request<{ items: PersonaQuote[] }>(() => axiosForBackend.get(`/api/personas/${id}/quotes`), '获取原话失败');

export const rebuildCard = (id: string) =>
  request<PersonaDetail>(() => axiosForBackend.post(`/api/personas/${id}/rebuild`), '重建人格卡失败');

export const generateAngles = (episodeId: string) =>
  request<{ episodeId: string; angles: TopicAngle[] }>(
    () => axiosForBackend.post(`/api/personas/episodes/${episodeId}/angles`),
    '生成选题角度失败',
  );

export const bindAccounts = (id: string, accountIds: string[], primaryAccountId?: string | null) =>
  request<PersonaDetail>(
    () => axiosForBackend.post(`/api/personas/${id}/bind-accounts`, { accountIds, primaryAccountId }),
    '绑定账号失败',
  );

export interface PersonaSpeaker {
  speaker: string;
  durationMs: number;
  count: number;
  preview: string;
}

export interface PersonaAudioResult {
  id: string;
  status: string;
  provider: 'deepseek' | 'doubao' | 'openai' | 'gemini';
  charCount: number;
  speakers: PersonaSpeaker[];
  suggestedSpeaker: string;
  preview: string;
}

export async function personaAudioOptions(): Promise<string[]> {
  return (await axiosForBackend.get('/api/personas/audio-options')).data;
}

export async function uploadPersonaAudio(
  personaId: string,
  file: File,
  title?: string,
  destination?: string,
  retry = false,
): Promise<PersonaAudioResult> {
  const form = new FormData();
  form.append('file', file);
  if (title) form.append('title', title);
  if (destination) form.append('destination', destination);
  if (retry) form.append('retry', 'yes');
  const res = await axiosForBackend.post(`/api/personas/${personaId}/audio`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 0,
  });
  return res.data as PersonaAudioResult;
}

export async function distillPersonaSource(sourceId: string, mainSpeaker?: string) {
  const res = await axiosForBackend.post(`/api/personas/sources/${sourceId}/distill`, { mainSpeaker });
  return res.data as { id: string; status: string };
}
