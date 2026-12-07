# 良策新媒体工作台 · macOS 部署说明

版本 2.3.2。这个包可以直接交给 AI 助手部署，也可以自己按下面步骤装。

---

## 方式一：交给 AI 助手（推荐）

1. 把整个文件夹解压到任意目录
2. 打开你的 AI 助手（Claude / ChatGPT / DeepSeek 等）
3. 把这个文件夹拖给 AI，说：

```text
按这个文件夹里的 AI-DEPLOY.md 帮我部署，遇到需要我提供的信息再问我。
```

AI 会按协议执行：环境自检 → 安装 → 构建 → 启动 → 验收，并在失败时按文档处理。

---

## 方式二：自己双击

```text
双击「一键部署.command」
```

如果提示「无法打开，因为无法验证开发者」：

```text
右键 → 打开 → 仍要打开
```

或者打开终端执行：

```bash
cd <解压目录>
bash scripts-mac/deploy.sh
```

---

## 部署完成后

```text
工作台地址   http://127.0.0.1:8080
后端地址     http://127.0.0.1:3000（只本机可访问）
```

第一次使用要做三件事：

```text
1. 设置 → AI 接口配置：填 DeepSeek API Key，点「保存配置」→「测试连接」
2. 基础数据 → 客户信息 / 账号档案：建客户和账号
3. 发布 → 账号登录态：扫码登录抖音、视频号（发布自动化需要）
```

可选能力：

```text
豆包转写（长录音 + 说话人分离）：
设置 → AI 接口配置 → 转写服务
需要豆包语音 API Key + 火山 TOS 的 AK/SK、Bucket、Region、Endpoint
```

---

## 常用命令

```bash
bash scripts-mac/status.sh              # 看是否在运行
bash scripts-mac/stop-all.sh            # 停止
bash scripts-mac/start-all.sh           # 启动
bash scripts-mac/doctor.sh --after      # 体检
bash scripts-mac/install-autostart.sh   # 开机自启
bash scripts-mac/uninstall-autostart.sh # 取消自启
```

---

## 数据与备份

```text
数据目录   local-workbench/data/
            ├── ai-settings.json      AI 密钥（明文，注意保管）
            ├── asr-settings.json     豆包/TOS 配置（如配过）
            └── uploads/              上传的素材、视频
数据库     本机 PostgreSQL：liangce_workbench
```

备份：先 `bash scripts-mac/stop-all.sh`，再复制整个 `local-workbench/data/` 目录。
恢复：把 data 目录覆盖回来，再启动。

升级：保留 `data/`，用新版本覆盖程序文件，然后

```bash
cd local-workbench && npm install && npm run build
cd .. && bash scripts-mac/start-all.sh
```

---

## 环境要求

```text
macOS 13 以上
Xcode 命令行工具（xcode-select --install）
Homebrew
Node.js 20+
Python 3.10+
Google Chrome（发布自动化必须）
PostgreSQL 17（脚本自动安装）
```

缺什么，`bash scripts-mac/doctor.sh` 会直接告诉你装什么。

---

## 遇到问题

```text
1. 先跑 bash scripts-mac/doctor.sh --after
2. 把输出发给 AI，或看日志：
   local-workbench/logs/workbench-supervisor.log
   local-agent-working/logs/agent-supervisor.log
3. 详细排错见 AI-DEPLOY.md 第 5 节
```
