// popup.js
"use strict";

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
const BUILDER_SIZES = [4, 6, 8, 10, 12];

const FACTORY_CATALOG = {
  prefixes: [
    { value: "Mozilla/5.0", label: "Mozilla/5.0" },
    { value: "Opera/9.80",  label: "Opera/9.80" },
    { value: "Dalvik/2.1.0", label: "Dalvik/2.1.0" }
  ],
  oses: [
    { value: "Linux",       label: "Linux" },
    { value: "iPhone",      label: "iPhone" },
    { value: "iPad",        label: "iPad" },
    { value: "Windows NT 10.0", label: "Windows NT 10.0" },
    { value: "Macintosh; Intel Mac OS X 10_15_7", label: "macOS" },
    { value: "Android",     label: "Android" }
  ],
  osVersions: [
    { value: "Android 10", label: "Android 10 (Reduced UA)" },
    { value: "Android 15", label: "Android 15" },
    { value: "Android 16", label: "Android 16" },
    { value: "Android 14", label: "Android 14" },
    { value: "Android 13", label: "Android 13" },
    { value: "Android 14 Go edition", label: "Android 14 Go edition" },
    { value: "CPU iPhone OS 18_0 like Mac OS X", label: "iOS 18.0" },
    { value: "CPU iPhone OS 18_4 like Mac OS X", label: "iOS 18.4" },
    { value: "CPU iPhone OS 26_2 like Mac OS X", label: "iOS 26.2" },
    { value: "CPU OS 18_0 like Mac OS X", label: "iPadOS 18.0" },
    { value: "CPU OS 26_2 like Mac OS X", label: "iPadOS 26.2" },
    { value: "Win64; x64", label: "Win64; x64" },
    { value: "", label: "None" }
  ],
  models: [
    { value: "K", label: "K (Reduced UA)" },
    { value: "Pixel 9", label: "Pixel 9" },
    { value: "Pixel 9 Pro", label: "Pixel 9 Pro" },
    { value: "Pixel 10 Pro", label: "Pixel 10 Pro" },
    { value: "SM-S938B", label: "SM-S938B (S25 Ultra)" },
    { value: "SM-S938U", label: "SM-S938U (S25 Ultra US)" },
    { value: "SM-S948B", label: "SM-S948B (S26 Ultra)" },
    { value: "SM-S928B", label: "SM-S928B (S24 Ultra)" },
    { value: "SM-A155M", label: "SM-A155M (A15)" },
    { value: "2410DPN6CC", label: "2410DPN6CC (Xiaomi)" },
    { value: "CPH2653", label: "CPH2653 (OnePlus)" },
    { value: "iPhone", label: "iPhone" },
    { value: "", label: "None" }
  ],
  builds: [
    { value: "Build/AP3A", label: "Build/AP3A" },
    { value: "K", label: "K" },
    { value: "Mobile", label: "Mobile" },
    { value: "U; en", label: "U; en" },
    { value: "rv:136.0", label: "rv:136.0" },
    { value: "", label: "None" }
  ],
  engines: [
    { value: "AppleWebKit/537.36 (KHTML, like Gecko)", label: "WebKit 537 (Chrome/Edge/Opera)" },
    { value: "AppleWebKit/605.1.15 (KHTML, like Gecko)", label: "WebKit 605 (Safari)" },
    { value: "Gecko/20100101", label: "Gecko (Firefox)" },
    { value: "Presto/2.12.423", label: "Presto 2.12 (Opera Mini)" }
  ],
  browsers: [
    { value: `Chrome/${HOST_MAJOR}.0.0.0`, label: `Chrome/${HOST_MAJOR} (auto)` },
    { value: "Version/18.0", label: "Version/18.0" },
    { value: "Version/18.4", label: "Version/18.4" },
    { value: "Version/26.2", label: "Version/26.2" },
    { value: "Version/12.16", label: "Version/12.16" },
    { value: "OPR/85.0.0.0", label: "OPR/85" },
    { value: `EdgA/${HOST_MAJOR}.0.0.0`, label: `EdgA/${HOST_MAJOR} (auto)` },
    { value: "Firefox/133.0", label: "Firefox/133" },
    { value: "Firefox/136.0", label: "Firefox/136" }
  ],
  suffixes: [
    { value: "Mobile Safari/537.36", label: "Mobile Safari/537.36" },
    { value: "Mobile/15E148 Safari/604.1", label: "Mobile/15E148 Safari/604.1" },
    { value: "Safari/537.36", label: "Safari/537.36" },
    { value: "SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36", label: "SamsungBrowser/27.0" },
    { value: "Opera Mini/78.0.2254/294.142; U; en", label: "Opera Mini/78" },
    { value: "", label: "None" }
  ],
  extraSegments: [
    { value: "SM-S938B", label: "SM-S938B" },
    { value: "SM-S948B", label: "SM-S948B" },
    { value: "2410DPN6CC", label: "2410DPN6CC" },
    { value: "CPH2653", label: "CPH2653" },
    { value: "Mobile", label: "Mobile" },
    { value: "rv:136.0", label: "rv:136.0" },
    { value: "U; en", label: "U; en" },
    { value: "Build/AP3A", label: "Build/AP3A" },
    { value: "Go edition", label: "Go edition" },
    { value: "", label: "None" }
  ],
  extraSuffixes: [
    { value: "Mobile Safari/537.36", label: "Mobile Safari/537.36" },
    { value: "Mobile/15E148 Safari/604.1", label: "Mobile/15E148 Safari/604.1" },
    { value: "Safari/537.36", label: "Safari/537.36" },
    { value: "SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36", label: "SamsungBrowser/27.0" },
    { value: "", label: "None" }
  ]
};

