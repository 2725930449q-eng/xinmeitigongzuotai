#!/usr/bin/env bash
# 良策新媒体工作台 · macOS 一键安装
# 用法：bash scripts-mac/setup.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKBENCH="$ROOT/local-workbench"
AGENT="$ROOT/local-agent-working"

DB_NAME="liangce_workbench"
DB_USER="liangce"
DB_PASS="liangce_local_pg"

say() { printf '\n\033[1;36m== %s ==\033[0m\n' "$1"; }
warn() { printf '\033[1;33m[注意] %s\033[0m\n' "$1"; }
die() { printf '\033[1;31m[失败] %s\033[0m\n' "$1"; exit 1; }

say "1/6 检查基础环境"

command -v brew >/dev/null 2>&1 || die "没有 Homebrew。先执行：/bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
command -v node >/dev/null 2>&1 || die "没有 Node.js。执行：brew install node"
command -v python3 >/dev/null 2>&1 || die "没有 Python3。执行：brew install python@3.12"

NODE_MAJOR="$(node -v | sed 's/v\([0-9]*\).*/\1/')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  warn "Node 版本偏低（$(node -v)），建议 brew install node@20 以上"
fi

if [ ! -d "/Applications/Google Chrome.app" ]; then
  die "没有 Google Chrome。执行：brew install --cask google-chrome（自动化必须用真 Chrome）"
fi

echo "Node   $(node -v)"
echo "Python $(python3 -V)"
echo "Chrome 已安装"

say "2/6 准备 PostgreSQL"

if ! command -v psql >/dev/null 2>&1; then
  echo "安装 PostgreSQL 17 …"
  brew install postgresql@17
  brew services start postgresql@17
  export PATH="$(brew --prefix postgresql@17)/bin:$PATH"
else
  brew services list | grep -q "postgresql.*started" || brew services start postgresql@17 || true
fi

for i in $(seq 1 30); do
  pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1 && break
  sleep 1
done
pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1 || die "PostgreSQL 没起来，试：brew services restart postgresql@17"

# 建角色与库（幂等）
psql -h 127.0.0.1 -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'" | grep -q 1 \
  || psql -h 127.0.0.1 -d postgres -c "CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASS'"

psql -h 127.0.0.1 -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1 \
  || psql -h 127.0.0.1 -d postgres -c "CREATE DATABASE $DB_NAME OWNER $DB_USER"

echo "数据库 $DB_NAME 就绪（用户 $DB_USER）"

say "3/6 写入 local-workbench/.env.local"

ENV_FILE="$WORKBENCH/.env.local"
if [ -f "$ENV_FILE" ]; then
  warn "已存在 .env.local，仅补齐缺失项"
fi

touch "$ENV_FILE"
grep -q '^DATABASE_URL=' "$ENV_FILE" || echo "DATABASE_URL=postgresql://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME" >> "$ENV_FILE"
grep -q '^LOCAL_STORAGE_DIR=' "$ENV_FILE" || echo "LOCAL_STORAGE_DIR=./data/uploads" >> "$ENV_FILE"
grep -q '^LOCAL_PUBLIC_BASE_URL=' "$ENV_FILE" || echo "LOCAL_PUBLIC_BASE_URL=http://127.0.0.1:3000" >> "$ENV_FILE"
grep -q '^VITE_LOCAL_MODE=' "$ENV_FILE" || echo "VITE_LOCAL_MODE=true" >> "$ENV_FILE"
grep -q '^VITE_LOCAL_USER_NAME=' "$ENV_FILE" || echo "VITE_LOCAL_USER_NAME=运营者" >> "$ENV_FILE"
grep -q '^VITE_API_TIMEOUT_MS=' "$ENV_FILE" || echo "VITE_API_TIMEOUT_MS=120000" >> "$ENV_FILE"
grep -q '^DEEPSEEK_MODEL=' "$ENV_FILE" || echo "DEEPSEEK_MODEL=deepseek-chat" >> "$ENV_FILE"
grep -q '^DEEPSEEK_BASE_URL=' "$ENV_FILE" || echo "DEEPSEEK_BASE_URL=https://api.deepseek.com" >> "$ENV_FILE"

say "4/6 安装工作台依赖并构建"

cd "$WORKBENCH"
npm install
npm run build 2>/dev/null || npx nest build

say "5/6 安装发布代理（Python + Playwright）"

cd "$AGENT"
if [ ! -d "venv" ]; then
  python3 -m venv venv
fi
"$AGENT/venv/bin/python3" -m pip install --upgrade pip
"$AGENT/venv/bin/python3" -m pip install -r requirements.txt

say "6/6 检查完毕"

cat <<EOF

$(printf '\033[1;32m安装完成\033[0m')

接下来：
  启动  bash scripts-mac/start-all.sh
  查看  bash scripts-mac/status.sh
  停止  bash scripts-mac/stop-all.sh
  开机自启  bash scripts-mac/install-autostart.sh

第一次使用需要在浏览器里扫码登录抖音/视频号：
  工作台 → 发布 → 账号登录态

EOF
