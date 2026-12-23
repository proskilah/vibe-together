// A stand-in for Spotify's player with the same surface VibeTogether uses, including the awkward parts:
// commands take time, unknown play() options are ignored, ads can't be skipped, some songs aren't available.
(() => {
  const cfg = Object.assign({ name: "User", lag: [60, 350], unavailable: [], relink: {}, adOnNextPlay: false }, window.__cfg || {});
  const id = (s) => (s + "0".repeat(22)).slice(0, 22);
  const U = (s) => "spotify:track:" + id(s);
  const DUR = window.__dur || {};
  const item = (uri, name) => ({ uri, name: name || "Song " + uri.slice(14).replace(/0+$/, ""), type: "track", artists: [{ name: "Artist" }], images: [{ url: "spotify:image:ab67616d" }], duration: { milliseconds: DUR[uri] || 180000 }, uid: "u" + Math.random().toString(36).slice(2) });
  const ad = () => ({ uri: "spotify:ad:000000012c603b5a1c0f0a5a00000001", name: "Advertisement", type: "ad", duration: { milliseconds: cfg.adMs || 2500 } });
  const wait = () => new Promise((r) => setTimeout(r, cfg.lag[0] + Math.random() * (cfg.lag[1] - cfg.lag[0])));
  let state = { item: null, isPaused: true, timestamp: Date.now(), positionAsOfTimestamp: 0, duration: 0 };
  let queued = [], ctx = ["ctxa", "ctxb", "ctxc", "ctxd"].map((x) => item(U((cfg.ctx || "") + x))), afterAd = null;
  const subs = [], listeners = {}, calls = [];
  const pos = () => (state.isPaused ? 0 : Date.now() - state.timestamp) + state.positionAsOfTimestamp;
  const set = (p) => {
    const old = state;
    state = { ...state, ...p, timestamp: Date.now() };
    Spicetify.Player.data = state;
    subs.forEach((f) => f({ data: state }));
    if (old.item?.uri !== state.item?.uri) (listeners.songchange || []).forEach((f) => f({ data: state }));
    if (old.isPaused !== state.isPaused) (listeners.onplaypause || []).forEach((f) => f({ data: state }));
  };
  const begin = (it, at = 0, paused = false) => {
    if (cfg.adOnNextPlay) { cfg.adOnNextPlay = false; afterAd = [it, at, paused]; const a = ad(); return set({ item: a, duration: a.duration.milliseconds, positionAsOfTimestamp: 0, isPaused: false }); }
    set({ item: it, duration: it.duration.milliseconds, positionAsOfTimestamp: at, isPaused: paused });
  };
  const advance = () => { if (afterAd) { const a = afterAd; afterAd = null; return begin(...a); } const n = queued.shift() || ctx.shift() || item(U("auto" + Math.random().toString(36).slice(2, 8))); begin(n); };
  setInterval(() => { if (state.item && !state.isPaused && pos() >= state.duration) advance(); }, 20);
  const flaky = () => { if (Math.random() < (cfg.failRate || 0)) throw new Error("player error"); };
  const isAd = () => state.item?.type === "ad";
  const api = {
    get _state() { return state; }, _events: { addListener: (_, f) => subs.push(f) },
    async play({ uri }, _c, o = {}) {
      calls.push(["play", uri, o]); await wait(); flaky();
      if (cfg.ignoreOptions) o = {};
      if (cfg.unavailable.includes(uri)) throw new Error("unavailable");
      if (isAd()) { afterAd = [item(uri), o.seekTo || 0, !!o.paused]; return; }
      const real = cfg.relink[uri];
      begin(real ? item(real, item(uri).name) : item(uri), o.seekTo || 0, !!o.paused);
    },
    async pause() { calls.push(["pause"]); await wait(); flaky(); if (!state.isPaused) set({ positionAsOfTimestamp: pos(), isPaused: true }); },
    async resume() { calls.push(["resume"]); await wait(); flaky(); if (state.isPaused) set({ positionAsOfTimestamp: pos(), isPaused: false }); },
    async seekTo(ms) { calls.push(["seek", ms]); await wait(); flaky(); if (!isAd()) set({ positionAsOfTimestamp: ms }); },
    async skipToNext() { calls.push(["next"]); await wait(); if (!isAd()) advance(); },
    async skipToPrevious() { calls.push(["prev"]); await wait(); if (!isAd()) set({ positionAsOfTimestamp: 0 }); },
    async addToQueue(l) { await wait(); queued.push(...l.map((x) => item(x.uri))); },
    async removeFromQueue(l) { await wait(); queued = queued.filter((q) => !l.some((x) => x.uri === q.uri && (!x.uid || x.uid === q.uid))); },
    getQueue: () => ({ queued, nextUp: ctx }),
  };
  window.Spicetify = {
    Player: { origin: api, data: null, getProgress: pos, addEventListener: (t, f) => (listeners[t] ||= []).push(f) },
    Platform: { PlayerAPI: api, UserAPI: { getUser: async () => ({ displayName: cfg.name, images: [] }) } },
    LocalStorage: { get: (k) => window.__ls?.[k] ?? null, set: (k, v) => { (window.__ls ||= {})[k] = v; } },
    Locale: { getLocale: () => cfg.locale || "es" },
    Topbar: { Button: class { constructor(l, i, f) { this.element = document.createElement("div"); const b = document.createElement("button"); b.innerHTML = i; b.id = "vt-open"; b.onclick = () => f(this); b.ariaLabel = l; this.element.append(b); document.body.append(this.element); } } },
    ContextMenu: { Item: class { constructor(n, f) { window.__menu = f; } register() {} } },
    showNotification: (m) => { (window.__notes ||= []).push(m); },
  };
  window.__ls = { ...window.__saved, "vibeTogether:server": JSON.stringify({ host: "127.0.0.1", port: window.__port, path: "/", secure: false, config: { iceServers: [], iceTransportPolicy: cfg.blockP2P ? "relay" : "all" } }), "vibeTogether:relays": JSON.stringify(cfg.relays || ["ws://127.0.0.1:9472/mqtt", "ws://127.0.0.1:9473/mqtt"]) };
  window.T = { cfg, U, calls, begin, item, state: () => state, begins: (n, at) => begin(item(U(n)), at), ad: () => { afterAd = [state.item, pos(), state.isPaused]; const a = ad(); set({ item: a, duration: a.duration.milliseconds, positionAsOfTimestamp: 0, isPaused: false }); },
    read: () => ({ uri: state.item?.uri, playing: !state.isPaused, pos: pos(), wall: Date.now(), ad: isAd() }) };
})();
