// Site shell shared by every v2 page: state (season, language), data loading, i18n, formatting,
// header/nav/footer. UI strings come from data/i18n/<lang>.json (same mechanism as the live site);
// recipe texts come from the snapshot's text_i18n rows by key (r.<id>.name, r.<id>.desc, ...), with
// English fallback, so fr/ar recipe translations can be added to the database later.
import * as E from "../engine/engine.js?v=beta";
import { buildTexts } from "../engine/cooking.js?v=beta";
import { store } from "./store.js?v=beta";
import { loadState, saveState } from "./profile.js?v=beta";
import { createAuth } from "./auth.js?v=beta";

export const LANGS = { fr: "fr-FR", en: "en-GB", ar: "ar-TN" };
export const qs = new URLSearchParams(globalThis.location ? location.search : "");
export const $ = (sel, el) => (el || document).querySelector(sel);
export const $$ = (sel, el) => [...(el || document).querySelectorAll(sel)];
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function defaultSeason() { const m = new Date().getMonth() + 1; return m >= 5 && m <= 9 ? "summer" : "winter"; }
function defaultLang() { const n = ((globalThis.navigator && navigator.language) || "fr").slice(0, 2); return LANGS[n] ? n : "fr"; }

export const app = {
  season: ["winter", "summer"].includes(qs.get("season")) ? qs.get("season") : store.get("season", defaultSeason()),
  lang: LANGS[qs.get("lang")] ? qs.get("lang") : store.get("lang", defaultLang()),
  raw: null, db: null, texts: null, prices: null, units: null, defaults: null, STR: {}, STR_EN: {},
  st: null,        // {profile, edits, seeds, onboarded}
  auth: null,
};
if (!LANGS[app.lang]) app.lang = "fr";
if (globalThis.document) document.documentElement.dataset.season = app.season;

// ------------------------------------------------------------------ data
const cache = {};
export async function getJSON(u) {
  if (!cache[u]) cache[u] = fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
  return cache[u];
}
async function loadLang() {
  app.STR_EN = await getJSON("data/i18n/en.json");
  app.STR = app.lang === "en" ? app.STR_EN : await getJSON(`data/i18n/${app.lang}.json`).catch(() => app.STR_EN);
}
export async function loadAll({ prices = false } = {}) {
  const [raw, defaults, units] = await Promise.all([getJSON("data/recipes.json"), getJSON("data/default_profile.json"), getJSON("data/units.json").catch(() => ({}))]);
  app.raw = raw; app.db = E.loadSnapshot(raw); app.texts = buildTexts(raw); app.defaults = defaults; app.units = units;
  app.builtAt = ((raw.meta || []).find((m) => m.key === "built_at") || {}).value || "";
  if (prices) app.prices = await getJSON("data/prices.json");
  await loadLang();
  app.st = loadState(store, defaults);
}
export function save({ push = true } = {}) {
  saveState(store, app.st);
  if (push && app.auth) app.auth.push(app.st);
}

// ------------------------------------------------------------------ i18n
export function T(key, vars) {
  let s = app.STR[key] !== undefined ? app.STR[key] : app.STR_EN[key];
  if (s === undefined) s = key;
  if (vars) for (const k in vars) s = s.split("{" + k + "}").join(vars[k]);
  return s;
}
/** Recipe-database text by key, current language, English fallback, then `fallback`. */
export function RT(key, fallback = "") {
  return (app.texts && (app.texts.key(key, app.lang) || app.texts.key(key, "en"))) || fallback;
}
// Names, labels and step texts may hold {ingredient} slots (engine.renderSlots): they are rendered for the
// version shown (variants + the profile's gluten-free setting, or an explicit gf flag), nouns in the current language.
const subsCache = new Map();
function versionInfo(id, variants, gf) {
  const g = gf == null ? !!(app.st && app.st.profile && app.st.profile.gluten_free) : !!gf;
  const sw = (app.st && app.st.profile && app.st.profile.switches) || undefined;   // the user's ingredient switches
  const k = `${id}|${(variants || []).join("+")}|${g ? 1 : 0}|${JSON.stringify(sw || {})}`;
  if (!subsCache.has(k)) {
    let s = { subs: {} };
    try { s = E.resolve(id, variants || [], { db: app.db, glutenFree: g, switches: sw }); } catch (e) { /* combination not offered */ }
    subsCache.set(k, s);
  }
  return subsCache.get(k);
}
export const ingNoun = (i, form) => E.nounOf(app.db, i, form, app.lang);
const slots = (txt, id, variants, gf) => E.renderSlots(txt, versionInfo(id, variants, gf).subs, ingNoun);
/** Dish name of a version (variants optional; gf defaults to the profile's gluten-free setting). A gluten-free or
 *  switch name (recipe name_by) replaces the plain one when it applies. */
