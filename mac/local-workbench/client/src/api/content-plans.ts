import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  ContentPlan,
  ContentPlanListResponse,
} from '@shared/api.interface';

export interface ContentPlanListParams {
  page?: number;
  pageSize?: number;
  planId?: string;
  accountId?: string;
  status?: string;
}

export interface ContentPlanCreateRequest {
  planId: string;
  stageName: string;
  startDate: string;
  endDate: string;
  contentQuota: number;
  contentMix: Array<{ format: string; count: number; ratio: number }>;
  status?: string;
}

export type ContentPlanUpdateRequest = Partial<ContentPlanCreateRequest>;

export async function getList(
  params?: ContentPlanListParams,
): Promise<ContentPlanListResponse> {
  try {
    const res = await axiosForBackend.get('/api/content-plans', { params });
    return res.data;
  } catch (error) {
    logger.error('获取内容规划列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<ContentPlan> {
  try {
    const res = await axiosForBackend.get(`/api/content-plans/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取内容规划详情失败', error);
    throw error;
  }
}

export async function create(
  data: ContentPlanCreateRequest,
): Promise<ContentPlan> {
  try {
    const res = await axiosForBackend.post('/api/content-plans', data);
    return res.data;
  } catch (error) {
    logger.error('创建内容规划失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: ContentPlanUpdateRequest,
): Promise<ContentPlan> {
  try {
    const res = await axiosForBackend.patch(`/api/content-plans/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新内容规划失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/content-plans/${id}`);
  } catch (error) {
    logger.error('删除内容规划失败', error);
    throw error;
  }
}
