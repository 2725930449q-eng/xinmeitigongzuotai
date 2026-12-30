#!/usr/bin/env bash
# 写入本机 AI 配置（文字模型）。只写到本机 data/ai-settings.json，不进 Git。
#
# 用法：
#   bash scripts-mac/configure-ai.sh sk-xxxx
#   bash scripts-mac/configure-ai.sh sk-xxxx deepseek-flash https://api.deepseek.com
set -euo pipefail

KEY="${1:-}"
MODEL="${2:-deepseek-flash}"
BASE="${3:-https://api.deepseek.com}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKBENCH="$ROOT/local-workbench"
TARGET="$WORKBENCH/data/ai-settings.json"

[ -n "$KEY" ] || { echo "用法：bash scripts-mac/configure-ai.sh <DEEPSEEK_API_KEY> [model] [baseUrl]"; exit 1; }

mkdir -p "$WORKBENCH/data"

# 用 python 写 JSON，避免 shell 转义问题
python3 - "$TARGET" "$BASE" "$MODEL" "$KEY" <<'PY'
import json
import sys
from pathlib import Path

target, base, model, key = sys.argv[1:5]
Path(target).write_text(
    json.dumps({"baseUrl": base, "model": model, "apiKey": key}, ensure_ascii=False, indent=2),
    encoding="utf-8",
)
PY

chmod 600 "$TARGET" 2>/dev/null || true
echo "已写入 ${TARGET}（模型 ${MODEL}）"
echo "如果服务已在运行，需要重启一次：bash scripts-mac/stop-all.sh && bash scripts-mac/start-all.sh"