export function recipeName(id, variants, gf) {
  const x = versionInfo(id, variants, gf);
  const key = x.nameKey || `r.${id}.name`;
  return slots(RT(key, x.nameTpl ?? (app.db.recipes[id] || {}).name_tpl ?? id), id, variants, gf);
}
export const recipeDesc = (id) => RT(`r.${id}.desc`, (app.db.recipes[id] || {}).description || "");
export function variantLabel(id, vid, variants, gf) {
  const v = ((app.db.recipes[id] || {}).variants || []).find((x) => x.id === vid);
  const x = versionInfo(id, variants || [vid], gf);
  const key = (x.labelKeys || {})[vid] || `r.${id}.v.${vid}.label`;
  return slots(RT(key, (x.labelTpls || {})[vid] ?? ((v && v.label_tpl) || vid)), id, variants || [vid], gf);
}
/** The owner excluded this dish for gluten-free profiles (shown as "not available gluten-free"). */
export const gfExcluded = (id) => E.gfExcluded(id, { db: app.db });
export const versionText = (id, variants, gf) => (variants || []).map((v) => variantLabel(id, v, variants, gf)).join(" · ");
/** Ingredient name: UI dictionary (the live site's translations), then the database, then the id. */
export function ingName(id) {
  const k = "i." + id;
  if (app.lang !== "en" && app.STR[k] !== undefined) return app.STR[k];
  return RT(k, (app.db.ing[id] || {}).name || id);
}
/** A step text (English in the snapshot) in the current language when a translation exists. */
export const stepText = (en) => (app.texts && app.texts.get(en, app.lang)) || en;
export const cuisineName = (c) => T("cuisine." + c);
export const slotName = (s) => T("slot." + s);
export const dayName = (d) => T("day." + d);

