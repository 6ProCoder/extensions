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

REM ════════════════════════════════════════════════════════════
REM   STEP 1: Browser selection → settings.json
REM ════════════════════════════════════════════════════════════
call :configure_browsers
if errorlevel 1 (
    echo [ERROR] Browser configuration failed.
    pause
    exit /b 1
)

REM ════════════════════════════════════════════════════════════
REM   STEP 2: Password
REM ════════════════════════════════════════════════════════════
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

REM ─── 2a. Update popup.js ───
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

REM ─── 2b. Write password.hash inside watchdog_exe ───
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
exit /b 0

REM ════════════════════════════════════════════════════════════
REM   FUNCTION: configure_browsers
REM   - Detects installed browsers
REM   - Reads existing settings.json (if any) as defaults
REM   - Prompts Y/n for each
REM   - Writes valid JSON via PowerShell (UTF-8, no BOM)
REM ════════════════════════════════════════════════════════════
:configure_browsers
echo.
echo ============================================================
echo   SELECT BROWSERS TO MONITOR
echo ============================================================
echo.
echo The watchdog will search for the extension window ONLY
echo in the browsers you select here.
echo.

REM ── Ensure watchdog_exe folder ──
if not exist "%~dp0watchdog_exe" (
    echo [INFO] watchdog_exe folder not found - creating...
    mkdir "%~dp0watchdog_exe"
    if errorlevel 1 (
        echo [ERROR] Could not create watchdog_exe folder.
        exit /b 1
    )
)

set "SETTINGS_FILE=%~dp0watchdog_exe\settings.json"

REM ── Detect installed browsers via PowerShell ──
REM    Returns lines: NAME=0/1  (1 = found)
echo Detecting installed browsers...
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
    echo [WARN] Auto-detection failed - you will be asked manually.
    echo chrome.exe=0> "!DETECT_FILE!"
    echo msedge.exe=0>> "!DETECT_FILE!"
    echo brave.exe=0>> "!DETECT_FILE!"
    echo opera.exe=0>> "!DETECT_FILE!"
    echo vivaldi.exe=0>> "!DETECT_FILE!"
    echo chromium.exe=0>> "!DETECT_FILE!"
    echo yandex.exe=0>> "!DETECT_FILE!"
    echo iron.exe=0>> "!DETECT_FILE!"
)

REM ── Read existing settings.json (if any) for defaults ──
set "OLD_JSON="
if exist "!SETTINGS_FILE!" (
    for /f "usebackq delims=" %%L in (`powershell -NoProfile -Command "if (Test-Path -LiteralPath '!SETTINGS_FILE!') { (Get-Content -LiteralPath '!SETTINGS_FILE!' -Raw -Encoding UTF8) }"`) do set "OLD_JSON=%%L"
)

REM ── Ask for each browser ──
REM    For each: if found → [Y/n], else → [y/N]
REM    If an old value exists in settings.json, it overrides the default.

set "RESULT_JSON={"

for /f "usebackq tokens=1,2 delims==" %%A in ("!DETECT_FILE!") do (
    set "PROC=%%A"
    set "FOUND=%%B"

    REM Get old value if it exists
    set "OLD_VAL="
    if defined OLD_JSON (
        for /f "usebackq delims=" %%V in (`powershell -NoProfile -Command "$j=$null; try { $j = '!OLD_JSON!' ^| ConvertFrom-Json } catch {}; if ($j -and $j.browsers -and ($j.browsers.PSObject.Properties.Name -contains '!PROC!')) { if ($j.browsers.'!PROC!') { '1' } else { '0' } }"`) do set "OLD_VAL=%%V"
    )

    REM Determine default answer
    if defined OLD_VAL (
        set "DEFAULT_ANS=!OLD_VAL!"
    ) else (
        set "DEFAULT_ANS=!FOUND!"
    )

    REM Show prompt
    if "!FOUND!"=="1" (
        set "PROMPT_TEXT=!PROC! [found] - Monitor? [Y/n]"
    ) else (
        set "PROMPT_TEXT=!PROC! [not found] - Monitor? [y/N]"
    )

    set "ANS="
    set /p "ANS=!PROMPT_TEXT! "

    if not defined ANS (
        set "ANS=!DEFAULT_ANS!"
    )

    REM Normalize: y/Y/yes/YES/1 → 1, anything else → 0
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

REM ── Check: at least one browser ──
set "ANY_ENABLED=0"
echo !RESULT_JSON! | findstr /C:":true" >nul
if not errorlevel 1 set "ANY_ENABLED=1"

if "!ANY_ENABLED!"=="0" (
    echo.
    echo [WARNING] You did not select any browser!
    echo The watchdog will NOT monitor any browser and
    echo will effectively do nothing.
    echo.
    set "CONFIRM="
    set /p "CONFIRM=Continue anyway? [y/N] "
    if /i not "!CONFIRM!"=="y" (
        echo Returning to browser selection...
        goto :configure_browsers_retry
    )
)

REM ── Write settings.json via PowerShell ──
REM    - Manual string building (preserves RESULT_JSON order)
REM    - Writes clean UTF-8 WITHOUT BOM (Python compatible)
echo.
echo Writing settings.json...

REM RESULT_JSON is already in the form {"chrome.exe":false,"msedge.exe":false,...}
REM so the final JSON is simply {"browsers": <RESULT_JSON>}
powershell -NoProfile -Command ^
  "$final = '{\"browsers\":' + '!RESULT_JSON!' + '}';" ^
  "try { $null = $final ^| ConvertFrom-Json } catch { exit 2 };" ^
  "[IO.File]::WriteAllText('!SETTINGS_FILE!', $final, [Text.UTF8Encoding]::new($false))"

if errorlevel 2 (
    echo [ERROR] The generated JSON is invalid!
    exit /b 1
)
if errorlevel 1 (
    echo [ERROR] Failed to write settings.json.
    exit /b 1
)

REM ── Verify the written JSON is valid (and BOM-free) ──
powershell -NoProfile -Command ^
  "$bytes = [IO.File]::ReadAllBytes('!SETTINGS_FILE!');" ^
  "$hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF);" ^
  "$text = [Text.UTF8Encoding]::new($false).GetString($bytes);" ^
  "try { $null = $text ^| ConvertFrom-Json } catch { exit 1 };" ^
  "if ($hasBom) { Write-Host '[WARN] BOM detected in settings.json'; exit 2 } else { exit 0 }"

if errorlevel 2 (
    echo [WARN] settings.json contains BOM - possible compatibility issue.
)
if errorlevel 1 (
    echo [ERROR] settings.json is not valid JSON!
    exit /b 1
)

echo [OK] settings.json created/updated:
echo      !SETTINGS_FILE!
echo.
type "!SETTINGS_FILE!"
echo.

del "!DETECT_FILE!" >nul 2>&1
exit /b 0

:configure_browsers_retry
goto :configure_browsers