#!/usr/bin/env bash
# 启动工作台 + 发布代理（后台运行，日志在 logs/）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKBENCH="$ROOT/local-workbench"
AGENT="$ROOT/local-agent-working"
RUN_DIR="$ROOT/.run"
mkdir -p "$RUN_DIR" "$WORKBENCH/logs" "$AGENT/logs"

NODE_BIN="$(command -v node)"
[ -z "$NODE_BIN" ] && { echo "找不到 node，请先 brew install node"; exit 1; }

start_one() {
  local name="$1" workdir="$2" script="$3" logfile="$4"
  local pidfile="$RUN_DIR/$name.pid"

  if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    echo "· $name 已在运行（PID $(cat "$pidfile")）"
    return
  fi

  cd "$workdir"
  nohup "$NODE_BIN" "$script" >> "$logfile" 2>&1 &
  echo $! > "$pidfile"
  echo "· $name 已启动（PID $!），日志：$logfile"
}

start_one "workbench" "$WORKBENCH" "scripts/supervise-workbench.js" "$WORKBENCH/logs/supervisor.out"
sleep 2
start_one "agent" "$AGENT" "scripts/supervise-agent.js" "$AGENT/logs/agent-supervisor.out"

echo ""
echo "等待服务就绪…"
for i in $(seq 1 40); do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1 || curl -fsS http://127.0.0.1:3000/ >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

echo ""
echo "✅ 工作台地址：http://127.0.0.1:8080"
echo "   后端接口：http://127.0.0.1:3000"
echo ""
echo "打开工作台：open http://127.0.0.1:8080"
