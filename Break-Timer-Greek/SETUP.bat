@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul

title Break Timer Setup
echo ============================================================
echo   BREAK TIMER - ΡΥΘΜΙΣΗ
echo ============================================================
echo.

if not exist "%~dp0popup.js" (
    echo [ΣΦΑΛΜΑ] Δεν βρέθηκε το αρχείο popup.js.
    pause
    exit /b 1
)

:ask_password
set "PASSWORD1="
set /p "PASSWORD1=Νέος κωδικός πρόσβασης: "
if "!PASSWORD1!"=="" (
    echo Ο κωδικός πρόσβασης δεν μπορεί να είναι κενός.
    goto ask_password
)

set "PASSWORD2="
set /p "PASSWORD2=Επιβεβαίωση κωδικού πρόσβασης: "
if not "!PASSWORD1!"=="!PASSWORD2!" (
    echo Οι κωδικοί πρόσβασης δεν ταιριάζουν.
    goto ask_password
)

echo.
echo Υπολογισμός SHA-256...

for /f "usebackq delims=" %%H in (`powershell -NoProfile -Command "$p='!PASSWORD1!'; $b=[Text.Encoding]::UTF8.GetBytes($p); $h=[Security.Cryptography.SHA256]::Create().ComputeHash($b); ($h | ForEach-Object { $_.ToString('x2') }) -join ''"`) do set "HASH=%%H"

if "!HASH!"=="" (
    echo Αποτυχία υπολογισμού hash.
    pause
    exit /b 1
)

echo Hash: !HASH!
echo.

REM ─── 1. Update popup.js ───
echo Ενημέρωση του popup.js...

powershell -NoProfile -Command ^
  "$c = [IO.File]::ReadAllText('%~dp0popup.js', [Text.UTF8Encoding]::new($false));" ^
  "$n = $c -replace 'const SECRET_PASSWORD_HASH = \"[a-f0-9]{64}\"', 'const SECRET_PASSWORD_HASH = \"!HASH!\"';" ^
  "[IO.File]::WriteAllText('%~dp0popup.js', $n, [Text.UTF8Encoding]::new($false))"

if errorlevel 1 (
    echo Αποτυχία ενημέρωσης του popup.js.
    pause
    exit /b 1
)
echo [OK] Το popup.js ενημερώθηκε.

REM ─── 2. Write password.hash inside watchdog_exe ───
if not exist "%~dp0watchdog_exe" (
    echo [ΣΦΑΛΜΑ] Δεν βρέθηκε ο φάκελος watchdog_exe!
    pause
    exit /b 1
)

echo Ενημέρωση του watchdog_exe\password.hash...

powershell -NoProfile -Command "[IO.File]::WriteAllText('%~dp0watchdog_exe\password.hash', '!HASH!', [Text.UTF8Encoding]::new($false))"

if errorlevel 1 (
    echo Αποτυχία ενημέρωσης του watchdog_exe\password.hash.
    pause
    exit /b 1
)
echo [OK] Το watchdog_exe\password.hash ενημερώθηκε.

echo.
echo ============================================================
echo   ΟΛΟΚΛΗΡΩΘΗΚΕ
echo ============================================================
echo.
echo Φόρτωσε ξανά την επέκταση στο opera://extensions
echo Επανεκκίνησε το watchdog αν τρέχει.
echo.

pause