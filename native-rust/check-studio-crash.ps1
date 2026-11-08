param([Parameter(Mandatory)][string]$DumpDirectory, [Parameter(Mandatory)][string]$OutputDirectory)
$ErrorActionPreference='Continue'
New-Item -ItemType Directory -Force $OutputDirectory | Out-Null
$report = Join-Path $OutputDirectory 'windows-crash-analysis.txt'
'Windows crash events and exception stacks' | Set-Content $report
# Windows may finish writing an event/dump shortly after the process terminates.
$cutoff=(Get-Date).AddMinutes(-30)
$events=Get-WinEvent -FilterHashtable @{LogName='Application';Id=1000,1001;StartTime=$cutoff} -ErrorAction SilentlyContinue |
    Where-Object { $_.Message -like '*EpikBlox.exe*' -or $_.Message -like '*EpikBloxStudio.exe*' }
$events | ForEach-Object { "Event $($_.Id) at $($_.TimeCreated): $($_.Message)" } | Out-File $report -Append
$cdb=Get-Command cdb.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Path
if (!$cdb) {
    $sdk=Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\Debuggers\x64\cdb.exe'
    if (Test-Path $sdk) { $cdb=$sdk }
}
$dumps=@(Get-ChildItem -Path $DumpDirectory -Filter '*.dmp' -ErrorAction SilentlyContinue)
if (!$dumps.Count) { 'No WER minidump was recorded.' | Out-File $report -Append }
foreach ($dump in $dumps) {
    "Dump $($dump.Name) ($($dump.Length) bytes)" | Out-File $report -Append
    if ($cdb) {
        & $cdb -z $dump.FullName -c '.exr -1;.ecxr;kv 24;lmv a @rip;q' 2>&1 | Out-File $report -Append
    } else {
        & python (Join-Path $PSScriptRoot 'check-studio-dump.py') $dump.FullName 2>&1 | Out-File $report -Append
    }
}
Get-Content $report
exit 0