const UA_PRESETS = {
  Android:
    `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${HOST_MAJOR}.0.0.0 Mobile Safari/537.36`,
  iPhone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1",
  Tablet:
    `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${HOST_MAJOR}.0.0.0 Safari/537.36`,
  "Desktop PC":
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${HOST_MAJOR}.0.0.0 Safari/537.36`
};

const DEFAULT_UA =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 " +
  `(KHTML, like Gecko) Chrome/${HOST_MAJOR}.0.0.0 Mobile Safari/537.36`;

const STORAGE_KEYS = {
  isEnabled: "isEnabled",
  userAgent: "userAgent",
  saveData: "saveData",
  blockImages: "blockImages",
  blockVideos: "blockVideos",
  blockFonts: "blockFonts",
  blockStyles: "blockStyles",
  excludedDomains: "excludedDomains",
  forcedDomains: "forcedDomains",
  savedProfiles: "savedProfiles",
  customCatalog: "customCatalog",
  builderSize: "builderSize",
  block3rdParty: "block3rdParty",
  blockTelemetry: "blockTelemetry",
  blockIframes: "blockIframes",
  blockXHR: "blockXHR",
  blockScripts: "blockScripts",
  blockTrackers: "blockTrackers",
  stripTrackingParams: "stripTrackingParams",
  blockWebRTC: "blockWebRTC",
  disableAnimations: "disableAnimations"
};

const BASE_EXCLUDED = new Set(["googleapis.com"]);

// -----------------------------------------------------------------
// DOM refs
// -----------------------------------------------------------------
const toggleEl       = document.getElementById("toggle");
const uaInput        = document.getElementById("uaInput");
const saveDataEl     = document.getElementById("saveData");
const blockImagesEl  = document.getElementById("blockImages");
const blockVideosEl  = document.getElementById("blockVideos");
const blockFontsEl   = document.getElementById("blockFonts");
const blockStylesEl  = document.getElementById("blockStyles");
const dot            = document.getElementById("dot");
const statusEl       = document.getElementById("status");
const saveBtn        = document.getElementById("saveBtn");
const excludeBtn     = document.getElementById("excludeBtn");
const excludeBtnText = document.getElementById("excludeBtnText");
const forceBtn       = document.getElementById("forceBtn");
const forceBtnText   = document.getElementById("forceBtnText");
const currentHostEl  = document.getElementById("currentHost");
const savedChips     = document.getElementById("savedChips");
const forcedChips    = document.getElementById("forcedChips");
const excludedChips  = document.getElementById("excludedChips");
const saveProfileBtn = document.getElementById("saveProfileBtn");
const exportBtn      = document.getElementById("exportBtn");
const importBtn      = document.getElementById("importBtn");
const resetBtn       = document.getElementById("resetBtn");
const importFile     = document.getElementById("importFile");
const builderSizeEl  = document.getElementById("builderSize");
const builderGrid    = document.getElementById("builderGrid");
const uaBadge        = document.getElementById("uaBadge");
const savedBadge     = document.getElementById("savedBadge");
const builderBadge   = document.getElementById("builderBadge");
const mediaBadge     = document.getElementById("mediaBadge");
const sitesBadge     = document.getElementById("sitesBadge");
const block3rdPartyEl = document.getElementById("block3rdParty");
const blockTelemetryEl = document.getElementById("blockTelemetry");
const blockIframesEl   = document.getElementById("blockIframes");
const blockXHREl       = document.getElementById("blockXHR");
const blockScriptsEl   = document.getElementById("blockScripts");
const blockTrackersEl  = document.getElementById("blockTrackers");
const stripTrackingParamsEl = document.getElementById("stripTrackingParams");
const blockWebRTCEl    = document.getElementById("blockWebRTC");
const disableAnimationsEl = document.getElementById("disableAnimations");
const netBlockBadge    = document.getElementById("netBlockBadge");
const liveActivityBadge   = document.getElementById("liveActivityBadge");
const liveBlocksList      = document.getElementById("liveBlocksList");
const allTabsBlocksList   = document.getElementById("allTabsBlocksList");
const pageProtectionsList = document.getElementById("pageProtectionsList");

const chipRefs = {
  prefix:  document.getElementById("chipPrefix"),
  os:      document.getElementById("chipOS"),
  osVer:   document.getElementById("chipOSVer"),
  model:   document.getElementById("chipModel"),
  build:   document.getElementById("chipBuild"),
  engine:  document.getElementById("chipEngine"),
  browser: document.getElementById("chipBrowser"),
  suffix:  document.getElementById("chipSuffix"),
  extraA:  document.getElementById("chipExtraA"),
  extraB:  document.getElementById("chipExtraB"),
  extraC:  document.getElementById("chipExtraC"),
  extraD:  document.getElementById("chipExtraD")
};

// -----------------------------------------------------------------
// State
// -----------------------------------------------------------------
let currentHostname = "";
let excludedDomains = [];
let forcedDomains   = [];
let savedProfiles   = [];
let customCatalog   = {};
let suppressUAChange = false;

function setStatus(msg) { statusEl.textContent = msg || ""; }
function updateDot() { dot.classList.toggle("active", toggleEl.checked === true); }

function updateUABadge() {
  const ua = uaInput.value || "";
  let label = "Custom";
  if (/Android/.test(ua) && /Mobile/.test(ua)) label = "Android";
  else if (/iPhone|iPad/.test(ua)) label = "iOS";
  else if (/Windows NT/.test(ua)) label = "Desktop";
  else if (/Macintosh/.test(ua)) label = "macOS";
  else if (/Opera Mini/.test(ua)) label = "Opera Mini";
  if (uaBadge) uaBadge.textContent = label;
}

function updateSavedBadge() {
  if (savedBadge) savedBadge.textContent = String(savedProfiles.length);
}

function updateBuilderBadge() {
  if (builderBadge) builderBadge.textContent = String(getEffectiveSize());
}

function updateMediaBadge() {
  const count = [
    blockImagesEl.checked,
    blockVideosEl.checked,
    blockFontsEl.checked,
    blockStylesEl.checked
  ].filter(Boolean).length;
  if (mediaBadge) mediaBadge.textContent = String(count);
}

function updateSitesBadge() {
  const count = forcedDomains.length + excludedDomains.length;
  if (sitesBadge) sitesBadge.textContent = String(count);
}

function updateNetBlockBadge() {
  const count = [
    block3rdPartyEl.checked,
    blockTelemetryEl.checked,
    blockIframesEl.checked,
    blockXHREl.checked,
    blockScriptsEl.checked,
    blockTrackersEl.checked,
    stripTrackingParamsEl.checked,
    blockWebRTCEl.checked,
    disableAnimationsEl.checked
  ].filter(Boolean).length;
  if (netBlockBadge) netBlockBadge.textContent = String(count);
}

// -----------------------------------------------------------------
// Catalog merge
// -----------------------------------------------------------------
function mergedCatalog() {
  const merge = (factoryKey, customKey) => {
    const factory = FACTORY_CATALOG[factoryKey] || [];
    const custom  = (customCatalog && customCatalog[customKey]) || [];
    const seen = new Set(factory.map((f) => f.value));
    const merged = factory.slice();
    for (const c of custom) {
      if (c && typeof c.value === "string" && !seen.has(c.value)) {
        merged.push({ value: c.value, label: c.label || c.value });
        seen.add(c.value);
      }
    }
    return merged;
  };
  return {
    prefix:  merge("prefixes",   "prefixes"),
    os:      merge("oses",       "oses"),
    osVer:   merge("osVersions", "osVersions"),
    model:   merge("models",     "models"),
    build:   merge("builds",     "builds"),
    engine:  merge("engines",    "engines"),
    browser: merge("browsers",   "browsers"),
    suffix:  merge("suffixes",   "suffixes"),
    extraA:  merge("extraSegments", "extraSegments"),
    extraB:  merge("extraSegments", "extraSegments"),
    extraC:  merge("extraSegments", "extraSegments"),
    extraD:  merge("extraSuffixes", "extraSuffixes")
  };
}

function fillSelect(select, options, preferredValue, forceCustom) {
  if (!select) return;
  select.textContent = "";
  let found = false;
  for (const opt of options) {
    const o = document.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    select.appendChild(o);
    if (opt.value === preferredValue) found = true;
  }
  if (!found && forceCustom && typeof preferredValue === "string" && preferredValue.length > 0) {
    const o = document.createElement("option");
    o.value = preferredValue;
    o.textContent = `${preferredValue} (custom)`;
    select.appendChild(o);
    found = true;
  }
  if (found) select.value = preferredValue;
  else if (options.length > 0) select.value = options[0].value;
}

function computeAutoSize(ua) {
  const s = (ua || "").trim();
  if (!s) return 8;
  const innerSegs = (s.match(/\(([^)]+)\)/) || [])[1] || "";
  const innerCount = innerSegs.split(/;\s*/).filter(Boolean).length;
  const tailSegs = (s.match(/\)\s+(.+)$/) || [])[1] || "";
  const tailCount = tailSegs.split(/\s+/).filter(Boolean).length;
  if (innerCount <= 2 && tailCount <= 2) return 4;
  if (innerCount <= 3 && tailCount <= 3) return 6;
  if (innerCount >= 5 || tailCount >= 5) return 10;
  return 8;
}

function getEffectiveSize() {
  if (builderSizeEl.value === "auto") return computeAutoSize(uaInput.value);
  const n = parseInt(builderSizeEl.value, 10);
  return BUILDER_SIZES.includes(n) ? n : 8;
}

function applyBuilderVisibility() {
  const size = getEffectiveSize();
  const cells = builderGrid.querySelectorAll(".builder-cell");
  cells.forEach((cell) => {
    const slot = parseInt(cell.getAttribute("data-slot"), 10);
    if (slot < size) cell.classList.remove("hidden-slot");
    else cell.classList.add("hidden-slot");
  });
  updateBuilderBadge();
}

function readBuilderState() {
  const size = getEffectiveSize();
  return {
    prefix:  chipRefs.prefix.value,
    os:      chipRefs.os.value,
    osVer:   chipRefs.osVer.value,
    model:   chipRefs.model.value,
    build:   chipRefs.build.value,
    engine:  chipRefs.engine.value,
    browser: chipRefs.browser.value,
    suffix:  chipRefs.suffix.value,
    extraA:  size >= 10 ? chipRefs.extraA.value : "",
    extraB:  size >= 10 ? chipRefs.extraB.value : "",
    extraC:  size >= 12 ? chipRefs.extraC.value : "",
    extraD:  size >= 12 ? chipRefs.extraD.value : ""
  };
}

function composeUA(parts, size) {
  const innerSegs = [];
  if (parts.os)             innerSegs.push(parts.os);
  if (parts.osVer)          innerSegs.push(parts.osVer);
  if (parts.model)          innerSegs.push(parts.model);
  if (parts.build)          innerSegs.push(parts.build);
  if (size >= 10 && parts.extraA) innerSegs.push(parts.extraA);
  if (size >= 10 && parts.extraB) innerSegs.push(parts.extraB);

  const head = `${parts.prefix} (${innerSegs.join("; ")})`;

  const tailSegs = [];
  if (parts.engine)  tailSegs.push(parts.engine);
  if (parts.browser) tailSegs.push(parts.browser);
  if (parts.suffix)  tailSegs.push(parts.suffix);
  if (size >= 12 && parts.extraC) tailSegs.push(parts.extraC);
  if (size >= 12 && parts.extraD) tailSegs.push(parts.extraD);

  return [head, ...tailSegs].join(" ").trim();
}

function parseUA(ua) {
  const out = {
    prefix:  "Mozilla/5.0",
    os:      "Linux",
    osVer:   "",
    model:   "",
    build:   "",
    engine:  "AppleWebKit/537.36 (KHTML, like Gecko)",
    browser: `Chrome/${HOST_MAJOR}.0.0.0`,
    suffix:  "Mobile Safari/537.36",
    extraA:  "", extraB: "", extraC: "", extraD: ""
  };
  if (!ua || typeof ua !== "string") return out;

  const prefixMatch = ua.match(/^([^\s(]+)\s*(?:\(|$)/);
  if (prefixMatch) out.prefix = prefixMatch[1];

  const parenMatch = ua.match(/\(([^)]+)\)/);
  let inner = parenMatch ? parenMatch[1] : "";
  const tailMatch = ua.match(/\)\s+(.+)$/);
  let tail = tailMatch ? tailMatch[1] : "";

  const innerSegs = inner.split(/;\s*/).map((s) => s.trim()).filter(Boolean);

  const isOperaMini = /Opera Mini|Opera\/9\.80/.test(ua);
  const isFirefoxAndroid = /Gecko\//.test(ua) && /rv:\d/.test(ua);
  const isFirefoxDesktop = /Gecko\//.test(ua) && /Windows NT/.test(ua);

  if (innerSegs.length > 0) {
    const first = innerSegs[0];
    if (/^(Linux|Android|iPhone|iPad|Windows NT|Macintosh)/i.test(first)) {
      out.os = first.replace(/;.*$/, "").trim();
    }
  }

  for (const seg of innerSegs) {
    if (/^Android\s+[\d.]/.test(seg) || /^Android\b/.test(seg)) { out.osVer = seg; continue; }
    if (/^CPU (iPhone )?OS .*Mac OS X/.test(seg)) { out.osVer = seg; continue; }
    if (/^Win64/.test(seg)) { out.osVer = seg; continue; }
  }

  for (const seg of innerSegs) {
    if (seg === out.os || seg === out.osVer) continue;
    if (/^Build\//i.test(seg)) { out.build = seg; continue; }
    if (seg === "Mobile") { out.build = seg; continue; }
    if (seg === "K") { out.model = "K"; continue; }
    if (/^rv:/.test(seg)) { out.build = seg; continue; }
    if (/^U(;.*)?$/.test(seg)) { out.build = seg; continue; }
    if (!out.model && !isOperaMini) { out.model = seg; continue; }
  }

  const engineMatch = tail.match(/^(AppleWebKit\/[\d.]+\s*\(KHTML, like Gecko\)|Gecko\/\d+|Presto\/[\d.]+)/);
  if (engineMatch) {
    out.engine = engineMatch[1];
    tail = tail.slice(engineMatch[1].length).trim();
  }

  const browserMatch = tail.match(/^(Chrome\/[\d.]+|EdgA\/[\d.]+|OPR\/[\d.]+|Version\/[\d.]+|Firefox\/[\d.]+|SamsungBrowser\/[\d.]+)/);
  if (browserMatch) {
    out.browser = browserMatch[1];
    tail = tail.slice(browserMatch[1].length).trim();
  }

  out.suffix = tail.trim();

  if (isOperaMini) {
    out.os = innerSegs[0] || "Android";
    const omIdx = innerSegs.findIndex((s) => /^Opera Mini\//.test(s));
    if (omIdx >= 0) out.model = innerSegs[omIdx];
    const uIdx = innerSegs.findIndex((s) => /^U(;|$)/.test(s));
    if (uIdx >= 0) out.build = innerSegs.slice(uIdx).join("; ");
    out.engine = "Presto/2.12.423";
    out.browser = "Version/12.16";
    out.suffix = "";
  }

  if (isFirefoxAndroid) {
    out.os = innerSegs[0] || "Linux";
    if (innerSegs[1] && /^Android/.test(innerSegs[1])) out.osVer = innerSegs[1];
    if (innerSegs[2] && innerSegs[2] === "Mobile") out.model = "Mobile";
    const rvIdx = innerSegs.findIndex((s) => /^rv:/.test(s));
    if (rvIdx >= 0) out.build = innerSegs[rvIdx];
    out.engine = "Gecko/20100101";
    out.browser = tail.match(/Firefox\/[\d.]+/) ? tail.match(/Firefox\/[\d.]+/)[0] : "Firefox/136.0";
    out.suffix = "";
  }

  if (isFirefoxDesktop && !isFirefoxAndroid) {
    out.os = "Windows NT 10.0";
    out.osVer = "Win64; x64";
    out.model = "";
    out.build = "";
    out.engine = "Gecko/20100101";
    out.browser = tail.match(/Firefox\/[\d.]+/) ? tail.match(/Firefox\/[\d.]+/)[0] : "Firefox/133.0";
    out.suffix = "";
  }

  return out;
}

function syncBuilderFromUA(ua) {
  suppressUAChange = true;
  try {
    const parts = parseUA(ua);
    const cat = mergedCatalog();
    fillSelect(chipRefs.prefix,  cat.prefix,  parts.prefix, true);
    fillSelect(chipRefs.os,      cat.os,      parts.os, true);
    fillSelect(chipRefs.osVer,   cat.osVer,   parts.osVer, true);
    fillSelect(chipRefs.model,   cat.model,   parts.model, true);
    fillSelect(chipRefs.build,   cat.build,   parts.build, true);
    fillSelect(chipRefs.engine,  cat.engine,  parts.engine, true);
    fillSelect(chipRefs.browser, cat.browser, parts.browser, true);
    fillSelect(chipRefs.suffix,  cat.suffix,  parts.suffix, true);
    fillSelect(chipRefs.extraA,  cat.extraA,  parts.extraA || "", true);
    fillSelect(chipRefs.extraB,  cat.extraB,  parts.extraB || "", true);
    fillSelect(chipRefs.extraC,  cat.extraC,  parts.extraC || "", true);
    fillSelect(chipRefs.extraD,  cat.extraD,  parts.extraD || "", true);
  } catch (_) {}
  suppressUAChange = false;
  applyBuilderVisibility();
  updateUABadge();
}

function syncUAFromBuilder() {
  if (suppressUAChange) return;
  const size = getEffectiveSize();
  uaInput.value = composeUA(readBuilderState(), size);
  applyBuilderVisibility();
  updateUABadge();
}

// -----------------------------------------------------------------
// Saved profile chips
// -----------------------------------------------------------------
function renderSavedChips() {
  savedChips.textContent = "";
  for (const profile of savedProfiles) {
    const chip = document.createElement("div");
    chip.className = "saved-chip";
    chip.title = profile.ua || "";

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = profile.name || "Profile";

    const del = document.createElement("button");
    del.type = "button";
    del.className = "del";
    del.textContent = "×";
    del.title = "Delete profile";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteProfile(profile.name);
    });

    chip.appendChild(name);
    chip.appendChild(del);
    chip.addEventListener("click", () => {
      if (profile && typeof profile.ua === "string") {
        uaInput.value = profile.ua;
        syncBuilderFromUA(profile.ua);
        setStatus(`Loaded "${profile.name}"`);
      }
    });
    savedChips.appendChild(chip);
  }
  updateSavedBadge();
}

async function deleteProfile(name) {
  savedProfiles = savedProfiles.filter((p) => p.name !== name);
  await chrome.storage.local.set({ [STORAGE_KEYS.savedProfiles]: savedProfiles });
  renderSavedChips();
  setStatus(`Deleted "${name}"`);
}

async function saveCurrentProfile() {
  const ua = (uaInput.value || "").trim();
  if (!ua) { setStatus("Empty UA — nothing to save."); return; }
  const name = (prompt("Profile name:", "My Profile") || "").trim();
  if (!name) return;
  savedProfiles = savedProfiles.filter((p) => p.name !== name);
  savedProfiles.push({ name, ua });
  await chrome.storage.local.set({ [STORAGE_KEYS.savedProfiles]: savedProfiles });
  renderSavedChips();
  setStatus(`Saved "${name}"`);
}

// -----------------------------------------------------------------
// Domain list chips (forced + excluded)
// -----------------------------------------------------------------
function renderDomainChips() {
  // Forced
  forcedChips.textContent = "";
  for (const host of forcedDomains) {
    const chip = document.createElement("div");
    chip.className = "domain-chip force";
    const name = document.createElement("span");
    name.textContent = host;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "del";
    del.textContent = "×";
    del.title = "Remove";
    del.addEventListener("click", (e) => { e.stopPropagation(); removeForcedDomain(host); });
    chip.appendChild(name);
    chip.appendChild(del);
    forcedChips.appendChild(chip);
  }
  // Excluded
  excludedChips.textContent = "";
  for (const host of excludedDomains) {
    const chip = document.createElement("div");
    chip.className = "domain-chip exclude";
    const name = document.createElement("span");
    name.textContent = host;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "del";
    del.textContent = "×";
    del.title = "Remove";
    del.addEventListener("click", (e) => { e.stopPropagation(); removeExcludedDomain(host); });
    chip.appendChild(name);
    chip.appendChild(del);
    excludedChips.appendChild(chip);
  }
  updateSitesBadge();
  refreshSiteButtons();
}

async function removeForcedDomain(host) {
  const resp = await chrome.runtime.sendMessage({ type: "UNFORCE_SITE", hostname: host });
  if (resp && resp.ok) {
    forcedDomains = resp.forcedDomains || [];
    renderDomainChips();
    setStatus(`Removed force: ${host}`);
  }
}

async function removeExcludedDomain(host) {
  const resp = await chrome.runtime.sendMessage({ type: "RESTORE_SITE", hostname: host });
  if (resp && resp.ok) {
    excludedDomains = resp.excludedDomains || [];
    renderDomainChips();
    setStatus(`Removed exclusion: ${host}`);
  }
}

// -----------------------------------------------------------------
// Site action buttons
// -----------------------------------------------------------------
function isBaseExcluded(hostname) {
  const h = (hostname || "").toLowerCase();
  for (const base of BASE_EXCLUDED) {
    if (h === base || h.endsWith("." + base)) return true;
  }
  return false;
}

function refreshSiteButtons() {
  if (!currentHostname) {
    excludeBtn.disabled = true;
    excludeBtn.classList.remove("is-excluded");
    excludeBtnText.textContent = "🚫 No active site";
    forceBtn.disabled = true;
    forceBtn.classList.remove("is-forced");
    forceBtnText.textContent = "✅ No active site";
    currentHostEl.textContent = "—";
    return;
  }
  currentHostEl.textContent = currentHostname;
  const host = currentHostname.toLowerCase();
  const isExcluded = excludedDomains.includes(host);
  const isForced   = forcedDomains.includes(host);
  const baseEx = isBaseExcluded(host);

  // Exclude button
  excludeBtn.disabled = false;
  if (baseEx) {
    excludeBtn.classList.add("is-excluded");
    excludeBtnText.textContent = "🛡️ Always Excluded";
    excludeBtn.disabled = true;
  } else if (isExcluded) {
    excludeBtn.classList.add("is-excluded");
    excludeBtnText.textContent = "✅ Excluded — click to restore";
  } else {
    excludeBtn.classList.remove("is-excluded");
    excludeBtnText.textContent = "🚫 Exclude Current Site";
  }

  // Force button
  forceBtn.disabled = false;
  if (isForced) {
    forceBtn.classList.add("is-forced");
    forceBtnText.textContent = "⭐ Forced ON — click to remove";
  } else {
    forceBtn.classList.remove("is-forced");
    forceBtnText.textContent = "✅ Force-Enable Current Site";
  }

  // Mutual exclusion: if forced, disable exclude button? no — allow both but the
  // background logic prioritizes FORCE over EXCLUDE (see background.js).
}

async function detectCurrentHostname() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (!tab || !tab.url) { currentHostname = ""; refreshSiteButtons(); return; }
    const url = tab.url;
    if (
      url.startsWith("chrome://") || url.startsWith("chrome-extension://") ||
      url.startsWith("edge://") || url.startsWith("about:") ||
      url.startsWith("chrome-search://")
    ) {
      currentHostname = ""; refreshSiteButtons(); return;
    }
    try { currentHostname = new URL(url).hostname || ""; }
    catch (_) { currentHostname = ""; }
  } catch (_) { currentHostname = ""; }
  refreshSiteButtons();
}

async function toggleExclusion() {
  if (!currentHostname) return;
  const host = currentHostname.toLowerCase();
  const isExcluded = excludedDomains.includes(host);
  try {
    if (isExcluded) {
      const resp = await chrome.runtime.sendMessage({ type: "RESTORE_SITE", hostname: host });
      if (resp && resp.ok) { excludedDomains = resp.excludedDomains || []; setStatus(`Restored ${host}`); }
    } else {
      const resp = await chrome.runtime.sendMessage({ type: "EXCLUDE_CURRENT_SITE", hostname: host });
      if (resp && resp.ok) { excludedDomains = resp.excludedDomains || []; setStatus(`Excluded ${host}`); }
    }
    renderDomainChips();
    await reloadActiveTab();
  } catch (e) { setStatus("Action failed — try again"); }
}

async function toggleForce() {
  if (!currentHostname) return;
  const host = currentHostname.toLowerCase();
  const isForced = forcedDomains.includes(host);
  try {
    if (isForced) {
      const resp = await chrome.runtime.sendMessage({ type: "UNFORCE_SITE", hostname: host });
      if (resp && resp.ok) { forcedDomains = resp.forcedDomains || []; setStatus(`Un-forced ${host}`); }
    } else {
      const resp = await chrome.runtime.sendMessage({ type: "FORCE_SITE", hostname: host });
      if (resp && resp.ok) { forcedDomains = resp.forcedDomains || []; setStatus(`Force-enabled ${host}`); }
    }
    renderDomainChips();
    await reloadActiveTab();
  } catch (e) { setStatus("Action failed — try again"); }
}

async function reloadActiveTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (!tab || typeof tab.id !== "number") return;
    const url = tab.url || "";
    if (
      url.startsWith("chrome://") || url.startsWith("chrome-extension://") ||
      url.startsWith("edge://") || url.startsWith("about:")
    ) return;
    await chrome.tabs.reload(tab.id);
  } catch (_) {}
}

// -----------------------------------------------------------------
// Load state
// -----------------------------------------------------------------
async function loadState() {
  const res = await chrome.storage.local.get([
    STORAGE_KEYS.isEnabled,
    STORAGE_KEYS.userAgent,
    STORAGE_KEYS.saveData,
    STORAGE_KEYS.blockImages,
    STORAGE_KEYS.blockVideos,
    STORAGE_KEYS.blockFonts,
    STORAGE_KEYS.blockStyles,
    STORAGE_KEYS.excludedDomains,
    STORAGE_KEYS.forcedDomains,
    STORAGE_KEYS.savedProfiles,
    STORAGE_KEYS.customCatalog,
    STORAGE_KEYS.builderSize,
    STORAGE_KEYS.block3rdParty,
    STORAGE_KEYS.blockTelemetry,
    STORAGE_KEYS.blockIframes,
    STORAGE_KEYS.blockXHR,
    STORAGE_KEYS.blockScripts,
    STORAGE_KEYS.blockTrackers,
    STORAGE_KEYS.stripTrackingParams,
    STORAGE_KEYS.blockWebRTC,
    STORAGE_KEYS.disableAnimations,
    "blockMedia"
  ]);

  toggleEl.checked     = res.isEnabled === true;
  saveDataEl.checked   = res.saveData !== false;
  const legacy = res.blockMedia === true;
  blockImagesEl.checked = res.blockImages !== undefined ? res.blockImages === true : legacy;
  blockVideosEl.checked = res.blockVideos !== undefined ? res.blockVideos === true : legacy;
  blockFontsEl.checked  = res.blockFonts  !== undefined ? res.blockFonts  === true : legacy;
  blockStylesEl.checked = res.blockStyles === true;

  block3rdPartyEl.checked = res.block3rdParty === true;
  blockTelemetryEl.checked = res.blockTelemetry === true;
  blockIframesEl.checked   = res.blockIframes === true;
  blockXHREl.checked       = res.blockXHR === true;
  blockScriptsEl.checked   = res.blockScripts === true;
  blockTrackersEl.checked  = res.blockTrackers === true;
  stripTrackingParamsEl.checked = res.stripTrackingParams === true;
  blockWebRTCEl.checked    = res.blockWebRTC === true;
  disableAnimationsEl.checked = res.disableAnimations === true;

  excludedDomains = Array.isArray(res.excludedDomains) ? res.excludedDomains.slice() : [];
  forcedDomains   = Array.isArray(res.forcedDomains)   ? res.forcedDomains.slice()   : [];
  savedProfiles   = Array.isArray(res.savedProfiles)   ? res.savedProfiles.slice()   : [];
  customCatalog   = (res.customCatalog && typeof res.customCatalog === "object") ? res.customCatalog : {};

  if (res.builderSize === "auto") builderSizeEl.value = "auto";
  else {
    const n = parseInt(res.builderSize, 10);
    builderSizeEl.value = BUILDER_SIZES.includes(n) ? String(n) : "8";
  }

  const initialUA = (typeof res.userAgent === "string" && res.userAgent.length > 0)
    ? res.userAgent
    : DEFAULT_UA;
  uaInput.value = initialUA;

  syncBuilderFromUA(initialUA);
  renderSavedChips();
  renderDomainChips();
  updateMediaBadge();
  updateNetBlockBadge();
  updateDot();
  await detectCurrentHostname();
}

async function saveAndApply() {
  const ua = uaInput.value.trim() || DEFAULT_UA;
  if (!uaInput.value.trim()) uaInput.value = ua;

  const state = {
    [STORAGE_KEYS.isEnabled]:   toggleEl.checked === true,
    [STORAGE_KEYS.userAgent]:   ua,
    [STORAGE_KEYS.saveData]:    saveDataEl.checked === true,
    [STORAGE_KEYS.blockImages]: blockImagesEl.checked === true,
    [STORAGE_KEYS.blockVideos]: blockVideosEl.checked === true,
    [STORAGE_KEYS.blockFonts]:  blockFontsEl.checked === true,
    [STORAGE_KEYS.blockStyles]: blockStylesEl.checked === true,
    [STORAGE_KEYS.builderSize]: builderSizeEl.value,
    [STORAGE_KEYS.block3rdParty]: block3rdPartyEl.checked === true,
    [STORAGE_KEYS.blockTelemetry]: blockTelemetryEl.checked === true,
    [STORAGE_KEYS.blockIframes]:   blockIframesEl.checked === true,
    [STORAGE_KEYS.blockXHR]:       blockXHREl.checked === true,
    [STORAGE_KEYS.blockScripts]:   blockScriptsEl.checked === true,
    [STORAGE_KEYS.blockTrackers]:  blockTrackersEl.checked === true,
    [STORAGE_KEYS.stripTrackingParams]: stripTrackingParamsEl.checked === true,
    [STORAGE_KEYS.blockWebRTC]:    blockWebRTCEl.checked === true,
    [STORAGE_KEYS.disableAnimations]: disableAnimationsEl.checked === true
  };
  try { await chrome.storage.local.remove("blockMedia"); } catch (_) {}

  await chrome.storage.local.set(state);
  try { await chrome.runtime.sendMessage({ type: "APPLY_STATE" }); } catch (_) {}
}

// -----------------------------------------------------------------
// Export / Import / Reset
// -----------------------------------------------------------------
function buildExportPayload() {
  return {
    _meta: {
      extension: "Lite Mode",
      version: chrome.runtime.getManifest().version,
      exportedAt: new Date().toISOString()
    },
    savedProfiles,
    customCatalog,
    excludedDomains,
    forcedDomains,
    currentUA: uaInput.value || DEFAULT_UA,
    isEnabled: toggleEl.checked === true,
    saveData: saveDataEl.checked === true,
    blockImages: blockImagesEl.checked === true,
    blockVideos: blockVideosEl.checked === true,
    blockFonts:  blockFontsEl.checked === true,
    blockStyles: blockStylesEl.checked === true,
    builderSize: builderSizeEl.value,
    block3rdParty: block3rdPartyEl.checked === true,
    blockTelemetry: blockTelemetryEl.checked === true,
    blockIframes:   blockIframesEl.checked === true,
    blockXHR:       blockXHREl.checked === true,
    blockScripts:   blockScriptsEl.checked === true,
    blockTrackers:  blockTrackersEl.checked === true,
    stripTrackingParams: stripTrackingParamsEl.checked === true,
    blockWebRTC:    blockWebRTCEl.checked === true,
    disableAnimations: disableAnimationsEl.checked === true
  };
}

function downloadJson(payload) {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const fname = `lite-mode-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  const a = document.createElement("a");
  a.href = url;
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function handleExport() {
  try { downloadJson(buildExportPayload()); setStatus("Exported ✓"); }
  catch (e) { setStatus("Export failed: " + String(e)); }
}

async function handleImportFile(file) {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") { setStatus("Invalid JSON."); return; }

    if (Array.isArray(parsed.savedProfiles)) {
      const seen = new Set(savedProfiles.map((p) => p.name));
      for (const p of parsed.savedProfiles) {
        if (p && typeof p.name === "string" && typeof p.ua === "string" && !seen.has(p.name)) {
          savedProfiles.push({ name: p.name, ua: p.ua });
          seen.add(p.name);
        }
      }
    }

    if (parsed.customCatalog && typeof parsed.customCatalog === "object") {
      for (const key of Object.keys(parsed.customCatalog)) {
        const arr = parsed.customCatalog[key];
        if (!Array.isArray(arr)) continue;
        if (!customCatalog[key]) customCatalog[key] = [];
        const existing = new Set(customCatalog[key].map((x) => x && x.value));
        for (const item of arr) {
          if (item && typeof item.value === "string" && !existing.has(item.value)) {
            customCatalog[key].push({ value: item.value, label: item.label || item.value });
            existing.add(item.value);
          }
        }
      }
    }

    // Merge domain lists (dedupe + lowercase)
    if (Array.isArray(parsed.excludedDomains)) {
      const seen = new Set(excludedDomains.map((d) => d.toLowerCase()));
      for (const d of parsed.excludedDomains) {
        if (typeof d === "string" && d.trim()) {
          const h = d.trim().toLowerCase();
          if (!seen.has(h)) { excludedDomains.push(h); seen.add(h); }
        }
      }
    }
    if (Array.isArray(parsed.forcedDomains)) {
      const seen = new Set(forcedDomains.map((d) => d.toLowerCase()));
      for (const d of parsed.forcedDomains) {
        if (typeof d === "string" && d.trim()) {
          const h = d.trim().toLowerCase();
          if (!seen.has(h)) { forcedDomains.push(h); seen.add(h); }
        }
      }
    }

    if (typeof parsed.currentUA === "string" && parsed.currentUA.length > 0) uaInput.value = parsed.currentUA;
    if (typeof parsed.isEnabled === "boolean") toggleEl.checked = parsed.isEnabled;
    if (typeof parsed.saveData === "boolean") saveDataEl.checked = parsed.saveData;
    if (typeof parsed.blockImages === "boolean") blockImagesEl.checked = parsed.blockImages;
    if (typeof parsed.blockVideos === "boolean") blockVideosEl.checked = parsed.blockVideos;
    if (typeof parsed.blockFonts  === "boolean") blockFontsEl.checked  = parsed.blockFonts;
    if (typeof parsed.blockStyles === "boolean") blockStylesEl.checked = parsed.blockStyles;
    if (typeof parsed.block3rdParty === "boolean") block3rdPartyEl.checked = parsed.block3rdParty;
    if (typeof parsed.blockTelemetry === "boolean") blockTelemetryEl.checked = parsed.blockTelemetry;
    if (typeof parsed.blockIframes === "boolean") blockIframesEl.checked = parsed.blockIframes;
    if (typeof parsed.blockXHR === "boolean") blockXHREl.checked = parsed.blockXHR;
    if (typeof parsed.blockScripts === "boolean") blockScriptsEl.checked = parsed.blockScripts;
    if (typeof parsed.blockTrackers === "boolean") blockTrackersEl.checked = parsed.blockTrackers;
    if (typeof parsed.stripTrackingParams === "boolean") stripTrackingParamsEl.checked = parsed.stripTrackingParams;
    if (typeof parsed.blockWebRTC === "boolean") blockWebRTCEl.checked = parsed.blockWebRTC;
    if (typeof parsed.disableAnimations === "boolean") disableAnimationsEl.checked = parsed.disableAnimations;
    if (parsed.blockMedia === true) {
      blockImagesEl.checked = blockVideosEl.checked = blockFontsEl.checked = true;
    }
    if (parsed.builderSize) builderSizeEl.value = String(parsed.builderSize);

    await chrome.storage.local.set({
      [STORAGE_KEYS.savedProfiles]: savedProfiles,
      [STORAGE_KEYS.customCatalog]: customCatalog,
      [STORAGE_KEYS.excludedDomains]: excludedDomains,
      [STORAGE_KEYS.forcedDomains]: forcedDomains,
      [STORAGE_KEYS.userAgent]: uaInput.value || DEFAULT_UA,
      [STORAGE_KEYS.isEnabled]: toggleEl.checked === true,
      [STORAGE_KEYS.saveData]: saveDataEl.checked === true,
      [STORAGE_KEYS.blockImages]: blockImagesEl.checked === true,
      [STORAGE_KEYS.blockVideos]: blockVideosEl.checked === true,
      [STORAGE_KEYS.blockFonts]:  blockFontsEl.checked === true,
      [STORAGE_KEYS.blockStyles]: blockStylesEl.checked === true,
      [STORAGE_KEYS.builderSize]: builderSizeEl.value,
      [STORAGE_KEYS.block3rdParty]: block3rdPartyEl.checked === true,
      [STORAGE_KEYS.blockTelemetry]: blockTelemetryEl.checked === true,
      [STORAGE_KEYS.blockIframes]:   blockIframesEl.checked === true,
      [STORAGE_KEYS.blockXHR]:       blockXHREl.checked === true,
      [STORAGE_KEYS.blockScripts]:   blockScriptsEl.checked === true,
      [STORAGE_KEYS.blockTrackers]:  blockTrackersEl.checked === true,
      [STORAGE_KEYS.stripTrackingParams]: stripTrackingParamsEl.checked === true,
      [STORAGE_KEYS.blockWebRTC]:    blockWebRTCEl.checked === true,
      [STORAGE_KEYS.disableAnimations]: disableAnimationsEl.checked === true
    });

    syncBuilderFromUA(uaInput.value);
    renderSavedChips();
    renderDomainChips();
    updateMediaBadge();
    updateNetBlockBadge();
    updateDot();

    try { await chrome.runtime.sendMessage({ type: "APPLY_STATE" }); } catch (_) {}
    setStatus(`Imported ✓ (${savedProfiles.length} profiles, ${forcedDomains.length} forced, ${excludedDomains.length} excluded)`);
  } catch (e) { setStatus("Import failed: " + String(e)); }
}

