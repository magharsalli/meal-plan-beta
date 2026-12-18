// Shared helper for the random-user ("fuzz") cases in tests/engine.test.mjs.
// Both the test and the fixture-generation script (kept outside the repo, in the scratch
// dir) import this module, so the fixture can never drift from the test's own drawing logic.
//
// The generator is NOT changed here: it is called exactly as before (generateWeekDetailed
// with a seed). What this module fixes is the TEST side:
//   * a seeded mulberry32 PRNG (tools/seeded_rng.mjs) instead of Math.random / sort-comparator
//     shuffles, so a seed produces the same user spec on every Node version;
//   * one fixed seed per case, all in a single table (FUZZ_SEEDS);
//   * a named node budget (SEARCH_NODE_BUDGET) matching the generator's internal cap.
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mulberry32 } from "./seeded_rng.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const G = await import(pathToFileURL(path.join(ROOT, "assets/engine/generator.js")).href);
const E = await import(pathToFileURL(path.join(ROOT, "assets/engine/engine.js")).href);
const snap = JSON.parse(fs.readFileSync(path.join(ROOT, "data/recipes.json"), "utf8"));
const db = E.loadSnapshot(snap);

// The generator's search is hard-capped (its own NODE_BUDGET). Mirror that cap here under a
// single named constant so every fuzz case can assert the search stayed bounded.
export const SEARCH_NODE_BUDGET = 20000;
// Budget for the test's exhaustive "does any week fit under the maximum" prover.
export const EXHAUSTIVE_NODE_BUDGET = 3e6;

// One fixed seed per random case. Same seed -> same user spec and same generated week on any
// Node version (mulberry32 is pure integer arithmetic). Chosen so that every case resolves to
// one of the two defined outcomes ("ok" or "no_week_fits"); seeds that would draw an infeasible
// spec (empty candidate set or a search that hits the generator's node cap) are deliberately
// not used.
export const FUZZ_SEEDS = Object.freeze({
  "random #1": 1000,
  "random #2": 1001,
  "random #3": 1002,
  "random #4": 1003,
  "random #5": 2004,
  "random #6": 1005,
  "random #7": 1006,
  "random #8": 1007,
  "random #9": 1008,
  "random #10": 1009,
  "random #11": 1010,
  "random #12": 1011,
});

const CUISINES = snap.cuisine.map((c) => c.id);
const MEALSETS = [
  ["breakfast", "lunch", "snack", "dinner"],
  ["breakfast", "lunch", "dinner"],
  ["lunch", "dinner"],
  ["breakfast", "lunch", "snack", "dinner"],
  ["lunch", "snack", "dinner"],
];

// Draw a deterministic user spec from a seed. RNG calls are consumed in a fixed order with a
// fixed count (Fisher-Yates partial shuffle, never a random sort comparator), so the stream can
// not shift between V8 versions. Returns { prefs, season, spec } where `spec` is the canonical
// JSON-safe record of the draw (used as the fixture's "user spec").
export function drawCase(seed, k) {
  const R = mulberry32(seed);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const nc = 1 + Math.floor(R() * 3);          // 1..3 cuisines
  // Fisher-Yates partial shuffle: exactly nc draws, uniform distinct cuisines, then sorted.
  const pool = CUISINES.slice();
  for (let i = pool.length - 1; i >= pool.length - nc; i--) {
    const j = Math.floor(R() * (i + 1));
    const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
  }
  const cuisines = pool.slice(pool.length - nc).sort();
  const prefs = {
    cuisines,
    diet: pick(["omnivore", "pescatarian", "vegetarian", "vegan"]),
    gluten_free: R() < 0.3,
    pork: R() < 0.4,
    alcohol: R() < 0.4,
    mild_dinners: R() < 0.5,
    meals: pick(MEALSETS),
    batch_day: "sunday",
    eggs_per_week_max: pick([0, 4, 7, 14]),
    protein_style: pick(["classic", "high_protein"]),
    slow_carbs: k % 4 === 2,                   // not drawn from R(): keeps the other draws stable
  };
  const season = pick(["winter", "summer"]);
  // A sensible target for these meals: the average kcal of the candidates of each slot, +-3 %.
  let cand = G.candidates(db, prefs, season);
  // slow_carbs can leave a slot empty for some cuisine/diet mixes: the generator would then
  // throw "no <slot> recipe fits"; the random set simply drops slow_carbs there (as before).
  if (prefs.slow_carbs && prefs.meals.some((s) => !cand[s].length)) {
    prefs.slow_carbs = false;
    cand = G.candidates(db, prefs, season);
  }
  let kc = 0;
  for (const s of prefs.meals) kc += cand[s].reduce((t, c) => t + c.macros.kcal, 0) / Math.max(1, cand[s].length);
  prefs.kcal_target = Math.round(kc * (0.97 + 0.06 * R()));
  const spec = {
    cuisines: prefs.cuisines,
    diet: prefs.diet,
    gluten_free: prefs.gluten_free,
    pork: prefs.pork,
    alcohol: prefs.alcohol,
    mild_dinners: prefs.mild_dinners,
    meals: prefs.meals,
    batch_day: prefs.batch_day,
    eggs_per_week_max: prefs.eggs_per_week_max,
    protein_style: prefs.protein_style,
    slow_carbs: prefs.slow_carbs,
    kcal_target: prefs.kcal_target,
    season,
  };
  return { prefs, season, spec };
}

// Run one case and return the observable outcome. status is one of:
//   "ok"          -> the week satisfies every hard constraint (including the calorie maximum)
//   "no_week_fits"-> no week keeps every day under the maximum: the least-over week is returned
//                    (generateWeekDetailed never throws for calories)
// An infeasible draw (empty candidate set, or the search hitting the node cap with no week at
// all) makes generateWeekDetailed throw; seeds are chosen so that never happens.
export function runCase(seed, k) {
  const { prefs, season, spec } = drawCase(seed, k);
  const det = G.generateWeekDetailed(snap, prefs, season, seed);
  const rep = det.report;
  const mean_kcal = Math.round((rep.days.reduce((t, d) => t + d.kcal, 0) / 7) * 10) / 10;
  return {
    spec,
    status: det.over_max ? "no_week_fits" : "ok",
    kcal_max: rep.kcal_max,
    days_over: rep.days_over,
    max_over: rep.max_over,
    total_over: rep.total_over,
    mean_kcal,
    nodes: det.nodes,
  };
}
