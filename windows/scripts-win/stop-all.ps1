# 停止工作台 + 发布代理（只停本目录下的进程，不影响其他程序）
$Root = Split-Path -Parent $PSScriptRoot
if (Test-Path (Join-Path $Root "windows\local-workbench")) {
  $Workbench = Join-Path $Root "windows\local-workbench"
  $Agent = Join-Path $Root "windows\local-agent-working"
} else {
  $Workbench = Join-Path $Root "local-workbench"
  $Agent = Join-Path $Root "local-agent-working"
}

function Stop-Matching($pattern, $label) {
  $procs = Get-CimInstance Win32_Process |
    Where-Object { $_.CommandLine -and $_.CommandLine -like $pattern -and $_.Name -match "node|python" }
  if (-not $procs) {
    Write-Host "· $label 未在运行"
    return
  }
  foreach ($p in $procs) {
    try {
      Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop
      Write-Host "· 已停止 $label（PID $($p.ProcessId)）"
    } catch {
      Write-Host "· 停止失败 PID $($p.ProcessId)：$($_.Exception.Message)" -ForegroundColor Yellow
    }
  }
}

Stop-Matching "*supervise-workbench.js*" "工作台守护"
Stop-Matching "*local_agent.py*" "发布代理"
Stop-Matching "*supervise-agent.js*" "代理守护"
Stop-Matching "*dev-local-only.js*" "工作台服务"

# 清掉 PID 锁，避免下次启动误判
$lockFiles = @(
  (Join-Path $Workbench "logs\workbench.pid"),
  (Join-Path $Agent "logs\agent.pid")
)
foreach ($f in $lockFiles) {
  if (Test-Path $f) { Remove-Item $f -Force -ErrorAction SilentlyContinue }
}

Write-Host "`n已停止。" -ForegroundColor Green
