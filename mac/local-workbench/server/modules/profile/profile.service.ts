import { Inject, Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  accounts,
  clients,
  profilePendingDiffs,
} from '@server/database/schema';
import type { ProfilePendingDiff } from '@shared/api.interface';

/**
 * 立项方案合并后的“待确认差异”处理：
 * - 迁移时人工字段非空且与方案内容不同，不覆盖人工资料，只记录差异；
 * - 人工可选择“采用方案内容”（覆盖人工字段）、“保留人工内容”、“忽略”；
 * - 所有操作只改对应字段并记录处理状态，不删除历史方案数据。
 */
const ACCOUNTS_ADOPT_COLUMNS: Record<string, string> = {
  account_positioning: 'accountPositioning',
  target_audience: 'targetAudience',
  recent_promotion_goals: 'recentPromotionGoals',
  target_result: 'targetResult',
  ai_topic_suggestions: 'aiTopicSuggestions',
  content_type_focus: 'contentTypeFocus',
  differentiation: 'differentiation',
  conversion_guide: 'conversionGuide',
  appearance_boundary: 'appearanceBoundary',
  competition_trend: 'competitionTrend',
  platform_strategy: 'platformStrategy',
};

const CLIENTS_ADOPT_COLUMNS: Record<string, string> = {
  business_product: 'businessProduct',
};

