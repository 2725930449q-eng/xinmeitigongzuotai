#!/bin/bash
# 双击运行：自动完成全部部署（装运行时、建库、装依赖、建图标、启动）
cd "$(dirname "$0")" || exit 1
bash scripts-mac/bootstrap.sh
echo ""
read -r -p "按回车关闭窗口…" _
