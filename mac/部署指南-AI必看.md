# 部署指南（AI 必看）· 良策新媒体工作台 v2.8.1 · macOS

> 这份文件是给 **AI 助手 / 技术同学** 看的操作手册。
> 用户只需要说一句：「把这个文件夹解压后按里面的 `部署指南-AI必看.md` 帮我装好」。
>
> **一句话版本**（如果你只记一件事）：
> 把文件夹放到 `~/良策新媒体工作台`，在该目录执行 `bash scripts-mac/bootstrap.sh`，等到打印「部署完成，工作台已启动」，再用 `bash scripts-mac/doctor.sh --after` 验收，最后一行必须是 `结果：PASS`。

---

## 0. 先看这三条铁律

| 铁律 | 说明 |
|---|---|
| **不要放在「文档 / 桌面 / 下载」里部署** | macOS 隐私保护会让后台守护进程读不到文件，表现为「装完了，但以后双击图标打不开」。bootstrap 会自动迁移，但 AI 应直接放到家目录。 |
| **不要删 `local-workbench/data/`** | 里面是数据库集群、上传素材、AI 密钥、账号登录态。删了等于清空用户全部数据。 |
| **不要用 `npm run dev` / `start-all.sh` 之类开发脚本** | 这个包只有一个正式形态：单端口 `3000`（页面和接口同一个进程）。开发脚本是旧版遗留，不在包内。 |

---

## 1. 这个包是什么

```text
良策新媒体工作台-v2.8.1-Mac/
├── 部署指南-AI必看.md        ← 本文件（AI 照这个执行）
├── MAC-使用说明.md           ← 给最终用户看的简版说明
├── 一键部署.command          ← 人双击用；AI 用命令行，不要双击
├── 启动工作台.command / 停止工作台.command
├── scripts-mac/              ← 部署与运维脚本（唯一入口 bootstrap.sh）
├── local-workbench/          ← 主程序（NestJS + React，已带 dist 构建产物）
├── local-agent-working/      ← 发布代理（Python + Playwright，可选组件）
└── .runtime/pg/              ← 随包 PostgreSQL 17（通用二进制，Intel/Apple 芯片都能跑）
```

运行形态：**单进程、单端口**，`http://127.0.0.1:3000` 同时提供页面与接口，只监听本机，不对公网开放。
数据库用包内自带的 PostgreSQL 17，**不需要 Homebrew、不需要系统装 PostgreSQL**。

---

## 2. 部署前置条件

| 项目 | 要求 | 说明 |
|---|---|---|
| 系统 | macOS 12 或更高 | Intel / Apple 芯片都可以 |
| 网络 | 需要联网 | 首次要装约 600MB 依赖；没有 Node 时还要下 50MB 运行时 |
| Node | 有则用，没有自动下载 | 需要 22+，低于 22 会自动切到包内下载版 |
| Python3 | 可选 | 有才装发布代理（自动发布用），没有不影响主功能 |
| Google Chrome | 强烈建议 | 扫码登录抖音/视频号、自动发布必须用它 |
| 端口 | 3000、5432 空闲 | 被占用时用 `WB_APP_PORT` / `WB_PG_PORT` 换端口 |

不需要 Xcode 命令行工具、不需要 Homebrew、不需要手动建库。

---

## 3. 标准部署流程（照抄执行，别跳步）

### 第 1 步：放到家目录

```bash
# 假设压缩包解压后得到 ~/Downloads/良策新媒体工作台-v2.8.1-Mac
mv ~/Downloads/良策新媒体工作台-v2.8.1-Mac "$HOME/良策新媒体工作台"
cd "$HOME/良策新媒体工作台"
```

- 目标目录**已存在**（升级场景）时，不要直接覆盖成新版目录：先按第 8 节「升级」处理。
- 路径里避免空格；中文可以（部署脚本已适配）。
- 如果压缩包是用户手动解压的、被系统打了隔离标记，先执行一次：

```bash
xattr -dr com.apple.quarantine "$HOME/良策新媒体工作台" 2>/dev/null || true
```

### 第 2 步：执行一键部署

```bash
cd "$HOME/良策新媒体工作台"
bash scripts-mac/bootstrap.sh
```

无人值守 / 不想弹浏览器时（推荐 AI 用这个）：

```bash
WB_NO_BROWSER=1 bash scripts-mac/bootstrap.sh
```

换端口的写法（3000 或 5432 被别的程序占用时）：

```bash
WB_APP_PORT=3100 WB_PG_PORT=5433 WB_NO_BROWSER=1 bash scripts-mac/bootstrap.sh
```

预期耗时：**3–10 分钟**（主要花在 npm 依赖上，走 npmmirror 镜像）。脚本可重复执行，已完成的步骤会跳过，不会破坏已有数据。

脚本会依次做 7 件事：

