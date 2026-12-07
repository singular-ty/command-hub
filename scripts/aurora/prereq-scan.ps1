# AURORA BLACK prerequisite scan (Windows). Read-only. Writes setup-prompt.txt for your own AI assistant.
param([string]$Out = "setup-prompt.txt")
function V($c, $a) { $x = Get-Command $c -ErrorAction SilentlyContinue; if ($x) { (& $c $a 2>&1 | Select-Object -First 1) } else { "MISSING" } }
$os = (Get-CimInstance Win32_OperatingSystem).Caption
$ram = "{0:N1} GiB" -f ((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
$lines = @(
  "I am setting up the AURORA BLACK command hub from a git bundle on Windows. Help me step by step.",
  "Do not ask me for secrets in chat; tell me which .env.local keys to fill in myself.",
  "",
  "Machine: $os, RAM $ram",
  ("node {0} | npm {1} | {2} | {3} | wsl: {4} | tailscale: {5} | ollama: {6}" -f (V node --version), (V npm --version), (V git --version), (V docker --version), ((wsl.exe -l -q 2>$null) -join ","), (V tailscale version), (V ollama --version)),
  "",
  "Note: do not enable Hyper-V/WHPX or Android emulators on machines where virtualization is unstable.",
  "Steps: npm install; copy .env.example to .env.local (SECURE_MODE=1, HUB_OPEN_LAB=0); npm run build; npm start;",
  "node scripts/aurora/invite.mjs create --purpose operator --role owner --label me; open the link; enroll password + TOTP."
)
$lines | Set-Content -Encoding UTF8 $Out
Write-Host "wrote $Out"
