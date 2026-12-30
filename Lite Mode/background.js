// background.js
"use strict";

// -----------------------------------------------------------------
// Detect host browser's real Chromium major
// -----------------------------------------------------------------
function detectChromiumMajor() {
  try {
    const m = navigator.userAgent.match(/Chrome\/(\d+)/);
    if (m) return m[1];
    const brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
    const c = brands.find((b) => b.brand === "Chromium");
    if (c) return c.version;
  } catch (_) {}
  return "131";
}

const HOST_MAJOR = detectChromiumMajor();
const DEFAULT_UA =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 " +
  `(KHTML, like Gecko) Chrome/${HOST_MAJOR}.0.0.0 Mobile Safari/537.36`;

// Existing rule IDs
const RID_HEADERS       = 1001;
const RID_BLOCK         = 1002;
const RID_REDIRECT      = 1003;
const RID_FORCE_HEADERS = 1004;

// 🆕 Granular Lite Blocking rule IDs (5001–5005)
const RID_BLOCK_3RD_PARTY = 5001;  // Third-party requests (with media exceptions)
const RID_BLOCK_TELEMETRY = 5002;  // WebSocket, ping, beacon, stats endpoints
const RID_BLOCK_IFRAMES   = 5003;  // Sub-frames
const RID_BLOCK_XHR       = 5004;  // XHR / fetch
const RID_BLOCK_SCRIPTS   = 5005;  // All JS
const RID_TRACKERS        = 5006;  // Analytics & trackers

const ALL_LITE_BLOCK_RIDS = [
  RID_BLOCK_3RD_PARTY,
  RID_BLOCK_TELEMETRY,
  RID_BLOCK_IFRAMES,
  RID_BLOCK_XHR,
  RID_BLOCK_SCRIPTS
];

// Essential media domains that must NEVER be blocked by 3rd-party rule
// when the initiator is youtube.com / youtube-nocookie.com
const YOUTUBE_MEDIA_DOMAINS = [];
const BASE_EXCLUDED_DOMAINS = ["googleapis.com"];
const MEDIA_ALLOWED_DOMAINS = ["googlevideo.com", "ytimg.com"];

// -----------------------------------------------------------------
// Live blocked counter (per tab)
// -----------------------------------------------------------------
const blockedCounts = new Map(); // tabId -> number
const blockedByRule = new Map(); // tabId -> Map(ruleId -> count)
const pageStatus    = new Map(); // tabId -> { enabled, status: { webrtc, animations, dom } }

function ensureRuleMap(tabId) {
  let m = blockedByRule.get(tabId);
  if (!m) { m = new Map(); blockedByRule.set(tabId, m); }
  return m;
}

function recordBlock(tabId, ruleId) {
  const next = (blockedCounts.get(tabId) || 0) + 1;
  blockedCounts.set(tabId, next);
  const rm = ensureRuleMap(tabId);
  rm.set(ruleId, (rm.get(ruleId) || 0) + 1);
  updateTabBlockedBadge(tabId, next);
}

function clearTabBlocks(tabId) {
  blockedCounts.set(tabId, 0);
  blockedByRule.delete(tabId);
}

function updateTabBlockedBadge(tabId, count) {
  try {
    if (typeof tabId !== "number" || tabId < 0) return;
    if (count > 0) {
      chrome.action.setBadgeText({ tabId, text: String(count) });
      chrome.action.setBadgeBackgroundColor({ tabId, color: "#16a34a" });
    } else {
      chrome.action.setBadgeText({ tabId, text: "" });
    }
  } catch (_) {}
}

function clearAllTabBlockedBadges() {
  try {
    blockedCounts.forEach((_count, tabId) => {
      try {
        chrome.action.setBadgeText({ tabId, text: "OFF" });
        chrome.action.setBadgeBackgroundColor({ tabId, color: "#6b7280" });
      } catch (_) {}
    });
  } catch (_) {}
  blockedCounts.clear();
}

