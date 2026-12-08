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

REM ════════════════════════════════════════════════════════════
REM   ΒΗΜΑ 1: Επιλογή Browsers → settings.json
REM ════════════════════════════════════════════════════════════
call :configure_browsers
if errorlevel 1 (
    echo [ΣΦΑΛΜΑ] Αποτυχία ρύθμισης browsers.
    pause
    exit /b 1
)

REM ════════════════════════════════════════════════════════════
REM   ΒΗΜΑ 2: Κωδικός πρόσβασης
REM ════════════════════════════════════════════════════════════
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

REM ─── 2a. Update popup.js ───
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

REM ─── 2b. Write password.hash inside watchdog_exe ───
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
exit /b 0

REM ════════════════════════════════════════════════════════════
REM   ΣΥΝΑΡΤΗΣΗ: configure_browsers
REM   - Ανιχνεύει εγκατεστημένους browsers
REM   - Διαβάζει υπάρχον settings.json (αν υπάρχει) ως προεπιλογή
REM   - Ρωτάει Y/n για κάθε έναν
REM   - Γράφει έγκυρο JSON μέσω PowerShell
REM ════════════════════════════════════════════════════════════
:configure_browsers
echo.
echo ============================================================
echo   ΕΠΙΛΟΓΗ BROWSERS ΠΡΟΣ ΠΑΡΑΚΟΛΟΥΘΗΣΗ
echo ============================================================
echo.
echo Το watchdog θα αναζητά το παράθυρο της επέκτασης ΜΟΝΟ
echo στους browsers που θα επιλέξετε εδώ.
echo.

REM ── Εξασφάλιση φακέλου watchdog_exe ──
if not exist "%~dp0watchdog_exe" (
    echo [INFO] Ο φάκελος watchdog_exe δεν υπάρχει - δημιουργία...
    mkdir "%~dp0watchdog_exe"
    if errorlevel 1 (
        echo [ΣΦΑΛΜΑ] Δεν ήταν δυνατή η δημιουργία του φακέλου watchdog_exe.
        exit /b 1
    )
)

set "SETTINGS_FILE=%~dp0watchdog_exe\settings.json"

REM ── Ανίχνευση εγκατεστημένων browsers μέσω PowerShell ──
REM    Επιστρέφει γραμμές: NAME=0/1  (1 = βρέθηκε)
echo Ανίχνευση εγκατεστημένων browsers...
echo.

set "DETECT_FILE=%TEMP%\break_timer_detect.txt"
if exist "!DETECT_FILE!" del "!DETECT_FILE!" >nul 2>&1

powershell -NoProfile -Command ^
  "$paths = @{" ^
  "  'chrome.exe'   = @('%ProgramFiles%\Google\Chrome\Application\chrome.exe', '%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe', '%LocalAppData%\Google\Chrome\Application\chrome.exe');" ^
  "  'msedge.exe'   = @('%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe', '%ProgramFiles%\Microsoft\Edge\Application\msedge.exe');" ^
  "  'brave.exe'    = @('%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe', '%ProgramFiles(x86)%\BraveSoftware\Brave-Browser\Application\brave.exe', '%LocalAppData%\BraveSoftware\Brave-Browser\Application\brave.exe');" ^
  "  'opera.exe'    = @('%LocalAppData%\Programs\Opera\opera.exe', '%ProgramFiles%\Opera\opera.exe', '%ProgramFiles(x86)%\Opera\opera.exe', '%LocalAppData%\Programs\Opera GX\opera.exe');" ^
  "  'vivaldi.exe'  = @('%LocalAppData%\Vivaldi\Application\vivaldi.exe', '%ProgramFiles%\Vivaldi\Application\vivaldi.exe');" ^
  "  'chromium.exe' = @('%LocalAppData%\Chromium\Application\chrome.exe', '%ProgramFiles%\Chromium\Application\chrome.exe');" ^
  "  'yandex.exe'   = @('%LocalAppData%\Yandex\YandexBrowser\Application\browser.exe', '%ProgramFiles%\Yandex\YandexBrowser\Application\browser.exe');" ^
  "  'iron.exe'     = @('%ProgramFiles%\SRWare Iron\iron.exe', '%ProgramFiles(x86)%\SRWare Iron\iron.exe');" ^
  "};" ^
  "$out = @();" ^
  "foreach ($k in $paths.Keys) {" ^
  "  $found = 0;" ^
  "  foreach ($p in $paths[$k]) {" ^
  "    if ($p -and (Test-Path -LiteralPath $p)) { $found = 1; break }" ^
  "  }" ^
  "  $out += ($k + '=' + $found)" ^
  "};" ^
  "$out | Out-File -FilePath '!DETECT_FILE!' -Encoding ascii"

