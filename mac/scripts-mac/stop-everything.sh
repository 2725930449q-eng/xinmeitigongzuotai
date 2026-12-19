#!/usr/bin/env bash
# 完全停止工作台：守护进程 + 前后端 + 发布代理 + 数据库
# 用法：bash scripts-mac/stop-everything.sh
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PIDFILES="$HOME/Library/Logs/liangce-service.pid $HOME/Library/Logs/liangce-launcher.pid"

for PIDFILE in $PIDFILES; do
  [ -f "$PIDFILE" ] || continue
  PID="$(cat "$PIDFILE" 2>/dev/null)"
  if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
    kill "$PID" 2>/dev/null || true
    echo "· 已停止守护进程（PID ${PID}）"
  fi
  rm -f "$PIDFILE"
done
[ -f "$HOME/Library/Logs/liangce-service.pid" ] || echo "· 守护进程未在运行"

bash "$ROOT/scripts-mac/stop-all.sh" 2>/dev/null | sed 's/^/· /'

PG_BIN="$ROOT/.runtime/pg/bin"
PG_DATA="$ROOT/local-workbench/data/postgres"
if [ -x "$PG_BIN/pg_ctl" ] && "$PG_BIN/pg_ctl" -D "$PG_DATA" status >/dev/null 2>&1; then
  "$PG_BIN/pg_ctl" -D "$PG_DATA" -m fast stop >/dev/null 2>&1 && echo "· 数据库已停止"
else
  echo "· 数据库未在运行"
fi

echo "已全部停止"
