#!/usr/bin/env bash
# 良策新媒体工作台 · macOS 环境自检
# 用法：
#   bash scripts-mac/doctor.sh          仅体检
#   bash scripts-mac/doctor.sh --after  启动后体检（检查端口与服务）
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# launchd / 新终端里可能没有这些路径，体检前统一补上
for p in "$HOME/pg17/bin" "$HOME/pg16/bin" "$HOME/bin" "/opt/homebrew/bin" "/usr/local/bin"; do
  [ -d "$p" ] && PATH="$p:$PATH"
done
export PATH
WORKBENCH="$ROOT/local-workbench"
AGENT="$ROOT/local-agent-working"
MODE="${1:-}"

ok=0
fail=0
warn=0

pass() { printf '  \033[1;32m✓\033[0m %s\n' "$1"; ok=$((ok + 1)); }
bad()  { printf '  \033[1;31m✗\033[0m %s\n' "$1"; fail=$((fail + 1)); }
note() { printf '  \033[1;33m!\033[0m %s\n' "$1"; warn=$((warn + 1)); }
title(){ printf '\n\033[1;36m%s\033[0m\n' "$1"; }

title "系统"
if [ "$(uname -s)" = "Darwin" ]; then
  pass "macOS $(sw_vers -productVersion 2>/dev/null || echo '')"
else
  bad "不是 macOS（当前 $(uname -s)）"
fi

if xcode-select -p >/dev/null 2>&1; then
  pass "Xcode 命令行工具已安装"
else
  bad "缺少 Xcode 命令行工具（原生模块编译需要）：xcode-select --install"
fi

title "运行时"
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed 's/v\([0-9]*\).*/\1/')"
  if [ "$NODE_MAJOR" -ge 20 ]; then pass "Node $(node -v)"; else bad "Node $(node -v) 过低，需要 20+：brew install node"; fi
else
  bad "没有 Node.js：brew install node"
fi

if command -v python3 >/dev/null 2>&1; then
  pass "Python $(python3 -V 2>&1 | awk '{print $2}')"
else
  bad "没有 Python3：brew install python@3.12"
fi

if command -v brew >/dev/null 2>&1; then
  pass "Homebrew $(brew --version 2>/dev/null | head -1 | awk '{print $2}')"
else
  note "没有 Homebrew（不影响运行；只有需要自动安装依赖时才用得到）"
fi

title "浏览器（发布自动化必须用真 Chrome）"
if [ -d "/Applications/Google Chrome.app" ]; then
  pass "Google Chrome 已安装"
else
  bad "没有 Google Chrome：brew install --cask google-chrome"
fi

title "数据库"
if command -v pg_isready >/dev/null 2>&1; then
  if pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then
    pass "PostgreSQL 可连接（127.0.0.1:5432）"
  else
    note "PostgreSQL 未运行：brew services start postgresql@17（首次部署会自动安装）"
  fi
else
  note "未安装 psql（首次部署会自动安装 postgresql@17）"
fi

title "目录与配置"
if [ -d "$WORKBENCH" ] && [ -d "$AGENT" ]; then
  pass "程序目录完整"
else
  bad "缺少 local-workbench 或 local-agent-working 目录"
fi

if [ -f "$WORKBENCH/.env.local" ]; then
  pass "local-workbench/.env.local 已生成"
else
  note "还没有 .env.local（首次部署会自动生成）"
fi

if [ -f "$WORKBENCH/data/ai-settings.json" ]; then
  pass "AI 密钥已配置"
else
  note "还没有配置 AI 密钥（部署后在「设置 → AI 接口配置」填写）"
fi

if [ -d "$WORKBENCH/node_modules" ]; then
  pass "工作台依赖已安装"
else
  note "工作台依赖未安装（首次部署会自动 npm install）"
fi

if [ -d "$WORKBENCH/dist/server" ] && [ -d "$WORKBENCH/dist/client" ]; then
  pass "工作台已构建"
else
  note "工作台未构建（首次部署会自动构建）"
fi

if [ -x "$AGENT/venv/bin/python3" ]; then
  pass "发布代理 Python 环境已创建"
else
  note "发布代理环境未创建（首次部署会自动创建）"
fi

if [ "$MODE" = "--after" ]; then
  title "运行状态"
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null 2>&1 \
     || curl -fsS --max-time 5 http://127.0.0.1:3000/ >/dev/null 2>&1; then
    pass "后端 http://127.0.0.1:3000 正常"
  else
    bad "后端没有响应：看 local-workbench/logs/workbench-supervisor.log"
  fi

  if curl -fsS --max-time 5 http://127.0.0.1:8080/ >/dev/null 2>&1; then
    pass "前端 http://127.0.0.1:8080 正常"
  else
    bad "前端没有响应：看 local-workbench/logs/workbench-supervisor.log"
  fi

  if pgrep -f "local_agent.py" >/dev/null 2>&1; then
    pass "发布代理在运行"
  else
    note "发布代理未运行：bash scripts-mac/start-all.sh"
  fi
fi

title "结果"
printf '  通过 %d 项，警告 %d 项，失败 %d 项\n' "$ok" "$warn" "$fail"

if [ "$fail" -gt 0 ]; then
  printf '\n\033[1;31m有阻塞项，先按上面的提示处理，再重新运行。\033[0m\n'
  exit 1
fi

printf '\n\033[1;32m环境检查通过。\033[0m\n'
