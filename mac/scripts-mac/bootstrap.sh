#!/usr/bin/env bash
# ============================================================
#  良策新媒体工作台 · 通用一键部署（macOS）
#  目标：双击即可，无需 Homebrew、无需系统装 PostgreSQL、无需手动建库
#  可重复执行：已完成的步骤会自动跳过，不会破坏已有数据
# ============================================================
set -uo pipefail

VERSION="3.0"
NODE_VERSION="v22.20.0"
DB_NAME="liangce_workbench"
DB_USER="liangce"
PG_PORT="${WB_PG_PORT:-5432}"
APP_PORT="${WB_APP_PORT:-3000}"
PRODUCT="良策新媒体工作台"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
WORKBENCH="$ROOT/local-workbench"
AGENT="$ROOT/local-agent-working"
RUNTIME="$ROOT/.runtime"
LOG_DIR="$ROOT/logs"
mkdir -p "$LOG_DIR"

# ---------- 输出 ----------
c() { printf '\033[1;36m%s\033[0m\n' "$*"; }
ok() { printf '  \033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[1;33m!\033[0m %s\n' "$*"; }
bad() { printf '  \033[1;31m✗\033[0m %s\n' "$*"; }
step() { printf '\n\033[1;36m[%s] %s\033[0m\n' "$1" "$2"; }
die() { bad "$1"; [ -n "${2:-}" ] && printf '\n  %s\n' "$2"; printf '\n'; exit 1; }

echo ""
echo "=============================================="
echo "  $PRODUCT · 通用部署 v$VERSION"
echo "=============================================="
echo "  安装位置：$ROOT"
echo ""

# ---------- 0. 安装位置检查 ----------
# macOS 隐私保护不允许后台启动器读取「文档」「桌面」「下载」，
# 放在这些位置会导致：能部署、但之后双击图标起不来（Operation not permitted）。
case "$ROOT" in
  "$HOME/Documents"/*|"$HOME/Desktop"/*|"$HOME/Downloads"/*)
    TARGET="$HOME/$PRODUCT"
    c "检测到程序在受系统保护的位置，正在迁移到 $TARGET"
    echo "  原因：macOS 不允许后台程序访问「文档/桌面/下载」，留在原处以后图标会打不开。"
    echo ""
    if [ -e "$TARGET" ]; then
      die "目标目录已存在：$TARGET" "请先把旧的 $TARGET 改名或删除，然后重新双击部署。"
    fi
    if ! mv "$ROOT" "$TARGET"; then
      die "迁移失败" "请手动把整个文件夹拖到用户主目录（${HOME}）下，再双击部署。"
    fi
    ln -s "$TARGET" "$ROOT" 2>/dev/null || true
    ok "已迁移到 ${TARGET}（原位置保留一个快捷方式）"
    echo ""
    echo "即将在新的位置继续部署…"
    exec bash "$TARGET/scripts-mac/bootstrap.sh"
    ;;
esac

# ---------- 1. 系统检查 ----------
step "1/7" "检查系统环境"
OS_V="$(sw_vers -productVersion 2>/dev/null || echo "未知")"
ARCH="$(uname -m)"
ok "macOS ${OS_V}（${ARCH}）"
if [ "$ARCH" != "arm64" ] && [ "$ARCH" != "x86_64" ]; then
  die "不支持的处理器架构：$ARCH"
fi

# ---------- 2. Node 运行时 ----------
step "2/7" "准备 Node 运行时"
LOCAL_NODE="$RUNTIME/node/bin/node"
# 离线包：按芯片架构预置的 Node（arm64 / x64）
if [ "$ARCH" = "arm64" ]; then
  ARCH_NODE="$RUNTIME/node-arm64/bin/node"
else
  ARCH_NODE="$RUNTIME/node-x64/bin/node"
fi
find_node() {
  # 0) 离线包内按架构自带的 Node
  [ -x "$ARCH_NODE" ] && { echo "$ARCH_NODE"; return; }
  # 1) 包内自带
  [ -x "$LOCAL_NODE" ] && { echo "$LOCAL_NODE"; return; }
  # 2) 系统 / 常见安装位置
  local c
  for c in "$(command -v node 2>/dev/null)" \
           /opt/homebrew/bin/node /usr/local/bin/node \
           "$HOME/.volta/bin/node" "$HOME/n/bin/node" \
           "$HOME"/.nvm/versions/node/*/bin/node; do
    [ -n "$c" ] && [ -x "$c" ] && { echo "$c"; return; }
  done
}