```text
1/7 检查系统（macOS 版本、CPU 架构；在受保护目录会自动迁移到家目录）
2/7 准备 Node（复用本机 22+，否则下载包内运行时）
3/7 初始化并启动随包 PostgreSQL（随机密码，写入 .env.local 与 data/.dbpass）
4/7 写入 local-workbench/.env.local（已存在则只补缺失项，不覆盖用户配置）
5/7 安装生产依赖（npm ci --omit=dev，镜像失败自动切官方源）
6/7 建业务库 + 跑数据库结构迁移
7/7 生成桌面图标与后台守护 app，启动服务，自检接口与首页
```

### 第 3 步：等它打印完成

成功时最后是：

```text
==============================================
  部署完成，工作台已启动
==============================================

  访问地址：http://127.0.0.1:3000
  以后使用：双击桌面上的「良策新媒体工作台」
```

失败时会打印「部署完成，但服务没有正常启动」并给出日志路径，按第 6 节排查。

### 第 4 步：验收（必须做）

```bash
cd "$HOME/良策新媒体工作台"
bash scripts-mac/doctor.sh --after
```

必须看到最后一行：

```text
结果：PASS
```

再单独确认版本：

```bash
curl -s http://127.0.0.1:3000/api/health
# 期望：{"ok":true,"service":"liangce-workbench","version":"2.8.1",...}

curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/
# 期望：200
```

### 第 5 步：交给用户（配置类动作由人来做）

```text
1. 打开 http://127.0.0.1:3000
2. 设置 → AI 接口配置：填 DeepSeek API Key → 保存 → 测试连接
3. 基础数据：建客户、建账号
4. 发布页扫码登录抖音 / 视频号（需要本机 Chrome）
```

**不要替用户填密钥**：让用户自己给，或明确授权后再写入。

---

## 4. AI 执行清单（勾完再回话）

```text
[ ] 解压/移动到家目录，路径不含空格，不在 Documents / Desktop / Downloads 下
[ ] 确认 .runtime/pg/bin/postgres 存在且可执行（chmod +x 若丢失）
[ ] 执行 WB_NO_BROWSER=1 bash scripts-mac/bootstrap.sh，等待退出码 0
[ ] curl /api/health 返回 ok:true 且 version 为 2.8.1
[ ] curl / 返回 200
[ ] bash scripts-mac/doctor.sh --after 最后一行是「结果：PASS」
[ ] 存在 ~/Desktop/良策新媒体工作台.app 与 ~/Applications/良策新媒体工作台服务.app
[ ] 没有改动 local-workbench/data/、没有覆盖 .env.local 里的用户配置
[ ] 把「访问地址 + 数据位置 + 出问题先跑哪条命令」告诉用户
```

---

## 5. 部署完成后是什么样

```text
页面         http://127.0.0.1:3000          （只监听 127.0.0.1）
接口         http://127.0.0.1:3000/api/health
数据库       127.0.0.1:5432  （用户 liangce，库 liangce_workbench，密码在 data/.dbpass）
数据目录     local-workbench/data/          （postgres 集群 + uploads 素材 + ai-settings.json）
桌面图标     ~/Desktop/良策新媒体工作台.app        （双击 = 确保服务在跑 → 开 Chrome → 退出）
后台守护     ~/Applications/良策新媒体工作台服务.app （LSUIElement 常驻，掉线 60 秒内自动拉起）
日志         local-workbench/logs/workbench-supervisor.log
             local-workbench/logs/postgres.log
             logs/bootstrap 阶段的 npm-install.log / migrations.log / start.log
```

两个 app 的分工（不要合并、不要删）：

- **服务.app**：常驻后台，负责「数据库在跑 + 服务在跑」，服务挂了自动重启。
- **桌面启动器**：只在双击时活几秒，确保服务就绪后打开 Chrome，然后自己退出。

开机自启：系统设置 → 通用 → 登录项 → 添加「良策新媒体工作台服务.app」。**不要用 launchd 装到「文档」目录下的副本**，会被系统拦截。

---

## 6. 常见失败与处理（按报错对号入座）