async function handleReset() {
  if (!confirm("Reset ALL custom data?\n\nThis clears saved profiles, custom builder parts, and restores factory defaults.")) return;
  try {
    savedProfiles = [];
    customCatalog = {};
    excludedDomains = [];
    forcedDomains = [];
    builderSizeEl.value = "8";
    await chrome.storage.local.set({
      [STORAGE_KEYS.savedProfiles]: [],
      [STORAGE_KEYS.customCatalog]: {},
      [STORAGE_KEYS.excludedDomains]: [],
      [STORAGE_KEYS.forcedDomains]: [],
      [STORAGE_KEYS.userAgent]: DEFAULT_UA,
      [STORAGE_KEYS.isEnabled]: true,
      [STORAGE_KEYS.saveData]: true,
      [STORAGE_KEYS.blockImages]: false,
      [STORAGE_KEYS.blockVideos]: false,
      [STORAGE_KEYS.blockFonts]:  false,
      [STORAGE_KEYS.blockStyles]: false,
      [STORAGE_KEYS.builderSize]: "8",
      [STORAGE_KEYS.block3rdParty]: false,
      [STORAGE_KEYS.blockTelemetry]: false,
      [STORAGE_KEYS.blockIframes]: false,
      [STORAGE_KEYS.blockXHR]: false,
      [STORAGE_KEYS.blockScripts]: false,
      [STORAGE_KEYS.blockTrackers]: false,
      [STORAGE_KEYS.stripTrackingParams]: false,
      [STORAGE_KEYS.blockWebRTC]: false,
      [STORAGE_KEYS.disableAnimations]: false
    });

    toggleEl.checked     = true;
    saveDataEl.checked   = true;
    blockImagesEl.checked = blockVideosEl.checked = blockFontsEl.checked = blockStylesEl.checked = false;
    block3rdPartyEl.checked = blockTelemetryEl.checked = blockIframesEl.checked = blockXHREl.checked = blockScriptsEl.checked = false;
    blockTrackersEl.checked = stripTrackingParamsEl.checked = false;
    blockWebRTCEl.checked = disableAnimationsEl.checked = false;
    uaInput.value        = DEFAULT_UA;

    syncBuilderFromUA(DEFAULT_UA);
    renderSavedChips();
    renderDomainChips();
    updateMediaBadge();
    updateNetBlockBadge();
    updateDot();

    try { await chrome.runtime.sendMessage({ type: "APPLY_STATE" }); } catch (_) {}
    setStatus("Reset ✓ — factory defaults restored.");
  } catch (e) { setStatus("Reset failed: " + String(e)); }
}

