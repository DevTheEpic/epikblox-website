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
  "Write-Output ('Created ' + $out)"
set "EPIK_CAPTURE_EXIT=%ERRORLEVEL%"
if not defined EPIK_CAPTURE_NONINTERACTIVE pause
exit /b %EPIK_CAPTURE_EXIT%
