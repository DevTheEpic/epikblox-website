@echo off
setlocal
pushd "%~dp0.." || exit /b 1
if not exist "EpikBlox.exe" goto failed
if not exist "UserData\EpikBloxStudio.exe" goto failed
set "EPIK_LIGHTING_RUN="
for /f %%G in ('powershell.exe -NoProfile -Command "[Guid]::NewGuid().ToString()"') do set "EPIK_LIGHTING_RUN=%%G"
if not defined EPIK_LIGHTING_RUN goto failed
if not exist "UserData\Profile\Diagnostics" mkdir "UserData\Profile\Diagnostics"
if not defined EPIK_DIAGNOSTIC set "EPIK_DIAGNOSTIC=%CD%\UserData\Profile\Diagnostics\Lighting-Error-%EPIK_LIGHTING_RUN%.txt"
echo Checking Player. The test window closes when its measurements are complete.
start "" /wait ".\EpikBlox.exe" --lighting-test --lighting-run=%EPIK_LIGHTING_RUN%
if errorlevel 1 goto failed
echo Checking Studio.
start "" /wait ".\UserData\EpikBloxStudio.exe" --lighting-test --lighting-run=%EPIK_LIGHTING_RUN%
if errorlevel 1 goto failed
set "EPIK_LIGHTING_RESULT=UserData\Profile\Diagnostics\Lighting-Results-%EPIK_LIGHTING_RUN%.json"
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop';$d='UserData\Profile\Diagnostics';$r=@{};foreach($name in 'Player','Studio'){$f=Join-Path $d ('Lighting-'+$name+'-'+$env:EPIK_LIGHTING_RUN+'\lighting.json');$v=Get-Content -LiteralPath $f -Raw | ConvertFrom-Json;if($v.role -ne $name -or $v.run -ne $env:EPIK_LIGHTING_RUN){throw 'Unexpected report identity'};$r[$name]=$v};$json=ConvertTo-Json -InputObject $r -Depth 8;[IO.File]::WriteAllText((Join-Path (Get-Location) $env:EPIK_LIGHTING_RESULT),$json)"
if errorlevel 1 goto failed
echo Results saved in "%EPIK_LIGHTING_RESULT%"
if /i not "%~1"=="--quiet" start "" explorer.exe /select,"%CD%\%EPIK_LIGHTING_RESULT%"
popd
exit /b 0
:failed
if defined EPIK_DIAGNOSTIC if exist "%EPIK_DIAGNOSTIC%" type "%EPIK_DIAGNOSTIC%"
echo The lighting check did not finish. Extract the full ZIP and open CheckLighting.cmd from UserData.
if /i not "%~1"=="--quiet" pause
popd
exit /b 1
