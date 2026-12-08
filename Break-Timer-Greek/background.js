// background.js — Break Timer Strict Loop v4.0 (Greek)
// Status in separate popup — closes BEFORE reset so Opera GX doesn't get confused

const ALARM_NAME = "breakTimerTick";
const WEEKLY_ALARM_NAME = "breakTimerWeekly";
const TICK_SEC = 1;
const NON_ACTIVE_TAB_UPDATE_EVERY = 3;
const STATUS_URL_PART = "status.html";
const ENSURE_STATUS_INTERVAL_MS = 5000;
const MILESTONE_WARNING_SEC = 10;
const MILESTONE_TARGETS = [15 * 60, 10 * 60, 5 * 60, 3 * 60];

// FIX (J): buffer weekly log writes — flush every N seconds instead of every tick
const WEEKLY_LOG_FLUSH_INTERVAL_SEC = 10;
let weeklyLogBuffer = 0;
let weeklyLogLastFlush = Date.now();

let hasSiteAccess = true;
let tickCounter = 0;
let statusWindowOpening = false;
let lastEnsureStatusTime = 0;

const DEFAULTS = {
  userInitialWorkTime: 60,
  userWorkTime: 20,
  userBreakTime: 15,
  workTime: 20,
  breakTime: 15,
  workBoostMinutes: 5,
  workBoostLimit: 2,
  workBoostUsed: 0,
  enableSkipBtn: true,
  timeLeft: 60 * 60,
  totalSeconds: 0,
  currentState: "work",
  isStopped: false,
  isUnlocked: false,
  hasSiteAccess: true,
  weeklyLog: {
    weekStart: 0,
    days: {}
  }
};

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────
function isHttpUrl(url) {
  return typeof url === "string" && /^https?:/i.test(url);
}

function getHttpTabs(callback) {
  chrome.tabs.query({}, (tabs) => {
    const filtered = (tabs || []).filter((t) => t && isHttpUrl(t.url) && !t.discarded);
    callback(filtered);
  });
}

function inject(tabId, func, args = []) {
  chrome.scripting.executeScript({
    target: { tabId },
    func,
    args
  }).catch(() => {});
}

function formatPrettyDuration(seconds) {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return m > 0 ? `${h}ω ${m}λ` : `${h}ω`;
  if (m > 0) return s > 0 ? `${m}λ ${s}δ` : `${m}λ`;
  return `${s}δ`;
}

function shouldShowWorkWarning(secondsLeft) {
  if (secondsLeft <= 60) return true;
  return MILESTONE_TARGETS.some(
    (target) => secondsLeft <= target && secondsLeft > target - MILESTONE_WARNING_SEC
  );
}

// FIX (E): track site-access state and propagate to popup/status
function setSiteAccessState(granted) {
  if (hasSiteAccess === granted) return;
  hasSiteAccess = granted;
  chrome.storage.local.set({ hasSiteAccess: granted });
  chrome.runtime.sendMessage({ action: "siteAccessChanged", granted }).catch(() => {});
}

// ─────────────────────────────────────────────────────────────
// STATUS WINDOW — CHECK BEFORE OPENING
// ─────────────────────────────────────────────────────────────
function openStatusTab() {
  if (statusWindowOpening) return;

  statusWindowOpening = true;
  const statusUrl = chrome.runtime.getURL(STATUS_URL_PART);

  chrome.windows.getAll({ populate: true }, (windows) => {
    for (const win of windows) {
      if (win.type !== "popup") continue;
      for (const tab of win.tabs || []) {
        if (tab.url && tab.url.startsWith(statusUrl)) {
          statusWindowOpening = false;
          return;
        }
      }
    }

    chrome.windows.create(
      {
        url: statusUrl,
        type: "popup",
        width: 420,
        height: 620,
        focused: false,
        top: 50,
        left: 50
      },
      () => {
        statusWindowOpening = false;
      }
    );
  });
}

function ensureStatusTab() {
  const now = Date.now();
  if (now - lastEnsureStatusTime < ENSURE_STATUS_INTERVAL_MS) return;
  lastEnsureStatusTime = now;
  if (statusWindowOpening) return;

  const statusUrl = chrome.runtime.getURL(STATUS_URL_PART);
  chrome.windows.getAll({ populate: true }, (windows) => {
    for (const win of windows) {
      if (win.type !== "popup") continue;
      for (const tab of win.tabs || []) {
        if (tab.url && tab.url.startsWith(statusUrl)) {
          return;
        }
      }
    }
    openStatusTab();
  });
}

