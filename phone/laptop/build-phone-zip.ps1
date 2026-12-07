# Build the PHONE-SIZE AURORA zip (AES-256, same password as the USB zip) from the portable folder.
#   powershell -ExecutionPolicy Bypass -File build-phone-zip.ps1 [-Src <AURORA folder>] [-Repo <\\wsl$ path to aurora-portable>] [-Full]
# Phone build = hub app + launcher + your config/env.enc + your hub data + the 0.6b model + phone scripts + README.
# It leaves out the x64 Node/Ollama runtimes and the 14b model (they cannot run on a phone and need ~13 GB).
# -Full also writes a full USB zip (everything) with the README + phone scripts added.
# The password is read from AURORA-zip-password.txt next to the folder and is never printed.
param([string]$Src = "$env:USERPROFILE\AURORA-portable-staging\AURORA",
      [string]$Repo = '\\wsl.localhost\Ubuntu-24.04\home\s3v3n\aurora-portable',
      [switch]$Full)
$ErrorActionPreference = 'Stop'
$staging = Split-Path $Src -Parent
$pwFile = Join-Path $staging 'AURORA-zip-password.txt'
$seven = "$env:ProgramFiles\7-Zip\7z.exe"
if (-not (Test-Path $pwFile)) { throw "password file missing: $pwFile" }
$commit = (& wsl.exe -e git -C /home/s3v3n/aurora-portable rev-parse --short HEAD).Trim()
$work = Join-Path $staging '_phone-pack'
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
$A = Join-Path $work 'AURORA'
New-Item -ItemType Directory -Force $A | Out-Null
function Log($m) { Write-Host ("{0} {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }

Log "assembling phone build from $Src"
foreach ($d in 'app','launcher','config','data') { robocopy (Join-Path $Src $d) (Join-Path $A $d) /E /NFL /NDL /NJH /NJS /NP /XD (Join-Path $Src 'data\run') (Join-Path $Src 'data\tmp') | Out-Null }
foreach ($f in 'AURORA.cmd','AURORA.ps1','aurora.sh','AURORA_PORTABLE.md','README-FIRST.txt','make-env.ps1','make-env.sh','manifest.json') { if (Test-Path (Join-Path $Src $f)) { Copy-Item (Join-Path $Src $f) $A } }
# small model only: 0.6b manifest(s) + the blobs it references
$m = Join-Path $A 'ai\models'
foreach ($mf in Get-ChildItem (Join-Path $Src 'ai\models') -Recurse -File | Where-Object { $_.FullName -match '\\0\.6b$' }) {
  $rel = $mf.FullName.Substring((Join-Path $Src 'ai\models').Length + 1)
  New-Item -ItemType Directory -Force (Split-Path (Join-Path $m $rel)) | Out-Null
  Copy-Item $mf.FullName (Join-Path $m $rel)
  $j = Get-Content $mf.FullName -Raw | ConvertFrom-Json
  foreach ($dg in @($j.config.digest) + @($j.layers | ForEach-Object { $_.digest })) {
    $b = 'sha256-' + ($dg -replace '^sha256:', '')
    $bs = Join-Path $Src "ai\models\blobs\$b"
    if (Test-Path $bs) { New-Item -ItemType Directory -Force (Join-Path $m 'blobs') | Out-Null; Copy-Item $bs (Join-Path $m "blobs\$b") }
  }
}
# newer launcher (system Ollama / Termux support) from the repo, plus phone scripts + README
Copy-Item (Join-Path $Repo 'scripts\portable\aurora-boot.mjs') (Join-Path $A 'launcher\aurora-boot.mjs') -Force
robocopy (Join-Path $Repo 'phone') (Join-Path $A 'phone') /E /NFL /NDL /NJH /NJS /NP /XF 'OPEN-ME-FIRST.txt' | Out-Null
Copy-Item (Join-Path $Repo 'phone\README-START-HERE.md') $A -Force
Copy-Item (Join-Path $Repo 'phone\README-START-HERE.txt') $A -Force
Copy-Item (Join-Path $Repo 'docs\AURORA_PHONE.md') $A -Force

$pw = [IO.File]::ReadAllText($pwFile)
function Zip7($out, $inputs) {
  if (Test-Path $out) { Remove-Item $out -Force }
  $p = Start-Process -FilePath $seven -ArgumentList (@('a','-tzip','-mem=AES256','-mx=1',('-p' + $pw),'-y',"`"$out`"") + $inputs) -Wait -PassThru -NoNewWindow -RedirectStandardOutput "$out.7z-out.txt" -RedirectStandardError "$out.7z-err.txt"
  if ($p.ExitCode -ne 0) { throw "7z a failed ($($p.ExitCode)) for $out" }
  $t = Start-Process -FilePath $seven -ArgumentList @('t',('-p' + $pw),"`"$out`"") -Wait -PassThru -NoNewWindow -RedirectStandardOutput "$out.7z-test.txt" -RedirectStandardError "$out.7z-err.txt"
  if ($t.ExitCode -ne 0) { throw "7z t failed ($($t.ExitCode)) for $out" }
  Remove-Item "$out.7z-out.txt","$out.7z-err.txt","$out.7z-test.txt" -ErrorAction SilentlyContinue
  $h = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
  Set-Content -Path "$out.sha256" -Value ("{0}  {1}" -f $h, (Split-Path $out -Leaf)) -Encoding ASCII
  Log ("{0}  {1:N0} bytes  sha256 {2}  (7z t OK)" -f (Split-Path $out -Leaf), (Get-Item $out).Length, $h)
}
$phoneZip = Join-Path $staging "AURORA-phone-$commit-enc.zip"
Log "zipping phone build -> $phoneZip"
Push-Location $work; try { Zip7 $phoneZip @('AURORA') } finally { Pop-Location }
if ($Full) {
  # full USB zip with the README + phone scripts: zip the portable folder itself plus the extra files from the phone pack
  $fullZip = Join-Path $staging "AURORA-portable-$commit-enc.zip"
  if (Test-Path $fullZip) { throw "$fullZip already exists; not overwriting another build" }
  Log "zipping FULL build -> $fullZip (about 13 GB, a few minutes)"
  $extra = Join-Path $staging '_full-extra'; if (Test-Path $extra) { Remove-Item $extra -Recurse -Force }
  New-Item -ItemType Directory -Force "$extra\AURORA" | Out-Null
  foreach ($x in 'phone','README-START-HERE.md','README-START-HERE.txt','AURORA_PHONE.md') { Copy-Item (Join-Path $A $x) "$extra\AURORA\" -Recurse }
  Copy-Item (Join-Path $A 'launcher\aurora-boot.mjs') "$extra\aurora-boot.mjs"
  Push-Location $staging; try { Zip7 $fullZip @('AURORA') } finally { Pop-Location }
  # add README/phone files and the newer launcher into the same archive (same password)
  Push-Location $extra
  try {
    $u = Start-Process -FilePath $seven -ArgumentList @('u','-tzip','-mem=AES256','-mx=1',('-p' + $pw),'-y',"`"$fullZip`"",'AURORA') -Wait -PassThru -NoNewWindow -RedirectStandardOutput "$extra\u.txt" -RedirectStandardError "$extra\ue.txt"
    if ($u.ExitCode -ne 0) { throw "7z u failed" }
    New-Item -ItemType Directory -Force "$extra\L\AURORA\launcher" | Out-Null; Copy-Item "$extra\aurora-boot.mjs" "$extra\L\AURORA\launcher\" -Force
    Set-Location "$extra\L"
    $u = Start-Process -FilePath $seven -ArgumentList @('u','-tzip','-mem=AES256','-mx=1',('-p' + $pw),'-y',"`"$fullZip`"",'AURORA') -Wait -PassThru -NoNewWindow -RedirectStandardOutput "$extra\u2.txt" -RedirectStandardError "$extra\ue2.txt"
    if ($u.ExitCode -ne 0) { throw "7z u (launcher) failed" }
  } finally { Pop-Location }
  $t = Start-Process -FilePath $seven -ArgumentList @('t',('-p' + $pw),"`"$fullZip`"") -Wait -PassThru -NoNewWindow -RedirectStandardOutput "$fullZip.7z-test.txt"
  if ($t.ExitCode -ne 0) { throw "7z t failed for full zip" }
  Remove-Item "$fullZip.7z-test.txt" -ErrorAction SilentlyContinue
  $h = (Get-FileHash $fullZip -Algorithm SHA256).Hash.ToLower()
  Set-Content -Path "$fullZip.sha256" -Value ("{0}  {1}" -f $h, (Split-Path $fullZip -Leaf)) -Encoding ASCII
  Log ("{0}  {1:N0} bytes  sha256 {2}  (7z t OK)" -f (Split-Path $fullZip -Leaf), (Get-Item $fullZip).Length, $h)
  Remove-Item $extra -Recurse -Force
}
$pw = $null
Copy-Item (Join-Path $Repo 'phone\OPEN-ME-FIRST.txt') (Join-Path $staging 'OPEN-ME-FIRST.txt') -Force
Remove-Item $work -Recurse -Force
Log 'DONE'