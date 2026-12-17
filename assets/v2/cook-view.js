// Voice cooking view, embedded in the recipe page (one recipe version, one phase) and the Sunday guide
// (the week's merged batch session). It replaces the page's <main> content while cooking; its ← Stop
// button gives the page back (onExit). The ⚙ button opens the settings panel inside the view
// (settings.js renderSettings). Sessions are saved in localStorage PREFIX + "cook.<def.id>" after every
// tick and action, so leaving or reloading the page offers "Resume" for the same recipe/version/phase
// (or the same week). The player itself is assets/engine/cooking.js (pure state machine).
import * as C from "../engine/cooking.js?v=e439de1";
import { createVoice, createWakeLock, speechSupport } from "../engine/voice.js?v=e439de1";
import { loadSettings, renderSettings, effectiveLang } from "../engine/settings.js?v=e439de1";
import { PREFIX } from "./store.js?v=e439de1";

const UI = {
  en: { done: "Done", quit: "Stop", settings: "Settings", close: "Close", waiting: "Nothing to do right now: waiting.",
    starts: "starts in", tonight: "Tonight", morning: "next morning", finished: "All done!", more2: "+2 min", more5: "+5 min",
    ok: "It's ready", check: "Check:", progress: "steps", planned: "planned", mic: "Say “next”", noSteps: "No steps in this part.",
    own: "Running on its own", min: "min", sec: "s", h: "h", timerHint: "Timers in this step", stopT: "Stop timer",
    resume: "Resume", discard: "Discard", inProgress: "Cooking session in progress" },
  fr: { done: "Fait", quit: "Arrêter", settings: "Réglages", close: "Fermer", waiting: "Rien à faire pour l'instant : on attend.",
    starts: "dans", tonight: "Ce soir", morning: "demain matin", finished: "Terminé !", more2: "+2 min", more5: "+5 min",
    ok: "C'est prêt", check: "Vérifier :", progress: "étapes", planned: "prévu", mic: "Dites « suivant »", noSteps: "Aucune étape dans cette partie.",
    own: "Tourne tout seul", min: "min", sec: "s", h: "h", timerHint: "Minuteurs de cette étape", stopT: "Arrêter le minuteur",
    resume: "Reprendre", discard: "Abandonner", inProgress: "Session de cuisine en cours" },
  ar: { done: "تم", quit: "إيقاف", settings: "الإعدادات", close: "إغلاق", waiting: "لا شيء الآن: ننتظر.",
    starts: "تبدأ بعد", tonight: "الليلة", morning: "صباح الغد", finished: "انتهينا!", more2: "+2 د", more5: "+5 د",
    ok: "جاهز", check: "تحقق:", progress: "خطوات", planned: "المتوقع", mic: "قل «التالي»", noSteps: "لا خطوات في هذا الجزء.",
    own: "يعمل وحده", min: "د", sec: "ث", h: "س", timerHint: "مؤقتات هذه الخطوة", stopT: "إيقاف المؤقت",
    resume: "متابعة", discard: "حذف", inProgress: "جلسة طبخ جارية" },
};
/** Labels of the page buttons (Resume / Discard...), in the site language. */
export const cookLabel = (lang, k) => (UI[lang] || UI.en)[k] || UI.en[k] || k;