// -----------------------------------------------------------------
// Client hints
// -----------------------------------------------------------------
function uaBrandMajor(ua) {
  const m = ua.match(/Chrome\/(\d+)/) || ua.match(/EdgA\/(\d+)/) || ua.match(/OPR\/(\d+)/);
  return m ? m[1] : HOST_MAJOR;
}

function brandList(ua, full) {
  const major = uaBrandMajor(ua);
  const v = (n) => (full ? `${n}.0.0.0` : String(n));
  const list = [
    `"Not_A Brand";v="${full ? "24.0.0.0" : "24"}"`,
    `"Chromium";v="${v(major)}"`
  ];
  if (/EdgA\//.test(ua))      list.push(`"Microsoft Edge";v="${v((ua.match(/EdgA\/(\d+)/) || [])[1] || major)}"`);
  else if (/OPR\//.test(ua))  list.push(`"Opera";v="${v((ua.match(/OPR\/(\d+)/) || [])[1] || major)}"`);
  else if (/Brave/i.test(ua)) list.push(`"Brave";v="${v(major)}"`);
  else                        list.push(`"Google Chrome";v="${v(major)}"`);
  return list.join(", ");
}

function clientHintHeaders(ua) {
  const isChromium = /Chrome\/|EdgA\/|OPR\/|Brave\//.test(ua);
  const allHints = [
    "Sec-CH-UA", "Sec-CH-UA-Full-Version-List", "Sec-CH-UA-Full-Version",
    "Sec-CH-UA-Mobile", "Sec-CH-UA-Platform", "Sec-CH-UA-Platform-Version",
    "Sec-CH-UA-Model", "Sec-CH-UA-Arch", "Sec-CH-UA-Bitness",
    "Sec-CH-UA-Wow64", "Sec-CH-UA-Form-Factors"
  ];
  if (!isChromium) {
    return allHints.map((header) => ({ header, operation: "remove" }));
  }
  const android = /Android/.test(ua);
  const mobile  = /Mobile/.test(ua);
  const major   = uaBrandMajor(ua);
  const model   = (ua.match(/Android [\d.]+; ([^)]+)\)/) || [])[1] || "";
  const ver     = (ua.match(/Android ([\d.]+)/) || [])[1] || "15";
  return [
    { header: "Sec-CH-UA",                   operation: "set", value: brandList(ua, false) },
    { header: "Sec-CH-UA-Full-Version-List", operation: "set", value: brandList(ua, true) },
    { header: "Sec-CH-UA-Full-Version",      operation: "set", value: `"${major}.0.0.0"` },
    { header: "Sec-CH-UA-Mobile",            operation: "set", value: mobile ? "?1" : "?0" },
    { header: "Sec-CH-UA-Platform",          operation: "set", value: android ? '"Android"' : '"Windows"' },
    { header: "Sec-CH-UA-Platform-Version",  operation: "set", value: android ? `"${ver}.0.0"` : '"10.0.0"' },
    { header: "Sec-CH-UA-Model",             operation: "set", value: `"${model}"` },
    { header: "Sec-CH-UA-Arch",              operation: "set", value: '""' },
    { header: "Sec-CH-UA-Bitness",           operation: "set", value: '""' },
    { header: "Sec-CH-UA-Wow64",             operation: "set", value: "?0" },
    { header: "Sec-CH-UA-Form-Factors",      operation: "set", value: mobile ? '"Mobile"' : '"Desktop"' }
  ];
}

// -----------------------------------------------------------------
// Badge
// -----------------------------------------------------------------
async function updateBadge(isEnabled) {
  try {
    if (isEnabled) {
      // Enabled: no global text — per-tab counter will show numbers
      await chrome.action.setBadgeText({ text: "" });
    } else {
      await chrome.action.setBadgeText({ text: "OFF" });
      await chrome.action.setBadgeBackgroundColor({ color: "#6b7280" });
    }
  } catch (_) {}
}

