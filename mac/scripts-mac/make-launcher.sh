#!/usr/bin/env bash
# 生成两个 app（本机定制，替代官方单 app 方案）：
#   1) ~/Applications/良策新媒体工作台服务.app  后台守护，LSUIElement，不在 Dock 显示
#   2) ~/Desktop/良策新媒体工作台.app            桌面启动器，秒开浏览器，不常驻
#
# 为什么要拆两个：
#   - 脚本型 app 一旦退出，系统会连带结束它启动的服务 → 守护必须常驻
#   - 常驻的 app 再次双击只会被“激活”，不会重新执行脚本 → 打开页面的动作要独立出来
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SVC_NAME="良策新媒体工作台服务"
LCH_NAME="良策新媒体工作台"
SVC_APP="$HOME/Applications/$SVC_NAME.app"
LCH_APP="$HOME/Desktop/$LCH_NAME.app"
LOGO="$ROOT/local-workbench/client/public/liangce-logo.png"
NODE_DIR="$(dirname "$(command -v node 2>/dev/null || echo /usr/local/bin/node)")"
URL="http://127.0.0.1:8080"

[ -f "$LOGO" ] || { echo "找不到 Logo：$LOGO"; exit 1; }

# ---------- 图标 ----------
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
ICONSET="$TMP/AppIcon.iconset"
mkdir -p "$ICONSET"
for size in 16 32 64 128 256 512; do
  sips -z "$size" "$size" "$LOGO" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
done
sips -z 32 32 "$LOGO" --out "$ICONSET/icon_16x16@2x.png" >/dev/null
sips -z 64 64 "$LOGO" --out "$ICONSET/icon_32x32@2x.png" >/dev/null
sips -z 128 128 "$LOGO" --out "$ICONSET/icon_64x64@2x.png" >/dev/null
sips -z 256 256 "$LOGO" --out "$ICONSET/icon_128x128@2x.png" >/dev/null
sips -z 512 512 "$LOGO" --out "$ICONSET/icon_256x256@2x.png" >/dev/null
sips -z 1024 1024 "$LOGO" --out "$ICONSET/icon_512x512@2x.png" >/dev/null
iconutil -c icns "$ICONSET" -o "$TMP/AppIcon.icns"

write_plist() {
  local app="$1" name="$2" bundle="$3" bg="$4"
  cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$name</string>
  <key>CFBundleDisplayName</key><string>$name</string>
  <key>CFBundleIdentifier</key><string>$bundle</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>launcher</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
$bg
</dict>
</plist>
PLIST
  cp "$TMP/AppIcon.icns" "$app/Contents/Resources/AppIcon.icns"
  xattr -dr com.apple.quarantine "$app" 2>/dev/null || true
}

# ---------- 守护 app ----------
rm -rf "$SVC_APP"
mkdir -p "$SVC_APP/Contents/MacOS" "$SVC_APP/Contents/Resources"
write_plist "$SVC_APP" "$SVC_NAME" "com.liangce.workbench.service" "  <key>LSUIElement</key><true/>"

cat > "$SVC_APP/Contents/MacOS/launcher" <<LAUNCHER
#!/bin/bash
# 后台守护：保持数据库、工作台、发布代理常驻
MAC_ROOT="$ROOT"
LOG="\$HOME/Library/Logs/liangce-workbench.log"
URL="$URL"
export PATH="$NODE_DIR:\$HOME/bin:/opt/homebrew/bin:/usr/local/bin:/usr/sbin:/usr/bin:/bin:/usr/sbin:/sbin"
mkdir -p "\$(dirname "\$LOG")"
log() { echo "[\$(date '+%Y-%m-%d %H:%M:%S')] \$1" >> "\$LOG"; }

port_ready() { curl -fsS -o /dev/null --max-time 2 "\$1" 2>/dev/null; }

PIDFILE="\$HOME/Library/Logs/liangce-service.pid"
if [ -f "\$PIDFILE" ]; then
  OLD="\$(cat "\$PIDFILE" 2>/dev/null)"
  if [ -n "\$OLD" ] && kill -0 "\$OLD" 2>/dev/null; then exit 0; fi
fi
echo "\$\$" > "\$PIDFILE"
log "守护启动"

if ! nc -z 127.0.0.1 5432 >/dev/null 2>&1; then
  log "启动数据库"
  bash "\$MAC_ROOT/scripts-mac/start-postgres.sh" >> "\$LOG" 2>&1 || true
fi

if ! port_ready "\$URL"; then
  log "启动工作台服务"
  cd "\$MAC_ROOT" || exit 1
  bash scripts-mac/start-all.sh >> "\$LOG" 2>&1
fi

while true; do
  sleep 60
  if ! port_ready "\$URL"; then
    log "服务中断，重新启动"
    cd "\$MAC_ROOT" || exit 1
    bash scripts-mac/start-all.sh >> "\$LOG" 2>&1
  fi
done
LAUNCHER
chmod +x "$SVC_APP/Contents/MacOS/launcher"

# ---------- 桌面启动器 ----------
rm -rf "$LCH_APP"
mkdir -p "$LCH_APP/Contents/MacOS" "$LCH_APP/Contents/Resources"
write_plist "$LCH_APP" "$LCH_NAME" "com.liangce.workbench.opener" ""

cat > "$LCH_APP/Contents/MacOS/launcher" <<LAUNCHER
#!/bin/bash
# 打开工作台：确保守护在跑 → 等就绪 → 用 Chrome 打开 → 退出
URL="$URL"
SVC="$SVC_APP"
ready() { curl -fsS -o /dev/null --max-time 2 "\$URL" 2>/dev/null; }

if ! ready; then
  open -a "\$SVC" 2>/dev/null || true
  for _ in \$(seq 1 90); do
    ready && break
    sleep 1
  done
fi

if [ -d "/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" "\$URL" || open "\$URL"
else
  open "\$URL"
fi
LAUNCHER
chmod +x "$LCH_APP/Contents/MacOS/launcher"

echo "已生成："
echo "  守护  $SVC_APP"
echo "  启动器 $LCH_APP"
