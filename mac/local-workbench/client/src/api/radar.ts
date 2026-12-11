import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

/** 采集端推送过来的热点条目（与后端 hot_items 表一致） */
export interface ViralScore {
  score: number;
  level: 'viral' | 'potential' | 'normal' | string;
  components: Record<string, number>;
}

export interface HotMetricSnapshot {
  capturedAt: string;
  likeCount: number | null;
  collectCount: number | null;
  commentCount: number | null;
  shareCount: number | null;
  playCount: number | null;
  readCount: number | null;
  /** 爆款评分，阶段 9 前为 null */
  viralScore: ViralScore | null;
}

export interface HotItem {
  id: string;
  platform: string;
  listType: string;
  externalId: string;
  rank: number | null;
  title: string;
  url: string;
  heat: number | null;
  summary: string;
  author: string | null;
  publishedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  tags: string[];
  /** content = 作品；topic = 话题 */
  itemKind: 'content' | 'topic' | string;
  /** 话题量，内部键名为采集端定义（snake_case） */
  topicStats: Record<string, number> | null;
  metrics: HotMetricSnapshot | null;
}

export interface HotDetail {
  contentMarkdown: string | null;
  contentHash: string | null;
  author: string | null;
  publishedAt: string | null;
  images: string[] | null;
  /** 话题型条目的代表作 */
  topWork: { title?: string; url?: string; externalId?: string } | null;
  fetchedAt: string | null;
}

export interface HotItemDetail {
  item: HotItem;
  detail: HotDetail | null;
  metrics: HotMetricSnapshot[];
}

export interface CollectorAgent {
  agentId: string;
  version: string;
  lastSeenAt: string;
  /** 采集端配置版本，如 cfg-f59dd8db7047 */
  configVersion: string;
  stats: Record<string, unknown>;
}

export interface HotStats {
  date: string;
  platforms: { platform: string; count: number }[];
  agents: CollectorAgent[];
}

export interface HotListParams {
  platform?: string;
  date?: string;
  days?: number;
  limit?: number;
}

async function request<T>(fn: () => Promise<{ data: T }>, label: string): Promise<T> {
  try {
    const res = await fn();
    return res.data;
  } catch (error) {
    logger.error(label, error);
    throw error;
  }
}

/** 热点条目列表：可按平台、具体日期或最近 N 天筛选 */
export const listHotItems = (params: HotListParams = {}) =>
  request<HotItem[]>(
    () =>
      axiosForBackend.get('/api/radar/hot', {
        params: {
          platform: params.platform,
          date: params.date,
          days: params.days,
          limit: params.limit ?? 200,
        },
      }),
    '加载热点列表失败',
  );

/** 单条热点详情：正文、图片、指标时间序列 */
export const getHotItem = (platform: string, externalId: string) =>
  request<HotItemDetail | null>(
    () =>
      axiosForBackend.get(
        `/api/radar/hot/${encodeURIComponent(platform)}/${encodeURIComponent(externalId)}`,
      ),
    '加载热点详情失败',
  );

/** 采集概况：各平台条目数 + 采集机在线情况 */
export const getHotStats = () =>
  request<HotStats>(() => axiosForBackend.get('/api/radar/stats'), '加载采集概况失败');
