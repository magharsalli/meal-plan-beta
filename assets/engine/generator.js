// Weekly plan generator. Dependency-free ES module (browser + node).
//
//   generateWeek(snapshot, prefs, season, seed) -> 7 day objects, Sunday..Saturday,
//   each {<slot>: {recipe, variants}} for the slots in prefs.meals.
//
// How it works (plain-English version: docs/generator.md):
//   1. Candidates: for every slot, the recipes of the chosen cuisines that fit the season, are not
//      disliked, and have a version for this user (engine.pickVersion: diet, gluten, pork, alcohol,
//      avoided ingredients, mild dinners).
//   2. Hard rules (never broken): season, diet, gluten, mild dinners, storage (a batch dish eaten
//      after its keeps_days must freeze, or be re-made on the mid-week top-up), eggs per week,
//      daily kcal <= kcal_max (when set), a dish at most max_repeats[slot] times per slot (default 2),
//      never the same dish twice in one day, weekday pins. When no week keeps every day under
//      kcal_max, the search is re-run with the maximum as a heavy penalty (W.kcal_over per kcal over):
//      the week that goes over the least is returned and reported (never an error for calories).
//   3. Soft score (lower = better), for the whole week: merged Sunday batch minutes, Sunday work
//      shared between dishes (same grain/legume/tofu cooked once), distinct fresh produce to buy,
//      meal-time cooking minutes on weekdays, repeats, the same dish on consecutive days, liked
//      dishes, the gap between each day and kcal_max (as close below it as possible), the protein
//      shortfall of each day below protein_target_g (strong), cuisine balance, and a tiny seeded
//      jitter that only breaks ties (deterministic per seed).
//   4. Search: build the week cell by cell (day by day, slots in prefs.meals order), each cell
//      taking the candidate that gives the lowest score so far (with backtracking when a day can no
//      longer stay under kcal_max), then improve the whole week by hill climbing (replace
//      one meal, swap two days of one slot) until no move lowers the score. Run twice (days filled from
//      Sunday, and from Saturday back: opts.lateFirst); the lower score wins.
//   slow_carbs (preference): breakfasts above breakfast_carbs_max_g net carbs are not candidates;
//      pasta/brick/filo-based dishes cost W.slow_refined per meal, legume-based ones earn W.slow_legume.
//      Under a hard calorie maximum the construction can be forced into a refined dish whatever its
//      cost, so a week with one is re-searched without them (generateWeekDetailed keeps the better).
//
// User edits (the dish selector, all four slots), applied on top of the generated week:
//   swapCandidates(snapshot, prefs, plan, day, slot[, season]) -> favourites first (any cuisine), then the other
//     compatible dishes (user's cuisines + extra_recipes), each with the version pickVersion picks for that slot.
//   setEdit / setCell / applyEdits / resetEdit / resetWeek: edits = {weekKey: {"<day>.<slot>": {recipe, variants}}}.
//   cellAccepts / moveMode / moveEdit: drag-and-drop moves (swap, or "place" for a breakfast dropped on a snack).
//   prefs.favourite_dishes only orders the selector: generation never reads it.
// Calories and protein: kcal_max = daily MAXIMUM (hard; 'Low calorie' = 1800 unless overridden),
//   protein_target_g = daily TARGET (soft, strong; 'High protein' = 100 g unless overridden). Legacy
//   kcal_target / protein_min_g are read as kcal_max / protein_target_g (kcal_tolerance is ignored).
//   kcal_max is never below kcalFloor(meals) (breakfast 300 + lunch 500 + dinner 500 + snack 150):
//   normalizePrefs raises lower stored values; it bounds the setting only, not the dishes.
//   weekReport() gives the per-day overshoot, gap and protein shortfall.
// extra_recipes: dishes of other cuisines treated as if their cuisine were chosen.
import {
  loadSnapshot, pickVersion, eggsOf, weekBatchGuide, keepsOk, dayOffset, resolve, macros, DAYS, SLOTS,
  calorieMax, proteinTarget, CALORIE_DEFAULTS, kcalFloor, KCAL_FLOOR_PER_MEAL,
} from "./engine.js";

export { CALORIE_DEFAULTS, kcalFloor, KCAL_FLOOR_PER_MEAL };
export const DEFAULTS = {
  max_repeats: { breakfast: 2, lunch: 2, dinner: 2, snack: 2 },
};
// Per-serving protein minimum every recipe version meets (tools/recipes_build.py TARGET).
export const SLOT_PROTEIN_MIN = { breakfast: 22, lunch: 33, dinner: 33, snack: 8 };

/** Effective per-slot cap: prefs.max_repeats (default 2), raised to ceil(7 / candidates) when the
 *  slot has too few candidates to fill 7 days otherwise (e.g. 2 breakfasts -> 4 each). */
export function slotCap(P, slot, nCand) {
  return Math.max(P.max_repeats[slot], Math.ceil(7 / Math.max(1, nCand)));
}

// Soft-score weights (documented in docs/generator.md). Units: "points"; 1 point = 1 Sunday minute.
export const W = {
  sunday_min: 1.0,          // per minute of the merged Sunday batch timeline
  shared_base: 6,           // bonus per extra dish that reuses a cooked base (grain, legume, tofu...)
  produce: 3,               // per distinct fresh produce item bought for the week
  serve_min: 1.0,           // per hands-on meal-time minute on a non-batch day
  serve_min_batch_day: 0.3, // ... on the batch day (the cook is in the kitchen anyway)
  repeat: { breakfast: 2, lunch: 30, dinner: 30, snack: 2 },   // per extra serving of a dish in a slot
  repeat_any: 4,            // per extra serving of a dish across slots (lunch + dinner)
  consecutive: 12,          // same dish on two consecutive days in the same slot
  liked: 8,                 // bonus per meal of a liked dish
  kcal_gap: 1.5,            // per % of kcal_max a day stays below kcal_max (as close below it as possible)
  kcal_over: 20,            // per kcal a day goes over kcal_max (only when no week stays under it)
  protein_short: 10,        // per g a day is below protein_target_g (no bonus above it)
  cuisine: 6,               // cuisine balance (variance of meals per cuisine)
  jitter: 0.5,              // seeded tie breaker
  fridge_day: 2,            // per day a batch portion waits in the fridge (frozen portions count 1)
  spacing: 5,               // per day short of spacing_days between two servings of a dish (any slot)
  spacing_days: 3,
  slow_refined: 60,         // slow_carbs: per meal of a pasta/brick/filo-based dish
  slow_legume: -6,          // slow_carbs: per meal of a legume-based dish (bonus)
};

