# 🎥 YouTube Pure Lite

> **Zero-bloat YouTube.** Watch YouTube without the heavy Polymer web app, with full codec control, custom quality forcing, PiP, and ultra-lite UI stripping.

![Manifest V3](https://shields.io)
[![License: MIT](https://shields.io)](LICENSE)

---

## ✨ Features

### 🎬 Native Player with Stripped UI

- **Native YouTube player** stays intact → **video always visible**, PiP works, **Google Watch History records 100% automatically**
- **25+ Clean UI toggles** hide bloat (comments, sidebar, shorts, ads, etc.) — both desktop (`ytd-*`) and mobile (`ytm-*`) YouTube
- **MutationObserver** physically removes heavy DOM nodes to free RAM

### 🎞️ Codec & FPS Control

- **Block AV1** / **VP9** / **VP8** / **H.264** video codecs
- **Block Opus** / **AAC** audio codecs
- **Max FPS** limiter (`60` / `30`)
- **Disable Loudness Normalization** — keep audio flat & raw

### 🎮 Gaming PiP Mode

- Toggle that **hides the entire background page** while in Picture-in-Picture
- **Auto-drops to 144p** when entering PiP (configurable quality)
- **Auto-restores** preferred quality on exit
- **Alt + A** keyboard shortcut for PiP

### ⚡ Quality & Speed

- **Preferred Quality** (144p → 1080p / Auto) — applied **once** per video
- **Fullscreen Quality** — applied once on fullscreen transition
- **Playback Speed** (0.25× → 4×) — applied once, doesn't override manual changes
- **Voice Boost** (up to 2×) via Web Audio API
- **Stable Volume** — even loudness via DynamicsCompressor

### 🛡️ Ultra-Lite Network Blocker

| Rule | What it blocks |
|------|---------------|
| 🎞️ **Storyboards & Hover Previews** | `https://ytimg.com*`, `https://ytimg.com*` |
| 📊 **Heavy Telemetry** | `https://youtube.com`, `https://youtube.com` (watchtime **kept alive**) |
| 💬 **Comments & Live Chat API** | `https://youtube.com*`, `https://youtube.com*` |
| 🔤 **External Web Fonts** | `https://gstatic.com`, `https://googleapis.com` |

> ✅ **Zero playback impact:** `ptracking` and `watchtime` remain **unblocked** → **Google Watch History still records 100% automatically**

### 🎨 Visual & UX

- **Flat UI / Zero Animations** — eliminates GPU compositing overhead
- **Disable Ambient Mode / Glow**
- **Preload = none** — less bandwidth & RAM
- **Pause When Tab Hidden**
- **Audio-Only Mode** — 144p forced, video hidden, GPU idle

### 🚫 Block Player Images

- Network-level block of thumbnails & avatars **only on `/watch` pages** (Home/Search remain intact)
- Uses `declarativeNetRequest` with per-tab state from `ui_cleaner.js`

### 📝 Custom Watch History Sync

- **Save to Watch History** — toggle between `https://youtube.com` (records history) and `https://youtube-nocookie.com` (privacy)
- Because the native player is used, history is **always** recorded automatically

### 🎯 One-Click Presets

| Preset | Quality | Max FPS | Codecs Blocked | UI |
|--------|---------|---------|----------------|-----|
| 🍃 **Full Lite** | 144p | 30 | AV1, VP9 | All hidden |
| ⚖️ **Balanced** | 480p | 30 | AV1 | Partial |
| 🎬 **Full Quality** | Auto | 60 | None | Off |

---

## 🚀 Quick Start

### Installation

1. **Download the extension**
   - **Via Git (Branch):**
     ```bash
     git clone -b "YouTube Pure Lite" https://github.com
     cd youtube-pure-lite
     ```
   - **Via ZIP:** Switch to the **`YouTube Pure Lite`** branch on GitHub → click **Code** → **Download ZIP** and extract it.

2. **Load into Chrome / Edge / Brave**
   - Open `chrome://extensions/`
   - Enable **Developer mode** (top-right toggle)
   - Click **Load unpacked** and select the extracted extension folder

---

### 🤖 Built With

- **DeepSeek** — Core extension development, logic, and UI structure
- **Google Gemini** — Feature brainstorming, architecture review, and documentation

---

*Created by [6ProCoder](https://github.com)*
