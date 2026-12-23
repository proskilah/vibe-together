// Ties the room, the player and the sync engine together. The UI only reads `S` and calls these methods.
import * as player from "./player.js";
import { Room } from "./net.js";
import { Follower } from "./follow.js";
import { t } from "./i18n.js";
import { now, log, sleep, isUri, str, num, img, store, makeCode, ticker, CODE_LENGTH } from "./util.js";

const HEARTBEAT_MS = 3000;
const REJOIN_MS = 15 * 60000;
export const REACTIONS = ["❤️", "🔥", "😂", "👏", "😭"];
const reaction = (e) => (Number.isInteger(e) ? REACTIONS[e] : undefined);
const STATUSES = ["ok", "wait", "ad", "hostad", "unavail", "held"];
const notify = (msg, err = false) => { try { Spicetify.showNotification(msg, err); } catch {} };

export const S = {
  phase: "home", // home | busy | live
  error: "", net: "ok", open: true,
  roster: [], queue: [], state: null,
  get code() { return room?.code || ""; },
  get isHost() { return room?.role === "host"; },
  get myId() { return room?.id; },
  get canControl() { return S.isHost || S.open; },
  get status() { return S.net !== "ok" ? "reconnect" : S.isHost ? "host" : follower.status; },
  get position() { return S.isHost ? player.read().pos : S.state ? follower.expected(S.state) : 0; },
};

let room = null, stopTicker = null, listener = () => {}, attempt = 0;
let me = { name: "", img: "" };
let onReact = () => {}, lastReact = 0, lastSaved = 0;
export const onReaction = (fn) => { onReact = fn; };
const by = new Map();        // queued uri → who added it
let last = null, lastSent = 0, queueKey = "", lastQueue = 0, carry = [];
export const onChange = (fn) => { listener = fn; };
const changed = () => listener();

const follower = new Follower({
  hostNow: () => room.hostNow(),
  ready: () => !!room && room.role === "guest" && room.clockReady,
  canControl: () => S.open,
  onIntent: (cmd) => { if (cmd.a !== "track" || isUri(cmd.uri)) room.toHost({ t: "cmd", ...cmd }); else notify(t("t_onlysongs")); },
  onLocked: () => notify(t("t_locked")),
});

// ── identity ─────────────────────────────────────────────────────────────
export const myName = () => me.name;
export function setName(n) { me.name = str(n, 32); store.set("name", me.name); }
export async function loadProfile() {
  const p = await player.profile();
  me = { name: store.get("name") || p.name || "", img: p.img };
  changed();
}
const card = () => ({ name: me.name.trim() || "Anon", img: me.img });
const person = (m) => ({ name: str(m.name, 32).trim() || "Anon", img: img(m.img) });

// ── entering and leaving ─────────────────────────────────────────────────
const hooks = {
  hello: card,
  rank: () => Math.max(0, S.roster.filter((p) => !p.host).findIndex((p) => p.id === room.id)),
  onRole(role) {
    if (role === "host") {
      const taking = S.phase === "live";
      if (taking) { carry = S.queue.filter((q) => q.own); takeOver(); }
      S.roster = [{ id: room.id, ...card(), host: true }];
      last = null; queueKey = "";
      if (taking) notify(t("t_youhost"));
    } else follower.reset();
    changed();
  },
  onPeer(id, m, again, relay) {
    S.roster = [...S.roster.filter((p) => p.id !== id), { id, ...person(m), host: false, rtt: null, st: "wait", relay }];
    room.sendTo(id, { t: "welcome", open: S.open, roster: S.roster, state: snapshot(), queue: S.queue });
    room.broadcast({ t: "roster", roster: S.roster, joined: again ? undefined : id });
    if (!again) notify(t("t_joined", person(m).name));
    changed();
  },
  onPeerGone(id) {
    const p = S.roster.find((x) => x.id === id);
    S.roster = S.roster.filter((x) => x.id !== id);
    room.broadcast({ t: "roster", roster: S.roster });
    if (p) notify(t("t_left", p.name));
    changed();
  },
  onMessage: (from, m) => (S.isHost ? fromGuest(from, m) : fromHost(m)),
  onStatus(s) { if (s === "ok" && S.net !== "ok" && !S.isHost) notify(t("t_back")); S.net = s; changed(); },
  onEnd(why) { if (why !== "lost") store.set("cut", null); teardown(); S.error = t("e_" + why); notify(S.error, true); changed(); },
};