// -----------------------------------------------------------------
// Read state
// -----------------------------------------------------------------
async function readState() {
  const res = await chrome.storage.local.get([
    "isEnabled",
    "userAgent",
    "saveData",
    "blockImages",
    "blockVideos",
    "blockFonts",
    "blockStyles",
    "excludedDomains",
    "forcedDomains",
    "blockMedia",
    // 🆕 New network-level lite blocking toggles
    "block3rdParty",
    "blockTelemetry",
    "blockIframes",
    "blockXHR",
    "blockScripts",
    "blockTrackers",
    "stripTrackingParams"
  ]);

  const legacyBlockMedia = res.blockMedia === true;
  let blockImages = res.blockImages;
  let blockVideos = res.blockVideos;
  let blockFonts  = res.blockFonts;

  const anyNewMediaKeyDefined =
    res.blockImages !== undefined ||
    res.blockVideos !== undefined ||
    res.blockFonts  !== undefined;

  if (!anyNewMediaKeyDefined && legacyBlockMedia) {
    blockImages = true;
    blockVideos = true;
    blockFonts  = true;
  }

  return {
    isEnabled:  res.isEnabled === true,
    userAgent:  (typeof res.userAgent === "string" && res.userAgent.trim().length > 0)
                  ? res.userAgent
                  : DEFAULT_UA,
    saveData:   res.saveData !== false,
    blockImages: blockImages === true,
    blockVideos: blockVideos === true,
    blockFonts:  blockFonts  === true,
    blockStyles: res.blockStyles === true,
    excludedDomains: Array.isArray(res.excludedDomains)
      ? res.excludedDomains.filter((d) => typeof d === "string" && d.length > 0)
      : [],
    forcedDomains: Array.isArray(res.forcedDomains)
      ? res.forcedDomains.filter((d) => typeof d === "string" && d.length > 0)
      : [],
    // 🆕
    block3rdParty: res.block3rdParty === true,
    blockTelemetry: res.blockTelemetry === true,
    blockIframes: res.blockIframes === true,
    blockXHR: res.blockXHR === true,
    blockScripts: res.blockScripts === true,
    blockTrackers: res.blockTrackers === true,
    stripTrackingParams: res.stripTrackingParams === true
  };
}

