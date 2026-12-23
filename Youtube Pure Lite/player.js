// player.js
"use strict";

const EMBED_BASE_HISTORY    = "https://www.youtube.com/embed/";
const EMBED_BASE_NOCOOKIE   = "https://www.youtube-nocookie.com/embed/";

const frame       = document.getElementById("playerFrame");
const fullBtn     = document.getElementById("fullBtn");
const urlInput    = document.getElementById("urlInput");
const watchBtn    = document.getElementById("watchBtn");
const errorBox    = document.getElementById("errorBox");
const pipHint     = document.getElementById("pipHint");
const qualityPill = document.getElementById("qualityPill");
const speedPill   = document.getElementById("speedPill");

let currentVideoId = "";

function extractVideoId(input) {
  if (!input || typeof input !== "string") return null;
  const s = input.trim();
  if (!s) return null;

  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;

  let m = s.match(/(?:youtu\.be\/)([A-Za-z0-9_-]{11})/);
  if (m) return m[1];
  m = s.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/);
  if (m) return m[1];
  m = s.match(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/);
  if (m) return m[1];
  m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/);
  if (m) return m[1];
  m = s.match(/youtube\.com\/live\/([A-Za-z0-9_-]{11})/);
  if (m) return m[1];

  return null;
}

function renderError(title, hint) {
  errorBox.textContent = "";
  const t = document.createElement("div");
  t.textContent = title;
  errorBox.appendChild(t);
  if (hint) {
    const h = document.createElement("div");
    h.textContent = hint;
    errorBox.appendChild(h);
  }
  errorBox.classList.add("visible");
}

function readSettings() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(
        ["autoplay", "captions", "captionLang", "saveHistory"],
        (res) => {
          resolve({
            autoplay: res.autoplay !== false,
            captions: res.captions === true,
            captionLang: res.captionLang || "auto",
            saveHistory: res.saveHistory !== false
          });
        }
      );
    } catch (_) {
      resolve({ autoplay: true, captions: false, captionLang: "auto", saveHistory: true });
    }
  });
}

async function buildEmbedUrl(videoId) {
  const s = await readSettings();
  const params = new URLSearchParams();
  params.set("rel", "0");
  params.set("modestbranding", "1");
  params.set("playsinline", "1");
  params.set("enablejsapi", "1");
  params.set("autoplay", s.autoplay ? "1" : "0");
  params.set("cc_load_policy", s.captions ? "1" : "0");
  if (s.captions && s.captionLang && s.captionLang !== "auto") {
    params.set("cc_lang_pref", s.captionLang);
  }
  const base = s.saveHistory ? EMBED_BASE_HISTORY : EMBED_BASE_NOCOOKIE;
  return `${base}${videoId}?${params.toString()}`;
}

async function loadVideo(videoId) {
  if (!videoId) {
    renderError("⚠️ No video loaded.", "Paste a YouTube URL above and click Watch.");
    return;
  }
  errorBox.classList.remove("visible");
  errorBox.textContent = "";
  currentVideoId = videoId;
  frame.src = await buildEmbedUrl(videoId);
  fullBtn.href = `https://www.youtube.com/watch?v=${videoId}`;

  try {
    const newUrl = chrome.runtime.getURL("player.html") + "?v=" + encodeURIComponent(videoId);
    history.replaceState({ v: videoId }, "", newUrl);
  } catch (_) {}
}

function handleWatch() {
  const raw = urlInput.value;
  const id = extractVideoId(raw);
  if (!id) {
    renderError("⚠️ Could not find a video ID in that URL.", "Try youtube.com/watch?v=... or just the 11-char ID.");
    return;
  }
  loadVideo(id);
  urlInput.blur();
}

watchBtn.addEventListener("click", handleWatch);
urlInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); handleWatch(); }
});

fullBtn.addEventListener("click", () => {
  try { chrome.runtime.sendMessage({ type: "SET_BYPASS" }); } catch (_) {}
});

// Quality pill → tell iframe
qualityPill.addEventListener("change", () => {
  if (!qualityPill.value) return;
  try {
    frame.contentWindow.postMessage(
      { __pure_lite_cmd__: true, cmd: "setQuality", quality: qualityPill.value },
      "*"
    );
  } catch (_) {}
  qualityPill.value = "";
});

// Speed pill → tell iframe
speedPill.addEventListener("change", () => {
  if (!speedPill.value) return;
  const speed = parseFloat(speedPill.value);
  if (isNaN(speed)) return;
  try {
    frame.contentWindow.postMessage(
      { __pure_lite_cmd__: true, cmd: "setSpeed", speed },
      "*"
    );
  } catch (_) {}
  speedPill.value = "";
});

window.addEventListener("keydown", (e) => {
  if (e.altKey && e.key && e.key.toLowerCase() === "a") {
    e.preventDefault();
    try {
      frame.contentWindow.postMessage({ __pure_lite_cmd__: true, cmd: "pipToggle" }, "*");
    } catch (_) {}
  }
}, true);

function onFullscreenChange() {
  try {
    const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    frame.contentWindow.postMessage(
      { __pure_lite_cmd__: true, cmd: "fullscreenChange", isFullscreen: isFs },
      "*"
    );
  } catch (_) {}
}

document.addEventListener("fullscreenchange", onFullscreenChange);
document.addEventListener("webkitfullscreenchange", onFullscreenChange);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.autoplay || changes.captions || changes.captionLang || changes.saveHistory) {
    if (currentVideoId) loadVideo(currentVideoId);
  }
});

// ---- Window Zoom from iframe: hide .topbar ----
window.addEventListener("message", (e) => {
  const d = e.data;
  if (!d || d.__pure_lite_cmd__ !== true) return;
  if (d.type !== "PURE_LITE_WINDOW_ZOOM") return;
  const active = d.active === true;
  document.body.classList.toggle("zoom-active", active);
});

(async function init() {
  let initial = "";
  try {
    initial = new URL(window.location.href).searchParams.get("v") || "";
  } catch (_) {}

  if (initial && /^[A-Za-z0-9_-]{11}$/.test(initial)) {
    urlInput.value = `https://www.youtube.com/watch?v=${initial}`;
    await loadVideo(initial);
  } else {
    renderError("⚠️ No video loaded.", "Paste a YouTube URL above and click Watch.");
    urlInput.focus();
  }

  setTimeout(() => pipHint.classList.add("fade"), 6000);
})();