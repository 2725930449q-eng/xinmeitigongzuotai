@echo off
setlocal
cd /d "%~dp0.."
netstat -ano | findstr /R /C:"127.0.0.1:8080 .*LISTENING" >nul 2>&1
if not errorlevel 1 (
  start "" http://127.0.0.1:8080
  exit /b 0
)
set "NODE_EXE=C:\Users\27259\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"
start "Liangce Workbench" /min "%NODE_EXE%" scripts\supervise-workbench.js
set /a tries=0
:wait
ping -n 4 127.0.0.1 >nul 2>&1
set /a tries+=1
netstat -ano | findstr /R /C:"127.0.0.1:8080 .*LISTENING" >nul 2>&1
if not errorlevel 1 goto ready
if %tries% LSS 40 goto wait
echo Startup timeout. Check logs\supervisor-*.log
exit /b 1
:ready
start "" http://127.0.0.1:8080
exit /b 0
