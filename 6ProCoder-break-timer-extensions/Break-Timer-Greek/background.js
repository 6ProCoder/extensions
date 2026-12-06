// background.js — Break Timer Strict Loop v3.3
// Status σε ξεχωριστό popup — κλείνει ΠΡΙΝ το reset για να μην μπερδεύεται ο Opera GX

const ALARM_NAME = "breakTimerTick";
const WEEKLY_ALARM_NAME = "breakTimerWeekly";
const TICK_SEC = 1;
const NON_ACTIVE_TAB_UPDATE_EVERY = 3;
const STATUS_URL_PART = "status.html";
const ENSURE_STATUS_INTERVAL_MS = 5000;

let hasSiteAccess = true;
let tickCounter = 0;
let statusTabId = null;
let statusWindowId = null;
let statusWindowOpening = false;
let lastEnsureStatusTime = 0;

const DEFAULTS = {
  userInitialWorkTime: 60,
  userWorkTime: 20,
  userBreakTime: 15,
  workTime: 20,
  breakTime: 15,
  timeLeft: 60 * 60,
  totalSeconds: 0,
  currentState: "work",
  isStopped: false,
  isUnlocked: false,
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

// ─────────────────────────────────────────────────────────────
// STATUS WINDOW — ΕΛΕΓΧΟΣ ΠΡΙΝ ΤΟ ΑΝΟΙΓΜΑ
// ─────────────────────────────────────────────────────────────
function openStatusTab() {
  if (statusWindowOpening) {
    console.log("[Status] openStatusTab: ήδη σε άνοιγμα — skip");
    return;
  }

  statusWindowOpening = true;
  const statusUrl = chrome.runtime.getURL(STATUS_URL_PART);

  chrome.windows.getAll({ populate: true }, (windows) => {
    for (const win of windows) {
      if (win.type !== "popup") continue;
      for (const tab of win.tabs || []) {
        if (tab.url && tab.url.startsWith(statusUrl)) {
          statusWindowId = win.id;
          statusTabId = tab.id;
          statusWindowOpening = false;
          console.log("[Status] Υπάρχει ήδη (window id=" + win.id + ") — skip create");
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
      (win) => {
        if (win) {
          statusWindowId = win.id;
          statusTabId = win.tabs?.[0]?.id;
          console.log("[Status] Άνοιξε νέο popup window id=" + win.id);
        }
        statusWindowOpening = false;
      }
    );
  });
}

function ensureStatusTab() {
  const now = Date.now();
  if (now - lastEnsureStatusTime < ENSURE_STATUS_INTERVAL_MS) {
    return;
  }
  lastEnsureStatusTime = now;

  if (statusWindowOpening) return;

  const statusUrl = chrome.runtime.getURL(STATUS_URL_PART);
  chrome.windows.getAll({ populate: true }, (windows) => {
    for (const win of windows) {
      if (win.type !== "popup") continue;
      for (const tab of win.tabs || []) {
        if (tab.url && tab.url.startsWith(statusUrl)) {
          statusWindowId = win.id;
          statusTabId = tab.id;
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
// ΚΛΕΙΣΙΜΟ STATUS WINDOW ΠΡΙΝ ΤΟ RELOAD
// ─────────────────────────────────────────────────────────────
function closeStatusWindowThenReload() {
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
      console.log("[Reset] Δεν υπάρχει status window — reload");
      chrome.runtime.reload();
      return;
    }

    let closed = 0;
    for (const winId of toClose) {
      chrome.windows.remove(winId, () => {
        closed++;
        console.log(`[Reset] Έκλεισα window ${winId} (${closed}/${toClose.length})`);
        if (closed === toClose.length) {
          console.log("[Reset] Όλα έκλεισαν — reload σε 300ms");
          setTimeout(() => chrome.runtime.reload(), 300);
        }
      });
    }
  });
}

// ─────────────────────────────────────────────────────────────
// WEEKLY LOG
// ─────────────────────────────────────────────────────────────
function todayKey() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function addWeeklyLog(seconds) {
  chrome.storage.local.get(["weeklyLog"], (res) => {
    const log = res.weeklyLog || { weekStart: Date.now(), days: {} };
    const key = todayKey();
    log.days[key] = (log.days[key] || 0) + seconds;
    chrome.storage.local.set({ weeklyLog: log });
  });
}

function resetWeeklyLog() {
  chrome.storage.local.set({
    weeklyLog: { weekStart: Date.now(), days: {} }
  });
  console.log("[Break Timer] Weekly log reset");
}

// ─────────────────────────────────────────────────────────────
// TAB UPDATED
// ─────────────────────────────────────────────────────────────
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !isHttpUrl(tab.url)) return;

  chrome.storage.local.get(
    ["currentState", "timeLeft", "breakTime", "totalSeconds", "userCustomMessage"],
    (res) => {
      if (res.currentState !== "break" || !(res.timeLeft > 0)) return;
      const customMsg = res.userCustomMessage || "";
      applyBlackoutToTab(tabId, res.timeLeft, res.totalSeconds || 0, customMsg);

      const totalBreak = (res.breakTime || 15) * 60;
      if (res.timeLeft <= totalBreak * 0.40) {
        inject(tabId, () => {
          const b = document.getElementById("chrome-break-skip-btn");
          if (b) b.style.display = "inline-block";
        });
      }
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
          totalSeconds: 0,
          isStopped: false,
          currentState: "work",
          timeLeft: initMin * 60,
          workTime: wMin,
          breakTime: bMin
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
      removeBlackoutAndWarningFromAllTabs();
      chrome.storage.local.set(
        { currentState: "work", timeLeft: w * 60 },
        () => sendMessageToPopup(w * 60, "work", false)
      );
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
  chrome.storage.local.set({ isStopped: true, timeLeft: 0 }, () => {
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
    ["timeLeft", "currentState", "workTime", "breakTime", "isStopped", "skipOnMedia", "totalSeconds"],
    (res) => {
      if (res.isStopped) return;
      if (!hasSiteAccess) return;

      let totalSecs = (res.totalSeconds || 0) + 1;
      const totalMinutes = Math.floor(totalSecs / 60);

      const timeLeft = res.timeLeft ?? 60 * 60;
      const currentState = res.currentState || "work";
      const breakTime = res.breakTime || 15;
      const workTime = res.workTime || 20;
      let currentLeft = timeLeft - 1;

      addWeeklyLog(1);

      if (currentLeft <= 0) {
        if (currentState === "work") {
          if (res.skipOnMedia === true) {
            chrome.tabs.query({ audible: true }, (tabs) => {
              if (tabs && tabs.length > 0) {
                chrome.storage.local.set({ timeLeft: 1, totalSeconds: totalSecs });
                sendMessageToPopup(1, "work", false);
                updateWarningOnAllTabs(1, totalMinutes);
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
        if (currentLeft <= 60) updateWarningOnAllTabs(currentLeft, totalMinutes);
        else removeWarningFromAllTabs();
      } else if (currentState === "break") {
        const totalBreakSeconds = breakTime * 60;
        const showSkip = currentLeft <= totalBreakSeconds * 0.40;
        const doAll = tickCounter % NON_ACTIVE_TAB_UPDATE_EVERY === 0;
        updateBlackoutTimerOnAllTabs(currentLeft, showSkip, totalSecs, doAll);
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
    chrome.runtime
      .sendMessage({
        action: "tick",
        timeLeft,
        currentState,
        isStopped,
        totalSeconds: res.totalSeconds || 0
      })
      .catch(() => {});
  });
}

// ─────────────────────────────────────────────────────────────
// WARNING
// ─────────────────────────────────────────────────────────────
function updateWarningOnAllTabs(secondsLeft, totalMinutes) {
  getHttpTabs((tabs) => {
    for (const tab of tabs) {
      inject(
        tab.id,
        (secs, totalMins) => {
          let w = document.getElementById("chrome-break-warning");
          if (!w) {
            w = document.createElement("div");
            w.id = "chrome-break-warning";
            Object.assign(w.style, {
              position: "fixed", bottom: "20px", right: "20px",
              backgroundColor: "#e74c3c", color: "white",
              padding: "12px 20px", borderRadius: "8px",
              fontFamily: "Arial, sans-serif", fontSize: "14px",
              fontWeight: "bold", zIndex: "999999999",
              boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
              pointerEvents: "none"
            });
            document.body.appendChild(w);
          }
          w.innerText = `⚠️ Διάλειμμα σε: ${secs}δ. | Συνολικός χρόνος: ${totalMins}λ.`;
        },
        [secondsLeft, totalMinutes]
      );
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
  chrome.storage.local.set(
    { currentState: "break", timeLeft: breakDuration },
    () => {
      removeWarningFromAllTabs();
      applyBlackoutToAllTabs(breakDuration);
      sendMessageToPopup(breakDuration, "break", false);
    }
  );
}

function applyBlackoutToAllTabs(initialSeconds) {
  chrome.storage.local.get(["totalSeconds", "userCustomMessage"], (res) => {
    const totalSecs = res.totalSeconds || 0;
    const customMsg = res.userCustomMessage || "";
    getHttpTabs((tabs) => {
      for (const tab of tabs) {
        applyBlackoutToTab(tab.id, initialSeconds, totalSecs, customMsg);
      }
    });
  });
}

function applyBlackoutToTab(tabId, initialSeconds, totalSeconds, customMsg) {
  const mins = Math.floor(initialSeconds / 60);
  const secs = initialSeconds % 60;
  const formattedTime = `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  const totalMinutes = Math.floor((totalSeconds || 0) / 60);

  inject(
    tabId,
    (timeStr, totalMins, userMessage) => {
      if (document.getElementById("chrome-break-overlay")) return;

      const overlay = document.createElement("div");
      overlay.id = "chrome-break-overlay";
      Object.assign(overlay.style, {
        position: "fixed", top: "0", left: "0",
        width: "100vw", height: "100vh",
        backgroundColor: "black", zIndex: "99999998",
        pointerEvents: "all"
      });

      const text = document.createElement("div");
      Object.assign(text.style, {
        color: "white", fontFamily: "Arial, sans-serif",
        fontSize: "32px", position: "absolute",
        top: "50%", left: "50%",
        transform: "translate(-50%, -50%)",
        textAlign: "center"
      });

      const defaultMessage =
        `Τα μάτια και ο εγκέφαλός σου χρειάζονται σκοτάδι.<br><strong style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; font-weight: bold !important; color: #ffffff !important;">Σήκω τώρα, πιες λίγο νερό και κοίταξε μακριά</strong> <br> από την οθόνη για να προλάβεις τη ζαλάδα.`;
      const displayMessage = userMessage || defaultMessage;

      text.innerHTML = `
        <div style="all: initial !important; display: block !important; width: 750px !important; max-width: 95vw !important; margin: 0 auto !important; text-align: center !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; line-height: 1.6 !important; color: #dfe6e9 !important;">
          <span style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 34px !important; font-weight: bold !important; color: #2ecc71 !important; display: block !important; margin-bottom: 20px !important; text-align: center !important;">Ώρα για διάλειμμα! ⏳</span>
          <span style="all: initial !important; display: block !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; color: #dfe6e9 !important; margin-bottom: 30px !important; padding: 0 15px !important; letter-spacing: 0.5px !important; line-height: 1.6 !important; text-align: center !important;">${displayMessage}</span>
          <span id="chrome-break-timer" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 30px !important; font-weight: bold !important; color: #f1c40f !important; display: block !important; margin-top: 20px !important; text-align: center !important;">Υπολειπόμενος χρόνος: ${timeStr}</span>
          <span id="chrome-break-total-time" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 20px !important; color: #b2bec3 !important; display: block !important; margin-top: 8px !important; text-align: center !important;">Συνολικός χρόνος: ${totalMins}λ.</span>
          <button id="chrome-break-skip-btn" style="display: none; margin-top: 30px; padding: 12px 35px; font-size: 20px; font-weight: bold; color: white; background-color: #2ecc71; border: none; border-radius: 6px; cursor: pointer; transition: 0.2s; pointer-events: all;">Παράκαμψη Διαλείμματος (Skip)</button>
        </div>
      `;

      overlay.appendChild(text);
      document.body.appendChild(overlay);

      document.getElementById("chrome-break-skip-btn").addEventListener("click", () => {
        chrome.runtime.sendMessage({ action: "skipBreak" });
      });
    },
    [formattedTime, totalMinutes, customMsg]
  );
}

function updateBlackoutTimerOnAllTabs(secondsLeft, showSkip, totalSeconds, doAll) {
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formattedTime = `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  const totalMinutes = Math.floor(totalSeconds / 60);

  chrome.tabs.query({ active: true, currentWindow: true }, (activeTabs) => {
    const activeId = activeTabs[0]?.id;

    getHttpTabs((tabs) => {
      for (const tab of tabs) {
        if (tab.id !== activeId && !doAll) continue;
        inject(
          tab.id,
          (timeStr, shouldShow, totalMins) => {
            const t = document.getElementById("chrome-break-timer");
            if (t) t.innerHTML = `Υπολειπόμενος χρόνος: ${timeStr}`;
            const tot = document.getElementById("chrome-break-total-time");
            if (tot) tot.innerHTML = `Συνολικός χρόνος: ${totalMins}λ.`;
            const b = document.getElementById("chrome-break-skip-btn");
            if (b && shouldShow && b.style.display !== "inline-block") {
              b.style.display = "inline-block";
            }
          },
          [formattedTime, showSkip, totalMinutes]
        );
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

// ─────────────────────────────────────────────────────────────
// BreakGuard: site-access guard
// ─────────────────────────────────────────────────────────────
const SITE_ORIGINS = ["http://*/*", "https://*/*"];
function refreshSiteAccess() {
  chrome.permissions.contains({ origins: SITE_ORIGINS }, (granted) => {
    void chrome.runtime.lastError;
    hasSiteAccess = !!granted;
  });
}
refreshSiteAccess();
setInterval(refreshSiteAccess, 5000);
chrome.permissions.onRemoved.addListener(refreshSiteAccess);
chrome.permissions.onAdded.addListener(refreshSiteAccess);