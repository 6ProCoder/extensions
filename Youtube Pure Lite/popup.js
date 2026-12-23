// popup.js
"use strict";

const CLEAN_UI_TOGGLES = [
  "hideSidebar", "hideRecommended", "hideLiveChat", "hidePlaylist",
  "hideEndScreenFeed", "hideEndScreenCards", "disableAnnotations",
  "disableAutoplay",
  "hideComments", "hideVideoInfo", "hideButtonsBar", "hideChannel",
  "hideDescription", "hideMerch", "hideFundraiser", "hideProfilePhotos",
  "hideHomeFeed", "hideShorts", "hideMixes", "hideInaptSearch",
  "hideTopHeader", "hideNotifications", "hideExplore",
  "hideSubscriptions", "hideMoreFromYT",
  "hideFloatingButtons"
];

const CLEAN_UI_DEFAULTS = {
  hideSidebar: false, hideRecommended: false, hideHomeFeed: false,
  hideShorts: false, hideTopHeader: false,
  hideLiveChat: true, hidePlaylist: true, hideFundraiser: true,
  hideEndScreenFeed: true, hideEndScreenCards: true, hideComments: true,
  hideProfilePhotos: true, hideMixes: true, hideMerch: true,
  hideVideoInfo: true, hideButtonsBar: true, hideChannel: true,
  hideDescription: true, hideNotifications: true, hideInaptSearch: true,
  hideExplore: true, hideMoreFromYT: true, hideSubscriptions: true,
  disableAutoplay: true, disableAnnotations: true,
  hideFloatingButtons: false
};

const NETWORK_BLOCKER_TOGGLES = [
  "blockPlayerImages", "blockStoryboards", "blockTelemetry",
  "blockCommentsApi", "blockWebFonts"
];

const DEFAULTS = {
  isEnabled: true,
  maxFps: "60",
  blockAV1: false, blockVP9: false, blockVP8: false, blockH264: false,
  blockOpus: false, blockAAC: false,
  disableLoudness: true,
  preferredQuality: "small",
  fullscreenQuality: "hd720",
  pipQuality: "small",
  restoreQualityOnFsExit: true,
  hideAmbient: true,
  preloadNone: true,
  pauseBackground: true,
  flatUI: false,
  autoplay: true,
  saveHistory: true,
  captions: false,
  captionLang: "auto",
  playbackSpeed: 1.0,
  voiceBoost: false,
  stableVolume: false,
  cleanUI: true,
  blockPlayerImages: true,
  gamingPipMode: true,
  blockStoryboards: true,
  blockTelemetry: true,
  blockCommentsApi: true,
  blockWebFonts: true
};
for (const k of CLEAN_UI_TOGGLES) DEFAULTS[k] = CLEAN_UI_DEFAULTS[k] === true;

const SIMPLE_TOGGLES = [
  "isEnabled",
  "blockAV1", "blockVP9", "blockVP8", "blockH264",
  "blockOpus", "blockAAC", "disableLoudness",
  "hideAmbient", "preloadNone", "pauseBackground",
  "flatUI",
  "autoplay", "saveHistory",
  "captions", "voiceBoost", "stableVolume",
  "gamingPipMode",
  "restoreQualityOnFsExit",
  ...NETWORK_BLOCKER_TOGGLES
];

const ALL_TOGGLES = [...SIMPLE_TOGGLES, "cleanUI", ...CLEAN_UI_TOGGLES];

const FULL_LITE_HIDE = {};
for (const k of CLEAN_UI_TOGGLES) FULL_LITE_HIDE[k] = true;

const BALANCED_HIDE = {
  hideSidebar: false, hideRecommended: false, hideLiveChat: false,
  hidePlaylist: false, hideEndScreenFeed: true, hideEndScreenCards: true,
  disableAnnotations: true, disableAutoplay: false,
  hideComments: true, hideVideoInfo: false, hideButtonsBar: false,
  hideChannel: false, hideDescription: false, hideMerch: true,
  hideFundraiser: false, hideProfilePhotos: false,
  hideHomeFeed: false, hideShorts: true, hideMixes: false,
  hideInaptSearch: true,
  hideTopHeader: false, hideNotifications: false, hideExplore: false,
  hideSubscriptions: false, hideMoreFromYT: false
};

