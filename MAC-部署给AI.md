# Mac 部署说明（给 AI 工具执行）

这份说明面向"替人部署的 AI 助手"，按顺序执行即可。每步都写了**验证方式**，失败会明确停在哪一步。

## 0. 这套东西是什么

```text
前端      React + Vite，跑在 127.0.0.1:8080
后端      NestJS，跑在 127.0.0.1:3000
数据库    PostgreSQL，本机
代理      Python + Playwright，用真 Chrome 做发布/采集
```

全部本机运行，不依赖云服务。

## 1. 前置检查

```bash
sw_vers                       # macOS 版本，建议 13+
uname -m                      # Apple Silicon 为 arm64
command -v brew || echo "NO_BREW"
command -v node && node -v    # 需要 >= 20
command -v python3 && python3 -V   # 需要 >= 3.10
pg_isready -h 127.0.0.1 -p 5432 || echo "NO_PG"
ls /Applications | grep -i chrome || echo "NO_CHROME"
```

缺什么装什么：

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
eval "$(/opt/homebrew/bin/brew shellenv)"

brew install node python@3.12 postgresql@17
brew install --cask google-chrome

brew services start postgresql@17
```

验证：

```bash
node -v          # v20 以上
python3 -V       # 3.10 以上
pg_isready -h 127.0.0.1 -p 5432   # accepting connections
test -d "/Applications/Google Chrome.app" && echo CHROME_OK
```

## 2. 放置项目

**重要**：路径不要含空格、不要含中文，否则个别脚本会出错。

```bash
mkdir -p ~/apps
mv ~/Downloads/liangce-workbench ~/apps/liangce-workbench
cd ~/apps/liangce-workbench
git log --oneline -1              # 应能看到 v1.1.1
cat mac/local-workbench/VERSION   # 应为 1.1.1
```

## 3. 一键安装

```bash
cd ~/apps/liangce-workbench/mac
bash scripts-mac/setup.sh
```

脚本会：

```text
检查 Node / Python / Chrome
确保 PostgreSQL 在跑
创建数据库 liangce_workbench 和用户 liangce（密码 liangce_local_pg）
写 local-workbench/.env.local（数据库连接串）
npm install
npx nest build
创建 venv 并安装 Playwright
```

成功标志：终端最后打印「安装完成」。

验证：

```bash
cd ~/apps/liangce-workbench/mac/local-workbench
cat .env.local | grep DATABASE_URL
psql -h 127.0.0.1 -U liangce -d liangce_workbench -c "select count(*) from schema_migrations"
# 应返回 1（基线迁移已执行）；提示密码时输入 liangce_local_pg
```

## 4. 启动

```bash
cd ~/apps/liangce-workbench/mac
bash scripts-mac/start-all.sh
```

验证：

```bash
bash scripts-mac/status.sh
# workbench 运行中 / agent 运行中 / 后端可访问 / 前端可访问

curl -s http://127.0.0.1:3000/api/updater/status
# currentVersion 应为 1.1.1，enabled 应为 true
```

打开浏览器：`open http://127.0.0.1:8080`

侧栏底部应显示版本号 **v1.1.1**。

## 4.5 创建桌面图标（必须做）

```bash
cd ~/apps/liangce-workbench/mac
bash scripts-mac/create-desktop-shortcut.sh
```

脚本会：

```text
用 client/public/liangce-logo.png 生成 AppIcon.icns
创建 ~/Applications/良策新媒体工作台.app
复制一份到 ~/Desktop
```

验证：

```bash
ls -d ~/Desktop/良策新媒体工作台.app
defaults read ~/Desktop/良策新媒体工作台.app/Contents/Info CFBundleIconFile
# 应输出 AppIcon
```

桌面上应出现名为「良策新媒体工作台」、图标为良策 Logo 的应用。

双击效果：

```text
服务未启动 → 自动执行 start-all.sh，端口就绪后打开浏览器（约 20~40 秒）
服务已启动 → 直接打开 http://127.0.0.1:8080
```

启动日志：`~/Library/Logs/liangce-workbench.log`

若提示「无法打开，因为无法验证开发者」：

```bash
xattr -dr com.apple.quarantine ~/Desktop/良策新媒体工作台.app
```

## 5. 首次使用必做

```text
1. 设置 → AI 接口配置：填 DeepSeek API Key（方案/选题/脚本生成需要）
2. 设置 → 数据 API 配置：填怪客 token（可选，只影响对标账号采集）
3. 账号档案：建立客户与账号
4. 发布 → 账号登录态：逐个账号扫码登录抖音 / 视频号
```

登录态按账号隔离，存在：

```text
mac/local-agent-working/browser_profiles/<账号ID>/douyin
mac/local-agent-working/browser_profiles/<账号ID>/sph
```

## 6. 升级机制

```text
侧栏底部显示当前版本
GitHub 上有新 tag 时变成「vX.Y.Z 可更新」
点开 → 升级 → 自动备份数据库、拉代码、构建、迁移、重启
失败自动回滚
```

升级只换代码，不动数据库。

手动升级：

```bash
cd ~/apps/liangce-workbench
git fetch --tags
git checkout v1.1.2
cd mac/local-workbench
npm ci && npm run build:server && npm run build:client
node scripts/run-migrations.js
cd ~/apps/liangce-workbench/mac
bash scripts-mac/stop-all.sh && bash scripts-mac/start-all.sh
```

## 7. 常见错误

**`command not found: node`**

```bash
echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
source ~/.zprofile
```

**PostgreSQL 没起来**

```bash
brew services restart postgresql@17
pg_isready -h 127.0.0.1 -p 5432
```

**`role "liangce" does not exist`**

```bash
psql -h 127.0.0.1 -d postgres -c "CREATE ROLE liangce LOGIN PASSWORD 'liangce_local_pg'"
psql -h 127.0.0.1 -d postgres -c "CREATE DATABASE liangce_workbench OWNER liangce"
```

**`npm install` 原生模块编译失败**

```bash
xcode-select --install
```

**升级时 git 报连接被重置**

```bash
git config --global http.proxy http://127.0.0.1:7890
git config --global https.proxy http://127.0.0.1:7890
```

**Chrome 报「会话已在另一个会话中打开」**

```bash
cd ~/apps/liangce-workbench/mac
bash scripts-mac/stop-all.sh && bash scripts-mac/start-all.sh
```

**端口被占用**

改 `mac/local-workbench/.env.local` 的 `SERVER_PORT` 与 `vite.config.ts` 的端口后重启。

## 8. 不要做的事

```text
不要改 .env.local 里的 DATABASE_URL 指向别的数据库
不要把 browser_profiles 提交到 Git（等于泄露账号）
不要手动删 data/postgres（那是数据库本体）
不要在采集/发布运行时强关 Chrome 窗口
```

## 9. 目录结构

```text
liangce-workbench/
├── mac/                          ← Mac 版（要用的是这个）
│   ├── local-workbench/          工作台
│   │   ├── VERSION
│   │   ├── .env.local            数据库连接（安装时生成）
│   │   ├── client/public/liangce-logo.png   桌面图标用的 Logo
│   │   ├── server/database/migrations/      表结构迁移
│   │   └── logs/                 运行日志
│   ├── local-agent-working/      发布代理
│   │   ├── browser_profiles/     各账号登录态
│   │   └── scripts/              采集脚本
│   └── scripts-mac/              启停 + 建桌面图标
├── windows/                      ← Windows 版（Mac 上不用管）
└── 版本日志.md
```
