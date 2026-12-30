# 良策新媒体工作台 · Windows 一键部署
# 用法（在解压目录下）：
#   powershell -ExecutionPolicy Bypass -File scripts-win\deploy.ps1
#   powershell -ExecutionPolicy Bypass -File scripts-win\deploy.ps1 -PgPassword "你的postgres密码"
#
param(
  [string]$PgPassword = $env:LIANGCE_PG_PASSWORD,
  [string]$DeepSeekKey = $env:DEEPSEEK_API_KEY,
  [string]$DeepSeekModel = "deepseek-flash",
  [switch]$SkipInstall,
  [switch]$NoStart
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
if (Test-Path (Join-Path $Root "windows\local-workbench")) {
  $Workbench = Join-Path $Root "windows\local-workbench"
  $Agent = Join-Path $Root "windows\local-agent-working"
} else {
  $Workbench = Join-Path $Root "local-workbench"
  $Agent = Join-Path $Root "local-agent-working"
}

function Say($text) { Write-Host "`n=== $text ===" -ForegroundColor Cyan }
function Ok($text) { Write-Host "  [OK] $text" -ForegroundColor Green }
function Warn($text) { Write-Host "  [注意] $text" -ForegroundColor Yellow }
function Die($text) { Write-Host "`n[失败] $text" -ForegroundColor Red; exit 1 }

Say "1/6 环境检查"
if (-not (Test-Path $Workbench)) { Die "找不到 local-workbench 目录，请在解压后的目录里运行" }
if (-not (Test-Path $Agent)) { Die "找不到 local-agent-working 目录" }

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  $fallback = Join-Path $env:USERPROFILE ".dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
  if (Test-Path $fallback) { $node = Get-Item $fallback } else { Die "没有 Node.js，请先安装：winget install OpenJS.NodeJS.LTS" }
}
$nodeExe = $node.Source
if (-not $nodeExe) { $nodeExe = $node.FullName }
$nodeVersion = & $nodeExe -v
$nodeMajor = [int]($nodeVersion.TrimStart("v").Split(".")[0])
if ($nodeMajor -lt 20) { Die "Node $nodeVersion 太低，需要 20 以上：winget install OpenJS.NodeJS.LTS" }
Ok "Node $nodeVersion"

$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) { Die "没有 Python，请先安装：winget install Python.Python.3.12" }
$pythonExe = $python.Source
  if (-not $pythonExe) { $pythonExe = $python.FullName }
  Ok ("Python " + (& $pythonExe --version))

$psql = Join-Path $env:ProgramFiles "PostgreSQL\17\bin\psql.exe"
if (-not (Test-Path $psql)) {
  $found = Get-ChildItem (Join-Path $env:ProgramFiles "PostgreSQL") -Directory -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if ($found) { $psql = Join-Path $found.FullName "bin\psql.exe" }
}
if (-not (Test-Path $psql)) { Die "找不到 PostgreSQL，请先安装：winget install PostgreSQL.PostgreSQL.17" }
Ok "PostgreSQL: $psql"

$chrome = $null
foreach ($pf in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
  if (-not $pf) { continue }
  $candidate = Join-Path $pf "Google\Chrome\Application\chrome.exe"
  if (Test-Path $candidate) { $chrome = $candidate; break }
}
if (-not $chrome) { Warn "没有检测到 Google Chrome，发布与采集功能需要它（winget install Google.Chrome）" }

Say "2/6 准备数据库"
if (-not $PgPassword) {
  $secure = Read-Host "请输入本机 PostgreSQL 的 postgres 密码" -AsSecureString
  $PgPassword = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  )
}
if (-not $PgPassword) { Die "数据库密码不能为空" }

$env:PGPASSWORD = $PgPassword
& $psql -h 127.0.0.1 -U postgres -d postgres -tAc "SELECT 1" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { Die "数据库连接失败：请确认 PostgreSQL 已启动、密码正确" }
Ok "数据库可连接"

$dbName = "liangce_workbench"
$exists = & $psql -h 127.0.0.1 -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$dbName'"
if ($exists.Trim() -ne "1") {
  & $psql -h 127.0.0.1 -U postgres -d postgres -c "CREATE DATABASE $dbName" | Out-Null
  Ok "已创建数据库 $dbName"
} else {
  Ok "数据库 $dbName 已存在（保留现有数据）"
}

