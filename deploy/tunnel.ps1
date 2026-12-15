<#
  เปิดอุโมงค์ Cloudflare ฟรี ชั่วคราว (ไม่ต้องมีโดเมน ไม่ต้องใส่บัตร) เพื่อลองใช้ตัวย่อลิงก์จากมือถือ
  วิธีใช้:
    powershell -NoProfile -ExecutionPolicy Bypass -File deploy\tunnel.ps1
  ผลลัพธ์: ได้ลิงก์ https://คำสุ่มหลายคำ.trycloudflare.com  (ใช้ได้จนกว่าจะปิดหน้าต่างนี้)
  ข้อจำกัด: ชื่อสุ่มยาว = ไม่เหมาะกับใช้จริง แต่พอเห็นภาพว่าเวลาออก internet แล้วมันเวิร์ก
#>
param([int] $Port = 8787, [switch] $Kill)

$ErrorActionPreference = 'Stop'

if ($Kill) {
  Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
  Write-Host 'ปิด cloudflared ที่รันอยู่ทั้งหมดแล้ว'
  return
}

$cf = Get-Command cloudflared -ErrorAction SilentlyContinue
if (-not $cf) {
  Write-Host 'ยังไม่พบ cloudflared — จะติดตั้งผ่าน winget (Cloudflare.cloudflared)' -ForegroundColor Yellow
  winget install --id Cloudflare.cloudflared --accept-source-agreements --accept-package-agreements
  $env:Path += ';C:\Program Files (x86)\Cloudflare\bin;C:\Program Files\Cloudflare\bin'
  $cf = Get-Command cloudflared -ErrorAction SilentlyContinue
  if (-not $cf) { throw 'ติดตั้งแล้วแต่ยังไม่พบคำสั่ง cloudflared — ปิดแล้วเปิด PowerShell ใหม่อีกรอบแล้วรันซ้ำ' }
}

# ให้เซิร์ฟเวอร์ตอบลิงก์เป็น https ได้ ต้องให้มันเชื่อ header จาก proxy ด้วย
Write-Host 'แนะนำให้ตั้ง TRUST_PROXY=1 ใน .env ก่อน แล้วรีสตาร์ท node server.js' -ForegroundColor DarkGray

$work = Join-Path $env:TEMP 'opencode-tunnel'
New-Item -ItemType Directory -Force -Path $work | Out-Null
$log = Join-Path $work 'cloudflared.log'
Remove-Item $log -ErrorAction SilentlyContinue

$proc = Start-Process -FilePath $cf.Source `
  -ArgumentList @('tunnel', '--no-autoupdate', '--url', "http://127.0.0.1:$Port") `
  -PassThru -NoNewWindow -RedirectStandardError $log -RedirectStandardOutput (Join-Path $work 'out.log')

Write-Host 'กำลังเปิดอุโมงค์…' -ForegroundColor Cyan
$pattern = 'https://[a-zA-Z0-9-]+\.trycloudflare\.com'
$publicUrl = $null
for ($i = 0; $i -lt 40; $i += 1) {
  Start-Sleep -Seconds 1
  if (Test-Path $log) {
    $match = Select-String -Path $log -Pattern $pattern | Select-Object -First 1
    if ($match) { $publicUrl = $match.Matches[0].Value; break }
  }
  if ($proc.HasExited) { break }
}

if ($proc.HasExited -or -not $publicUrl) {
  Write-Host 'เปิดอุโมงค์ไม่สำเร็จ — อ่าน log ข้างล่าง' -ForegroundColor Red
  if (Test-Path $log) { Get-Content $log -Tail 25 }
  throw 'ดูรายละเอียดที่ไฟล์ log'
}

Write-Host ''
Write-Host "✓ อุโมงค์พร้อมใช้: $publicUrl" -ForegroundColor Green
Write-Host "  ตั้ง BASE_URL=$publicUrl ใน .env แล้วรีสตาร์ท node server.js เพื่อให้ลิงก์ที่แสดงถูกต้อง" -ForegroundColor Cyan
Write-Host '  ปิดเมื่อเสร็จ:  powershell -File deploy\tunnel.ps1 -Kill' -ForegroundColor DarkGray
Write-Host '  อุโมงค์ยังทำงานอยู่จนกว่าจะกด Ctrl+C หรือปิดหน้าต่างนี้' -ForegroundColor DarkGray
Wait-Process -Id $proc.Id
