document.addEventListener("DOMContentLoaded", () => {
  const initialWorkInput = document.getElementById("initialWorkTimeInput"); 
  const workInput = document.getElementById("workTimeInput");
  const breakInput = document.getElementById("breakTimeInput");
  const customMessageInput = document.getElementById("customMessageInput"); 
  const timerDisplay = document.getElementById("timerDisplay");
  const statusDisplay = document.getElementById("statusDisplay");
  const totalTimeDisplay = document.getElementById("totalTimeDisplay"); 
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");
  
  // Στοιχεία Κωδικού και Media
  const passwordSection = document.getElementById("passwordSection");
  const passwordInput = document.getElementById("adminPassword");
  const unlockBtn = document.getElementById("unlockBtn");
  const mainControls = document.getElementById("mainControls");
  const skipMediaCheck = document.getElementById("skipOnMediaCheck");

  // Text templates (from HTML — emoji-safe)
  const txtStatusWork = document.getElementById("txt-status-work");
  const txtStatusBreak = document.getElementById("txt-status-break");
  const txtStatusStopped = document.getElementById("txt-status-stopped");
  const txtStatusPaused = document.getElementById("txt-status-paused");
  const txtTotalTime = document.getElementById("txt-total-time");

  // SHA-256 hash του "12321" — αλλάζει μέσω setup.bat
  const SECRET_PASSWORD_HASH = "5cac0a318669fadfee734fb340a5f5b70b428ac57a9f4b109cb6e150b2ba7e57";

  let lockTimeout;

  // SHA-256 hash function (Web Crypto API)
  async function sha256(text) {
    const buf = new TextEncoder().encode(text);
    const hashBuf = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(hashBuf))
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");
  }

  // Λειτουργία Ξεκλειδώματος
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
    passwordInput.value = ""; // Καθαρισμός του πεδίου κωδικού
  }

  // 🔒 Συνάρτηση για το κλείδωμα του UI
  function lockUI() {
    if (mainControls) mainControls.classList.add("disabled-content");
    if (passwordSection) passwordSection.style.display = "block";
    chrome.storage.local.set({ isUnlocked: false });
  }

  // 🕒 Διαχείριση αυτόματου κλειδώματος (5 λεπτά = 300000ms)
  function startAutoLockTimer() {
    clearTimeout(lockTimeout);
    lockTimeout = setTimeout(() => {
      lockUI();
    }, 5 * 60 * 1000); 
  }

  // Αποθήκευση της επιλογής του Checkbox όταν αλλάζει
  skipMediaCheck.addEventListener("change", () => {
    chrome.storage.local.set({ skipOnMedia: skipMediaCheck.checked });
  });

  // ⚡ Φόρτωση δεδομένων από το storage
  chrome.storage.local.get(["userInitialWorkTime", "userWorkTime", "userBreakTime", "userCustomMessage", "timeLeft", "currentState", "isStopped", "skipOnMedia", "isUnlocked", "totalSeconds"], (data) => {
    initialWorkInput.value = data.userInitialWorkTime || 60; 
    workInput.value = data.userWorkTime || 20;
    breakInput.value = data.userBreakTime || 15;
    skipMediaCheck.checked = data.skipOnMedia || false;
    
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
    const totalMinutes = Math.floor(totalSecs / 60);
    if (totalTimeDisplay && txtTotalTime) {
      totalTimeDisplay.innerText = `${txtTotalTime.innerText}: ${totalMinutes}λ.`;
    }

    const isStopped = data.isStopped !== false;
    updateUI(data.timeLeft || 0, data.currentState || "work", isStopped);
  });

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

  // Ακρόαση live μηνυμάτων από το background.js
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === "tick") {
      updateUI(message.timeLeft, message.currentState, message.isStopped);
      
      if (message.totalSeconds !== undefined && totalTimeDisplay && txtTotalTime) {
        const totalMinutes = Math.floor(message.totalSeconds / 60);
        totalTimeDisplay.innerText = `${txtTotalTime.innerText}: ${totalMinutes}λ.`;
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

  if (customMessageInput) {
    customMessageInput.addEventListener("input", () => {
      chrome.storage.local.set({ userCustomMessage: customMessageInput.value });
    });
  }

  // Έναρξη Timer
  startBtn.addEventListener("click", () => {
    const initTime = parseInt(initialWorkInput.value) || 60; 
    const wTime = parseInt(workInput.value) || 20;
    const bTime = parseInt(breakInput.value) || 15;

    chrome.storage.local.set({
      userInitialWorkTime: initTime, 
      userWorkTime: wTime,
      userBreakTime: bTime,
      workTime: wTime, 
      breakTime: bTime,
      timeLeft: initTime * 60, 
      currentState: "work",
      skipOnMedia: skipMediaCheck.checked,
      isStopped: false
    }, () => {
      chrome.runtime.sendMessage({ action: "startTimer" });
    });
  });

  // Διακοπή Timer
  stopBtn.addEventListener("click", () => {
    chrome.storage.local.set({ isStopped: true, timeLeft: 0 }, () => {
      chrome.runtime.sendMessage({ action: "stopTimer" });
      updateUI(0, "work", true);
    });
  });
});