@Injectable()
export class ProfileService {
  private readonly logger = new Logger(ProfileService.name);

  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  private toItem(row: typeof profilePendingDiffs.$inferSelect): ProfilePendingDiff {
    return {
      id: row.id,
      batchId: row.batchId,
      clientId: row.clientId,
      accountId: row.accountId,
      planId: row.planId,
      fieldKey: row.fieldKey,
      fieldLabel: row.fieldLabel,
      targetTable: row.targetTable,
      targetColumn: row.targetColumn,
      sourceValue: row.sourceValue,
      currentValue: row.currentValue,
      status: row.status,
      resolutionNote: row.resolutionNote,
      resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(filter: { accountId?: string; clientId?: string; status?: string }): Promise<{ items: ProfilePendingDiff[]; pendingCount: number }> {
    const conditions = [];
    if (filter.accountId) conditions.push(eq(profilePendingDiffs.accountId, filter.accountId));
    if (filter.clientId) {
      // 客户维度：包含直接挂在客户上的差异，以及该客户名下账号的差异
      conditions.push(
        sql`(${profilePendingDiffs.clientId} = ${filter.clientId} OR ${profilePendingDiffs.accountId} IN (SELECT id FROM accounts WHERE client_id = ${filter.clientId}))`,
      );
    }
    if (filter.status && filter.status !== 'all') conditions.push(eq(profilePendingDiffs.status, filter.status));
    const rows = await this.db
      .select()
      .from(profilePendingDiffs)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(profilePendingDiffs.createdAt));
    const pendingRows = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(profilePendingDiffs)
      .where(
        and(
          eq(profilePendingDiffs.status, 'pending'),
          filter.accountId ? eq(profilePendingDiffs.accountId, filter.accountId) : undefined,
          filter.clientId
            ? sql`(${profilePendingDiffs.clientId} = ${filter.clientId} OR ${profilePendingDiffs.accountId} IN (SELECT id FROM accounts WHERE client_id = ${filter.clientId}))`
            : undefined,
        ),
      );
    return {
      items: rows.map((row) => this.toItem(row)),
      pendingCount: pendingRows[0]?.count ?? 0,
    };
  }

  /**
   * 处理差异：
   * - action = adopt：把方案值写入目标字段（仅当目标当前值仍等于差异记录中的 currentValue，防止覆盖最新人工修改）；
   * - action = keep：保留人工内容，仅标记；
   * - action = ignore：忽略该差异，仅标记。
   */
  async resolve(id: string, action: 'adopt' | 'keep' | 'ignore', note?: string): Promise<ProfilePendingDiff> {
    if (!['adopt', 'keep', 'ignore'].includes(action)) {
      throw new BadRequestException('无效的处理动作');
    }
    const rows = await this.db
      .select()
      .from(profilePendingDiffs)
      .where(eq(profilePendingDiffs.id, id))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('待确认差异不存在');
    const diff = rows[0];
    if (diff.status !== 'pending') {
      throw new BadRequestException('该差异已处理，请刷新后查看最新状态');
    }

    if (action === 'adopt') {
      const value = diff.sourceValue;
      if (diff.targetTable === 'accounts') {
        if (diff.targetColumn.startsWith('operation_strategy.')) {
          const key = diff.targetColumn.slice('operation_strategy.'.length);
          const accRows = await this.db
            .select({ operationStrategy: accounts.operationStrategy })
            .from(accounts)
            .where(eq(accounts.id, diff.accountId as string))
            .limit(1);
          if (accRows.length === 0) throw new NotFoundException('账号不存在');
          const currentVal = String(((accRows[0].operationStrategy ?? {}) as Record<string, unknown>)[key] ?? '');
          if (currentVal !== diff.currentValue) {
            throw new BadRequestException('人工内容已被更新，与差异记录不一致，请刷新后重新确认');
          }
          const next = { ...((accRows[0].operationStrategy ?? {}) as Record<string, unknown>), [key]: value };
          await this.db
            .update(accounts)
            .set({ operationStrategy: next as unknown as Record<string, unknown>, updatedAt: new Date() })
            .where(eq(accounts.id, diff.accountId as string));
        } else if (diff.targetColumn === 'operation_strategy') {
          throw new BadRequestException('该差异不支持自动采用');
        } else {
          const prop = ACCOUNTS_ADOPT_COLUMNS[diff.targetColumn];
          if (!prop) throw new BadRequestException('该差异不支持自动采用');
          const accRows = await this.db
            .select()
            .from(accounts)
            .where(eq(accounts.id, diff.accountId as string))
            .limit(1);
          if (accRows.length === 0) throw new NotFoundException('账号不存在');
          const currentVal = String(((accRows[0] as unknown as Record<string, unknown>)[prop]) ?? '');
          if (currentVal !== diff.currentValue) {
            throw new BadRequestException('人工内容已被更新，与差异记录不一致，请刷新后重新确认');
          }
          await this.db
            .update(accounts)
            .set({ [prop]: value, updatedAt: new Date() } as unknown as Partial<typeof accounts.$inferInsert>)
            .where(eq(accounts.id, diff.accountId as string));
        }
      } else if (diff.targetTable === 'clients') {
        const prop = CLIENTS_ADOPT_COLUMNS[diff.targetColumn];
        if (!prop) throw new BadRequestException('该差异不支持自动采用');
        const clientRows = await this.db
          .select()
          .from(clients)
          .where(eq(clients.id, diff.clientId as string))
          .limit(1);
        if (clientRows.length === 0) throw new NotFoundException('客户不存在');
        const currentVal = String(((clientRows[0] as unknown as Record<string, unknown>)[prop]) ?? '');
        if (currentVal !== diff.currentValue) {
          throw new BadRequestException('人工内容已被更新，与差异记录不一致，请刷新后重新确认');
        }
        await this.db
          .update(clients)
          .set({ [prop]: value, updatedAt: new Date() } as unknown as Partial<typeof clients.$inferInsert>)
          .where(eq(clients.id, diff.clientId as string));
      } else {
        throw new BadRequestException('该差异不支持自动采用');
      }
    }

    const nextStatus = action === 'adopt' ? 'adopted' : action === 'keep' ? 'kept_manual' : 'ignored';
    await this.db
      .update(profilePendingDiffs)
      .set({
        status: nextStatus,
        resolutionNote: (note ?? '').slice(0, 1000),
        resolvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(profilePendingDiffs.id, id));

    const updated = await this.db
      .select()
      .from(profilePendingDiffs)
      .where(eq(profilePendingDiffs.id, id))
      .limit(1);
    return this.toItem(updated[0]);
  }
}
