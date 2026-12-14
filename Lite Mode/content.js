// content.js
"use strict";
(function () {
  // -----------------------------------------------------------------
  // Detect host's real Chromium version so spoofed UA matches engine.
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

  const realUA       = navigator.userAgent;
  const realMaxTouch = navigator.maxTouchPoints;
  const realUAD      = navigator.userAgentData;
  const realPlatform = navigator.platform;

  let enabled   = false;
  let currentUA = DEFAULT_UA;

  function derive(ua) {
    const android  = /Android/.test(ua);
    const ios      = /iPhone|iPad/.test(ua);
    const chromium = /Chrome\/|EdgA\/|OPR\/|Brave\//.test(ua);
    const major    = (ua.match(/Chrome\/(\d+)/) || [])[1] || HOST_MAJOR;
    const brands   = [
      { brand: "Not_A Brand", version: "24" },
      { brand: "Chromium",    version: major }
    ];
    if (/EdgA\//.test(ua))      brands.push({ brand: "Microsoft Edge", version: (ua.match(/EdgA\/(\d+)/) || [])[1] || major });
    else if (/OPR\//.test(ua))  brands.push({ brand: "Opera",          version: (ua.match(/OPR\/(\d+)/) || [])[1] || major });
    else if (/Brave/i.test(ua)) brands.push({ brand: "Brave",          version: major });
    else                        brands.push({ brand: "Google Chrome",  version: major });
    return {
      chromium,
      major,
      brands,
      mobile:   /Mobile/.test(ua),
      platform: android ? "Android" : ios ? "iOS" : "Windows",
      navPlatform: android ? "Linux armv81" : /iPad/.test(ua) ? "iPad" : ios ? "iPhone" : "Win32",
      model:    (ua.match(/Android [\d.]+; ([^)]+)\)/) || [])[1] || "",
      platVer:  android ? `${(ua.match(/Android ([\d.]+)/) || [])[1] || "15"}.0.0` : "10.0.0"
    };
  }

  try {
    Object.defineProperty(navigator, "userAgent", {
      get: () => (enabled ? currentUA : realUA),
      configurable: true
    });
  } catch (_) {}

  try {
    Object.defineProperty(navigator, "maxTouchPoints", {
      get: () => (enabled ? 5 : realMaxTouch),
      configurable: true
    });
  } catch (_) {}

  try {
    Object.defineProperty(navigator, "platform", {
      get: () => (enabled ? derive(currentUA).navPlatform : realPlatform),
      configurable: true
    });
  } catch (_) {}

  try {
    Object.defineProperty(navigator, "userAgentData", {
      get: () => {
        if (!enabled) return realUAD;
        const d = derive(currentUA);
        if (!d.chromium) return undefined;
        const brands = d.brands;
        const full = brands.map((b) => ({ brand: b.brand, version: `${b.version}.0.0.0` }));
        return {
          brands,
          mobile: d.mobile,
          platform: d.platform,
          getHighEntropyValues: async (hints) => {
            const out = { brands, mobile: d.mobile, platform: d.platform };
            const want = new Set(hints || []);
            if (want.has("platformVersion"))   out.platformVersion = d.platVer;
            if (want.has("model"))             out.model = d.model;
            if (want.has("architecture"))      out.architecture = "";
            if (want.has("bitness"))           out.bitness = "";
            if (want.has("wow64"))             out.wow64 = false;
            if (want.has("uaFullVersion"))     out.uaFullVersion = `${d.major}.0.0.0`;
            if (want.has("fullVersionList"))   out.fullVersionList = full;
            if (want.has("formFactors"))       out.formFactors = [d.mobile ? "Mobile" : "Desktop"];
            return out;
          },
          toJSON() { return { brands, mobile: d.mobile, platform: d.platform }; }
        };
      },
      configurable: true
    });
  } catch (_) {}

  try {
    if ("connection" in navigator) {
      const conn = navigator.connection;
      const realSaveData = conn.saveData;
      try {
        Object.defineProperty(conn, "saveData", {
          get: () => (enabled ? true : realSaveData),
          configurable: true
        });
      } catch (_) {
        try {
          Object.defineProperty(Object.getPrototypeOf(conn), "saveData", {
            get: () => (enabled ? true : realSaveData),
            configurable: true
          });
        } catch (__) {}
      }
    } else {
      try {
        Object.defineProperty(navigator, "connection", {
          get: () => ({
            saveData: enabled ? true : false,
            effectiveType: "4g",
            downlink: 10,
            rtt: 50,
            addEventListener: () => {},
            removeEventListener: () => {}
          }),
          configurable: true
        });
      } catch (_) {}
    }
  } catch (_) {}

  try {
    if (!("ontouchstart" in window)) window.ontouchstart = null;
    if (!("ontouchmove"  in window)) window.ontouchmove  = null;
    if (!("ontouchend"   in window)) window.ontouchend   = null;
  } catch (_) {}

  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d || d.__lite_mode__ !== true) return;

    enabled = d.isEnabled === true;
    if (typeof d.userAgent === "string" && d.userAgent.length > 0) {
      currentUA = d.userAgent;
    }
    window.__lite_mode_saveData__ = d.saveData === true;
  });

  try {
    if ("connection" in navigator) {
      const conn = navigator.connection;
      Object.defineProperty(conn, "saveData", {
        get: () => {
          if (enabled && window.__lite_mode_saveData__ === true) return true;
          return false;
        },
        configurable: true
      });
    }
  } catch (_) {}
})();