if not exist "!DETECT_FILE!" (
    echo [WARN] Η αυτόματη ανίχνευση απέτυχε - θα ρωτηθείτε χειροκίνητα.
    echo chrome.exe=0> "!DETECT_FILE!"
    echo msedge.exe=0>> "!DETECT_FILE!"
    echo brave.exe=0>> "!DETECT_FILE!"
    echo opera.exe=0>> "!DETECT_FILE!"
    echo vivaldi.exe=0>> "!DETECT_FILE!"
    echo chromium.exe=0>> "!DETECT_FILE!"
    echo yandex.exe=0>> "!DETECT_FILE!"
    echo iron.exe=0>> "!DETECT_FILE!"
)

REM ── Ανάγνωση υπάρχοντος settings.json (αν υπάρχει) για προεπιλογές ──
set "OLD_JSON="
if exist "!SETTINGS_FILE!" (
    for /f "usebackq delims=" %%L in (`powershell -NoProfile -Command "if (Test-Path -LiteralPath '!SETTINGS_FILE!') { (Get-Content -LiteralPath '!SETTINGS_FILE!' -Raw -Encoding UTF8) }"`) do set "OLD_JSON=%%L"
)

REM ── Ερωτήσεις για κάθε browser ──
REM    Για κάθε ένα: αν βρέθηκε → [Y/n], αλλιώς → [y/N]
REM    Αν υπάρχει παλιά τιμή στο settings.json, αυτή υπερισχύει ως default.

set "RESULT_JSON={"

for /f "usebackq tokens=1,2 delims==" %%A in ("!DETECT_FILE!") do (
    set "PROC=%%A"
    set "FOUND=%%B"

    REM Παίρνουμε την παλιά τιμή αν υπάρχει
    set "OLD_VAL="
    if defined OLD_JSON (
        for /f "usebackq delims=" %%V in (`powershell -NoProfile -Command "$j=$null; try { $j = '!OLD_JSON!' ^| ConvertFrom-Json } catch {}; if ($j -and $j.browsers -and ($j.browsers.PSObject.Properties.Name -contains '!PROC!')) { if ($j.browsers.'!PROC!') { '1' } else { '0' } }"`) do set "OLD_VAL=%%V"
    )

    REM Καθορισμός default απάντησης
    if defined OLD_VAL (
        set "DEFAULT_ANS=!OLD_VAL!"
    ) else (
        set "DEFAULT_ANS=!FOUND!"
    )

    REM Εμφάνιση ερώτησης
    if "!FOUND!"=="1" (
        set "PROMPT_TEXT=!PROC! [βρέθηκε] - Παρακολούθηση; [Y/n]"
    ) else (
        set "PROMPT_TEXT=!PROC! [δεν βρέθηκε] - Παρακολούθηση; [y/N]"
    )

    set "ANS="
    set /p "ANS=!PROMPT_TEXT! "

    if not defined ANS (
        set "ANS=!DEFAULT_ANS!"
    )

    REM Κανονικοποίηση: y/Y/yes/YES/1 → 1, οτιδήποτε άλλο → 0
    set "ENABLED=0"
    if /i "!ANS!"=="y"   set "ENABLED=1"
    if /i "!ANS!"=="yes" set "ENABLED=1"
    if "!ANS!"=="1"      set "ENABLED=1"
    if /i "!ANS!"=="n"   set "ENABLED=0"
    if /i "!ANS!"=="no"  set "ENABLED=0"
    if "!ANS!"=="0"      set "ENABLED=0"

    if "!ENABLED!"=="1" set "BOOL=true"
    if "!ENABLED!"=="0" set "BOOL=false"

    if "!RESULT_JSON!"=="{" (
        set "RESULT_JSON=!RESULT_JSON!"\"!PROC!\"":!BOOL!"
    ) else (
        set "RESULT_JSON=!RESULT_JSON!,"\"!PROC!\"":!BOOL!"
    )
)