NODE_BIN="$(find_node)"
if [ -n "$NODE_BIN" ]; then
  NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  if [ "${NODE_MAJOR:-0}" -lt 22 ]; then
    warn "本机 Node 版本 $( "$NODE_BIN" -v 2>/dev/null ) 低于 22，改用包内运行时"
    NODE_BIN=""
  else
    ok "使用已有 Node $("$NODE_BIN" -v)"
  fi
fi

if [ -z "$NODE_BIN" ]; then
  if [ "$ARCH" = "arm64" ]; then NODE_ARCH="darwin-arm64"; else NODE_ARCH="darwin-x64"; fi
  PKG="node-$NODE_VERSION-$NODE_ARCH.tar.gz"
  URL="https://nodejs.org/dist/$NODE_VERSION/$PKG"
  mkdir -p "$RUNTIME"
  echo "  本机没有合适的 Node，正在下载 ${NODE_VERSION}（约 50MB）…"
  if ! curl -fL --progress-bar --connect-timeout 20 --max-time 600 "$URL" -o "$RUNTIME/$PKG"; then
    die "Node 下载失败" "请检查网络后重试；或手动安装 Node 22（https://nodejs.org）再双击部署。"
  fi
  tar -xzf "$RUNTIME/$PKG" -C "$RUNTIME" || die "Node 解压失败"
  rm -rf "$RUNTIME/node"
  mv "$RUNTIME/node-v$NODE_VERSION-$NODE_ARCH" "$RUNTIME/node" || die "Node 安装失败"
  rm -f "$RUNTIME/$PKG"
  NODE_BIN="$LOCAL_NODE"
  ok "已安装包内 Node $("$NODE_BIN" -v)"
fi
NODE_DIR="$(dirname "$NODE_BIN")"
export PATH="$NODE_DIR:$PATH"
NPM_BIN="$NODE_DIR/npm"

# ---------- 3. 数据库 ----------
step "3/7" "准备本地数据库"
PG_BIN="$RUNTIME/pg/bin"
PG_DATA="$WORKBENCH/data/postgres"

