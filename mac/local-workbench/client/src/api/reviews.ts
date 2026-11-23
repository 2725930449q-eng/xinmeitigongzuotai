import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  Review,
  ReviewListResponse,
  ReviewGenerateRequest,
  ReviewGenerateResponse,
} from '@shared/api.interface';

export interface ReviewListParams {
  page?: number;
  pageSize?: number;
  publishId?: string;
  accountId?: string;
  period?: string;
}

export interface ReviewCreateRequest {
  publishId: string;
  period: string;
  summary: string;
  dataAnalysis: {
    totalViews: number;
    totalLikes: number;
    totalComments: number;
    totalShares: number;
    followersGained: number;
    avgCompletionRate: number;
    hitCount: number;
    contentCount: number;
  };
  insights: string[];
  suggestions: string[];
}

export type ReviewUpdateRequest = Partial<ReviewCreateRequest>;

export async function getList(
  params?: ReviewListParams,
): Promise<ReviewListResponse> {
  try {
    const res = await axiosForBackend.get('/api/reviews', { params });
    return res.data;
  } catch (error) {
    logger.error('获取复盘列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<Review> {
  try {
    const res = await axiosForBackend.get(`/api/reviews/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取复盘详情失败', error);
    throw error;
  }
}

export async function create(data: ReviewCreateRequest): Promise<Review> {
  try {
    const res = await axiosForBackend.post('/api/reviews', data);
    return res.data;
  } catch (error) {
    logger.error('创建复盘失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: ReviewUpdateRequest,
): Promise<Review> {
  try {
    const res = await axiosForBackend.patch(`/api/reviews/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新复盘失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/reviews/${id}`);
  } catch (error) {
    logger.error('删除复盘失败', error);
    throw error;
  }
}

export async function generate(
  data: ReviewGenerateRequest,
): Promise<ReviewGenerateResponse> {
  try {
    const res = await axiosForBackend.post('/api/reviews/generate', data);
    return res.data;
  } catch (error) {
    logger.error('生成复盘失败', error);
    throw error;
  }
}
