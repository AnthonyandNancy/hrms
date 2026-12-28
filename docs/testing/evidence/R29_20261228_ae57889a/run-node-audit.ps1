param(
    [Parameter(Mandatory = $true)][string]$ScriptName,
    [Parameter(Mandatory = $true)][string]$LogName
)

$ErrorActionPreference = 'Stop'

$root = 'D:\code\ai\factoryHR'
$evidence = Join-Path $root 'docs/testing/evidence/R29_20261228_ae57889a'
$script = Join-Path $evidence $ScriptName
$log = Join-Path $evidence $LogName
$result = "$log.result.txt"
$startedAt = Get-Date
$watch = [Diagnostics.Stopwatch]::StartNew()

Set-Location $root
Set-Content -LiteralPath $result -Value "RUNNING script=$ScriptName started=$($startedAt.ToString('o'))"

try {
    & node $script *>&1 | Tee-Object -FilePath $log
    $exitCode = $LASTEXITCODE
} catch {
    $_ | Out-String | Add-Content -LiteralPath $log
    $exitCode = 255
}

$watch.Stop()
$finishedAt = Get-Date
$summary = @(
    "EXIT=$exitCode"
    "SCRIPT=$ScriptName"
    "STARTED=$($startedAt.ToString('o'))"
    "FINISHED=$($finishedAt.ToString('o'))"
    "ELAPSED_SECONDS=$([Math]::Round($watch.Elapsed.TotalSeconds, 1))"
) -join "`n"

Add-Content -LiteralPath $log -Value $summary
Set-Content -LiteralPath $result -Value $summary
exit $exitCode
