"""
watchdog.py / .pyw — Break Timer Watchdog with GUI (LITE)

Hotkeys (default, configurable via GUI):
- Ctrl+Alt+Shift+Q → toggle GUI (show/hide)
- Ctrl+Alt+Shift+R → manual reset
- Ctrl+Alt+Shift+O → toggle verbose mode (detailed logs on/off)

LOGIC (STRICT):
- Extension freezes → RESET #1 → RESET #2 (one each)
- Still frozen → MINIMIZE (once) → gave_up = True
- While gave_up = True: ONLY minimize on further freezes (NO reset)
- If extension recovers → gave_up = False (cycle restarts)
- GUI stays OPEN after minimize
- 3 buttons: Pause, Restart, Close
- NO messagebox — only status label color changes
- Password REMAINS in field after Pause
- Watchdog PAUSES while typing password (focus on password_entry)
- If NO browser running → do nothing
- Logs written to watchdog.log ONLY if ENABLE_LOG_FILE = True
- Verbose logs ONLY when verbose_mode=True

SECURITY:
- Password is stored as SHA-256 hash (never plain text)
- Password hash is loaded from password.hash (created by setup.py)
- Password required to: Pause, Restart, Close, Apply Hotkeys
- No keylogging, no network, no external access

If run as .py  → TEST MODE: prints + fast intervals
If run as .pyw → PRODUCTION: no prints + normal intervals
"""

import ctypes
import ctypes.wintypes as wt
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
import tkinter as tk
from tkinter import messagebox, ttk

# ────────────────────────────── TEST vs PRODUCTION ─────────────────────
IS_PYW = sys.argv[0].lower().endswith(".pyw")
VERBOSE = not IS_PYW

# ────────────────────────────── PATHS ──────────────────────────────────
SCRIPT_DIR = os.path.dirname(os.path.abspath(sys.argv[0]))
LOG_FILE = os.path.join(SCRIPT_DIR, "watchdog.log")
HOTKEYS_FILE = os.path.join(SCRIPT_DIR, "hotkeys.json")
PASSWORD_FILE = os.path.join(SCRIPT_DIR, "password.hash")

# ────────────────────────────── LOG SWITCH ─────────────────────────────
# ← CHANGE TO False TO DISABLE LOG FILE
ENABLE_LOG_FILE = False

# ────────────────────────────── SETTINGS ───────────────────────────────
if VERBOSE:
    CHECK_INTERVAL_SEC = 0.5
    STALE_LIMIT_SEC = 5
    RESET_COOLDOWN_SEC = 3
else:
    CHECK_INTERVAL_SEC = 2
    STALE_LIMIT_SEC = 30
    RESET_COOLDOWN_SEC = 10

RESET_ATTEMPTS_MAX = 2

RESET_HOTKEY = "^+9"

# ────────────────────────────── PASSWORD ───────────────────────────────
DEFAULT_PASSWORD_HASH = hashlib.sha256("12321".encode()).hexdigest()


def load_password_hash() -> str:
    """Reads the hash from password.hash (created by setup.py).
    If it doesn't exist, returns the default."""
    if os.path.exists(PASSWORD_FILE):
        try:
            with open(PASSWORD_FILE, "r", encoding="utf-8") as f:
                h = f.read().strip()
            if len(h) == 64:
                return h
        except Exception:
            pass
    return DEFAULT_PASSWORD_HASH


PASSWORD_HASH = load_password_hash()

# ────────────────────────────── DEFAULT HOTKEYS ────────────────────────
DEFAULT_HOTKEYS = {
    "toggle_gui": "Ctrl+Alt+Shift+Q",
    "manual_reset": "Ctrl+Alt+Shift+R",
    "verbose_mode": "Ctrl+Alt+Shift+O",
}

# ────────────────────────────── HOTKEY PARSING ─────────────────────────
MOD_ALT = 0x0001
MOD_CONTROL = 0x0002
MOD_SHIFT = 0x0004
MOD_WIN = 0x0008
MOD_NOREPEAT = 0x4000
WM_HOTKEY = 0x0312
WM_APP_REREGISTER = 0x8000 + 1

VK_MAP = {
    "F1": 0x70, "F2": 0x71, "F3": 0x72, "F4": 0x73,
    "F5": 0x74, "F6": 0x75, "F7": 0x76, "F8": 0x77,
    "F9": 0x78, "F10": 0x79, "F11": 0x7A, "F12": 0x7B,
    "SPACE": 0x20, "TAB": 0x09, "ENTER": 0x0D, "ESC": 0x1B,
    "HOME": 0x24, "END": 0x23, "PGUP": 0x21, "PGDN": 0x22,
    "INSERT": 0x2D, "DELETE": 0x2E,
    "UP": 0x26, "DOWN": 0x28, "LEFT": 0x25, "RIGHT": 0x27,
}

def parse_hotkey(text: str):
    """Parse 'Ctrl+Alt+Shift+Q' → (modifiers, vk). Returns None on error."""
    if not text:
        return None
    parts = [p.strip().upper() for p in text.split("+")]
    mods = 0
    vk = None
    for p in parts:
        if p == "CTRL" or p == "CONTROL":
            mods |= MOD_CONTROL
        elif p == "ALT":
            mods |= MOD_ALT
        elif p == "SHIFT":
            mods |= MOD_SHIFT
        elif p == "WIN" or p == "WINDOWS":
            mods |= MOD_WIN
        elif p in VK_MAP:
            vk = VK_MAP[p]
        elif len(p) == 1 and ("A" <= p <= "Z" or "0" <= p <= "9"):
            vk = ord(p)
        else:
            return None
    if vk is None:
        return None
    return (mods | MOD_NOREPEAT, vk)


