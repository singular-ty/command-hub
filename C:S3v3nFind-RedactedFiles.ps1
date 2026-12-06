#requires -Version 5.1
[CmdletBinding()]
param(
    [string[]]$Roots = @(
        "$env:USERPROFILE\Documents",
        "$env:USERPROFILE\Desktop",
        "$env:USERPROFILE\OneDrive"
    ),
    [string]$OutputRoot = "C:\S3v3n\RedactionAudit",
    [int]$MaxFileMB = 25
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Continue'

$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$outDir = Join-Path $OutputRoot $stamp
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$extensions = @(
    '.txt','.md','.json','.jsonl','.xml','.yaml','.yml',
    '.ini','.conf','.config','.env','.properties',
    '.ps1','.psm1','.psd1','.bat','.cmd',
    '.py','.js','.ts','.jsx','.tsx',
    '.java','.kt','.kts','.cs','.cpp','.c','.h',
    '.sql','.csv','.log'
)

$redactionPatterns = @(
    '\bREDACTED\b',
    '\[REDACTED\]',
    '<REDACTED>',
    '\*{4,}',
    'x{6,}'
)

$secretLabels = @(
    'password','passwd','pwd','secret','token',
    'api[_-]?key','private[_-]?key','client[_-]?secret',
    'connection[_-]?string','authorization','bearer'
)

$backupExtensions = @(
    '.bak','.backup','.old','.orig','.save','.saved',
    '.tmp','.copy','.previous'
)

$findings = [System.Collections.Generic.List[object]]::new()
$errors = [System.Collections.Generic.List[object]]::new()

foreach ($root in $Roots | Where-Object { Test-Path -LiteralPath $_ }) {
    Get-ChildItem -LiteralPath $root -File -Recurse -Force -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Extension.ToLowerInvariant() -in $extensions -and
            $_.Length -le ($MaxFileMB * 1MB)
        } |
        ForEach-Object {
            $file = $_

            try {
                $content = Get-Content -LiteralPath $file.FullName -Raw -ErrorAction Stop

                $redactionHits = foreach ($pattern in $redactionPatterns) {
                    [regex]::Matches(
                        $content,
                        $pattern,
                        [Text.RegularExpressions.RegexOptions]::IgnoreCase
                    ).Count
                }

                $redactionCount = ($redactionHits | Measure-Object -Sum).Sum
                if ($redactionCount -lt 1) {
                    return
                }

                $secretContext = $false
                foreach ($label in $secretLabels) {
                    if ($content -match "(?im)$label.{0,80}(REDACTED|\*{4,}|x{6,})") {
                        $secretContext = $true
                        break
                    }
                }

                $directory = $file.DirectoryName
                $baseName = [IO.Path]::GetFileNameWithoutExtension($file.Name)

                $candidateBackups = @(
                    Get-ChildItem -LiteralPath $directory -File -Force -ErrorAction SilentlyContinue |
                        Where-Object {
                            $_.FullName -ne $file.FullName -and
                            (
                                $_.BaseName -like "$baseName*" -or
                                $_.Name -like "$($file.Name).*" -or
                                $_.Extension.ToLowerInvariant() -in $backupExtensions
                            )
                        } |
                        Select-Object -ExpandProperty FullName
                )

                $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash

                $findings.Add([pscustomobject]@{
                    File             = $file.FullName
                    SizeBytes        = $file.Length
                    LastWriteTimeUtc = $file.LastWriteTimeUtc
                    SHA256           = $hash
                    RedactionHits    = $redactionCount
                    SecretContext    = $secretContext
                    BackupCandidates = ($candidateBackups -join '; ')
                })
            }
            catch {
                $errors.Add([pscustomobject]@{
                    File  = $file.FullName
                    Error = $_.Exception.Message
                })
            }
        }
}

$csvPath = Join-Path $outDir 'RedactedFiles.csv'
$jsonPath = Join-Path $outDir 'RedactedFiles.json'
$errorPath = Join-Path $outDir 'Errors.csv'

$findings |
    Sort-Object SecretContext -Descending, File |
    Export-Csv -NoTypeInformation -Encoding UTF8 -Path $csvPath

$findings |
    ConvertTo-Json -Depth 5 |
    Set-Content -Encoding UTF8 -Path $jsonPath

$errors |
    Export-Csv -NoTypeInformation -Encoding UTF8 -Path $errorPath

@"
Redaction audit completed: $(Get-Date -Format o)
Files containing redaction markers: $($findings.Count)
Possible secret-bearing files: $(($findings | Where-Object SecretContext).Count)

Results:
$csvPath
$jsonPath
$errorPath

No files were changed.
No secret values were printed.
"@ | Set-Content -Encoding UTF8 -Path (Join-Path $outDir 'Summary.txt')

Write-Host "Audit complete: $outDir" -ForegroundColor Green
Write-Host "No files were modified." -ForegroundColor Cyan

