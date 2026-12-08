#!/usr/bin/env bash
# 停止工作台 + 发布代理，并清理残留的自动化 Chrome
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$ROOT/.run"

stop_one() {
  local name="$1"
  local pidfile="$RUN_DIR/$name.pid"
  if [ ! -f "$pidfile" ]; then
    echo "· $name 未在运行"
    return
  fi
  local pid
  pid="$(cat "$pidfile")"
  if kill -0 "$pid" 2>/dev/null; then
    # 连同子进程一起结束
    pkill -TERM -P "$pid" 2>/dev/null || true
    kill -TERM "$pid" 2>/dev/null || true
    for i in $(seq 1 10); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.5
    done
    kill -0 "$pid" 2>/dev/null && kill -KILL "$pid" 2>/dev/null || true
    echo "· $name 已停止（PID ${pid}）"
  else
    echo "· $name 进程已不存在"
  fi
  rm -f "$pidfile"
}

stop_one "agent"
stop_one "workbench"

# 清理自动化专用 Chrome（只杀带 browser_profiles 的，不动你日常浏览器）
if pgrep -f "browser_profiles" >/dev/null 2>&1; then
  pkill -f "browser_profiles" 2>/dev/null || true
  echo "· 已清理自动化 Chrome"
fi

echo "完成"
