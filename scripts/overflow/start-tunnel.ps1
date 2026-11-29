<#
.SYNOPSIS
  Overflow ladder R1: open a PRIVATE tunnel from this PC to a RunPod pod's Ollama.
  Binds 127.0.0.1:<LocalPort> only. The pod's :11434 is never exposed publicly.

.DESCRIPTION
  The hub container reaches it as http://host.docker.internal:<LocalPort>
  (same path it already uses for Windows Ollama on :11434).
  Then set RUNPOD_OLLAMA_URL with scripts/overflow/set-overflow-env.sh and recreate the hub.

  Pod side (one-time, in the pod's web terminal):
    curl -fsSL https://ollama.com/install.sh | sh
    OLLAMA_HOST=127.0.0.1:11434 ollama serve &   # loopback only on the pod
    ollama pull qwen2.5:7b

  This script does not create, start, or bill a pod. Starting a pod is your manual step in the
  RunPod console (community/spot = cheapest). Stop the pod when done — RunPod bills while it runs.

.EXAMPLE
  .\start-tunnel.ps1 -PodHost 203.0.113.10 -PodPort 22042 -KeyPath $HOME\.ssh\id_ed25519
.EXAMPLE
  .\start-tunnel.ps1 -Stop
#>
param(
  [string]$PodHost,
  [int]$PodPort = 22,
  [string]$User = "root",
  [string]$KeyPath = "$HOME\.ssh\id_ed25519",
  [int]$LocalPort = 11435,
  [int]$RemotePort = 11434,
  [switch]$Stop,
  [switch]$Status
)
$ErrorActionPreference = "Stop"
$pidFile = Join-Path $env:TEMP "commandhub-overflow-tunnel.pid"

function Get-TunnelProc {
  if (Test-Path $pidFile) {
    $p = Get-Process -Id ([int](Get-Content $pidFile)) -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq "ssh") { return $p }
  }
  return $null
}

function Test-Tags([int]$port) {
  try {
    $r = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/tags" -TimeoutSec 5
    $names = @($r.models | ForEach-Object { $_.name })
    Write-Host "OK  tunnel answers: $($names.Count) model(s): $($names -join ', ')" -ForegroundColor Green
    return $true
  } catch {
    Write-Host "DOWN  http://127.0.0.1:$port/api/tags -> $($_.Exception.Message)" -ForegroundColor Yellow
    return $false
  }
}

if ($Stop) {
  $p = Get-TunnelProc
  if ($p) { Stop-Process -Id $p.Id -Force; Remove-Item $pidFile -ErrorAction SilentlyContinue; Write-Host "Tunnel stopped (pid $($p.Id))." }
  else { Write-Host "No tunnel running." }
  Write-Host "Reminder: stop the pod in the RunPod console too, or it keeps billing."
  exit 0
}

if ($Status) {
  $p = Get-TunnelProc
  if ($p) { Write-Host "ssh tunnel pid $($p.Id)" } else { Write-Host "no tunnel process" }
  [void](Test-Tags $LocalPort)
  exit 0
}

if (-not $PodHost) { throw "-PodHost is required (the pod's public SSH IP from RunPod 'Connect > SSH over exposed TCP')." }
if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) { throw "OpenSSH client not found. Settings > Apps > Optional features > OpenSSH Client." }
if (-not (Test-Path $KeyPath)) { throw "SSH key not found at $KeyPath (the public half must be in RunPod Settings > SSH keys)." }
if ($LocalPort -eq 11434) { throw "LocalPort 11434 is your Windows Ollama. Use 11435." }
$busy = Get-NetTCPConnection -LocalPort $LocalPort -State Listen -ErrorAction SilentlyContinue
if ($busy) { throw "Port $LocalPort already listening (pid $($busy[0].OwningProcess)). Run with -Stop or pick -LocalPort." }

$sshArgs = @(
  "-N",
  "-L", "127.0.0.1:${LocalPort}:127.0.0.1:${RemotePort}",
  "-p", "$PodPort",
  "-i", "$KeyPath",
  "-o", "ExitOnForwardFailure=yes",
  "-o", "ServerAliveInterval=30",
  "-o", "ServerAliveCountMax=3",
  "-o", "StrictHostKeyChecking=accept-new",
  "$User@$PodHost"
)
$proc = Start-Process -FilePath "ssh" -ArgumentList $sshArgs -WindowStyle Hidden -PassThru
Set-Content -Path $pidFile -Value $proc.Id
Write-Host "ssh -L 127.0.0.1:${LocalPort} -> ${PodHost}:127.0.0.1:${RemotePort} (pid $($proc.Id))"
Start-Sleep -Seconds 4
if (Test-Tags $LocalPort) {
  Write-Host ""
  Write-Host "Next (WSL):  cd ~/command-hub && scripts/overflow/set-overflow-env.sh RUNPOD_OLLAMA_URL=http://host.docker.internal:$LocalPort"
  Write-Host "Then:        docker compose up -d   (recreates the hub with the new env)"
  Write-Host "Check:       http://127.0.0.1:3100/compute -> Overflow ladder -> R1 should read UP"
} else {
  Write-Host "Tunnel process started but Ollama did not answer yet. Is 'ollama serve' running on the pod?"
}
