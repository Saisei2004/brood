@echo off
rem dodai-pc receiver. Double-click to start. Logs: logs\server-YYYY-MM-DD.log
cd /d "%~dp0"
title dodai-pc
if not exist node_modules (
  echo [dodai-pc] npm install ...
  call npm install --omit=dev || goto :fail
)
node src\server.mjs
if errorlevel 1 goto :fail
exit /b 0
:fail
echo.
echo [dodai-pc] failed to start. See logs\ for details.
pause
exit /b 1
