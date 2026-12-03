# Liangce workbench watchdog loop (ASCII-only; Windows PowerShell 5.1 safe)
# Calls watchdog.ps1 every 5 minutes.

$ErrorActionPreference = 'SilentlyContinue'

$root = 'C:\liangce-workbench'
$script = Join-Path $root 'scripts\watchdog.ps1'
$logDir = Join-Path $root 'logs'
$logFile = Join-Path $logDir 'watchdog.log'

function Write-Log([string]$message) {
  if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
  $line = "{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -Path $logFile -Value $line
}

Write-Log 'watchdog loop started'

while ($true) {
  try {
    & 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File $script
  } catch {
    Write-Log ('check failed: ' + $_.Exception.Message)
  }
  Start-Sleep -Seconds 300
}
