import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  CapabilityService,
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, count, desc, eq, gte, lt, sql } from 'drizzle-orm';
import type {
  Review,
  ReviewDataAnalysis,
  ReviewGenerateResponse,
  ReviewListResponse,
} from '@shared/api.interface';
import { accounts, publishItems, reviews } from '@server/database/schema';
import { isCompletePublishData } from '../publish/publish-metrics';
import {
  CreateReviewDto,
  GenerateReviewDto,
  ReviewQueryDto,
  UpdateReviewDto,
} from './reviews.dto';

@Injectable()
export class ReviewsService {
  private readonly logger = new Logger(ReviewsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService)
    private readonly capabilityService: CapabilityService,
  ) {}

  async getList(query: ReviewQueryDto): Promise<ReviewListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;

    const conditions = [];
    if (query.accountId) conditions.push(eq(reviews.accountId, query.accountId));

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalResult] = await this.db
      .select({ count: count() })
      .from(reviews)
      .where(where);

    const total = Number(totalResult.count);

    const rows = await this.db
      .select({
        id: reviews.id,
        publishId: reviews.publishId,
        accountId: reviews.accountId,
        period: reviews.period,
        summary: reviews.summary,
        dataAnalysis: reviews.dataAnalysis,
        insights: reviews.insights,
        suggestions: reviews.suggestions,
        aiGenerated: reviews.aiGenerated,
        createdAt: reviews.createdAt,
        accountName: accounts.accountName,
      })
      .from(reviews)
      .leftJoin(accounts, eq(reviews.accountId, accounts.id))
      .where(where)
      .orderBy(desc(reviews.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const items: Review[] = rows.map((row) => ({
      id: row.id,
      publishId: row.publishId ?? '',
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      period: row.period,
      summary: row.summary,
      dataAnalysis: row.dataAnalysis as ReviewDataAnalysis,
      insights: row.insights as string[],
      suggestions: row.suggestions as string[],
      aiGenerated: row.aiGenerated,
      createdAt: row.createdAt.toISOString(),
    }));

    return { items, total, page, pageSize };
  }

  async getById(id: string): Promise<Review> {
    const rows = await this.db
      .select({
        id: reviews.id,
        publishId: reviews.publishId,
        accountId: reviews.accountId,
        period: reviews.period,
        summary: reviews.summary,
        dataAnalysis: reviews.dataAnalysis,
        insights: reviews.insights,
        suggestions: reviews.suggestions,
        aiGenerated: reviews.aiGenerated,
        createdAt: reviews.createdAt,
        accountName: accounts.accountName,
      })
      .from(reviews)
      .leftJoin(accounts, eq(reviews.accountId, accounts.id))
      .where(eq(reviews.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('复盘记录不存在');
    }

    const row = rows[0];
    return {
      id: row.id,
      publishId: row.publishId ?? '',
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      period: row.period,
      summary: row.summary,
      dataAnalysis: row.dataAnalysis as ReviewDataAnalysis,
      insights: row.insights as string[],
      suggestions: row.suggestions as string[],
      aiGenerated: row.aiGenerated,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async create(dto: CreateReviewDto): Promise<Review> {
    const values: typeof reviews.$inferInsert = {
      publishId: dto.publishId ?? null,
      accountId: dto.accountId,
      period: dto.period,
      summary: dto.summary ?? '',
      dataAnalysis: dto.dataAnalysis ?? {},
      insights: dto.insights ?? [],
      suggestions: dto.suggestions ?? [],
    };

    const inserted = await this.db
      .insert(reviews)
      .values(values)
      .returning({ id: reviews.id });

    if (inserted.length === 0) {
      throw new BadRequestException('创建失败');
    }

    return this.getById(inserted[0].id);
  }

  async update(id: string, dto: UpdateReviewDto): Promise<Review> {
    const patch: Partial<typeof reviews.$inferInsert> = {};

    if (dto.publishId !== undefined) patch.publishId = dto.publishId;
    if (dto.accountId !== undefined) patch.accountId = dto.accountId;
    if (dto.period !== undefined) patch.period = dto.period;
    if (dto.summary !== undefined) patch.summary = dto.summary;
    if (dto.dataAnalysis !== undefined) patch.dataAnalysis = dto.dataAnalysis;
    if (dto.insights !== undefined) patch.insights = dto.insights;
    if (dto.suggestions !== undefined) patch.suggestions = dto.suggestions;

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('未提供可更新字段');
    }

    const updated = await this.db
      .update(reviews)
      .set(patch)
      .where(eq(reviews.id, id))
      .returning({ id: reviews.id });

    if (updated.length === 0) {
      throw new NotFoundException('复盘记录不存在');
    }

    return this.getById(id);
  }

  async remove(id: string): Promise<void> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException('无效的复盘记录ID');
    }
    const deleted = await this.db
      .delete(reviews)
      .where(eq(reviews.id, id))
      .returning({ id: reviews.id });

    if (deleted.length === 0) {
      throw new NotFoundException('复盘记录不存在');
    }
  }

  async generate(dto: GenerateReviewDto): Promise<ReviewGenerateResponse> {
    const startDate = new Date(dto.startDate + 'T00:00:00Z');
    const endDate = new Date(dto.endDate + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(dto.endDate)
      || Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())
      || startDate.toISOString().slice(0, 10) !== dto.startDate || endDate.toISOString().slice(0, 10) !== dto.endDate
      || startDate > endDate) throw new BadRequestException('请选择有效的复盘开始和结束日期');
    endDate.setUTCDate(endDate.getUTCDate() + 1);

    // 缺失效果指标不等于零。在调用模型前拒绝缺失/不完整的数据，防止编造结论。
    const observations = await this.db.select({ data: publishItems.publishData }).from(publishItems).where(and(
      eq(publishItems.accountId, dto.accountId), eq(publishItems.status, 'published'),
      gte(publishItems.publishedTime, startDate), lt(publishItems.publishedTime, endDate),
    ));
    if (observations.length === 0) throw new BadRequestException('所选范围暂无已发布内容，不能生成效果复盘');
    const invalid = observations.filter(row => !isCompletePublishData(row.data)).length;
    if (invalid) throw new BadRequestException(`所选范围有 ${invalid} 条内容尚无完整有效的效果数据，请先补充真实指标；未采集不等于零。`);

    // 统计 publish_items 中该账号、已发布、在时间范围内的已录入数据（来源仍需人工核实）
    const statsRows = await this.db
      .select({
        count: count(),
        totalViews:
          sql<number>`COALESCE(SUM((${publishItems.publishData}->>'views')::numeric), 0)`.as(
            'total_views',
          ),
        totalLikes:
          sql<number>`COALESCE(SUM((${publishItems.publishData}->>'likes')::numeric), 0)`.as(
            'total_likes',
          ),
        totalComments:
          sql<number>`COALESCE(SUM((${publishItems.publishData}->>'comments')::numeric), 0)`.as(
            'total_comments',
          ),
        totalShares:
          sql<number>`COALESCE(SUM((${publishItems.publishData}->>'shares')::numeric), 0)`.as(
            'total_shares',
          ),
        followersGained:
          sql<number>`COALESCE(SUM((${publishItems.publishData}->>'followersGained')::numeric), 0)`.as(
            'followers_gained',
          ),
        avgCompletionRate:
          sql<number>`COALESCE(AVG((${publishItems.publishData}->>'completionRate')::numeric), 0)`.as(
            'avg_completion_rate',
          ),
        hitCount:
          sql<number>`COALESCE(SUM(CASE WHEN (${publishItems.publishData}->>'views')::numeric > 100000 THEN 1 ELSE 0 END), 0)`.as(
            'hit_count',
          ),
      })
      .from(publishItems)
      .where(
        and(
          eq(publishItems.accountId, dto.accountId),
          eq(publishItems.status, 'published'),
          gte(publishItems.publishedTime, startDate),
          lt(publishItems.publishedTime, endDate),
        ),
      );

    const stats = statsRows[0];
    const contentCount = Number(stats?.count ?? 0);
    const totalViews = Number(stats?.totalViews ?? 0);
    const totalLikes = Number(stats?.totalLikes ?? 0);
    const totalComments = Number(stats?.totalComments ?? 0);
    const totalShares = Number(stats?.totalShares ?? 0);
    const followersGained = Number(stats?.followersGained ?? 0);
    const avgCompletionRate = Number((stats?.avgCompletionRate ?? 0).toString()).toFixed(3);
    const avgCompletionRateNum = Number(avgCompletionRate);
    const hitCount = Number(stats?.hitCount ?? 0);
    const dataAnalysis: ReviewDataAnalysis = {
      totalViews,
      totalLikes,
      totalComments,
      totalShares,
      followersGained,
      avgCompletionRate: avgCompletionRateNum,
      hitCount,
      contentCount,
    };

    // 构建发布数据文本描述，供 AI 复盘分析
    const hitRate =
      contentCount > 0 ? +((hitCount / contentCount) * 100).toFixed(1) : 0;
    const avgViewsPerPost =
      contentCount > 0 ? Math.round(totalViews / contentCount) : 0;

    const dataText = [
      `复盘周期：${dto.period}`,
      `发布内容条数：${contentCount} 条`,
      `总播放量：${totalViews.toLocaleString()}`,
      `总点赞数：${totalLikes.toLocaleString()}`,
      `总评论数：${totalComments.toLocaleString()}`,
      `总分享数：${totalShares.toLocaleString()}`,
      `涨粉数：${followersGained.toLocaleString()}`,
      `平均完播率：${(avgCompletionRateNum * 100).toFixed(1)}%`,
      `爆款数量（播放量>10万）：${hitCount} 条`,
      `爆款率：${hitRate}%`,
      `单条平均播放：${avgViewsPerPost.toLocaleString()} 次`,
    ].join('\n');

    this.logger.log('开始调用 AI 复盘分析插件');

    const result = (await this.capabilityService
      .load('content_review_analysis_1')
      .call('textToJson', {
        publish_data: dataText,
      })) as {
      summary: string;
      insights: string[];
      suggestions: string[];
    };

    this.logger.log('AI 复盘分析插件调用完成');

    const { summary, insights, suggestions } = result;

    const created = await this.db
      .insert(reviews)
      .values({
        accountId: dto.accountId,
        period: dto.period,
        summary,
        dataAnalysis,
        insights,
        suggestions,
        aiGenerated: true,
      })
      .returning({ id: reviews.id });

    if (created.length === 0) {
      throw new BadRequestException('生成复盘失败');
    }

    const review = await this.getById(created[0].id);
    return { review };
  }
}
