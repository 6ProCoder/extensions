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
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 " +
    `(KHTML, like Gecko) Chrome/${HOST_MAJOR}.0.0.0 Mobile Safari/537.36`;

  const realUA       = navigator.userAgent;
  const realMaxTouch = navigator.maxTouchPoints;
  const realUAD      = navigator.userAgentData;
  const realPlatform = navigator.platform;
  const realHC       = navigator.hardwareConcurrency || 4;
  const realDM       = navigator.deviceMemory || 4;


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
    Object.defineProperty(navigator, "hardwareConcurrency", {
      get: () => (enabled ? 2 : realHC),
      configurable: true
    });
  } catch (_) {}

  try {
    Object.defineProperty(navigator, "deviceMemory", {
      get: () => (enabled ? 2 : realDM),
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
          get: () => {
            if (window.__lite_mode_saveData__ === true) return true;
            return realSaveData;
          },
          configurable: true
        });
      } catch (_) {
        try {
          Object.defineProperty(Object.getPrototypeOf(conn), "saveData", {
            get: () => {
              if (window.__lite_mode_saveData__ === true) return true;
              return realSaveData;
            },
            configurable: true
          });
        } catch (__) {}
      }
    } else {
      try {
        Object.defineProperty(navigator, "connection", {
          get: () => ({
            saveData: window.__lite_mode_saveData__ === true,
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

    let domObserverStarted = false;

  // -----------------------------------------------------------------
  // Report active JS-level protections back to bridge → background → popup
  // -----------------------------------------------------------------
  let lastReportedStatus = null;
  function reportStatus(force) {
    try {
      const status = {
        webrtc: !!(window.__lite_mode_webrtc_blocked__ === true),
        animations: !!document.getElementById("__lite_no_anim__"),
        dom: domObserverStarted === true && enabled === true
      };
      const key = `${status.webrtc}|${status.animations}|${status.dom}|${enabled}`;
      if (!force && key === lastReportedStatus) return;
      lastReportedStatus = key;
      window.postMessage(
        { __lite_mode_status__: true, enabled, status },
        "*"
      );
    } catch (_) {}
  }

  // Re-send status periodically (in case bridge wasn't ready at first)
  setInterval(() => { try { reportStatus(true); } catch (_) {} }, 2000);

  const ANIM_STYLE_ID = "__lite_no_anim__";
  function applyNoAnimStyle(on) {
    try {
      const existing = document.getElementById(ANIM_STYLE_ID);
      if (on) {
        if (!existing) {
          const st = document.createElement("style");
          st.id = ANIM_STYLE_ID;
          st.textContent = `
            *, *::before, *::after {
              animation-duration: 0.001ms !important;
              animation-iteration-count: 1 !important;
              transition-duration: 0.001ms !important;
              scroll-behavior: auto !important;
            }
          `;
          (document.head || document.documentElement).appendChild(st);
        }
      } else if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
      reportStatus();
    } catch (_) {}
  }

  function applyDomLite(root) {
    if (!enabled || !root || !root.querySelectorAll) return;
    root.querySelectorAll('link[rel="prefetch"], link[rel="preload"], link[rel="dns-prefetch"], link[rel="preconnect"]').forEach((l) => {
      try { l.remove(); } catch (_) {}
    });
    root.querySelectorAll("video[autoplay]").forEach((v) => {
      try { v.autoplay = false; v.pause(); } catch (_) {}
    });
    root.querySelectorAll("img:not([loading])").forEach((img) => {
      try { img.loading = "lazy"; } catch (_) {}
    });
  }

  function startDomLite() {
    if (domObserverStarted) return;
    domObserverStarted = true;
    reportStatus();
    const run = () => {
      applyDomLite(document);
      try {
        new MutationObserver((mutations) => {
          if (!enabled) return;
          for (const m of mutations) {
            for (const node of m.addedNodes) {
              if (node.nodeType !== 1) continue;
              if (node.matches && node.matches('link[rel="prefetch"], link[rel="preload"], link[rel="dns-prefetch"], link[rel="preconnect"]')) {
                try { node.remove(); } catch (_) {}
              } else if (node.tagName === "VIDEO" && node.autoplay) {
                try { node.autoplay = false; node.pause(); } catch (_) {}
              } else if (node.tagName === "IMG" && !node.hasAttribute("loading")) {
                try { node.loading = "lazy"; } catch (_) {}
              }
              applyDomLite(node);
            }
          }
        }).observe(document.documentElement, { childList: true, subtree: true });
      } catch (_) {}
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", run, { once: true });
    } else {
      run();
    }
  }

  // Track whether we applied the override, so we can cleanly undo it
  let webrtcOverrideApplied = false;

  function applyWebRTCBlock(on) {
    try {
      if (on) {
        if (!webrtcOverrideApplied) {
          // Save original descriptors (if any) so we can restore exactly
          try {
            window.__lite_mode_webrtc_orig__ = {
              rtc: Object.getOwnPropertyDescriptor(window, "RTCPeerConnection"),
              wrtc: Object.getOwnPropertyDescriptor(window, "webkitRTCPeerConnection")
            };
          } catch (_) {}

          Object.defineProperty(window, "RTCPeerConnection", {
            get: () => undefined,
            configurable: true
          });
          Object.defineProperty(window, "webkitRTCPeerConnection", {
            get: () => undefined,
            configurable: true
          });
          try {
            if (navigator.mediaDevices) {
              Object.defineProperty(navigator.mediaDevices, "enumerateDevices", {
                value: () => Promise.resolve([]),
                configurable: true
              });
              Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
                value: () => Promise.reject(new DOMException("Blocked by Lite Mode", "NotAllowedError")),
                configurable: true
              });
              Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", {
                value: () => Promise.reject(new DOMException("Blocked by Lite Mode", "NotAllowedError")),
                configurable: true
              });
            }
          } catch (_) {}
          webrtcOverrideApplied = true;
        }
        window.__lite_mode_webrtc_blocked__ = true;
      } else {
        // Only undo if WE applied the override
        if (webrtcOverrideApplied) {
          try {
            const orig = window.__lite_mode_webrtc_orig__ || {};
            if (orig.rtc) {
              Object.defineProperty(window, "RTCPeerConnection", orig.rtc);
            } else {
              try { delete window.RTCPeerConnection; } catch (_) {}
            }
            if (orig.wrtc) {
              Object.defineProperty(window, "webkitRTCPeerConnection", orig.wrtc);
            } else {
              try { delete window.webkitRTCPeerConnection; } catch (_) {}
            }
            try { delete window.__lite_mode_webrtc_orig__; } catch (_) {}
          } catch (_) {}
          try {
            if (navigator.mediaDevices) {
              try { delete navigator.mediaDevices.enumerateDevices; } catch (_) {}
              try { delete navigator.mediaDevices.getUserMedia; } catch (_) {}
              try { delete navigator.mediaDevices.getDisplayMedia; } catch (_) {}
            }
          } catch (_) {}
          webrtcOverrideApplied = false;
        }
        window.__lite_mode_webrtc_blocked__ = false;
      }
      reportStatus();
    } catch (_) {}
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d || d.__lite_mode__ !== true) return;

    enabled = d.isEnabled === true;
    if (typeof d.userAgent === "string" && d.userAgent.length > 0) {
      currentUA = d.userAgent;
    }
    window.__lite_mode_saveData__ = d.saveData === true;

    if (enabled) {
      try {
        if (!("ontouchstart" in window)) window.ontouchstart = null;
        if (!("ontouchmove"  in window)) window.ontouchmove  = null;
        if (!("ontouchend"   in window)) window.ontouchend   = null;
      } catch (_) {}
      startDomLite();
      applyDomLite(document);
    }

    // WebRTC (Anti-IP Leak)
    applyWebRTCBlock(enabled && d.blockWebRTC === true);

    // Kill CSS animations
    applyNoAnimStyle(enabled && d.disableAnimations === true);

    reportStatus();
  });
})();
