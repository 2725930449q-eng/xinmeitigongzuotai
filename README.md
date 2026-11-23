# 良策新媒体工作台

本地运行的新媒体运营工作台：方案制作 → 内容规划 → 选题 → 脚本 → 素材 → 剪辑 → 发布 → 复盘。

## 目录

```text
windows/           Windows 版（当前主力使用）
mac/               macOS 版（独立适配版本）
版本日志.md         每次保存版本的记录
```

## 两版的区别

```text
业务代码完全一致
差异只有 3 处平台适配：
  windows：Chrome 残留进程用 powershell 清理
  mac    ：Chrome 残留进程用 pkill 清理
  windows：Python 路径 venv/Scripts/python.exe
  mac    ：Python 路径 venv/bin/python3
```

## Windows 版启动

```text
双击 良策新媒体工作台 快捷方式，或运行 scripts\open-or-start.cmd
```

## Mac 版启动

```bash
cd mac
bash scripts-mac/setup.sh      # 首次
bash scripts-mac/start-all.sh  # 日常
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

这些只在本地，靠 `版本归档/` 里的快照备份。

## 版本管理

本地快照脚本在 Windows 版里：

```text
保存版本.cmd      生成快照（源码 + 数据库）
查看版本.cmd      查看所有快照
tools\版本-恢复.ps1 -Version v001
```

GitHub 上这份仓库保存的是**源码历史**，数据库和登录态不进 Git。
