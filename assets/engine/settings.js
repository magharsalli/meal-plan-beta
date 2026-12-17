// Voice cooking settings, stored in localStorage PREFIX + "settings" ("mpb.settings"; PREFIX lives in
// assets/v2/store.js, the one constant the beta deployment rewrites).
// loadSettings/saveSettings work without a DOM; renderSettings(el) draws the settings form.
import { PREFIX } from "../v2/store.js?v=e439de1";

export const SETTINGS_KEY = PREFIX + "settings";
export const DEFAULTS = Object.freeze({
  voice: true,          // read steps aloud (speechSynthesis)
  voiceName: "",        // a speechSynthesis voice name; "" = best voice for the language
  rate: 1,              // speech rate 0.6..1.6
  lang: "auto",         // auto = the site's language (mp.lang / ?lang=), else en | fr | ar
  autoAdvance: false,   // go to the next step by itself when the hands-on minutes are up
  reminders: true,      // wait reminders (checks + "about N minutes left")
  listen: true,         // listen for "next" / "two more minutes" where SpeechRecognition exists
  chimeVolume: 0.6,     // 0..1, end-of-wait chime
  wakeLock: true,       // keep the screen awake while cooking (Wake Lock API)
});
export const LANGS = ["en", "fr", "ar"];

const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };

export function loadSettings(storage = store()) {
  let s = {};
  try { s = JSON.parse((storage && storage.getItem(SETTINGS_KEY)) || "{}") || {}; } catch (e) { s = {}; }
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (k in s && typeof s[k] === typeof DEFAULTS[k]) out[k] = s[k];
  out.rate = Math.min(1.6, Math.max(0.6, out.rate));
  out.chimeVolume = Math.min(1, Math.max(0, out.chimeVolume));
  if (out.lang !== "auto" && !LANGS.includes(out.lang)) out.lang = "auto";
  return out;
}

export function saveSettings(s, storage = store()) {
  const clean = {};
  for (const k of Object.keys(DEFAULTS)) if (k in s) clean[k] = s[k];
  try { storage && storage.setItem(SETTINGS_KEY, JSON.stringify(clean)); } catch (e) {}
  return loadSettings(storage);
}

/** The site's language, as assets/app.js picks it: ?lang=, then localStorage mp.lang, then the browser. */
export function siteLang(storage = store(), search = (globalThis.location && globalThis.location.search) || "") {
  const q = new URLSearchParams(search).get("lang");
  let v = q;
  if (!v) { try { v = JSON.parse((storage && storage.getItem(PREFIX + "lang")) || "null"); } catch (e) { v = null; } }
  if (!v && globalThis.navigator) v = (navigator.language || "fr").slice(0, 2);
  return LANGS.includes(v) ? v : "fr";
}
export const effectiveLang = (s, storage) => (s.lang && s.lang !== "auto" ? s.lang : siteLang(storage));

const LABELS = {
  en: { title: "Cooking mode settings", voice: "Read steps aloud", voiceName: "Voice", rate: "Speech rate", lang: "Language",
    auto: "Same as the site", autoAdvance: "Next step by itself when its minutes are up", reminders: "Wait reminders",
    listen: "Listen for \"next\" and \"two more minutes\"", chimeVolume: "Chime volume", wakeLock: "Keep the screen awake",
    best: "Best for the language", test: "Test", noStt: "(voice commands not supported by this browser)" },
  fr: { title: "Réglages du mode cuisine", voice: "Lire les étapes à voix haute", voiceName: "Voix", rate: "Débit", lang: "Langue",
    auto: "Comme le site", autoAdvance: "Passer seul à l'étape suivante quand le temps est écoulé", reminders: "Rappels pendant les attentes",
    listen: "Écouter « suivant » et « deux minutes de plus »", chimeVolume: "Volume du carillon", wakeLock: "Garder l'écran allumé",
    best: "La meilleure pour la langue", test: "Tester", noStt: "(commandes vocales non prises en charge par ce navigateur)" },
  ar: { title: "إعدادات وضع الطبخ", voice: "قراءة الخطوات بصوت عالٍ", voiceName: "الصوت", rate: "سرعة الكلام", lang: "اللغة",
    auto: "مثل الموقع", autoAdvance: "الانتقال تلقائيًا عند انتهاء الوقت", reminders: "تذكيرات أثناء الانتظار",
    listen: "الاستماع إلى «التالي» و«دقيقتان إضافيتان»", chimeVolume: "مستوى صوت الجرس", wakeLock: "إبقاء الشاشة مضاءة",
    best: "الأفضل للغة", test: "تجربة", noStt: "(الأوامر الصوتية غير مدعومة في هذا المتصفح)" },
};

/** Draw the settings form into el. opts: {voices: SpeechSynthesisVoice[], lang, sttSupported, onChange(s), onTest(s)} */
export function renderSettings(el, opts = {}) {
  const doc = el.ownerDocument;
  const s = loadSettings();
  const L = LABELS[opts.lang] || LABELS.en;
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const chk = (k) => `<label class="row"><input type="checkbox" data-k="${k}"${s[k] ? " checked" : ""}> ${esc(L[k])}</label>`;
  const voices = (opts.voices || []).filter((v) => LANGS.some((l) => (v.lang || "").toLowerCase().startsWith(l)));
  el.innerHTML = `<h2>${esc(L.title)}</h2>
    ${chk("voice")}
    <label class="row">${esc(L.voiceName)} <select data-k="voiceName"><option value="">${esc(L.best)}</option>${voices.map((v) =>
      `<option value="${esc(v.name)}"${v.name === s.voiceName ? " selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`).join("")}</select></label>
    <label class="row">${esc(L.rate)} <input type="range" min="0.6" max="1.6" step="0.1" data-k="rate" value="${s.rate}"></label>
    <label class="row">${esc(L.lang)} <select data-k="lang">${["auto", ...LANGS].map((l) =>
      `<option value="${l}"${l === s.lang ? " selected" : ""}>${l === "auto" ? esc(L.auto) : { en: "English", fr: "Français", ar: "العربية" }[l]}</option>`).join("")}</select></label>
    ${chk("autoAdvance")}
    ${chk("reminders")}
    ${chk("listen")}${opts.sttSupported === false ? ` <small>${esc(L.noStt)}</small>` : ""}
    <label class="row">${esc(L.chimeVolume)} <input type="range" min="0" max="1" step="0.1" data-k="chimeVolume" value="${s.chimeVolume}"></label>
    ${chk("wakeLock")}
    <p><button type="button" class="btn" data-test>${esc(L.test)}</button></p>`;
  const read = () => {
    const n = { ...loadSettings() };
    for (const i of el.querySelectorAll("[data-k]")) {
      const k = i.dataset.k;
      n[k] = i.type === "checkbox" ? i.checked : i.type === "range" ? Number(i.value) : i.value;
    }
    return n;
  };
  el.onchange = () => { const n = saveSettings(read()); if (opts.onChange) opts.onChange(n); };   // (re)draw-safe
  const t = el.querySelector("[data-test]");
  if (t) t.onclick = () => opts.onTest && opts.onTest(saveSettings(read()));
  return doc ? el : null;
}