function ensureStatusTabForce() {
  lastEnsureStatusTime = 0;
  ensureStatusTab();
}

// ─────────────────────────────────────────────────────────────
// CLOSE STATUS WINDOW BEFORE RELOAD
// ─────────────────────────────────────────────────────────────
function closeStatusWindowThenReload() {
  flushWeeklyLog();
  const statusUrl = chrome.runtime.getURL(STATUS_URL_PART);

  chrome.windows.getAll({ populate: true }, (windows) => {
    const toClose = [];
    for (const win of windows) {
      if (win.type !== "popup") continue;
      for (const tab of win.tabs || []) {
        if (tab.url && tab.url.startsWith(statusUrl)) {
          toClose.push(win.id);
          break;
        }
      }
    }

    if (toClose.length === 0) {
      chrome.runtime.reload();
      return;
    }

    let closed = 0;
    for (const winId of toClose) {
      chrome.windows.remove(winId, () => {
        closed++;
        if (closed === toClose.length) {
          setTimeout(() => chrome.runtime.reload(), 300);
        }
      });
    }
  });
}

// ─────────────────────────────────────────────────────────────
// WEEKLY LOG (with buffering — FIX J)
// ─────────────────────────────────────────────────────────────
function todayKey() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function bufferWeeklyLog(seconds) {
  weeklyLogBuffer += seconds;
  const now = Date.now();
  if (now - weeklyLogLastFlush >= WEEKLY_LOG_FLUSH_INTERVAL_SEC * 1000) {
    flushWeeklyLog();
  }
}

function flushWeeklyLog() {
  if (weeklyLogBuffer <= 0) {
    weeklyLogLastFlush = Date.now();
    return;
  }
  const toAdd = weeklyLogBuffer;
  weeklyLogBuffer = 0;
  weeklyLogLastFlush = Date.now();

  chrome.storage.local.get(["weeklyLog"], (res) => {
    const log = res.weeklyLog || { weekStart: Date.now(), days: {} };
    const key = todayKey();
    log.days[key] = (log.days[key] || 0) + toAdd;
    chrome.storage.local.set({ weeklyLog: log });
  });
}

function resetWeeklyLog() {
  weeklyLogBuffer = 0;
  weeklyLogLastFlush = Date.now();
  chrome.storage.local.set({
    weeklyLog: { weekStart: Date.now(), days: {} }
  });
}

// ─────────────────────────────────────────────────────────────
// TAB UPDATED
// ─────────────────────────────────────────────────────────────
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !isHttpUrl(tab.url)) return;

  chrome.storage.local.get(
    [
      "currentState", "timeLeft", "breakTime", "totalSeconds", "userCustomMessage",
      "workBoostMinutes", "workBoostLimit", "workBoostUsed", "enableSkipBtn"
    ],
    (res) => {
      if (res.currentState !== "break" || !(res.timeLeft > 0)) return;
      const customMsg = res.userCustomMessage || "";
      const boostMin = Math.max(1, res.workBoostMinutes ?? 5);
      const boostLimit = Math.max(0, res.workBoostLimit ?? 2);
      const boostUsed = res.workBoostUsed || 0;
      const canAddWork = boostLimit > 0 && boostUsed < boostLimit;
      const skipEnabled = res.enableSkipBtn !== false;

      applyBlackoutToTab(tabId, res.timeLeft, res.totalSeconds || 0, customMsg, boostMin, canAddWork);

      const totalBreak = (res.breakTime || 15) * 60;
      const shouldShowSkip = skipEnabled && res.timeLeft <= totalBreak * 0.40;
      inject(tabId, (showSkip) => {
        const b = document.getElementById("chrome-break-skip-btn");
        if (b) b.style.display = showSkip ? "inline-block" : "none";
      }, [shouldShowSkip]);
    }
  );
});

