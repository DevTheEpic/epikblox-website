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
    $stdout = & (Join-Path $diag 'Export-Frame-Capture.cmd')
    if ($LASTEXITCODE) { throw 'Collector exited unsuccessfully' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead((Get-ChildItem $diag -Filter 'FrameCapture-*.zip').FullName)
    try {
        $names = @($zip.Entries.FullName | Sort-Object)
        if (($names -join '|') -cne 'capture.jsonl|desk-1.png|inner-1.png') { throw "Unexpected export members: $names" }
    } finally { $zip.Dispose() }

    function Assert-Summary($records, $expected) {
        $records | ForEach-Object { ConvertTo-Json -Compress -Depth 5 -InputObject $_ } | Set-Content -LiteralPath (Join-Path $run 'capture.jsonl')
        # Create a fresh export, separate from testing atomic replacement.
        Remove-Item -LiteralPath (Get-ChildItem -LiteralPath $diag -Filter 'FrameCapture-*.zip').FullName
        $outLines = & (Join-Path $diag 'Export-Frame-Capture.cmd')
        if ($LASTEXITCODE) { throw 'Evidence must remain exportable even for rejected captures' }
        foreach ($message in $expected) {
            if ($message -notin $outLines) { throw "Missing summary [$message] in [$outLines]" }
        }
    }
    if ('Validated internal frames: 0 / 0' -notin $stdout) { throw "Missing empty summary: $stdout" }
    $bad = @{kind='internal'; expected_token=1; image='inner-1.png'; metadata=@{read_status=2; native_marker_matches=$false}}
    $hidden = @{kind='desktop'; expected_token=1; metadata=@{result='occluded'; visibility_gate='higher_window_overlaps_capture'}}
    Assert-Summary @($bad,$hidden,@{kind='end'}) @('Validated internal frames: 0 / 1','Matched desktop frames: 0; matched pairs: 0','Desktop capture checks: higher_window_overlaps_capture')
    $good = @{kind='internal';expected_token=1;observed_token=1;token_match=$true;image='inner-1.png';metadata=@{read_status=3;native_marker_matches=$true}}
    $desk = @{kind='desktop';expected_token=1;observed_token=1;token_match=$true;image='desk-1.png';metadata=@{result='matched'}}
    Assert-Summary @($good,$desk,@{kind='window_ended';control_samples=4},@{kind='end'}) @('Validated internal frames: 1 / 1','Matched desktop frames: 1; matched pairs: 1','Image samples during gameplay input: 4')
    $desk.expected_token=2; $desk.observed_token=2; $desk.image='desk-2.png'
    Assert-Summary @($good,$desk,@{kind='end'}) @('Matched desktop frames: 0; matched pairs: 0')
    Set-Content -LiteralPath (Join-Path $run 'desk-2.png') 'test image C'
    Assert-Summary @($good,$desk,@{kind='end'}) @('Matched desktop frames: 1; matched pairs: 0')

    Write-Output 'Collected only the exact journal and the two complete, direct capture images.'
} finally {
    Remove-Item Env:EPIK_CAPTURE_NONINTERACTIVE -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $root -Recurse -Force
}