// slow_carbs preference. A dish is "X-based" when the X ingredients give at least BASE_SHARE of its
// net carbs (ingredient carbs are net carbs, EU labelling), so a spoon of pasta in a soup doesn't count.
export const SLOW_CARBS = {
  breakfast_carbs_max_g: 40,
  base_share: 0.25,
  refined: new Set(["pasta", "gf_pasta", "brick", "filo", "wheat_noodles"]),
  legumes: new Set(["lentil", "red_lentil", "chickpea", "chickpea_dry", "kidney_bean", "white_bean", "black_bean",
    "borlotti", "fava_dry", "fava_whole_dry", "split_pea", "moong_dal", "chana_dal", "chickpea_flour", "legume_pasta"]),
};

/** {refined, legume}: is this ingredient list pasta/brick/filo-based, legume-based (see SLOW_CARBS). */
export function carbBase(db, ings) {
  let tot = 0, ref = 0, leg = 0;
  for (const [i, g] of ings) {
    const c = (db.ing[i].c * g) / 100;
    tot += c;
    if (SLOW_CARBS.refined.has(i)) ref += c;
    if (SLOW_CARBS.legumes.has(i)) leg += c;
  }
  const s = SLOW_CARBS.base_share;
  return { refined: tot > 0 && ref >= s * tot - 1e-9, legume: tot > 0 && leg >= s * tot - 1e-9 };
}

/** Slots the user may change by hand: all four. */
export const SWAP_SLOTS = ["breakfast", "lunch", "snack", "dinner"];
/** Which dishes may fill a slot by hand: dishes written for that slot (or listing it in also_slots),
 *  plus breakfast dishes in a snack slot. A snack never fills a breakfast slot. */
export const SWAP_FROM = { breakfast: ["breakfast"], lunch: ["lunch"], snack: ["snack", "breakfast"], dinner: ["dinner"] };

const BASE_AISLES = new Set(["grains", "protein"]);

function hash01(str) {
  // FNV-1a 32-bit -> [0, 1)
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h >>> 0) / 4294967296;
}

/** Preferences with defaults filled in (the generator never mutates the caller's object). */
export function normalizePrefs(p = {}) {
  const meals = (p.meals && p.meals.length ? p.meals : ["breakfast", "lunch", "snack", "dinner"]).filter((s) => SLOTS.includes(s));
  // calories: a daily maximum (null = no calorie term); protein: a daily target (null = none).
  // Legacy fields: kcal_target -> kcal_max, protein_min_g -> protein_target_g, kcal_tolerance ignored.
  const kcalMax0 = calorieMax(p), protT = proteinTarget(p);
  // a stored maximum below the meals' floor (legacy / remote data) is raised to the floor
  const kcalMax = kcalMax0 == null ? null : Math.max(kcalMax0, kcalFloor(meals));
  return {
    cuisines: p.cuisines || [],
    extra_recipes: p.extra_recipes || [],            // dishes of other cuisines the user also wants
    low_calorie: kcalMax != null,                    // 'Low calorie' box = a calorie maximum is set
    kcal_max: kcalMax,
    high_protein: protT != null,                     // 'High protein' box = a protein target is set
    protein_target_g: protT,
    diet: p.diet || "omnivore",
    gluten_free: !!p.gluten_free,
    pork: !!p.pork,
    alcohol: !!p.alcohol,
    mild_dinners: !!p.mild_dinners,
    light_dinners: !!p.light_dinners,
    avoid: p.avoid || [],
    meals,
    batch_day: p.batch_day || "sunday",
    midweek_top_up: p.midweek_top_up || null,
    eggs_per_week_max: p.eggs_per_week_max ?? 99,
    protein_style: p.protein_style || "classic",
    liked: p.liked || [],
    disliked: p.disliked || [],
    max_repeats: { ...DEFAULTS.max_repeats, ...(p.max_repeats || {}) },
    pins: p.pins || [],
    slow_carbs: !!p.slow_carbs,
    breakfast_carbs_max_g: p.breakfast_carbs_max_g ?? SLOW_CARBS.breakfast_carbs_max_g,
    favourite_dishes: p.favourite_dishes || [],      // dish selector only, never read by generation
  };
}

/** Is a recipe of the user's cuisines? Empty cuisines = all; extra_recipes count as chosen (only those dishes). */
export function cuisineOk(P, r) {
  return !P.cuisines.length || P.cuisines.includes(r.cuisine) || (P.extra_recipes || []).includes(r.id);
}

/** Breakfast net-carb cap of a slow_carbs user (Infinity otherwise / for other slots). */
function carbCap(P, slot) {
  return P.slow_carbs && slot === "breakfast" ? P.breakfast_carbs_max_g : Infinity;
}

/** Weekday pin {day, slot, recipe}: `recipe` is one recipe id or a list of alternatives ("Tuesday
 *  dinner = my tofu dish": the winter and the summer version); the first one in season applies.
 *  Returns null when none is in season (the pin sleeps). */
export function pinRecipe(db, pin, season) {
  const ids = Array.isArray(pin.recipe) ? pin.recipe : [pin.recipe];
  for (const id of ids) {
    const r = db.recipes[id];
    if (!r) throw new Error(`pin: unknown recipe ${id}`);
    if (r.season === "all" || r.season === season) return id;
  }
  return null;
}

