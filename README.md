## 📥 Import Custom Presets / Settings

This extension **starts with a clean, working default configuration** out of the box — no external files required.

## 💡 Pro Tip: Make It Even Lighter

To stop YouTube from auto-playing thumbnail previews on hover and reduce resource usage even further:

1. Go to [YouTube Playback & Performance Settings](https://www.youtube.com/account_playback).
2. Under **Browsing**, turn **OFF** **Video previews**.

> **Don't want to bother with manual settings (or want an even lighter experience)?**  
> You can simply download my companion extension **[Lite Mode](https://github.com/6ProCoder/extensions/tree/6ProCoder-lite-mode-extensions)** — it automatically forces YouTube's ultra-light mobile version (`m.youtube.com`), enables `Save-Data`, and blocks heavy fonts and stylesheets across the entire web.

---


### 🎁 Optional: My Personal Configuration

If you want to start with **my curated preset setup** (240p default / 480p fullscreen / 144p PiP, 30 FPS cap, AV1 & VP9 blocked, Gaming PiP enabled, and distraction-free watch page UI), you can download the JSON file from this repository and load it manually.

#### Step 1: Download

Download the file [`presets/youtube-pure-lite.json`](presets/youtube-pure-lite.json) from this repository.

Or copy the raw content of the JSON file into a new local file (`youtube-pure-lite.json`).

#### Step 2: Load

1. Open the extension popup
2. Scroll to the bottom
3. Click **📥 Import**
4. Select the `youtube-pure-lite.json` file you downloaded
5. Done! All quality rules, codec filters, network blockers, and UI toggles are now applied

### 🔄 What's Included in This Preset?

| Setting | Value |
|---------|-------|
| 🎮 **Gaming PiP Mode** | ✅ ON (drops to 144p `tiny`) |
| 📺 **Preferred Quality** | 240p (`small`) |
| 🖥️ **Fullscreen Quality** | 480p (`large`) |
| 🎞️ **Max FPS / Codecs** | 30 FPS — AV1 & VP9 blocked |
| ⏩ **Playback Speed** | 1.3× (Loudness Normalization OFF) |
| 🎨 **Visual & Performance** | Flat UI, Preload `none`, Ambient OFF |
| 🛡️ **Network Blocker** | Telemetry, Comments API & Web Fonts blocked (Storyboards ON) |
| 🧹 **Clean UI** | Watch page clutter hidden (Home, Shorts & Sidebar kept visible) |
| 📝 **Watch History** | ❎ OFF (`saveHistory: false`) |

### 🛠️ Customizing After Import

Once imported, you can freely:

- **Switch** quality presets (`Full Lite`, `Balanced`, `Full Quality`) or customize each resolution individually
- **Toggle** any video/audio codec blocker or FPS cap
- **Adjust** playback speed, Voice Boost, or Stable Volume
- **Enable / disable** any of the 25+ Clean UI & Network Blocker rules live
- **Export** your modified configuration back to JSON

All changes are saved automatically in `chrome.storage.local` — no extra steps required.

### 🔒 Safety

The import is **non-destructive**:

- ✅ Safely updates recognized settings keys
- ✅ Preserves default fallbacks for any missing fields
- ✅ Invalid JSON → no changes applied

---

### 🤖 Built With

- **DeepSeek** — Core extension development, logic, and UI structure
- **Google Gemini** — Feature brainstorming, architecture review, and documentation

---

### 📜 License

This project is open-source and licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see the [LICENSE](LICENSE) file for details.

---

*Created by [6ProCoder](https://github.com/6ProCoder)*
