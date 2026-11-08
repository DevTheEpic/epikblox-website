@echo off
setlocal DisableDelayedExpansion
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.13 or later with npm, then open this launcher again.
  pause
  exit /b 1
)
node.exe "%~dp0Setup-Local-Studio.mjs" --diagnose-avatar %*
if errorlevel 1 (
  pause
  exit /b 1
)
exit /b 0
