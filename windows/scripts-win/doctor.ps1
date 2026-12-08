# 良策新媒体工作台 · Windows 环境自检
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts-win\doctor.ps1
#   powershell -ExecutionPolicy Bypass -File scripts-win\doctor.ps1 -After
param([switch]$After)

$Root = Split-Path -Parent $PSScriptRoot
if (Test-Path (Join-Path $Root "windows\local-workbench")) {
  $Workbench = Join-Path $Root "windows\local-workbench"
  $Agent = Join-Path $Root "windows\local-agent-working"
} else {
  $Workbench = Join-Path $Root "local-workbench"
  $Agent = Join-Path $Root "local-agent-working"
}

$ok = 0; $warn = 0; $fail = 0
function Pass($t) { Write-Host "  [OK] $t" -ForegroundColor Green; $script:ok++ }
function Note($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow; $script:warn++ }
function Bad($t)  { Write-Host "  [X]  $t" -ForegroundColor Red; $script:fail++ }
function Title($t){ Write-Host "`n$t" -ForegroundColor Cyan }

Title "系统"
Pass ("Windows " + [Environment]::OSVersion.Version.ToString())

Title "运行时"
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  $fallback = Join-Path $env:USERPROFILE ".dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
  if (Test-Path $fallback) { $node = Get-Item $fallback }
}
if ($node) {
  $nodeExe = $node.Source
if (-not $nodeExe) { $nodeExe = $node.FullName }
  if (-not $nodeExe) { $nodeExe = $node.FullName }
  $v = & $nodeExe -v
  $major = [int]($v.TrimStart("v").Split(".")[0])
  if ($major -ge 20) { Pass "Node $v" } else { Bad "Node $v 太低，需要 20+" }
} else { Bad "没有 Node.js：winget install OpenJS.NodeJS.LTS" }

$python = Get-Command python -ErrorAction SilentlyContinue
if ($python) { Pass ("Python " + (& $python.Source --version)) } else { Bad "没有 Python：winget install Python.Python.3.12" }

$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if ($npm) { Pass "npm 可用" } else { Note "npm 不在 PATH（Node 安装后通常自带）" }

$psql = Join-Path $env:ProgramFiles "PostgreSQL\17\bin\psql.exe"
if (-not (Test-Path $psql)) {
  $found = Get-ChildItem (Join-Path $env:ProgramFiles "PostgreSQL") -Directory -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if ($found) { $psql = Join-Path $found.FullName "bin\psql.exe" }
}
if (Test-Path $psql) { Pass "PostgreSQL 已安装" } else { Bad "找不到 PostgreSQL：winget install PostgreSQL.PostgreSQL.17" }

$chrome = $null
foreach ($pf in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
  if (-not $pf) { continue }
  $candidate = Join-Path $pf "Google\Chrome\Application\chrome.exe"
  if (Test-Path $candidate) { $chrome = $candidate; break }
}
if ($chrome) { Pass "Google Chrome 已安装" } else { Bad "没有 Chrome：winget install Google.Chrome（发布自动化必须）" }

Title "目录与配置"
if ((Test-Path $Workbench) -and (Test-Path $Agent)) { Pass "程序目录完整" } else { Bad "缺少 local-workbench 或 local-agent-working" }
if (Test-Path (Join-Path $Workbench ".env.local")) { Pass ".env.local 已生成" } else { Note ".env.local 还没有（首次部署会生成）" }
if (Test-Path (Join-Path $Workbench "data\ai-settings.json")) { Pass "AI 密钥已配置" } else { Note "还没有配置 AI 密钥" }
if (Test-Path (Join-Path $Workbench "node_modules")) { Pass "工作台依赖已安装" } else { Note "依赖未安装（首次部署会 npm install）" }
if ((Test-Path (Join-Path $Workbench "dist\server")) -and (Test-Path (Join-Path $Workbench "dist\client"))) {
  Pass "工作台已构建"
} else { Note "还没构建（首次部署会构建）" }
if (Test-Path (Join-Path $Agent "venv\Scripts\python.exe")) { Pass "发布代理环境已创建" } else { Note "发布代理环境未创建" }

if ($After) {
  Title "运行状态"
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "http://127.0.0.1:3000/api/health"
    if ($r.StatusCode -eq 200) { Pass "后端 http://127.0.0.1:3000 正常" } else { Bad "后端返回 $($r.StatusCode)" }
  } catch {
    try {
      $r0 = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:3000/"
      if ($r0.StatusCode -eq 200) { Pass "后端 http://127.0.0.1:3000 正常（根路径）" } else { Bad "后端返回 $($r0.StatusCode)" }
    } catch { Bad "后端没有响应：看 local-workbench\logs\workbench-supervisor.log" }
  }

  try {
    $r2 = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "http://127.0.0.1:8080/"
    if ($r2.StatusCode -eq 200) { Pass "前端 http://127.0.0.1:8080 正常" } else { Bad "前端返回 $($r2.StatusCode)" }
  } catch { Bad "前端没有响应：看日志" }

  $agentRunning = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like "*local_agent.py*" }
  if ($agentRunning) { Pass "发布代理在运行" } else { Note "发布代理未运行：scripts-win\start-all.ps1" }
}

Title "结果"
Write-Host ("  通过 $ok 项，警告 $warn 项，失败 $fail 项")
if ($fail -gt 0) {
  Write-Host "`n有阻塞项，先按提示处理，再重新运行。" -ForegroundColor Red
  exit 1
}
Write-Host "`n环境检查通过。" -ForegroundColor Green
