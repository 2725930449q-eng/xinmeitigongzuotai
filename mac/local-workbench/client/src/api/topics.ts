import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  Topic,
  TopicListResponse,
  TopicGenerateRequest,
  TopicGenerateResponse,
} from '@shared/api.interface';

export interface TopicListParams {
  page?: number;
  pageSize?: number;
  accountId?: string;
  status?: string;
  keyword?: string;
}

export interface TopicCreateRequest {
  accountId: string;
  title: string;
  contentFormat: string;
  coreHook: string;
  suggestedPublishTime: string;
  status?: string;
}

export type TopicUpdateRequest = Partial<TopicCreateRequest>;

export async function bulkRemove(ids: string[]): Promise<{ deleted: number }> {
  const res = await axiosForBackend.delete('/api/topics/bulk', { data: { ids } });
  return res.data;
}

export async function bulkStatus(ids: string[], status: string): Promise<{ updated: number }> {
  const res = await axiosForBackend.patch('/api/topics/bulk-status', { ids, status });
  return res.data;
}

export async function bulkDislike(
  ids: string[],
  reasons?: string[],
  customNote?: string,
): Promise<{ disliked: number }> {
  const res = await axiosForBackend.post('/api/topics/bulk-dislike', {
    ids,
    reasons: reasons ?? [],
    customNote: customNote ?? '',
  });
  return res.data;
}

export async function listDislikes(accountId?: string, includeRevoked?: boolean) {
  const res = await axiosForBackend.get('/api/topics/dislikes', {
    params: { accountId, includeRevoked: includeRevoked ? 'true' : undefined },
  });
  return res.data as { items: import('@shared/api.interface').TopicDislikeRecord[] };
}

export async function updateDislike(
  id: string,
  data: { customNote?: string; active?: boolean },
) {
  const res = await axiosForBackend.patch(`/api/topics/dislikes/${id}`, data);
  return res.data as { record: import('@shared/api.interface').TopicDislikeRecord; restoredTopicId?: string };
}

export async function listAdoptions(accountId?: string) {
  const res = await axiosForBackend.get('/api/topics/adoptions', { params: { accountId } });
  return res.data as { items: import('@shared/api.interface').TopicAdoptionRecord[] };
}

export async function getList(
  params?: TopicListParams,
): Promise<TopicListResponse> {
  try {
    const res = await axiosForBackend.get('/api/topics', { params });
    return res.data;
  } catch (error) {
    logger.error('获取选题列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<Topic> {
  try {
    const res = await axiosForBackend.get(`/api/topics/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取选题详情失败', error);
    throw error;
  }
}

export async function create(data: TopicCreateRequest): Promise<Topic> {
  try {
    const res = await axiosForBackend.post('/api/topics', data);
    return res.data;
  } catch (error) {
    logger.error('创建选题失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: TopicUpdateRequest,
): Promise<Topic> {
  try {
    const res = await axiosForBackend.patch(`/api/topics/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新选题失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  if (!id) {
    throw new Error('选题ID不能为空');
  }
  try {
    await axiosForBackend.delete(`/api/topics/${id}`);
  } catch (error) {
    logger.error('删除选题失败', error);
    throw error;
  }
}

export async function generate(
  data: TopicGenerateRequest,
): Promise<TopicGenerateResponse> {
  try {
    const res = await axiosForBackend.post('/api/topics/generate', data);
    return res.data;
  } catch (error) {
    logger.error('生成选题失败', error);
    throw error;
  }
}
