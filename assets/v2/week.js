// The user's week for the current season: generated (cache -> worker -> main thread) + edits.
import * as G from "../engine/generator.js?v=e439de1";
import { app } from "./core.js?v=e439de1";
import { store } from "./store.js?v=e439de1";
import { genKey, getCache, putCache, editedWeek, genResult } from "./plan.js?v=e439de1";
import { weekKeyFor } from "./profile.js?v=e439de1";

let worker = null, seq = 0;
const pending = new Map();
function viaWorker(prefs, season, seed) {
  if (typeof Worker === "undefined") return null;
  try {
    if (!worker) {
      worker = new Worker(new URL("./gen.worker.js?v=e439de1", import.meta.url), { type: "module" });
      worker.onmessage = (ev) => { const f = pending.get(ev.data.id); if (f) { pending.delete(ev.data.id); f(ev.data.result); } };
      worker.onerror = () => { worker = null; for (const [, f] of pending) f(null); pending.clear(); };
    }
  } catch (e) { return null; }
  const id = ++seq;
  const url = new URL("data/recipes.json", location.href).href;
  return new Promise((res) => { pending.set(id, res); worker.postMessage({ id, prefs, season, seed, url }); });
}

export const seedFor = (season) => (app.st.seeds && app.st.seeds[season]) || 1;

/** {gen, week, weekKey}: gen = {days, kcal_max, protein_target_g, over_max, error}; week = generated + edits (null on error). */
export async function currentWeek(season = app.season) {
  const prefs = app.st.profile, seed = seedFor(season);
  const key = genKey(prefs, season, seed, app.builtAt);
  let gen = getCache(store, key);
  if (!gen) {
    gen = await viaWorker(prefs, season, seed);
    if (!gen) {
      try { gen = genResult(G.generateWeekDetailed(app.db, prefs, season, seed)); }
      catch (e) { gen = { days: null, error: e.message }; }
    }
    putCache(store, key, gen);
  }
  return { gen, week: editedWeek(gen, app.st.edits, season), weekKey: weekKeyFor(season) };
}

/** Generator prefs of the shown week (the saved profile). */
export const usedPrefs = () => app.st.profile;