function normalizeHostname(d) {
  let host = d.trim().toLowerCase();
  host = host.replace(/^https?:\/\//, "");
  host = host.split("/")[0];
  host = host.split(":")[0];
  return host;
}

function buildExcludedDomains(state) {
  const set = new Set(BASE_EXCLUDED_DOMAINS);
  const forcedSet = new Set(state.forcedDomains.map(normalizeHostname));
  for (const d of state.excludedDomains) {
    const h = normalizeHostname(d);
    if (h && !forcedSet.has(h)) set.add(h);
  }
  return Array.from(set);
}

// -----------------------------------------------------------------
// 🆕 Build the 5 granular lite-block rules (independent, toggleable)
// -----------------------------------------------------------------
function buildLiteBlockRules(state) {
  const rules = [];

  // 5001 — Block 3rd-party requests (with YouTube media exception)
  if (state.block3rdParty) {
    rules.push({
      id: RID_BLOCK_3RD_PARTY,
      priority: 10,
      action: { type: "block" },
      condition: {
        domainType: "thirdParty",
        // Exception: allow googlevideo/ytimg/ggpht when initiated by YouTube
        excludedInitiatorDomains: ["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com"],
        excludedRequestDomains: YOUTUBE_MEDIA_DOMAINS,
        resourceTypes: [
          "main_frame", "sub_frame", "stylesheet", "script",
          "xmlhttprequest", "image", "media", "font", "other"
        ]
      }
    });
  }

  // 5002 — Block WebSockets, Ping, Beacon, Stats endpoints (SAFE)
  if (state.blockTelemetry) {
    rules.push({
      id: RID_BLOCK_TELEMETRY,
      priority: 10,
      action: { type: "block" },
      condition: {
        // Method A: block by resource type
        resourceTypes: ["websocket", "ping", "csp_report"]
      }
    });
    // Method B: block by URL filter (stats/log endpoints)
    rules.push({
      id: RID_BLOCK_TELEMETRY + 100,
      priority: 10,
      action: { type: "block" },
      condition: {
        urlFilter: "/api/stats/",
        resourceTypes: ["xmlhttprequest", "ping", "other"]
      }
    });
    rules.push({
      id: RID_BLOCK_TELEMETRY + 200,
      priority: 10,
      action: { type: "block" },
      condition: {
        urlFilter: "csi_204",
        resourceTypes: ["xmlhttprequest", "ping", "other"]
      }
    });
    rules.push({
      id: RID_BLOCK_TELEMETRY + 300,
      priority: 10,
      action: { type: "block" },
      condition: {
        urlFilter: "log_event",
        resourceTypes: ["xmlhttprequest", "ping", "other"]
      }
    });
  }

  // 5003 — Block Subdocuments / Iframes
  if (state.blockIframes) {
    rules.push({
      id: RID_BLOCK_IFRAMES,
      priority: 10,
      action: { type: "block" },
      condition: {
        resourceTypes: ["sub_frame"]
      }
    });
  }

  // 5004 — Block XHR / Fetch API Calls
  if (state.blockXHR) {
    rules.push({
      id: RID_BLOCK_XHR,
      priority: 10,
      action: { type: "block" },
      condition: {
        resourceTypes: ["xmlhttprequest"]
      }
    });
  }

  // 5005 — Block JavaScript (Extreme mode)
  if (state.blockScripts) {
    rules.push({
      id: RID_BLOCK_SCRIPTS,
      priority: 10,
      action: { type: "block" },
      condition: {
        resourceTypes: ["script"]
      }
    });
  }

  // 5006 — Block Analytics & Trackers
  if (state.blockTrackers) {
    rules.push({
      id: RID_TRACKERS,
      priority: 10,
      action: { type: "block" },
      condition: {
        requestDomains: [
          "google-analytics.com",
          "googletagmanager.com",
          "connect.facebook.net",
          "doubleclick.net",
          "googlesyndication.com",
          "hotjar.com",
          "scorecardresearch.com",
          "clarity.ms",
          "segment.io",
          "mixpanel.com",
          "amplitude.com",
          "criteo.com",
          "taboola.com",
          "outbrain.com",
          "analytics.tiktok.com"
        ],
        excludedRequestDomains: state.excludedDomains.map(normalizeHostname).filter(Boolean),
        resourceTypes: [
          "main_frame", "sub_frame", "stylesheet", "script",
          "xmlhttprequest", "image", "media", "font", "other"
        ]
      }
    });
  }

  return rules;
}

function collectLiteBlockRuleIds() {
  return [
    RID_BLOCK_3RD_PARTY,
    RID_BLOCK_TELEMETRY, RID_BLOCK_TELEMETRY + 100, RID_BLOCK_TELEMETRY + 200, RID_BLOCK_TELEMETRY + 300,
    RID_BLOCK_IFRAMES,
    RID_BLOCK_XHR,
    RID_BLOCK_SCRIPTS,
    RID_TRACKERS
  ];
}

// -----------------------------------------------------------------
// Apply DNR rules
// -----------------------------------------------------------------
async function applyState() {
  try {
    const state = await readState();
    const excludedRequestDomains = buildExcludedDomains(state);
    const forcedDomains = state.forcedDomains.map(normalizeHostname).filter(Boolean);

    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const liteBlockIds = collectLiteBlockRuleIds();
    const removeRuleIds = existing
      .map((r) => r.id)
      .filter((id) =>
        id === RID_HEADERS ||
        id === RID_HEADERS + 50 ||
        id === RID_BLOCK ||
        id === RID_REDIRECT ||
        id === RID_FORCE_HEADERS ||
        liteBlockIds.includes(id)
      );

    const addRules = [];

    // -------- FORCE-ENABLE HEADERS (priority 100) --------
    if (forcedDomains.length > 0) {
      const forceHeaders = [
        { header: "User-Agent", operation: "set", value: state.userAgent },
        ...clientHintHeaders(state.userAgent)
      ];
      if (state.saveData) {
        forceHeaders.push({ header: "Save-Data", operation: "set", value: "on" });
      }
      addRules.push({
        id: RID_FORCE_HEADERS,
        priority: 100,
        action: { type: "modifyHeaders", requestHeaders: forceHeaders },
        condition: {
          urlFilter: "*",
          requestDomains: forcedDomains,
          resourceTypes: [
            "main_frame", "sub_frame", "stylesheet", "script",
            "xmlhttprequest", "media", "other"
          ]
        }
      });
    }

    // -------- NORMAL HEADERS --------
    if (state.isEnabled) {
      const requestHeaders = [
        { header: "User-Agent", operation: "set", value: state.userAgent },
        ...clientHintHeaders(state.userAgent)
      ];
      addRules.push({
        id: RID_HEADERS,
        priority: 1,
        action: { type: "modifyHeaders", requestHeaders },
        condition: {
          urlFilter: "*",
          excludedRequestDomains,
          resourceTypes: [
            "main_frame", "sub_frame", "stylesheet", "script",
            "xmlhttprequest", "media", "other"
          ]
        }
      });


      // Media blocking
      const mediaTypes = [];
      if (state.blockImages) mediaTypes.push("image");
      if (state.blockVideos) mediaTypes.push("media");
      if (state.blockFonts)  mediaTypes.push("font");
      if (state.blockStyles) mediaTypes.push("stylesheet");

      if (mediaTypes.length > 0) {
        const mediaExcluded = [...new Set([
          ...excludedRequestDomains,
          ...MEDIA_ALLOWED_DOMAINS
        ])];
        addRules.push({
          id: RID_BLOCK,
          priority: 2,
          action: { type: "block" },
          condition: {
            urlFilter: "*",
            excludedRequestDomains: mediaExcluded,
            resourceTypes: mediaTypes
          }
        });
      }

      // 🆕 Granular network-level blocking rules (5001–5005)
      const liteBlockRules = buildLiteBlockRules(state);
      addRules.push(...liteBlockRules);
    }
    // -------- STRIP TRACKING PARAMS (RID_REDIRECT) --------
    if (state.stripTrackingParams) {
      addRules.push({
        id: RID_REDIRECT,
        priority: 10,
        action: {
          type: "redirect",
          redirect: {
            transform: {
              queryTransform: {
                removeParams: [
                  "utm_source", "utm_medium", "utm_campaign",
                  "utm_term", "utm_content",
                  "fbclid", "gclid", "dclid", "msclkid",
                  "mc_cid", "mc_eid"
                ]
              }
            }
          }
        },
        condition: {
          urlFilter: "*",
          resourceTypes: ["main_frame"]
        }
      });
    }

    // -------- SAVE-DATA (independent of Ultra-Lite Mode) --------
    if (state.saveData) {
      const requestHeaders = [
        { header: "Save-Data", operation: "set", value: "on" }
      ];
      addRules.push({
        id: RID_HEADERS + 50, // new rule id
        priority: 5,
        action: { type: "modifyHeaders", requestHeaders },
        condition: {
          urlFilter: "*",
          excludedRequestDomains,
          resourceTypes: [
            "main_frame", "sub_frame", "stylesheet", "script",
            "xmlhttprequest", "media", "other"
          ]
        }
      });
    }
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
    await updateBadge(state.isEnabled);
  } catch (_err) {}
}

// -----------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------
chrome.runtime.onInstalled.addListener(() => { applyState(); });
chrome.runtime.onStartup.addListener(()  => { applyState(); });

// Live blocked counter — requires declarativeNetRequestFeedback (unpacked only)
// Wrap in a function so it can be re-registered if API isn't ready at top-level
function installBlockedCounterListener() {
  try {
    if (!chrome.declarativeNetRequest ||
        !chrome.declarativeNetRequest.onRuleMatchedDebug) {
      return false;
    }
    // IDs of rules that use action.type = "block"
    const BLOCK_RULE_IDS = new Set([
      RID_BLOCK,                   // 1002 — media block
      RID_BLOCK_3RD_PARTY,         // 5001
      RID_BLOCK_TELEMETRY,         // 5002
      RID_BLOCK_TELEMETRY + 100,   // 5102
      RID_BLOCK_TELEMETRY + 200,   // 5202
      RID_BLOCK_TELEMETRY + 300,   // 5302
      RID_BLOCK_IFRAMES,           // 5003
      RID_BLOCK_XHR,               // 5004
      RID_BLOCK_SCRIPTS,           // 5005
      RID_TRACKERS                 // 5006
    ]);

    chrome.declarativeNetRequest.onRuleMatchedDebug.addListener((info) => {
      try {
        const rule = info && info.rule;
        const req  = info && info.request;
        if (!rule || !req) return;
        if (!BLOCK_RULE_IDS.has(rule.ruleId)) return;
        const tabId = req.tabId;
        if (typeof tabId !== "number" || tabId < 0) return;

        recordBlock(tabId, rule.ruleId);
      } catch (_) {}
    });
    return true;
  } catch (_) {
    return false;
  }
}

// Try immediately
if (!installBlockedCounterListener()) {
  // Retry shortly after startup (in case API not yet ready)
  setTimeout(() => { installBlockedCounterListener(); }, 500);
  setTimeout(() => { installBlockedCounterListener(); }, 2000);
}

// Reset counter when a tab starts loading a new page
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo || changeInfo.status !== "loading") return;
  clearTabBlocks(tabId);
  pageStatus.delete(tabId);
  try {
    const url = (tab && tab.url) || "";
    if (!/^https?:\/\//i.test(url)) return;
    chrome.action.setBadgeText({ tabId, text: "" });
  } catch (_) {}
});

