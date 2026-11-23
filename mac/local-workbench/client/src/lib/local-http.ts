import axios from 'axios';

/** 本地模式 API 客户端：默认使用同源 /api，避免依赖妙搭运行时注入的 Axios。 */
export const axiosForBackend = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '',
  withCredentials: false,
  timeout: Number(import.meta.env.VITE_API_TIMEOUT_MS || 120000),
  headers: {
    'Content-Type': 'application/json',
  },
});

export const isLocalMode = import.meta.env.VITE_LOCAL_MODE !== 'false';

export async function uploadLocalFile(file: File) {
  const body = new FormData();
  body.append('file', file);
  return axiosForBackend.post<{
    download_url: string;
    file_path: string;
    bucket_id: string;
  }>('/api/local-files/upload', body, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
}
