import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, desc, eq } from 'drizzle-orm';

import { accounts, clients, writingMethods } from '@server/database/schema';
import {
  DEFAULT_METHODOLOGY,
  formatMethodForPrompt,
  normalizeMethodConfig,
  type WritingMethodConfig,
} from './method-config';

export type MethodScope = 'system' | 'client' | 'account';

export interface UpsertMethodInput {
  scope: MethodScope;
  clientId?: string;
  accountId?: string;
  name?: string;
  config?: unknown;
  enabled?: boolean;
}

@Injectable()
export class WritingMethodsService implements OnModuleInit {
  private readonly logger = new Logger(WritingMethodsService.name);

  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  /** 首次启动时写入一份系统默认方法论 */
  async onModuleInit(): Promise<void> {
    try {
      const existing = await this.db
        .select({ id: writingMethods.id })
        .from(writingMethods)
        .where(eq(writingMethods.scope, 'system'))
        .limit(1);
      if (existing.length === 0) {
        await this.db.insert(writingMethods).values({
          scope: 'system',
          name: '系统默认方法论',
          config: DEFAULT_METHODOLOGY as unknown as Record<string, unknown>,
          enabled: true,
        });
        this.logger.log('已写入系统默认方法论');
      }
    } catch (error) {
      this.logger.warn(
        `写入默认方法论失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async list() {
    const rows = await this.db
      .select({
        id: writingMethods.id,
        scope: writingMethods.scope,
        clientId: writingMethods.clientId,
        accountId: writingMethods.accountId,
        name: writingMethods.name,
        config: writingMethods.config,
        enabled: writingMethods.enabled,
        updatedAt: writingMethods.updatedAt,
        clientName: clients.clientName,
        accountName: accounts.accountName,
      })
      .from(writingMethods)
      .leftJoin(clients, eq(writingMethods.clientId, clients.id))
      .leftJoin(accounts, eq(writingMethods.accountId, accounts.id))
      .orderBy(desc(writingMethods.updatedAt));

    return {
      items: rows.map((row) => ({
        ...row,
        config: normalizeMethodConfig(row.config),
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  async upsert(input: UpsertMethodInput) {
    if (input.scope === 'client' && !input.clientId) {
      throw new BadRequestException('客户级方法论必须指定客户');
    }
    if (input.scope === 'account' && !input.accountId) {
      throw new BadRequestException('账号级方法论必须指定账号');
    }

    const config = normalizeMethodConfig(input.config);
    const values = {
      scope: input.scope,
      clientId: input.scope === 'client' ? (input.clientId ?? null) : null,
      accountId: input.scope === 'account' ? (input.accountId ?? null) : null,
      name: (input.name ?? '').trim().slice(0, 100) || this.defaultName(input.scope),
      config: config as unknown as Record<string, unknown>,
      enabled: input.enabled ?? true,
      updatedAt: new Date(),
    };

    const existing = await this.findRow(input.scope, values.clientId, values.accountId);
    if (existing) {
      await this.db
        .update(writingMethods)
        .set({ ...values, scope: existing.scope })
        .where(eq(writingMethods.id, existing.id));
      return { id: existing.id };
    }

    const [created] = await this.db
      .insert(writingMethods)
      .values(values)
      .returning({ id: writingMethods.id });
    return { id: created.id };
  }

  async remove(id: string) {
    const rows = await this.db
      .select({ id: writingMethods.id, scope: writingMethods.scope })
      .from(writingMethods)
      .where(eq(writingMethods.id, id))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('方法论不存在');
    if (rows[0].scope === 'system') {
      throw new BadRequestException('系统默认方法论不能删除，可以直接编辑');
    }

    await this.db.delete(writingMethods).where(eq(writingMethods.id, id));
    return { id };
  }

  /** 按「账号 > 客户 > 系统」解析出生效的方法论 */
  async resolve(accountId?: string, clientId?: string): Promise<{
    scope: MethodScope;
    config: WritingMethodConfig;
    name: string;
  }> {
    // 账号存在时，客户归属必须以数据库中的账号记录为准；调用方传入的 clientId
    // 只适用于没有 accountId 的显式客户级查询，不能覆盖账号实际归属以免跨客户取方法论。
    let resolvedClientId = accountId ? undefined : clientId;

    if (accountId) {
      const accountRows = await this.db
        .select({ clientId: accounts.clientId })
        .from(accounts)
        .where(eq(accounts.id, accountId))
        .limit(1);
      resolvedClientId = accountRows[0]?.clientId ?? undefined;

      const accountMethod = await this.db
        .select()
        .from(writingMethods)
        .where(
          and(
            eq(writingMethods.scope, 'account'),
            eq(writingMethods.accountId, accountId),
            eq(writingMethods.enabled, true),
          ),
        )
        .limit(1);
      if (accountMethod.length > 0) {
        return {
          scope: 'account',
          name: accountMethod[0].name,
          config: normalizeMethodConfig(accountMethod[0].config),
        };
      }
    }

    if (resolvedClientId) {
      const clientMethod = await this.db
        .select()
        .from(writingMethods)
        .where(
          and(
            eq(writingMethods.scope, 'client'),
            eq(writingMethods.clientId, resolvedClientId),
            eq(writingMethods.enabled, true),
          ),
        )
        .limit(1);
      if (clientMethod.length > 0) {
        return {
          scope: 'client',
          name: clientMethod[0].name,
          config: normalizeMethodConfig(clientMethod[0].config),
        };
      }
    }

    const systemMethod = await this.db
      .select()
      .from(writingMethods)
      .where(and(eq(writingMethods.scope, 'system'), eq(writingMethods.enabled, true)))
      .limit(1);

    return {
      scope: 'system',
      name: systemMethod[0]?.name ?? '系统默认方法论',
      config: normalizeMethodConfig(systemMethod[0]?.config ?? DEFAULT_METHODOLOGY),
    };
  }


  /** 把爆款拆解的结论并进目标层级的方法论（钩子 + 结构 + 补充要求） */
  async appendFromBreakdown(input: {
    scope: MethodScope;
    clientId?: string;
    accountId?: string;
    hookType?: string;
    hookWhy?: string;
    structures?: { name: string; steps: string }[];
    notes?: string;
  }): Promise<{ id: string; addedHooks: number; addedStructures: number }> {
    const resolved = await this.resolve(input.accountId, input.clientId);
    const config = resolved.config;

    const hooks = new Set(config.hooks);
    const beforeHooks = hooks.size;
    if (input.hookType && input.hookType.trim()) hooks.add(input.hookType.trim());

    const structures = [...config.structures];
    let addedStructures = 0;
    for (const item of input.structures ?? []) {
      const name = item.name.trim().slice(0, 40);
      const steps = item.steps.trim().slice(0, 300);
      if (!name || !steps) continue;
      if (structures.some((existing) => existing.name === name)) continue;
      structures.push({ name, steps });
      addedStructures += 1;
    }

    const notes = [config.notes, input.notes?.trim()].filter(Boolean).join(' ').slice(0, 800);

    const result = await this.upsert({
      scope: input.scope,
      clientId: input.clientId,
      accountId: input.accountId,
      name: resolved.name,
      config: {
        ...config,
        hooks: [...hooks],
        structures,
        notes,
      },
      enabled: true,
    });

    return {
      id: result.id,
      addedHooks: hooks.size - beforeHooks,
      addedStructures,
    };
  }

  /** 给脚本/选题提示词用的文本块 */
  async resolveText(accountId?: string, clientId?: string): Promise<string> {
    const resolved = await this.resolve(accountId, clientId);
    return formatMethodForPrompt(resolved.config);
  }

  private async findRow(
    scope: MethodScope,
    clientId: string | null,
    accountId: string | null,
  ): Promise<{ id: string; scope: string } | null> {
    if (scope === 'system') {
      const rows = await this.db
        .select({ id: writingMethods.id, scope: writingMethods.scope })
        .from(writingMethods)
        .where(eq(writingMethods.scope, 'system'))
        .limit(1);
      return rows[0] ?? null;
    }
    if (scope === 'client') {
      const rows = await this.db
        .select({ id: writingMethods.id, scope: writingMethods.scope })
        .from(writingMethods)
        .where(
          and(eq(writingMethods.scope, 'client'), eq(writingMethods.clientId, clientId ?? '')),
        )
        .limit(1);
      return rows[0] ?? null;
    }
    const rows = await this.db
      .select({ id: writingMethods.id, scope: writingMethods.scope })
      .from(writingMethods)
      .where(
        and(eq(writingMethods.scope, 'account'), eq(writingMethods.accountId, accountId ?? '')),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  private defaultName(scope: MethodScope): string {
    if (scope === 'client') return '客户方法论';
    if (scope === 'account') return '账号方法论';
    return '系统默认方法论';
  }
}
