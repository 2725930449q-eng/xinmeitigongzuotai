#!/usr/bin/env bash
# 查看运行状态
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$ROOT/.run"

check() {
  local name="$1" pidfile="$RUN_DIR/$1.pid"
  if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    printf '%-10s 运行中（PID %s）\n' "$name" "$(cat "$pidfile")"
  else
    printf '%-10s 未运行\n' "$name"
  fi
}

check workbench
check agent

echo ""
if curl -fsS -o /dev/null http://127.0.0.1:3000/api/accounts 2>/dev/null; then
  echo "后端 http://127.0.0.1:3000  可访问"
else
  echo "后端 http://127.0.0.1:3000  无响应"
fi

if curl -fsS -o /dev/null http://127.0.0.1:8080/ 2>/dev/null; then
  echo "前端 http://127.0.0.1:8080  可访问"
else
  echo "前端 http://127.0.0.1:8080  无响应"
fi

echo ""
echo "自动化 Chrome 进程数：$(pgrep -f 'browser_profiles' 2>/dev/null | wc -l | tr -d ' ')"