# ────────────────────────────── WINAPI ─────────────────────────────────
user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

WNDENUMPROC = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
user32.EnumWindows.argtypes = [WNDENUMPROC, wt.LPARAM]
user32.IsWindowVisible.argtypes = [wt.HWND]
user32.GetClassNameW.argtypes = [wt.HWND, wt.LPWSTR, ctypes.c_int]
user32.GetWindowTextLengthW.argtypes = [wt.HWND]
user32.GetWindowTextW.argtypes = [wt.HWND, wt.LPWSTR, ctypes.c_int]
user32.ShowWindow.argtypes = [wt.HWND, ctypes.c_int]
user32.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.POINTER(wt.DWORD)]
user32.GetForegroundWindow.restype = wt.HWND
user32.SetForegroundWindow.argtypes = [wt.HWND]
user32.RegisterHotKey.argtypes = [wt.HWND, ctypes.c_int, wt.UINT, wt.UINT]
user32.UnregisterHotKey.argtypes = [wt.HWND, ctypes.c_int]
user32.PeekMessageW.argtypes = [ctypes.POINTER(wt.MSG), wt.HWND, wt.UINT, wt.UINT, wt.UINT]
user32.PostThreadMessageW.argtypes = [wt.DWORD, wt.UINT, wt.WPARAM, wt.LPARAM]

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
kernel32.OpenProcess.restype = wt.HANDLE
kernel32.OpenProcess.argtypes = [wt.DWORD, wt.BOOL, wt.DWORD]
kernel32.CloseHandle.argtypes = [wt.HANDLE]
kernel32.QueryFullProcessImageNameW.argtypes = [
    wt.HANDLE, wt.DWORD, wt.LPWSTR, ctypes.POINTER(wt.DWORD)
]
kernel32.GetCurrentThreadId.restype = wt.DWORD

CHROMIUM_PROCS = {
    "chrome.exe", "msedge.exe", "brave.exe", "opera.exe",
    "vivaldi.exe", "chromium.exe", "yandex.exe", "iron.exe",
}

SW_MINIMIZE = 6
SW_SHOW = 5

# ────────────────────────────── GLOBAL STATE ───────────────────────────
STATE = {
    "running": True,
    "paused": False,
    "typing": False,
    "minimized": False,
    "show_gui": False,
    "verbose_mode": False,
    "last_check": "",
    "last_timer": "",
    "idle": 0,
    "reset_attempts": 0,
    "in_reset_mode": False,
    "gave_up": False,
    "hotkeys": dict(DEFAULT_HOTKEYS),
    "hotkey_ids": {},
    "hotkey_registered": {},
    "hotkey_thread_id": 0,
}

STATE_LOCK = threading.Lock()

# ────────────────────────────── HELPERS ────────────────────────────────
def log(msg: str, verbose_only: bool = False) -> None:
    if verbose_only:
        with STATE_LOCK:
            if not STATE.get("verbose_mode", False):
                return
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    if VERBOSE:
        print(line, flush=True)
    
    if not ENABLE_LOG_FILE:
        return
    
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def check_password(pw: str) -> bool:
    """Compare SHA-256 hash of input with stored hash."""
    if not pw:
        return False
    return hashlib.sha256(pw.encode()).hexdigest() == PASSWORD_HASH


def load_hotkeys_from_file() -> dict:
    if not os.path.exists(HOTKEYS_FILE):
        return dict(DEFAULT_HOTKEYS)
    try:
        with open(HOTKEYS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        result = dict(DEFAULT_HOTKEYS)
        for k in DEFAULT_HOTKEYS:
            if k in data and isinstance(data[k], str):
                result[k] = data[k]
        return result
    except Exception as e:
        log(f"⚠️ Δεν φορτώθηκε το hotkeys.json: {e}")
        return dict(DEFAULT_HOTKEYS)


def save_hotkeys_to_file(hotkeys: dict) -> None:
    try:
        with open(HOTKEYS_FILE, "w", encoding="utf-8") as f:
            json.dump(hotkeys, f, indent=2, ensure_ascii=False)
    except Exception as e:
        log(f"⚠️ Δεν αποθηκεύτηκε το hotkeys.json: {e}")


def process_name_of_window(hwnd) -> str:
    pid = wt.DWORD(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if pid.value == 0:
        return ""
    h = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
    if not h:
        return ""
    try:
        buf = ctypes.create_unicode_buffer(1024)
        size = wt.DWORD(1024)
        if kernel32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)):
            return os.path.basename(buf.value).lower()
        return ""
    finally:
        kernel32.CloseHandle(h)


def get_window_title(hwnd) -> str:
    length = user32.GetWindowTextLengthW(hwnd)
    if length == 0:
        return ""
    buf = ctypes.create_unicode_buffer(length + 1)
    user32.GetWindowTextW(hwnd, buf, length + 1)
    return buf.value


def is_any_browser_process_running() -> bool:
    try:
        out = subprocess.check_output(
            ["tasklist", "/FO", "CSV", "/NH"],
            creationflags=subprocess.CREATE_NO_WINDOW,
            text=True,
            errors="ignore",
        )
        running = set()
        for line in out.splitlines():
            line = line.strip()
            if not line or not line.startswith('"'):
                continue
            name = line.split('"')[1].lower()
            running.add(name)
        for proc in CHROMIUM_PROCS:
            if proc in running:
                return True
        return False
    except Exception:
        return False


