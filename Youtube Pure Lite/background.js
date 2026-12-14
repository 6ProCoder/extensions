// background.js
"use strict";

const PLAYER_PAGE = "player.html";
const RID_REFERER = 3001;
const RID_BLOCK_PLAYER_IMAGES = 3002;
const MENU_ID = "open-in-pure-lite";

// 🛡️ Ultra-Lite Network Blocker rule IDs
const RID_STORYBOARDS = 4001;
const RID_TELEMETRY   = 4002;
const RID_COMMENTS    = 4003;
const RID_WEBFONTS    = 4004;

const YOUTUBE_WATCH_REGEX =
  /^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:[^#]*&)?v=([A-Za-z0-9_-]{11})/;
const YOUTUBE_SHORTS_REGEX =
  /^https?:\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/;
const YOUTU_BE_REGEX =
  /^https?:\/\/youtu\.be\/([A-Za-z0-9_-]{11})/;

const BYPASS_KEY = "bypass_global";
const BYPASS_WINDOW_MS = 45_000;

const watchImageBlockTabs = new Set();

// -----------------------------------------------------------------
// Badge
// -----------------------------------------------------------------
async function updateBadge() {
  try {
    const { isEnabled } = await chrome.storage.local.get("isEnabled");
    const on = isEnabled === true;
    await chrome.action.setBadgeText({ text: on ? "ON" : "OFF" });
    await chrome.action.setBadgeBackgroundColor({
      color: on ? "#22c55e" : "#6b7280"
    });
  } catch (_) {}
}

// -----------------------------------------------------------------
// Referer rule (#3001)
// -----------------------------------------------------------------
async function installRefererRule() {
  const buildRule = () => ({
    id: RID_REFERER,
    priority: 10,
    action: {
      type: "modifyHeaders",
      requestHeaders: [
        { header: "Referer", operation: "set", value: "https://www.youtube-nocookie.com/" },
        { header: "Origin", operation: "set", value: "https://www.youtube-nocookie.com" }
      ]
    },
    condition: {
      requestDomains: [
        "youtube-nocookie.com", "www.youtube-nocookie.com",
        "youtube.com", "www.youtube.com", "m.youtube.com"
      ],
      resourceTypes: ["sub_frame"]
    }
  });

  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [RID_REFERER],
      addRules: [buildRule()]
    });
  } catch (err) {
    console.warn("[PureLite] installRefererRule retry:", err);
    try {
      await new Promise((r) => setTimeout(r, 150));
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [RID_REFERER],
        addRules: [buildRule()]
      });
    } catch (e2) {
      console.error("[PureLite] installRefererRule failed:", e2);
    }
  }
}

// -----------------------------------------------------------------
// Player-images block rule (#3002)
// -----------------------------------------------------------------
async function updatePlayerImagesRule() {
  try {
    const { blockPlayerImages, isEnabled } = await chrome.storage.local.get([
      "blockPlayerImages", "isEnabled"
    ]);

    const shouldBlock =
      isEnabled === true &&
      blockPlayerImages === true &&
      watchImageBlockTabs.size > 0;

    if (!shouldBlock) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [RID_BLOCK_PLAYER_IMAGES]
      });
      return;
    }

    const rule = {
      id: RID_BLOCK_PLAYER_IMAGES,
      priority: 20,
      action: { type: "block" },
      condition: {
        resourceTypes: ["image"],
        requestDomains: ["ytimg.com", "i.ytimg.com", "yt3.ggpht.com", "ggpht.com"],
        initiatorDomains: ["www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com"]
      }
    };

    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [RID_BLOCK_PLAYER_IMAGES],
      addRules: [rule]
    });
  } catch (err) {
    console.warn("[PureLite] updatePlayerImagesRule failed:", err);
  }
}

