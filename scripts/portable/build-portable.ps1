# Windows wrapper for scripts/portable/build-portable.sh (runs the real build inside WSL).
#   .\scripts\portable\build-portable.ps1 -Out C:\Users\<you>\AURORA-portable-staging [-Repo ~/aurora-portable] [-Extra "--no-zip"]
param([Parameter(Mandatory = $true)][string]$Out, [string]$Repo = "~/aurora-portable", [string]$Extra = "")
$wslOut = (wsl wslpath -a ($Out -replace '\\', '/')).Trim()
wsl -e bash -lc "cd $Repo && bash scripts/portable/build-portable.sh --out '$wslOut' $Extra"
exit $LASTEXITCODE