// ------------------------------------------------------------------ formatting
export const locale = () => LANGS[app.lang] || "fr-FR";
export const fmtN = (n, d = 0) => new Intl.NumberFormat(locale(), { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
export const fmtEur = (n) => new Intl.NumberFormat(locale(), { style: "currency", currency: "EUR" }).format(n);
export const fmtDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" });
export function fmtQty(ing, g) {
  if (ing === "egg") { const n = g / E.EGG_GRAMS; return fmtN(n, n % 1 ? 1 : 0) + " ×"; }
  if (g >= 1000) return fmtN(g / 1000, 2) + " kg";
  if (g < 1) return fmtN(g, 1) + " g";
  return fmtN(Math.round(g)) + " g";
}
const GLYPH = { "1/2": "½", "1/3": "⅓", "2/3": "⅔", "1/4": "¼", "3/4": "¾", "1/6": "⅙", "5/6": "⅚", "1/8": "⅛", "3/8": "⅜", "5/8": "⅝", "7/8": "⅞" };
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
/** "≈ 2 walnuts" (the live site's piece rule: fractions the item can be cut into, hidden when > 25 % off). */
export function fmtPieces(ing, g) {
  const def = app.units && app.units.pieces && app.units.pieces[ing];
  if (!def || app.STR_EN["pc." + ing + ".one"] === undefined) return "";
  const [w, denoms] = def, raw = g / w;
  if (raw > 12.4 || raw <= 0) return "";
  let best = null;
  for (const d of raw < 3 ? denoms.concat([1]) : [1]) {
    const k = Math.max(1, Math.round(raw * d)), v = k / d;
    if (!best || Math.abs(v - raw) < Math.abs(best.v - raw) - 1e-9) best = { k, d, v };
  }
  if (Math.abs(best.v - raw) / raw > 0.25) return "";
  const whole = Math.floor(best.k / best.d), rem = best.k % best.d, gd = gcd(rem, best.d);
  const fr = rem ? GLYPH[rem / gd + "/" + best.d / gd] || rem / gd + "/" + best.d / gd : "";
  const n = best.v, num = (whole ? fmtN(whole) : "") + fr;
  let txt;
  if (app.lang === "ar") txt = n === 2 ? T("pc." + ing + ".two") : num + " " + T("pc." + ing + "." + (n < 2 ? "one" : n <= 10 ? "few" : "many"));
  else txt = num + " " + T("pc." + ing + "." + ((app.lang === "fr" ? n < 2 : n <= 1) ? "one" : "other"));
  return "≈ " + txt;
}
function fracTxt(v, denoms, tol) {
  let best = null;
  for (const d of denoms) { const k = Math.round(v * d); if (k < 1) continue; const e = Math.abs(k / d - v); if (!best || e < best.e - 1e-9) best = { k, d, e }; }
  if (!best || best.e / v > tol) return null;
  const whole = Math.floor(best.k / best.d), rem = best.k % best.d, gd = gcd(rem, best.d);
  const fr = rem ? GLYPH[rem / gd + "/" + best.d / gd] || rem / gd + "/" + best.d / gd : "";
  return { txt: (whole ? fmtN(whole) : "") + fr, v: best.k / best.d };
}
export function fmtMeasure(ing, g) {
  const m = app.units && app.units.measures && app.units.measures[ing];
  if (!m || !g) return "";
  const [cupG, tbspG] = m;
  const cups = cupG ? g / cupG : 0, tbsp = tbspG ? g / tbspG : 0;
  if (cupG && (cups >= 0.25 || !tbspG) && cups <= 12) {
    const f = fracTxt(cups, [1, 2, 3, 4], 0.2);
    return f ? "≈ " + f.txt + " " + T(f.v <= 1 || (app.lang === "fr" && f.v < 2) ? "m.cup.one" : "m.cup.other") : "";
  }
  if (!tbspG) return "";
  if (tbsp >= 1) { const f = fracTxt(tbsp, [1, 2], 0.2); return f ? "≈ " + f.txt + " " + T("m.tbsp") : ""; }
  const tsp = tbsp * 3;
  if (tsp < 0.19) return "≈ " + T("m.pinch");
  const f = fracTxt(tsp, tsp >= 1 ? [1, 2, 4] : tsp < 0.3 ? [8] : [2, 4], 0.3);
  return f ? "≈ " + f.txt + " " + T("m.tsp") : "";
}
export const pcBadge = (ing, g) => { const p = fmtPieces(ing, g) || fmtMeasure(ing, g); return p ? ` <span class="pc">${esc(p)}</span>` : ""; };
export function nutrRow(n) {
  return `<div class="nutr"><span><b>${fmtN(n.kcal)}</b> ${esc(T("n.kcal"))}</span><span><b>${fmtN(n.p)} g</b> ${esc(T("n.protein"))}</span>
    <span>${fmtN(n.c)} g ${esc(T("n.carbs"))}</span><span>${fmtN(n.f)} g ${esc(T("n.fat"))}</span><span>${fmtN(n.fib)} g ${esc(T("n.fibre"))}</span></div>`;
}
export const FLAG_IC = { spicy: "🌶️", acidic: "🍋", rich: "🧈" };
export const link = (page, params) => { const s = new URLSearchParams(params || {}).toString(); return page + (s ? "?" + s : ""); };
export const seasonIcon = () => (app.season === "winter" ? "❄️" : "☀️");

// ------------------------------------------------------------------ shell
const NAV = [["index.html", "home"], ["profile.html", "profile"], ["ingredients.html", "ingredients"], ["plan.html", "plan"], ["recipes.html", "recipes"],
  ["batch.html", "batch"], ["shopping.html", "shopping"]];   // voice cooking: inside recipe.html / batch.html

function header(page, rerender) {
  const btn = (group, val, label) => `<button type="button" class="tg ${app[group] === val ? "on" : ""}" data-set="${group}" data-val="${val}" aria-pressed="${app[group] === val}">${label}</button>`;
  const a = app.auth ? app.auth.state : { mode: "guest" };
  const acct = a.mode === "signed_in"
    ? `<span class="muted small">👤 ${esc(a.user.name || a.user.email)}</span> <button type="button" class="tg" id="signOut">${esc(T("v2.auth.signout"))}</button>`
    : app.auth ? app.auth.providers().map((p) => `<button type="button" class="tg" data-signin="${p}">${esc(T("v2.auth.signin." + p))}</button>`).join("") : "";
  $("#hdr").innerHTML = `<div class="bar"><a class="brand" href="index.html">🌶️ ${esc(T("v2.site.title"))}</a>
      <nav>${NAV.map(([h, k]) => `<a href="${h}" class="${page === k || (page === "recipe" && k === "recipes") ? "cur" : ""}">${esc(T("v2.nav." + k))}</a>`).join("")}</nav></div>
    <div class="controls">
      <div class="grp" role="group" aria-label="${esc(T("v2.season"))}">${btn("season", "winter", "❄️ " + esc(T("season.winter")))}${btn("season", "summer", "☀️ " + esc(T("season.summer")))}</div>
      <div class="grp" role="group" aria-label="language">${btn("lang", "fr", "FR")}${btn("lang", "en", "EN")}${btn("lang", "ar", "عربي")}</div>
      <div class="grp acct">${acct}<span id="authMsg" class="muted small" role="status"></span></div></div>`;
  $$("#hdr [data-set]").forEach((b) => b.addEventListener("click", async () => {
    const g = b.dataset.set, v = b.dataset.val;
    if (app[g] === v) return;
    app[g] = v; store.set(g, v);
    const u = new URL(location.href); u.searchParams.delete(g); history.replaceState(null, "", u);
    if (g === "lang") await loadLang();
    document.documentElement.dataset.season = app.season;
    rerender();
  }));
  $$("#hdr [data-signin]").forEach((b) => b.addEventListener("click", async () => {
    const r = await app.auth.signIn(b.dataset.signin);
    if (r.comingSoon) $("#authMsg").textContent = T("v2.auth.soon");
  }));
  const so = $("#signOut"); if (so) so.addEventListener("click", () => app.auth.signOut());
}
function footer() {
  $("#ftr").innerHTML = `<p>${esc(T("v2.footer"))} · ${esc(T("home.disclaimer"))}${app.prices ? ` · ${esc(T("footer.prices", { date: fmtDate(app.prices.scraped_at) }))} <a href="${esc(app.prices.store_url)}" target="_blank" rel="noopener">coursesu.com</a>` : ""}</p>`;
}

/** Boot a page: load data, then render(main) => html string; after() binds events. */
export async function boot(page, render, { prices = false } = {}) {
  try {
    await loadAll({ prices });
  } catch (e) {
    $("#main").innerHTML = `<p class="warn">Could not load data (${esc(e.message)}). Serve the folder over http, e.g. <code>python -m http.server</code>.</p>`;
    return;
  }
  app.auth = createAuth({ store });
  const draw = async () => {
    document.documentElement.lang = app.lang;
    document.documentElement.dir = app.lang === "ar" ? "rtl" : "ltr";
    document.documentElement.dataset.season = app.season;
    header(page, draw);
    try { await render($("#main"), draw); } catch (e) { console.error(e); $("#main").innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
    const h1 = $("#main h1");
    const t1 = h1 ? h1.textContent.trim() : "";
    document.title = t1 && t1 !== T("v2.site.title") ? t1 + " · " + T("v2.site.title") : T("v2.site.title");
    footer();
  };
  app.auth.onChange(() => header(page, draw));
  await draw();
  app.auth.init(() => app.st, (st) => { app.st = { ...app.st, ...st }; save({ push: false }); draw(); });
}
