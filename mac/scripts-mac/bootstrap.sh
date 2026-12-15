#!/usr/bin/env bash
# 兼容旧命令名：幂等部署/升级（等价 deploy.sh：环境自检 → 依赖/构建 → 启动 → 验收）
set -euo pipefail
exec bash "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/deploy.sh" "$@"
