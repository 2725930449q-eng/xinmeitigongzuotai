import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

export interface ApiConfigView {
  provider: string;
  baseUrl: string;
  tokenMasked: string;
  hasToken: boolean;
}

export async function getApiConfig(): Promise<ApiConfigView> {
  const res = await axiosForBackend.get('/api/review-api-config');
  return res.data;
}

export async function saveApiConfig(body: {
  baseUrl?: string;
  token?: string;
}): Promise<ApiConfigView> {
  const res = await axiosForBackend.post('/api/review-api-config', body);
  return res.data;
}

export async function pingApiConfig(): Promise<{ ok: boolean; message: string }> {
  const res = await axiosForBackend.post('/api/review-api-config/ping', {});
  return res.data;
}
