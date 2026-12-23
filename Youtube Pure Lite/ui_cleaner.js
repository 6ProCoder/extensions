// ui_cleaner.js
// Runs at document_start in ISOLATED world on www.youtube.com + m.youtube.com.
// Maps every toggle to BOTH desktop (ytd-*) and mobile (ytm-*) selectors.
"use strict";
(function () {
  const STYLE_ID = "pure-lite-ui-css";

  const CLEAN_UI_TOGGLES = [
    "hideSidebar", "hideRecommended", "hideLiveChat", "hidePlaylist",
    "hideEndScreenFeed", "hideEndScreenCards", "disableAnnotations",
    "disableAutoplay",
    "hideComments", "hideVideoInfo", "hideButtonsBar", "hideChannel",
    "hideDescription", "hideMerch", "hideFundraiser", "hideProfilePhotos",
    "hideHomeFeed", "hideShorts", "hideMixes", "hideInaptSearch",
    "hideTopHeader", "hideNotifications", "hideExplore",
    "hideSubscriptions", "hideMoreFromYT"
  ];

  // 🆕 Pseudo-toggles — applied automatically when cleanUI is ON
  // (not user-configurable, always on with the master switch)
  const ALWAYS_WITH_CLEANUI = [
    "hideSnackbars",
    "fullscreenFix"
  ];

  const SELECTORS = {
    hideSidebar: [
      "#secondary", "#secondary-inner",
      "ytm-single-column-watch-next-results-renderer > ytm-item-section-renderer"
    ],
    hideRecommended: [
      "#related",
      "ytd-watch-next-secondary-results-renderer",
      "ytm-watch-next-secondary-results-renderer"
    ],
    hideLiveChat: [
      "#chat", "#chat-container",
      "ytd-live-chat-frame",
      "ytm-live-chat-renderer"
    ],
    hidePlaylist: [
      "#playlist",
      "ytd-playlist-panel-renderer",
      "ytm-playlist-panel-renderer"
    ],
    hideEndScreenFeed: [
      ".html5-endscreen", ".ytp-endscreen-content",
      ".ytp-videowall-still", ".ytp-suggestion-set"
    ],
    hideEndScreenCards: [
      ".ytp-ce-element", ".ytp-ce-covering-overlay", ".ytp-ce-element-shadow"
    ],
    disableAnnotations: [
      ".ytp-cards-teaser", ".iv-drawer", ".ytp-cards-button",
      ".annotation", ".video-annotations"
    ],
    disableAutoplay: [".ytp-autonav-toggle-button[aria-checked='true']"],

    // 🆕 Snackbars / toasts / mealbar promos
    hideSnackbars: [
      "snackbar-view-model",
      ".snackbarViewModelHost",
      "tp-yt-paper-toast",
      "ytm-mealbar-promo-renderer",
      "yt-mealbar-promo-renderer",
      "ytd-mealbar-promo-renderer",
      "ytm-snackbar-view-model",
      "ytm-snackbar",
      ".ytm-snackbar",
      "#toast",
      "#snackbar"
    ],

    hideComments: [
      "#comments", "ytd-comments", "ytd-comment-section-renderer",
      "ytd-comments-header-renderer",
      "ytm-comment-section-renderer",
      "ytm-comments-entry-point-header-renderer"
    ],
    hideVideoInfo: [
      "#above-the-fold #title", "ytd-watch-metadata #title",
      "#title h1 yt-formatted-string",
      "ytm-slim-video-information-renderer"
    ],
    hideButtonsBar: [
      "#top-level-buttons-computed", "#actions",
      "ytd-menu-renderer.ytd-watch-metadata", "#menu-container",
      "ytm-slim-video-action-bar-renderer"
    ],
    hideChannel: [
      "#owner", "ytd-video-owner-renderer", "#owner-container", "#channel-name",
      "ytm-slim-owner-renderer"
    ],
    hideDescription: [
      "#description", "#bottom-row", "ytd-watch-metadata #description",
      "ytd-text-inline-expander",
      "ytm-structured-description-content-renderer"
    ],
    hideMerch: [
      "ytd-merch-shelf-renderer", "ytd-ticket-shelf-renderer",
      "ytd-offer-shelf-renderer",
      "ytm-merch-shelf-renderer"
    ],
    hideFundraiser: [
      "ytd-donation-shelf-renderer",
      "ytd-donation-shelf-expand-button-renderer",
      "ytm-donation-shelf-renderer"
    ],
    hideProfilePhotos: [
      "#avatar", "yt-img-shadow#avatar", "#author-thumbnail",
      "ytd-video-owner-renderer #avatar",
      "ytm-profile-icon"
    ],

    hideHomeFeed: [
      "ytd-browse[page-subtype='home'] #contents",
      "ytd-rich-grid-renderer",
      "ytm-browse ytm-rich-grid-renderer"
    ],
    hideShorts: [
      "ytd-rich-shelf-renderer[is-shorts]", "ytd-reel-shelf-renderer",
      "ytd-guide-entry-renderer a[title='Shorts']",
      "ytd-mini-guide-entry-renderer[aria-label='Shorts']",
      "ytm-reel-shelf-renderer",
      "ytm-pivot-bar-item-renderer:has(.pivot-shorts)"
    ],
    hideMixes: [
      "ytd-radio-renderer", "ytd-compact-radio-renderer",
      "ytm-radio-renderer"
    ],
    hideInaptSearch: [
      "ytd-search ytd-shelf-renderer",
      "ytd-search ytd-horizontal-card-list-renderer",
      "ytm-search ytm-shelf-renderer"
    ],

    hideTopHeader: [
      "#masthead-container", "ytd-masthead",
      "ytm-mobile-topbar-renderer",
      "header.mobile-topbar-header",
      ".mobile-topbar-header",
      "ytm-mobile-topbar",
      ".mobile-topbar-header-content",
      "ytm-home-logo"
    ],
    hideNotifications: [
      "ytd-notification-topbar-button-renderer",
      "#notification-preference-button",
      "ytm-notification-topbar-button-renderer"
    ],
    hideExplore: [
      "ytd-guide-entry-renderer a[title='Trending']",
      "ytd-guide-entry-renderer a[title='Explore']",
      "ytd-mini-guide-entry-renderer a[title='Explore']"
    ],
    hideSubscriptions: [
      "ytd-guide-section-renderer:has(a[href='/feed/subscriptions'])",
      "ytd-guide-entry-renderer a[title='Subscriptions']",
      "ytm-pivot-bar-item-renderer:has(.pivot-subscriptions)"
    ],
    hideMoreFromYT: [
      "ytd-guide-section-renderer:has(a[href*='premium'])",
      "ytd-guide-entry-renderer a[title='YouTube Premium']",
      "ytd-guide-entry-renderer a[title='YouTube Music']",
      "ytd-guide-entry-renderer a[title='YouTube Kids']",
      "ytd-guide-entry-renderer a[title='YouTube TV']",
      "ytd-guide-entry-renderer a[title='YouTube Studio']"
    ]
  };

  const REMOVABLE_TOGGLES = new Set([
    "hideComments", "hideRecommended", "hideSidebar", "hideLiveChat",
    "hidePlaylist", "hideShorts", "hideMerch", "hideHomeFeed",
    "hideMixes", "hideInaptSearch",
    // 🆕 Snackbars are also physically removed (not just hidden)
    "hideSnackbars"
  ]);

  // Fullscreen fix CSS — injected whenever cleanUI is ON
  const FULLSCREEN_FIX_CSS = `
    /* Fullscreen fix for m.youtube.com + desktop */
    :fullscreen video,
    :-webkit-full-screen video,
    .player-container:fullscreen video,
    ytm-player:fullscreen video,
    ytm-player :fullscreen video {
      width: 100vw !important;
      height: 100vh !important;
      max-width: 100vw !important;
      max-height: 100vh !important;
      object-fit: contain !important;
      transform: none !important;
      top: 0 !important;
      left: 0 !important;
      position: fixed !important;
    }

    /* Reset parent container transforms that cause over-zoom */
    :fullscreen .html5-video-container,
    :-webkit-full-screen .html5-video-container,
    :fullscreen .html5-video-player,
    :-webkit-full-screen .html5-video-player,
    ytm-player:fullscreen,
    ytm-player:-webkit-full-screen,
    ytm-player:fullscreen .player-container,
    ytm-player:-webkit-full-screen .player-container,
    .player-container:fullscreen,
    .player-container:-webkit-full-screen {
      transform: none !important;
      -webkit-transform: none !important;
      margin: 0 !important;
      padding: 0 !important;
      top: 0 !important;
      left: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      max-width: 100vw !important;
      max-height: 100vh !important;
      position: fixed !important;
      inset: 0 !important;
    }

    /* Hide video overlays that misalign on fullscreen */
    :fullscreen .ytp-chrome-bottom,
    :-webkit-full-screen .ytp-chrome-bottom {
      transform: none !important;
    }
  `;

  const READ_KEYS = [
    "isEnabled", "cleanUI", "blockPlayerImages", "gamingPipMode",
    "maxFps", "blockAV1", "blockVP9", "blockVP8", "blockH264",
    "blockOpus", "blockAAC", "disableLoudness",
    "preferredQuality", "fullscreenQuality",
    "hideAmbient", "preloadNone", "pauseBackground",
    "flatUI", "autoplay", "saveHistory", "safeHistorySync",
    "captions", "captionLang", "playbackSpeed", "voiceBoost", "stableVolume",
    ...CLEAN_UI_TOGGLES
  ];

  let activeToggles = new Set();
  let observer = null;
  let pendingRemovals = null;
  let lastReportedWatchState = null;
  let cleanUIActive = false;

  function getHead() {
    return document.head ||
           document.documentElement.querySelector("head") ||
           document.documentElement;
  }

  function ensureStyleTag() {
    let style = document.getElementById(STYLE_ID);
    if (style) return style;
    const parent = getHead();
    if (!parent) return null;
    style = document.createElement("style");
    style.id = STYLE_ID;
    parent.appendChild(style);
    return style;
  }

  function buildCss() {
    if (activeToggles.size === 0 && !cleanUIActive) return "";
    const parts = [];

    // 🆕 Snackbars (always when cleanUI is ON, no separate toggle needed)
    if (cleanUIActive) {
      const sels = SELECTORS.hideSnackbars;
      if (sels && sels.length > 0) {
        parts.push(`${sels.join(",\n")} { display: none !important; }`);
      }
      // 🆕 Fullscreen fix
      parts.push(FULLSCREEN_FIX_CSS);
    }

    for (const key of activeToggles) {
      if (key === "disableAutoplay") continue;
      if (key === "hideSnackbars") continue; // already added above
      const sels = SELECTORS[key];
      if (!sels) continue;
      parts.push(`${sels.join(",\n")} { display: none !important; }`);
    }
    return parts.join("\n");
  }

  function applyCss() {
    const style = ensureStyleTag();
    if (!style) return;
    style.textContent = buildCss();
  }

  function scheduleRemovals() {
    if (pendingRemovals) return;
    pendingRemovals = setTimeout(() => {
      pendingRemovals = null;
      runRemovals();
    }, 100);
  }

  function runRemovals() {
    const effectiveToggles = new Set(activeToggles);
    // 🆕 Add snackbars to removals when cleanUI is ON
    if (cleanUIActive) effectiveToggles.add("hideSnackbars");

    if (effectiveToggles.size === 0) return;
    const selectors = [];
    for (const key of effectiveToggles) {
      if (!REMOVABLE_TOGGLES.has(key)) continue;
      const sels = SELECTORS[key];
      if (sels) selectors.push(...sels);
    }
    if (selectors.length === 0) return;
    try {
      const nodes = document.querySelectorAll(selectors.join(","));
      for (const n of nodes) {
        try { n.remove(); } catch (_) {}
      }
    } catch (_) {}
  }

  function applyAutoplayToggle() {
    if (!activeToggles.has("disableAutoplay")) return;
    const tryDisable = () => {
      try {
        const toggle = document.querySelector(".ytp-autonav-toggle-button");
        if (toggle && toggle.getAttribute("aria-checked") === "true") toggle.click();
      } catch (_) {}
    };
    setTimeout(tryDisable, 1000);
    setTimeout(tryDisable, 2500);
    setTimeout(tryDisable, 5000);
  }

  function startObserver() {
    if (observer) return;
    try {
      observer = new MutationObserver(() => scheduleRemovals());
      observer.observe(document.documentElement, { childList: true, subtree: true });
    } catch (_) { observer = null; }
  }

  function stopObserver() {
    if (observer) {
      try { observer.disconnect(); } catch (_) {}
      observer = null;
    }
    if (pendingRemovals) {
      clearTimeout(pendingRemovals);
      pendingRemovals = null;
    }
  }

  function broadcastSettings(settings) {
    try {
      window.postMessage({ __pure_lite_settings__: true, settings }, "*");
    } catch (_) {}
  }

  function reportWatchState() {
    const isWatch = location.pathname.startsWith("/watch");
    if (isWatch === lastReportedWatchState) return;
    lastReportedWatchState = isWatch;
    try {
      chrome.runtime.sendMessage({ action: "setWatchImageBlock", active: isWatch }).catch(() => {});
    } catch (_) {}
  }

  try {
    window.addEventListener("yt-navigate-finish", () => {
      reportWatchState();
      setTimeout(() => {
        ensureStyleTag();
        applyCss();
        scheduleRemovals();
      }, 100);
    });
    setInterval(reportWatchState, 1000);
  } catch (_) {}

  function applySettings(settings) {
    broadcastSettings(settings);
    activeToggles.clear();

    if (!settings || settings.isEnabled !== true) {
      cleanUIActive = false;
      applyCss();
      stopObserver();
      return;
    }

    // 🆕 cleanUI master switch controls snackbars + fullscreen fix
    cleanUIActive = settings.cleanUI === true;

    if (!cleanUIActive) {
      applyCss();
      stopObserver();
      return;
    }

    for (const key of CLEAN_UI_TOGGLES) {
      if (settings[key] === true) activeToggles.add(key);
    }

    applyCss();

    // Even if no individual toggle is active, snackbars removal still needs observer
    startObserver();
    scheduleRemovals();
    applyAutoplayToggle();
  }

  function loadAndApply() {
    try {
      chrome.storage.local.get(READ_KEYS, (res) => {
        if (chrome.runtime && chrome.runtime.lastError) return;
        applySettings(res || {});
      });
    } catch (_) {}
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      loadAndApply();
    });
  } catch (_) {}

  ensureStyleTag();
  loadAndApply();
  reportWatchState();

  try {
    document.addEventListener("DOMContentLoaded", () => {
      ensureStyleTag();
      applyCss();
    }, { once: true });
  } catch (_) {}
})();