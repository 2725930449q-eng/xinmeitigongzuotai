# 良策新媒体工作台 · Windows 一键安装
# 用法：右键“使用 PowerShell 运行”，或在仓库根目录执行：
#   powershell -ExecutionPolicy Bypass -File windows\setup.ps1

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$Workbench = Join-Path $RepoRoot "windows\local-workbench"
$Agent = Join-Path $RepoRoot "windows\local-agent-working"

function Say($text) { Write-Host "`n=== $text ===" -ForegroundColor Cyan }
function Warn($text) { Write-Host "[注意] $text" -ForegroundColor Yellow }
function Die($text) { Write-Host "[失败] $text" -ForegroundColor Red; exit 1 }

Say "1/6 检查环境"

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Die "没有 Node.js，请先安装：winget install OpenJS.NodeJS.LTS" }
Write-Host ("Node: " + (& node -v))

$psql = "C:\Program Files\PostgreSQL\17\bin\psql.exe"
if (-not (Test-Path $psql)) {
  $found = Get-ChildItem "C:\Program Files\PostgreSQL" -Directory -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if ($found) { $psql = Join-Path $found.FullName "bin\psql.exe" }
}
if (-not (Test-Path $psql)) { Die "找不到 PostgreSQL，请先安装：winget install PostgreSQL.PostgreSQL.17" }
Write-Host ("psql: " + $psql)

$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { Warn "没检测到 Google Chrome，发布与采集功能需要它" }

Say "2/6 准备数据库"
$dbName = "liangce_workbench"
$dbUser = "postgres"
$dbPass = Read-Host "请输入本机 PostgreSQL 的 postgres 密码"

$env:PGPASSWORD = $dbPass
& $psql -h 127.0.0.1 -U $dbUser -d postgres -tAc "SELECT 1" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { Die "数据库连接失败，请确认 PostgreSQL 已启动、密码正确" }

$exists = & $psql -h 127.0.0.1 -U $dbUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$dbName'"
if ($exists -ne "1") {
  & $psql -h 127.0.0.1 -U $dbUser -d postgres -c "CREATE DATABASE $dbName" | Out-Null
  Write-Host "已创建数据库 $dbName"
} else {
  Write-Host "数据库 $dbName 已存在，保留现有数据"
}

Say "3/6 写入 .env.local"
$envFile = Join-Path $Workbench ".env.local"
if (-not (Test-Path $envFile)) { New-Item -ItemType File -Path $envFile | Out-Null }

$lines = Get-Content $envFile -ErrorAction SilentlyContinue
function Ensure($key, $value) {
  if (-not ($lines | Where-Object { $_ -like "$key=*" })) {
    Add-Content -Path $envFile -Value "$key=$value"
  }
}
Ensure "DATABASE_URL" "postgresql://${dbUser}:${dbPass}@127.0.0.1:5432/${dbName}"
Ensure "LOCAL_STORAGE_DIR" "./data/uploads"
Ensure "LOCAL_PUBLIC_BASE_URL" "http://127.0.0.1:3000"
Ensure "VITE_LOCAL_MODE" "true"
Ensure "VITE_LOCAL_USER_NAME" "运营者"
Ensure "VITE_API_TIMEOUT_MS" "120000"
Ensure "DEEPSEEK_MODEL" "deepseek-flash"
Ensure "DEEPSEEK_BASE_URL" "https://api.deepseek.com"
Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
Write-Host ".env.local 已就绪"

Say "4/6 安装工作台依赖并构建"
Push-Location $Workbench
& npm install
if ($LASTEXITCODE -ne 0) { Pop-Location; Die "npm install 失败" }
& npm run build:server
if ($LASTEXITCODE -ne 0) { Pop-Location; Die "后端构建失败" }
& npm run build:client
if ($LASTEXITCODE -ne 0) { Pop-Location; Die "前端构建失败" }
Pop-Location

Say "5/6 创建 Python 环境（发布代理）"
Push-Location $Agent
if (-not (Test-Path "venv")) { & python -m venv venv }
& ".\venv\Scripts\python.exe" -m pip install --upgrade pip --quiet
& ".\venv\Scripts\python.exe" -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { Pop-Location; Die "Python 依赖安装失败" }
Pop-Location

Say "6/6 初始化数据库结构"
Push-Location $Workbench
$env:DATABASE_URL = (Get-Content $envFile | Where-Object { $_ -like "DATABASE_URL=*" }) -replace '^DATABASE_URL=', ''
& node scripts\run-migrations.js
Pop-Location

Write-Host ""
Write-Host "安装完成" -ForegroundColor Green
Write-Host ""
Write-Host "启动："
Write-Host "  运行 windows\启动工作台.cmd"
Write-Host "  浏览器打开 http://127.0.0.1:8080"
Write-Host ""
Write-Host "首次使用需要扫码登录：工作台 → 发布 → 账号登录态"