const FULL_QUALITY_HIDE = {};
for (const k of CLEAN_UI_TOGGLES) FULL_QUALITY_HIDE[k] = false;

const PRESETS = {
  "full-lite": {
    preferredQuality: "tiny", fullscreenQuality: "large", maxFps: "30",
    pipQuality: "tiny",
    blockAV1: true, blockVP9: true, blockVP8: false, blockH264: false,
    blockOpus: false, blockAAC: false, disableLoudness: true,
    flatUI: true, hideAmbient: true, preloadNone: true, pauseBackground: true,
    cleanUI: true, blockPlayerImages: true, gamingPipMode: true,
    blockStoryboards: true, blockTelemetry: true,
    blockCommentsApi: true, blockWebFonts: true,
    ...FULL_LITE_HIDE
  },
  "balanced": {
    preferredQuality: "large", fullscreenQuality: "hd720", maxFps: "30",
    pipQuality: "small",
    blockAV1: true, blockVP9: false, blockVP8: false, blockH264: false,
    blockOpus: false, blockAAC: false, disableLoudness: false,
    flatUI: true, hideAmbient: true, preloadNone: false, pauseBackground: false,
    cleanUI: true, blockPlayerImages: false, gamingPipMode: true,
    blockStoryboards: true, blockTelemetry: false,
    blockCommentsApi: true, blockWebFonts: true,
    ...BALANCED_HIDE
  },
  "full-quality": {
    preferredQuality: "auto", fullscreenQuality: "hd1080", maxFps: "60",
    pipQuality: "same",
    blockAV1: false, blockVP9: false, blockVP8: false, blockH264: false,
    blockOpus: false, blockAAC: false, disableLoudness: false,
    flatUI: false, hideAmbient: false, preloadNone: false, pauseBackground: false,
    cleanUI: false, blockPlayerImages: false, gamingPipMode: false,
    blockStoryboards: false, blockTelemetry: false,
    blockCommentsApi: false, blockWebFonts: false,
    ...FULL_QUALITY_HIDE
  }
};

const dot                 = document.getElementById("dot");
const statusEl            = document.getElementById("status");
const saveBtn             = document.getElementById("saveBtn");
const maxFpsEl            = document.getElementById("maxFps");
const qualityEl           = document.getElementById("preferredQuality");
const fullscreenQualityEl = document.getElementById("fullscreenQuality");
const pipQualityEl        = document.getElementById("pipQuality");
const captionLangEl       = document.getElementById("captionLang");
const speedSlider         = document.getElementById("speedSlider");
const speedNumber         = document.getElementById("speedNumber");
const presetBtns          = document.querySelectorAll(".preset-btn");

function setStatus(msg) { statusEl.textContent = msg || ""; }
function updateDot() {
  const isEnabled = document.getElementById("isEnabled").checked === true;
  dot.classList.toggle("active", isEnabled);
}

function clampSpeed(v) {
  let n = parseFloat(v);
  if (isNaN(n)) n = 1.0;
  n = Math.min(4.0, Math.max(0.25, n));
  return Math.round(n * 20) / 20;
}

function syncSpeedInputs(source) {
  if (source === "slider") {
    speedNumber.value = parseFloat(speedSlider.value).toFixed(2);
  } else if (source === "number") {
    const v = clampSpeed(speedNumber.value);
    speedSlider.value = v;
    speedNumber.value = v.toFixed(2);
  }
}

speedSlider.addEventListener("input", () => syncSpeedInputs("slider"));
speedNumber.addEventListener("input", () => syncSpeedInputs("number"));
speedNumber.addEventListener("blur", () => {
  speedNumber.value = clampSpeed(speedNumber.value).toFixed(2);
});

function applyPresetToForm(presetKey) {
  const p = PRESETS[presetKey];
  if (!p) return;
  for (const key of ALL_TOGGLES) {
    if (key === "isEnabled") continue;
    if (key in p) {
      const el = document.getElementById(key);
      if (el) el.checked = p[key] === true;
    }
  }
  if ("maxFps" in p) maxFpsEl.value = String(p.maxFps);
  if ("preferredQuality" in p) qualityEl.value = p.preferredQuality;
  if ("fullscreenQuality" in p) fullscreenQualityEl.value = p.fullscreenQuality;
  if ("pipQuality" in p) pipQualityEl.value = p.pipQuality;
  presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.preset === presetKey));
  setStatus("Preset applied — click Save & Apply");
}