# 解压工具差异兜底：部分图形/第三方解压工具会丢可执行位，或把符号链接存成普通文件。
# 先修这两类问题，再判断运行时是否可用，避免用户卡在「压缩包坏了」的假故障上。
chmod +x "$PG_BIN"/* 2>/dev/null || true
chmod +x "$ROOT"/scripts-mac/*.sh 2>/dev/null || true
chmod +x "$ROOT"/*.command 2>/dev/null || true
PG_LIB="$(cd "$PG_BIN/.." 2>/dev/null && pwd)/lib"
if [ -d "$PG_LIB" ]; then
  for f in "$PG_LIB"/*.dylib; do
    [ -e "$f" ] || continue
    [ -L "$f" ] && continue
    SIZE="$(stat -f%z "$f" 2>/dev/null || echo 0)"
    if [ "${SIZE:-0}" -lt 256 ]; then
      TARGET="$(head -c 256 "$f" 2>/dev/null | tr -d '\r\n')"
      if [ -n "$TARGET" ] && [ -f "$PG_LIB/$TARGET" ]; then
        rm -f "$f" && ln -s "$TARGET" "$f"
      fi
    fi
  done
fi

[ -x "$PG_BIN/pg_ctl" ] || die "缺少数据库运行时：$PG_BIN/pg_ctl" "压缩包可能不完整，请重新获取完整安装包。"
[ -x "$PG_BIN/initdb" ] || die "缺少 initdb：$PG_BIN/initdb" "压缩包可能不完整，请重新获取完整安装包。"
"$PG_BIN/postgres" --version >/dev/null 2>&1 \
  || die "数据库运行时无法启动（动态库缺失）" "多半是解压不完整：请用系统自带「归档实用工具」重新解压，或在终端执行 unzip -o 重新解压。"
ok "数据库运行时就绪（PostgreSQL $("$PG_BIN/postgres" --version 2>/dev/null | awk '{print $NF}')）"

pg_up() { "$PG_BIN/pg_ctl" -D "$PG_DATA" status >/dev/null 2>&1; }

ENV_FILE="$WORKBENCH/.env.local"
# 密码兜底文件：万一部署中途失败，重跑时仍能连上已初始化的数据库
PASS_FILE="$WORKBENCH/data/.dbpass"
DB_PASSWORD=""
if [ -f "$ENV_FILE" ]; then
  DB_PASSWORD="$(sed -n 's#^DATABASE_URL=postgresql://[^:]*:\([^@]*\)@.*#\1#p' "$ENV_FILE" | head -1)"
fi
if [ -z "$DB_PASSWORD" ] && [ -f "$PASS_FILE" ]; then
  DB_PASSWORD="$(cat "$PASS_FILE" 2>/dev/null || true)"
fi

if [ -f "$PG_DATA/PG_VERSION" ]; then
  ok "检测到已有数据库，保留现有数据"
else
  echo "  首次部署，正在初始化数据库（约 10 秒）…"
  [ -n "$DB_PASSWORD" ] || DB_PASSWORD="$(openssl rand -hex 32 2>/dev/null || echo "lc$(date +%s)$$")"
  PWFILE="$(mktemp)"
  printf '%s' "$DB_PASSWORD" > "$PWFILE"
  chmod 600 "$PWFILE"
  mkdir -p "$(dirname "$PG_DATA")"
  "$PG_BIN/initdb" -D "$PG_DATA" -U "$DB_USER" --pwfile="$PWFILE" \
    --encoding=UTF8 --locale=en_US.UTF-8 -A scram-sha-256 > "$LOG_DIR/initdb.log" 2>&1 \
  || "$PG_BIN/initdb" -D "$PG_DATA" -U "$DB_USER" --pwfile="$PWFILE" \
    --encoding=UTF8 --locale=C -A scram-sha-256 >> "$LOG_DIR/initdb.log" 2>&1 \
  || { rm -f "$PWFILE"; die "数据库初始化失败" "日志：$LOG_DIR/initdb.log"; }
  rm -f "$PWFILE"
  mkdir -p "$(dirname "$PASS_FILE")"
  printf '%s' "$DB_PASSWORD" > "$PASS_FILE"
  chmod 600 "$PASS_FILE"
  ok "数据库已初始化（用户 ${DB_USER}，密码随机生成并已保存）"
fi

# 启动数据库（独立会话，服务退出不会连带停下）
if pg_up; then
  ok "数据库已在运行"
else
  # 端口若被本项目上次中断遗留的实例占着，先把它停掉（只认本项目自带的 postgres 二进制）
  PORT_PID="$(/usr/sbin/lsof -nP -iTCP:"$PG_PORT" -sTCP:LISTEN -t 2>/dev/null | head -1)"
  if [ -n "$PORT_PID" ]; then
    PORT_EXE="$(ps -p "$PORT_PID" -o comm= 2>/dev/null)"
    case "$PORT_EXE" in
      "$PG_BIN/postgres"|*"/pg/bin/postgres")
        echo "  发现上次遗留的数据库进程（PID ${PORT_PID}），正在回收…"
        kill -TERM "$PORT_PID" 2>/dev/null || true
        for _ in $(seq 1 15); do kill -0 "$PORT_PID" 2>/dev/null || break; sleep 1; done
        ;;
      *)
        warn "端口 ${PG_PORT} 被其他程序占用：${PORT_EXE:-未知程序}（PID ${PORT_PID}）"
        warn "可先关闭该程序，或改用其他端口重试：WB_PG_PORT=5434 bash scripts-mac/bootstrap.sh"
        ;;
    esac
  fi

  mkdir -p "$WORKBENCH/logs"
  PG_LOG="$WORKBENCH/logs/postgres.log"
  if [ -x /usr/bin/perl ]; then
    /usr/bin/perl -e 'use POSIX qw(setsid); setsid(); exec @ARGV; exit 1' \
      "$PG_BIN/pg_ctl" -D "$PG_DATA" -l "$PG_LOG" -o "-h 127.0.0.1 -p $PG_PORT" -w -t 40 start >/dev/null 2>&1
  else
    "$PG_BIN/pg_ctl" -D "$PG_DATA" -l "$PG_LOG" -o "-h 127.0.0.1 -p $PG_PORT" -w -t 40 start >/dev/null 2>&1
  fi
  for _ in $(seq 1 40); do pg_up && break; sleep 1; done
  if ! pg_up; then
    PG_ERR="$(grep -E 'FATAL|could not|Address already in use' "$PG_LOG" 2>/dev/null | tail -n 2)"
    die "数据库启动失败" "日志：$PG_LOG
  ${PG_ERR}
  若是端口被占用：先关闭占用程序，或用 WB_PG_PORT=5434 换端口重新部署。"
  fi
  ok "数据库已启动（127.0.0.1:${PG_PORT}）"
fi

# 业务库在装完依赖后创建（包内的 PostgreSQL 运行时不含 psql，统一走 Node 驱动）
unset PGPASSWORD

# ---------- 4. 配置文件 ----------
step "4/7" "写入配置"
# 已存在的配置不覆盖（保留用户填过的模型 Key、账号等），只补缺失项
env_set() {
  local key="$1" val="$2"
  grep -q "^$key=" "$ENV_FILE" 2>/dev/null || printf '%s=%s\n' "$key" "$val" >> "$ENV_FILE"
}
[ -f "$ENV_FILE" ] || : > "$ENV_FILE"
env_set "NODE_ENV" "production"
env_set "SERVER_HOST" "127.0.0.1"
env_set "SERVER_PORT" "$APP_PORT"
env_set "CLIENT_DEV_PORT" "8080"
env_set "DATABASE_URL" "postgresql://$DB_USER:$DB_PASSWORD@127.0.0.1:$PG_PORT/$DB_NAME"
env_set "DATABASE_POOL_MAX" "5"
env_set "LOCAL_STORAGE_DIR" "./data/uploads"
env_set "LOCAL_PUBLIC_BASE_URL" "http://127.0.0.1:$APP_PORT"
env_set "VITE_LOCAL_MODE" "true"
env_set "VITE_LOCAL_USER_NAME" "运营者"
env_set "VITE_API_TIMEOUT_MS" "120000"
env_set "DEEPSEEK_BASE_URL" "https://api.deepseek.com"
env_set "DEEPSEEK_MODEL" "deepseek-flash"
env_set "LOCAL_PG_BIN" "$PG_BIN"
env_set "LOCAL_PG_DATA" "$PG_DATA"
chmod 600 "$ENV_FILE"
mkdir -p "$WORKBENCH/data/uploads"
ok "配置已就绪（${ENV_FILE}）"

# ---------- 5. 依赖 ----------
step "5/7" "安装程序依赖"
cd "$WORKBENCH" || die "找不到程序目录：$WORKBENCH"
if [ -d node_modules ] && [ -f node_modules/.wb-ready ]; then
  ok "依赖已安装，跳过"
else
  echo "  首次安装约 600MB，视网速需要 3–10 分钟，请勿关闭窗口…"
  rm -f node_modules/.wb-ready 2>/dev/null
  # 国内网络优先用 npmmirror（阿里巴巴维护的 npm 官方源镜像，无需代理），
  # 显式传参而不依赖 .npmrc，避免配置文件缺失时又走慢的官方源。
  NPM_MIRROR="https://registry.npmmirror.com"
  if [ -f package-lock.json ]; then
    PATH="$NODE_DIR:$PATH" "$NPM_BIN" ci --omit=dev --no-audit --no-fund \
      --registry="$NPM_MIRROR" > "$LOG_DIR/npm-install.log" 2>&1
    NPM_STATUS=$?
  else
    PATH="$NODE_DIR:$PATH" "$NPM_BIN" install --omit=dev --no-audit --no-fund \
      --registry="$NPM_MIRROR" > "$LOG_DIR/npm-install.log" 2>&1
    NPM_STATUS=$?
  fi
  if [ "${NPM_STATUS:-1}" -ne 0 ]; then
    echo "  国内镜像安装失败，改用 npm 官方源重试…"
    PATH="$NODE_DIR:$PATH" "$NPM_BIN" ci --omit=dev --no-audit --no-fund \
      --registry=https://registry.npmjs.org --fetch-timeout=600000 >> "$LOG_DIR/npm-install.log" 2>&1 \
      || PATH="$NODE_DIR:$PATH" "$NPM_BIN" install --omit=dev --no-audit --no-fund \
      --registry=https://registry.npmjs.org --fetch-timeout=600000 >> "$LOG_DIR/npm-install.log" 2>&1 \
      || die "依赖安装失败" "日志：$LOG_DIR/npm-install.log（把最后 20 行发我即可定位）"
  fi
  : > node_modules/.wb-ready
  ok "依赖安装完成"
fi

# 构建产物：优先用包里自带的 dist，缺失时才现场构建（需额外下载开发依赖）
if [ -f dist/server/main.js ] && [ -f dist/client/index.html ]; then
  ok "程序已构建（使用随包产物，无需再编译）"
else
  warn "缺少构建产物，需要现场编译（会多下载约 700MB 开发依赖）"
  PATH="$NODE_DIR:$PATH" "$NPM_BIN" install --no-audit --no-fund > "$LOG_DIR/npm-build-deps.log" 2>&1 \
    || die "开发依赖安装失败" "日志：$LOG_DIR/npm-build-deps.log"
  PATH="$NODE_DIR:$PATH" "$NPM_BIN" run build >> "$LOG_DIR/npm-build-deps.log" 2>&1 \
    || die "编译失败" "日志：$LOG_DIR/npm-build-deps.log"
  ok "编译完成"
fi

# 发布代理（可选组件）：优先用离线包内的便携 Python 与 wheels，缺失才走本机 python3 + 联网
PY_AGENT=""
if [ "$ARCH" = "arm64" ]; then
  [ -x "$RUNTIME/py-arm64/bin/python3" ] && PY_AGENT="$RUNTIME/py-arm64/bin/python3"
else
  [ -x "$RUNTIME/py-x64/bin/python3" ] && PY_AGENT="$RUNTIME/py-x64/bin/python3"
fi
[ -z "$PY_AGENT" ] && command -v python3 >/dev/null 2>&1 && PY_AGENT="$(command -v python3)"

if [ -x "$AGENT/venv/bin/python3" ] && "$AGENT/venv/bin/python3" -c "import playwright" >/dev/null 2>&1; then
  ok "发布代理环境已存在"
elif [ -n "$PY_AGENT" ]; then
  echo "  正在准备发布代理环境（可选组件，约 1 分钟）…"
  rm -rf "$AGENT/venv" 2>/dev/null || true
  "$PY_AGENT" -m venv "$AGENT/venv" >> "$LOG_DIR/pip.log" 2>&1 || true
  if [ -x "$AGENT/venv/bin/python3" ]; then
    if ls "$AGENT"/wheels/*.whl >/dev/null 2>&1; then
      ok "使用包内离线 wheels 安装发布代理依赖"
      "$AGENT/venv/bin/python3" -m pip install -q --no-index --find-links "$AGENT/wheels" \
        -r "$AGENT/requirements.txt" >> "$LOG_DIR/pip.log" 2>&1 || true
    else
      "$AGENT/venv/bin/python3" -m pip install -q --upgrade pip >> "$LOG_DIR/pip.log" 2>&1 || true
      "$AGENT/venv/bin/python3" -m pip install -q -r "$AGENT/requirements.txt" >> "$LOG_DIR/pip.log" 2>&1 \
        || "$AGENT/venv/bin/python3" -m pip install -q -r "$AGENT/requirements.txt" \
             -i https://pypi.tuna.tsinghua.edu.cn/simple >> "$LOG_DIR/pip.log" 2>&1 \
        || true
    fi
    if "$AGENT/venv/bin/python3" -c "import playwright" >/dev/null 2>&1; then
      ok "发布代理环境就绪（自动发布可用）"
    else
      warn "发布代理依赖没装上，自动发布暂不可用（其他功能正常，日志 logs/pip.log）"
    fi
  else
    warn "创建 Python 环境失败，自动发布暂不可用（其他功能正常）"
  fi
else
  warn "本机没有 python3，跳过发布代理（自动发布不可用，其他功能正常）"
fi

# ---------- 6. 业务库与结构 ----------
step "6/7" "创建业务库并升级结构"
( set -a; . "$ENV_FILE"; set +a; cd "$WORKBENCH" && PATH="$NODE_DIR:$PATH" "$NODE_BIN" scripts/ensure-db.js ) \
  > "$LOG_DIR/migrations.log" 2>&1 \
  || die "创建业务库失败" "日志：$LOG_DIR/migrations.log"
ok "业务库 ${DB_NAME} 就绪"

( set -a; . "$ENV_FILE"; set +a; cd "$WORKBENCH" && PATH="$NODE_DIR:$PATH" "$NODE_BIN" scripts/run-migrations.js ) \
  >> "$LOG_DIR/migrations.log" 2>&1 \
  || die "数据库结构升级失败" "日志：$LOG_DIR/migrations.log（已有数据不会被删除）"
# 迁移脚本的日志是中文（「新执行 N 个迁移」），按它取真实条数，避免显示成 0 条
MIG_COUNT="$(sed -n 's/.*新执行 \([0-9][0-9]*\) 个迁移.*/\1/p' "$LOG_DIR/migrations.log" 2>/dev/null | tail -1)"
MIG_COUNT="${MIG_COUNT:-0}"
ok "数据库结构就绪（新执行 ${MIG_COUNT} 个迁移）"

