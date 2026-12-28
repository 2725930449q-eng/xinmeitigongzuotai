#!/usr/bin/env bash
# 生成两个 app：
#   1) ~/Applications/良策新媒体工作台服务.app   后台守护（不在 Dock 显示，服务掉线自动拉起）
#   2) ~/Desktop/良策新媒体工作台.app             桌面启动器（双击→确保服务在跑→打开浏览器→退出）
#
# 为什么要拆成两个：
#   - 脚本型 app 一旦退出，系统会连带结束它启动的服务 → 守护必须常驻
#   - 常驻的 app 再次双击只会被“激活”而不会重新执行脚本 → 打开页面必须独立成一个 app
set -uo pipefail

ROOT="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)}"
PRODUCT="良策新媒体工作台"
SVC_NAME="${PRODUCT}服务"
LCH_NAME="$PRODUCT"
SVC_APP="$HOME/Applications/$SVC_NAME.app"
LCH_APP="$HOME/Desktop/$LCH_NAME.app"
LOGO="$ROOT/local-workbench/client/public/liangce-logo.png"
APP_PORT="$(sed -n 's/^SERVER_PORT=//p' "$ROOT/local-workbench/.env.local" 2>/dev/null | head -1)"
APP_PORT="${APP_PORT:-3000}"
URL="http://127.0.0.1:$APP_PORT"
LOG="$HOME/Library/Logs/liangce-workbench.log"

# 固定 node 目录：启动器的 PATH 里通常没有 node，必须写死绝对路径
NODE_ARCH="$(uname -m)"; [ "$NODE_ARCH" = "arm64" ] || NODE_ARCH="x64"
NODE_BIN="$ROOT/.runtime/node-$NODE_ARCH/bin/node"
[ -x "$NODE_BIN" ] || NODE_BIN="$ROOT/.runtime/node/bin/node"
[ -x "$NODE_BIN" ] || NODE_BIN="$(command -v node 2>/dev/null || echo /usr/local/bin/node)"
NODE_DIR="$(dirname "$NODE_BIN")"

[ -f "$LOGO" ] || { echo "找不到 Logo：$LOGO"; exit 1; }

echo "· 生成图标…"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
ICONSET="$TMP/AppIcon.iconset"
mkdir -p "$ICONSET"
for size in 16 32 64 128 256 512; do
  sips -z "$size" "$size" "$LOGO" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null 2>&1
done
sips -z 32 32 "$LOGO" --out "$ICONSET/icon_16x16@2x.png" >/dev/null 2>&1
sips -z 64 64 "$LOGO" --out "$ICONSET/icon_32x32@2x.png" >/dev/null 2>&1
sips -z 128 128 "$LOGO" --out "$ICONSET/icon_64x64@2x.png" >/dev/null 2>&1
sips -z 256 256 "$LOGO" --out "$ICONSET/icon_128x128@2x.png" >/dev/null 2>&1
sips -z 512 512 "$LOGO" --out "$ICONSET/icon_256x256@2x.png" >/dev/null 2>&1
sips -z 1024 1024 "$LOGO" --out "$ICONSET/icon_512x512@2x.png" >/dev/null 2>&1
iconutil -c icns "$ICONSET" -o "$TMP/AppIcon.icns" 2>/dev/null || echo "  (图标转换失败，用系统默认图标)"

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
  <key>NSDocumentsFolderUsageDescription</key><string>${PRODUCT}需要读取程序目录中的数据库与素材文件。</string>
  <key>NSDownloadsFolderUsageDescription</key><string>${PRODUCT}需要读取下载的素材文件。</string>
$bg
</dict>
</plist>
PLIST
  [ -f "$TMP/AppIcon.icns" ] && cp "$TMP/AppIcon.icns" "$app/Contents/Resources/AppIcon.icns"
  xattr -dr com.apple.quarantine "$app" 2>/dev/null || true
}

# ---------- 后台守护 app ----------
rm -rf "$SVC_APP"
mkdir -p "$SVC_APP/Contents/MacOS" "$SVC_APP/Contents/Resources"
write_plist "$SVC_APP" "$SVC_NAME" "com.liangce.workbench.service" "  <key>LSUIElement</key><true/>"

cat > "$SVC_APP/Contents/MacOS/launcher" <<LAUNCHER
#!/bin/bash
# 后台守护：保持数据库与服务常驻，失败自动拉起（不在 Dock 显示）
MAC_ROOT="$ROOT"
LOG="$LOG"
URL="$URL"
export PATH="$NODE_DIR:\$HOME/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
mkdir -p "\$(dirname "\$LOG")"
log() { echo "[\$(date '+%Y-%m-%d %H:%M:%S')] \$1" >> "\$LOG"; }
ready() { curl -fsS -o /dev/null --max-time 2 "\$URL/api/health" 2>/dev/null; }

PIDFILE="\$HOME/Library/Logs/liangce-service.pid"
if [ -f "\$PIDFILE" ]; then
  OLD="\$(cat "\$PIDFILE" 2>/dev/null)"
  if [ -n "\$OLD" ] && kill -0 "\$OLD" 2>/dev/null; then exit 0; fi
fi
echo "\$\$" > "\$PIDFILE"
log "守护启动"

cd "\$MAC_ROOT" || exit 1
[ -f "\$MAC_ROOT/local-workbench/.env.local" ] || { log "未部署，请先双击「一键部署」"; exit 1; }

if ! ready; then
  log "启动服务"
  bash scripts-mac/prod-start.sh >> "\$LOG" 2>&1 || log "启动失败，稍后重试"
fi

while true; do
  sleep 60
  if ! ready; then
    log "检测到服务中断，重新启动"
    cd "\$MAC_ROOT" || exit 1
    bash scripts-mac/prod-start.sh >> "\$LOG" 2>&1 || true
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
# 打开工作台：确保服务在跑 → 等就绪 → 用 Chrome 打开 → 立即退出（不占用 Dock）
URL="$URL"
SVC="$SVC_APP"
export PATH="$NODE_DIR:/usr/bin:/bin:/usr/sbin:/sbin"
ready() { curl -fsS -o /dev/null --max-time 2 "\$URL/api/health" 2>/dev/null; }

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
exit 0
LAUNCHER
chmod +x "$LCH_APP/Contents/MacOS/launcher"

echo "已生成："
echo "  守护   $SVC_APP"
echo "  启动器 $LCH_APP"
echo "  地址   $URL"
