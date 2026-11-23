@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "NODE_EXE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if exist "%NODE_EXE%" goto node_ready
where node.exe >nul 2>nul
if errorlevel 1 goto no_node
set "NODE_EXE=node.exe"
:node_ready
if not exist "node_modules\@nestjs\cli\bin\nest.js" goto no_deps
if /i "%~1"=="--check" goto check_only
echo Liangce local workbench
echo URL: http://127.0.0.1:8080
echo Keep this window open. Press Ctrl+C to stop the workbench.
echo Existing database files and credentials will not be reset.
"%NODE_EXE%" scripts\dev-local-only.js
set "RC=%ERRORLEVEL%"
echo.
echo Workbench stopped. Exit code: %RC%
pause
exit /b %RC%
:check_only
"%NODE_EXE%" scripts\local-readiness.cjs
exit /b %ERRORLEVEL%
:no_node
echo Node.js was not found. Install Node.js 22+ or restore the bundled runtime.
pause
exit /b 1
:no_deps
echo Project dependencies are missing. Complete local setup before starting.
pause
exit /b 1
