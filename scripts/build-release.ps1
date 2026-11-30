param(
  [string]$Source = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path,
  [string]$OutRoot = 'C:\Users\ahmed\AppData\Local\Temp\opencode\component-extractor-release'
)
$ErrorActionPreference = 'Stop'
$manifest = Get-Content (Join-Path $Source 'manifest.json') -Raw | ConvertFrom-Json
$version = $manifest.version
$name = 'component-extractor-' + $version
$dist = Join-Path $OutRoot $name
$zip = Join-Path $OutRoot ($name + '.zip')
if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
New-Item -ItemType Directory -Force $dist | Out-Null

$allow = @(
  'manifest.json',
  'background.js',
  'background/observability.js',
  'background/security.js',
  'background/job-manager.js',
  'background/storage.js',
  'assets/icon16.png','assets/icon48.png','assets/icon128.png',
  'content/extractor.js','content/inspector.css','content/inspector.js',
  'content/intelligence-core.js','content/intelligence.js',
  'content/pointer-response.js','content/webgl-recorder.js',
  'popup/index.html','popup/main.js','popup/style.css',
  'workspace/index.html','workspace/app.js','workspace/style.css'
)
foreach ($rel in $allow) {
  $src = Join-Path $Source $rel
  if (-not (Test-Path $src)) { throw "Missing required file: $rel" }
  $dst = Join-Path $dist $rel
  $parent = Split-Path $dst -Parent
  New-Item -ItemType Directory -Force $parent | Out-Null
  Copy-Item $src $dst
}
if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path (Join-Path $dist '*') -DestinationPath $zip -CompressionLevel Optimal
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash
Write-Output ("DIST=" + $dist)
Write-Output ("ZIP=" + $zip)
Write-Output ("VERSION=" + $version)
Write-Output ("SHA256=" + $hash)
