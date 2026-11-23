import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type { DashboardStats } from '@shared/api.interface';

export async function getStats(): Promise<DashboardStats> {
  try {
    const res = await axiosForBackend.get('/api/dashboard/stats');
    return res.data;
  } catch (error) {
    logger.error('获取仪表盘数据失败', error);
    throw error;
  }
}
