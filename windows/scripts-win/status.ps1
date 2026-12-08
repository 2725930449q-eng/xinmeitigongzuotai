# 查看运行状态
$Root = Split-Path -Parent $PSScriptRoot
if (Test-Path (Join-Path $Root "windows\local-workbench")) {
  $Workbench = Join-Path $Root "windows\local-workbench"
  $Agent = Join-Path $Root "windows\local-agent-working"
} else {
  $Workbench = Join-Path $Root "local-workbench"
  $Agent = Join-Path $Root "local-agent-working"
}

function Check($url, $label) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 $url
    Write-Host ("  {0,-6} {1}  {2}" -f "OK", $label, $url) -ForegroundColor Green
  } catch {
    Write-Host ("  {0,-6} {1}  {2}" -f "DOWN", $label, $url) -ForegroundColor Red
  }
}

Write-Host "`n服务" -ForegroundColor Cyan
Check "http://127.0.0.1:3000/api/health" "后端"
Check "http://127.0.0.1:8080/" "前端"

Write-Host "`n进程" -ForegroundColor Cyan
$p1 = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like "*supervise-workbench.js*" }
$p2 = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like "*local_agent.py*" }
if ($p1) { Write-Host "  工作台守护  PID $($p1.ProcessId -join ', ')" -ForegroundColor Green } else { Write-Host "  工作台守护  未运行" -ForegroundColor Yellow }
if ($p2) { Write-Host "  发布代理    PID $($p2.ProcessId -join ', ')" -ForegroundColor Green } else { Write-Host "  发布代理    未运行" -ForegroundColor Yellow }

Write-Host "`n日志" -ForegroundColor Cyan
Write-Host "  $(Join-Path $Workbench 'logs\workbench-supervisor.log')"
Write-Host "  $(Join-Path $Agent 'logs\agent-supervisor.log')"