/** Candidate versions per slot for this user and season. */
export function candidates(db, prefs, season) {
  const P = normalizePrefs(prefs);
  const out = {};
  const liked = new Set(P.liked), disliked = new Set(P.disliked);
  for (const slot of P.meals) {
    out[slot] = [];
    for (const r of db.list) {
      if (r.slot !== slot && !r.also_slots.includes(slot)) continue;
      if (!(r.season === "all" || r.season === season)) continue;
      if (!cuisineOk(P, r)) continue;
      if (disliked.has(r.id)) continue;
      const v = pickVersion(r, P, slot, season, { db });
      if (!v) continue;
      if (v.macros.c > carbCap(P, slot) + 1e-9) continue;     // slow_carbs breakfast cap
      const c = makeCand(db, r, v, slot, liked.has(r.id));
      if (c.eggs > P.eggs_per_week_max + 1e-9) continue;       // could never fit the weekly egg cap
      out[slot].push(c);
    }
  }
  return out;
}

function makeCand(db, r, v, slot, liked) {
  const ings = v.ingredients;
  const produce = new Set(ings.filter(([i]) => db.ing[i].aisle === "produce").map(([i]) => i));
  const bases = r.batch === "fresh" ? new Set()
    : new Set(ings.filter(([i]) => BASE_AISLES.has(db.ing[i].aisle)).map(([i]) => i));
  const serveActive = v.steps.filter((s) => s.phase === "serve" && !s.overnight).reduce((n, s) => n + (s.active || 0), 0);
  return { id: r.id, r, slot, variants: v.variants, macros: v.macros, eggs: eggsOf(ings), cuisine: r.cuisine,
    produce, bases, serveActive, liked, steps: v.steps, ingredients: ings, carb: carbBase(db, ings) };
}

// ------------------------------------------------------------------ scoring
function toDays(cells, P) {
  return cells.map((row) => {
    const d = {};
    P.meals.forEach((s, i) => { if (row[i]) d[s] = { recipe: row[i].id, variants: row[i].variants }; });
    return d;
  });
}

function sundayMinutes(ctx, cells) {
  const key = [];
  cells.forEach((row) => row.forEach((c) => { if (c && c.r.batch !== "fresh") key.push(c.id + "|" + c.variants.join("+")); }));
  key.sort();
  const k = key.join(",");
  if (ctx.sunCache.has(k)) return ctx.sunCache.get(k);
  const g = weekBatchGuide(toDays(cells, ctx.P), ctx.P, { db: ctx.db, cache: ctx.resCache });
  ctx.sunCache.set(k, g.total);
  return g.total;
}

/** Whole-week soft score (lower is better). Incomplete days skip the kcal term. */
export function scoreWeek(ctx, cells, parts = null) {
  const { P, seed } = ctx;
  const t = { sunday: sundayMinutes(ctx, cells) * W.sunday_min, shared: 0, produce: 0, serve: 0, liked: 0,
    consecutive: 0, repeat: 0, cuisine: 0, kcal: 0, protein: 0, jitter: 0, fridge: 0, spacing: 0, slow: 0 };
  const lastSeen = new Map();
  const baseUse = new Map(), produce = new Set(), perSlot = new Map(), perAny = new Map(), cui = new Map();
  const distinct = new Set();
  let n = 0;
  cells.forEach((row, d) => row.forEach((c, si) => {
    if (!c) return;
    n++;
    const slot = P.meals[si];
    if (!distinct.has(c.id)) {
      distinct.add(c.id);
      for (const b of c.bases) baseUse.set(b, (baseUse.get(b) || 0) + 1);
    }
    for (const p of c.produce) produce.add(p);
    const ks = slot + "|" + c.id;
    perSlot.set(ks, (perSlot.get(ks) || 0) + 1);
    perAny.set(c.id, (perAny.get(c.id) || 0) + 1);
    cui.set(c.cuisine, (cui.get(c.cuisine) || 0) + 1);
    t.serve += c.serveActive * (dayOffset(d, P) === 0 ? W.serve_min_batch_day : W.serve_min);
    if (c.r.batch !== "fresh") {
      const k = keepsOk(c.r, dayOffset(d, P), P);
      t.fridge += W.fridge_day * (k === "fridge" ? dayOffset(d, P) : 1);
    }
    const prev = lastSeen.get(c.id);
    if (prev != null && d - prev < W.spacing_days) t.spacing += W.spacing * (W.spacing_days - (d - prev));
    lastSeen.set(c.id, d);
    if (c.liked) t.liked -= W.liked;
    if (P.slow_carbs) t.slow += (c.carb.refined ? W.slow_refined : 0) + (c.carb.legume ? W.slow_legume : 0);
    if (d > 0 && cells[d - 1][si] && cells[d - 1][si].id === c.id) t.consecutive += W.consecutive;
    t.jitter += W.jitter * hash01(`${seed}|${d}|${slot}|${c.id}`);
  }));
  for (const [, k] of baseUse) if (k > 1) t.shared -= W.shared_base * (k - 1);
  t.produce += W.produce * produce.size;
  for (const [ks, k] of perSlot) t.repeat += (W.repeat[ks.split("|")[0]] ?? 10) * (k - 1);
  for (const [, k] of perAny) t.repeat += W.repeat_any * (k - 1);
  if (P.cuisines.length > 1 && n) {
    const ideal = n / P.cuisines.length;
    let v = 0;
    for (const c of P.cuisines) v += ((cui.get(c) || 0) - ideal) ** 2;
    t.cuisine += W.cuisine * v / n;
  }
  cells.forEach((row) => {
    if (row.some((c) => !c)) return;
    const k = row.reduce((x, c) => x + c.macros.kcal, 0), p = row.reduce((x, c) => x + c.macros.p, 0);
    if (P.kcal_max != null) {
      t.kcal += k <= P.kcal_max ? W.kcal_gap * (P.kcal_max - k) / P.kcal_max * 100 : W.kcal_over * (k - P.kcal_max);
    }
    if (P.protein_target_g != null) t.protein += W.protein_short * Math.max(0, P.protein_target_g - p);
  });
  if (parts) Object.assign(parts, t);
  return Object.values(t).reduce((a, b) => a + b, 0);
}

