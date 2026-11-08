@echo off
setlocal DisableDelayedExpansion
set "EPIK_CAPTURE_DATA=%~dp0"
powershell.exe -NoLogo -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$base = Join-Path $env:EPIK_CAPTURE_DATA 'PairedCapture';" ^
  "if (!(Test-Path -LiteralPath $base -PathType Container)) { throw 'No capture yet. In gameplay, press F8 and wait for the capture to end.' };" ^
  "$reparse = [IO.FileAttributes]::ReparsePoint;" ^
  "$run = Get-ChildItem -LiteralPath $base -Directory | Where-Object { !($_.Attributes -band $reparse) -and $_.Name -match '^run-[0-9]+-[0-9]+-[0-9a-fA-F-]{36}$' } | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1;" ^
  "if (!$run) { throw 'No frame capture was found in this copy of EpikBlox.' };" ^
  "$files = @(Get-ChildItem -LiteralPath $run.FullName -File | Where-Object { !($_.Attributes -band $reparse) -and ($_.Name -ceq 'capture.jsonl' -or $_.Name -cmatch '^(inner|desk)-[1-9][0-9]{0,9}\.png$') });" ^
  "if ('capture.jsonl' -notin $files.Name) { throw 'The capture metadata is missing. Check that this is the copy of EpikBlox you just ran.' };" ^
  "$out = Join-Path $env:EPIK_CAPTURE_DATA ('FrameCapture-' + $run.Name + '.zip');" ^
  "$temp = Join-Path $env:EPIK_CAPTURE_DATA ('FrameCapture-' + [Guid]::NewGuid().ToString('N') + '.zip');" ^
  "try { Compress-Archive -LiteralPath $files.FullName -DestinationPath $temp -ErrorAction Stop; if (Test-Path -LiteralPath $out) { [IO.File]::Replace($temp,$out,$null) } else { [IO.File]::Move($temp,$out) } } finally { if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp } };" ^
  "Write-Output ('Created ' + $out);" ^
  "$inside = @{}; $outside = @{}; $gates = @{}; $controls = $null; $samples = 0; $done = $false;" ^
  "try { foreach ($line in [IO.File]::ReadLines((Join-Path $run.FullName 'capture.jsonl'))) {" ^
  "if ($line -notmatch '\x22kind\x22\s*:\s*\x22(internal|desktop|window_ended|end)\x22') { continue }; $r = ConvertFrom-Json -InputObject $line; $m = $r.metadata;" ^
  "if ($r.kind -eq 'end') { $done = $true; continue }; if ($r.kind -eq 'window_ended') { $controls = $r.control_samples; continue };" ^
  "if ($r.kind -eq 'internal') { $samples++ }; if ($m.visibility_gate) { $gates[[string]$m.visibility_gate] = 1 };" ^
  "$id = [string]$r.expected_token; if ($id -notmatch '^[1-9][0-9]{0,9}$' -or $r.token_match -ne $true -or [string]$r.observed_token -ne $id -or $r.image -cnotin $files.Name) { continue };" ^
  "if ($r.kind -eq 'internal' -and $m.native_marker_matches -eq $true -and $m.read_status -in 2,3 -and $r.image -ceq ('inner-' + $id + '.png')) { $inside[$id] = 1 };" ^
  "if ($r.kind -eq 'desktop' -and $m.result -eq 'matched' -and $r.image -ceq ('desk-' + $id + '.png')) { $outside[$id] = 1 }" ^
  "}; $paired = @($inside.Keys | Where-Object { $outside.ContainsKey($_) }).Count;" ^
  "Write-Output ('Validated internal frames: ' + $inside.Count + ' / ' + $samples); Write-Output ('Matched desktop frames: ' + $outside.Count + '; matched pairs: ' + $paired);" ^
  "if ($null -ne $controls) { Write-Output ('Image samples during gameplay input: ' + $controls) }; if ($gates.Count) { Write-Output ('Desktop capture checks: ' + ($gates.Keys -join ', ')) };" ^
  "if (!$done) { Write-Output 'Capture completion was not recorded.' }; if (!$paired) { Write-Output 'No verified frame pairs. Send the ZIP as it is; another immediate capture is unnecessary.' }" ^
  "} catch { Write-Output 'Could not summarize the journal. The ZIP is available for diagnosis.' }"
set "EPIK_CAPTURE_EXIT=%ERRORLEVEL%"
if not defined EPIK_CAPTURE_NONINTERACTIVE pause
exit /b %EPIK_CAPTURE_EXIT%
