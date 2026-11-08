$ErrorActionPreference = 'Stop'
$root = Join-Path $env:RUNNER_TEMP ('capture export & test ' + [guid]::NewGuid().ToString('N'))
$diag = Join-Path $root 'UserData\Profile\Diagnostics'
$id = [guid]::NewGuid()
$run = Join-Path $diag "PairedCapture\run-1-1700000000000-$id"
New-Item -Type Directory -Path $run -Force | Out-Null
try {
    Copy-Item (Join-Path $PSScriptRoot 'Export-Frame-Capture.cmd') $diag
    Set-Content (Join-Path $run 'capture.jsonl') '{"kind":"capture_test"}'
    Set-Content (Join-Path $run 'inner-1.png') 'test image A'
    Set-Content (Join-Path $run 'desk-1.png') 'test image B'
    Set-Content (Join-Path $run 'inner-1.png.part') 'unfinished'
    Set-Content (Join-Path $run 'unrelated.txt') 'private'
    Set-Content (Join-Path $diag 'Player-01.log') 'outside'
    $env:EPIK_CAPTURE_NONINTERACTIVE = '1'
    & (Join-Path $diag 'Export-Frame-Capture.cmd')
    if ($LASTEXITCODE) { throw 'Collector exited unsuccessfully' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead((Get-ChildItem $diag -Filter 'FrameCapture-*.zip').FullName)
    try {
        $names = @($zip.Entries.FullName | Sort-Object)
        if (($names -join '|') -cne 'capture.jsonl|desk-1.png|inner-1.png') { throw "Unexpected export members: $names" }
    } finally { $zip.Dispose() }
    Write-Output 'Collected only the exact journal and the two complete, direct capture images.'
} finally {
    Remove-Item Env:EPIK_CAPTURE_NONINTERACTIVE -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $root -Recurse -Force
}