// ------------------------------------------------------------------ hard constraints
function cellOk(ctx, cells, d, si, c) {
  const { P } = ctx;
  const slot = P.meals[si];
  const row = cells[d];
  for (let j = 0; j < row.length; j++) if (j !== si && row[j] && row[j].id === c.id) return false;   // twice a day
  // eggs: the cells still empty need at least their slot's least-egg dish (keeps the search out of
  // branches that can't finish under the weekly cap)
  let cnt = 0, eggs = c.eggs;
  cells.forEach((rw, dd) => rw.forEach((x, sj) => {
    if (dd === d && sj === si) return;
    if (!x) { eggs += ctx.bounds[P.meals[sj]] ? ctx.bounds[P.meals[sj]].emin : 0; return; }
    if (sj === si && x.id === c.id) cnt++;
    eggs += x.eggs;
  }));
  if (cnt + 1 > ctx.cap[slot]) return false;
  if (eggs > P.eggs_per_week_max + 1e-9) return false;
  if (!keepsOk(c.r, dayOffset(d, P), P)) return false;
  // the day can still stay under the limit (kcal_max) with the lightest dishes in its empty slots
  if (ctx.limit !== Infinity) {
    let kmin = c.macros.kcal;
    for (let j = 0; j < row.length; j++) {
      if (j === si) continue;
      kmin += row[j] ? row[j].macros.kcal : ctx.bounds[P.meals[j]].kmin;
    }
    if (kmin > ctx.limit + 1e-9) return false;
  }
  return true;
}

/** Full check of a finished week: returns a list of violated rules (empty = valid). */
export function checkWeek(db, prefs, season, days) {
  const P = normalizePrefs(prefs);
  const errs = [];
  if (days.length !== 7) errs.push(`expected 7 days, got ${days.length}`);
  let eggs = 0;
  const perSlot = new Map();
  days.forEach((day, d) => {
    let k = 0, p = 0;
    const seen = new Set();
    for (const slot of P.meals) {
      const m = day[slot];
      if (!m) { errs.push(`${DAYS[d]} ${slot}: empty`); continue; }
      const r = db.recipes[m.recipe];
      if (!(r.season === "all" || r.season === season)) errs.push(`${DAYS[d]} ${slot}: ${r.id} out of season`);
      if (!cuisineOk(P, r)) errs.push(`${DAYS[d]} ${slot}: cuisine ${r.cuisine}`);
      if (r.slot !== slot && !r.also_slots.includes(slot)) errs.push(`${DAYS[d]} ${slot}: ${r.id} is not a ${slot}`);
      const v = pickVersion(r, P, slot, season, { db });
      if (!v || v.variants.join("+") !== (m.variants || []).join("+")) errs.push(`${DAYS[d]} ${slot}: ${r.id} version ${m.variants} is not the user's version`);
      else {
        k += v.macros.kcal; p += v.macros.p; eggs += eggsOf(v.ingredients);
        if (slot === "dinner" && P.mild_dinners && v.flags.has("spicy")) errs.push(`${DAYS[d]} dinner: ${r.id} is spicy`);
        if (v.macros.c > carbCap(P, slot) + 1e-9) errs.push(`${DAYS[d]} ${slot}: ${r.id} has ${v.macros.c} g net carbs (max ${carbCap(P, slot)})`);
      }
      if (!keepsOk(r, dayOffset(d, P), P)) errs.push(`${DAYS[d]} ${slot}: ${r.id} does not keep ${dayOffset(d, P)} days`);
      if (seen.has(r.id)) errs.push(`${DAYS[d]}: ${r.id} twice`);
      seen.add(r.id);
      const ks = slot + "|" + r.id;
      perSlot.set(ks, (perSlot.get(ks) || 0) + 1);
    }
    // the calorie maximum is a rule; the protein target is not (weekReport lists the shortfalls)
    if (P.kcal_max != null && k > P.kcal_max + 1e-9) errs.push(`${DAYS[d]}: ${k.toFixed(1)} kcal over the ${P.kcal_max} kcal maximum`);
  });
  if (eggs > P.eggs_per_week_max + 1e-9) errs.push(`eggs ${eggs.toFixed(1)} > ${P.eggs_per_week_max}`);
  const cand = candidates(db, P, season);
  for (const [ks, n] of perSlot) {
    const slot = ks.split("|")[0], cap = slotCap(P, slot, cand[slot].length);
    if (n > cap) errs.push(`${ks.split("|")[1]} ${n} times at ${slot} (max ${cap})`);
  }
  for (const pin of P.pins) {
    const d = DAYS.indexOf(pin.day), rid = pinRecipe(db, pin, season);
    if (!P.meals.includes(pin.slot) || !rid) continue;
    if (!days[d] || !days[d][pin.slot] || days[d][pin.slot].recipe !== rid) errs.push(`pin ${pin.day} ${pin.slot} ${rid} not honoured`);
  }
  return errs;
}

// ------------------------------------------------------------------ search
const NODE_BUDGET = 20000;

/** kcal above the maximum tried in turn when no week keeps every day under it (Infinity = no limit). */
export const OVER_STEPS = [25, 75, 200, Infinity];

/** Generate a week and return {days, score, sunday_minutes, nodes, kcal_max, protein_target_g,
 *  over_max, report}. The calorie maximum is hard; when no week keeps every day under it, the search
 *  is re-run with the limit raised by OVER_STEPS (25, 75, 200 kcal, then none) and the overshoot
 *  scored at W.kcal_over per kcal: the first limit that fits gives the week that goes over the least
 *  (over_max = true; report.days_over / max_over say by how much). Never throws for calories or
 *  protein (only for rules: no recipe for a slot, pins, eggs, storage). */
