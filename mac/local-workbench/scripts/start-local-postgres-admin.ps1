# Local PostgreSQL startup script. It requests administrator permission when needed.
$ErrorActionPreference = 'Stop'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
$adminRole = [Security.Principal.WindowsBuiltInRole]::Administrator
if (-not $principal.IsInRole($adminRole)) {
  Start-Process powershell.exe -Verb RunAs -ArgumentList @(
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', "`"$PSCommandPath`""
  )
  exit 0
}

$bin = 'C:\Program Files\PostgreSQL\17\bin'
$data = Join-Path $PSScriptRoot '..\data\postgres'
$data = [System.IO.Path]::GetFullPath($data)
$log = Join-Path $PSScriptRoot '..\data\postgres.log'
$log = [System.IO.Path]::GetFullPath($log)

if (-not (Test-Path (Join-Path $bin 'postgres.exe'))) {
  throw "PostgreSQL 17 was not found: $bin"
}

New-Item -ItemType Directory -Force -Path (Split-Path $data) | Out-Null
if (-not (Test-Path (Join-Path $data 'PG_VERSION'))) {
  & (Join-Path $bin 'initdb.exe') -D $data -U postgres --auth=trust --encoding=UTF8 --no-locale
  if ($LASTEXITCODE -ne 0) { throw 'initdb failed' }
}

$status = & (Join-Path $bin 'pg_ctl.exe') -D $data status 2>&1
if ($LASTEXITCODE -ne 0) {
  & (Join-Path $bin 'pg_ctl.exe') -D $data -l $log -o '-p 5432' start
  if ($LASTEXITCODE -ne 0) { throw "PostgreSQL failed to start. Check $log" }
  Start-Sleep -Seconds 3
}

$exists = & (Join-Path $bin 'psql.exe') -h 127.0.0.1 -p 5432 -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'liangce_workbench';"
if ($LASTEXITCODE -ne 0) { throw 'Could not check database existence' }
if (($exists -join '').Trim() -ne '1') {
  & (Join-Path $bin 'createdb.exe') -h 127.0.0.1 -p 5432 -U postgres liangce_workbench
  if ($LASTEXITCODE -ne 0) { throw 'Could not create liangce_workbench' }
}
& (Join-Path $bin 'psql.exe') -h 127.0.0.1 -p 5432 -U postgres -d liangce_workbench -c 'SELECT current_database(), version();'
if ($LASTEXITCODE -ne 0) { throw 'Database connection failed. Check postgres.log' }

Write-Host ''
Write-Host 'PostgreSQL is running and liangce_workbench is ready.' -ForegroundColor Green
Write-Host 'Next: npm run db:push' -ForegroundColor Cyan
Read-Host 'Press Enter to close this window (the database keeps running)'
