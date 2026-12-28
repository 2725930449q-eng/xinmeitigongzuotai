import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  BenchmarkAccount,
  BenchmarkAccountCreateRequest,
  BenchmarkAccountUpdateRequest,
  BenchmarkListQuery,
  BenchmarkWork,
  BenchmarkWorkCreateRequest,
  BenchmarkWorkUpdateRequest,
} from '@shared/api.interface';

export async function listBenchmarks(params?: BenchmarkListQuery): Promise<{ items: BenchmarkAccount[]; total: number }> {
  const res = await axiosForBackend.get('/api/benchmarks', { params });
  return res.data;
}

export async function createBenchmark(payload: BenchmarkAccountCreateRequest): Promise<BenchmarkAccount> {
  const res = await axiosForBackend.post('/api/benchmarks', payload);
  return res.data;
}

export async function getBenchmark(id: string): Promise<{ account: BenchmarkAccount; works: BenchmarkWork[] }> {
  const res = await axiosForBackend.get(`/api/benchmarks/${id}`);
  return res.data;
}

export async function updateBenchmark(id: string, payload: BenchmarkAccountUpdateRequest): Promise<BenchmarkAccount> {
  const res = await axiosForBackend.patch(`/api/benchmarks/${id}`, payload);
  return res.data;
}

export async function removeBenchmark(id: string): Promise<{ deleted: boolean }> {
  const res = await axiosForBackend.delete(`/api/benchmarks/${id}`);
  return res.data;
}

export async function createBenchmarkWork(
  benchmarkAccountId: string,
  payload: BenchmarkWorkCreateRequest,
): Promise<BenchmarkWork> {
  const res = await axiosForBackend.post(`/api/benchmarks/${benchmarkAccountId}/works`, payload);
  return res.data;
}

export async function updateBenchmarkWork(workId: string, payload: BenchmarkWorkUpdateRequest): Promise<BenchmarkWork> {
  const res = await axiosForBackend.patch(`/api/benchmark-works/${workId}`, payload);
  return res.data;
}

export async function removeBenchmarkWork(workId: string): Promise<{ deleted: boolean }> {
  const res = await axiosForBackend.delete(`/api/benchmark-works/${workId}`);
  return res.data;
}
