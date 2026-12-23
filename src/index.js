import * as session from "./session.js";
import { mountUI } from "./ui.js";
import { isUri, log } from "./util.js";
import { t } from "./i18n.js";

(async function boot() {
  const S = globalThis.Spicetify;
  if (!S?.Player?.origin?._state || !S.Platform?.PlayerAPI || !S.LocalStorage || !S.Topbar?.Button || !S.ContextMenu?.Item || !S.showNotification || !document.body) {
    return setTimeout(boot, 300);
  }
  if (window.VibeTogether) return; // installed twice (Marketplace + manual)
  window.VibeTogether = { version: __VERSION__, session };
  session.start();
  mountUI();
  new S.ContextMenu.Item(t("add"), (uris) => session.add(uris), (uris) => uris.every(isUri), "queue").register();
  log(`v${__VERSION__} ready`);
})();