TIMER_PATTERN = re.compile(r"([⏳🛑])\s+(\d{1,2}):(\d{2})\s+\|\s+Break Timer")
STOPPED_PATTERN = re.compile(r"⏸️\s+(?:Stopped|Σταματημένο)\s+\|\s+Break Timer")


def find_break_timer_window():
    result = (False, "", "")

    def cb(hwnd, _):
        nonlocal result
        if not user32.IsWindowVisible(hwnd):
            return True
        title = get_window_title(hwnd)
        if not title:
            return True
        m = TIMER_PATTERN.search(title)
        if m:
            result = (True, f"{m.group(2)}:{m.group(3)}", title)
            return False
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return result


def is_stopped_window() -> bool:
    result = [False]

    def cb(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        title = get_window_title(hwnd)
        if not title:
            return True
        if STOPPED_PATTERN.search(title):
            result[0] = True
            return False
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return result[0]


def list_all_browser_windows():
    result = []

    def cb(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        pname = process_name_of_window(hwnd)
        if pname in CHROMIUM_PROCS:
            title = get_window_title(hwnd)
            result.append(f"   [{pname}] {title[:80]}")
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return result


def minimize_chromium_windows() -> int:
    count = 0

    def cb(hwnd, _):
        nonlocal count
        if not user32.IsWindowVisible(hwnd):
            return True
        cls = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, cls, 256)
        if cls.value != "Chrome_WidgetWin_1":
            return True
        if process_name_of_window(hwnd) in CHROMIUM_PROCS:
            if user32.GetWindowTextLengthW(hwnd) > 0:
                user32.ShowWindow(hwnd, SW_MINIMIZE)
                count += 1
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return count


def send_reset_hotkey():
    cmd = f"Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{RESET_HOTKEY}')"
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", cmd],
        creationflags=subprocess.CREATE_NO_WINDOW
    )


def bring_browser_foreground() -> bool:
    fg = user32.GetForegroundWindow()
    if fg and process_name_of_window(fg) in CHROMIUM_PROCS:
        log("   Ο browser είναι ήδη μπροστά", verbose_only=True)
        return True

    target = wt.HWND(0)

    def cb(hwnd, _):
        nonlocal target
        if not user32.IsWindowVisible(hwnd):
            return True
        if process_name_of_window(hwnd) in CHROMIUM_PROCS:
            target = hwnd
            return False
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    if target:
        pname = process_name_of_window(target)
        log(f"   Φέρνω μπροστά: {pname}", verbose_only=True)
        user32.ShowWindow(target, SW_SHOW)
        user32.SetForegroundWindow(target)
        time.sleep(0.25)
        return True
    log("   Δεν βρέθηκε παράθυρο browser", verbose_only=True)
    return False


def trigger_reset():
    log("   🔧 Στέλνω reset hotkey...", verbose_only=True)
    if not bring_browser_foreground():
        log("   ⚠️ Δεν βρέθηκε browser για reset", verbose_only=True)
        return False
    send_reset_hotkey()
    log(f"   Reset hotkey στάλθηκε: {RESET_HOTKEY}", verbose_only=True)
    return True


# ────────────────────────────── HOTKEY REGISTRATION ────────────────────
def register_all_hotkeys() -> dict:
    """Register all hotkeys. MUST be called from hotkey thread."""
    results = {}
    for name, hid in list(STATE["hotkey_ids"].items()):
        try:
            user32.UnregisterHotKey(None, hid)
        except Exception:
            pass
    STATE["hotkey_ids"] = {}

    hotkeys = STATE["hotkeys"]
    next_id = 100

    for name, hk_text in hotkeys.items():
        parsed = parse_hotkey(hk_text)
        if parsed is None:
            results[name] = False
            log(f"⚠️ Λάθος hotkey '{name}': {hk_text}")
            continue
        mods, vk = parsed
        hid = next_id
        next_id += 1
        ok = user32.RegisterHotKey(None, hid, mods, vk)
        if ok:
            STATE["hotkey_ids"][name] = hid
            results[name] = True
            log(f"Hotkey {name} = {hk_text} καταχωρήθηκε (id={hid})")
        else:
            results[name] = False
            log(f"⚠️ Αποτυχία καταχώρησης {name} = {hk_text} (conflict?)")

    STATE["hotkey_registered"] = results
    return results


