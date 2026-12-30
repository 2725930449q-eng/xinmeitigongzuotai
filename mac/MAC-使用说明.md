# 在 Mac 上使用良策新媒体工作台

## v3.0 更新说明（2026-12-30）

- 当前 Mac 正式部署由本机 3000 端口同时提供前端和 API。下文的 8080 是旧版开发配置，不是正式版启动要求。
- 「配置 → 设置 → 对话模型」中，选择已有 DeepSeek 官方配置或点「+ DeepSeek」。基础地址 `https://api.deepseek.com`，协议 Chat Completions，模型默认 `deepseek-flash`。填写自己的密钥并保存；「测试」可能计费。仅官方地址的两个停用别名在读取时解析为 Flash，下次保存写入新名称。中转及自定义模型保持原样。Flash 普通对话按非思考模式运行，基础测试正常即可使用；联网和分档思考未适配不代表密钥失效。
- 验收：在模拟请求下检查新建、旧版读取、保存、测试和中转隔离。未调用收费接口。登录态修复已在 Mac 正式环境核实：抖音及视频号各有真实昵称比对通过，视频号关闭登录窗口后再次刷新仍有效。待扫码不代表昵称不匹配；未执行真实发布。
- 参考：[官方模型列表](https://api-docs.deepseek.com/zh-cn/api/list-models/) · [思考模式](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/)。

---

以下为历史操作说明，如有差异以当前版本为准。

## 一、这套东西是什么

```text
工作台前端   React + Vite        跑在 127.0.0.1:8080
工作台后端   NestJS             跑在 127.0.0.1:3000
数据库       PostgreSQL          本机
发布代理     Python + Playwright 本机，控制 Chrome 自动发布/采集
```

全部在本机运行，不依赖云服务。唯一可选的对外请求：

```text
怪客 API   仅「对标账号」采集时使用，可不用
飞书       本工作台未启用
```

## 二、首次安装（约 15 分钟）

### 1. 装基础工具

打开「终端」，逐条执行：

```bash
# Homebrew（如果已经装过可跳过）
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

brew install node python@3.12 postgresql@17
brew install --cask google-chrome
```

说明：

```text
Node      跑工作台
Python    跑发布代理
Postgres  存数据
Chrome    必须装「真 Chrome」，自动化不能用手里的 Chromium
```

### 2. 放到固定位置

把整个 `良策AI工作台-本地版` 文件夹放到家目录：

```bash
mv ~/Downloads/良策AI工作台-本地版 ~/liangce
cd ~/liangce
```

路径建议不要含空格和中文，避免个别脚本出错。

### 3. 一键安装

```bash
bash scripts-mac/setup.sh
```

它会自动完成：

```text
检查 Node / Python / Chrome
安装并启动 PostgreSQL
创建数据库 liangce_workbench 和用户 liangce
写入 local-workbench/.env.local
安装前端后端依赖并构建
创建 Python 虚拟环境并安装 Playwright
```

看到「安装完成」即可。

### 4. 启动

```bash
bash scripts-mac/start-all.sh
open http://127.0.0.1:8080
```

## 三、日常使用

```bash
bash scripts-mac/start-all.sh    # 启动（工作台 + 代理）
bash scripts-mac/status.sh       # 看是否在跑
bash scripts-mac/stop-all.sh     # 全部停止
```

开机自启（可选）：

```bash
bash scripts-mac/install-autostart.sh     # 安装
bash scripts-mac/uninstall-autostart.sh   # 卸载
```

## 四、从 Windows 迁移数据

### 1. 在 Windows 上导出

在 Windows 机器上执行（PowerShell）：

```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" `
  -h 127.0.0.1 -U postgres -d liangce_workbench `
  -F c -f C:\liangce_workbench.dump
```

把 `liangce_workbench.dump` 拷到 Mac。

### 2. 在 Mac 上恢复

```bash
bash scripts-mac/restore-db.sh ~/Downloads/liangce_workbench.dump
```

这一步会重建数据库并导入全部数据（账号、选题、脚本、方案、采集到的作品等）。

### 3. 迁移浏览器登录态（可选）

Windows 上的登录态目录：

```text
local-agent-working/browser_profiles/<账号ID>/douyin
local-agent-working/browser_profiles/<账号ID>/sph
```

整个 `browser_profiles` 文件夹拷到 Mac 的相同位置，登录态大概率可直接用。

**如果不能用**（Chrome 版本差异、或平台识别到设备变化），就重新扫码：

```text
工作台 → 发布 → 账号登录态 → 对应账号对应平台 → 扫码
```

## 五、必须知道的几件事

### 1. 自动化需要保持 Chrome 可用

发布和采集都是「打开一个真实 Chrome，用你的登录态操作」。所以：

```text
运行时会弹 Chrome 窗口  → 正常，别关它
采集时可能出现黑窗口   → 已经修掉，不会再有
```

### 2. 登录态是按账号隔离的

```text
browser_profiles/<账号ID>/douyin
browser_profiles/<账号ID>/sph
```

每个账号一套独立浏览器目录。系统会核对「登录的昵称/视频号ID」和账号档案是否一致，**不一致会拒绝并提示**，避免发到别人号上。

### 3. 保存权限永远是「不允许」

这是硬性规则，发布时自动设置，不要改。

### 4. 定时发布

```text
抖音    时间窗 2 小时 ~ 14 天
视频号  需要滚动时/分列选择，已自动化
```

## 六、常见问题

**Q：`start-all.sh` 报 `command not found: node`**

Homebrew 装的 Node 可能不在 PATH 里：

```bash
echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
source ~/.zprofile
```

**Q：后端启动报 `未配置 DATABASE_URL`**

```bash
cat local-workbench/.env.local | grep DATABASE_URL
```

没有就重新跑 `bash scripts-mac/setup.sh`。

**Q：连不上数据库**

```bash
brew services restart postgresql@17
pg_isready -h 127.0.0.1 -p 5432
```

**Q：采集/发布时 Chrome 报「会话已在另一个会话中打开」**

已内置自动清理。如果仍出现：

```bash
bash scripts-mac/stop-all.sh
bash scripts-mac/start-all.sh
```

**Q：想换端口**

改 `local-workbench/.env.local` 里的端口配置后重启。

## 七、目录说明

```text
良策AI工作台-本地版/
├── local-workbench/         工作台（前端 + 后端）
│   ├── client/              前端源码
│   ├── server/              后端源码
│   └── logs/                运行日志
├── local-agent-working/     发布代理
│   ├── publish/             抖音、视频号自动化
│   ├── scripts/             采集脚本
│   └── browser_profiles/    各账号登录态
└── scripts-mac/             Mac 启动脚本（本文件所在目录）
```
