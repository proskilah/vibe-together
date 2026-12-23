// Monotonic clock: immune to the user changing the system time.
export const now = () => performance.now();
export const log = (...a) => console.log("[VibeTogether]", ...a);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
export const CODE_LENGTH = 6;
export function makeCode() {
  // 256 % 32 === 0, so this has no modulo bias.
  return Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => ALPHABET[b % 32]).join("");
}
export const cleanCode = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

// Everything that arrives from another person goes through these.
export const isUri = (u) => typeof u === "string" && /^spotify:(track|episode):[A-Za-z0-9]{22}$/.test(u);
export const str = (v, max = 120) => (typeof v === "string" ? v.slice(0, max) : "");
export const num = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
export function img(v) {
  if (typeof v !== "string" || v.length > 300) return "";
  if (/^spotify:image:[a-f0-9]+$/.test(v)) return "https://i.scdn.co/image/" + v.slice(14);
  return /^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com|fbcdn\.net|fbsbx\.com)\//.test(v) ? v : "";
}

export const store = {
  get(k, d = null) {
    try { const v = Spicetify.LocalStorage.get("vibeTogether:" + k); return v == null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) { try { Spicetify.LocalStorage.set("vibeTogether:" + k, JSON.stringify(v)); } catch {} },
};

// Timers in a minimised window get throttled; a worker's don't.
export function ticker(ms, fn) {
  let worker, url, id;
  const safe = () => { try { fn(); } catch (e) { console.error("[VibeTogether]", e); } };
  const fallback = () => { if (id == null) id = setInterval(safe, ms); };
  try {
    url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: "text/javascript" }));
    worker = new Worker(url);
    worker.onmessage = safe;
    worker.onerror = () => { worker.terminate(); fallback(); };
  } catch { fallback(); }
  return () => { worker?.terminate(); if (url) URL.revokeObjectURL(url); clearInterval(id); };
}
