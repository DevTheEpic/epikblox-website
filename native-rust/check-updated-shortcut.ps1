param([Parameter(Mandatory=$true)][string]$Bundle)
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true'){throw 'Run this registration test in a disposable Windows CI account.'}
$bundle=(Resolve-Path $Bundle).Path
$root=New-Item -ItemType Directory (Join-Path $env:RUNNER_TEMP ([Guid]::NewGuid().ToString()))
$key='HKCU:\Software\EpikBlox'
if(Test-Path $key){throw 'Test requires an unused registration.'}
$stable=Join-Path $root 'EpikBloxClient.exe'
Copy-Item "$bundle/UserData/Runtime/assets/launcher/EpikBloxClient.exe" $stable
$shell=New-Object -ComObject WScript.Shell
$link=$shell.CreateShortcut("$root/Player.lnk")
$link.TargetPath=$stable
$link.Arguments='--offline=crossroads --frames=12'
$link.Save()
try {
    New-Item $key | Out-Null
    foreach($generation in 'first','updated'){
        $dir=Join-Path $root $generation
        New-Item -ItemType Directory "$dir/UserData" | Out-Null
        New-Item -ItemType Junction -Path "$dir/UserData/Runtime" -Target "$bundle/UserData/Runtime" | Out-Null
        Copy-Item "$bundle/EpikBlox.exe" "$dir/EpikBlox.exe"
        Set-ItemProperty $key -Name ClientPath -Value "$dir/EpikBlox.exe"
        if($generation -eq 'updated'){Rename-Item "$root/first/EpikBlox.exe" -NewName 'retired.exe'}
        Start-Process "$root/Player.lnk"
        $end=(Get-Date).AddSeconds(65)
        do {
            Start-Sleep -Milliseconds 200
            $logs=@(Get-ChildItem "$dir/UserData/Profile/Diagnostics" -Filter 'Player-*.log' -ErrorAction SilentlyContinue)
            $shown=$logs -and (Select-String -LiteralPath $logs.FullName -Pattern '"renderer":"D3D12' -Quiet)
        } while(!$shown -and (Get-Date) -lt $end)
        if(!$shown){throw "The original shortcut failed to launch the $generation Direct3D bundle"}
        Write-Host "Original shortcut opened $generation runtime with Direct3D 12."
    }
} finally {Remove-ItemProperty $key -Name ClientPath -ErrorAction SilentlyContinue;Remove-Item $key -ErrorAction SilentlyContinue}