| 现象 | 原因 | 处理 |
|---|---|---|
| 提示「检测到程序在受系统保护的位置」 | 放在 Documents/Desktop/Downloads | 让脚本自动迁移；迁移后**重新 cd 到新目录**再继续 |
| `Node 下载失败` | 网络不通 | 本机装 Node 22+ 后重跑；或手动下载 node 压缩包放到 `.runtime/` 再重跑 |
| 依赖安装失败（`logs/npm-install.log`） | 镜像/代理 | `cd local-workbench && npm ci --omit=dev --registry=https://registry.npmmirror.com`，仍失败换官方源 |
| `数据库初始化失败` | locale 不支持 | 脚本已自动回退 `--locale=C`；仍失败看 `logs/initdb.log` |
| `数据库启动失败` / `Address already in use` | 5432 被占用 | `WB_PG_PORT=5433 bash scripts-mac/bootstrap.sh` |
| 服务起不来（`logs/start.log`） | 3000 被占用 / 依赖缺失 | 先 `bash scripts-mac/prod-stop.sh`，再换 `WB_APP_PORT=3100` 重跑 |
| 接口通但首页 500 | 空库首启偶发 | `bash scripts-mac/prod-start.sh` 再试；bootstrap 已内置一次自动重启 |
| 图标双击没反应 | 服务 app 没被拉起 | `open -a "$HOME/Applications/良策新媒体工作台服务.app"`；仍不行看 `~/Library/Logs/liangce-workbench.log` |
| 双击 .command 提示「无法验证开发者」 | 系统隔离标记 | 右键 → 打开；或 `xattr -dr com.apple.quarantine "$HOME/良策新媒体工作台"` |
| 自动发布不可用 | 没装 Python / Playwright | 装 python3 后重跑 bootstrap；或 `local-agent-working/venv/bin/python3 -m pip install -r local-agent-working/requirements.txt` |

排错时优先把这三个文件的内容拿出来看（不要凭猜）：

```text
logs/start.log
local-workbench/logs/workbench-supervisor.log
local-workbench/logs/postgres.log
```

---

## 7. 常用运维命令

```bash
cd "$HOME/良策新媒体工作台"

bash scripts-mac/status.sh        # 看数据库 / 守护 / 接口 / 页面 / 图标状态
bash scripts-mac/doctor.sh --after# 验收体检（最后一行 PASS/FAIL）
bash scripts-mac/prod-start.sh    # 启动（幂等，已在跑就跳过）
bash scripts-mac/prod-stop.sh     # 全部停止（守护、服务、代理、数据库）
bash scripts-mac/make-apps.sh     # 重建桌面图标与后台守护 app
bash scripts-mac/bootstrap.sh     # 重跑部署（幂等，不动已有数据）
```

日志实时看：

```bash
tail -f local-workbench/logs/workbench-supervisor.log
```

---

## 8. 升级到新版本（保留数据）

```bash
cd "$HOME/良策新媒体工作台"

# 1) 先备份（推荐）
bash scripts-mac/prod-stop.sh
tar -czf "$HOME/良策工作台备份-$(date +%Y%m%d-%H%M).tar.gz" \
  local-workbench/data local-workbench/.env.local 2>/dev/null

# 2) 用新版程序文件覆盖，但保留这三样：
#    local-workbench/data/   （数据库 + 素材 + 密钥）
#    local-workbench/.env.local（端口、数据库连接、用户配置）
#    local-agent-working/venv/（发布代理环境，可留可删）

# 3) 重跑部署（会自动跑数据库结构迁移）
bash scripts-mac/bootstrap.sh

# 4) 验收
bash scripts-mac/doctor.sh --after
```

跨大版本（例如 v2.3.9 → v2.8.1）时，迁移脚本会自动补齐表结构，**不会删用户数据**；升级前务必先做第 1 步的备份。

---

## 9. 彻底卸载

```bash
cd "$HOME/良策新媒体工作台"
bash scripts-mac/prod-stop.sh

# 删图标与守护
rm -rf "$HOME/Desktop/良策新媒体工作台.app" \
       "$HOME/Applications/良策新媒体工作台服务.app" \
       "$HOME/Library/Logs/liangce-workbench.log" \
       "$HOME/Library/Logs/liangce-service.pid"

# 删程序与数据（确认不再需要数据才执行！）
rm -rf "$HOME/良策新媒体工作台"
```

如果只要重装、不要清数据：保留 `local-workbench/data/` 与 `.env.local`，只替换程序文件后重跑 bootstrap。

---

## 10. 绝对不要做的事

```text
✗ 不要 rm -rf local-workbench/data         （= 清空客户、账号、发布记录、密钥）
✗ 不要覆盖或删除 .env.local                （数据库密码在里面，删了连不上旧库）
✗ 不要把 DATABASE_URL 改成远程库            （本包只支持随包本地库）
✗ 不要把 3000 绑定到 0.0.0.0 / 暴露公网
✗ 不要 npm run dev、不要用 start-all.sh 等旧脚本（本包没有，出现即说明拿错了包）
✗ 不要 pkill -f node、pkill -f postgres 这类全局杀进程（会误杀用户其他程序）
✗ 不要在用户没同意时点发布、扫码登录、外发内容
✗ 不要把 data/ai-settings.json、.env.local、data/.dbpass 发到群里或提交 Git
```

---

## 11. 交付话术（可直接抄给用户）

```text
装好了，访问地址：http://127.0.0.1:3000
以后使用：双击桌面上的「良策新媒体工作台」图标（服务没跑它会自动拉起）

数据在：<安装目录>/local-workbench/data（备份就复制这个目录，先停服务）
出问题先跑：cd <安装目录> && bash scripts-mac/doctor.sh --after，把输出发我
```
