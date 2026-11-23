import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  Material,
  MaterialListResponse,
} from '@shared/api.interface';

export interface MaterialListParams {
  page?: number;
  pageSize?: number;
  accountId?: string;
  scriptId?: string;
  topicId?: string;
  type?: string;
  status?: string;
  keyword?: string;
}

export interface MaterialCreateRequest {
  accountId: string;
  scriptId?: string;
  topicId?: string;
  name: string;
  type: string;
  url?: string;
  description?: string;
  status?: string;
}

export type MaterialUpdateRequest = Partial<MaterialCreateRequest>;

export async function getList(
  params?: MaterialListParams,
): Promise<MaterialListResponse> {
  try {
    const res = await axiosForBackend.get('/api/materials', { params });
    return res.data;
  } catch (error) {
    logger.error('获取素材列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<Material> {
  try {
    const res = await axiosForBackend.get(`/api/materials/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取素材详情失败', error);
    throw error;
  }
}

export async function create(data: MaterialCreateRequest): Promise<Material> {
  try {
    const res = await axiosForBackend.post('/api/materials', data);
    return res.data;
  } catch (error) {
    logger.error('创建素材失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: MaterialUpdateRequest,
): Promise<Material> {
  try {
    const res = await axiosForBackend.patch(`/api/materials/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新素材失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/materials/${id}`);
  } catch (error) {
    logger.error('删除素材失败', error);
    throw error;
  }
}
