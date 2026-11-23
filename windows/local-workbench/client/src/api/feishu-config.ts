import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  FeishuConfigResponse,
  FeishuConfigUpdateRequest,
  FeishuConnectionTestResponse,
} from '@shared/api.interface';

export async function getConfig(): Promise<FeishuConfigResponse> {
  try {
    const res = await axiosForBackend.get('/api/feishu-config');
    return res.data;
  } catch (error) {
    logger.error('获取飞书配置失败', error);
    throw error;
  }
}

export async function updateConfig(
  data: FeishuConfigUpdateRequest,
): Promise<FeishuConfigResponse> {
  try {
    const res = await axiosForBackend.post('/api/feishu-config', data);
    return res.data;
  } catch (error) {
    logger.error('更新飞书配置失败', error);
    throw error;
  }
}

export async function testConnection(): Promise<FeishuConnectionTestResponse> {
  try {
    const res = await axiosForBackend.post('/api/feishu-config/test');
    return res.data;
  } catch (error) {
    logger.error('测试飞书连接失败', error);
    throw error;
  }
}
