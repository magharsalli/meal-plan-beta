// The user's week for the current season: generated (cache -> worker -> main thread) + edits.
import * as G from "../engine/generator.js";
import { app } from "./core.js";
import { store } from "./store.js";
import { genKey, getCache, putCache, editedWeek } from "./plan.js";
import { weekKeyFor } from "./profile.js";

let worker = null, seq = 0;
const pending = new Map();
function viaWorker(prefs, season, seed) {
  if (typeof Worker === "undefined") return null;
  try {
    if (!worker) {
      worker = new Worker(new URL("./gen.worker.js", import.meta.url), { type: "module" });
      worker.onmessage = (ev) => { const f = pending.get(ev.data.id); if (f) { pending.delete(ev.data.id); f(ev.data.result); } };
      worker.onerror = () => { worker = null; for (const [, f] of pending) f(null); pending.clear(); };
    }
  } catch (e) { return null; }
  const id = ++seq;
  const url = new URL("data/recipes.json", location.href).href;
  return new Promise((res) => { pending.set(id, res); worker.postMessage({ id, prefs, season, seed, url }); });
}

export const seedFor = (season) => (app.st.seeds && app.st.seeds[season]) || 1;

/** {gen, week, weekKey}: gen = {days, kcal_target, error}; week = generated + edits (null on error). */
export async function currentWeek(season = app.season) {
  const prefs = app.st.profile, seed = seedFor(season);
  const key = genKey(prefs, season, seed, app.builtAt);
  let gen = getCache(store, key);
  if (!gen) {
    gen = await viaWorker(prefs, season, seed);
    if (!gen) {
      try { const r = G.generateWeekDetailed(app.db, prefs, season, seed); gen = { days: r.days, kcal_target: r.kcal_target, low_calorie_factor: r.low_calorie_factor, error: null }; }
      catch (e) { gen = { days: null, error: e.message }; }
    }
    putCache(store, key, gen);
  }
  return { gen, week: editedWeek(gen, app.st.edits, season), weekKey: weekKeyFor(season) };
}

/** Generator prefs actually used (low_calorie may have relaxed the factor). */
export const usedPrefs = (gen) => (gen && gen.low_calorie_factor != null ? { ...app.st.profile, low_calorie_factor: gen.low_calorie_factor } : app.st.profile);