// ─────────────────────────────────────────────────────────────
// INSTALL / STARTUP
// ─────────────────────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(["userWorkTime"], (data) => {
    if (!data.userWorkTime) {
      chrome.storage.local.set(DEFAULTS, () => {
        startTimer();
        scheduleWeeklyReset();
        setTimeout(() => ensureStatusTabForce(), 1000);
      });
    } else {
      startTimer();
      scheduleWeeklyReset();
      setTimeout(() => ensureStatusTabForce(), 1000);
    }
  });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get(
    ["userInitialWorkTime", "userWorkTime", "userBreakTime"],
    (res) => {
      const initMin = res.userInitialWorkTime || 60;
      const wMin = res.userWorkTime || 20;
      const bMin = res.userBreakTime || 15;
      chrome.storage.local.set(
        {
          totalSeconds: 0, isStopped: false, currentState: "work",
          timeLeft: initMin * 60, workTime: wMin, breakTime: bMin, workBoostUsed: 0
        },
        () => {
          startTimer();
          ensureStatusTabForce();
          scheduleWeeklyReset();
        }
      );
    }
  );
});

// ─────────────────────────────────────────────────────────────
// MESSAGES
// ─────────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message) => {
  if (message.action === "startTimer") {
    startTimer();
    ensureStatusTabForce();
  } else if (message.action === "stopTimer") {
    stopTimer();
  } else if (message.action === "skipBreak") {
    chrome.storage.local.get(["workTime"], (res) => {
      const w = res.workTime || 20;
      // FIX (F): clear any preview overlay before switching state
      removePreviewFromAllTabs();
      removeBlackoutAndWarningFromAllTabs();
      chrome.storage.local.set(
        { currentState: "work", timeLeft: w * 60 },
        () => sendMessageToPopup(w * 60, "work", false)
      );
    });
  } else if (message.action === "addWorkTimeFromBreak") {
    chrome.storage.local.get(
      ["currentState", "workBoostMinutes", "workBoostLimit", "workBoostUsed"],
      (res) => {
        if (res.currentState !== "break") return;
        const boostMin = Math.max(1, res.workBoostMinutes ?? 5);
        const boostLimit = Math.max(0, res.workBoostLimit ?? 2);
        const boostUsed = res.workBoostUsed || 0;
        if (boostLimit <= 0 || boostUsed >= boostLimit) return;

        const nextUsed = boostUsed + 1;
        const workSeconds = boostMin * 60;

        // FIX (F): clear preview overlay too
        removePreviewFromAllTabs();
        removeBlackoutAndWarningFromAllTabs();
        chrome.storage.local.set(
          { currentState: "work", timeLeft: workSeconds, workBoostUsed: nextUsed },
          () => sendMessageToPopup(workSeconds, "work", false)
        );
      }
    );
  } else if (message.action === "previewBlackout") {
    // FIX (F): ensure only ONE preview overlay exists — remove previous first
    removePreviewFromAllTabs();
    chrome.storage.local.get(["timeLeft", "breakTime", "totalSeconds", "userCustomMessage"], (res) => {
      const previewMsg = message.customMessage !== undefined ? message.customMessage : (res.userCustomMessage || "");
      const previewSeconds = res.currentState === "break" && res.timeLeft > 0 ? res.timeLeft : ((res.breakTime || 15) * 60);
      const totalPretty = formatPrettyDuration(res.totalSeconds || 0);
      const mins = Math.floor(previewSeconds / 60);
      const secs = previewSeconds % 60;
      const timeStr = `${mins}:${secs < 10 ? "0" : ""}${secs}`;

      getHttpTabs((tabs) => {
        for (const tab of tabs) {
          inject(tab.id, (tStr, totStr, msgText) => {
            const existing = document.getElementById("chrome-break-overlay");
            if (existing) existing.remove();
            const existingPreview = document.getElementById("chrome-break-preview-overlay");
            if (existingPreview) existingPreview.remove();

            const overlay = document.createElement("div");
            overlay.id = "chrome-break-preview-overlay";
            Object.assign(overlay.style, {
              position: "fixed", top: "0", left: "0", width: "100vw", height: "100vh",
              backgroundColor: "black", zIndex: "99999998", pointerEvents: "all"
            });

            const text = document.createElement("div");
            Object.assign(text.style, {
              color: "white", fontFamily: "Arial, sans-serif", fontSize: "32px",
              position: "absolute", top: "50%", left: "50%",
              transform: "translate(-50%, -50%)", textAlign: "center"
            });

            const defaultMessage = `Τα μάτια και ο εγκέφαλός σου χρειάζονται σκοτάδι.<br><strong style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; font-weight: bold !important; color: #ffffff !important;">Σήκω τώρα, πιες λίγο νερό και κοίταξε μακριά</strong> <br> από την οθόνη για να προλάβεις τη ζαλάδα.`;
            const displayMessage = msgText || defaultMessage;

            text.innerHTML = `
              <div style="all: initial !important; display: block !important; width: 750px !important; max-width: 95vw !important; margin: 0 auto !important; text-align: center !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; line-height: 1.6 !important; color: #dfe6e9 !important;">
                <span style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 16px !important; font-weight: bold !important; color: #e67e22 !important; display: block !important; margin-bottom: 10px !important; text-align: center !important;">ΛΕΙΤΟΥΡΓΙΑ ΠΡΟΕΠΙΣΚΟΠΗΣΗΣ</span>
                <span style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 34px !important; font-weight: bold !important; color: #2ecc71 !important; display: block !important; margin-bottom: 20px !important; text-align: center !important;">Ώρα για διάλειμμα! ⏳</span>
                <span style="all: initial !important; display: block !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; color: #dfe6e9 !important; margin-bottom: 30px !important; padding: 0 15px !important; letter-spacing: 0.5px !important; line-height: 1.6 !important; text-align: center !important;">${displayMessage}</span>
                <span id="chrome-break-timer" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 30px !important; font-weight: bold !important; color: #f1c40f !important; display: block !important; margin-top: 20px !important; text-align: center !important;">Υπολειπόμενος χρόνος: ${tStr}</span>
                <span id="chrome-break-total-time" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 20px !important; color: #b2bec3 !important; display: block !important; margin-top: 8px !important; text-align: center !important;">Συνολικός χρόνος: ${totStr}</span>
                <div style="margin-top: 30px;">
                  <button id="chrome-break-preview-close-btn" style="padding: 12px 32px; font-size: 20px; font-weight: bold; color: white; background-color: #e74c3c; border: none; border-radius: 6px; cursor: pointer; pointer-events: all;">Κλείσιμο Προεπισκόπησης</button>
                </div>
              </div>
            `;

            overlay.appendChild(text);
            document.body.appendChild(overlay);

            document.getElementById("chrome-break-preview-close-btn").addEventListener("click", () => {
              const o = document.getElementById("chrome-break-preview-overlay");
              if (o) o.remove();
            });
          }, [timeStr, totalPretty, previewMsg]);
        }
      });
    });
  } else if (message.action === "openStatusTab") {
    ensureStatusTabForce();
  }
});

