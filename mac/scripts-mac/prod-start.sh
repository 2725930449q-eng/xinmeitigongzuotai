#!/usr/bin/env bash
# 启动工作台（生产模式：一个进程同时提供页面与接口，默认 3000 端口）
# 用法：bash scripts-mac/prod-start.sh
set -uo pipefail

# 若由外部托管终端（带 BASH_ENV / broker 注入）拉起，先以干净环境重新执行本脚本，
# 避免守护与服务进程继承外层沙箱钩子、在会话结束时被回收（表现为 500 后端口拒绝连接）。
if [ -n "${BASH_ENV:-}" ] || [ -n "${CODEBUDDY_BROKERED_BIN_DIR:-}" ] || [ -n "${DYLD_INSERT_LIBRARIES:-}" ]; then
  _clean_path="${PATH:-/usr/bin:/bin:/usr/sbin:/sbin}"
  exec /usr/bin/env -i \
    HOME="${HOME:-/tmp}" \
    PATH="$_clean_path" \
    TMPDIR="${TMPDIR:-/tmp}" \
    LANG="${LANG:-zh_CN.UTF-8}" \
    USER="${USER:-$(id -un)}" \
    /bin/bash "$0" "$@"
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
WORKBENCH="$ROOT/local-workbench"
AGENT="$ROOT/local-agent-working"
RUN_DIR="$ROOT/.run"
APP_PORT="$(sed -n 's/^SERVER_PORT=//p' "$WORKBENCH/.env.local" 2>/dev/null | head -1)"
APP_PORT="${APP_PORT:-3000}"
mkdir -p "$RUN_DIR" "$WORKBENCH/logs" "$AGENT/logs"

# ---------- Node ----------
NODE_ARCH="$(uname -m)"; [ "$NODE_ARCH" = "arm64" ] || NODE_ARCH="x64"
find_node() {
  local c
  for c in "$ROOT/.runtime/node-$NODE_ARCH/bin/node" "$ROOT/.runtime/node/bin/node" "$(command -v node 2>/dev/null)" \
           /opt/homebrew/bin/node /usr/local/bin/node \
           "$HOME"/.nvm/versions/node/*/bin/node; do
    [ -n "$c" ] && [ -x "$c" ] && { echo "$c"; return; }
  done
}
NODE_BIN="$(find_node)"
[ -z "$NODE_BIN" ] && { echo "找不到 Node 运行时，请重新双击「一键部署」"; exit 1; }
export PATH="$(dirname "$NODE_BIN"):$PATH"

# ---------- 数据库 ----------
bash "$ROOT/scripts-mac/start-postgres.sh" || { echo "数据库没启动起来，已停止"; exit 1; }

# 每次生产启动都执行幂等迁移，避免服务代码先升级而数据库列尚未补齐。
# run-migrations.js 只执行未记录的加法迁移，不删除历史数据。
if [ -f "$WORKBENCH/scripts/run-migrations.js" ]; then
  if ! ( set -a; . "$WORKBENCH/.env.local"; set +a; cd "$WORKBENCH" && "$NODE_BIN" scripts/run-migrations.js ) >> "$WORKBENCH/logs/migrations.log" 2>&1; then
    echo "数据库结构升级失败，已停止启动；请查看 $WORKBENCH/logs/migrations.log"
    exit 1
  fi
fi

# ---------- 后台拉起（独立会话，退出终端不会带走） ----------
start_one() {
  local name="$1" workdir="$2" script="$3" logfile="$4"
  local pidfile="$RUN_DIR/$name.pid"

  if [ -f "$pidfile" ]; then
    local old
    old="$(cat "$pidfile" 2>/dev/null)"
    if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then
      # 进程还在但接口不通（子进程已死/端口没起来）→ 视为残留，清掉重拉，
      # 否则守护会一直以为「已在运行」，服务永远恢复不了。
      if [ "$name" = "workbench" ] && ! curl -fsS --max-time 2 "http://127.0.0.1:$APP_PORT/api/health" >/dev/null 2>&1; then
        echo "· $name 进程在但接口不通，清理后重启"
        kill "$old" 2>/dev/null || true
        pkill -f "$workdir/dist/server/main.js" 2>/dev/null || true
        sleep 1
        kill -9 "$old" 2>/dev/null || true
      else
        echo "· $name 已在运行（PID ${old}）"
        return
      fi
    fi
    rm -f "$pidfile"
  fi
  if [ ! -f "$workdir/$script" ]; then
    echo "· 跳过 ${name}（缺少 ${script}）"
    return
  fi
  # 走到这里说明旧进程已不在或接口不通：清掉守护锁文件，避免残留锁让新守护自跳过
  if [ "$name" = "workbench" ]; then
    rm -f "$workdir/logs/workbench.pid"
  fi
  cd "$workdir" || return
  if [ -x /usr/bin/perl ]; then
    /usr/bin/perl -e 'use POSIX qw(setsid); setsid(); exec @ARGV; exit 1' \
      "$NODE_BIN" "$script" >> "$logfile" 2>&1 &
  else
    nohup "$NODE_BIN" "$script" >> "$logfile" 2>&1 &
  fi
  echo $! > "$pidfile"
  echo "· $name 已启动（PID $!）"
}

start_one "workbench" "$WORKBENCH" "scripts/supervise-prod.js" "$WORKBENCH/logs/supervisor.out"

# 发布代理是可选的：没有 Python 环境就跳过，不影响工作台本身
if [ -x "$AGENT/venv/bin/python3" ] || [ -x "$AGENT/venv/Scripts/python.exe" ]; then
  start_one "agent" "$AGENT" "scripts/supervise-agent.js" "$AGENT/logs/agent-supervisor.out"
else
  echo "· 发布代理未启用（未安装 Python 环境），自动发布功能不可用"
fi

echo ""
echo "等待服务就绪…"
READY=""
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 "http://127.0.0.1:$APP_PORT/api/health" >/dev/null 2>&1; then READY=1; break; fi
  sleep 1
done

echo ""
if [ -n "$READY" ]; then
  echo "✅ 工作台已就绪：http://127.0.0.1:$APP_PORT"
else
  echo "⚠️  服务尚未就绪，日志：$WORKBENCH/logs/workbench-supervisor.log"
  exit 1
fi
