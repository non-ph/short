<#
  ส่งโค้ดขึ้น VPS แล้วรีสตาร์ท (ใช้ ssh/scp ที่มากับ Windows)
  วิธีใช้:
    powershell -NoProfile -ExecutionPolicy Bypass -File deploy\deploy.ps1 -Server root@1.2.3.4
  หมายเหตุ: สคริปต์นี้ **ไม่ส่ง** ไฟล์ .env และโฟลเดอร์ data/ เพื่อไม่ไปทับของจริงบนเซิร์ฟเวอร์
#>
param(
  [Parameter(Mandatory = $true)][string] $Server,   # แบบ user@ip หรือ user@domain
  [string] $AppDir = '/opt/url-shortener',
  [int] $Port = 22
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$items = @('server.js', 'lib', 'public', 'deploy', 'package.json', 'README.md', '.env.example')

Write-Host "==> ส่งไฟล์ไป $Server`:$AppDir" -ForegroundColor Cyan
foreach ($item in $items) {
  $path = Join-Path $root $item
  if (-not (Test-Path $path)) { Write-Warning "ข้าม (ไม่พบ) $item"; continue }
  $attr = @()
  if ((Get-Item $path).PSIsContainer) { $attr += '-r' }
  & scp -P $Port @attr $path "${Server}:${AppDir}/"
  if ($LASTEXITCODE -ne 0) { throw "scp ล้มเหลวที่ $item" }
}

Write-Host '==> รีสตาร์ท service' -ForegroundColor Cyan
& ssh -p $Port $Server "sudo systemctl restart short && sleep 1 && systemctl is-active short && journalctl -u short -n 12 --no-pager"
if ($LASTEXITCODE -ne 0) { throw 'รีสตาร์ทไม่สำเร็จ — เช็ค service ด้วย: ssh ' + $Server + ' "journalctl -u short -n 50"' }

Write-Host 'เรียบร้อย ✓' -ForegroundColor Green