// ─────────────────────────────────────────────────────────────
// HOTKEYS
// ─────────────────────────────────────────────────────────────
chrome.commands.onCommand.addListener((command) => {
  if (command === "reset-extension") {
    closeStatusWindowThenReload();
  } else if (command === "open-status") {
    const statusUrl = chrome.runtime.getURL(STATUS_URL_PART);
    chrome.windows.getAll({ populate: true }, (windows) => {
      for (const win of windows) {
        if (win.type !== "popup") continue;
        for (const tab of win.tabs || []) {
          if (tab.url && tab.url.startsWith(statusUrl)) {
            chrome.windows.update(win.id, { focused: true });
            return;
          }
        }
      }
      ensureStatusTabForce();
    });
  }
});

// ─────────────────────────────────────────────────────────────
// ALARMS
// ─────────────────────────────────────────────────────────────
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) tick();
  else if (alarm.name === WEEKLY_ALARM_NAME) resetWeeklyLog();
});

function startTimer() {
  chrome.alarms.clear(ALARM_NAME);
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: TICK_SEC / 60 });
  tick();
}

function stopTimer() {
  chrome.alarms.clear(ALARM_NAME);
  flushWeeklyLog();
  chrome.storage.local.set({ isStopped: true, timeLeft: 0 }, () => {
    removePreviewFromAllTabs();
    removeBlackoutAndWarningFromAllTabs();
    sendMessageToPopup(0, "work", true);
  });
}

function scheduleWeeklyReset() {
  chrome.alarms.clear(WEEKLY_ALARM_NAME);
  chrome.alarms.create(WEEKLY_ALARM_NAME, { periodInMinutes: 10080 });
}

