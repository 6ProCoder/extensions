// Header rule so the Roblox auth-ticket endpoint accepts requests from the extension
async function setupAuthTicketRule() {
  const ruleId = 1001;
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [ruleId, 1002, 1003, 1004, 1005, 1006],
    addRules: [
      // Same header rule for the avatar API (Roblox rejects the extension's own Origin on DELETE/POST)
      {
        id: 1002,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "Origin", operation: "set", value: "https://www.roblox.com" },
            { header: "Referer", operation: "set", value: "https://www.roblox.com/" }
          ]
        },
        condition: {
          urlFilter: "||avatar.roblox.com/",
          resourceTypes: ["xmlhttprequest"]
        }
      },
      // Catalog (item names): same Origin fix, otherwise the POST can be rejected
      {
        id: 1003,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "Origin", operation: "set", value: "https://www.roblox.com" },
            { header: "Referer", operation: "set", value: "https://www.roblox.com/" }
          ]
        },
        condition: {
          urlFilter: "||catalog.roblox.com/",
          resourceTypes: ["xmlhttprequest"]
        }
      },
      // Communities (join / leave): same Origin fix, otherwise Roblox answers 403
      {
        id: 1004,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "Origin", operation: "set", value: "https://www.roblox.com" },
            { header: "Referer", operation: "set", value: "https://www.roblox.com/" }
          ]
        },
        condition: {
          urlFilter: "||groups.roblox.com/",
          resourceTypes: ["xmlhttprequest"]
        }
      },
      // Games API (favorite / unfavorite): same Origin fix
      {
        id: 1005,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "Origin", operation: "set", value: "https://www.roblox.com" },
            { header: "Referer", operation: "set", value: "https://www.roblox.com/" }
          ]
        },
        condition: {
          urlFilter: "||games.roblox.com/",
          resourceTypes: ["xmlhttprequest"]
        }
      },
      // Events (follow / unfollow = RSVP): same Origin fix for apis.roblox.com
      {
        id: 1006,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "Origin", operation: "set", value: "https://www.roblox.com" },
            { header: "Referer", operation: "set", value: "https://www.roblox.com/" }
          ]
        },
        condition: {
          urlFilter: "||apis.roblox.com/virtual-events/",
          resourceTypes: ["xmlhttprequest"]
        }
      },
      {
        id: ruleId,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "Origin", operation: "set", value: "https://www.roblox.com" },
            { header: "Referer", operation: "set", value: "https://www.roblox.com/" }
          ]
        },
        condition: {
          urlFilter: "||auth.roblox.com/v1/authentication-ticket",
          resourceTypes: ["xmlhttprequest"]
        }
      }
    ]
  });
}

chrome.runtime.onInstalled.addListener(setupAuthTicketRule);
chrome.runtime.onStartup.addListener(setupAuthTicketRule);
setupAuthTicketRule();

// Runs only when you click the icon. Opens or focuses the Lite Site.
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL("lite.html#home");
  const [tab] = await chrome.tabs.query({ url });
  if (tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    chrome.tabs.create({ url });
  }
});

// Show a desktop notification when requested by lite.js
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "NOTIFY_PLAYTIME") {
    chrome.notifications.create("playtime-limit-" + Date.now(), {
      type: "basic",
      iconUrl: msg.iconUrl || chrome.runtime.getURL("icons/icon128.png"),
      title: "⏰ Playtime Reminder",
      message: msg.text,
      priority: 2
    });
  }
});

// ---------- Ask Google AI: small popup window (no new tab, no API key) ----------
// The popup is reused: asking again loads the new question into the same small window.
async function openGoogleAIPopup(url) {
  const { aiPopupWindowId } = await chrome.storage.session.get("aiPopupWindowId");
  if (aiPopupWindowId) {
    try {
      const win = await chrome.windows.get(aiPopupWindowId, { populate: true });
      const tab = win.tabs && win.tabs[0];
      if (tab) {
        await chrome.tabs.update(tab.id, { url });
        await chrome.windows.update(win.id, { focused: true });
        return;
      }
    } catch {
      // the window was closed - fall through and create a new one
    }
  }
  const opts = { url, type: "popup", width: 480, height: 750 };
  try {
    const cur = await chrome.windows.getLastFocused();
    if (Number.isFinite(cur.left) && Number.isFinite(cur.width)) {
      opts.left = Math.max(0, cur.left + cur.width - 500); // near the right edge of your window
      opts.top = Math.max(0, (cur.top || 0) + 40);
    }
  } catch {}
  const win = await chrome.windows.create(opts);
  await chrome.storage.session.set({ aiPopupWindowId: win.id });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "ASK_GOOGLE_AI") return;
  if (typeof msg.url !== "string" || !msg.url.startsWith("https://www.google.com/search?")) {
    sendResponse({ ok: false, error: "Invalid URL" });
    return;
  }
  openGoogleAIPopup(msg.url)
    .then(() => sendResponse({ ok: true }))
    .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true; // keep the channel open for the async response
});