// status.js
const GREEK_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const GREEK_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDate(dateStr) {
  // "2026-12-04" → "Wed 4 Dec"
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const dayName = GREEK_DAYS[date.getDay()];
  return `${dayName} ${d} ${GREEK_MONTHS[m - 1]}`;
}

function formatDuration(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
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
        stateEl.innerText = "⏸️ Stopped";
        stateEl.style.color = "#888";
        document.title = "⏸️ Stopped | Break Timer";
        return;
      }

      const timeLeft = res.timeLeft || 0;
      const mins = Math.floor(timeLeft / 60).toString().padStart(2, "0");
      const secs = (timeLeft % 60).toString().padStart(2, "0");
      const timeStr = `${mins}:${secs}`;

      timerEl.innerText = timeStr;

      if (res.currentState === "work") {
        stateEl.innerText = "⏳ Work Time";
        stateEl.style.color = "#2ecc71";
        document.title = `⏳ ${timeStr} | Break Timer`;
      } else {
        stateEl.innerText = "🛑 Break!";
        stateEl.style.color = "#e74c3c";
        document.title = `🛑 ${timeStr} | Break Timer`;
      }

      const totalMins = Math.floor((res.totalSeconds || 0) / 60);
      totalEl.innerText = `Total time: ${totalMins}m.`;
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

    // Week: from weekStart to today
    const weekStart = log.weekStart ? new Date(log.weekStart) : new Date();
    const weekStartStr = `${weekStart.getDate()} ${GREEK_MONTHS[weekStart.getMonth()]}`;
    infoEl.innerText = `Week from ${weekStartStr}`;

    // Sort days
    const sortedDays = Object.keys(days).sort();
    if (sortedDays.length === 0) {
      daysEl.innerHTML = '<div class="empty">No data yet</div>';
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
            <span>${formatDate(key)}${isToday ? " (today)" : ""}</span>
            <span>${formatDuration(seconds)}</span>
          </div>
        `;
      }
      daysEl.innerHTML = html;
      totalEl.innerText = `Week total: ${formatDuration(weekTotal)}`;
    }
  });
}

// Manual week reset
document.getElementById("resetBtn").addEventListener("click", () => {
  if (confirm("Reset the weekly log?")) {
    chrome.storage.local.set({
      weeklyLog: { weekStart: Date.now(), days: {} }
    }, () => {
      updateWeekly();
    });
  }
});

// Update every 1s
setInterval(updateStatus, 1000);
setInterval(updateWeekly, 5000);
updateStatus();
updateWeekly();