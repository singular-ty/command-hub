# OPTIONAL, needs ONE admin "Yes" (UAC). Lets phones on your home Wi-Fi reach the AURORA SSH door (port 22022) directly,
# instead of the no-admin phone-link. Scoped: TCP 22022, inbound, only from the local subnet + Tailscale (100.64.0.0/10),
# only on Private networks. Nothing else is opened. Undo: Remove-NetFirewallRule -Name AURORA-SSH-Door; Remove-NetFirewallHyperVRule -Name AURORA-SSH-Door-WSL
#   Right-click PowerShell > Run as administrator, then:  powershell -ExecutionPolicy Bypass -File allow-lan-ssh.ps1 [-MakeWifiPrivate]
param([switch]$MakeWifiPrivate, [int]$Port = 22022)
$ErrorActionPreference = 'Stop'
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole('Administrator')) { throw 'run this from an administrator PowerShell' }
if ($MakeWifiPrivate) { Get-NetConnectionProfile -InterfaceAlias 'Wi-Fi' | Set-NetConnectionProfile -NetworkCategory Private; Write-Host 'Wi-Fi set to Private (only do this on your own home Wi-Fi)' }
$net = Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias 'Wi-Fi' | Select-Object -First 1
$subnet = "{0}/{1}" -f $net.IPAddress, $net.PrefixLength
Remove-NetFirewallRule -Name AURORA-SSH-Door -ErrorAction SilentlyContinue
New-NetFirewallRule -Name AURORA-SSH-Door -DisplayName 'AURORA SSH door (LAN + Tailscale only)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -RemoteAddress LocalSubnet,'100.64.0.0/10' -Profile Private | Out-Null
Remove-NetFirewallHyperVRule -Name AURORA-SSH-Door-WSL -ErrorAction SilentlyContinue
New-NetFirewallHyperVRule -Name AURORA-SSH-Door-WSL -DisplayName 'AURORA SSH door to WSL (LAN + Tailscale only)' -Direction Inbound -VMCreatorId '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -Protocol TCP -LocalPorts $Port -RemoteAddresses $subnet,'100.64.0.0/10' -Action Allow | Out-Null
Write-Host "AURORA SSH door allowed on TCP $Port from $subnet and Tailscale only (Private profile)."