// ─────────────────────────────────────────────────────────────
// TICK
// ─────────────────────────────────────────────────────────────
function tick() {
  tickCounter++;
  ensureStatusTab();

  chrome.storage.local.get(
    ["timeLeft", "currentState", "workTime", "breakTime", "isStopped", "skipOnMedia", "enableSkipBtn", "totalSeconds"],
    (res) => {
      if (res.isStopped) return;
      if (!hasSiteAccess) return;

      let totalSecs = (res.totalSeconds || 0) + 1;
      const totalPretty = formatPrettyDuration(totalSecs);

      const timeLeft = res.timeLeft ?? 60 * 60;
      const currentState = res.currentState || "work";
      const breakTime = res.breakTime || 15;
      const workTime = res.workTime || 20;
      const skipEnabled = res.enableSkipBtn !== false;
      let currentLeft = timeLeft - 1;

      // FIX (J): buffered instead of immediate write every tick
      bufferWeeklyLog(1);

      if (currentLeft <= 0) {
        if (currentState === "work") {
          if (res.skipOnMedia === true) {
            chrome.tabs.query({ audible: true }, (tabs) => {
              if (tabs && tabs.length > 0) {
                chrome.storage.local.set({ timeLeft: 1, totalSeconds: totalSecs });
                sendMessageToPopup(1, "work", false);
                updateWarningOnAllTabs(1, totalPretty);
              } else {
                chrome.storage.local.set({ totalSeconds: totalSecs }, () => {
                  goToBreak(breakTime * 60);
                });
              }
            });
          } else {
            pauseAllMedia();
            chrome.storage.local.set({ totalSeconds: totalSecs }, () => {
              goToBreak(breakTime * 60);
            });
          }
        } else {
          // FIX (F): clear preview overlay too when break ends naturally
          removePreviewFromAllTabs();
          removeBlackoutAndWarningFromAllTabs();
          chrome.storage.local.set(
            { currentState: "work", timeLeft: workTime * 60, totalSeconds: totalSecs },
            () => sendMessageToPopup(workTime * 60, "work", false)
          );
        }
        return;
      }

      chrome.storage.local.set({ timeLeft: currentLeft, totalSeconds: totalSecs });
      sendMessageToPopup(currentLeft, currentState, false);

      if (currentState === "work") {
        if (shouldShowWorkWarning(currentLeft)) {
          updateWarningOnAllTabs(currentLeft, totalPretty);
        } else {
          removeWarningFromAllTabs();
        }
      } else if (currentState === "break") {
        const totalBreakSeconds = breakTime * 60;
        const showSkip = skipEnabled && currentLeft <= totalBreakSeconds * 0.40;
        const doAll = tickCounter % NON_ACTIVE_TAB_UPDATE_EVERY === 0;
        updateBlackoutTimerOnAllTabs(currentLeft, showSkip, totalPretty, doAll);
      }
    }
  );
}

// ─────────────────────────────────────────────────────────────
// MEDIA PAUSE
// ─────────────────────────────────────────────────────────────
function pauseAllMedia() {
  chrome.tabs.query({ audible: true }, (tabs) => {
    for (const tab of tabs) {
      if (!isHttpUrl(tab.url)) continue;
      inject(tab.id, () => {
        document.querySelectorAll("video, audio").forEach((m) => {
          if (!m.paused) m.pause();
        });
      });
    }
  });
}

// ─────────────────────────────────────────────────────────────
// POPUP MESSAGE
// ─────────────────────────────────────────────────────────────
function sendMessageToPopup(timeLeft, currentState, isStopped) {
  chrome.storage.local.get(["totalSeconds"], (res) => {
    chrome.runtime.sendMessage({
      action: "tick", timeLeft, currentState, isStopped, totalSeconds: res.totalSeconds || 0
    }).catch(() => {});
  });
}