# ────────────────────────────── WATCHDOG THREAD ────────────────────────
def watchdog_loop():
    log("═" * 60)
    log(f"ΕΝΑΡΞΗ WATCHDOG — {'TEST MODE' if VERBOSE else 'PRODUCTION'}")
    log(f"CHECK_INTERVAL={CHECK_INTERVAL_SEC}s  STALE_LIMIT={STALE_LIMIT_SEC}s")
    log(f"RESET_COOLDOWN={RESET_COOLDOWN_SEC}s  RESET_ATTEMPTS_MAX={RESET_ATTEMPTS_MAX}")
    log(f"RESET_HOTKEY={RESET_HOTKEY}")
    log(f"LOG_FILE={LOG_FILE}")
    log(f"HOTKEYS_FILE={HOTKEYS_FILE}")
    log(f"PASSWORD_FILE={PASSWORD_FILE}")
    log(f"ENABLE_LOG_FILE={ENABLE_LOG_FILE}")
    log("═" * 60)

    last_timer_str = ""
    last_change_wall = time.time()
    ever_seen = False
    reset_attempts = 0
    last_reset_time = 0.0
    in_reset_mode = False
    gave_up = False
    tick_count = 0

    while True:
        with STATE_LOCK:
            if not STATE["running"]:
                log("ΤΕΡΜΑΤΙΣΜΟΣ WATCHDOG — running=False")
                break
            paused = STATE["paused"]
            typing = STATE["typing"]
            gave_up = STATE["gave_up"]

        if paused:
            time.sleep(CHECK_INTERVAL_SEC)
            continue

        if typing:
            if VERBOSE and tick_count % 20 == 0:
                log("⌨️  Ο χρήστης γράφει κωδικό — παύση watchdog", verbose_only=True)
            tick_count += 1
            time.sleep(CHECK_INTERVAL_SEC)
            continue

        tick_count += 1
        try:
            now = time.time()

            if not is_any_browser_process_running():
                with STATE_LOCK:
                    STATE["last_timer"] = "(browser closed)"
                    STATE["idle"] = 0
                    STATE["minimized"] = False
                    STATE["gave_up"] = False
                ever_seen = False
                in_reset_mode = False
                reset_attempts = 0
                gave_up = False
                last_change_wall = now
                if VERBOSE and tick_count % 20 == 0:
                    log("🚫 Κανένας browser ανοιχτός — skip", verbose_only=True)
                time.sleep(CHECK_INTERVAL_SEC)
                continue

            if is_stopped_window():
                with STATE_LOCK:
                    STATE["last_timer"] = "⏸️ Stopped"
                    STATE["idle"] = 0
                ever_seen = False
                in_reset_mode = False
                reset_attempts = 0
                gave_up = False
                with STATE_LOCK:
                    STATE["gave_up"] = False
                last_change_wall = now
                if VERBOSE and tick_count % 20 == 0:
                    log("⏸️  Η επέκταση είναι σε κατάσταση 'Σταματημένο' — αγνόηση", verbose_only=True)
                time.sleep(CHECK_INTERVAL_SEC)
                continue

            found, timer_str, full_title = find_break_timer_window()

            with STATE_LOCK:
                STATE["last_check"] = time.strftime("%H:%M:%S")

            if found:
                if timer_str != last_timer_str:
                    delta = now - last_change_wall
                    last_timer_str = timer_str
                    last_change_wall = now
                    ever_seen = True
                    if in_reset_mode:
                        log("   ✅ Επανήλθε μετά από reset!")
                    in_reset_mode = False
                    reset_attempts = 0
                    gave_up = False
                    with STATE_LOCK:
                        STATE["last_timer"] = timer_str
                        STATE["idle"] = 0
                        STATE["in_reset_mode"] = False
                        STATE["reset_attempts"] = 0
                        STATE["minimized"] = False
                        STATE["gave_up"] = False
                    log(f"✅ Χρονόμετρο: {timer_str} (ήταν {delta:.1f}s)  [{full_title[:60]}]", verbose_only=True)
                else:
                    idle = now - last_change_wall
                    with STATE_LOCK:
                        STATE["last_timer"] = timer_str
                        STATE["idle"] = idle

                    log(f"⏸️ Χρονόμετρο χωρίς αλλαγή: {timer_str}  idle={idle:.1f}s / {STALE_LIMIT_SEC}s", verbose_only=True)

                    if idle >= STALE_LIMIT_SEC and ever_seen:
                        if gave_up:
                            log(f"⚠️ gave_up=True → MINIMIZE (χωρίς reset)")
                            n = minimize_chromium_windows()
                            log(f"   Ελαχιστοποιήθηκαν {n} παράθυρο(α)")
                            with STATE_LOCK:
                                STATE["minimized"] = True
                                STATE["show_gui"] = True
                            last_change_wall = now
                        elif not in_reset_mode:
                            in_reset_mode = True
                            reset_attempts = 1
                            last_reset_time = now
                            with STATE_LOCK:
                                STATE["in_reset_mode"] = True
                                STATE["reset_attempts"] = 1
                            log(f"🔧 αδράνεια={idle:.1f}s → RESET #1/{RESET_ATTEMPTS_MAX}")
                            trigger_reset()
                        else:
                            since_reset = now - last_reset_time
                            if since_reset >= RESET_COOLDOWN_SEC:
                                if reset_attempts < RESET_ATTEMPTS_MAX:
                                    reset_attempts += 1
                                    last_reset_time = now
                                    with STATE_LOCK:
                                        STATE["reset_attempts"] = reset_attempts
                                    log(f"🔧 Ακόμα κολλημένο → RESET #{reset_attempts}/{RESET_ATTEMPTS_MAX}")
                                    trigger_reset()
                                else:
                                    log(f"⚠️ Αποτυχία μετά από {RESET_ATTEMPTS_MAX} resets → MINIMIZE + GUI (gave_up=True)")
                                    n = minimize_chromium_windows()
                                    log(f"   Ελαχιστοποιήθηκαν {n} παράθυρο(α)")
                                    with STATE_LOCK:
                                        STATE["minimized"] = True
                                        STATE["show_gui"] = True
                                        STATE["in_reset_mode"] = False
                                        STATE["reset_attempts"] = 0
                                        STATE["gave_up"] = True
                                    in_reset_mode = False
                                    reset_attempts = 0
                                    gave_up = True
                                    last_change_wall = now
            else:
                idle = now - last_change_wall
                with STATE_LOCK:
                    STATE["last_timer"] = "(not found)"
                    STATE["idle"] = idle

                log(f"❌ Δεν βρέθηκε παράθυρο Break Timer  idle={idle:.1f}s", verbose_only=True)
                if VERBOSE and tick_count % 10 == 0:
                    log("   Ορατά παράθυρα browser:", verbose_only=True)
                    for w in list_all_browser_windows():
                        log(w, verbose_only=True)

                if idle >= STALE_LIMIT_SEC and ever_seen:
                    if gave_up:
                        log(f"⚠️ gave_up=True → MINIMIZE (χωρίς reset)")
                        n = minimize_chromium_windows()
                        log(f"   Ελαχιστοποιήθηκαν {n} παράθυρο(α)")
                        with STATE_LOCK:
                            STATE["minimized"] = True
                            STATE["show_gui"] = True
                        last_change_wall = now
                    elif not in_reset_mode:
                        in_reset_mode = True
                        reset_attempts = 1
                        last_reset_time = now
                        with STATE_LOCK:
                            STATE["in_reset_mode"] = True
                            STATE["reset_attempts"] = 1
                        log(f"🔧 Window not found → RESET #1/{RESET_ATTEMPTS_MAX}")
                        trigger_reset()
                    else:
                        since_reset = now - last_reset_time
                        if since_reset >= RESET_COOLDOWN_SEC:
                            if reset_attempts < RESET_ATTEMPTS_MAX:
                                reset_attempts += 1
                                last_reset_time = now
                                with STATE_LOCK:
                                    STATE["reset_attempts"] = reset_attempts
                                log(f"🔧 Ακόμα κολλημένο → RESET #{reset_attempts}/{RESET_ATTEMPTS_MAX}")
                                trigger_reset()
                            else:
                                log(f"⚠️ Αποτυχία μετά από {RESET_ATTEMPTS_MAX} resets → MINIMIZE + GUI (gave_up=True)")
                                n = minimize_chromium_windows()
                                log(f"   Ελαχιστοποιήθηκαν {n} παράθυρο(α)")
                                with STATE_LOCK:
                                    STATE["minimized"] = True
                                    STATE["show_gui"] = True
                                    STATE["in_reset_mode"] = False
                                    STATE["reset_attempts"] = 0
                                    STATE["gave_up"] = True
                                in_reset_mode = False
                                reset_attempts = 0
                                gave_up = True
                                last_change_wall = now

        except Exception as e:
            log(f"Σφάλμα watchdog: {e}")

        time.sleep(CHECK_INTERVAL_SEC)


