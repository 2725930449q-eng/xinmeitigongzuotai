import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

export interface ViralWork {
  id: string;
  title: string;
  platform: string;
  sourceType: 'text' | 'video';
  status: 'pending' | 'transcribing' | 'analyzing' | 'done' | 'failed';
  progress: string;
  error: string | null;
  createdAt: string;
  charCount: number;
  hookType: string;
  hookText: string;
}

export interface ViralStructure {
  role: string;
  content: string;
  ratio: string;
}

export interface ViralPhrase {
  text: string;
  usage: string;
}

export interface ViralBreakdown {
  id: string;
  hookType: string;
  hookText: string;
  hookWhy: string;
  structure: ViralStructure[];
  painPoints: string[];
  evidence: string[];
  emotions: string[];
  phrases: ViralPhrase[];
  whyViral: string;
}

export interface ViralWorkDetail {
  id: string;
  title: string;
  platform: string;
  sourceType: 'text' | 'video';
  accountId: string | null;
  status: ViralWork['status'];
  progress: string;
  error: string | null;
  transcript: string;
  metrics: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  breakdown: ViralBreakdown | null;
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

export const listWorks = () =>
  request<{ items: ViralWork[] }>(() => axiosForBackend.get('/api/viral-works'), '获取爆款作品失败');

export const getWork = (id: string) =>
  request<ViralWorkDetail>(() => axiosForBackend.get(`/api/viral-works/${id}`), '获取拆解详情失败');

export const createTextWork = (body: {
  title: string;
  platform: string;
  content: string;
  metrics?: Record<string, unknown>;
  accountId?: string;
}) => request<{ id: string }>(() => axiosForBackend.post('/api/viral-works/text', body, { timeout: 60000 }), '提交文案失败');

export const createVideoWork = (file: File, fields: { title?: string; platform?: string }) => {
  const form = new FormData();
  form.append('file', file);
  if (fields.title) form.append('title', fields.title);
  if (fields.platform) form.append('platform', fields.platform);
  return request<{ id: string }>(
    () =>
      axiosForBackend.post('/api/viral-works/video', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 300000,
      }),
    '上传视频失败',
  );
};

export const reanalyze = (id: string) =>
  request<{ id: string }>(() => axiosForBackend.post(`/api/viral-works/${id}/analyze`), '重新拆解失败');

export const updateWork = (
  id: string,
  body: { title?: string; platform?: string; transcript?: string; metrics?: Record<string, unknown> },
) => request<{ id: string }>(() => axiosForBackend.patch(`/api/viral-works/${id}`, body), '保存失败');

export const removeWork = (id: string) =>
  request<{ id: string }>(() => axiosForBackend.delete(`/api/viral-works/${id}`), '删除失败');

export const listPhrases = () =>
  request<{ items: { workId: string; text: string; usage: string }[] }>(
    () => axiosForBackend.get('/api/viral-works/phrases'),
    '获取句式库失败',
  );

export const fromScript = (scriptId: string) =>
  request<{ id: string }>(() => axiosForBackend.post('/api/viral-works/from-script', { scriptId }), '一键拆解失败');

export const applyToMethod = (
  workId: string,
  body: { scope: 'system' | 'client' | 'account'; clientId?: string; accountId?: string },
) => request<{ id: string; addedHooks: number; addedStructures: number }>(
  () => axiosForBackend.post(`/api/viral-works/${workId}/apply-to-method`, body),
  '写入方法论失败',
);
