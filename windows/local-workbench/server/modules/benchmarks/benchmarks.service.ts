import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  accounts,
  benchmarkAccounts,
  benchmarkWorks,
  clients,
} from '@server/database/schema';
import {
  BENCHMARK_PLATFORM_LABELS,
  type BenchmarkAccount,
  type BenchmarkWork,
} from '@shared/api.interface';
import type {
  BenchmarkListQueryDto,
  CreateBenchmarkAccountDto,
  CreateBenchmarkWorkDto,
  UpdateBenchmarkAccountDto,
  UpdateBenchmarkWorkDto,
} from './benchmarks.dto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toNum(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of value) {
    const tag = String(raw ?? '').trim().replace(/^#+/, '').trim();
    if (!tag) continue;
    if (seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag.slice(0, 40));
    if (result.length >= 20) break;
  }
  return result;
}

function parsePublishedAt(value: unknown): Date | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const d = text.length <= 10 ? new Date(`${text}T00:00:00+08:00`) : new Date(text);
  if (Number.isNaN(d.getTime())) {
    throw new BadRequestException('发布时间格式无效，请使用 YYYY-MM-DD');
  }
  return d;
}

function isoOrEmpty(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

@Injectable()
export class BenchmarksService {
  private readonly logger = new Logger(BenchmarksService.name);

  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  /* ==================== 对标账号 ==================== */

  async list(query: BenchmarkListQueryDto = {}): Promise<BenchmarkAccount[]> {
    const conds = [isNull(benchmarkAccounts.deletedAt)];
    if (!query.includeInactive) conds.push(eq(benchmarkAccounts.isActive, true));
    if (query.accountId) {
      if (!UUID_RE.test(query.accountId)) return [];
      conds.push(eq(benchmarkAccounts.accountId, query.accountId));
    }
    if (query.clientId) {
      if (!UUID_RE.test(query.clientId)) return [];
      conds.push(eq(benchmarkAccounts.clientId, query.clientId));
    }
    if (query.platform) conds.push(eq(benchmarkAccounts.platform, query.platform));
    if (query.keyword) {
      const kw = `%${query.keyword.trim()}%`;
      conds.push(
        sql`(${benchmarkAccounts.nickname} ILIKE ${kw} OR ${benchmarkAccounts.bio} ILIKE ${kw} OR ${benchmarkAccounts.industry} ILIKE ${kw} OR ${benchmarkAccounts.remark} ILIKE ${kw})`,
      );
    }

    const rows = await this.db
      .select({
        id: benchmarkAccounts.id,
        accountId: benchmarkAccounts.accountId,
        accountName: accounts.accountName,
        clientId: benchmarkAccounts.clientId,
        clientName: clients.clientName,
        platform: benchmarkAccounts.platform,
        nickname: benchmarkAccounts.nickname,
        profileUrl: benchmarkAccounts.profileUrl,
        bio: benchmarkAccounts.bio,
        followers: benchmarkAccounts.followers,
        worksCount: benchmarkAccounts.worksCount,
        industry: benchmarkAccounts.industry,
        remark: benchmarkAccounts.remark,
        isActive: benchmarkAccounts.isActive,
        createdAt: benchmarkAccounts.createdAt,
        updatedAt: benchmarkAccounts.updatedAt,
      })
      .from(benchmarkAccounts)
      .leftJoin(accounts, eq(accounts.id, benchmarkAccounts.accountId))
      .leftJoin(clients, eq(clients.id, benchmarkAccounts.clientId))
      .where(and(...conds))
      .orderBy(desc(benchmarkAccounts.createdAt));

    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const statRows = await this.db
      .select({
        benchmarkAccountId: benchmarkWorks.benchmarkAccountId,
        total: sql<number>`count(*)::int`,
        high: sql<number>`sum(case when ${benchmarkWorks.isHighPerformance} then 1 else 0 end)::int`,
      })
      .from(benchmarkWorks)
      .where(inArray(benchmarkWorks.benchmarkAccountId, ids))
      .groupBy(benchmarkWorks.benchmarkAccountId);
    const statMap = new Map(statRows.map((s) => [s.benchmarkAccountId, s]));

    return rows.map((row) => {
      const stat = statMap.get(row.id);
      const recorded = toNum(stat?.total);
      return {
        id: row.id,
        accountId: row.accountId,
        accountName: row.accountName ?? '',
        clientId: row.clientId ?? null,
        clientName: row.clientName ?? null,
        platform: (row.platform as BenchmarkAccount['platform']) ?? 'douyin',
        nickname: row.nickname ?? '',
        profileUrl: row.profileUrl ?? '',
        bio: row.bio ?? '',
        followers: toNum(row.followers),
        worksCount: Math.max(toNum(row.worksCount), recorded),
        industry: row.industry ?? '',
        remark: row.remark ?? '',
        isActive: Boolean(row.isActive),
        worksRecorded: recorded,
        highWorksCount: toNum(stat?.high),
        createdAt: isoOrEmpty(row.createdAt),
        updatedAt: isoOrEmpty(row.updatedAt),
      };
    });
  }

  async detail(id: string): Promise<{ account: BenchmarkAccount; works: BenchmarkWork[] }> {
    if (!UUID_RE.test(id)) throw new NotFoundException('对标账号不存在');
    const rows = await this.db
      .select({
        id: benchmarkAccounts.id,
        accountId: benchmarkAccounts.accountId,
        accountName: accounts.accountName,
        clientId: benchmarkAccounts.clientId,
        clientName: clients.clientName,
        platform: benchmarkAccounts.platform,
        nickname: benchmarkAccounts.nickname,
        profileUrl: benchmarkAccounts.profileUrl,
        bio: benchmarkAccounts.bio,
        followers: benchmarkAccounts.followers,
        worksCount: benchmarkAccounts.worksCount,
        industry: benchmarkAccounts.industry,
        remark: benchmarkAccounts.remark,
        isActive: benchmarkAccounts.isActive,
        createdAt: benchmarkAccounts.createdAt,
        updatedAt: benchmarkAccounts.updatedAt,
      })
      .from(benchmarkAccounts)
      .leftJoin(accounts, eq(accounts.id, benchmarkAccounts.accountId))
      .leftJoin(clients, eq(clients.id, benchmarkAccounts.clientId))
      .where(and(eq(benchmarkAccounts.id, id), isNull(benchmarkAccounts.deletedAt)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException('对标账号不存在');
    const works = await this.worksOf(id);
    const highCount = works.filter((w) => w.isHighPerformance).length;
    const account: BenchmarkAccount = {
      id: row.id,
      accountId: row.accountId,
      accountName: row.accountName ?? '',
      clientId: row.clientId ?? null,
      clientName: row.clientName ?? null,
      platform: (row.platform as BenchmarkAccount['platform']) ?? 'douyin',
      nickname: row.nickname ?? '',
      profileUrl: row.profileUrl ?? '',
      bio: row.bio ?? '',
      followers: toNum(row.followers),
      worksCount: Math.max(toNum(row.worksCount), works.length),
      industry: row.industry ?? '',
      remark: row.remark ?? '',
      isActive: Boolean(row.isActive),
      worksRecorded: works.length,
      highWorksCount: highCount,
      createdAt: isoOrEmpty(row.createdAt),
      updatedAt: isoOrEmpty(row.updatedAt),
    };
    return { account, works };
  }

  async worksOf(benchmarkAccountId: string): Promise<BenchmarkWork[]> {
    const rows = await this.db
      .select()
      .from(benchmarkWorks)
      .where(eq(benchmarkWorks.benchmarkAccountId, benchmarkAccountId))
      .orderBy(
        sql`CASE WHEN ${benchmarkWorks.isHighPerformance} THEN 0 ELSE 1 END`,
        desc(benchmarkWorks.plays),
        desc(benchmarkWorks.createdAt),
      );
    return rows.map((row) => this.toWork(row));
  }

  private toWork(row: typeof benchmarkWorks.$inferSelect): BenchmarkWork {
    return {
      id: row.id,
      benchmarkAccountId: row.benchmarkAccountId,
      title: row.title ?? '',
      platform: (row.platform as BenchmarkWork['platform']) ?? 'douyin',
      publishedAt: isoOrEmpty(row.publishedAt),
      plays: toNum(row.plays),
      likes: toNum(row.likes),
      comments: toNum(row.comments),
      shares: toNum(row.shares),
      collects: toNum(row.collects),
      durationSeconds: toNum(row.durationSeconds),
      url: row.url ?? '',
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      hook: row.hook ?? '',
      summary: row.summary ?? '',
      isHighPerformance: Boolean(row.isHighPerformance),
      note: row.note ?? '',
      createdAt: isoOrEmpty(row.createdAt),
      updatedAt: isoOrEmpty(row.updatedAt),
    };
  }

  private async requireOperatingAccount(accountId: string): Promise<{ id: string; clientId: string | null }> {
    if (!UUID_RE.test(accountId)) throw new BadRequestException('关联的当前运营账号无效');
    const rows = await this.db
      .select({ id: accounts.id, clientId: accounts.clientId })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);
    if (rows.length === 0) throw new BadRequestException('关联的当前运营账号不存在，请先在账号档案中创建');
    return { id: rows[0].id, clientId: rows[0].clientId ?? null };
  }

  async createAccount(dto: CreateBenchmarkAccountDto): Promise<BenchmarkAccount> {
    const account = await this.requireOperatingAccount(dto.accountId);
    const nickname = (dto.nickname ?? '').trim();
    if (!nickname) throw new BadRequestException('请填写对标账号昵称');
    const inserted = await this.db
      .insert(benchmarkAccounts)
      .values({
        accountId: account.id,
        clientId: account.clientId,
        platform: dto.platform,
        nickname,
        profileUrl: (dto.profileUrl ?? '').trim(),
        bio: (dto.bio ?? '').trim(),
        followers: Math.max(0, Math.round(toNum(dto.followers))),
        worksCount: Math.max(0, Math.round(toNum(dto.worksCount))),
        industry: (dto.industry ?? '').trim(),
        remark: (dto.remark ?? '').trim(),
        isActive: dto.isActive ?? true,
        updatedAt: new Date(),
      })
      .returning({ id: benchmarkAccounts.id });
    const { account: created } = await this.detail(inserted[0].id);
    return created;
  }

  async updateAccount(id: string, dto: UpdateBenchmarkAccountDto): Promise<BenchmarkAccount> {
    if (!UUID_RE.test(id)) throw new NotFoundException('对标账号不存在');
    const existing = await this.db
      .select({ id: benchmarkAccounts.id })
      .from(benchmarkAccounts)
      .where(and(eq(benchmarkAccounts.id, id), isNull(benchmarkAccounts.deletedAt)))
      .limit(1);
    if (existing.length === 0) throw new NotFoundException('对标账号不存在');
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (dto.platform !== undefined) patch.platform = dto.platform;
    if (dto.nickname !== undefined) {
      const nickname = dto.nickname.trim();
      if (!nickname) throw new BadRequestException('对标账号昵称不能为空');
      patch.nickname = nickname;
    }
    if (dto.profileUrl !== undefined) patch.profileUrl = dto.profileUrl.trim();
    if (dto.bio !== undefined) patch.bio = dto.bio.trim();
    if (dto.followers !== undefined) patch.followers = Math.max(0, Math.round(toNum(dto.followers)));
    if (dto.worksCount !== undefined) patch.worksCount = Math.max(0, Math.round(toNum(dto.worksCount)));
    if (dto.industry !== undefined) patch.industry = dto.industry.trim();
    if (dto.remark !== undefined) patch.remark = dto.remark.trim();
    if (dto.isActive !== undefined) patch.isActive = Boolean(dto.isActive);
    await this.db.update(benchmarkAccounts).set(patch).where(eq(benchmarkAccounts.id, id));
    const { account } = await this.detail(id);
    return account;
  }

  async removeAccount(id: string): Promise<{ deleted: boolean }> {
    if (!UUID_RE.test(id)) throw new NotFoundException('对标账号不存在');
    const existing = await this.db
      .select({ id: benchmarkAccounts.id })
      .from(benchmarkAccounts)
      .where(and(eq(benchmarkAccounts.id, id), isNull(benchmarkAccounts.deletedAt)))
      .limit(1);
    if (existing.length === 0) throw new NotFoundException('对标账号不存在');
    await this.db
      .update(benchmarkAccounts)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(benchmarkAccounts.id, id));
    return { deleted: true };
  }

  /* ==================== 对标作品 ==================== */

  private async requireBenchmarkAccount(id: string): Promise<{ id: string; platform: string }> {
    if (!UUID_RE.test(id)) throw new NotFoundException('对标账号不存在');
    const rows = await this.db
      .select({ id: benchmarkAccounts.id, platform: benchmarkAccounts.platform })
      .from(benchmarkAccounts)
      .where(and(eq(benchmarkAccounts.id, id), isNull(benchmarkAccounts.deletedAt)))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException('对标账号不存在');
    return { id: rows[0].id, platform: rows[0].platform };
  }

  async createWork(benchmarkAccountId: string, dto: CreateBenchmarkWorkDto): Promise<BenchmarkWork> {
    const account = await this.requireBenchmarkAccount(benchmarkAccountId);
    const title = (dto.title ?? '').trim();
    if (!title) throw new BadRequestException('请填写作品标题');
    const inserted = await this.db
      .insert(benchmarkWorks)
      .values({
        benchmarkAccountId: account.id,
        title,
        platform: account.platform,
        publishedAt: parsePublishedAt(dto.publishedAt),
        plays: Math.max(0, Math.round(toNum(dto.plays))),
        likes: Math.max(0, Math.round(toNum(dto.likes))),
        comments: Math.max(0, Math.round(toNum(dto.comments))),
        shares: Math.max(0, Math.round(toNum(dto.shares))),
        collects: Math.max(0, Math.round(toNum(dto.collects))),
        durationSeconds: Math.max(0, Math.round(toNum(dto.durationSeconds))),
        url: (dto.url ?? '').trim(),
        tags: normalizeTags(dto.tags),
        hook: (dto.hook ?? '').trim(),
        summary: (dto.summary ?? '').trim(),
        isHighPerformance: Boolean(dto.isHighPerformance),
        note: (dto.note ?? '').trim(),
        updatedAt: new Date(),
      })
      .returning();
    await this.touchAccount(account.id);
    return this.toWork(inserted[0]);
  }

  async updateWork(workId: string, dto: UpdateBenchmarkWorkDto): Promise<BenchmarkWork> {
    if (!UUID_RE.test(workId)) throw new NotFoundException('对标作品不存在');
    const existing = await this.db
      .select()
      .from(benchmarkWorks)
      .where(eq(benchmarkWorks.id, workId))
      .limit(1);
    if (existing.length === 0) throw new NotFoundException('对标作品不存在');
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (dto.title !== undefined) {
      const title = dto.title.trim();
      if (!title) throw new BadRequestException('作品标题不能为空');
      patch.title = title;
    }
    if (dto.publishedAt !== undefined) patch.publishedAt = parsePublishedAt(dto.publishedAt);
    if (dto.plays !== undefined) patch.plays = Math.max(0, Math.round(toNum(dto.plays)));
    if (dto.likes !== undefined) patch.likes = Math.max(0, Math.round(toNum(dto.likes)));
    if (dto.comments !== undefined) patch.comments = Math.max(0, Math.round(toNum(dto.comments)));
    if (dto.shares !== undefined) patch.shares = Math.max(0, Math.round(toNum(dto.shares)));
    if (dto.collects !== undefined) patch.collects = Math.max(0, Math.round(toNum(dto.collects)));
    if (dto.durationSeconds !== undefined) patch.durationSeconds = Math.max(0, Math.round(toNum(dto.durationSeconds)));
    if (dto.url !== undefined) patch.url = dto.url.trim();
    if (dto.tags !== undefined) patch.tags = normalizeTags(dto.tags);
    if (dto.hook !== undefined) patch.hook = dto.hook.trim();
    if (dto.summary !== undefined) patch.summary = dto.summary.trim();
    if (dto.isHighPerformance !== undefined) patch.isHighPerformance = Boolean(dto.isHighPerformance);
    if (dto.note !== undefined) patch.note = dto.note.trim();
    const updated = await this.db
      .update(benchmarkWorks)
      .set(patch)
      .where(eq(benchmarkWorks.id, workId))
      .returning();
    await this.touchAccount(existing[0].benchmarkAccountId);
    return this.toWork(updated[0]);
  }

  async removeWork(workId: string): Promise<{ deleted: boolean }> {
    if (!UUID_RE.test(workId)) throw new NotFoundException('对标作品不存在');
    const existing = await this.db
      .select({ id: benchmarkWorks.id, benchmarkAccountId: benchmarkWorks.benchmarkAccountId })
      .from(benchmarkWorks)
      .where(eq(benchmarkWorks.id, workId))
      .limit(1);
    if (existing.length === 0) throw new NotFoundException('对标作品不存在');
    await this.db.delete(benchmarkWorks).where(eq(benchmarkWorks.id, workId));
    await this.touchAccount(existing[0].benchmarkAccountId);
    return { deleted: true };
  }

  private async touchAccount(benchmarkAccountId: string): Promise<void> {
    try {
      await this.db
        .update(benchmarkAccounts)
        .set({ updatedAt: new Date() })
        .where(eq(benchmarkAccounts.id, benchmarkAccountId));
    } catch (error) {
      this.logger.warn(`更新对标账号时间失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /* ==================== 创作参考（选题 / 脚本 / AI 助手共用） ==================== */

  /**
   * 检索与当前创作范围相关的对标账号及高表现作品，供选题 / 脚本提示词参考。
   * 指定运营账号时仅检索该账号关联的对标；仅指定客户时检索该客户下的对标；不跨账号或客户混用私有案例。
   * 无数据或异常返回空字符串，不阻塞创作。
   */
  async promptContextFor(input: {
    accountId?: string | null;
    clientId?: string | null;
    queryText?: string;
    top?: number;
  }): Promise<string> {
    try {
      const accountId = input.accountId && UUID_RE.test(input.accountId) ? input.accountId : null;
      const clientId = input.clientId && UUID_RE.test(input.clientId) ? input.clientId : null;
      if (!accountId && !clientId) return '';
      const top = Math.max(1, Math.min(8, input.top ?? 5));

      const scopeConds = [];
      if (accountId) {
        const owner = await this.db.select({ clientId: accounts.clientId }).from(accounts).where(eq(accounts.id, accountId)).limit(1);
        if (owner.length === 0) return '';
        // 指定运营账号时以该账号为唯一边界；忽略调用方传入的 clientId，避免扩大到同客户其他账号。
        scopeConds.push(eq(benchmarkAccounts.accountId, accountId));
      } else if (clientId) {
        // 仅提供客户范围时，允许查看该客户关联的所有对标账号；创作路径始终提供 accountId。
        scopeConds.push(eq(benchmarkAccounts.clientId, clientId));
      }
      const accountRows = await this.db
        .select({
          id: benchmarkAccounts.id,
          accountId: benchmarkAccounts.accountId,
          clientId: benchmarkAccounts.clientId,
          platform: benchmarkAccounts.platform,
          nickname: benchmarkAccounts.nickname,
          bio: benchmarkAccounts.bio,
          followers: benchmarkAccounts.followers,
          industry: benchmarkAccounts.industry,
          remark: benchmarkAccounts.remark,
          operatingAccountName: accounts.accountName,
        })
        .from(benchmarkAccounts)
        .leftJoin(accounts, eq(accounts.id, benchmarkAccounts.accountId))
        .where(and(isNull(benchmarkAccounts.deletedAt), eq(benchmarkAccounts.isActive, true), sql`(${sql.join(scopeConds, sql` OR `)})`))
        .orderBy(desc(benchmarkAccounts.updatedAt))
        .limit(12);
      if (accountRows.length === 0) return '';

      const accountIds = accountRows.map((r) => r.id);
      const workRows = await this.db
        .select()
        .from(benchmarkWorks)
        .where(inArray(benchmarkWorks.benchmarkAccountId, accountIds))
        .orderBy(
          sql`CASE WHEN ${benchmarkWorks.isHighPerformance} THEN 0 ELSE 1 END`,
          desc(benchmarkWorks.plays),
          desc(benchmarkWorks.createdAt),
        )
        .limit(80);
      const worksByAccount = new Map<string, typeof workRows>();
      for (const work of workRows) {
        const list = worksByAccount.get(work.benchmarkAccountId) ?? [];
        list.push(work);
        worksByAccount.set(work.benchmarkAccountId, list);
      }

      const queryText = (input.queryText ?? '').trim();
      const lines: string[] = [];
      const picked: Array<{ account: (typeof accountRows)[number]; works: typeof workRows }> = [];
      for (const account of accountRows) {
        const all = worksByAccount.get(account.id) ?? [];
        const high = all.filter((w) => w.isHighPerformance);
        const chosen = (high.length > 0 ? high : all).slice(0, 3);
        if (all.length === 0 && !account.industry && !account.remark && !account.bio) continue;
        picked.push({ account, works: chosen });
      }
      // 相关性排序：账号行业/备注/昵称命中查询词优先；其次高表现作品数
      if (queryText) {
        const tokens = queryText
          .split(/[\s,，。、；;：:→|/\\]+/)
          .map((t) => t.trim())
          .filter((t) => t.length >= 2)
          .slice(0, 12);
        const score = (item: (typeof picked)[number]): number => {
          const hay = `${item.account.nickname} ${item.account.industry} ${item.account.remark} ${item.account.bio}`;
          let s = 0;
          for (const t of tokens) if (hay.includes(t)) s += 2;
          s += item.works.filter((w) => w.isHighPerformance).length;
          for (const w of item.works) {
            if (tokens.some((t) => `${w.title} ${w.hook} ${w.summary}`.includes(t))) s += 1;
          }
          return s;
        };
        picked.sort((a, b) => score(b) - score(a));
      }
      const maxAccounts = 4;
      const usedWorks = top;
      let workCount = 0;
      for (const item of picked.slice(0, maxAccounts)) {
        const acc = item.account;
        const platformLabel = (BENCHMARK_PLATFORM_LABELS as Record<string, string>)[acc.platform] ?? acc.platform;
        const meta = [
          `对标账号「${acc.nickname}」（${platformLabel}）`,
          `关联运营账号：${acc.operatingAccountName || '未命名账号'}`,
          acc.followers > 0 ? `粉丝约 ${acc.followers}` : '',
          acc.industry ? `行业/垂类：${acc.industry}` : '',
          acc.remark ? `备注：${acc.remark.slice(0, 80)}` : '',
        ]
          .filter(Boolean)
          .join('｜');
        lines.push(`- ${meta}`);
        for (const w of item.works) {
          if (workCount >= usedWorks) break;
          workCount += 1;
          const metrics = [
            toNum(w.plays) > 0 ? `播放 ${toNum(w.plays)}` : '',
            toNum(w.likes) > 0 ? `点赞 ${toNum(w.likes)}` : '',
            toNum(w.comments) > 0 ? `评论 ${toNum(w.comments)}` : '',
          ]
            .filter(Boolean)
            .join('/');
          const tags = Array.isArray(w.tags) && (w.tags as string[]).length > 0 ? ` 标签：${(w.tags as string[]).slice(0, 6).map((t) => `#${t}`).join(' ')}` : '';
          const hook = w.hook ? ` 钩子：${w.hook.slice(0, 80)}` : '';
          const summary = w.summary ? ` 要点：${w.summary.slice(0, 120)}` : '';
          const date = w.publishedAt ? ` 发布：${isoOrEmpty(w.publishedAt).slice(0, 10)}` : '';
          lines.push(
            `  - ${w.isHighPerformance ? '【高表现】' : ''}《${w.title}》${metrics ? `（${metrics}）` : ''}${date}${hook}${summary}${tags}`,
          );
        }
        if (workCount >= usedWorks) break;
      }
      if (lines.length === 0) return '';
      return [
        '## 对标账号与高表现作品（当前运营账号/明确客户范围；仅作选题角度、开头钩子与结构参考，不得照搬原文，不混用其它账号或客户的私有案例）',
        ...lines,
      ].join('\n');
    } catch (error) {
      this.logger.warn(`读取对标账号参考失败（继续创作）：${error instanceof Error ? error.message : String(error)}`);
      return '';
    }
  }
}
