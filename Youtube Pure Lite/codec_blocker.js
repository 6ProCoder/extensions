// codec_blocker.js
"use strict";
(function () {
  const DEFAULTS = {
    isEnabled: true,
    maxFps: "60",
    blockAV1: false, blockVP9: false, blockVP8: false, blockH264: false,
    blockOpus: false, blockAAC: false,
    disableLoudness: true,
    preferredQuality: "small",
    fullscreenQuality: "hd720",
    pipQuality: "small",
    hideAnnotations: true,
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
    gamingPipMode: true,
    cleanUI: true,
    hideFloatingButtons: false,
    restoreQualityOnFsExit: true
  };

  let settings = { ...DEFAULTS };
  let isFullscreen = false;
  let isPiPActive = false;
  let gamingRestoreState = null;
  let settingsReady = false;

  const appliedOncePerVideo = new WeakSet();
  let lastSpeedApplied = null;
  let qualityBeforeFullscreen = null;

  // =================================================================
  // 1. CODEC / FPS FILTER
  // =================================================================
  function extractFramerate(mime) {
    const m = mime.match(/framerate\s*=\s*(\d+)/i);
    return m ? parseInt(m[1], 10) : null;
  }

  function shouldReject(mime) {
    if (!mime || typeof mime !== "string") return false;
    if (!settings.isEnabled) return false;
    const m = mime.toLowerCase();

    const maxFps = parseInt(settings.maxFps, 10);
    if (!isNaN(maxFps) && maxFps <= 30) {
      const fps = extractFramerate(m);
      if (fps !== null && fps > 30) return true;
    }

    if (settings.blockAV1  && /\bav01\b/.test(m))                         return true;
    if (settings.blockVP9  && (/\bvp09\b/.test(m) || /\bvp9\b/.test(m)))  return true;
    if (settings.blockVP8  && /\bvp8\b/.test(m))                          return true;
    if (settings.blockH264 && /\bavc1\b/.test(m))                         return true;
    if (settings.blockOpus && /\bopus\b/.test(m))                         return true;
    if (settings.blockAAC  && /\bmp4a\b/.test(m))                         return true;

    return false;
  }

  try {
    const realMSTS = MediaSource.isTypeSupported.bind(MediaSource);
    MediaSource.isTypeSupported = function (type) {
      try { if (shouldReject(type)) return false; } catch (_) {}
      return realMSTS(type);
    };
  } catch (_) {}

  try {
    const realCPT = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (type) {
      try { if (shouldReject(type)) return ""; } catch (_) {}
      return realCPT.apply(this, arguments);
    };
  } catch (_) {}

  // =================================================================
  // 2. QUALITY
  // =================================================================
  const QUALITY_MAP = {
    tiny: "tiny", small: "small", medium: "medium",
    large: "large", hd720: "hd720", hd1080: "hd1080", auto: null
  };

  function resolveQualityKey() {
    if (settings.isEnabled && settings.gamingPipMode && isPiPActive) {
      if (settings.pipQuality === "same") return settings.preferredQuality;
      return settings.pipQuality;
    }
    if (isFullscreen) {
      if (settings.fullscreenQuality === "same") return settings.preferredQuality;
      return settings.fullscreenQuality;
    }
    return settings.preferredQuality;
  }

  function targetQualityNow() {
    const key = resolveQualityKey();
    return QUALITY_MAP[key] || null;
  }

  function applyQualityOnce() {
    try {
      if (!settings.isEnabled) return;
      const q = targetQualityNow();
      if (!q) return;
      const player = document.getElementById("movie_player");
      if (!player) return;
      if (typeof player.setPlaybackQualityRange !== "function") return;
      if (typeof player.setPlaybackQuality !== "function") return;
      try { player.setPlaybackQualityRange(q, q); } catch (_) {}
      try { player.setPlaybackQuality(q); } catch (_) {}
    } catch (_) {}
  }

  let initPollCount = 0;
  const initPollInterval = setInterval(() => {
    initPollCount++;
    const player = document.getElementById("movie_player");
    if (!player) {
      if (initPollCount > 40) clearInterval(initPollInterval);
      return;
    }
    const video = document.querySelector("video");
    if (video && !appliedOncePerVideo.has(video)) {
      appliedOncePerVideo.add(video);
      applyQualityOnce();
      applySpeedOnce();
      clearInterval(initPollInterval);
    }
    if (initPollCount > 40) clearInterval(initPollInterval);
  }, 250);

  // =================================================================
  // 3. CSS injection
  // =================================================================
  const STYLE_ID = "__pure_lite_style__";
  function applyLiteCss() {
    try {
      let style = document.getElementById(STYLE_ID);
      if (!style) {
        style = document.createElement("style");
        style.id = STYLE_ID;
        (document.head || document.documentElement).appendChild(style);
      }
      const rules = [];

      if (settings.isEnabled && settings.hideAnnotations) {
        rules.push(`
          .ytp-ce-element, .ytp-cards-teaser, .ytp-cards-button,
          .ytp-endscreen-content, .ytp-pause-overlay { display: none !important; }
        `);
      }
      if (settings.isEnabled && settings.hideAmbient) {
        rules.push(`
          .ytp-ambient-mode, .ytp-ambient-glow,
          ytd-watch-flexy[ambient-mode] #player-container-outer::before,
          ytd-watch-flexy[ambient-mode] #player-container-outer::after {
            display: none !important; background: none !important;
            box-shadow: none !important;
          }
        `);
      }
      if (settings.isEnabled && settings.flatUI) {
        rules.push(`
          *, *::before, *::after {
            animation: none !important; transition: none !important;
            box-shadow: none !important; filter: none !important;
            text-shadow: none !important; backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
          }
          .ytp-gradient-top, .ytp-gradient-bottom,
          .ytp-chrome-top, .ytp-chrome-bottom { background: transparent !important; }
        `);
      }
      // In fullscreen, do not let our styles force video size
      rules.push(`
        :fullscreen #movie_player,
        :fullscreen .html5-video-player,
        :fullscreen .html5-video-container,
        :fullscreen video.html5-main-video,
        html:fullscreen #movie_player,
        html:fullscreen .html5-video-player,
        html:fullscreen .html5-video-container,
        html:fullscreen video.html5-main-video {
          max-width: 100% !important;
          width: 100% !important;
          height: 100% !important;
          max-height: 100% !important;
          object-fit: contain !important;
        }
      `);
      if (settings.isEnabled && settings.gamingPipMode && isPiPActive) {
        rules.push(`
          body, body * { animation: none !important; transition: none !important; }
        `);
      }
      if (settings.isEnabled && settings.cleanUI && settings.hideFloatingButtons) {
        rules.push(`
          #__pure_lite_pip_btn__, #__pure_lite_subs_btn__, #__pure_lite_zoom_btn__ {
            display: none !important;
            opacity: 0 !important;
            visibility: hidden !important;
            pointer-events: none !important;
          }
        `);
      }

      style.textContent = rules.join("\n");
    } catch (_) {}
  }
  applyLiteCss();

  // =================================================================
  // 4. PLAYBACK SPEED
  // =================================================================
  function clampSpeed(v) {
    let n = parseFloat(v);
    if (isNaN(n)) n = 1.0;
    n = Math.min(4.0, Math.max(0.25, n));
    return Math.round(n * 20) / 20;
  }

  function updateYtSpeedLabel(speed) {
    try {
      // For 1x, let YouTube show "Κανονική"/"Normal" — don't force a label
      if (Math.abs(speed - 1.0) < 0.001) {
        // But if YouTube shows a non-1x label (stale), fix it back to "Κανονική"
        const sels = [
          'span.ytAttributedStringHost[role="text"]',
          '.ytwVariableSpeedControllerViewModelPlaybackSpeedDisplay'
        ];
        for (const sel of sels) {
          document.querySelectorAll(sel).forEach((el) => {
            const t = (el.textContent || "").trim();
            if (/^\d+(\.\d+)?x$/i.test(t) && t !== "1x") {
              el.textContent = "Κανονική";
            }
          });
        }
        return;
      }
      const label = speed.toFixed(2).replace(/\.?0+$/, "") + "x";
      const sels = [
        'span.ytAttributedStringHost[role="text"]',
        '.ytp-settings-menu .ytp-menuitem[aria-checked="true"] .ytp-menuitem-label',
        '.ytp-speed-button .ytp-button',
        '.ytwVariableSpeedControllerViewModelPlaybackSpeedDisplay'
      ];
      for (const sel of sels) {
        document.querySelectorAll(sel).forEach((el) => {
          const t = (el.textContent || "").trim();
          if (!t) return;
          const isSpeedValue =
            /^\d+(\.\d+)?x$/i.test(t) ||
            t === "Κανονική" || t === "Normal" ||
            t === "Κανονική ταχύτητα" || t === "Normal speed";
          if (isSpeedValue && t !== label) el.textContent = label;
        });
      }
    } catch (_) {}
  }

  function applySpeedOnce(force) {
    try {
      if (!settings.isEnabled) return;
      const speed = clampSpeed(settings.playbackSpeed);
      if (!force && lastSpeedApplied === speed) return;
      lastSpeedApplied = speed;
      const video = document.querySelector("video");
      if (!video) return;
      try { video.playbackRate = speed; } catch (_) {}
      try { updateYtSpeedLabel(speed); } catch (_) {}
    } catch (_) {}
  }

  function hookVideo(v) {
    if (!v || v.__pure_lite_hooked__) return;
    v.__pure_lite_hooked__ = true;
    const onReady = () => {
      if (appliedOncePerVideo.has(v)) return;
      appliedOncePerVideo.add(v);
      applyQualityOnce();
      applySpeedOnce(true);
    };
    v.addEventListener("loadedmetadata", onReady, { passive: true, once: true });
    v.addEventListener("play", onReady, { passive: true, once: true });

    // Sync settings.playbackSpeed when user changes speed via YouTube UI
    v.addEventListener("ratechange", () => {
      try {
        if (!settings.isEnabled) return;
        const cur = clampSpeed(v.playbackRate);
        if (Math.abs(cur - clampSpeed(settings.playbackSpeed)) > 0.001) {
          settings.playbackSpeed = cur;
          lastSpeedApplied = cur;
        }
        updateYtSpeedLabel(cur);
      } catch (_) {}
    }, { passive: true });
  }

  document.querySelectorAll("video").forEach(hookVideo);
  const videoObserver = new MutationObserver(() => {
    document.querySelectorAll("video").forEach(hookVideo);
  });
  try {
    videoObserver.observe(document.documentElement, { childList: true, subtree: true });
  } catch (_) {}

  // Sync settings.playbackSpeed when user clicks a preset speed button
  // in YouTube's variable-speed bottom sheet (1x / 1.25x / 1.5x / ...)
  document.addEventListener("click", (e) => {
    try {
      if (!settings.isEnabled) return;
      const t = e.target;
      if (!t || !t.closest) return;
      const btn = t.closest("ytw-variable-speed-controller-speed-button-view-model");
      if (!btn) return;
      const labelEl = btn.querySelector(".ytSpecButtonShapeNextButtonTextContent");
      if (!labelEl) return;
      const txt = (labelEl.textContent || "").trim();
      const m = txt.match(/^(\d+(?:\.\d+)?)x$/i);
      if (!m) return;
      const clickedSpeed = clampSpeed(parseFloat(m[1]));
      settings.playbackSpeed = clickedSpeed;
      lastSpeedApplied = clickedSpeed;
      // Apply immediately to the video so it actually changes
      const v = getActiveVideo();
      if (v) {
        try { v.playbackRate = clickedSpeed; } catch (_) {}
      }
      try { updateYtSpeedLabel(clickedSpeed); } catch (_) {}
    } catch (_) {}
  }, true);

  // =================================================================
  // 5. VOICE BOOST + STABLE VOLUME
  // =================================================================
  const audioEngine = {
    ctx: null, source: null, gain: null, compressor: null,
    currentVideo: null, failed: false
  };

  function disconnectAudioEngine() {
    try { if (audioEngine.source) audioEngine.source.disconnect(); } catch (_) {}
    try { if (audioEngine.gain) audioEngine.gain.disconnect(); } catch (_) {}
    try { if (audioEngine.compressor) audioEngine.compressor.disconnect(); } catch (_) {}
    audioEngine.source = null;
    audioEngine.gain = null;
    audioEngine.compressor = null;
    audioEngine.currentVideo = null;
  }

  function setupAudioEngine(video) {
    if (!video) return;
    if (audioEngine.failed) return;
    const wantVoice  = settings.isEnabled && settings.voiceBoost;
    const wantStable = settings.isEnabled && settings.stableVolume;
    if (!wantVoice && !wantStable) {
      if (audioEngine.currentVideo) disconnectAudioEngine();
      return;
    }
    if (audioEngine.currentVideo === video && audioEngine.ctx) {
      if (audioEngine.gain) {
        try { audioEngine.gain.gain.value = wantVoice ? 1.8 : 1.0; } catch (_) {}
      }
      if (audioEngine.compressor) {
        try {
          audioEngine.compressor.threshold.value = wantStable ? -24 : 0;
          audioEngine.compressor.ratio.value     = wantStable ? 12  : 1;
        } catch (_) {}
      }
      return;
    }
    disconnectAudioEngine();
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) { audioEngine.failed = true; return; }
      const ctx = new Ctx();
      audioEngine.ctx = ctx;
      const source = ctx.createMediaElementSource(video);
      audioEngine.source = source;
      const gain = ctx.createGain();
      gain.gain.value = wantVoice ? 1.8 : 1.0;
      audioEngine.gain = gain;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = wantStable ? -24 : 0;
      compressor.knee.value      = wantStable ? 30  : 0;
      compressor.ratio.value     = wantStable ? 12  : 1;
      compressor.attack.value    = 0.003;
      compressor.release.value   = 0.25;
      audioEngine.compressor = compressor;
      source.connect(gain);
      gain.connect(compressor);
      compressor.connect(ctx.destination);
      audioEngine.currentVideo = video;
      video.addEventListener("play", () => {
        if (ctx.state === "suspended") { try { ctx.resume(); } catch (_) {} }
      }, { passive: true });
      if (ctx.state === "suspended" && !video.paused) {
        try { ctx.resume(); } catch (_) {}
      }
    } catch (_err) {
      audioEngine.failed = true;
      disconnectAudioEngine();
      try { video.muted = false; video.volume = 1; } catch (_) {}
    }
  }

  function applyAudioEngine() {
    const wantVoice  = settings.isEnabled && settings.voiceBoost;
    const wantStable = settings.isEnabled && settings.stableVolume;
    if (!wantVoice && !wantStable) { disconnectAudioEngine(); return; }
    const videos = document.querySelectorAll("video");
    for (const v of videos) {
      if (!v.paused || v.readyState > 0) { setupAudioEngine(v); break; }
    }
  }

  // =================================================================
  // 6. Preload + Pause on hidden
  // =================================================================
  function applyPreloadNone() {
    try {
      if (!settings.isEnabled || !settings.preloadNone) return;
      const patch = () => {
        document.querySelectorAll("video").forEach((v) => {
          try { v.setAttribute("preload", "none"); } catch (_) {}
        });
      };
      patch();
      const obs = new MutationObserver(patch);
      obs.observe(document.documentElement, { childList: true, subtree: true });
    } catch (_) {}
  }
  applyPreloadNone();

  document.addEventListener("visibilitychange", () => {
    try {
      if (!settings.isEnabled || !settings.pauseBackground) return;
      if (document.pictureInPictureElement) return;
      if (document.hidden) {
        document.querySelectorAll("video").forEach((v) => {
          if (!v.paused) { try { v.pause(); } catch (_) {} }
        });
      }
    } catch (_) {}
  });

  // =================================================================
  // 7. Loudness override
  // =================================================================
  function applyLoudnessOverride() {
    try {
      if (!settings.isEnabled || !settings.disableLoudness) return;
      const clampLoudness = () => {
        try {
          if (window.ytInitialPlayerResponse) {
            const pr = window.ytInitialPlayerResponse;
            if (pr.playerConfig && pr.playerConfig.audioConfig) {
              pr.playerConfig.audioConfig.loudnessDb = 0;
              pr.playerConfig.audioConfig.perceptualLoudnessDb = 0;
            }
          }
          if (window.ytplayer && window.ytplayer.config &&
              window.ytplayer.config.args &&
              window.ytplayer.config.args.loudnessDb !== undefined) {
            window.ytplayer.config.args.loudnessDb = 0;
          }
        } catch (_) {}
      };
      clampLoudness();
      setTimeout(clampLoudness, 500);
      setTimeout(clampLoudness, 1500);
    } catch (_) {}
  }
  applyLoudnessOverride();

  // =================================================================
  // 8. SVG Icons
  // =================================================================
  const SVG_NS = "http://www.w3.org/2000/svg";

  function buildSvgIcon(paths) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    for (const p of paths) {
      if (p.type === "rect") {
        const r = document.createElementNS(SVG_NS, "rect");
        for (const [k, v] of Object.entries(p.attrs)) r.setAttribute(k, v);
        svg.appendChild(r);
      } else if (p.type === "path") {
        const el = document.createElementNS(SVG_NS, "path");
        for (const [k, v] of Object.entries(p.attrs)) el.setAttribute(k, v);
        svg.appendChild(el);
      } else if (p.type === "line") {
        const el = document.createElementNS(SVG_NS, "line");
        for (const [k, v] of Object.entries(p.attrs)) el.setAttribute(k, v);
        svg.appendChild(el);
      }
    }
    return svg;
  }

  function buildPipIcon() {
    return buildSvgIcon([
      { type: "rect", attrs: { x: "2", y: "4", width: "20", height: "16", rx: "2", ry: "2" } },
      { type: "rect", attrs: { x: "12", y: "12", width: "8", height: "6", rx: "1", ry: "1", fill: "currentColor" } }
    ]);
  }

  function buildSubsIcon() {
    return buildSvgIcon([
      { type: "rect", attrs: { x: "2", y: "5", width: "20", height: "14", rx: "2", ry: "2" } },
      { type: "path", attrs: { d: "M9.5 10.5a1.5 1.5 0 1 0 0 3" } },
      { type: "path", attrs: { d: "M16 10.5a1.5 1.5 0 1 0 0 3" } }
    ]);
  }

  function buildZoomIcon() {
    return buildSvgIcon([
      { type: "path", attrs: { d: "M4 9V4h5" } },
      { type: "path", attrs: { d: "M20 9V4h-5" } },
      { type: "path", attrs: { d: "M4 15v5h5" } },
      { type: "path", attrs: { d: "M20 15v5h-5" } }
    ]);
  }

  function buildCheckIcon() {
    return buildSvgIcon([
      { type: "path", attrs: { d: "M4 12l5 5L20 6" } }
    ]);
  }

  function buildXIcon() {
    return buildSvgIcon([
      { type: "path", attrs: { d: "M6 6l12 12M6 18L18 6" } }
    ]);
  }

  // =================================================================
  // 9. PiP toggle
  // =================================================================
  function getActiveVideo() {
    const videos = document.querySelectorAll("video");
    let best = null, bestScore = -1;
    for (const v of videos) {
      let score = 0;
      if (v.readyState > 0) score += 2;
      if (v.videoWidth > 0) score += 2;
      if (!v.paused) score += 3;
      if (v.currentTime > 0) score += 1;
      if (score > bestScore) { bestScore = score; best = v; }
    }
    return best;
  }

  async function togglePiP() {
    try {
      const video = getActiveVideo();
      if (!video) return;
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return;
      }
      if (video.disablePictureInPicture) {
        try { video.disablePictureInPicture = false; } catch (_) {}
      }
      await video.requestPictureInPicture();
    } catch (_) {}
  }

  // =================================================================
  // 10. Copy Subtitles (Alt+C) — FIXED v3.0.0
  //
  // Captures the player's own authenticated /api/timedtext URL
  // (with valid POToken) via fetch/XHR hooks + PerformanceResourceTiming.
  // If none captured yet → programmatically click CC ON→OFF to force one.
  // =================================================================

  // -------- Early hook: fetch + XHR + performance entries --------
  (function installTimedTextHooks() {
    const TIMEDTEXT_RE = /\/api\/timedtext\b/i;

    function storeTimedTextUrl(u) {
      try {
        if (!u || typeof u !== "string") return;
        if (!TIMEDTEXT_RE.test(u)) return;
        window.__pureLiteLastTimedTextUrl = u;
      } catch (_) {}
    }

    // fetch hook
    try {
      const realFetch = window.fetch;
      if (typeof realFetch === "function" && !realFetch.__pureLiteHooked) {
        const wrapped = function (input, init) {
          try {
            const url = typeof input === "string"
              ? input
              : (input && input.url ? input.url : "");
            storeTimedTextUrl(url);
          } catch (_) {}
          return realFetch.apply(this, arguments);
        };
        wrapped.__pureLiteHooked = true;
        window.fetch = wrapped;
      }
    } catch (_) {}

    // XHR hook
    try {
      const realOpen = XMLHttpRequest.prototype.open;
      if (typeof realOpen === "function" && !realOpen.__pureLiteHooked) {
        const wrapped = function (method, url) {
          try { storeTimedTextUrl(String(url || "")); } catch (_) {}
          return realOpen.apply(this, arguments);
        };
        wrapped.__pureLiteHooked = true;
        XMLHttpRequest.prototype.open = wrapped;
      }
    } catch (_) {}

    // performance.getEntriesByType scan
    function scanPerf() {
      try {
        const entries = performance.getEntriesByType("resource") || [];
        for (let i = entries.length - 1; i >= 0; i--) {
          const name = entries[i] && entries[i].name;
          if (name && TIMEDTEXT_RE.test(name)) {
            storeTimedTextUrl(name);
            break;
          }
        }
      } catch (_) {}
    }
    scanPerf();
    setInterval(scanPerf, 1500);
  })();

  function getVideoId() {
    try {
      const player = document.getElementById("movie_player");
      if (player && typeof player.getVideoData === "function") {
        const data = player.getVideoData();
        if (data && data.video_id) return data.video_id;
      }
    } catch (_) {}
    try {
      const u = new URL(window.location.href);
      const v = u.searchParams.get("v");
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    } catch (_) {}
    return null;
  }

  function cleanSubtitleText(raw) {
    return String(raw || "")
      .replace(/\n+/g, " ")
      .replace(/\r+/g, " ")
      .replace(/\t+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function json3ToText(data) {
    const parts = [];
    const events = data?.events || [];
    for (const ev of events) {
      if (Array.isArray(ev.segs)) {
        for (const seg of ev.segs) {
          if (typeof seg.utf8 === "string") parts.push(seg.utf8);
        }
      }
    }
    return cleanSubtitleText(parts.join(""));
  }

  function decodeHtmlEntities(s) {
    try {
      const ta = document.createElement("textarea");
      ta.innerHTML = s;
      return ta.value;
    } catch (_) {
      return s
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, "\"")
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, " ");
    }
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  // -------- Fetch subtitles from an authenticated timedtext URL --------
  async function fetchFromTimedTextUrl(url) {
    if (!url) return "";
    try {
      // Ensure fmt=json3
      let finalUrl = url;
      try {
        const u = new URL(url, location.origin);
        u.searchParams.set("fmt", "json3");
        finalUrl = u.toString();
      } catch (_) {
        finalUrl = url + (url.includes("?") ? "&" : "?") + "fmt=json3";
      }

      const res = await fetch(finalUrl, { credentials: "include" });
      if (!res.ok) return "";
      const raw = await res.text();
      if (!raw || raw.trim().length === 0) return "";

      try {
        const data = JSON.parse(raw);
        const text = json3ToText(data);
        if (text) return text;
      } catch (_) {
        // XML fallback
        const matches = raw.match(/<text[^>]*>([\s\S]*?)<\/text>/g) || [];
        if (matches.length > 0) {
          const text = matches
            .map((m) => m.replace(/<[^>]+>/g, ""))
            .map(decodeHtmlEntities)
            .join(" ");
          return cleanSubtitleText(text);
        }
      }
      return "";
    } catch (_) {
      return "";
    }
  }

  // -------- Force the player to generate an authenticated timedtext --------
  async function forceTimedTextCapture() {
    const ccSelectors = [
      ".ytp-subtitles-button",
      ".ytm-closed-captioning-button",
      "button[aria-label*='subtitles' i]",
      "button[aria-label*='caption' i]"
    ];
    let ccBtn = null;
    for (const sel of ccSelectors) {
      try {
        const el = document.querySelector(sel);
        if (el) { ccBtn = el; break; }
      } catch (_) {}
    }
    if (!ccBtn) return "";

    const wasPressed = ccBtn.getAttribute("aria-pressed") === "true";
    const previousUrl = window.__pureLiteLastTimedTextUrl;

    try {
      // Toggle ON
      if (!wasPressed) ccBtn.click();
      await new Promise((r) => setTimeout(r, 300));

      // If a new URL appeared, return it
      if (window.__pureLiteLastTimedTextUrl &&
          window.__pureLiteLastTimedTextUrl !== previousUrl) {
        // Toggle back OFF
        if (!wasPressed) { try { ccBtn.click(); } catch (_) {} }
        return window.__pureLiteLastTimedTextUrl;
      }

      // Toggle back OFF
      if (!wasPressed) { try { ccBtn.click(); } catch (_) {} }
    } catch (_) {}

    return window.__pureLiteLastTimedTextUrl || "";
  }

  // -------- LEVEL 3 fallback: video.textTracks --------
  function fetchViaTextTracks() {
    try {
      const video = document.querySelector("video");
      if (!video || !video.textTracks) return "";
      const tracks = video.textTracks;
      let best = null;
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        if (t.mode === "showing" || t.mode === "hidden") {
          best = t;
          if (t.mode === "showing") break;
        }
      }
      if (!best) return "";
      const cues = best.cues;
      if (!cues || cues.length === 0) return "";
      const parts = [];
      for (let i = 0; i < cues.length; i++) {
        const c = cues[i];
        if (c && typeof c.text === "string") parts.push(c.text);
      }
      return cleanSubtitleText(parts.join(" "));
    } catch (_) {
      return "";
    }
  }

  // -------- Main copySubtitles --------
  async function copySubtitles() {
    const btn = document.getElementById("__pure_lite_subs_btn__");
    if (!btn) return;

    try {
      let text = "";
      let source = "";

      // LEVEL 1: captured authenticated timedtext URL
      let timedTextUrl = window.__pureLiteLastTimedTextUrl || "";
      if (timedTextUrl) {
        text = await fetchFromTimedTextUrl(timedTextUrl);
        if (text) source = "timedtext";
      }

      // LEVEL 2: force CC ON→OFF to generate one
      if (!text) {
        timedTextUrl = await forceTimedTextCapture();
        if (timedTextUrl) {
          text = await fetchFromTimedTextUrl(timedTextUrl);
          if (text) source = "timedtext(cc)";
        }
      }

      // LEVEL 3: video.textTracks DOM cues
      if (!text) {
        text = fetchViaTextTracks();
        if (text) source = "textTracks";
      }

      if (!text) {
        showBtnFeedback(btn, "error", "No subtitles available");
        return;
      }

      const ok = await copyToClipboard(text);
      if (ok) {
        const tip = source ? `Copied! (${source})` : "Copied!";
        showBtnFeedback(btn, "success", tip);
      } else {
        showBtnFeedback(btn, "error", "Copy failed");
      }
    } catch (err) {
      console.warn("[PureLite] copySubtitles failed:", err);
      showBtnFeedback(btn, "error", "Error fetching subtitles");
    }
  }

  function showBtnFeedback(btn, kind, tooltip) {
    if (!btn) return;
    const originalTitle = btn.title;

    btn.textContent = "";
    btn.appendChild(kind === "success" ? buildCheckIcon() : buildXIcon());
    btn.classList.add(kind);
    btn.title = tooltip || (kind === "success" ? "Copied!" : "Error");

    setTimeout(() => {
      btn.classList.remove(kind);
      btn.textContent = "";
      btn.appendChild(buildSubsIcon());
      btn.title = originalTitle || "Copy Subtitles / Transcript (Alt+C)";
    }, 1500);
  }

  // =================================================================
  // 11. Window Zoom + Auto-Hide (Alt+Z / Escape)
  // =================================================================
  const ZOOM_CLASS = "__pure_lite_window_zoom__";
  const AUTOHIDE_CLASS = "__pure_lite_btn_autohide__";
  const HIDDEN_CLASS = "__pure_lite_btn_hidden__";
  let zoomIdleTimer = null;
  let zoomActivityAttached = false;
  const ZOOM_IDLE_MS = 5000;

  function isZoomActive() {
    return document.documentElement.classList.contains(ZOOM_CLASS);
  }

  function notifyParentZoom(active) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(
          { __pure_lite_cmd__: true, type: "PURE_LITE_WINDOW_ZOOM", active: !!active },
          "*"
        );
      }
    } catch (_) {}
  }

  function clearZoomIdleTimer() {
    if (zoomIdleTimer) {
      clearTimeout(zoomIdleTimer);
      zoomIdleTimer = null;
    }
  }

  function showZoomButton() {
    const btn = document.getElementById("__pure_lite_zoom_btn__");
    if (btn) btn.classList.remove(AUTOHIDE_CLASS);
  }

  function scheduleZoomAutoHide() {
    clearZoomIdleTimer();
    zoomIdleTimer = setTimeout(() => {
      if (!isZoomActive()) return;
      const btn = document.getElementById("__pure_lite_zoom_btn__");
      if (btn) btn.classList.add(AUTOHIDE_CLASS);
    }, ZOOM_IDLE_MS);
  }

  const CURSOR_VISIBLE_CLASS = "__pure_lite_cursor_visible__";
  const CURSOR_HIDE_CLASS = "__pure_lite_cursor_hidden__";
  let cursorHideTimer = null;

  function isAnyFullscreen() {
    return isFullscreen || isZoomActive();
  }

  function showZoomCursor() {
    if (!isAnyFullscreen()) return;
    document.documentElement.classList.add(CURSOR_VISIBLE_CLASS);
    document.documentElement.classList.remove(CURSOR_HIDE_CLASS);
    if (cursorHideTimer) clearTimeout(cursorHideTimer);
    cursorHideTimer = setTimeout(() => {
      if (isAnyFullscreen()) {
        document.documentElement.classList.remove(CURSOR_VISIBLE_CLASS);
        document.documentElement.classList.add(CURSOR_HIDE_CLASS);
      }
    }, 2000);
  }

  function hideZoomCursor() {
    if (cursorHideTimer) { clearTimeout(cursorHideTimer); cursorHideTimer = null; }
    document.documentElement.classList.remove(CURSOR_VISIBLE_CLASS);
    document.documentElement.classList.remove(CURSOR_HIDE_CLASS);
  }

  function onZoomActivity() {
    if (!isAnyFullscreen()) return;
    showZoomCursor();
    if (isZoomActive()) {
      showZoomButton();
      scheduleZoomAutoHide();
    }
  }

  function attachZoomActivityListeners() {
    if (zoomActivityAttached) return;
    zoomActivityAttached = true;
    try {
      document.addEventListener("mousemove", onZoomActivity, { passive: true });
      document.addEventListener("pointermove", onZoomActivity, { passive: true });
      document.addEventListener("touchstart", onZoomActivity, { passive: true });
      document.addEventListener("click", onZoomActivity, { passive: true });
      document.addEventListener("keydown", onZoomActivity, { passive: true });
      document.addEventListener("mouseleave", hideZoomCursor, { passive: true });
    } catch (_) {}
  }

  // Install cursor-hiding listeners for any fullscreen state (native F / mobile)
  attachZoomActivityListeners();

  function enterWindowZoom() {
    try {
      document.documentElement.classList.add(ZOOM_CLASS);
      attachZoomActivityListeners();
      showZoomCursor();
      const zoomBtn = document.getElementById("__pure_lite_zoom_btn__");
      if (zoomBtn) {
        zoomBtn.classList.add("active");
        zoomBtn.classList.remove(AUTOHIDE_CLASS);
      }
      const pipBtn = document.getElementById("__pure_lite_pip_btn__");
      const subsBtn = document.getElementById("__pure_lite_subs_btn__");
      if (pipBtn) pipBtn.classList.add(HIDDEN_CLASS);
      if (subsBtn) subsBtn.classList.add(HIDDEN_CLASS);

      attachZoomActivityListeners();
      scheduleZoomAutoHide();
      notifyParentZoom(true);
    } catch (_) {}
  }

  function exitWindowZoom() {
    try {
      document.documentElement.classList.remove(ZOOM_CLASS);
      hideZoomCursor();
      clearZoomIdleTimer();
      const zoomBtn = document.getElementById("__pure_lite_zoom_btn__");
      if (zoomBtn) {
        zoomBtn.classList.remove("active");
        zoomBtn.classList.remove(AUTOHIDE_CLASS);
      }
      const pipBtn = document.getElementById("__pure_lite_pip_btn__");
      const subsBtn = document.getElementById("__pure_lite_subs_btn__");
      if (pipBtn) pipBtn.classList.remove(HIDDEN_CLASS);
      if (subsBtn) subsBtn.classList.remove(HIDDEN_CLASS);

      applyButtonVisibility();
      notifyParentZoom(false);
    } catch (_) {}
  }

  function toggleWindowZoom() {
    if (isZoomActive()) exitWindowZoom();
    else enterWindowZoom();
  }

  // =================================================================
  // 12. Button injection + visibility
  // =================================================================
  function isHideButtonsActive() {
    return settings.isEnabled === true &&
           settings.cleanUI === true &&
           settings.hideFloatingButtons === true;
  }

  function injectFloatingButtons() {
    const player =
      document.getElementById("movie_player") ||
      document.querySelector(".html5-video-player") ||
      document.body;
    if (!player) return;

    try {
      const pos = getComputedStyle(player).position;
      if (pos === "static") player.style.position = "relative";
    } catch (_) {}

    if (!document.getElementById("__pure_lite_pip_btn__")) {
      const btn = document.createElement("button");
      btn.id = "__pure_lite_pip_btn__";
      btn.type = "button";
      btn.title = "Picture-in-Picture (Alt+A)";
      btn.setAttribute("aria-label", "Picture-in-Picture");
      btn.appendChild(buildPipIcon());
      btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); togglePiP(); });
      btn.addEventListener("mousedown", (e) => e.stopPropagation());
      btn.addEventListener("pointerdown", (e) => e.stopPropagation());
      player.appendChild(btn);
    }

    if (!document.getElementById("__pure_lite_subs_btn__")) {
      const btn = document.createElement("button");
      btn.id = "__pure_lite_subs_btn__";
      btn.type = "button";
      btn.title = "Copy Subtitles / Transcript (Alt+C)";
      btn.setAttribute("aria-label", "Copy Subtitles");
      btn.appendChild(buildSubsIcon());
      btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); copySubtitles(); });
      btn.addEventListener("mousedown", (e) => e.stopPropagation());
      btn.addEventListener("pointerdown", (e) => e.stopPropagation());
      player.appendChild(btn);
    }

    if (!document.getElementById("__pure_lite_zoom_btn__")) {
      const btn = document.createElement("button");
      btn.id = "__pure_lite_zoom_btn__";
      btn.type = "button";
      btn.title = "Window Zoom (Alt+Z)";
      btn.setAttribute("aria-label", "Window Zoom");
      btn.appendChild(buildZoomIcon());
      btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); toggleWindowZoom(); });
      btn.addEventListener("mousedown", (e) => e.stopPropagation());
      btn.addEventListener("pointerdown", (e) => e.stopPropagation());
      player.appendChild(btn);
    }

    try {
      document.addEventListener("enterpictureinpicture", () => {
        const btn = document.getElementById("__pure_lite_pip_btn__");
        if (btn) btn.classList.add("active");
      });
      document.addEventListener("leavepictureinpicture", () => {
        const btn = document.getElementById("__pure_lite_pip_btn__");
        if (btn) btn.classList.remove("active");
      });
    } catch (_) {}

    applyButtonVisibility();
  }

  function applyButtonVisibility() {
    try {
      const shouldHide = isHideButtonsActive();

      const ids = [
        "__pure_lite_pip_btn__",
        "__pure_lite_subs_btn__",
        "__pure_lite_zoom_btn__"
      ];
      for (const id of ids) {
        const btn = document.getElementById(id);
        if (!btn) continue;
        if (shouldHide) btn.classList.add(HIDDEN_CLASS);
        else btn.classList.remove(HIDDEN_CLASS);
      }

      if (isZoomActive() && !shouldHide) {
        const pipBtn = document.getElementById("__pure_lite_pip_btn__");
        const subsBtn = document.getElementById("__pure_lite_subs_btn__");
        if (pipBtn) pipBtn.classList.add(HIDDEN_CLASS);
        if (subsBtn) subsBtn.classList.add(HIDDEN_CLASS);
      }
    } catch (_) {}
  }

  // Keyboard shortcuts (always active)
  window.addEventListener("keydown", (e) => {
    if (!e.altKey) return;
    const k = (e.key || "").toLowerCase();

    if (k === "a") {
      e.preventDefault(); e.stopPropagation(); togglePiP();
      return;
    }
    if (k === "c") {
      e.preventDefault(); e.stopPropagation(); copySubtitles();
      return;
    }
    if (k === "z") {
      e.preventDefault(); e.stopPropagation(); toggleWindowZoom();
      return;
    }
  }, true);

  // Escape to exit zoom
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isZoomActive()) {
      e.preventDefault();
      exitWindowZoom();
    }
  }, true);

  // Mobile YouTube (m.youtube.com): ArrowUp / ArrowDown → volume ±5%
  (function installMobileVolumeKeys() {
    const isMobileYT = () => {
      try {
        return /(^|\.)m\.youtube\.com$/i.test(location.hostname);
      } catch (_) { return false; }
    };

    window.addEventListener("keydown", (e) => {
      try {
        if (!isMobileYT()) return;
        if (e.altKey || e.ctrlKey || e.metaKey) return;

        const key = e.key;
        if (key !== "ArrowUp" && key !== "ArrowDown") return;

        // Skip if typing in a form field
        const t = e.target;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" ||
                  t.isContentEditable)) return;

        const v = getActiveVideo();
        if (!v) return;

        e.preventDefault();
        e.stopPropagation();

        const step = 0.05;
        let cur = typeof v.volume === "number" ? v.volume : 1;
        if (key === "ArrowUp") cur = Math.min(1, cur + step);
        else cur = Math.max(0, cur - step);
        try { v.volume = cur; } catch (_) {}
        if (cur > 0 && v.muted) { try { v.muted = false; } catch (_) {} }

        showVolumeOverlay(cur, key === "ArrowUp");
      } catch (_) {}
    }, true);

    // Temporary volume overlay (like YouTube's seek feedback)
    let volOverlayEl = null;
    let volOverlayTimer = null;

    function showVolumeOverlay(volume, isUp) {
      try {
        const player =
          document.getElementById("movie_player") ||
          document.querySelector(".html5-video-player") ||
          document.body;
        if (!player) return;

        if (!volOverlayEl) {
          volOverlayEl = document.createElement("div");
          volOverlayEl.id = "__pure_lite_vol_overlay__";
          volOverlayEl.style.cssText = [
            "position:absolute",
            "top:50%",
            "left:50%",
            "transform:translate(-50%,-50%)",
            "background:rgba(20,20,24,0.82)",
            "color:#fff",
            "padding:14px 20px",
            "border-radius:12px",
            "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif",
            "font-size:22px",
            "font-weight:700",
            "z-index:2147483647",
            "pointer-events:none",
            "opacity:0",
            "transition:opacity 0.15s ease",
            "display:flex",
            "align-items:center",
            "gap:10px",
            "backdrop-filter:blur(6px)",
            "-webkit-backdrop-filter:blur(6px)",
            "box-shadow:0 6px 24px rgba(0,0,0,0.5)"
          ].join(";");
          player.appendChild(volOverlayEl);
        }

        const pct = Math.round(volume * 100);
        const icon = isUp ? "🔊" : "🔉";
        volOverlayEl.textContent = `${icon} ${pct}%`;
        volOverlayEl.style.opacity = "1";

        if (volOverlayTimer) clearTimeout(volOverlayTimer);
        volOverlayTimer = setTimeout(() => {
          if (volOverlayEl) volOverlayEl.style.opacity = "0";
        }, 800);
      } catch (_) {}
    }
  })();

  // Poll until all buttons exist
  let pipPolls = 0;
  const pipInterval = setInterval(() => {
    pipPolls++;
    injectFloatingButtons();
    const hasAll =
      document.getElementById("__pure_lite_pip_btn__") &&
      document.getElementById("__pure_lite_subs_btn__") &&
      document.getElementById("__pure_lite_zoom_btn__");
    if (hasAll || pipPolls > 120) clearInterval(pipInterval);
  }, 250);

  // Re-apply visibility whenever the player DOM changes (SPA nav)
  // Re-apply visibility whenever the player DOM changes (SPA nav)
  const visibilityObserver = new MutationObserver(() => {
    applyButtonVisibility();
  });
  try {
    visibilityObserver.observe(document.documentElement, { childList: true, subtree: true });
  } catch (_) {}

  // Mobile YouTube fullscreen button (m.youtube.com) — hide buttons after click
  document.addEventListener("click", (e) => {
    try {
      const t = e.target;
      if (!t || !t.closest) return;
      const fsBtn = t.closest("button.fullscreen-icon, button[aria-label*='πλήρη οθόνη' i], button[aria-label*='full screen' i], .ytm-fullscreen-button");
      if (!fsBtn) return;

      // Wait for CSS layout to settle, then hide buttons
      const hideAfter = (ms) => {
        setTimeout(() => {
          const ids = [
            "__pure_lite_pip_btn__",
            "__pure_lite_subs_btn__",
            "__pure_lite_zoom_btn__"
          ];
          for (const id of ids) {
            const btn = document.getElementById(id);
            if (btn) btn.classList.add(HIDDEN_CLASS);
          }
        }, ms);
      };
      hideAfter(50);
      hideAfter(300);
      hideAfter(800);
    } catch (_) {}
  }, true);

  // When exiting mobile fullscreen (button re-clicked or orientation change),
  // re-apply normal visibility after a short delay
  document.addEventListener("click", (e) => {
    try {
      const t = e.target;
      if (!t || !t.closest) return;
      const fsBtn = t.closest("button.fullscreen-icon");
      if (!fsBtn) return;
      // Detect if we're exiting fullscreen (aria-label changed)
      setTimeout(() => {
        const lbl = (fsBtn.getAttribute("aria-label") || "").toLowerCase();
        if (lbl.includes("έξοδος") || lbl.includes("exit")) {
          applyButtonVisibility();
        }
      }, 100);
    } catch (_) {}
  }, true);

  // =================================================================
  // 13. GAMING PIP MODE
  // =================================================================
  function enterGamingPiP() {
    if (!settings.isEnabled || !settings.gamingPipMode) return;
    if (gamingRestoreState) return;

    isPiPActive = true;
    applyLiteCss();

    setTimeout(() => { applyQualityOnce(); }, 50);
    setTimeout(() => { applyQualityOnce(); }, 400);
    setTimeout(() => { applyQualityOnce(); }, 1200);

    try {
      const body = document.body;
      if (!body) return;
      gamingRestoreState = {
        visibility: body.style.visibility,
        pointerEvents: body.style.pointerEvents,
        opacity: body.style.opacity
      };
      body.style.visibility = "hidden";
      body.style.pointerEvents = "none";
    } catch (_) {}
  }

  function exitGamingPiP() {
    isPiPActive = false;
    applyLiteCss();

    if (gamingRestoreState) {
      try {
        const body = document.body;
        if (body) {
          body.style.visibility = gamingRestoreState.visibility || "";
          body.style.pointerEvents = gamingRestoreState.pointerEvents || "";
          body.style.opacity = gamingRestoreState.opacity || "";
        }
      } catch (_) {}
      gamingRestoreState = null;
    }

    setTimeout(applyQualityOnce, 50);
    setTimeout(applyQualityOnce, 300);
  }

  document.addEventListener("enterpictureinpicture", () => {
    enterGamingPiP();
  });

  document.addEventListener("leavepictureinpicture", () => {
    exitGamingPiP();
  });

  // =================================================================
  // 14. Fullscreen change
  // =================================================================
  function onFullscreenChangeLocal() {
    const fs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (fs === isFullscreen) return;

    if (fs) {
      attachZoomActivityListeners();
      showZoomCursor();
    } else {
      hideZoomCursor();
    }

    if (fs) {
      if (settings.isEnabled && settings.restoreQualityOnFsExit) {
        try {
          const player = document.getElementById("movie_player");
          if (player && typeof player.getPlaybackQuality === "function") {
            qualityBeforeFullscreen = player.getPlaybackQuality();
          }
        } catch (_) {}
      }
      isFullscreen = true;
      setTimeout(applyQualityOnce, 50);
      setTimeout(applyQualityOnce, 300);
      return;
    }

    // exiting fullscreen
    isFullscreen = false;

    if (settings.isEnabled && settings.restoreQualityOnFsExit && qualityBeforeFullscreen) {
      const prevQ = qualityBeforeFullscreen;
      qualityBeforeFullscreen = null;
      setTimeout(() => {
        try {
          const player = document.getElementById("movie_player");
          if (!player) return;
          if (typeof player.setPlaybackQualityRange === "function") {
            try { player.setPlaybackQualityRange(prevQ, prevQ); } catch (_) {}
          }
          if (typeof player.setPlaybackQuality === "function") {
            try { player.setPlaybackQuality(prevQ); } catch (_) {}
          }
        } catch (_) {}
      }, 120);
    }
    // Toggle OFF → do NOT touch quality on exit.
  }

  document.addEventListener("fullscreenchange", onFullscreenChangeLocal);
  document.addEventListener("webkitfullscreenchange", onFullscreenChangeLocal);

  // =================================================================
  // 15. Parent → iframe commands
  // =================================================================
  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || d.__pure_lite_cmd__ !== true) return;

    if (d.cmd === "pipToggle") { togglePiP(); return; }
    if (d.cmd === "fullscreenChange") {
      const fs = d.isFullscreen === true;
      if (fs === isFullscreen) return;
      isFullscreen = fs;
      setTimeout(applyQualityOnce, 50);
      setTimeout(applyQualityOnce, 300);
    }
    if (d.cmd === "setQuality" && d.quality) {
      const q = QUALITY_MAP[d.quality];
      if (!q) return;
      const player = document.getElementById("movie_player");
      if (!player) return;
      try { player.setPlaybackQualityRange(q, q); } catch (_) {}
      try { player.setPlaybackQuality(q); } catch (_) {}
    }
    if (d.cmd === "setSpeed" && typeof d.speed === "number") {
      const v = getActiveVideo();
      if (!v) return;
      try { v.playbackRate = clampSpeed(d.speed); } catch (_) {}
    }
  });

  // =================================================================
  // 16. Settings receiver
  // =================================================================
  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d || d.__pure_lite_settings__ !== true) return;
    if (!d.settings || typeof d.settings !== "object") return;

    const prev = settings;
    settings = { ...DEFAULTS, ...d.settings };
    if (!settings.pipQuality) settings.pipQuality = DEFAULTS.pipQuality;
    settingsReady = true;

    applyLiteCss();
    applyLoudnessOverride();

    const qualityChanged =
      prev.preferredQuality !== settings.preferredQuality ||
      prev.fullscreenQuality !== settings.fullscreenQuality ||
      prev.pipQuality        !== settings.pipQuality;

    if (qualityChanged || (isPiPActive && prev.pipQuality !== settings.pipQuality)) {
      setTimeout(applyQualityOnce, 50);
      setTimeout(applyQualityOnce, 300);
    }

    if (prev.playbackSpeed !== settings.playbackSpeed) {
      applySpeedOnce();
    }

    if (prev.voiceBoost !== settings.voiceBoost ||
        prev.stableVolume !== settings.stableVolume ||
        prev.isEnabled !== settings.isEnabled) {
      applyAudioEngine();
    }

    if (prev.gamingPipMode !== settings.gamingPipMode) {
      if (!settings.gamingPipMode && gamingRestoreState) {
        exitGamingPiP();
      } else if (settings.gamingPipMode && isPiPActive) {
        enterGamingPiP();
      }
    }

    if (
      prev.cleanUI !== settings.cleanUI ||
      prev.hideFloatingButtons !== settings.hideFloatingButtons ||
      prev.isEnabled !== settings.isEnabled
    ) {
      applyButtonVisibility();
    }
  });

  setTimeout(applyAudioEngine, 1500);
  setTimeout(() => { try { applySpeedOnce(); updateYtSpeedLabel(clampSpeed(settings.playbackSpeed)); } catch (_) {} }, 800);

  setInterval(() => {
    try {
      updateYtSpeedLabel(clampSpeed(settings.playbackSpeed));
    } catch (_) {}
  }, 1000);

  // Aggressive: re-apply speed label the moment YouTube rewrites it
  (function installSpeedLabelObserver() {
    try {
      const obs = new MutationObserver(() => {
        try {
          if (!settings.isEnabled) return;
          const s = clampSpeed(settings.playbackSpeed);
          updateYtSpeedLabel(s);
        } catch (_) {}
      });
      obs.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true
      });
    } catch (_) {}
  })();
})();