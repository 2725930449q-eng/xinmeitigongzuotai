import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  Script,
  ScriptListResponse,
  ScriptGenerateRequest,
  ScriptGenerateResponse,
} from '@shared/api.interface';

export interface ScriptListParams {
  page?: number;
  pageSize?: number;
  topicId?: string;
  accountId?: string;
  clientId?: string;
  status?: string;
  keyword?: string;
}

export interface ScriptCreateRequest {
  topicId: string;
  scriptType: string;
  title: string;
  content: string;
  durationSeconds?: number;
  shotCount?: number;
  status?: string;
}

export type ScriptUpdateRequest = Partial<ScriptCreateRequest>;

export async function getList(
  params?: ScriptListParams,
): Promise<ScriptListResponse> {
  try {
    const res = await axiosForBackend.get('/api/scripts', { params });
    return res.data;
  } catch (error) {
    logger.error('获取脚本列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<Script> {
  try {
    const res = await axiosForBackend.get(`/api/scripts/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取脚本详情失败', error);
    throw error;
  }
}

export async function create(data: ScriptCreateRequest): Promise<Script> {
  try {
    const res = await axiosForBackend.post('/api/scripts', data);
    return res.data;
  } catch (error) {
    logger.error('创建脚本失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: ScriptUpdateRequest,
): Promise<Script> {
  try {
    const res = await axiosForBackend.patch(`/api/scripts/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新脚本失败', error);
    throw error;
  }
}

export async function aiEdit(id: string, instruction: string): Promise<ScriptGenerateResponse> {
  const res = await axiosForBackend.post(`/api/scripts/${id}/ai-edit`, { instruction });
  return res.data;
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/scripts/${id}`);
  } catch (error) {
    logger.error('删除脚本失败', error);
    throw error;
  }
}

export async function generateBatch(data: { topicIds: string[]; scriptType?: string; angle?: string; durationSeconds?: number }): Promise<{ created: number; scripts: Script[] }> {
  const res = await axiosForBackend.post('/api/scripts/generate-batch', data);
  return res.data;
}

export async function generate(
  data: ScriptGenerateRequest,
): Promise<ScriptGenerateResponse> {
  try {
    const res = await axiosForBackend.post('/api/scripts/generate', data);
    return res.data;
  } catch (error) {
    logger.error('生成脚本失败', error);
    throw error;
  }
}

export async function syncPerformance(accountId?: string): Promise<{
  scanned: number;
  matched: number;
  updated: number;
}> {
  const res = await axiosForBackend.post('/api/scripts/sync-performance', { accountId });
  return res.data;
}

export interface ScriptInsight {
  id: string;
  title: string;
  hook: string | null;
  accountId: string;
  accountName: string | null;
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  score: number;
  syncedAt: string | null;
}

export async function getInsights(accountId?: string): Promise<{
  total: number;
  avgScore: number;
  items: ScriptInsight[];
}> {
  const res = await axiosForBackend.get('/api/scripts/insights', { params: { accountId } });
  return res.data;
}
