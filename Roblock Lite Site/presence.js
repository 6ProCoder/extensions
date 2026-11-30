// Shared code: queries the Roblox API live (presence, friends, Continue games, Server Hop, Direct Join).
const ASSET_TYPE_NAMES = {
  2: "TShirt", 8: "Hat", 11: "Shirt", 12: "Pants", 17: "Head", 18: "Face", 27: "Torso", 28: "RightArm",
  29: "LeftArm", 30: "LeftLeg", 31: "RightLeg", 41: "HairAccessory", 42: "FaceAccessory", 43: "NeckAccessory",
  44: "ShoulderAccessory", 45: "FrontAccessory", 46: "BackAccessory", 47: "WaistAccessory", 61: "EmoteAnimation",
  64: "TShirtAccessory", 65: "ShirtAccessory", 66: "PantsAccessory", 67: "JacketAccessory", 68: "SweaterAccessory",
  69: "ShortsAccessory", 70: "LeftShoeAccessory", 71: "RightShoeAccessory", 72: "DressSkirtAccessory",
  76: "EyebrowAccessory", 77: "EyelashAccessory", 78: "MoodAnimation", 79: "DynamicHead"
};

const RB = {
  assetInfoCache: new Map(), // assetId -> { name, type }

  csrf: "",
  avatarCache: new Map(),
  nameCache: new Map(),

  async req(url, opts = {}) {
    const go = () =>
      fetch(url, {
        credentials: "include",
        ...opts,
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": RB.csrf,
          ...(opts.headers || {})
        }
      });
    let r = await go();
    if (r.status === 403 && r.headers.get("x-csrf-token")) {
      RB.csrf = r.headers.get("x-csrf-token");
      r = await go();
    }
    return r;
  },

  async getUserId() {
    const { userId } = await chrome.storage.local.get("userId");
    if (userId) return userId;
    const r = await RB.req("https://users.roblox.com/v1/users/authenticated");
    if (!r.ok) throw new Error("not-logged-in");
    const j = await r.json();
    await chrome.storage.local.set({ userId: j.id });
    return j.id;
  },

  async getIcon(placeId) {
    const { iconCache = {} } = await chrome.storage.local.get("iconCache");
    if (iconCache[placeId]) return iconCache[placeId];
    try {
      const u = await (await RB.req(`https://apis.roblox.com/universes/v1/places/${placeId}/universe`)).json();
      const t = await (await RB.req(
        `https://thumbnails.roblox.com/v1/games/icons?universeIds=${u.universeId}&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false`
      )).json();
      const url = t.data?.[0]?.imageUrl || "";
      if (url) {
        iconCache[placeId] = url;
        await chrome.storage.local.set({ iconCache });
      }
      return url;
    } catch {
      return "";
    }
  },

  async getIconsByUniverseIds(universeIds) {
    const map = new Map();
    if (!universeIds.length) return map;
    try {
      const unique = [...new Set(universeIds)].slice(0, 50);
      const r = await RB.req(
        `https://thumbnails.roblox.com/v1/games/icons?universeIds=${unique.join(",")}&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false`
      );
      if (r.ok) {
        const j = await r.json();
        (j.data || []).forEach((d) => {
          if (d.imageUrl) map.set(d.targetId, d.imageUrl);
        });
      }
    } catch {}
    return map;
  },

  async getPresences(userIds) {
    const r = await RB.req("https://presence.roblox.com/v1/presence/users", {
      method: "POST",
      body: JSON.stringify({ userIds })
    });
    if (!r.ok) throw new Error("presence-" + r.status);
    return (await r.json()).userPresences || [];
  },

  // Your own status
  async getState() {
    const userId = await RB.getUserId();
    const p = (await RB.getPresences([userId]))[0];
    if (!p) throw new Error("no-presence");

    const state = {
      status: "offline",
      isPlaying: false,
      gameName: "",
      placeId: null,
      gameUrl: "",
      iconUrl: "",
      gameId: null
    };

    if (p.userPresenceType === 2) {
      state.status = "playing";
      state.isPlaying = true;
      state.gameName = p.lastLocation || "Roblox Game";
      state.placeId = p.rootPlaceId || p.placeId || null;
      state.gameId = p.gameId || null;
      if (state.placeId) {
        state.gameUrl = `https://www.roblox.com/games/${state.placeId}`;
        state.iconUrl = await RB.getIcon(state.placeId);
      }
    } else if (p.userPresenceType === 3) {
      state.status = "studio";
      state.gameName = p.lastLocation || "Roblox Studio";
    } else if (p.userPresenceType === 1) {
      state.status = "online";
    }

    await chrome.storage.local.set({ lastState: state });
    return state;
  },

  // Automatic history from the Roblox "Continue" section
  async getContinueGames() {
    await RB.getUserId();
    let games = [];

    try {
      const rOmni = await RB.req("https://apis.roblox.com/discovery-api/omni-recommendation", {
        method: "POST",
        body: JSON.stringify({
          pageType: "Home",
          sessionId: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
          supportedTreatmentTypes: ["SortlessGrid"]
        })
      });
      if (rOmni.ok) {
        const data = await rOmni.json();
        const sorts = data.sorts || [];
        const continueSort = sorts.find(
          (s) =>
            (s.topic && s.topic.toLowerCase().includes("continue")) ||
            s.topicId === 100000003
        );
        const gameMeta = data.contentMetadata?.Game || {};
        if (continueSort && Array.isArray(continueSort.recommendationList)) {
          games = continueSort.recommendationList
            .map((item) => gameMeta[String(item.contentId)])
            .filter(Boolean)
            .map((g) => ({
              placeId: g.rootPlaceId,
              universeId: g.universeId,
              name: g.name || "Roblox Game"
            }));
        }
      }
    } catch {}

    if (!games.length) {
      const rList = await RB.req(
        "https://games.roblox.com/v1/games/list?model.sortToken=Continue&model.maxRows=40"
      );
      if (!rList.ok) throw new Error("continue-blocked-" + rList.status);
      const j = await rList.json();
      games = (j.games || []).map((g) => ({
        placeId: g.placeId,
        universeId: g.universeId,
        name: g.name || "Roblox Game"
      }));
    }

    if (!games.length) throw new Error("continue-empty");

    const universeIds = games.map((g) => g.universeId).filter(Boolean);
    const iconsMap = await RB.getIconsByUniverseIds(universeIds);

    const { iconCache = {} } = await chrome.storage.local.get("iconCache");
    let cacheUpdated = false;

    const result = games
      .filter((g) => g.placeId)
      .map((g) => {
        const iconUrl = iconsMap.get(g.universeId) || iconCache[g.placeId] || "";
        if (iconUrl && !iconCache[g.placeId]) {
          iconCache[g.placeId] = iconUrl;
          cacheUpdated = true;
        }
        return {
          placeId: g.placeId,
          name: g.name,
          url: `https://www.roblox.com/games/${g.placeId}`,
          iconUrl
        };
      });

    if (cacheUpdated) {
      await chrome.storage.local.set({ iconCache });
    }

    return result;
  },

  // Friends online: [{ id, name, displayName, type, location, placeId, gameId, avatar }]
  async getFriendsOnline() {
    const userId = await RB.getUserId();
    const r = await RB.req(`https://friends.roblox.com/v1/users/${userId}/friends/online`);
    if (!r.ok) throw new Error("friends-" + r.status);
    const list = (await r.json()).data || [];
    if (!list.length) return [];

    const ids = list.map((f) => f.id).slice(0, 100);
    const presences = await RB.getPresences(ids);
    const byId = new Map(presences.map((p) => [p.userId, p]));

    await Promise.all([RB.loadAvatars(ids), RB.loadNames(ids)]);

    return list
      .filter((f) => ids.includes(f.id))
      .map((f) => {
        const p = byId.get(f.id) || {};
        const n = RB.nameCache.get(f.id) || {};
        return {
          id: f.id,
          name: f.name || n.name || "",
          displayName: f.displayName || n.displayName || f.name || n.name || "",
          type: p.userPresenceType ?? 1,
          location: p.lastLocation || "",
          placeId: p.rootPlaceId || p.placeId || null,
          gameId: p.gameId || null,
          avatar: RB.avatarCache.get(f.id) || ""
        };
      })
      .sort((a, b) => (b.type === 2) - (a.type === 2));
  },

  // friends/online doesn't return names, so we fetch them from the users API
  async loadNames(ids) {
    const missing = ids.filter((id) => !RB.nameCache.has(id));
    if (!missing.length) return;
    try {
      const r = await RB.req("https://users.roblox.com/v1/users", {
        method: "POST",
        body: JSON.stringify({ userIds: missing, excludeBannedUsers: false })
      });
      if (!r.ok) return;
      const j = await r.json();
      (j.data || []).forEach((u) =>
        RB.nameCache.set(u.id, { name: u.name, displayName: u.displayName || u.name })
      );
    } catch {}
  },

  async loadAvatars(ids) {
    const missing = ids.filter((id) => !RB.avatarCache.has(id));
    if (!missing.length) return;
    try {
      const r = await RB.req(
        `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${missing.join(",")}&size=48x48&format=Png&isCircular=true`
      );
      const j = await r.json();
      (j.data || []).forEach((d) => RB.avatarCache.set(d.targetId, d.imageUrl || ""));
    } catch {}
  },

  // Icons for several places at once: Map(placeId -> url). Cache first, then one batch request.
  async getIconsByPlaceIds(placeIds) {
    const out = new Map();
    const ids = [...new Set((placeIds || []).filter(Boolean).map(Number))];
    if (!ids.length) return out;
    const { iconCache = {} } = await chrome.storage.local.get("iconCache");
    const need = [];
    ids.forEach((id) => (iconCache[id] ? out.set(id, iconCache[id]) : need.push(id)));
    if (need.length) {
      try {
        const r = await RB.req(
          `https://thumbnails.roblox.com/v1/places/gameicons?placeIds=${need.slice(0, 50).join(",")}&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false`
        );
        if (r.ok) {
          ((await r.json()).data || []).forEach((d) => {
            if (!d.imageUrl) return;
            out.set(Number(d.targetId), d.imageUrl);
            if (!d.state || d.state === "Completed") iconCache[d.targetId] = d.imageUrl;
          });
          await chrome.storage.local.set({ iconCache });
        }
      } catch {}
    }
    return out;
  },

  // Home page sections from the Roblox discovery API: "Recently Visited" and "Recommended For You".
  // Returns { recent: [...], recommended: [...], topics: [...] }
  async getHomeSorts() {
    await RB.getUserId();
    const makeBody = (types) =>
      JSON.stringify({
        pageType: "Home",
        sessionId: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        supportedTreatmentTypes: types
      });

    let data = null;
    for (const types of [["Carousel", "SortlessGrid"], ["SortlessGrid"]]) {
      try {
        const r = await RB.req("https://apis.roblox.com/discovery-api/omni-recommendation", {
          method: "POST",
          body: makeBody(types)
        });
        if (r.ok) {
          data = await r.json();
          break;
        }
      } catch {}
    }
    if (!data) throw new Error("home-unavailable");

    const sorts = data.sorts || [];
    const meta = data.contentMetadata?.Game || {};
    const topics = sorts.map((s) => s.topic).filter(Boolean);
    console.info("[Lite] Home sorts found:", topics);

    const toGames = (sort) =>
      (sort?.recommendationList || [])
        .map((item) => meta[String(item.contentId)])
        .filter(Boolean)
        .map((g) => ({
          placeId: g.rootPlaceId,
          universeId: g.universeId,
          name: g.name || "Roblox Game",
          playerCount: typeof g.playerCount === "number" ? g.playerCount : null,
          upVotes: g.totalUpVotes,
          downVotes: g.totalDownVotes
        }))
        .filter((g) => g.placeId)
        .slice(0, 20);

    const find = (re) => sorts.find((s) => s.topic && re.test(s.topic));
    // Topic names come localized from Roblox (English, Greek...), so match both languages and the Continue topicId
    const recentSort =
      find(/recent|visited|πρόσφατ|επισκ/i) ||
      sorts.find((s) => s.topicId === 100000003) ||
      find(/continue|συνέχ/i);
    let recSort = find(/recommend|προτειν|προτάσ/i);
    if (!recSort) {
      // Fallback: first other sort that has enough games
      recSort = sorts.find((s) => s !== recentSort && (s.recommendationList || []).length >= 4);
    }

    const recent = toGames(recentSort);
    const recommended = toGames(recSort);

    const icons = await RB.getIconsByUniverseIds(
      [...recent, ...recommended].map((g) => g.universeId).filter(Boolean)
    );
    const decorate = (g) => ({
      ...g,
      url: `https://www.roblox.com/games/${g.placeId}`,
      iconUrl: icons.get(g.universeId) || ""
    });

    return { recent: recent.map(decorate), recommended: recommended.map(decorate), topics };
  },

  // ---------- Avatar ----------
  // NOTE: Roblox announced that the v1-v3 avatar/emote routes will be removed from Dec 11, 2026.
  // Current avatar: { assets: [{ id, name, assetType: { id, name }, meta? }], emotes: [...], ... }
  async getAvatar() {
    let r = await RB.req("https://avatar.roblox.com/v2/avatar/avatar");
    if (!r.ok) r = await RB.req("https://avatar.roblox.com/v1/avatar");
    if (!r.ok) throw new Error("Could not load your avatar (" + r.status + ")");
    return r.json();
  },

  async getEmotes() {
    const r = await RB.req("https://avatar.roblox.com/v1/emotes");
    if (!r.ok) throw new Error("Could not load your emotes (" + r.status + ")");
    const j = await r.json();
    return Array.isArray(j) ? j : j.data || [];
  },

  async getAvatarThumb(size = "420x420") {
    const userId = await RB.getUserId();
    try {
      const r = await RB.req(
        `https://thumbnails.roblox.com/v1/users/avatar?userIds=${userId}&size=${size}&format=Png&isCircular=false`
      );
      if (!r.ok) return { state: "Error", imageUrl: "" };
      return (await r.json()).data?.[0] || { state: "Error", imageUrl: "" };
    } catch {
      return { state: "Error", imageUrl: "" };
    }
  },

  // Map(assetId -> thumbnail url)
  async getAssetThumbs(assetIds) {
    const out = new Map();
    const ids = [...new Set((assetIds || []).filter(Boolean).map(Number))];
    for (let i = 0; i < ids.length; i += 50) {
      try {
        const r = await RB.req(
          `https://thumbnails.roblox.com/v1/assets?assetIds=${ids.slice(i, i + 50).join(",")}&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false`
        );
        if (r.ok) {
          ((await r.json()).data || []).forEach((d) => {
            if (d.imageUrl) out.set(Number(d.targetId), d.imageUrl);
          });
        }
      } catch {}
    }
    return out;
  },

  // Map(assetId -> { name, type }). Batch lookup, with a per-item fallback.
  async getAssetInfo(assetIds) {
    const out = new Map();
    const want = [...new Set((assetIds || []).filter(Boolean).map(Number))];
    const todo = [];
    for (const id of want) {
      const c = RB.assetInfoCache.get(id);
      if (c) out.set(id, c); else todo.push(id);
    }
    const save = (id, name, type) => {
      if (!name) return;
      const v = { name, type: type || "" };
      RB.assetInfoCache.set(id, v);
      out.set(id, v);
    };
    // GET-only lookup (economy API): needs no CSRF token, so no more 403 on catalog/items/details
    const queue = todo.slice();
    const worker = async () => {
      while (queue.length) {
        const id = queue.shift();
        try {
          const r = await RB.req(`https://economy.roblox.com/v2/assets/${id}/details`, { method: "GET" });
          if (r.ok) {
            const d = await r.json();
            save(id, d.Name, ASSET_TYPE_NAMES[d.AssetTypeId]);
          }
        } catch {}
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, queue.length) }, worker));
    return out;
  },

  // Do you own this asset? Returns { id, name, type } or null
  async lookupOwnedAsset(assetId) {
    assetId = Number(assetId);
    if (!assetId) return null;
    const userId = await RB.getUserId();
    const r = await RB.req(`https://inventory.roblox.com/v1/users/${userId}/items/Asset/${assetId}/is-owned`);
    if (!r.ok) return null;
    if ((await r.text()).trim() !== "true") return null;
    const info = (await RB.getAssetInfo([assetId])).get(assetId);
    return { id: assetId, name: info?.name || "Item #" + assetId, type: info?.type || "" };
  },

  // Your inventory, newest first: { items: [{ id, name, type, created }], next }
  async getInventory(assetTypes, cursor = "", limit = 50) {
    const userId = await RB.getUserId();
    const url =
      `https://inventory.roblox.com/v2/users/${userId}/inventory?assetTypes=${assetTypes.join(",")}` +
      `&limit=${limit}&sortOrder=Desc` +
      (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
    const r = await RB.req(url);
    if (!r.ok) throw new Error("Could not load your inventory (" + r.status + ")");
    const j = await r.json();
    const items = (j.data || []).map((i) => ({
      id: Number(i.assetId),
      name: i.assetName || "",
      type:
        typeof i.assetType === "object"
          ? i.assetType?.name
          : typeof i.assetType === "number"
            ? ASSET_TYPE_NAMES[i.assetType] || ""
            : i.assetType,
      created: i.created
    }));
    // The v2 inventory does not always include names, so look them up
    const unnamed = items.filter((i) => !i.name).map((i) => i.id);
    if (unnamed.length) {
      const infos = await RB.getAssetInfo(unnamed);
      items.forEach((i) => {
        if (!i.name) {
          const info = infos.get(i.id);
          i.name = info?.name || "Item #" + i.id;
          if (!i.type && info?.type) i.type = info.type;
        }
      });
    }
    return { items, next: j.nextPageCursor || "" };
  },

  // Outfits: isEditable=true -> "Creations", isEditable=false -> "Purchased"
  async getOutfits(isEditable, page = 1) {
    const userId = await RB.getUserId();
    const perPage = 50;
    const query = `outfits?page=${page}&itemsPerPage=${perPage}&isEditable=${isEditable}`;
    let r = await RB.req(`https://avatar.roblox.com/v1/users/${userId}/${query}`);
    if (r.status === 404) r = await RB.req(`https://avatar.roblox.com/v2/avatar/users/${userId}/${query}`);
    if (!r.ok) throw new Error("Could not load your avatars (" + r.status + ")");
    const list = (await r.json()).data || [];
    const thumbs = new Map();
    if (list.length) {
      try {
        const t = await RB.req(
          `https://thumbnails.roblox.com/v1/users/outfits?userOutfitIds=${list.map((o) => o.id).join(",")}&size=150x150&format=Png&isCircular=false`
        );
        if (t.ok) ((await t.json()).data || []).forEach((d) => d.imageUrl && thumbs.set(Number(d.targetId), d.imageUrl));
      } catch {}
    }
    return {
      items: list.map((o) => ({ id: Number(o.id), name: o.name || "Avatar", imageUrl: thumbs.get(Number(o.id)) || "" })),
      hasMore: list.length >= perPage
    };
  },

  // Purchased full-body characters (bundleType 1 = Body)
  async getBundles(cursor = "") {
    const userId = await RB.getUserId();
    const r = await RB.req(
      `https://catalog.roblox.com/v1/users/${userId}/bundles?bundleType=1&limit=50&sortOrder=Desc` +
        (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "")
    );
    if (!r.ok) throw new Error("Could not load your characters (" + r.status + ")");
    const j = await r.json();
    const list = j.data || [];
    const thumbs = new Map();
    if (list.length) {
      try {
        const t = await RB.req(
          `https://thumbnails.roblox.com/v1/bundles/thumbnails?bundleIds=${list.map((b) => b.id).join(",")}&size=150x150&format=Png&isCircular=false`
        );
        if (t.ok) ((await t.json()).data || []).forEach((d) => d.imageUrl && thumbs.set(Number(d.targetId), d.imageUrl));
      } catch {}
    }
    // Some bundle lists omit the outfit id, so look it up in the bundle details
    const outfitOf = new Map();
    const findOutfit = (b) => Number((b.items || []).find((i) => i.type === "UserOutfit")?.id) || 0;
    list.forEach((b) => { const o = findOutfit(b); if (o) outfitOf.set(Number(b.id), o); });
    const lack = list.filter((b) => !outfitOf.has(Number(b.id))).map((b) => b.id);
    for (let i = 0; i < lack.length; i += 50) {
      try {
        const d = await RB.req(`https://catalog.roblox.com/v1/bundles/details?bundleIds=${lack.slice(i, i + 50).join(",")}`, { method: "GET" });
        if (d.ok) for (const b of await d.json()) { const o = findOutfit(b); if (o) outfitOf.set(Number(b.id), o); }
      } catch {}
    }
    return {
      items: list.map((b) => ({
        id: Number(b.id),
        name: b.name || "Character #" + b.id,
        outfitId: outfitOf.get(Number(b.id)) || 0,
        bundleType: b.bundleType || "",
        imageUrl: thumbs.get(Number(b.id)) || ""
      })),
      next: j.nextPageCursor || ""
    };
  },

  async wearBundle(bundle) {
    let outfitId = bundle.outfitId;
    if (!outfitId) {
      const r = await RB.req(`https://catalog.roblox.com/v1/bundles/${bundle.id}/details`);
      if (r.ok) outfitId = Number(((await r.json()).items || []).find((i) => i.type === "UserOutfit")?.id) || 0;
    }
    if (!outfitId) throw new Error("This character has no wearable outfit");
    return RB.wearOutfit(outfitId);
  },

  async postAvatar(url, body = {}) {
    const r = await RB.req(url, { method: "POST", body: JSON.stringify(body) });
    let j = {};
    try { j = await r.json(); } catch {}
    if (!r.ok || j.success === false) {
      console.warn("Avatar request failed", url, r.status, j, body);
      const e = j.errors?.[0];
      const err = new Error((e?.message || j.message || "Roblox rejected the change") + " (" + r.status + (e?.code ? "/" + e.code : "") + ")");
      err.status = r.status;
      throw err;
    }
    return j;
  },

  // Avatar changes run one at a time, so two quick clicks can't overwrite each other
  avatarQueue: Promise.resolve(),
  queueAvatar(fn) {
    const run = RB.avatarQueue.then(fn);
    RB.avatarQueue = run.catch(() => {});
    return run;
  },

  // Removes null/undefined values (recursively) so Roblox never receives "meta": { "position": null }
  _stripNulls(v) {
    if (Array.isArray(v)) return v.map((x) => RB._stripNulls(x));
    if (v && typeof v === "object") {
      const out = {};
      for (const [k, val] of Object.entries(v)) {
        if (val === null || val === undefined) continue;
        out[k] = RB._stripNulls(val);
      }
      return out;
    }
    return v;
  },

  // Builds one asset entry for set-wearing-assets.
  //  "full"   -> { id, name, assetType, currentVersionId, meta }  (what the Roblox site sends)
  //  "meta"   -> { id, meta }   (fallback)
  //  "legacy" -> { id, meta: { order, puffiness, version } } only (last resort)
  _buildAsset(x, mode) {
    const id = Number(x.id);
    const meta = x.meta ? RB._stripNulls(x.meta) : null;
    const hasMeta = meta && Object.keys(meta).length > 0;
    if (mode === "legacy") {
      const m = meta || {};
      const lm = {};
      if (Number.isFinite(m.order)) lm.order = m.order;
      if (Number.isFinite(m.puffiness)) lm.puffiness = m.puffiness;
      if (Number.isFinite(m.version)) lm.version = m.version;
      return Object.keys(lm).length ? { id, meta: lm } : { id };
    }
    const out = { id };
    if (mode === "full") {
      if (x.name) out.name = x.name;
      if (x.assetType && typeof x.assetType === "object") out.assetType = { id: x.assetType.id, name: x.assetType.name };
      else if (x.assetType) out.assetType = x.assetType;
      if (x.currentVersionId !== undefined && x.currentVersionId !== null) out.currentVersionId = x.currentVersionId;
    }
    if (hasMeta) out.meta = meta;
    return out;
  },

  // Replaces the whole list of worn items. "meta" keeps layered clothing order AND the
  // Accessory Refinement settings (position / rotation / scale / order / puffiness / version).
  async setWearingAssets(assets) {
    const seen = new Set();
    const unique = [];
    for (const x of assets) {
      const id = Number(x.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      unique.push(x);
    }
    const url = "https://avatar.roblox.com/v2/avatar/set-wearing-assets";
    let lastErr;
    for (const mode of ["full", "meta", "legacy"]) {
      try {
        const res = await RB.postAvatar(url, { assets: unique.map((x) => RB._buildAsset(x, mode)) });
        return res.invalidAssetIds || [];
      } catch (e) {
        lastErr = e;
        // Only a 400 (payload rejected) is worth retrying with a simpler payload
        if (e.status !== 400) throw e;
        console.warn("set-wearing-assets rejected in mode", mode, "- trying a simpler payload");
      }
    }
    throw lastErr;
  },

  // Wear or remove one item (keeps everything else you are wearing)
  setItemWorn(assetId, itemType, wear) {
    return RB.queueAvatar(async () => {
      assetId = Number(assetId);
      let assets = (await RB.getAvatar()).assets || [];
      if (wear) {
        // Single-slot types (shirt, pants, face...) replace the one already worn
        const isAccessory = !itemType || itemType === "Hat" || /Accessory$/.test(itemType);
        if (!isAccessory) assets = assets.filter((x) => (x.assetType?.name || "") !== itemType);
        if (!assets.some((x) => Number(x.id) === assetId)) {
          // Roblox allows at most 33 worn items in total
          if (assets.length >= 33) {
            throw new Error("You already wear 33 items (Roblox max). Remove one first in the Currently Wearing tab.");
          }
          const item = { id: assetId };
          // Layered clothing needs an order: put the new item on top
          if (/^(TShirt|Shirt|Pants|Jacket|Sweater|Shorts|LeftShoe|RightShoe|DressSkirt)Accessory$/.test(itemType)) {
            item.meta = { order: Math.max(0, ...assets.map((x) => x.meta?.order || 0)) + 1, version: 1 };
          }
          assets = [...assets, item];
        }
      } else {
        assets = assets.filter((x) => Number(x.id) !== assetId);
      }
      const invalid = await RB.setWearingAssets(assets);
      if (wear && invalid.map(Number).includes(assetId)) throw new Error("Roblox would not let you wear this item");
    });
  },

  // The old "/outfits/{id}/wear" route was removed, so this copies what the Roblox site does:
  //  1. GET  /outfits/{id}/details
  //  2. POST set-player-avatar-type  (R6 / R15, before anything that depends on it)
  //  3. POST set-wearing-assets      (full asset list incl. meta = Accessory Refinement + layering)
  //  4. POST set-scales              (height, width, head, depth, proportion, bodyType)
  //  5. POST set-body-colors
  // Every request uses credentials: "include" and the x-csrf-token header (see RB.req).
  // Returns a list of the parts that could not be applied.
  wearOutfit(outfitId) {
    return RB.queueAvatar(async () => {
      let r = await RB.req(`https://avatar.roblox.com/v3/outfits/${outfitId}/details`);
      if (!r.ok) r = await RB.req(`https://avatar.roblox.com/v4/outfits/${outfitId}/details`);
      if (!r.ok) throw new Error("Could not load this outfit (" + r.status + ")");
      const o = await r.json();
      // Never send an empty list by mistake: that would take everything off
      if (!Array.isArray(o.assets) || !o.assets.length) throw new Error("This outfit has no readable items");

      const failed = [];
      const attempt = async (label, url, body) => {
        try { await RB.postAvatar(url, body); return true; }
        catch (e) { console.warn("Outfit part failed:", label, e); failed.push(label); return false; }
      };

      // 1) R6 / R15 first, so scaling and body parts are validated against the right rig
      const type = o.playerAvatarType?.playerAvatarType || o.playerAvatarType;
      if (type === "R15" || type === "R6") {
        await attempt("body type", "https://avatar.roblox.com/v1/avatar/set-player-avatar-type", { playerAvatarType: type });
      }

      // 2) All assets with their full meta (position / rotation / scale / order / puffiness / version)
      const invalid = await RB.setWearingAssets(o.assets);
      if (invalid.length) failed.push(`${invalid.length} item(s)`);

      // 3) Body scale (Height, Width, Head, Depth, Proportion, Body type). Applied after the
      //    type switch and the assets, so nothing resets it afterwards.
      if (o.scale && typeof o.scale === "object") {
        const scale = {};
        for (const k of ["height", "width", "head", "depth", "proportion", "bodyType"]) {
          const v = Number(o.scale[k]);
          if (o.scale[k] !== undefined && o.scale[k] !== null && Number.isFinite(v)) scale[k] = v;
        }
        if (Object.keys(scale).length) await attempt("scale", "https://avatar.roblox.com/v1/avatar/set-scales", scale);
      }

      // 4) Body colors: newer outfits use hex "bodyColor3s", older ones use BrickColor ids in "bodyColors"
      if (o.bodyColor3s && typeof o.bodyColor3s === "object") {
        await attempt("skin colors", "https://avatar.roblox.com/v2/avatar/set-body-colors", o.bodyColor3s);
      } else if (o.bodyColors && typeof o.bodyColors === "object") {
        await attempt("skin colors", "https://avatar.roblox.com/v1/avatar/set-body-colors", o.bodyColors);
      }
      return failed;
    });
  },

  // Emotes: slots 1-8
  async equipEmote(assetId, assetName, slot) {
    let r = await RB.req(`https://avatar.roblox.com/v1/emotes/${assetId}/${slot}`, { method: "POST", body: "{}" });
    if (!r.ok && (r.status === 400 || r.status === 404)) {
      r = await RB.req(`https://avatar.roblox.com/v1/emotes/${encodeURIComponent(assetName)}/${slot}`, { method: "POST", body: "{}" });
    }
    if (!r.ok) throw new Error("Could not equip the emote (" + r.status + ")");
  },

  async unequipEmote(slot) {
    const r = await RB.req(`https://avatar.roblox.com/v1/emotes/${slot}`, { method: "DELETE" });
    if (!r.ok) throw new Error("Could not remove the emote (" + r.status + ")");
  },

  // ---------- Profile: favorite games, communities, badges ----------
  // Thumbnails in batches of 100: Map(id -> url). path e.g. "badges/icons", param e.g. "badgeIds"
  async _thumbs(path, param, ids) {
    const out = new Map();
    const list = [...new Set((ids || []).filter(Boolean).map(Number))];
    for (let i = 0; i < list.length; i += 100) {
      try {
        const r = await RB.req(
          `https://thumbnails.roblox.com/v1/${path}?${param}=${list.slice(i, i + 100).join(",")}&size=150x150&format=Png&isCircular=false`,
          { method: "GET" }
        );
        if (r.ok) ((await r.json()).data || []).forEach((d) => d.imageUrl && out.set(Number(d.targetId), d.imageUrl));
      } catch {}
    }
    return out;
  },

  // Games you favorited, newest first: { items: [{ universeId, placeId, name, url, iconUrl }], next }
  async getFavoriteGames(cursor = "") {
    const userId = await RB.getUserId();
    const r = await RB.req(
      `https://games.roblox.com/v2/users/${userId}/favorite/games?limit=50&sortOrder=Desc` +
        (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""),
      { method: "GET" }
    );
    if (!r.ok) throw new Error("Could not load your favorites (" + r.status + ")");
    const j = await r.json();
    const list = (j.data || []).filter((g) => g.rootPlace?.id);
    const icons = await RB.getIconsByUniverseIds(list.map((g) => g.id));
    return {
      items: list.map((g) => ({
        universeId: g.id,
        placeId: g.rootPlace.id,
        name: g.name || "Roblox Game",
        url: `https://www.roblox.com/games/${g.rootPlace.id}`,
        iconUrl: icons.get(g.id) || ""
      })),
      next: j.nextPageCursor || ""
    };
  },

  // Communities (groups) you are in: { items: [{ id, name, members, role, iconUrl }], next: "" }
  async getMyGroups() {
    const userId = await RB.getUserId();
    const r = await RB.req(`https://groups.roblox.com/v1/users/${userId}/groups/roles`, { method: "GET" });
    if (!r.ok) throw new Error("Could not load your communities (" + r.status + ")");
    const list = ((await r.json()).data || []).filter((x) => x.group?.id);
    const icons = await RB._thumbs("groups/icons", "groupIds", list.map((x) => x.group.id));
    return {
      items: list.map((x) => ({
        id: Number(x.group.id),
        name: x.group.name || "Community",
        members: x.group.memberCount,
        role: x.role?.name || "",
        iconUrl: icons.get(Number(x.group.id)) || ""
      })),
      next: ""
    };
  },

  // Badges you own, newest first: { items: [{ id, name, description, iconUrl, owned: true, gameName }], next }
  async getMyBadges(cursor = "") {
    const userId = await RB.getUserId();
    const r = await RB.req(
      `https://badges.roblox.com/v1/users/${userId}/badges?limit=100&sortOrder=Desc` +
        (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""),
      { method: "GET" }
    );
    if (!r.ok) throw new Error("Could not load your badges (" + r.status + ")");
    const j = await r.json();
    const list = j.data || [];
    const icons = await RB._thumbs("badges/icons", "badgeIds", list.map((b) => b.id));
    return {
      items: list.map((b) => ({
        id: Number(b.id),
        name: b.displayName || b.name || "Badge",
        description: b.description || "",
        iconUrl: icons.get(Number(b.id)) || "",
        owned: true,
        gameName: b.awardingUniverse?.name || ""
      })),
      next: j.nextPageCursor || ""
    };
  },

  // All badges of one game, with owned = true/false for YOU: { items, truncated }
  async getUniverseBadges(universeId) {
    const userId = await RB.getUserId();
    const all = [];
    let cursor = "";
    let truncated = false;
    for (let page = 0; page < 5; page++) {
      const r = await RB.req(
        `https://badges.roblox.com/v1/universes/${universeId}/badges?limit=100&sortOrder=Asc` +
          (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""),
        { method: "GET" }
      );
      if (!r.ok) {
        if (page === 0) throw new Error("Could not load the game's badges (" + r.status + ")");
        truncated = true;
        break;
      }
      const j = await r.json();
      all.push(...(j.data || []));
      cursor = j.nextPageCursor || "";
      if (!cursor) break;
      if (page === 4) truncated = true;
    }
    const ids = all.map((b) => Number(b.id));
    const dates = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      try {
        const r = await RB.req(
          `https://badges.roblox.com/v1/users/${userId}/badges/awarded-dates?badgeIds=${ids.slice(i, i + 100).join(",")}`,
          { method: "GET" }
        );
        if (r.ok) ((await r.json()).data || []).forEach((d) => dates.set(Number(d.badgeId), d.awardedDate));
      } catch {}
    }
    const icons = await RB._thumbs("badges/icons", "badgeIds", ids);
    return {
      items: all.map((b) => ({
        id: Number(b.id),
        name: b.displayName || b.name || "Badge",
        description: b.description || "",
        iconUrl: icons.get(Number(b.id)) || "",
        owned: dates.has(Number(b.id)),
        date: dates.get(Number(b.id)) || ""
      })),
      truncated
    };
  },

  // ---------- Roblox Favorite + Community of a game ----------
  gameInfoCache: new Map(), // placeId -> { universeId, groupId, groupName }

  async _apiError(r, fallback) {
    let j = {};
    try { j = await r.json(); } catch {}
    const e = j.errors?.[0];
    const err = new Error((e?.message || j.message || fallback) + " (" + r.status + ")");
    err.status = r.status;
    err.challenge = !!r.headers.get("rblx-challenge-id"); // Roblox wants a captcha / verification
    return err;
  },

  // { universeId, groupId (0 if the game belongs to a single user), groupName }
  async getGameInfo(placeId) {
    placeId = Number(placeId);
    const cached = RB.gameInfoCache.get(placeId);
    if (cached) return cached;
    const u = await RB.req(`https://apis.roblox.com/universes/v1/places/${placeId}/universe`, { method: "GET" });
    if (!u.ok) throw new Error("Could not find the game (" + u.status + ")");
    const universeId = (await u.json()).universeId;
    if (!universeId) throw new Error("Could not find the game");
    let groupId = 0, groupName = "";
    try {
      const r = await RB.req(`https://games.roblox.com/v1/games?universeIds=${universeId}`, { method: "GET" });
      if (r.ok) {
        const g = ((await r.json()).data || [])[0];
        if (g?.creator?.type === "Group") {
          groupId = Number(g.creator.id);
          groupName = g.creator.name || "";
        }
      }
    } catch {}
    const info = { universeId, groupId, groupName };
    RB.gameInfoCache.set(placeId, info);
    return info;
  },

  // Upcoming (not started yet) events of a game. Returns [{ id, title, rsvp: "going"|"notGoing"|"none", start }]
  // Event ids are 64-bit numbers: they are turned into strings BEFORE JSON.parse so no digit is lost.
  async _jsonSafeIds(r) {
    const txt = await r.text();
    try { return JSON.parse(txt.replace(/"(id|eventId|virtualEventId)"\s*:\s*(\d{15,})/g, '"$1":"$2"')); }
    catch { return null; }
  },

  async getUpcomingEvents(universeId) {
    const base = `https://apis.roblox.com/virtual-events/v1/universes/${universeId}/virtual-events`;
    const urls = [base, base + "?limit=50", base + "?limit=50&sortOrder=Asc"];
    let list = null, lastErr = "";
    for (const u of urls) {
      try {
        let url = u, rows = [];
        for (let page = 0; page < 3 && url; page++) {
          const r = await RB.req(url, { method: "GET" });
          if (!r.ok) { lastErr = "events-" + r.status; rows = null; break; }
          const j = await RB._jsonSafeIds(r);
          if (!j) { lastErr = "events-bad-json"; rows = null; break; }
          rows.push(...(Array.isArray(j) ? j : (j.data || j.events || j.virtualEvents || [])));
          const cur = Array.isArray(j) ? "" : (j.nextPageCursor || "");
          url = cur ? base + (base.includes("?") ? "&" : "?") + "cursor=" + encodeURIComponent(cur) : "";
        }
        if (rows) { list = rows; break; }
      } catch (e) { lastErr = String(e.message || e); }
    }
    if (!list) throw new Error(lastErr || "events-failed");

    const now = Date.now();
    const out = [];
    for (const e of list) {
      const id = e.id ?? e.eventId ?? e.virtualEventId;
      if (id == null) continue;
      const st = String(e.eventStatus || e.status || "").toLowerCase();
      if (st && !["active", "published", "scheduled", "upcoming"].includes(st)) continue; // draft / cancelled / ended
      const start = Date.parse(e.eventTime?.startUtc || e.startUtc || e.startTime || "");
      const end = Date.parse(e.eventTime?.endUtc || e.endUtc || e.endTime || "");
      if (Number.isFinite(end) && end < now) continue;      // already finished
      if (Number.isFinite(start) && start <= now) continue; // already started: Roblox shows "Join", not "Notify Me"
      let rsvp = e.userRsvpStatus || e.rsvpStatus;
      if (!rsvp) { // the list did not include it -> ask for the single event
        try {
          const ri = await RB.req(`https://apis.roblox.com/virtual-events/v1/virtual-events/${id}`, { method: "GET" });
          if (ri.ok) { const jj = await RB._jsonSafeIds(ri); rsvp = jj && jj.userRsvpStatus; }
        } catch {}
      }
      out.push({ id: String(id), title: e.displayTitle || e.title || "Event", rsvp: rsvp || "none", start: Number.isFinite(start) ? start : 0 });
    }
    out.sort((x, y) => x.start - y.start);
    return out.slice(0, 6);
  },

  // Follow ("Notify Me") = going, Unfollow Event = notGoing
  async setEventRsvp(eventId, going) {
    const status = going ? "going" : "notGoing";
    const root = `https://apis.roblox.com/virtual-events/v1/virtual-events/${eventId}/rsvps`;
    let r = await RB.req(`${root}/${status}`, { method: "POST", body: "{}" });
    if (r.status === 404 || r.status === 405) { // fallback shape: status in the body
      r = await RB.req(root, { method: "POST", body: JSON.stringify({ rsvpStatus: status }) });
    }
    if (!r.ok) throw await RB._apiError(r, "Could not change the event notification");
  },

  async getFavorite(universeId) {
    const userId = await RB.getUserId();
    const r = await RB.req(`https://games.roblox.com/v1/games/${universeId}/favorites/user/${userId}`, { method: "GET" });
    if (!r.ok) throw new Error("favorite-" + r.status);
    return !!(await r.json()).isFavorited;
  },

  async setFavorite(universeId, isFavorited) {
    const r = await RB.req(`https://games.roblox.com/v1/games/${universeId}/favorites`, {
      method: "POST",
      body: JSON.stringify({ isFavorited: !!isFavorited })
    });
    if (!r.ok) throw await RB._apiError(r, "Could not change the favorite");
  },

  // Set of group ids you are a member of
  async getMyGroupIds() {
    const userId = await RB.getUserId();
    const r = await RB.req(`https://groups.roblox.com/v1/users/${userId}/groups/roles`, { method: "GET" });
    if (!r.ok) throw new Error("groups-" + r.status);
    return new Set(((await r.json()).data || []).map((x) => Number(x.group?.id)));
  },

  async joinGroup(groupId) {
    const r = await RB.req(`https://groups.roblox.com/v1/groups/${groupId}/users`, { method: "POST", body: "{}" });
    if (!r.ok) throw await RB._apiError(r, "Could not join the community");
  },

  async leaveGroup(groupId) {
    const userId = await RB.getUserId();
    const r = await RB.req(`https://groups.roblox.com/v1/groups/${groupId}/users/${userId}`, { method: "DELETE" });
    if (!r.ok) throw await RB._apiError(r, "Could not leave the community");
  },

  // Server Hop: mode = "empty" (fewest players) | "lowping" (lowest ping)
  async serverHop(placeId, mode = "empty", excludeGameId = null) {
    if (!placeId) return;
    const sortOrder = mode === "empty" ? "Asc" : "Desc";
    const r = await RB.req(
      `https://games.roblox.com/v1/games/${placeId}/servers/Public?sortOrder=${sortOrder}&limit=50&excludeFullGames=true`
    );
    if (!r.ok) {
      throw new Error("Could not load the server list (" + r.status + ")");
    }
    const j = await r.json();
    let servers = (j.data || []).filter((s) => s.id && s.playing < s.maxPlayers);

    if (excludeGameId) {
      const filtered = servers.filter((s) => s.id !== excludeGameId);
      if (filtered.length) servers = filtered;
    }

    if (!servers.length) {
      throw new Error("No available public servers found.");
    }

    let chosen = servers[0];
    if (mode === "lowping") {
      // Sort by lowest ping (if the API returns it)
      const withPing = servers.filter((s) => typeof s.ping === "number" && s.ping > 0);
      if (withPing.length) {
        withPing.sort((a, b) => a.ping - b.ping);
        chosen = withPing[0];
      }
    } else {
      // "empty": pick the server with the fewest players
      servers.sort((a, b) => a.playing - b.playing);
      chosen = servers[0];
    }

    await RB.launchGame(placeId, null, chosen.id);
    return chosen;
  },

  // Launch a game directly in the Roblox Client via the roblox-player: protocol with a valid ticket
  async launchGame(placeId, followUserId = null, gameInstanceId = null) {
    if (!placeId) return;

    const r = await RB.req("https://auth.roblox.com/v1/authentication-ticket", {
      method: "POST",
      body: "{}"
    });

    const authTicket = r.headers.get("rbx-authentication-ticket") || "";

    if (!authTicket) {
      alert("Could not get an authentication ticket (error 403). Make sure you are logged in to roblox.com and reload the extension.");
      return;
    }

    const launchTime = Date.now();
    const browserTrackerId = Math.floor(100000000 + Math.random() * 900000000);

    let requestType = "RequestGame";
    let extraParams = `&placeId=${placeId}&isPlayTogetherGame=false`;

    if (followUserId) {
      requestType = "RequestFollowUser";
      extraParams = `&userId=${followUserId}`;
    } else if (gameInstanceId) {
      requestType = "RequestGameJob";
      extraParams = `&placeId=${placeId}&gameId=${gameInstanceId}`;
    }

    const fullLauncherUrl = `https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=${requestType}&browserTrackerId=${browserTrackerId}${extraParams}`;

    const protocolUrl =
      `roblox-player:1+launchmode:play` +
      `+gameinfo:${encodeURIComponent(authTicket)}` +
      `+launchtime:${launchTime}` +
      `+placelauncherurl:${encodeURIComponent(fullLauncherUrl)}` +
      `+browsertrackerid:${browserTrackerId}` +
      `+robloxLocale:en_us+gameLocale:en_us`;

    let iframe = document.getElementById("rb-protocol-launcher");
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.id = "rb-protocol-launcher";
      iframe.style.display = "none";
      document.body.appendChild(iframe);
    }
    iframe.src = protocolUrl;
  }
};