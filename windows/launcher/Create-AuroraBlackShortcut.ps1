<#
  Creates "AURORA BLACK.lnk" on the Desktop NEXT TO any existing hub shortcut. It never deletes,
  renames or overwrites "Command Hub (Firefox).lnk" — swapping is a separate, operator-approved step:
     .\Create-AuroraBlackShortcut.ps1 -ReplaceExisting   (only after the operator says so)
#>
param([switch]$ReplaceExisting)
$here = $PSScriptRoot
$desktop = [Environment]::GetFolderPath("Desktop")
$lnk = Join-Path $desktop "AURORA BLACK.lnk"
$icon = Join-Path $here "aurora-black.ico"
$script = Join-Path $here "AuroraBlack-Launch.ps1"
$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut($lnk)
$s.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$s.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
$s.WorkingDirectory = $here
$s.IconLocation = "$icon,0"
$s.Description = "AURORA BLACK - start Docker, WSL, Ollama, hub, ghostlight, open-webui, searxng, Firefox"
$s.WindowStyle = 7
$s.Save()
Write-Host "created $lnk"
if ($ReplaceExisting) {
  $old = Join-Path $desktop "Command Hub (Firefox).lnk"
  if (Test-Path $old) {
    $bak = "$old.bak-" + (Get-Date -Format "yyyyMMdd-HHmmss")
    Move-Item $old $bak
    Write-Host "moved old shortcut to $bak (not deleted)"
  }
}