// -----------------------------------------------------------------
// Live writes
// -----------------------------------------------------------------
function attachLiveWrites() {
  [
    ["toggle", "isEnabled"],
    ["saveData", "saveData"],
    ["blockImages", "blockImages"],
    ["blockVideos", "blockVideos"],
    ["blockFonts", "blockFonts"],
    ["blockStyles", "blockStyles"],
    ["block3rdParty", "block3rdParty"],
    ["blockTelemetry", "blockTelemetry"],
    ["blockIframes", "blockIframes"],
    ["blockXHR", "blockXHR"],
    ["blockScripts", "blockScripts"],
    ["blockTrackers", "blockTrackers"],
    ["stripTrackingParams", "stripTrackingParams"],
    ["blockWebRTC", "blockWebRTC"],
    ["disableAnimations", "disableAnimations"]
  ].forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("change", () => {
      chrome.storage.local.set({ [key]: el.checked === true });
      if (key === "isEnabled") updateDot();
    });
  });

  if (builderSizeEl) {
    builderSizeEl.addEventListener("change", () => {
      chrome.storage.local.set({ [STORAGE_KEYS.builderSize]: builderSizeEl.value });
    });
  }
}

// -----------------------------------------------------------------
// Events
// -----------------------------------------------------------------
toggleEl.addEventListener("change", () => {
  updateDot();
  setStatus(toggleEl.checked ? "Enabled" : "Disabled");
});