export function generateWeekDetailed(snapshot, prefs, season, seed = 1, opts = {}) {
  const db = snapshot && snapshot.__indexed ? snapshot : loadSnapshot(snapshot);
  const P = normalizePrefs(prefs);
  // hard limit = the maximum; when no week fits, the smallest of OVER_STEPS above it that fits (so the
  // worst day goes over as little as possible), the score still pushing every day under the maximum
  const steps = P.kcal_max == null ? [Infinity] : [0, ...OVER_STEPS];
  // two construction orders (Sunday first, Saturday first: the late days have the fewest dishes that
  // keep and fit, so filling them first often finds a better week); the lower score wins (ties: Sunday first)
  const orders = opts.start ? [false] : [false, true];
  const run = (o) => {
    for (let i = 0; i < steps.length; i++) {
      const limit = P.kcal_max == null ? Infinity : P.kcal_max + steps[i];
      let got = null, err = null;
      for (const lateFirst of orders) {
        try {
          const r = generateOnce(db, P, season, seed, { ...o, lateFirst }, limit);
          if (!got || r.score < got.score - 1e-9) got = r;
        } catch (e) { if (!e.noWeek) throw e; err = e; }
      }
      if (got) return { step: i, r: got };
      if (steps[i] === Infinity) throw err;
    }
    return null;
  };
  let best = run(opts);
  // slow_carbs: the search builds the week cell by cell under a hard calorie maximum, so the soft cost
  // W.slow_refined alone cannot keep a pasta/brick/filo dish out when the construction is forced into
  // one. When the week has one, the search is re-run without them; that week wins when it is at least
  // as close to the maximum (same OVER_STEPS level) and scores lower (the first score includes
  // W.slow_refined per refined meal).
  if (P.slow_carbs && !opts.start && best.r.refined_meals > 0) {
    let alt = null;
    try { alt = run({ ...opts, noRefined: true }); } catch { alt = null; }
    if (alt && (alt.step < best.step || (alt.step === best.step && alt.r.score < best.r.score - 1e-9))) best = alt;
  }
  const r = best.r;
  r.report = weekReport(db, P, r.days);
  r.over_max = r.report.days_over > 0;
  return r;
}

function generateOnce(db, P, season, seed, opts, limit) {
  const cand = candidates(db, P, season);
  if (opts.noRefined) for (const slot of P.meals) cand[slot] = cand[slot].filter((c) => !c.carb.refined);
  const ctx = { db, P, seed, limit, sunCache: new Map(), resCache: new Map(), bounds: {}, cap: {} };
  for (const slot of P.meals) {
    const cs = cand[slot];
    if (!cs.length) throw new Error(`no ${slot} recipe fits these preferences in ${season}`);
    ctx.cap[slot] = slotCap(P, slot, cs.length);
    ctx.bounds[slot] = { kmin: Math.min(...cs.map((c) => c.macros.kcal)), emin: Math.min(...cs.map((c) => c.eggs)) };
  }
  const nS = P.meals.length;
  const cells = Array.from({ length: 7 }, () => Array(nS).fill(null));
  const pinned = Array.from({ length: 7 }, () => Array(nS).fill(false));
  for (const pin of P.pins) {
    const d = DAYS.indexOf(pin.day), si = P.meals.indexOf(pin.slot);
    if (d < 0) throw new Error(`bad pin ${JSON.stringify(pin)}`);
    if (si < 0) continue;                                      // slot not in this user's meals
    const rid = pinRecipe(db, pin, season);
    if (!rid) continue;                                        // out-of-season pins sleep until their season
    const c = cand[pin.slot].find((x) => x.id === rid);
    if (!c) throw new Error(`pin ${rid} is not available for ${pin.slot} with these preferences`);
    if (pinned[d][si]) throw new Error(`two pins on ${pin.day} ${pin.slot}`);
    cells[d][si] = c; pinned[d][si] = true;
  }
  // 1. constructive depth-first search, best-scoring candidate first (day by day from Sunday, or from
  //    Saturday back with opts.lateFirst; slots in prefs.meals order)
  const order = [];
  for (let d = 0; d < 7; d++) for (let si = 0; si < nS; si++) if (!pinned[d][si]) order.push([d, si]);
  if (opts.lateFirst) order.sort((x, y) => y[0] - x[0] || x[1] - y[1]);
  let nodes = 0;
  // forward check: (1) every still-empty cell of the same day keeps >= 1 possible meal (kcal maximum);
  // (2) the empty days of the same slot can still all be filled at once, respecting per-dish caps and
  // storage (a small bipartite matching: days -> dishes with capacity cap - uses).
  const slotFillable = (si) => {
    const slot = P.meals[si];
    const used = new Map();
    for (let d = 0; d < 7; d++) { const x = cells[d][si]; if (x) used.set(x.id, (used.get(x.id) || 0) + 1); }
    const empty = [];
    for (let d = 0; d < 7; d++) if (!cells[d][si]) empty.push(d);
    const cs = cand[slot];
    const left = cs.map((c) => ctx.cap[slot] - (used.get(c.id) || 0));
    const ok = empty.map((d) => cs.map((c, ci) => left[ci] > 0 && keepsOk(c.r, dayOffset(d, P), P)
      && !cells[d].some((x) => x && x.id === c.id)));
    const assign = cs.map(() => []);        // candidate -> list of day indexes (into empty)
    const tryDay = (i, seen) => {
      for (let ci = 0; ci < cs.length; ci++) {
        if (!ok[i][ci] || seen.has(ci)) continue;
        seen.add(ci);
        if (assign[ci].length < left[ci]) { assign[ci].push(i); return true; }
        for (let k = 0; k < assign[ci].length; k++) {
          const j = assign[ci][k];
          if (tryDay(j, seen)) { assign[ci][k] = i; return true; }
        }
      }
      return false;
    };
    for (let i = 0; i < empty.length; i++) if (!tryDay(i, new Set())) return false;
    return true;
  };
  const alive = (k) => {
    const [d0, s0] = order[k];
    for (let j = k + 1; j < order.length; j++) {
      const [d, si] = order[j];
      if (d !== d0) continue;
      if (!cand[P.meals[si]].some((c) => cellOk(ctx, cells, d, si, c))) return false;
    }
    return slotFillable(s0);
  };
  const dfs = (k) => {
    if (k === order.length) return true;
    if (++nodes > NODE_BUDGET) return false;
    const [d, si] = order[k];
    const opts = [];
    for (const c of cand[P.meals[si]]) {
      if (!cellOk(ctx, cells, d, si, c)) continue;
      cells[d][si] = c;
      if (alive(k)) opts.push([scoreWeek(ctx, cells), c]);
      cells[d][si] = null;
    }
    opts.sort((a, b) => a[0] - b[0] || (a[1].id < b[1].id ? -1 : 1));
    for (const [, c] of opts) {
      cells[d][si] = c;
      if (dfs(k + 1)) return true;
      cells[d][si] = null;
      if (nodes > NODE_BUDGET) return false;
    }
    return false;
  };
  // pinned cells must themselves be valid
  for (let d = 0; d < 7; d++) for (let si = 0; si < nS; si++) {
    if (pinned[d][si] && !keepsOk(cells[d][si].r, dayOffset(d, P), P)) throw new Error(`pin ${cells[d][si].id} on ${DAYS[d]} breaks storage rules`);
  }
  if (opts.start) {                          // tuning aid: hill-climb from a given week
    opts.start.forEach((day, d) => P.meals.forEach((slot, si) => {
      if (!pinned[d][si]) cells[d][si] = cand[slot].find((x) => x.id === day[slot].recipe);
    }));
  } else {
    // a day whose lightest dishes are already over the maximum: skip the (hopeless) hard search
    const floorKcal = P.meals.reduce((t, s) => t + ctx.bounds[s].kmin, 0);
    const hopeless = floorKcal > ctx.limit + 1e-9;
    if (hopeless || !dfs(0)) {
      const e = new Error(`no week satisfies the constraints (searched ${nodes} nodes)`);
      e.noWeek = true;
      throw e;
    }
  }
  // 2. hill climbing on the whole-week score
  let best = scoreWeek(ctx, cells);
  const free = order;
  for (let pass = 0; pass < 20; pass++) {
    let improved = false;
    for (const [d, si] of free) {           // replace one meal
      const cur = cells[d][si];
      for (const c of cand[P.meals[si]]) {
        if (c === cur) continue;
        if (!cellOk(ctx, cells, d, si, c)) continue;
        cells[d][si] = c;
        if (!dayValid(ctx, cells, d)) { cells[d][si] = cur; continue; }
        const s = scoreWeek(ctx, cells);
        if (s < best - 1e-9) { best = s; improved = true; break; }
        cells[d][si] = cur;
      }
    }
    for (let si = 0; si < nS; si++) {        // swap two days of one slot
      for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) {
        if (pinned[a][si] || pinned[b][si]) continue;
        const x = cells[a][si], y = cells[b][si];
        if (x.id === y.id) continue;
        cells[a][si] = y; cells[b][si] = x;
        if (validAt(ctx, cells, a, si) && validAt(ctx, cells, b, si) && dayValid(ctx, cells, a) && dayValid(ctx, cells, b)) {
          const s = scoreWeek(ctx, cells);
          if (s < best - 1e-9) { best = s; improved = true; continue; }
        }
        cells[a][si] = x; cells[b][si] = y;
      }
    }
    if (!improved) break;
  }
  const days = toDays(cells, P);
  return { days, score: best, sunday_minutes: sundayMinutes(ctx, cells), nodes, kcal_max: P.kcal_max,
    protein_target_g: P.protein_target_g, refined_meals: cells.flat().filter((c) => c && c.carb.refined).length };
}

