# 🧠 Break Timer Strict Loop (Extensions)

<p align="center">
  <img src="screenshots/screenshots%20(English)/logo.png" alt="Break Timer Logo" width="300"/>
  <img src="screenshots/screenshots%20(Greek)/logo.png" alt="Break Timer Logo" width="200"/>
</p>

A powerful, strict break timer Chrome/Opera extension designed to protect your eyes and mental energy. It forces you to take breaks by blacking out your screen, but intelligently pauses if you are watching a video or listening to audio.

This repository contains **two separate versions** of the extension:
* 🇬🇧 **English Version** (Folder: `Break-Timer-English`)
* 🇬🇷 **Greek Version** (Folder: `Break-Timer-Greek`)

---

## 📸 Screenshots

Here is a preview of how the extension and its UI look in action:

### 🇬🇧 English Version
<p align="center">
  <img src="screenshots/screenshots%20(English)/popup.html.png" alt="English Extension Popup" width="350"/>
  <img src="screenshots/screenshots%20(English)/status.html.png" alt="English Extension Status" width="350"/>
</p>

### 🇬🇷 Greek Version
<p align="center">
  <img src="screenshots/screenshots%20(Greek)/popup.html.png" alt="Greek Extension Popup" width="350"/>
  <img src="screenshots/screenshots%20(Greek)/status.html.png" alt="Greek Extension Status" width="350"/>
</p>

---

## ⚠️ IMPORTANT: Default Password
The default password for both the extension and the watchdog is **`12321`**. 

However, for security reasons, it is highly recommended to change it:
1. Run the `SETUP.bat` file inside the extension folder to set your own custom password. **The setup now also configures which browsers the watchdog monitors** (it auto-detects installed browsers and saves your choices to `watchdog_exe/settings.json`).
2. After you change it, you can (and should) **delete the `SETUP.bat` file** so no one else can change your password and lock you out.

---

## 🔓 Open Source & Transparency (`watchdog.pyw`)
This project is **100% open source**. Inside the `watchdog_exe` folder, you will find both `watchdog.exe` and its exact Python source code, **`watchdog.pyw`**, so you can inspect the code yourself and verify that it is completely safe.

* **Note:** Because `watchdog.exe` is already compiled from `watchdog.pyw`, you do not need both files to run the program. Once you have reviewed the source code, feel free to **delete `watchdog.pyw`** if you want to keep your folder clean.

---

## ✨ Features

* **Strict Blackout:** When break time starts, all web pages are covered with a dark overlay.
* **Daily State Persistence (Anti-Bypass):** Remembers active break and daily initial time limits even if the browser is closed or the PC is restarted (can be toggled on/off in settings for strict or relaxed use).
* **Smart Media Detection:** If you are watching a video (YouTube, Netflix, etc.) or listening to music, the break is delayed until you pause.
* **Anti-Tamper System Tray Watchdog (Python):** Includes a custom `watchdog.exe` (with single-instance protection) that monitors the extension. It instantly closes the browser's Extensions management tab (`Ctrl+W` by default) to prevent tampering, detects Windows system clock manipulation, and automatically resets or minimizes the browser if the timer freezes.
* **Watchdog Intervention Stats:** Password-protected panel (visible when the watchdog is paused) showing uptime, browser minimizations, resets, blocked extension-tab attempts, and clock tamper detections.
* **Consistency & Launch Tracking:** Tracks your break completion percentage (`%`), browser launch counts, and daily active time over customizable periods (Daily, Weekly, Monthly, Custom, or Never).
* **Settings Export / Import:** Back up and restore all your user settings (timers, messages, toggles) to a local `.json` file — no cloud, no extra permissions. Perfect for moving your setup to another PC or recovering after a reinstall.
* **Password Protection:** Prevents cheating and skipping much-needed breaks.
* **Customizable Hotkeys:** Easily customize shortcuts (including the close-tab anti-tamper hotkey) via the Watchdog GUI.

---

## 📥 How to Install (Step-by-Step)

### 1. Initial Setup & The Extension
1. Download or clone this repository.
2. **Run `SETUP.bat`:** Open the `SETUP.bat` file inside the `Break-Timer-English` or `Break-Timer-Greek` folder. It will:
   - Auto-detect your installed browsers and ask which ones the watchdog should monitor, saving your choices to `watchdog_exe/settings.json`.
   - Ask for your new custom password (updating both the extension and the watchdog).
3. Open your Chromium-based browser (Chrome, Opera, Edge, Brave, etc.).
4. Go to `chrome://extensions/` (or `opera://extensions/`).
5. Enable **Developer Mode** (top right corner).
6. Click **Load unpacked** and select either the `Break-Timer-English` or `Break-Timer-Greek` folder. *(If you already loaded the extension before running `SETUP.bat`, click the **Reload** button on the extension card).*

### 2. The Watchdog (Optional but Recommended)
The `watchdog.exe` ensures you can't bypass the timer by messing with the browser.
1. Navigate to the `watchdog_exe` folder.
2. Run `watchdog.exe` *(you can optionally delete `watchdog.pyw` since it's just the source code)*.
3. The watchdog runs silently in the background. Press **`Ctrl + Alt + Shift + Q`** to open its control panel (you will need the password you set earlier).
4. **Browser selection & Hotkeys:** Your browsers were already configured by `SETUP.bat`. You only need to open **Settings** or **Hotkeys** inside the control panel if you want to change monitored browsers or adjust shortcuts (such as the close-tab shortcut if your browser uses a different one than `Ctrl+W`).

---

## 🚀 How to make the Watchdog start automatically with Windows
To ensure you never forget to open the watchdog, you can make it start automatically every time you turn on your PC.

1. Right-click on **`watchdog.exe`** and select **"Create shortcut"** (or "Send to -> Desktop (create shortcut)").
2. Press **`Win + R`** on your keyboard to open the Run dialog.
3. Type **`shell:startup`** and press **Enter**. This will open the Windows Startup folder.
4. **Move or copy the shortcut** of `watchdog.exe` into this folder.
5. Done! Now, the watchdog will start silently in the background every time you log into Windows.

---

## 🛠️ Built With
* HTML5 & CSS3 (UI)
* JavaScript (Chrome Extension API)
* Python 3.12 (Watchdog & GUI)
* PyInstaller (Compiling the Python script to `.exe`)

---

## 🤝 Credits & Acknowledgments
This project was created and developed with the assistance of modern AI tools:
* **Logic & Python Watchdog:** Co-developed with the help of **DeepSeek AI**.
* **Extension UI & HTML/JS Refactoring:** Co-developed with the help of **Gemini AI**.

---

### 📜 License

This project is open-source and licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see the [LICENSE](LICENSE) file for details.

---

*Created by [6ProCoder](https://github.com/6ProCoder)*
