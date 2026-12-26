// background.js — Break Timer Strict Loop v5.5
// Status in separate popup — closes BEFORE reset so Opera GX doesn't get confused

const ALARM_NAME = "breakTimerTick";
const WEEKLY_ALARM_NAME = "breakTimerWeekly";
const TICK_SEC = 1;
const NON_ACTIVE_TAB_UPDATE_EVERY = 3;
const STATUS_URL_PART = "status.html";
const ENSURE_STATUS_INTERVAL_MS = 5000;
const MILESTONE_WARNING_SEC = 10;
const MILESTONE_TARGETS = [15 * 60, 10 * 60, 5 * 60, 3 * 60];

// FIX (J): buffer stats log writes — flush every N seconds instead of every tick
const STATS_LOG_FLUSH_INTERVAL_SEC = 10;
let statsLogBuffer = {
  workSeconds: 0,
  breakSeconds: 0
};
let statsLogLastFlush = Date.now();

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
  dailyResetLimit: 3,
  dailyResetCount: 0,
  lastResetDate: "",
  enableSkipBtn: true,
  timeLeft: 60 * 60,
  totalSeconds: 0,
  currentState: "work",
  isStopped: false,
  isUnlocked: false,
  hasSiteAccess: true,
  // Daily-state tracking to survive browser close / restart
  lastActiveDate: "",
  breakEndsAt: 0,
  workEndsAt: 0,
  // NEW: user toggle for daily-state persistence
  dailyStatePersistence: true,
  // NEW: stats period settings
  statsPeriodType: "weekly",
  statsPeriodDays: 7,
  statsPeriodStart: 0,
  // NEW: stats log (replaces weeklyLog)
  statsLog: {
    days: {},
    launchStats: {
      todayLaunches: 0,
      todayDate: "",
      periodLaunches: 0,
      lastLaunchDate: "",
      lastLaunchTime: 0
    }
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
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}

function shouldShowWorkWarning(secondsLeft) {
  if (secondsLeft <= 60) return true;
  return MILESTONE_TARGETS.some(
    (target) => secondsLeft <= target && secondsLeft > target - MILESTONE_WARNING_SEC
  );
}

function todayKey() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// Compute period length in days from settings. 0 = never.
function getPeriodDays(type, days) {
  switch (type) {
    case "daily": return 1;
    case "weekly": return 7;
    case "monthly": return 30;
    case "custom": return Math.max(1, days || 7);
    case "never": return 0;
    default: return 7;
  }
}

// Returns true if the current period has expired (or never started).
function isPeriodExpired(periodStart, periodType, periodDays, now) {
  const days = getPeriodDays(periodType, periodDays);
  if (days <= 0) return false; // "never"
  if (!periodStart) return true;
  const elapsedMs = now - periodStart;
  return elapsedMs >= days * 24 * 60 * 60 * 1000;
}

// FIX (E): track site-access state and propagate to popup/status
function setSiteAccessState(granted) {
  if (hasSiteAccess === granted) return;
  hasSiteAccess = granted;
  chrome.storage.local.set({ hasSiteAccess: granted });
  chrome.runtime.sendMessage({ action: "siteAccessChanged", granted }).catch(() => {});
}

// ─────────────────────────────────────────────────────────────
// STATS LOG — buffered writes + migration
// ─────────────────────────────────────────────────────────────
function ensureStatsLog(res, cb) {
  // If statsLog exists → use it
  if (res.statsLog && typeof res.statsLog === "object") {
    // Ensure nested fields exist
    if (!res.statsLog.days) res.statsLog.days = {};
    if (!res.statsLog.launchStats) {
      res.statsLog.launchStats = {
        todayLaunches: 0,
        todayDate: "",
        periodLaunches: 0,
        lastLaunchDate: "",
        lastLaunchTime: 0
      };
    }
    cb(res.statsLog);
    return;
  }

  // Migration: old weeklyLog → statsLog
  const legacy = res.weeklyLog;
  const newLog = {
    days: {},
    launchStats: {
      todayLaunches: 0,
      todayDate: "",
      periodLaunches: 0,
      lastLaunchDate: "",
      lastLaunchTime: 0
    }
  };

  if (legacy && legacy.days && typeof legacy.days === "object") {
    for (const key of Object.keys(legacy.days)) {
      const sec = legacy.days[key] || 0;
      newLog.days[key] = {
        workSeconds: 0,
        breakSeconds: 0,
        breaksStarted: 0,
        breaksCompleted: 0,
        launches: 0,
        // legacy total kept as workSeconds (closest approximation)
        workSeconds: sec
      };
    }
  }

  chrome.storage.local.set({ statsLog: newLog }, () => cb(newLog));
}

