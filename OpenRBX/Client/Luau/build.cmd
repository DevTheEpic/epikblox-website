@echo off
setlocal
set "luauVS="
set "luauVSWhere=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if exist "%luauVSWhere%" for /f "delims=" %%v in ('call "%luauVSWhere%" -latest -products * -version "[17.0,18.0)" -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath') do set "luauVS=%%v"
if not defined luauVS if exist "%ProgramW6432%\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars32.bat" set "luauVS=%ProgramW6432%\Microsoft Visual Studio\2022\Community"
if not defined luauVS if exist "%ProgramFiles%\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars32.bat" set "luauVS=%ProgramFiles%\Microsoft Visual Studio\2022\Community"
if not defined luauVS (
  echo Install the Visual Studio 2022 x86 C++ tools to compile the pinned Luau VM.
  exit /b 1
)
set "VSINSTALLDIR="
set "VCINSTALLDIR="
set "VSCMD_VER="
set "CC="
set "CXX="
call "%luauVS%\VC\Auxiliary\Build\vcvars32.bat"
if errorlevel 1 exit /b 1
set "PATH=%luauVS%\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"
"%~2" -S "%~dp0." -B "%~1" -G Ninja -DCMAKE_BUILD_TYPE=Release
if errorlevel 1 exit /b 1
"%~2" --build "%~1" --target EpikbloxLuau --parallel 6
exit /b %errorlevel%