document.querySelectorAll(".preset").forEach((btn) => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.preset;
    if (UA_PRESETS[key]) {
      uaInput.value = UA_PRESETS[key];
      syncBuilderFromUA(UA_PRESETS[key]);
      setStatus(`${key} UA loaded.`);
    }
  });
});

builderSizeEl.addEventListener("change", () => {
  const currentUA = uaInput.value || DEFAULT_UA;
  syncBuilderFromUA(currentUA);
  uaInput.value = composeUA(readBuilderState(), getEffectiveSize());
  applyBuilderVisibility();
  setStatus(`Builder size: ${builderSizeEl.value}`);
});

Object.values(chipRefs).forEach((sel) => {
  if (!sel) return;
  sel.addEventListener("change", () => syncUAFromBuilder());
});

let uaDebounce = null;
uaInput.addEventListener("input", () => {
  if (uaDebounce) clearTimeout(uaDebounce);
  uaDebounce = setTimeout(() => syncBuilderFromUA(uaInput.value), 250);
});

saveProfileBtn.addEventListener("click", saveCurrentProfile);
exportBtn.addEventListener("click", handleExport);
importBtn.addEventListener("click", () => { importFile.value = ""; importFile.click(); });
importFile.addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) handleImportFile(file);
});
resetBtn.addEventListener("click", handleReset);

