// Peer-to-peer room. A star: every guest holds one WebRTC data channel to the host.
// The PeerJS server only introduces people to each other. If a direct channel can't be opened, relay.js takes over.
// Whoever owns the peer id "<PREFIX><CODE>" is the host. If the host disappears, guests race
// to claim that id, and since the server gives it to exactly one, there is always one new host.
import { Peer } from "peerjs";
import * as relay from "./relay.js";
import { now, log, sleep, store, randomId } from "./util.js";

export const PROTOCOL = 1;
export const MAX_PEOPLE = 20;
const PREFIX = "vibetogether-v2-";
const PING_MS = 2000, DEAD_MS = 11000, OPEN_MS = 15000, RECOVER_MS = 180000, DIRECT_MS = 4000;

const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
const options = () => ({ debug: 0, config: { iceServers: ICE }, ...(store.get("server") || {}) });

const fail = (code) => Object.assign(new Error(code), { code });

function openPeer(id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, options()) : new Peer(options());
    const done = (f, v) => { clearTimeout(timer); peer.off("open", ok); peer.off("error", bad); f(v); };
    const ok = () => done(resolve, peer);
    const bad = (e) => { done(reject, fail(e.type === "unavailable-id" ? "taken" : "network")); peer.on("error", () => {}); peer.destroy(); };
    const timer = setTimeout(() => bad({ type: "timeout" }), OPEN_MS);
    peer.on("open", ok); peer.on("error", bad);
  });
}

export class Room {
  /** hooks: hello, onPeer, onPeerGone, onMessage, onRole, onStatus, onEnd, rank */
  constructor(code, hooks) {
    this.code = code; this.hooks = hooks; this.id = randomId();
    this.peer = null; this.host = null; this.guests = new Map(); // guest id -> link
    this.role = null; this.closed = false; this.recovering = false;
    this.samples = []; this.offset = 0; this.rtt = null; this.lastPing = 0; this.pings = 0;
  }
  get roomId() { return PREFIX + this.code; }

  // ── opening ────────────────────────────────────────────────────────────
  async create() { this.becomeHost(await openPeer(this.roomId)); }

  /** Try directly; if that isn't working after a few seconds, try the relay as well. First answer wins. */
  join() {
    return new Promise((resolve, reject) => {
      let settled = false, chosen = null, peer = null, plan = null, last = "timeout";
      const conns = [];
      const end = (code, conn) => {
        if (settled) return;
        settled = true; clearTimeout(limit); clearTimeout(second);
        for (const c of conns) if (c !== conn) c.close();
        if (code) { peer?.destroy(); reject(fail(code)); } else resolve();
      };
      const limit = setTimeout(() => end(last), OPEN_MS);
      const wire = (conn, own) => {
        conns.push(conn);
        conn.on("open", () => {
          if (settled || chosen || this.closed) return conn.close();
          chosen = conn;
          conn.send({ t: "hello", v: PROTOCOL, id: this.id, ...this.hooks.hello() });
        });
        conn.on("error", () => {});
        conn.on("close", () => { if (chosen === conn) end("timeout"); if (this.host?.conn === conn) this.lostHost(); });
        conn.on("data", (m) => {
          if (!m || typeof m !== "object") return;
          if (settled) { if (this.host?.conn === conn) this.fromHost(m); return; }
          if (conn !== chosen) return;
          if (m.t === "deny") return end(["full", "version", "kicked"].includes(m.why) ? m.why : "timeout");
          if (m.t !== "welcome") return;
          if (this.closed) return end("closed");
          if (own) this.setPeer(own); else { this.setPeer(null); peer?.destroy(); }
          this.host = { conn, seen: now() };
          this.role = "guest"; this.relayed = !own; this.samples = []; this.pings = 0; this.lastPing = 0;
          end(null, conn);
          this.hooks.onRole("guest");
          this.fromHost(m);
        });
      };
      const planB = () => { if (!plan && !settled && !chosen) wire((plan = relay.dial(this.code)), null); };
      const second = setTimeout(planB, DIRECT_MS);
      openPeer(null).then((p) => {
        if (settled || this.closed) { p.destroy(); return end("closed"); }
        peer = p;
        p.on("error", (e) => {
          last = e.type === "peer-unavailable" ? "notfound" : "network";
          planB(); // the host may be unlisted for a moment but still reachable
          if (!chosen) setTimeout(() => { if (!chosen) end(last); }, last === "notfound" ? 3500 : OPEN_MS);
        });
        wire(p.connect(this.roomId, { reliable: true, serialization: "json" }), p);
      }, () => { last = "network"; planB(); });
    });
  }

