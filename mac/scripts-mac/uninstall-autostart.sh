#!/usr/bin/env bash
# 取消开机自启
set -uo pipefail

LAUNCH_DIR="$HOME/Library/LaunchAgents"

for label in com.liangce.workbench com.liangce.agent; do
  plist="$LAUNCH_DIR/$label.plist"
  if [ -f "$plist" ]; then
    launchctl unload "$plist" 2>/dev/null || true
    rm -f "$plist"
    echo "· 已移除 $label"
  else
    echo "· $label 未安装"
  fi
done

echo "完成"
