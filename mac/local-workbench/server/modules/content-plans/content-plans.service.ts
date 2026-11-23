import { Injectable, Inject, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { contentPlans, plans, accounts, planningDocuments } from '@server/database/schema';
import { eq, and, desc, count } from 'drizzle-orm';
import type { ContentPlan, ContentMixItem, ContentPlanListResponse } from '@shared/api.interface';
import { CreateContentPlanDto, UpdateContentPlanDto, ContentPlanQueryDto } from './content-plans.dto';

@Injectable()
export class ContentPlansService {
  private readonly logger = new Logger(ContentPlansService.name);

  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  /**
   * 新版内容规划存储在 planning_documents，旧版选题仍通过 content_plans 关联。
   * 首次打开选题模块时为没有旧桥接行的已完成规划补建一条完整规划兼容入口，避免规划生成成功但选题下拉为空；阶段只保留在完整规划内容中，不拆成可选择项。
   * 已存在的旧 content_plans 不改写、不复制。
   */
  private async ensurePlanningDocumentBridges(query: ContentPlanQueryDto): Promise<void> {
    const docs = await this.db
      .select({
        planId: planningDocuments.planId,
        accountId: planningDocuments.accountId,
        stagePlans: planningDocuments.stagePlans,
        status: planningDocuments.status,
        isCurrent: planningDocuments.isCurrent,
      })
      .from(planningDocuments)
      .where(eq(planningDocuments.isCurrent, true));

    for (const doc of docs) {
      if (query.planId && doc.planId !== query.planId) continue;
      if (query.accountId && doc.accountId !== query.accountId) continue;
      const existing = await this.db
        .select({ id: contentPlans.id })
        .from(contentPlans)
        .where(eq(contentPlans.planId, doc.planId))
        .limit(1);
      if (existing.length > 0) continue;

      const stages = Array.isArray(doc.stagePlans) ? doc.stagePlans as Array<Record<string, unknown>> : [];
      const totalQuota = stages.reduce((sum, stage) => sum + (Number(stage.contentCount ?? stage.count ?? 0) || 0), 0);
      // 一个 planning_document 就是一个完整规划；阶段只是规划内部结构，不能变成四个可选规划。
      await this.db.insert(contentPlans).values({
        planId: doc.planId,
        accountId: doc.accountId,
        stageName: '完整内容规划',
        contentQuota: totalQuota,
        contentMix: [],
        status: doc.status === 'completed' ? 'completed' : 'pending',
      });
    }
  }

  async list(query: ContentPlanQueryDto): Promise<ContentPlanListResponse> {
    await this.ensurePlanningDocumentBridges(query);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;

    const conditions = [];
    if (query.planId) conditions.push(eq(contentPlans.planId, query.planId));
    if (query.accountId) conditions.push(eq(contentPlans.accountId, query.accountId));
    if (query.status) conditions.push(eq(contentPlans.status, query.status));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countResult] = await this.db
      .select({ count: count() })
      .from(contentPlans)
      .where(whereClause);

    const total = Number(countResult.count);

    const rows = await this.db
      .select({
        id: contentPlans.id,
        planId: contentPlans.planId,
        accountId: contentPlans.accountId,
        stageName: contentPlans.stageName,
        startDate: contentPlans.startDate,
        endDate: contentPlans.endDate,
        contentQuota: contentPlans.contentQuota,
        contentMix: contentPlans.contentMix,
        status: contentPlans.status,
        createdAt: contentPlans.createdAt,
        planTitle: plans.title,
        accountName: accounts.accountName,
      })
      .from(contentPlans)
      .leftJoin(plans, eq(contentPlans.planId, plans.id))
      .leftJoin(accounts, eq(contentPlans.accountId, accounts.id))
      .where(whereClause)
      .orderBy(desc(contentPlans.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const items: ContentPlan[] = rows.map((row) => ({
      id: row.id,
      planId: row.planId,
      planTitle: row.planTitle ?? '',
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      stageName: row.stageName,
      startDate: row.startDate ?? '',
      endDate: row.endDate ?? '',
      contentQuota: row.contentQuota,
      contentMix: (row.contentMix as ContentMixItem[]) ?? [],
      status: row.status as ContentPlan['status'],
      createdAt: row.createdAt.toISOString(),
    }));

    return { items, total, page, pageSize };
  }

  async detail(id: string): Promise<ContentPlan> {
    const rows = await this.db
      .select({
        id: contentPlans.id,
        planId: contentPlans.planId,
        accountId: contentPlans.accountId,
        stageName: contentPlans.stageName,
        startDate: contentPlans.startDate,
        endDate: contentPlans.endDate,
        contentQuota: contentPlans.contentQuota,
        contentMix: contentPlans.contentMix,
        status: contentPlans.status,
        createdAt: contentPlans.createdAt,
        planTitle: plans.title,
        accountName: accounts.accountName,
      })
      .from(contentPlans)
      .leftJoin(plans, eq(contentPlans.planId, plans.id))
      .leftJoin(accounts, eq(contentPlans.accountId, accounts.id))
      .where(eq(contentPlans.id, id));

    if (rows.length === 0) {
      throw new NotFoundException('内容规划不存在');
    }

    const row = rows[0];
    return {
      id: row.id,
      planId: row.planId,
      planTitle: row.planTitle ?? '',
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      stageName: row.stageName,
      startDate: row.startDate ?? '',
      endDate: row.endDate ?? '',
      contentQuota: row.contentQuota,
      contentMix: (row.contentMix as ContentMixItem[]) ?? [],
      status: row.status as ContentPlan['status'],
      createdAt: row.createdAt.toISOString(),
    };
  }

  async create(dto: CreateContentPlanDto): Promise<ContentPlan> {
    const [inserted] = await this.db
      .insert(contentPlans)
      .values({
        planId: dto.planId,
        accountId: dto.accountId,
        stageName: dto.stageName,
        startDate: dto.startDate ?? null,
        endDate: dto.endDate ?? null,
        contentQuota: dto.contentQuota ?? 0,
        contentMix: (dto.contentMix as unknown[]) ?? [],
        status: dto.status ?? 'pending',
      })
      .returning({ id: contentPlans.id });

    return this.detail(inserted.id);
  }

  async update(id: string, dto: UpdateContentPlanDto): Promise<ContentPlan> {
    const patch: Partial<typeof contentPlans.$inferInsert> = {};
    if (dto.planId !== undefined) patch.planId = dto.planId;
    if (dto.accountId !== undefined) patch.accountId = dto.accountId;
    if (dto.stageName !== undefined) patch.stageName = dto.stageName;
    if (dto.startDate !== undefined) patch.startDate = dto.startDate || null;
    if (dto.endDate !== undefined) patch.endDate = dto.endDate || null;
    if (dto.contentQuota !== undefined) patch.contentQuota = dto.contentQuota;
    if (dto.contentMix !== undefined) patch.contentMix = dto.contentMix as unknown[];
    if (dto.status !== undefined) patch.status = dto.status;

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('未提供可更新字段');
    }

    const updated = await this.db
      .update(contentPlans)
      .set(patch)
      .where(eq(contentPlans.id, id))
      .returning({ id: contentPlans.id });

    if (updated.length === 0) {
      throw new NotFoundException('内容规划不存在');
    }

    return this.detail(updated[0].id);
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.db
      .delete(contentPlans)
      .where(eq(contentPlans.id, id))
      .returning({ id: contentPlans.id });

    if (deleted.length === 0) {
      throw new NotFoundException('内容规划不存在');
    }
  }
}