function validAt(ctx, cells, d, si) { return cellOk(ctx, cells, d, si, cells[d][si]); }

function dayValid(ctx, cells, d) {
  const { P } = ctx;
  return ctx.limit === Infinity || cells[d].reduce((t, c) => t + c.macros.kcal, 0) <= ctx.limit + 1e-9;
}

/** Calories and protein of a (generated or edited) week against the user's maximum and target:
 *  {kcal_max, protein_target_g, days: [{kcal, p, over, gap, short}], days_over, max_over, total_over,
 *  mean_gap (mean kcal below the maximum, days under it), protein_short_days, protein_short_total}.
 *  over = kcal above the maximum, gap = kcal below it, short = g below the protein target (0 when
 *  unset). */
export function weekReport(snapshot, prefs, week) {
  const P = normalizePrefs(prefs);
  const nut = weekNutrition(snapshot, prefs, week).days;
  const r1 = (x) => Math.round(x * 10) / 10;
  const days = nut.map((n) => {
    const over = P.kcal_max != null ? Math.max(0, n.kcal - P.kcal_max) : 0;
    const gap = P.kcal_max != null ? Math.max(0, P.kcal_max - n.kcal) : 0;
    const short = P.protein_target_g != null ? Math.max(0, P.protein_target_g - n.p) : 0;
    return { kcal: r1(n.kcal), p: r1(n.p), over: r1(over), gap: r1(gap), short: r1(short) };
  });
  const under = days.filter((x) => x.over <= 0);
  return {
    kcal_max: P.kcal_max, protein_target_g: P.protein_target_g, days,
    days_over: days.filter((x) => x.over > 0).length,
    max_over: Math.max(0, ...days.map((x) => x.over)),
    total_over: r1(days.reduce((t, x) => t + x.over, 0)),
    mean_gap: P.kcal_max != null && under.length ? r1(under.reduce((t, x) => t + x.gap, 0) / under.length) : null,
    protein_short_days: days.filter((x) => x.short > 0).length,
    protein_short_total: r1(days.reduce((t, x) => t + x.short, 0)),
  };
}

/** Soft score of a given week (days as returned by generateWeek); `parts` receives the breakdown. */
export function scoreDays(snapshot, prefs, season, days, seed = 1, parts = null) {
  const db = snapshot && snapshot.__indexed ? snapshot : loadSnapshot(snapshot);
  const P = normalizePrefs(prefs);
  const cand = candidates(db, P, season);
  const ctx = { db, P, seed, limit: P.kcal_max ?? Infinity, sunCache: new Map(), resCache: new Map(), bounds: {}, cap: {} };
  for (const slot of P.meals) ctx.cap[slot] = slotCap(P, slot, cand[slot].length);
  const cells = days.map((day) => P.meals.map((slot) => {
    const c = cand[slot].find((x) => x.id === day[slot].recipe);
    if (!c) throw new Error(`${day[slot].recipe} is not a candidate for ${slot}`);
    return c;
  }));
  return scoreWeek(ctx, cells, parts);
}

