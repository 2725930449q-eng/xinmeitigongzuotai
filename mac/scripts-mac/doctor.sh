#!/usr/bin/env bash
# 良策新媒体工作台 · macOS 体检 / 验收
#
# 用法：
#   bash scripts-mac/doctor.sh          部署前体检（只看环境，不要求已部署）
#   bash scripts-mac/doctor.sh --after  部署后验收（接口、页面、数据库、图标）
#
# 退出码：0 = 通过（可以有警告），1 = 有阻塞项。
# 最后一行固定打印「结果：PASS / FAIL」，便于 AI 或脚本直接判断。
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
WORKBENCH="$ROOT/local-workbench"
AGENT="$ROOT/local-agent-working"
RUNTIME="$ROOT/.runtime"
ENV_FILE="$WORKBENCH/.env.local"
MODE="${1:-}"

APP_PORT="$(sed -n 's/^SERVER_PORT=//p' "$ENV_FILE" 2>/dev/null | head -1)"
APP_PORT="${APP_PORT:-3000}"
PG_BIN="$RUNTIME/pg/bin"
PG_DATA="$WORKBENCH/data/postgres"
if [ -f "$ENV_FILE" ]; then
  v="$(grep -E '^LOCAL_PG_BIN=' "$ENV_FILE" | head -1 | cut -d= -f2-)"; [ -n "$v" ] && PG_BIN="$v"
  v="$(grep -E '^LOCAL_PG_DATA=' "$ENV_FILE" | head -1 | cut -d= -f2-)"; [ -n "$v" ] && PG_DATA="$v"
fi

ok=0; fail=0; warn=0
pass() { printf '  \033[1;32m✓\033[0m %s\n' "$1"; ok=$((ok + 1)); }
bad()  { printf '  \033[1;31m✗\033[0m %s\n' "$1"; fail=$((fail + 1)); }
note() { printf '  \033[1;33m!\033[0m %s\n' "$1"; warn=$((warn + 1)); }
title() { printf '\n\033[1;36m%s\033[0m\n' "$1"; }

title "系统"
if [ "$(uname -s)" = "Darwin" ]; then
  pass "macOS $(sw_vers -productVersion 2>/dev/null || echo '')（$(uname -m)）"
else
  bad "不是 macOS（当前 $(uname -s)）——这个包只支持 Mac"
fi

title "Node 运行时"
NODE_BIN=""
NODE_ARCH="$(uname -m)"; [ "$NODE_ARCH" = "arm64" ] || NODE_ARCH="x64"
for c in "$RUNTIME/node-$NODE_ARCH/bin/node" "$RUNTIME/node/bin/node" "$(command -v node 2>/dev/null)" \
         /opt/homebrew/bin/node /usr/local/bin/node \
         "$HOME"/.nvm/versions/node/*/bin/node; do
  if [ -n "$c" ] && [ -x "$c" ]; then NODE_BIN="$c"; break; fi
done
if [ -n "$NODE_BIN" ]; then
  NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  if [ "${NODE_MAJOR:-0}" -ge 22 ]; then
    pass "Node $("$NODE_BIN" -v)（${NODE_BIN}）"
  else
    note "本机 Node $("$NODE_BIN" -v) 低于 22，部署时会自动下载包内运行时"
  fi
else
  note "本机没有 Node —— 部署时会自动下载（需要联网，约 50MB）"
fi

title "数据库运行时"
if [ -x "$PG_BIN/pg_ctl" ] && [ -x "$PG_BIN/initdb" ]; then
  pass "随包 PostgreSQL $("$PG_BIN/postgres" --version 2>/dev/null | awk '{print $NF}')"
else
  bad "缺少 .runtime/pg（压缩包不完整，请重新解压）"
fi

title "浏览器"
if [ -d "/Applications/Google Chrome.app" ]; then
  pass "Google Chrome 已安装"
else
  note "没装 Google Chrome：扫码登录与自动发布用不了，其他功能正常"
fi

title "目录与配置"
if [ -d "$WORKBENCH" ] && [ -d "$AGENT" ]; then
  pass "程序目录完整"
else
  bad "缺少 local-workbench 或 local-agent-working 目录"
fi

if [ -f "$ENV_FILE" ]; then
  pass "已生成 local-workbench/.env.local"
else
  note "还没有 .env.local（首次部署会自动生成）"
fi

if [ -d "$WORKBENCH/node_modules" ]; then
  pass "程序依赖已安装"
else
  note "依赖未安装（首次部署会自动安装，约 600MB）"
fi

if [ -f "$WORKBENCH/dist/server/main.js" ] && [ -f "$WORKBENCH/dist/client/index.html" ]; then
  pass "程序已构建（随包产物，无需编译）"
else
  bad "缺少 dist 构建产物（压缩包不完整，或需要重新构建）"
fi

if [ -x "$AGENT/venv/bin/python3" ]; then
  pass "发布代理环境已就绪"
else
  note "发布代理环境未创建（可选组件，自动发布不可用）"
fi

if [ -f "$WORKBENCH/data/ai-settings.json" ]; then
  pass "AI 接口已配置"
else
  note "还没配置 AI 接口（部署后在「设置 → AI 接口配置」填 Key）"
fi

if [ "$MODE" = "--after" ]; then
  title "运行状态（部署验收）"
  if [ -x "$PG_BIN/pg_ctl" ] && "$PG_BIN/pg_ctl" -D "$PG_DATA" status >/dev/null 2>&1; then
    pass "数据库运行中"
  else
    bad "数据库没在运行：bash scripts-mac/start-postgres.sh"
  fi

  HEALTH="$(curl -fsS --max-time 5 "http://127.0.0.1:$APP_PORT/api/health" 2>/dev/null)"
  if [ -n "$HEALTH" ]; then
    APP_VER="$(printf '%s' "$HEALTH" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')"
    pass "接口 /api/health 正常（版本 ${APP_VER:-未知}）"
  else
    bad "接口无响应：看 local-workbench/logs/workbench-supervisor.log"
  fi

  CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "http://127.0.0.1:$APP_PORT/" 2>/dev/null)"
  if [ "$CODE" = "200" ]; then
    pass "首页 http://127.0.0.1:$APP_PORT/ 返回 200"
  else
    bad "首页返回 HTTP ${CODE:-000}（空库首启偶发 500，可重跑 bash scripts-mac/prod-start.sh）"
  fi

  SUP_PID="$(cat "$WORKBENCH/logs/workbench.pid" 2>/dev/null || true)"
  if [ -n "${SUP_PID:-}" ] && kill -0 "$SUP_PID" 2>/dev/null; then
    pass "后台守护在运行（PID ${SUP_PID}，掉线会自动拉起）"
  else
    note "后台守护未运行：双击桌面图标或 open -a \"$HOME/Applications/良策新媒体工作台服务.app\""
  fi

  if [ -d "$HOME/Desktop/良策新媒体工作台.app" ]; then
    pass "桌面启动图标已创建"
  else
    note "桌面图标未创建：bash scripts-mac/make-apps.sh"
  fi
fi

title "结果"
printf '  通过 %d 项，警告 %d 项，失败 %d 项\n' "$ok" "$warn" "$fail"

if [ "$fail" -gt 0 ]; then
  printf '\n\033[1;31m有阻塞项，先按上面的提示处理，再重新运行。\033[0m\n'
  echo "结果：FAIL"
  exit 1
fi

printf '\n\033[1;32m检查通过。\033[0m\n'
echo "结果：PASS"