# ────────────────────────────── GUI ────────────────────────────────────
class WatchdogGUI:
    def __init__(self, root):
        self.root = root
        self.root.title("Break Timer Watchdog")
        self.root.geometry("480x560")
        self.root.resizable(False, False)
        self.root.protocol("WM_DELETE_WINDOW", self.on_close_click)
        self.root.attributes("-topmost", True)

        # Header
        header = tk.Frame(root, bg="#1a1a2e", height=50)
        header.pack(fill="x")
        tk.Label(
            header, text="Break Timer Watchdog",
            font=("Segoe UI", 13, "bold"),
            bg="#1a1a2e", fg="#2ecc71"
        ).pack(pady=12)

        # Notebook
        self.notebook = ttk.Notebook(root)
        self.notebook.pack(fill="both", expand=True, padx=5, pady=5)

        self.tab_status = tk.Frame(self.notebook, bg="#f0f0f0")
        self.notebook.add(self.tab_status, text="Status")
        self._build_status_tab()

        self.tab_hotkeys = tk.Frame(self.notebook, bg="#f0f0f0")
        self.notebook.add(self.tab_hotkeys, text="Hotkeys")
        self._build_hotkeys_tab()

        # Footer
        footer = tk.Frame(root, bg="#1a1a2e", height=30)
        footer.pack(fill="x", side="bottom")
        tk.Label(
            footer,
            text="See Hotkeys tab for current shortcuts",
            font=("Segoe UI", 8),
            bg="#1a1a2e", fg="#888"
        ).pack(pady=8)

        self.update_display()

    # ─────────────────── STATUS TAB ───────────────────
    def _build_status_tab(self):
        status_frame = tk.Frame(self.tab_status, bg="#f0f0f0", padx=15, pady=10)
        status_frame.pack(fill="both", expand=True)

        self.status_label = tk.Label(
            status_frame, text="✅ Σε λειτουργία",
            font=("Segoe UI", 12, "bold"),
            bg="#f0f0f0", fg="#27ae60"
        )
        self.status_label.pack(pady=(0, 10))

        info_frame = tk.Frame(status_frame, bg="#f0f0f0")
        info_frame.pack(fill="x", pady=5)
        tk.Label(info_frame, text="Τελευταίος έλεγχος:", bg="#f0f0f0",
                 font=("Segoe UI", 9)).grid(row=0, column=0, sticky="w")
        self.last_check_label = tk.Label(info_frame, text="—", bg="#f0f0f0",
                                          font=("Segoe UI", 9, "bold"))
        self.last_check_label.grid(row=0, column=1, sticky="e")

        tk.Label(info_frame, text="Χρονόμετρο:", bg="#f0f0f0",
                 font=("Segoe UI", 9)).grid(row=1, column=0, sticky="w")
        self.timer_label = tk.Label(info_frame, text="—", bg="#f0f0f0",
                                     font=("Segoe UI", 9, "bold"))
        self.timer_label.grid(row=1, column=1, sticky="e")

        tk.Label(info_frame, text="Αδράνεια:", bg="#f0f0f0",
                 font=("Segoe UI", 9)).grid(row=2, column=0, sticky="w")
        self.idle_label = tk.Label(info_frame, text="—", bg="#f0f0f0",
                                    font=("Segoe UI", 9, "bold"))
        self.idle_label.grid(row=2, column=1, sticky="e")
        info_frame.grid_columnconfigure(1, weight=1)

        self.warning_frame = tk.Frame(status_frame, bg="#fff3cd", padx=10, pady=8)
        self.warning_label = tk.Label(
            self.warning_frame,
            text="⚠️ Ο browser ελαχιστοποιήθηκε.\nΗ επέκταση κόλλησε.",
            bg="#fff3cd", fg="#856404",
            font=("Segoe UI", 10, "bold"),
            justify="center"
        )
        self.warning_label.pack()
        self._warning_visible = False

        tk.Frame(status_frame, bg="#ccc", height=1).pack(fill="x", pady=10)

        tk.Label(status_frame, text="Κωδικός:", bg="#f0f0f0",
                 font=("Segoe UI", 10)).pack(anchor="w")
        self.password_entry = tk.Entry(status_frame, show="*", font=("Segoe UI", 11))
        self.password_entry.pack(fill="x", pady=(5, 10))
        self.password_entry.bind("<Return>", lambda e: self.on_pause())
        self.password_entry.bind("<FocusIn>", lambda e: self.set_typing(True))
        self.password_entry.bind("<FocusOut>", lambda e: self.set_typing(False))

        self.action_label = tk.Label(
            status_frame, text="",
            font=("Segoe UI", 9, "bold"),
            bg="#f0f0f0", fg="#555",
            wraplength=440
        )
        self.action_label.pack(pady=(0, 5))

        btn_frame = tk.Frame(status_frame, bg="#f0f0f0")
        btn_frame.pack(fill="x", pady=(0, 5))

        self.pause_btn = tk.Button(
            btn_frame, text="Παύση",
            command=self.on_pause,
            bg="#f39c12", fg="white",
            font=("Segoe UI", 9, "bold"),
            relief="flat", padx=8, pady=8
        )
        self.pause_btn.pack(side="left", fill="x", expand=True, padx=(0, 3))

        self.restart_btn = tk.Button(
            btn_frame, text="Επανεκκίνηση",
            command=self.on_restart,
            bg="#3498db", fg="white",
            font=("Segoe UI", 9, "bold"),
            relief="flat", padx=8, pady=8
        )
        self.restart_btn.pack(side="left", fill="x", expand=True, padx=(3, 3))

        self.close_btn = tk.Button(
            btn_frame, text="Κλείσιμο",
            command=self.on_close_program,
            bg="#e74c3c", fg="white",
            font=("Segoe UI", 9, "bold"),
            relief="flat", padx=8, pady=8
        )
        self.close_btn.pack(side="left", fill="x", expand=True, padx=(3, 0))

    # ─────────────────── HOTKEYS TAB ───────────────────
    def _build_hotkeys_tab(self):
        frame = tk.Frame(self.tab_hotkeys, bg="#f0f0f0", padx=15, pady=15)
        frame.pack(fill="both", expand=True)

        tk.Label(
            frame,
            text="Προσαρμογή Hotkeys",
            font=("Segoe UI", 12, "bold"),
            bg="#f0f0f0", fg="#2c3e50"
        ).pack(anchor="w", pady=(0, 10))

        tk.Label(
            frame,
            text="Μορφή: Ctrl+Alt+Shift+Q  (use + between keys)\n"
                 "Supported: Ctrl, Alt, Shift, Win, A-Z, 0-9, F1-F12, Space, Tab, Enter, Esc",
            font=("Segoe UI", 8),
            bg="#f0f0f0", fg="#666",
            justify="left"
        ).pack(anchor="w", pady=(0, 15))

        self.hotkey_vars = {}
        labels = {
            "toggle_gui": "Εμφάνιση GUI:",
            "manual_reset": "Χειροκίνητο Reset:",
            "verbose_mode": "Λεπτομερή Logs:",
        }

        for key, label_text in labels.items():
            row = tk.Frame(frame, bg="#f0f0f0")
            row.pack(fill="x", pady=4)
            tk.Label(row, text=label_text, bg="#f0f0f0",
                     font=("Segoe UI", 10), width=18, anchor="w").pack(side="left")
            var = tk.StringVar(value=STATE["hotkeys"].get(key, ""))
            self.hotkey_vars[key] = var
            entry = tk.Entry(row, textvariable=var, font=("Segoe UI", 10))
            entry.pack(side="left", fill="x", expand=True)

        # Password for Apply
        tk.Label(frame, text="Κωδικός (απαιτείται για εφαρμογή):", bg="#f0f0f0",
                 font=("Segoe UI", 10)).pack(anchor="w", pady=(15, 0))
        self.hotkey_password_entry = tk.Entry(frame, show="*", font=("Segoe UI", 11))
        self.hotkey_password_entry.pack(fill="x", pady=(5, 10))

        btn_row = tk.Frame(frame, bg="#f0f0f0")
        btn_row.pack(fill="x", pady=(5, 5))

        self.apply_btn = tk.Button(
            btn_row, text="Εφαρμογή Hotkeys",
            command=self.on_apply_hotkeys,
            bg="#2ecc71", fg="white",
            font=("Segoe UI", 10, "bold"),
            relief="flat", padx=10, pady=8
        )
        self.apply_btn.pack(side="left", fill="x", expand=True, padx=(0, 3))

        self.reset_btn = tk.Button(
            btn_row, text="Επαναφορά Defaults",
            command=self.on_reset_hotkeys,
            bg="#95a5a6", fg="white",
            font=("Segoe UI", 10, "bold"),
            relief="flat", padx=10, pady=8
        )
        self.reset_btn.pack(side="left", fill="x", expand=True, padx=(3, 0))

        self.hotkey_status_label = tk.Label(
            frame, text="",
            font=("Segoe UI", 9, "bold"),
            bg="#f0f0f0", fg="#555",
            wraplength=440, justify="left"
        )
        self.hotkey_status_label.pack(anchor="w", pady=(10, 0))

    # ─────────────────── ACTIONS ───────────────────
    def on_apply_hotkeys(self):
        """Validate and apply new hotkeys (requires password)."""
        pw = self.hotkey_password_entry.get()

        if not pw:
            self.hotkey_status_label.config(
                text="⚠️ Βάλε κωδικό πρώτα",
                fg="#e74c3c"
            )
            return

        if not check_password(pw):
            self.hotkey_status_label.config(
                text="❌ Λάθος κωδικός",
                fg="#e74c3c"
            )
            self.hotkey_password_entry.delete(0, tk.END)
            return

        new_hotkeys = {}
        for key, var in self.hotkey_vars.items():
            text = var.get().strip()
            if not text:
                self.hotkey_status_label.config(text=f"❌ {key}: κενό", fg="#e74c3c")
                return
            parsed = parse_hotkey(text)
            if parsed is None:
                self.hotkey_status_label.config(
                    text=f"❌ {key}: λάθος μορφή '{text}'",
                    fg="#e74c3c"
                )
                return
            new_hotkeys[key] = text

        seen = {}
        for key, text in new_hotkeys.items():
            normalized = text.upper().replace(" ", "")
            if normalized in seen:
                self.hotkey_status_label.config(
                    text=f"❌ Σύγκρουση: {key} και {seen[normalized]} χρησιμοποιούν και τα δύο '{text}'",
                    fg="#e74c3c"
                )
                return
            seen[normalized] = key

        with STATE_LOCK:
            STATE["hotkeys"] = new_hotkeys
            tid = STATE.get("hotkey_thread_id")

        if tid:
            user32.PostThreadMessageW(tid, WM_APP_REREGISTER, 0, 0)
            self.hotkey_status_label.config(
                text="✅ Hotkeys εφαρμόστηκαν — επανεγγραφή...",
                fg="#27ae60"
            )
        else:
            self.hotkey_status_label.config(
                text="⚠️ Το thread των hotkeys δεν είναι έτοιμο",
                fg="#e67e22"
            )

        save_hotkeys_to_file(new_hotkeys)
        self.hotkey_password_entry.delete(0, tk.END)
        log(f"Hotkeys εφαρμόστηκαν: {new_hotkeys}")

    def on_reset_hotkeys(self):
        for key, var in self.hotkey_vars.items():
            var.set(DEFAULT_HOTKEYS[key])
        self.hotkey_status_label.config(
            text="Τα defaults φορτώθηκαν — πάτα Εφαρμογή (με κωδικό) για ενεργοποίηση",
            fg="#3498db"
        )

    def set_typing(self, value):
        with STATE_LOCK:
            STATE["typing"] = value
        log(f"⌨️  πληκτρολόγηση = {value}", verbose_only=True)

    def toggle(self):
        if self.root.state() == "withdrawn":
            self.show()
            log("👁️  GUI εμφανίστηκε", verbose_only=True)
        else:
            self.root.withdraw()
            log("🙈 GUI κρύφτηκε", verbose_only=True)

    def update_display(self):
        with STATE_LOCK:
            running = STATE["running"]
            paused = STATE["paused"]
            minimized = STATE["minimized"]
            last_check = STATE["last_check"]
            last_timer = STATE["last_timer"]
            idle = STATE["idle"]
            gave_up = STATE["gave_up"]

        if not running:
            self.status_label.config(text="⏹️ Σταματημένο", fg="#888")
        elif paused:
            self.status_label.config(text="⏸️ Σε παύση", fg="#f39c12")
        elif gave_up:
            self.status_label.config(text="⚠️ Minimized (minimize only)", fg="#e74c3c")
        elif minimized:
            self.status_label.config(text="⚠️ Ελαχιστοποιημένο", fg="#e74c3c")
        else:
            self.status_label.config(text="✅ Σε λειτουργία", fg="#27ae60")

        self.last_check_label.config(text=last_check or "—")
        self.timer_label.config(text=last_timer or "—")
        self.idle_label.config(text=f"{idle:.1f}s / {STALE_LIMIT_SEC}s")

        if minimized and not self._warning_visible:
            self.warning_frame.pack(fill="x", pady=10)
            self._warning_visible = True
        elif not minimized and self._warning_visible:
            self.warning_frame.pack_forget()
            self._warning_visible = False

        self.root.after(200, self.update_display)

    def on_pause(self):
        pw = self.password_entry.get()

        if not pw:
            self.action_label.config(text="⚠️ Βάλε κωδικό πρώτα", fg="#e74c3c")
            self.password_entry.focus_set()
            return

        if not check_password(pw):
            self.action_label.config(text="❌ Λάθος κωδικός", fg="#e74c3c")
            self.password_entry.focus_set()
            return

        with STATE_LOCK:
            STATE["paused"] = True

        log("⏸️ ΠΑΥΣΗ — ο watchdog σταμάτησε", verbose_only=True)
        self.action_label.config(
            text="⏸️ Σε παύση — ο watchdog σταμάτησε. Μπορείς να πατήσεις Επανεκκίνηση ή Κλείσιμο.",
            fg="#f39c12"
        )
        self.status_label.config(text="⏸️ Σε παύση", fg="#f39c12")

    def on_restart(self):
        pw = self.password_entry.get()

        if not pw:
            self.action_label.config(text="⚠️ Βάλε κωδικό πρώτα", fg="#e74c3c")
            self.password_entry.focus_set()
            return

        if not check_password(pw):
            self.action_label.config(text="❌ Λάθος κωδικός", fg="#e74c3c")
            self.password_entry.focus_set()
            return

        log("🔄 ΕΠΑΝΕΚΚΙΝΗΣΗ — κλείσιμο GUI και επανεκκίνηση")
        with STATE_LOCK:
            STATE["running"] = False

        self.root.destroy()

        python_exe = sys.executable
        script_path = os.path.abspath(sys.argv[0])
        if python_exe.endswith("python.exe"):
            pythonw = python_exe[:-4] + "w.exe"
            if os.path.exists(pythonw):
                python_exe = pythonw
        subprocess.Popen([python_exe, script_path],
                         creationflags=subprocess.CREATE_NO_WINDOW)

    def on_close_program(self):
        pw = self.password_entry.get()

        if not pw:
            self.action_label.config(text="⚠️ Βάλε κωδικό πρώτα", fg="#e74c3c")
            self.password_entry.focus_set()
            return

        if not check_password(pw):
            self.action_label.config(text="❌ Λάθος κωδικός", fg="#e74c3c")
            self.password_entry.focus_set()
            return

        log("⏹️ ΚΛΕΙΣΙΜΟ — το πρόγραμμα τερματίζει")
        with STATE_LOCK:
            STATE["running"] = False

        self.root.destroy()

    def on_close_click(self):
        self.action_label.config(
            text="⚠️ Το πρόγραμμα δεν κλείνει με το X. Βάλε κωδικό και πάτα 'Κλείσιμο'.",
            fg="#e74c3c"
        )

    def show(self):
        self.root.deiconify()
        self.root.lift()
        self.root.focus_force()