// ─────────────────────────────────────────────────────────────
// WARNING
// ─────────────────────────────────────────────────────────────
function updateWarningOnAllTabs(secondsLeft, totalPretty) {
  const leftPretty = formatPrettyDuration(secondsLeft);
  getHttpTabs((tabs) => {
    for (const tab of tabs) {
      inject(tab.id, (leftStr, totalStr) => {
        let w = document.getElementById("chrome-break-warning");
        if (!w) {
          w = document.createElement("div");
          w.id = "chrome-break-warning";
          Object.assign(w.style, {
            position: "fixed", bottom: "20px", right: "20px",
            backgroundColor: "#e74c3c", color: "white", padding: "12px 20px",
            borderRadius: "8px", fontFamily: "Arial, sans-serif", fontSize: "14px",
            fontWeight: "bold", zIndex: "999999999",
            boxShadow: "0 4px 12px rgba(0,0,0,0.15)", pointerEvents: "none"
          });
          document.body.appendChild(w);
        }
        w.innerText = `⚠️ Διάλειμμα σε: ${leftStr} | Συνολικός χρόνος: ${totalStr}`;
      }, [leftPretty, totalPretty]);
    }
  });
}

function removeWarningFromAllTabs() {
  getHttpTabs((tabs) => {
    for (const tab of tabs) {
      inject(tab.id, () => {
        const w = document.getElementById("chrome-break-warning");
        if (w) w.remove();
      });
    }
  });
}

// ─────────────────────────────────────────────────────────────
// BLACKOUT
// ─────────────────────────────────────────────────────────────
function goToBreak(breakDuration) {
  // FIX (F): clear any active preview before showing real blackout
  removePreviewFromAllTabs();
  chrome.storage.local.set({ currentState: "break", timeLeft: breakDuration }, () => {
    removeWarningFromAllTabs();
    applyBlackoutToAllTabs(breakDuration);
    sendMessageToPopup(breakDuration, "break", false);
  });
}

function applyBlackoutToAllTabs(initialSeconds) {
  chrome.storage.local.get(
    ["totalSeconds", "userCustomMessage", "workBoostMinutes", "workBoostLimit", "workBoostUsed"],
    (res) => {
      const totalPretty = formatPrettyDuration(res.totalSeconds || 0);
      const customMsg = res.userCustomMessage || "";
      const boostMin = Math.max(1, res.workBoostMinutes ?? 5);
      const boostLimit = Math.max(0, res.workBoostLimit ?? 2);
      const boostUsed = res.workBoostUsed || 0;
      const canAddWork = boostLimit > 0 && boostUsed < boostLimit;

      getHttpTabs((tabs) => {
        for (const tab of tabs) {
          applyBlackoutToTab(tab.id, initialSeconds, totalPretty, customMsg, boostMin, canAddWork);
        }
      });
    }
  );
}

function applyBlackoutToTab(tabId, initialSeconds, totalPretty, customMsg, boostMin = 5, canAddWork = false) {
  const mins = Math.floor(initialSeconds / 60);
  const secs = initialSeconds % 60;
  const formattedTime = `${mins}:${secs < 10 ? "0" : ""}${secs}`;

  inject(tabId, (timeStr, totalStr, userMessage, boostMinutesVal, showBoostBtn) => {
    if (document.getElementById("chrome-break-overlay")) return;

    const overlay = document.createElement("div");
    overlay.id = "chrome-break-overlay";
    Object.assign(overlay.style, {
      position: "fixed", top: "0", left: "0", width: "100vw", height: "100vh",
      backgroundColor: "black", zIndex: "99999998", pointerEvents: "all"
    });

    const text = document.createElement("div");
    Object.assign(text.style, {
      color: "white", fontFamily: "Arial, sans-serif", fontSize: "32px",
      position: "absolute", top: "50%", left: "50%",
      transform: "translate(-50%, -50%)", textAlign: "center"
    });

    const defaultMessage = `Τα μάτια και ο εγκέφαλός σου χρειάζονται σκοτάδι.<br><strong style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; font-weight: bold !important; color: #ffffff !important;">Σήκω τώρα, πιες λίγο νερό και κοίταξε μακριά</strong> <br> από την οθόνη για να προλάβεις τη ζαλάδα.`;
    const displayMessage = userMessage || defaultMessage;

    text.innerHTML = `
      <div style="all: initial !important; display: block !important; width: 750px !important; max-width: 95vw !important; margin: 0 auto !important; text-align: center !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; line-height: 1.6 !important; color: #dfe6e9 !important;">
        <span style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 34px !important; font-weight: bold !important; color: #2ecc71 !important; display: block !important; margin-bottom: 20px !important; text-align: center !important;">Ώρα για διάλειμμα! ⏳</span>
        <span style="all: initial !important; display: block !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; color: #dfe6e9 !important; margin-bottom: 30px !important; padding: 0 15px !important; letter-spacing: 0.5px !important; line-height: 1.6 !important; text-align: center !important;">${displayMessage}</span>
        <span id="chrome-break-timer" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 30px !important; font-weight: bold !important; color: #f1c40f !important; display: block !important; margin-top: 20px !important; text-align: center !important;">Υπολειπόμενος χρόνος: ${timeStr}</span>
        <span id="chrome-break-total-time" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 20px !important; color: #b2bec3 !important; display: block !important; margin-top: 8px !important; text-align: center !important;">Συνολικός χρόνος: ${totalStr}</span>
        <div style="margin-top: 30px; display: flex; justify-content: center; gap: 16px; flex-wrap: wrap;">
          <button id="chrome-break-work-btn" style="display: ${showBoostBtn ? "inline-block" : "none"}; padding: 12px 28px; font-size: 20px; font-weight: bold; color: white; background-color: #3498db; border: none; border-radius: 6px; cursor: pointer; transition: 0.2s; pointer-events: all;">+${boostMinutesVal}λ Εργασίας</button>
          <button id="chrome-break-skip-btn" style="display: none; padding: 12px 35px; font-size: 20px; font-weight: bold; color: white; background-color: #2ecc71; border: none; border-radius: 6px; cursor: pointer; transition: 0.2s; pointer-events: all;">Παράκαμψη Διαλείμματος</button>
        </div>
      </div>
    `;

    overlay.appendChild(text);
    document.body.appendChild(overlay);

    document.getElementById("chrome-break-work-btn").addEventListener("click", () => {
      chrome.runtime.sendMessage({ action: "addWorkTimeFromBreak" });
    });

    document.getElementById("chrome-break-skip-btn").addEventListener("click", () => {
      chrome.runtime.sendMessage({ action: "skipBreak" });
    });
  }, [formattedTime, totalPretty, customMsg, boostMin, canAddWork]);
}

