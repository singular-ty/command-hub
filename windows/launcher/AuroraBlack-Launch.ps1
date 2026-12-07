<#
  AURORA BLACK launcher (Windows). Starts the local stack in order, waiting for each step:
    1. Docker Desktop        (waits until `docker info` answers)
    2. WSL distro            (Ubuntu-24.04 by default)
    3. Ollama                (waits for http://127.0.0.1:11434/api/tags)
    4. compose: hub + ghostlight   (docker compose up -d --no-recreate; never down, never -v, never prune)
    5. open-webui + searxng  (docker start; existing containers only)
    6. Firefox Developer Edition, profile 3nfzgo9u.dev-edition-default -> http://127.0.0.1:3100
  Safe to run repeatedly: anything already running is left alone. Writes a log next to this script.
  No admin rights, no Hyper-V/WHPX changes, no reboots, no tunnels.
#>
param(
  [string]$Distro = "Ubuntu-24.04",
  [string]$RepoInWsl = "~/command-hub",
  [string]$HubUrl = "http://127.0.0.1:3100",
  [string]$FirefoxExe = "C:\Program Files\Firefox Developer Edition\firefox.exe",
  [string]$ProfileName = "3nfzgo9u.dev-edition-default",
  [string]$LocalAiCompose = "$env:USERPROFILE\g18-local-ai",
  [int]$TimeoutSec = 180
)
$ErrorActionPreference = "Continue"
$log = Join-Path $PSScriptRoot ("launcher-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")
function Log($m) { $line = "[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $m; Write-Host $line; Add-Content -Path $log -Value $line }
function WaitFor([scriptblock]$Test, [string]$What) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) { if (& $Test) { Log "$What ready"; return $true }; Start-Sleep -Seconds 3 }
  Log "TIMEOUT waiting for $What (continuing)"; return $false
}

Log "AURORA BLACK launch sequence"

# 1. Docker Desktop
$dockerOk = { docker info *> $null; $LASTEXITCODE -eq 0 }
if (-not (& $dockerOk)) {
  $dd = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
  if (Test-Path $dd) { Log "starting Docker Desktop"; Start-Process $dd } else { Log "Docker Desktop not found at $dd" }
  [void](WaitFor $dockerOk "Docker engine")
} else { Log "Docker engine already up" }

# 2. WSL
Log "waking WSL distro $Distro"
wsl.exe -d $Distro -e true
[void](WaitFor { wsl.exe -d $Distro -e bash -lc "test -d $RepoInWsl"; $LASTEXITCODE -eq 0 } "WSL + repo folder")

# 3. Ollama
$ollamaOk = { try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:11434/api/tags").StatusCode -eq 200 } catch { $false } }
if (-not (& $ollamaOk)) {
  $oa = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama app.exe"
  if (Test-Path $oa) { Log "starting Ollama"; Start-Process $oa } else { Log "Ollama app not found; trying 'ollama serve'"; Start-Process -WindowStyle Hidden ollama -ArgumentList "serve" }
  [void](WaitFor $ollamaOk "Ollama API")
} else { Log "Ollama already up" }

# 4. compose hub + ghostlight (start only; existing containers are not recreated)
Log "compose up hub + ghostlight (--no-recreate)"
wsl.exe -d $Distro -e bash -lc "cd $RepoInWsl && docker compose up -d --no-recreate hub ghostlight" 2>&1 | ForEach-Object { Log "  $_" }
$hubOk = { try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 $HubUrl).StatusCode -lt 500 } catch { $_.Exception.Response -ne $null } }
[void](WaitFor $hubOk "hub $HubUrl")

# 5. open-webui + searxng
foreach ($c in @("open-webui", "searxng")) {
  $state = (docker inspect -f "{{.State.Running}}" $c 2>$null)
  if ($state -eq "true") { Log "$c already running" }
  elseif ($state) { Log "starting $c"; docker start $c | Out-Null }
  elseif (Test-Path (Join-Path $LocalAiCompose "docker-compose.yml")) { Log "$c missing; compose up --no-recreate in $LocalAiCompose"; docker compose -f (Join-Path $LocalAiCompose "docker-compose.yml") up -d --no-recreate $c 2>&1 | ForEach-Object { Log "  $_" } }
  else { Log "$c not found (skipped)" }
}

# 6. Firefox Developer Edition on the hub profile
$profileDir = Join-Path $env:APPDATA "Mozilla\Firefox\Profiles\$ProfileName"
if ((Test-Path $FirefoxExe) -and (Test-Path $profileDir)) {
  Log "opening $HubUrl in Firefox Developer Edition ($ProfileName)"
  Start-Process $FirefoxExe -ArgumentList @("-profile", "`"$profileDir`"", "-new-tab", $HubUrl)
} elseif (Test-Path $FirefoxExe) {
  Log "profile $ProfileName not found; opening default Developer Edition profile"
  Start-Process $FirefoxExe -ArgumentList @("-new-tab", $HubUrl)
} else { Log "Firefox Developer Edition not found; opening default browser"; Start-Process $HubUrl }
Log "done. log: $log"
