// status.js — Break Timer Status Page (Greek)
const GREEK_DAYS = ["Κυριακή", "Δευτέρα", "Τρίτη", "Τετάρτη", "Πέμπτη", "Παρασκευή", "Σάββατο"];
const GREEK_MONTHS = ["Ιαν", "Φεβ", "Μαρ", "Απρ", "Μάι", "Ιούν", "Ιούλ", "Αύγ", "Σεπ", "Οκτ", "Νοέ", "Δεκ"];

function formatDate(dateStr) {
  // "2026-12-04" → "Τετ 4 Δεκ"
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const dayName = GREEK_DAYS[date.getDay()].slice(0, 3);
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

function formatDateTime(timestamp) {
  if (!timestamp) return "—";
  const d = new Date(timestamp);
  const today = new Date();
  const isToday =
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (isToday) return `Σήμερα ${time}`;
  return `${GREEK_MONTHS[d.getMonth()]} ${d.getDate()}, ${time}`;
}

function getPeriodLabel(type, days) {
  switch (type) {
    case "daily": return "Ημερήσια (τελευταία 1 ημέρα)";
    case "weekly": return "Εβδομαδιαία (τελευταίες 7 ημέρες)";
    case "monthly": return "Μηνιαία (τελευταίες 30 ημέρες)";
    case "custom": return `Προσαρμοσμένη (τελευταίες ${days || 7} ημέρες)`;
    case "never": return "Όλων των εποχών";
    default: return "Εβδομαδιαία (τελευταίες 7 ημέρες)";
  }
}

// ─────────────────────────────────────────────────────────────
// TIMER
// ─────────────────────────────────────────────────────────────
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

// ─────────────────────────────────────────────────────────────
// LAUNCH STATS
// ─────────────────────────────────────────────────────────────
function updateLaunchStats() {
  chrome.storage.local.get(["statsLog"], (res) => {
    const log = res.statsLog || {};
    const ls = log.launchStats || {};
    const todayEl = document.getElementById("launchToday");
    const periodEl = document.getElementById("launchPeriod");
    const lastEl = document.getElementById("launchLast");
    if (!todayEl || !periodEl || !lastEl) return;

    todayEl.innerText = String(ls.todayLaunches || 0);
    periodEl.innerText = String(ls.periodLaunches || 0);
    lastEl.innerText = formatDateTime(ls.lastLaunchTime || 0);
  });
}

// ─────────────────────────────────────────────────────────────
// CONSISTENCY (breaksCompleted / breaksStarted)
// ─────────────────────────────────────────────────────────────
function updateConsistency() {
  chrome.storage.local.get(["statsLog"], (res) => {
    const log = res.statsLog || {};
    const days = log.days || {};

    let totalStarted = 0;
    let totalCompleted = 0;
    for (const key of Object.keys(days)) {
      const d = days[key] || {};
      totalStarted += d.breaksStarted || 0;
      totalCompleted += d.breaksCompleted || 0;
    }

    const fractionEl = document.getElementById("consistencyFraction");
    const barEl = document.getElementById("consistencyBar");
    const percentEl = document.getElementById("consistencyPercent");
    if (!fractionEl || !barEl || !percentEl) return;

    fractionEl.innerText = `${totalCompleted} / ${totalStarted}`;

    if (totalStarted === 0) {
      barEl.style.width = "0%";
      barEl.className = "progress-bar high";
      percentEl.innerText = "— (κανένα διάλειμμα ακόμα)";
      return;
    }

    const pct = Math.round((totalCompleted / totalStarted) * 100);
    barEl.style.width = `${pct}%`;

    let cls = "high";
    let label = "Εξαιρετικά!";
    if (pct < 40) {
      cls = "low";
      label = "Χρειάζεται βελτίωση";
    } else if (pct < 70) {
      cls = "mid";
      label = "Καλά";
    }
    barEl.className = `progress-bar ${cls}`;
    percentEl.innerText = `${pct}% — ${label}`;
  });
}

// ─────────────────────────────────────────────────────────────
// STATS LOG (per-day totals)
// ─────────────────────────────────────────────────────────────
function updateStatsLog() {
  chrome.storage.local.get(
    ["statsLog", "statsPeriodType", "statsPeriodDays", "statsPeriodStart"],
    (res) => {
      const log = res.statsLog || {};
      const days = log.days || {};
      const periodType = res.statsPeriodType || "weekly";
      const periodDays = res.statsPeriodDays || 7;
      const periodStart = res.statsPeriodStart || 0;

      const daysEl = document.getElementById("weeklyDays");
      const totalEl = document.getElementById("weekTotal");
      const infoEl = document.getElementById("weekInfo");
      if (!daysEl || !totalEl || !infoEl) return;

      const label = getPeriodLabel(periodType, periodDays);
      if (periodStart) {
        const startDate = new Date(periodStart);
        const startStr = `${GREEK_MONTHS[startDate.getMonth()]} ${startDate.getDate()}`;
        infoEl.innerText = `${label} — από ${startStr}`;
      } else {
        infoEl.innerText = label;
      }

      const sortedDays = Object.keys(days).sort();
      if (sortedDays.length === 0) {
        daysEl.innerHTML = '<div class="empty">Δεν υπάρχουν δεδομένα ακόμα</div>';
        totalEl.innerText = "";
        return;
      }

      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

      let html = "";
      let totalWork = 0;
      let totalBreak = 0;

      for (const key of sortedDays) {
        const d = days[key] || {};
        const workSec = d.workSeconds || 0;
        const breakSec = d.breakSeconds || 0;
        totalWork += workSec;
        totalBreak += breakSec;

        const isToday = key === todayKey;
        html += `
          <div class="day-row ${isToday ? "today" : ""}">
            <span>${formatDate(key)}${isToday ? " (σήμερα)" : ""}</span>
            <span>${formatDuration(workSec)} εργασία · ${formatDuration(breakSec)} διάλειμμα</span>
          </div>
        `;
      }

      daysEl.innerHTML = html;
      totalEl.innerText =
        `Σύνολο περιόδου: ${formatDuration(totalWork)} εργασία · ${formatDuration(totalBreak)} διάλειμμα`;
    }
  );
}

// ─────────────────────────────────────────────────────────────
// RESET PERIOD
// ─────────────────────────────────────────────────────────────
document.getElementById("resetBtn").addEventListener("click", () => {
  if (confirm("Να γίνει επαναφορά των στατιστικών για την τρέχουσα περίοδο;")) {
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
          updateLaunchStats();
          updateConsistency();
          updateStatsLog();
        }
      );
    });
  }
});

// ─────────────────────────────────────────────────────────────
// INIT + INTERVALS
// ─────────────────────────────────────────────────────────────
setInterval(updateStatus, 1000);
setInterval(updateLaunchStats, 5000);
setInterval(updateConsistency, 5000);
setInterval(updateStatsLog, 5000);

updateStatus();
updateLaunchStats();
updateConsistency();
updateStatsLog();