# ---------- 7. 桌面图标与启动 ----------
step "7/7" "创建桌面图标并启动"

# 重装/升级时先收掉上一版残留：旧守护会不断把旧服务拉起来，导致新进程抢不到端口，
# 甚至出现「页面能开但 500」的假故障。
# 注意：只清理「本安装目录」和「本项目服务 app」的进程，绝不全局 pkill，
# 否则同一台机器上装了两套（或多个人共用）时会误杀别人的实例。
APP_PORT="$(sed -n 's/^SERVER_PORT=//p' "$ENV_FILE" 2>/dev/null | head -1)"
APP_PORT="${APP_PORT:-3000}"
stop_if_ours() {
  local pid="$1"
  [ -n "${pid:-}" ] || return 0
  kill -0 "$pid" 2>/dev/null || return 0
  if ps -p "$pid" -o command= 2>/dev/null | grep -qF "$WORKBENCH"; then
    kill -TERM "$pid" 2>/dev/null || true
  fi
}
if [ -f "$WORKBENCH/logs/workbench.pid" ]; then
  stop_if_ours "$(cat "$WORKBENCH/logs/workbench.pid" 2>/dev/null || true)"
fi
if [ -f "$ROOT/.run/workbench.pid" ]; then
  stop_if_ours "$(cat "$ROOT/.run/workbench.pid" 2>/dev/null || true)"