/** 7 day objects (Sunday..Saturday) x prefs.meals, each {recipe, variants}. Deterministic per seed. */
export function generateWeek(snapshot, prefs, season, seed = 1) {
  return generateWeekDetailed(snapshot, prefs, season, seed).days;
}

// ------------------------------------------------------------------ dish selector and user edits
const dbOf = (snapshot) => (snapshot && snapshot.__indexed ? snapshot : loadSnapshot(snapshot));
function dayIndex(day) {
  const d = typeof day === "number" ? day : DAYS.indexOf(String(day).toLowerCase());
  if (!(d >= 0 && d < 7)) throw new Error(`bad day ${day}`);
  return d;
}
/** Edit key of a cell: "<day name>.<slot>", e.g. "monday.lunch". */
export function editKey(day, slot) { return `${DAYS[dayIndex(day)]}.${slot}`; }

/** Dishes the user may put in one cell (lunch or dinner only), each as {recipe, variants, favourite,
 *  current, in_week} with the version pickVersion picks for that slot (so a spicy dish offered at a
 *  mild_dinners dinner comes as its mild version). A dish qualifies when it is of the user's cuisines,
 *  written for that slot (or lists it in also_slots), in season, not disliked, has a version for the
 *  user, and keeps until that day (same storage rule as generation). Order: prefs.favourite_dishes in
 *  their own order, then every other dish in database order. Kcal/eggs/repeats are not checked: the
 *  user decides, the nutrition shown on the plan follows the edit.
 *  `season` defaults to plan.season, then prefs.season. */
