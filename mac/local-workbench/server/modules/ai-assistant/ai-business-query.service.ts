import { isCancelledRow, loadUnifiedPublishStats, scriptHasRealPublishSql } from './publish-stats';
import { Inject, Injectable } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { sql, type SQL } from 'drizzle-orm';
import {
  PLATFORM_LABELS,
  CONTENT_FORMAT_LABELS,
  MONETIZATION_TYPE_LABELS,
  type AiJumpLink,
  type AiPermissionMode,
  type AiSourceRef,
} from '@shared/api.interface';
import {
  resolveScope,
  resolveClientByName,
  resolveAccountByName,
  loadClientEntities,
  loadAccountEntities,
  matchEntities,
  type ClientEntity,
} from './ai-entities';
import {
  beijingNow,
  addBeijingDays,
  beijingDayRange,
  resolveDateRange,
  type BeijingDateRange,
} from './ai-time';
import {
  GRANT_BASIC_READ,
  GRANT_SENSITIVE_CLIENT,
  GRANT_SENSITIVE_PERSONA,
  SENSITIVE_CLIENT_FIELD_LABELS,
  SENSITIVE_CLIENT_FIELDS,
  needsBasicGrant,
  basicReadRequest,
  sensitiveClientRequest,
  sensitivePersonaRequest,
  requiresGrant,
  type PermissionContext,
} from './ai-permission';

/* ============================ 工具结果结构 ============================ */

export interface ToolOutcome {
  /** 工具是否执行成功（业务无数据也视为成功） */
  ok: boolean;
  /** 给模型看的 JSON 数据 */
  data: unknown;
  /** 追加给模型的人类可读提示（如口径说明、多候选澄清） */
  note?: string;
  sources?: AiSourceRef[];
  jumpLinks?: AiJumpLink[];
  /** 越权/需授权时返回：由调用方转成权限请求卡片并终止工具循环 */
  permissionRequest?: import('@shared/api.interface').AiPermissionRequest | null;
  /** 本次读取是否触及敏感资料（用于历史回放降级标记） */
  usedSensitive?: boolean;
  /** 外部联网结果中的可点击引用 */
  citations?: import('@shared/api.interface').AiCitation[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  /** 中文标签（展示给用户看“查询过程”） */
  label: string;
}

interface DomainTool extends ToolDefinition {
  execute: (args: Record<string, unknown>, ctx: PermissionContext) => Promise<ToolOutcome>;
}

/* ============================ 常量与标签 ============================ */

const SCRIPT_STATUS_CN: Record<string, string> = {
  pending: '已创作待审核',
  in_progress: '创作中',
  failed: '创作失败',
  approved: '已创作完成（定稿）',
  published: '已发布',
};

const TOPIC_STATUS_CN: Record<string, string> = {
  pending: '候选待处理',
  in_progress: '进行中',
  completed: '已完成',
  approved: '已采用待写脚本',
  scripted: '已写脚本',
  published: '已发布',
  archived: '已归档',
};

const QUEUE_STATUS_CN: Record<string, string> = {
  pending: '待执行',
  running: '执行中',
  pending_qr: '待扫码',
  success: '发布成功',
  failed: '发布失败',
  scheduled: '已排期',
  published: '已发布',
};

const PUBLISH_ITEM_STATUS_CN: Record<string, string> = {
  draft: '草稿',
  pending_approval: '待审批',
  approved: '已审批',
  scheduled: '已排期',
  published: '已发布',
  failed: '发布失败',
  cancelled: '已取消',
};

const MEMORY_CATEGORY_CN: Record<string, string> = {
  strategy: '阶段策略',
  preference: '表达偏好',
  taboo: '禁用话题或词',
  fact: '业务事实补充',
  diff_learning: '改稿沉淀',
};

const MEMORY_STATUS_CN: Record<string, string> = { pending: '待确认', active: '生效中', disabled: '已停用' };

const PLACEHOLDERS = new Set(['（待补充）', '待补充', '(待补充)', '暂无', '无', '-', '—', '（暂无）', '(暂无)']);

function isEmptyText(value: unknown): boolean {
  const text = String(value ?? '').trim();
  return !text || PLACEHOLDERS.has(text);
}

function platformLabel(platform: string): string {
  return (PLATFORM_LABELS as Record<string, string>)[platform] ?? platform;
}

function decodePlatforms(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  return String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function fmtTime(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  const p = beijingNow(d);
  return `${p.date} ${p.time}`;
}

function fmtDate(value: unknown): string | null {
  const t = fmtTime(value);
  return t ? t.slice(0, 10) : null;
}

function toRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === 'object' && Array.isArray((result as { rows?: unknown[] }).rows)) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}

function str(value: unknown): string {
  return String(value ?? '').trim();
}

function truncate(text: string, max = 400): string {
  const t = String(text ?? '');
  if (t.length <= max) return t;
  return `${t.slice(0, max)}…（已截断，共 ${t.length} 字）`;
}

function parseToolArgs(raw: Record<string, unknown>): Record<string, unknown> {
  return raw && typeof raw === 'object' ? raw : {};
}

/* ============================ 服务实现 ============================ */

@Injectable()
export class AiBusinessQueryService {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  /* -------------------- 权限助手 -------------------- */

  private denyBasic(ctx: PermissionContext): ToolOutcome | null {
    if (needsBasicGrant(ctx)) {
      return { ok: false, data: { permissionRequired: true }, permissionRequest: basicReadRequest() };
    }
    return null;
  }

  private denySensitive(
    ctx: PermissionContext,
    key: typeof GRANT_SENSITIVE_CLIENT | typeof GRANT_SENSITIVE_PERSONA,
    detail?: string,
  ): ToolOutcome | null {
    if (!requiresGrant(ctx, key)) return null;
    const request = key === GRANT_SENSITIVE_CLIENT ? sensitiveClientRequest(detail) : sensitivePersonaRequest(detail);
    return { ok: false, data: { permissionRequired: true }, permissionRequest: request };
  }

  private sensitiveAllowed(ctx: PermissionContext, key: string): boolean {
    return ctx.mode === 'open_max' || ctx.grants.has(key);
  }

  /* -------------------- 范围解析 -------------------- */

  private async scopeOrClarify(params: { client?: unknown; account?: unknown }): Promise<
    | { ok: true; clientId: string | null; clientName: string | null; accountId: string | null; accountName: string | null; note?: string }
    | { ok: false; outcome: ToolOutcome }
  > {
    const res = await resolveScope(this.db, { client: str(params.client), account: str(params.account) });
    if (res.status === 'clarify') {
      return {
        ok: false,
        outcome: {
          ok: true,
          data: { needClarify: true, matchedCandidates: res.candidates.map((c) => ({ id: c.id, name: c.name, type: c.type === 'account' ? '账号' : '客户项目', extra: c.extra })) },
          note: '匹配到多个对象，必须先询问用户要指的是哪一个，不要自行选择任何一个。',
        },
      };
    }
    if (res.status === 'not_found') {
      return {
        ok: false,
        outcome: {
          ok: true,
          data: {
            notFound: true,
            inputClient: str(params.client) || undefined,
            inputAccount: str(params.account) || undefined,
            availableClientProjects: res.available ?? [],
          },
          note: res.note ?? '未找到匹配的客户项目或账号，请如实告诉用户并列出可用对象名称，不要猜测。',
        },
      };
    }
    return { ok: true, clientId: res.clientId, clientName: res.clientName, accountId: res.accountId, accountName: res.accountName, note: res.note };
  }

  private async accountIdsOfScope(clientId: string | null, accountId: string | null): Promise<string[]> {
    if (accountId) return [accountId];
    if (clientId) {
      const rows = toRows<{ id: string }>(await this.db.execute(sql`SELECT id FROM accounts WHERE client_id = ${clientId}`));
      return rows.map((r) => r.id);
    }
    const rows = toRows<{ id: string }>(await this.db.execute(sql`SELECT id FROM accounts`));
    return rows.map((r) => r.id);
  }

  private async parseRange(args: Record<string, unknown>): Promise<BeijingDateRange | null> {
    const raw = str(args.dateRange) || str(args.range) || str(args.date_range) || '';
    if (!raw) return null;
    return resolveDateRange(raw);
  }

  /** 把客户/账号中文名解析为展示用名称（无权限时也未触碰敏感字段） */
  private async accountNames(accountIds: string[]): Promise<Map<string, { name: string; clientId: string | null; clientName: string | null }>> {
    const map = new Map<string, { name: string; clientId: string | null; clientName: string | null }>();
    if (accountIds.length === 0) return map;
    const rows = toRows<{ id: string; account_name: string; client_id: string | null; client_name: string | null }>(
      await this.db.execute(sql`
        SELECT a.id, a.account_name, a.client_id, c.client_name
        FROM accounts a LEFT JOIN clients c ON c.id = a.client_id
        WHERE a.id IN (${sql.join(accountIds.map((id) => sql`${id}::uuid`), sql`, `)})
      `),
    );
    for (const r of rows) map.set(r.id, { name: r.account_name, clientId: r.client_id, clientName: r.client_name });
    return map;
  }

  /* ============================ 工具定义 ============================ */

  getToolDefinitions(): ToolDefinition[] {
    return this.tools().map(({ name, description, parameters, label }) => ({ name, description, parameters, label }));
  }

  getToolLabel(name: string): string {
    return this.tools().find((t) => t.name === name)?.label ?? name;
  }

  async executeTool(name: string, args: Record<string, unknown>, ctx: PermissionContext): Promise<ToolOutcome> {
    const tool = this.tools().find((t) => t.name === name);
    if (!tool) {
      return { ok: false, data: { error: `不存在名为 ${name} 的查询工具` } };
    }
    try {
      return await tool.execute(parseToolArgs(args), ctx);
    } catch (error) {
      return {
        ok: false,
        data: { error: `查询工具执行失败：${error instanceof Error ? error.message : String(error)}` },
        note: '工具执行失败，请如实告诉用户本次查询未能完成，不要编造结果。',
      };
    }
  }

  private tools(): DomainTool[] {
    return [
      this.toolListClients(),
      this.toolGetClientProfile(),
      this.toolListAccounts(),
      this.toolGetAccountProfile(),
      this.toolGetAccountStrategy(),
      this.toolQueryPublishStats(),
      this.toolListPublishTasks(),
      this.toolGetPublishCalendar(),
      this.toolQueryTopics(),
      this.toolFindTopicsWithoutScripts(),
      this.toolQueryScripts(),
      this.toolGetScriptDetail(),
      this.toolFindScriptsUnpublished(),
      this.toolAccountsWithoutRecentPublish(),
      this.toolContentReserve(),
      this.toolClientProgressOverview(),
      this.toolListPersonas(),
      this.toolGetPersonaDetail(),
      this.toolListRadarItems(),
      this.toolListBenchmarks(),
      this.toolListAccountReview(),
      this.toolListKnowledgeBase(),
      this.toolListMemoriesAndFeedback(),
      this.toolListDocuments(),
      this.toolGetOverview(),
    ];
  }

  private obj(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
    return { type: 'object', properties, required, additionalProperties: false };
  }

  private strProp(description: string): Record<string, unknown> {
    return { type: 'string', description };
  }

  private enumProp(values: string[], description: string): Record<string, unknown> {
    return { type: 'string', enum: values, description };
  }

  /* -------------------- 1. 客户项目 -------------------- */

