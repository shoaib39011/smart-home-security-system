@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0manage_services.ps1" -Action Stop
exit /b %ERRORLEVEL%