export function swapCandidates(snapshot, prefs, plan, day, slot, season = null) {
  const db = dbOf(snapshot);
  const P = normalizePrefs(prefs);
  season = season || (plan && plan.season) || prefs.season;
  if (!season) throw new Error("swapCandidates: season needed (argument, plan.season or prefs.season)");
  if (!SWAP_SLOTS.includes(slot)) return [];
  const d = dayIndex(day);
  const days = Array.isArray(plan) ? plan : (plan && plan.days) || [];
  const cur = days[d] && days[d][slot] ? days[d][slot].recipe : null;
  const inWeek = new Set();
  for (const x of days) for (const s of SWAP_SLOTS) if (x && x[s]) inWeek.add(x[s].recipe);
  const fav = P.favourite_dishes;
  const out = [];
  const push = (r, favourite) => {
    const v = cellVersion(db, P, season, r, slot);
    if (!v) return;
    // past its fridge life on that day: still offered (the user decides), flagged for a warning
    const keeps = keepsOk(r, dayOffset(d, P), P);
    out.push({ recipe: r.id, variants: v.variants, favourite, current: r.id === cur, in_week: inWeek.has(r.id),
      fridge_warning: !keeps });
  };
  const seen = new Set();
  for (const id of fav) { const r = db.recipes[id]; if (!seen.has(id) && cellDishOk(P, season, r, slot)) { seen.add(id); push(r, true); } }
  for (const r of db.list) if (!seen.has(r.id) && cellDishOk(P, season, r, slot)) push(r, false);
  // dishes that keep come first within each group (favourites, then the rest)
  const rank = (c) => (c.favourite ? 0 : 2) + (c.fridge_warning ? 1 : 0);
  return out.map((c, i) => [c, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

/** Slot rule of the selector (no version check): written for the slot (or also_slots), or a dish of
 *  a slot listed in SWAP_FROM[slot] (a breakfast in a snack slot); in season; not disliked; of the
 *  user's cuisines, an extra_recipes dish or a favourite (favourites of any cuisine are offered). */
export function cellDishOk(P, season, r, slot) {
  if (!r || !SWAP_SLOTS.includes(slot)) return false;
  const fits = r.slot === slot || r.also_slots.includes(slot);
  return (fits || (SWAP_FROM[slot] || []).includes(r.slot)) && (r.season === "all" || r.season === season)
    && (cuisineOk(P, r) || P.favourite_dishes.includes(r.id)) && !P.disliked.includes(r.id);
}

/** The version a dish takes in a slot (pickVersion for the target slot when written for it, else for its
 *  own slot: a breakfast dish in a snack slot keeps its breakfast version), or null. */
function cellVersion(db, P, season, r, slot) {
  const fits = r.slot === slot || r.also_slots.includes(slot);
  return pickVersion(r, P, fits ? slot : r.slot, season, { db });
}

/** {recipe, variants} when `recipe` may be put in a cell of `slot` (exactly the swapCandidates rule,
 *  computed for one dish: cheap enough for drag-and-drop highlighting), else null. */
export function cellAccepts(snapshot, prefs, season, recipe, slot) {
  const db = dbOf(snapshot);
  const P = normalizePrefs(prefs);
  const r = db.recipes[recipe];
  if (!cellDishOk(P, season, r, slot)) return null;
  const v = cellVersion(db, P, season, r, slot);
  return v ? { recipe: r.id, variants: v.variants } : null;
}

/** Can the dish of cell `from` be moved onto cell `to` of the (edited) week? Returns
 *  "swap" (both dishes change place: the target accepts the source dish and the source accepts the
 *  target dish, e.g. lunch <-> lunch), "place" (only the target accepts: a breakfast dropped on a snack
 *  slot; the snack can't go to breakfast, so the source cell keeps its dish) or null (not allowed:
 *  e.g. a snack onto a breakfast, a spicy lunch-only dish onto a mild dinner). from/to = {day, slot}. */
export function moveMode(snapshot, prefs, season, week, from, to) {
  const fd = dayIndex(from.day), td = dayIndex(to.day);
  if (fd === td && from.slot === to.slot) return null;
  const a = week[fd] && week[fd][from.slot], b = week[td] && week[td][to.slot];
  if (!a || !b) return null;
  if (!cellAccepts(snapshot, prefs, season, a.recipe, to.slot)) return null;
  return cellAccepts(snapshot, prefs, season, b.recipe, from.slot) ? "swap" : "place";
}

/** Move (drag-and-drop) = edits on the two cells. `plan` is the GENERATED week (edits are kept minimal:
 *  a cell that gets its generated dish back loses its edit). Returns {edits, mode} (mode as moveMode),
 *  throws when the move is not allowed. Versions are re-picked for the target slot (mild at dinner). */
export function moveEdit(snapshot, prefs, season, edits, weekKey, plan, from, to) {
  const week = applyEdits(plan, edits, weekKey);
  const mode = moveMode(snapshot, prefs, season, week, from, to);
  if (!mode) throw new Error(`can't move ${editKey(from.day, from.slot)} to ${editKey(to.day, to.slot)}`);
  const a = week[dayIndex(from.day)][from.slot], b = week[dayIndex(to.day)][to.slot];
  let out = setCell(snapshot, prefs, season, edits, weekKey, plan, to, a.recipe);
  if (mode === "swap") out = setCell(snapshot, prefs, season, out, weekKey, plan, from, b.recipe);
  return { edits: out, mode };
}

/** One cell set to a dish (version from cellAccepts); the edit is dropped when it equals the generated cell. */
export function setCell(snapshot, prefs, season, edits, weekKey, plan, cell, recipe) {
  const v = cellAccepts(snapshot, prefs, season, recipe, cell.slot);
  if (!v) throw new Error(`${recipe} is not available for ${editKey(cell.day, cell.slot)} in ${season}`);
  const g = plan[dayIndex(cell.day)] && plan[dayIndex(cell.day)][cell.slot];
  if (g && g.recipe === v.recipe && (g.variants || []).join("+") === v.variants.join("+")) return resetEdit(edits, weekKey, cell.day, cell.slot);
  const out = JSON.parse(JSON.stringify(edits || {}));
  out[weekKey] = { ...(out[weekKey] || {}), [editKey(cell.day, cell.slot)]: { recipe: v.recipe, variants: [...v.variants] } };
  return out;
}

/** Returns a new edits object with one cell set to `recipe` (its version is chosen by pickVersion for
 *  that slot: mild at dinner for mild_dinners). Throws when the slot can't be swapped or the dish is
 *  not one of swapCandidates for that cell. */
export function setEdit(snapshot, prefs, season, edits, weekKey, plan, day, slot, recipe) {
  if (!SWAP_SLOTS.includes(slot)) throw new Error(`${slot} can't be changed (only ${SWAP_SLOTS.join(" and ")})`);
  const c = swapCandidates(snapshot, prefs, plan, day, slot, season).find((x) => x.recipe === recipe);
  if (!c) throw new Error(`${recipe} is not available for ${editKey(day, slot)} in ${season}`);
  const out = JSON.parse(JSON.stringify(edits || {}));
  out[weekKey] = { ...(out[weekKey] || {}), [editKey(day, slot)]: { recipe: c.recipe, variants: [...c.variants] } };
  return out;
}

/** The week with the user's edits on top: a copy of `week` (7 days) where every edited lunch/dinner
 *  cell is replaced by the edit's {recipe, variants}. `edits` is either the whole edits object (pass
 *  weekKey) or one week's cell map. Edits on other slots or unknown days are ignored. */
export function applyEdits(week, edits, weekKey = null) {
  const cellMap = (weekKey == null ? edits : (edits || {})[weekKey]) || {};
  const out = JSON.parse(JSON.stringify(week));
  for (const [k, e] of Object.entries(cellMap)) {
    const [dn, slot] = k.split(".");
    const d = DAYS.indexOf(dn);
    if (d < 0 || !SWAP_SLOTS.includes(slot) || !out[d] || !e || !e.recipe) continue;
    out[d][slot] = { recipe: e.recipe, variants: [...(e.variants || [])] };
  }
  return out;
}

/** Fridge-life warnings of a (possibly edited) week: [{day, slot, recipe, days, keeps_days}] for every
 *  cell eaten later than its dish keeps (only user edits can produce these; generation respects keeps). */
export function fridgeWarnings(snapshot, prefs, week) {
  const db = dbOf(snapshot);
  const P = normalizePrefs(prefs);
  const out = [];
  week.forEach((day, d) => {
    for (const slot of SLOTS) {
      const m = day && day[slot];
      if (!m) continue;
      const r = db.recipes[m.recipe];
      if (r && !keepsOk(r, dayOffset(d, P), P))
        out.push({ day: DAYS[d], slot, recipe: m.recipe, days: dayOffset(d, P), keeps_days: r.keeps_days });
    }
  });
  return out;
}

/** New edits object without the edit of one cell (the cell shows the generated dish again). */
export function resetEdit(edits, weekKey, day, slot) {
  const out = JSON.parse(JSON.stringify(edits || {}));
  if (out[weekKey]) {
    delete out[weekKey][editKey(day, slot)];
    if (!Object.keys(out[weekKey]).length) delete out[weekKey];
  }
  return out;
}

/** New edits object without any edit of that week (the whole generated week again). */
export function resetWeek(edits, weekKey) {
  const out = JSON.parse(JSON.stringify(edits || {}));
  delete out[weekKey];
  return out;
}

/** Daily and average {kcal, p, c, f, fib} of a week (any day objects {slot: {recipe, variants}}). */
export function weekNutrition(snapshot, prefs, week) {
  const db = dbOf(snapshot);
  const days = week.map((day) => {
    const t = { kcal: 0, p: 0, c: 0, f: 0, fib: 0 };
    for (const slot of SLOTS) {
      const m = day[slot];
      if (!m) continue;
      const x = macros(resolve(m.recipe, m.variants || [], { glutenFree: !!prefs.gluten_free, db }).ingredients, { db });
      for (const k of Object.keys(t)) t[k] += x[k];
    }
    return t;
  });
  const avg = {};
  for (const k of ["kcal", "p", "c", "f", "fib"]) avg[k] = Math.round(days.reduce((s, x) => s + x[k], 0) / days.length * 10) / 10;
  return { days, avg };
}