function ensureDayEntry(log, key) {
  if (!log.days[key]) {
    log.days[key] = {
      workSeconds: 0,
      breakSeconds: 0,
      breaksStarted: 0,
      breaksCompleted: 0,
      launches: 0
    };
  }
  return log.days[key];
}

function bufferStats(deltaWork, deltaBreak) {
  if (deltaWork) statsLogBuffer.workSeconds += deltaWork;
  if (deltaBreak) statsLogBuffer.breakSeconds += deltaBreak;

  const now = Date.now();
  if (now - statsLogLastFlush >= STATS_LOG_FLUSH_INTERVAL_SEC * 1000) {
    flushStatsLog();
  }
}

function flushStatsLog() {
  const delta = { ...statsLogBuffer };
  statsLogBuffer = { workSeconds: 0, breakSeconds: 0 };
  statsLogLastFlush = Date.now();

  if (delta.workSeconds === 0 && delta.breakSeconds === 0) return;

  chrome.storage.local.get(["statsLog"], (res) => {
    ensureStatsLog(res, (log) => {
      const key = todayKey();
      const day = ensureDayEntry(log, key);
      day.workSeconds = (day.workSeconds || 0) + delta.workSeconds;
      day.breakSeconds = (day.breakSeconds || 0) + delta.breakSeconds;
      chrome.storage.local.set({ statsLog: log });
    });
  });
}

// Increment a specific counter for today's day entry
function incDayCounter(field, amount = 1) {
  chrome.storage.local.get(["statsLog"], (res) => {
    ensureStatsLog(res, (log) => {
      const key = todayKey();
      const day = ensureDayEntry(log, key);
      day[field] = (day[field] || 0) + amount;
      chrome.storage.local.set({ statsLog: log });
    });
  });
}

// Reset stats if the period expired. Returns new periodStart.
function maybeResetPeriod(callback) {
  chrome.storage.local.get(
    ["statsLog", "statsPeriodType", "statsPeriodDays", "statsPeriodStart"],
    (res) => {
      ensureStatsLog(res, (log) => {
        const now = Date.now();
        const periodStart = res.statsPeriodStart || 0;
        const expired = isPeriodExpired(periodStart, res.statsPeriodType, res.statsPeriodDays, now);

        if (expired) {
          log.days = {};
          log.launchStats.periodLaunches = 0;
          chrome.storage.local.set({
            statsLog: log,
            statsPeriodStart: now
          }, () => callback && callback(now));
        } else {
          callback && callback(periodStart);
        }
      });
    }
  );
}

