# 良策 AI 工作台：单人本地工作副本

此目录是独立工作副本。原始豆包项目、原始 ZIP、cloud-workbench 基线和 D 盘原始发布器不在修改范围内。

## 日常启动（当前这台电脑）

双击 [start-local.cmd](./start-local.cmd)，保持窗口打开，再访问 http://127.0.0.1:8080 。

也可以在本目录执行：

```text
node scripts/dev-local-only.js
```

该入口：

1. 读取环境变量、本机环境文件，不改写凭证。
2. 检查 loopback PostgreSQL 和 18 张必需表。
3. 如果数据库未运行，仅尝试启动已经初始化好的本机集群；不安装软件、不初始化或清空集群。
4. 不自动推送、删除或修改数据库表结构。
5. 编译后端，直接启动 Nest 后端及 Vite 前端。
6. 前端固定 8080，后端默认 3000；端口冲突会报错，不悄悄换端口。

重复打开会遇到端口占用，应使用已有工作台窗口，不要反复启动。Ctrl+C 结束工作台；数据库独立运行状态取决于 Windows 进程和控制台，不能承诺关闭窗口后数据库一定持续运行，下次入口会重新检查。

只检查数据库，不启动工作台或数据库：

```text
start-local.cmd --check
```

本机 PostgreSQL 默认程序路径为 `C:\Program Files\PostgreSQL\17\bin`，可用 `LOCAL_PG_BIN` 指定其他已安装位置。自动启动仅使用本副本下已存在的集群，未找到时明确报错，不会自动重建。

## 本地化范围

- 后端改用本地 PostgreSQL、文件服务和 AI 适配，业务接口不再要求妙搭登录。
- 普通业务数据保存在本机数据库，不要求连接飞书。
- 文件保存为本地附件；飞书连接是可选外部能力。
- 前端已补齐 QueryClient、主题 Provider、本地 HTTP 及本地用户信息。
- Tailwind 使用 WASI，并补上内存源码扫描，避免当前 Windows 环境扫描为空导致布局样式丢失。
- 本地启动跳过妙搭 env pull、skills sync、云端 action-plugin 初始化。
- 本地 Python 发布代理保留，默认连接 http://127.0.0.1:3000 。
- 不做多人 SaaS、云端部署或云端发布。

## AI 配置

打开 http://127.0.0.1:8080/settings/ai 。填写地址、模型和密钥，保存后测试。

- 本地配置优先于环境变量中的 AI 配置，新请求立即生效。
- 完整密钥不通过配置读取接口回显，不持久化到浏览器 localStorage。
- 密钥由本机文件保存，不是加密保险箱；不要分享运行数据和含凭据的备份。
- 图片识别和联网搜索未纳入本轮接通验收。
- 专用结构化提示词与字段校验已覆盖方案整理、知识库、选题、复盘。

详见 [AI 设置说明](./docs/AI_SETTINGS.md)。

## 已完成的验证与限制

- 前后端类型检查、Nest 编译、Vite 生产构建通过。
- 运行中基础接口及 AI 配置接口 HTTP 检查通过。
- AI 配置和结构化响应的模拟回归通过；不等于真实模型业务输出验收。
- PostgreSQL 临时表 + 真实 Nest HTTP + 真实 Python 客户端验证任务传输，通过后回滚；没有真实上传或发布。
- 启动前检查的环境变量优先级、本机地址限制、只读 SQL、缺表报错和模拟重启分支测试通过；实际双击入口的检查模式通过。
- 浏览器自动化在 Temp 创建目录返回 EPERM，尚未完成页面视觉和交互自动验收。
- 当前真实 API Key 未配置；真实 AI 链路、平台扫码和发布、效果数据、失败恢复、流程衔接仍未全量验收。

发布验证详见 [本地队列隔离测试](./docs/LOCAL_PUBLISH_TEST.md)。

## 常用回归命令

```text
node node_modules/@nestjs/cli/bin/nest.js build
node node_modules/typescript/bin/tsc --noEmit --project tsconfig.app.json
node scripts/test-ai-settings.cjs
node scripts/test-ai-contracts.cjs
node scripts/test-local-readiness.cjs
node scripts/test-queue-isolated.cjs
```

最后一项需要本机 PostgreSQL 和发布代理虚拟环境；只使用临时表和本地测试接口，不启动浏览器或发布器。

## 数据保护

运行数据目录已加入 Git 忽略规则，但忽略规则不等于加密或备份。不要分享数据库目录、AI 密钥、本地环境文件、代理配置和浏览器登录资料。不要在已有业务数据库上随意执行 schema push 或重置操作。
