@echo off
setlocal
title LevelReady
cd /d "%~dp0" || goto failed
where node.exe >nul 2>nul || goto missing
where npm.cmd >nul 2>nul || goto missing
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||(a===24&&b>=12)?0:1)" || goto missing
node scripts\start.mjs
if errorlevel 1 goto failed
exit /b 0

:missing
echo Please install Node.js 24.12 or later with npm from https://nodejs.org/
:failed
echo LevelReady could not start. Check the message above.
pause
exit /b 1
