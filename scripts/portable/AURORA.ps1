# AURORA BLACK portable launcher (PowerShell). Same as AURORA.cmd:  .\AURORA.ps1 [start|stop|status|pull|models|init|invite|token|verify|help]
# If script execution is blocked, use AURORA.cmd (no policy change needed) or: powershell -ExecutionPolicy Bypass -File .\AURORA.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Join-Path $root "runtime\node-win-x64\node.exe"
if (-not (Test-Path $node)) { Write-Host "[AURORA] portable Node runtime missing: $node"; exit 1 }
Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue
Remove-Item Env:NODE_PATH -ErrorAction SilentlyContinue
$Host.UI.RawUI.WindowTitle = "AURORA BLACK"
& $node (Join-Path $root "launcher\aurora-boot.mjs") @args
exit $LASTEXITCODE