set "RESULT_JSON=!RESULT_JSON!}"

REM ── Έλεγχος: τουλάχιστον ένας browser ──
set "ANY_ENABLED=0"
echo !RESULT_JSON! | findstr /C:":true" >nul
if not errorlevel 1 set "ANY_ENABLED=1"

if "!ANY_ENABLED!"=="0" (
    echo.
    echo [ΠΡΟΕΙΔΟΠΟΙΗΣΗ] Δεν επιλέξατε κανέναν browser!
    echo Το watchdog ΔΕΝ θα παρακολουθεί κανέναν browser και
    echo πρακτικά δεν θα κάνει τίποτα.
    echo.
    set "CONFIRM="
    set /p "CONFIRM=Συνέχεια anyway; [y/N] "
    if /i not "!CONFIRM!"=="y" (
        echo Επιστροφή στην επιλογή browsers...
        goto :configure_browsers_retry
    )
)

REM ── Εγγραφή settings.json μέσω PowerShell ──
REM    - Χειροκίνητο string building (διατηρεί τη σειρά του RESULT_JSON)
REM    - Γράφει καθαρό UTF-8 ΧΩΡΙΣ BOM (συμβατό με Python)
echo.
echo Εγγραφή του settings.json...

REM Το RESULT_JSON είναι ήδη της μορφής {"chrome.exe":false,"msedge.exe":false,...}
REM οπότε το τελικό JSON είναι απλά {"browsers": <RESULT_JSON>}
powershell -NoProfile -Command ^
  "$final = '{\"browsers\":' + '!RESULT_JSON!' + '}';" ^
  "try { $null = $final ^| ConvertFrom-Json } catch { exit 2 };" ^
  "[IO.File]::WriteAllText('!SETTINGS_FILE!', $final, [Text.UTF8Encoding]::new($false))"

if errorlevel 2 (
    echo [ΣΦΑΛΜΑ] Το παραγόμενο JSON δεν είναι έγκυρο!
    exit /b 1
)
if errorlevel 1 (
    echo [ΣΦΑΛΜΑ] Αποτυχία εγγραφής του settings.json.
    exit /b 1
)

REM ── Επαλήθευση ότι γράφτηκε έγκυρο JSON (χωρίς BOM) ──
powershell -NoProfile -Command ^
  "$bytes = [IO.File]::ReadAllBytes('!SETTINGS_FILE!');" ^
  "$hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF);" ^
  "$text = [Text.UTF8Encoding]::new($false).GetString($bytes);" ^
  "try { $null = $text ^| ConvertFrom-Json } catch { exit 1 };" ^
  "if ($hasBom) { Write-Host '[WARN] BOM detected in settings.json'; exit 2 } else { exit 0 }"

if errorlevel 2 (
    echo [WARN] Το settings.json περιέχει BOM - πιθανό πρόβλημα συμβατότητας.
) else if errorlevel 1 (
    echo [ΣΦΑΛΜΑ] Το settings.json δεν είναι έγκυρο JSON!
    exit /b 1
)

echo [OK] Το settings.json δημιουργήθηκε/ενημερώθηκε:
echo      !SETTINGS_FILE!
echo.
type "!SETTINGS_FILE!"
echo.

del "!DETECT_FILE!" >nul 2>&1
exit /b 0

:configure_browsers_retry
goto :configure_browsers