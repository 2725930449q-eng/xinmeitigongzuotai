# Liangce workbench watchdog (ASCII-only paths; safe for Windows PowerShell 5.1)
# Checks ports 3000 / 8080 every run and starts the workbench if it is down.

$ErrorActionPreference = 'SilentlyContinue'

$root = 'C:\liangce-workbench'
$logDir = Join-Path $root 'logs'
$logFile = Join-Path $logDir 'watchdog.log'
$starter = Join-Path $root 'scripts\start-hidden.vbs'

function Write-Log([string]$message) {
  if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
  $line = "{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -Path $logFile -Value $line
}

function Test-Port([int]$port) {
  $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  return [bool]$conn
}

$backend = Test-Port 3000
$frontend = Test-Port 8080

if ($backend -and $frontend) { exit 0 }

Write-Log ("service down (3000={0} 8080={1}) - starting" -f $backend, $frontend)

if (-not (Test-Path $starter)) {
  Write-Log "starter missing: $starter"
  exit 1
}

Get-CimInstance Win32_Process |
  Where-Object {
    $_.Name -eq 'node.exe' -and
    ($_.CommandLine -match 'supervise-workbench' -or $_.CommandLine -match 'dev-local-only' -or $_.CommandLine -match 'vite\.js')
  } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$starter`"" -WindowStyle Hidden
Write-Log 'launcher invoked, waiting for ports'

for ($i = 0; $i -lt 36; $i++) {
  Start-Sleep -Seconds 5
  if ((Test-Port 3000) -and (Test-Port 8080)) {
    Write-Log ("started after {0}s" -f (($i + 1) * 5))
    exit 0
  }
}

Write-Log 'start timeout - see workbench-supervisor.log'
exit 1
