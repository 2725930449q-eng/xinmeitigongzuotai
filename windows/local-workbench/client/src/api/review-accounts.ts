import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

export type ReviewBindingPlatform = 'douyin' | 'shipinhao';

export interface ReviewAccountBinding {
  id: string;
  accountId: string;
  accountName: string;
  clientId: string | null;
  clientName: string | null;
  platform: ReviewBindingPlatform;
  profileUrl: string;
  nickname: string | null;
  avatar: string | null;
  followers: number;
  lastSyncedAt: string | null;
}

export async function listBindings(): Promise<{ items: ReviewAccountBinding[] }> {
  const res = await axiosForBackend.get('/api/review-accounts');
  return res.data;
}

export async function upsertBindings(body: {
  accountId: string;
  douyinUrl?: string;
  shipinhaoUrl?: string;
}): Promise<{ items: ReviewAccountBinding[] }> {
  const res = await axiosForBackend.post('/api/review-accounts', body);
  return res.data;
}

export async function removeBinding(id: string): Promise<{ deleted: boolean }> {
  const res = await axiosForBackend.delete(`/api/review-accounts/${id}`);
  return res.data;
}

export interface ReviewAccountDetail {
  account: {
    id: string;
    accountName: string;
    clientId: string | null;
    clientName: string | null;
    positioning: string;
    contentCategory: string;
    personaStyle: string;
    followers: number;
  };
  bindings: ReviewAccountBinding[];
}

export async function getAccountDetail(accountId: string): Promise<ReviewAccountDetail> {
  const res = await axiosForBackend.get(`/api/review-accounts/${accountId}`);
  return res.data;
}

export interface CollectedPost {
  id: string;
  platform: ReviewBindingPlatform;
  platformPostId: string;
  title: string;
  content: string;
  tags: string[];
  coverUrl: string | null;
  publishedAt: string | null;
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  collects: number;
  topicId: string | null;
  topicTitle?: string;
  publishStatus?: 'published' | 'scheduled';
  linkStatus: string;
  hasPlays?: boolean;
  hasComments?: boolean;
}

export interface CollectResult {
  ok: boolean;
  accountId: string;
  platform: string;
  user?: { nickname?: string; followerCount?: number; avatar?: string };
  postsFetched: number;
  postsInRange: number;
  postsSkipped: number;
  postsAdded: number;
  cost?: number;
  message: string;
}

export async function collectAccount(
  accountId: string,
  opts: { startDate?: string; endDate?: string; limit?: number } = {},
): Promise<CollectResult> {
  const res = await axiosForBackend.post(`/api/review-accounts/${accountId}/collect`, opts);
  return res.data;
}

export async function listAccountPosts(
  accountId: string,
  platform?: string,
): Promise<{ items: CollectedPost[] }> {
  const res = await axiosForBackend.get(`/api/review-accounts/${accountId}/posts`, {
    params: platform ? { platform } : undefined,
  });
  return res.data;
}

export interface CollectJob {
  id: string;
  platform: string;
  rangeStart: string | null;
  rangeEnd: string | null;
  status: string;
  phase: string;
  message: string;
  logs: Array<{ phase: string; message: string; at: string }>;
  postsFetched: number;
  postsInRange: number;
  postsAdded: number;
  postsSkipped: number;
  cost: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export async function listCollectJobs(accountId: string): Promise<{ items: CollectJob[] }> {
  const res = await axiosForBackend.get(`/api/review-accounts/${accountId}/jobs`);
  return res.data;
}

export interface LocalCollectJob {
  id: string;
  status: 'pending' | 'running' | 'success' | 'failed';
  message: string;
  postsAdded: number;
  postsUpdated: number;
  startedAt: string;
  finishedAt: string | null;
}

export async function collectLocal(
  accountId: string,
  platform = 'douyin',
  opts: { mode?: 'full' | 'refresh'; startDate?: string; endDate?: string } = {},
): Promise<{ jobId: string; status: string }> {
  const res = await axiosForBackend.post(`/api/review-accounts/${accountId}/collect-local`, {
    platform,
    ...opts,
  });
  return res.data;
}

export async function listLocalJobs(accountId: string) {
  const res = await axiosForBackend.get(
    `/api/review-accounts/${accountId}/collect-local/jobs`,
  );
  return res.data as {
    items: Array<{
      id: string;
      platform: string;
      mode: string;
      logs: Array<{ phase: string; message: string; at: string }>;
      rangeStart: string | null;
      rangeEnd: string | null;
      status: string;
      message: string;
      postsAdded: number;
      postsUpdated: number;
      startedAt: string;
      finishedAt: string | null;
    }>;
  };
}

export async function collectLocalStatus(
  accountId: string,
  jobId: string,
): Promise<LocalCollectJob> {
  const res = await axiosForBackend.get(`/api/review-accounts/${accountId}/collect-local/${jobId}`);
  return res.data;
}

export async function listTopicOptions(
  accountId: string,
): Promise<{ items: Array<{ id: string; title: string; status: string }> }> {
  const res = await axiosForBackend.get(`/api/review-accounts/${accountId}/topic-options`);
  return res.data;
}

export async function linkPostTopic(
  accountId: string,
  postId: string,
  topicId: string | null,
): Promise<{ ok: boolean }> {
  const res = await axiosForBackend.post(
    `/api/review-accounts/${accountId}/posts/${postId}/link`,
    { topicId },
  );
  return res.data;
}