# ────────────────────────────── HOTKEY LOOP ────────────────────────────
def hotkey_loop(gui_ref):
    """Register hotkeys AND wait for WM_HOTKEY messages. MUST run in one thread."""
    tid = kernel32.GetCurrentThreadId()
    with STATE_LOCK:
        STATE["hotkey_thread_id"] = tid
    log(f"Thread id hotkeys = {tid}")

    # Create message queue (required for PostThreadMessage)
    msg = wt.MSG()
    user32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 0)

    # Register hotkeys in THIS thread
    register_all_hotkeys()

    try:
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
            if msg.message == WM_HOTKEY:
                hid = msg.wParam
                with STATE_LOCK:
                    ids = dict(STATE["hotkey_ids"])

                if hid == ids.get("toggle_gui"):
                    log("🔥 HOTKEY εμφάνιση GUI", verbose_only=True)
                    if gui_ref[0]:
                        gui_ref[0].root.after(0, gui_ref[0].toggle)
                elif hid == ids.get("manual_reset"):
                    log("🔥 HOTKEY χειροκίνητο reset", verbose_only=True)
                    trigger_reset()
                elif hid == ids.get("verbose_mode"):
                    with STATE_LOCK:
                        STATE["verbose_mode"] = not STATE.get("verbose_mode", False)
                        new_val = STATE["verbose_mode"]
                    log(f"🔊 Λεπτομερή logs = {new_val}")
            elif msg.message == WM_APP_REREGISTER:
                log("🔄 Επανεγγραφή hotkeys...")
                register_all_hotkeys()
    finally:
        for name, hid in list(STATE["hotkey_ids"].items()):
            try:
                user32.UnregisterHotKey(None, hid)
            except Exception:
                pass


