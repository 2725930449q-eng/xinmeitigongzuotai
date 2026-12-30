#!/usr/bin/env bash
# 良策新媒体工作台 · macOS 安装（不依赖 Homebrew，优先用机器上已有的工具）
# 用法：bash scripts-mac/setup.sh
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKBENCH="$ROOT/local-workbench"
AGENT="$ROOT/local-agent-working"

DB_NAME="liangce_workbench"

say() { printf '\n\033[1;36m== %s ==\033[0m\n' "$1"; }
warn() { printf '\033[1;33m[注意] %s\033[0m\n' "$1"; }
die() { printf '\033[1;31m[失败] %s\033[0m\n' "$1"; exit 1; }
note() { printf '\033[1;33m[提示] %s\033[0m\n' "$1"; }

# ---------- 常见安装位置补进 PATH（源码编译的 PostgreSQL、用户 bin） ----------
for p in "$HOME/pg17/bin" "$HOME/pg16/bin" "$HOME/bin" "/opt/homebrew/bin" "/usr/local/bin" "/opt/homebrew/opt/postgresql@17/bin"; do
  [ -d "$p" ] && PATH="$p:$PATH"
done
export PATH

have() { command -v "$1" >/dev/null 2>&1; }

say "1/5 检查工具链"
if have node; then
  NODE_V="$(node -v)"
  note "已有 Node $NODE_V"
else
  if have brew; then
    echo "安装 Node …"
    brew install node || die "brew 安装 Node 失败"
  else
    die "没有 Node，也没有 Homebrew。请装 Node 20+（https://nodejs.org）或先装 Homebrew"
  fi
fi

if have python3; then
  note "已有 $(python3 -V 2>&1)"
else
  if have brew; then
    echo "安装 Python …"
    brew install python@3.12 || die "brew 安装 Python 失败"
  else
    die "没有 python3。请安装 Python 3.10+（https://www.python.org）"
  fi
fi

if have psql && have pg_isready; then
  note "已有 PostgreSQL：$(command -v psql)"
else
  if have brew; then
    echo "安装 PostgreSQL 17 …"
    brew install postgresql@17 || die "brew 安装 PostgreSQL 失败"
    brew services start postgresql@17 >/dev/null 2>&1 || true
    PATH="$(brew --prefix postgresql@17)/bin:$PATH"
    export PATH
  else
    die "找不到 psql。请先把 PostgreSQL 装好（可源码编译到 ~/pg17，脚本会自动识别 ~/pg17/bin）"
  fi
fi

if [ -d "/Applications/Google Chrome.app" ]; then
  note "Google Chrome 已安装"
else
  warn "没检测到 Google Chrome，发布与采集功能需要它（https://www.google.com/chrome/）"
fi

say "2/5 启动并连接 PostgreSQL"
if ! pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then
  if have brew; then
    brew services start postgresql@17 >/dev/null 2>&1 || true
  fi
  # 源码安装的常见数据目录
  if ! pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1 && [ -d "$HOME/pg-data" ] && have pg_ctl; then
    pg_ctl -D "$HOME/pg-data" -l "$HOME/pg-data/server.log" start >/dev/null 2>&1 || true
  fi
fi

ok=""
for i in $(seq 1 30); do
  if pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
[ -n "$ok" ] || die "PostgreSQL 没起来。源码安装的话：pg_ctl -D ~/pg-data -l ~/pg-data/server.log start"

# ---------- 建库：优先用当前系统用户的 trust 连接（源码 initdb 常见） ----------
DB_USER="$(whoami)"
DB_URL=""

# 依次尝试免密：当前用户、liangce、postgres（源码 initdb -U liangce 很常见）
TRUST_USER=""
for candidate in "$(whoami)" "liangce" "postgres"; do
  if psql -h 127.0.0.1 -U "$candidate" -d postgres -tAc "SELECT 1" >/dev/null 2>&1; then
    TRUST_USER="$candidate"
    break
  fi
done

if [ -n "$TRUST_USER" ]; then
  DB_USER="$TRUST_USER"
  note "使用免密（trust）连接，用户 $DB_USER"
  psql -h 127.0.0.1 -U "$DB_USER" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1 \
    || psql -h 127.0.0.1 -U "$DB_USER" -d postgres -c "CREATE DATABASE $DB_NAME" >/dev/null
  DB_URL="postgresql://$DB_USER@127.0.0.1:5432/$DB_NAME"
