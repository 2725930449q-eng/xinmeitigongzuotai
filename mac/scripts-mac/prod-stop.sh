#!/usr/bin/env bash
# 完全停止工作台：守护进程 + 工作台服务 + 发布代理 + 数据库
# 用法：bash scripts-mac/prod-stop.sh
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
WORKBENCH="$ROOT/local-workbench"
RUN_DIR="$ROOT/.run"

stop_pidfile() {
  local name="$1" pidfile="$2"
  [ -f "$pidfile" ] || { echo "· $name 未在运行"; return; }
  local pid
  pid="$(cat "$pidfile" 2>/dev/null)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    pkill -TERM -P "$pid" 2>/dev/null || true
    kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 10); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
    kill -KILL "$pid" 2>/dev/null || true
    echo "· $name 已停止（PID ${pid}）"
  else
    echo "· $name 进程已不存在"
  fi
  rm -f "$pidfile"
}

# 守护进程里记录的 PID 是守护自身，先停它，避免它把服务又拉起来
stop_pidfile "守护进程" "$HOME/Library/Logs/liangce-service.pid"
stop_pidfile "工作台守护" "$WORKBENCH/logs/workbench.pid"
stop_pidfile "工作台" "$RUN_DIR/workbench.pid"
stop_pidfile "发布代理" "$RUN_DIR/agent.pid"

# 兜底：只清理本项目路径下的残留进程，避免误杀其他程序
for pat in "$WORKBENCH/scripts/supervise-prod.js" "$WORKBENCH/dist/server/main.js" "$ROOT/local-agent-working/local_agent.py"; do
  pgrep -f "$pat" 2>/dev/null | while read -r p; do kill -TERM "$p" 2>/dev/null || true; done
done

# 自动化专用 Chrome（只杀带 browser_profiles 的，不动日常浏览器）
pgrep -f "browser_profiles" >/dev/null 2>&1 && { pkill -f "browser_profiles" 2>/dev/null || true; echo "· 已清理自动化 Chrome"; }

PG_BIN="$(sed -n 's/^LOCAL_PG_BIN=//p' "$WORKBENCH/.env.local" 2>/dev/null | head -1)"
PG_DATA="$(sed -n 's/^LOCAL_PG_DATA=//p' "$WORKBENCH/.env.local" 2>/dev/null | head -1)"
[ -n "$PG_BIN" ] || PG_BIN="$ROOT/.runtime/pg/bin"
[ -n "$PG_DATA" ] || PG_DATA="$WORKBENCH/data/postgres"
if [ -x "$PG_BIN/pg_ctl" ] && "$PG_BIN/pg_ctl" -D "$PG_DATA" status >/dev/null 2>&1; then
  "$PG_BIN/pg_ctl" -D "$PG_DATA" -m fast stop >/dev/null 2>&1 && echo "· 数据库已停止"
else
  echo "· 数据库未在运行"
fi

echo "已全部停止"