// -----------------------------------------------------------------
// 🛡️ Ultra-Lite Network Blocker rules (#4001–#4004)
//
// All four rules use ATOMIC replace (removeRuleIds + addRules in the
// same call). They are gated by:
//   - isEnabled === true
//   - the individual toggle is true
//
// CRITICAL: ptracking & watchtime are NEVER touched → Google Watch
// History continues to record 100% automatically.
// -----------------------------------------------------------------
async function updateNetworkBlockerRules() {
  try {
    const res = await chrome.storage.local.get([
      "isEnabled",
      "blockStoryboards",
      "blockTelemetry",
      "blockCommentsApi",
      "blockWebFonts"
    ]);

    const enabled = res.isEnabled === true;
    const addRules = [];

    // 4001 — Block storyboards & animated previews
    if (enabled && res.blockStoryboards === true) {
      addRules.push({
        id: RID_STORYBOARDS,
        priority: 30,
        action: { type: "block" },
        condition: {
          urlFilter: "||i.ytimg.com/sb/",
          resourceTypes: ["image"]
        }
      });
      addRules.push({
        id: RID_STORYBOARDS + 100, // companion for an_webp (keeps 4001 group atomic-ish)
        priority: 30,
        action: { type: "block" },
        condition: {
          urlFilter: "||i.ytimg.com/an_webp/",
          resourceTypes: ["image"]
        }
      });
    }

    // 4002 — Block heavy telemetry (qoe, csi_204) but keep ptracking/watchtime
    if (enabled && res.blockTelemetry === true) {
      addRules.push({
        id: RID_TELEMETRY,
        priority: 30,
        action: { type: "block" },
        condition: {
          urlFilter: "||youtube.com/api/stats/qoe",
          resourceTypes: ["xmlhttprequest", "ping"]
        }
      });
      addRules.push({
        id: RID_TELEMETRY + 100,
        priority: 30,
        action: { type: "block" },
        condition: {
          urlFilter: "||youtube.com/csi_204",
          resourceTypes: ["xmlhttprequest", "ping"]
        }
      });
    }

    // 4003 — Block comments & live chat JSON payloads
    if (enabled && res.blockCommentsApi === true) {
      addRules.push({
        id: RID_COMMENTS,
        priority: 30,
        action: { type: "block" },
        condition: {
          urlFilter: "||youtube.com/youtubei/v1/live_chat/",
          resourceTypes: ["xmlhttprequest"]
        }
      });
      addRules.push({
        id: RID_COMMENTS + 100,
        priority: 30,
        action: { type: "block" },
        condition: {
          urlFilter: "||youtube.com/youtubei/v1/comment/",
          resourceTypes: ["xmlhttprequest"]
        }
      });
    }

    // 4004 — Block Google web fonts (use native system fonts)
    if (enabled && res.blockWebFonts === true) {
      addRules.push({
        id: RID_WEBFONTS,
        priority: 30,
        action: { type: "block" },
        condition: {
          requestDomains: ["fonts.gstatic.com", "fonts.googleapis.com"],
          resourceTypes: ["font", "stylesheet"]
        }
      });
    }

    // ATOMIC remove+add — all blocker rule IDs cleared first
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [
        RID_STORYBOARDS, RID_STORYBOARDS + 100,
        RID_TELEMETRY,   RID_TELEMETRY + 100,
        RID_COMMENTS,    RID_COMMENTS + 100,
        RID_WEBFONTS
      ],
      addRules
    });
  } catch (err) {
    console.warn("[PureLite] updateNetworkBlockerRules failed:", err);
  }
}

// -----------------------------------------------------------------
// Context menu
// -----------------------------------------------------------------
function createContextMenu() {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: MENU_ID,
        title: "▶ Open in YouTube Pure Lite",
        contexts: ["link"],
        targetUrlPatterns: [
          "*://*.youtube.com/watch*",
          "*://*.youtube.com/shorts/*",
          "*://youtu.be/*"
        ]
      }, () => { void chrome.runtime.lastError; });
    });
  } catch (_) {}
}

// -----------------------------------------------------------------
// Video ID helpers
// -----------------------------------------------------------------
function extractVideoId(url) {
  if (!url) return null;
  let m = url.match(YOUTUBE_WATCH_REGEX);
  if (m) return m[1];
  m = url.match(YOUTUBE_SHORTS_REGEX);
  if (m) return m[1];
  m = url.match(YOUTU_BE_REGEX);
  if (m) return m[1];
  return null;
}