elif false; then
  note "使用免密（trust）连接，用户 $DB_USER"
  psql -h 127.0.0.1 -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1 \
    || psql -h 127.0.0.1 -d postgres -c "CREATE DATABASE $DB_NAME" >/dev/null
  DB_URL="postgresql://$DB_USER@127.0.0.1:5432/$DB_NAME"
else
  # 退回 postgres 超级用户 + 密码
  printf '请输入本机 PostgreSQL 的 postgres 密码：'
  stty -echo 2>/dev/null || true
  read -r PGPASS
  stty echo 2>/dev/null || true
  printf '\n'
  export PGPASSWORD="$PGPASS"
  psql -h 127.0.0.1 -U postgres -d postgres -tAc "SELECT 1" >/dev/null 2>&1 \
    || die "数据库连接失败：请确认 PostgreSQL 已启动、密码正确"
  psql -h 127.0.0.1 -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1 \
    || psql -h 127.0.0.1 -U postgres -d postgres -c "CREATE DATABASE $DB_NAME" >/dev/null
  DB_USER="postgres"
  DB_URL="postgresql://postgres:$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=''))" "$PGPASS")@127.0.0.1:5432/$DB_NAME"
fi

note "数据库 $DB_NAME 就绪（用户 ${DB_USER}）"

say "3/5 写入 local-workbench/.env.local"
ENV_FILE="$WORKBENCH/.env.local"
[ -f "$ENV_FILE" ] || touch "$ENV_FILE"

ensure_env() {
  local key="$1" value="$2"
  grep -q "^$key=" "$ENV_FILE" || printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
}

# 已有 DATABASE_URL 且能连通就保留，避免覆盖用户现有数据源
if grep -q '^DATABASE_URL=' "$ENV_FILE"; then
  existing_url="$(grep '^DATABASE_URL=' "$ENV_FILE" | head -1 | cut -d= -f2-)"
  if psql "$existing_url" -tAc "SELECT 1" >/dev/null 2>&1; then
    note "保留现有 DATABASE_URL（连接正常）"
  else
    warn "现有 DATABASE_URL 连不上，改为本次检测到的地址"
    python3 - "$ENV_FILE" "$DB_URL" <<'PY'
import sys
from pathlib import Path
path = Path(sys.argv[1])
url = sys.argv[2]
lines = path.read_text(encoding='utf-8').splitlines()
out = []
replaced = False
for line in lines:
    if line.startswith('DATABASE_URL='):
        out.append('DATABASE_URL=' + url)
        replaced = True
    else:
        out.append(line)
if not replaced:
    out.append('DATABASE_URL=' + url)
path.write_text('\n'.join(out) + '\n', encoding='utf-8')
PY
  fi
else
  ensure_env "DATABASE_URL" "$DB_URL"
fi

ensure_env "LOCAL_STORAGE_DIR" "./data/uploads"
ensure_env "LOCAL_PUBLIC_BASE_URL" "http://127.0.0.1:3000"
ensure_env "VITE_LOCAL_MODE" "true"
ensure_env "VITE_LOCAL_USER_NAME" "运营者"
ensure_env "VITE_API_TIMEOUT_MS" "120000"
ensure_env "DEEPSEEK_MODEL" "deepseek-flash"
ensure_env "DEEPSEEK_BASE_URL" "https://api.deepseek.com"

say "4/5 安装依赖并构建"
cd "$WORKBENCH"
if [ ! -d node_modules ]; then
  echo "npm install（首次较慢，约 5-15 分钟）…"
  npm install --no-audit --no-fund || die "npm install 失败"
else
  note "依赖已存在，跳过 npm install"
fi
echo "构建中…"
npm run build || die "构建失败"

cd "$AGENT"
if [ ! -x "$AGENT/venv/bin/python3" ]; then
  python3 -m venv venv
  "$AGENT/venv/bin/python3" -m pip install --upgrade pip >/dev/null
  "$AGENT/venv/bin/python3" -m pip install -r requirements.txt || die "Python 依赖安装失败"
else
  note "发布代理环境已存在"
fi

say "5/5 完成"
cat <<EOF

$(printf '\033[1;32m安装完成\033[0m')

启动：bash scripts-mac/start-all.sh
或：  bash scripts-mac/deploy.sh（含启动与验收）
停止：bash scripts-mac/stop-all.sh
自检：bash scripts-mac/doctor.sh --after

EOF
