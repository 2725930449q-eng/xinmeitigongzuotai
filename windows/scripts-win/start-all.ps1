# 启动工作台 + 发布代理（隐藏窗口）
$Root = Split-Path -Parent $PSScriptRoot
if (Test-Path (Join-Path $Root "windows\local-workbench")) {
  $Workbench = Join-Path $Root "windows\local-workbench"
  $Agent = Join-Path $Root "windows\local-agent-working"
} else {
  $Workbench = Join-Path $Root "local-workbench"
  $Agent = Join-Path $Root "local-agent-working"
}

$wb = Join-Path $Workbench "scripts\start-workbench-hidden.vbs"
$ag = Join-Path $Agent "scripts\start-agent-hidden.vbs"

if (Test-Path $wb) {
  & wscript.exe $wb
  Write-Host "工作台启动中…"
} else {
  Write-Host "缺少 start-workbench-hidden.vbs" -ForegroundColor Red
  exit 1
}

Start-Sleep -Seconds 3
if (Test-Path $ag) {
  & wscript.exe $ag
  Write-Host "发布代理启动中…"
} else {
  Write-Host "缺少 start-agent-hidden.vbs" -ForegroundColor Yellow
}

for ($i = 0; $i -lt 40; $i++) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:8080/"
    if ($r.StatusCode -eq 200) { break }
  } catch { }
  Start-Sleep -Seconds 2
}

Write-Host ""
Write-Host "工作台：http://127.0.0.1:8080" -ForegroundColor Green
Start-Process "http://127.0.0.1:8080"
