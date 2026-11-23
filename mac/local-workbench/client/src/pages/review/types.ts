/** 复盘迭代模块的公共类型与格式化工具。 */

export type ReviewPlatform = 'douyin' | 'shipinhao';

export interface PlatformStat {
  platform: ReviewPlatform;
  followers: number;
  weeklyPlays: number;
  weeklyLikes: number;
  updatedAt: string;
}

export interface ReviewAccountCard {
  id: string;
  name: string;
  clientName: string;
  avatar: string;
  platforms: PlatformStat[];
}

export interface WorkCard {
  id: string;
  title: string;
  cover: string;
  publishedAt: string;
  plays: number;
  likes: number;
  comments: number;
  tags: string[];
  content: string;
  platform: ReviewPlatform;
  /** 关联到工作台的选题/脚本，非工作台作品为空 */
  topicId?: string;
  topicTitle?: string;
}

export interface BenchmarkAccount {
  id: string;
  platform: ReviewPlatform;
  nickname: string;
  avatar: string;
  bio: string;
  followers: number;
  worksCount: number;
  profileUrl: string;
  updatedAt: string;
}

export interface HotTopic {
  id: string;
  title: string;
  source: string;
  heat: number;
  keywords: string[];
  collectedAt: string;
  used: boolean;
}

export const PLATFORM_LABEL: Record<ReviewPlatform, string> = {
  douyin: '抖音',
  shipinhao: '视频号',
};

export function formatNumber(value: number): string {
  if (value >= 10000) return `${(value / 10000).toFixed(1)}w`;
  return String(value);
}
