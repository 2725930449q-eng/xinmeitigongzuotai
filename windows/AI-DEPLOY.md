# AI 助手部署协议 · Windows 版

这份文件给 AI 助手看。人把整个文件夹交给 AI，说一句：
「按 AI-DEPLOY.md 帮我部署 Windows 版」。

---

## 0. 目标与验收

目标：本机装好并启动，浏览器打开 `http://127.0.0.1:8080` 可用。

验收（三条都必须通过）：

```powershell
(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:3000/api/health).StatusCode   # 200
(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8080/).StatusCode             # 200
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*local_agent.py*" }  # 有结果
```

---

## 1. 前置条件

| 依赖 | 要求 | 安装命令 |
|---|---|---|
| Windows | 10 / 11 x64 | — |
| Node.js | 20+ | `winget install OpenJS.NodeJS.LTS` |
| Python | 3.10+ | `winget install Python.Python.3.12` |
| PostgreSQL | 17 | `winget install PostgreSQL.PostgreSQL.17` |
| Google Chrome | 发布自动化必须 | `winget install Google.Chrome` |

先跑体检：

```powershell
cd <解压目录>
powershell -ExecutionPolicy Bypass -File scripts-win\doctor.ps1
```

退出码 0 才继续。

> 安装 winget 包可能需要管理员权限；如果 AI 没有权限，把命令交给用户执行。

---

## 2. 标准部署流程

### 第 1 步：问用户要 PostgreSQL 密码

安装脚本要连本机 PostgreSQL，**必须问用户** `postgres` 用户的密码，不要猜。

### 第 2 步：一键部署（带密码）

```powershell
cd <解压目录>
powershell -ExecutionPolicy Bypass -File scripts-win\deploy.ps1 -PgPassword "用户给的密码"
```

会依次做：

```text
环境检查 → 建库 → 写 .env.local → npm install → 构建 → Python venv → 启动 → 启动后验收
```

首次 5–15 分钟，不要中断。成功时打印：

```text
部署完成
  工作台   http://127.0.0.1:8080
  后端     http://127.0.0.1:3000
```

### 第 3 步：配置 AI 密钥（必需）

问用户要 DeepSeek API Key，二选一：

```powershell
# 方式 A：命令行
powershell -ExecutionPolicy Bypass -File scripts-win\configure-ai.ps1 -ApiKey "sk-用户给的"
powershell -ExecutionPolicy Bypass -File scripts-win\stop-all.ps1
powershell -ExecutionPolicy Bypass -File scripts-win\start-all.ps1
```

方式 B：界面 `设置 → AI 接口配置`，填完点「保存配置」→「测试连接」。

验收：测试连接成功。

### 第 4 步（可选）：豆包转写

界面 `设置 → AI 接口配置 → 转写服务`：

```text
豆包语音 API Key + 资源 ID（volc.seedasr.auc）
TOS：Access Key ID / Secret / Bucket / Region / Endpoint
```

### 第 5 步：最终验收

```powershell
powershell -ExecutionPolicy Bypass -File scripts-win\doctor.ps1 -After
```

全部 `[OK]`，把地址交给用户。

---

## 3. 不要做的事

```text
不要删除 local-workbench\data\        （数据库、上传文件、密钥都在这）
不要提交 / 外发 .env.local、data\ai-settings.json
不要把 3000 / 8080 暴露到公网
不要在 C:\liangce-workbench 之外手工改计划任务
不要执行 npm run dev 代替正式启动
不要未经用户同意点发布、扫码外发内容
```

---

## 4. 常用命令

```powershell
powershell -ExecutionPolicy Bypass -File scripts-win\status.ps1     # 状态
powershell -ExecutionPolicy Bypass -File scripts-win\stop-all.ps1   # 停止
powershell -ExecutionPolicy Bypass -File scripts-win\start-all.ps1  # 启动
powershell -ExecutionPolicy Bypass -File scripts-win\doctor.ps1 -After
```

日志：

```text
local-workbench\logs\workbench-supervisor.log
local-agent-working\logs\agent-supervisor.log
```

---

## 5. 失败处理

### 5.1 数据库连接失败

```powershell
Get-Service *postgres*
Start-Service postgresql-x64-17
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -h 127.0.0.1 -U postgres -d postgres -c "SELECT 1"
```

密码错 / 端口被改都会报这个。改过端口时，把 `.env.local` 里的 `DATABASE_URL` 端口一起改。

### 5.2 npm install 失败

```powershell
cd local-workbench
Remove-Item -Recurse -Force node_modules
npm install --no-audit --no-fund
```

原生模块（rolldown / lightningcss / canvas）报错时：

```powershell
node -v      # 必须 20+
npm rebuild
```

### 5.3 构建失败

```powershell
cd local-workbench
npm run build
```

把报错原文发回给开发者。

### 5.4 服务起来了但页面打不开

```powershell
Get-Content local-workbench\logs\workbench-supervisor.log -Tail 100
Get-NetTCPConnection -LocalPort 3000,8080 -ErrorAction SilentlyContinue
```

端口被占用时，先 `scripts-win\stop-all.ps1`，再启动。

### 5.5 发布代理没起来

```powershell
cd local-agent-working
venv\Scripts\python.exe -V
venv\Scripts\python.exe -m pip install -r requirements.txt
Get-Content logs\agent-supervisor.log -Tail 80
```

Chrome 路径：`C:\Program Files\Google\Chrome\Application\chrome.exe`。

### 5.6 彻底重装（保留数据）

```powershell
powershell -ExecutionPolicy Bypass -File scripts-win\stop-all.ps1
cd local-workbench
Remove-Item -Recurse -Force node_modules, dist
npm install
npm run build
cd ..\local-agent-working
Remove-Item -Recurse -Force venv
python -m venv venv
venv\Scripts\pip install -r requirements.txt
cd ..
powershell -ExecutionPolicy Bypass -File scripts-win\start-all.ps1
```

**不要删 `local-workbench\data\`。**

---

## 6. 交接给用户时要说的话

```text
1. 地址：http://127.0.0.1:8080（只本机可访问）
2. 数据：<解压目录>\local-workbench\data
3. 备份：停止服务后复制整个 data 目录
4. 升级：保留 data，覆盖程序文件，npm install && npm run build
5. 出问题：先跑 doctor.ps1 -After，把输出发给 AI
```