  private toolListClients(): DomainTool {
    return {
      name: 'list_clients',
      label: '查询客户项目列表',
      description: '查询客户项目列表（名称、行业、账号数）。可选按客户名称片段筛选，并返回每个客户的核心字段填写概况。',
      parameters: this.obj({
        client: this.strProp('可选：客户名称或简称片段，如“示例企业”'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const all = await loadClientEntities(this.db);
        const kw = str(args.client);
        const matched = kw ? matchEntities(kw, all) : all;
        if (kw && matched.length === 0) {
          return { ok: true, data: { items: [], total: 0 }, note: `没有名称匹配「${kw}」的客户项目。可用客户项目：${all.map((c) => c.name).join('、') || '无'}。请如实告知，不要编造。`, sources: [{ kind: 'business', label: '客户项目' }] };
        }
        const rows = toRows<{
          id: string; client_name: string; industry: string; business_product: string; target_audience: string;
          core_selling_points: string; recent_promotion_goals: string; contact_person: string; updated_at: string;
        }>(await this.db.execute(sql`
          SELECT id, client_name, industry, business_product, target_audience, core_selling_points,
                 recent_promotion_goals, contact_person, _updated_at AS updated_at
          FROM clients ORDER BY client_name
        `));
        const rowMap = new Map(rows.map((r) => [r.id, r]));
        const items = matched.map((c) => {
          const r = rowMap.get(c.id);
          const filled = r
            ? [
                ['行业', r.industry], ['主营业务/产品', r.business_product], ['目标人群', r.target_audience],
                ['核心卖点', r.core_selling_points], ['近期推广目标', r.recent_promotion_goals], ['对接人', r.contact_person],
              ].filter(([, v]) => !isEmptyText(v)).length
            : 0;
          return {
            id: c.id, name: c.name, industry: str(r?.industry) || null, accountCount: c.accountCount ?? 0,
            requiredFilled: `${filled}/6`, updatedAt: fmtTime(r?.updated_at),
          };
        });
        return {
          ok: true,
          data: { total: items.length, items },
          sources: [{ kind: 'business', label: '客户项目资料', count: items.length }],
          jumpLinks: items.map((i) => ({ label: `客户项目：${i.name}`, path: `/clients/${i.id}` })),
        };
      },
    };
  }

  private toolGetClientProfile(): DomainTool {
    return {
      name: 'get_client_profile',
      label: '查询客户项目资料与齐全度',
      description: '查询指定客户项目的详细资料、信息齐全度（区分必要字段与可选字段，列出未填写项）。不传 client 时返回全部客户项目的齐全度清单。',
      parameters: this.obj({
        client: this.strProp('可选：客户名称或简称，如“示例企业”；不传则逐个列出所有客户项目'),
        includeSensitive: { type: 'boolean', description: '是否包含重要商业资料（预算与资源、对接人、客户想法），需要授权' },
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const clientInput = str(args.client);
        let targetIds: string[] = [];
        let notice: string | undefined;
        if (clientInput) {
          const res = await resolveClientByName(this.db, clientInput);
          if (res.status === 'clarify') {
            return {
              ok: true,
              data: { needClarify: true, matchedCandidates: res.candidates.map((c) => ({ id: c.id, name: c.name })) },
              note: '匹配到多个客户项目，必须先询问用户要查哪一个，不要自行选择。',
            };
          }
          if (res.status === 'not_found') {
            return {
              ok: true,
              data: { notFound: true, input: clientInput, availableClientProjects: res.available ?? [] },
              note: `未找到客户项目「${clientInput}」。可用客户项目：${(res.available ?? []).join('、') || '无'}。`,
            };
          }
          targetIds = [res.entity!.id];
        }
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT id, client_name, industry, business_product, target_audience, core_selling_points,
                 recent_promotion_goals, budget_resources, compliance_taboos, contact_person, remark,
                 current_situation, target_result, client_thoughts, kb_summary, _updated_at AS updated_at
          FROM clients ORDER BY client_name
        `));
        const list = targetIds.length ? rows.filter((r) => targetIds.includes(String(r.id))) : rows;

        const sensitiveOk = this.sensitiveAllowed(ctx, GRANT_SENSITIVE_CLIENT);
        const wantSensitive = args.includeSensitive === true || !clientInput;
        // 数据库列名为 snake_case，与 SENSITIVE_CLIENT_FIELDS（camelCase）一一对应，判定时必须使用列名
        const sensitiveColumns = SENSITIVE_CLIENT_FIELDS.map((f) =>
          f.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
        );
        const haveSensitiveData = list.some((r) => sensitiveColumns.some((f) => !isEmptyText(r[f])));
        // 高级/基础模式：显式要求或有敏感数据被读取前需授权；仅当有敏感数据实际存在时才要求
        if (wantSensitive && haveSensitiveData && !sensitiveOk) {
          const deniedSensitive = this.denySensitive(ctx, GRANT_SENSITIVE_CLIENT, '客户项目的预算与资源、对接人、客户想法');
          if (deniedSensitive) return deniedSensitive;
        }

        const requiredFields: Array<[string, string]> = [
          ['industry', '行业'], ['business_product', '主营业务/产品'], ['target_audience', '目标人群'],
          ['core_selling_points', '核心卖点'], ['recent_promotion_goals', '近期推广目标'], ['contact_person', '对接人'],
        ];
        const optionalFields: Array<[string, string]> = [
          ['budget_resources', '预算与资源'], ['compliance_taboos', '合规禁忌'], ['current_situation', '当前现状'],
          ['target_result', '目标结果'], ['client_thoughts', '客户想法'], ['remark', '备注'],
        ];
        const items = list.map((r) => {
          const reqMissing = requiredFields.filter(([k]) => isEmptyText(r[k])).map(([, label]) => label);
          const optMissing = optionalFields.filter(([k]) => isEmptyText(r[k])).map(([, label]) => label);
          const reqFilled = requiredFields.length - reqMissing.length;
          const optFilled = optionalFields.length - optMissing.length;
          const field = (k: string) => {
            if (!sensitiveOk && sensitiveColumns.includes(k)) {
              return r[k] && !isEmptyText(r[k]) ? '（需授权后查看）' : '';
            }
            return str(r[k]);
          };
          return {
            id: String(r.id),
            name: str(r.client_name),
            fields: {
              行业: field('industry'), 主营业务与产品: field('business_product'), 目标人群: field('target_audience'),
              核心卖点: field('core_selling_points'), 近期推广目标: field('recent_promotion_goals'),
              对接人: field('contact_person'), 预算与资源: field('budget_resources'), 合规禁忌: field('compliance_taboos'),
              当前现状: field('current_situation'), 目标结果: field('target_result'), 客户想法: field('client_thoughts'),
              备注: field('remark'),
            },
            completeness: {
              必要字段填写: `${reqFilled}/${requiredFields.length}`,
              必要字段缺失: reqMissing,
              可选字段填写: `${optFilled}/${optionalFields.length}`,
              可选字段缺失: optMissing,
              齐全度: `${reqFilled + optFilled}/${requiredFields.length + optionalFields.length}`,
            },
            updatedAt: fmtTime(r.updated_at),
          };
        });
        const jumpLinks: AiJumpLink[] = items.map((i) => ({ label: `客户项目：${i.name}`, path: `/clients/${i.id}` }));
        return {
          ok: true,
          data: { total: items.length, items, sensitiveIncluded: sensitiveOk && haveSensitiveData, note: notice },
          sources: [{ kind: 'business', label: '客户项目资料', count: items.length }],
          jumpLinks,
          usedSensitive: sensitiveOk && haveSensitiveData,
        };
      },
    };
  }

  /* -------------------- 2. 账号档案 -------------------- */

  private toolListAccounts(): DomainTool {
    return {
      name: 'list_accounts',
      label: '查询账号档案列表',
      description: '查询账号档案列表（账号名称、所属客户项目、平台、粉丝数）。可按客户项目或账号名称片段筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const conds: SQL[] = [];
        if (scope.accountId) conds.push(sql`a.id = ${scope.accountId}`);
        else if (scope.clientId) conds.push(sql`a.client_id = ${scope.clientId}`);
        const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT a.id, a.account_name, a.client_id, c.client_name, a.platform, a.current_followers,
                 a.account_positioning, a.operation_strategy, a.publish_rule, a._updated_at AS updated_at
          FROM accounts a LEFT JOIN clients c ON c.id = a.client_id
          ${where}
          ORDER BY a.account_name
        `));
        const items = rows.map((r) => {
          const platforms = decodePlatforms(r.platform);
          return {
            id: String(r.id),
            name: str(r.account_name),
            clientId: r.client_id ?? null,
            clientName: r.client_name ?? null,
            platforms: platforms.map((p) => ({ code: p, label: platformLabel(p) })),
            followers: Number(r.current_followers ?? 0),
            hasPositioning: !isEmptyText(r.account_positioning),
            updatedAt: fmtTime(r.updated_at),
          };
        });
        return {
          ok: true,
          data: { total: items.length, items, note: scope.note },
          sources: [{ kind: 'business', label: '账号档案', count: items.length }],
          jumpLinks: items.map((i) => ({ label: `账号档案：${i.name}`, path: `/accounts/${i.id}` })),
        };
      },
    };
  }

  private accountProfileFields(row: Record<string, unknown>): {
    requiredMissing: string[]; optionalMissing: string[]; requiredTotal: number; optionalTotal: number; fields: Record<string, unknown>;
  } {
    const strategy = (row.operation_strategy && typeof row.operation_strategy === 'object' ? row.operation_strategy : {}) as Record<string, unknown>;
    const publishRule = (row.publish_rule && typeof row.publish_rule === 'object' ? row.publish_rule : {}) as Record<string, unknown>;
    const publishRuleConfigured = Boolean(publishRule.mode) || Object.keys(publishRule).length > 0;
    const required: Array<[string, string, boolean]> = [
      ['account_positioning', '账号定位', !isEmptyText(row.account_positioning)],
      ['target_audience', '目标用户', !isEmptyText(row.target_audience)],
      ['content_type_focus', '内容方向', !isEmptyText(row.content_type_focus)],
      ['pillarMix', '内容创作策略（主力栏目）', !isEmptyText(strategy.pillarMix)],
      ['formatMix', '内容创作策略（内容形式）', !isEmptyText(strategy.formatMix)],
      ['conversion_guide', '商业转化目标及引导方式', !isEmptyText(row.conversion_guide)],
      ['publishRule', '发布排期规则', publishRuleConfigured],
    ];
    const optional: Array<[string, string, boolean]> = [
      ['differentiation', '差异化特点与信任背书', !isEmptyText(row.differentiation)],
      ['appearance_boundary', '出镜与配合边界', !isEmptyText(row.appearance_boundary)],
      ['competition_trend', '竞争与趋势', !isEmptyText(row.competition_trend)],
      ['platform_strategy', '平台适配与平台运营策略', !isEmptyText(row.platform_strategy)],
      ['persona_style', '人设与表达风格', !isEmptyText(row.persona_style)],
      ['recent_promotion_goals', '近期推广目标', !isEmptyText(row.recent_promotion_goals)],
      ['target_result', '目标结果', !isEmptyText(row.target_result)],
      ['historical_hits', '历史爆款/代表内容', !isEmptyText(row.historical_hits)],
      ['competitor_accounts', '对标与竞品账号', !isEmptyText(row.competitor_accounts)],
      ['ai_topic_suggestions', 'AI 选题方向', !isEmptyText(row.ai_topic_suggestions)],
      ['validationFocus', '近期创作调整要求', !isEmptyText(strategy.validationFocus)],
      ['phaseFocus', '阶段性重点', !isEmptyText(strategy.phaseFocus)],
      ['compliance_taboos', '账号级合规禁忌', !isEmptyText(row.compliance_taboos)],
      ['remark', '备注', !isEmptyText(row.remark)],
    ];
    return {
      requiredMissing: required.filter(([, , ok]) => !ok).map(([, l]) => l),
      optionalMissing: optional.filter(([, , ok]) => !ok).map(([, l]) => l),
      requiredTotal: required.length,
      optionalTotal: optional.length,
      fields: {
        账号定位: str(row.account_positioning) || null,
        目标用户: str(row.target_audience) || null,
        内容方向: str(row.content_type_focus) || null,
        主力栏目: str(strategy.pillarMix) || null,
        内容形式: str(strategy.formatMix) || null,
        近期创作调整要求: str(strategy.validationFocus) || null,
        阶段性重点: str(strategy.phaseFocus) || null,
        目标周期: str(strategy.goalPeriod) || null,
        发布节奏说明: str(strategy.publishRhythmNote) || null,
        差异化特点与信任背书: str(row.differentiation) || null,
        商业转化目标及引导方式: str(row.conversion_guide) || null,
        出镜与配合边界: str(row.appearance_boundary) || null,
        竞争与趋势: str(row.competition_trend) || null,
        平台适配与平台运营策略: str(row.platform_strategy) || null,
        人设与表达风格: str(row.persona_style) || null,
        近期推广目标: str(row.recent_promotion_goals) || null,
        目标结果: str(row.target_result) || null,
        历史爆款: str(row.historical_hits) || null,
        对标与竞品账号: str(row.competitor_accounts) || null,
        内容方向建议: str(row.ai_topic_suggestions) || null,
        账号级合规禁忌: str(row.compliance_taboos) || null,
        备注: str(row.remark) || null,
        发布排期规则已配置: publishRuleConfigured,
      },
    };
  }

  private toolGetAccountProfile(): DomainTool {
    return {
      name: 'get_account_profile',
      label: '查询账号档案与未填项',
      description: '查询账号档案详情与未填项检查（区分必要与可选字段，列出未填项）。可按客户项目或账号名称筛选；不传则列出全部账号的档案齐全情况。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const conds: SQL[] = [];
        if (scope.accountId) conds.push(sql`a.id = ${scope.accountId}`);
        else if (scope.clientId) conds.push(sql`a.client_id = ${scope.clientId}`);
        const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT a.*, c.client_name
          FROM accounts a LEFT JOIN clients c ON c.id = a.client_id
          ${where}
          ORDER BY a.account_name
        `));
        const items = rows.map((r) => {
          const check = this.accountProfileFields(r);
          return {
            id: String(r.id),
            name: str(r.account_name),
            clientName: r.client_name ?? null,
            platforms: decodePlatforms(r.platform).map((p) => platformLabel(p)),
            fields: check.fields,
            completeness: {
              必要字段填写: `${check.requiredTotal - check.requiredMissing.length}/${check.requiredTotal}`,
              必要字段未填: check.requiredMissing,
              可选字段填写: `${check.optionalTotal - check.optionalMissing.length}/${check.optionalTotal}`,
              可选字段未填: check.optionalMissing,
            },
            updatedAt: fmtTime(r._updated_at ?? r.updated_at),
          };
        });
        return {
          ok: true,
          data: { total: items.length, items, nothingFound: items.length === 0 ? true : undefined, note: scope.note },
          sources: [{ kind: 'business', label: '账号档案', count: items.length }],
          jumpLinks: items.map((i) => ({ label: `账号档案：${i.name}`, path: `/accounts/${i.id}` })),
        };
      },
    };
  }

  private toolGetAccountStrategy(): DomainTool {
    return {
      name: 'get_account_strategy',
      label: '查询账号运营策略',
      description: '查询账号的运营策略：内容创作策略（A块：主力栏目、内容形式、近期调整要求、阶段性重点）、发布排期规则（B块：频率模式、时间、平台、生效日期、暂停/提醒）以及发布节奏说明。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const conds: SQL[] = [];
        if (scope.accountId) conds.push(sql`a.id = ${scope.accountId}`);
        else if (scope.clientId) conds.push(sql`a.client_id = ${scope.clientId}`);
        const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT a.id, a.account_name, c.client_name, a.operation_strategy, a.publish_rule, a.update_frequency
          FROM accounts a LEFT JOIN clients c ON c.id = a.client_id
          ${where} ORDER BY a.account_name
        `));
        const modeCn: Record<string, string> = {
          daily_count: '每天固定条数', interval_days: '每N天固定条数', weekly_days: '每周指定日期', weekly_count: '每周固定条数',
        };
        const weekdayCn = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
        const items = rows.map((r) => {
          const s = (r.operation_strategy && typeof r.operation_strategy === 'object' ? r.operation_strategy : {}) as Record<string, unknown>;
          const p = (r.publish_rule && typeof r.publish_rule === 'object' ? r.publish_rule : {}) as Record<string, unknown>;
          const ruleConfigured = Boolean(p.mode) || Object.keys(p).length > 0;
          return {
            id: String(r.id),
            name: str(r.account_name),
            clientName: r.client_name ?? null,
            内容创作策略: {
              主力栏目: str(s.pillarMix) || null,
              内容形式: str(s.formatMix) || null,
              近期创作调整要求: str(s.validationFocus) || null,
              阶段性重点: str(s.phaseFocus) || null,
              目标周期: str(s.goalPeriod) || null,
            },
            发布排期规则: ruleConfigured
              ? {
                  模式: p.mode ? modeCn[String(p.mode)] ?? String(p.mode) : null,
                  每天条数: p.dailyCount ?? null,
                  间隔天数: p.intervalDays ?? null,
                  间隔条数: p.intervalCount ?? null,
                  每周指定日期: Array.isArray(p.weeklyDays) ? (p.weeklyDays as number[]).map((d) => weekdayCn[d] ?? d) : null,
                  每周条数: p.weeklyCount ?? null,
                  偏好的发布时间: Array.isArray(p.timeSlots) ? p.timeSlots : null,
                  生效日期: p.effectiveDate ?? null,
                  适用平台: Array.isArray(p.platforms) ? (p.platforms as string[]).map(platformLabel) : null,
                  自动排期提醒: typeof p.reminderEnabled === 'boolean' ? (p.reminderEnabled ? '开启' : '关闭') : null,
                  暂停排期: typeof p.paused === 'boolean' ? (p.paused ? '已暂停' : '未暂停') : null,
                }
              : null,
            发布节奏说明: str(s.publishRhythmNote) || null,
            历史发布频率字段: str(s.publishFrequency) || null,
            历史发布时间字段: str(s.publishTimeSlots) || null,
          };
        });
        return {
          ok: true,
          data: { total: items.length, items, note: scope.note },
          sources: [{ kind: 'business', label: '账号运营策略', count: items.length }],
          jumpLinks: items.map((i) => ({ label: `账号运营策略：${i.name}`, path: `/accounts/${i.id}?tab=strategy` })),
        };
      },
    };
  }

  /* -------------------- 3. 发布统计 / 任务 / 日历 -------------------- */

  /** 统计真实发布（不含演练）：发布任务队列主任务（按作品去重）+ 发布日历已发布且未被主任务覆盖的条目 */
  private async computePublishStats({ accountIds, range }: { accountIds: string[]; range: BeijingDateRange | null }) {
    const stats = await loadUnifiedPublishStats(this.db, { accountIds, range: range ? {
      start: beijingDayRange(range.from).start, endExclusive: beijingDayRange(range.to).end,
    } : null });
    const counts: Record<string,number> = {};
    for (const [key,n] of Object.entries(stats.platformCounts)) {
      const label = platformLabel(key);
      counts[label] = (counts[label] ?? 0) + n;
    }
    return {...stats, platformCounts: counts};
  }

  private toolQueryPublishStats(): DomainTool {
    return {
      name: 'query_publish_stats',
      label: '查询发布统计（作品数与平台次数）',
      description:
        '统计真实发布情况（默认排除演练任务）：作品数（同一作品多平台只算 1 个作品）、平台发布次数（按平台分别计数）、失败数、草稿/待审批/已排期数、演练任务数。可按客户项目/账号和日期范围（dateRange，如“本月”“2026-12-01到2026-12-15”“最近7天”）筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
        dateRange: this.strProp('可选：日期范围，如“本月”“上月”“本周”“最近7天”“今天”“2026-12-01至2026-12-15”；不传表示全部时间'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const range = await this.parseRange(args);
        const dateInput = str(args.dateRange);
        if (dateInput && !range) {
          return { ok: true, data: { unparsedDateRange: dateInput }, note: '无法解析日期范围，请向用户确认具体起止日期（YYYY-MM-DD）。' };
        }
        if (range && !range.valid) {
          return { ok: true, data: { invalidDateRange: dateInput, hint: '起始日期晚于结束日期' } };
        }
        const accountIds = await this.accountIdsOfScope(scope.clientId, scope.accountId);
        const nameMap = await this.accountNames(accountIds);
        const stats = await this.computePublishStats({ accountIds, range });
        // 按账号拆分作品数
        const perAccount: Record<string, { accountName: string; workCount: number; platformCounts: Record<string, number> }> = {};
        for (const id of accountIds) {
          const info = nameMap.get(id);
          perAccount[id] = { accountName: info?.name ?? id, workCount: 0, platformCounts: {} };
        }
        for (const w of stats.works) {
          const accId = w.accountId;
          if (!accId || !perAccount[accId]) continue;
          perAccount[accId].workCount += 1;
          for (const p of w.platforms) {
            const label = platformLabel(p);
            perAccount[accId].platformCounts[label] = (perAccount[accId].platformCounts[label] ?? 0) + 1;
          }
        }
        const data = {
          scope: {
            clientName: scope.clientName,
            accountName: scope.accountName,
            accountCount: accountIds.length,
          },
          dateRange: range ? { from: range.from, to: range.to, label: range.label, timezone: 'Asia/Shanghai（北京时间）' } : { label: '全部时间', timezone: 'Asia/Shanghai（北京时间）' },
          统计口径: {
            作品数: '同一作品发布到多个平台只计 1 个作品；仅统计真实发布（成功/已发布），排除演练任务',
            平台发布次数: '按 作品×平台 逐条累加；同一作品发 2 个平台 = 2 次',
            演练任务: '演练模式任务单独计数，不计入作品数与平台次数',
          },
          作品数: stats.works.length,
          平台发布次数合计: Object.values(stats.platformCounts).reduce((a, b) => a + b, 0),
          各平台发布次数: stats.platformCounts,
          发布任务状态分布: stats.taskQueueStats,
          发布日历条目状态分布: stats.publishItemStats,
          演练任务数: stats.drillCount, 已取消任务数: stats.cancelledTasks, 部分成功作品数: stats.partialSuccessWorks,
          历史含发布时间未知平台的作品数: stats.unknownTimeWorks.length,
          时间说明: '未知时间平台仅保留在全部历史，不纳入按日或按月统计。',
          works: stats.works.slice(0, 50).map((w) => ({
            title: w.title,
            platforms: w.platforms.map(platformLabel),
            finishedAt: fmtTime(w.publishedAt),
            source: w.source,
          })),
          按账号: Object.values(perAccount).map((a) => ({
            accountName: a.accountName,
            workCount: a.workCount,
            platformCounts: a.platformCounts,
          })),
        };
        const jumpLinks: AiJumpLink[] = [{ label: '发布管理', path: '/publish' }];
        if (scope.accountId) jumpLinks.push({ label: '发布日历/账号', path: `/accounts/${scope.accountId}?tab=strategy` });
        return {
          ok: true,
          data: { ...data, note: scope.note },
          sources: [
            { kind: 'business', label: '发布任务队列', count: stats.works.length - stats.unlinkedItems },
            { kind: 'business', label: '发布日历记录', count: stats.unlinkedItems },
          ],
          jumpLinks,
        };
      },
    };
  }

  private toolListPublishTasks(): DomainTool {
    return {
      name: 'list_publish_tasks',
      label: '查询发布任务与平台分发明细',
      description:
        '查询发布任务队列明细（真实发布、演练任务、失败原因、平台分发子任务），可按客户/账号、日期范围、状态（success/failed/pending/running/scheduled/pending_qr/published）、是否仅真实（excludeDrill）筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
        dateRange: this.strProp('可选：日期范围'),
        status: this.enumProp(['all', 'success', 'published', 'failed', 'pending', 'running', 'pending_qr', 'scheduled'], '可选：任务状态，默认 all'),
        includeDrill: { type: 'boolean', description: '是否包含演练任务，默认 false（只看真实任务）' },
        limit: { type: 'number', description: '返回条数上限，默认 20，最大 100' },
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const range = await this.parseRange(args);
        const status = str(args.status) || 'all';
        const includeDrill = args.includeDrill === true;
        const limit = Math.max(1, Math.min(100, Number(args.limit) || 20));
        const accountIds = await this.accountIdsOfScope(scope.clientId, scope.accountId);
        if (accountIds.length === 0) {
          return { ok: true, data: { total: 0, items: [] }, note: '该范围内没有账号档案。', sources: [{ kind: 'business', label: '发布任务队列', count: 0 }] };
        }
        const conds: SQL[] = [sql`q.account_id IN (${sql.join(accountIds.map((id) => sql`${id}::uuid`), sql`, `)})`];
        if (!includeDrill) conds.push(sql`q.drill = false`);
        if (status === 'failed') conds.push(sql`q.status='failed' AND COALESCE(q.failure_reason,'') NOT LIKE '%用户已取消%'`);
        else if (status !== 'all') conds.push(sql`q.status = ${status}`);
        if (range) {
          const start = beijingDayRange(range.from).start.toISOString();
          const end = beijingDayRange(range.to).end.toISOString();
          conds.push(sql`COALESCE(q.finished_at, q.scheduled_time, q._created_at) >= ${start}::timestamptz`);
          conds.push(sql`COALESCE(q.finished_at, q.scheduled_time, q._created_at) < ${end}::timestamptz`);
        }
        const totalRows = toRows<{ total: number; drill_total: number }>(await this.db.execute(sql`
          SELECT count(*)::int AS total,
                 count(*) FILTER (WHERE q.drill = true)::int AS drill_total
          FROM publish_task_queue q WHERE ${sql.join(conds, sql` AND `)}
        `));
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT q.id, q.account_id, a.account_name, q.title, q.platform, q.platforms, q.status, q.drill,
                 q.parent_id, q.scheduled_time, q.finished_at, q.failure_reason, q._created_at, q.topic_id, q.script_id
          FROM publish_task_queue q LEFT JOIN accounts a ON a.id = q.account_id
          WHERE ${sql.join(conds, sql` AND `)}
          ORDER BY q.parent_id NULLS FIRST, COALESCE(q.finished_at, q.scheduled_time, q._created_at) DESC
          LIMIT ${limit}
        `));
        const items = rows.map((r) => ({
          id: String(r.id),
          accountName: str(r.account_name) || null,
          title: str(r.title),
          isSubTask: Boolean(r.parent_id),
          platforms: (decodePlatforms(r.platforms).length > 0 ? decodePlatforms(r.platforms) : [String(r.platform ?? '')]).filter(Boolean).map(platformLabel),
          status: isCancelledRow({ status: r.status, failure_reason: r.failure_reason }) ? '已取消' : QUEUE_STATUS_CN[String(r.status ?? '')] ?? String(r.status ?? ''),
          statusCode: String(r.status ?? ''),
          drill: Boolean(r.drill),
          scheduledAt: fmtTime(r.scheduled_time),
          finishedAt: fmtTime(r.finished_at),
          createdAt: fmtTime(r._created_at),
          failureReason: str(r.failure_reason) || null,
        }));
        return {
          ok: true,
          data: {
            total: Number(totalRows[0]?.total ?? 0),
            drillTotal: includeDrill ? Number(totalRows[0]?.drill_total ?? 0) : 0,
            drillNote: includeDrill ? 'total 包含演练任务；drillTotal 为其中的演练任务数' : undefined,
            items,
            dateRange: range ? `${range.from} 至 ${range.to}` : '全部时间',
            statusFilter: status,
            excludeDrill: !includeDrill,
          },
          sources: [{ kind: 'business', label: '发布任务队列', count: Number(totalRows[0]?.total ?? 0) }],
          jumpLinks: [{ label: '发布管理', path: '/publish' }, { label: '本地执行队列', path: '/publish/task-queue' }],
        };
      },
    };
  }

  private toolGetPublishCalendar(): DomainTool {
    return {
      name: 'get_publish_calendar',
      label: '查询发布日历与排期',
      description:
        '查询指定日期范围内的发布日历/排期：计划发布的工作组（publish_work_groups）、发布日历条目（publish_items）、已排期任务及实际发布情况。可按客户/账号筛选，默认最近 7 天（北京时间）。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
        dateRange: this.strProp('可选：日期范围；不传默认最近 7 天'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const today = beijingNow().date;
        const range = (await this.parseRange(args)) ?? { from: addBeijingDays(today, -6), to: today, label: '最近7天', valid: true };
        if (!range.valid) return { ok: true, data: { invalidDateRange: str(args.dateRange) } };
        const accountIds = await this.accountIdsOfScope(scope.clientId, scope.accountId);
        if (accountIds.length === 0) return { ok: true, data: { total: 0, items: [], dateRange: range } };
        const idList = sql.join(accountIds.map((id) => sql`${id}::uuid`), sql`, `);
        const startTs = beijingDayRange(range.from).start.toISOString();
        const endTs = beijingDayRange(range.to).end.toISOString();

        const workGroups = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT w.id, a.account_name, w.title, w.slot_date, w.slot_index, w.platforms, w.is_extra
          FROM publish_work_groups w LEFT JOIN accounts a ON a.id = w.account_id
          WHERE w.account_id IN (${idList})
            AND w.slot_date >= ${range.from}::date AND w.slot_date <= ${range.to}::date
          ORDER BY w.slot_date, w.slot_index
        `));
        const items = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT p.id, a.account_name, p.platforms, p.status, p.scheduled_time, p.published_time,
                 COALESCE(NULLIF(s.title, ''), NULLIF(t.title, ''), '（未关联脚本/选题）') AS display_title
          FROM publish_items p
          LEFT JOIN accounts a ON a.id = p.account_id
          LEFT JOIN scripts s ON s.id = p.script_id
          LEFT JOIN topics t ON t.id = p.topic_id
          WHERE p.account_id IN (${idList})
            AND (
              (p.scheduled_time >= ${startTs}::timestamptz AND p.scheduled_time < ${endTs}::timestamptz)
              OR (p.published_time >= ${startTs}::timestamptz AND p.published_time < ${endTs}::timestamptz)
            )
          ORDER BY COALESCE(p.scheduled_time, p.published_time)
        `));
        const tasks = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT q.id, a.account_name, q.title, q.platform, q.platforms, q.status, q.drill, q.failure_reason, q.scheduled_time, q.finished_at
          FROM publish_task_queue q LEFT JOIN accounts a ON a.id = q.account_id
          WHERE q.account_id IN (${idList}) AND q.parent_id IS NULL
            AND (
              (q.scheduled_time >= ${startTs}::timestamptz AND q.scheduled_time < ${endTs}::timestamptz)
              OR (COALESCE(q.finished_at, q._created_at) >= ${startTs}::timestamptz AND COALESCE(q.finished_at, q._created_at) < ${endTs}::timestamptz)
            )
          ORDER BY COALESCE(q.scheduled_time, q.finished_at, q._created_at)
        `));
        return {
          ok: true,
          data: {
            dateRange: { from: range.from, to: range.to, label: range.label, timezone: 'Asia/Shanghai' },
            accountCount: accountIds.length,
            计划发布工作组: workGroups.map((w) => ({
              title: str(w.title) || null, accountName: w.account_name ?? null, date: w.slot_date ? String(w.slot_date).slice(0, 10) : null,
              platforms: Array.isArray(w.platforms) ? (w.platforms as string[]).map(platformLabel) : [], extra: Boolean(w.is_extra),
            })),
            发布日历条目: items.map((p) => ({
              title: str(p.display_title), accountName: p.account_name ?? null,
              platforms: decodePlatforms(p.platforms).map(platformLabel),
              status: PUBLISH_ITEM_STATUS_CN[String(p.status ?? '')] ?? String(p.status ?? ''),
              scheduledAt: fmtTime(p.scheduled_time), publishedAt: fmtTime(p.published_time),
            })),
            发布任务: tasks.map((q) => ({
              title: str(q.title), accountName: q.account_name ?? null,
              platforms: (decodePlatforms(q.platforms).length ? decodePlatforms(q.platforms) : [String(q.platform ?? '')]).filter(Boolean).map(platformLabel),
              status: isCancelledRow({ status: q.status, failure_reason: q.failure_reason }) ? '已取消' : QUEUE_STATUS_CN[String(q.status ?? '')] ?? String(q.status ?? ''), drill: Boolean(q.drill),
              scheduledAt: fmtTime(q.scheduled_time), finishedAt: fmtTime(q.finished_at),
            })),
          },
          sources: [
            { kind: 'business', label: '发布日历条目', count: items.length },
            { kind: 'business', label: '发布任务队列', count: tasks.length },
          ],
          jumpLinks: [{ label: '发布管理（含日历）', path: '/publish' }],
        };
      },
    };
  }

  /* -------------------- 4. 选题 -------------------- */

  private topicSelect = sql`
    t.id, t.title, t.content_format, t.core_hook, t.status, t.ai_generated, t._created_at, t._updated_at,
    a.account_name, c.client_name, a.id AS account_id, c.id AS client_id,
    (SELECT count(*)::int FROM scripts s WHERE s.topic_id = t.id) AS script_count
  `;

  private toolQueryTopics(): DomainTool {
    return {
      name: 'query_topics',
      label: '查询选题记录与状态',
      description: '查询选题记录（标题、状态、内容形式、所属账号、是否已写脚本）。可按客户项目/账号、状态（pending 待处理 / approved 已采用 / scripted 已写脚本 / published / archived）、关键词、日期范围筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
        status: this.enumProp(['all', 'pending', 'approved', 'scripted', 'published', 'archived'], '可选：选题状态，默认 all'),
        keyword: this.strProp('可选：标题关键词，如“跨境物流”'),
        dateRange: this.strProp('可选：创建日期范围'),
        limit: { type: 'number', description: '返回条数上限，默认 30，最大 100' },
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const range = await this.parseRange(args);
        const status = str(args.status) || 'all';
        const keyword = str(args.keyword);
        const limit = Math.max(1, Math.min(100, Number(args.limit) || 30));
        const conds: SQL[] = [];
        if (scope.accountId) conds.push(sql`t.account_id = ${scope.accountId}`);
        else if (scope.clientId) conds.push(sql`a.client_id = ${scope.clientId}`);
        if (status !== 'all') conds.push(sql`t.status = ${status}`);
        if (keyword) conds.push(sql`(t.title ILIKE ${'%' + keyword + '%'} OR t.core_hook ILIKE ${'%' + keyword + '%'})`);
        if (range) {
          conds.push(sql`t._created_at >= ${beijingDayRange(range.from).start.toISOString()}::timestamptz`);
          conds.push(sql`t._created_at < ${beijingDayRange(range.to).end.toISOString()}::timestamptz`);
        }
        const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
        const totalRows = toRows<{ total: number }>(await this.db.execute(sql`
          SELECT count(*)::int AS total FROM topics t LEFT JOIN accounts a ON a.id = t.account_id ${where}
        `));
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT ${this.topicSelect}
          FROM topics t LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN clients c ON c.id = a.client_id
          ${where}
          ORDER BY t._created_at DESC
          LIMIT ${limit}
        `));
        const statusCounts = toRows<{ status: string; cnt: number }>(await this.db.execute(sql`
          SELECT t.status, count(*)::int AS cnt FROM topics t LEFT JOIN accounts a ON a.id = t.account_id ${where} GROUP BY t.status
        `));
        const items = rows.map((r) => ({
          id: String(r.id),
          title: str(r.title),
          status: TOPIC_STATUS_CN[String(r.status ?? '')] ?? String(r.status ?? ''),
          statusCode: String(r.status ?? ''),
          contentFormat: CONTENT_FORMAT_LABELS[String(r.content_format ?? '') as keyof typeof CONTENT_FORMAT_LABELS] ?? String(r.content_format ?? ''),
          accountName: str(r.account_name) || null,
          clientName: r.client_name ?? null,
          coreHook: truncate(str(r.core_hook), 160) || null,
          hasScript: Number(r.script_count ?? 0) > 0,
          scriptCount: Number(r.script_count ?? 0),
          createdAt: fmtTime(r._created_at),
        }));
        return {
          ok: true,
          data: {
            total: Number(totalRows[0]?.total ?? 0),
            displayed: items.length,
            statusDistribution: statusCounts.map((s) => ({ status: TOPIC_STATUS_CN[String(s.status ?? '')] ?? s.status, count: Number(s.cnt) })),
            items,
            filters: { status, keyword: keyword || undefined, dateRange: range ? `${range.from} 至 ${range.to}` : undefined },
            note: scope.note,
          },
          sources: [{ kind: 'business', label: '选题记录', count: Number(totalRows[0]?.total ?? 0) }],
          jumpLinks: [{ label: '选题库', path: '/topics/library' }],
        };
      },
    };
  }

  private toolFindTopicsWithoutScripts(): DomainTool {
    return {
      name: 'find_topics_without_scripts',
      label: '查询已采用但未写脚本的选题',
      description: '列出已采用（已确认）但尚未生成任何脚本的选题：topics.status = approved 且没有任何关联脚本。可按客户项目/账号筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const conds: SQL[] = [sql`t.status = 'approved'`, sql`NOT EXISTS (SELECT 1 FROM scripts s WHERE s.topic_id = t.id)`];
        if (scope.accountId) conds.push(sql`t.account_id = ${scope.accountId}`);
        else if (scope.clientId) conds.push(sql`a.client_id = ${scope.clientId}`);
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT t.id, t.title, t.status, t.content_format, t.core_hook, t._created_at, t._updated_at,
                 a.id AS account_id, a.account_name, c.client_name
          FROM topics t LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN clients c ON c.id = a.client_id
          WHERE ${sql.join(conds, sql` AND `)}
          ORDER BY t._updated_at DESC
        `));
        const items = rows.map((r) => ({
          id: String(r.id),
          title: str(r.title),
          status: TOPIC_STATUS_CN[String(r.status ?? '')] ?? String(r.status ?? ''),
          accountName: str(r.account_name) || null,
          clientName: r.client_name ?? null,
          createdAt: fmtTime(r._created_at),
          updatedAt: fmtTime(r._updated_at),
        }));
        return {
          ok: true,
          data: {
            total: items.length,
            items,
            definition: '“已采用未写脚本”= 选题状态为已采用（approved），且选题下没有任何脚本记录',
            note: items.length === 0 ? '当前没有已采用但未写脚本的选题。' : scope.note,
          },
          sources: [{ kind: 'business', label: '选题记录', count: items.length }],
          jumpLinks: [{ label: '选题库', path: '/topics/library' }, ...items.slice(0, 5).map((i) => ({ label: `选题：${truncate(i.title, 18)}`, path: `/topics/${i.id}` }))],
        };
      },
    };
  }

  /* -------------------- 5. 脚本 -------------------- */

  private scriptStatusFilter(status: string): SQL | null {
    if (status === 'pending') return sql`s.status = 'pending'`;
    if (status === 'draft') return sql`s.status IN ('pending', 'in_progress')`;
    if (status === 'approved') return sql`s.status = 'approved'`;
    if (status === 'published') return sql`s.status = 'published'`;
    if (status === 'failed') return sql`s.status = 'failed'`;
    return null;
  }

  private toolQueryScripts(): DomainTool {
    return {
      name: 'query_scripts',
      label: '查询脚本记录与状态',
      description:
        '查询脚本记录（标题、状态、所属账号、字数、是否已发布）。状态：pending 已创作待审核 / in_progress 创作中 / failed 创作失败 / approved 已创作完成（定稿）/ published 已发布。支持关键词（标题、正文）与日期范围筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
        status: this.enumProp(['all', 'pending', 'in_progress', 'failed', 'approved', 'published', 'draft'], '可选：脚本状态，draft=待审核+创作中，默认 all'),
        keyword: this.strProp('可选：关键词，如“跨境物流”，匹配标题或正文'),
        dateRange: this.strProp('可选：创建日期范围'),
        limit: { type: 'number', description: '返回条数上限，默认 30，最大 100' },
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const range = await this.parseRange(args);
        const status = str(args.status) || 'all';
        const keyword = str(args.keyword);
        const limit = Math.max(1, Math.min(100, Number(args.limit) || 30));
        const conds: SQL[] = [];
        if (scope.accountId) conds.push(sql`s.account_id = ${scope.accountId}`);
        else if (scope.clientId) conds.push(sql`a.client_id = ${scope.clientId}`);
        const statusCond = this.scriptStatusFilter(status);
        if (statusCond) conds.push(statusCond);
        if (keyword) conds.push(sql`(s.title ILIKE ${'%' + keyword + '%'} OR COALESCE(s.content, '') ILIKE ${'%' + keyword + '%'} OR COALESCE(s.summary, '') ILIKE ${'%' + keyword + '%'})`);
        if (range) {
          conds.push(sql`s._created_at >= ${beijingDayRange(range.from).start.toISOString()}::timestamptz`);
          conds.push(sql`s._created_at < ${beijingDayRange(range.to).end.toISOString()}::timestamptz`);
        }
        const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
        const totalRows = toRows<{ total: number }>(await this.db.execute(sql`
          SELECT count(*)::int AS total FROM scripts s LEFT JOIN accounts a ON a.id = s.account_id ${where}
        `));
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT s.id, s.title, s.status, s.script_type, s.topic_id, s.duration_seconds, s.hook, s.summary,
                 s._created_at, s._updated_at, a.id AS account_id, a.account_name, c.client_name,
                 length(COALESCE(s.content, '')) AS content_length,
                 ${scriptHasRealPublishSql(sql`s.id`)} AS published_items
          FROM scripts s LEFT JOIN accounts a ON a.id = s.account_id LEFT JOIN clients c ON c.id = a.client_id
          ${where}
          ORDER BY s._created_at DESC
          LIMIT ${limit}
        `));
        const statusCounts = toRows<{ status: string; cnt: number }>(await this.db.execute(sql`
          SELECT s.status, count(*)::int AS cnt FROM scripts s LEFT JOIN accounts a ON a.id = s.account_id ${where} GROUP BY s.status
        `));
        const items = rows.map((r) => ({
          id: String(r.id),
          title: str(r.title),
          status: SCRIPT_STATUS_CN[String(r.status ?? '')] ?? String(r.status ?? ''),
          statusCode: String(r.status ?? ''),
          accountName: str(r.account_name) || null,
          clientName: r.client_name ?? null,
          topicId: r.topic_id ?? null,
          scriptType: CONTENT_FORMAT_LABELS[String(r.script_type ?? '') as keyof typeof CONTENT_FORMAT_LABELS] ?? String(r.script_type ?? ''),
          durationSeconds: r.duration_seconds ?? null,
          contentLength: Number(r.content_length ?? 0),
          hasBeenPublished: r.published_items === true,
          summary: truncate(str(r.summary), 120) || null,
          createdAt: fmtTime(r._created_at),
          updatedAt: fmtTime(r._updated_at),
        }));
        return {
          ok: true,
          data: {
            total: Number(totalRows[0]?.total ?? 0),
            displayed: items.length,
            statusDistribution: statusCounts.map((s) => ({ status: SCRIPT_STATUS_CN[String(s.status ?? '')] ?? s.status, count: Number(s.cnt) })),
            items,
            filters: { status, keyword: keyword || undefined, dateRange: range ? `${range.from} 至 ${range.to}` : undefined },
            note: scope.note,
          },
          sources: [{ kind: 'business', label: '脚本记录', count: Number(totalRows[0]?.total ?? 0) }],
          jumpLinks: [{ label: '脚本记录', path: '/scripts/records' }, ...items.slice(0, 5).map((i) => ({ label: `脚本：${truncate(i.title, 18)}`, path: `/scripts/records/${i.id}` }))],
        };
      },
    };
  }

  private toolGetScriptDetail(): DomainTool {
    return {
      name: 'get_script_detail',
      label: '读取脚本正文',
      description: '读取指定脚本的正文全文（content）、开场钩子、结构化摘要、质检报告概要、关联选题与账号。用于按关键词/ID 查找脚本并展示内容。',
      parameters: this.obj({
        scriptId: this.strProp('脚本 ID（与 keyword 二选一）'),
        keyword: this.strProp('可选：按标题/正文关键词查找脚本'),
        client: this.strProp('可选：客户项目名称或简称，配合 keyword 缩小范围'),
        account: this.strProp('可选：账号名称或昵称片段，配合 keyword 缩小范围'),
        full: { type: 'boolean', description: '是否返回正文全文，默认 false 仅返回摘要与前 300 字' },
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scriptId = str(args.scriptId);
        const keyword = str(args.keyword);
        if (!scriptId && !keyword) {
          return { ok: true, data: { error: '需要提供 scriptId 或 keyword' } };
        }
        let rows: Array<Record<string, unknown>> = [];
        if (scriptId) {
          rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
            SELECT s.*, a.account_name, a.id AS account_id, c.client_name, t.title AS topic_title
            FROM scripts s LEFT JOIN accounts a ON a.id = s.account_id LEFT JOIN clients c ON c.id = a.client_id
            LEFT JOIN topics t ON t.id = s.topic_id
            WHERE s.id::text = ${scriptId} LIMIT 1
          `));
        } else {
          const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
          if ('outcome' in scope) return scope.outcome;
          const conds: SQL[] = [sql`(s.title ILIKE ${'%' + keyword + '%'} OR COALESCE(s.content, '') ILIKE ${'%' + keyword + '%'} OR COALESCE(s.summary, '') ILIKE ${'%' + keyword + '%'})`];
          if (scope.accountId) conds.push(sql`s.account_id = ${scope.accountId}`);
          else if (scope.clientId) conds.push(sql`a.client_id = ${scope.clientId}`);
          rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
            SELECT s.*, a.account_name, a.id AS account_id, c.client_name, t.title AS topic_title
            FROM scripts s LEFT JOIN accounts a ON a.id = s.account_id LEFT JOIN clients c ON c.id = a.client_id
            LEFT JOIN topics t ON t.id = s.topic_id
            WHERE ${sql.join(conds, sql` AND `)}
            ORDER BY s._created_at DESC LIMIT 10
          `));
        }
        if (rows.length === 0) {
          return {
            ok: true,
            data: { total: 0, items: [], searchedKeyword: keyword || undefined },
            note: keyword ? `没有找到标题或正文包含「${keyword}」的脚本，请如实告知用户无匹配记录，不要编造脚本内容。` : '未找到该脚本，请如实告知。',
            sources: [{ kind: 'business', label: '脚本记录', count: 0 }],
          };
        }
        const full = args.full === true;
        const items = rows.map((r) => {
          const content = String(r.content ?? '');
          return {
            id: String(r.id),
            title: str(r.title),
            status: SCRIPT_STATUS_CN[String(r.status ?? '')] ?? String(r.status ?? ''),
            accountName: str(r.account_name) || null,
            clientName: r.client_name ?? null,
            topicTitle: r.topic_title ?? null,
            scriptType: CONTENT_FORMAT_LABELS[String(r.script_type ?? '') as keyof typeof CONTENT_FORMAT_LABELS] ?? String(r.script_type ?? ''),
            hook: str(r.hook) || null,
            summary: str(r.summary) || null,
            contentLength: content.length,
            content: full ? content : truncate(content, 300),
            contentTruncated: !full && content.length > 300,
            createdAt: fmtTime(r._created_at),
            updatedAt: fmtTime(r._updated_at),
          };
        });
        return {
          ok: true,
          data: { total: items.length, items, matchType: scriptId ? 'id' : 'keyword' },
          sources: [{ kind: 'business', label: '脚本记录', count: items.length }],
          jumpLinks: items.slice(0, 5).map((i) => ({ label: `脚本：${truncate(i.title, 18)}`, path: `/scripts/records/${i.id}` })),
        };
      },
    };
  }

  private toolFindScriptsUnpublished(): DomainTool {
    return {
      name: 'find_scripts_unpublished',
      label: '查询已定稿但未发布的脚本',
      description: '列出已定稿（脚本状态为已创作完成 approved）但尚未发布（没有成功发布的真实任务，也没有已发布的发布日历条目）的脚本。可按客户项目/账号筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const conds: SQL[] = [
          sql`s.status = 'approved'`,
          sql`NOT ${scriptHasRealPublishSql(sql`s.id`)} `,
        ];
        if (scope.accountId) conds.push(sql`s.account_id = ${scope.accountId}`);
        else if (scope.clientId) conds.push(sql`a.client_id = ${scope.clientId}`);
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT s.id, s.title, s.status, s.script_type, s.summary, s._created_at, s._updated_at,
                 a.id AS account_id, a.account_name, c.client_name, t.title AS topic_title
          FROM scripts s LEFT JOIN accounts a ON a.id = s.account_id LEFT JOIN clients c ON c.id = a.client_id
          LEFT JOIN topics t ON t.id = s.topic_id
          WHERE ${sql.join(conds, sql` AND `)}
          ORDER BY s._updated_at DESC
        `));
        const items = rows.map((r) => ({
          id: String(r.id),
          title: str(r.title),
          status: SCRIPT_STATUS_CN[String(r.status ?? '')] ?? String(r.status ?? ''),
          accountName: str(r.account_name) || null,
          clientName: r.client_name ?? null,
          topicTitle: r.topic_title ?? null,
          updatedAt: fmtTime(r._updated_at),
        }));
        return {
          ok: true,
          data: {
            total: items.length,
            items,
            definition: '“已定稿未发布”= 脚本状态为已创作完成（approved），且没有成功发布的真实发布任务、也没有已发布的发布日历条目（演练任务不计）',
            note: items.length === 0 ? '当前没有已定稿但未发布的脚本。' : scope.note,
          },
          sources: [{ kind: 'business', label: '脚本记录', count: items.length }],
          jumpLinks: [{ label: '脚本记录', path: '/scripts/records' }, ...items.slice(0, 5).map((i) => ({ label: `脚本：${truncate(i.title, 18)}`, path: `/scripts/records/${i.id}` }))],
        };
      },
    };
  }

  /* -------------------- 6. 账号未发布 / 内容储备 -------------------- */

  private toolAccountsWithoutRecentPublish(): DomainTool {
    return {
      name: 'accounts_without_recent_publish',
      label: '查询最近未发布的账号',
      description: '列出指定天数（默认最近 3 天，按北京时间自然日，含今天）内没有任何成功真实发布的账号（含从未发布的账号），并给出每个账号最后一次真实发布作品的时间。可按客户项目筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        days: { type: 'number', description: '可选：最近 N 天（含今天），默认 3' },
        dateRange: this.strProp('可选：也可用自然语言日期范围，如“最近三天”“本月”'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const today = beijingNow().date;
        let range: BeijingDateRange | null = await this.parseRange(args);
        if (!range) {
          const days = Math.max(1, Math.min(365, Math.round(Number(args.days) || 3)));
          range = { from: addBeijingDays(today, -(days - 1)), to: today, label: `最近${days}天（含今天）`, valid: true };
        }
        const accounts = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT a.id, a.account_name, a.client_id, c.client_name, a.platform
          FROM accounts a LEFT JOIN clients c ON c.id = a.client_id
          ${scope.clientId ? sql`WHERE a.client_id = ${scope.clientId}` : sql``}
          ORDER BY a.account_name
        `));
        const items: Array<Record<string, unknown>> = [];
        const idsForStats = accounts.map(a => String(a.id));
        const history = await this.computePublishStats({accountIds:idsForStats, range:null});
        const during = await this.computePublishStats({accountIds:idsForStats, range});
        const seen = new Set(during.works.map(w=>w.accountId));
        for (const acc of accounts) {
          const accId = String(acc.id);
          const last = history.works.find(w=>w.accountId===accId);
          const lastTime = last?.publishedAt;
          if (!seen.has(accId)) {
            items.push({
              accountId: accId,
              accountName: str(acc.account_name),
              clientName: acc.client_name ?? null,
              lastPublishedAt: lastTime ? fmtTime(lastTime) : null,
              lastPublishedTitle: str(last?.title) || null,
              neverPublished: !last,
            });
          }
        }
        return {
          ok: true,
          data: {
            dateRange: { from: range.from, to: range.to, label: range.label, timezone: 'Asia/Shanghai（北京时间）' },
            checkedAccounts: accounts.length,
            accountsWithoutPublish: items.length,
            items,
            definition: `统计口径：在 ${range.from} 至 ${range.to}（北京时间自然日）内没有发布成功记录（真实发布，不含演练任务）的账号`,
          },
          sources: [{ kind: 'business', label: '账号档案与发布记录', count: accounts.length }],
          jumpLinks: items.slice(0, 10).map((i) => ({ label: `账号档案：${i.accountName}`, path: `/accounts/${i.accountId}` })),
        };
      },
    };
  }

  private toolContentReserve(): DomainTool {
    return {
      name: 'content_reserve_overview',
      label: '查询各账号内容储备情况',
      description:
        '统计每个账号的内容储备：已采用待写脚本的选题数、已写脚本待审核的脚本数(pending/in_progress)、已定稿未发布的脚本数、可发布储备合计；并指出储备最不足的账号。可按客户项目筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client });
        if ('outcome' in scope) return scope.outcome;
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT a.id, a.account_name, c.client_name,
            (SELECT count(*)::int FROM topics t WHERE t.account_id = a.id AND t.status = 'approved'
               AND NOT EXISTS (SELECT 1 FROM scripts s WHERE s.topic_id = t.id)) AS approved_no_script,
            (SELECT count(*)::int FROM scripts s WHERE s.account_id = a.id AND s.status = 'pending') AS scripts_pending_review,
            (SELECT count(*)::int FROM scripts s WHERE s.account_id = a.id AND s.status = 'in_progress') AS scripts_in_progress,
            (SELECT count(*)::int FROM scripts s WHERE s.account_id = a.id AND s.status = 'failed') AS scripts_failed,
            (SELECT count(*)::int FROM scripts s WHERE s.account_id = a.id AND s.status = 'approved'
               AND NOT ${scriptHasRealPublishSql(sql`s.id`)}) AS scripts_final_unpublished,
            (SELECT count(*)::int FROM topics t WHERE t.account_id = a.id AND t.status IN ('pending', 'approved')) AS topic_backlog,
            (SELECT count(*)::int FROM topics t WHERE t.account_id = a.id AND t.status = 'scripted') AS topics_scripted
          FROM accounts a LEFT JOIN clients c ON c.id = a.client_id
          ${scope.clientId ? sql`WHERE a.client_id = ${scope.clientId}` : sql``}
          ORDER BY a.account_name
        `));
        const items = rows.map((r) => {
          const approvedNoScript = Number(r.approved_no_script ?? 0);
          const pendingReview = Number(r.scripts_pending_review ?? 0);
          const inProgress = Number(r.scripts_in_progress ?? 0);
          const finalUnpublished = Number(r.scripts_final_unpublished ?? 0);
          const reserve = approvedNoScript + pendingReview + finalUnpublished;
          return {
            accountId: String(r.id),
            accountName: str(r.account_name),
            clientName: r.client_name ?? null,
            已采用待写脚本选题: approvedNoScript,
            待审核脚本: pendingReview,
            创作中脚本: inProgress,
            创作失败脚本: Number(r.scripts_failed ?? 0),
            已定稿未发布脚本: finalUnpublished,
            可发布内容储备合计: reserve,
            选题池待处理或待写: Number(r.topic_backlog ?? 0),
            已写脚本选题: Number(r.topics_scripted ?? 0),
          };
        });
        const sorted = [...items].sort((a, b) => a.可发布内容储备合计 - b.可发布内容储备合计);
        const least = sorted[0];
        const allZero = items.length > 0 && items.every((i) => i.可发布内容储备合计 === 0);
        return {
          ok: true,
          data: {
            total: items.length,
            items,
            储备最少账号: least ? { accountName: least.accountName, 可发布内容储备合计: least.可发布内容储备合计 } : null,
            definition: '可发布内容储备合计 = 已采用待写脚本的选题数 + 待审核脚本数 + 已定稿未发布脚本数（已写脚本的选题不重复计入）',
            note: allZero ? '所有账号当前可发布内容储备均为 0。' : undefined,
          },
          sources: [{ kind: 'business', label: '选题与脚本记录', count: items.length }],
          jumpLinks: items.slice(0, 10).map((i) => ({ label: `账号档案：${i.accountName}`, path: `/accounts/${i.accountId}` })),
        };
      },
    };
  }

  private toolClientProgressOverview(): DomainTool {
    return {
      name: 'client_progress_overview',
      label: '梳理客户进度与今日待办',
      description:
        '按客户项目梳理工作进度与今天需要处理的事：客户与账号数、选题（待处理/已采用未写脚本/已写脚本）、脚本（待审核/定稿未发布/失败）、发布（本月作品数、最近一次发布、失败任务、待审批/已排期待发布条目、已排期任务）、档案缺口、人物志数量等，并汇总今天（北京时间）的待办事项。',
      parameters: this.obj({
        client: this.strProp('可选：只查某个客户项目；不传则梳理全部客户项目'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client });
        if ('outcome' in scope) return scope.outcome;
        const now = beijingNow();
        const month = resolveDateRange('本月')!;
        const today = now.date;

        const clients = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT id, client_name, industry, business_product, target_audience, core_selling_points, recent_promotion_goals, contact_person,
                 budget_resources, compliance_taboos, current_situation, target_result, client_thoughts, remark, kb_summary
          FROM clients ${scope.clientId ? sql`WHERE id = ${scope.clientId}` : sql``} ORDER BY client_name
        `));
        const overviews: Array<Record<string, unknown>> = [];
        const todayTodos: Array<{ clientName: string; todo: string; path?: string }> = [];
        const requiredClientFields: Array<[string, string]> = [
          ['industry', '行业'], ['business_product', '主营业务/产品'], ['target_audience', '目标人群'],
          ['core_selling_points', '核心卖点'], ['recent_promotion_goals', '近期推广目标'], ['contact_person', '对接人'],
        ];
        for (const c of clients) {
          const clientId = String(c.id);
          const clientName = str(c.client_name);
          const accounts = toRows<Record<string, unknown>>(await this.db.execute(sql`
            SELECT a.id, a.account_name, a.account_positioning, a.target_audience, a.content_type_focus,
                   a.conversion_guide, a.operation_strategy, a.publish_rule
            FROM accounts a WHERE a.client_id = ${clientId} ORDER BY a.account_name
          `));
          const accountIds = accounts.map((a) => String(a.id));
          const ids = accountIds.length ? sql.join(accountIds.map((id) => sql`${id}::uuid`), sql`, `) : null;
          let topicStats = { pending: 0, approvedNoScript: 0, scripted: 0, total: 0 };
          let scriptStats = { pendingReview: 0, inProgress: 0, failed: 0, finalUnpublished: 0, approvedTotal: 0 };
          let publishStats: {
            monthWorks: number; failedTasks: number; pendingApprovalItems: number; scheduledItems: number; scheduledTasks: number;
            lastPublishedAt: string | null; lastPublishedAccount: string | null; unpublishedAccounts: string[];
          } = {
            monthWorks: 0, failedTasks: 0, pendingApprovalItems: 0, scheduledItems: 0, scheduledTasks: 0,
            lastPublishedAt: null, lastPublishedAccount: null, unpublishedAccounts: [],
          };
          let personaCount = 0;
          let incompleteAccounts: Array<{ accountName: string; missing: string[] }> = [];
          if (ids) {
            const tRow = toRows<Record<string, unknown>>(await this.db.execute(sql`
              SELECT
                count(*) FILTER (WHERE t.status = 'pending')::int AS pending,
                count(*) FILTER (WHERE t.status = 'approved' AND NOT EXISTS (SELECT 1 FROM scripts s WHERE s.topic_id = t.id))::int AS approved_no_script,
                count(*) FILTER (WHERE t.status = 'scripted')::int AS scripted,
                count(*)::int AS total
              FROM topics t WHERE t.account_id IN (${ids})
            `))[0] ?? {};
            topicStats = {
              pending: Number(tRow.pending ?? 0), approvedNoScript: Number(tRow.approved_no_script ?? 0),
              scripted: Number(tRow.scripted ?? 0), total: Number(tRow.total ?? 0),
            };
            const sRow = toRows<Record<string, unknown>>(await this.db.execute(sql`
              SELECT
                count(*) FILTER (WHERE s.status = 'pending')::int AS pending_review,
                count(*) FILTER (WHERE s.status = 'in_progress')::int AS in_progress,
                count(*) FILTER (WHERE s.status = 'failed')::int AS failed,
                count(*) FILTER (WHERE s.status = 'approved'
                  AND NOT ${scriptHasRealPublishSql(sql`s.id`)})::int AS final_unpublished,
                count(*) FILTER (WHERE s.status = 'approved')::int AS approved_total
              FROM scripts s WHERE s.account_id IN (${ids})
            `))[0] ?? {};
            scriptStats = {
              pendingReview: Number(sRow.pending_review ?? 0), inProgress: Number(sRow.in_progress ?? 0),
              failed: Number(sRow.failed ?? 0), finalUnpublished: Number(sRow.final_unpublished ?? 0),
              approvedTotal: Number(sRow.approved_total ?? 0),
            };
            const itemsRow = toRows<Record<string, unknown>>(await this.db.execute(sql`
              SELECT
                count(*) FILTER (WHERE p.status = 'pending_approval')::int AS pending_approval,
                count(*) FILTER (WHERE p.status IN ('approved', 'scheduled'))::int AS scheduled_items
              FROM publish_items p WHERE p.account_id IN (${ids})
            `))[0] ?? {};
            const scheduledTasksRows = toRows<{ cnt: number }>(await this.db.execute(sql`
              SELECT count(*)::int AS cnt FROM publish_task_queue q
              WHERE q.parent_id IS NULL AND q.drill = false AND q.account_id IN (${ids}) AND q.status IN ('scheduled', 'pending', 'pending_qr')
            `));
            // 本月作品数
            const monthStats = await this.computePublishStats({
              accountIds,
              range: month,
            });
            const history = await this.computePublishStats({accountIds,range:null});
            const last = history.works[0];
            const lastAt = last?.publishedAt;
            const lastAcc = str(accounts.find(a=>String(a.id)===last?.accountId)?.account_name) || null;
            const recent = await this.computePublishStats({accountIds,range:{from:addBeijingDays(today,-2),to:today,label:'近三天',valid:true}});
            const seen = new Set(recent.works.map(w=>w.accountId));
            const noPub = accounts.filter(a=>!seen.has(String(a.id))).map(a=>str(a.account_name));
            publishStats = {
              monthWorks: monthStats.works.length,
              failedTasks: history.taskQueueStats['发布失败'] ?? 0,
              pendingApprovalItems: Number(itemsRow.pending_approval ?? 0),
              scheduledItems: Number(itemsRow.scheduled_items ?? 0),
              scheduledTasks: Number(scheduledTasksRows[0]?.cnt ?? 0),
              lastPublishedAt: lastAt ? fmtTime(lastAt) : null,
              lastPublishedAccount: lastAcc,
              unpublishedAccounts: noPub,
            };
            const pRows = toRows<{ cnt: number }>(await this.db.execute(sql`
              SELECT count(*)::int AS cnt FROM personas WHERE client_id = ${clientId}
            `));
            personaCount = Number(pRows[0]?.cnt ?? 0);
            incompleteAccounts = accounts
              .map((a) => {
                const check = this.accountProfileFields(a as unknown as Record<string, unknown>);
                return { accountName: str(a.account_name), missing: check.requiredMissing };
              })
              .filter((a) => a.missing.length > 0);
          }
          const missingClientFields = requiredClientFields.filter(([k]) => isEmptyText(c[k])).map(([, l]) => l);
          overviews.push({
            clientId,
            clientName,
            industry: str(c.industry) || null,
            accountCount: accounts.length,
            accounts: accounts.map((a) => ({ id: String(a.id), name: str(a.account_name) })),
            客户项目必要资料缺失: missingClientFields,
            档案必要字段不全的账号: incompleteAccounts,
            选题: topicStats,
            脚本: scriptStats,
            发布: publishStats,
            人物志数量: personaCount,
          });
          // 今日待办
          if (missingClientFields.length > 0) {
            todayTodos.push({ clientName, todo: `补充客户项目必要资料：${missingClientFields.join('、')}`, path: `/clients/${clientId}` });
          }
          for (const a of incompleteAccounts) {
            const accId = accounts.find((x) => str(x.account_name) === a.accountName)?.id;
            todayTodos.push({ clientName, todo: `补全账号档案「${a.accountName}」必要信息：${a.missing.join('、')}`, path: accId ? `/accounts/${String(accId)}` : undefined });
          }
          if (topicStats.approvedNoScript > 0) {
            todayTodos.push({ clientName, todo: `${topicStats.approvedNoScript} 个已采用选题尚未生成脚本，可安排脚本创作`, path: '/topics/library' });
          }
          if (scriptStats.pendingReview > 0) {
            todayTodos.push({ clientName, todo: `${scriptStats.pendingReview} 篇脚本待审核（已创作待审核）`, path: '/scripts/records' });
          }
          if (scriptStats.finalUnpublished > 0) {
            todayTodos.push({ clientName, todo: `${scriptStats.finalUnpublished} 篇已定稿脚本尚未发布，可安排发布`, path: '/publish' });
          }
          if (publishStats.failedTasks > 0) {
            todayTodos.push({ clientName, todo: `${publishStats.failedTasks} 个发布任务失败，需要检查原因并重试`, path: '/publish/task-queue' });
          }
          if (publishStats.pendingApprovalItems > 0) {
            todayTodos.push({ clientName, todo: `${publishStats.pendingApprovalItems} 条发布日历条目待审批`, path: '/publish' });
          }
          if (publishStats.scheduledItems + publishStats.scheduledTasks > 0) {
            todayTodos.push({ clientName, todo: `有已排期/待执行的发布计划待跟进`, path: '/publish' });
          }
          if (publishStats.unpublishedAccounts.length > 0) {
            todayTodos.push({ clientName, todo: `近 3 天未发布（${today.slice(5)} 往前 3 天）：${publishStats.unpublishedAccounts.join('、')}`, path: '/publish' });
          }
        }
        return {
          ok: true,
          data: {
            generatedAt: now.readable,
            timezone: 'Asia/Shanghai（北京时间）',
            客户项目数: overviews.length,
            clients: overviews,
            todayTodos,
            todoNote: todayTodos.length === 0 ? '当前没有由数据自动识别的待处理事项。' : undefined,
          },
          sources: [{ kind: 'business', label: '客户项目/账号档案/选题/脚本/发布数据', count: overviews.length }],
          jumpLinks: overviews.slice(0, 10).map((o) => ({ label: `客户项目：${String(o.clientName)}`, path: `/clients/${String(o.clientId)}` })),
        };
      },
    };
  }

  /* -------------------- 7. 人物志 -------------------- */

  private toolListPersonas(): DomainTool {
    return {
      name: 'list_personas',
      label: '查询人物志列表',
      description: '查询人物志列表（姓名、角色、所属客户项目、关联账号/主要出镜、事件数、原话数、资料数）。可按客户项目或姓名筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        name: this.strProp('可选：人物姓名片段'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client });
        if ('outcome' in scope) return scope.outcome;
        const conds: SQL[] = [];
        if (scope.clientId) conds.push(sql`p.client_id = ${scope.clientId}`);
        const rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT p.id, p.name, p.role, p.positioning, p.client_id, c.client_name,
                 (SELECT count(*)::int FROM persona_episodes e WHERE e.persona_id = p.id) AS episode_count,
                 (SELECT count(*)::int FROM persona_quotes q WHERE q.persona_id = p.id) AS quote_count,
                 (SELECT count(*)::int FROM persona_sources s WHERE s.persona_id = p.id) AS source_count
          FROM personas p LEFT JOIN clients c ON c.id = p.client_id
          ${conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``}
          ORDER BY c.client_name NULLS LAST, p.name
        `));
        const nameKw = str(args.name);
        const filtered = nameKw ? rows.filter((r) => str(r.name).includes(nameKw) || matchEntities(nameKw, [{ id: str(r.id), name: str(r.name) }]).length > 0) : rows;
        const items = [];
        for (const r of filtered) {
          const pid = String(r.id);
          const links = toRows<{ account_name: string; is_primary: boolean }>(await this.db.execute(sql`
            SELECT a.account_name, l.is_primary FROM persona_account_links l JOIN accounts a ON a.id = l.account_id
            WHERE l.persona_id = ${pid}::uuid ORDER BY l.is_primary DESC
          `));
          items.push({
            id: pid,
            name: str(r.name),
            role: str(r.role) || null,
            positioning: truncate(str(r.positioning), 120) || null,
            clientName: r.client_name ?? null,
            linkedAccounts: links.map((l) => ({ accountName: str(l.account_name), isPrimary: Boolean(l.is_primary) })),
            episodeCount: Number(r.episode_count ?? 0),
            quoteCount: Number(r.quote_count ?? 0),
            sourceCount: Number(r.source_count ?? 0),
          });
        }
        return {
          ok: true,
          data: { total: items.length, items, note: scope.note },
          sources: [{ kind: 'business', label: '人物志', count: items.length }],
          jumpLinks: items.slice(0, 10).map((i) => ({ label: `人物志：${i.name}`, path: `/knowledge/personas/${i.id}` })),
        };
      },
    };
  }

  private toolGetPersonaDetail(): DomainTool {
    return {
      name: 'get_persona_detail',
      label: '查询人物志详情（需授权）',
      description: '读取人物志详细内容：定位、摘要、价值观、行为模式、表达风格、事件（按可公开度过滤）、原话。属于重要隐私资料，基础与高级权限模式需要用户授权，开放MAX 直接读取。',
      parameters: this.obj({
        personaId: this.strProp('人物志 ID（与 name 二选一）'),
        name: this.strProp('可选：人物姓名或名称片段'),
        client: this.strProp('可选：客户项目名称或简称，用于缩小范围'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const personaId = str(args.personaId);
        const name = str(args.name);
        if (!personaId && !name) return { ok: true, data: { error: '需要提供 personaId 或 name' } };
        let rows: Array<Record<string, unknown>> = [];
        if (personaId) {
          rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
            SELECT p.*, c.client_name FROM personas p LEFT JOIN clients c ON c.id = p.client_id WHERE p.id::text = ${personaId} LIMIT 1
          `));
        } else {
          const scope = await this.scopeOrClarify({ client: args.client });
          if ('outcome' in scope) return scope.outcome;
          const conds: SQL[] = [sql`p.name ILIKE ${'%' + name + '%'}`];
          if (scope.clientId) conds.push(sql`p.client_id = ${scope.clientId}`);
          rows = toRows<Record<string, unknown>>(await this.db.execute(sql`
            SELECT p.*, c.client_name FROM personas p LEFT JOIN clients c ON c.id = p.client_id
            WHERE ${sql.join(conds, sql` AND `)} LIMIT 10
          `));
        }
        if (rows.length === 0) {
          return {
            ok: true,
            data: { total: 0, items: [] },
            note: `没有找到匹配的人物志${name ? `「${name}」` : ''}，请如实告知。`,
            sources: [{ kind: 'business', label: '人物志', count: 0 }],
          };
        }
        // 多个同名 → 澄清；读取详情前要求授权（敏感隐私）
        if (rows.length > 1) {
          return {
            ok: true,
            data: { needClarify: true, candidates: rows.map((r) => ({ id: String(r.id), name: str(r.name), clientName: r.client_name ?? null })) },
            note: '匹配到多位人物，必须先询问用户要查哪一位。',
          };
        }
        const deniedSensitive = this.denySensitive(ctx, GRANT_SENSITIVE_PERSONA, '人物志的事件与原话');
        if (deniedSensitive) return deniedSensitive;
        const r = rows[0];
        const pid = String(r.id);
        const episodes = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT scene, problem, action, basis, result, lesson, visibility, _created_at FROM persona_episodes
          WHERE persona_id = ${pid}::uuid AND visibility <> 'internal' ORDER BY _created_at DESC LIMIT 20
        `));
        const quotes = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT quote, context, uses FROM persona_quotes WHERE persona_id = ${pid}::uuid ORDER BY uses DESC, _created_at DESC LIMIT 20
        `));
        const sources = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT title, kind, main_speaker, status, _created_at FROM persona_sources WHERE persona_id = ${pid}::uuid ORDER BY _created_at DESC LIMIT 20
        `));
        return {
          ok: true,
          data: {
            total: 1,
            items: [{
              id: pid,
              name: str(r.name),
              role: str(r.role) || null,
              clientName: r.client_name ?? null,
              positioning: str(r.positioning) || null,
              summary: str(r.summary) || null,
              values: r.values_json ?? [],
              patterns: r.patterns_json ?? [],
              style: r.style_json ?? {},
              episodes: episodes.map((e) => ({
                scene: e.scene, problem: e.problem, action: e.action, basis: e.basis, result: e.result, lesson: e.lesson,
                visibility: e.visibility, createdAt: fmtTime(e._created_at),
              })),
              quotes: quotes.map((q) => ({ quote: q.quote, context: q.context, uses: Number(q.uses ?? 0) })),
              sources: sources.map((s) => ({ title: s.title, kind: s.kind, mainSpeaker: s.main_speaker, status: s.status, createdAt: fmtTime(s._created_at) })),
              note: '已过滤掉私密（internal）事件；人物原话与经历仅可作参考素材，不得编造人物经历。',
            }],
          },
          sources: [{ kind: 'business', label: '人物志', count: 1 }],
          jumpLinks: [{ label: `人物志：${str(r.name)}`, path: `/knowledge/personas/${pid}` }],
          usedSensitive: true,
        };
      },
    };
  }

  /* -------------------- 8. 热点雷达 / 对标 / 复盘 -------------------- */

  private toolListRadarItems(): DomainTool {
    return {
      name: 'list_radar_items',
      label: '查询热点雷达',
      description: '查询热点雷达的订阅关键词与抓取的热点条目（标题、来源站点、摘要、发布时间、状态）。可按客户项目或关键词筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        keyword: this.strProp('可选：关键词或标题片段'),
        limit: { type: 'number', description: '默认 20，最大 50' },
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client });
        if ('outcome' in scope) return scope.outcome;
        const limit = Math.max(1, Math.min(50, Number(args.limit) || 20));
        const kw = str(args.keyword);
        const radarKeywordsRows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT k.id, k.keyword, k.enabled, k.last_run_at, k.last_run_count, c.client_name, a.account_name
          FROM radar_keywords k LEFT JOIN clients c ON c.id = k.client_id LEFT JOIN accounts a ON a.id = k.account_id
          ${scope.clientId ? sql`WHERE k.client_id = ${scope.clientId}` : sql``}
          ORDER BY k._created_at DESC LIMIT 50
        `));
        const itemConds: SQL[] = [];
        if (scope.clientId) itemConds.push(sql`i.client_id = ${scope.clientId}`);
        if (kw) itemConds.push(sql`(i.title ILIKE ${'%' + kw + '%'} OR i.summary ILIKE ${'%' + kw + '%'} OR i.snippet ILIKE ${'%' + kw + '%'})`);
        const itemRows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT i.id, i.title, i.url, i.site_name, i.published_at, i.summary, i.snippet, i.status, i.relevance, i._created_at, k.keyword
          FROM radar_items i LEFT JOIN radar_keywords k ON k.id = i.keyword_id
          ${itemConds.length ? sql`WHERE ${sql.join(itemConds, sql` AND `)}` : sql``}
          ORDER BY i._created_at DESC LIMIT ${limit}
        `));
        return {
          ok: true,
          data: {
            订阅关键词: radarKeywordsRows.map((k) => ({ keyword: str(k.keyword), enabled: Boolean(k.enabled), clientName: k.client_name ?? null, accountName: k.account_name ?? null })),
            热点条目总数: itemRows.length,
            热点条目: itemRows.map((i) => ({
              id: String(i.id), title: str(i.title), siteName: str(i.site_name) || null, url: str(i.url) || null,
              publishedAt: fmtTime(i.published_at), summary: truncate(str(i.summary || i.snippet), 200) || null,
              status: str(i.status) || null, keyword: i.keyword ?? null, collectedAt: fmtTime(i._created_at),
            })),
            empty: radarKeywordsRows.length === 0 && itemRows.length === 0 ? '热点雷达暂无订阅关键词和热点条目' : undefined,
          },
          sources: [{ kind: 'business', label: '热点雷达', count: itemRows.length }],
          jumpLinks: [{ label: '热点雷达', path: '/topics/radar' }],
        };
      },
    };
  }

  private toolListBenchmarks(): DomainTool {
    return {
      name: 'list_benchmark_accounts',
      label: '查询对标账号与作品数据',
      description: '查询对标账号（平台、昵称、主页链接、粉丝数、所属行业、关联的当前运营账号与客户）及其录入的对标作品（标题、发布时间、播放/点赞/评论/转发/收藏、开头钩子、要点、是否高表现作品）。可按客户、运营账号、平台、昵称或作品关键词筛选。没有数据时如实说明。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：当前运营账号名称或昵称片段'),
        platform: this.strProp('可选：平台代码 douyin / shipinhao / xiaohongshu / bilibili'),
        accountName: this.strProp('可选：对标账号昵称片段'),
        keyword: this.strProp('可选：作品标题/钩子/要点关键词'),
        limit: { type: 'number', description: '默认 20，最大 50' },
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const limit = Math.max(1, Math.min(50, Number(args.limit) || 20));
        const platform = str(args.platform);
        const kw = str(args.accountName);
        const workKw = str(args.keyword);

        const conds: SQL[] = [sql`a.deleted_at IS NULL`];
        if (scope.clientId) conds.push(sql`(a.client_id = ${scope.clientId} OR oa.client_id = ${scope.clientId})`);
        if (scope.accountId) conds.push(sql`a.account_id = ${scope.accountId}`);
        if (platform) conds.push(sql`a.platform = ${platform}`);
        if (kw) conds.push(sql`(a.nickname ILIKE ${'%' + kw + '%'} OR a.industry ILIKE ${'%' + kw + '%'} OR a.remark ILIKE ${'%' + kw + '%'} OR oa.account_name ILIKE ${'%' + kw + '%'})`);
        const accountsRows = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT a.id, a.account_id, oa.account_name AS operating_account_name, oa.client_id AS operating_client_id,
                 a.client_id, c.client_name, a.platform, a.nickname, a.profile_url, a.bio, a.followers, a.works_count,
                 a.industry, a.remark, a.is_active, a.created_at, a.updated_at,
                 (SELECT count(*)::int FROM benchmark_works w WHERE w.benchmark_account_id = a.id) AS works_recorded,
                 (SELECT count(*)::int FROM benchmark_works w WHERE w.benchmark_account_id = a.id AND w.is_high_performance = true) AS high_works_count
          FROM benchmark_accounts a
          LEFT JOIN accounts oa ON oa.id = a.account_id
          LEFT JOIN clients c ON c.id = COALESCE(a.client_id, oa.client_id)
          WHERE ${sql.join(conds, sql` AND `)}
          ORDER BY a.is_active DESC, a.updated_at DESC
          LIMIT ${limit}
        `));

        const ids = accountsRows.map((r) => str(r.id)).filter(Boolean);
        let worksRows: Array<Record<string, unknown>> = [];
        if (ids.length > 0) {
          const workConds: SQL[] = [sql`w.benchmark_account_id = ANY(ARRAY[${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)}])`];
          if (workKw) workConds.push(sql`(w.title ILIKE ${'%' + workKw + '%'} OR w.hook ILIKE ${'%' + workKw + '%'} OR w.summary ILIKE ${'%' + workKw + '%'} OR w.tags::text ILIKE ${'%' + workKw + '%'})`);
          worksRows = toRows<Record<string, unknown>>(await this.db.execute(sql`
            SELECT w.id, w.benchmark_account_id, w.title, w.platform, w.published_at, w.plays, w.likes, w.comments,
                   w.shares, w.collects, w.duration_seconds, w.url, w.tags, w.hook, w.summary, w.is_high_performance, w.note, w.created_at
            FROM benchmark_works w
            WHERE ${sql.join(workConds, sql` AND `)}
            ORDER BY w.is_high_performance DESC, w.plays DESC, w.published_at DESC NULLS LAST
            LIMIT 80
          `));
        }
        const worksByAccount = new Map<string, Array<Record<string, unknown>>>();
        for (const w of worksRows) {
          const key = str(w.benchmark_account_id);
          const list = worksByAccount.get(key) ?? [];
          list.push(w);
          worksByAccount.set(key, list);
        }
        const itemsOut = accountsRows.map((a) => ({
          id: str(a.id),
          operatingAccountName: str(a.operating_account_name) || null,
          clientName: a.client_name ?? null,
          platform: platformLabel(str(a.platform)),
          nickname: str(a.nickname) || null,
          profileUrl: str(a.profile_url) || null,
          bio: truncate(str(a.bio), 160) || null,
          followers: Number(a.followers ?? 0),
          industry: str(a.industry) || null,
          remark: truncate(str(a.remark), 160) || null,
          isActive: Boolean(a.is_active),
          worksRecorded: Number(a.works_recorded ?? 0),
          highWorksCount: Number(a.high_works_count ?? 0),
          works: (worksByAccount.get(str(a.id)) ?? []).map((w) => ({
            id: str(w.id),
            title: truncate(str(w.title), 120) || null,
            publishedAt: fmtTime(w.published_at),
            plays: Number(w.plays ?? 0),
            likes: Number(w.likes ?? 0),
            comments: Number(w.comments ?? 0),
            shares: Number(w.shares ?? 0),
            collects: Number(w.collects ?? 0),
            url: str(w.url) || null,
            tags: Array.isArray(w.tags) ? w.tags : [],
            hook: truncate(str(w.hook), 120) || null,
            summary: truncate(str(w.summary), 200) || null,
            isHighPerformance: Boolean(w.is_high_performance),
            note: truncate(str(w.note), 160) || null,
          })),
          createdAt: fmtTime(a.created_at),
        }));
        return {
          ok: true,
          data: {
            total: itemsOut.length,
            items: itemsOut,
            empty: itemsOut.length === 0 ? '当前没有匹配的对标账号数据。可在「对标账号」页面手动添加对标账号与高表现作品；没有数据时不能据此给出对标结论。' : undefined,
            dataNote: '对标账号与作品为人工录入的公开数据，仅作选题角度、开头钩子与结构参考，不代表平台实时数据，也不能照搬原文。',
          },
          sources: [{ kind: 'business', label: '对标账号与高表现作品', count: itemsOut.length }],
          jumpLinks: [{ label: '对标账号', path: '/review/benchmarks' }],
        };
      },
    };
  }

  private toolListAccountReview(): DomainTool {
    return {
      name: 'list_account_review',
      label: '查询自己账号数据复盘',
      description: '查询自己账号的复盘数据：已绑定的平台账号（粉丝数、最近同步）、采集到的作品数据表现（播放/点赞/评论/转发/收藏 TOP 作品）、复盘报告（周期、摘要、洞察、建议）。可按客户/账号筛选。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const accountIds = await this.accountIdsOfScope(scope.clientId, scope.accountId);
        if (accountIds.length === 0) return { ok: true, data: { bindings: [], reviews: [], topPosts: [], empty: '没有账号档案' }, sources: [{ kind: 'business', label: '账号复盘数据', count: 0 }] };
        const idList = sql.join(accountIds.map((id) => sql`${id}::uuid`), sql`, `);
        const bindings = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT b.id, b.account_id, a.account_name, b.platform, b.nickname, b.followers, b.last_synced_at
          FROM review_account_bindings b JOIN accounts a ON a.id = b.account_id WHERE b.account_id IN (${idList})
        `));
        const postAgg = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT p.account_id, a.account_name, count(*)::int AS post_count,
                 COALESCE(sum(p.plays), 0)::bigint AS total_plays, COALESCE(sum(p.likes), 0)::bigint AS total_likes,
                 COALESCE(sum(p.comments), 0)::bigint AS total_comments, COALESCE(sum(p.shares), 0)::bigint AS total_shares,
                 max(p.published_at) AS latest_published_at
          FROM account_posts p JOIN accounts a ON a.id = p.account_id WHERE p.account_id IN (${idList})
          GROUP BY p.account_id, a.account_name
        `));
        const topPosts = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT p.id, a.account_name, p.platform, p.title, p.published_at, p.plays, p.likes, p.comments, p.shares, p.collects
          FROM account_posts p JOIN accounts a ON a.id = p.account_id WHERE p.account_id IN (${idList})
          ORDER BY p.plays DESC LIMIT 10
        `));
        const reviews = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT r.id, a.account_name, r.period, r.summary, r.data_analysis, r.insights, r.suggestions, r._created_at
          FROM reviews r JOIN accounts a ON a.id = r.account_id WHERE r.account_id IN (${idList})
          ORDER BY r._created_at DESC LIMIT 10
        `));
        return {
          ok: true,
          data: {
            已绑定平台账号: bindings.map((b) => ({
              accountName: str(b.account_name), platform: platformLabel(str(b.platform)), nickname: str(b.nickname) || null,
              followers: Number(b.followers ?? 0), lastSyncedAt: fmtTime(b.last_synced_at),
            })),
            作品数据汇总: postAgg.map((p) => ({
              accountName: str(p.account_name), postCount: Number(p.post_count ?? 0),
              totalPlays: Number(p.total_plays ?? 0), totalLikes: Number(p.total_likes ?? 0),
              totalComments: Number(p.total_comments ?? 0), totalShares: Number(p.total_shares ?? 0),
              latestPublishedAt: fmtTime(p.latest_published_at),
            })),
            高表现作品: topPosts.map((p) => ({
              accountName: str(p.account_name), platform: platformLabel(str(p.platform)), title: truncate(str(p.title), 100) || null,
              publishedAt: fmtTime(p.published_at), plays: Number(p.plays ?? 0), likes: Number(p.likes ?? 0),
              comments: Number(p.comments ?? 0), shares: Number(p.shares ?? 0), collects: Number(p.collects ?? 0),
            })),
            复盘报告: reviews.map((r) => ({
              accountName: str(r.account_name), period: str(r.period), summary: truncate(str(r.summary), 300),
              insights: Array.isArray(r.insights) ? r.insights : [], suggestions: Array.isArray(r.suggestions) ? r.suggestions : [],
              createdAt: fmtTime(r._created_at),
            })),
            dataNote:
              postAgg.length === 0 && reviews.length === 0
                ? '暂无自己账号的作品采集数据与复盘报告；数据不足，不能做确定性的运营诊断结论。'
                : '如仅有汇总数据或样本很少，只能描述观察、不能下因果结论。',
          },
          sources: [{ kind: 'business', label: '自己账号复盘数据', count: postAgg.length }],
          jumpLinks: [{ label: '自己账号复盘', path: '/review/accounts' }],
        };
      },
    };
  }

  /* -------------------- 9. 方法论 / 知识库 / 记忆反馈 / 资料文件 -------------------- */

  private toolListKnowledgeBase(): DomainTool {
    return {
      name: 'list_knowledge_base',
      label: '查询内容方法论与爆款拆解',
      description: '查询内容方法论（写作方法配置：风格、钩子、角度、禁用词等，按系统/客户/账号层级）、爆款拆解库（作品标题、平台、拆解出的钩子、结构、爆点等）与知识学习沉淀（上传资料自动学习出的分类、可应用方法、来源页码或时间点、来源性质与日期），并可做关键词检索。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
        keyword: this.strProp('可选：关键词，用于筛选方法论名称/内容、爆款作品标题/拆解或知识学习的方法条目'),
        scope: this.strProp('可选：知识学习作用范围筛选 global 全局 / client 客户专属 / account 账号专属 / persona 个人私密'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const kw = str(args.keyword);
        const methods = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT m.id, m.scope, m.name, m.config, m.enabled, c.client_name, a.account_name
          FROM writing_methods m LEFT JOIN clients c ON c.id = m.client_id LEFT JOIN accounts a ON a.id = m.account_id
          ORDER BY m.scope, m.name
        `));
        const methodFiltered = methods.filter((m) => {
          const configText = JSON.stringify(m.config ?? {});
          if (kw && !`${str(m.name)} ${configText}`.includes(kw)) return false;
          if (scope.clientId && m.scope !== 'system' && m.client_id !== scope.clientId) return false;
          if (scope.accountId && str(m.account_id) && m.account_id !== scope.accountId) return false;
          return true;
        });
        const works = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT w.id, w.title, w.platform, w.status, w.metrics, w._created_at,
                 b.hook_type, b.hook_text, b.why_viral, b.structure, b.pain_points, b.phrases
          FROM viral_works w LEFT JOIN viral_breakdowns b ON b.work_id = w.id
          ORDER BY w._created_at DESC LIMIT 50
        `));
        const worksFiltered = kw
          ? works.filter((w) => `${str(w.title)} ${str(w.hook_text)} ${str(w.why_viral)} ${JSON.stringify(w.pain_points ?? [])} ${JSON.stringify(w.phrases ?? [])}`.includes(kw))
          : works;
        // 知识学习沉淀：仅 completed 且未停用、未删除；按客户 / 账号作用域隔离（客户专属/账号专属/个人私密不越权）
        const scopeFilter = str(args.scope);
        const allowedAccountIds = new Set<string>();
        const allowedClientIds = new Set<string>();
        if (scope.accountId) {
          allowedAccountIds.add(scope.accountId);
          if (scope.clientId) allowedClientIds.add(scope.clientId);
        } else if (scope.clientId) {
          allowedClientIds.add(scope.clientId);
          const scopeAccounts = toRows<Record<string, unknown>>(await this.db.execute(sql`
            SELECT id FROM accounts WHERE client_id = ${scope.clientId}::uuid
          `));
          for (const row of scopeAccounts) allowedAccountIds.add(str(row.id));
        }
        const knowledgeDocs = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT d.id, d.title, d.source_type, d.source_origin, d.publisher, d.source_date, d.scope, d.client_id, d.account_id,
                 d.summary, d.categories, d.parse_note, d.learned_at, d.created_at
          FROM knowledge_docs d
          WHERE d.deleted_at IS NULL AND d.status = 'completed'
          ORDER BY d.learned_at DESC NULLS LAST, d.created_at DESC
          LIMIT 50
        `));
        const knowledgeVisible = knowledgeDocs.filter((d) => {
          const dScope = str(d.scope) || 'global';
          if (dScope !== 'global') {
            if (allowedClientIds.size === 0 && allowedAccountIds.size === 0) return false;
            if (allowedClientIds.size > 0 && !allowedClientIds.has(str(d.client_id))) return false;
            if (allowedAccountIds.size > 0 && str(d.account_id) && !allowedAccountIds.has(str(d.account_id))) return false;
          }
          if (scopeFilter && dScope !== scopeFilter) return false;
          return true;
        });
        const knowledgeIds = knowledgeVisible.map((d) => str(d.id));
        let knowledgeItems: Array<Record<string, unknown>> = [];
        if (knowledgeIds.length > 0) {
          const itemConds: SQL[] = [sql`i.doc_id = ANY(ARRAY[${sql.join(knowledgeIds.map((id) => sql`${id}::uuid`), sql`, `)}])`];
          if (kw) {
            itemConds.push(sql`(i.title ILIKE ${'%' + kw + '%'} OR i.content ILIKE ${'%' + kw + '%'} OR i.applicable_scene ILIKE ${'%' + kw + '%'} OR i.tags::text ILIKE ${'%' + kw + '%'})`);
          }
          knowledgeItems = toRows<Record<string, unknown>>(await this.db.execute(sql`
            SELECT i.id, i.doc_id, i.category, i.title, i.content, i.applicable_scene, i.source_locator, i.origin_type, i.source_date, i.tags
            FROM knowledge_items i
            WHERE ${sql.join(itemConds, sql` AND `)}
            ORDER BY i.category, i.created_at
            LIMIT 60
          `));
        }
        const docById = new Map(knowledgeVisible.map((d) => [str(d.id), d]));
        const knowledgeOut = knowledgeItems.map((i) => {
          const doc = docById.get(str(i.doc_id));
          return {
            docId: str(i.doc_id),
            docTitle: doc ? str(doc.title) : null,
            category: str(i.category) || null,
            title: str(i.title),
            content: truncate(str(i.content), 400),
            applicableScene: truncate(str(i.applicable_scene), 160) || null,
            sourceLocator: str(i.source_locator) || null,
            originType: str(i.origin_type) || null,
            sourceDate: fmtDate(i.source_date ?? doc?.source_date),
            tags: Array.isArray(i.tags) ? i.tags : [],
            docScope: doc ? str(doc.scope) || 'global' : null,
          };
        });
        const knowledgeDocsOut = knowledgeVisible.map((d) => ({
          id: str(d.id), title: str(d.title), sourceType: str(d.source_type) || null,
          sourceOrigin: str(d.source_origin) || null, publisher: str(d.publisher) || null,
          sourceDate: fmtDate(d.source_date), scope: str(d.scope) || 'global',
          summary: truncate(str(d.summary), 220) || null, categories: Array.isArray(d.categories) ? d.categories : [],
          parseNote: truncate(str(d.parse_note), 200) || null, learnedAt: fmtTime(d.learned_at),
        }));
        const totalKnowledge = knowledgeOut.length;
        return {
          ok: true,
          data: {
            内容方法论: methodFiltered.map((m) => ({
              id: String(m.id), scope: m.scope === 'system' ? '全局（系统）' : m.scope === 'client' ? '客户级' : m.scope === 'account' ? '账号级' : str(m.scope),
              name: str(m.name), enabled: Boolean(m.enabled), config: m.config, clientName: m.client_name ?? null, accountName: m.account_name ?? null,
            })),
            爆款拆解: worksFiltered.map((w) => ({
              id: String(w.id), title: str(w.title), platform: platformLabel(str(w.platform)), status: str(w.status),
              hookType: str(w.hook_type) || null, hookText: truncate(str(w.hook_text), 160) || null,
              whyViral: truncate(str(w.why_viral), 240) || null, createdAt: fmtTime(w._created_at),
            })),
            知识学习: {
              资料数: knowledgeDocsOut.length,
              条目数: totalKnowledge,
              资料: knowledgeDocsOut,
              可应用方法: knowledgeOut,
              note: '知识学习已上线：仅返回已完成学习且未停用的资料；客户专属/账号专属/个人私密资料只在对应客户/账号范围内可见，未经人工确认不会转全局。',
            },
            empty: methodFiltered.length === 0 && worksFiltered.length === 0 && totalKnowledge === 0 ? '暂无匹配的方法论、爆款拆解与知识学习数据' : undefined,
          },
          sources: [
            { kind: 'knowledge', label: '内容方法论', count: methodFiltered.length },
            { kind: 'knowledge', label: '爆款拆解', count: worksFiltered.length },
            { kind: 'knowledge', label: '知识学习', count: totalKnowledge },
          ],
          jumpLinks: [
            { label: '内容方法论', path: '/knowledge/methodology' },
            { label: '知识学习', path: '/knowledge/learning' },
            { label: '爆款拆解', path: '/knowledge/viral' },
          ],
        };
      },
    };
  }

  private toolListMemoriesAndFeedback(): DomainTool {
    return {
      name: 'list_account_memories_and_feedback',
      label: '查询创作记忆与人工反馈',
      description: '查询账号的创作记忆（阶段策略、表达偏好、禁忌、业务事实、改稿沉淀）以及人工选题反馈（不喜欢的选题与原因、已采用记录）。可按客户/账号筛选，可按关键词检索。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
        keyword: this.strProp('可选：关键词'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const accountIds = await this.accountIdsOfScope(scope.clientId, scope.accountId);
        if (accountIds.length === 0) {
          return { ok: true, data: { memories: [], dislikes: [], adoptions: [], empty: '该范围内没有账号' }, sources: [{ kind: 'business', label: '创作记忆与反馈', count: 0 }] };
        }
        const idList = sql.join(accountIds.map((id) => sql`${id}::uuid`), sql`, `);
        const kw = str(args.keyword);
        const memories = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT m.id, m.account_id, a.account_name, m.category, m.content, m.source, m.status, m.pinned, m._created_at
          FROM account_memories m JOIN accounts a ON a.id = m.account_id WHERE m.account_id IN (${idList})
          ORDER BY m.pinned DESC, m._created_at DESC LIMIT 100
        `));
        // topic_dislikes / topic_adoption_records 的时间列是 created_at（不是 _created_at）
        const dislikes = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT d.id, a.account_name, d.title, d.reasons, d.custom_note, d.active, d.created_at
          FROM topic_dislikes d JOIN accounts a ON a.id = d.account_id WHERE d.account_id IN (${idList}) AND d.active = true
          ORDER BY d.created_at DESC LIMIT 50
        `));
        const adoptions = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT r.id, a.account_name, r.title, r.status, r.source, r.created_at
          FROM topic_adoption_records r JOIN accounts a ON a.id = r.account_id WHERE r.account_id IN (${idList})
          ORDER BY r.created_at DESC LIMIT 50
        `));
        const mem = kw ? memories.filter((m) => str(m.content).includes(kw) || str(m.category).includes(kw)) : memories;
        const dis = kw ? dislikes.filter((d) => str(d.title).includes(kw) || JSON.stringify(d.reasons ?? []).includes(kw) || str(d.custom_note).includes(kw)) : dislikes;
        return {
          ok: true,
          data: {
            创作记忆: mem.map((m) => ({
              accountName: str(m.account_name), category: MEMORY_CATEGORY_CN[str(m.category)] ?? str(m.category),
              content: str(m.content), source: str(m.source), status: MEMORY_STATUS_CN[str(m.status)] ?? str(m.status),
              pinned: Boolean(m.pinned), createdAt: fmtTime(m._created_at),
            })),
            人工选题不喜欢反馈: dis.map((d) => ({
              accountName: str(d.account_name), title: truncate(str(d.title), 80), reasons: Array.isArray(d.reasons) ? d.reasons : [],
              customNote: str(d.custom_note) || null, createdAt: fmtTime(d.created_at),
            })),
            选题采用记录: adoptions.map((r) => ({
              accountName: str(r.account_name), title: truncate(str(r.title), 80), status: str(r.status), source: str(r.source), createdAt: fmtTime(r.created_at),
            })),
            empty: mem.length === 0 && dis.length === 0 && adoptions.length === 0 ? '暂无创作记忆与人工反馈记录' : undefined,
          },
          sources: [{ kind: 'business', label: '账号创作记忆与人工反馈', count: mem.length + dis.length + adoptions.length }],
          jumpLinks: accountIds.slice(0, 5).map((id) => ({ label: '账号档案与记忆', path: `/accounts/${id}` })),
        };
      },
    };
  }

  private toolListDocuments(): DomainTool {
    return {
      name: 'list_documents',
      label: '查询资料文件',
      description: '查询客户项目或账号上传的资料文件及解析状态（不返回文件二进制）；可按关键词在已解析文本中检索片段。',
      parameters: this.obj({
        client: this.strProp('可选：客户项目名称或简称'),
        account: this.strProp('可选：账号名称或昵称片段'),
        keyword: this.strProp('可选：在文件名或已解析文本中检索的关键词'),
      }),
      execute: async (args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const scope = await this.scopeOrClarify({ client: args.client, account: args.account });
        if ('outcome' in scope) return scope.outcome;
        const kw = str(args.keyword);
        const clientConds: SQL[] = [];
        if (scope.clientId) clientConds.push(sql`d.client_id = ${scope.clientId}`);
        if (kw) clientConds.push(sql`(d.file_name ILIKE ${'%' + kw + '%'} OR COALESCE(d.parsed_text, '') ILIKE ${'%' + kw + '%'})`);
        const clientDocs = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT d.id, d.client_id, c.client_name, d.file_name, d.file_type, d.file_size, d.parse_status, d.parse_error,
                 d._created_at, COALESCE(d.parsed_text, '') AS parsed_text
          FROM client_documents d LEFT JOIN clients c ON c.id = d.client_id
          ${clientConds.length ? sql`WHERE ${sql.join(clientConds, sql` AND `)}` : sql``}
          ORDER BY d._created_at DESC LIMIT 30
        `));
        const accountConds: SQL[] = [];
        if (scope.accountId) accountConds.push(sql`d.account_id = ${scope.accountId}`);
        else if (scope.clientId) accountConds.push(sql`a.client_id = ${scope.clientId}`);
        if (kw) accountConds.push(sql`(d.file_name ILIKE ${'%' + kw + '%'} OR COALESCE(d.parsed_text, '') ILIKE ${'%' + kw + '%'})`);
        const accountDocs = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT d.id, d.account_id, a.account_name, d.file_name, d.file_type, d.file_size, d.parse_status, d.parse_error,
                 d._created_at, COALESCE(d.parsed_text, '') AS parsed_text
          FROM account_documents d LEFT JOIN accounts a ON a.id = d.account_id
          ${accountConds.length ? sql`WHERE ${sql.join(accountConds, sql` AND `)}` : sql``}
          ORDER BY d._created_at DESC LIMIT 30
        `));
        const excerpt = (text: string): string | null => {
          if (!text) return null;
          if (!kw) return truncate(text, 160);
          const idx = text.indexOf(kw);
          if (idx < 0) return truncate(text, 160);
          return truncate(text.slice(Math.max(0, idx - 80), idx + 160), 240);
        };
        return {
          ok: true,
          data: {
            客户资料: clientDocs.map((d) => ({
              clientName: d.client_name ?? null, fileName: str(d.file_name), fileType: str(d.file_type),
              parseStatus: str(d.parse_status), parseError: str(d.parse_error) || null, excerpt: excerpt(String(d.parsed_text || '')), createdAt: fmtTime(d._created_at),
            })),
            账号资料: accountDocs.map((d) => ({
              accountName: d.account_name ?? null, fileName: str(d.file_name), fileType: str(d.file_type),
              parseStatus: str(d.parse_status), parseError: str(d.parse_error) || null, excerpt: excerpt(String(d.parsed_text || '')), createdAt: fmtTime(d._created_at),
            })),
            empty: clientDocs.length === 0 && accountDocs.length === 0 ? '暂无资料文件' : undefined,
            note: kw ? `已按关键词「${kw}」检索文件名与已解析文本` : undefined,
          },
          sources: [{ kind: 'business', label: '客户/账号资料文件', count: clientDocs.length + accountDocs.length }],
          jumpLinks: [
            ...(scope.clientId ? [{ label: '客户项目资料', path: `/clients/${scope.clientId}` }] : []),
            ...(scope.accountId ? [{ label: '账号资料文件', path: `/accounts/${scope.accountId}?tab=documents` }] : []),
          ],
        };
      },
    };
  }

  private toolGetOverview(): DomainTool {
    return {
      name: 'get_workbench_overview',
      label: '查询工作台总览',
      description: '查询工作台整体数据概况：客户项目数、账号数、选题各状态数量、脚本各状态数量、真实发布作品数（全部时间与本月）、人物志数量等。用于回答“整体情况/有多少”类问题。',
      parameters: this.obj({}),
      execute: async (_args, ctx) => {
        const denied = this.denyBasic(ctx);
        if (denied) return denied;
        const now = beijingNow();
        const month = resolveDateRange('本月')!;
        const counts = toRows<Record<string, unknown>>(await this.db.execute(sql`
          SELECT
            (SELECT count(*)::int FROM clients) AS clients,
            (SELECT count(*)::int FROM accounts) AS accounts,
            (SELECT count(*)::int FROM personas) AS personas,
            (SELECT count(*)::int FROM topics) AS topics,
            (SELECT count(*)::int FROM scripts) AS scripts,
            (SELECT count(*)::int FROM topics WHERE status = 'pending') AS topics_pending,
            (SELECT count(*)::int FROM topics WHERE status = 'approved') AS topics_approved,
            (SELECT count(*)::int FROM topics WHERE status = 'scripted') AS topics_scripted,
            (SELECT count(*)::int FROM scripts WHERE status = 'pending') AS scripts_pending,
            (SELECT count(*)::int FROM scripts WHERE status = 'approved') AS scripts_approved,
            (SELECT count(*)::int FROM scripts WHERE status = 'in_progress') AS scripts_in_progress,
            (SELECT count(*)::int FROM scripts WHERE status = 'published') AS scripts_published
        `))[0] ?? {};
        const allAccounts = toRows<{ id: string }>(await this.db.execute(sql`SELECT id FROM accounts`)).map((r) => r.id);
        const allStats = await this.computePublishStats({ accountIds: allAccounts, range: null });
        const monthStats = await this.computePublishStats({ accountIds: allAccounts, range: month });
        return {
          ok: true,
          data: {
            generatedAt: now.readable,
            timezone: 'Asia/Shanghai（北京时间）',
            客户项目数: Number(counts.clients ?? 0),
            账号数: Number(counts.accounts ?? 0),
            人物志数: Number(counts.personas ?? 0),
            选题: {
              总数: Number(counts.topics ?? 0),
              候选待处理: Number(counts.topics_pending ?? 0),
              已采用待写脚本: Number(counts.topics_approved ?? 0),
              已写脚本: Number(counts.topics_scripted ?? 0),
            },
            脚本: {
              总数: Number(counts.scripts ?? 0),
              已创作待审核: Number(counts.scripts_pending ?? 0),
              创作中: Number(counts.scripts_in_progress ?? 0),
              已创作完成定稿: Number(counts.scripts_approved ?? 0),
              已发布: Number(counts.scripts_published ?? 0),
            },
            真实发布: {
              全部时间作品数: allStats.works.length,
              本月作品数: monthStats.works.length,
              本月范围: `${month.from} 至 ${month.to}（${month.label}）`,
              全部平台发布次数: Object.values(allStats.platformCounts).reduce((a, b) => a + b, 0),
              本月平台发布次数: Object.values(monthStats.platformCounts).reduce((a, b) => a + b, 0),
              各平台全部发布次数: allStats.platformCounts,
              本月各平台发布次数: monthStats.platformCounts,
              失败任务数: allStats.taskQueueStats['发布失败'] ?? 0,
              演练任务数: allStats.drillCount,
            },
          },
          sources: [{ kind: 'business', label: '工作台业务数据总览' }],
          jumpLinks: [{ label: '数据仪表盘', path: '/dashboard' }],
        };
      },
    };
  }
}