const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const mmss = (ms) => { const s = Math.round(Math.abs(ms) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** The unfinished saved session of this session id, or null. */
export function savedSession(id) {
  try {
    const s = JSON.parse(localStorage.getItem(PREFIX + "cook." + id) || "null");
    if (s && s.v !== C.SESSION_V) { localStorage.removeItem(PREFIX + "cook." + id); return null; }   // older format: cleared
    return s && s.def && s.state && !s.state.finishedAt ? s : null;
  } catch (e) { return null; }
}
export function discardSession(id) { try { localStorage.removeItem(PREFIX + "cook." + id); } catch (e) { /* private mode */ } }

let open = null;   // the running view (one at a time)
export const isCooking = () => !!open;

function ensureCss() {
  if (document.querySelector("link[data-cookcss]")) return;
  const l = document.createElement("link");
  l.rel = "stylesheet"; l.href = "assets/cook.css?v=3"; l.dataset.cookcss = "1";
  document.head.appendChild(l);
}

/**
 * Open the cooking view in `host` (the page's <main>).
 * def = cooking.recipeSession(...) / weekSession(...); a saved unfinished session of def.id is resumed.
 * opts: {texts (cooking.buildTexts), onExit()}
 */
export function openCook(host, def, opts = {}) {
  if (open) open.stop();
  ensureCss();
  let settings = loadSettings();
  let lang = effectiveLang(settings);
  let T = UI[lang] || UI.en;
  const durLabel = (sec, lo) => {
    const one = (x) => (x < 60 ? `${Math.round(x)}` : x < 3600 ? `${+(x / 60).toFixed(1)}` : `${Math.floor(x / 3600)} ${T.h}${x % 3600 ? " " + Math.round((x % 3600) / 60) : ""}`);
    const unit = sec < 60 ? T.sec : sec < 3600 ? T.min : "";
    const sameUnit = lo != null && (lo < 60) === (sec < 60) && sec < 3600;
    return (lo != null && sameUnit ? `${one(lo)}–${one(sec)}` : one(sec)) + (unit ? " " + unit : "");
  };
  const sup = speechSupport();
  let player = null, timer = null, lastHtml = "", showSettings = false;
  const voice = createVoice({ getSettings: () => settings, onNext: () => act("done"), onMore: (n) => act("more", n) });
  const wake = createWakeLock(() => settings.wakeLock && !!player);
  const deps = () => ({ clock: () => Date.now(), speak: (u) => voice.speak(u), chime: (c) => voice.chime(c), settings: () => settings,
    texts: opts.texts, lang });
  const saved = savedSession(def.id);
  player = saved ? C.restorePlayer(saved, deps()) : C.createPlayer(def, deps());
  const root = document.createElement("div");
  root.className = "ck";
  host.innerHTML = "";
  host.appendChild(root);

  const save = () => { if (player) localStorage.setItem(C.storageKey(player.def), JSON.stringify(player.toJSON())); };
  function act(what, arg) {
    if (!player) return;
    if (what === "done") player.done();
    else if (what === "more") player.extendLatest(arg);
    else if (what === "extend") player.extend(arg[0], arg[1]);
    else if (what === "dismiss") player.dismissOffer(arg);
    else if (what === "timer") { const b = (player.view().current || { buttons: [] }).buttons[arg]; if (b && b.running) player.stopTimer(arg); else player.startTimer(arg); }
    save(); render();
  }
  const onVis = () => { if (player) { player.tick(); save(); render(); } };
  const onKey = (e) => {
    if (player && !showSettings && (e.key === " " || e.key === "Enter") && (e.target === document.body || root.contains(e.target) && e.target.tagName !== "BUTTON")) { e.preventDefault(); act("done"); }
  };
  document.addEventListener("visibilitychange", onVis);
  document.addEventListener("keydown", onKey);

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    save();
    player = null;
    voice.stopListening(); voice.cancel(); wake.release();
    document.removeEventListener("visibilitychange", onVis);
    document.removeEventListener("keydown", onKey);
    open = null;
  }

  function settingsPanel() {
    const el = root.querySelector("#ckst");
    if (!el) return;
    const draw = () => renderSettings(el, { voices: voice.voices(), lang, sttSupported: sup.stt,
      onChange: (s) => {
        settings = s; lang = effectiveLang(s); T = UI[lang] || UI.en;
        if (player) player.setLang(lang);
        if (settings.listen) voice.listen(lang); else voice.stopListening();
      },
      onTest: (s) => { settings = s; voice.speak({ kind: "info", text: C.phrase(effectiveLang(s), "finished"), lang: effectiveLang(s) }); } });
    draw();
    if (window.speechSynthesis && speechSynthesis.getVoices().length === 0) speechSynthesis.addEventListener("voiceschanged", draw, { once: true });
  }

  // The structure is re-rendered only when it changes; clocks and progress bars are updated in place
  // every tick, so a tap on Done / +2 / +5 is never lost to a re-render.
  function render() {
    if (!player) return;
    const v = player.view();
    const multi = player.def.multi;
    const clocks = {}, bars = {};
    const clk = (id, text) => { clocks[id] = text; return `<span data-c="${esc(id)}"></span>`; };
    const card = (t) => {
      bars[t.id] = t.totalMs ? Math.min(100, 100 * (1 - t.remainingMs / t.totalMs)) : 0;
      return `<div class="timer ${t.upcoming ? "upcoming" : t.remainingMs < 60000 ? "soon" : ""}">
        ${t.own ? `<div class="own">↻ ${esc(T.own)}</div>` : ""}
        <div class="lbl">${multi ? `<span class="dish">${esc(t.recipe)}</span><br>` : ""}${esc(t.label)}</div>
        <b>${t.upcoming ? `<small>${esc(T.starts)}</small> ` : ""}${clk("t:" + t.id, mmss(t.remainingMs))}</b>
        ${t.upcoming ? "" : `<div class="prog"><i data-p="${esc(t.id)}"></i></div>`}</div>`;
    };
    const cur = v.current;
    let html = `<div class="bar"><button type="button" class="btn ghost" data-quit>← ${esc(T.quit)}</button>
        <span class="muted">${v.done}/${v.total} ${esc(T.progress)} · ${clk("el", mmss(v.elapsedMs))} / ${esc(T.planned)} ${mmss(v.plannedMs)}</span>
        ${sup.stt && settings.listen ? `<span class="mic">🎙 ${esc(T.mic)}</span>` : ""}
        <button type="button" class="btn ghost" data-ckset aria-expanded="${showSettings}" title="${esc(T.settings)}">⚙</button></div>
      ${showSettings ? `<div class="card" id="ckst"></div><p><button type="button" class="btn ghost" data-ckset>${esc(T.close)}</button></p>` : ""}
      <h1>${esc(player.def.title)}</h1>`;
    for (const o of v.offers) {
      html += `<div class="offer"><span>${esc(T.check)} ${multi ? esc(o.recipe) + " · " : ""}${esc(o.label)}</span>
        <button class="btn" data-ext="${esc(o.id)}|2">${esc(T.more2)}</button><button class="btn" data-ext="${esc(o.id)}|5">${esc(T.more5)}</button>
        <button class="btn ghost" data-dis="${esc(o.id)}">${esc(T.ok)}</button></div>`;
    }
    if (v.status === "finished") html += `<div class="card"><p class="step">${esc(T.finished)}</p></div>`;
    else if (cur) {
      // one step: its text, and its background time when it has one ("— 10 min", doneness "~10 min")
      html += `<div class="card">${multi ? `<div class="dish">${esc(cur.recipe)}</div>` : ""}
        <p class="step" lang="${esc(cur.lang)}">${esc(cur.body)}${cur.time ? ` <span class="bgtime">— ${esc(cur.time)} ${esc(T.min)}</span>` : ""}</p>
        ${cur.buttons.length ? `<div class="tbtns" aria-label="${esc(T.timerHint)}">${cur.buttons.map((b) =>
          `<button type="button" class="tbtn${b.running ? " run" : ""}" data-tb="${b.i}" ${b.running ? `title="${esc(T.stopT)}"` : ""}>⏱ ${esc(durLabel(b.sec, b.loSec))}${b.running
            ? ` · ${clk("tb:" + b.i, mmss(b.remainingMs))}` : ""}</button>${b.chain ? `<span class="chain">→</span>` : ""}`).join("")}</div>` : ""}</div>`;
    } else {
      // the pause: what we are waiting for (smallest blocking timer), then the countdowns
      html += `<div class="card"><p class="paused">⏳ ${v.waiting ? `${esc(v.waiting.text.replace(/\s*—\s*[^—]*$/, ""))} — ${clk("w", mmss(v.waiting.remainingMs))}` : esc(T.waiting)}</p></div>`;
    }
    if (v.timers.length) html += `<div class="timers">${v.timers.map(card).join("")}</div>`;
    if (v.evening.length) {
      html += `<div class="card"><h2>🌙 ${esc(T.tonight)}</h2><ul class="eve">${v.evening.map((e) =>
        `<li>${multi ? `<span class="dish">${esc(e.recipe)}</span> ` : ""}${esc(e.text)}${e.end_text ? `<br><span class="muted">☀ ${esc(T.morning)}: ${esc(e.end_text)}</span>` : ""}</li>`).join("")}</ul></div>`;
    }
    if (!player.def.steps.length) html += `<p>${esc(T.noSteps)}</p>`;
    html += `<div class="done"><button type="button" data-done ${cur ? "" : "disabled"}>✓ ${esc(T.done)}</button></div>`;
    if (html !== lastHtml) {
      lastHtml = html; root.innerHTML = html;
      if (showSettings) settingsPanel();   // the form reloads the saved settings: nothing is lost
    }
    for (const el of root.querySelectorAll("[data-c]")) { const t = clocks[el.dataset.c]; if (t != null && el.textContent !== t) el.textContent = t; }
    for (const el of root.querySelectorAll("[data-p]")) el.style.width = (bars[el.dataset.p] || 0).toFixed(1) + "%";
    if (v.status === "finished") localStorage.removeItem(C.storageKey(player.def));
  }
  root.addEventListener("click", (e) => {
    const t = e.target.closest("button,a");
    if (!t || !player) return;
    if (t.hasAttribute("data-done")) act("done");
    else if (t.hasAttribute("data-quit")) { stop(); if (opts.onExit) opts.onExit(); }
    else if (t.hasAttribute("data-ckset")) { showSettings = !showSettings; lastHtml = ""; render(); }
    else if (t.dataset.ext) { const [id, n] = t.dataset.ext.split("|"); act("extend", [id, Number(n)]); }
    else if (t.dataset.dis) act("dismiss", t.dataset.dis);
    else if (t.dataset.tb != null) act("timer", Number(t.dataset.tb));
  });

  player.start();
  if (settings.listen) voice.listen(lang);
  wake.acquire();
  player.tick(); save(); render();
  timer = setInterval(() => { if (player) { player.tick(); save(); render(); } }, 500);
  window.scrollTo(0, 0);
  open = { stop, get player() { return player; } };
  return open;
}
