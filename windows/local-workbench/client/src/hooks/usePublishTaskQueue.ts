import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import * as api from '@client/src/api/publish-task-queue';
import type {
  TaskQueueListParams,
  LoginStatusListParams,
} from '@client/src/api/publish-task-queue';
import type { PublishTaskCreateRequest, PublishTaskCreateBatchRequest } from '@shared/api.interface';

const ACTIVE_STATUSES = ['pending', 'running'];

/** 列表里只要还有没跑完的任务就自动轮询，跑完自动停，不用手动刷新。 */
export function usePublishTaskList(query: TaskQueueListParams) {
  return useQuery({
    queryKey: ['publish-task-queue', query],
    queryFn: () => api.getTaskList(query),
    refetchInterval: (result) => {
      const items = result.state.data?.items ?? [];
      const hasActive = items.some(
        (item) =>
          ACTIVE_STATUSES.includes(item.status) ||
          (item.children ?? []).some((child) => ACTIVE_STATUSES.includes(child.status)),
      );
      return hasActive ? 3000 : false;
    },
  });
}

export function usePublishTaskDetail(id: string) {
  return useQuery({
    queryKey: ['publish-task-queue', id],
    queryFn: () => api.getTaskDetail(id),
    enabled: !!id,
  });
}

export function useCreatePublishTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PublishTaskCreateRequest) => api.createTask(body),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['publish-task-queue'],
      });
    },
  });
}

export function useCreatePublishTaskBatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PublishTaskCreateBatchRequest) => api.createTaskBatch(body),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['publish-task-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['publish-items'] });
    },
  });
}

export function useRetryPublishTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.retryTask(id),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['publish-task-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['publish-task-detail'] });
    },
  });
}

export function useCancelPublishTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cancelTask(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['publish-task-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['publish-items'] });
    },
  });
}

export function useDeletePublishTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.removeTask(id),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['publish-task-queue'] });
    },
  });
}

export function useRequestLoginCheck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { accountId: string; platform: string }) =>
      api.requestLoginCheck(body),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['publish-task-queue', 'login-status'],
      });
    },
  });
}

/** 执行日志：任务未结束时每 2 秒增量拉取，结束后停止轮询。 */
export function usePublishTaskLogs(taskId: string, active: boolean) {
  return useQuery({
    queryKey: ['publish-task-logs', taskId],
    queryFn: () => api.getTaskLogs(taskId),
    enabled: !!taskId,
    refetchInterval: active ? 2000 : false,
  });
}

export function useAccountLoginStatusList(params?: LoginStatusListParams) {
  return useQuery({
    queryKey: ['publish-task-queue', 'login-status', params],
    queryFn: () => api.getLoginStatusList(params),
  });
}

export function useAccountsSimple() {
  return useQuery({
    queryKey: ['accounts-simple'],
    queryFn: () => api.getAccountsSimple(),
    staleTime: 5 * 60 * 1000,
  });
}
