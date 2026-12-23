// End-to-end tests: real WebRTC between real browser pages, a local PeerJS server, a simulated Spotify player.
import puppeteer from "puppeteer-core";
import { PeerServer } from "peer";
import http from "node:http";
import { Aedes } from "aedes";
import { WebSocketServer, createWebSocketStream } from "ws";
import { readFileSync, mkdirSync } from "node:fs";
const PORT = 9470, only = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, sockets = new Set();
const startServer = () => new Promise((r) => { PeerServer({ port: PORT, path: "/", host: "127.0.0.1" }, (s) => { server = s; s.on?.("connection", (c) => { sockets.add(c); c.on("close", () => sockets.delete(c)); }); r(); }); });
const stopServer = () => new Promise((r) => { for (const s of sockets) s.destroy(); server.close(() => r()); server.closeAllConnections?.(); });
await startServer();
const brokers = [];
for (const port of [9472, 9473]) { const a = await Aedes.createBroker(), w = new WebSocketServer({ port, host: "127.0.0.1", handleProtocols: () => "mqtt" }); w.on("connection", (c) => a.handle(createWebSocketStream(c).on("error", () => {}))); brokers.push({ stop() { for (const c of w.clients) c.terminate(); w.close(); }, seen: [] }); a.on("publish", (p) => { if (p.topic.startsWith("vt2/")) brokers.at(-1).seen.push(p.payload); }); }
const web = http.createServer((_, res) => { res.setHeader("content-type", "text/html"); res.end("<!doctype html><html lang=es><body style='background:#000;margin:0;font-family:sans-serif'></body>"); }).listen(9471);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-features=WebRtcHideLocalIpsWithMdns"] });
const mock = readFileSync(new URL("mock.js", import.meta.url), "utf8"), ext = readFileSync(new URL("../vibeTogether.js", import.meta.url), "utf8");
mkdirSync(new URL("shots", import.meta.url), { recursive: true });
let errors = [];

async function user(name, cfg = {}, dur = {}) {
  const ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  await p.setViewport({ width: 900, height: 760 });
  p.on("pageerror", (e) => errors.push(name + ": " + e.message));
  await p.goto("http://127.0.0.1:9471/");
  await p.evaluate((c, d, port) => { window.__cfg = c; window.__dur = d; window.__port = port; window.__saved = c.saved; }, { name, ...cfg }, dur, PORT);
  await p.evaluate(mock); await p.evaluate(ext);
  await p.waitForFunction(() => window.VibeTogether);
  await sleep(50);
  p.v = (f, ...a) => p.evaluate(f, ...a);
  p.kill = () => ctx.close();
  p.S = () => p.v(() => { const { S } = VibeTogether.session; return { phase: S.phase, code: S.code, isHost: S.isHost, status: S.status, open: S.open, roster: S.roster, queue: S.queue, error: S.error }; });
  p.leave = () => p.v(() => VibeTogether.session.leave());
  return p;
}
const until = async (what, f, ms = 12000) => { const t = Date.now(); let last; while (Date.now() - t < ms) { last = await f(); if (last === true) return Date.now() - t; await sleep(60); } throw new Error(`timeout: ${what} (${JSON.stringify(last)})`); };
const ok = (c, m) => { if (!c) throw new Error(m); };
async function gap(a, b) {
  const [x, y] = await Promise.all([a.v(() => T.read()), b.v(() => T.read())]);
  if (x.uri !== y.uri) return `uri ${x.uri} vs ${y.uri}`;
  if (x.playing !== y.playing) return `playing ${x.playing} vs ${y.playing}`;
  return Math.abs((y.pos - (y.playing ? y.wall : 0)) - (x.pos - (x.playing ? x.wall : 0)));
}
const synced = (h, ...gs) => until("in sync", async () => { for (const g of gs) { const d = await gap(h, g); if (typeof d !== "number" || d > 360) return d; } return true; });
async function room(...cfgs) {
  const us = []; for (const [i, c] of cfgs.entries()) us.push(await user(c.name || ["Carlos", "Ana", "Luis", "Eva"][i], c, c.dur || {}));
  await us[0].v(() => { T.begins("one", 30000); return VibeTogether.session.create(); });
  const { code, phase } = await us[0].S(); ok(phase === "live" && code.length === 6, "room not created");
  for (const u of us.slice(1)) { await u.v((c) => VibeTogether.session.join(c), code); const s = await u.S(); ok(s.phase === "live", "join failed: " + s.error); }
  await synced(...us);
  return [...us, code];
}
const settle = () => sleep(3500); // long enough for a guest's own clicks to be trusted

