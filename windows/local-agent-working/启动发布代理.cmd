@echo off
rem ASCII only. Double-click to start the publish agent supervisor (background).
setlocal
cd /d "%~dp0"
set "NODE_EXE=C:\Users\27259\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"
start "Liangce Publish Agent" /min "%NODE_EXE%" scripts\supervise-agent.js
echo Publish agent started in background. Log: logs\agent-supervisor.log
timeout /t 3 /nobreak >nul
endlocal