// Clean up when a tab closes
chrome.tabs.onRemoved.addListener((tabId) => {
  blockedCounts.delete(tabId);
  blockedByRule.delete(tabId);
  pageStatus.delete(tabId);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const keys = [
    "isEnabled", "userAgent", "saveData",
    "blockImages", "blockVideos", "blockFonts", "blockStyles",
    "excludedDomains", "forcedDomains",
    // 🆕
    "block3rdParty", "blockTelemetry", "blockIframes", "blockXHR", "blockScripts",
    "blockTrackers", "stripTrackingParams"
  ];
  if (keys.some((k) => k in changes)) {
    applyState();
  }
  if (changes.isEnabled && changes.isEnabled.newValue === false) {
    clearAllTabBlockedBadges();
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;

  if (msg.type === "APPLY_STATE") {
    applyState()
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg.type === "REPORT_PAGE_STATUS") {
    try {
      const tabId = _sender && _sender.tab && _sender.tab.id;
      if (typeof tabId === "number" && tabId >= 0) {
        // Only accept from top frame (main frame) to avoid sub-frame noise
        const frameId = (_sender && typeof _sender.frameId === "number") ? _sender.frameId : 0;
        if (frameId === 0) {
          pageStatus.set(tabId, {
            enabled: msg.enabled === true,
            status: msg.status || {}
          });
        }
      }
      sendResponse({ ok: true });
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
    return true;
  }

  if (msg.type === "GET_TAB_STATUS") {
    try {
      const tabId = msg.tabId;
      const entry = pageStatus.get(tabId) || { enabled: false, status: {} };
      sendResponse({ ok: true, ...entry });
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
    return true;
  }

  if (msg.type === "GET_TAB_BLOCKS") {
    (async () => {
      try {
        const tabId = msg.tabId;
        const total = blockedCounts.get(tabId) || 0;
        const rm = blockedByRule.get(tabId);
        const rules = [];
        if (rm) {
          rm.forEach((count, ruleId) => rules.push({ ruleId, count }));
        }
        sendResponse({ ok: true, total, rules });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true;
  }

  if (msg.type === "GET_ALL_TAB_BLOCKS") {
    (async () => {
      try {
        const tabs = [];
        const tabIds = Array.from(blockedCounts.keys());

        // Fetch tab URLs for all tracked tabs
        const tabMeta = new Map();
        try {
          const allTabs = await chrome.tabs.query({});
          for (const t of allTabs) {
            if (t && typeof t.id === "number") {
              tabMeta.set(t.id, { url: t.url || "", title: t.title || "" });
            }
          }
        } catch (_) {}

        let grandTotal = 0;
        for (const tabId of tabIds) {
          const total = blockedCounts.get(tabId) || 0;
          if (total <= 0) continue;
          grandTotal += total;

          const rm = blockedByRule.get(tabId);
          const rules = [];
          if (rm) {
            rm.forEach((count, ruleId) => rules.push({ ruleId, count }));
          }

          const meta = tabMeta.get(tabId) || {};
          let host = "";
          try {
            if (meta.url) host = new URL(meta.url).hostname || "";
          } catch (_) {}

          tabs.push({
            tabId,
            total,
            rules,
            url: meta.url || "",
            host,
            title: meta.title || ""
          });
        }

        // Sort by total desc
        tabs.sort((a, b) => b.total - a.total);

        sendResponse({ ok: true, grandTotal, tabs });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true;
  }

  if (msg.type === "EXCLUDE_CURRENT_SITE" && typeof msg.hostname === "string") {
    (async () => {
      try {
        const host = normalizeHostname(msg.hostname);
        if (!host) { sendResponse({ ok: false, error: "Empty hostname" }); return; }
        const { excludedDomains } = await chrome.storage.local.get("excludedDomains");
        const list = Array.isArray(excludedDomains) ? excludedDomains.slice() : [];
        if (!list.includes(host)) list.push(host);
        await chrome.storage.local.set({ excludedDomains: list });
        await applyState();
        sendResponse({ ok: true, excludedDomains: list });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true;
  }

  if (msg.type === "RESTORE_SITE" && typeof msg.hostname === "string") {
    (async () => {
      try {
        const host = normalizeHostname(msg.hostname);
        const { excludedDomains } = await chrome.storage.local.get("excludedDomains");
        const list = Array.isArray(excludedDomains)
          ? excludedDomains.filter((d) => normalizeHostname(d) !== host)
          : [];
        await chrome.storage.local.set({ excludedDomains: list });
        await applyState();
        sendResponse({ ok: true, excludedDomains: list });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true;
  }

  if (msg.type === "FORCE_SITE" && typeof msg.hostname === "string") {
    (async () => {
      try {
        const host = normalizeHostname(msg.hostname);
        if (!host) { sendResponse({ ok: false, error: "Empty hostname" }); return; }
        const { forcedDomains } = await chrome.storage.local.get("forcedDomains");
        const list = Array.isArray(forcedDomains) ? forcedDomains.slice() : [];
        if (!list.includes(host)) list.push(host);
        const { excludedDomains } = await chrome.storage.local.get("excludedDomains");
        const excl = Array.isArray(excludedDomains)
          ? excludedDomains.filter((d) => normalizeHostname(d) !== host)
          : [];
        await chrome.storage.local.set({ forcedDomains: list, excludedDomains: excl });
        await applyState();
        sendResponse({ ok: true, forcedDomains: list, excludedDomains: excl });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true;
  }

  if (msg.type === "UNFORCE_SITE" && typeof msg.hostname === "string") {
    (async () => {
      try {
        const host = normalizeHostname(msg.hostname);
        const { forcedDomains } = await chrome.storage.local.get("forcedDomains");
        const list = Array.isArray(forcedDomains)
          ? forcedDomains.filter((d) => normalizeHostname(d) !== host)
          : [];
        await chrome.storage.local.set({ forcedDomains: list });
        await applyState();
        sendResponse({ ok: true, forcedDomains: list });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true;
  }
});

applyState();