#!/usr/bin/env bash
# 查看工作台运行状态（生产模式：单端口同时提供页面与接口）
# 用法：bash scripts-mac/status.sh
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
WORKBENCH="$ROOT/local-workbench"
ENV_FILE="$WORKBENCH/.env.local"
APP_PORT="$(sed -n 's/^SERVER_PORT=//p' "$ENV_FILE" 2>/dev/null | head -1)"
APP_PORT="${APP_PORT:-3000}"
PG_BIN="$ROOT/.runtime/pg/bin"
PG_DATA="$WORKBENCH/data/postgres"
if [ -f "$ENV_FILE" ]; then
  v="$(grep -E '^LOCAL_PG_BIN=' "$ENV_FILE" | head -1 | cut -d= -f2-)"; [ -n "$v" ] && PG_BIN="$v"
  v="$(grep -E '^LOCAL_PG_DATA=' "$ENV_FILE" | head -1 | cut -d= -f2-)"; [ -n "$v" ] && PG_DATA="$v"
fi

echo "安装位置：$ROOT"
echo ""

if [ -x "$PG_BIN/pg_ctl" ] && "$PG_BIN/pg_ctl" -D "$PG_DATA" status >/dev/null 2>&1; then
  echo "数据库    运行中"
else
  echo "数据库    未运行"
fi

SUP_PID="$(cat "$WORKBENCH/logs/workbench.pid" 2>/dev/null || true)"
if [ -n "${SUP_PID:-}" ] && kill -0 "$SUP_PID" 2>/dev/null; then
  echo "守护进程  运行中（PID ${SUP_PID}）"
else
  echo "守护进程  未运行"
fi

HEALTH="$(curl -fsS --max-time 3 "http://127.0.0.1:$APP_PORT/api/health" 2>/dev/null)"
if [ -n "$HEALTH" ]; then
  APP_VER="$(printf '%s' "$HEALTH" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')"
  echo "接口      http://127.0.0.1:${APP_PORT}/api/health  正常（v${APP_VER:-未知}）"
else
  echo "接口      http://127.0.0.1:${APP_PORT}/api/health  无响应"
fi

CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$APP_PORT/" 2>/dev/null)"
echo "页面      http://127.0.0.1:${APP_PORT}/   HTTP ${CODE:-000}"

if [ -x "$ROOT/local-agent-working/venv/bin/python3" ]; then
  AG_PID="$(cat "$ROOT/.run/agent.pid" 2>/dev/null || true)"
  if [ -n "${AG_PID:-}" ] && kill -0 "$AG_PID" 2>/dev/null; then
    echo "发布代理  运行中（PID ${AG_PID}）"
  else
    echo "发布代理  已安装但未运行"
  fi
else
  echo "发布代理  未安装（自动发布不可用，其他功能正常）"
fi

echo ""
if [ -d "$HOME/Desktop/良策新媒体工作台.app" ]; then
  echo "桌面图标  已创建"
else
  echo "桌面图标  未创建（可重新执行 bash scripts-mac/make-apps.sh）"
fi
if [ -d "$HOME/Applications/良策新媒体工作台服务.app" ]; then
  echo "后台服务  已安装"
else
  echo "后台服务  未安装（服务不会自动拉起）"
fi
