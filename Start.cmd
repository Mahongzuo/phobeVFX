@echo off
cd /d "%~dp0"
if not exist node_modules\three\build\three.webgpu.js (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
python tools\serve.py
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
