#!/bin/bash
cd "$(dirname "$0")" || exit 1
bash scripts-mac/prod-stop.sh
echo ""
read -r -p "按回车关闭窗口…" _
