# AI 助手部署协议 · macOS 版

这份文件是给 AI 助手（Claude / ChatGPT / DeepSeek / 本地 Agent）看的。
人只需要把整个文件夹交给 AI，说一句：「按 AI-DEPLOY.md 帮我部署」。

---

## 0. 目标与验收标准

目标：在这台 Mac 上把「良策新媒体工作台」跑起来，浏览器打开 `http://127.0.0.1:8080` 可用。

验收必须同时满足：

```bash
curl -fsS http://127.0.0.1:3000/api/health   # 返回 JSON，不报错
curl -fsS -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/   # 200
pgrep -f local_agent.py                      # 有 PID
```

以及浏览器打开 `http://127.0.0.1:8080` 能看到左侧「良策新媒体工作台」导航。

---

## 1. 前置条件（缺什么装什么）

| 依赖 | 要求 | 缺失时的命令 |
|---|---|---|
| macOS | 13+ | — |
| Xcode 命令行工具 | 必须（编译原生模块） | `xcode-select --install` |
| Homebrew | 必须 | `/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"` |
| Node.js | 20+ | `brew install node` |
| Python | 3.10+ | `brew install python@3.12` |
| Google Chrome | 必须（发布自动化） | `brew install --cask google-chrome` |
| PostgreSQL | 17，脚本会自动装 | `brew install postgresql@17 && brew services start postgresql@17` |

先跑一次体检，按输出的 ✗ 项处理：

```bash
cd <解压目录>
bash scripts-mac/doctor.sh
```

`doctor.sh` 退出码为 0 才能继续。

---

## 2. 标准部署流程（按顺序执行，不要跳步）

### 第 1 步：一键部署

```bash
cd <解压目录>
bash scripts-mac/deploy.sh
```

这一步会：环境自检 → 建数据库和 `.env.local` → `npm install` → 构建 → 建 Python venv → 启动前后端和发布代理 → 启动后验收。

首次执行大约 5–15 分钟（取决于网络）。**不要中断**。

成功时最后会打印：

```text
部署完成
  工作台   http://127.0.0.1:8080
  后端     http://127.0.0.1:3000
```

若中途失败，跳到第 5 节「失败处理」。

### 第 2 步：配置 AI 密钥（必需）

部署不会携带任何密钥。先问用户要 DeepSeek API Key，然后二选一：

方式 A（推荐，命令行写入）：

```bash
bash scripts-mac/configure-ai.sh sk-用户提供的key deepseek-flash
bash scripts-mac/stop-all.sh && bash scripts-mac/start-all.sh
```

方式 B（界面填写）：

```text
打开 http://127.0.0.1:8080 → 设置 → AI 接口配置 →
API 基础地址 https://api.deepseek.com
模型名称     deepseek-flash
API Key     粘贴
点「保存配置」，再点「测试连接」
```

验收：点「测试连接」返回成功。

### 第 3 步：可选能力（用户需要才配）

```text
豆包转写（长录音 + 说话人分离）：
  设置 → AI 接口配置 → 转写服务
  需要：豆包语音 API Key、资源 ID（volc.seedasr.auc）
        TOS：Access Key ID / Secret / Bucket / Region / Endpoint

发布自动化登录：
  发布 → 账号登录态 → 扫码登录抖音 / 视频号
  必须是真 Chrome，且这台机器要保持登录态
```

### 第 4 步：最终验收

```bash
bash scripts-mac/doctor.sh --after
```

全部 ✓ 即部署完成。把工作台地址交给用户。

---

## 3. 不要做的事

```text
不要删除或覆盖 local-workbench/data/        （数据库、上传文件、密钥都在这）
不要把 data/ai-settings.json 或 .env.local 提交到 Git、发到群里
不要改 DATABASE_URL 指向远程库
不要把 3000 / 8080 暴露到公网
不要执行 npm run dev 来"试试"，正式运行用 scripts-mac/start-all.sh
不要在用户没同意时点发布、扫码外发内容
```

---

## 4. 常用命令

```bash
bash scripts-mac/status.sh              # 看进程与端口
bash scripts-mac/stop-all.sh            # 停止
bash scripts-mac/start-all.sh           # 启动
bash scripts-mac/doctor.sh --after      # 启动后体检
bash scripts-mac/install-autostart.sh   # 开机自启
bash scripts-mac/uninstall-autostart.sh # 取消自启
```

日志：

```text
local-workbench/logs/workbench-supervisor.log   后端 + 前端构建
local-agent-working/logs/agent-supervisor.log   发布代理
```

---

## 5. 失败处理

### 5.1 `doctor.sh` 报缺少 Xcode 命令行工具

```bash
xcode-select --install
# 弹窗点安装，装完重跑
```

### 5.2 `npm install` 失败

```bash
cd local-workbench
rm -rf node_modules
npm install --no-audit --no-fund
```

如果报原生模块（rolldown / lightningcss / canvas）加载失败：

```bash
node -v          # 必须 20+
npm rebuild
```

### 5.3 PostgreSQL 起不来

```bash
brew services restart postgresql@17
pg_isready -h 127.0.0.1 -p 5432
# 仍失败：
tail -n 50 "$(brew --prefix)/var/log/postgresql@17.log"
```

### 5.4 服务启动后 3000/8080 没响应

```bash
tail -n 100 local-workbench/logs/workbench-supervisor.log
```

常见原因：

```text
端口被占用 → lsof -nP -iTCP:3000 -sTCP:LISTEN   （同理 8080），杀掉旧进程
.env.local 缺失或 DATABASE_URL 错 → 重新 bash scripts-mac/setup.sh
构建失败 → cd local-workbench && npm run build 看报错
```

### 5.5 发布代理起不来

```bash
tail -n 80 local-agent-working/logs/agent-supervisor.log
local-agent-working/venv/bin/python3 -V
local-agent-working/venv/bin/python3 -m pip install -r local-agent-working/requirements.txt
```

Chrome 路径必须是 `/Applications/Google Chrome.app`。

### 5.6 想彻底重来（会保留数据）

```bash
bash scripts-mac/stop-all.sh
cd local-workbench && rm -rf node_modules dist && npm install && npm run build
cd ../local-agent-working && rm -rf venv && python3 -m venv venv && venv/bin/pip install -r requirements.txt
cd .. && bash scripts-mac/start-all.sh
```

**不要删 `local-workbench/data/`**，那里面是用户的数据库、上传文件、密钥。

---

## 6. 交接给用户时要说的话

```text
1. 地址：http://127.0.0.1:8080（本机访问，不对外）
2. 数据位置：<解压目录>/local-workbench/data
3. 备份方式：停止服务后，把整个 data 目录复制一份
4. 升级方式：覆盖程序文件，保留 data 目录，重新 npm install && npm run build
5. 出问题先跑：bash scripts-mac/doctor.sh --after，把输出发给 AI
```
