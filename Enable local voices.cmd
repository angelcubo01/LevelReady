@echo off
setlocal
title LevelReady - Local voices
cd /d "%~dp0" || exit /b 1
echo Installing optional neural voices for LevelReady. Internet access is needed for setup.
call npm.cmd --prefix tools/voices ci || goto failed
node tools/voices/worker.mjs || goto failed
pause
exit /b 0

:failed
echo Could not install local voices. Check Node.js, npm and your Internet connection.
pause
exit /b 1
