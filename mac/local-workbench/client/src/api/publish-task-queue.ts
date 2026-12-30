import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  PublishTaskQueueItem,
  PublishTaskQueueListResponse,
  PublishTaskCreateRequest,
  AccountLoginStatus,
  AccountLoginStatusListResponse,
  Account,
  AccountListResponse,
  PublishVideoUploadResult,
  PublishTaskCreateBatchRequest,
  PublishTaskLogItem,
} from '@shared/api.interface';

export interface TaskQueueListParams {
  page?: number;
  pageSize?: number;
  status?: string;
  platform?: string;
  accountId?: string;
  loginMode?: 'account' | 'guest';
}

export async function getTaskList(
  params?: TaskQueueListParams,
): Promise<PublishTaskQueueListResponse> {
  try {
    const res = await axiosForBackend.get('/api/publish-task-queue', {
      params,
    });
    return res.data;
  } catch (error) {
    logger.error('获取发布任务队列列表失败', error);
    throw error;
  }
}

export async function getTaskDetail(id: string): Promise<PublishTaskQueueItem> {
  try {
    const res = await axiosForBackend.get(`/api/publish-task-queue/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取发布任务详情失败', error);
    throw error;
  }
}

export async function uploadVideo(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<PublishVideoUploadResult> {
  const form = new FormData();
  form.append('file', file);
  try {
    const res = await axiosForBackend.post(
      '/api/publish-task-queue/upload-video',
      form,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 0,
        onUploadProgress: (event) => {
          if (!onProgress || !event.total) return;
          onProgress(Math.round((event.loaded / event.total) * 100));
        },
      },
    );
    return res.data;
  } catch (error) {
    logger.error('上传视频失败', error);
    throw error;
  }
}

export async function createTaskBatch(
  body: PublishTaskCreateBatchRequest,
): Promise<PublishTaskQueueItem> {
  try {
    const res = await axiosForBackend.post('/api/publish-task-queue/batch', body);
    return res.data;
  } catch (error) {
    logger.error('创建批量发布任务失败', error);
    throw error;
  }
}

export async function requestLoginCheck(body: {
  accountId: string;
  platform: string;
}): Promise<AccountLoginStatus> {
  const res = await axiosForBackend.post('/api/publish-task-queue/login-check', body);
  return res.data;
}

export async function getTaskLogs(taskId: string): Promise<PublishTaskLogItem[]> {
  const res = await axiosForBackend.get(`/api/publish-task-queue/${taskId}/logs`);
  return res.data.items ?? [];
}

export interface LoginMatrixItem {
  accountId: string;
  accountName: string;
  clientId?: string;
  clientName?: string;
  douyin: { status: string; detectedAt?: string; remark?: string };
  shipinhao: { status: string; detectedAt?: string; remark?: string };
}

export type LoginRefreshStatus = 'logged_in' | 'pending_qr' | 'unknown' | 'busy' | 'error';
export async function refreshLogin(accountId: string, platform: string): Promise<LoginRefreshStatus> {
  const res = await axiosForBackend.post('/api/publish-task-queue/login-refresh', { accountId, platform }, { timeout: 100000 });
  if (res.data.status === 'error') throw new Error(res.data.remark || '检测异常');
  return res.data.status;
}

export async function getLoginMatrix(): Promise<LoginMatrixItem[]> {
  const res = await axiosForBackend.get('/api/publish-task-queue/login-matrix');
  return res.data.items ?? [];
}

export async function startLoginSession(body: {
  accountId: string;
  platform: string;
}): Promise<{ running: boolean; pid?: number; error?: string }> {
  const res = await axiosForBackend.post('/api/publish-task-queue/login-session', body);
  return res.data;
}

export async function openDashboardSession(body: {
  accountId: string;
  platform: string;
}): Promise<{ running: boolean; pid?: number; error?: string }> {
  const res = await axiosForBackend.post('/api/publish-task-queue/dashboard-session', body);
  return res.data;
}

export interface AgentEnvInfo {
  deploymentRoot: string;
  projectRoot: string;
  agentRoot: string;
  layout: 'source' | 'portable' | string;
  python: { path: string | null; source: string; exists: boolean };
  chrome: { path: string | null; source: string };
  agent: { running: boolean; pid?: number };
  node: { execPath: string };
  browsers: { path: string | null; envVar: string };
  logs: { login: string; supervisor: string; pid: string };
}

/** 环境自检：部署到新电脑时排查 Python / Chrome / 代理是否就绪 */
export async function getAgentEnv(): Promise<AgentEnvInfo> {
  const res = await axiosForBackend.get('/api/publish-task-queue/agent-env');
  return res.data;
}

export async function clearLoginSession(body: {
  accountId: string;
  platform: string;
}): Promise<{ cleared: boolean }> {
  const res = await axiosForBackend.post(
    '/api/publish-task-queue/login-session/clear',
    body,
  );
  return res.data;
}

/** 重试失败任务：只重跑失败的平台。 */
export async function retryTask(id: string): Promise<PublishTaskQueueItem> {
  const res = await axiosForBackend.post(`/api/publish-task-queue/${id}/retry`);
  return res.data;
}

export async function cancelTask(id: string): Promise<PublishTaskQueueItem> {
  try {
    const res = await axiosForBackend.post(`/api/publish-task-queue/${id}/cancel`);
    return res.data;
  } catch (error) {
    logger.error('取消发布任务失败', error);
    throw error;
  }
}

export async function removeTask(id: string): Promise<{ deleted: number }> {
  const res = await axiosForBackend.delete(`/api/publish-task-queue/${id}`);
  return res.data;
}

export async function createTask(
  body: PublishTaskCreateRequest,
): Promise<PublishTaskQueueItem> {
  try {
    const res = await axiosForBackend.post('/api/publish-task-queue', body);
    return res.data;
  } catch (error) {
    logger.error('创建发布任务失败', error);
    throw error;
  }
}

export interface LoginStatusListParams {
  platform?: string;
}

export async function getLoginStatusList(
  params?: LoginStatusListParams,
): Promise<AccountLoginStatusListResponse> {
  try {
    const res = await axiosForBackend.get(
      '/api/publish-task-queue/login-status',
      { params },
    );
    return res.data;
  } catch (error) {
    logger.error('获取账号登录态列表失败', error);
    throw error;
  }
}

/**
 * 轻量获取账号列表（仅取 id/accountName/platform），用于 Select 选择。
 */
export async function getAccountsSimple(): Promise<Account[]> {
  try {
    const res = await axiosForBackend.get<AccountListResponse>(
      '/api/accounts',
      { params: { pageSize: 100 } },
    );
    return res.data.items;
  } catch (error) {
    logger.error('获取账号下拉列表失败', error);
    throw error;
  }
}
