#!/usr/bin/env bash
# 安装开机自启（launchd），家目录下生成两个 plist
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LAUNCH_DIR="$HOME/Library/LaunchAgents"
NODE_BIN="$(command -v node)"
NODE_DIR="$(dirname "$NODE_BIN")"
# launchd 不继承登录 shell 的 PATH，把 node、本地编译的 PostgreSQL、~/bin 都写进去
SERVICE_PATH="$NODE_DIR:$HOME/pg17/bin:$HOME/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
mkdir -p "$LAUNCH_DIR" "$ROOT/.run"

write_plist() {
  local label="$1" workdir="$2" script="$3" logfile="$4"
  local plist="$LAUNCH_DIR/$label.plist"
  cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE_BIN</string>
    <string>$script</string>
  </array>
  <key>WorkingDirectory</key><string>$workdir</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$logfile</string>
  <key>StandardErrorPath</key><string>$logfile</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$SERVICE_PATH</string>
  </dict>
</dict>
</plist>
EOF
  launchctl unload "$plist" 2>/dev/null || true
  launchctl load "$plist"
  echo "· 已安装 $label"
}

write_plist "com.liangce.workbench" "$ROOT/local-workbench" "scripts/supervise-workbench.js" "$ROOT/local-workbench/logs/supervisor.out"
write_plist "com.liangce.agent" "$ROOT/local-agent-working" "scripts/supervise-agent.js" "$ROOT/local-agent-working/logs/agent-supervisor.out"

echo ""
echo "✅ 已设置开机自启"
echo "   卸载：bash scripts-mac/uninstall-autostart.sh"
