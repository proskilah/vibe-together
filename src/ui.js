// Panel modelled on CoListen's: a draggable card plus a mini bar, in plain DOM so it doesn't depend on Spotify's React version.
import * as session from "./session.js";
import { t } from "./i18n.js";
import { store, clamp, cleanCode, CODE_LENGTH } from "./util.js";
import { updateNote, watchUpdates, RELEASES } from "./update.js";
import css from "./style.css";
const { S } = session;

const P = {
  prev: "M3.3 1a.7.7 0 0 1 .7.7v5.15l9.95-5.744a.7.7 0 0 1 1.05.606v12.575a.7.7 0 0 1-1.05.607L4 9.149V14.3a.7.7 0 0 1-.7.7H1.7a.7.7 0 0 1-.7-.7V1.7a.7.7 0 0 1 .7-.7z",
  next: "M12.7 1a.7.7 0 0 0-.7.7v5.15L2.05 1.107A.7.7 0 0 0 1 1.712v12.575a.7.7 0 0 0 1.05.607L12 9.149V14.3a.7.7 0 0 0 .7.7h1.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7z",
  play: "M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288z",
  pause: "M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7z",
  x: "M2.47 2.47a.75.75 0 0 1 1.06 0L8 6.94l4.47-4.47a.75.75 0 1 1 1.06 1.06L9.06 8l4.47 4.47a.75.75 0 1 1-1.06 1.06L8 9.06l-4.47 4.47a.75.75 0 0 1-1.06-1.06L6.94 8 2.47 3.53a.75.75 0 0 1 0-1.06z",
  logo: "M5.5 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm0 1.2C2.9 9.2 1 10.7 1 12.6c0 .3.2.4.4.4h8.2c.2 0 .4-.1.4-.4 0-1.9-1.9-3.4-4.5-3.4zM11 1.5v5.2a1.7 1.7 0 1 0 1.2 1.6V3.9l2.3.6V2.4z",
};
const svg = (k, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="${P[k]}"/></svg>`;

// Text always goes through textContent: names and titles come from other people.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "svg") el.innerHTML = v; // only our own constants
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}
const icon = (k, label, onclick, cls = "") => h("button", { class: "vt-ic " + cls, svg: svg(k), "aria-label": label, title: label, onclick });
const pic = (src, cls, letter = "") => {
  const box = h("span", { class: cls }, letter);
  if (src) box.append(h("img", { src, alt: "", referrerpolicy: "no-referrer", onerror: (e) => e.target.remove() }));
  return box;
};

let root, isOpen = false, view = null, button;

function copy() {
  const done = () => Spicetify.showNotification(t("copied"));
  const old = () => (Spicetify.Platform.ClipboardAPI?.copy(S.code), done());
  navigator.clipboard?.writeText(S.code).then(done, old) ?? old();
}

function drag(panel, header) {
  const place = (x, y) => {
    panel.style.right = "auto";
    panel.style.left = clamp(x, 0, Math.max(0, innerWidth - panel.offsetWidth)) + "px";
    panel.style.top = clamp(y, 0, Math.max(0, innerHeight - panel.offsetHeight)) + "px";
  };
  const saved = store.get("pos");
  if (saved) place(saved.x, saved.y);
  header.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const r = panel.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    header.setPointerCapture(e.pointerId);
    const move = (m) => place(m.clientX - dx, m.clientY - dy);
    const up = () => { header.removeEventListener("pointermove", move); const q = panel.getBoundingClientRect(); store.set("pos", { x: q.left, y: q.top }); };
    header.addEventListener("pointermove", move);
    header.addEventListener("lostpointercapture", up, { once: true });
  });
}

const footer = () => {
  const note = h("p", { class: "vt-hint" }), el = h("footer", {}, note, h("small", {}, "v" + __VERSION__));
  el.sync = () => {
    const u = updateNote();
    note.hidden = !u;
    if (u && note.textContent !== u.text) note.replaceChildren(u.manual ? h("a", { href: RELEASES, target: "_blank", rel: "noopener" }, u.text) : u.text);
  };
  el.sync();
  return el;
};

/** A reaction drifts up from the panel or the mini bar. */
function float(emoji, name) {
  const from = root.querySelector(".vt-now, .vt-pill")?.getBoundingClientRect();
  if (!from || root.querySelectorAll(".vt-float").length > 24) return;
  const el = h("div", { class: "vt-float", "aria-hidden": "true" }, h("b", {}, emoji), name && h("span", {}, name));
  el.style.left = clamp(from.left + 20 + Math.random() * (from.width - 80), 0, innerWidth - 90) + "px";
  el.style.top = from.top - 10 + "px";
  document.getElementById("vt-floats").append(el);
  setTimeout(() => el.remove(), 2600);
}

function shell(...body) {
  const header = h("div", { class: "vt-hd" }, h("i", { class: "vt-dot" }), h("b", {}, "VibeTogether"), icon("x", t("close"), toggle));
  const el = h("section", { class: "vt-panel", "aria-label": "VibeTogether" }, header, h("div", { class: "vt-bd" }, ...body));
  root.replaceChildren(el);
  drag(el, header);
  return el;
}

function home() {
  const name = h("input", { class: "vt-name", value: session.myName(), placeholder: t("name"), maxlength: 32, "aria-label": t("name"), oninput: (e) => session.setName(e.target.value) });
  const make = h("button", { class: "vt-btn vt-main", onclick: () => session.create() }, t("create"));
  const code = h("input", { class: "vt-code", value: store.get("lastCode", ""), placeholder: t("code"), "aria-label": t("code"), spellcheck: "false", autocomplete: "off",
    oninput: (e) => { e.target.value = cleanCode(e.target.value); sync(); }, onkeydown: (e) => { e.stopPropagation(); if (e.key === "Enter") which = "go"; if (e.key === "Enter") session.join(code.value); } });
  const go = h("button", { class: "vt-btn", onclick: () => session.join(code.value) }, t("join"));
  name.addEventListener("keydown", (e) => e.stopPropagation()); // keep Spotify's shortcuts out of the inputs
  const back = h("button", { class: "vt-btn vt-main", onclick: () => { which = "back"; session.rejoin(); } });
  const stop = h("button", { class: "vt-btn", onclick: () => session.leave() }, t("cancel"));
  const foot = footer();
  const error = h("p", { class: "vt-err", role: "alert" });
  let which = "";
  make.addEventListener("click", () => { which = "make"; }, true); go.addEventListener("click", () => { which = "go"; }, true);
  shell(back, name, make, h("h3", {}, t("joinTitle")), code, go, stop, error, foot);
  function sync() {
    const busy = S.phase === "busy";
    const cut = session.cutSession();
    back.hidden = !cut; back.disabled = busy; back.textContent = busy && which === "back" ? t("joining") : t("rejoin", cut);
    make.classList.toggle("vt-main", !cut);
    stop.hidden = !busy; foot.sync();
    make.disabled = busy; go.disabled = busy || code.value.length !== CODE_LENGTH;
    make.textContent = t(busy && which === "make" ? "creating" : "create");
    go.textContent = t(busy && which === "go" ? "joining" : "join");
    error.textContent = S.error; error.hidden = !S.error;
    if (!name.value && session.myName() && document.activeElement !== name) name.value = session.myName();
  }
  return { key: "home", sync };
}

function live() {
  const cover = h("div", { class: "vt-slot" }), title = h("b"), artist = h("span"), fill = h("i"), status = h("p", { class: "vt-status", role: "status" });
  const playBtn = icon("play", t("play"), () => session.command(S.state?.playing ? "pause" : "play"), "vt-play");
  const controls = h("div", { class: "vt-ctl" }, icon("prev", t("prev"), () => session.command("prev")), playBtn, icon("next", t("next"), () => session.command("next")));
  const code = h("strong"), hint = h("p", { class: "vt-hint" }, t("share"));
  const people = h("ul"), queue = h("ul", { class: "vt-queue" }), count = h("small");
  const lock = h("input", { type: "checkbox", role: "switch", onchange: (e) => session.setOpen(e.target.checked) });
  const lockRow = h("label", { class: "vt-lock" }, h("span", {}, t("openRoom")), lock);
  const lockNote = h("p", { class: "vt-hint" }, t("lockedRoom"));
  const reacts = h("div", { class: "vt-react" }, session.REACTIONS.map((e, i) => h("button", { onclick: () => session.react(i), "aria-label": t("react", e), title: t("react", e) }, e)));
  const foot = footer();
  const again = h("button", { class: "vt-btn", onclick: () => session.resync() }, t("resync"));
  shell(
    h("div", { class: "vt-share" }, code, h("button", { class: "vt-copy", onclick: copy }, t("copy"))), hint,
    h("div", { class: "vt-now" }, cover, h("div", {}, title, artist)),
    h("div", { class: "vt-bar" }, fill), controls, status, reacts,
    h("h3", {}, t("people"), count), people, lockRow, lockNote,
    h("h3", {}, t("queue")), queue,
    h("div", { class: "vt-row" }, again, h("button", { class: "vt-btn vt-leave", onclick: () => session.leave() }, t("leave"))), foot,
  );
  const memo = {};
  const once = (k, v, fn) => { const j = JSON.stringify(v); if (memo[k] !== j) { memo[k] = j; fn(); } };

  function sync() {
    const s = S.state, st = S.status;
    code.textContent = S.code;
    hint.hidden = S.roster.length > 1;
    once("cover", s?.img || "", () => cover.replaceChildren(pic(s?.img, "vt-cover")));
    title.textContent = s?.title || t("nothing"); artist.textContent = s?.artist || "";
    once("play", !!s?.playing, () => { const k = s?.playing ? "pause" : "play"; playBtn.innerHTML = svg(k); playBtn.title = t(k); playBtn.setAttribute("aria-label", t(k)); });
    for (const b of controls.children) b.disabled = !S.canControl || S.net !== "ok";
    status.textContent = t("s_" + st); status.dataset.st = st;
    count.textContent = S.roster.length;
    lockRow.hidden = !S.isHost; lock.checked = S.open; lockNote.hidden = S.isHost || S.open;
    again.hidden = S.isHost;
    once("people", [S.roster, S.isHost], () => people.replaceChildren(...S.roster.map((p) => h("li", {},
      pic(p.img, "vt-av", p.name[0]?.toUpperCase()), h("span", { class: "vt-who" }, p.name),
      h("small", {}, [p.id === S.myId && t("you"), p.host && t("host"), !p.host && ["ad", "unavail", "held"].includes(p.st) && t("p_" + p.st), p.rtt != null && p.rtt + " ms", p.relay && t("p_relay")].filter(Boolean).join(" · ")),
      S.isHost && !p.host && icon("x", t("kick"), () => session.kick(p.id), "vt-mini")))));
    once("queue", [S.queue, S.canControl], () => {
      const own = S.queue.filter((q) => q.own), rows = (own.length >= 5 ? own : S.queue).slice(0, Math.max(5, own.length));
      queue.replaceChildren(...rows.map((q) => h("li", {}, pic(q.img, "vt-thumb"),
        h("span", { class: "vt-who" }, h("b", {}, q.title || "—"), h("span", {}, q.by ? `${q.artist} · ${q.by}` : q.artist)),
        q.own && S.canControl && icon("x", t("remove"), () => session.command("remove", { uri: q.uri, uid: q.uid }), "vt-mini"))));
      queue.append(h("li", { class: "vt-hint" }, t("queueEmpty")));
    });
    foot.sync();
    progress();
  }
  function progress() { fill.style.width = (S.state?.dur ? clamp((S.position / S.state.dur) * 100, 0, 100) : 0) + "%"; }
  return { key: "live", sync, progress };
}

function bar() {
  const text = h("span"), dot = h("i", { class: "vt-dot" });
  root.replaceChildren(h("button", { class: "vt-pill", onclick: toggle }, dot, text));
  return { key: "bar", sync() {
    const bad = !["ok", "host", "wait"].includes(S.status);
    dot.classList.toggle("vt-warn", bad);
    text.textContent = bad ? t("s_" + S.status) : `${S.roster.length} · ${S.state?.title || S.code}`;
  } };
}

function render() {
  const want = isOpen ? (S.phase === "live" ? "live" : "home") : S.phase === "live" ? "bar" : "none";
  if (view?.key !== want) view = want === "live" ? live() : want === "home" ? home() : want === "bar" ? bar() : (root.replaceChildren(), { key: "none", sync() {} });
  view.sync();
  button?.element?.classList.toggle("vt-active", S.phase === "live");
}
function toggle() { isOpen = !isOpen; render(); }

export function mountUI() {
  document.head.append(h("style", { id: "vt-css" }, css));
  root = h("div", { id: "vt-root" });
  document.body.append(root);
  root.after(h("div", { id: "vt-floats" }));
  button = new Spicetify.Topbar.Button("VibeTogether", svg("logo"), toggle, false);
  let queued = false;
  session.onChange(() => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; render(); }); } });
  session.onReaction(float);
  watchUpdates(() => render());
  setInterval(() => view?.progress?.(), 500);
  render();
}