function updateBlackoutTimerOnAllTabs(secondsLeft, showSkip, totalPretty, doAll) {
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formattedTime = `${mins}:${secs < 10 ? "0" : ""}${secs}`;

  chrome.tabs.query({ active: true, currentWindow: true }, (activeTabs) => {
    const activeId = activeTabs[0]?.id;
    getHttpTabs((tabs) => {
      for (const tab of tabs) {
        if (tab.id !== activeId && !doAll) continue;
        inject(tab.id, (timeStr, shouldShow, totalStr) => {
          const t = document.getElementById("chrome-break-timer");
          if (t) t.innerHTML = `Υπολειπόμενος χρόνος: ${timeStr}`;
          const tot = document.getElementById("chrome-break-total-time");
          if (tot) tot.innerHTML = `Συνολικός χρόνος: ${totalStr}`;
          const b = document.getElementById("chrome-break-skip-btn");
          if (b) b.style.display = shouldShow ? "inline-block" : "none";
        }, [formattedTime, showSkip, totalPretty]);
      }
    });
  });
}

function removeBlackoutAndWarningFromAllTabs() {
  getHttpTabs((tabs) => {
    for (const tab of tabs) {
      inject(tab.id, () => {
        const o = document.getElementById("chrome-break-overlay");
        if (o) o.remove();
        const w = document.getElementById("chrome-break-warning");
        if (w) w.remove();
      });
    }
  });
}

// FIX (F): dedicated preview cleanup — separate from blackout to avoid removing both
function removePreviewFromAllTabs() {
  getHttpTabs((tabs) => {
    for (const tab of tabs) {
      inject(tab.id, () => {
        const p = document.getElementById("chrome-break-preview-overlay");
        if (p) p.remove();
      });
    }
  });
}

// ─────────────────────────────────────────────────────────────
// BreakGuard: site-access guard (FIX E)
// ─────────────────────────────────────────────────────────────
const SITE_ORIGINS = ["http://*/*", "https://*/*"];
function refreshSiteAccess() {
  chrome.permissions.contains({ origins: SITE_ORIGINS }, (granted) => {
    void chrome.runtime.lastError;
    setSiteAccessState(!!granted);
  });
}
refreshSiteAccess();
setInterval(refreshSiteAccess, 5000);
chrome.permissions.onRemoved.addListener(refreshSiteAccess);
chrome.permissions.onAdded.addListener(refreshSiteAccess);