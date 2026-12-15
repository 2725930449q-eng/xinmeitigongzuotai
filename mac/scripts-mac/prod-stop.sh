#!/usr/bin/env bash
# 兼容旧命令名：完整停止工作台与发布代理（等价 stop-all.sh）
set -euo pipefail
exec bash "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/stop-all.sh" "$@"