saveBtn.addEventListener("click", async () => {
  setStatus("Saving...");
  await saveAndApply();
  await reloadActiveTab();
  setStatus("Saved ✓ — page reloaded");
});

excludeBtn.addEventListener("click", toggleExclusion);
forceBtn.addEventListener("click", toggleForce);

[blockImagesEl, blockVideosEl, blockFontsEl, blockStylesEl].forEach((el) => {
  el.addEventListener("change", () => updateMediaBadge());
});

[block3rdPartyEl, blockTelemetryEl, blockIframesEl, blockXHREl, blockScriptsEl, blockTrackersEl, stripTrackingParamsEl, blockWebRTCEl, disableAnimationsEl].forEach((el) => {
  el.addEventListener("change", () => updateNetBlockBadge());
});

// -----------------------------------------------------------------
// Live blocks panel (current tab)
// -----------------------------------------------------------------
const RULE_NAMES = {
  1002: "Block Media (Images/Videos/Fonts/Styles)",
  5001: "Block 3rd-Party Requests",
  5002: "Block WebSockets / Beacon",
  5102: "Block /api/stats/",
  5202: "Block csi_204",
  5302: "Block log_event",
  5003: "Block Iframes",
  5004: "Block XHR / Fetch",
  5005: "Block JavaScript",
  5006: "Block Analytics & Trackers"
};

