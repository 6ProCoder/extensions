document.addEventListener("DOMContentLoaded", () => {
  const initialWorkInput = document.getElementById("initialWorkTimeInput");
  const workInput = document.getElementById("workTimeInput");
  const breakInput = document.getElementById("breakTimeInput");
  const workBoostMinInput = document.getElementById("workBoostMinInput");
  const workBoostLimitInput = document.getElementById("workBoostLimitInput");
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

  // Text templates (from HTML — emoji-safe)
  const txtStatusWork = document.getElementById("txt-status-work");
  const txtStatusBreak = document.getElementById("txt-status-break");
  const txtStatusStopped = document.getElementById("txt-status-stopped");
  const txtStatusPaused = document.getElementById("txt-status-paused");
  const txtTotalTime = document.getElementById("txt-total-time");

  // SHA-256 hash of "12321" — changed via setup.bat
  const SECRET_PASSWORD_HASH = "5cac0a318669fadfee734fb340a5f5b70b428ac57a9f4b109cb6e150b2ba7e57";

  const ADULTS_MESSAGE = `Τα μάτια και ο εγκέφαλός σου χρειάζονται σκοτάδι.<br><strong style="all: initial !important; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif !important; font-size: 24px !important; font-weight: bold !important; color: #ffffff !important;">Σήκω τώρα, πιες λίγο νερό και κοίταξε μακριά</strong> <br> από την οθόνη για να προλάβεις τη ζαλάδα.`;

  const KIDS_MESSAGE = `Αρκετό παιχνίδι για τώρα!<br><strong style="all: initial!important? font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif!important? font-size: 24px!important? font-weight: bold!important? color: #ffffff!important?">Ώρα για διάβασμα και άνοιξε τα βιβλία σου</strong> <br> θα ξαναπαίξουμε αργότερα.`;

  let lockTimeout;

  function formatPrettyDuration(seconds) {
    const safe = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    if (h > 0) return m > 0 ? `${h}ω ${m}λ` : `${h}ω`;
    if (m > 0) return s > 0 ? `${m}λ ${s}δ` : `${m}λ`;
    return `${s}δ`;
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
      alert("Λάθος κωδικός!");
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
      "totalSeconds"
    ],
    (data) => {
      initialWorkInput.value = data.userInitialWorkTime || 60;
      workInput.value = data.userWorkTime || 20;
      breakInput.value = data.userBreakTime || 15;
      workBoostMinInput.value = data.workBoostMinutes ?? 5;
      workBoostLimitInput.value = data.workBoostLimit ?? 2;
      skipMediaCheck.checked = data.skipOnMedia || false;
      enableSkipBtnCheck.checked = data.enableSkipBtn !== false;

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
      statusDisplay.innerText = txtStatusStopped ? txtStatusStopped.innerText : "Σταματημένο";
      statusDisplay.style.color = "#7f8c8d";
      timerDisplay.innerText = "00:00";
      return;
    }
    const minutes = Math.floor(timeLeft / 60).toString().padStart(2, "0");
    const seconds = (timeLeft % 60).toString().padStart(2, "0");
    timerDisplay.innerText = `${minutes}:${seconds}`;

    if (state === "work") {
      statusDisplay.innerText = txtStatusWork ? txtStatusWork.innerText : "Χρόνος Εργασίας";
      statusDisplay.style.color = "#2ecc71";
    } else {
      statusDisplay.innerText = txtStatusBreak ? txtStatusBreak.innerText : "Διάλειμμα!";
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

    chrome.storage.local.set({
      userInitialWorkTime: initTime,
      userWorkTime: wTime,
      userBreakTime: bTime,
      workTime: wTime,
      breakTime: bTime,
      workBoostMinutes: boostMin,
      workBoostLimit: boostLim,
      workBoostUsed: 0,
      timeLeft: initTime * 60,
      currentState: "work",
      skipOnMedia: skipMediaCheck.checked,
      enableSkipBtn: enableSkipBtnCheck.checked,
      isStopped: false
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
});