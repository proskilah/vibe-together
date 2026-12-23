// Marketplace downloads the newest build each time Spotify starts, so there's nothing to install here:
// this only says when a new version arrived, or that a restart will bring one.
import { store } from "./util.js";
import { t } from "./i18n.js";

const CHECK_MS = 6 * 3600000;
const LATEST = "https://raw.githubusercontent.com/proskilah/vibe-together/main/package.json";
export const RELEASES = "https://github.com/proskilah/vibe-together";

export function newer(a, b) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
const fromMarketplace = () => !!document.querySelector('script[src*="/proskilah/vibe-together@"]');

let found = null;
export const updateNote = () => (found ? { text: t(fromMarketplace() ? "u_new" : "u_manual", found), manual: !fromMarketplace() } : null);

async function check(changed) {
  try {
    const { version } = await (await fetch(`${LATEST}?t=${Date.now()}`, { cache: "no-store" })).json();
    if (/^\d+\.\d+\.\d+$/.test(version) && newer(version, __VERSION__)) { found = version; changed(); }
  } catch {} // offline: try again later
}

export function watchUpdates(changed) {
  const before = store.get("version") || (store.get("lastCode") ? "2.0.0" : null); // 2.0 didn't record its version
  if (before && newer(__VERSION__, before)) setTimeout(() => Spicetify.showNotification(t("t_updated", __VERSION__)), 3000);
  store.set("version", __VERSION__);
  check(changed);
  setInterval(() => check(changed), CHECK_MS);
}