async function loadState() {
  const res = await chrome.storage.local.get(Object.keys(DEFAULTS));
  const state = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    if (res[k] !== undefined) state[k] = res[k];
  }
  if (res.block60fps === true && res.maxFps === undefined) state.maxFps = "30";
  if (state.maxFps !== "60" && state.maxFps !== "30") state.maxFps = "30";

  for (const key of ALL_TOGGLES) {
    const el = document.getElementById(key);
    if (el) el.checked = state[key] === true;
  }
  maxFpsEl.value            = String(state.maxFps || "60");
  qualityEl.value           = state.preferredQuality || DEFAULTS.preferredQuality;
  fullscreenQualityEl.value = state.fullscreenQuality || DEFAULTS.fullscreenQuality;
  pipQualityEl.value        = state.pipQuality || DEFAULTS.pipQuality;
  captionLangEl.value       = state.captionLang || "auto";

  const spd = clampSpeed(state.playbackSpeed ?? 1.0);
  speedSlider.value = spd;
  speedNumber.value = spd.toFixed(2);
  updateDot();

  for (const [name, p] of Object.entries(PRESETS)) {
    let match = true;
    for (const [k, v] of Object.entries(p)) {
      if (k === "preferredQuality" || k === "fullscreenQuality" ||
          k === "maxFps" || k === "pipQuality") {
        if (String(state[k]) !== String(v)) { match = false; break; }
      } else if (state[k] !== v) { match = false; break; }
    }
    if (match) {
      presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.preset === name));
      break;
    }
  }
}

async function writeLive(payload) {
  try { await chrome.storage.local.set(payload); } catch (_) {}
}

async function saveAll() {
  const payload = {};
  for (const key of ALL_TOGGLES) {
    const el = document.getElementById(key);
    if (el) payload[key] = el.checked === true;
  }
  payload.maxFps            = String(maxFpsEl.value || "60");
  payload.preferredQuality  = qualityEl.value || DEFAULTS.preferredQuality;
  payload.fullscreenQuality = fullscreenQualityEl.value || DEFAULTS.fullscreenQuality;
  payload.pipQuality        = pipQualityEl.value || DEFAULTS.pipQuality;
  payload.captionLang       = captionLangEl.value || "auto";
  payload.playbackSpeed     = clampSpeed(speedNumber.value);

  try { await chrome.storage.local.remove("block60fps"); } catch (_) {}
  await chrome.storage.local.set(payload);
  try { await chrome.runtime.sendMessage({ type: "SETTINGS_CHANGED" }); }
  catch (_) {}
}

function attachLiveListeners() {
  for (const key of ALL_TOGGLES) {
    const el = document.getElementById(key);
    if (!el) continue;
    el.addEventListener("change", () => {
      const payload = {};
      payload[key] = el.checked === true;
      writeLive(payload);
      if (key === "isEnabled") updateDot();
    });
  }
  maxFpsEl.addEventListener("change", () => writeLive({ maxFps: String(maxFpsEl.value || "60") }));
  qualityEl.addEventListener("change", () => writeLive({ preferredQuality: qualityEl.value || DEFAULTS.preferredQuality }));
  fullscreenQualityEl.addEventListener("change", () => writeLive({ fullscreenQuality: fullscreenQualityEl.value || DEFAULTS.fullscreenQuality }));
  pipQualityEl.addEventListener("change", () => writeLive({ pipQuality: pipQualityEl.value || DEFAULTS.pipQuality }));
  captionLangEl.addEventListener("change", () => writeLive({ captionLang: captionLangEl.value || "auto" }));

  let speedDebounce = null;
  const pushSpeed = () => writeLive({ playbackSpeed: clampSpeed(speedNumber.value) });
  speedSlider.addEventListener("input", () => {
    syncSpeedInputs("slider");
    if (speedDebounce) clearTimeout(speedDebounce);
    speedDebounce = setTimeout(pushSpeed, 250);
  });
  speedSlider.addEventListener("change", () => { syncSpeedInputs("slider"); pushSpeed(); });
  speedNumber.addEventListener("change", () => { syncSpeedInputs("number"); pushSpeed(); });
}

