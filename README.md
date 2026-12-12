# 良策新媒体工作台

本地运行的新媒体运营工作台：方案制作 → 内容规划 → 选题 → 脚本 → 素材 → 剪辑 → 发布 → 复盘。

## 文档

- [架构与实现](docs/架构与实现.md)：整体设计、发布流水线、数据采集、踩坑记录
- [提交与发布规范](docs/提交与发布规范.md)：版本号语义、提交信息模板、发布脚本用法
- [热点采集接入](docs/热点采集接入.md)：采集机令牌、推送/查询接口、字段说明、排查
- [采集契约确认-阶段1](docs/采集契约确认-阶段1.md)：阶段 1 增量字段确认、回执语义、待确认项
- [采集契约确认-阶段5](docs/采集契约确认-阶段5.md)：归档接口契约、精确计数语义、联调顺序
- [Mac 部署给 AI](MAC-部署给AI.md)：Mac 上从零部署的完整步骤
- [版本日志](版本日志.md)：每次发布的变更

## 目录

```text
windows/           Windows 版
mac/               macOS 版
版本日志.md         每次版本的变更记录
```

## 两版的区别

```text
业务代码完全一致
差异只有 3 处平台适配：
  Chrome 残留进程清理   Windows 用 powershell，macOS 用 pkill
  Python 路径           Windows 用 venv/Scripts/python.exe，macOS 用 venv/bin/python3
```

## 部署到新电脑

### Windows

```text
1. git clone https://github.com/2725930449q-eng/xinmeitigongzuotai.git
2. 进入 windows 目录，双击「一键安装.cmd」
3. 按提示输入 PostgreSQL 密码（脚本会自动建库、装依赖、构建、建表）
4. 双击「启动工作台.cmd」
```

### macOS

```bash
git clone https://github.com/2725930449q-eng/xinmeitigongzuotai.git ~/apps/liangce-workbench
cd ~/apps/liangce-workbench/mac
bash scripts-mac/setup.sh                    # 首次安装
bash scripts-mac/start-all.sh                # 启动
bash scripts-mac/create-desktop-shortcut.sh  # 生成带良策图标的桌面启动器
```

详细步骤（给 AI 工具执行）见 `MAC-部署给AI.md`。

## 版本升级

```text
侧栏底部显示当前版本
有新版时变成「vX.Y.Z 可更新」→ 点开 → 升级
升级自动：备份数据库 → 拉代码 → 构建 → 迁移 → 重启
失败自动回滚，旧版本继续可用
升级只换代码，不影响本机数据
```

## 仓库里不放的东西

```text
.env.local             数据库密码
browser_profiles/      各平台登录态（等于密码）
data/postgres/         数据库物理文件
data/uploads/          客户素材
logs/                  运行日志
*.dump                 数据库备份（含客户数据）
```

代码在 GitHub，数据在本机，每台电脑各自独立。
