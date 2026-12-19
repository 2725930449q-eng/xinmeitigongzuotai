@echo off
rem 常驻守护：dev-local-only.js 退出后自动重启，避免工作台“自己打不开”。
rem 日志写入 logs/workbench-supervisor.log，便于排查崩溃原因。
setlocal
cd /d "%~dp0.."
if not exist logs mkdir logs

rem 单实例保护：8080 已在监听说明已有守护在跑，避免重复拉起导致端口冲突。
netstat -ano | findstr /R /C:"127.0.0.1:8080 .*LISTENING" >nul 2>&1
if not errorlevel 1 (
  echo [%date% %time%] another supervisor already serving 8080, skip >> logs\workbench-supervisor.log
  exit /b 0
)
set "NODE_EXE=C:\Users\27259\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

:loop
echo [%date% %time%] starting workbench >> logs\workbench-supervisor.log
"%NODE_EXE%" scripts\dev-local-only.js >> logs\workbench-supervisor.log 2>&1
echo [%date% %time%] supervisor exited with code %errorlevel%, restart in 10s >> logs\workbench-supervisor.log
timeout /t 10 /nobreak >nul
goto loop