  setPeer(peer) { const old = this.peer; this.peer = peer; if (old && old !== peer) old.destroy(); }

  // ── host ───────────────────────────────────────────────────────────────
  becomeHost(peer) {
    if (this.closed) return peer.destroy();
    this.setPeer(peer);
    this.desk?.close();
    this.desk = relay.listen(this.code, (c) => this.accept(c));
    this.role = "host"; this.host = null; this.offset = 0; this.rtt = null; this.guests.clear();
    peer.on("connection", (c) => this.accept(c));
    peer.on("disconnected", () => this.keepListed(peer));
    peer.on("error", (e) => {
      log("host peer error:", e.type);
      // Someone else owns the room now (we were offline too long): follow them.
      if (e.type === "unavailable-id" && this.peer === peer && !this.closed) { this.broadcast({ t: "moved" }); setTimeout(() => this.recover(), 300); }
    });
    this.hooks.onRole("host");
  }

  // Existing connections survive without the PeerJS server, but new people need it.
  async keepListed(peer) {
    for (let wait = 1000; !this.closed && this.peer === peer && peer.disconnected && !peer.destroyed; wait = Math.min(wait * 2, 15000)) {
      await sleep(wait);
      if (!this.closed && this.peer === peer && peer.disconnected && !peer.destroyed) try { peer.reconnect(); } catch {}
      await sleep(3000);
    }
  }

  accept(conn) {
    const link = { conn, id: null, seen: now(), budget: 40 };
    const deny = (why) => { try { conn.send({ t: "deny", why }); } catch {} setTimeout(() => conn.close(), 500); };
    const drop = () => this.dropGuest(link);
    const timer = setTimeout(() => { if (!link.id) conn.close(); }, OPEN_MS);
    conn.on("close", drop); conn.on("error", drop);
    conn.on("data", (m) => {
      if (this.role !== "host" || !m || typeof m !== "object") return;
      link.seen = now();
      if (!link.id) {
        if (m.t !== "hello" || typeof m.id !== "string" || !/^[a-f0-9]{16}$/.test(m.id)) return;
        clearTimeout(timer);
        if (m.v !== PROTOCOL) return deny("version");
        if (this.kicked?.has(m.id)) return deny("kicked");
        const old = this.guests.get(m.id); // same person coming back on a new connection
        if (!old && this.guests.size >= MAX_PEOPLE - 1) return deny("full");
        link.id = m.id;
        this.guests.set(m.id, link);
        old?.conn.close();
        this.hooks.onPeer(m.id, m, !!old, conn.relayed === true);
        return;
      }
      if (m.t === "ping") { this.sendTo(link.id, { t: "pong", a: m.a, b: now() }); this.hooks.onMessage(link.id, m); return; }
      if (m.t === "bye") return drop();
      if (--link.budget < 0) return; // flood guard, refilled in tick()
      this.hooks.onMessage(link.id, m);
    });
  }

  dropGuest(link) {
    if (!link.id || this.guests.get(link.id) !== link) return;
    this.guests.delete(link.id);
    link.conn.close();
    if (!this.closed) this.hooks.onPeerGone(link.id);
  }
  kick(id) {
    const link = this.guests.get(id);
    if (!link) return;
    (this.kicked ||= new Set()).add(id);
    this.sendTo(id, { t: "kick" });
    setTimeout(() => this.dropGuest(link), 400);
  }

