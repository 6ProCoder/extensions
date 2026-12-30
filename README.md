## 📥 Import Custom Presets / Settings

This extension **starts with a clean, working default configuration** out of the box — no external files required.

## 💡 Pro Tip: Want Even More Control Over YouTube?

While **Lite Mode** makes every website lighter by switching to mobile User-Agents and blocking heavy assets, you can take YouTube optimization even further:

> **Want to make YouTube even lighter (or customize video codecs, resolution, and UI)?**  
> Download my companion extension **[YouTube Pure Lite](https://github.com/6ProCoder/extensions/tree/6ProCoder-youtube-pure-lite-extensions)** — it lets you force 144p/240p quality, block heavy AV1/VP9 codecs, cap FPS at 30, hide comments/shorts/clutter, and use Gaming PiP Mode while keeping your Watch History intact.

---


### 🎁 Optional: My Personal Configuration

If you want to start with **my curated preset setup** (14 mobile & lite profiles, YouTube force-enabled, Roblox excluded, fonts & stylesheets blocked), you can download the JSON file from this repository and load it manually.

#### Step 1: Download

Download the file [`presets/lite-mode.json`](presets/lite-mode.json) from this repository.

Or copy the raw content of the JSON file into a new local file (`lite-mode.json`).

#### Step 2: Load

1. Open the extension popup
2. Scroll to the bottom
3. Click **📥 Import**
4. Select the `lite-mode.json` file you downloaded
5. Done! All profiles, domain rules, and settings are now applied

### 🔄 What's Included in This Preset?

| Setting | Value |
|---------|-------|
| 🍃 **Current UA** | Opera 9.80 (Android 10, K) Chrome 159 |
| ⭐ **Saved Profiles** | 14 curated mobile & ultra-lite UAs |
| ✅ **Force-Enabled Sites** | `https://www.youtube.com`, `https://m.youtube.com` |
| 🚫 **Excluded Sites** | `https://www.roblox.com` |
| 🖼️ **Block Images** | ❎ OFF |
| 🎬 **Block Videos** | ✅ ON |
| 🎨 **Block Fonts** | ✅ ON |
| 📄 **Block Stylesheets** | ❎ OFF |
| 🌐 **Block 3rd-Party Requests** | ❎ OFF |
| 📡 **Block WebSockets & Beacon** | ❎ OFF |
| 🖼️ **Block Iframes** | ✅ ON |
| ⚡ **Block XHR / Fetch API** | ❎ OFF |
| 🚫 **Block JavaScript** | ❎ OFF |
| 🎯 **Block Analytics & Trackers** | ✅ ON |
| 🔗 **Strip Tracking URL Params** | ✅ ON |
| 📞 **Disable WebRTC (Anti-IP Leak)** | ✅ ON |
| 🎞️ **Kill CSS Animations** | ✅ ON |
| 💾 **Save-Data** | ✅ ON |
| 🎛️ **Builder Size** | 8 parts |

### 🛠️ Customizing After Import

Once imported, you can freely:

- **Add / remove** profiles via the `⭐ Save Current Profile` button
- **Modify** the UA via the 8-part builder
- **Toggle** any media blocking option live
- **Force-enable** or **exclude** any site from the popup header
- **Export** your modified configuration back to JSON

All changes are saved automatically in `chrome.storage.local` — no need to click "Save & Apply" for toggle changes.

### 🔒 Safety

The import is **non-destructive**:

- ✅ Merges profiles (deduplicated by name)
- ✅ Merges domain lists (deduplicated)
- ✅ Never deletes your existing profiles
- ✅ Invalid JSON → no changes applied

### 🤖 Built With

- **DeepSeek** — Core extension development, logic, and UI structure
- **Google Gemini** — Feature brainstorming, architecture review, and documentation

### 📜 License

This project is open-source and licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see the [LICENSE](LICENSE) file for details.

---

*Created by [6ProCoder](https://github.com/6ProCoder)*
