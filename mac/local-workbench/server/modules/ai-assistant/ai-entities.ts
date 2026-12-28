import type { PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { sql } from 'drizzle-orm';

/**
 * 客户/账号等业务对象的模糊匹配与多候选澄清。
 * - 支持客户简称（如“示例企业”→“示例企业项目”）、账号昵称片段（“示例讲师”→“示例讲师实践录”）；
 * - 命中多个对象时返回候选列表，由AI询问用户，绝不自行选择；
 * - 未命中时返回可用对象名称列表，不猜测。
 */

export interface EntityCandidate {
  id: string;
  name: string;
  type: 'client' | 'account' | 'persona' | 'topic' | 'script';
  extra?: string;
}

export interface ResolveOutcome<T extends EntityCandidate = EntityCandidate> {
  status: 'resolved' | 'clarify' | 'not_found';
  entity: T | null;
  candidates: T[];
  available?: string[];
}

export interface ClientEntity extends EntityCandidate {
  type: 'client';
  industry?: string;
  accountCount?: number;
}
export interface AccountEntity extends EntityCandidate {
  type: 'account';
  clientId: string | null;
  clientName: string | null;
  platform: string;
  extra?: string;
}

const STRIP_SUFFIXES = ['项目', '账号', '档案', '客户', '公司', '工作室', '号', '的'];

export function normalizeName(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_()（）【】\[\]"'“”‘’·.,，。:：]/g, '');
}

function matchScore(input: string, name: string): number {
  const a = normalizeName(input);
  const b = normalizeName(name);
  if (!a || !b) return 0;
  if (a === b) return 100;
  if (b.startsWith(a)) return 80;
  if (b.includes(a)) return 70;
  if (a.includes(b)) return 60;
  // 去掉常见后缀再比一次（如“示例企业项目”→“示例企业”）
  for (const suffix of STRIP_SUFFIXES) {
    const stripped = b.endsWith(suffix) ? b.slice(0, -suffix.length) : '';
    if (stripped.length >= 2 && (a === stripped || a.includes(stripped) || stripped.includes(a))) {
      return 55;
    }
    const strippedInput = a.endsWith(suffix) ? a.slice(0, -suffix.length) : '';
    if (strippedInput.length >= 2 && (strippedInput === b || b.includes(strippedInput))) {
      return 52;
    }
  }
  return 0;
}

export function matchEntities<T extends { id: string; name: string }>(input: string, list: T[]): T[] {
  const scored = list
    .map((item) => ({ item, score: matchScore(input, item.name) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
  return scored.map((x) => x.item);
}

export async function loadClientEntities(db: PostgresJsDatabase): Promise<ClientEntity[]> {
  const rows = (await db.execute(sql`
    SELECT c.id, c.client_name, c.industry,
           (SELECT count(*)::int FROM accounts a WHERE a.client_id = c.id) AS account_count
    FROM clients c
    ORDER BY c.client_name
  `)) as unknown as Array<{ id: string; client_name: string; industry: string; account_count: number }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.client_name,
    type: 'client' as const,
    industry: r.industry,
    accountCount: Number(r.account_count),
  }));
}

export async function loadAccountEntities(db: PostgresJsDatabase): Promise<AccountEntity[]> {
  const rows = (await db.execute(sql`
    SELECT a.id, a.account_name, a.client_id, a.platform, c.client_name
    FROM accounts a
    LEFT JOIN clients c ON c.id = a.client_id
    ORDER BY a.account_name
  `)) as unknown as Array<{ id: string; account_name: string; client_id: string | null; platform: string; client_name: string | null }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.account_name,
    type: 'account' as const,
    clientId: r.client_id,
    clientName: r.client_name,
    platform: r.platform,
  }));
}

/**
 * 客户解析：只匹配客户项目。
 * 例外：若客户未命中而恰好只有一个账号昵称命中（例如用户说“示例讲师”），可由 resolveScope 走账号兜底；
 * 这里保持严格，仅解析客户。
 */
export async function resolveClientByName(
  db: PostgresJsDatabase,
  name: string,
): Promise<ResolveOutcome<ClientEntity>> {
  const list = await loadClientEntities(db);
  const input = String(name ?? '').trim();
  if (!input) {
    return { status: 'not_found', entity: null, candidates: [], available: list.map((c) => c.name) };
  }
  const matched = matchEntities(input, list);
  if (matched.length === 0) return { status: 'not_found', entity: null, candidates: [], available: list.map((c) => c.name) };
  // 完全同名（忽略大小写/空格/标点）优先，直接锁定该对象，避免与名称相近的其他对象混淆
  const exact = matched.filter((item) => normalizeName(item.name) === normalizeName(input));
  if (exact.length === 1) return { status: 'resolved', entity: exact[0], candidates: exact };
  if (matched.length === 1) return { status: 'resolved', entity: matched[0], candidates: matched };
  return { status: 'clarify', entity: null, candidates: matched };
}

