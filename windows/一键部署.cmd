@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ==============================================
echo   良策新媒体工作台 - Windows 一键部署
echo ==============================================
echo.
echo 即将执行：环境检查 - 建库 - 安装依赖 - 构建 - 启动
echo 首次大约 5-15 分钟，请保持网络畅通。
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts-win\deploy.ps1"
set RC=%ERRORLEVEL%
echo.
if "%RC%"=="0" (
  echo 部署完成，正在打开工作台...
  start "" http://127.0.0.1:8080
) else (
  echo 部署未完成，把上面的报错发给 AI 助手。
  echo 日志：local-workbench\logs\workbench-supervisor.log
)
echo.
pause
