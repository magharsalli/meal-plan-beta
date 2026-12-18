// Meal plan logic for the pages: generated week (cached), edited week, cell details, warnings.
// Pure except the optional cache store. Uses the engine/generator only.
import * as E from "../engine/engine.js?v=beta";
import * as G from "../engine/generator.js?v=beta";
import { generationKey, weekKeyFor } from "./profile.js?v=beta";

export const SLOT_ORDER = ["breakfast", "lunch", "snack", "dinner"];
export const GEN_CACHE_MAX = 8;

export function hashStr(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h >>> 0).toString(36);
}

/** Cache key of a generated week: generator preferences (favourites excluded), season, seed and the
 *  snapshot build time (a new recipe snapshot regenerates). */
export function genKey(prefs, season, seed, builtAt = "") {
  return hashStr(`${generationKey(prefs)}|${season}|${seed}|${builtAt}`);
}

/** Generate (or read from cache) {days, kcal_max, protein_target_g, over_max, error}. */
export function generatedWeek(db, prefs, season, seed, { store = null, builtAt = "" } = {}) {
  const key = genKey(prefs, season, seed, builtAt);
  const cache = (store && store.get("gen", null)) || {};
  if (cache[key]) return cache[key].v;
  let v;
  try {
    const r = G.generateWeekDetailed(db, prefs, season, seed);
    v = genResult(r);
  } catch (e) { v = { days: null, error: e.message }; }
  putCache(store, key, v);
  return v;
}
/** The cached / posted part of generateWeekDetailed's result. */
export const genResult = (r) => ({ days: r.days, kcal_max: r.kcal_max, protein_target_g: r.protein_target_g, over_max: !!r.over_max, error: null });

export function putCache(store, key, v) {
  if (!store) return;
  const cache = store.get("gen", null) || {};
  cache[key] = { t: Date.now(), v };
  const ks = Object.keys(cache).sort((a, b) => cache[b].t - cache[a].t);
  for (const k of ks.slice(GEN_CACHE_MAX)) delete cache[k];
  store.set("gen", cache);
}
export function getCache(store, key) { const c = store && store.get("gen", null); return c && c[key] ? c[key].v : null; }

/** The week the user sees: generated + edits of this season. */
export function editedWeek(gen, edits, season) {
  return gen && gen.days ? G.applyEdits(gen.days, edits, weekKeyFor(season)) : null;
}

/** Edit count of the season's week. */
export const editCount = (edits, season) => Object.keys((edits || {})[weekKeyFor(season)] || {}).length;

/** Readable version label: the variant labels ("Vegetarian · Mild, for dinner") or "" for the default. */
export function versionLabel(db, recipe, variants) {
  const r = db.recipes[recipe];
  if (!r) return "";
  return (variants || []).map((v) => (r.variants.find((x) => x.id === v) || {}).label || v).filter(Boolean).join(" · ");
}

/** Storage of a cell: "fresh" | "fridge" | "freezer" | "top_up" | "warn" (past fridge life). */
export function cellStorage(db, prefs, d, slot, m) {
  const r = db.recipes[m.recipe];
  if (!r || r.batch === "fresh") return "fresh";
  const k = E.keepsOk(r, E.dayOffset(d, prefs), prefs);
  return k || "warn";
}

/** Warnings of a (possibly edited) week: fridge life (generator.fridgeWarnings) + spicy dish at dinner
 *  for a mild_dinners user. [{day, d, slot, recipe, kind: "fridge"|"spicy", days?, keeps_days?}] */
export function weekWarnings(db, prefs, week) {
  const out = G.fridgeWarnings(db, prefs, week).map((w) => ({ ...w, d: E.DAYS.indexOf(w.day), kind: "fridge" }));
  if (prefs.mild_dinners) {
    week.forEach((day, d) => {
      const m = day && day.dinner;
      if (m && E.tasteFlags(m.recipe, m.variants || [], { db }).has("spicy"))
        out.push({ day: E.DAYS[d], d, slot: "dinner", recipe: m.recipe, kind: "spicy" });
    });
  }
  return out;
}

/** Macros of one cell (resolved version, gluten-free swap when chosen). */
export function cellMacros(db, prefs, m) {
  return E.macros(E.resolve(m.recipe, m.variants || [], { db, glutenFree: !!prefs.gluten_free, switches: prefs.switches }).ingredients, { db });
}

/** Cells of the week that the dish of `from` may be dropped on, with the move mode. */
export function moveTargets(db, prefs, season, week, from) {
  const out = [];
  for (let d = 0; d < 7; d++) for (const slot of SLOT_ORDER) {
    if (!week[d] || !week[d][slot]) continue;
    const mode = G.moveMode(db, prefs, season, week, from, { day: d, slot });
    if (mode) out.push({ day: d, slot, mode });
  }
  return out;
}
