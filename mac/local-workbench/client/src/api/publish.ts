import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  PublishItem,
  PublishListResponse,
} from '@shared/api.interface';

export interface PublishListParams {
  page?: number;
  pageSize?: number;
  scriptId?: string;
  accountId?: string;
  status?: string;
  platform?: string;
  clientId?: string;
}

export interface PublishCreateRequest {
  scriptId: string;
  accountId: string;
  platforms: string[];
  scheduledTime?: string;
  status?: string;
}

export type PublishUpdateRequest = Partial<PublishCreateRequest>;

export async function getList(
  params?: PublishListParams,
): Promise<PublishListResponse> {
  try {
    const res = await axiosForBackend.get('/api/publish', { params });
    return res.data;
  } catch (error) {
    logger.error('获取发布列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<PublishItem> {
  try {
    const res = await axiosForBackend.get(`/api/publish/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取发布详情失败', error);
    throw error;
  }
}

export async function create(data: PublishCreateRequest): Promise<PublishItem> {
  try {
    const res = await axiosForBackend.post('/api/publish', data);
    return res.data;
  } catch (error) {
    logger.error('创建发布任务失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: PublishUpdateRequest,
): Promise<PublishItem> {
  try {
    const res = await axiosForBackend.patch(`/api/publish/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新发布任务失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/publish/${id}`);
  } catch (error) {
    logger.error('删除发布任务失败', error);
    throw error;
  }
}

export async function approve(id: string): Promise<PublishItem> {
  try {
    const res = await axiosForBackend.post(`/api/publish/${id}/approve`);
    return res.data;
  } catch (error) {
    logger.error('确认发布失败', error);
    throw error;
  }
}

export async function publish(id: string): Promise<PublishItem> {
  try {
    const res = await axiosForBackend.post(`/api/publish/${id}/publish`);
    return res.data;
  } catch (error) {
    logger.error('执行发布失败', error);
    throw error;
  }
}