Say "3/6 写入 local-workbench\.env.local"
$envFile = Join-Path $Workbench ".env.local"
if (-not (Test-Path $envFile)) { New-Item -ItemType File -Path $envFile | Out-Null }
$existing = @(Get-Content $envFile -ErrorAction SilentlyContinue)
$encoded = [Uri]::EscapeDataString($PgPassword)
$dbUrl = "postgresql://postgres:$encoded@127.0.0.1:5432/$dbName"
$want = [ordered]@{
  "DATABASE_URL" = $dbUrl
  "LOCAL_STORAGE_DIR" = "./data/uploads"
  "LOCAL_PUBLIC_BASE_URL" = "http://127.0.0.1:3000"
  "VITE_LOCAL_MODE" = "true"
  "VITE_LOCAL_USER_NAME" = "运营者"
  "VITE_API_TIMEOUT_MS" = "120000"
  "DEEPSEEK_MODEL" = $DeepSeekModel
  "DEEPSEEK_BASE_URL" = "https://api.deepseek.com"
}
foreach ($key in $want.Keys) {
  if (-not ($existing | Where-Object { $_ -like "$key=*" })) {
    [IO.File]::AppendAllText($envFile, "$key=" + $want[$key] + "`r`n", (New-Object Text.UTF8Encoding($false)))
  }
}
Ok ".env.local 已就绪"

Say "4/6 安装依赖并构建"
Push-Location $Workbench
try {
  if (-not $SkipInstall) {
    if (-not (Test-Path "node_modules") -or $env:LIANGCE_FORCE_INSTALL -eq "1") {
      Write-Host "  npm install（首次约 3-8 分钟）…"
      & npm.cmd install --no-audit --no-fund
      if ($LASTEXITCODE -ne 0) { Die "npm install 失败，把上面的报错发给 AI 助手" }
    } else {
      Ok "依赖已存在"
    }
    Write-Host "  构建中…"
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { Die "构建失败，把上面的报错发给 AI 助手" }
    Ok "构建完成"
  }
} finally { Pop-Location }

Push-Location $Agent
try {
  $venvPython = Join-Path $Agent "venv\Scripts\python.exe"
  if (-not (Test-Path $venvPython)) {
    Write-Host "  创建 Python 虚拟环境…"
    & $pythonExe -m venv venv
    & $venvPython -m pip install --upgrade pip | Out-Null
    & $venvPython -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { Die "Python 依赖安装失败（requirements.txt）" }
    Ok "发布代理环境已创建"
  } else {
    Ok "发布代理环境已存在"
  }
} finally { Pop-Location }

if ($DeepSeekKey) {
  Say "写入 AI 密钥"
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "configure-ai.ps1") -ApiKey $DeepSeekKey -Model $DeepSeekModel
}

if ($NoStart) {
  Say "跳过启动"
  Write-Host "已按 -NoStart 设置，完成安装。"
  exit 0
}

Say "5/6 启动服务"
$startWorkbench = Join-Path $Workbench "scripts\start-workbench-hidden.vbs"
$startAgent = Join-Path $Agent "scripts\start-agent-hidden.vbs"
if (Test-Path $startWorkbench) { & wscript.exe $startWorkbench } else { Die "缺少 start-workbench-hidden.vbs" }
Start-Sleep -Seconds 3
if (Test-Path $startAgent) { & wscript.exe $startAgent } else { Warn "缺少 start-agent-hidden.vbs，发布代理未启动" }

Say "6/6 启动后验收"
$deadline = (Get-Date).AddSeconds(150)
$backend = $false
$frontend = $false
while ((Get-Date) -lt $deadline) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "http://127.0.0.1:3000/api/health"
    if ($r.StatusCode -eq 200) { $backend = $true }
  } catch {
    try {
      $r0 = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:3000/"
      if ($r0.StatusCode -eq 200) { $backend = $true }
    } catch { }
  }
  try {
    $r2 = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "http://127.0.0.1:8080/"
    if ($r2.StatusCode -eq 200) { $frontend = $true }
  } catch { }
  if ($backend -and $frontend) { break }
  Start-Sleep -Seconds 3
}
if ($backend) { Ok "后端 http://127.0.0.1:3000 正常" } else { Warn "后端未就绪，看 local-workbench\logs\workbench-supervisor.log" }
if ($frontend) { Ok "前端 http://127.0.0.1:8080 正常" } else { Warn "前端未就绪，看日志" }

$agentRunning = Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -and $_.CommandLine -like "*local_agent.py*" }
if ($agentRunning) { Ok "发布代理在运行" } else { Warn "发布代理未运行" }

if (-not ($backend -and $frontend)) { Die "服务没有全部起来，先看日志再重试" }

Write-Host ""
Write-Host "部署完成" -ForegroundColor Green
Write-Host "  工作台   http://127.0.0.1:8080"
Write-Host "  后端     http://127.0.0.1:3000"
Write-Host ""
Write-Host "下一步："
Write-Host "  1. 设置 -> AI 接口配置：填 DeepSeek Key（如果部署时没传）"
Write-Host "  2. 基础数据 -> 客户信息 / 账号档案"
Write-Host "  3. 发布 -> 账号登录态：扫码登录抖音、视频号"
Write-Host ""
Write-Host "常用：scripts-win\status.ps1 / stop-all.ps1 / doctor.ps1"
