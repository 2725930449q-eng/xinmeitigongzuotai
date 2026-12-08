# 良策新媒体工作台 · 便携版启动器
# 内置 Node + PostgreSQL，不需要安装任何东西。
param(
  [int]$PgPort = 5433,
  [int]$AppPort = 3000,
  [switch]$NoBrowser,
  [switch]$NonInteractive
)

$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
$App = Join-Path $Root "app\local-workbench"
$Node = Join-Path $Root "runtime\node.exe"
$LogDir = Join-Path $Root "logs"

function Say($text) { Write-Host $text -ForegroundColor Cyan }
function Fail($text) {
  Write-Host "[失败] $text" -ForegroundColor Red
  Write-Host "把上面这段发给 AI 助手，或看 logs 目录。"
  if (-not $NonInteractive) { Read-Host "按回车关闭" }
  exit 1
}

if (-not (Test-Path $Node)) { Fail "缺少 runtime\node.exe" }

# PostgreSQL 在含中文的路径下会初始化失败，用 ASCII 目录联接（junction）兜底
$PgBase = $Root
if ($Root -notmatch '^[\x00-\x7F]+$') {
  $link = "C:\LiangcePortable"
  if (Test-Path $link) {
    $target = (Get-Item $link).Target
    if ($target -and ($target -ne $Root)) { cmd /c rmdir "$link" > $null 2>&1 }
  }
  if (-not (Test-Path $link)) { cmd /c mklink /J "$link" "$Root" > $null 2>&1 }
  if (Test-Path $link) { $PgBase = $link; Say "数据库使用 ASCII 路径：$link" }
}

$PgBin = Join-Path $PgBase "pgsql\bin"
$DataDir = Join-Path $PgBase "data"
$PgData = Join-Path $DataDir "pg"
New-Item -ItemType Directory -Force -Path $DataDir, $LogDir, (Join-Path $DataDir "uploads") | Out-Null

if (-not (Test-Path (Join-Path $PgBin "postgres.exe"))) { Fail "缺少 pgsql\bin\postgres.exe" }

# ---------- 1. 初始化数据库（仅首次） ----------
if (-not (Test-Path (Join-Path $PgData "PG_VERSION"))) {
  Say "首次启动：初始化数据库（约 15 秒）…"
  & (Join-Path $PgBin "initdb.exe") -D $PgData -U liangce -A trust -E UTF8 --locale=C *> (Join-Path $LogDir "initdb.log")
  if ($LASTEXITCODE -ne 0) { Fail "初始化数据库失败，看 logs\initdb.log" }
}

# ---------- 2. 启动数据库（直接起 postgres.exe，pg_ctl 在某些环境会卡住） ----------
$ready = $false
try { & (Join-Path $PgBin "psql.exe") -h 127.0.0.1 -p $PgPort -U liangce -d postgres -tAc "SELECT 1" 2>$null | Out-Null } catch { }
if ($LASTEXITCODE -eq 0) { $ready = $true }

if (-not $ready) {
  Say "启动数据库（端口 $PgPort）…"
  Start-Process -FilePath (Join-Path $PgBin "postgres.exe") `
    -ArgumentList @("-D", $PgData, "-p", "$PgPort", "-h", "127.0.0.1") `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $LogDir "postgres.out.log") `
    -RedirectStandardError (Join-Path $LogDir "postgres.err.log") | Out-Null
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    try { & (Join-Path $PgBin "psql.exe") -h 127.0.0.1 -p $PgPort -U liangce -d postgres -tAc "SELECT 1" 2>$null | Out-Null } catch { }
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
  }
}
if (-not $ready) { Fail "数据库没有启动，看 logs\postgres.log" }

# ---------- 3. 建库（仅首次） ----------
$exists = & (Join-Path $PgBin "psql.exe") -h 127.0.0.1 -p $PgPort -U liangce -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='liangce_workbench'"
if ($exists.Trim() -ne "1") {
  Say "创建数据库…"
  & (Join-Path $PgBin "psql.exe") -h 127.0.0.1 -p $PgPort -U liangce -d postgres -c "CREATE DATABASE liangce_workbench" *> $null
  if ($LASTEXITCODE -ne 0) { Fail "创建数据库失败" }
}

# ---------- 4. 环境变量 ----------
$env:DATABASE_URL = "postgresql://liangce@127.0.0.1:$PgPort/liangce_workbench"
$env:SERVER_HOST = "127.0.0.1"
$env:SERVER_PORT = "$AppPort"
$env:NODE_ENV = "production"
$env:LOCAL_STORAGE_DIR = (Join-Path $DataDir "uploads")
$env:LOCAL_PUBLIC_BASE_URL = "http://127.0.0.1:$AppPort"

# ---------- 5. 迁移 ----------
Say "检查数据库结构…"
Push-Location $App
try {
  & $Node "scripts\run-migrations.js" *> (Join-Path $LogDir "migrate.log")
  if ($LASTEXITCODE -ne 0) { Fail "数据库迁移失败，看 logs\migrate.log" }
} finally { Pop-Location }

# ---------- 6. 启动服务 ----------
$already = $false
try {
  $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:$AppPort/api/health"
  if ($r.StatusCode -eq 200) { $already = $true }
} catch { }

if (-not $already) {
  Say "启动工作台（端口 $AppPort）…"
  Start-Process -FilePath $Node -ArgumentList "dist/server/main.js" -WorkingDirectory $App -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $LogDir "server.out.log") `
    -RedirectStandardError (Join-Path $LogDir "server.err.log") | Out-Null
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    try {
      $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:$AppPort/api/health"
      if ($r.StatusCode -eq 200) { break }
    } catch { }
  }
}

try {
  $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:$AppPort/api/health"
  if ($r.StatusCode -ne 200) { Fail "服务没有起来，看 logs\server.err.log" }
} catch { Fail "服务没有起来，看 logs\server.err.log" }

Say "工作台已启动：http://127.0.0.1:$AppPort"
if (-not $NoBrowser) { Start-Process "http://127.0.0.1:$AppPort" }
Write-Host ""
Write-Host "关闭这个窗口不会停止服务。要停止请双击「停止工作台.cmd」"
Start-Sleep -Seconds 2
