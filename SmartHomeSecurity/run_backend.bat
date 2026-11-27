@echo off
title Smart Home Security - Backend API
echo ========================================================
echo   Starting Smart Home Security Backend (FastAPI)...
echo ========================================================
cd /d "%~dp0"
call "venv\Scripts\activate.bat"
python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
pause

