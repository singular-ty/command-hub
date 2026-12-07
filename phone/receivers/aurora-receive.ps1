# AURORA receiver for Windows: download the locked zip from a phone's "Share nearby" link, check it, unlock it, run it.
#   powershell -ExecutionPolicy Bypass -File .\aurora-receive.ps1 -Url '<link from the phone>' -Sha256 <hex from the phone>
param([Parameter(Mandatory)][string]$Url, [Parameter(Mandatory)][string]$Sha256, [string]$Dest = "$env:USERPROFILE\AURORA-received")
$ErrorActionPreference = 'Stop'
function Say($m) { Write-Host "[AURORA] $m" -ForegroundColor Cyan }
if ($Url -notmatch '^http://(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)') { throw "that link is not on a local network; refusing" }
New-Item -ItemType Directory -Force $Dest | Out-Null
$zip = Join-Path $Dest ([uri]::UnescapeDataString(($Url -split '/')[-1]))
Say "downloading to $zip ..."
$ProgressPreference = 'SilentlyContinue'
Invoke-WebRequest -Uri $Url -OutFile $zip -UseBasicParsing
$h = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
if ($h -ne $Sha256.ToLower()) { Remove-Item $zip -Force; throw "sha256 MISMATCH (got $h). The file was deleted. Ask for a new link." }
Say "sha256 OK ($h)"
$7z = @("$env:ProgramFiles\7-Zip\7z.exe", "${env:ProgramFiles(x86)}\7-Zip\7z.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $7z) { Say "7-Zip is needed to open the AES-256 zip. Install it (winget install 7zip.7zip) and run this again."; exit 3 }
Say "7-Zip will ask for the ZIP password (typing is hidden)."
& $7z x -y "-o$Dest" $zip
if ($LASTEXITCODE -ne 0) { throw "unlock failed (wrong password?)" }
$root = Join-Path $Dest 'AURORA'
Say "unpacked into $root"
if (Test-Path (Join-Path $root 'runtime\node-win-x64\node.exe')) { & (Join-Path $root 'AURORA.cmd') }
elseif (Get-Command node -ErrorAction SilentlyContinue) { Push-Location $root; node launcher\aurora-boot.mjs start; Pop-Location }
else { Say "This is the phone-size build (no Windows Node inside). Install Node.js LTS (winget install OpenJS.NodeJS.LTS), then run: cd `"$root`"; node launcher\aurora-boot.mjs start" }