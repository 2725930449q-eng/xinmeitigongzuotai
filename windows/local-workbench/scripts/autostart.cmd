@echo off
rem ASCII only. Starts the workbench supervisor minimized (for logon autostart).
setlocal
cd /d "%~dp0.."
set "NODE_EXE=C:\Users\27259\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"
start "Liangce Workbench" /min "%NODE_EXE%" scripts\supervise-workbench.js
endlocal
