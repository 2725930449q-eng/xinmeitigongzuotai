#!/usr/bin/env bash
# 在桌面创建「良策新媒体工作台」启动图标（带良策 Logo）
#
# 作用：
#   双击桌面图标 → 若服务没启动则自动启动 → 等端口就绪 → 打开浏览器
#
# 用法：bash scripts-mac/create-desktop-shortcut.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"          # mac/
WORKBENCH="$ROOT/local-workbench"
APP_NAME="良策新媒体工作台"
APP_DIR="$HOME/Applications/$APP_NAME.app"
DESKTOP_DIR="$HOME/Desktop"
LOGO="$WORKBENCH/client/public/liangce-logo.png"

say() { printf '\033[1;36m== %s ==\033[0m\n' "$1"; }
die() { printf '\033[1;31m[失败] %s\033[0m\n' "$1"; exit 1; }

[ -f "$LOGO" ] || die "找不到 Logo：$LOGO"
command -v iconutil >/dev/null || die "缺少 iconutil（应随 macOS 自带）"
command -v sips >/dev/null || die "缺少 sips（应随 macOS 自带）"

say "1/4 生成图标"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

ICONSET="$TMP/AppIcon.iconset"
mkdir -p "$ICONSET"

for size in 16 32 64 128 256 512; do
  sips -z "$size" "$size" "$LOGO" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
done
# @2x 版本
sips -z 32 32 "$LOGO" --out "$ICONSET/icon_16x16@2x.png" >/dev/null
sips -z 64 64 "$LOGO" --out "$ICONSET/icon_32x32@2x.png" >/dev/null
sips -z 128 128 "$LOGO" --out "$ICONSET/icon_64x64@2x.png" >/dev/null
sips -z 256 256 "$LOGO" --out "$ICONSET/icon_128x128@2x.png" >/dev/null
sips -z 512 512 "$LOGO" --out "$ICONSET/icon_256x256@2x.png" >/dev/null
sips -z 1024 1024 "$LOGO" --out "$ICONSET/icon_512x512@2x.png" >/dev/null

iconutil -c icns "$ICONSET" -o "$TMP/AppIcon.icns" || die "生成 icns 失败"
echo "图标已生成"

say "2/4 创建应用包"

rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"
cp "$TMP/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"

cat > "$APP_DIR/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$APP_NAME</string>
  <key>CFBundleDisplayName</key><string>$APP_NAME</string>
  <key>CFBundleIdentifier</key><string>com.liangce.workbench.launcher</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>launcher</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSUIElement</key><true/>
</dict>
</plist>
PLIST

# 启动器以 GUI 身份运行，PATH 里没有 nvm / 便携 node，这里把 node 目录固化进去
NODE_DIR="$(dirname "$(command -v node 2>/dev/null || echo /usr/local/bin/node)")"

cat > "$APP_DIR/Contents/MacOS/launcher" <<LAUNCHER
#!/bin/bash
# 由 create-desktop-shortcut.sh 生成，请勿手工修改
MAC_ROOT="$ROOT"
LOG="\$HOME/Library/Logs/liangce-workbench.log"
URL="http://127.0.0.1:8080"
export PATH="$NODE_DIR:\$HOME/pg17/bin:\$HOME/pg16/bin:\$HOME/bin:/opt/homebrew/bin:/usr/local/bin:/usr/sbin:/usr/bin:/bin:/usr/sbin:/sbin"

mkdir -p "\$(dirname "\$LOG")"
log() { echo "[\$(date '+%Y-%m-%d %H:%M:%S')] \$1" >> "\$LOG"; }

log "启动器被点击"

port_ready() {
  curl -fsS -o /dev/null --max-time 2 "\$1" 2>/dev/null
}

# 固定用 Chrome 打开（发布自动化也依赖真 Chrome），没有再用系统默认浏览器
open_workbench() {
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -a "Google Chrome" "\$URL" || open "\$URL"
  else
    open "\$URL"
  fi
}

# 单实例：重复双击只打开页面，不叠加后台进程
PIDFILE="\$HOME/Library/Logs/liangce-launcher.pid"
if [ -f "\$PIDFILE" ]; then
  OLD_PID="\$(cat "\$PIDFILE" 2>/dev/null)"
  if [ -n "\$OLD_PID" ] && [ "\$OLD_PID" != "\$\$" ] && kill -0 "\$OLD_PID" 2>/dev/null; then
    log "已有实例在运行（PID \${OLD_PID}），直接打开页面"
    open_workbench
    exit 0
  fi
fi
echo "\$\$" > "\$PIDFILE"

# 数据库可能没在运行（Mac 重启后），先拉起来
if ! nc -z 127.0.0.1 5432 >/dev/null 2>&1; then
  log "数据库未运行，启动随包 PostgreSQL"
  bash "\$MAC_ROOT/scripts-mac/start-postgres.sh" >> "\$LOG" 2>&1 || true
  sleep 2
fi

if ! port_ready "\$URL"; then
  log "服务未运行，开始启动"
  cd "\$MAC_ROOT" || exit 1
  bash scripts-mac/start-all.sh >> "\$LOG" 2>&1
fi

for i in \$(seq 1 90); do
  if port_ready "\$URL"; then
    log "服务就绪，打开浏览器"
    open_workbench
    break
  fi
  sleep 1
done

if ! port_ready "\$URL"; then
  log "等待超时，仍然打开浏览器"
  open_workbench
fi

# 常驻守护：脚本型 app 一旦退出，系统会把它的服务一起结束，
# 所以本程序保持运行。已设置 LSUIElement，不会出现在 Dock/不会跳图标。
log "进入常驻守护"
while true; do
  sleep 60
  if ! port_ready "\$URL"; then
    log "服务中断，重新启动"
    cd "\$MAC_ROOT" || exit 1
    bash scripts-mac/start-all.sh >> "\$LOG" 2>&1
  fi
done
LAUNCHER

chmod +x "$APP_DIR/Contents/MacOS/launcher"
echo "应用包已创建：$APP_DIR"

say "3/4 放到桌面"

mkdir -p "$DESKTOP_DIR"
rm -rf "$DESKTOP_DIR/$APP_NAME.app"
cp -R "$APP_DIR" "$DESKTOP_DIR/$APP_NAME.app"

# 去掉隔离属性，避免"无法验证开发者"
xattr -dr com.apple.quarantine "$DESKTOP_DIR/$APP_NAME.app" 2>/dev/null || true
xattr -dr com.apple.quarantine "$APP_DIR" 2>/dev/null || true
echo "桌面图标已创建"

say "4/4 完成"

cat <<EOF

桌面已生成「${APP_NAME}」，图标是良策 Logo。

双击后：
  服务没启动 → 自动启动（约 20~40 秒）
  服务已启动 → 直接打开浏览器 http://127.0.0.1:8080

启动日志：~/Library/Logs/liangce-workbench.log

如需删除：rm -rf "$DESKTOP_DIR/$APP_NAME.app"

EOF
