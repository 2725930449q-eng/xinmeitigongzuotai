#!/usr/bin/env bash
# 兼容旧命令名：启动工作台与发布代理（等价 start-all.sh）
set -euo pipefail
exec bash "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/start-all.sh" "$@"
