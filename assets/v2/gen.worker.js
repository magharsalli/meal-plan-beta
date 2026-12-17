// Module worker: generates a week off the main thread (generation takes 0.5-7 s).
// message in: {id, prefs, season, seed, url}; out: {id, result: {days, kcal_max, protein_target_g, over_max, error}}
import { loadSnapshot } from "../engine/engine.js?v=e439de1";
import { generateWeekDetailed } from "../engine/generator.js?v=e439de1";

let dbP = null;
self.onmessage = async (ev) => {
  const { id, prefs, season, seed, url } = ev.data;
  try {
    if (!dbP) dbP = fetch(url).then((r) => r.json()).then(loadSnapshot);
    const db = await dbP;
    const r = generateWeekDetailed(db, prefs, season, seed);
    self.postMessage({ id, result: { days: r.days, kcal_max: r.kcal_max, protein_target_g: r.protein_target_g, over_max: !!r.over_max, error: null } });
  } catch (e) {
    self.postMessage({ id, result: { days: null, error: String(e.message || e) } });
  }
};
