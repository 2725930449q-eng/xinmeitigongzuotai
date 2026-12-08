# 良策新媒体工作台 · Windows 部署说明

版本 2.3.4。可以交给 AI 助手部署，也可以自己双击。

---

## 方式一：交给 AI 助手（推荐）

1. 解压到任意目录（路径带中文也可以）
2. 把整个文件夹拖给 AI 助手，说：

```text
按这个文件夹里的 AI-DEPLOY.md 帮我部署 Windows 版，需要密码或 Key 的时候问我。
```

AI 会先体检，再安装、建库、构建、启动、验收。它需要向你要两样东西：

```text
1. 本机 PostgreSQL 的 postgres 密码
2. DeepSeek API Key（部署完配置）
```

---

## 方式二：自己双击

```text
双击「一键部署.cmd」
```

会依次提示：环境检查 → 输入数据库密码 → 安装依赖 → 构建 → 启动。

首次大约 5–15 分钟。看到下面这行就是成功了：

```text
部署完成
  工作台   http://127.0.0.1:8080
  后端     http://127.0.0.1:3000
```

如果双击后被系统拦截：右键 → 以管理员身份运行。

---

## 部署完成后

第一次使用要做三件事：

```text
1. 设置 → AI 接口配置：填 DeepSeek API Key → 保存配置 → 测试连接
2. 基础数据 → 客户信息 / 账号档案
3. 发布 → 账号登录态：扫码登录抖音、视频号
```

可选：豆包转写（长录音、说话人分离）

```text
设置 → AI 接口配置 → 转写服务
需要：豆包语音 API Key、资源 ID、TOS 的 AK/SK/Bucket/Region/Endpoint
```

---

## 常用命令

在解压目录打开 PowerShell：

```powershell
powershell -ExecutionPolicy Bypass -File scripts-win\status.ps1
powershell -ExecutionPolicy Bypass -File scripts-win\start-all.ps1
powershell -ExecutionPolicy Bypass -File scripts-win\stop-all.ps1
powershell -ExecutionPolicy Bypass -File scripts-win\doctor.ps1 -After
```

设置开机自启（可选）：

```text
工作台自身的开机自启由 local-workbench\scripts\boot.ps1 负责，
需要时运行：powershell -ExecutionPolicy Bypass -File local-workbench\scripts\boot.ps1
```

---

## 数据与备份

```text
data 目录   local-workbench\data\
            ├── ai-settings.json     AI 密钥（明文，注意保管）
            ├── asr-settings.json    豆包/TOS 配置（如配过）
            └── uploads\             上传的素材、视频
数据库      本机 PostgreSQL：liangce_workbench
```

备份：先停止服务，再复制整个 `local-workbench\data\` 目录和数据库。
恢复：覆盖回 data 目录，`psql` 恢复数据库，再启动。

---

## 环境要求

```text
Windows 10 / 11 x64
Node.js 20+          winget install OpenJS.NodeJS.LTS
Python 3.10+         winget install Python.Python.3.12
PostgreSQL 17        winget install PostgreSQL.PostgreSQL.17
Google Chrome        winget install Google.Chrome
```

`doctor.ps1` 会逐项检查并给出安装命令。

---

## 遇到问题

```powershell
# 1. 先体检
powershell -ExecutionPolicy Bypass -File scripts-win\doctor.ps1 -After

# 2. 看日志
Get-Content local-workbench\logs\workbench-supervisor.log -Tail 100
Get-Content local-agent-working\logs\agent-supervisor.log -Tail 100
```

详细排错见 `AI-DEPLOY.md` 第 5 节。