export async function resolveAccountByName(
  db: PostgresJsDatabase,
  name: string,
): Promise<ResolveOutcome<AccountEntity>> {
  const list = await loadAccountEntities(db);
  const input = String(name ?? '').trim();
  if (!input) {
    return { status: 'not_found', entity: null, candidates: [], available: list.map((a) => a.name) };
  }
  const matched = matchEntities(input, list);
  if (matched.length === 0) return { status: 'not_found', entity: null, candidates: [], available: list.map((a) => a.name) };
  const exact = matched.filter((item) => normalizeName(item.name) === normalizeName(input));
  if (exact.length === 1) return { status: 'resolved', entity: exact[0], candidates: exact };
  if (matched.length === 1) return { status: 'resolved', entity: matched[0], candidates: matched };
  return { status: 'clarify', entity: null, candidates: matched };
}

export interface ScopeResult {
  status: 'resolved' | 'clarify' | 'not_found';
  clientId: string | null;
  clientName: string | null;
  accountId: string | null;
  accountName: string | null;
  candidates: EntityCandidate[];
  available?: string[];
  note?: string;
}

/**
 * 解析查询范围（client / account 两个可选名称）：
 * - 只给 client：解析客户（若未命中但唯一账号命中且该账号无客户或按账号理解更合理时走账号兜底，并注明）；
 * - 只给 account：解析账号，并带出其所属客户；
 * - 两者都给：先解析账号再校验所属客户是否与给的客户一致。
 */
export async function resolveScope(
  db: PostgresJsDatabase,
  params: { client?: string; account?: string },
): Promise<ScopeResult> {
  const clientNameInput = String(params.client ?? '').trim();
  const accountNameInput = String(params.account ?? '').trim();
  const base: ScopeResult = {
    status: 'resolved',
    clientId: null,
    clientName: null,
    accountId: null,
    accountName: null,
    candidates: [],
  };

  if (!clientNameInput && !accountNameInput) return base;

  if (accountNameInput) {
    const acc = await resolveAccountByName(db, accountNameInput);
    if (acc.status === 'clarify') {
      return { ...base, status: 'clarify', candidates: acc.candidates };
    }
    if (acc.status === 'not_found') {
      // 也可能把账号当客户说了：再按客户匹配一次
      const cli = await resolveClientByName(db, accountNameInput);
      if (cli.status === 'resolved') {
        return {
          ...base,
          clientId: cli.entity!.id,
          clientName: cli.entity!.name,
          note: `未找到名为「${accountNameInput}」的账号，按客户项目「${cli.entity!.name}」理解。`,
        };
      }
      return { ...base, status: 'not_found', available: acc.available };
    }
    const entity = acc.entity!;
    if (clientNameInput) {
      const cli = await resolveClientByName(db, clientNameInput);
      if (cli.status === 'clarify') return { ...base, status: 'clarify', candidates: cli.candidates };
      if (cli.status === 'not_found') {
        return { ...base, status: 'not_found', available: cli.available };
      }
      if (cli.entity!.id !== entity.clientId) {
        return {
          ...base,
          status: 'not_found',
          note: `账号「${entity.name}」不属于客户项目「${cli.entity!.name}」，请确认对象。`,
          available: [cli.entity!.name],
        };
      }
      return {
        ...base,
        clientId: cli.entity!.id,
        clientName: cli.entity!.name,
        accountId: entity.id,
        accountName: entity.name,
      };
    }
    return {
      ...base,
      clientId: entity.clientId,
      clientName: entity.clientName,
      accountId: entity.id,
      accountName: entity.name,
    };
  }

  // 只有客户名
  const cli = await resolveClientByName(db, clientNameInput);
  if (cli.status === 'clarify') return { ...base, status: 'clarify', candidates: cli.candidates };
  if (cli.status === 'resolved') {
    return { ...base, clientId: cli.entity!.id, clientName: cli.entity!.name };
  }
  // 客户未命中：尝试账号唯一命中（用户把账号昵称当客户简称说）
  const acc = await resolveAccountByName(db, clientNameInput);
  if (acc.status === 'resolved') {
    return {
      ...base,
      clientId: acc.entity!.clientId,
      clientName: acc.entity!.clientName,
      accountId: acc.entity!.id,
      accountName: acc.entity!.name,
      note: `未找到名为「${clientNameInput}」的客户项目，按账号「${acc.entity!.name}」理解。`,
    };
  }
  if (acc.status === 'clarify') return { ...base, status: 'clarify', candidates: acc.candidates };
  return { ...base, status: 'not_found', available: cli.available };
}
