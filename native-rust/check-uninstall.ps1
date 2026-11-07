$ErrorActionPreference='Stop'
$root=Join-Path $env:RUNNER_TEMP 'EpikBloxUninstallCheck'
$archive=[System.IO.Compression.ZipFile]::OpenRead((Resolve-Path native-rust/release/Epikblox.zip))
try{$packaged=@($archive.Entries | Where-Object { -not $_.FullName.EndsWith('/') } | ForEach-Object { $_.FullName })}finally{$archive.Dispose()}
Expand-Archive native-rust/release/Epikblox.zip $root -Force
$bundle=$root
Set-Content "$bundle/unrelated-user-file.txt" 'keep this'
New-Item -ItemType Directory "$bundle/UserData/Runtime/user-files" -Force | Out-Null
Set-Content "$bundle/UserData/Runtime/user-files/personal.txt" 'keep this too'
$data=Join-Path $bundle 'UserData/Profile'
New-Item -ItemType Directory "$data/Interface/Cache" -Force | Out-Null
Set-Content "$data/native-session.bin" 'uninstall-session-check'
Set-Content "$data/Interface/Cache/data" 'uninstall-cache-check'
$oldData=Join-Path $env:LOCALAPPDATA 'EpikBloxClient/UserData'
New-Item -ItemType Directory $oldData -Force | Out-Null
Set-Content "$oldData/native-session.bin" 'old-session-check'
New-Item 'HKCU:/Software/Classes/epikblox' -Force | Out-Null
New-Item 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/EpikBloxClient' -Force | Out-Null
$p=Start-Process "$bundle/Uninstall.exe" -ArgumentList '/S' -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "Uninstaller could not start ($($p.ExitCode))" }
for($i=0;$i -lt 200 -and (Test-Path "$bundle/Uninstall.exe");$i++){Start-Sleep -Milliseconds 100}
foreach($name in $packaged){if(Test-Path "$bundle/$name"){throw "Uninstall left packaged file $name"}}
if(Test-Path $data){throw 'Uninstall retained saved sign-in or renderer cache'}
if(Test-Path $oldData){throw 'Uninstall retained old saved sign-in data'}
if(Test-Path 'HKCU:/Software/Classes/epikblox'){throw 'Uninstall retained the app protocol'}
if(Test-Path 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/EpikBloxClient'){throw 'Uninstall retained its registration'}
if((Get-Content "$bundle/unrelated-user-file.txt").Trim() -ne 'keep this'){throw 'Uninstall removed an unrelated file'}
if((Get-Content "$bundle/UserData/Runtime/user-files/personal.txt").Trim() -ne 'keep this too'){throw 'Uninstall removed user-added files'}
Write-Output 'Uninstall removed the app, bundled runtime, pages, saved login, cache and app registry entries; unrelated files were preserved.'