  // ── sending ────────────────────────────────────────────────────────────
  sendTo(id, m) { const c = this.guests.get(id)?.conn; if (c?.open) try { c.send(m); } catch {} }
  broadcast(m) { for (const id of this.guests.keys()) this.sendTo(id, m); }
  toHost(m) { const c = this.host?.conn; if (c?.open) try { c.send(m); } catch {} }

  // ── guest ──────────────────────────────────────────────────────────────
  fromHost(m) {
    this.host.seen = now();
    if (m.t === "pong") return this.sample(m);
    if (m.t === "bye" || m.t === "moved") return this.lostHost();
    if (m.t === "kick") return this.end("kicked");
    this.hooks.onMessage("host", m);
  }

  // Cristian's algorithm; the fastest recent round trip has the least error.
  sample({ a, b }) {
    if (typeof a !== "number" || typeof b !== "number") return;
    const t = now(), rtt = t - a;
    if (!(rtt >= 0 && rtt < DEAD_MS)) return;
    this.samples.push({ rtt, off: b - (a + rtt / 2) });
    if (this.samples.length > 12) this.samples.shift();
    const best = this.samples.reduce((x, y) => (y.rtt < x.rtt ? y : x));
    this.offset = best.off; this.rtt = Math.round(best.rtt);
  }
  hostNow() { return now() + this.offset; }
  get clockReady() { return this.role === "host" || this.samples.length > 0; }

  lostHost() {
    if (this.closed || this.recovering || this.role !== "guest") return;
    this.recover();
  }

  async recover() {
    if (this.recovering || this.closed) return;
    this.recovering = true; this.role = null;
    this.host?.conn.close(); this.host = null; this.guests.clear();
    this.desk?.close(); this.desk = null;
    this.setPeer(null);
    this.hooks.onStatus("reconnect");
    const start = now();
    const rank = this.hooks.rank();
    await sleep(700 + rank * 1200);
    // Next in line claims the room straight away. If the old host is still there the id is taken, and we just rejoin.
    if (rank === 0 && !this.closed) try { this.becomeHost(await openPeer(this.roomId)); } catch {}
    while (!this.role && !this.closed && now() - start < RECOVER_MS) {
      try { await this.join(); break; } catch (e) {
        if (["kicked", "full", "version"].includes(e.code)) { this.recovering = false; return this.end(e.code); }
        if (e.code === "notfound") try { const p = await openPeer(this.roomId); this.becomeHost(p); break; } catch {}
      }
      await sleep(800 + Math.random() * 1500);
    }
    this.recovering = false;
    if (this.closed) return;
    if (!this.role) return this.end("lost");
    this.hooks.onStatus("ok");
  }

  // ── upkeep, called ~4×/s ───────────────────────────────────────────────
  tick(status) {
    const t = now();
    if (this.role === "host") {
      if (t - this.lastPing > PING_MS) {
        this.lastPing = t;
        for (const l of [...this.guests.values()]) { l.budget = Math.min(40, l.budget + 8); if (t - l.seen > DEAD_MS) this.dropGuest(l); }
      }
    } else if (this.role === "guest" && this.host) {
      if (t - this.host.seen > DEAD_MS) return this.lostHost();
      if (t - this.lastPing > (this.pings < 6 ? 200 : PING_MS)) {
        this.lastPing = t; this.pings++;
        this.toHost({ t: "ping", a: t, rtt: this.rtt, st: status });
      }
    }
  }

  end(why) { if (this.closed) return; this.close(); this.hooks.onEnd(why); }
  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.role === "host") this.broadcast({ t: "bye" }); else this.toHost({ t: "bye" });
    const p = this.peer, c = this.host?.conn; this.peer = null; this.role = null;
    this.desk?.close();
    setTimeout(() => { c?.close(); p?.destroy(); }, 300); // let the goodbye leave first
  }
}
