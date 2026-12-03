# Liangce workbench boot script (ASCII-only; runs at user login)
# 1) start the workbench only if it is not already running
# 2) make sure the watchdog loop is alive

$ErrorActionPreference = 'SilentlyContinue'

$root = 'C:\liangce-workbench'
$ps = 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'
$watchdog = Join-Path $root 'scripts\watchdog.ps1'
$loop = Join-Path $root 'scripts\watchdog-loop.ps1'
$logDir = Join-Path $root 'logs'
$logFile = Join-Path $logDir 'watchdog.log'

function Write-Log([string]$message) {
  if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
  Add-Content -Path $logFile -Value ("{0} [boot] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message)
}

Write-Log 'login boot start'

# 1) start if needed (watchdog.ps1 only acts when ports are down)
& $ps -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File $watchdog

# 2) ensure watchdog loop is running
$running = Get-CimInstance Win32_Process |
  Where-Object { $_.Name -eq 'powershell.exe' -and $_.CommandLine -match 'watchdog-loop\.ps1' }

if (-not $running) {
  Start-Process -FilePath $ps -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',$loop) -WindowStyle Hidden
  Write-Log 'watchdog loop launched'
} else {
  Write-Log 'watchdog loop already running'
}