// -----------------------------------------------------------------
// Redirects (youtu.be / shorts → /watch)
// -----------------------------------------------------------------
async function maybeRedirect(tabId, url) {
  try {
    if (!url) return;
    if (!/^https?:\/\/(?:www\.|m\.)?youtube\.com\//.test(url) &&
        !/^https?:\/\/youtu\.be\//.test(url)) return;

    const b = await chrome.storage.session.get(BYPASS_KEY);
    const marker = b[BYPASS_KEY];
    if (marker && Date.now() - marker < BYPASS_WINDOW_MS) return;

    const { isEnabled } = await chrome.storage.local.get("isEnabled");
    if (isEnabled !== true) return;

    if (/^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch/.test(url)) return;

    const shortsId = (url.match(YOUTUBE_SHORTS_REGEX) || [])[1];
    if (shortsId) {
      await chrome.tabs.update(tabId, {
        url: `https://www.youtube.com/watch?v=${encodeURIComponent(shortsId)}`
      });
      return;
    }

    const beId = (url.match(YOUTU_BE_REGEX) || [])[1];
    if (beId) {
      await chrome.tabs.update(tabId, {
        url: `https://www.youtube.com/watch?v=${encodeURIComponent(beId)}`
      });
      return;
    }
  } catch (err) {
    console.warn("[PureLite] redirect failed:", err);
  }
}

// -----------------------------------------------------------------
// Tab listeners
// -----------------------------------------------------------------
chrome.tabs.onUpdated.addListener((tabId, changeInfo, _tab) => {
  if (!changeInfo.url) return;
  maybeRedirect(tabId, changeInfo.url);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (watchImageBlockTabs.delete(tabId)) {
    updatePlayerImagesRule();
  }
});

// -----------------------------------------------------------------
// Context menu click
// -----------------------------------------------------------------
chrome.contextMenus.onClicked.addListener((info, _tab) => {
  if (info.menuItemId !== MENU_ID) return;
  const videoId = extractVideoId(info.linkUrl || "");
  if (!videoId) return;
  chrome.tabs.create({
    url: chrome.runtime.getURL(PLAYER_PAGE) + "?v=" + encodeURIComponent(videoId)
  });
});

// -----------------------------------------------------------------
// Messages
// -----------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;

  if (msg.type === "SET_BYPASS") {
    chrome.storage.session
      .set({ [BYPASS_KEY]: Date.now() })
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg.type === "OPEN_PLAYER" && msg.videoId) {
    chrome.tabs
      .create({
        url: chrome.runtime.getURL(PLAYER_PAGE) + "?v=" + encodeURIComponent(msg.videoId)
      })
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg.type === "TOGGLE_STATE") {
    chrome.storage.local
      .set({ isEnabled: msg.isEnabled === true })
      .then(() => Promise.all([
        updateBadge(),
        updatePlayerImagesRule(),
        updateNetworkBlockerRules()
      ]))
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg.type === "SETTINGS_CHANGED") {
    Promise.all([
      installRefererRule(),
      updatePlayerImagesRule(),
      updateNetworkBlockerRules()
    ])
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.action === "setWatchImageBlock") {
    const tabId = sender && sender.tab && sender.tab.id;
    if (typeof tabId !== "number") {
      sendResponse({ ok: false, error: "No tab id" });
      return false;
    }
    if (msg.active === true) watchImageBlockTabs.add(tabId);
    else watchImageBlockTabs.delete(tabId);
    updatePlayerImagesRule()
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
});

// -----------------------------------------------------------------
// Storage listener — react to all relevant changes
// -----------------------------------------------------------------
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.isEnabled) updateBadge();
  if (changes.isEnabled || changes.blockPlayerImages) {
    updatePlayerImagesRule();
  }
  if (
    changes.isEnabled ||
    changes.blockStoryboards ||
    changes.blockTelemetry ||
    changes.blockCommentsApi ||
    changes.blockWebFonts
  ) {
    updateNetworkBlockerRules();
  }
});

// -----------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------
async function boot() {
  await installRefererRule();
  await updateBadge();
  await updatePlayerImagesRule();
  await updateNetworkBlockerRules();
  createContextMenu();
}

chrome.runtime.onInstalled.addListener(() => { boot(); });
chrome.runtime.onStartup.addListener(()  => { boot(); });

boot();