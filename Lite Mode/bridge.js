// bridge.js
"use strict";
(function () {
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

  const DEFAULT_UA =
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 " +
    `(KHTML, like Gecko) Chrome/${detectChromiumMajor()}.0.0.0 Mobile Safari/537.36`;

  function normalizeHostname(d) {
    let host = String(d || "").trim().toLowerCase();
    host = host.replace(/^https?:\/\//, "");
    host = host.split("/")[0];
    host = host.split(":")[0];
    return host;
  }

  function currentHostMatches(hostList) {
    if (!Array.isArray(hostList) || hostList.length === 0) return false;
    const host = (location.hostname || "").toLowerCase();
    if (!host) return false;
    for (const entry of hostList) {
      const h = normalizeHostname(entry);
      if (!h) continue;
      if (host === h || host.endsWith("." + h)) return true;
    }
    return false;
  }

  function send(state) {
    const forcedList = Array.isArray(state.forcedDomains) ? state.forcedDomains : [];
    const excludedList = Array.isArray(state.excludedDomains) ? state.excludedDomains : [];

    const isForced   = currentHostMatches(forcedList);
    const isExcluded = currentHostMatches(excludedList);

    // Force-enable overrides everything (except explicit exclusion is ignored
    // because FORCE_SITE already removed it from excluded in background).
    const effectiveEnabled = isForced || (state.isEnabled === true && !isExcluded);

    window.postMessage(
      {
        __lite_mode__: true,
        isEnabled:  effectiveEnabled,
        userAgent:  (typeof state.userAgent === "string" && state.userAgent.length > 0)
                      ? state.userAgent
                      : DEFAULT_UA,
        saveData:   state.saveData !== false
      },
      "*"
    );
  }

  function readAndSend() {
    chrome.storage.local.get(
      ["isEnabled", "userAgent", "saveData", "forcedDomains", "excludedDomains"],
      (res) => send(res)
    );
  }

  readAndSend();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (
      changes.isEnabled ||
      changes.userAgent ||
      changes.saveData ||
      changes.forcedDomains ||
      changes.excludedDomains
    ) {
      readAndSend();
    }
  });
})();