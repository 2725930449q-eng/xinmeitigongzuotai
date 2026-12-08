# 停止便携版工作台（只停本目录启动的进程）
$Root = Split-Path -Parent $PSScriptRoot
$App = Join-Path $Root "app\local-workbench"
$PgBase = $Root
if ($Root -notmatch '^[\x00-\x7F]+$' -and (Test-Path "C:\LiangcePortable")) { $PgBase = "C:\LiangcePortable" }
$PgData = Join-Path $PgBase "data\pg"

$procs = Get-CimInstance Win32_Process | Where-Object {
  $_.Name -eq "node.exe" -and $_.CommandLine -and $_.CommandLine -like "*$App*"
}
foreach ($p in $procs) {
  try { Stop-Process -Id $p.ProcessId -Force; Write-Host "已停止服务 PID $($p.ProcessId)" } catch { }
}
if (-not $procs) { Write-Host "服务未在运行" }

$pg = Get-CimInstance Win32_Process | Where-Object {
  $_.Name -eq "postgres.exe" -and $_.CommandLine -and $_.CommandLine -like "*$PgData*"
}
foreach ($p in $pg) {
  try { Stop-Process -Id $p.ProcessId -Force; Write-Host "已停止数据库 PID $($p.ProcessId)" } catch { }
}

Write-Host ""
Write-Host "已停止。"
Start-Sleep -Seconds 2
