# 🧠 Break Timer Strict Loop (Extensions)

<p align="center">
  <img src="screenshots/screenshots%20(Greek)/logo.png" alt="Break Timer Logo" width="200"/>
  <img src="screenshots/screenshots%20(English)/logo.png" alt="Break Timer Logo" width="400"/>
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

## ✨ Features

* **Strict Blackout:** When break time starts, all web pages are covered with a dark overlay.
* **Smart Media Detection:** If you are watching a video (YouTube, Netflix, etc.) or listening to music, the break is delayed until you pause.
* **System Tray Watchdog (Python):** Includes a custom `watchdog.exe` that monitors the extension. If the browser freezes or crashes the extension, the watchdog automatically resets it or minimizes the browser to force you to rest.
* **Weekly Tracking:** Keeps a log of your total break time per day for the current week.
* **Password Protection:** Prevents you from cheating and skipping your much-needed breaks.
* **Customizable Hotkeys:** Change shortcuts easily via the Watchdog GUI.

---

## 📥 How to Install (Step-by-Step)

### 1. The Extension
1. Download or clone this repository.
2. Open your Chromium-based browser (Chrome, Opera, Edge, Brave, etc.).
3. Go to `chrome://extensions/` (or `opera://extensions/`).
4. Enable **Developer Mode** (top right corner).
5. Click **Load unpacked** and select either the `Break-Timer-English` or `Break-Timer-Greek` folder.
6. **Set your password:** Open the `setup.bat` file inside the extension folder, type your new password, and press Enter. *(This updates both the extension and the watchdog).*

### 2. The Watchdog (Optional but Recommended)
The `watchdog.exe` ensures you can't bypass the timer by messing with the browser.
1. Navigate to the `watchdog_exe` folder.
2. Run `watchdog.exe`.
3. The watchdog runs silently in the background. You can press **`Ctrl + Alt + Shift + Q`** to open its control panel (you will need the password you set earlier).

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

## ⚠️ Important Notice
Please note that the `password.hash` file has been removed from this repository for security reasons. When you install the extension, you **must** run `setup.bat` to generate your own secure password hash. 

---
*Created by [6ProCoder](https://github.com/6ProCoder)*
