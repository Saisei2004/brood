@echo off
rem brood-pc receiver. Double-click to start. Logs: logs\server-YYYY-MM-DD.log
cd /d "%~dp0"
title brood-pc
if not exist node_modules (
  echo [brood-pc] npm install ...
  call npm install --omit=dev || goto :fail
)
node src\server.mjs
if errorlevel 1 goto :fail
exit /b 0
:fail
echo.
echo [brood-pc] failed to start. See logs\ for details.
pause
exit /b 1
