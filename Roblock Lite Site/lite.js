const POLL_MS = 10000;            // diki sou katastasi (kathe 10s)
const FRIENDS_COOLDOWN_SEC = 30;  // cooldown ananeosis filon (se deuterolepta)
const MAX_HISTORY = 100;          // megista paixnidia xoris ⭐

const DEFAULT_PROMPT = `Search the web for all currently active promo codes for the Roblox game "{gameName}" (ID: "{gameId}"). 

Organize the output into a clean, punchy bulleted list strictly categorized into the following three sections (in this exact order):

1. **New Codes** (The latest, recently released active codes)
2. **Active Codes** (Older codes that are still confirmed working)
3. **Unverified / Potentially Active** (Very recent codes that are not yet 100% confirmed—briefly note that they might not work)

Rules:
- For each code, clearly state the **Code** (in bold or code blocks) and its exact **Reward**.
- Strictly EXCLUDE any codes that are confirmed expired.
- If a category has no codes, omit that section entirely.
- **Language Rule:** Detect the language of the user's request or browser locale context, and write the entire response (headings, rewards, and notes) in that exact same language. Keep the actual Roblox promo codes in their original exact spelling/casing.`;

const main = document.getElementById("main");
let view = location.hash.slice(1) || "home";
let cur = null;                // trexousa katastasi
let curError = "";
let friends = null;            // null = den fortothike akoma
let friendsError = false;
let friendsLoading = false;
let friendsCooldown = 0;       // ypoloipa deuterolepta cooldown
let friendsCooldownTimer = null;
let continueSyncStatus = "";   // "api" | "fallback" | ""
let searchTerm = "";
let sortBy = "recent";         // "recent" | "oldest" | "playtime" | "count" | "name_asc" | "name_desc" | "fav_first"
let listEl = null;

let autoRejoin = false;
let autoRejoinAttempts = 0;
let lastPlayingGame = null;    // { placeId, gameId, name }
let openNotePlaceId = null;    // poio paixnidi exei anoixto to panel VIP/Note
let friendIcons = new Map();      // placeId -> game icon (for server groups)
let homeSections = null;         // { recent, recommended }
let homeLoading = false;
let homeError = false;
let homeLoadedAt = 0;
let iconFetchInProgress = false;

// Katagrafi xronou paixnidiou & eidopoiiseon
let lastTickTime = Date.now();
let sessionStartTime = null;
let sessionNotified = false;

// ---------- helpers ----------
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v;
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else e[k] = v;
  }
  kids.flat().forEach((c) => c && e.append(c));
  return e;
}

function showToast(text, duration = 4500) {
  const existing = document.getElementById("rb-toast");
  if (existing) existing.remove();
  const t = h("div", { id: "rb-toast", class: "toast", textContent: text });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), duration);
}

let q = Promise.resolve();
const enqueue = (fn) => (q = q.then(fn).catch((e) => console.warn(e)));

