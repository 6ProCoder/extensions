"""
watchdog.py / .pyw — Break Timer Watchdog with GUI (LITE) v5.5

Hotkeys (default, configurable via GUI):
- Ctrl+Alt+Shift+Q → toggle GUI (show/hide)
- Ctrl+Alt+Shift+R → manual reset
- Ctrl+Alt+Shift+O → toggle verbose mode (detailed logs on/off)

LOGIC (STRICT):
- Checks ONLY the selected browsers.
- If selected browser is running and no timer window found → RESET #1 → RESET #2 → MINIMIZE (once) → GUI
- If timer recovers → gave_up = False (cycle restarts)
- GUI stays OPEN after minimize
- 3 buttons: Pause/Resume, Restart, Close
- NO messagebox — only status label color changes (except Delete Stats confirmation)
- Password REMAINS in field after Pause
- Watchdog PAUSES while typing password (focus on password_entry)
- If NO browser running → do nothing
- Logs written to watchdog.log ONLY if ENABLE_LOG_FILE = True

SECURITY:
- Password is stored as SHA-256 hash (never plain text)
- Password hash is loaded from password.hash (created by setup.py)

NEW in v5.0:
- Anti-Tamper: instant minimize when browser shows chrome://extensions page
- Clock Tamper Check: detects manual system clock changes (>2min jump)
- Stats Tab: detailed stats (uptime, minimizes, resets, extensions blocks, clock tampers)
  shown ONLY when Paused, replacing the warning box. Includes Delete Stats button.
- Stats persisted to watchdog_stats.json (UTF-8 without BOM)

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
from tkinter import ttk, messagebox

# ────────────────────────────── TEST vs PRODUCTION ─────────────────────
IS_PYW = sys.argv[0].lower().endswith(".pyw") or sys.argv[0].lower().endswith(".exe")
VERBOSE = not IS_PYW

# ────────────────────────────── PATHS ──────────────────────────────────
if getattr(sys, 'frozen', False):
    SCRIPT_DIR = os.path.dirname(sys.executable)
else:
    SCRIPT_DIR = os.path.dirname(os.path.abspath(sys.argv[0]))

LOG_FILE = os.path.join(SCRIPT_DIR, "watchdog.log")
HOTKEYS_FILE = os.path.join(SCRIPT_DIR, "hotkeys.json")
PASSWORD_FILE = os.path.join(SCRIPT_DIR, "password.hash")
SETTINGS_FILE = os.path.join(SCRIPT_DIR, "settings.json")
STATS_FILE = os.path.join(SCRIPT_DIR, "watchdog_stats.json")
BLOCKS_FILE = os.path.join(SCRIPT_DIR, "watchdog_blocks.json")

# ────────────────────────────── LOG SWITCH ─────────────────────────────
ENABLE_LOG_FILE = False

# ────────────────────────────── SETTINGS ───────────────────────────────
if VERBOSE:
    CHECK_INTERVAL_SEC = 1
    STALE_LIMIT_SEC = 10
    RESET_COOLDOWN_SEC = 5
else:
    CHECK_INTERVAL_SEC = 2
    STALE_LIMIT_SEC = 30
    RESET_COOLDOWN_SEC = 20

RESET_ATTEMPTS_MAX = 2

# Clock tamper thresholds (seconds)
CLOCK_TAMPER_THRESHOLD_SEC = 120     # >2min jump = suspicious
CLOCK_SLEEP_THRESHOLD_SEC = 600      # >10min = likely sleep, ignore

# ────────────────────────────── PASSWORD ───────────────────────────────
DEFAULT_PASSWORD_HASH = hashlib.sha256("12321".encode()).hexdigest()
USING_DEFAULT_PASSWORD = False

def _log_early(msg: str) -> None:
    """Log helper usable before `log()` is defined / STATE exists."""
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    if VERBOSE:
        print(line, flush=True)
    if ENABLE_LOG_FILE:
        try:
            with open(LOG_FILE, "a", encoding="utf-8") as f:
                f.write(line + "\n")
        except Exception:
            pass

def load_password_hash() -> str:
    global USING_DEFAULT_PASSWORD
    if os.path.exists(PASSWORD_FILE):
        try:
            with open(PASSWORD_FILE, "r", encoding="utf-8") as f:
                h = f.read().strip()
            if len(h) == 64:
                USING_DEFAULT_PASSWORD = False
                return h
            _log_early(f"⚠️ password.hash has invalid length ({len(h)}), using default")
        except Exception as e:
            _log_early(f"⚠️ Could not read password.hash: {e}")
    USING_DEFAULT_PASSWORD = True
    return DEFAULT_PASSWORD_HASH

PASSWORD_HASH = load_password_hash()

# ────────────────────────────── DEFAULT HOTKEYS ────────────────────────
DEFAULT_HOTKEYS = {
    "toggle_gui": "Ctrl+Alt+Shift+Q",
    "manual_reset": "Ctrl+Alt+Shift+R",
    "verbose_mode": "Ctrl+Alt+Shift+O",
    "reset_hotkey": "Ctrl+Shift+9",
    "close_tab_hotkey": "Ctrl+W",
}

# ────────────────────────────── DEFAULT SETTINGS (Browsers) ────────────
DEFAULT_BROWSERS = {
    "chrome.exe": False,
    "msedge.exe": False,
    "brave.exe": False,
    "opera.exe": False,
    "vivaldi.exe": False,
    "chromium.exe": False,
    "yandex.exe": False,
    "iron.exe": False,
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
    if not text:
        return None
    parts = [p.strip().upper() for p in text.split("+")]
    mods = 0
    vk = None
    for p in parts:
        if p in ("CTRL", "CONTROL"):
            mods |= MOD_CONTROL
        elif p == "ALT":
            mods |= MOD_ALT
        elif p == "SHIFT":
            mods |= MOD_SHIFT
        elif p in ("WIN", "WINDOWS"):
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
user32.GetMessageW.argtypes = [ctypes.POINTER(wt.MSG), wt.HWND, wt.UINT, wt.UINT]
user32.GetMessageW.restype = wt.BOOL
user32.AttachThreadInput.argtypes = [wt.DWORD, wt.DWORD, wt.BOOL]
user32.GetWindowThreadProcessId.restype = wt.DWORD
user32.BringWindowToTop.argtypes = [wt.HWND]
user32.SetFocus.argtypes = [wt.HWND]
user32.IsIconic.argtypes = [wt.HWND]
user32.IsIconic.restype = wt.BOOL
user32.GetWindowRect.argtypes = [wt.HWND, ctypes.POINTER(wt.RECT)]
user32.GetWindowRect.restype = wt.BOOL

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
kernel32.OpenProcess.restype = wt.HANDLE
kernel32.OpenProcess.argtypes = [wt.DWORD, wt.BOOL, wt.DWORD]
kernel32.CloseHandle.argtypes = [wt.HANDLE]
kernel32.QueryFullProcessImageNameW.argtypes = [
    wt.HANDLE, wt.DWORD, wt.LPWSTR, ctypes.POINTER(wt.DWORD)
]
kernel32.GetCurrentThreadId.restype = wt.DWORD
kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, wt.BOOL, wt.LPCWSTR]
kernel32.CreateMutexW.restype = wt.HANDLE
kernel32.GetLastError.restype = wt.DWORD

SW_MINIMIZE = 6
SW_SHOW = 5
ERROR_ALREADY_EXISTS = 183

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
    "hotkey_thread_id": 0,
    "browsers": dict(DEFAULT_BROWSERS),
    "extensions_block_active": False,
    "blocks": [],
    "preview_mode": False,
    "block_overlay_hwnd": 0,
    "extensions_action": "close",   # "close" | "block"
}

STATE_LOCK = threading.Lock()
HOTKEY_READY = threading.Event()
MUTEX_HANDLE = None

# ────────────────────────────── STATS ──────────────────────────────────
STATS_LOCK = threading.Lock()

def _today_key() -> str:
    d = time.localtime()
    return f"{d.tm_year:04d}-{d.tm_mon:02d}-{d.tm_mday:02d}"

def _empty_stats() -> dict:
    return {
        "total": {
            "uptimeSeconds": 0,
            "minimizes": 0,
            "resets": 0,
            "extensionsBlocks": 0,
            "clockTampers": 0,
        },
        "today": {
            "date": _today_key(),
            "uptimeSeconds": 0,
            "minimizes": 0,
            "resets": 0,
            "extensionsBlocks": 0,
            "clockTampers": 0,
        },
    }

def load_stats() -> dict:
    if not os.path.exists(STATS_FILE):
        return _empty_stats()
    try:
        with open(STATS_FILE, "rb") as f:
            raw = f.read()
        if raw.startswith(b"\xef\xbb\xbf"):
            raw = raw[3:]
        data = json.loads(raw.decode("utf-8"))
        # Ensure structure
        if not isinstance(data, dict) or "total" not in data or "today" not in data:
            return _empty_stats()
        base = _empty_stats()
        for section in ("total", "today"):
            for k in base[section]:
                if k in data[section]:
                    base[section][k] = data[section][k]
        return base
    except Exception:
        return _empty_stats()

def save_stats(stats: dict) -> None:
    try:
        data = json.dumps(stats, indent=2, ensure_ascii=False)
        with open(STATS_FILE, "w", encoding="utf-8", newline="\n") as f:
            f.write(data)
    except Exception:
        pass

STATS = load_stats()

def stats_rollover_if_needed() -> None:
    today = _today_key()
    with STATS_LOCK:
        if STATS["today"].get("date") != today:
            STATS["today"] = {
                "date": today,
                "uptimeSeconds": 0,
                "minimizes": 0,
                "resets": 0,
                "extensionsBlocks": 0,
                "clockTampers": 0,
            }
            save_stats(STATS)

def stats_inc(field: str, amount: int = 1) -> None:
    stats_rollover_if_needed()
    with STATS_LOCK:
        STATS["total"][field] = STATS["total"].get(field, 0) + amount
        STATS["today"][field] = STATS["today"].get(field, 0) + amount
        save_stats(STATS)

def stats_reset_all() -> None:
    global STATS
    with STATS_LOCK:
        STATS = _empty_stats()
        save_stats(STATS)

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
        log(f"⚠️ Could not load hotkeys.json: {e}")
        return dict(DEFAULT_HOTKEYS)

def save_hotkeys_to_file(hotkeys: dict) -> None:
    try:
        with open(HOTKEYS_FILE, "w", encoding="utf-8") as f:
            json.dump(hotkeys, f, indent=2, ensure_ascii=False)
    except Exception as e:
        log(f"⚠️ Could not save hotkeys.json: {e}")

def load_settings_from_file() -> dict:
    if not os.path.exists(SETTINGS_FILE):
        return dict(DEFAULT_BROWSERS)
    try:
        with open(SETTINGS_FILE, "rb") as f:
            raw = f.read()
        if raw.startswith(b"\xef\xbb\xbf"):
            raw = raw[3:]
        text = raw.decode("utf-8")
        data = json.loads(text)
        result = dict(DEFAULT_BROWSERS)
        if "browsers" in data and isinstance(data["browsers"], dict):
            for k in DEFAULT_BROWSERS:
                if k in data["browsers"]:
                    result[k] = bool(data["browsers"][k])
        return result
    except Exception as e:
        log(f"⚠️ Could not load settings.json: {e}")
        return dict(DEFAULT_BROWSERS)

def save_settings_to_file(browsers: dict) -> None:
    try:
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump({"browsers": browsers}, f, indent=2, ensure_ascii=False)
    except Exception as e:
        log(f"⚠️ Could not save settings.json: {e}")

# ────────────────────────────── BLOCK ZONES ─────────────────────────────
VALID_ANCHORS = ("top-left", "top-right", "bottom-left", "bottom-right")

def _default_block() -> dict:
    return {
        "id": int(time.time() * 1000),
        "name": "Block",
        "anchor": "top-left",
        "offset_x": 0,
        "offset_y": 0,
        "width": 320,
        "height": 580,
        "enabled": True,
        "only_on_extensions": True
    }

def load_blocks_from_file() -> list:
    if not os.path.exists(BLOCKS_FILE):
        # Default block ώστε ο χρήστης να βλέπει αμέσως πώς λειτουργεί
        default_block = _default_block()
        default_block["name"] = "Block"
        with STATE_LOCK:
            STATE["extensions_action"] = "close"
        return [default_block]
    try:
        with open(BLOCKS_FILE, "rb") as f:
            raw = f.read()
        if raw.startswith(b"\xef\xbb\xbf"):
            raw = raw[3:]
        data = json.loads(raw.decode("utf-8"))
        if isinstance(data, dict) and isinstance(data.get("blocks"), list):
            blocks = data["blocks"]
        elif isinstance(data, list):
            blocks = data
        else:
            blocks = []

        # extensions_action (global)
        ea = "close"
        if isinstance(data, dict):
            ea_val = str(data.get("extensions_action", "close")).lower()
            if ea_val in ("close", "block", "none"):
                ea = ea_val
        with STATE_LOCK:
            STATE["extensions_action"] = ea

        result = []
        for b in blocks:
            if not isinstance(b, dict):
                continue
            nb = _default_block()
            nb["id"] = int(b.get("id", nb["id"]))
            nb["name"] = str(b.get("name", nb["name"]))[:60]
            anchor = str(b.get("anchor", nb["anchor"])).lower()
            nb["anchor"] = anchor if anchor in VALID_ANCHORS else "top-left"
            for k in ("offset_x", "offset_y", "width", "height"):
                try:
                    nb[k] = int(b.get(k, nb[k]))
                except Exception:
                    pass
            nb["width"] = max(1, nb["width"])
            nb["height"] = max(1, nb["height"])
            nb["enabled"] = bool(b.get("enabled", True))
            nb["only_on_extensions"] = bool(b.get("only_on_extensions", False))
            result.append(nb)
        return result
    except Exception as e:
        log(f"⚠️ Αδυναμία φόρτωσης του watchdog_blocks.json: {e}")
        with STATE_LOCK:
            STATE["extensions_action"] = "close"
        return []

def save_blocks_to_file(blocks: list) -> None:
    try:
        with STATE_LOCK:
            ea = STATE.get("extensions_action", "close")
        with open(BLOCKS_FILE, "w", encoding="utf-8", newline="\n") as f:
            json.dump(
                {"extensions_action": ea, "blocks": blocks},
                f, indent=2, ensure_ascii=False
            )
    except Exception as e:
        log(f"⚠️ Αδυναμία αποθήκευσης του watchdog_blocks.json: {e}")

def get_foreground_browser_hwnd():
    """Επιστρέφει HWND του foreground window αν είναι επιλεγμένος browser και ορατό,
    αλλιώς None."""
    fg = user32.GetForegroundWindow()
    if not fg:
        return None
    if not user32.IsWindowVisible(fg):
        return None
    pname = process_name_of_window(fg)
    if pname not in get_active_browsers():
        return None
    # Έλεγχος minimized: IsIconic
    if user32.IsIconic(fg):
        return None
    return fg

def find_any_visible_browser_hwnd():
    """Επιστρέφει HWND οποιουδήποτε ορατού, μη-minimized παραθύρου επιλεγμένου
    browser. Χρησιμοποιείται στο Live Preview όταν το foreground είναι το GUI του
    watchdog. Αν υπάρχουν πολλά, προτιμά το μεγαλύτερο (κύριο παράθυρο)."""
    best = [None]
    best_area = [0]
    active_browsers = get_active_browsers()

    def cb(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        if user32.IsIconic(hwnd):
            return True
        pname = process_name_of_window(hwnd)
        if pname not in active_browsers:
            return True
        # Αγνόησε βοηθητικά/κρυφά παράθυρα χωρίς τίτλο
        if user32.GetWindowTextLengthW(hwnd) == 0:
            return True
        rect = wt.RECT()
        if user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            area = max(0, rect.right - rect.left) * max(0, rect.bottom - rect.top)
            if area > best_area[0]:
                best_area[0] = area
                best[0] = hwnd
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return best[0]

def find_all_visible_browser_hwnds() -> list:
    """Επιστρέφει ΛΙΣΤΑ με ΟΛΑ τα ορατά, μη-minimized παράθυρα επιλεγμένων
    browsers (με μη-κενό τίτλο)."""
    result = []
    active_browsers = get_active_browsers()

    def cb(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        if user32.IsIconic(hwnd):
            return True
        pname = process_name_of_window(hwnd)
        if pname not in active_browsers:
            return True
        if user32.GetWindowTextLengthW(hwnd) == 0:
            return True
        result.append(hwnd)
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return result

def window_is_extensions(hwnd) -> bool:
    """True ΜΟΝΟ αν ο τίτλος του παραθύρου είναι σελίδα extensions/επεκτάσεις.
    Αυστηρός έλεγχος: η λέξη πρέπει να είναι στην αρχή ή στο τέλος του τίτλου,
    όχι οπουδήποτε (για να μην πιάνει κανονικές σελίδες που έχουν τη λέξη
    'Extensions' στον τίτλο τους π.χ. 'DeepSeek - Extensions')."""
    title = get_window_title(hwnd)
    if not title:
        return False
    low = title.strip().lower()
    # Τυπικοί τίτλοι: "Extensions", "Επεκτάσεις", "Extensions - Google Chrome",
    # "chrome://extensions", "Extensions - Opera", κ.λπ.
    # Δέξου αν η λέξη είναι στην αρχή ή στο τέλος (μετά από " - " ή " | ").
    for word in ("extensions", "επεκτάσεις"):
        if low == word:
            return True
        if low.startswith(word + " ") or low.startswith(word + " -") or low.startswith(word + " |"):
            return True
        if low.endswith(" " + word) or low.endswith(" - " + word) or low.endswith(" | " + word):
            return True
        if (" - " + word + " - ") in low or (" | " + word + " | ") in low:
            return True
    return False

def get_window_rect(hwnd):
    """Επιστρέφει (left, top, right, bottom) ή None."""
    try:
        rect = wt.RECT()
        if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            return None
        return (rect.left, rect.top, rect.right, rect.bottom)
    except Exception:
        return None

def compute_block_rect(block: dict, win_rect):
    """Υπολογίζει (x, y, w, h) του block.

    - _full=True (auto-block): 100% του παραθύρου (full black).
    - only_on_extensions=True (κανονικό block): 90% ύψος, full πλάτος,
      αφήνει 10% κενό για να μπορείς να αλλάξεις καρτέλα.
    - otherwise: σταθερό width/height + anchor + offset.
    """
    left, top, right, bottom = win_rect
    win_w = max(0, right - left)
    win_h = max(0, bottom - top)
    ox = int(block.get("offset_x", 0))
    oy = int(block.get("offset_y", 0))
    anchor = block.get("anchor", "top-left")

    if block.get("_full", False):
        # Auto-block: 90% of window (leave top 10% exposed to switch tabs)
        SCALE = 0.90
        w = max(1, int(win_w))
        h = max(1, int(win_h * SCALE))
        x = left
        y = top + (win_h - h)  # stick to bottom → top 10% visible
        return (x, y, w, h)

    if block.get("only_on_extensions", False):
        # 90% ύψος, full πλάτος, κεντραρισμένο
        SCALE = 0.90
        w = max(1, int(win_w))
        h = max(1, int(win_h * SCALE))
        x = left + (win_w - w) // 2
        y = top + (win_h - h)
        return (x, y, w, h)

    # Σταθερό μέγεθος (όπως πριν)
    w = max(1, int(block.get("width", 100)))
    h = max(1, int(block.get("height", 100)))
    if anchor == "top-left":
        x = left + ox
        y = top + oy
    elif anchor == "top-right":
        x = right - w - ox
        y = top + oy
    elif anchor == "bottom-left":
        x = left + ox
        y = bottom - h - oy
    else:  # bottom-right
        x = right - w - ox
        y = bottom - h - oy
    return (x, y, w, h)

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

def get_active_browsers() -> set:
    with STATE_LOCK:
        return {p for p, enabled in STATE["browsers"].items() if enabled}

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
        active_browsers = get_active_browsers()
        for proc in active_browsers:
            if proc in running:
                return True
        return False
    except Exception:
        return False

TIMER_PATTERN = re.compile(r"([⏳🛑])\s+(\d{1,2}):(\d{2})\s+\|\s+Break Timer")
STOPPED_PATTERN = re.compile(r"⏸️\s+(?:Stopped|Σταματημένο)\s+\|\s+Break Timer")

def find_break_timer_window():
    result = (False, "", "")
    active_browsers = get_active_browsers()

    def cb(hwnd, _):
        nonlocal result
        if not user32.IsWindowVisible(hwnd):
            return True
        pname = process_name_of_window(hwnd)
        if pname not in active_browsers:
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
    active_browsers = get_active_browsers()

    def cb(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        pname = process_name_of_window(hwnd)
        if pname not in active_browsers:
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

def is_extensions_page_visible() -> bool:
    """Return True if any visible window of an active browser has
    a title containing 'Extensions' or 'Επεκτάσεις' (case-insensitive)."""
    found = [False]
    active_browsers = get_active_browsers()

    def cb(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        pname = process_name_of_window(hwnd)
        if pname not in active_browsers:
            return True
        title = get_window_title(hwnd)
        if not title:
            return True
        low = title.lower()
        if "extensions" in low or "επεκτάσεις" in low:
            found[0] = True
            return False
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return found[0]

def minimize_chromium_windows() -> int:
    count = 0
    active_browsers = get_active_browsers()

    def cb(hwnd, _):
        nonlocal count
        if not user32.IsWindowVisible(hwnd):
            return True
        cls = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, cls, 256)
        if cls.value != "Chrome_WidgetWin_1":
            return True
        if process_name_of_window(hwnd) in active_browsers:
            if user32.GetWindowTextLengthW(hwnd) > 0:
                user32.ShowWindow(hwnd, SW_MINIMIZE)
                count += 1
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return count

def send_reset_hotkey() -> bool:
    with STATE_LOCK:
        hotkey_text = STATE["hotkeys"].get("reset_hotkey", "Ctrl+Shift+9")

    parts = hotkey_text.split("+")
    sendkey_str = ""
    for p in parts:
        p = p.strip().upper()
        if p in ("CTRL", "CONTROL"):
            sendkey_str += "^"
        elif p == "ALT":
            sendkey_str += "%"
        elif p == "SHIFT":
            sendkey_str += "+"
        elif len(p) == 1:
            sendkey_str += p.lower()

    cmd = f"Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{sendkey_str}')"
    try:
        result = subprocess.run(
            ["powershell", "-NoProfile", "-Command", cmd],
            creationflags=subprocess.CREATE_NO_WINDOW,
            capture_output=True,
        )
        if result.returncode != 0:
            log(f"   ⚠️ PowerShell SendKeys failed (rc={result.returncode})", verbose_only=True)
            return False
        return True
    except Exception as e:
        log(f"   ⚠️ SendKeys exception: {e}", verbose_only=True)
        return False

def bring_browser_foreground() -> bool:
    fg = user32.GetForegroundWindow()
    if fg and process_name_of_window(fg) in get_active_browsers():
        log("   Browser already in foreground", verbose_only=True)
        return True

    target = wt.HWND(0)

    def cb(hwnd, _):
        nonlocal target
        if not user32.IsWindowVisible(hwnd):
            return True
        if process_name_of_window(hwnd) in get_active_browsers():
            target = hwnd
            return False
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    if target:
        pname = process_name_of_window(target)
        log(f"   Bringing forward: {pname}", verbose_only=True)
        try:
            cur_tid = kernel32.GetCurrentThreadId()
            target_tid = user32.GetWindowThreadProcessId(target, None)
            if target_tid and target_tid != cur_tid:
                user32.AttachThreadInput(cur_tid, target_tid, True)
                user32.BringWindowToTop(target)
                user32.SetForegroundWindow(target)
                user32.SetFocus(target)
                user32.AttachThreadInput(cur_tid, target_tid, False)
            else:
                user32.ShowWindow(target, SW_SHOW)
                user32.SetForegroundWindow(target)
        except Exception as e:
            log(f"   ⚠️ Foreground exception: {e}", verbose_only=True)
        time.sleep(0.25)
        return True
    log("   No browser window found", verbose_only=True)
    return False

def trigger_reset():
    log("   🔧 Sending reset hotkey...", verbose_only=True)
    if not bring_browser_foreground():
        log("   ⚠️ No browser for reset", verbose_only=True)
        return False
    if send_reset_hotkey():
        log("   Reset hotkey sent", verbose_only=True)
        stats_inc("resets", 1)
        return True
    return False

def close_extensions_tab() -> bool:
    """Close the currently focused tab (assumed to be the Extensions page)
    by sending the configurable close_tab_hotkey. Does NOT minimize the
    browser and does NOT trigger the warning frame."""
    log("   🔧 Closing Extensions tab via hotkey...", verbose_only=True)
    if not bring_browser_foreground():
        log("   ⚠️ No browser to close tab", verbose_only=True)
        return False

    with STATE_LOCK:
        hotkey_text = STATE["hotkeys"].get("close_tab_hotkey", "Ctrl+W")

    parts = hotkey_text.split("+")
    sendkey_str = ""
    for p in parts:
        p = p.strip().upper()
        if p in ("CTRL", "CONTROL"):
            sendkey_str += "^"
        elif p == "ALT":
            sendkey_str += "%"
        elif p == "SHIFT":
            sendkey_str += "+"
        elif len(p) == 1:
            sendkey_str += p.lower()

    cmd = f"Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{sendkey_str}')"
    try:
        result = subprocess.run(
            ["powershell", "-NoProfile", "-Command", cmd],
            creationflags=subprocess.CREATE_NO_WINDOW,
            capture_output=True,
        )
        if result.returncode != 0:
            log(f"   ⚠️ PowerShell SendKeys failed (rc={result.returncode})", verbose_only=True)
            return False
        log("   Close-tab hotkey sent", verbose_only=True)
        stats_inc("extensionsBlocks", 1)
        return True
    except Exception as e:
        log(f"   ⚠️ SendKeys exception: {e}", verbose_only=True)
        return False

# ────────────────────────────── BLOCK OVERLAY MANAGER ──────────────────
class BlockOverlayManager:
    """Διαχειρίζεται τα tkinter.Toplevel παράθυρα των Block Zones.
    Πρέπει να καλείται ΜΟΝΟ από το main thread (tkinter)."""

    def __init__(self, root):
        self.root = root
        self.windows = []          # λίστα από tk.Toplevel
        self._visible = False
        self._last_hwnd = 0
        self._preview_mode = False
        self._blocks_snapshot = []
        self._alive = True
        self._pending_tasks = []   # tasks computed by background thread
        self._tasks_lock = threading.Lock()
        self._bg_alive = True

    def _ensure_pool(self, count: int):
        # Drop any destroyed/destroyed-anyway windows so we recreate them
        alive = []
        for w in self.windows:
            try:
                if w.winfo_exists():
                    alive.append(w)
            except Exception:
                pass
        self.windows = alive
        while len(self.windows) < count:
            win = tk.Toplevel(self.root)
            win.overrideredirect(True)
            win.attributes("-topmost", True)
            try:
                win.attributes("-alpha", 1.0)
            except Exception:
                pass
            win.configure(bg="black")
            # Prevent manual closing (X button / WM close)
            try:
                win.protocol("WM_DELETE_WINDOW", lambda: None)
            except Exception:
                pass
            # Prevent Alt+F4 from closing the overlay
            def _block_alt_f4(event=None):
                return "break"
            try:
                win.bind("<Alt-F4>", _block_alt_f4)
                win.bind("<Alt-F4>", _block_alt_f4, add="+")
                win.bind("<Escape>", _block_alt_f4)
            except Exception:
                pass
            win.withdraw()
            self.windows.append(win)

    def _hide_all(self):
        for w in self.windows:
            try:
                w.withdraw()
            except Exception:
                pass
        self._visible = False

    def _apply_block_to_window(self, win, block, rect, preview: bool):
        x, y, w, h = rect
        try:
            win.geometry(f"{w}x{h}+{x}+{y}")
            # Ensure watchdog GUI stays above overlay windows when visible
            try:
                if self.root.state() != "withdrawn" and self.root.winfo_viewable():
                    win.attributes("-topmost", False)
                    self.root.lift()
                    self.root.attributes("-topmost", True)
                else:
                    win.attributes("-topmost", True)
            except Exception:
                pass
            if preview:
                # Ημιδιαφανές χρωματιστό πλαίσιο
                win.configure(bg="#c0392b")
                try:
                    win.attributes("-alpha", 0.45)
                except Exception:
                    pass
                # Καθαρισμός παιδιών
                for c in win.winfo_children():
                    c.destroy()
                tk.Label(
                    win, text=block.get("name", "Block"),
                    bg="#c0392b", fg="white",
                    font=("Segoe UI", 9, "bold")
                ).pack(expand=True)
            else:
                # Κανονική λειτουργία: μαύρο, αδιαφανές, χωρίς κείμενο
                win.configure(bg="black")
                try:
                    win.attributes("-alpha", 1.0)
                except Exception:
                    pass
                for c in win.winfo_children():
                    c.destroy()
            win.deiconify()
            # Re-apply topmost based on GUI visibility
            try:
                if self.root.state() != "withdrawn" and self.root.winfo_viewable():
                    win.attributes("-topmost", False)
                    self.root.lift()
                else:
                    win.attributes("-topmost", True)
            except Exception:
                win.attributes("-topmost", True)
        except Exception:
            pass

    def update(self):
        """Καλείται περιοδικά από το main loop. Εμφανίζει/κρύβει με βάση τα tasks
        που υπολογίζει το background thread — έτσι δεν κολλάει αν το GUI σέρνεται."""
        if not self._alive:
            return
        try:
            with STATE_LOCK:
                preview = STATE.get("preview_mode", False)
                blocks = [dict(b) for b in STATE.get("blocks", [])]

            self._preview_mode = preview
            self._blocks_snapshot = blocks

            with self._tasks_lock:
                tasks = list(self._pending_tasks)

            if not tasks:
                if self._visible:
                    self._hide_all()
                self._last_hwnd = 0
                return

            if not tasks:
                self._hide_all()
                return

            self._ensure_pool(len(tasks))

            for i, (blk, rect) in enumerate(tasks):
                try:
                    if not self.windows[i].winfo_exists():
                        # Window was closed/destroyed → recreate
                        self.windows.pop(i)
                        self._ensure_pool(len(tasks))
                except Exception:
                    pass
                self._apply_block_to_window(self.windows[i], blk, rect, preview)

            # Κρύψε τυχόν περισσευούμενα
            for j in range(len(tasks), len(self.windows)):
                try:
                    self.windows[j].withdraw()
                except Exception:
                    pass

            self._visible = True
            self._last_hwnd = targets[0] if targets else 0
        except Exception as e:
            log(f"BlockOverlayManager error: {e}", verbose_only=True)

    def schedule(self):
        if not self._alive:
            return
        self.update()
        # Keep watchdog GUI above overlays when visible
        try:
            if self.root.state() != "withdrawn" and self.root.winfo_viewable():
                self.root.lift()
        except Exception:
            pass
        try:
            self.root.after(20, self.schedule)
        except Exception:
            self._alive = False

    def start_bg_thread(self):
        """Background daemon thread: computes block tasks even if GUI thread stalls."""
        def _loop():
            while self._bg_alive:
                try:
                    with STATE_LOCK:
                        running = STATE["running"]
                        paused = STATE["paused"]
                        preview = STATE.get("preview_mode", False)
                        blocks = [dict(b) for b in STATE.get("blocks", [])]
                        ext_action = STATE.get("extensions_action", "close")

                    targets = []
                    if running and not paused and blocks:
                        targets = find_all_visible_browser_hwnds()
                    elif running and paused and preview and blocks:
                        targets = find_all_visible_browser_hwnds()

                    tasks = []
                    if targets:
                        active = [b for b in blocks if (b.get("enabled", True) or preview)]
                        has_ext_block = any(
                            b.get("only_on_extensions", False) and b.get("enabled", True)
                            for b in active
                        )
                        if ext_action == "block" and not has_ext_block:
                            active = active + [{
                                "_auto": True,
                                "_full": True,
                                "name": "Extensions block",
                                "anchor": "bottom-left",
                                "offset_x": 0,
                                "offset_y": 0,
                                "width": 100,
                                "height": 100,
                                "enabled": True,
                                "only_on_extensions": True,
                            }]
                        for hwnd in targets:
                            win_rect = get_window_rect(hwnd)
                            if not win_rect:
                                continue
                            is_ext = window_is_extensions(hwnd)
                            for blk in active:
                                if blk.get("only_on_extensions", False) and not preview and not is_ext:
                                    continue
                                rect = compute_block_rect(blk, win_rect)
                                tasks.append((blk, rect))

                    with self._tasks_lock:
                        self._pending_tasks = tasks
                except Exception as e:
                    log(f"BlockOverlayManager bg error: {e}", verbose_only=True)
                time.sleep(0.02)

        t = threading.Thread(target=_loop, daemon=True)
        t.start()

# ────────────────────────────── HOTKEY REGISTRATION ────────────────────
def register_all_hotkeys() -> dict:
    results = {}
    for name, hid in list(STATE["hotkey_ids"].items()):
        try:
            user32.UnregisterHotKey(None, hid)
        except Exception:
            pass
    STATE["hotkey_ids"] = {}

    with STATE_LOCK:
        hotkeys = dict(STATE["hotkeys"])

    next_id = 100
    for name, hk_text in hotkeys.items():
        if name in ("reset_hotkey", "close_tab_hotkey"):
            continue
        parsed = parse_hotkey(hk_text)
        if parsed is None:
            results[name] = False
            log(f"⚠️ Invalid hotkey '{name}': {hk_text}")
            continue
        mods, vk = parsed
        hid = next_id
        next_id += 1
        ok = user32.RegisterHotKey(None, hid, mods, vk)
        if ok:
            STATE["hotkey_ids"][name] = hid
            results[name] = True
            log(f"Hotkey {name} = {hk_text} registered (id={hid})")
        else:
            results[name] = False
            log(f"⚠️ Failed to register {name} = {hk_text} (conflict?)")

    return results

# ────────────────────────────── WATCHDOG THREAD ────────────────────────
def watchdog_loop():
    log("═" * 60)
    log(f"WATCHDOG START — {'TEST MODE' if VERBOSE else 'PRODUCTION'}")
    log("═" * 60)

    last_timer_str = ""
    last_change_wall = time.time()
    reset_attempts = 0
    last_reset_time = 0.0
    in_reset_mode = False
    tick_count = 0

    # Clock tamper tracking
    last_monotonic = time.monotonic()
    last_wall = time.time()

    while True:
        with STATE_LOCK:
            if not STATE["running"]:
                log("WATCHDOG STOP — running=False")
                break
            paused = STATE["paused"]
            typing = STATE["typing"]

        # Clock tamper check (always, even when paused/typing)
        now_mono = time.monotonic()
        now_wall = time.time()
        delta_mono = now_mono - last_monotonic
        delta_wall = now_wall - last_wall
        last_monotonic = now_mono
        last_wall = now_wall

        diff = abs(delta_wall - delta_mono)
        if CLOCK_TAMPER_THRESHOLD_SEC < diff < CLOCK_SLEEP_THRESHOLD_SEC:
            log(f"🚨 Clock tamper detected! wall={delta_wall:.1f}s mono={delta_mono:.1f}s diff={diff:.1f}s")
            stats_inc("clockTampers", 1)
            n = minimize_chromium_windows()
            log(f"   Minimized {n} window(s) due to clock tamper")
            with STATE_LOCK:
                STATE["minimized"] = True
                STATE["show_gui"] = True
            last_monotonic = time.monotonic()
            last_wall = time.time()

        # Uptime accumulation
        stats_rollover_if_needed()
        with STATS_LOCK:
            STATS["total"]["uptimeSeconds"] = STATS["total"].get("uptimeSeconds", 0) + CHECK_INTERVAL_SEC
            STATS["today"]["uptimeSeconds"] = STATS["today"].get("uptimeSeconds", 0) + CHECK_INTERVAL_SEC

        if paused:
            time.sleep(CHECK_INTERVAL_SEC)
            continue

        if typing:
            if VERBOSE and tick_count % 20 == 0:
                log("⌨️  User typing password — watchdog paused", verbose_only=True)
            tick_count += 1
            time.sleep(CHECK_INTERVAL_SEC)
            continue

        tick_count += 1
        try:
            now = time.time()

            # Step 1: check if a selected browser is running
            if not is_any_browser_process_running():
                with STATE_LOCK:
                    STATE["last_timer"] = "(browser closed)"
                    STATE["idle"] = 0
                    STATE["minimized"] = False
                    STATE["gave_up"] = False
                    STATE["extensions_block_active"] = False
                reset_attempts = 0
                in_reset_mode = False
                last_change_wall = now
                log("🚫 No browser running — skipping", verbose_only=True)
                time.sleep(CHECK_INTERVAL_SEC)
                continue

            # Step 1.5: Anti-Tamper — Extensions page visible
            if is_extensions_page_visible():
                with STATE_LOCK:
                    already = STATE.get("extensions_block_active", False)
                    ext_action = STATE.get("extensions_action", "close")
                if ext_action == "none":
                    # None mode: do nothing (leave page untouched)
                    if not already:
                        log("🚨 Extensions page detected — NONE mode (no action)")
                        with STATE_LOCK:
                            STATE["extensions_block_active"] = True
                    time.sleep(CHECK_INTERVAL_SEC)
                    continue
                elif ext_action == "block":
                    # Block mode: does NOT close the tab; the block (only_on_extensions)
                    # already covers the page via BlockOverlayManager
                    if not already:
                        log("🚨 Extensions page detected — BLOCK mode (no close)")
                        with STATE_LOCK:
                            STATE["extensions_block_active"] = True
                    time.sleep(CHECK_INTERVAL_SEC)
                    continue
                else:
                    # Close mode (default): closes the tab
                    if not already:
                        log("🚨 Extensions page detected — closing tab (anti-tamper)")
                        with STATE_LOCK:
                            STATE["extensions_block_active"] = True
                        close_extensions_tab()
                    time.sleep(CHECK_INTERVAL_SEC)
                    continue
            else:
                with STATE_LOCK:
                    if STATE.get("extensions_block_active", False):
                        STATE["extensions_block_active"] = False

            # Step 2: check if extension is "Stopped"
            if is_stopped_window():
                with STATE_LOCK:
                    STATE["last_timer"] = "⏸️ Stopped"
                    STATE["idle"] = 0
                    STATE["gave_up"] = False
                reset_attempts = 0
                in_reset_mode = False
                last_change_wall = now
                log("⏸️  Extension in 'Stopped' state — ignoring", verbose_only=True)
                time.sleep(CHECK_INTERVAL_SEC)
                continue

            # Step 3: search for the timer window
            found, timer_str, _ = find_break_timer_window()

            with STATE_LOCK:
                STATE["last_check"] = time.strftime("%H:%M:%S")

            if found:
                if timer_str != last_timer_str:
                    delta = now - last_change_wall
                    last_timer_str = timer_str
                    last_change_wall = now
                    if in_reset_mode:
                        log("   ✅ Recovered after reset!")
                    in_reset_mode = False
                    reset_attempts = 0
                    with STATE_LOCK:
                        STATE["last_timer"] = timer_str
                        STATE["idle"] = 0
                        STATE["in_reset_mode"] = False
                        STATE["reset_attempts"] = 0
                        STATE["minimized"] = False
                        STATE["gave_up"] = False
                    log(f"✅ Timer: {timer_str}  (was {delta:.1f}s)", verbose_only=True)
                else:
                    idle = now - last_change_wall
                    with STATE_LOCK:
                        STATE["last_timer"] = timer_str
                        STATE["idle"] = idle

                    log(f"⏸️  Timer unchanged: {timer_str}  idle={idle:.1f}s / {STALE_LIMIT_SEC}s", verbose_only=True)

                    if idle >= STALE_LIMIT_SEC:
                        if STATE.get("gave_up", False):
                            log(f"⚠️ gave_up=True → MINIMIZE (no reset)")
                            n = minimize_chromium_windows()
                            log(f"   Minimized {n} window(s)")
                            if n > 0:
                                stats_inc("minimizes", 1)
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
                            log(f"🔧 idle={idle:.1f}s → RESET #1/{RESET_ATTEMPTS_MAX}")
                            trigger_reset()
                        else:
                            since_reset = now - last_reset_time
                            if since_reset >= RESET_COOLDOWN_SEC:
                                if reset_attempts < RESET_ATTEMPTS_MAX:
                                    reset_attempts += 1
                                    last_reset_time = now
                                    with STATE_LOCK:
                                        STATE["reset_attempts"] = reset_attempts
                                    log(f"🔧 Still frozen → RESET #{reset_attempts}")
                                    trigger_reset()
                                else:
                                    log(f"⚠️ Failed after resets → MINIMIZE + GUI")
                                    n = minimize_chromium_windows()
                                    log(f"   Minimized {n} window(s)")
                                    if n > 0:
                                        stats_inc("minimizes", 1)
                                    with STATE_LOCK:
                                        STATE["minimized"] = True
                                        STATE["show_gui"] = True
                                        STATE["in_reset_mode"] = False
                                        STATE["reset_attempts"] = 0
                                        STATE["gave_up"] = True
                                    in_reset_mode = False
                                    reset_attempts = 0
                                    last_change_wall = now
            else:
                idle = now - last_change_wall
                with STATE_LOCK:
                    STATE["last_timer"] = "(not found)"
                    STATE["idle"] = idle

                log(f"❌ Break Timer window not found  idle={idle:.1f}s / {STALE_LIMIT_SEC}s", verbose_only=True)

                if idle >= STALE_LIMIT_SEC:
                    if STATE.get("gave_up", False):
                        log(f"⚠️ gave_up=True → MINIMIZE (no reset)")
                        n = minimize_chromium_windows()
                        log(f"   Minimized {n} window(s)")
                        if n > 0:
                            stats_inc("minimizes", 1)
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
                        log(f"🔧 Window not found → RESET #1")
                        trigger_reset()
                    else:
                        since_reset = now - last_reset_time
                        if since_reset >= RESET_COOLDOWN_SEC:
                            if reset_attempts < RESET_ATTEMPTS_MAX:
                                reset_attempts += 1
                                last_reset_time = now
                                with STATE_LOCK:
                                    STATE["reset_attempts"] = reset_attempts
                                log(f"🔧 Still nothing → RESET #{reset_attempts}")
                                trigger_reset()
                            else:
                                log(f"⚠️ Failed → MINIMIZE + GUI")
                                n = minimize_chromium_windows()
                                log(f"   Minimized {n} window(s)")
                                if n > 0:
                                    stats_inc("minimizes", 1)
                                with STATE_LOCK:
                                    STATE["minimized"] = True
                                    STATE["show_gui"] = True
                                    STATE["in_reset_mode"] = False
                                    STATE["reset_attempts"] = 0
                                    STATE["gave_up"] = True
                                in_reset_mode = False
                                reset_attempts = 0
                                last_change_wall = now

        except Exception as e:
            log(f"Watchdog error: {e}")

        time.sleep(CHECK_INTERVAL_SEC)

# ────────────────────────────── GUI ────────────────────────────────────
class WatchdogGUI:
    def __init__(self, root):
        self.root = root
        self._alive = True
        self.root.title("Break Timer Watchdog")
        self.root.geometry("480x590")
        self.root.resizable(False, False)
        self.root.protocol("WM_DELETE_WINDOW", self.on_close_click)
        self.root.attributes("-topmost", True)
        # Borderless window (no native title bar)
        try:
            self.root.overrideredirect(True)
        except Exception:
            pass
        # Clean 1px border + subtle outer frame so edges are visible
        try:
            self.root.configure(bg="#1a1a2e", highlightthickness=1, highlightbackground="#0f0f1a")
        except Exception:
            pass

        # Borderless windows can lose keyboard focus on click inside Entry fields.
        # Globally bind Entry / TEntry so any input box gets focus immediately.
        def _focus_entry(event=None):
            try:
                self.root.focus_force()
            except Exception:
                pass
            try:
                event.widget.focus_set()
            except Exception:
                pass
            return None
        try:
            self.root.bind_class("Entry", "<Button-1>", _focus_entry, add="+")
            self.root.bind_class("TEntry", "<Button-1>", _focus_entry, add="+")
        except Exception:
            pass

        header = tk.Frame(root, bg="#1a1a2e", height=50)
        header.pack(fill="x")

        # Minimize/Hide button (—) on the same row as the title, top-right
        hide_btn = tk.Label(header, text="—", bg="#1a1a2e", fg="#95a5a6",
                            font=("Segoe UI", 13, "bold"), cursor="hand2")
        hide_btn.pack(side="right", padx=(0, 12))
        hide_btn.bind("<Button-1>", lambda e: self.toggle())

        # Title label — same row, fills remaining space
        tk.Label(
            header, text="Break Timer Watchdog",
            font=("Segoe UI", 13, "bold"),
            bg="#1a1a2e", fg="#2ecc71"
        ).pack(side="left", padx=12, pady=12)

        # Drag support for borderless window (click & drag on header)
        self._drag_x = 0
        self._drag_y = 0

        def _start_drag(event):
            self._drag_x = event.x_root - self.root.winfo_x()
            self._drag_y = event.y_root - self.root.winfo_y()

        def _do_drag(event):
            try:
                self.root.geometry(f"+{event.x_root - self._drag_x}+{event.y_root - self._drag_y}")
            except Exception:
                pass

        header.bind("<Button-1>", _start_drag)
        header.bind("<B1-Motion>", _do_drag)
        for child in header.winfo_children():
            # Skip the hide button so its click is not swallowed by drag
            if child is hide_btn:
                continue
            try:
                child.bind("<Button-1>", _start_drag)
                child.bind("<B1-Motion>", _do_drag)
            except Exception:
                pass

        self.notebook = ttk.Notebook(root)
        self.notebook.pack(fill="both", expand=True, padx=5, pady=5)

        self.tab_status = tk.Frame(self.notebook, bg="#f0f0f0")
        self.notebook.add(self.tab_status, text="Status")
        self._build_status_tab()

        self.tab_hotkeys = tk.Frame(self.notebook, bg="#f0f0f0")
        self.notebook.add(self.tab_hotkeys, text="Hotkeys")
        self._build_hotkeys_tab()

        self.tab_settings = tk.Frame(self.notebook, bg="#f0f0f0")
        self.notebook.add(self.tab_settings, text="Settings")
        self._build_settings_tab()

        self.tab_blocks = tk.Frame(self.notebook, bg="#f0f0f0")
        self.notebook.add(self.tab_blocks, text="Block Zones")
        self._build_blocks_tab()

        # Lock Hotkeys/Settings/Block Zones tabs until paused
        self._update_tab_states()

        footer = tk.Frame(root, bg="#1a1a2e", height=30)
        footer.pack(fill="x", side="bottom")
        tk.Label(
            footer,
            text="See Hotkeys & Settings tabs",
            font=("Segoe UI", 8),
            bg="#1a1a2e", fg="#888"
        ).pack(pady=8)

        self.update_display()

    def _build_status_tab(self):
        status_frame = tk.Frame(self.tab_status, bg="#f0f0f0", padx=15, pady=10)
        status_frame.pack(fill="both", expand=True)

        self.status_label = tk.Label(
            status_frame, text="✅ Running",
            font=("Segoe UI", 12, "bold"),
            bg="#f0f0f0", fg="#27ae60"
        )
        self.status_label.pack(pady=(0, 10))

        # W8: warning if default password is in use
        if USING_DEFAULT_PASSWORD:
            pw_warn = tk.Frame(status_frame, bg="#fff3cd", padx=8, pady=6)
            pw_warn.pack(fill="x", pady=(0, 8))
            tk.Label(
                pw_warn,
                text="⚠️ Default password in use — run SETUP.bat",
                bg="#fff3cd", fg="#856404", font=("Segoe UI", 9, "bold")
            ).pack()

        # W9: warning if no browser is selected
        with STATE_LOCK:
            _no_browsers = not any(STATE["browsers"].values())
        if _no_browsers:
            nb_warn = tk.Frame(status_frame, bg="#f8d7da", padx=8, pady=6)
            nb_warn.pack(fill="x", pady=(0, 8))
            tk.Label(
                nb_warn,
                text="⚠️ No browsers selected — watchdog inactive",
                bg="#f8d7da", fg="#721c24", font=("Segoe UI", 9, "bold")
            ).pack()

        info_frame = tk.Frame(status_frame, bg="#f0f0f0")
        info_frame.pack(fill="x", pady=5)
        tk.Label(info_frame, text="Last check:", bg="#f0f0f0", font=("Segoe UI", 9)).grid(row=0, column=0, sticky="w")
        self.last_check_label = tk.Label(info_frame, text="—", bg="#f0f0f0", font=("Segoe UI", 9, "bold"))
        self.last_check_label.grid(row=0, column=1, sticky="e")

        tk.Label(info_frame, text="Timer:", bg="#f0f0f0", font=("Segoe UI", 9)).grid(row=1, column=0, sticky="w")
        self.timer_label = tk.Label(info_frame, text="—", bg="#f0f0f0", font=("Segoe UI", 9, "bold"))
        self.timer_label.grid(row=1, column=1, sticky="e")

        tk.Label(info_frame, text="Idle:", bg="#f0f0f0", font=("Segoe UI", 9)).grid(row=2, column=0, sticky="w")
        self.idle_label = tk.Label(info_frame, text="—", bg="#f0f0f0", font=("Segoe UI", 9, "bold"))
        self.idle_label.grid(row=2, column=1, sticky="e")
        info_frame.grid_columnconfigure(1, weight=1)

        self.warning_frame = tk.Frame(status_frame, bg="#fff3cd", padx=10, pady=8)
        self.warning_label = tk.Label(
            self.warning_frame, text="⚠️ Browser minimized.\nExtension is frozen.",
            bg="#fff3cd", fg="#856404", font=("Segoe UI", 10, "bold"), justify="center"
        )
        self.warning_label.pack()
        self._warning_visible = False

        tk.Frame(status_frame, bg="#ccc", height=1).pack(fill="x", pady=10)

        tk.Label(status_frame, text="Password:", bg="#f0f0f0", font=("Segoe UI", 10)).pack(anchor="w")
        self.password_entry = tk.Entry(status_frame, show="*", font=("Segoe UI", 11))
        self.password_entry.pack(fill="x", pady=(5, 10))
        self.password_entry.bind("<Return>", lambda e: self.on_pause_resume())
        self.password_entry.bind("<FocusIn>", lambda e: self.set_typing(True))
        self.password_entry.bind("<FocusOut>", lambda e: self.set_typing(False))
        # (το password_entry καλύπτεται πλέον από το global Entry bind_class)

        self.action_label = tk.Label(
            status_frame, text="", font=("Segoe UI", 9, "bold"),
            bg="#f0f0f0", fg="#555", wraplength=440
        )
        self.action_label.pack(pady=(0, 5))

        btn_frame = tk.Frame(status_frame, bg="#f0f0f0")
        btn_frame.pack(fill="x", pady=(0, 5))

        self.pause_btn = tk.Button(
            btn_frame, text="Pause", command=self.on_pause_resume,
            bg="#f39c12", fg="white", font=("Segoe UI", 9, "bold"), relief="flat", padx=8, pady=8
        )
        self.pause_btn.pack(side="left", fill="x", expand=True, padx=(0, 3))

        self.restart_btn = tk.Button(
            btn_frame, text="Restart", command=self.on_restart,
            bg="#3498db", fg="white", font=("Segoe UI", 9, "bold"), relief="flat", padx=8, pady=8
        )
        self.restart_btn.pack(side="left", fill="x", expand=True, padx=(3, 3))

        self.close_btn = tk.Button(
            btn_frame, text="Close", command=self.on_close_program,
            bg="#e74c3c", fg="white", font=("Segoe UI", 9, "bold"), relief="flat", padx=8, pady=8
        )
        self.close_btn.pack(side="left", fill="x", expand=True, padx=(3, 0))

        # ── Main warning box (hidden when W8/W9 active or when paused) ──
        self.warn_box = tk.Frame(status_frame, bg="#fdf2e9", padx=10, pady=10, relief="ridge", bd=1)

        tk.Label(self.warn_box, text="⚠️ DO NOT TOUCH THE EXTENSION", font=("Segoe UI", 10, "bold"), bg="#fdf2e9", fg="#c0392b").pack(anchor="w")

        warn_text = (
            "Please do not delete, disable, or modify the browser extension.\n"
            "If you do, the watchdog will think it is frozen and will\n"
            "automatically minimize your browser to protect your break time."
        )
        tk.Label(
            self.warn_box, text=warn_text,
            font=("Segoe UI", 8), bg="#fdf2e9", fg="#555",
            justify="left", wraplength=400
        ).pack(anchor="w", pady=(5, 0))

# ── Stats frame (hidden by default; only shown when paused) ──
        self.stats_frame = tk.Frame(status_frame, bg="#eaf2fb", padx=10, pady=10, relief="ridge", bd=1)
        tk.Label(
            self.stats_frame, text="📊 Watchdog Stats",
            font=("Segoe UI", 10, "bold"), bg="#eaf2fb", fg="#1e2a38"
        ).pack(anchor="w", pady=(0, 6))

        self.stats_labels = {}

        # Two side-by-side columns inside a single container
        cols_row = tk.Frame(self.stats_frame, bg="#eaf2fb")
        cols_row.pack(fill="x", pady=(0, 6))
        cols_row.grid_columnconfigure(0, weight=1)
        cols_row.grid_columnconfigure(1, weight=1)

        # ── Left column: Uptime, Minimizes, Resets ──
        left_col = tk.Frame(cols_row, bg="#eaf2fb")
        left_col.grid(row=0, column=0, sticky="nsew", padx=(0, 6))

        left_header = tk.Frame(left_col, bg="#eaf2fb")
        left_header.pack(fill="x")
        tk.Label(left_header, text="", bg="#eaf2fb", font=("Segoe UI", 8)).pack(side="left", expand=True, fill="x")
        tk.Label(left_header, text="Today", bg="#eaf2fb", fg="#555", font=("Segoe UI", 8, "bold")).pack(side="left", padx=(4, 2))
        tk.Label(left_header, text="Total", bg="#eaf2fb", fg="#555", font=("Segoe UI", 8, "bold")).pack(side="left", padx=(2, 0))

        for key, label in [("uptime", "Uptime:"), ("minimizes", "Minimizes:"), ("resets", "Resets:")]:
            row = tk.Frame(left_col, bg="#eaf2fb")
            row.pack(fill="x", pady=1)
            tk.Label(row, text=label, bg="#eaf2fb", fg="#333", font=("Segoe UI", 9), anchor="w").pack(side="left")
            total_lbl = tk.Label(row, text="0", bg="#eaf2fb", fg="#1e2a38", font=("Segoe UI", 9, "bold"), width=6, anchor="e")
            total_lbl.pack(side="right", padx=(2, 0))
            today_lbl = tk.Label(row, text="0", bg="#eaf2fb", fg="#1e2a38", font=("Segoe UI", 9, "bold"), width=6, anchor="e")
            today_lbl.pack(side="right", padx=(4, 2))
            self.stats_labels[key] = (today_lbl, total_lbl)

        # ── Right column: Ext. blocks, Clock tampers + Delete Stats ──
        right_col = tk.Frame(cols_row, bg="#eaf2fb")
        right_col.grid(row=0, column=1, sticky="nsew", padx=(6, 0))

        right_header = tk.Frame(right_col, bg="#eaf2fb")
        right_header.pack(fill="x")
        tk.Label(right_header, text="", bg="#eaf2fb", font=("Segoe UI", 8)).pack(side="left", expand=True, fill="x")
        tk.Label(right_header, text="Today", bg="#eaf2fb", fg="#555", font=("Segoe UI", 8, "bold")).pack(side="left", padx=(4, 2))
        tk.Label(right_header, text="Total", bg="#eaf2fb", fg="#555", font=("Segoe UI", 8, "bold")).pack(side="left", padx=(2, 0))

        for key, label in [("extensionsBlocks", "Ext. blocks:"), ("clockTampers", "Clock tampers:")]:
            row = tk.Frame(right_col, bg="#eaf2fb")
            row.pack(fill="x", pady=1)
            tk.Label(row, text=label, bg="#eaf2fb", fg="#333", font=("Segoe UI", 9), anchor="w").pack(side="left")
            total_lbl = tk.Label(row, text="0", bg="#eaf2fb", fg="#1e2a38", font=("Segoe UI", 9, "bold"), width=6, anchor="e")
            total_lbl.pack(side="right", padx=(2, 0))
            today_lbl = tk.Label(row, text="0", bg="#eaf2fb", fg="#1e2a38", font=("Segoe UI", 9, "bold"), width=6, anchor="e")
            today_lbl.pack(side="right", padx=(4, 2))
            self.stats_labels[key] = (today_lbl, total_lbl)

        # Delete Stats button — placed under the right column
        self.delete_stats_btn = tk.Button(
            right_col, text="🗑️ Delete Stats", command=self.on_delete_stats,
            bg="#e74c3c", fg="white", font=("Segoe UI", 9, "bold"),
            relief="flat", padx=6, pady=5
        )
        self.delete_stats_btn.pack(fill="x", pady=(8, 0))

        # State flags
        self._warn_box_visible = False
        self._stats_visible = False

        # Initial state: show warn_box only if no W8/W9 and not paused
        with STATE_LOCK:
            _paused = STATE["paused"]
        if not (USING_DEFAULT_PASSWORD or _no_browsers) and not _paused:
            self.warn_box.pack(fill="both", expand=True, pady=(15, 0))
            self._warn_box_visible = True

    def _build_hotkeys_tab(self):
        frame = tk.Frame(self.tab_hotkeys, bg="#f0f0f0", padx=15, pady=15)
        frame.pack(fill="both", expand=True)

        tk.Label(
            frame, text="Customize Hotkeys", font=("Segoe UI", 12, "bold"),
            bg="#f0f0f0", fg="#2c3e50"
        ).pack(anchor="w", pady=(0, 10))

        tk.Label(
            frame, text="Format: Ctrl+Alt+Shift+Q  (use + between keys)\nSupported: Ctrl, Alt, Shift, Win, A-Z, 0-9, F1-F12, Space, Tab, Enter, Esc\nClose Tab Hotkey: used to auto-close the Extensions page (set to match your browser's close-tab shortcut).",
            font=("Segoe UI", 8), bg="#f0f0f0", fg="#666", justify="left"
        ).pack(anchor="w", pady=(0, 15))

        self.hotkey_vars = {}
        labels = {
            "toggle_gui": "Toggle GUI:",
            "manual_reset": "Manual Reset:",
            "verbose_mode": "Verbose Mode:",
            "reset_hotkey": "Ext. Reset Hotkey:",
            "close_tab_hotkey": "Close Tab Hotkey:",
        }

        for key, label_text in labels.items():
            row = tk.Frame(frame, bg="#f0f0f0")
            row.pack(fill="x", pady=6)
            tk.Label(row, text=label_text, bg="#f0f0f0", font=("Segoe UI", 10), width=18, anchor="w").pack(side="left")
            with STATE_LOCK:
                _hv = STATE["hotkeys"].get(key, "")
            var = tk.StringVar(value=_hv)
            self.hotkey_vars[key] = var
            entry = tk.Entry(row, textvariable=var, font=("Segoe UI", 10))
            entry.pack(side="left", fill="x", expand=True)

        btn_row = tk.Frame(frame, bg="#f0f0f0")
        btn_row.pack(fill="x", pady=(15, 5))

        self.apply_btn = tk.Button(
            btn_row, text="Apply Hotkeys", command=self.on_apply_hotkeys,
            bg="#2ecc71", fg="white", font=("Segoe UI", 10, "bold"), relief="flat", padx=10, pady=8
        )
        self.apply_btn.pack(side="left", fill="x", expand=True, padx=(0, 3))

        self.reset_btn = tk.Button(
            btn_row, text="Reset to Defaults", command=self.on_reset_hotkeys,
            bg="#95a5a6", fg="white", font=("Segoe UI", 10, "bold"), relief="flat", padx=10, pady=8
        )
        self.reset_btn.pack(side="left", fill="x", expand=True, padx=(3, 0))

        self.hotkey_status_label = tk.Label(
            frame, text="", font=("Segoe UI", 9, "bold"),
            bg="#f0f0f0", fg="#555", wraplength=440, justify="left"
        )
        self.hotkey_status_label.pack(anchor="w", pady=(10, 0))

    def _build_settings_tab(self):
        frame = tk.Frame(self.tab_settings, bg="#f0f0f0", padx=15, pady=15)
        frame.pack(fill="both", expand=True)

        tk.Label(
            frame, text="Select Browsers to Monitor", font=("Segoe UI", 12, "bold"),
            bg="#f0f0f0", fg="#2c3e50"
        ).pack(anchor="w", pady=(0, 10))

        tk.Label(
            frame, text="The watchdog will ONLY search for the extension window inside the browsers you select here.\nIf you only use Opera, check only Opera to save resources.",
            font=("Segoe UI", 9), bg="#f0f0f0", fg="#666", justify="left", wraplength=440
        ).pack(anchor="w", pady=(0, 15))

        browsers_grid = tk.Frame(frame, bg="#f0f0f0")
        browsers_grid.pack(anchor="w", fill="x", pady=(0, 10))

        self.browser_vars = {}
        browser_list = list(DEFAULT_BROWSERS.keys())
        for i, proc in enumerate(browser_list):
            row = i % 2
            col = i // 2

            with STATE_LOCK:
                _bv = STATE["browsers"].get(proc, True)
            var = tk.BooleanVar(value=_bv)
            self.browser_vars[proc] = var
            cb = tk.Checkbutton(
                browsers_grid, text=proc.replace(".exe", "").capitalize(), variable=var,
                bg="#f0f0f0", font=("Segoe UI", 10), activebackground="#f0f0f0"
            )
            cb.grid(row=row, column=col, sticky="w", padx=5, pady=2)

        btn_select_row = tk.Frame(frame, bg="#f0f0f0")
        btn_select_row.pack(fill="x", pady=(5, 5))

        self.select_all_btn = tk.Button(
            btn_select_row, text="Select All", command=self.on_select_all,
            bg="#ecf0f1", fg="#2c3e50", font=("Segoe UI", 9), relief="flat", padx=5, pady=4
        )
        self.select_all_btn.pack(side="left", fill="x", expand=True, padx=(0, 3))

        self.unselect_all_btn = tk.Button(
            btn_select_row, text="Unselect All", command=self.on_select_none,
            bg="#ecf0f1", fg="#2c3e50", font=("Segoe UI", 9), relief="flat", padx=5, pady=4
        )
        self.unselect_all_btn.pack(side="left", fill="x", expand=True, padx=(3, 0))

        # Extensions action (global, in Settings tab)
        ea_row = tk.Frame(frame, bg="#f0f0f0")
        ea_row.pack(fill="x", pady=(12, 4))
        tk.Label(
            ea_row, text="Extensions action:",
            bg="#f0f0f0", font=("Segoe UI", 10, "bold"), width=18, anchor="w"
        ).pack(side="left")
        with STATE_LOCK:
            _ea = STATE.get("extensions_action", "close")
        self.ext_action_var = tk.StringVar(value=_ea)
        ea_box = tk.Frame(ea_row, bg="#f0f0f0")
        ea_box.pack(side="left", fill="x", expand=True)
        for _val in ("close", "block", "none"):
            tk.Radiobutton(
                ea_box, text=_val, value=_val, variable=self.ext_action_var,
                bg="#f0f0f0", font=("Segoe UI", 9), indicatoron=0,
                selectcolor="#aed6f1", padx=8, pady=2, bd=1, relief="ridge"
            ).pack(side="left", padx=2)

        tk.Label(
            frame,
            text="close = closes Extensions tab with hotkey (Ctrl+W)\n"
                 "block = shows block only (does NOT close the tab)\n"
                 "none  = do nothing (leave extensions page untouched)",
            bg="#f0f0f0", fg="#666", font=("Segoe UI", 8),
            justify="left", wraplength=440
        ).pack(anchor="w", pady=(0, 8))

        self.apply_settings_btn = tk.Button(
            frame, text="Apply Settings", command=self.on_apply_settings,
            bg="#2ecc71", fg="white", font=("Segoe UI", 10, "bold"), relief="flat", padx=10, pady=8
        )
        self.apply_settings_btn.pack(fill="x", pady=(5, 5))

        self.settings_status_label = tk.Label(
            frame, text="", font=("Segoe UI", 9, "bold"),
            bg="#f0f0f0", fg="#555", wraplength=440, justify="left"
        )
        self.settings_status_label.pack(anchor="w", pady=(10, 0))

    # ────────────────────────────── BLOCK ZONES TAB ─────────────────────
    def _build_blocks_tab(self):
        frame = tk.Frame(self.tab_blocks, bg="#f0f0f0", padx=10, pady=10)
        frame.pack(fill="both", expand=True)

        tk.Label(
            frame, text="Block Zones (edit while Paused, password required)",
            font=("Segoe UI", 11, "bold"), bg="#f0f0f0", fg="#2c3e50"
        ).pack(anchor="w", pady=(0, 6))

        tk.Label(
            frame, text="Blocks are drawn on top of ALL visible browser windows when the watchdog is active.\n"
                        "Editing is allowed ONLY while the watchdog is PAUSED (password required).",
            font=("Segoe UI", 8), bg="#f0f0f0", fg="#666", justify="left", wraplength=440
        ).pack(anchor="w", pady=(0, 8))

        # Blocks list
        list_frame = tk.Frame(frame, bg="#f0f0f0")
        list_frame.pack(fill="x", pady=(0, 6))

        self.blocks_listbox = tk.Listbox(
            list_frame, height=5, font=("Segoe UI", 9), activestyle="none"
        )
        self.blocks_listbox.pack(side="left", fill="x", expand=True)
        self.blocks_listbox.bind("<<ListboxSelect>>", self._on_block_select)

        scrollbar = tk.Scrollbar(list_frame, orient="vertical", command=self.blocks_listbox.yview)
        scrollbar.pack(side="right", fill="y")
        self.blocks_listbox.config(yscrollcommand=scrollbar.set)

        # Edit form — compact: 2 rows of columns
        form = tk.LabelFrame(frame, text="Edit Block", bg="#f0f0f0", font=("Segoe UI", 9, "bold"))
        form.pack(fill="x", pady=(0, 6))

        self.blk_name_var = tk.StringVar(value="Block")
        self.blk_anchor_var = tk.StringVar(value="top-left")
        self.blk_ox_var = tk.StringVar(value="0")
        self.blk_oy_var = tk.StringVar(value="0")
        self.blk_w_var = tk.StringVar(value="200")
        self.blk_h_var = tk.StringVar(value="150")
        self.blk_enabled_var = tk.BooleanVar(value=True)
        self.blk_only_ext_var = tk.BooleanVar(value=False)

        # Row 1: Name (full width)
        r1 = tk.Frame(form, bg="#f0f0f0")
        r1.pack(fill="x", pady=1)
        r1.grid_columnconfigure(1, weight=1)

        tk.Label(r1, text="Name:", bg="#f0f0f0", font=("Segoe UI", 9), anchor="w").grid(row=0, column=0, sticky="w", padx=(0, 4))
        tk.Entry(r1, textvariable=self.blk_name_var, font=("Segoe UI", 9)).grid(row=0, column=1, sticky="ew")

        # Row 1.5: Anchor (4 radio buttons on their own row, 2x2 compact grid)
        r1b = tk.Frame(form, bg="#f0f0f0")
        r1b.pack(fill="x", pady=1)
        tk.Label(r1b, text="Anchor:", bg="#f0f0f0", font=("Segoe UI", 9), anchor="w", width=10).pack(side="left")
        anchor_box = tk.Frame(r1b, bg="#f0f0f0")
        anchor_box.pack(side="left", fill="x", expand=True)
        for i, _a in enumerate(VALID_ANCHORS):
            tk.Radiobutton(
                anchor_box, text=_a, value=_a, variable=self.blk_anchor_var,
                bg="#f0f0f0", font=("Segoe UI", 8), indicatoron=0,
                selectcolor="#aed6f1", padx=4, pady=1, bd=1, relief="ridge"
            ).grid(row=i // 2, column=i % 2, sticky="ew", padx=1, pady=1)
        anchor_box.grid_columnconfigure(0, weight=1)
        anchor_box.grid_columnconfigure(1, weight=1)

        # Row 2: Offset X + Offset Y + Width + Height (4 columns)
        r2 = tk.Frame(form, bg="#f0f0f0")
        r2.pack(fill="x", pady=1)
        for c in (1, 3, 5, 7):
            r2.grid_columnconfigure(c, weight=1)

        tk.Label(r2, text="Offset X:", bg="#f0f0f0", font=("Segoe UI", 9), anchor="w").grid(row=0, column=0, sticky="w", padx=(0, 4))
        tk.Entry(r2, textvariable=self.blk_ox_var, font=("Segoe UI", 9)).grid(row=0, column=1, sticky="ew", padx=(0, 8))
        tk.Label(r2, text="Offset Y:", bg="#f0f0f0", font=("Segoe UI", 9), anchor="w").grid(row=0, column=2, sticky="w", padx=(0, 4))
        tk.Entry(r2, textvariable=self.blk_oy_var, font=("Segoe UI", 9)).grid(row=0, column=3, sticky="ew", padx=(0, 8))
        tk.Label(r2, text="Width:", bg="#f0f0f0", font=("Segoe UI", 9), anchor="w").grid(row=0, column=4, sticky="w", padx=(0, 4))
        tk.Entry(r2, textvariable=self.blk_w_var, font=("Segoe UI", 9)).grid(row=0, column=5, sticky="ew", padx=(0, 8))
        tk.Label(r2, text="Height:", bg="#f0f0f0", font=("Segoe UI", 9), anchor="w").grid(row=0, column=6, sticky="w", padx=(0, 4))
        tk.Entry(r2, textvariable=self.blk_h_var, font=("Segoe UI", 9)).grid(row=0, column=7, sticky="ew")

        # Row 3: Checkboxes
        en_row = tk.Frame(form, bg="#f0f0f0")
        en_row.pack(fill="x", pady=(2, 0))
        tk.Checkbutton(
            en_row, text="Enabled", variable=self.blk_enabled_var,
            bg="#f0f0f0", font=("Segoe UI", 9)
        ).pack(side="left")
        tk.Checkbutton(
            en_row, text="Only on Extensions page", variable=self.blk_only_ext_var,
            bg="#f0f0f0", font=("Segoe UI", 9)
        ).pack(side="left", padx=(12, 0))

        # Management buttons
        btn1 = tk.Frame(frame, bg="#f0f0f0")
        btn1.pack(fill="x", pady=(0, 3))
        tk.Button(
            btn1, text="➕ New Block", command=self.on_block_add,
            bg="#2ecc71", fg="white", font=("Segoe UI", 9, "bold"), relief="flat", padx=6, pady=5
        ).pack(side="left", fill="x", expand=True, padx=(0, 3))
        tk.Button(
            btn1, text="💾 Save Changes", command=self.on_block_update,
            bg="#3498db", fg="white", font=("Segoe UI", 9, "bold"), relief="flat", padx=6, pady=5
        ).pack(side="left", fill="x", expand=True, padx=(3, 0))

        btn2 = tk.Frame(frame, bg="#f0f0f0")
        btn2.pack(fill="x", pady=(0, 3))
        tk.Button(
            btn2, text="🗑️ Delete Selected", command=self.on_block_delete,
            bg="#e74c3c", fg="white", font=("Segoe UI", 9, "bold"), relief="flat", padx=6, pady=5
        ).pack(side="left", fill="x", expand=True, padx=(0, 3))
        tk.Button(
            btn2, text="⏯️ Toggle Enabled", command=self.on_block_toggle,
            bg="#f39c12", fg="white", font=("Segoe UI", 9, "bold"), relief="flat", padx=6, pady=5
        ).pack(side="left", fill="x", expand=True, padx=(3, 0))

        # Preview mode toggle
        prev_row = tk.Frame(frame, bg="#f0f0f0")
        prev_row.pack(fill="x", pady=(4, 4))
        self.preview_var = tk.BooleanVar(value=False)
        tk.Checkbutton(
            prev_row, text="👁️ Live Preview (Test Mode)",
            variable=self.preview_var, command=self.on_toggle_preview,
            bg="#f0f0f0", font=("Segoe UI", 9, "bold")
        ).pack(anchor="w")

        self.blocks_status_label = tk.Label(
            frame, text="", font=("Segoe UI", 8, "bold"),
            bg="#f0f0f0", fg="#555", wraplength=440, justify="left"
        )
        self.blocks_status_label.pack(anchor="w")

        self._refresh_blocks_list()

    def _blocks_require_paused(self) -> bool:
        with STATE_LOCK:
            return STATE["paused"]

    def _tabs_editable(self) -> bool:
        """True if non-Status tabs are currently editable (i.e. watchdog is paused)."""
        with STATE_LOCK:
            return STATE["paused"]

    def _update_tab_states(self):
        """Lock or unlock Hotkeys/Settings/Block Zones tabs based on pause state.
        Status tab is always enabled."""
        try:
            paused = self._tabs_editable()
            new_state = "normal" if paused else "disabled"
            self.notebook.tab(self.tab_hotkeys, state=new_state)
            self.notebook.tab(self.tab_settings, state=new_state)
            self.notebook.tab(self.tab_blocks, state=new_state)
            # If we just locked tabs and one of them is active, force back to Status
            if not paused:
                try:
                    current = self.notebook.index(self.notebook.select())
                    if current != 0:
                        self.notebook.select(self.tab_status)
                except Exception:
                    pass
        except tk.TclError:
            pass

    def _refresh_blocks_list(self):
        try:
            self.blocks_listbox.delete(0, tk.END)
            with STATE_LOCK:
                blocks = list(STATE.get("blocks", []))
            for b in blocks:
                en = "✔" if b.get("enabled", True) else "✘"
                ext = " [EXT]" if b.get("only_on_extensions", False) else ""
                self.blocks_listbox.insert(
                    tk.END,
                    f"{en} {b.get('name','?')}{ext}  [{b.get('anchor','?')}]  "
                    f"({b.get('offset_x',0)},{b.get('offset_y',0)}) "
                    f"{b.get('width',0)}x{b.get('height',0)}"
                )
        except Exception:
            pass

    def _selected_block_index(self):
        try:
            sel = self.blocks_listbox.curselection()
            if not sel:
                return None
            return int(sel[0])
        except Exception:
            return None

    def _on_block_select(self, _event=None):
        idx = self._selected_block_index()
        if idx is None:
            return
        with STATE_LOCK:
            blocks = list(STATE.get("blocks", []))
        if idx >= len(blocks):
            return
        b = blocks[idx]
        self.blk_name_var.set(b.get("name", "Block"))
        self.blk_anchor_var.set(b.get("anchor", "top-left"))
        self.blk_ox_var.set(str(b.get("offset_x", 0)))
        self.blk_oy_var.set(str(b.get("offset_y", 0)))
        self.blk_w_var.set(str(b.get("width", 200)))
        self.blk_h_var.set(str(b.get("height", 150)))
        self.blk_enabled_var.set(bool(b.get("enabled", True)))
        self.blk_only_ext_var.set(bool(b.get("only_on_extensions", False)))

    def _check_blocks_password(self) -> bool:
        # Password is now validated once in Status tab when entering Pause mode.
        # Tabs are only editable while paused, so no re-check needed here.
        return True

    def _read_form_block(self):
        try:
            name = self.blk_name_var.get().strip() or "Block"
            anchor = self.blk_anchor_var.get().strip().lower()
            if anchor not in VALID_ANCHORS:
                anchor = "top-left"
            ox = int(self.blk_ox_var.get() or 0)
            oy = int(self.blk_oy_var.get() or 0)
            w = max(1, int(self.blk_w_var.get() or 100))
            h = max(1, int(self.blk_h_var.get() or 100))
            enabled = bool(self.blk_enabled_var.get())
            only_ext = bool(self.blk_only_ext_var.get())
            return {
                "name": name[:60], "anchor": anchor,
                "offset_x": ox, "offset_y": oy,
                "width": w, "height": h,
                "enabled": enabled,
                "only_on_extensions": only_ext,
            }
        except Exception:
            self.blocks_status_label.config(text="❌ Invalid values", fg="#e74c3c")
            return None

    def on_block_add(self):
        if not self._blocks_require_paused():
            self.blocks_status_label.config(text="⚠️ Press Pause first", fg="#e74c3c")
            return
        if not self._check_blocks_password():
            return
        data = self._read_form_block()
        if not data:
            return
        nb = _default_block()
        nb.update(data)
        with STATE_LOCK:
            STATE["blocks"].append(nb)
            blocks = list(STATE["blocks"])
        save_blocks_to_file(blocks)
        self._refresh_blocks_list()
        self.blocks_status_label.config(text="✅ Added", fg="#27ae60")

    def on_block_update(self):
        if not self._blocks_require_paused():
            self.blocks_status_label.config(text="⚠️ Press Pause first", fg="#e74c3c")
            return
        if not self._check_blocks_password():
            return
        idx = self._selected_block_index()
        if idx is None:
            self.blocks_status_label.config(text="⚠️ Select a block", fg="#e74c3c")
            return
        data = self._read_form_block()
        if not data:
            return
        with STATE_LOCK:
            blocks = list(STATE.get("blocks", []))
            if idx >= len(blocks):
                return
            blocks[idx].update(data)
            STATE["blocks"] = blocks
        save_blocks_to_file(blocks)
        self._refresh_blocks_list()
        self.blocks_status_label.config(text="✅ Updated", fg="#27ae60")

    def on_block_delete(self):
        if not self._blocks_require_paused():
            self.blocks_status_label.config(text="⚠️ Press Pause first", fg="#e74c3c")
            return
        if not self._check_blocks_password():
            return
        idx = self._selected_block_index()
        if idx is None:
            self.blocks_status_label.config(text="⚠️ Select a block", fg="#e74c3c")
            return
        with STATE_LOCK:
            blocks = list(STATE.get("blocks", []))
            if idx >= len(blocks):
                return
            blocks.pop(idx)
            STATE["blocks"] = blocks
        save_blocks_to_file(blocks)
        self._refresh_blocks_list()
        self.blocks_status_label.config(text="✅ Deleted", fg="#27ae60")

    def on_block_toggle(self):
        if not self._blocks_require_paused():
            self.blocks_status_label.config(text="⚠️ Press Pause first", fg="#e74c3c")
            return
        if not self._check_blocks_password():
            return
        idx = self._selected_block_index()
        if idx is None:
            self.blocks_status_label.config(text="⚠️ Select a block", fg="#e74c3c")
            return
        with STATE_LOCK:
            blocks = list(STATE.get("blocks", []))
            if idx >= len(blocks):
                return
            blocks[idx]["enabled"] = not bool(blocks[idx].get("enabled", True))
            STATE["blocks"] = blocks
        save_blocks_to_file(blocks)
        self._refresh_blocks_list()
        self.blocks_status_label.config(text="✅ Toggled", fg="#27ae60")

    def on_toggle_preview(self):
        if not self._blocks_require_paused():
            self.preview_var.set(False)
            self.blocks_status_label.config(text="⚠️ Press Pause first for Preview", fg="#e74c3c")
            return
        with STATE_LOCK:
            STATE["preview_mode"] = bool(self.preview_var.get())
        self.blocks_status_label.config(
            text="👁️ Preview ON" if self.preview_var.get() else "Preview OFF",
            fg="#3498db"
        )

    def on_select_all(self):
        for var in self.browser_vars.values():
            var.set(True)

    def on_select_none(self):
        for var in self.browser_vars.values():
            var.set(False)

    def on_apply_hotkeys(self):
        if not self._tabs_editable():
            self.hotkey_status_label.config(text="⚠️ Pause first to edit", fg="#e74c3c")
            return
        new_hotkeys = {}
        for key, var in self.hotkey_vars.items():
            text = var.get().strip()
            if not text:
                self.hotkey_status_label.config(text=f"❌ {key}: empty", fg="#e74c3c")
                return
            parsed = parse_hotkey(text)
            if parsed is None:
                self.hotkey_status_label.config(text=f"❌ {key}: invalid format", fg="#e74c3c")
                return
            new_hotkeys[key] = text

        seen = {}
        for key, text in new_hotkeys.items():
            if key == "reset_hotkey":
                continue
            normalized = text.upper().replace(" ", "")
            if normalized in seen:
                self.hotkey_status_label.config(text=f"❌ Conflict: {key} and {seen[normalized]}", fg="#e74c3c")
                return
            seen[normalized] = key

        with STATE_LOCK:
            STATE["hotkeys"] = new_hotkeys
            tid = STATE.get("hotkey_thread_id")

        if not HOTKEY_READY.wait(timeout=3.0):
            self.hotkey_status_label.config(text="⚠️ Hotkey thread not ready", fg="#e67e22")
            return

        if tid:
            user32.PostThreadMessageW(tid, WM_APP_REREGISTER, 0, 0)
            self.root.after(300, self._check_hotkey_result)
        else:
            self.hotkey_status_label.config(text="⚠️ Hotkey thread not ready", fg="#e67e22")

        save_hotkeys_to_file(new_hotkeys)

    def _check_hotkey_result(self):
        with STATE_LOCK:
            ids = dict(STATE["hotkey_ids"])
        expected = {"toggle_gui", "manual_reset", "verbose_mode"}
        # Note: close_tab_hotkey and reset_hotkey are NOT global hotkeys — they are
        # sent to the browser via SendKeys and therefore not in STATE["hotkey_ids"].
        failed = [n for n in expected if n not in ids]
        if failed:
            self.hotkey_status_label.config(
                text=f"⚠️ Applied, but failed: {', '.join(failed)} (conflict?)",
                fg="#e67e22"
            )
        else:
            self.hotkey_status_label.config(text="✅ Hotkeys applied", fg="#27ae60")

    def on_reset_hotkeys(self):
        for key, var in self.hotkey_vars.items():
            var.set(DEFAULT_HOTKEYS[key])
        self.hotkey_status_label.config(text="Defaults loaded — press Apply", fg="#3498db")

    def on_apply_settings(self):
        if not self._tabs_editable():
            self.settings_status_label.config(text="⚠️ Pause first to edit", fg="#e74c3c")
            return
        new_browsers = {}
        for proc, var in self.browser_vars.items():
            new_browsers[proc] = var.get()

        if not any(new_browsers.values()):
            self.settings_status_label.config(text="⚠️ Select at least one browser", fg="#e74c3c")
            return

        new_ext_action = self.ext_action_var.get().strip().lower()
        if new_ext_action not in ("close", "block", "none"):
            new_ext_action = "close"

        with STATE_LOCK:
            STATE["browsers"] = new_browsers
            STATE["extensions_action"] = new_ext_action
            blocks = list(STATE.get("blocks", []))

        save_settings_to_file(new_browsers)
        save_blocks_to_file(blocks)  # persist extensions_action
        self.settings_status_label.config(text="✅ Settings applied", fg="#27ae60")

    def set_typing(self, value):
        with STATE_LOCK:
            STATE["typing"] = value

    def toggle(self):
        if self.root.state() == "withdrawn":
            self.show()
        else:
            self.root.withdraw()

    def _fmt_uptime(self, seconds: int) -> str:
        seconds = max(0, int(seconds))
        h = seconds // 3600
        m = (seconds % 3600) // 60
        if h > 0:
            return f"{h}h {m}m"
        return f"{m}m"

    def _update_stats_labels(self):
        with STATS_LOCK:
            today = dict(STATS.get("today", {}))
            total = dict(STATS.get("total", {}))
        for key, (today_lbl, total_lbl) in self.stats_labels.items():
            if key == "uptime":
                today_lbl.config(text=self._fmt_uptime(today.get("uptimeSeconds", 0)))
                total_lbl.config(text=self._fmt_uptime(total.get("uptimeSeconds", 0)))
            else:
                today_lbl.config(text=str(today.get(key, 0)))
                total_lbl.config(text=str(total.get(key, 0)))

    def on_delete_stats(self):
        if not messagebox.askyesno("Delete Stats", "Are you sure you want to delete all stats?"):
            return
        stats_reset_all()
        self._update_stats_labels()

    def update_display(self):
        if not self._alive:
            return
        try:
            with STATE_LOCK:
                running = STATE["running"]
                paused = STATE["paused"]
                minimized = STATE["minimized"]
                last_check = STATE["last_check"]
                last_timer = STATE["last_timer"]
                idle = STATE["idle"]
                gave_up = STATE["gave_up"]
                _no_browsers = not any(STATE["browsers"].values())

            if not running:
                self.status_label.config(text="⏹️ Stopped", fg="#888")
            elif paused:
                self.status_label.config(text="⏸️ Paused", fg="#f39c12")
            elif gave_up:
                self.status_label.config(text="⚠️ Minimized (minimize only)", fg="#e74c3c")
            elif minimized:
                self.status_label.config(text="⚠️ Minimized", fg="#e74c3c")
            else:
                self.status_label.config(text="✅ Running", fg="#27ae60")

            self.last_check_label.config(text=last_check or "—")
            self.timer_label.config(text=last_timer or "—")
            self.idle_label.config(text=f"{idle:.1f}s / {STALE_LIMIT_SEC}s")

            # Pause / Resume button label & color
            if paused:
                self.pause_btn.config(text="▶️ Resume", bg="#2ecc71")
            else:
                self.pause_btn.config(text="Pause", bg="#f39c12")

            # warning_frame (minimized)
            if minimized and not self._warning_visible:
                self.warning_frame.pack(fill="x", pady=10)
                self._warning_visible = True
            elif not minimized and self._warning_visible:
                self.warning_frame.pack_forget()
                self._warning_visible = False

            # ── Decide what to show in the bottom area ──
            should_hide_warn_box = paused or USING_DEFAULT_PASSWORD or _no_browsers
            should_show_stats = paused

            # warn_box
            if should_hide_warn_box and self._warn_box_visible:
                self.warn_box.pack_forget()
                self._warn_box_visible = False
            elif not should_hide_warn_box and not self._warn_box_visible:
                self.warn_box.pack(fill="both", expand=True, pady=(15, 0))
                self._warn_box_visible = True

            # stats_frame
            if should_show_stats and not self._stats_visible:
                self.stats_frame.pack(fill="both", expand=True, pady=(15, 0))
                self._stats_visible = True
                self._update_stats_labels()
            elif not should_show_stats and self._stats_visible:
                self.stats_frame.pack_forget()
                self._stats_visible = False

            # Refresh stats labels periodically when visible
            if self._stats_visible:
                self._update_stats_labels()

            self.root.after(200, self.update_display)
        except tk.TclError:
            self._alive = False

    def on_pause_resume(self):
        pw = self.password_entry.get()
        if not pw:
            self.action_label.config(text="⚠️ Enter password first", fg="#e74c3c")
            return
        if not check_password(pw):
            self.action_label.config(text="❌ Wrong password", fg="#e74c3c")
            return
        with STATE_LOCK:
            STATE["paused"] = not STATE["paused"]
            now_paused = STATE["paused"]
            if not now_paused:
                # Όταν φεύγει από pause, σβήνουμε το preview mode
                STATE["preview_mode"] = False
        if now_paused:
            self.action_label.config(text="⏸️ Paused — watchdog stopped.", fg="#f39c12")
            self.status_label.config(text="⏸️ Paused", fg="#f39c12")
        else:
            self.action_label.config(text="▶️ Resumed — watchdog active.", fg="#27ae60")
            self.status_label.config(text="✅ Running", fg="#27ae60")
            try:
                self.preview_var.set(False)
            except Exception:
                pass
        # Lock/unlock Hotkeys/Settings/Block Zones tabs
        self._update_tab_states()

    def on_restart(self):
        pw = self.password_entry.get()
        if not pw or not check_password(pw):
            self.action_label.config(text="❌ Password error", fg="#e74c3c")
            return
        with STATE_LOCK:
            STATE["running"] = False
        self._alive = False
        self.root.destroy()
        time.sleep(0.4)
        if getattr(sys, 'frozen', False):
            subprocess.Popen([sys.executable], creationflags=subprocess.CREATE_NO_WINDOW)
        else:
            python_exe = sys.executable
            if python_exe.lower().endswith("python.exe"):
                pythonw = python_exe[:-4] + "w.exe"
                if os.path.exists(pythonw):
                    python_exe = pythonw
            subprocess.Popen([python_exe, os.path.abspath(sys.argv[0])],
                             creationflags=subprocess.CREATE_NO_WINDOW)

    def on_close_program(self):
        pw = self.password_entry.get()
        if not pw or not check_password(pw):
            self.action_label.config(text="❌ Password error", fg="#e74c3c")
            return
        with STATE_LOCK:
            STATE["running"] = False
        self._alive = False
        self.root.destroy()

    def on_close_click(self):
        self.action_label.config(text="⚠️ Enter password and click 'Close'.", fg="#e74c3c")

    def show(self):
        self.root.deiconify()
        try:
            self.root.overrideredirect(True)
        except Exception:
            pass
        self.root.lift()
        self.root.attributes("-topmost", True)
        self.root.focus_force()

# ────────────────────────────── HOTKEY LOOP ────────────────────────────
def hotkey_loop(gui_ref):
    tid = kernel32.GetCurrentThreadId()
    with STATE_LOCK:
        STATE["hotkey_thread_id"] = tid

    msg = wt.MSG()
    user32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 0)
    register_all_hotkeys()
    HOTKEY_READY.set()

    try:
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
            if msg.message == WM_HOTKEY:
                hid = msg.wParam
                with STATE_LOCK:
                    ids = dict(STATE["hotkey_ids"])

                if hid == ids.get("toggle_gui"):
                    if gui_ref[0]:
                        gui_ref[0].root.after(0, gui_ref[0].toggle)
                elif hid == ids.get("manual_reset"):
                    trigger_reset()
                elif hid == ids.get("verbose_mode"):
                    with STATE_LOCK:
                        STATE["verbose_mode"] = not STATE.get("verbose_mode", False)
            elif msg.message == WM_APP_REREGISTER:
                register_all_hotkeys()
    finally:
        for name, hid in list(STATE["hotkey_ids"].items()):
            try:
                user32.UnregisterHotKey(None, hid)
            except Exception:
                pass

# ────────────────────────────── SINGLE-INSTANCE MUTEX ──────────────────
def acquire_single_instance() -> bool:
    global MUTEX_HANDLE
    MUTEX_HANDLE = kernel32.CreateMutexW(None, False, "Global\\BreakTimerWatchdog")
    if not MUTEX_HANDLE:
        return True
    if kernel32.GetLastError() == ERROR_ALREADY_EXISTS:
        return False
    return True

# ────────────────────────────── MAIN ───────────────────────────────────
def main():
    if not acquire_single_instance():
        if VERBOSE:
            print("Another watchdog instance is already running.", flush=True)
        sys.exit(0)

    loaded_hotkeys = load_hotkeys_from_file()
    loaded_browsers = load_settings_from_file()
    loaded_blocks = load_blocks_from_file()
    with STATE_LOCK:
        STATE["hotkeys"] = loaded_hotkeys
        STATE["browsers"] = loaded_browsers
        STATE["blocks"] = loaded_blocks

    threading.Thread(target=watchdog_loop, daemon=True).start()

    root = tk.Tk()
    app = WatchdogGUI(root)
    gui_ref = [app]

    # ── Block Overlay Manager (main thread schedule + bg compute thread) ──
    overlay_mgr = BlockOverlayManager(root)
    overlay_mgr.start_bg_thread()
    overlay_mgr.schedule()

    threading.Thread(target=hotkey_loop, args=(gui_ref,), daemon=True).start()

    def check_show_gui():
        if not app._alive:
            return
        try:
            with STATE_LOCK:
                show = STATE["show_gui"]
            if show:
                app.show()
                with STATE_LOCK:
                    STATE["show_gui"] = False
            root.after(200, check_show_gui)
        except tk.TclError:
            app._alive = False

    root.after(200, check_show_gui)
    root.withdraw()

    try:
        root.mainloop()
    except KeyboardInterrupt:
        pass
    finally:
        with STATE_LOCK:
            STATE["running"] = False
        try:
            overlay_mgr._bg_alive = False
        except Exception:
            pass
        if MUTEX_HANDLE:
            try:
                kernel32.CloseHandle(MUTEX_HANDLE)
            except Exception:
                pass

if __name__ == "__main__":
    main()