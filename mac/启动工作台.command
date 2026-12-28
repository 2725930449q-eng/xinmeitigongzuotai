#!/bin/bash
# 双击运行：打开工作台（服务没跑会自动拉起）
cd "$(dirname "$0")" || exit 1
PORT="$(sed -n 's/^SERVER_PORT=//p' local-workbench/.env.local 2>/dev/null | head -1)"
PORT="${PORT:-3000}"
URL="http://127.0.0.1:$PORT"

if ! curl -fsS -o /dev/null --max-time 2 "$URL/api/health" 2>/dev/null; then
  bash scripts-mac/prod-start.sh
fi
if [ -d "/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL"
else
  open "$URL"
fi