fi
if [ "${WB_SKIP_APPS:-0}" = "1" ]; then
  # 测试模式：不碰用户的图标与后台守护 app，避免影响同机已装好的实例
  :
else
  pkill -f "$HOME/Applications/${PRODUCT}服务.app/Contents/MacOS/launcher" 2>/dev/null || true
fi
PORT_PID="$(/usr/sbin/lsof -nP -iTCP:"$APP_PORT" -sTCP:LISTEN -t 2>/dev/null | head -1)"
stop_if_ours "${PORT_PID:-}"
sleep 1

if [ "${WB_SKIP_APPS:-0}" = "1" ]; then
  ok "已跳过桌面图标创建（测试模式）"
else
  bash "$ROOT/scripts-mac/make-apps.sh" "$ROOT" > "$LOG_DIR/make-apps.log" 2>&1 \
    || warn "桌面图标创建失败（不影响使用，可手动访问 http://127.0.0.1:${APP_PORT}）"
  grep -q "已生成" "$LOG_DIR/make-apps.log" 2>/dev/null && ok "桌面图标已创建"
fi

bash "$ROOT/scripts-mac/prod-start.sh" > "$LOG_DIR/start.log" 2>&1
START_STATUS=$?

# 等待就绪
READY=""
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 "http://127.0.0.1:$APP_PORT/api/health" >/dev/null 2>&1; then READY=1; break; fi
  sleep 1
