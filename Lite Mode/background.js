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
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 " +
  `(KHTML, like Gecko) Chrome/${HOST_MAJOR}.0.0.0 Mobile Safari/537.36`;

const RID_HEADERS       = 1001;
const RID_BLOCK         = 1002;
const RID_REDIRECT      = 1003;
const RID_FORCE_HEADERS = 1004; // Force-enable: always spoof UA (ignores excluded)

const BASE_EXCLUDED_DOMAINS = [];
const MEDIA_ALLOWED_DOMAINS = [];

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
// Badge (silent — no console.log)
// -----------------------------------------------------------------
async function updateBadge(isEnabled) {
  try {
    if (isEnabled) {
      await chrome.action.setBadgeText({ text: "ON" });
      await chrome.action.setBadgeBackgroundColor({ color: "#22c55e" });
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
    "blockMedia"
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
      : []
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
  // Forced domains override excluded — remove from exclusion list.
  const forcedSet = new Set(state.forcedDomains.map(normalizeHostname));
  for (const d of state.excludedDomains) {
    const h = normalizeHostname(d);
    if (h && !forcedSet.has(h)) set.add(h);
  }
  return Array.from(set);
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
    const removeRuleIds = existing
      .map((r) => r.id)
      .filter((id) =>
        id === RID_HEADERS ||
        id === RID_BLOCK ||
        id === RID_REDIRECT ||
        id === RID_FORCE_HEADERS
      );

    const addRules = [];

    // -------- FORCE-ENABLE HEADERS (highest priority) --------
    // These sites ALWAYS get the spoofed UA + Save-Data, even if
    // isEnabled is false. Priority 100 wins over normal headers.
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

    // -------- NORMAL HEADERS (if isEnabled) --------
    if (state.isEnabled) {
      const requestHeaders = [
        { header: "User-Agent", operation: "set", value: state.userAgent },
        ...clientHintHeaders(state.userAgent)
      ];
      if (state.saveData) {
        requestHeaders.push({ header: "Save-Data", operation: "set", value: "on" });
      }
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

      // Redirect youtube.com → m.youtube.com
      const userExcludedYT = state.excludedDomains.some((d) => {
        const h = normalizeHostname(d);
        return h === "youtube.com" || h === "www.youtube.com";
      });
      if (!userExcludedYT) {
        addRules.push({
          id: RID_REDIRECT,
          priority: 3,
          action: {
            type: "redirect",
            redirect: { regexSubstitution: "https://m.youtube.com\\1" }
          },
          condition: {
            regexFilter: "^https?://(?:www\\.)?youtube\\.com(/.*)?$",
            resourceTypes: ["main_frame"]
          }
        });
      }

      // Block media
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
    }

    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
    await updateBadge(state.isEnabled);
  } catch (_err) {
    // Silent error — no console spam
  }
}

// -----------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------
chrome.runtime.onInstalled.addListener(() => { applyState(); });
chrome.runtime.onStartup.addListener(()  => { applyState(); });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const keys = [
    "isEnabled", "userAgent", "saveData",
    "blockImages", "blockVideos", "blockFonts", "blockStyles",
    "excludedDomains", "forcedDomains"
  ];
  if (keys.some((k) => k in changes)) {
    applyState();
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

  // ✅ NEW: Force-enable site
  if (msg.type === "FORCE_SITE" && typeof msg.hostname === "string") {
    (async () => {
      try {
        const host = normalizeHostname(msg.hostname);
        if (!host) { sendResponse({ ok: false, error: "Empty hostname" }); return; }
        const { forcedDomains } = await chrome.storage.local.get("forcedDomains");
        const list = Array.isArray(forcedDomains) ? forcedDomains.slice() : [];
        if (!list.includes(host)) list.push(host);
        // Remove from excluded if present (mutual exclusion)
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

  // ✅ NEW: Un-force site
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