// Record a launch (increment counters + update timestamps)
function recordLaunch() {
  chrome.storage.local.get(["statsLog"], (res) => {
    ensureStatsLog(res, (log) => {
      const now = Date.now();
      const today = todayKey();
      const ls = log.launchStats;

      // Reset today's counter if day changed
      if (ls.todayDate !== today) {
        ls.todayLaunches = 0;
        ls.todayDate = today;
      }
      ls.todayLaunches += 1;
      ls.periodLaunches += 1;
      ls.lastLaunchDate = today;
      ls.lastLaunchTime = now;

      // Also increment the day's launch counter
      const day = ensureDayEntry(log, today);
      day.launches = (day.launches || 0) + 1;

      chrome.storage.local.set({ statsLog: log });
    });
  });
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
	  { url: statusUrl, type: "popup", width: 420, height: 620, focused: false },
	  (win) => {
		if (win && win.id) {
		  chrome.windows.update(win.id, { state: "minimized" });
		}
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
  flushStatsLog();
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
      chrome.storage.local.set({ ...DEFAULTS, lastActiveDate: todayKey(), statsPeriodStart: Date.now() }, () => {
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

// ─────────────────────────────────────────────────────────────
// STARTUP — daily-state aware resume + launch tracking
// ─────────────────────────────────────────────────────────────
chrome.runtime.onStartup.addListener(() => {
  // 0) Migration / stats-log init (ensures statsLog exists)
  chrome.storage.local.get(null, (all) => {
    ensureStatsLog(all, () => {
      // 1) Record launch (always, regardless of persistence)
      recordLaunch();

      // 2) Maybe reset stats if period expired
      maybeResetPeriod(() => {
        // 3) Daily-state resume (only if dailyStatePersistence is enabled)
        applyStartupLogic();
      });
    });
  });
});

function applyStartupLogic() {
  chrome.storage.local.get(
    [
      "currentState", "timeLeft", "breakEndsAt", "workEndsAt", "lastActiveDate",
      "userInitialWorkTime", "userWorkTime", "userBreakTime", "workBoostUsed",
      "dailyStatePersistence",
      "dailyResetLimit", "dailyResetCount", "lastResetDate"
    ],
    (res) => {
      const now = Date.now();
      const today = todayKey();
      const initMin = res.userInitialWorkTime || 60;
      const wMin = res.userWorkTime || 20;
      const bMin = res.userBreakTime || 15;
      const persistenceEnabled = res.dailyStatePersistence !== false;

      // ── Daily Reset Limit logic ──
      const dailyResetLimit = res.dailyResetLimit != null ? Number(res.dailyResetLimit) : 3;
      let dailyResetCount = Number(res.dailyResetCount) || 0;
      let lastResetDate = res.lastResetDate || "";

      // 1) New day → reset counter
      if (lastResetDate !== today) {
        dailyResetCount = 0;
        lastResetDate = today;
      }

      // 2) Decide if we're allowed to reset
      const canReset = dailyResetCount < dailyResetLimit;
      if (canReset) {
        dailyResetCount += 1;
      }

      // Persist the counter state immediately
      chrome.storage.local.set({
        dailyResetCount: dailyResetCount,
        lastResetDate: lastResetDate
      });

      // ── Αν η διατήρηση είναι ΑΠΕΝΕΡΓΟΠΟΙΗΜΕΝΗ → καθαρό reset (παλιά συμπεριφορά) ──
      if (!persistenceEnabled) {
        chrome.storage.local.set({
          totalSeconds: 0,
          isStopped: false,
          currentState: "work",
          timeLeft: initMin * 60,
          workTime: wMin,
          breakTime: bMin,
          workBoostUsed: 0,
          lastActiveDate: today,
          breakEndsAt: 0,
          workEndsAt: 0
        }, () => {
          startTimer();
          ensureStatusTabForce();
          scheduleWeeklyReset();
        });
        return;
      }

      // ── If reset is NOT allowed (limit reached) → resume persisted state ──
      if (!canReset) {
        // Resume from persisted state (same-day rules below), but do NOT reset.
        // Note: we still fall through to the normal same-day resume logic below,
        // so the timer continues where it left off.
      }

      // ── Persistence ENABLED ──

      // Rule 1: NEW DAY → clean slate with Initial Time
      if (res.lastActiveDate !== today) {
        chrome.storage.local.set({
          totalSeconds: 0,
          isStopped: false,
          currentState: "work",
          timeLeft: initMin * 60,
          workTime: wMin,
          breakTime: bMin,
          workBoostUsed: 0,
          lastActiveDate: today,
          breakEndsAt: 0,
          workEndsAt: 0
        }, () => {
          startTimer();
          ensureStatusTabForce();
          scheduleWeeklyReset();
        });
        return;
      }

      // Rule 2a: SAME DAY, was in BREAK, and break hasn't ended yet → resume
      if (res.currentState === "break" && res.breakEndsAt && now < res.breakEndsAt) {
        const remaining = Math.max(1, Math.floor((res.breakEndsAt - now) / 1000));
        chrome.storage.local.set({
          currentState: "break",
          timeLeft: remaining,
          isStopped: false,
          lastActiveDate: today
        }, () => {
          startTimer();
          ensureStatusTabForce();
          scheduleWeeklyReset();
        });
        return;
      }

      // Rule 2b: SAME DAY, was in WORK, and work hasn't ended yet → resume
      if (res.currentState === "work" && res.workEndsAt && now < res.workEndsAt) {
        const remaining = Math.max(1, Math.floor((res.workEndsAt - now) / 1000));
        chrome.storage.local.set({
          currentState: "work",
          timeLeft: remaining,
          isStopped: false,
          lastActiveDate: today
        }, () => {
          startTimer();
          ensureStatusTabForce();
          scheduleWeeklyReset();
        });
        return;
      }

      // Κανόνας 2γ: ΙΔΙΑ ΜΕΡΑ, έληξε ο χρόνος όσο έλειπε → ΟΧΙ Initial Time!
      //   Το ημερήσιο 60λεπτο έχει ήδη καταναλωθεί. Πάμε κατευθείαν στον κύκλο Work.
      chrome.storage.local.set({
        totalSeconds: 0,
        isStopped: false,
        currentState: "work",
        timeLeft: wMin * 60,
        workTime: wMin,
        breakTime: bMin,
        workBoostUsed: res.workBoostUsed || 0,
        lastActiveDate: today,
        breakEndsAt: 0,
        workEndsAt: now + wMin * 60 * 1000
      }, () => {
        startTimer();
        ensureStatusTabForce();
        scheduleWeeklyReset();
      });
    }
  );
}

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
    chrome.storage.local.get(["currentState", "workTime"], (res) => {
      // Guard: ignore if we are no longer in break (race condition from multi-tab clicks)
      if (res.currentState !== "break") return;
      const w = res.workTime || 20;
      const now = Date.now();
      removePreviewFromAllTabs();
      removeBlackoutAndWarningFromAllTabs();
      chrome.storage.local.set(
        {
          currentState: "work",
          timeLeft: w * 60,
          breakEndsAt: 0,
          workEndsAt: now + w * 60 * 1000,
          lastActiveDate: todayKey()
        },
        () => sendMessageToPopup(w * 60, "work", false)
      );
    });
  } else if (message.action === "addWorkTimeFromBreak") {
    chrome.storage.local.get(
      ["currentState", "workBoostMinutes", "workBoostLimit", "workBoostUsed"],
      (res) => {
        // Guard: ignore if we are no longer in break
        if (res.currentState !== "break") return;
        const boostMin = Math.max(1, res.workBoostMinutes ?? 5);
        const boostLimit = Math.max(0, res.workBoostLimit ?? 2);
        const boostUsed = res.workBoostUsed || 0;
        // Guard: ignore if boost limit reached (race condition from multi-tab clicks)
        if (boostLimit <= 0 || boostUsed >= boostLimit) return;

        const now = Date.now();
        const nextUsed = boostUsed + 1;
        const workSeconds = boostMin * 60;

        removePreviewFromAllTabs();
        removeBlackoutAndWarningFromAllTabs();
        chrome.storage.local.set(
          {
            currentState: "work",
            timeLeft: workSeconds,
            workBoostUsed: nextUsed,
            breakEndsAt: 0,
            workEndsAt: now + workSeconds * 1000,
            lastActiveDate: todayKey()
          },
          () => sendMessageToPopup(workSeconds, "work", false)
        );
      }
    );
  } else if (message.action === "previewBlackout") {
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

            const defaultMessage = `Your eyes and brain need darkness.<br><strong style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; font-weight: bold !important; color: #ffffff !important;">Stand up now, drink some water and look away</strong><br>from the screen to avoid dizziness.`;
            const displayMessage = msgText || defaultMessage;

            text.innerHTML = `
              <div style="all: initial !important; display: block !important; width: 750px !important; max-width: 95vw !important; margin: 0 auto !important; text-align: center !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; line-height: 1.6 !important; color: #dfe6e9 !important;">
                <span style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 16px !important; font-weight: bold !important; color: #e67e22 !important; display: block !important; margin-bottom: 10px !important; text-align: center !important;">PREVIEW MODE</span>
                <span style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 34px !important; font-weight: bold !important; color: #2ecc71 !important; display: block !important; margin-bottom: 20px !important; text-align: center !important;">Time for a break! ⏳</span>
                <span style="all: initial !important; display: block !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; color: #dfe6e9 !important; margin-bottom: 30px !important; padding: 0 15px !important; letter-spacing: 0.5px !important; line-height: 1.6 !important; text-align: center !important;">${displayMessage}</span>
                <span id="chrome-break-timer" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 30px !important; font-weight: bold !important; color: #f1c40f !important; display: block !important; margin-top: 20px !important; text-align: center !important;">Remaining time: ${tStr}</span>
                <span id="chrome-break-total-time" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 20px !important; color: #b2bec3 !important; display: block !important; margin-top: 8px !important; text-align: center !important;">Total time: ${totStr}</span>
                <div style="margin-top: 30px;">
                  <button id="chrome-break-preview-close-btn" style="padding: 12px 32px; font-size: 20px; font-weight: bold; color: white; background-color: #e74c3c; border: none; border-radius: 6px; cursor: pointer; pointer-events: all;">Close Preview</button>
                </div>
              </div>
            `;

            overlay.appendChild(text);
            document.body.appendChild(overlay);

            const previewCloseBtn = document.getElementById("chrome-break-preview-close-btn");

            function hidePreviewBtn() {
              if (!previewCloseBtn) return;
              previewCloseBtn.disabled = true;
              previewCloseBtn.style.display = "none";
            }

            function closePreviewLocally() {
              hidePreviewBtn();
              const o = document.getElementById("chrome-break-preview-overlay");
              if (o) o.remove();
            }

            if (previewCloseBtn) {
              previewCloseBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (previewCloseBtn.disabled) return;
                hidePreviewBtn();
                chrome.runtime.sendMessage({ action: "closePreview" });
                setTimeout(closePreviewLocally, 0);
              }, true);
            }

            const onPreviewStorageChanged = (changes, area) => {
              if (area !== "local") return;
              if (!document.getElementById("chrome-break-preview-overlay")) {
                chrome.storage.onChanged.removeListener(onPreviewStorageChanged);
                return;
              }
              if (changes.previewClosedAt && changes.previewClosedAt.newValue) {
                closePreviewLocally();
              }
            };
            chrome.storage.onChanged.addListener(onPreviewStorageChanged);

            const origPreviewRemove = overlay.remove.bind(overlay);
            overlay.remove = function () {
              try {
                chrome.storage.onChanged.removeListener(onPreviewStorageChanged);
              } catch (e) {}
              origPreviewRemove();
            };
          }, [timeStr, totalPretty, previewMsg]);
        }
      });
    });
  } else if (message.action === "closePreview") {
    chrome.storage.local.set({ previewClosedAt: Date.now() });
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
  else if (alarm.name === WEEKLY_ALARM_NAME) {
    // Periodic stats check (e.g. if tab stays open across midnight)
    maybeResetPeriod();
  }
});