async function enter(code, fn) {
  if (S.phase !== "home") return;
  const mine = ++attempt;
  S.phase = "busy"; S.error = ""; changed();
  try {
    await fn(mine);
    if (mine !== attempt) return;
    S.phase = "live"; S.net = "ok";
    store.set("lastCode", room.code);
    stopTicker = ticker(250, tick);
    tick();
  } catch (e) {
    if (mine !== attempt) return;
    log("could not enter:", e.code || e);
    teardown(); S.error = t("e_" + (["notfound", "full", "version", "kicked", "timeout"].includes(e.code) ? e.code : "network"));
  }
  changed();
}

/** The session this person was in when Spotify closed or the connection was lost, if it's recent. */
export function cutSession() {
  const c = store.get("cut");
  return c && typeof c.code === "string" && c.code.length === CODE_LENGTH && Date.now() - c.at < REJOIN_MS ? c.code : null;
}
export function rejoin() {
  const code = cutSession();
  if (!code) return changed();
  return enter(code, async (mine) => {
    for (let i = 0; ; i++) {
      room = new Room(code, hooks);
      try { return await room.join(); } catch (e) {
        if (mine !== attempt || e.code !== "notfound" || i >= 2) throw e;
      }
      // Nobody is there any more: reopen it under the same code, unless someone just beat us to it.
      room = new Room(code, hooks);
      S.open = store.get("open", true);
      try { return await room.create(); } catch (e) { if (mine !== attempt || e.code !== "taken") throw e; }
    }
  });
}

export const create = () => enter(null, async (mine) => {
  for (let i = 0; ; i++) {
    room = new Room(makeCode(), hooks);
    S.open = store.get("open", true);
    try { return await room.create(); } catch (e) { if (i >= 2 || mine !== attempt) throw e; await sleep(e.code === "taken" ? 0 : 800); }
  }
});

export function join(code) {
  if (code.length !== CODE_LENGTH) { S.error = t("e_code"); return changed(); }
  return enter(code, async (mine) => {
    for (let i = 0; ; i++) {
      room = new Room(code, hooks);
      try { return await room.join(); } catch (e) {
        if (i >= 1 || mine !== attempt || !["timeout", "network"].includes(e.code)) throw e;
        await sleep(800);
      }
    }
  });
}

function teardown() {
  attempt++;
  stopTicker?.(); stopTicker = null;
  room?.close(); room = null;
  follower.reset(); by.clear();
  Object.assign(S, { phase: "home", net: "ok", roster: [], queue: [], state: null });
  last = null; carry = [];
}
export function leave() { store.set("cut", null); teardown(); S.error = ""; changed(); }

// ── host ─────────────────────────────────────────────────────────────────
function snapshot() {
  const p = player.read();
  return { uri: isUri(p.uri) ? p.uri : null, pos: Math.round(p.pos), playing: p.playing && !p.ad, at: now(), dur: p.dur, ad: p.ad, title: p.title, artist: p.artist, img: p.img };
}

function hostTick() {
  const s = snapshot(), t0 = now();
  const drift = last ? Math.abs(s.pos - (last.pos + (last.playing ? s.at - last.at : 0))) : 0;
  const news = !last || s.uri !== last.uri || s.playing !== last.playing || s.ad !== last.ad || s.title !== last.title;
  if (news || drift > 250 || t0 - lastSent > HEARTBEAT_MS) {
    room.broadcast({ t: "state", s });
    last = s; lastSent = t0; S.state = s;
    if (news) changed();
  }
  if (t0 - lastQueue > 1000) { lastQueue = t0; shareQueue(); }
}

