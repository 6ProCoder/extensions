@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul

title Break Timer Setup
echo ============================================================
echo   BREAK TIMER - SETUP
echo ============================================================
echo.

if not exist "%~dp0popup.js" (
    echo [ERROR] popup.js not found.
    pause
    exit /b 1
)

:ask_password
set "PASSWORD1="
set /p "PASSWORD1=New password: "
if "!PASSWORD1!"=="" (
    echo Password cannot be empty.
    goto ask_password
)

set "PASSWORD2="
set /p "PASSWORD2=Confirm password: "
if not "!PASSWORD1!"=="!PASSWORD2!" (
    echo Passwords do not match.
    goto ask_password
)

echo.
echo Computing SHA-256...

for /f "usebackq delims=" %%H in (`powershell -NoProfile -Command "$p='!PASSWORD1!'; $b=[Text.Encoding]::UTF8.GetBytes($p); $h=[Security.Cryptography.SHA256]::Create().ComputeHash($b); ($h | ForEach-Object { $_.ToString('x2') }) -join ''"`) do set "HASH=%%H"

if "!HASH!"=="" (
    echo Failed to compute hash.
    pause
    exit /b 1
)

echo Hash: !HASH!
echo.

REM ─── 1. Update popup.js ───
echo Updating popup.js...

powershell -NoProfile -Command ^
  "$c = [IO.File]::ReadAllText('%~dp0popup.js', [Text.UTF8Encoding]::new($false));" ^
  "$n = $c -replace 'const SECRET_PASSWORD_HASH = \"[a-f0-9]{64}\"', 'const SECRET_PASSWORD_HASH = \"!HASH!\"';" ^
  "[IO.File]::WriteAllText('%~dp0popup.js', $n, [Text.UTF8Encoding]::new($false))"

if errorlevel 1 (
    echo Failed to update popup.js.
    pause
    exit /b 1
)
echo [OK] popup.js updated.

REM ─── 2. Write password.hash inside watchdog_exe ───
if not exist "%~dp0watchdog_exe" (
    echo [ERROR] watchdog_exe folder not found!
    pause
    exit /b 1
)

echo Updating watchdog_exe\password.hash...

powershell -NoProfile -Command "[IO.File]::WriteAllText('%~dp0watchdog_exe\password.hash', '!HASH!', [Text.UTF8Encoding]::new($false))"

if errorlevel 1 (
    echo Failed to update password.hash.
    pause
    exit /b 1
)
echo [OK] watchdog_exe\password.hash updated.

echo.
echo ============================================================
echo   DONE
echo ============================================================
echo.
echo Reload extension at opera://extensions
echo Restart watchdog if running.
echo.

pause