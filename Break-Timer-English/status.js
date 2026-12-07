// status.js
const EN_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDate(dateStr) {
  // "2026-12-04" → "Fri Dec 4"
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const dayName = EN_DAYS[date.getDay()].slice(0, 3);
  return `${dayName} ${EN_MONTHS[m - 1]} ${d}`;
}

function formatDuration(seconds) {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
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

      totalEl.innerText = `Total time: ${formatDuration(res.totalSeconds || 0)}`;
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
    const weekStartStr = `${EN_MONTHS[weekStart.getMonth()]} ${weekStart.getDate()}`;
    infoEl.innerText = `Week starting ${weekStartStr}`;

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
      totalEl.innerText = `Weekly total: ${formatDuration(weekTotal)}`;
    }
  });
}

// Manual week reset
document.getElementById("resetBtn").addEventListener("click", () => {
  if (confirm("Clear the weekly log?")) {
    chrome.storage.local.set({
      weeklyLog: { weekStart: Date.now(), days: {} }
    }, () => {
      updateWeekly();
    });
  }
});

// Update every 1s / 5s
setInterval(updateStatus, 1000);
setInterval(updateWeekly, 5000);
updateStatus();
updateWeekly();