function startTimer() {
  chrome.alarms.clear(ALARM_NAME);
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: TICK_SEC / 60 });
  tick();
}

function stopTimer() {
  chrome.alarms.clear(ALARM_NAME);
  flushStatsLog();
  chrome.storage.local.set(
    {
      isStopped: true,
      timeLeft: 0,
      breakEndsAt: 0,
      workEndsAt: 0
    },
    () => {
      removePreviewFromAllTabs();
      removeBlackoutAndWarningFromAllTabs();
      sendMessageToPopup(0, "work", true);
    }
  );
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

      const today = todayKey();
      let totalSecs = (res.totalSeconds || 0) + 1;
      const totalPretty = formatPrettyDuration(totalSecs);

      const timeLeft = res.timeLeft ?? 60 * 60;
      const currentState = res.currentState || "work";
      const breakTime = res.breakTime || 15;
      const workTime = res.workTime || 20;
      const skipEnabled = res.enableSkipBtn !== false;
      let currentLeft = timeLeft - 1;

      // FIX (J): buffered stats writes
      if (currentState === "work") {
        bufferStats(1, 0);
      } else {
        bufferStats(0, 1);
      }

      if (currentLeft <= 0) {
        if (currentState === "work") {
          if (res.skipOnMedia === true) {
            chrome.tabs.query({ audible: true }, (tabs) => {
              if (tabs && tabs.length > 0) {
                chrome.storage.local.set({
                  timeLeft: 1,
                  totalSeconds: totalSecs,
                  workEndsAt: Date.now() + 1000,
                  lastActiveDate: today
                });
                sendMessageToPopup(1, "work", false);
                updateWarningOnAllTabs(1, totalPretty);
              } else {
                chrome.storage.local.set({ totalSeconds: totalSecs, lastActiveDate: today }, () => {
                  goToBreak(breakTime * 60);
                });
              }
            });
          } else {
            pauseAllMedia();
            chrome.storage.local.set({ totalSeconds: totalSecs, lastActiveDate: today }, () => {
              goToBreak(breakTime * 60);
            });
          }
        } else {
          // Break ended naturally → count as completed
          incDayCounter("breaksCompleted", 1);
          // FIX (F): clear preview overlay too when break ends naturally
          removePreviewFromAllTabs();
          removeBlackoutAndWarningFromAllTabs();
          const now = Date.now();
          chrome.storage.local.set(
            {
              currentState: "work",
              timeLeft: workTime * 60,
              totalSeconds: totalSecs,
              breakEndsAt: 0,
              workEndsAt: now + workTime * 60 * 1000,
              lastActiveDate: today
            },
            () => sendMessageToPopup(workTime * 60, "work", false)
          );
        }
        return;
      }

      const now = Date.now();
      const update = {
        timeLeft: currentLeft,
        totalSeconds: totalSecs,
        lastActiveDate: today
      };
      if (currentState === "work") {
        update.workEndsAt = now + currentLeft * 1000;
      } else if (currentState === "break") {
        update.breakEndsAt = now + currentLeft * 1000;
      }

      chrome.storage.local.set(update);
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
        w.innerText = `⚠️ Break in: ${leftStr} | Total time: ${totalStr}`;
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
  // Count as a started break
  incDayCounter("breaksStarted", 1);
  const now = Date.now();
  chrome.storage.local.set(
    {
      currentState: "break",
      timeLeft: breakDuration,
      breakEndsAt: now + breakDuration * 1000,
      workEndsAt: 0,
      lastActiveDate: todayKey()
    },
    () => {
      removeWarningFromAllTabs();
      applyBlackoutToAllTabs(breakDuration);
      sendMessageToPopup(breakDuration, "break", false);
    }
  );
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

    const defaultMessage = `Your eyes and brain need darkness.<br><strong style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; font-weight: bold !important; color: #ffffff !important;">Stand up now, drink some water and look away</strong><br>from the screen to avoid dizziness.`;
    const displayMessage = userMessage || defaultMessage;

    text.innerHTML = `
      <div style="all: initial !important; display: block !important; width: 750px !important; max-width: 95vw !important; margin: 0 auto !important; text-align: center !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; line-height: 1.6 !important; color: #dfe6e9 !important;">
        <span style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 34px !important; font-weight: bold !important; color: #2ecc71 !important; display: block !important; margin-bottom: 20px !important; text-align: center !important;">Time for a break! ⏳</span>
        <span style="all: initial !important; display: block !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; color: #dfe6e9 !important; margin-bottom: 30px !important; padding: 0 15px !important; letter-spacing: 0.5px !important; line-height: 1.6 !important; text-align: center !important;">${displayMessage}</span>
        <span id="chrome-break-timer" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 30px !important; font-weight: bold !important; color: #f1c40f !important; display: block !important; margin-top: 20px !important; text-align: center !important;">Remaining time: ${timeStr}</span>
        <span id="chrome-break-total-time" style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 20px !important; color: #b2bec3 !important; display: block !important; margin-top: 8px !important; text-align: center !important;">Total time: ${totalStr}</span>
        <div style="margin-top: 30px; display: flex; justify-content: center; gap: 16px; flex-wrap: wrap;">
          <button id="chrome-break-work-btn" style="display: ${showBoostBtn ? "inline-block" : "none"}; padding: 12px 28px; font-size: 20px; font-weight: bold; color: white; background-color: #3498db; border: none; border-radius: 6px; cursor: pointer; transition: 0.2s; pointer-events: all;">+${boostMinutesVal}m Work</button>
          <button id="chrome-break-skip-btn" style="display: none; padding: 12px 35px; font-size: 20px; font-weight: bold; color: white; background-color: #2ecc71; border: none; border-radius: 6px; cursor: pointer; transition: 0.2s; pointer-events: all;">Skip Break</button>
        </div>
      </div>
    `;

    overlay.appendChild(text);
    document.body.appendChild(overlay);

    const workBtn = document.getElementById("chrome-break-work-btn");
    const skipBtn = document.getElementById("chrome-break-skip-btn");

    function hideBothButtons() {
      [workBtn, skipBtn].forEach((b) => {
        if (!b) return;
        b.disabled = true;
        b.style.display = "none";
      });
    }

    function onWorkClick(e) {
      e.preventDefault();
      e.stopPropagation();
      if (!workBtn || workBtn.disabled) return;
      hideBothButtons();
      chrome.runtime.sendMessage({ action: "addWorkTimeFromBreak" });
    }

    function onSkipClick(e) {
      e.preventDefault();
      e.stopPropagation();
      if (!skipBtn || skipBtn.disabled) return;
      hideBothButtons();
      chrome.runtime.sendMessage({ action: "skipBreak" });
    }

    if (workBtn) {
      workBtn.addEventListener("click", onWorkClick, true);
      workBtn.disabled = !showBoostBtn;
    }
    if (skipBtn) {
      skipBtn.addEventListener("click", onSkipClick, true);
    }

    // ── Cross-tab real-time sync via chrome.storage.onChanged ──
    const onStorageChanged = (changes, area) => {
      if (area !== "local") return;
      if (!document.getElementById("chrome-break-overlay")) {
        chrome.storage.onChanged.removeListener(onStorageChanged);
        return;
      }

      let shouldHide = false;

      if (changes.currentState && changes.currentState.newValue !== "break") {
        shouldHide = true;
      }

      if (changes.workBoostUsed || changes.workBoostLimit) {
        chrome.storage.local.get(["workBoostUsed", "workBoostLimit"], (res) => {
          const used = res.workBoostUsed || 0;
          const limit = Math.max(0, res.workBoostLimit ?? 2);
          if (limit <= 0 || used >= limit) {
            hideBothButtons();
          }
        });
      }

      if (shouldHide) hideBothButtons();
    };

    chrome.storage.onChanged.addListener(onStorageChanged);

    const origRemove = overlay.remove.bind(overlay);
    overlay.remove = function () {
      try {
        chrome.storage.onChanged.removeListener(onStorageChanged);
      } catch (e) {}
      origRemove();
    };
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
          if (t) t.innerHTML = `Remaining time: ${timeStr}`;
          const tot = document.getElementById("chrome-break-total-time");
          if (tot) tot.innerHTML = `Total time: ${totalStr}`;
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