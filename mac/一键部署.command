#!/bin/bash
# 双击运行：macOS 一键部署
# 如果双击没反应，右键 → 打开，或在终端执行：
#   bash scripts-mac/deploy.sh
cd "$(dirname "$0")" || exit 1

echo "=============================================="
echo "  良策新媒体工作台 · macOS 一键部署"
echo "=============================================="
echo ""
echo "即将执行：环境自检 → 安装依赖 → 构建 → 启动"
echo "首次大约 5-15 分钟，请保持网络畅通。"
echo ""
read -r -p "按回车开始，Ctrl+C 取消…" _

bash scripts-mac/deploy.sh
status=$?

echo ""
if [ $status -eq 0 ]; then
  echo "部署成功。浏览器正在打开…"
  open "http://127.0.0.1:8080" 2>/dev/null || true
else
  echo "部署未完成，把上面的报错发给 AI 助手，或查看："
  echo "  local-workbench/logs/workbench-supervisor.log"
fi
echo ""
read -r -p "按回车关闭窗口…" _
