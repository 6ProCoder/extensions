// status.js
const GREEK_DAYS = ["Κυριακή", "Δευτέρα", "Τρίτη", "Τετάρτη", "Πέμπτη", "Παρασκευή", "Σάββατο"];
const GREEK_MONTHS = ["Ιαν", "Φεβ", "Μαρ", "Απρ", "Μάι", "Ιούν", "Ιούλ", "Αύγ", "Σεπ", "Οκτ", "Νοέ", "Δεκ"];

function formatDate(dateStr) {
  // "2026-12-04" → "Τετ 4 Δεκ"
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const dayName = GREEK_DAYS[date.getDay()];
  return `${dayName} ${d} ${GREEK_MONTHS[m - 1]}`;
}

function formatDuration(seconds) {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return m > 0 ? `${h}ω ${m}λ` : `${h}ω`;
  if (m > 0) return s > 0 ? `${m}λ ${s}δ` : `${m}λ`;
  return `${s}δ`;
}

function updateStatus() {
  chrome.storage.local.get(
    ["timeLeft", "currentState", "isStopped", "totalSeconds"],
    (res) => {
      const timerEl = document.getElementById("timer");
      const stateEl = document.getElementById("state");
      const totalEl = document.getElementById("total");

      if (res.isStopped) {
        timerEl.innerText = "00:00";
        stateEl.innerText = "⏸️ Σταματημένο";
        stateEl.style.color = "#888";
        document.title = "⏸️ Σταματημένο | Break Timer";
        return;
      }

      const timeLeft = res.timeLeft || 0;
      const mins = Math.floor(timeLeft / 60).toString().padStart(2, "0");
      const secs = (timeLeft % 60).toString().padStart(2, "0");
      const timeStr = `${mins}:${secs}`;

      timerEl.innerText = timeStr;

      if (res.currentState === "work") {
        stateEl.innerText = "⏳ Χρόνος Εργασίας";
        stateEl.style.color = "#2ecc71";
        document.title = `⏳ ${timeStr} | Break Timer`;
      } else {
        stateEl.innerText = "🛑 Διάλειμμα!";
        stateEl.style.color = "#e74c3c";
        document.title = `🛑 ${timeStr} | Break Timer`;
      }

      totalEl.innerText = `Συνολικός χρόνος: ${formatDuration(res.totalSeconds || 0)}`;
    }
  );
}

function updateWeekly() {
  chrome.storage.local.get(["weeklyLog"], (res) => {
    const log = res.weeklyLog || { weekStart: 0, days: {} };
    const days = log.days || {};

    const daysEl = document.getElementById("weeklyDays");
    const totalEl = document.getElementById("weekTotal");
    const infoEl = document.getElementById("weekInfo");

    // Εβδομάδα: από weekStart έως σήμερα
    const weekStart = log.weekStart ? new Date(log.weekStart) : new Date();
    const weekStartStr = `${weekStart.getDate()} ${GREEK_MONTHS[weekStart.getMonth()]}`;
    infoEl.innerText = `Εβδομάδα από ${weekStartStr}`;

    // Ταξινόμηση ημερών
    const sortedDays = Object.keys(days).sort();
    if (sortedDays.length === 0) {
      daysEl.innerHTML = '<div class="empty">Δεν υπάρχουν δεδομένα ακόμα</div>';
    } else {
      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      let html = "";
      let weekTotal = 0;
      for (const key of sortedDays) {
        const seconds = days[key] || 0;
        weekTotal += seconds;
        const isToday = key === todayKey;
        html += `
          <div class="day-row ${isToday ? "today" : ""}">
            <span>${formatDate(key)}${isToday ? " (σήμερα)" : ""}</span>
            <span>${formatDuration(seconds)}</span>
          </div>
        `;
      }
      daysEl.innerHTML = html;
      totalEl.innerText = `Σύνολο εβδομάδας: ${formatDuration(weekTotal)}`;
    }
  });
}

// Reset εβδομάδας (χειροκίνητο)
document.getElementById("resetBtn").addEventListener("click", () => {
  if (confirm("Να καθαριστεί η εβδομαδιαία καταγραφή;")) {
    chrome.storage.local.set({
      weeklyLog: { weekStart: Date.now(), days: {} }
    }, () => {
      updateWeekly();
    });
  }
});

// Ενημέρωση κάθε 1"
setInterval(updateStatus, 1000);
setInterval(updateWeekly, 5000);
updateStatus();
updateWeekly();