import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  EditingTask,
  EditingTaskListResponse,
} from '@shared/api.interface';

export interface EditingTaskListParams {
  page?: number;
  pageSize?: number;
  scriptId?: string;
  accountId?: string;
  status?: string;
  assignee?: string;
}

export interface EditingTaskCreateRequest {
  scriptId: string;
  accountId: string;
  taskName: string;
  assignee?: string;
  deadline?: string;
  status?: string;
  remark?: string;
}

export type EditingTaskUpdateRequest = Partial<EditingTaskCreateRequest>;

export async function getList(
  params?: EditingTaskListParams,
): Promise<EditingTaskListResponse> {
  try {
    const res = await axiosForBackend.get('/api/editing-tasks', { params });
    return res.data;
  } catch (error) {
    logger.error('获取剪辑任务列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<EditingTask> {
  try {
    const res = await axiosForBackend.get(`/api/editing-tasks/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取剪辑任务详情失败', error);
    throw error;
  }
}

export async function create(
  data: EditingTaskCreateRequest,
): Promise<EditingTask> {
  try {
    const res = await axiosForBackend.post('/api/editing-tasks', data);
    return res.data;
  } catch (error) {
    logger.error('创建剪辑任务失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: EditingTaskUpdateRequest,
): Promise<EditingTask> {
  try {
    const res = await axiosForBackend.patch(`/api/editing-tasks/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新剪辑任务失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/editing-tasks/${id}`);
  } catch (error) {
    logger.error('删除剪辑任务失败', error);
    throw error;
  }
}
