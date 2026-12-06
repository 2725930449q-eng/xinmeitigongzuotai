import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

export interface RadarKeyword {
  id: string;
  keyword: string;
  clientId: string | null;
  accountId: string | null;
  enabled: boolean;
  lastRunAt: string | null;
  lastRunCount: number;
  clientName: string | null;
  accountName: string | null;
  itemCount: number;
}

export interface RadarItem {
  id: string;
  title: string;
  url: string;
  snippet: string;
  summary: string;
  siteName: string;
  publishedAt: string | null;
  rerankScore: number;
  authority: number | null;
  relevance: number;
  status: 'new' | 'used' | 'ignored';
  createdAt: string;
  keyword: string | null;
  clientName: string | null;
  accountName: string | null;
}

export interface RadarAngle {
  title: string;
  hook: string;
  angle: string;
}

export interface CollectResult {
  keywords: number;
  fetched: number;
  inserted: number;
  skipped: number;
  failures: string[];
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

export const listKeywords = () =>
  request<{ items: RadarKeyword[] }>(() => axiosForBackend.get('/api/radar/keywords'), '获取关键词失败');

export const createKeyword = (body: { keyword: string; clientId?: string; accountId?: string }) =>
  request<{ id: string }>(() => axiosForBackend.post('/api/radar/keywords', body), '添加关键词失败');

export const updateKeyword = (
  id: string,
  body: { keyword?: string; clientId?: string; accountId?: string; enabled?: boolean },
) => request<{ id: string }>(() => axiosForBackend.patch(`/api/radar/keywords/${id}`, body), '更新关键词失败');

export const removeKeyword = (id: string) =>
  request<{ id: string }>(() => axiosForBackend.delete(`/api/radar/keywords/${id}`), '删除关键词失败');

export const collectRadar = (body: { keywordIds?: string[]; days?: number } = {}) =>
  request<CollectResult>(() => axiosForBackend.post('/api/radar/collect', body, { timeout: 120000 }), '采集热点失败');

export const listItems = (params: { status?: string; keywordId?: string; days?: number; limit?: number } = {}) =>
  request<{ items: RadarItem[] }>(() => axiosForBackend.get('/api/radar/items', { params }), '获取热点失败');

export const updateItem = (id: string, body: { status: 'new' | 'used' | 'ignored' }) =>
  request<{ id: string }>(() => axiosForBackend.patch(`/api/radar/items/${id}`, body), '更新热点失败');

export const generateAngles = (id: string) =>
  request<{ itemId: string; angles: RadarAngle[] }>(
    () => axiosForBackend.post(`/api/radar/items/${id}/angles`),
    '生成选题角度失败',
  );

export const toTopic = (
  id: string,
  body: { accountId: string; title: string; coreHook?: string; contentFormat?: string },
) => request<{ topicId: string }>(() => axiosForBackend.post(`/api/radar/items/${id}/to-topic`, body), '转选题失败');
