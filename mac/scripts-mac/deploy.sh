#!/usr/bin/env bash
# 良策新媒体工作台 · macOS 一键部署
#
# 做四件事：环境自检 → 安装依赖与数据库 → 构建 → 启动并验收
#
# 用法：
#   bash scripts-mac/deploy.sh
#   DEEPSEEK_API_KEY=sk-xxx bash scripts-mac/deploy.sh      # 顺带写入 AI 密钥
#   DEEPSEEK_MODEL=deepseek-flash DEEPSEEK_API_KEY=... bash scripts-mac/deploy.sh
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKBENCH="$ROOT/local-workbench"
AGENT="$ROOT/local-agent-working"

say() { printf '\n\033[1;36m== %s ==\033[0m\n' "$1"; }
die() { printf '\033[1;31m[失败] %s\033[0m\n' "$1"; exit 1; }

say "1/4 环境自检"
bash "$ROOT/scripts-mac/doctor.sh"

say "2/4 安装依赖、数据库、构建"
if [ ! -f "$WORKBENCH/.env.local" ]; then
  bash "$ROOT/scripts-mac/setup.sh"
else
  # 已部署过：补齐依赖并重新构建，保证代码是最新的
  cd "$WORKBENCH"
  if [ ! -d node_modules ]; then
    npm install
  fi
  npm run build
  cd "$AGENT"
  if [ ! -x "$AGENT/venv/bin/python3" ]; then
    python3 -m venv venv
    "$AGENT/venv/bin/python3" -m pip install --upgrade pip
    "$AGENT/venv/bin/python3" -m pip install -r requirements.txt
  fi
fi

if [ -n "${DEEPSEEK_API_KEY:-}" ]; then
  say "写入 AI 密钥"
  bash "$ROOT/scripts-mac/configure-ai.sh" "$DEEPSEEK_API_KEY" "${DEEPSEEK_MODEL:-deepseek-flash}"
fi

say "3/4 启动服务"
# 默认用「用户会话 + nohup」，并生成桌面图标；launchd 在部分 Mac 上会被 provenance 阻止
bash "$ROOT/scripts-mac/start-all.sh"
if [ -f "$ROOT/scripts-mac/create-desktop-shortcut.sh" ]; then
  bash "$ROOT/scripts-mac/create-desktop-shortcut.sh" >/dev/null 2>&1 || true
fi

say "4/4 启动后验收"
bash "$ROOT/scripts-mac/doctor.sh" --after || {
  echo ""
  echo "服务没起来，先看日志："
  echo "  tail -n 80 $WORKBENCH/logs/workbench-supervisor.log"
  echo "  tail -n 80 $AGENT/logs/agent-supervisor.log"
  exit 1
}

cat <<EOF

$(printf '\033[1;32m部署完成\033[0m')

  工作台   http://127.0.0.1:8080
  后端     http://127.0.0.1:3000

下一步：
  1. 打开工作台，进「设置 → AI 接口配置」填 DeepSeek Key（如果部署时没传）
  2. 「知识库 → 人物志」可以先建人物
  3. 「基础数据 → 账号档案 / 客户信息」建账号和客户
  4. 发布自动化：点「发布 → 账号登录态」扫码登录抖音、视频号

常用命令：
  状态    bash scripts-mac/status.sh
  停止    bash scripts-mac/stop-all.sh
  自检    bash scripts-mac/doctor.sh
  开机自启 bash scripts-mac/install-autostart.sh

EOF