const tests = {
  async "join lands on the same song and second"() { const [h, g] = await room({}, {}); await sleep(1500); const d = await gap(h, g); ok(d < 360, "gap " + d); console.log("   gap", Math.round(d), "ms"); },
  async "host pause, play, seek, change song"() {
    const [h, g] = await room({}, {});
    await h.v(() => Spicetify.Platform.PlayerAPI.pause()); await until("paused", async () => !(await g.v(() => T.read())).playing); await synced(h, g);
    await h.v(() => Spicetify.Platform.PlayerAPI.resume()); await synced(h, g);
    await h.v(() => Spicetify.Platform.PlayerAPI.seekTo(120000)); await until("seek", async () => (await g.v(() => T.read())).pos > 119000); await synced(h, g);
    await h.v(() => T.begins("two")); await until("song", async () => (await g.v(() => T.read())).uri === (await h.v(() => T.U("two")))); await synced(h, g);
  },
  async "no needless corrections once in sync"() { const [h, g] = await room({}, {}); await sleep(4000); const a = await g.v(() => T.calls.length); await sleep(8000); const b = await g.v(() => T.calls.length); ok(a === b, `${b - a} extra commands`); await synced(h, g); },
  async "guest uses the panel"() {
    const [h, g] = await room({}, {});
    await g.v(() => VibeTogether.session.command("pause")); await until("host paused", async () => !(await h.v(() => T.read())).playing); await synced(h, g);
    await g.v(() => VibeTogether.session.command("next")); await until("host skipped", async () => (await h.v(() => T.read())).uri === (await h.v(() => T.U("ctxa")))); await synced(h, g);
  },
  async "guest uses Spotify's own buttons"() {
    const [h, g] = await room({}, {}); await settle();
    await g.v(() => Spicetify.Platform.PlayerAPI.pause()); await until("host paused", async () => !(await h.v(() => T.read())).playing); await synced(h, g); await settle();
    await g.v(() => Spicetify.Platform.PlayerAPI.resume()); await until("host playing", async () => (await h.v(() => T.read())).playing); await synced(h, g); await settle();
    await g.v(() => Spicetify.Platform.PlayerAPI.seekTo(150000)); await until("host seeked", async () => (await h.v(() => T.read())).pos > 149000); await synced(h, g); await settle();
    await g.v(() => T.begins("mine")); await until("host changed", async () => (await h.v(() => T.read())).uri === (await h.v(() => T.U("mine")))); await synced(h, g);
  },
  async "host-only mode"() {
    const [h, g] = await room({}, {}); await h.v(() => VibeTogether.session.setOpen(false)); await until("locked", async () => !(await g.S()).open); await settle();
    await g.v(() => VibeTogether.debug); await g.v(() => VibeTogether.session.debug.room.toHost({ t: "cmd", a: "pause" })); await sleep(900); ok((await h.v(() => T.read())).playing, "host obeyed a forbidden command");
    await g.v(() => T.begins("mine")); await synced(h, g); await settle();
    await g.v(() => Spicetify.Platform.PlayerAPI.pause()); await until("held", async () => (await g.S()).status === "held"); await sleep(4000); ok(!(await g.v(() => T.read())).playing && (await h.v(() => T.read())).playing, "local pause not respected");
    await g.v(() => Spicetify.Platform.PlayerAPI.resume()); await synced(h, g);
  },
  async "shared queue"() {
    const [h, g] = await room({}, {});
    await g.v(() => __menu([T.U("wish")])); await until("queued", async () => { const q = (await g.S()).queue[0]; return q?.own && q.by === "Ana" && q.uri === "spotify:track:wish000000000000000000" || q; });
    await h.v(() => Spicetify.Platform.PlayerAPI.skipToNext()); await until("plays", async () => (await h.v(() => T.read())).uri === (await h.v(() => T.U("wish")))); await synced(h, g);
    await h.v(() => __menu([T.U("bye")])); await until("q2", async () => (await g.S()).queue[0]?.uri.includes("bye") || false);
    await g.v(() => { const q = VibeTogether.session.S.queue[0]; VibeTogether.session.command("remove", { uri: q.uri, uid: q.uid }); }); await until("removed", async () => !(await g.S()).queue.some((q) => q.own));
  },
  async "songs ending on their own"() {
    const dur = { "spotify:track:short00000000000000000": 9000, "spotify:track:ctxa000000000000000000": 9000 };
    const [h, g] = await room({ dur }, { ctx: "zz", dur }); await h.v(() => T.begins("short")); await synced(h, g);
    for (const n of ["ctxa", "ctxb"]) { await until("next " + n, async () => (await h.v(() => T.read())).uri === (await h.v((x) => T.U(x), n)), 15000); await synced(h, g); }
    ok(!(await h.v(() => T.calls)).some((c) => c[0] === "play"), "guest hijacked the host");
  },
  async "guest gets an ad"() {
    const [h, g] = await room({}, {}); await settle(); await g.v(() => { T.cfg.adMs = 5000; T.calls.length = 0; T.ad(); }); await until("ad", async () => (await g.S()).status === "ad"); await sleep(3000);
    ok((await g.v(() => T.calls.length)) === 0, "touched the ad"); ok((await h.v(() => T.read())).playing, "host disturbed"); await until("ad over", async () => !(await g.v(() => T.read())).ad); await synced(h, g);
  },
  async "ad before a new song"() { const [h, g] = await room({}, {}); await g.v(() => { T.cfg.adOnNextPlay = true; }); await h.v(() => T.begins("two")); await until("ad", async () => (await g.S()).status === "ad"); await until("ad over", async () => !(await g.v(() => T.read())).ad); await synced(h, g); },
  async "host gets an ad"() { const [h, g] = await room({}, {}); await h.v(() => { T.cfg.adMs = 4000; T.ad(); }); await until("waits", async () => { const r = await g.v(() => T.read()); return !r.playing && (await g.S()).status === "hostad"; }); await until("ad over", async () => !(await h.v(() => T.read())).ad); await synced(h, g); },
  async "song unavailable for a guest, then recovery"() {
    const [h, g] = await room({}, { unavailable: ["spotify:track:nope000000000000000000"] }); await h.v(() => T.begins("nope")); await until("unavail", async () => (await g.S()).status === "unavail"); await until("silent", async () => !(await g.v(() => T.read())).playing);
    await until("host sees it", async () => (await h.S()).roster[1].st === "unavail"); await h.v(() => T.begins("two")); await synced(h, g);
  },
  async "same recording under another id"() { const [h, g] = await room({}, { relink: { "spotify:track:two0000000000000000000": "spotify:track:alt0000000000000000000" } }); await h.v(() => T.begins("two", 5000)); await until("ok", async () => (await g.v(() => T.read())).uri.includes("alt") && (await g.S()).status === "ok"); await sleep(3000); ok((await g.v(() => T.calls.filter((c) => c[0] === "play" && c[1].includes("two")).length)) === 1, "reloaded in a loop"); },
  async "fast skipping"() { const [h, g, l] = await room({}, {}, {}); for (let i = 0; i < 12; i++) { await h.v((n) => T.begins("s" + n), i); await sleep(150); } await synced(h, g, l); },
  async "host leaves: next guest takes over, code still works"() {
    const [h, g, l, code] = await room({}, {}, {}); await g.v(() => __menu([T.U("wish")])); await until("queued", async () => (await l.S()).queue[0]?.own === true); await h.leave();
    const ms = await until("new host", async () => (await g.S()).isHost, 20000); console.log("   handover", ms, "ms"); await until("rejoined", async () => (await l.S()).status === "ok", 20000);
    ok((await g.v(() => T.read())).playing, "music stopped"); await until("queue kept", async () => (await l.S()).queue[0]?.uri.includes("wish"));
    const n = await user("Nuevo"); await n.v((c) => VibeTogether.session.join(c), code); ok((await n.S()).phase === "live", "code stopped working"); await synced(g, l, n);
  },
  async "host crashes"() { const [h, g, l] = await room({}, {}, {}); await h.kill(); const ms = await until("one host", async () => { const a = await g.S(), b = await l.S(); return a.isHost !== b.isHost && a.roster.length === 2 && b.roster.length === 2; }, 60000); console.log("   recovered in", ms, "ms"); const [a, b] = (await g.S()).isHost ? [g, l] : [l, g]; await synced(a, b); },
  async "guest drops and comes back"() { const [h, g] = await room({}, {}); await g.v(() => VibeTogether.session.debug.room.lostHost()); await until("noticed", async () => (await g.S()).status === "reconnect"); await until("back", async () => (await g.S()).status === "ok" && (await h.S()).roster.length === 2, 30000); ok((await h.S()).isHost, "host changed"); await synced(h, g); },
  async "connection service goes down mid-session"() {
    const [h, g, code] = await room({}, {}); await stopServer(); await h.v(() => T.begins("two")); await synced(h, g); ok((await g.S()).phase === "live", "lost");
    const n = await user("Nuevo"); await n.v((c) => VibeTogether.session.join(c), code); ok((await n.S()).phase === "live", "couldn't join without it"); await synced(h, g, n);
    await startServer(); await sleep(9000); await n.leave(); await n.v((c) => VibeTogether.session.join(c), code); ok(!(await n.v(() => VibeTogether.session.debug.room.relayed)), "host not listed again"); await synced(h, g, n);
  },
  async "network that blocks peer-to-peer"() {
    const [h, g, l] = await room({}, { blockP2P: true }, {}); ok(await g.v(() => VibeTogether.session.debug.room.relayed), "not relayed"); ok(!(await l.v(() => VibeTogether.session.debug.room.relayed)), "relayed without need");
    await h.v(() => T.begins("two")); await synced(h, g, l); await g.v(() => VibeTogether.session.command("pause")); await until("host paused", async () => !(await h.v(() => T.read())).playing); await synced(h, g, l);
    ok(brokers[1].seen.length && !brokers[1].seen.some((b) => /spotify|Ana|state/.test(b.toString("latin1"))), "not encrypted");
    await g.v(() => VibeTogether.session.command("play")); await synced(h, g, l);
    await h.leave(); await until("one host", async () => (await g.S()).isHost !== (await l.S()).isHost && (await g.S()).roster.length === 2 && (await l.S()).roster.length === 2, 40000); await synced(g, l);
  },
  async "wrong code, kick, hostile messages"() {
    const [h, g, l, code] = await room({ name: "<img src=x onerror=window.__xss=1>" }, {}, {}); const n = await user("Nuevo"); await n.v(() => VibeTogether.session.join("ZZZZZZ")); ok((await n.S()).error.includes("código"), "no error");
    await g.v(() => { const r = VibeTogether.session.debug.room; for (const m of [5, "x", { t: "cmd", a: "track", uri: "javascript:alert(1)" }, { t: "cmd", a: "seek", pos: "NaN" }, { t: "ping", a: {}, rtt: "x", st: "<b>" }, { t: "cmd", a: "add", uri: {} }, { t: "state", s: { uri: 1 } }]) r.toHost(m); });
    await h.v(() => { const r = VibeTogether.session.debug.room; for (const m of [{ t: "state", s: null }, { t: "roster", roster: [null, { id: 1 }] }, { t: "queue", q: [{}, 3] }, { t: "note", k: "__proto__" }]) r.broadcast(m); document.querySelector("#vt-open").click(); }); await g.v(() => document.querySelector("#vt-open").click());
    await sleep(500); await h.v(() => { VibeTogether.session.setOpen(false); VibeTogether.session.setOpen(true); }); await synced(h, g, l); ok(!(await g.v(() => window.__xss)), "script injected");
    await h.screenshot({ path: new URL("shots/host.png", import.meta.url).pathname }); await l.v(() => document.querySelector("#vt-open").click()); await l.screenshot({ path: new URL("shots/guest.png", import.meta.url).pathname });
    const ana = (await h.S()).roster.find((p) => p.name === "Ana").id; await h.v((i) => VibeTogether.session.kick(i), ana); await until("kicked", async () => (await g.S()).phase === "home"); ok((await g.S()).error.includes("sacado"), "no reason shown"); await g.screenshot({ path: new URL("shots/home.png", import.meta.url).pathname });
  },
  async "three guests, a minute of chaos"() {
    const us = (await room({}, {}, {}, {})).slice(0, 4), api = (f, ...a) => [f, a];
    const moves = [api("pause"), api("resume"), api("skipToNext"), api("seekTo", 40000), api("seekTo", 90000)];
    for (let i = 0; i < 40; i++) { const u = us[Math.floor(Math.random() * 4)], [f, a] = moves[Math.floor(Math.random() * moves.length)]; await u.v((f, a) => Spicetify.Platform.PlayerAPI[f](...a), f, a); await sleep(300 + Math.random() * 2400); }
    await us[0].v(() => Spicetify.Platform.PlayerAPI.resume()); await sleep(2500); await synced(...us); await sleep(4000); await synced(...us);
  },
};
tests["one of the two relays dies"] = async () => { const [h, g] = await room({}, { blockP2P: true }); brokers[0].stop(); await h.v(() => T.begins("two")); await synced(h, g); await sleep(13000); await synced(h, g); ok((await g.S()).status === "ok", "dropped"); };
const exercise = async (h, g) => {
  await h.v(() => T.begins("two", 70000)); await synced(h, g); ok((await g.v(() => T.read())).pos > 70000, "started from zero");
  await h.v(() => Spicetify.Platform.PlayerAPI.pause()); await synced(h, g); await h.v(() => T.begin(T.item(T.U("three")), 50000, true)); await synced(h, g); await sleep(3000); await synced(h, g); ok(!(await g.v(() => T.read())).playing, "plays while the host is paused");
  await h.v(() => Spicetify.Platform.PlayerAPI.resume()); await synced(h, g); await h.v(() => Spicetify.Platform.PlayerAPI.seekTo(120000)); await synced(h, g); await sleep(4000); await synced(h, g);
  ok(!(await g.v(() => T.calls)).some((c) => c[0] === "next"), "skipped");
};
const saved = (p) => p.v(() => ({ "vibeTogether:cut": __ls["vibeTogether:cut"], "vibeTogether:lastCode": __ls["vibeTogether:lastCode"] }));
const click = (p, text) => p.v((t) => { const b = [...document.querySelectorAll("#vt-root button")].find((x) => x.textContent.includes(t) && !x.closest("[hidden]") && !x.hidden); if (!b) throw new Error("no button " + t); b.click(); }, text);
tests["back to the session after Spotify closes"] = async () => {
  const [h, g, code] = await room({}, {}); await until("saved", async () => !!(await g.v(() => __ls["vibeTogether:cut"]))); const keep = await saved(g); await g.kill();
  const again = await user("Ana", { saved: keep }); ok((await again.v(() => VibeTogether.version)) === "2.1.0", "version"); await sleep(3300); ok((await again.v(() => (window.__notes || []).join())).includes("actualizado"), "no update notice");
  await again.v(() => document.querySelector("#vt-open").click()); await click(again, "Volver a la sesión " + code); await until("back", async () => (await again.S()).phase === "live", 30000); await synced(h, again);
  await again.leave(); ok(!(await again.v(() => VibeTogether.session.cutSession())), "still offered after leaving on purpose");
};
tests["last person's session reopens with the same code"] = async () => {
  const [h, code] = await room({}); const keep = await saved(h); await h.kill();
  const again = await user("Carlos", { saved: keep }); await again.v(() => { T.begins("one"); return VibeTogether.session.rejoin(); }); const s = await again.S(); ok(s.phase === "live" && s.isHost && s.code === code, JSON.stringify(s));
  const g = await user("Ana"); await g.v((c) => VibeTogether.session.join(c), code); await synced(again, g);
};
tests["cancel while connecting"] = async () => {
  const [h, code] = await room({}); const g = await user("Ana", { blockP2P: true }); await g.v(() => document.querySelector("#vt-open").click());
  g.v((c) => { VibeTogether.session.join(c); }, code); await sleep(1500); await click(g, "Cancelar"); ok((await g.S()).phase === "home" && !(await g.S()).error, "not cancelled"); await sleep(9000);
  ok((await h.S()).roster.length === 1 && !(await h.v(() => (window.__notes || []).join())).includes("Ana"), "ghost guest"); await g.v((c) => VibeTogether.session.join(c), code); ok((await g.S()).phase === "live", "couldn't join after cancelling"); await synced(h, g);
};
tests["reactions"] = async () => {
  const [h, g, l] = await room({}, {}, { blockP2P: true }); for (const p of [h, g, l]) await p.v(() => document.querySelector("#vt-open").click());
  ok((await h.S()).roster[2].relay && !(await h.S()).roster[1].relay, "relay flag"); const seen = (p) => p.v(() => document.querySelector("#vt-floats").textContent);
  await g.v(() => document.querySelectorAll(".vt-react button")[1].click()); await until("arrives", async () => (await seen(h)).includes("🔥Ana") && (await seen(l)).includes("🔥Ana") || [await seen(h), await seen(l)]); ok((await seen(g)) === "🔥", "echoed: " + (await seen(g)));
  await h.screenshot({ path: new URL("shots/host.png", import.meta.url).pathname }); await h.v(() => document.querySelectorAll(".vt-react button")[0].click()); await until("from host", async () => (await seen(g)).includes("❤️Carlos"));
  await g.v(() => { const r = VibeTogether.session.debug.room; for (const e of ["__proto__", -1, 99, null, "map"]) r.toHost({ t: "react", e }); }); await synced(h, g, l);
};
tests["guest's Spotify ignores start position and paused"] = async () => { const [h, g] = await room({}, { ignoreOptions: true }); await exercise(h, g); };
tests["guest's Spotify is very slow"] = async () => { const [h, g] = await room({}, { lag: [500, 1300] }); await exercise(h, g); };
tests["guest's Spotify fails one command in four"] = async () => { const [h, g] = await room({}, { failRate: 0.25 }); await exercise(h, g); };
let bad = 0;
for (const [name, fn] of Object.entries(tests)) {
  if (only && !name.includes(only)) continue;
  errors = []; const t = Date.now();
  try { await fn(); if (errors.length) throw new Error("page errors: " + errors.join("; ")); console.log("✓", name, `(${((Date.now() - t) / 1000).toFixed(1)}s)`); } catch (e) { bad++; console.log("✗", name, "\n   ", e.message, errors.join("; ")); }
  for (const c of browser.browserContexts().slice(1)) await c.close().catch(() => {});
}
await browser.close(); web.close(); console.log(bad ? `${bad} failed` : "all passed"); process.exit(bad ? 1 : 0);
