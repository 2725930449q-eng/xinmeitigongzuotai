import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

export interface MethodPillar {
  name: string;
  ratio: string;
  note: string;
}

export interface MethodStructure {
  name: string;
  steps: string;
}

export interface WritingMethodConfig {
  pillars: MethodPillar[];
  angles: string[];
  hooks: string[];
  structures: MethodStructure[];
  banned: string[];
  notes: string;
}

export interface WritingMethod {
  id: string;
  scope: 'system' | 'client' | 'account';
  clientId: string | null;
  accountId: string | null;
  name: string;
  config: WritingMethodConfig;
  enabled: boolean;
  updatedAt: string;
  clientName: string | null;
  accountName: string | null;
}

export const EMPTY_METHOD: WritingMethodConfig = {
  pillars: [],
  angles: [],
  hooks: [],
  structures: [],
  banned: [],
  notes: '',
};

async function request<T>(fn: () => Promise<{ data: T }>, label: string): Promise<T> {
  try {
    const res = await fn();
    return res.data;
  } catch (error) {
    logger.error(label, error);
    throw error;
  }
}

export const listMethods = () =>
  request<{ items: WritingMethod[] }>(() => axiosForBackend.get('/api/writing-methods'), '获取方法论失败');

export const getEffectiveMethod = (params: { accountId?: string; clientId?: string }) =>
  request<{ scope: string; name: string; config: WritingMethodConfig }>(
    () => axiosForBackend.get('/api/writing-methods/effective', { params }),
    '获取生效方法论失败',
  );

export const saveMethod = (body: {
  scope: 'system' | 'client' | 'account';
  clientId?: string;
  accountId?: string;
  name?: string;
  config: WritingMethodConfig;
}) => request<{ id: string }>(() => axiosForBackend.post('/api/writing-methods', body), '保存方法论失败');

export const removeMethod = (id: string) =>
  request<{ id: string }>(() => axiosForBackend.delete(`/api/writing-methods/${id}`), '删除方法论失败');