function formatPlaytime(ms) {
  const totalMin = Math.floor((ms || 0) / 60000);
  if (totalMin < 1) return "<1m";
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${mins}m`;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

// Eksagogi Place ID apo Roblox URL (p.x. https://www.roblox.com/games/2753915549/Blox-Fruits)
function extractPlaceIdFromUrl(input) {
  const str = (input || "").trim();
  if (!str) return null;
  if (/^\d+$/.test(str)) return Number(str);
  const match = str.match(/roblox\.com\/(?:[a-z]{2}\/)?games\/(\d+)/i);
  if (match && match[1]) return Number(match[1]);
  const paramMatch = str.match(/[?&]placeId=(\d+)/i);
  if (paramMatch && paramMatch[1]) return Number(paramMatch[1]);
  return null;
}

// ---- AI providers & theme --------------------------------------------------------------------
// label  = name shown in Settings, btn = text used in "Ask ..." buttons.
// build(text, customUrl) must return the final URL (prompt passed through encodeURIComponent).
const AI_PROVIDERS = {
  google:     { label: "Google AI (udm=50)",   btn: "Google AI",
                build: (t) => "https://www.google.com/search?udm=50&q=" + encodeURIComponent(t) },
  chatgpt:    { label: "ChatGPT Search",       btn: "ChatGPT",
                build: (t) => "https://chatgpt.com/?hints=search&q=" + encodeURIComponent(t) },
  perplexity: { label: "Perplexity AI",        btn: "Perplexity",
                build: (t) => "https://www.perplexity.ai/search?q=" + encodeURIComponent(t) },
  duckai:     { label: "Duck.ai",              btn: "Duck.ai",
                build: (t) => "https://duckduckgo.com/?ia=chat&q=" + encodeURIComponent(t) },
  custom:     { label: "Custom AI (my own URL)", btn: "AI",
                build: (t, customUrl) => buildCustomAiUrl(customUrl, t) },
  // No AI is opened: the button just copies the finished prompt to the clipboard
  copy:       { label: "Copy Prompt (paste it in any AI)", btn: "Copy Prompt", build: null }
};
const DEFAULT_AI = "google";
let selectedAI = DEFAULT_AI;      // cached copy of chrome.storage.local "selectedAI"

// Custom URL: if it contains {prompt} -> replace it, otherwise append the encoded prompt at the end.
function buildCustomAiUrl(customUrl, text) {
  const base = (customUrl || "").trim();
  if (!base) throw new Error("Custom AI URL is empty - set it in Settings.");
  if (!/^https?:\/\//i.test(base)) throw new Error("Custom AI URL must start with http:// or https://");
  const enc = encodeURIComponent(text);
  return /\{prompt\}/i.test(base) ? base.replace(/\{prompt\}/gi, () => enc) : base + enc;
}

function getAI(key) { return AI_PROVIDERS[key] || AI_PROVIDERS[DEFAULT_AI]; }
function askLabel() { return selectedAI === "copy" ? "📋 Copy Prompt" : "🤖 Ask " + getAI(selectedAI).btn; }
function askTitle() {
  return selectedAI === "copy"
    ? "Copy the promo codes prompt to the clipboard (paste it in any AI)"
    : "Ask " + getAI(selectedAI).btn + " about promo codes (opens in a small popup)";
}

async function copyTextToClipboard(text) {
  try { await navigator.clipboard.writeText(text); return; } catch {}
  const ta = document.createElement("textarea"); // fallback
  ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  if (!ok) throw new Error("Could not copy to the clipboard");
}

// Updates every "Ask AI" button that is currently on screen
function refreshAskButtons() {
  document.querySelectorAll("[data-ask-ai]").forEach((b) => {
    if (b.dataset.askAi === "full") b.textContent = askLabel();
    b.title = askTitle();
  });
}

// ---- Theme: "dark" (default, your original look) | "light" -----------------------------------
// Dark = untouched original CSS. Light = a real stylesheet (no invert hack): light surfaces, dark text,
// dark icons (currentColor), and emojis/badges/placeholders sit on clean bordered backgrounds.
// Inline colors in this file use var(--rb-*) so they follow the theme.
const THEME_STYLE_ID = "rb-theme-style";
const THEME_CSS = `
html { --rb-ph-bg:#2e3134; --rb-ph-fg:#aaa; --rb-ph2-bg:#333; --rb-muted:#ccc; --rb-accent:#81d4fa; --rb-line:#333; }
html.theme-dark { color-scheme: dark; }

html.theme-light {
  color-scheme: light;
  --rb-bg:#f4f6f8; --rb-surface:#ffffff; --rb-surface2:#f6f8fa; --rb-line:#d0d7de; --rb-text:#1f2328; --rb-muted:#57606a;
  --rb-accent:#0550ae; --rb-ph-bg:#e6eaee; --rb-ph-fg:#57606a; --rb-ph2-bg:#e6eaee;
}
html.theme-light, html.theme-light body { background:var(--rb-bg) !important; color:var(--rb-text) !important; }
html.theme-light header, html.theme-light nav { background:var(--rb-surface) !important; border-color:var(--rb-line) !important; color:var(--rb-text) !important; }
html.theme-light nav button { background:transparent !important; color:var(--rb-muted) !important; border-color:transparent !important; text-shadow:none !important; filter:none !important; }
html.theme-light nav button:hover { background:#eaeef2 !important; color:var(--rb-text) !important; }
html.theme-light nav button.active { background:#ddf4ff !important; color:#0969da !important; }
html.theme-light h1, html.theme-light h2, html.theme-light h3, html.theme-light h4,
html.theme-light .name, html.theme-light .tname, html.theme-light .section-header, html.theme-light .subhead { color:var(--rb-text) !important; text-shadow:none !important; }
html.theme-light .sub, html.theme-light .note, html.theme-light .status, html.theme-light .empty,
html.theme-light .setting-row span, html.theme-light label { color:var(--rb-muted) !important; text-shadow:none !important; }
html.theme-light .setting-row label { color:var(--rb-text) !important; }
html.theme-light a { color:#0969da !important; }

/* surfaces */
html.theme-light .card, html.theme-light .tile, html.theme-light .setting-box, html.theme-light .server-card,
html.theme-light .row, html.theme-light .chip, html.theme-light .carousel > *, html.theme-light .pin {
  background:var(--rb-surface) !important; border:1px solid var(--rb-line) !important; color:var(--rb-text) !important;
  box-shadow:0 1px 2px rgba(31,35,40,.06) !important;
}
html.theme-light .bar, html.theme-light .tabs, html.theme-light .server-head { background:transparent !important; color:var(--rb-text) !important; }

/* emojis, icons, placeholders, badges: clean background + border so they never get lost */
html.theme-light .icon, html.theme-light .ph, html.theme-light .round {
  background:var(--rb-ph-bg) !important; color:var(--rb-ph-fg) !important; border:1px solid var(--rb-line) !important;
  text-shadow:none !important; filter:none !important; opacity:1 !important;
}
html.theme-light .badge { background:#eaeef2 !important; color:var(--rb-text) !important; border:1px solid var(--rb-line) !important; text-shadow:none !important; }
html.theme-light .badge.time { background:#ddf4ff !important; color:#0550ae !important; border-color:#b6e3ff !important; }
html.theme-light .star { color:#8c959f !important; text-shadow:none !important; filter:none !important; }
html.theme-light .star.on { color:#bf8700 !important; }

/* buttons */
html.theme-light .btn { background:var(--rb-surface2) !important; color:var(--rb-text) !important; border:1px solid var(--rb-line) !important; text-shadow:none !important; filter:none !important; }
html.theme-light .btn:hover:not(:disabled) { background:#eaeef2 !important; }
html.theme-light .btn.primary { background:#0969da !important; color:#fff !important; border-color:#0969da !important; }
html.theme-light .btn.green   { background:#1a7f37 !important; color:#fff !important; border-color:#1a7f37 !important; }
html.theme-light .btn.purple  { background:#8250df !important; color:#fff !important; border-color:#8250df !important; }
html.theme-light .btn.danger  { background:#cf222e !important; color:#fff !important; border-color:#cf222e !important; }
html.theme-light .btn.fav     { background:#bf8700 !important; color:#fff !important; border-color:#bf8700 !important; }
html.theme-light .btn:disabled { opacity:.55 !important; }
html.theme-light .tabbtn { background:var(--rb-surface2) !important; color:var(--rb-text) !important; border:1px solid var(--rb-line) !important; text-shadow:none !important; }
html.theme-light .tabbtn.active { background:#0969da !important; color:#fff !important; border-color:#0969da !important; }

/* form controls */
html.theme-light input, html.theme-light select, html.theme-light textarea {
  background:#fff !important; color:var(--rb-text) !important; border:1px solid var(--rb-line) !important;
}
html.theme-light input::placeholder, html.theme-light textarea::placeholder { color:#6e7781 !important; }
html.theme-light .toast { background:#1f2328 !important; color:#fff !important; }

/* images & logos: no inherited filters/blend/opacity; clean backing + hairline border so white/transparent art never vanishes */
html.theme-light img, html.theme-light picture, html.theme-light svg, html.theme-light canvas {
  filter:none !important; mix-blend-mode:normal !important; opacity:1 !important; -webkit-filter:none !important;
}
html.theme-light img { background-color:#e6eaee !important; outline:1px solid var(--rb-line); outline-offset:-1px; }
html.theme-light img[src^="data:image/svg"], html.theme-light img[src$=".svg"] { background-color:#e6eaee !important; border-radius:6px; }
/* extension logo / brand / AI icons are usually white art: put them on a dark chip */
html.theme-light header img, html.theme-light nav img, html.theme-light .logo, html.theme-light .logo img,
html.theme-light [class*="logo"] img, html.theme-light [class*="brand"] img, html.theme-light img[alt*="logo" i],
html.theme-light img[src*="icon"], html.theme-light img[src*="logo"] {
  background-color:#1f2328 !important; border-radius:8px; padding:2px; box-sizing:content-box; outline:none !important;
}
html.theme-light .tile img, html.theme-light .card img, html.theme-light .carousel img, html.theme-light .agrid img {
  background-color:#e6eaee !important; padding:0; outline:1px solid var(--rb-line); outline-offset:-1px;
}
html.theme-light .logo svg, html.theme-light [class*="logo"] svg { color:var(--rb-text) !important; }
html.theme-light svg:not([fill]) { fill:currentColor; }
html.theme-light svg [fill="none"] { fill:none !important; }
html.theme-light svg [stroke]:not([stroke="none"]):not([stroke="currentColor"]):not([stroke^="url"]) { stroke:currentColor; }

/* SVG icons: dark by default, white fills/strokes become currentColor, no light filters/shadows */
html.theme-light svg { color:var(--rb-text); filter:none !important; }
html.theme-light button svg, html.theme-light .btn svg, html.theme-light nav svg { color:inherit; }
html.theme-light svg [fill="#fff"], html.theme-light svg [fill="#ffffff"], html.theme-light svg [fill="white"],
html.theme-light svg [fill="#FFF"], html.theme-light svg [fill="#FFFFFF"],
html.theme-light svg [style*="fill:#fff"], html.theme-light svg [style*="fill: #fff"], html.theme-light svg [style*="fill:white"] { fill:currentColor !important; }
html.theme-light svg [stroke="#fff"], html.theme-light svg [stroke="#ffffff"], html.theme-light svg [stroke="white"],
html.theme-light svg [stroke="#FFF"], html.theme-light svg [stroke="#FFFFFF"],
html.theme-light svg [style*="stroke:#fff"], html.theme-light svg [style*="stroke: #fff"], html.theme-light svg [style*="stroke:white"] { stroke:currentColor !important; }
`;
function ensureThemeStyle() {
  if (document.getElementById(THEME_STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = THEME_STYLE_ID;
  st.textContent = THEME_CSS;
  (document.head || document.documentElement).appendChild(st);
}
// theme: "dark" | "light" | "auto" (auto = follows the browser / OS color scheme)
let themePref = "dark";
const lightMQ = window.matchMedia("(prefers-color-scheme: light)");
function applyTheme(theme) {
  ensureThemeStyle();
  themePref = theme === "light" || theme === "auto" ? theme : "dark";
  const light = themePref === "light" || (themePref === "auto" && lightMQ.matches);
  document.documentElement.classList.toggle("theme-light", light);
  document.documentElement.classList.toggle("theme-dark", !light);
}
lightMQ.addEventListener("change", () => { if (themePref === "auto") applyTheme("auto"); });
async function loadPrefs() {
  try {
    const { theme = "dark", selectedAI: ai = DEFAULT_AI } = await chrome.storage.local.get(["theme", "selectedAI"]);
    selectedAI = AI_PROVIDERS[ai] ? ai : DEFAULT_AI;   // unknown/old values (e.g. brave/ecosia) fall back to Google AI
    applyTheme(theme);
  } catch { applyTheme("dark"); }
  refreshAskButtons();
}
// Keep everything in sync if the value changes from another extension page
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.theme) applyTheme(changes.theme.newValue || "dark");
  if (changes.selectedAI) {
    selectedAI = AI_PROVIDERS[changes.selectedAI.newValue] ? changes.selectedAI.newValue : DEFAULT_AI;
    refreshAskButtons();
  }
});
loadPrefs(); // apply theme as early as possible

// ---- Ask AI (Google AI / ChatGPT / Perplexity / Duck.ai / Custom URL) -------------------------------------------------------------------------
// lite.js runs in an extension page (lite.html), NOT in a content script, so it may call
// chrome.windows.* directly. No inline onclick is used anywhere (addEventListener only).
async function openGoogleAIWindow(url) {
  // Reuse the popup if it is still open
  try {
    const { aiPopupWindowId } = await chrome.storage.session.get("aiPopupWindowId");
    if (aiPopupWindowId) {
      const win = await chrome.windows.get(aiPopupWindowId, { populate: true });
      const tab = win.tabs && win.tabs[0];
      if (tab) {
        await chrome.tabs.update(tab.id, { url });
        await chrome.windows.update(win.id, { focused: true });
        return;
      }
    }
  } catch {} // window was closed -> create a new one

  const base = { url, type: "popup", width: 480, height: 750 };
  let win;
  try {
    // Try to dock it near the right edge of the current window
    const cur = await chrome.windows.getLastFocused();
    const pos = Number.isFinite(cur.left) && Number.isFinite(cur.width)
      ? { left: Math.max(0, cur.left + cur.width - 500), top: Math.max(0, (cur.top || 0) + 40) }
      : {};
    win = await chrome.windows.create({ ...base, ...pos });
  } catch (e) {
    console.warn("Popup with position failed, retrying without it:", e);
    win = await chrome.windows.create(base); // e.g. "Invalid value for bounds"
  }
  try { await chrome.storage.session.set({ aiPopupWindowId: win.id }); } catch {}
}

// "Ask AI": builds the prompt and opens the selected AI (Google AI Mode by default) in a small
// popup window (no API key, no new tab). Function name kept for compatibility.
async function askGoogleAI(name, placeId, btn) {
  const old = btn.textContent;
  try {
    const { customPrompt, selectedAI: savedAI, customAiUrl } =
      await chrome.storage.local.get(["customPrompt", "selectedAI", "customAiUrl"]);
    const provider = getAI(savedAI);
    const text = (customPrompt || DEFAULT_PROMPT)
      .replace(/{gameName}/g, name)
      .replace(/{gameId}/g, placeId || "Unknown");
    if (savedAI === "copy") {
      await copyTextToClipboard(text);
      btn.textContent = /Ask|Copy/.test(old) ? "Copied ✔" : "✔";
      showToast("📋 Prompt copied! Paste it in your favorite AI.");
      setTimeout(() => (btn.textContent = old), 1800);
      return;
    }
    const url = provider.build(text, customAiUrl);   // throws a readable error for an empty/invalid Custom URL
    try {
      await openGoogleAIWindow(url);
    } catch (directErr) {
      // Fallback: let the service worker open it
      console.warn("Direct popup failed, asking background.js:", directErr);
      const res = await chrome.runtime.sendMessage({ type: "ASK_GOOGLE_AI", url, ai: savedAI || DEFAULT_AI });
      if (!res || res.ok === false) throw new Error((res && res.error) || directErr.message || "Could not open " + provider.label);
    }
    btn.textContent = /Ask|Copy/.test(old) ? "Opened ✔" : "✔";
  } catch (err) {
    console.error("Ask AI failed:", err);
    btn.textContent = /Ask|Copy/.test(old) ? "Failed ✖" : "✖";
    showToast("⚠️ Ask " + getAI(selectedAI).btn + ": " + (err && err.message ? err.message : err));
  }
  setTimeout(() => (btn.textContent = old), 1800);
}

function makeCopyLinkBtn(url) {
  const btn = h("button", {
    class: "btn primary",
    type: "button",
    textContent: "📋 Copy link"
  });

  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(url);
      const oldText = btn.textContent;
      const oldClass = btn.className;

      btn.textContent = "Copied! ✔";
      btn.className = "btn";

      setTimeout(() => {
        btn.textContent = oldText;
        btn.className = oldClass;
      }, 1800);
    } catch (err) {
      console.error("Copy failed:", err);
    }
  });

  return btn;
}

function makeDirectJoinBtn(placeId, followUserId = null, gameInstanceId = null, label = "▶ Join") {
  const btn = h("button", { class: "btn green", textContent: label, title: "Launch directly in the Roblox Client" });
  btn.addEventListener("click", async () => {
    const oldText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "⏳...";
    try {
      await RB.launchGame(placeId, followUserId, gameInstanceId);
    } finally {
      setTimeout(() => {
        btn.disabled = false;
        btn.textContent = oldText;
      }, 2000);
    }
  });
  return btn;
}

function makeServerHopBtn(placeId, mode = "empty", excludeGameId = null) {
  const isEmpty = mode === "empty";
  const label = isEmpty ? "⚡ Empty" : "📶 Low Ping";
  const title = isEmpty
    ? "Server hop to the public server with the fewest players"
    : "Server hop to the public server with the lowest ping";

  const btn = h("button", {
    class: "btn " + (isEmpty ? "purple" : "teal"),
    textContent: label,
    title
  });

  btn.addEventListener("click", async () => {
    const oldText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "⏳...";
    try {
      const srv = await RB.serverHop(placeId, mode, excludeGameId);
      if (srv) {
        const info = srv.ping ? ` (${srv.playing}/${srv.maxPlayers} players · ${srv.ping}ms)` : ` (${srv.playing}/${srv.maxPlayers} players)`;
        showToast(`🚀 Joining server${info}`);
      }
    } catch (err) {
      showToast("⚠️ " + (err.message || "Server hop failed"));
    } finally {
      setTimeout(() => {
        btn.disabled = false;
        btn.textContent = oldText;
      }, 2500);
    }
  });

  return btn;
}

function makeAvatarThumb(avatarUrl, name = "?") {
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  const placeholder = h("div", {
    style: "width:40px; height:40px; border-radius:50%; background:var(--rb-ph-bg,#2e3134); color:var(--rb-ph-fg,#aaa); display:flex; align-items:center; justify-content:center; font-size:15px; font-weight:bold; flex:none;",
    textContent: initial || "👤"
  });

  if (!avatarUrl) return placeholder;

  const img = h("img", {
    class: "round",
    src: avatarUrl,
    alt: "",
    loading: "lazy",
    style: "opacity:0; transition: opacity 0.25s ease;"
  });

  let retries = 0;
  img.addEventListener("load", () => {
    img.style.opacity = "1";
  });

  img.addEventListener("error", () => {
    if (retries < 2) {
      retries++;
      setTimeout(() => {
        const sep = avatarUrl.includes("?") ? "&" : "?";
        img.src = `${avatarUrl}${sep}retry=${retries}`;
      }, 2000 * retries);
    } else {
      img.replaceWith(placeholder);
    }
  });

  return img;
}

function makeGameThumb(iconUrl) {
  const placeholder = h("div", {
    style: "width:40px; height:40px; border-radius:8px; background:var(--rb-ph-bg,#2e3134); color:var(--rb-ph-fg,#aaa); display:flex; align-items:center; justify-content:center; font-size:18px; flex:none;",
    textContent: "🎮"
  });

  if (!iconUrl) return placeholder;

  const img = h("img", {
    src: iconUrl,
    alt: "",
    loading: "lazy",
    style: "opacity:0; transition: opacity 0.25s ease;"
  });

  let retries = 0;
  img.addEventListener("load", () => {
    img.style.opacity = "1";
  });

  img.addEventListener("error", () => {
    if (retries < 2) {
      retries++;
      setTimeout(() => {
        const sep = iconUrl.includes("?") ? "&" : "?";
        img.src = `${iconUrl}${sep}retry=${retries}`;
      }, 2000 * retries);
    } else {
      img.replaceWith(placeholder);
    }
  });

  return img;
}

const fmtDate = (ts) => new Date(ts).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });

// ---------- history, Playtime & Notifications ----------
let lastRecorded = null;

async function fillMissingIcons(retryRound = 0) {
  if (iconFetchInProgress && retryRound === 0) return;
  iconFetchInProgress = true;

  try {
    const { history = [] } = await chrome.storage.local.get("history");
    const missing = history.filter((x) => !x.iconUrl && x.placeId);
    if (!missing.length) {
      iconFetchInProgress = false;
      return;
    }

    let updated = false;
    let hasPending = false;

    for (let i = 0; i < missing.length; i += 25) {
      const batch = missing.slice(i, i + 25);
      const ids = batch.map((x) => x.placeId).join(",");

      const res = await fetch(
        `https://thumbnails.roblox.com/v1/places/gameicons?placeIds=${ids}&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false`
      );
      if (!res.ok) continue;

      const json = await res.json();
      if (!json.data) continue;

      for (const d of json.data) {
        if (d.state === "Completed" && d.imageUrl) {
          const item = history.find((x) => Number(x.placeId) === Number(d.targetId));
          if (item && !item.iconUrl) {
            item.iconUrl = d.imageUrl;
            updated = true;
          }
        } else if (d.state === "Pending") {
          hasPending = true;
        }
      }

      if (i + 25 < missing.length) {
        await new Promise((r) => setTimeout(r, 200));
      }
    }

    if (updated) {
      await chrome.storage.local.set({ history });
      if (listEl) refreshList();
    }

    if (hasPending && retryRound < 3) {
      setTimeout(() => fillMissingIcons(retryRound + 1), 2500);
      return;
    }
  } catch (err) {
    console.warn("Error loading icons:", err);
  }

  iconFetchInProgress = false;
}

async function syncContinueHistory() {
  try {
    const apiGames = await RB.getContinueGames();
    continueSyncStatus = "api";

    enqueue(async () => {
      const { history = [] } = await chrome.storage.local.get("history");
      const now = Date.now();

      apiGames.forEach((g, idx) => {
        const existing = history.find((x) => Number(x.placeId) === Number(g.placeId));
        const syntheticTimestamp = now - idx * 1000;
        if (existing) {
          existing.name = g.name || existing.name;
          existing.url = g.url || existing.url;
          if (g.iconUrl) existing.iconUrl = g.iconUrl;
          if (typeof existing.playTimeMs !== "number") existing.playTimeMs = 0;
          if (idx === 0 && existing.lastPlayed < now - 60000) {
            existing.lastPlayed = syntheticTimestamp;
          }
        } else {
          history.push({
            placeId: g.placeId,
            name: g.name,
            url: g.url,
            iconUrl: g.iconUrl || "",
            fav: false,
            count: 1,
            playTimeMs: 0,
            lastPlayed: syntheticTimestamp
          });
        }
      });

      history.sort((a, b) => b.lastPlayed - a.lastPlayed);
      let n = 0;
      const out = history.filter((x) => x.fav || n++ < MAX_HISTORY);
      await chrome.storage.local.set({ history: out });
      if (listEl) refreshList();
      fillMissingIcons();
    });
  } catch (e) {
    console.warn("Continue API unavailable, using local fallback:", e.message);
    continueSyncStatus = "fallback";
  }
}

async function checkPlaytimeNotification(gameName, iconUrl) {
  if (!sessionStartTime || sessionNotified) return;
  const { notifyEnabled = false, notifyMinutes = 60 } = await chrome.storage.local.get([
    "notifyEnabled",
    "notifyMinutes"
  ]);

  if (!notifyEnabled || !notifyMinutes || notifyMinutes <= 0) return;

  const elapsedMs = Date.now() - sessionStartTime;
  const limitMs = notifyMinutes * 60 * 1000;

  if (elapsedMs >= limitMs) {
    sessionNotified = true;
    const msgText = `You've been playing for ${formatPlaytime(elapsedMs)} straight (${gameName}). You've reached your limit of ${notifyMinutes} minutes!`;
    showToast("⏰ " + msgText, 8000);
    chrome.runtime.sendMessage({
      type: "NOTIFY_PLAYTIME",
      text: msgText,
      iconUrl: iconUrl || ""
    });
  }
}

function recordPlay(s, deltaMs) {
  if (s.status !== "playing" || !s.placeId) {
    lastRecorded = null;
    sessionStartTime = null;
    sessionNotified = false;
    return;
  }

  if (!sessionStartTime) {
    sessionStartTime = Date.now();
    sessionNotified = false;
  }

  const safeDelta = deltaMs > 0 && deltaMs < 60000 ? deltaMs : 0;

  enqueue(async () => {
    const { history = [] } = await chrome.storage.local.get("history");
    const now = Date.now();
    let e = history.find((x) => Number(x.placeId) === Number(s.placeId));
    if (!e) {
      e = {
        placeId: s.placeId,
        name: s.gameName,
        url: s.gameUrl,
        iconUrl: s.iconUrl,
        fav: false,
        count: 0,
        playTimeMs: 0,
        lastPlayed: now
      };
      history.push(e);
    }
    if (lastRecorded !== s.placeId) {
      e.count++;
      lastRecorded = s.placeId;
    }
    e.playTimeMs = (e.playTimeMs || 0) + safeDelta;
    e.lastPlayed = now;
    e.name = s.gameName;
    e.url = s.gameUrl;
    if (s.iconUrl) e.iconUrl = s.iconUrl;

    history.sort((a, b) => b.lastPlayed - a.lastPlayed);
    let n = 0;
    const out = history.filter((x) => x.fav || n++ < MAX_HISTORY);
    await chrome.storage.local.set({ history: out });
    if (listEl) refreshList();
  });

  checkPlaytimeNotification(s.gameName, s.iconUrl);
}

function toggleFav(placeId) {
  enqueue(async () => {
    const { history = [] } = await chrome.storage.local.get("history");
    const e = history.find((x) => Number(x.placeId) === Number(placeId));
    if (e) e.fav = !e.fav;
    await chrome.storage.local.set({ history });
    if (listEl) refreshList();
  });
}

function updateGameMeta(placeId, data) {
  enqueue(async () => {
    const { history = [] } = await chrome.storage.local.get("history");
    const e = history.find((x) => Number(x.placeId) === Number(placeId));
    if (e) {
      Object.assign(e, data);
      await chrome.storage.local.set({ history });
      if (listEl) refreshList();
    }
  });
}

async function playRandomFromHistory(onlyFav = false) {
  const { history = [] } = await chrome.storage.local.get("history");
  const pool = history.filter((e) => (!onlyFav || e.fav) && e.placeId);
  if (!pool.length) {
    showToast(onlyFav ? "⚠️ No favorite games to pick from." : "⚠️ Your history is empty.");
    return;
  }
  const picked = pool[Math.floor(Math.random() * pool.length)];
  showToast(`🎲 Random pick: ${picked.name}`);
  await RB.launchGame(picked.placeId);
}

// ---------- friends cooldown & manual refresh ----------
function startFriendsCooldown() {
  friendsCooldown = FRIENDS_COOLDOWN_SEC;
  if (friendsCooldownTimer) clearInterval(friendsCooldownTimer);
  friendsCooldownTimer = setInterval(() => {
    friendsCooldown--;
    if (friendsCooldown <= 0) {
      friendsCooldown = 0;
      clearInterval(friendsCooldownTimer);
      friendsCooldownTimer = null;
    }
    updateRefreshBtnUI();
  }, 1000);
  updateRefreshBtnUI();
}

function updateRefreshBtnUI() {
  const btn = document.getElementById("refresh-friends-btn");
  if (!btn) return;
  if (friendsLoading) {
    btn.disabled = true;
    btn.textContent = "⏳ Loading...";
  } else if (friendsCooldown > 0) {
    btn.disabled = true;
    btn.textContent = `🔄 Refresh (${friendsCooldown}s)`;
  } else {
    btn.disabled = false;
    btn.textContent = "🔄 Refresh";
  }
}

async function manualRefreshFriends(isInitial = false) {
  if (friendsLoading) return;
  if (!isInitial && friendsCooldown > 0) return;

  friendsLoading = true;
  updateRefreshBtnUI();

  try {
    friends = await RB.getFriendsOnline();
    friendsError = false;
  } catch {
    friendsError = true;
  } finally {
    friendsLoading = false;
    startFriendsCooldown();
    if (view === "home") updateHomeFriends();
    loadFriendGameIcons();
  }
}

// ---------- views ----------
function quickLaunchBar() {
  const input = h("input", {
    type: "text",
    placeholder: "Paste a Roblox game URL, or leave empty to open Roblox"
  });
  const goBtn = h("button", { class: "btn green", textContent: "🚀 Open Roblox" });

  const updateBtnLabel = () => {
    if (goBtn.disabled) return;
    goBtn.textContent = input.value.trim() ? "▶ Quick Join" : "🚀 Open Roblox";
  };

  input.addEventListener("input", updateBtnLabel);

  const launchFromInput = async () => {
    const raw = input.value.trim();

    if (!raw) {
      goBtn.disabled = true;
      goBtn.textContent = "⏳...";
      try {
        showToast("🚀 Opening Roblox Client...");
        window.open("roblox://", "_self");
      } finally {
        setTimeout(() => {
          goBtn.disabled = false;
          updateBtnLabel();
        }, 2000);
      }
      return;
    }

    const placeId = extractPlaceIdFromUrl(raw);
    if (!placeId) {
      showToast("⚠️ Invalid Roblox URL. Paste a game link like roblox.com/games/...");
      return;
    }
    goBtn.disabled = true;
    goBtn.textContent = "⏳...";
    try {
      showToast(`🚀 Launching game (ID: ${placeId})...`);
      await RB.launchGame(placeId);
      input.value = "";
    } finally {
      setTimeout(() => {
        goBtn.disabled = false;
        updateBtnLabel();
      }, 2000);
    }
  };

  goBtn.addEventListener("click", launchFromInput);
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") launchFromInput();
  });

  return h("div", { class: "bar", style: "margin-bottom: 16px;" }, input, goBtn);
}

// ---------- Roblox Favorite + Community buttons (for the game you are playing) ----------
let gameExtra = null; // { placeId, loading, loadedAt, universeId, groupId, groupName, isFav, isMember, busyFav, busyGroup }

function ensureGameExtra(placeId) {
  if (gameExtra && Number(gameExtra.placeId) === Number(placeId)) {
    // refresh quietly every 2 minutes (in case you changed it on the Roblox site)
    if (!gameExtra.loading && !gameExtra.busyFav && !gameExtra.busyGroup && !gameExtra.busyEvent && Date.now() - gameExtra.loadedAt > 120000) {
      loadGameExtra(gameExtra);
    }
    return gameExtra;
  }
  gameExtra = { placeId, loading: false, loadedAt: 0, universeId: null, groupId: 0, groupName: "", isFav: null, isMember: null, busyFav: false, busyGroup: false, events: [], eventsErr: "", busyEvent: false };
  loadGameExtra(gameExtra);
  return gameExtra;
}

// Fallback: is this game (by universeId) in your Roblox favorites list? (max 8 pages)
async function isUniverseInFavorites(universeId) {
  let cursor = "";
  for (let i = 0; i < 8; i++) {
    const r = await RB.getFavoriteGames(cursor);
    if (r.items.some((g) => Number(g.universeId) === Number(universeId))) return true;
    if (!r.next) return false;
    cursor = r.next;
  }
  return false;
}

async function loadGameExtra(st) {
  st.loading = true;
  try {
    const info = await RB.getGameInfo(st.placeId);
    st.universeId = info.universeId;
    st.groupId = info.groupId;
    st.groupName = info.groupName;
    const [fav, groups, evs] = await Promise.all([
      RB.getFavorite(info.universeId).catch(() => null),
      info.groupId ? RB.getMyGroupIds().catch(() => null) : null,
      RB.getUpcomingEvents(info.universeId).catch((e) => { st.eventsErr = String((e && e.message) || e); console.warn("[Lite] events failed:", e); return null; })
    ]);

    // Direct check first; if it didn't say "true", double-check against the favorites list
    if (fav === true) {
      st.isFav = true;
    } else {
      const inList = await isUniverseInFavorites(info.universeId).catch(() => null);
      if (inList === true) st.isFav = true;
      else if (fav === false || inList === false) st.isFav = false;
    }

    if (evs) { st.events = evs; st.eventsErr = ""; }
    if (groups) st.isMember = groups.has(Number(info.groupId));
  } catch (e) {
    console.warn("[Lite] game extras failed:", e);
  }
  st.loading = false;
  st.loadedAt = Date.now();
  if (view === "home" && gameExtra === st) updateHomeCurrent();
}

function makeFavoriteBtn(st) {
  if (!st.universeId) return null;
  const on = st.isFav === true;
  const btn = h("button", {
    class: "btn fav" + (on ? " on" : ""),
    textContent: st.busyFav ? "⏳..." : on ? "★ Favorited" : "☆ Favorite",
    title: on ? "Remove this game from your Roblox favorites" : "Add this game to your Roblox favorites",
    disabled: st.busyFav
  });
  btn.addEventListener("click", async () => {
    st.busyFav = true;
    updateHomeCurrent();
    try {
      await RB.setFavorite(st.universeId, !on);
      st.isFav = !on;
      showToast(!on ? "★ Added to your Roblox favorites" : "☆ Removed from your Roblox favorites");
    } catch (err) {
      showToast("⚠️ " + (err.message || "Favorite failed"));
    } finally {
      st.busyFav = false;
      updateHomeCurrent();
    }
  });
  return btn;
}

function makeCommunityBtn(st) {
  if (!st.groupId) return null; // the game belongs to a single user, so there is no community
  const member = st.isMember === true;
  const btn = h("button", {
    class: "btn " + (member ? "danger" : "primary"),
    textContent: st.busyGroup ? "⏳..." : member ? "🚪 Leave Community" : "👥 Join Community",
    title: (member ? "Leave " : "Join ") + (st.groupName || "the community"),
    disabled: st.busyGroup
  });
  btn.addEventListener("click", async () => {
    if (member && !confirm(`Leave the community "${st.groupName}"?`)) return;
    st.busyGroup = true;
    updateHomeCurrent();
    try {
      if (member) {
        await RB.leaveGroup(st.groupId);
        st.isMember = false;
        showToast(`🚪 You left "${st.groupName}"`);
      } else {
        await RB.joinGroup(st.groupId);
        const groups = await RB.getMyGroupIds().catch(() => null);
        st.isMember = groups ? groups.has(Number(st.groupId)) : true;
        showToast(st.isMember
          ? `✅ You joined "${st.groupName}"`
          : `📨 Join request sent to "${st.groupName}" (it needs approval)`);
      }
    } catch (err) {
      if (err.challenge) {
        showToast("🔒 Roblox wants a verification (captcha). Opening the community page...", 6000);
        window.open(`https://www.roblox.com/communities/${st.groupId}`, "_blank");
      } else {
        showToast("⚠️ " + (err.message || "Community action failed"), 6000);
      }
    } finally {
      st.busyGroup = false;
      updateHomeCurrent();
    }
  });
  return btn;
}

// Roblox-style event buttons: "Notify Me" (follow) / "Unfollow Event" for each upcoming event of the game
function makeEventBtns(st) {
  if (st.eventsErr && !(st.events || []).length) {
    const warn = h("button", { class: "btn", type: "button", textContent: "⚠️ Events", title: "Could not load events: " + st.eventsErr });
    warn.addEventListener("click", () => showToast("⚠️ Could not load events (" + st.eventsErr + "). Send this to the developer.", 7000));
    return [warn];
  }
  return (st.events || []).map((ev) => {
    const following = ev.rsvp === "going";
    const suffix = st.events.length > 1 ? " · " + (ev.title.length > 18 ? ev.title.slice(0, 17) + "…" : ev.title) : "";
    const btn = h("button", {
      class: "btn " + (following ? "" : "teal"),
      type: "button",
      textContent: st.busyEvent ? "⏳..." : (following ? "🔕 Unfollow Event" : "🔔 Notify Me") + suffix,
      title: (following ? "Stop getting notified about: " : "Get notified about: ") + ev.title,
      disabled: st.busyEvent
    });
    btn.addEventListener("click", async () => {
      st.busyEvent = true;
      updateHomeCurrent();
      try {
        await RB.setEventRsvp(ev.id, !following);
        ev.rsvp = following ? "notGoing" : "going";
        showToast(following ? "🔕 Unfollowed: " + ev.title : "🔔 You will be notified: " + ev.title);
      } catch (err) {
        showToast("⚠️ " + (err.message || "Event action failed"), 6000);
      } finally {
        st.busyEvent = false;
        updateHomeCurrent();
      }
    });
    return btn;
  });
}

function currentCard() {
  const s = cur;
  const card = h("div", { class: "card " + (curError ? "error" : s ? s.status : "") });

  const rejoinBtn = h("button", {
    class: "btn " + (autoRejoin ? "green" : ""),
    style: "align-self: flex-start; margin-left: auto;",
    textContent: autoRejoin ? "🔁 Auto-Rejoin: ON" : "🔁 Auto-Rejoin: OFF",
    title: "Automatically rejoin if you get disconnected (disconnect/AFK)"
  });
  rejoinBtn.addEventListener("click", () => {
    autoRejoin = !autoRejoin;
    autoRejoinAttempts = 0;
    if (autoRejoin && s && s.status === "playing" && s.placeId) {
      lastPlayingGame = { placeId: s.placeId, gameId: s.gameId, name: s.gameName };
    }
    showToast(autoRejoin ? "🔁 Auto-Rejoin enabled!" : "⏹️ Auto-Rejoin disabled.");
    updateHomeCurrent();
  });

  if (curError) {
    card.append(
      h("div", { class: "txt" },
        h("span", { class: "name", textContent: curError }),
        h("span", { class: "status" }, h("span", { class: "dot" }), "Log in to roblox.com and try again")),
      rejoinBtn
    );
    return card;
  }
  if (!s) {
    card.append(
      h("div", { class: "txt" }, h("span", { class: "name", textContent: "Loading…" })),
      rejoinBtn
    );
    return card;
  }

  const sessionText = s.status === "playing" && sessionStartTime
    ? ` · Session: ${formatPlaytime(Date.now() - sessionStartTime)}`
    : "";

  const label = {
    playing: "Live now" + sessionText,
    online: "Not playing a game",
    studio: s.gameName || "In Studio",
    offline: "Not connected"
  }[s.status];

  const title = { playing: s.gameName, online: "Online", studio: "Roblox Studio", offline: "Offline" }[s.status];

  if (s.status === "playing" && s.iconUrl) card.append(h("img", { class: "icon", src: s.iconUrl, alt: "" }));
  const txt = h("div", { class: "txt" },
    h("span", { class: "name", textContent: title }),
    h("span", { class: "status" }, h("span", { class: "dot" }), label));

  if (s.status === "playing") {
    const btns = h("div", { class: "btns" });
    let eventBtns = [];
    if (s.placeId) {
      btns.append(makeDirectJoinBtn(s.placeId, null, s.gameId, "▶ Join"));
      btns.append(makeServerHopBtn(s.placeId, "empty", s.gameId));
      btns.append(makeServerHopBtn(s.placeId, "lowping", s.gameId));
      const gx = ensureGameExtra(s.placeId);
      const favBtn = makeFavoriteBtn(gx);
      if (favBtn) btns.append(favBtn);
      const comBtn = makeCommunityBtn(gx);
      if (comBtn) btns.append(comBtn);
      eventBtns = makeEventBtns(gx);
    }
    if (s.gameUrl) {
      btns.append(makeCopyLinkBtn(s.gameUrl));
    }
    const copy = h("button", { class: "btn", textContent: askLabel(), title: askTitle() });
    copy.dataset.askAi = "full";
    copy.addEventListener("click", () => askGoogleAI(s.gameName, s.placeId, copy));
    btns.append(copy);
    txt.append(btns);

    // Events: below an <hr>, inside the card
    if (eventBtns.length) {
      txt.append(
        h("hr", { style: "border:0; border-top:1px solid var(--rb-line,#333); margin:10px 0 4px; width:100%; align-self:stretch;" }),
        h("div", { class: "btns", style: "margin-top:2px;" }, ...eventBtns)
      );
    }
  }
  card.append(txt, rejoinBtn);
  return card;
}

function friendRow(f) {
  const inGame = f.type === 2;
  const gameUrl = f.placeId ? `https://www.roblox.com/games/${f.placeId}` : null;
  const friendName = f.displayName || f.name || f.username || "Player";

  const sub = inGame
    ? (gameUrl
        ? h("a", { href: gameUrl, target: "_blank", textContent: "🎮 " + (f.location || "Playing") })
        : h("span", { textContent: "🎮 " + (f.location || "Playing") }))
    : f.type === 3 ? "🛠 Studio" : "🔵 Online";

  const row = h("div", { class: "row" },
    makeAvatarThumb(f.avatar, friendName),
    h("div", { class: "txt" },
      h("a", { href: `https://www.roblox.com/users/${f.id}/profile`, target: "_blank", textContent: friendName }),
      h("span", { class: "sub" }, sub)));

  if (inGame && f.placeId) {
    row.append(
      makeDirectJoinBtn(f.placeId, f.id, f.gameId, "▶ Join"),
      makeCopyLinkBtn(gameUrl)
    );
  }

  return row;
}

function makeChipAvatar(url, name) {
  const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
  const ph = () => h("div", { class: "ph", textContent: initial });
  if (!url) return ph();
  const img = h("img", { src: url, alt: "", loading: "lazy" });
  img.addEventListener("error", () => img.replaceWith(ph()));
  return img;
}

// Groups friends who are in the same server (same gameId). Friends without a gameId get their own group.
function groupFriendsByServer(list) {
  const map = new Map();
  list.forEach((f) => {
    const key = f.gameId ? `${f.placeId}:${f.gameId}` : `solo:${f.id}`;
    if (!map.has(key)) map.set(key, { placeId: f.placeId, gameId: f.gameId || null, name: f.location, friends: [] });
    map.get(key).friends.push(f);
  });
  return [...map.values()].sort((a, b) => b.friends.length - a.friends.length);
}

function serverGroupCard(g) {
  const gameUrl = `https://www.roblox.com/games/${g.placeId}`;
  const together = g.friends.length > 1;
  const names = g.friends.map((f) => f.displayName || f.name || "Player");

  const sub = together
    ? `👥 ${g.friends.length} friends together in this server`
    : `👤 ${names[0]} is playing`;

  const btns = h("div", { class: "server-btns" });
  if (g.gameId) {
    btns.append(
      makeDirectJoinBtn(g.placeId, null, g.gameId, "▶ Join server"),
      makeCopyLinkBtn(`https://www.roblox.com/games/start?placeId=${g.placeId}&gameInstanceId=${g.gameId}`)
    );
  } else {
    btns.append(
      makeDirectJoinBtn(g.placeId, g.friends[0].id, null, "▶ Join friend"),
      makeCopyLinkBtn(gameUrl)
    );
  }

  const chips = h("div", { class: "chips" }, ...g.friends.map((f, i) =>
    h("div", { class: "chip" },
      makeChipAvatar(f.avatar, names[i]),
      h("a", { href: `https://www.roblox.com/users/${f.id}/profile`, target: "_blank", textContent: names[i] }))
  ));

  return h("div", { class: "server-card" + (together ? " together" : "") },
    h("div", { class: "server-head" },
      makeGameThumb(friendIcons.get(Number(g.placeId)) || ""),
      h("div", { class: "txt" },
        h("a", { href: gameUrl, target: "_blank", textContent: g.name || "Roblox Game" }),
        h("span", { class: "sub", textContent: sub })),
      btns),
    chips);
}

async function loadFriendGameIcons() {
  const ids = [...new Set((friends || []).filter((f) => f.type === 2 && f.placeId).map((f) => Number(f.placeId)))]
    .filter((id) => !friendIcons.has(id))
    .slice(0, 30);
  if (!ids.length) return;
  const icons = await RB.getIconsByPlaceIds(ids);
  icons.forEach((url, id) => friendIcons.set(Number(id), url));
  if (view === "home") updateHomeFriends();
}

// ---------- Roblox-style carousel: 7 full cards per page, arrows, no scrollbar ----------
const CAROUSEL_VISIBLE = 7;

function makeCarousel(id) {
  const arrow = (dir) => {
    const el = h("div", { class: `scroller-new ${dir}` },
      h("span", { class: `icon-chevron-heavy-${dir === "prev" ? "left" : "right"}` }));
    el.setAttribute("data-testid", "game-carousel-scroll-bar");
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-disabled", "true");
    el.setAttribute("aria-label", dir === "prev" ? "Previous" : "Next");
    return el;
  };

  const prev = arrow("prev");
  const next = arrow("next");
  const viewport = h("div", { id, class: "carousel" });
  const wrap = h("div", { class: "carousel-wrap" }, prev, viewport, next);
  let index = 0;

  const tiles = () => viewport.querySelectorAll(".tile");
  const stride = () => {
    const t = tiles();
    // getBoundingClientRect keeps the fractional pixels (offsetLeft rounds them, which cuts cards)
    return t.length > 1 ? t[1].getBoundingClientRect().left - t[0].getBoundingClientRect().left : 0;
  };

  const update = () => {
    const s = stride();
    if (s) index = Math.round(viewport.scrollLeft / s);
    const max = viewport.scrollWidth - viewport.clientWidth;
    prev.setAttribute("aria-disabled", String(viewport.scrollLeft <= 2));
    next.setAttribute("aria-disabled", String(max <= 2 || viewport.scrollLeft >= max - 2));
  };

  const go = (dir) => {
    const s = stride();
    const n = tiles().length;
    if (!s || n <= CAROUSEL_VISIBLE) return;
    const target = dir === "next"
      ? Math.min(index + CAROUSEL_VISIBLE, n - CAROUSEL_VISIBLE)
      : Math.max(index - CAROUSEL_VISIBLE, 0);
    viewport.scrollTo({ left: target * s, behavior: "smooth" });
  };

  [prev, next].forEach((el) => {
    const dir = el === prev ? "prev" : "next";
    el.addEventListener("click", () => {
      if (el.getAttribute("aria-disabled") !== "true") go(dir);
    });
    el.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); el.click(); }
    });
  });

  viewport.addEventListener("scroll", update, { passive: true });
  // On window resize the card width changes, so keep the same first card aligned
  new ResizeObserver(() => {
    const s = stride();
    if (s) viewport.scrollTo({ left: index * s, behavior: "instant" });
    update();
  }).observe(viewport);

  wrap._update = update;
  return wrap;
}

function resetCarousel(viewport) {
  viewport.scrollTo({ left: 0, behavior: "instant" });
  viewport.parentElement?._update?.();
}

function gameTile(g) {
  const url = g.url || `https://www.roblox.com/games/${g.placeId}`;
  const thumb = g.iconUrl
    ? h("img", { src: g.iconUrl, alt: "", loading: "lazy" })
    : h("div", { class: "ph", textContent: "🎮" });

  const bits = [];
  if (g.playerCount != null) bits.push(`👥 ${Number(g.playerCount).toLocaleString()}`);
  const votes = (g.upVotes || 0) + (g.downVotes || 0);
  if (votes > 0) bits.push(`👍 ${Math.round((g.upVotes / votes) * 100)}%`);

  return h("div", { class: "tile" },
    h("a", { href: url, target: "_blank", title: g.name }, thumb),
    h("a", { class: "tname", href: url, target: "_blank", title: g.name, textContent: g.name }),
    bits.length ? h("span", { class: "sub", textContent: bits.join(" · ") }) : null,
    makeDirectJoinBtn(g.placeId, null, null, "▶ Join"));
}

async function loadHomeSections(force = false) {
  if (homeLoading) return;
  if (!force && homeSections && Date.now() - homeLoadedAt < 5 * 60 * 1000) return;
  homeLoading = true;
  updateHomeSectionsUI();

  const localRecent = async () => {
    const { history = [] } = await chrome.storage.local.get("history");
    return history
      .slice()
      .sort((a, b) => b.lastPlayed - a.lastPlayed)
      .slice(0, 20)
      .map((e) => ({ placeId: e.placeId, name: e.name, iconUrl: e.iconUrl || "", url: e.url || `https://www.roblox.com/games/${e.placeId}` }));
  };

  try {
    const d = await RB.getHomeSorts();
    homeSections = { recent: d.recent.length ? d.recent : await localRecent(), recommended: d.recommended };
    homeError = false;
    homeLoadedAt = Date.now();
  } catch {
    homeSections = { recent: await localRecent(), recommended: [] };
    homeError = true;
  } finally {
    homeLoading = false;
    updateHomeSectionsUI();
  }
}

function updateHomeSectionsUI() {
  const fill = (id, items, emptyText) => {
    const box = document.getElementById(id);
    if (!box) return;
    if (homeLoading && !homeSections) box.replaceChildren(h("div", { class: "empty", textContent: "Loading…" }));
    else if (!items || !items.length) box.replaceChildren(h("div", { class: "empty", textContent: emptyText }));
    else box.replaceChildren(...items.map(gameTile));
    resetCarousel(box);
  };
  fill("home-recent-list", homeSections?.recent, "Nothing here yet. Games you play will show up here.");
  fill("home-recommended-list", homeSections?.recommended,
    homeError ? "Couldn't load recommendations. Press Refresh to try again." : "No recommendations available right now.");

  const btn = document.getElementById("refresh-home-btn");
  if (btn) {
    btn.disabled = homeLoading;
    btn.textContent = homeLoading ? "⏳ Loading..." : "🔄 Refresh";
  }
}

function updateHomeCurrent() {
  const slot = document.getElementById("home-current-slot");
  if (slot) slot.replaceChildren(currentCard());
}

function updateHomeFriends() {
  const box = document.getElementById("home-friends-list");
  if (!box) return;
  if (friendsError) box.replaceChildren(h("div", { class: "empty", textContent: "Couldn't load friends. Press Refresh to try again." }));
  else if (friends === null) box.replaceChildren(h("div", { class: "empty", textContent: "Loading…" }));
  else if (!friends.length) box.replaceChildren(h("div", { class: "empty", textContent: "No friends online right now." }));
  else {
    const inServer = friends.filter((f) => f.type === 2 && f.placeId);
    const rest = friends.filter((f) => !(f.type === 2 && f.placeId));
    const groups = groupFriendsByServer(inServer);
    const parts = [];
    if (groups.length) {
      parts.push(h("div", { class: "subhead", textContent: "🎮 Servers my friends are in" }));
      parts.push(...groups.map(serverGroupCard));
    }
    if (rest.length) {
      parts.push(h("div", { class: "subhead", textContent: "🟢 Online" }));
      parts.push(...rest.map(friendRow));
    }
    box.replaceChildren(...parts);
  }
}

function renderHome() {
  listEl = null;

  const refreshBtn = h("button", {
    id: "refresh-friends-btn",
    class: "btn",
    textContent: "🔄 Refresh"
  });
  refreshBtn.addEventListener("click", () => manualRefreshFriends(false));

  const homeRefreshBtn = h("button", { id: "refresh-home-btn", class: "btn", textContent: "🔄 Refresh" });
  homeRefreshBtn.addEventListener("click", () => loadHomeSections(true));

  main.replaceChildren(
    h("h2", { textContent: "Home" }),
    quickLaunchBar(),
    h("div", { id: "home-current-slot" }),
    h("div", { class: "section-header" },
      h("h3", { textContent: "Recently Visited" }),
      homeRefreshBtn
    ),
    makeCarousel("home-recent-list"),
    h("div", { class: "section-header" },
      h("h3", { textContent: "Recommended For You" })
    ),
    makeCarousel("home-recommended-list"),
	    h("div", { class: "section-header" },
      h("h3", { textContent: "Friends online" }),
      refreshBtn
    ),
	h("div", { id: "home-friends-list", class: "list" }),
  );

  updateRefreshBtnUI();
  updateHomeCurrent();
  updateHomeFriends();
  updateHomeSectionsUI();
}

function historyRow(e) {
  const isFavView = view === "favorites";
  const hasVip = Boolean(e.vipUrl && e.vipUrl.trim());
  const hasNote = Boolean(e.note && e.note.trim());

  const star = h("button", {
    class: "star" + (e.fav ? " on" : ""),
    title: e.fav ? "Remove from favorites" : "Add to favorites",
    textContent: e.fav ? "★" : "☆"
  });
  star.addEventListener("click", () => toggleFav(e.placeId));

  const copy = h("button", { class: "btn", textContent: "🤖", title: askTitle() });
  copy.dataset.askAi = "icon";
  copy.addEventListener("click", () => askGoogleAI(e.name, e.placeId, copy));

  const joinBtn = makeDirectJoinBtn(e.placeId, null, null, "▶ Join");
  const hopEmptyBtn = makeServerHopBtn(e.placeId, "empty", null);
  const hopPingBtn = makeServerHopBtn(e.placeId, "lowping", null);

  const timeStr = e.playTimeMs && e.playTimeMs > 0 ? ` · ⏱ ${formatPlaytime(e.playTimeMs)}` : "";

  const txtCol = h("div", { class: "txt" },
    h("a", { href: e.url, target: "_blank", textContent: e.name }),
    h("span", { class: "sub", textContent: `${fmtDate(e.lastPlayed)} · ${e.count}× played${timeStr}` })
  );

  if (isFavView && hasNote) {
    txtCol.append(
      h("span", {
        class: "sub",
        style: "color:var(--rb-accent,#81d4fa); white-space:normal; margin-top:2px;",
        textContent: "📝 " + e.note
      })
    );
  }

  const topRow = h("div", { style: "display:flex; align-items:center; gap:10px; width:100%;" },
    makeGameThumb(e.iconUrl),
    txtCol
  );

  if (isFavView && hasVip) {
    const vipJoinBtn = h("a", {
      class: "btn purple",
      href: e.vipUrl,
      target: "_blank",
      textContent: "🔒 VIP Join",
      title: "Open Private Server link"
    });
    topRow.append(vipJoinBtn);
  }

  topRow.append(joinBtn, hopEmptyBtn, hopPingBtn);

  if (isFavView) {
    const noteToggleBtn = h("button", {
      class: "btn " + (hasNote || hasVip ? "primary" : ""),
      textContent: hasNote || hasVip ? "📝 VIP/Note" : "📝+",
      title: "Add/Edit Private Server & Note"
    });
    noteToggleBtn.addEventListener("click", () => {
      openNotePlaceId = Number(openNotePlaceId) === Number(e.placeId) ? null : e.placeId;
      refreshList();
    });
    topRow.append(noteToggleBtn);
  }

  topRow.append(copy, star);

  const wrapper = h("div", { class: "row", style: "flex-direction:column; align-items:stretch;" }, topRow);

  if (isFavView && Number(openNotePlaceId) === Number(e.placeId)) {
    const vipInput = h("input", {
      type: "text",
      placeholder: "Private Server URL (e.g. https://www.roblox.com/games/...?privateServerLinkCode=...)",
      value: e.vipUrl || ""
    });
    const noteInput = h("input", {
      type: "text",
      placeholder: "Note (e.g. Nick's VIP, AFK farming, codes...)",
      value: e.note || ""
    });

    const saveBtn = h("button", { class: "btn green", textContent: "💾 Save" });
    saveBtn.addEventListener("click", () => {
      updateGameMeta(e.placeId, {
        vipUrl: vipInput.value.trim(),
        note: noteInput.value.trim()
      });
      openNotePlaceId = null;
      showToast("✅ VIP / Note saved!");
    });

    const copyVipBtn = h("button", { class: "btn", textContent: "📋 Copy VIP Link" });
    copyVipBtn.addEventListener("click", async () => {
      if (!vipInput.value.trim()) {
        showToast("⚠️ No VIP link to copy.");
        return;
      }
      await navigator.clipboard.writeText(vipInput.value.trim());
      copyVipBtn.textContent = "Copied! ✔";
      setTimeout(() => (copyVipBtn.textContent = "📋 Copy VIP Link"), 1800);
    });

    const panel = h("div", {
      style: "display:flex; flex-direction:column; gap:8px; margin-top:8px; padding-top:8px; border-top:1px solid var(--rb-line,#333);"
    },
      vipInput,
      noteInput,
      h("div", { class: "btns" }, saveBtn, copyVipBtn)
    );

    wrapper.append(panel);
  }

  return wrapper;
}

function sortGames(items) {
  return [...items].sort((a, b) => {
    switch (sortBy) {
      case "oldest":
        return (a.lastPlayed || 0) - (b.lastPlayed || 0);
      case "playtime":
        return (b.playTimeMs || 0) - (a.playTimeMs || 0) || (b.lastPlayed || 0) - (a.lastPlayed || 0);
      case "count":
        return (b.count || 0) - (a.count || 0) || (b.lastPlayed || 0) - (a.lastPlayed || 0);
      case "name_asc":
        return (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" });
      case "name_desc":
        return (b.name || "").localeCompare(a.name || "", undefined, { sensitivity: "base" });
      case "fav_first":
        return Number(Boolean(b.fav)) - Number(Boolean(a.fav)) || (b.lastPlayed || 0) - (a.lastPlayed || 0);
      case "recent":
      default:
        return (b.lastPlayed || 0) - (a.lastPlayed || 0);
    }
  });
}

async function refreshList() {
  if (!listEl) return;
  const { history = [] } = await chrome.storage.local.get("history");
  const onlyFav = view === "favorites";
  const t = searchTerm.trim().toLowerCase();
  const filtered = history.filter((e) => (!onlyFav || e.fav) && (!t || e.name.toLowerCase().includes(t)));
  const items = sortGames(filtered);

  listEl.replaceChildren(...(items.length
    ? items.map(historyRow)
    : [h("div", { class: "empty", textContent: onlyFav ? "No favorites yet. Tap ☆ in History." : "History is empty. It will fill automatically from Continue, or as you play." })]));
}

async function renderHistoryLike() {
  const onlyFav = view === "favorites";
  const { history = [] } = await chrome.storage.local.get("history");
  const totalMs = history.reduce((sum, item) => sum + (item.playTimeMs || 0), 0);

  const headerRow = h("div", { style: "display:flex; align-items:center; gap:10px; margin-bottom:14px; flex-wrap:wrap;" },
    h("h2", { style: "margin:0;", textContent: onlyFav ? "Favorites" : "History" })
  );

  if (totalMs > 0) {
    headerRow.append(
      h("span", {
        class: "badge time",
        textContent: `⏱ Total: ${formatPlaytime(totalMs)}`
      })
    );
  }

  if (!onlyFav && continueSyncStatus) {
    headerRow.append(
      h("span", {
        class: "badge" + (continueSyncStatus === "fallback" ? " fallback" : ""),
        textContent: continueSyncStatus === "api" ? "⚡ Synced from Roblox Continue" : "💾 Local history"
      })
    );
  }
  main.replaceChildren(headerRow);

  const search = h("input", { type: "text", placeholder: "Search…", value: searchTerm });
  search.addEventListener("input", () => { searchTerm = search.value; refreshList(); });

  const sortOptions = [
    { value: "recent", label: "🕒 Recent" },
    { value: "oldest", label: "⏳ Oldest" },
    { value: "playtime", label: "⏱ Most playtime" },
    { value: "count", label: "🔥 Most played" },
    { value: "name_asc", label: "🔤 Name (A → Z)" },
    { value: "name_desc", label: "🔠 Name (Z → A)" }
  ];
  if (!onlyFav) {
    sortOptions.push({ value: "fav_first", label: "⭐ Favorites first" });
  } else if (sortBy === "fav_first") {
    sortBy = "recent";
  }

  const sortSelect = h(
    "select",
    {
      title: "Sort list",
      on: {
        change: (ev) => {
          sortBy = ev.target.value;
          refreshList();
        }
      }
    },
    ...sortOptions.map((opt) =>
      h("option", { value: opt.value, textContent: opt.label, selected: opt.value === sortBy })
    )
  );

  const bar = h("div", { class: "bar" }, search, sortSelect);

  if (!onlyFav) {
    const syncBtn = h("button", { class: "btn", textContent: "🔄 Sync Continue" });
    syncBtn.addEventListener("click", async () => {
      syncBtn.disabled = true;
      syncBtn.textContent = "⏳...";
      await syncContinueHistory();
      syncBtn.disabled = false;
      syncBtn.textContent = "🔄 Sync Continue";
      renderHistoryLike();
    });
    bar.append(syncBtn);
  }

  const randomBtn = h("button", {
    class: "btn primary",
    textContent: "🎲 Random Game",
    title: onlyFav ? "Launch a random favorite game" : "Launch a random game from your history"
  });
  randomBtn.addEventListener("click", () => playRandomFromHistory(onlyFav));
  bar.append(randomBtn);

  main.append(bar);

  listEl = h("div", { class: "list" });
  main.append(listEl);
  refreshList();
  fillMissingIcons();
}

async function renderSettings() {
  listEl = null;
  const {
    customPrompt,
    notifyEnabled = false,
    notifyMinutes = 60,
    selectedAI: savedAI = DEFAULT_AI,
    customAiUrl = "",
    theme: savedTheme = "dark"
  } = await chrome.storage.local.get(["customPrompt", "notifyEnabled", "notifyMinutes", "selectedAI", "customAiUrl", "theme"]);

  // Enotita 0: Theme + AI provider
  const selTheme = h("select", {},
    h("option", { value: "dark", textContent: "🌙 Dark" }),
    h("option", { value: "light", textContent: "☀️ White (Light)" }),
    h("option", { value: "auto", textContent: "🖥️ Auto (same as browser)" }));
  selTheme.value = savedTheme === "light" || savedTheme === "auto" ? savedTheme : "dark";
  selTheme.addEventListener("change", async () => {
    applyTheme(selTheme.value);
    await chrome.storage.local.set({ theme: selTheme.value });
  });

  const selAI = h("select", {},
    h("option", { value: "google", textContent: "Google AI (udm=50)" }),
    h("option", { value: "chatgpt", textContent: "ChatGPT Search" }),
    h("option", { value: "perplexity", textContent: "Perplexity AI" }),
    h("option", { value: "duckai", textContent: "Duck.ai" }),
    h("option", { value: "custom", textContent: "Custom AI (my own URL)" }),
    h("option", { value: "copy", textContent: "📋 Copy Prompt (paste it in any AI)" }));
  selAI.value = AI_PROVIDERS[savedAI] ? savedAI : DEFAULT_AI;

  // Custom AI URL (only visible when "Custom AI" is selected)
  const inpCustom = h("input", {
    type: "text",
    value: customAiUrl,
    placeholder: "https://example.com/?q=   or   https://example.com/chat?text={prompt}",
    spellcheck: false,
    autocomplete: "off",
    style: "width:100%; box-sizing:border-box;"
  });
  const customNote = h("div", { class: "note" });
  const validateCustom = () => {
    const v = inpCustom.value.trim();
    if (!v) customNote.textContent = "⚠️ Enter a URL. The prompt is appended at the end, or put {prompt} where it should go.";
    else if (!/^https?:\/\//i.test(v)) customNote.textContent = "⚠️ The URL must start with http:// or https://";
    else customNote.textContent = /\{prompt\}/i.test(v)
      ? "✔ {prompt} will be replaced with the URL-encoded prompt."
      : "✔ The URL-encoded prompt will be appended at the end of this URL.";
  };
  const customBox = h("div", { style: "margin-top:10px;" }, inpCustom, customNote);
  const syncCustomVisibility = () => { customBox.style.display = selAI.value === "custom" ? "" : "none"; };
  validateCustom();
  syncCustomVisibility();

  inpCustom.addEventListener("input", async () => {
    validateCustom();
    await chrome.storage.local.set({ customAiUrl: inpCustom.value.trim() });
  });
  selAI.addEventListener("change", async () => {
    selectedAI = selAI.value;
    syncCustomVisibility();
    await chrome.storage.local.set({ selectedAI: selAI.value });
    refreshAskButtons();
    updatePromptNote();
  });

  const appearanceBox = h("div", { class: "setting-box" },
    h("h3", { style: "margin-top:0;", textContent: "🎨 Theme" }),
    h("div", { class: "setting-row" }, selTheme));

  const aiBox = h("div", { class: "setting-box" },
    h("h3", { style: "margin-top:0;", textContent: "🤖 AI provider" }),
    h("div", { class: "note", textContent: "Which AI the 🤖 Ask button opens (in a small popup window), or choose Copy Prompt to just copy the prompt." }),
    h("div", { class: "setting-row" }, selAI),
    customBox);

  // Enotita 1: Eidopoiisi Oriou Xronou Gaming
  const chkNotify = h("input", { type: "checkbox", checked: notifyEnabled });
  const inpMins = h("input", { type: "number", min: "1", max: "1440", value: String(notifyMinutes) });
  const saveNotifyBtn = h("button", { class: "btn green", textContent: "💾 Save Limit" });
  const testNotifyBtn = h("button", { class: "btn", textContent: "🔔 Test Notification" });

  saveNotifyBtn.addEventListener("click", async () => {
    const mins = Math.max(1, parseInt(inpMins.value, 10) || 60);
    inpMins.value = String(mins);
    await chrome.storage.local.set({
      notifyEnabled: chkNotify.checked,
      notifyMinutes: mins
    });
    sessionNotified = false;
    saveNotifyBtn.textContent = "Saved! ✔";
    setTimeout(() => (saveNotifyBtn.textContent = "💾 Save Limit"), 1500);
  });

  testNotifyBtn.addEventListener("click", () => {
    const mins = Math.max(1, parseInt(inpMins.value, 10) || 60);
    const msgText = `Test notification: You've played for ${mins} minutes straight!`;
    showToast("⏰ " + msgText, 5000);
    chrome.runtime.sendMessage({
      type: "NOTIFY_PLAYTIME",
      text: msgText
    });
  });

  const notifyBox = h("div", { class: "setting-box" },
    h("h3", { style: "margin-top:0;", textContent: "⏰ Playtime Reminder" }),
    h("div", { class: "note", textContent: "Notify me when a continuous play session exceeds the minutes below:" }),
    h("div", { class: "setting-row" },
      h("label", {}, chkNotify, "Enable notification"),
      inpMins,
      h("span", { style: "font-size:13px; color:var(--rb-muted,#ccc);", textContent: "minutes" })
    ),
    h("div", { class: "btns", style: "margin-top:12px;" }, saveNotifyBtn, testNotifyBtn)
  );

  // Enotita 2: Custom AI Prompt
  const ta = h("textarea", { value: customPrompt || DEFAULT_PROMPT });
  const savePromptBtn = h("button", { class: "btn green", textContent: "💾 Save Prompt" });
  const resetPromptBtn = h("button", { class: "btn", textContent: "Reset to default" });

  savePromptBtn.addEventListener("click", async () => {
    await chrome.storage.local.set({ customPrompt: ta.value.trim() });
    savePromptBtn.textContent = "Saved! ✔";
    setTimeout(() => (savePromptBtn.textContent = "💾 Save Prompt"), 1500);
  });

  resetPromptBtn.addEventListener("click", async () => {
    ta.value = DEFAULT_PROMPT;
    await chrome.storage.local.remove("customPrompt");
  });

  const promptNote = h("div", { class: "note" });
  const updatePromptNote = () => {
    promptNote.textContent = selAI.value === "copy"
      ? "The finished prompt is copied to the clipboard so you can paste it in any AI. Use {gameName} and {gameId} where you want them inserted."
      : "Sent to " + getAI(selAI.value).btn + " in a popup window (no API key). Use {gameName} and {gameId} where you want them inserted. Keep it reasonably short: very long prompts may hit the URL length limit.";
  };
  updatePromptNote();

  const promptBox = h("div", { class: "setting-box" },
    h("h3", { style: "margin-top:0;", textContent: "🤖 Ask AI – Prompt" }),
    promptNote,
    ta,
    h("div", { class: "btns", style: "margin-top:10px" }, savePromptBtn, resetPromptBtn)
  );

  main.replaceChildren(
    h("h2", { textContent: "Settings" }),
    appearanceBox,
    aiBox,
    notifyBox,
    promptBox
  );
}

// ---------- Avatar ----------
const AVATAR_TABS = {
  wearing:    { label: "👕 Currently Wearing", subs: { all: "All Items" } },
  recent:     { label: "🕘 Recent",     subs: { added: "Recently Added" } },
  avatars:    { label: "🧍 Avatars",    subs: { creations: "Creations", purchased: "Purchased" } },
  animations: { label: "💃 Animations", subs: { emotes: "Emotes" } }
};

// Asset types you can wear (used for "Recently Added")
const AVATAR_ITEM_TYPES = [
  "Hat", "HairAccessory", "FaceAccessory", "NeckAccessory", "ShoulderAccessory", "FrontAccessory",
  "BackAccessory", "WaistAccessory", "TShirtAccessory", "ShirtAccessory", "PantsAccessory",
  "JacketAccessory", "SweaterAccessory", "ShortsAccessory", "LeftShoeAccessory", "RightShoeAccessory",
  "DressSkirtAccessory", "EyebrowAccessory", "EyelashAccessory",
  "Shirt", "Pants", "TShirt", "Face", "Head", "Torso", "LeftArm", "RightArm", "LeftLeg", "RightLeg"
];

let avTab = "wearing";
// Purchased shows only full-body characters: heads, shoes and glasses are left out
function bundleCategory(i) {
  const t = String(i.bundleType || "").toLowerCase();
  const n = String(i.name || "").toLowerCase();
  if (/glasses|sunglass|shades|goggles|spectacles|\bspecs\b/.test(n)) return "glasses";
  if (t === "shoes" || /\b(shoes?|sneakers?|boots?|heels|sandals|slippers|loafers|clogs)\b/.test(n)) return "shoes";
  if (t === "dynamichead" || /\bheads?\b/.test(n)) return "heads";
  return "full";
}
let avSub = "all";
let avItems = [];
let avWorn = new Set();     // assetIds you are wearing right now
let avWornList = [];        // full info for the "Currently Wearing" tab
const avThumbs = new Map(); // assetId -> thumbnail url
let avEmotes = [];          // [{ assetId, assetName, position }]
let avCursor = "";
let avPage = 1;
let avHasMore = false;
let avLoading = false;
let avError = "";
let avToken = 0;            // cancels old list loads when you switch tabs
let avPrevToken = 0;        // cancels old preview polling
let avSearch = "";          // text in the Avatar search bar
let avIdResult = null;      // item found by ID (owned, but not in the loaded pages)
let avSearchMsg = "";       // status line next to the search bar
let avSearchRun = 0;
let avPins = new Set();     // pinned items: "kind:id"
let avPinData = {};         // "kind:id" -> saved copy of the item, so pins show up before the list loads
const pinKey = (i) => (i.kind || "asset") + ":" + i.id;
async function loadAvPins() {
  const { avPinList = [], avPinItems = {} } = await chrome.storage.local.get(["avPinList", "avPinItems"]);
  avPins = new Set(avPinList);
  avPinData = avPinItems;
}
async function toggleAvPin(item) {
  const k = pinKey(item);
  if (avPins.has(k)) {
    avPins.delete(k);
    delete avPinData[k];
  } else {
    avPins.add(k);
    // remember the item and where it lives, so it can be shown straight away next time
    let tab = avTab, sub = avSub;
    if (avTab === "wearing") { tab = item.kind === "emote" ? "animations" : "recent"; sub = Object.keys(AVATAR_TABS[tab].subs)[0]; }
    avPinData[k] = { id: item.id, name: item.name, type: item.type, kind: item.kind, imageUrl: item.imageUrl || "", tab, sub };
  }
  await chrome.storage.local.set({ avPinList: [...avPins], avPinItems: avPinData });
}        // cancels old search runs

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function avAction(btn, fn, okMsg) {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = "⏳...";
  try {
    await fn();
    if (okMsg) showToast(okMsg);
  } catch (err) {
    showToast("⚠️ " + (err.message || "Something went wrong"));
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

async function refreshAvatarState() {
  const a = await RB.getAvatar();
  const assets = a.assets || [];
  avEmotes = Array.isArray(a.emotes) ? a.emotes : await RB.getEmotes().catch(() => avEmotes);

  const missing = assets.map((x) => Number(x.id)).filter((id) => !avThumbs.has(id));
  (await RB.getAssetThumbs(missing)).forEach((url, id) => avThumbs.set(id, url));

  const unnamed = assets.filter((x) => !x.name).map((x) => Number(x.id));
  const infos = unnamed.length ? await RB.getAssetInfo(unnamed) : new Map();

  avWorn = new Set(assets.map((x) => Number(x.id)));
  avWornList = assets.map((x) => ({
    id: Number(x.id),
    name: x.name || infos.get(Number(x.id))?.name || "Item #" + x.id,
    type: x.assetType?.name || "",
    kind: "asset"
  }));
}

function paintAvatarPreview(url, note) {
  const box = document.getElementById("av-preview");
  if (!box) return;
  const img = url
    ? h("img", { class: "icon", src: url, alt: "", style: "width:110px; height:110px;" })
    : h("div", { class: "icon", style: "width:110px; height:110px; border-radius:8px; background:var(--rb-ph2-bg,#333); display:flex; align-items:center; justify-content:center; font-size:36px; flex:none;", textContent: "🧍" });

  const refreshBtn = h("button", { class: "btn", textContent: "🔄 Refresh" });
  refreshBtn.addEventListener("click", () => loadAvatarPreview(0));

  box.replaceChildren(
    img,
    h("div", { class: "txt" },
      h("span", { class: "name", textContent: "Your avatar" }),
      h("span", { class: "status" }, `${avWorn.size} items worn${note ? " · " + note : ""}`),
      h("div", { class: "btns" }, refreshBtn))
  );
}

async function loadAvatarPreview(delayMs = 0) {
  const my = ++avPrevToken;
  const stillHere = () => my === avPrevToken && view === "avatar";
  try {
    await refreshAvatarState();
  } catch (err) {
    if (stillHere()) paintAvatarPreview("", "couldn't load");
    return;
  }
  if (!stillHere()) return;
  paintAvatarPreview("", "loading…");
  paintAvatarGrid();
  if (delayMs) await sleep(delayMs);

  // Roblox needs a moment to re-render the avatar after a change
  for (let i = 0; i < 6 && stillHere(); i++) {
    const t = await RB.getAvatarThumb();
    if (!stillHere()) return;
    if (t.state === "Completed" && t.imageUrl) {
      paintAvatarPreview(t.imageUrl, "");
      return;
    }
    paintAvatarPreview("", "rendering…");
    await sleep(2000);
  }
}

function renderAvatarTabs() {
  const tabs = document.getElementById("av-tabs");
  const subs = document.getElementById("av-subs");
  if (!tabs || !subs) return;

  tabs.replaceChildren(...Object.entries(AVATAR_TABS).map(([key, t]) => {
    const b = h("button", { class: "tabbtn" + (key === avTab ? " active" : ""), textContent: t.label });
    b.addEventListener("click", () => {
      if (avTab === key) return;
      avTab = key;
      avSub = Object.keys(t.subs)[0];
      renderAvatarTabs();
      avIdResult = null;
      loadAvatarItems(true).then(runAvatarSearch);
    });
    return b;
  }));

  subs.replaceChildren(...Object.entries(AVATAR_TABS[avTab].subs).map(([key, label]) => {
    const b = h("button", { class: "tabbtn" + (key === avSub ? " active" : ""), textContent: label });
    b.addEventListener("click", () => {
      if (avSub === key) return;
      avSub = key;
      renderAvatarTabs();
      avIdResult = null;
      loadAvatarItems(true).then(runAvatarSearch);
    });
    return b;
  }));
}

async function loadAvatarItems(reset = true) {
  let token;
  if (reset) {
    avItems = [];
    avCursor = "";
    avPage = 1;
    avHasMore = false;
    token = ++avToken;
  } else {
    token = avToken;
  }
  avError = "";
  avLoading = true;
  paintAvatarGrid();

  try {
    let fresh = [];
    if (avTab === "wearing") {
      await refreshAvatarState(); // the grid is painted straight from avWornList
    } else if (avTab === "avatars") {
      if (avSub === "creations") {
        const res = await RB.getOutfits(true, avPage);
        fresh = res.items.map((i) => ({ ...i, kind: "outfit" }));
        avHasMore = res.hasMore;
        avPage++;
      } else {
        // Purchased: only full-body characters (no heads, shoes or glasses)
        for (let n = 0; n < 6; n++) {
          const res = await RB.getBundles(avCursor);
          if (token !== avToken) return;
          fresh.push(...res.items
            .filter((b) => b.outfitId)
            .map((b) => ({ id: b.outfitId, name: b.name, imageUrl: b.imageUrl, kind: "outfit", bundleType: b.bundleType }))
            .filter((i) => bundleCategory(i) === "full"));
          avCursor = res.next;
          if (!avCursor || fresh.length >= 14) break;
        }
        avHasMore = Boolean(avCursor);
      }
    } else {
      const types = avTab === "animations" ? ["EmoteAnimation"] : AVATAR_ITEM_TYPES;
      const res = await RB.getInventory(types, avCursor);
      const thumbs = await RB.getAssetThumbs(res.items.map((i) => i.id));
      fresh = res.items.map((i) => ({
        ...i,
        kind: avTab === "animations" ? "emote" : "asset",
        imageUrl: thumbs.get(i.id) || ""
      }));
      avCursor = res.next;
      avHasMore = Boolean(res.next);
    }
    if (token !== avToken) return;
    avItems.push(...fresh);
  } catch (err) {
    if (token !== avToken) return;
    avError = err.message || "Couldn't load items. Make sure you're logged in to roblox.com.";
  }
  avLoading = false;
  paintAvatarGrid();
}

function avatarTileBase(item) {
  const thumb = item.imageUrl
    ? h("img", { src: item.imageUrl, alt: "", loading: "lazy" })
    : h("div", { class: "ph", textContent: item.kind === "outfit" ? "👕" : item.kind === "emote" ? "💃" : "🧩" });

  const tile = h("div", { class: "tile" },
    thumb,
    h("span", { class: "tname", title: item.name, textContent: item.name }));

  if (item.kind === "outfit") {
    const btn = h("button", { class: "btn green", textContent: "👕 Wear" });
    btn.addEventListener("click", () =>
      avAction(btn, async () => {
        const failed = await RB.wearOutfit(item.id);
        loadAvatarPreview(1500);
        showToast(failed.length
          ? `⚠️ Wearing "${item.name}", but could not apply: ${failed.join(", ")}`
          : `✅ Wearing "${item.name}"`);
      }));
    tile.append(btn);
    return tile;
  }

  if (item.kind === "emote") {
    const equipped = avEmotes.find((e) => Number(e.assetId) === item.id);
    const used = new Set(avEmotes.map((e) => Number(e.position)));
    const firstFree = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => !used.has(n)) || 1;
    const sel = h("select", { style: "width:100%;", title: "Emote slot" },
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
        h("option", { value: String(n), textContent: "Slot " + n, selected: n === (equipped ? Number(equipped.position) : firstFree) })));

    if (equipped) tile.append(h("span", { class: "sub", textContent: "✔ Equipped · slot " + equipped.position }));

    const btn = h("button", { class: "btn green", textContent: equipped ? "🔁 Move" : "💃 Equip" });
    btn.addEventListener("click", () =>
      avAction(btn, async () => {
        await RB.equipEmote(item.id, item.name, Number(sel.value));
        await refreshAvatarState();
        paintAvatarGrid();
      }, `✅ ${item.name} equipped`));
    tile.append(sel, btn);

    if (equipped) {
      const rm = h("button", { class: "btn danger", textContent: "✖ Remove" });
      rm.addEventListener("click", () =>
        avAction(rm, async () => {
          await RB.unequipEmote(Number(equipped.position));
          await refreshAvatarState();
          paintAvatarGrid();
        }, "Emote removed"));
      tile.append(rm);
    }
    return tile;
  }

  // Wearable asset
  const worn = avWorn.has(item.id);
  if (worn) tile.append(h("span", { class: "sub", textContent: "✔ Worn" }));
  const btn = h("button", { class: "btn " + (worn ? "danger" : "green"), textContent: worn ? "✖ Remove" : "👕 Wear" });
  btn.addEventListener("click", () =>
    avAction(btn, async () => {
      await RB.setItemWorn(item.id, item.type, !worn);
      await refreshAvatarState();
      paintAvatarGrid();
      loadAvatarPreview(1500);
    }, worn ? "Item removed" : `✅ Wearing "${item.name}"`));
  tile.append(btn);
  return tile;
}

function avatarTile(item) {
  const tile = avatarTileBase(item);
  const on = avPins.has(pinKey(item));
  const pin = h("button", { class: "pin" + (on ? " on" : ""), title: on ? "Unpin" : "Pin to top", textContent: "📌" });
  pin.addEventListener("click", async () => {
    await toggleAvPin(item);
    paintAvatarGrid();
  });
  tile.append(pin);
  return tile;
}

function paintAvatarGrid() {
  const grid = document.getElementById("av-grid");
  const more = document.getElementById("av-more");
  if (!grid || !more) return;

  let items = avTab === "wearing"
    ? avWornList.map((i) => ({ ...i, imageUrl: avThumbs.get(i.id) || "" }))
    : avItems;

  // pinned items always show first, even if their page of the list has not loaded yet
  if (avTab !== "wearing") {
    const have = new Set(items.map(pinKey));
    const saved = Object.entries(avPinData)
      .filter(([k, p]) => avPins.has(k) && p.tab === avTab && p.sub === avSub && !have.has(k))
      .map(([, p]) => ({ id: p.id, name: p.name, type: p.type, kind: p.kind, imageUrl: p.imageUrl }));
    items = [...saved, ...items];
  }

  const term = avSearch.trim();
  if (term) {
    items = items.filter((i) => avMatches(i, term));
    if (avIdResult && !items.some((i) => i.id === avIdResult.id)) items = [avIdResult, ...items];
  }
  // pinned items first (keeps the original order inside each group)
  items = [...items].sort((a, b) => Number(avPins.has(pinKey(b))) - Number(avPins.has(pinKey(a))));
  const msgEl = document.getElementById("av-search-msg");
  if (msgEl) msgEl.textContent = term ? avSearchMsg : "";

  if (avError) {
    grid.replaceChildren(h("div", { class: "empty", style: "grid-column:1/-1;", textContent: avError }));
  } else if (avLoading && !items.length) {
    grid.replaceChildren(h("div", { class: "empty", style: "grid-column:1/-1;", textContent: "Loading…" }));
  } else if (!items.length) {
    grid.replaceChildren(h("div", { class: "empty", style: "grid-column:1/-1;", textContent: term ? "No results for \"" + term + "\"" : "Nothing here yet." }));
  } else {
    grid.replaceChildren(...items.map(avatarTile));
  }

  if (avHasMore && !avError) {
    const btn = h("button", { class: "btn primary", textContent: avLoading ? "⏳ Loading..." : "⬇ Load more" });
    btn.disabled = avLoading;
    btn.addEventListener("click", () => loadAvatarItems(false));
    more.replaceChildren(btn);
  } else {
    more.replaceChildren();
  }
}

function avMatches(item, term) {
  const t = term.toLowerCase();
  return (item.name || "").toLowerCase().includes(t) || String(item.id) === t;
}

// Search by name first (loads more pages of your inventory until something matches),
// and if nothing matches and the text is a number, look the item up by ID.
async function runAvatarSearch() {
  const my = ++avSearchRun;
  const term = avSearch.trim();
  avIdResult = null;
  avSearchMsg = "";
  paintAvatarGrid();
  if (!term) return;

  const current = () => my === avSearchRun && view === "avatar";
  const hasMatch = () => {
    const list = avTab === "wearing" ? avWornList : avItems;
    return list.some((i) => avMatches(i, term));
  };

  // 1) by name: keep loading pages until something matches (max 30 pages)
  const searchable = avTab === "recent" || avTab === "animations" || avTab === "avatars";
  let pages = 0;
  while (searchable && current() && !hasMatch() && pages < 30) {
    if (avLoading) { await sleep(200); continue; }
    if (!avHasMore) break;
    avSearchMsg = "🔎 Searching your inventory…";
    paintAvatarGrid();
    await loadAvatarItems(false);
    pages++;
  }
  if (!current()) return;
  if (hasMatch()) { avSearchMsg = ""; paintAvatarGrid(); return; }

  // 2) by ID
  if ((avTab === "recent" || avTab === "animations") && /^\d{3,}$/.test(term)) {
    avSearchMsg = "🔎 Looking up ID " + term + "…";
    paintAvatarGrid();
    let found = null;
    try { found = await RB.lookupOwnedAsset(Number(term)); } catch {}
    if (!current()) return;
    if (found) {
      const isEmote = found.type === "EmoteAnimation";
      if (isEmote !== (avTab === "animations")) {
        avSearchMsg = "Found \"" + found.name + "\", but it is in the " + (isEmote ? "Animations" : "Recent") + " tab.";
      } else {
        const thumbs = await RB.getAssetThumbs([found.id]);
        if (!current()) return;
        avIdResult = { ...found, kind: isEmote ? "emote" : "asset", imageUrl: thumbs.get(found.id) || "" };
        avSearchMsg = "Found by ID";
      }
    } else {
      avSearchMsg = "No item with ID " + term + " in your inventory.";
    }
  }
  paintAvatarGrid();
}

function avSearchBar() {
  const input = h("input", { type: "text", id: "av-search", placeholder: "Search by name or ID…", value: avSearch });
  let timer;
  input.addEventListener("input", () => {
    avSearch = input.value;
    clearTimeout(timer);
    timer = setTimeout(runAvatarSearch, 300);
    paintAvatarGrid();
  });
  return h("div", { class: "bar", style: "margin:4px 0 0;" }, input, h("span", { id: "av-search-msg", class: "sub" }));
}

function renderAvatar() {
  listEl = null;
  main.replaceChildren(
    h("h2", { textContent: "Avatar" }),
    h("div", { id: "av-preview", class: "card" }),
    h("div", { id: "av-tabs", class: "tabs" }),
    h("div", { id: "av-subs", class: "tabs sub" }),
    avSearchBar(),
    h("div", { id: "av-grid", class: "agrid" }),
    h("div", { id: "av-more", style: "max-width:930px; margin-top:12px;" })
  );
  paintAvatarPreview("", "loading…");
  renderAvatarTabs();
  loadAvPins().then(paintAvatarGrid);
  loadAvatarPreview(0);
  loadAvatarItems(true).then(() => { if (avSearch.trim()) runAvatarSearch(); });
}

// ---------- Profile (favorites, communities, badges) ----------
let profileTab = "favorites"; // "favorites" | "communities" | "badges"
let profileCache = {};        // key -> { items, next } (cleared by Refresh or when you open the tab)
let profileSeq = 0;           // so an old, slow load never paints over a newer one

function profileTile(g) {
  return gameTile(g);
}

function communityTile(g) {
  const url = `https://www.roblox.com/communities/${g.id}`;
  const thumb = g.iconUrl
    ? h("img", { src: g.iconUrl, alt: "", loading: "lazy" })
    : h("div", { class: "ph", textContent: "👥" });
  return h("div", { class: "tile" },
    h("a", { href: url, target: "_blank", title: g.name }, thumb),
    h("a", { class: "tname", href: url, target: "_blank", title: g.name, textContent: g.name }),
    h("span", { class: "sub", textContent: (g.members != null ? `👥 ${Number(g.members).toLocaleString()}` : "") + (g.role ? ` · ${g.role}` : "") }),
    h("a", { class: "btn", href: url, target: "_blank", textContent: "Open" }));
}

function badgeTile(b) {
  const url = `https://www.roblox.com/badges/${b.id}`;
  const thumb = b.iconUrl
    ? h("img", { src: b.iconUrl, alt: "", loading: "lazy" })
    : h("div", { class: "ph", textContent: "🏅" });
  let sub = "🔒 Not earned";
  if (b.owned) {
    const when = b.date ? new Date(b.date).toLocaleDateString() : "";
    sub = "✅ " + (when || b.gameName || "Owned");
  }
  return h("div", { class: "tile " + (b.owned ? "owned" : "locked") },
    h("a", { href: url, target: "_blank", title: b.description || b.name }, thumb),
    h("a", { class: "tname", href: url, target: "_blank", title: b.description || b.name, textContent: b.name }),
    h("span", { class: "sub", textContent: sub }));
}

// Paints a grid into `container`, with a "Load more" button when Roblox has more pages
async function paintPagedGrid(container, isCurrent, key, fetchPage, makeTile, emptyText) {
  container.replaceChildren(h("div", { class: "empty", textContent: "Loading…" }));
  try {
    let c = profileCache[key];
    if (!c) c = profileCache[key] = await fetchPage("");
    if (!isCurrent()) return;
    if (!c.items.length) {
      container.replaceChildren(h("div", { class: "empty", textContent: emptyText }));
      return;
    }
    const grid = h("div", { class: "agrid" }, c.items.map(makeTile));
    const more = h("button", { class: "btn", type: "button", textContent: "Load more", style: "margin-top:12px" });
    const syncMore = () => { more.style.display = c.next ? "" : "none"; };
    more.addEventListener("click", async () => {
      more.disabled = true;
      more.textContent = "⏳...";
      try {
        const r = await fetchPage(c.next);
        c.items.push(...r.items);
        c.next = r.next;
        if (isCurrent()) grid.append(...r.items.map(makeTile));
      } catch (e) {
        showToast("⚠️ " + (e.message || "Could not load more"));
      } finally {
        more.disabled = false;
        more.textContent = "Load more";
        syncMore();
      }
    });
    syncMore();
    container.replaceChildren(grid, more);
  } catch (e) {
    if (isCurrent()) container.replaceChildren(h("div", { class: "empty", textContent: "⚠️ " + (e.message || "Could not load") }));
  }
}

// Badges of the game you are playing: owned in color, not owned in gray
async function paintGameBadges(container, isCurrent) {
  for (let i = 0; i < 16 && !cur && !curError; i++) await new Promise((r) => setTimeout(r, 250)); // wait for the first status
  if (!isCurrent()) return;
  if (!(cur && cur.status === "playing" && cur.placeId)) {
    container.replaceChildren(h("div", { class: "note", textContent: "🎮 Join a game and its badges show up here: the ones you own in color, the others in gray." }));
    return;
  }
  const placeId = cur.placeId;
  const gameName = cur.gameName;
  container.replaceChildren(h("h3", { textContent: "🎮 " + gameName }), h("div", { class: "empty", textContent: "Loading…" }));
  try {
    let c = profileCache.gameBadges;
    if (!c || c.placeId !== placeId) {
      const info = await RB.getGameInfo(placeId);
      c = profileCache.gameBadges = { placeId, ...(await RB.getUniverseBadges(info.universeId)) };
    }
    if (!isCurrent()) return;
    if (!c.items.length) {
      container.replaceChildren(h("h3", { textContent: "🎮 " + gameName }), h("div", { class: "empty", textContent: "This game has no badges." }));
      return;
    }
    const got = c.items.filter((b) => b.owned).length;
    container.replaceChildren(
      h("h3", { textContent: "🎮 " + gameName }),
      h("div", { class: "note", textContent: `You have ${got} of ${c.items.length}${c.truncated ? "+" : ""} badges in this game.` }),
      h("div", { class: "agrid" }, c.items.map(badgeTile)));
  } catch (e) {
    if (isCurrent()) container.replaceChildren(h("h3", { textContent: "🎮 " + gameName }), h("div", { class: "empty", textContent: "⚠️ " + (e.message || "Could not load") }));
  }
}

function renderProfile() {
  listEl = null;
  const seq = ++profileSeq;

  const tabDefs = [["favorites", "⭐ Favorites"], ["communities", "👥 Communities"], ["badges", "🏅 Badges"]];
  const tabs = h("div", { class: "tabs", style: "margin:0" }, tabDefs.map(([k, label]) => {
    const b = h("button", { class: "tabbtn" + (profileTab === k ? " active" : ""), type: "button", textContent: label });
    b.addEventListener("click", () => { profileTab = k; renderProfile(); });
    return b;
  }));
  const refresh = h("button", { class: "btn", type: "button", textContent: "🔄 Refresh" });
  refresh.addEventListener("click", () => { profileCache = {}; renderProfile(); });

  const body = h("div", { id: "profile-body" });
  main.replaceChildren(h("h2", { textContent: "Profile" }), h("div", { class: "bar" }, tabs, refresh), body);

  const isCurrent = () => seq === profileSeq && view === "profile" && body.isConnected;
  const box = () => h("div");

  if (profileTab === "favorites") {
    paintPagedGrid(body, isCurrent, "favorites", (c) => RB.getFavoriteGames(c), profileTile, "You have no favorite games yet.");
  } else if (profileTab === "communities") {
    paintPagedGrid(body, isCurrent, "communities", () => RB.getMyGroups(), communityTile, "You are not in any community.");
  } else {
    const gameSec = box();
    const allSec = box();
    body.replaceChildren(gameSec, h("h3", { textContent: "🏅 All my badges" }), allSec);
    paintGameBadges(gameSec, isCurrent);
    paintPagedGrid(allSec, isCurrent, "badges", (c) => RB.getMyBadges(c), badgeTile, "You have no badges yet.");
  }
}

function renderView() {
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  if (view === "home") renderHome();
  else if (view === "history" || view === "favorites") renderHistoryLike();
  else if (view === "avatar") renderAvatar();
  else if (view === "profile") renderProfile();
  else renderSettings();
}

document.querySelectorAll("nav button").forEach((b) =>
  b.addEventListener("click", () => {
    view = b.dataset.view;
    location.hash = view;
    if (view === "profile") profileCache = {}; // always fresh when you open the tab
    renderView();
    if (view === "history") {
      syncContinueHistory();
    }
    if (view === "home") loadHomeSections();
  }));

// ---------- title ----------
function updateTitle() {
  if (curError || !cur) { document.title = "Roblox Lite"; return; }
  document.title = { playing: "🟢 " + cur.gameName, online: "🔵 Online", studio: "🛠 Studio", offline: "⚪ Offline" }[cur.status];
}

// ---------- loops ----------
async function tick() {
  const now = Date.now();
  const deltaMs = now - lastTickTime;
  lastTickTime = now;

  try {
    const prevStatus = cur ? cur.status : null;
    cur = await RB.getState();
    curError = "";
    recordPlay(cur, deltaMs);

    if (cur.status === "playing" && cur.placeId) {
      lastPlayingGame = {
        placeId: cur.placeId,
        gameId: cur.gameId,
        name: cur.gameName
      };
      autoRejoinAttempts = 0;
    } else if (
      autoRejoin &&
      prevStatus === "playing" &&
      cur.status === "online" &&
      lastPlayingGame &&
      autoRejoinAttempts < 3
    ) {
      autoRejoinAttempts++;
      const target = { ...lastPlayingGame };
      showToast(`🔁 Disconnected from ${target.name}! Auto-Rejoin in 4s (${autoRejoinAttempts}/3)...`, 5000);

      setTimeout(async () => {
        if (!autoRejoin || (cur && cur.status === "playing")) return;
        const { history = [] } = await chrome.storage.local.get("history");
        const saved = history.find((x) => Number(x.placeId) === Number(target.placeId));
        if (saved && saved.vipUrl) {
          window.open(saved.vipUrl, "_blank");
        } else {
          await RB.launchGame(target.placeId, null, null);
        }
      }, 4000);
    }
  } catch (e) {
    curError = e.message === "not-logged-in" ? "Not logged in" : "Connection error";
  }
  updateTitle();
  if (view === "home") updateHomeCurrent();
  setTimeout(tick, document.hidden ? POLL_MS * 3 : POLL_MS);
}

// ---------- start ----------
chrome.storage.local.get("lastState", ({ lastState }) => {
  if (lastState && !cur) { cur = lastState; updateTitle(); if (view === "home") updateHomeCurrent(); }
});
renderView();
tick();
syncContinueHistory();
manualRefreshFriends(true);
loadHomeSections();

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    const now = Date.now();
    const deltaMs = now - lastTickTime;
    lastTickTime = now;
    RB.getState().then((s) => {
      cur = s;
      curError = "";
      recordPlay(s, deltaMs);
      updateTitle();
      if (view === "home") updateHomeCurrent();
    }).catch(() => {});
  }
});