# ────────────────────────────── MAIN ───────────────────────────────────
def main():
    log("═" * 60)
    log(f"BREAK TIMER WATCHDOG — {'TEST MODE (.py)' if VERBOSE else 'PRODUCTION (.pyw)'}")
    log(f"LOG_FILE = {LOG_FILE}")
    log(f"HOTKEYS_FILE = {HOTKEYS_FILE}")
    log(f"PASSWORD_FILE = {PASSWORD_FILE}")
    log(f"ENABLE_LOG_FILE = {ENABLE_LOG_FILE}")
    log("═" * 60)

    loaded = load_hotkeys_from_file()
    with STATE_LOCK:
        STATE["hotkeys"] = loaded

    # Start watchdog thread
    threading.Thread(target=watchdog_loop, daemon=True).start()

    # Build GUI
    root = tk.Tk()
    app = WatchdogGUI(root)
    gui_ref = [app]

    # Start hotkey thread (registers + listens)
    threading.Thread(target=hotkey_loop, args=(gui_ref,), daemon=True).start()

    def check_show_gui():
        with STATE_LOCK:
            show = STATE["show_gui"]
        if show:
            app.show()
            with STATE_LOCK:
                STATE["show_gui"] = False
        root.after(200, check_show_gui)

    root.after(200, check_show_gui)
    root.withdraw()

    try:
        root.mainloop()
    except KeyboardInterrupt:
        log("Ctrl+C — τερματισμός")
    finally:
        with STATE_LOCK:
            STATE["running"] = False


if __name__ == "__main__":
    main()