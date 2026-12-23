// Guest side: keep the local player equal to the host's.
// Instead of reacting to each message with a command, one loop compares "what should be playing"
// with "what is playing" and makes one correction at a time. A lost message, an ad, a slow load
// or a user click all end the same way: the next pass fixes it.
import * as player from "./player.js";
import { now, clamp } from "./util.js";

const DRIFT_MS = 350;       // below this nobody notices; correcting would only cause skips
const SETTLE_MS = 400;      // in sync for this long before a change counts as the person's own click
const NEAR_END_MS = 1800;

export class Follower {
  /** hooks: hostNow(), ready(), canControl(), onIntent(cmd), onLocked() */
  constructor(hooks) { this.hooks = hooks; this.reset(); }
  reset() {
    this.target = null; this.status = "wait"; this.busy = false; this.quietUntil = 0; this.matchedSince = 0;
    this.seen = null; this.held = false; this.off = 0; this.loadLag = 500; this.seekLag = 0;
    this.fails = new Map(); this.alias = new Map(); this.parked = false;
  }
  setTarget(s) {
    const old = this.target;
    this.target = s;
    if (!old || old.uri !== s.uri || old.playing !== s.playing || old.ad !== s.ad || Math.abs(this.expected(s) - this.expected(old)) > DRIFT_MS) this.matchedSince = 0;
    this.tick();
  }
  resync() { this.held = false; this.fails.clear(); this.quietUntil = 0; this.off = 2; this.matchedSince = 0; this.tick(true); }

  expected(s = this.target) {
    if (!s) return 0;
    const p = s.pos + (s.playing ? Math.max(0, this.hooks.hostNow() - s.at) : 0);
    return s.dur ? clamp(p, 0, s.dur) : p;
  }
  same(uri) { return uri === this.target.uri || this.alias.get(this.target.uri) === uri; }

  async run(fn, settle = 700) {
    this.busy = true; this.matchedSince = 0;
    try { await fn(); } finally { this.busy = false; this.quietUntil = now() + settle; this.seen = null; }
  }

  tick(force = false) {
    const s = this.target;
    if (!s || this.busy || !this.hooks.ready()) return;
    const p = player.read(), t = now();
    if (p.ad) { this.status = "ad"; this.matchedSince = 0; this.seen = null; return; } // never touch an ad
    if (this.detectIntent(p, t)) return;
    this.seen = { ...p, t };
    if (t < this.quietUntil) return;

    if (this.held) {
      if (!p.playing) { this.status = "held"; return; }
      this.held = false;
    }
    if (s.ad || !s.uri) { // host is in an ad, or has nothing playing
      this.status = s.ad ? "hostad" : "wait"; this.matchedSince = 0;
      if (p.playing) this.run(() => player.pause());
      return;
    }
    const want = this.expected();
    if (!this.same(p.uri)) return this.fix(p, want);
    this.parked = false;

    if (p.playing !== s.playing) {
      this.status = "wait";
      if (s.playing && s.dur && s.dur - want < 600) return; // the song is over; the next state is on its way
      return void this.run(async () => {
        if (s.playing) { await player.resume(); } else { await player.pause(); await player.seek(this.target.pos); }
      });
    }
    const drift = p.pos - want;
    if (Math.abs(drift) <= DRIFT_MS && !(force && Math.abs(drift) > 80)) {
      this.off = 0; this.status = "ok"; this.matchedSince ||= t;
      return;
    }
    if (s.playing && s.dur && s.dur - want < NEAR_END_MS) return;
    if (++this.off < 2 && !force) return; // one odd reading is not drift
    this.off = 0; this.status = "wait";
    // If the last seek still landed late, aim ahead by that much.
    if (this.lastSeek && t - this.lastSeek < 6000 && Math.abs(drift) < 2000) this.seekLag = clamp(this.seekLag - drift, 0, 1500);
    this.lastSeek = t;
    this.run(() => player.seek(this.expected() + (s.playing ? this.seekLag : 0)), 1000);
  }

  /** The wrong thing is loaded. */
  fix(p, want) {
    const s = this.target;
    const f = this.fails.get(s.uri) || 0;
    const quiet = () => { if (p.playing && !this.parked) { this.parked = true; this.run(() => player.pause()); } };
    if (f >= 3) { this.status = "unavail"; return quiet(); }
    this.status = "wait";
    // We finished a moment before the host and our player moved on by itself: hush and wait.
    if (s.playing && s.dur && s.dur - want < NEAR_END_MS) return quiet();
    this.run(async () => {
      const t0 = now(), uri = s.uri;
      const sent = await player.load(uri, want + (s.playing ? this.loadLag : 0), !s.playing);
      let q;
      for (;;) {
        q = player.read();
        if (q.uri === uri || q.ad || this.target.uri !== uri || now() - t0 > (sent ? 6000 : 800)) break;
        // Spotify sometimes swaps a track for the same recording under another id.
        if (q.uri !== p.uri && q.title && q.title === s.title && Math.abs(q.dur - s.dur) < 3000) { this.alias.set(uri, q.uri); break; }
        await new Promise((r) => setTimeout(r, 60));
      }
      if (q.ad || this.target.uri !== uri) return;
      if (this.same(q.uri)) {
        this.fails.delete(uri);
        if (s.playing) this.loadLag = clamp(this.loadLag * 0.6 + (now() - t0) * 0.4, 0, 3000);
      } else this.fails.set(uri, f + 1);
    }, 500);
  }

  /** Did the person use Spotify's own controls? Only trusted if we'd been in sync and quiet for a while. */
  detectIntent(p, t) {
    const o = this.seen, s = this.target;
    if (!o || o.ad || !this.matchedSince || t - this.matchedSince < SETTLE_MS || t < this.quietUntil || t - o.t > 1500) return false;
    let cmd = null;
    if (p.uri !== o.uri) {
      if (!p.uri || (o.dur && o.dur - o.pos < 4000)) return false; // natural end of the song
      cmd = { a: "track", uri: p.uri };
    } else if (p.playing !== o.playing) {
      if (o.dur && o.dur - o.pos < 1500) return false;
      cmd = { a: p.playing ? "play" : "pause" };
    } else {
      const jump = p.pos - (o.pos + (o.playing ? t - o.t : 0));
      if (Math.abs(jump) > 2500 && Math.abs(p.pos - this.expected(s)) > 2500) cmd = { a: "seek", pos: Math.round(p.pos) };
    }
    if (!cmd) return false;
    this.matchedSince = 0; this.seen = null;
    if (this.hooks.canControl()) { this.quietUntil = t + 2000; this.hooks.onIntent(cmd); return true; } // wait for the host to echo it
    if (cmd.a === "pause") { this.held = true; this.status = "held"; return true; }
    this.hooks.onLocked();
    return false;
  }
}