done

# 接口通不代表页面能渲染（空库首启偶发 500），这里再确认首页；失败就自动重启一次
home_ok() { curl -fsS --max-time 5 "http://127.0.0.1:$APP_PORT/" >/dev/null 2>&1; }
if [ -n "$READY" ] && ! home_ok; then
  warn "首页自检未通过，正在自动重启一次…"
  bash "$ROOT/scripts-mac/prod-stop.sh" >/dev/null 2>&1 || true
  pkill -f "dist/server/main.js" 2>/dev/null || true
  sleep 1
  bash "$ROOT/scripts-mac/prod-start.sh" > "$LOG_DIR/start.log" 2>&1 || true
  READY=""
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 2 "http://127.0.0.1:$APP_PORT/api/health" >/dev/null 2>&1 && home_ok; then READY=1; break; fi
    sleep 1
  done
fi

echo ""
if [ -n "$READY" ]; then
  # 交给后台守护接管：部署窗口关掉后服务也不会跟着消失（守护缺失时才跳过）
  SVC_APP="$HOME/Applications/${PRODUCT}服务.app"
  if [ -d "$SVC_APP" ]; then
    open -a "$SVC_APP" >/dev/null 2>&1 || true
  fi

  printf '\033[1;32m==============================================\033[0m\n'
  printf '\033[1;32m  部署完成，工作台已启动\033[0m\n'
  printf '\033[1;32m==============================================\033[0m\n'
  echo ""
  echo "  访问地址：http://127.0.0.1:$APP_PORT"
  echo "  以后使用：双击桌面上的「${PRODUCT}」"
  echo ""
  echo "  下一步（只需做一次）："
  echo "   1. 进入「设置 → AI 接口配置」，填 DeepSeek API Key，点保存并测试连接"
  echo "   2. 在基础数据里建客户与账号"
  echo "   3. 发布页扫码登录抖音、视频号（需要本机装有 Google Chrome）"
  echo ""
  if [ "${WB_NO_BROWSER:-0}" = "1" ]; then
    : # 自动化测试时不弹浏览器
  elif [ -d "/Applications/Google Chrome.app" ]; then
    open -a "Google Chrome" "http://127.0.0.1:$APP_PORT" >/dev/null 2>&1 || open "http://127.0.0.1:$APP_PORT" >/dev/null 2>&1
  else
    warn "没检测到 Google Chrome：自动发布与采集需要它，建议先安装再使用相关功能"
    open "http://127.0.0.1:$APP_PORT" >/dev/null 2>&1 || true
  fi
  exit 0
else
  printf '\033[1;33m==============================================\033[0m\n'
  printf '\033[1;33m  部署完成，但服务没有正常启动\033[0m\n'
  printf '\033[1;33m==============================================\033[0m\n'
  echo ""
  echo "  请把下面两个文件发给技术同学或 AI 助手："
  echo "   $LOG_DIR/start.log"
  echo "   $WORKBENCH/logs/workbench-supervisor.log"
  echo ""
  tail -n 12 "$LOG_DIR/start.log" 2>/dev/null
  exit 1
fi
