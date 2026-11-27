# Reshaps: cloudflared quick tunnel + bot server (long polling) on port 3100.
# Does not touch TapTeddy (port 3000).
# Run: powershell -ExecutionPolicy Bypass -File "$HOME\reshaps\start-reshaps.ps1" [-KeepTunnel]
#   -KeepTunnel: restart only the server, keep the running tunnel and its URL (BotFather Mini App URL stays valid).
param([switch]$KeepTunnel)
$ErrorActionPreference = "Continue"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $dir
$port = 3100

# 1. Stop old Reshaps processes only.
$tunnelAlive = $KeepTunnel -and (Test-Path public_url.txt) -and (Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "cloudflared.exe" -and $_.CommandLine -like "*localhost:$port*" })
Get-CimInstance Win32_Process | Where-Object {
  ($_.Name -eq "node.exe" -and $_.CommandLine -like "*reshaps-lichka*") -or
  ($_.Name -eq "cmd.exe" -and $_.CommandLine -like "*reshaps-server.log*") -or
  ($_.Name -eq "cloudflared.exe" -and $_.CommandLine -like "*localhost:$port*" -and -not $tunnelAlive)
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
# Whatever still listens on our port (older Reshaps without the marker).
Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-Sleep 2

if (-not (Test-Path ".env")) { Write-Output ".env not found"; exit 1 }

# 2. Find cloudflared.
$cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cf) {
  $cands = @("$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe", "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:ProgramFiles\cloudflared\cloudflared.exe")
  $cands += (Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter cloudflared*.exe -ErrorAction SilentlyContinue | ForEach-Object FullName)
  $cf = $cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}
if (-not $cf) { Write-Output "cloudflared not found"; exit 1 }

# 3. Install and build if needed.
if (-not (Test-Path "node_modules")) { cmd /c "npm install --no-audit --no-fund" | Out-Null }
if (-not (Test-Path "dist\index.html")) { cmd /c "npm run build" | Out-Null }

# 4. Tunnel.
$url = $null
if ($tunnelAlive) { $url = (Get-Content public_url.txt -TotalCount 1).Trim(); Write-Output "keeping tunnel $url" }
if (-not $url) {
if (Test-Path tunnel.log) { Remove-Item tunnel.log -Force }
Start-Process -FilePath $cf -ArgumentList "tunnel","--no-autoupdate","--url","http://localhost:$port" -RedirectStandardError "$dir\tunnel.log" -RedirectStandardOutput "$dir\tunnel.out.log" -WindowStyle Hidden
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  Start-Sleep 1
  if (Test-Path tunnel.log) {
    $m = Select-String -Path tunnel.log -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1
    if ($m) { $url = $m.Matches[0].Value }
  }
}
}
if (-not $url) { Write-Output "tunnel URL not found, see tunnel.log"; exit 1 }
Set-Content -Path public_url.txt -Value $url

# 5. WEBAPP_URL and PORT in .env (token line is kept as is, never printed).
$lines = @(Get-Content .env -Encoding UTF8 | Where-Object { $_ -notmatch '^(WEBAPP_URL|PORT)=' })
$lines += "WEBAPP_URL=$url"
$lines += "PORT=$port"
Set-Content -Path .env -Value $lines -Encoding UTF8

# 6. Server: long polling, sets menu button to WEBAPP_URL on start.
Start-Process -FilePath "cmd.exe" -ArgumentList '/c', 'npm start > reshaps-server.log 2>&1' -WorkingDirectory $dir -WindowStyle Hidden

$okLocal = $false
for ($i = 0; $i -lt 30 -and -not $okLocal; $i++) { Start-Sleep 2; try { if ((Invoke-WebRequest "http://localhost:$port/health" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $okLocal = $true } } catch {} }

$okTunnel = $false
for ($i = 0; $i -lt 20 -and -not $okTunnel; $i++) { try { if ((Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 8).StatusCode -eq 200) { $okTunnel = $true } } catch { Start-Sleep 3 } }

Write-Output "URL: $url"
Write-Output "local health ok: $okLocal ; tunnel ok: $okTunnel ; logs: reshaps-server.log, tunnel.log"
