import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type { ProfilePendingDiff, ProfilePendingDiffListResponse } from '@shared/api.interface';

export async function listPendingDiffs(params: { accountId?: string; clientId?: string; status?: string }): Promise<ProfilePendingDiffListResponse> {
  try {
    const res = await axiosForBackend.get('/api/profile/pending-diffs', { params });
    return res.data;
  } catch (error) {
    logger.error('获取待确认差异失败', error);
    throw error;
  }
}

export async function resolvePendingDiff(id: string, action: 'adopt' | 'keep' | 'ignore', note?: string): Promise<ProfilePendingDiff> {
  try {
    const res = await axiosForBackend.post(`/api/profile/pending-diffs/${id}/resolve`, { action, note });
    return res.data;
  } catch (error) {
    logger.error('处理待确认差异失败', error);
    throw error;
  }
}
