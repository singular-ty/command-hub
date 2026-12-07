# Encrypt an env file onto this stick as config\env.enc (Windows side). Run it yourself:
#   .\make-env.ps1 -In \\wsl.localhost\Ubuntu\home\<you>\command-hub\.env.local [-Force]
# Plaintext never lands on the stick: only the AES-256-GCM + scrypt container is written.
param([Parameter(Mandatory = $true)][string]$In, [switch]$Force)
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Join-Path $root "runtime\node-win-x64\node.exe"
$a = @((Join-Path $root "launcher\aurora-boot.mjs"), "encrypt-env", "--in", $In, "--out", (Join-Path $root "config\env.enc"))
if ($Force) { $a += "--force" }
& $node @a
exit $LASTEXITCODE
