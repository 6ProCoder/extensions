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
    restoreQualityOnFsExit: true,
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
    // Clean UI toggles (mirror popup.js CLEAN_UI_DEFAULTS)
    hideSidebar: false, hideRecommended: false, hideHomeFeed: false,
    hideShorts: false, hideTopHeader: false,
    hideLiveChat: true, hidePlaylist: true, hideFundraiser: true,
    hideEndScreenFeed: true, hideEndScreenCards: true, hideComments: true,
    hideProfilePhotos: true, hideMixes: true, hideMerch: true,
    hideVideoInfo: true, hideButtonsBar: true, hideChannel: true,
    hideDescription: true, hideNotifications: true, hideInaptSearch: true,
    hideExplore: true, hideMoreFromYT: true, hideSubscriptions: true,
    disableAutoplay: true, disableAnnotations: true,
    // Network blocker toggles
    blockPlayerImages: true,
    blockStoryboards: true,
    blockTelemetry: true,
    blockCommentsApi: true,
    blockWebFonts: true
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