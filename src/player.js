// The only file that talks to Spotify's player.
import { isUri, img, str, num, log } from "./util.js";

const api = () => Spicetify.Platform.PlayerAPI;
const raw = () => { try { return Spicetify.Player.origin?._state ?? Spicetify.Player.data ?? null; } catch { return null; } };

const isAd = (it) => !!it && (it.type === "ad" || String(it.uri).startsWith("spotify:ad:") || it.metadata?.is_advertisement === "true");

function meta(it) {
  const m = it?.metadata || {};
  return {
    title: str(it?.name || m.title),
    artist: str((it?.artists || []).map((a) => a?.name).filter(Boolean).join(", ") || m.artist_name || it?.show?.name || m.album_title),
    img: img(it?.images?.[0]?.url || it?.album?.images?.[0]?.url || m.image_url || ""),
  };
}

/** One consistent picture of the local player. */
export function read() {
  const s = raw();
  const it = s?.item;
  if (!it) return { uri: null, ad: false, playing: false, pos: 0, dur: 0, title: "", artist: "", img: "" };
  let pos = 0;
  try { pos = num(Spicetify.Player.getProgress()); } catch {}
  const dur = num(s.duration) || num(it.duration?.milliseconds) || num(+it.metadata?.duration);
  return { uri: it.uri, ad: isAd(it), playing: !s.isPaused, pos: Math.max(0, dur ? Math.min(pos, dur) : pos), dur, ...meta(it) };
}

const quiet = async (name, fn) => {
  try { await fn(); return true; } catch (e) { log(name, "failed:", e?.message || e); return false; }
};
export const resume = () => quiet("resume", () => api().resume());
export const pause = () => quiet("pause", () => api().pause());
export const next = () => quiet("next", () => api().skipToNext());
export const prev = () => quiet("prev", () => api().skipToPrevious());
export const seek = (ms) => quiet("seek", () => api().seekTo(Math.max(0, Math.round(ms))));
// Spotify's option names are `seekTo` and `paused`; anything else is silently ignored.
export const load = (uri, ms = 0, paused = false) =>
  quiet("load", () => api().play({ uri }, {}, { seekTo: Math.max(0, Math.round(ms)), paused }));

export const add = (uri) => quiet("queue", () => (api().addToQueue ? api().addToQueue([{ uri }]) : Spicetify.addToQueue([{ uri }])));
export const unqueue = (uri, uid) => quiet("unqueue", () => api().removeFromQueue([uid ? { uri, uid } : { uri }]));

export function queue() {
  try {
    const q = api().getQueue?.() || {};
    const row = (own) => (it) => ({ uri: it?.uri, uid: str(it?.uid || "", 80), own, ...meta(it) });
    return [...(q.queued || []).map(row(true)), ...(q.nextUp || []).slice(0, 12).map(row(false))].filter((x) => isUri(x.uri)).slice(0, 30);
  } catch { return []; }
}

export async function profile() {
  try {
    const u = await Spicetify.Platform.UserAPI.getUser();
    return { name: str(u?.displayName || u?.username, 32), img: img(u?.images?.[0]?.url) };
  } catch { return { name: "", img: "" }; }
}