let activeTabId = null;
const expandedTabs = new Set(); // tabIds που είναι ανοιχτά

function renderLiveBlocks(total, rules) {
  if (!liveBlocksList) return;
  window.__currentTabTotal = total || 0;
  liveBlocksList.textContent = "";
  if (!rules || rules.length === 0) return;

  rules.sort((a, b) => b.count - a.count);
  for (const r of rules) {
    const row = document.createElement("div");
    row.className = "live-block-row";

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = RULE_NAMES[r.ruleId] || `Rule #${r.ruleId}`;

    const count = document.createElement("span");
    count.className = "count";
    count.textContent = String(r.count);

    row.appendChild(name);
    row.appendChild(count);
    liveBlocksList.appendChild(row);
  }
}

async function refreshLiveBlocks() {
  try {
    if (typeof activeTabId === "number") {
      const resp = await chrome.runtime.sendMessage({ type: "GET_TAB_BLOCKS", tabId: activeTabId });
      if (resp && resp.ok) {
        renderLiveBlocks(resp.total || 0, resp.rules || []);
      }
    }
  } catch (_) {}
}

function renderPageProtections(enabled, status) {
  if (!pageProtectionsList) return;
  pageProtectionsList.textContent = "";

  const items = [
    { key: "webrtc", label: "WebRTC blocked (Anti-IP Leak)" },
    { key: "animations", label: "CSS Animations killed" },
    { key: "dom", label: "DOM lite (prefetch/lazy/autoplay)" }
  ];

  let activeCount = 0;
  for (const it of items) {
    const on = status && status[it.key] === true;
    if (on) activeCount++;

    const row = document.createElement("div");
    row.className = "protection-row";

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = it.label;

    const state = document.createElement("span");
    state.className = "state " + (on ? "on" : "off");
    state.textContent = on ? "ON" : "OFF";

    row.appendChild(name);
    row.appendChild(state);
    pageProtectionsList.appendChild(row);
  }

  // Store count for unified badge (see updateLiveActivityBadge)
  window.__pageProtectionsCount = activeCount;
}

