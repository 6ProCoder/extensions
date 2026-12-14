// inpage_player.js
// Runs at document_start in MAIN world on all www.youtube.com pages.
//
// 🎯 v2.1.0 architecture:
//   - Do NOT stop the page, do NOT replace the DOM, do NOT create iframes.
//   - ONLY inject the youtube_lite.css stylesheet when Lite Mode is ON.
//   - The native player keeps working perfectly → video is always visible,
//     PiP works, and Google Watch History records 100% automatically.
"use strict";
(function () {
  const STYLE_ID = "__pure_lite_yt_styles__";
  const LITE_CSS_URL = (typeof chrome !== "undefined" && chrome.runtime &&
                       chrome.runtime.getURL)
    ? chrome.runtime.getURL("youtube_lite.css")
    : "";

  let settings = { isEnabled: false };
  let resolved = false;
  let applied = false;

  // -----------------------------------------------------------------
  // Inject <link rel="stylesheet"> into <head> as early as possible
  // -----------------------------------------------------------------
  function injectLiteCss() {
    if (applied) return;
    applied = true;

    if (!LITE_CSS_URL) return;

    function doInject() {
      if (document.getElementById(STYLE_ID)) return;

      // Extra safety: ensure <head> exists
      let head = document.head;
      if (!head) {
        head = document.documentElement.querySelector("head");
      }
      if (!head) {
        // Create head if the browser hasn't yet
        head = document.createElement("head");
        if (document.documentElement.firstChild) {
          document.documentElement.insertBefore(
            head, document.documentElement.firstChild
          );
        } else {
          document.documentElement.appendChild(head);
        }
      }

      const link = document.createElement("link");
      link.id = STYLE_ID;
      link.rel = "stylesheet";
      link.type = "text/css";
      link.href = LITE_CSS_URL;
      head.appendChild(link);
    }

    if (document.documentElement) {
      doInject();
    } else {
      // documentElement might not exist yet at document_start on some pages
      const obs = new MutationObserver(() => {
        if (document.documentElement) {
          obs.disconnect();
          doInject();
        }
      });
      obs.observe(document, { childList: true, subtree: true });
    }
  }

  // -----------------------------------------------------------------
  // Remove the stylesheet (when Lite Mode turns off)
  // -----------------------------------------------------------------
  function removeLiteCss() {
    const link = document.getElementById(STYLE_ID);
    if (link && link.parentNode) {
      link.parentNode.removeChild(link);
    }
    applied = false;
  }

  // -----------------------------------------------------------------
  // React to settings coming from bridge.js
  // -----------------------------------------------------------------
  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d || d.__pure_lite_settings__ !== true) return;
    if (!d.settings || typeof d.settings !== "object") return;

    settings = Object.assign({}, settings, d.settings);
    resolved = true;

    if (settings.isEnabled === true) {
      injectLiteCss();
    } else {
      removeLiteCss();
    }
  });

  // -----------------------------------------------------------------
  // Fail-safe: if bridge.js never posts, do nothing (native YouTube).
  // -----------------------------------------------------------------
  setTimeout(() => {
    if (!resolved) {
      resolved = true;
      // Leave YouTube native — no stripping.
    }
  }, 800);
})();