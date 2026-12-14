// bridge.js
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

  function post(settings) {
    window.postMessage({ __pure_lite_settings__: true, settings }, "*");
  }

  function readAndPost() {
    chrome.storage.local.get(Object.keys(DEFAULTS), (res) => {
      const merged = { ...DEFAULTS };
      for (const k of Object.keys(DEFAULTS)) {
        if (res[k] !== undefined) merged[k] = res[k];
      }
      if (res.block60fps === true && res.maxFps === undefined) merged.maxFps = "30";
      // 🔑 Explicit guarantee: never let pipQuality be undefined
      if (!merged.pipQuality) merged.pipQuality = DEFAULTS.pipQuality;
      post(merged);
    });
  }

  readAndPost();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const keys = Object.keys(DEFAULTS);
    if (keys.some((k) => k in changes) || "block60fps" in changes) {
      readAndPost();
    }
  });
})();