function shareQueue() {
  const q = player.queue().map((x) => (x.own && by.has(x.uri) ? { ...x, by: by.get(x.uri) } : x));
  const key = JSON.stringify(q);
  if (key === queueKey) return;
  queueKey = key; S.queue = q;
  room.broadcast({ t: "queue", q });
  changed();
}

/** We were a guest and are now the host: keep what was playing and what people had queued. */
async function takeOver() {
  const s = S.state;
  if (s?.uri && player.read().uri !== s.uri && !player.read().ad) await player.load(s.uri, follower.expected(s), !s.playing);
  const have = new Set(player.queue().filter((x) => x.own).map((x) => x.uri));
  for (const x of carry) { if (!have.has(x.uri)) await player.add(x.uri); if (x.by) by.set(x.uri, x.by); }
  carry = [];
}

function fromGuest(id, m) {
  const p = S.roster.find((x) => x.id === id);
  if (!p) return;
  if (m.t === "ping") {
    const rtt = m.rtt == null ? null : num(m.rtt, null), st = STATUSES.includes(m.st) ? m.st : "wait";
    const shift = p.st !== st || (p.rtt == null) !== (rtt == null) || Math.abs((p.rtt || 0) - (rtt || 0)) > 25;
    if (shift) { p.st = st; p.rtt = rtt; room.broadcast({ t: "roster", roster: S.roster }); changed(); }
    return;
  }
  if (m.t === "react") { if (reaction(m.e)) { room.broadcast({ t: "react", e: m.e, id }); onReact(REACTIONS[m.e], p.name); } return; }
  if (m.t !== "cmd") return;
  if (m.a === "add") return void addAsHost(m.uri, p.name, id);
  if (!S.open) return room.sendTo(id, { t: "note", k: "t_locked" });
  act(m);
}

function act(m) {
  const p = player.read();
  if (p.ad) return; // nobody skips an ad
  if (m.a === "play") player.resume();
  else if (m.a === "pause") player.pause();
  else if (m.a === "next") player.next();
  else if (m.a === "prev") player.prev();
  else if (m.a === "seek") player.seek(Math.min(num(m.pos), p.dur || Infinity));
  else if (m.a === "track" && isUri(m.uri)) player.load(m.uri);
  else if (m.a === "remove" && isUri(m.uri)) player.unqueue(m.uri, str(m.uid, 80)).then(() => { lastQueue = 0; });
}

async function addAsHost(uri, name, id) {
  if (!isUri(uri)) return;
  const ok = await player.add(uri);
  if (!room || !S.isHost) return;
  if (!ok) { if (id) room.sendTo(id, { t: "note", k: "t_addfail" }); else notify(t("t_addfail"), true); return; }
  by.set(uri, name);
  await sleep(600);
  if (!room || !S.isHost) return;
  shareQueue();
  const title = S.queue.find((q) => q.uri === uri)?.title || "♪";
  room.broadcast({ t: "note", k: "t_added", x: [name, title] });
  notify(t("t_added", name, title));
}

// ── guest ────────────────────────────────────────────────────────────────
const cleanState = (s) => (s && typeof s === "object" ? {
  uri: isUri(s.uri) ? s.uri : null, pos: Math.max(0, num(s.pos)), playing: s.playing === true, at: num(s.at), dur: Math.max(0, num(s.dur)),
  ad: s.ad === true, title: str(s.title), artist: str(s.artist), img: img(s.img),
} : null);
const cleanRoster = (r) => (Array.isArray(r) ? r.slice(0, 25).filter((p) => p && typeof p.id === "string").map((p) => ({
  id: str(p.id, 16), ...person(p), host: p.host === true, rtt: p.rtt == null ? null : num(p.rtt, null), st: STATUSES.includes(p.st) ? p.st : "ok", relay: p.relay === true,
})) : []);
const cleanQueue = (q) => (Array.isArray(q) ? q.slice(0, 30).filter((x) => x && isUri(x.uri)).map((x) => ({
  uri: x.uri, uid: str(x.uid, 80), own: x.own === true, title: str(x.title), artist: str(x.artist), img: img(x.img), by: str(x.by, 32) || undefined,
})) : []);