document.getElementById("isEnabled").addEventListener("change", () => {
  updateDot();
  setStatus("Live — settings applied instantly");
});

presetBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    applyPresetToForm(btn.dataset.preset);
    saveAll();
    setStatus("Preset applied live ✓");
  });
});

saveBtn.addEventListener("click", async () => {
  setStatus("Saving...");
  await saveAll();
  setStatus("Saved live ✓ (no reload needed)");
});

(async () => {
  await loadState();
  attachLiveListeners();
  // =================================================================
// 📤 EXPORT / 📥 IMPORT SETTINGS
// =================================================================
const exportBtn  = document.getElementById("exportBtn");
const importBtn  = document.getElementById("importBtn");
const importFile = document.getElementById("importFile");

// Όλα τα keys που κάνουμε export/import (τα ίδια με DEFAULTS)
const EXPORT_KEYS = Object.keys(DEFAULTS);

function buildExportPayload(currentState) {
  const payload = {
    _meta: {
      extension: "YouTube Pure Lite",
      version: chrome.runtime.getManifest().version,
      exportedAt: new Date().toISOString()
    },
    settings: {}
  };
  for (const k of EXPORT_KEYS) {
    if (currentState[k] !== undefined) {
      payload.settings[k] = currentState[k];
    }
  }
  return payload;
}

async function getCurrentState() {
  const res = await chrome.storage.local.get(EXPORT_KEYS);
  const state = { ...DEFAULTS };
  for (const k of EXPORT_KEYS) {
    if (res[k] !== undefined) state[k] = res[k];
  }
  return state;
}

exportBtn.addEventListener("click", async () => {
  try {
    const state = await getCurrentState();
    const payload = buildExportPayload(state);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    // Filename: youtube-pure-lite-settings-YYYY-MM-DD-HHMM.json
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const fname =
      `youtube-pure-lite-settings-` +
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
      `-${pad(d.getHours())}${pad(d.getMinutes())}.json`;

    const a = document.createElement("a");
    a.href = url;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);

    setStatus(`Exported ✓ (${EXPORT_KEYS.length} settings)`);
  } catch (err) {
    setStatus("Export failed: " + String(err));
  }
});

importBtn.addEventListener("click", () => {
  importFile.value = ""; // reset so same file can be picked again
  importFile.click();
});

importFile.addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);

    // Accept both shapes: { settings: {...} } OR flat {...}
    const incoming =
      (parsed && typeof parsed.settings === "object" && parsed.settings !== null)
        ? parsed.settings
        : parsed;

    if (!incoming || typeof incoming !== "object") {
      setStatus("Invalid file: not an object.");
      return;
    }

    // Keep only known keys (ignore unknown keys / old removed features)
    const cleaned = {};
    for (const k of EXPORT_KEYS) {
      if (incoming[k] !== undefined) {
        // Light type-check: booleans stay booleans, strings stay strings, numbers stay numbers
        const def = DEFAULTS[k];
        if (typeof def === "boolean") {
          cleaned[k] = incoming[k] === true;
        } else if (typeof def === "number") {
          const n = parseFloat(incoming[k]);
          if (!isNaN(n)) cleaned[k] = n;
        } else {
          cleaned[k] = String(incoming[k]);
        }
      }
    }

    if (Object.keys(cleaned).length === 0) {
      setStatus("Invalid file: no recognized settings.");
      return;
    }

    // Save to storage
    try { await chrome.storage.local.remove("block60fps"); } catch (_) {}
    await chrome.storage.local.set(cleaned);

    // Notify background (DNR rules)
    try { await chrome.runtime.sendMessage({ type: "SETTINGS_CHANGED" }); }
    catch (_) {}

    // Reload popup state from storage → reflects immediately in UI
    await loadState();

    const count = Object.keys(cleaned).length;
    setStatus(`Imported ✓ (${count} settings applied live)`);
  } catch (err) {
    setStatus("Import failed: " + String(err));
  }
});
})();