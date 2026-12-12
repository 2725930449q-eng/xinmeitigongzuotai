# 审计问题修复记录（非 UI）

> 版本：v2.8.1（界面保持 v2.8.0 原样）
> 对应报告：`audit-2026-12/02-审查报告-v2.8.0.md` 的 A 部分（A-1 ~ A-15）
> 验证：服务端构建通过、客户端 tsc 通过、ESLint 0 error、`npm test` 3 个脚本 PASS、冒烟接口正常

## 一、修复清单

| 编号 | 问题 | 状态 | 关键改动 |
|---|---|---|---|
| A-1 | 回收无心跳导致重复发布 | ✅ 已修 | claim 写 started_at/attempts；代理每 30s 上报 running 心跳；回收阈值 3→2 分钟 |
| A-2 | clearLoginSession 路径穿越 + 命令注入 | ✅ 已修 | UUID/平台白名单；断言删除路径在 browser_profiles 内；PowerShell 改为 argv 传参 |
| A-3 | 抖音未确认结果当成功 | ✅ 已修 | 未核对到标题返回 None → 失败并提示人工核对，不自动重试 |
| A-4 | 鉴权与监听矛盾 | ✅ 已修 | 新增全局 LocalOnlyGuard：仅回环可访问，/openapi/* 走令牌，/api/health 放行 |
| A-5 | 状态跃迁无校验、多写无事务 | ✅ 已修 | updateResult 增加跃迁白名单；retry/cancel/remove 改为事务 |
| A-6 | Timeout 自动重排、云端回写失败仅日志 | ✅ 已修 | 超时不再自动重试；云端回写失败重试 3 次并升级日志级别 |
| A-7 | 迁移无事务 + 004 重号 | ✅ 已修 | 每个迁移与记录同事务；004_guest_publish → 016_guest_publish |
| A-8 | 热点接口校验/时区/计数竞态 | 🟡 大部分修复 | 日期/天数/条数校验；stats 改北京时间；指标按平台过滤；items 用 xmax 计数；迁移 017 把 captured_at 设为 NOT NULL |
| A-9 | CORS 白名单写死端口 / window.confirm | ✅ 已修 | 按 hostname 允许任意回环端口；确认框改应用内弹窗 |
| A-10 | 备份失败继续升级、回滚不恢复数据库 | ✅ 已修 | 备份失败中止；失败时用备份 psql 恢复 |
| A-11 | 前端 pageSize 100 截断 | 🟡 部分修复（已回退 500） | 雷达失败不再静默。曾把 18 个文件改成 500，但后端 DTO `@Max(100)` 导致列表接口 400、页面显示空——已回退为 100；完整分页建议下版前后端一起做 |
| A-12 | AI 返回原文进日志 | ✅ 已修 | 日志只记长度与 40 字摘要 |
| A-13 | 令牌明文 / PG trust | 🟡 部分修复 | Windows icacls 收紧到当前用户、POSIX 600；PG 仍为本机 trust（仅监听 127.0.0.1） |
| A-14 | lint 报错 / 缺依赖 / 无统一测试 | ✅ 已修 | 补 multer、@napi-rs/canvas；`npm test` 统一入口；ESLint 0 error |
| A-15 | 双锁文件、依赖未钉版本、无安全头 | ✅ 已修 | 删 pnpm-lock.yaml；playwright 钉 1.65.0；加安全响应头；大文件拆分等 P3 未动 |

## 二、每项怎么验证

```text
A-1  代理执行任务期间，任务行 updated_at 每 30 秒刷新；2 分钟内无心跳才会被回收
A-2  传入非法 accountId/platform 返回 400；删除目录永远落在 browser_profiles 内
A-3  抖音管理页找不到新作品标题时任务状态为失败，原因含「请人工核对」
A-4  非回环来源访问除 /openapi、/api/health 外的接口返回 403
A-5  已取消任务再上报 success 会被拒绝；重试/删除为原子操作
A-6  日志类错误不再自动重排；云端回写失败能看到重试与最终错误
A-7  迁移失败时 schema_migrations 不落记录，数据库回滚
A-8  非法 date/days/limit 返回 400；跨平台同 externalId 不会串指标
A-9  端口自动避让后前端仍能调用；确认操作弹应用内对话框
A-10 备份目录没权限时升级直接中止并提示
A-11 列表数据超过 100 条时不再只显示前 100 条
A-12 解析失败日志不含 AI 原文
A-13 data/hot-collector-token.txt 仅当前用户可读
A-14 npm test / eslint 全绿
A-15 响应头包含 X-Content-Type-Options / X-Frame-Options / Referrer-Policy
```

## 三、本轮实测结果

```text
服务端构建           通过
客户端 tsc --noEmit  通过
ESLint               0 error
npm test             plan-boundaries / ai-settings / ai-contracts 全部 PASS
/api/health          {"ok":true,"version":"2.8.1"}
安全响应头            X-Content-Type-Options、X-Frame-Options、Referrer-Policy 均在
非法任务体           400
采集接口无令牌       401
迁移                 017_hot_archive_captured_at 已应用（schema_migrations 18 条）
队列页面             10 行数据正常渲染，无 JS 报错
```

## 四、明确没做的（避免误解）

```text
1. 界面没有任何改动，仍是 v2.8.0 原样（UI 改版已回退）。
2. A-11 完整服务端分页：需要前端 42 处调用 + 后端列表接口一起改，工作量大，
   本轮只把兜底条数提高到 500 并加了雷达错误提示。
3. A-13 PostgreSQL 便携版仍是本机 trust 认证；因只监听 127.0.0.1，
   风险可控，改密码认证会影响便携版首次启动体验。
4. 审查报告 B 部分建议、C 结论、D 界面方案未执行；大文件拆分、
   76 处 sleep、日志滚动等 P3 项未动。
```

## 五、B 部分建议的落地情况

| 建议 | 状态 | 说明 |
|---|---|---|
| B-1 心跳 + needs_review | 🟡 部分 | 心跳已加；未确认结果用「失败 + 人工核对原因」上报，未新增独立 status |
| B-2 参数白名单/路径断言 | ✅ 已做 | 同 A-2 |
| B-3 正向证据才算成功 | ✅ 已做 | 同 A-3 |
| B-4 全局 Guard | ✅ 已做 | 同 A-4；远程采集端口未拆 |
| B-5 条件更新 + 事务 | ✅ 已做 | 同 A-5 |
| B-6 迁移事务 + checksum | ✅ 已做 | 每个迁移一个事务；schema_migrations 新增 checksum，内容被改动时告警 |
| B-7 ON CONFLICT RETURNING + 北京时间 | ✅ 已做 | 同 A-8 |
| B-8 备份失败中止 | ✅ 已做 | 同 A-10；便携版整包替换未改 |
| B-9 雷达错误 + ErrorBoundary | ✅ 已做 | 雷达失败提示；新增路由级 ErrorBoundary，单页崩溃不再白屏 |
| B-10 依赖/lint/npm test | ✅ 已做 | 另加 `npm run release:check` 一键发版检查 |
| B-11 双平台单份源码 | ❌ 未做 | 工作量大（L），本轮不动 |
| B-12 拆分超大文件 | ❌ 未做 | 工作量大（L），本轮不动 |

## 六、额外修复

- 非法 UUID 路径参数原来会返回 500，现在统一归为 404（drizzle 的 cause.code 也会识别）
- 同步脚本误把 Windows 专用 `boot.ps1 / watchdog*.ps1` 带进 Mac 包的问题已修正，Mac 包不再包含这些文件

## 七、v2.8.1 回归修复（2026-12-12）

**现象**：升级后客户信息、方案制作、内容规划页面显示为空。

**原因**：A-11 把前端 18 个文件的 `pageSize` 从 100 改成 500，但后端
accounts/clients/plans/planning/tasks 等 DTO 都是 `@Max(100)`，请求被校验拒绝（HTTP 400），
前端拿不到数据就渲染成空列表。**数据库数据未丢失**。

**修复**：前端 `pageSize` 全部回退为 100，重新构建前端，接口恢复 200，页面数据恢复。

**数据核对**（修复后直接查库）：
clients 2、accounts 4、plans 4、planning_documents 4、publish_items 26、topics 109、scripts 25。
