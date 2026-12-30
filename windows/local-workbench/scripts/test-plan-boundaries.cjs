// 第二阶段守卫（原“立项方案边界测试”替换版）：Prompt/context 接线与取消独立立项方案回归；不访问用户数据、数据库或真实外部提供方。
// - 独立立项方案已取消：相关模块/页面/API/共享类型不再存在，历史 plans 表与数据保留；
// - 选题/脚本创作依据统一为账号档案 + 客户资料 + 内容创作策略（仅 A 块）+ 双层合规；发布频率/时段/目标周期/发布节奏说明不进入创作提示词；
// - 保留去 AI 味约束与飞书彻底解耦守卫。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));

// 1. 已移除的独立立项方案前后端模块与入口
for (const gone of ['server/modules/plans', 'client/src/pages/plans', 'client/src/components/plan-document', 'client/src/api/plans.ts', 'dist/server/modules/plans', 'server/modules/plans/plans.service.ts']) {
  assert(!exists(gone), '独立立项方案代码应已删除: ' + gone);
}

// 2. 不再注册/导出 plans，取而代之的是档案合并待确认差异模块
const appMod = read('server/app.module.ts');
assert(!appMod.includes('PlansModule'), 'app.module 不再注册 PlansModule');
assert(appMod.includes('ProfileModule'), 'app.module 注册 ProfileModule');
const apiIndex = read('client/src/api/index.ts');
assert(!apiIndex.includes("'./plans'"), 'frontend api index 不再导出 plans');
assert(apiIndex.includes("export * as profile from './profile'"), 'frontend api index 导出 profile');
assert(exists('server/modules/profile/profile.service.ts') && exists('server/modules/profile/profile.controller.ts') && exists('client/src/api/profile.ts'), '档案合并服务/控制器/前端 API 存在');

// 3. 选题与脚本服务：不再依赖生效立项方案；提示词只注入内容创作策略 A 块（含阶段性重点），不注入排期类字段
const topicsSrc = read('server/modules/topics/topics.service.ts');
const scriptsSrc = read('server/modules/scripts/scripts.service.ts');
for (const [name, src] of [['topics.service.ts', topicsSrc], ['scripts.service.ts', scriptsSrc]]) {
  for (const banned of ['modules/plans', 'buildActivePlan', '生效立项方案', 'publishFrequency', 'publishTimeSlots', 'goalPeriod', 'publishRhythmNote']) {
    assert(!src.includes(banned), `${name} 不应包含 ${banned}`);
  }
  assert(src.includes('phaseFocus'), `${name} 应注入阶段性重点 phaseFocus`);
  for (const phrase of ['差异化特点与信任背书', '商业转化目标及引导方式', '出镜与配合边界', '竞争与趋势']) {
    assert(src.includes(phrase), `${name} 应注入账号档案字段：${phrase}`);
  }
}

// 4. 去 AI 味 / 质量约束仍然保留在脚本提示词中
for (const phrase of ['去AI味', '禁用词', '口语']) {
  assert(scriptsSrc.includes(phrase) || scriptsSrc.includes('去 AI 味') || scriptsSrc.includes('AI味'), 'scripts.service 应保留去AI味相关约束: ' + phrase);
}

// 5. 共享接口不再暴露迁移前 Plan/PlanConversation 类型，保留档案合并差异与账号新字段类型
const sharedSrc = read('shared/api.interface.ts');
assert(!/\binterface Plan\b/.test(sharedSrc), 'shared 不再定义 Plan');
assert(!/Plan(Conversation|Assistant|StreamEvent|Generate|ListResponse|SyncToAccount|ComplianceNotice|ExecutionReview|ContentSystem|AudiencePlatform|GoalBreakdown)/.test(sharedSrc), 'shared 不再暴露任何旧立项方案类型');
assert(!/\bstages\??:/.test(sharedSrc), 'shared Plan 不再暴露 stages');
assert(!/executionValidation|executionChain|metricBaseline|reviewCycle/.test(sharedSrc), 'shared 不再暴露旧第 11 章字段');
assert(sharedSrc.includes('export interface ProfilePendingDiff'), 'shared 保留待确认差异类型');
for (const field of ['differentiation', 'conversionGuide', 'appearanceBoundary', 'competitionTrend', 'platformStrategy', 'personaIds', 'primaryPersonaId', 'phaseFocus', 'goalPeriod', 'publishRhythmNote']) {
  assert(sharedSrc.includes(field), 'shared Account 类型应包含字段: ' + field);
}

