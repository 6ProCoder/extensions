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
    gamingPipMode: true
  };

  let settings = { ...DEFAULTS };
  let isFullscreen = false;
  let isPiPActive = false;
  let gamingRestoreState = null;
  let settingsReady = false;

  const appliedOncePerVideo = new WeakSet();
  let lastSpeedApplied = null;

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
  // 2. QUALITY — APPLIED ONCE PER TRANSITION
  // =================================================================
  const QUALITY_MAP = {
    tiny: "tiny", small: "small", medium: "medium",
    large: "large", hd720: "hd720", hd1080: "hd1080", auto: null
  };

  function resolveQualityKey() {
    // 🎮 Gaming PiP takes priority
    if (settings.isEnabled && settings.gamingPipMode && isPiPActive) {
      if (settings.pipQuality === "same") return settings.preferredQuality;
      return settings.pipQuality;
    }
    // Fullscreen
    if (isFullscreen) {
      if (settings.fullscreenQuality === "same") return settings.preferredQuality;
      return settings.fullscreenQuality;
    }
    // Default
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
      console.debug("[PureLite] Quality applied:", q, "isPiP:", isPiPActive, "pipQuality:", settings.pipQuality);
    } catch (_) {}
  }

  // Initial poll (per page load) — only applied once when player appears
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
      if (settings.isEnabled && settings.gamingPipMode && isPiPActive) {
        rules.push(`
          body, body * { animation: none !important; transition: none !important; }
        `);
      }

      style.textContent = rules.join("\n");
    } catch (_) {}
  }
  applyLiteCss();

  // =================================================================
  // 4. PLAYBACK SPEED — applied ONCE per video
  // =================================================================
  function clampSpeed(v) {
    let n = parseFloat(v);
    if (isNaN(n)) n = 1.0;
    n = Math.min(4.0, Math.max(0.25, n));
    return Math.round(n * 20) / 20;
  }

  function applySpeedOnce() {
    try {
      if (!settings.isEnabled) return;
      const speed = clampSpeed(settings.playbackSpeed);
      if (lastSpeedApplied === speed) return;
      lastSpeedApplied = speed;
      const video = document.querySelector("video");
      if (!video) return;
      try { video.playbackRate = speed; } catch (_) {}
    } catch (_) {}
  }

  function hookVideo(v) {
    if (!v || v.__pure_lite_hooked__) return;
    v.__pure_lite_hooked__ = true;
    const onReady = () => {
      if (appliedOncePerVideo.has(v)) return;
      appliedOncePerVideo.add(v);
      applyQualityOnce();
      applySpeedOnce();
    };
    v.addEventListener("loadedmetadata", onReady, { passive: true, once: true });
    v.addEventListener("play", onReady, { passive: true, once: true });
  }

  document.querySelectorAll("video").forEach(hookVideo);
  const videoObserver = new MutationObserver(() => {
    document.querySelectorAll("video").forEach(hookVideo);
  });
  try {
    videoObserver.observe(document.documentElement, { childList: true, subtree: true });
  } catch (_) {}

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
  // 8. PiP button + Alt+A
  // =================================================================
  const SVG_NS = "http://www.w3.org/2000/svg";

  function buildPipIcon() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const outer = document.createElementNS(SVG_NS, "rect");
    outer.setAttribute("x", "2"); outer.setAttribute("y", "4");
    outer.setAttribute("width", "20"); outer.setAttribute("height", "16");
    outer.setAttribute("rx", "2"); outer.setAttribute("ry", "2");
    const inner = document.createElementNS(SVG_NS, "rect");
    inner.setAttribute("x", "12"); inner.setAttribute("y", "12");
    inner.setAttribute("width", "8"); inner.setAttribute("height", "6");
    inner.setAttribute("rx", "1"); inner.setAttribute("ry", "1");
    inner.setAttribute("fill", "currentColor");
    svg.appendChild(outer); svg.appendChild(inner);
    return svg;
  }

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

  function injectPipButton() {
    if (document.getElementById("__pure_lite_pip_btn__")) return;
    if (window.top !== window.self) return;
    const player =
      document.getElementById("movie_player") ||
      document.querySelector(".html5-video-player") ||
      document.body;
    if (!player) return;
    try {
      const pos = getComputedStyle(player).position;
      if (pos === "static") player.style.position = "relative";
    } catch (_) {}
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
    try {
      document.addEventListener("enterpictureinpicture", () => btn.classList.add("active"));
      document.addEventListener("leavepictureinpicture", () => btn.classList.remove("active"));
    } catch (_) {}
  }

  window.addEventListener("keydown", (e) => {
    if (e.altKey && e.key && e.key.toLowerCase() === "a") {
      e.preventDefault(); e.stopPropagation(); togglePiP();
    }
  }, true);

  let pipPolls = 0;
  const pipInterval = setInterval(() => {
    pipPolls++;
    injectPipButton();
    if (document.getElementById("__pure_lite_pip_btn__") || pipPolls > 120) clearInterval(pipInterval);
  }, 250);

  // =================================================================
  // 9. 🎮 GAMING PIP MODE
  // =================================================================
  function enterGamingPiP() {
    if (!settings.isEnabled || !settings.gamingPipMode) return;
    if (gamingRestoreState) return;

    isPiPActive = true;
    applyLiteCss();

    // ✅ FIX: apply quality AFTER settings are surely synced.
    // We wait a tick to ensure bridge has already pushed the latest pipQuality.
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
  // 10. Fullscreen change — apply once per transition
  // =================================================================
  function onFullscreenChangeLocal() {
    const fs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (fs === isFullscreen) return;
    isFullscreen = fs;
    setTimeout(applyQualityOnce, 50);
    setTimeout(applyQualityOnce, 300);
  }

  document.addEventListener("fullscreenchange", onFullscreenChangeLocal);
  document.addEventListener("webkitfullscreenchange", onFullscreenChangeLocal);

  // =================================================================
  // 11. Parent → iframe commands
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
  // 12. Settings receiver — re-apply only what changed
  // =================================================================
  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d || d.__pure_lite_settings__ !== true) return;
    if (!d.settings || typeof d.settings !== "object") return;

    const prev = settings;
    settings = { ...DEFAULTS, ...d.settings };
    // 🔑 Extra safety: pipQuality must never fall back to undefined
    if (!settings.pipQuality) settings.pipQuality = DEFAULTS.pipQuality;
    settingsReady = true;

    applyLiteCss();
    applyLoudnessOverride();

    const qualityChanged =
      prev.preferredQuality !== settings.preferredQuality ||
      prev.fullscreenQuality !== settings.fullscreenQuality ||
      prev.pipQuality        !== settings.pipQuality;

    // If PiP is active and pipQuality changed → re-apply immediately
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
  });

  setTimeout(applyAudioEngine, 1500);
})();