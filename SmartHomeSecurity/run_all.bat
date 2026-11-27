@echo off
title Smart Home Security - System Launcher
color 0A
echo ========================================================
echo   Smart Home Security - Full System Launcher
echo ========================================================
echo.

REM ── Step 0: Kill any existing processes on ports 8000 and 5173 ──
echo [0/4] Cleaning up existing processes...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8000.*LISTENING" 2^>nul') do (
    echo       Killing existing backend on PID %%a
    taskkill /F /PID %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":5173.*LISTENING" 2^>nul') do (
    echo       Killing existing frontend on PID %%a
    taskkill /F /PID %%a >nul 2>&1
)
timeout /t 2 /nobreak >nul

REM ── Step 1: Verify environment ──
echo [1/4] Verifying Python & Node environments...
if not exist "%~dp0venv\Scripts\python.exe" (
    echo       [ERROR] Python venv not found at %~dp0venv
    pause
    exit /b 1
)
if not exist "%~dp0frontend\node_modules" (
    echo       [INFO] Installing frontend dependencies...
    pushd "%~dp0frontend"
    call npm install
    popd
)

REM ── Step 2: Check Arduino hardware ──
echo [2/4] Checking Arduino hardware connection...
set ARDUINO_CLI="%LOCALAPPDATA%\Programs\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe"
if exist %ARDUINO_CLI% (
    %ARDUINO_CLI% board list 2>nul | findstr /i "arduino serial usb" >nul 2>&1
    if %ERRORLEVEL%==0 (
        echo       [OK] Arduino board detected!
    ) else (
        echo       [WARN] No Arduino board detected right now. Backend will keep scanning USB serial.
    )
) else (
    echo       [INFO] Backend will auto-detect Arduino via USB serial.
)
echo.

REM ── Step 3: Launch Backend (single worker so COM port is never double-locked) ──
echo [3/4] Launching Backend Server on port 8000...
start "Smart Home Security - Backend" cmd /k "cd /d %~dp0 && call venv\Scripts\activate.bat && python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000"

echo       Waiting for backend & Arduino serial initialization...
set RETRIES=0
:WAIT_BACKEND
timeout /t 2 /nobreak >nul
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:8000/api/arduino/status' -TimeoutSec 2 -UseBasicParsing; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %ERRORLEVEL%==0 goto BACKEND_READY
set /a RETRIES+=1
if %RETRIES% GEQ 12 goto BACKEND_READY
goto WAIT_BACKEND
:BACKEND_READY

REM ── Step 4: Launch Frontend ──
echo [4/4] Launching Frontend Server on port 5173...
start "Smart Home Security - Frontend" cmd /k "cd /d %~dp0frontend && npm run dev"
timeout /t 3 /nobreak >nul

echo.
echo ========================================================
echo   ALL SYSTEMS LAUNCHED!
echo ========================================================
echo.
echo   Frontend UI:          http://localhost:5173
echo   Backend API Docs:     http://localhost:8000/docs
echo   Arduino Status:       http://localhost:8000/api/arduino/status
echo.
echo   HARDWARE NOTES:
echo   - Arduino auto-connects via backend serial service
echo   - LCD displays "STATUS: LOCKED" when ready
echo   - Face unlock activates when System is ON
echo   - Keypad PIN: enter Master or Temp PIN, press #
echo ========================================================
start http://localhost:5173
exit
