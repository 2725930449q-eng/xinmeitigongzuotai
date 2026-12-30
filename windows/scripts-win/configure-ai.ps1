# 良策新媒体工作台 · 写入本机 AI 配置
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts-win\configure-ai.ps1 -ApiKey "sk-xxx"
#   powershell -ExecutionPolicy Bypass -File scripts-win\configure-ai.ps1 -ApiKey "sk-xxx" -Model deepseek-flash -BaseUrl https://api.deepseek.com
param(
  [Parameter(Mandatory = $true)][string]$ApiKey,
  [string]$Model = "deepseek-flash",
  [string]$BaseUrl = "https://api.deepseek.com"
)

$Root = Split-Path -Parent $PSScriptRoot
if (Test-Path (Join-Path $Root "windows\local-workbench")) {
  $Workbench = Join-Path $Root "windows\local-workbench"
} else {
  $Workbench = Join-Path $Root "local-workbench"
}

$dataDir = Join-Path $Workbench "data"
if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Path $dataDir -Force | Out-Null }
$target = Join-Path $dataDir "ai-settings.json"

$payload = [ordered]@{ baseUrl = $BaseUrl; model = $Model; apiKey = $ApiKey } | ConvertTo-Json -Depth 3
[IO.File]::WriteAllText($target, $payload, (New-Object Text.UTF8Encoding($false)))

Write-Host "已写入 $target（模型 $Model）" -ForegroundColor Green
Write-Host "如果服务在运行，需要重启一次：scripts-win\stop-all.ps1 然后 scripts-win\start-all.ps1"
