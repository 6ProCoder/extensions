document.addEventListener("DOMContentLoaded", () => {
  const initialWorkInput = document.getElementById("initialWorkTimeInput");
  const workInput = document.getElementById("workTimeInput");
  const breakInput = document.getElementById("breakTimeInput");
  const workBoostMinInput = document.getElementById("workBoostMinInput");
  const workBoostLimitInput = document.getElementById("workBoostLimitInput");
  const dailyResetLimitInput = document.getElementById("dailyResetLimitInput");
  const customMessageInput = document.getElementById("customMessageInput");
  const presetAdultsBtn = document.getElementById("presetAdultsBtn");
  const presetKidsBtn = document.getElementById("presetKidsBtn");
  const previewBlackoutBtn = document.getElementById("previewBlackoutBtn");
  const timerDisplay = document.getElementById("timerDisplay");
  const statusDisplay = document.getElementById("statusDisplay");
  const totalTimeDisplay = document.getElementById("totalTimeDisplay");
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");

  // Password & Media / Skip elements
  const passwordSection = document.getElementById("passwordSection");
  const passwordInput = document.getElementById("adminPassword");
  const unlockBtn = document.getElementById("unlockBtn");
  const mainControls = document.getElementById("mainControls");
  const skipMediaCheck = document.getElementById("skipOnMediaCheck");
  const enableSkipBtnCheck = document.getElementById("enableSkipBtnCheck");
  const dailyStatePersistenceCheck = document.getElementById("dailyStatePersistenceCheck");

  // Stats Period elements
  const statsPeriodSelect = document.getElementById("statsPeriodSelect");
  const statsCustomDaysInput = document.getElementById("statsCustomDaysInput");
  const statsPeriodWarning = document.getElementById("statsPeriodWarning");

  // Export / Import elements
  const exportBtn = document.getElementById("exportBtn");
  const importBtn = document.getElementById("importBtn");
  const importFileInput = document.getElementById("importFileInput");
  const importStatus = document.getElementById("importStatus");

  // Text templates (from HTML — emoji-safe)
  const txtStatusWork = document.getElementById("txt-status-work");
  const txtStatusBreak = document.getElementById("txt-status-break");
  const txtStatusStopped = document.getElementById("txt-status-stopped");
  const txtStatusPaused = document.getElementById("txt-status-paused");
  const txtTotalTime = document.getElementById("txt-total-time");

  // SHA-256 hash of "12321" — changed via setup.bat
  const SECRET_PASSWORD_HASH = "5cac0a318669fadfee734fb340a5f5b70b428ac57a9f4b109cb6e150b2ba7e57";

  const ADULTS_MESSAGE = `Your eyes and brain need darkness.<br><strong style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; font-weight: bold !important; color: #ffffff !important;">Stand up now, drink some water and look away</strong><br>from the screen to avoid dizziness.`;

  const KIDS_MESSAGE = `Enough playing for now!<br><strong style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; font-weight: bold !important; color: #ffffff !important;">Time to study and open your books</strong><br>we'll play again later.`;

  // ── Export / Import configuration ──
  const EXPORT_VERSION = 1;
  const EXPORTABLE_KEYS = [
    "userInitialWorkTime",
    "userWorkTime",
    "userBreakTime",
    "workBoostMinutes",
    "workBoostLimit",
    "dailyResetLimit",
    "userCustomMessage",
    "skipOnMedia",
    "enableSkipBtn",
    "dailyStatePersistence",
    "statsPeriodType",
    "statsPeriodDays"
  ];

  // Valid values for statsPeriodType
  const VALID_PERIOD_TYPES = ["daily", "weekly", "monthly", "custom", "never"];

  let lockTimeout;

  function formatPrettyDuration(seconds) {
    const safe = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
    if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
    return `${s}s`;
  }

  async function sha256(text) {
    const buf = new TextEncoder().encode(text);
    const hashBuf = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(hashBuf))
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");
  }

  unlockBtn.addEventListener("click", async () => {
    const pw = passwordInput.value;
    const hash = await sha256(pw);

    if (hash === SECRET_PASSWORD_HASH) {
      unlockUI();
      chrome.storage.local.set({ isUnlocked: true });
      startAutoLockTimer();
    } else {
      alert("Wrong password!");
    }
  });

  const manualLockBtn = document.getElementById("manualLockBtn");
  manualLockBtn.addEventListener("click", () => {
    lockUI();
  });

  function unlockUI() {
    if (mainControls) mainControls.classList.remove("disabled-content");
    if (passwordSection) passwordSection.style.display = "none";
    passwordInput.value = "";
  }

  function lockUI() {
    if (mainControls) mainControls.classList.add("disabled-content");
    if (passwordSection) passwordSection.style.display = "block";
    chrome.storage.local.set({ isUnlocked: false });
  }

  function startAutoLockTimer() {
    clearTimeout(lockTimeout);
    lockTimeout = setTimeout(() => {
      lockUI();
    }, 5 * 60 * 1000);
  }

  // ─────────────────────────────────────────────────────────────
  // DAILY STATE PERSISTENCE
  // ─────────────────────────────────────────────────────────────
  dailyStatePersistenceCheck.addEventListener("change", () => {
    chrome.storage.local.set({ dailyStatePersistence: dailyStatePersistenceCheck.checked });
  });

  // ─────────────────────────────────────────────────────────────
  // STATS PERIOD — show/hide custom input & warning
  // ─────────────────────────────────────────────────────────────
  function updateStatsPeriodUI() {
    const type = statsPeriodSelect.value;

    // Show custom days input only for "custom"
    if (type === "custom") {
      statsCustomDaysInput.style.display = "block";
    } else {
      statsCustomDaysInput.style.display = "none";
    }

    // Show warning for "never" or custom > 365
    let showWarning = false;
    if (type === "never") {
      showWarning = true;
    } else if (type === "custom") {
      const days = parseInt(statsCustomDaysInput.value) || 0;
      if (days > 365) showWarning = true;
    }
    statsPeriodWarning.style.display = showWarning ? "block" : "none";
  }

  statsPeriodSelect.addEventListener("change", () => {
    updateStatsPeriodUI();
    const type = statsPeriodSelect.value;
    const days = type === "custom"
      ? Math.max(1, parseInt(statsCustomDaysInput.value) || 7)
      : (type === "daily" ? 1 : type === "weekly" ? 7 : type === "monthly" ? 30 : 0);
    chrome.storage.local.set({
      statsPeriodType: type,
      statsPeriodDays: days
    });
  });

  statsCustomDaysInput.addEventListener("input", () => {
    updateStatsPeriodUI();
    const days = Math.max(1, parseInt(statsCustomDaysInput.value) || 1);
    chrome.storage.local.set({
      statsPeriodType: "custom",
      statsPeriodDays: days
    });
  });

  // ─────────────────────────────────────────────────────────────
  // CHECKBOXES (other)
  // ─────────────────────────────────────────────────────────────
  skipMediaCheck.addEventListener("change", () => {
    chrome.storage.local.set({ skipOnMedia: skipMediaCheck.checked });
  });

  enableSkipBtnCheck.addEventListener("change", () => {
    chrome.storage.local.set({ enableSkipBtn: enableSkipBtnCheck.checked });
  });

  presetAdultsBtn.addEventListener("click", () => {
    customMessageInput.value = ADULTS_MESSAGE;
    chrome.storage.local.set({ userCustomMessage: ADULTS_MESSAGE });
  });

  presetKidsBtn.addEventListener("click", () => {
    customMessageInput.value = KIDS_MESSAGE;
    chrome.storage.local.set({ userCustomMessage: KIDS_MESSAGE });
  });

  previewBlackoutBtn.addEventListener("click", () => {
    const msg = customMessageInput ? customMessageInput.value : "";
    chrome.storage.local.set({ userCustomMessage: msg }, () => {
      chrome.runtime.sendMessage({
        action: "previewBlackout",
        customMessage: msg
      });
    });
  });

  // ─────────────────────────────────────────────────────────────
  // EXPORT / IMPORT
  // ─────────────────────────────────────────────────────────────

  function showImportStatus(text, color) {
    if (!importStatus) return;
    importStatus.style.color = color || "#555";
    importStatus.textContent = text;
    if (text) {
      clearTimeout(showImportStatus._t);
      showImportStatus._t = setTimeout(() => {
        if (importStatus.textContent === text) importStatus.textContent = "";
      }, 5000);
    }
  }

  // Validate a single setting value. Returns normalized value or undefined if invalid.
  function validateSettingValue(key, value) {
    switch (key) {
      case "userInitialWorkTime":
      case "userWorkTime":
      case "userBreakTime":
      case "workBoostMinutes": {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 1 || n > 100000) return undefined;
        return Math.floor(n);
      }
      case "workBoostLimit": {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0 || n > 1000) return undefined;
        return Math.floor(n);
      }
      case "dailyResetLimit": {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0 || n > 1000) return undefined;
        return Math.floor(n);
      }
      case "userCustomMessage": {
        if (typeof value !== "string") return undefined;
        if (value.length > 10000) return undefined;
        return value;
      }
      case "skipOnMedia":
      case "enableSkipBtn":
      case "dailyStatePersistence": {
        if (typeof value !== "boolean") return undefined;
        return value;
      }
      case "statsPeriodType": {
        if (typeof value !== "string") return undefined;
        if (!VALID_PERIOD_TYPES.includes(value)) return undefined;
        return value;
      }
      case "statsPeriodDays": {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0 || n > 100000) return undefined;
        return Math.floor(n);
      }
      default:
        return undefined;
    }
  }

  function buildExportObject(storageData) {
    const settings = {};
    for (const key of EXPORTABLE_KEYS) {
      if (storageData[key] !== undefined) {
        const v = validateSettingValue(key, storageData[key]);
        if (v !== undefined) settings[key] = v;
      }
    }
    return {
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      app: "BreakTimerStrictLoop",
      settings
    };
  }

  exportBtn.addEventListener("click", () => {
    chrome.storage.local.get(EXPORTABLE_KEYS, (data) => {
      const payload = buildExportObject(data);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json"
      });
      const url = URL.createObjectURL(blob);

      const stamp = new Date()
        .toISOString()
        .replace(/[:.]/g, "-")
        .replace("T", "_")
        .slice(0, 19);
      const filename = `break-timer-settings_${stamp}.json`;

      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showImportStatus(`✅ Exported: ${filename}`, "#16a085");
    });
  });

  importBtn.addEventListener("click", () => {
    importFileInput.value = "";
    importFileInput.click();
  });

  importFileInput.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    if (file.size > 1024 * 1024) {
      showImportStatus("❌ File is too large (max 1 MB).", "#e74c3c");
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      showImportStatus("❌ Could not read file.", "#e74c3c");
    };
    reader.onload = (e) => {
      let parsed;
      try {
        parsed = JSON.parse(e.target.result);
      } catch (err) {
        showImportStatus("❌ Invalid JSON.", "#e74c3c");
        return;
      }

      // Schema validation
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        showImportStatus("❌ Invalid file structure.", "#e74c3c");
        return;
      }
      if (parsed.version !== EXPORT_VERSION) {
        showImportStatus(
          `❌ Unsupported version (found: ${parsed.version ?? "?"}, expected: ${EXPORT_VERSION}).`,
          "#e74c3c"
        );
        return;
      }
      if (!parsed.settings || typeof parsed.settings !== "object" || Array.isArray(parsed.settings)) {
        showImportStatus("❌ Missing 'settings' field.", "#e74c3c");
        return;
      }

      // Validate each field; collect valid ones
      const validSettings = {};
      const skipped = [];
      for (const key of EXPORTABLE_KEYS) {
        if (parsed.settings[key] === undefined) {
          skipped.push(key);
          continue;
        }
        const v = validateSettingValue(key, parsed.settings[key]);
        if (v === undefined) {
          skipped.push(key);
          continue;
        }
        validSettings[key] = v;
      }

      const validCount = Object.keys(validSettings).length;
      if (validCount === 0) {
        showImportStatus("❌ No valid settings fields.", "#e74c3c");
        return;
      }

      chrome.storage.local.set(validSettings, () => {
        // Refresh UI inputs
        if (validSettings.userInitialWorkTime !== undefined) {
          initialWorkInput.value = validSettings.userInitialWorkTime;
        }
        if (validSettings.userWorkTime !== undefined) {
          workInput.value = validSettings.userWorkTime;
        }
        if (validSettings.userBreakTime !== undefined) {
          breakInput.value = validSettings.userBreakTime;
        }
        if (validSettings.workBoostMinutes !== undefined) {
          workBoostMinInput.value = validSettings.workBoostMinutes;
        }
        if (validSettings.workBoostLimit !== undefined) {
          workBoostLimitInput.value = validSettings.workBoostLimit;
        }
        if (validSettings.dailyResetLimit !== undefined) {
          dailyResetLimitInput.value = validSettings.dailyResetLimit;
        }
        if (validSettings.userCustomMessage !== undefined && customMessageInput) {
          customMessageInput.value = validSettings.userCustomMessage;
        }
        if (validSettings.skipOnMedia !== undefined) {
          skipMediaCheck.checked = validSettings.skipOnMedia;
        }
        if (validSettings.enableSkipBtn !== undefined) {
          enableSkipBtnCheck.checked = validSettings.enableSkipBtn;
        }
        if (validSettings.dailyStatePersistence !== undefined) {
          dailyStatePersistenceCheck.checked = validSettings.dailyStatePersistence;
        }
        if (validSettings.statsPeriodType !== undefined) {
          statsPeriodSelect.value = validSettings.statsPeriodType;
        }
        if (validSettings.statsPeriodDays !== undefined) {
          statsCustomDaysInput.value = validSettings.statsPeriodDays;
        }
        updateStatsPeriodUI();

        if (skipped.length > 0) {
          showImportStatus(
            `✅ Imported ${validCount} settings (${skipped.length} skipped).`,
            "#e67e22"
          );
        } else {
          showImportStatus(`✅ Imported ${validCount} settings.`, "#27ae60");
        }
      });
    };
    reader.readAsText(file, "utf-8");
  });

  // ─────────────────────────────────────────────────────────────
  // INITIAL LOAD
  // ─────────────────────────────────────────────────────────────

  chrome.storage.local.get(
    [
      "userInitialWorkTime",
      "userWorkTime",
      "userBreakTime",
      "workBoostMinutes",
      "workBoostLimit",
      "userCustomMessage",
      "timeLeft",
      "currentState",
      "isStopped",
      "skipOnMedia",
      "enableSkipBtn",
      "isUnlocked",
      "totalSeconds",
      "dailyStatePersistence",
      "statsPeriodType",
      "statsPeriodDays"
    ],
    (data) => {
      initialWorkInput.value = data.userInitialWorkTime || 60;
      workInput.value = data.userWorkTime || 20;
      breakInput.value = data.userBreakTime || 15;
      workBoostMinInput.value = data.workBoostMinutes ?? 5;
      workBoostLimitInput.value = data.workBoostLimit ?? 2;
      dailyResetLimitInput.value = data.dailyResetLimit ?? 3;
      skipMediaCheck.checked = data.skipOnMedia || false;
      enableSkipBtnCheck.checked = data.enableSkipBtn !== false;
      dailyStatePersistenceCheck.checked = data.dailyStatePersistence !== false;

      // Stats period — default: weekly
      const periodType = VALID_PERIOD_TYPES.includes(data.statsPeriodType)
        ? data.statsPeriodType
        : "weekly";
      statsPeriodSelect.value = periodType;
      if (periodType === "custom") {
        statsCustomDaysInput.value = Math.max(1, data.statsPeriodDays || 7);
      } else if (periodType === "daily") {
        statsCustomDaysInput.value = 1;
      } else if (periodType === "weekly") {
        statsCustomDaysInput.value = 7;
      } else if (periodType === "monthly") {
        statsCustomDaysInput.value = 30;
      }
      updateStatsPeriodUI();

      if (data.userCustomMessage && customMessageInput) {
        customMessageInput.value = data.userCustomMessage;
      }

      if (data.isUnlocked === true) {
        unlockUI();
        startAutoLockTimer();
      } else {
        lockUI();
      }

      const totalSecs = data.totalSeconds || 0;
      if (totalTimeDisplay && txtTotalTime) {
        totalTimeDisplay.innerText = `${txtTotalTime.innerText}: ${formatPrettyDuration(totalSecs)}`;
      }

      const isStopped = data.isStopped !== false;
      updateUI(data.timeLeft || 0, data.currentState || "work", isStopped);
    }
  );

  function updateUI(timeLeft, state, isStopped) {
    if (isStopped) {
      statusDisplay.innerText = txtStatusStopped ? txtStatusStopped.innerText : "Stopped";
      statusDisplay.style.color = "#7f8c8d";
      timerDisplay.innerText = "00:00";
      return;
    }
    const minutes = Math.floor(timeLeft / 60).toString().padStart(2, "0");
    const seconds = (timeLeft % 60).toString().padStart(2, "0");
    timerDisplay.innerText = `${minutes}:${seconds}`;

    if (state === "work") {
      statusDisplay.innerText = txtStatusWork ? txtStatusWork.innerText : "Work Time";
      statusDisplay.style.color = "#2ecc71";
    } else {
      statusDisplay.innerText = txtStatusBreak ? txtStatusBreak.innerText : "Break!";
      statusDisplay.style.color = "#e74c3c";
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === "tick") {
      updateUI(message.timeLeft, message.currentState, message.isStopped);

      if (message.totalSeconds !== undefined && totalTimeDisplay && txtTotalTime) {
        totalTimeDisplay.innerText = `${txtTotalTime.innerText}: ${formatPrettyDuration(message.totalSeconds)}`;
      }
    }
  });

  initialWorkInput.addEventListener("input", () => {
    chrome.storage.local.set({ userInitialWorkTime: parseInt(initialWorkInput.value) || 60 });
  });

  workInput.addEventListener("input", () => {
    chrome.storage.local.set({ userWorkTime: parseInt(workInput.value) || 20 });
  });

  breakInput.addEventListener("input", () => {
    chrome.storage.local.set({ userBreakTime: parseInt(breakInput.value) || 15 });
  });

  workBoostMinInput.addEventListener("input", () => {
    const val = Math.max(1, parseInt(workBoostMinInput.value) || 1);
    chrome.storage.local.set({ workBoostMinutes: val });
  });

  workBoostLimitInput.addEventListener("input", () => {
    const val = Math.max(0, parseInt(workBoostLimitInput.value) || 0);
    chrome.storage.local.set({ workBoostLimit: val });
  });

  dailyResetLimitInput.addEventListener("input", () => {
    const val = Math.max(0, parseInt(dailyResetLimitInput.value) || 0);
    chrome.storage.local.set({ dailyResetLimit: val });
  });

  if (customMessageInput) {
    customMessageInput.addEventListener("input", () => {
      chrome.storage.local.set({ userCustomMessage: customMessageInput.value });
    });
  }

  startBtn.addEventListener("click", () => {
    const initTime = parseInt(initialWorkInput.value) || 60;
    const wTime = parseInt(workInput.value) || 20;
    const bTime = parseInt(breakInput.value) || 15;
    const boostMin = Math.max(1, parseInt(workBoostMinInput.value) || 1);
    const boostLim = Math.max(0, parseInt(workBoostLimitInput.value) || 0);

    // Resolve stats period
    const periodType = statsPeriodSelect.value;
    let periodDays = 0;
    if (periodType === "daily") periodDays = 1;
    else if (periodType === "weekly") periodDays = 7;
    else if (periodType === "monthly") periodDays = 30;
    else if (periodType === "custom") periodDays = Math.max(1, parseInt(statsCustomDaysInput.value) || 7);
    else if (periodType === "never") periodDays = 0;

    const resetLimit = Math.max(0, parseInt(dailyResetLimitInput.value) || 0);

    chrome.storage.local.set({
      userInitialWorkTime: initTime,
      userWorkTime: wTime,
      userBreakTime: bTime,
      workTime: wTime,
      breakTime: bTime,
      workBoostMinutes: boostMin,
      workBoostLimit: boostLim,
      dailyResetLimit: resetLimit,
      workBoostUsed: 0,
      timeLeft: initTime * 60,
      currentState: "work",
      skipOnMedia: skipMediaCheck.checked,
      enableSkipBtn: enableSkipBtnCheck.checked,
      dailyStatePersistence: dailyStatePersistenceCheck.checked,
      statsPeriodType: periodType,
      statsPeriodDays: periodDays,
      isStopped: false,
      statsPeriodStart: Date.now()
    }, () => {
      chrome.runtime.sendMessage({ action: "startTimer" });
    });
  });

  stopBtn.addEventListener("click", () => {
    chrome.storage.local.set({
      isStopped: true,
      timeLeft: 0,
      workBoostUsed: 0
    }, () => {
      chrome.runtime.sendMessage({ action: "stopTimer" });
      updateUI(0, "work", true);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // RESET PERIOD (μετακινήθηκε από το status.js)
  // ─────────────────────────────────────────────────────────────
  function showPopupStatus(text, color) {
    const el = document.getElementById("statusMsg");
    if (!el) return;
    el.textContent = text;
    el.style.color = color || "#333";
    clearTimeout(showPopupStatus._t);
    showPopupStatus._t = setTimeout(() => {
      el.textContent = "";
    }, 3000);
  }

  const resetPeriodBtn = document.getElementById("resetBtn");
  if (resetPeriodBtn) {
    resetPeriodBtn.addEventListener("click", () => {
      if (!confirm("Reset the stats for the current period?")) {
        return;
      }

      chrome.storage.local.get(["statsLog"], (res) => {
        const log = res.statsLog || { days: {}, launchStats: {} };
        log.days = {};

        if (!log.launchStats) {
          log.launchStats = {
            todayLaunches: 0,
            todayDate: "",
            periodLaunches: 0,
            lastLaunchDate: "",
            lastLaunchTime: 0
          };
        }
        log.launchStats.periodLaunches = 0;

        chrome.storage.local.set(
          {
            statsLog: log,
            statsPeriodStart: Date.now()
          },
          () => {
            showPopupStatus("✅ Period stats cleared.", "#27ae60");
          }
        );
      });
    });
  }
});