async function refreshPageProtections() {
  try {
    if (typeof activeTabId !== "number") return;
    const resp = await chrome.runtime.sendMessage({ type: "GET_TAB_STATUS", tabId: activeTabId });
    if (resp && resp.ok) {
      renderPageProtections(resp.enabled === true, resp.status || {});
    }
  } catch (_) {}
}

function renderAllTabsBlocks(grandTotal, tabs) {
  window.__allTabsTotal = grandTotal || 0;
  if (!allTabsBlocksList) return;
  allTabsBlocksList.textContent = "";

  if (!tabs || tabs.length === 0) return;

  // Grand total header
  const totalRow = document.createElement("div");
  totalRow.className = "all-tabs-total";
  const totalLabel = document.createElement("span");
  totalLabel.textContent = "Total across all tabs";
  const totalCount = document.createElement("span");
  totalCount.className = "count";
  totalCount.textContent = String(grandTotal || 0);
  totalRow.appendChild(totalLabel);
  totalRow.appendChild(totalCount);
  allTabsBlocksList.appendChild(totalRow);

  for (const tab of tabs) {
    const tabEl = document.createElement("div");
    tabEl.className = "all-tabs-tab";
    tabEl.dataset.tabId = String(tab.tabId);

    const header = document.createElement("div");
    header.className = "tab-header";

    const host = document.createElement("span");
    host.className = "tab-host";
    host.textContent = tab.host || tab.title || `Tab #${tab.tabId}`;
    host.title = tab.url || "";

    const count = document.createElement("span");
    count.className = "tab-count";
    count.textContent = String(tab.total);

    header.appendChild(host);
    header.appendChild(count);
    tabEl.appendChild(header);

    // Rules (expand state preserved via expandedTabs Set)
    const rulesWrap = document.createElement("div");
    rulesWrap.className = "tab-rules";
    rulesWrap.hidden = !expandedTabs.has(tab.tabId);

    const sortedRules = (tab.rules || []).slice().sort((a, b) => b.count - a.count);
    for (const r of sortedRules) {
      const ruleRow = document.createElement("div");
      ruleRow.className = "tab-rule";

      const rn = document.createElement("span");
      rn.className = "rule-name";
      rn.textContent = RULE_NAMES[r.ruleId] || `Rule #${r.ruleId}`;

      const rc = document.createElement("span");
      rc.className = "rule-count";
      rc.textContent = String(r.count);

      ruleRow.appendChild(rn);
      ruleRow.appendChild(rc);
      rulesWrap.appendChild(ruleRow);
    }

    tabEl.appendChild(rulesWrap);

    header.addEventListener("click", (e) => {
      // Don't toggle if user is selecting text
      if (e && window.getSelection && window.getSelection().toString().length > 0) return;
      const isOpen = expandedTabs.has(tab.tabId);
      if (isOpen) expandedTabs.delete(tab.tabId);
      else expandedTabs.add(tab.tabId);
      rulesWrap.hidden = !expandedTabs.has(tab.tabId);
    });

    allTabsBlocksList.appendChild(tabEl);
  }
}

async function refreshAllTabsBlocks() {
  try {
    const resp = await chrome.runtime.sendMessage({ type: "GET_ALL_TAB_BLOCKS" });
    if (resp && resp.ok) {
      renderAllTabsBlocks(resp.grandTotal || 0, resp.tabs || []);
    }
  } catch (_) {}
}

function updateLiveActivityBadge() {
  if (!liveActivityBadge) return;
  const pageCount = typeof window.__pageProtectionsCount === "number" ? window.__pageProtectionsCount : 0;
  const allTotal  = typeof window.__allTabsTotal === "number" ? window.__allTabsTotal : 0;
  const sum = pageCount + allTotal;
  liveActivityBadge.textContent = String(sum);
}

async function setupLiveBlocks() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (tab && typeof tab.id === "number") {
      activeTabId = tab.id;
    }
  } catch (_) {}
  await Promise.all([refreshLiveBlocks(), refreshAllTabsBlocks(), refreshPageProtections()]);
  updateLiveActivityBadge();
  setInterval(() => {
    // Don't re-render while user is selecting text
    const sel = window.getSelection && window.getSelection();
    if (sel && sel.toString().length > 0) return;
    refreshLiveBlocks();
    refreshAllTabsBlocks();
    refreshPageProtections();
    updateLiveActivityBadge();
  }, 1500);
}

// Init
(async () => {
  await loadState();
  attachLiveWrites();
  await setupLiveBlocks();
})();