// 6. 历史立项方案数据完整保留（不删表、不删数据结构）；迁移 021/022 与历史回填 SQL 存在
const schemaSrc = read('server/database/schema.ts');
assert(schemaSrc.includes('export const plans = pgTable("plans"'), '历史 plans 表结构保留');
assert(schemaSrc.includes('export const planConversationMessages = pgTable("plan_conversation_messages"'), '历史方案会话表结构保留');
assert(schemaSrc.includes('profileMigrationLog') && schemaSrc.includes('profilePendingDiffs') && schemaSrc.includes('personaAccountLinks'), '新增迁移日志/待确认差异/人物关联表结构存在');
assert(exists('server/database/migrations/021_merge_plans_into_profile.sql') && exists('server/database/migrations/022_persona_account_links.sql'), '迁移 021/022 文件存在');
assert(schemaSrc.includes('differentiation: text("differentiation")') && schemaSrc.includes('platformStrategy: text("platform_strategy")'), 'accounts 表新增 5 列定义存在');

// 7. 账号档案 / 客户项目 / 人物志页面与导航守卫
const layout = read('client/src/components/Layout.tsx');
assert(!layout.includes('/knowledge/personas'), '左侧导航已取消独立人物志入口');
assert(!layout.includes('人物志'), '左侧导航不再出现人物志文案');
const accPage = read('client/src/pages/accounts/AccountDetailPage.tsx');
assert(!accPage.includes('PlansWorkspace') && !accPage.includes('plansApi') && !accPage.includes('activeBasisPlan'), '账号详情页不再引用立项方案页面/接口');
assert(accPage.includes("['profile', 'strategy', 'documents', 'knowledge']"), '账号详情页仅保留 4 个标签页');
for (const phrase of ['差异化特点与信任背书', '关联人物志', '主要出镜', '历史立项方案合并差异待确认', '阶段性重点', '发布节奏说明']) {
  assert(accPage.includes(phrase), '账号详情页应包含: ' + phrase);
}
const clientPage = read('client/src/pages/clients/ClientDetailPage.tsx');
for (const phrase of ['人物志（该客户名下', '新建人物志', '历史立项方案合并差异待确认']) {
  assert(clientPage.includes(phrase), '客户详情页应包含: ' + phrase);
}
const personaPage = read('client/src/pages/knowledge/personas/PersonaDetailPage.tsx');
for (const phrase of ['所属客户项目', '主要出镜', 'primaryAccountId']) {
  assert(personaPage.includes(phrase), '人物志详情页应包含: ' + phrase);
}
const topicsPage = read('client/src/pages/topics/index.tsx');
assert(!topicsPage.includes('plansApi') && !topicsPage.includes('activeBasisPlan') && !topicsPage.includes('立项方案'), '选题页已去除立项方案提示与查询');
assert(topicsPage.includes('发布频率与发布时间不进入创作提示词'), '选题页明确提示排期规则不进入创作提示词');
assert(topicsPage.includes('自动读取账号档案') && topicsPage.includes('当前创作依据'), '选题页创作依据说明更新为账号档案与客户资料');

// 8. 飞书彻底解耦守卫（保留）
assert(!appMod.includes('FeishuConfigModule'), 'app.module 不引入 FeishuConfigModule');
for (const mod of ['server/modules/accounts/accounts.module.ts', 'server/modules/clients/clients.module.ts']) {
  assert(!read(mod).includes('FeishuConfigModule'), mod + ' 不引入 FeishuConfigModule');
}
for (const f of ['server/modules/accounts/accounts.service.ts', 'server/modules/clients/clients.service.ts', 'server/modules/accounts/accounts.controller.ts', 'server/modules/clients/clients.controller.ts']) {
  const t = read(f);
  for (const banned of ['FeishuApiService', 'syncKbToFeishu', 'sync-to-feishu', 'FeishuConfigModule', '@larksuiteoapi']) {
    assert(!t.includes(banned), f + ' 仍引用 ' + banned);
  }
}
assert(!exists('server/modules/feishu-config'), 'feishu 模块已剔出后端构建');
assert(!exists('client/src/pages/settings/feishu') && !exists('client/src/api/feishu-config.ts') && !exists('client/src/components/business-ui/user-profile'), 'frontend feishu 入口已删除');
const shellUI = read('client/src/pages/settings/index.tsx') + read('client/src/pages/accounts/AccountDetailPage.tsx');
assert(!/飞书|feishu|Feishu|kbSynced|syncKbToFeishu/.test(shellUI), 'settings/account 页面不再包含飞书 UI');

console.log('PASS: 独立立项方案模块/页面/接口/共享类型已移除；历史 plans 表与数据保留；选题与脚本提示词仅注入账号档案+客户资料+内容创作策略(A块含阶段性重点)+双层合规且不含排期字段；去AI味约束保留；4 标签页/人物志归属客户/待确认差异入口守卫通过；飞书解耦守卫保留。无真实 API/AI/数据写入。');