function takeState(raw) {
  const s = cleanState(raw);
  if (!s) return;
  const news = !S.state || S.state.uri !== s.uri || S.state.playing !== s.playing || S.state.title !== s.title;
  S.state = s;
  follower.setTarget(s);
  if (news) changed();
}

function fromHost(m) {
  if (m.t === "state") return takeState(m.s);
  if (m.t === "react") { if (reaction(m.e) && m.id !== room.id) onReact(REACTIONS[m.e], S.roster.find((p) => p.id === m.id)?.name || ""); return; }
  if (m.t === "welcome") {
    const before = S.roster.find((p) => p.host)?.id;
    S.open = m.open !== false; S.roster = cleanRoster(m.roster); S.queue = cleanQueue(m.queue);
    takeState(m.state);
    const h = S.roster.find((p) => p.host);
    if (before && h && before !== h.id) notify(t("t_newhost", h.name));
  } else if (m.t === "roster") {
    const old = S.roster;
    S.roster = cleanRoster(m.roster);
    const j = m.joined && m.joined !== room.id && S.roster.find((p) => p.id === m.joined);
    if (j) notify(t("t_joined", j.name));
    for (const p of old) if (!S.roster.some((x) => x.id === p.id)) notify(t("t_left", p.name));
  } else if (m.t === "queue") S.queue = cleanQueue(m.q);
  else if (m.t === "open") S.open = m.open !== false;
  else if (m.t === "note" && ["t_locked", "t_added", "t_addfail"].includes(m.k)) notify(t(m.k, ...(Array.isArray(m.x) ? m.x.slice(0, 2).map((x) => str(x)) : [])));
  changed();
}

// ── both ─────────────────────────────────────────────────────────────────
let shown = "";
function tick() {
  if (!room) return;
  if (S.isHost) hostTick(); else if (room.role === "guest") follower.tick();
  room.tick(follower.status);
  if (Date.now() - lastSaved > 5000) { lastSaved = Date.now(); store.set("cut", { code: room.code, at: lastSaved }); }
  if (S.status !== shown) { shown = S.status; changed(); }
}

export function command(a, extra = {}) {
  if (!room) return;
  if (!S.canControl) return notify(t("t_locked"));
  if (S.isHost) act({ a, ...extra }); else room.toHost({ t: "cmd", a, ...extra });
}
export function react(e) {
  if (!room?.role || !REACTIONS[e] || now() - lastReact < 250) return;
  lastReact = now();
  onReact(REACTIONS[e], "");
  if (S.isHost) room.broadcast({ t: "react", e, id: room.id }); else room.toHost({ t: "react", e });
}
export function add(uris) {
  const ok = uris.filter(isUri);
  if (!room || S.phase !== "live") return notify(t("t_needroom"));
  if (!ok.length) return notify(t("t_onlysongs"));
  for (const uri of ok.slice(0, 20)) { if (S.isHost) addAsHost(uri, card().name); else room.toHost({ t: "cmd", a: "add", uri }); }
}
export function setOpen(v) { if (S.isHost) { S.open = v; store.set("open", v); room.broadcast({ t: "open", open: v }); changed(); } }
export const kick = (id) => { if (S.isHost) room.kick(id); };
export const resync = () => follower.resync();

export function start() {
  const poke = () => { if (S.phase === "live") tick(); };
  Spicetify.Player.addEventListener("songchange", poke);
  Spicetify.Player.addEventListener("onplaypause", poke);
  window.addEventListener("beforeunload", () => room?.close());
  loadProfile();
  if (cutSession()) setTimeout(() => { if (S.phase === "home") notify(t("t_rejoin")); }, 4000);
}
export const debug = { get room() { return room; }, follower };
