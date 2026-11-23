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
  contentPlanId?: string;
  accountId?: string;
  status?: string;
  keyword?: string;
}

export interface TopicCreateRequest {
  contentPlanId: string;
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
