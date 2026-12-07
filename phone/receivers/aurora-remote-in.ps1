# AURORA "Remote in" from any trusted Windows PC, over Tailscale only.
#   powershell -ExecutionPolicy Bypass -File .\aurora-remote-in.ps1 -TsHost fortune [-Kind laptop|phone] [-Key $HOME\.ssh\aurora_ed25519_sk]
param([Parameter(Mandatory)][string]$TsHost, [ValidateSet('laptop','phone')][string]$Kind = 'laptop', [string]$Key = '', [int]$Port = 3300,
      [string]$AuroraDir = '/mnt/c/Users/FAVIENTES_5b2iczz/AURORA-portable-staging/AURORA', [string]$User = '')
$ErrorActionPreference = 'Stop'
if (-not $Key) { $Key = @("$HOME\.ssh\aurora_ed25519", "$HOME\.ssh\aurora_ed25519_sk") | Where-Object { Test-Path $_ } | Select-Object -First 1 }
if (-not $Key) { throw "no AURORA key in $HOME\.ssh (see README step R)" }
if ($TsHost -notmatch '^(100\.|[A-Za-z0-9-]+$|.+\.ts\.net$)') { throw "use the Tailscale name or its 100.x address" }
if ($Kind -eq 'phone') { $sp = 8022; if (-not $User) { $User = 'u0_a478' }; $run = 'bash ~/.aurora-phone/bin/aurora-run-here.sh start' }
else { $sp = 22022; if (-not $User) { $User = 's3v3n' }; $run = "bash ~/.aurora-phone-target/aurora-target.sh start '$AuroraDir' $Port" }
Start-Job -ScriptBlock { param($p) for ($i=0; $i -lt 150; $i++) { try { Invoke-WebRequest "http://127.0.0.1:$p/boot" -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0 -ErrorAction Stop | Out-Null; Start-Process "http://localhost:$p"; break } catch { if ($_.Exception.Response) { Start-Process "http://localhost:$p"; break }; Start-Sleep 2 } } } -ArgumentList $Port | Out-Null
Write-Host "[AURORA] connecting to $TsHost over Tailscale. Type your AURORA passphrase when asked; then log in with password + TOTP." -ForegroundColor Cyan
ssh -t -i $Key -o IdentitiesOnly=yes -o ExitOnForwardFailure=yes -p $sp -L "127.0.0.1:${Port}:127.0.0.1:${Port}" "$User@$TsHost" $run