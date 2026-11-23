import { Inject, Injectable, Logger } from '@nestjs/common';
import { decodeAccountPlatforms } from '@shared/account-platforms';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { asc, count, desc, eq, gte, sql } from 'drizzle-orm';
import {
  PLATFORM_LABELS,
  WORKFLOW_STATUS_LABELS,
} from '@shared/api.interface';
import type {
  DashboardStats,
  PlatformDistributionItem,
  PublishItem,
  StatusDistributionItem,
  Topic,
  TrendDataPoint,
} from '@shared/api.interface';
import {
  accounts,
  publishItems,
  scripts,
  topics,
} from '@server/database/schema';

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  async getStats(): Promise<DashboardStats> {
    const now = new Date();
    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(now.getDate() - 6);
    sevenDaysAgo.setHours(0, 0, 0, 0);
    const sevenDaysAgoIso = sevenDaysAgo.toISOString();

    // 并行执行所有统计查询
    const [
      weeklyResult,
      pendingPublishResult,
      accountCountResult,
      hitContentResult,
      contentTrendRows,
      statusDistRows,
      platformDistRows,
      recentTopicsRows,
      pendingReviewsRows,
    ] = await Promise.all([
      // 1. 本周新增选题数
      this.db
        .select({ count: count() })
        .from(topics)
        .where(gte(topics.createdAt, sevenDaysAgo)),

      // 2. 待确认发布数
      this.db
        .select({ count: count() })
        .from(publishItems)
        .where(eq(publishItems.status, 'pending_approval')),

      // 3. 账号总数
      this.db.select({ count: count() }).from(accounts),

      // 4. 爆款内容数（views > 10万）
      this.db
        .select({
          count: sql<number>`COUNT(*)`.as('count'),
        })
        .from(publishItems)
        .where(
          sql`(${publishItems.publishData}->>'views')::numeric > 100000`,
        ),

      // 5. 最近7天内容生成趋势（按 topics 创建时间分组）
      this.db
        .select({
          date: sql<string>`DATE(${topics.createdAt})`.as('date'),
          count: count(),
        })
        .from(topics)
        .where(gte(topics.createdAt, sevenDaysAgo))
        .groupBy(sql`DATE(${topics.createdAt})`)
        .orderBy(asc(sql`DATE(${topics.createdAt})`)),

      // 6. 选题状态分布
      this.db
        .select({
          status: topics.status,
          count: count(),
        })
        .from(topics)
        .groupBy(topics.status),

      // 7. 平台账号分布
      this.db
        .select({
          platform: accounts.platform,
          count: count(),
        })
        .from(accounts)
        .groupBy(accounts.platform),

      // 8. 最近5条选题
      this.db
        .select({
          id: topics.id,
          contentPlanId: topics.contentPlanId,
          accountId: topics.accountId,
          title: topics.title,
          contentFormat: topics.contentFormat,
          coreHook: topics.coreHook,
          suggestedPublishTime: topics.suggestedPublishTime,
          status: topics.status,
          aiGenerated: topics.aiGenerated,
          createdAt: topics.createdAt,
          accountName: accounts.accountName,
        })
        .from(topics)
        .leftJoin(accounts, eq(topics.accountId, accounts.id))
        .orderBy(desc(topics.createdAt))
        .limit(5),

      // 9. 待确认发布的5条内容
      this.db
        .select({
          id: publishItems.id,
          scriptId: publishItems.scriptId,
          topicId: publishItems.topicId,
          accountId: publishItems.accountId,
          platforms: publishItems.platforms,
          scheduledTime: publishItems.scheduledTime,
          publishedTime: publishItems.publishedTime,
          status: publishItems.status,
          publishData: publishItems.publishData,
          createdAt: publishItems.createdAt,
          scriptTitle: scripts.title,
          accountName: accounts.accountName,
        })
        .from(publishItems)
        .leftJoin(scripts, eq(publishItems.scriptId, scripts.id))
        .leftJoin(accounts, eq(publishItems.accountId, accounts.id))
        .where(eq(publishItems.status, 'pending_approval'))
        .orderBy(asc(publishItems.scheduledTime))
        .limit(5),
    ]);

    // 5. 补齐最近7天
    const contentTrend: TrendDataPoint[] = this.fillLast7Days(
      contentTrendRows.map((row) => ({
        date: row.date,
        count: Number(row.count),
      })),
    );

    // 6. 状态分布（带百分比和中文标签）
    const totalTopics = statusDistRows.reduce(
      (sum: number, row) => sum + Number(row.count),
      0,
    );
    const statusDistribution: StatusDistributionItem[] = statusDistRows.map(
      (row) => ({
        status: row.status,
        label:
          WORKFLOW_STATUS_LABELS[
            row.status as keyof typeof WORKFLOW_STATUS_LABELS
          ] ?? row.status,
        count: Number(row.count),
        ratio: totalTopics > 0 ? +(Number(row.count) / totalTopics).toFixed(4) : 0,
      }),
    );

    // 7. 平台分布（带百分比和中文标签）
    const totalAccounts = Number(accountCountResult[0].count);
    // 一条多平台档案分别计入各平台，不把逗号组合当成未知平台。
    const platformCounts = new Map<PlatformDistributionItem['platform'], number>();
    for (const row of platformDistRows) for (const platform of decodeAccountPlatforms(row.platform)) {
      platformCounts.set(platform, (platformCounts.get(platform) ?? 0) + Number(row.count));
    }
    const totalMemberships = [...platformCounts.values()].reduce((sum, n) => sum + n, 0);
    const platformDistribution: PlatformDistributionItem[] = [...platformCounts].map(([platform, count]) => ({
      platform, label: PLATFORM_LABELS[platform], count,
      ratio: totalMemberships > 0 ? +(count / totalMemberships).toFixed(4) : 0,
    }));

    // 8. 最近选题
    const recentTopics: Topic[] = recentTopicsRows.map((row) => ({
      id: row.id,
      contentPlanId: row.contentPlanId ?? '',
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      title: row.title,
      contentFormat: row.contentFormat as Topic['contentFormat'],
      coreHook: row.coreHook,
      suggestedPublishTime: row.suggestedPublishTime
        ? row.suggestedPublishTime.toISOString()
        : '',
      status: row.status as Topic['status'],
      aiGenerated: row.aiGenerated,
      createdAt: row.createdAt.toISOString(),
    }));

    // 9. 待确认发布
    const pendingReviews: PublishItem[] = pendingReviewsRows.map((row) => ({
      id: row.id,
      scriptId: row.scriptId ?? '',
      scriptTitle: row.scriptTitle ?? '',
      topicId: row.topicId ?? '',
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      platforms: row.platforms as PublishItem['platforms'],
      scheduledTime: row.scheduledTime
        ? row.scheduledTime.toISOString()
        : undefined,
      publishedTime: row.publishedTime
        ? row.publishedTime.toISOString()
        : undefined,
      status: row.status as PublishItem['status'],
      publishData: row.publishData as PublishItem['publishData'] | undefined,
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      weeklyGeneratedCount: Number(weeklyResult[0].count),
      pendingPublishCount: Number(pendingPublishResult[0].count),
      accountCount: totalAccounts,
      hitContentCount: Number(hitContentResult[0].count),
      contentTrend,
      statusDistribution,
      platformDistribution,
      recentTopics,
      pendingReviews,
    };
  }

  /**
   * 补齐最近7天数据，没有数据的天补 0
   */
  private fillLast7Days(rows: { date: string; count: number }[]): TrendDataPoint[] {
    const result: TrendDataPoint[] = [];
    const map = new Map(rows.map((r) => [r.date, r.count]));

    const today = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      result.push({
        date: dateStr,
        count: map.get(dateStr) ?? 0,
      });
    }

    return result;
  }
}
