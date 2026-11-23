@echo off
chcp 65001 >nul
cd /d "%~dp0local-workbench"
if exist "scripts\start-workbench-hidden.vbs" (
  wscript "scripts\start-workbench-hidden.vbs"
) else (
  start "" node scripts\supervise-workbench.js
)
timeout /t 3 >nul
start "" http://127.0.0.1:8080
