// Plan B for networks that block peer-to-peer (strict NAT, offices, some mobile carriers).
// The same small messages travel through public MQTT brokers instead, encrypted with a key derived
// from the room code. Every message goes through all of them at once, so any one that works is enough.
// Links look like PeerJS connections (open, send, close, on), so the rest of the code can't tell the difference.
import { store, randomId, log } from "./util.js";

const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt", "wss://mqtt.eclipseprojects.io/mqtt"];
const enc = new TextEncoder(), dec = new TextDecoder();
const text = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, ...parts) {
  const body = parts.flatMap((p) => [...p]), size = [];
  let n = body.length;
  do { const d = n % 128; n = (n - d) / 128; size.push(n ? d | 128 : d); } while (n);
  return new Uint8Array([type, ...size, ...body]);
}

/** Just enough MQTT 3.1.1: connect, subscribe, publish (QoS 0), keep-alive, reconnect. */
class Broker {
  constructor(url, topic, onData) { this.url = url; this.topic = topic; this.onData = onData; this.ready = false; this.closed = false; this.wait = 1000; this.open(); }
  open() {
    let buf = new Uint8Array(0);
    const ws = (this.ws = new WebSocket(this.url, "mqtt"));
    ws.binaryType = "arraybuffer";
    ws.onopen = () => ws.send(packet(0x10, text("MQTT"), [4, 2, 0, 60], text("vt" + randomId())));
    ws.onmessage = ({ data }) => {
      const add = new Uint8Array(data), all = new Uint8Array(buf.length + add.length);
      all.set(buf); all.set(add, buf.length); buf = all;
      for (;;) {
        let len = 0, mul = 1, i = 1, b;
        do { if (i >= buf.length) return; b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128 && i < 5);
        if (len > 262144) return ws.close();
        if (buf.length < i + len) return;
        const type = buf[0] >> 4, body = buf.slice(i, i + len);
        buf = buf.slice(i + len);
        if (type === 2) { if (body[1]) return ws.close(); ws.send(packet(0x82, [0, 1], text(this.topic), [0])); }
        else if (type === 9) { this.ready = true; this.wait = 1000; this.onReady?.(); }
        else if (type === 3) this.onData(body.slice(2 + (body[0] << 8) + body[1]));
      }
    };
    ws.onerror = () => {};
    ws.onclose = () => { this.ready = false; clearInterval(this.beat); if (!this.closed) { this.retry = setTimeout(() => this.open(), this.wait); this.wait = Math.min(this.wait * 2, 30000); } };
    this.beat = setInterval(() => { if (this.ready) ws.send(new Uint8Array([0xc0, 0])); }, 25000);
  }
  publish(topic, bytes) { if (this.ready) this.ws.send(packet(0x30, text(topic), bytes)); }
  close() { this.closed = true; clearTimeout(this.retry); clearInterval(this.beat); this.ws.close(); }
}

async function secrets(code) {
  const base = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode("vibetogether-relay-1"), iterations: 200000 }, base, 384));
  return { key: await crypto.subtle.importKey("raw", bits.slice(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]), room: Array.from(bits.slice(32), (b) => b.toString(16).padStart(2, "0")).join("") };
}

class Link {
  constructor(out) { this.out = out; this.relayed = true; this.open = false; this.closed = false; this.seq = 0; this.seen = 0; this.on_ = {}; }
  on(e, f) { (this.on_[e] ||= []).push(f); }
  emit(e, v) { for (const f of this.on_[e] || []) f(v); }
  raw(k, d) { this.out({ k, n: ++this.seq, d }); }
  send(d) { if (this.open) this.raw("data", d); }
  receive({ k, n, d }) {
    if (this.closed || typeof n !== "number" || n <= this.seen) return; // a copy from another broker
    this.seen = n;
    if (k === "data") this.emit("data", d);
    else if (k === "accept" && !this.open) { this.open = true; this.emit("open"); }
    else if (k === "close") this.close(true);
  }
  close(remote) {
    if (this.closed) return;
    if (!remote) this.raw("close");
    this.closed = true; this.open = false; this.done?.(); this.emit("close");
  }
}

class Relay {
  constructor(code, me) { this.me = me; this.closed = false; this.brokers = []; this.tx = this.rx = Promise.resolve(); this.start(code); }
  async start(code) {
    const { key, room } = await secrets(code);
    if (this.closed) return;
    this.key = key; this.room = room;
    this.brokers = (store.get("relays") || BROKERS).map((url) => {
      const b = new Broker(url, `vt2/${room}/${this.me}`, (bytes) => { this.rx = this.rx.then(() => this.decode(bytes)); });
      b.onReady = () => this.onReady?.();
      return b;
    });
  }
  async decode(bytes) {
    try {
      const m = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, this.key, bytes.slice(12))));
      if (!this.closed && m && typeof m.c === "string") this.onEnvelope(m);
    } catch {} // not ours
  }
  post(to, m) {
    this.tx = this.tx.then(async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, this.key, enc.encode(JSON.stringify(m))));
      const all = new Uint8Array(12 + body.length);
      all.set(iv); all.set(body, 12);
      for (const b of this.brokers) b.publish(`vt2/${this.room}/${to}`, all);
    }).catch((e) => log("relay:", e?.message));
  }
  close() { if (this.closed) return; this.closed = true; setTimeout(() => this.brokers.forEach((b) => b.close()), 400); }
}

/** Host: keeps listening for guests that couldn't connect directly. */
export function listen(code, onConnection) {
  const links = new Map(), relay = new Relay(code, "host");
  relay.onEnvelope = (m) => {
    let link = links.get(m.c);
    if (!link) {
      if (m.k !== "open" || !/^[a-f0-9]{16}$/.test(m.c) || links.size > 60) return;
      link = new Link((x) => relay.post(m.c, { c: m.c, ...x }));
      link.done = () => setTimeout(() => links.delete(m.c), 30000); // late duplicates must not reopen it
      links.set(m.c, link);
      link.open = true; onConnection(link);
    }
    if (m.k === "open") { if (!link.closed) link.raw("accept"); return; } // repeated knocks get repeated answers
    link.receive(m);
  };
  return relay;
}

/** Guest: knock until the host answers. */
export function dial(code) {
  const c = randomId(), relay = new Relay(code, c), link = new Link((x) => relay.post("host", { c, ...x }));
  const knock = () => { if (!link.open && !link.closed) link.raw("open"); };
  relay.onReady = knock;
  const timer = setInterval(knock, 1500);
  relay.onEnvelope = (m) => { if (m.c === c) link.receive(m); };
  link.done = () => { clearInterval(timer); relay.close(); };
  return link;
}
