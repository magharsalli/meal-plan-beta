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
//      daily kcal within +-kcal_tolerance of kcal_target, daily protein >= protein floor, a dish at
//      most max_repeats[slot] times per slot (default 2), never the same dish twice in one day,
//      weekday pins.
//   3. Soft score (lower = better), for the whole week: merged Sunday batch minutes, Sunday work
//      shared between dishes (same grain/legume/tofu cooked once), distinct fresh produce to buy,
//      meal-time cooking minutes on weekdays, repeats, the same dish on consecutive days, liked
//      dishes, daily kcal distance to target, cuisine balance, and a tiny seeded jitter that only
//      breaks ties (deterministic per seed).
//   4. Search: build the week cell by cell (day by day, slots in prefs.meals order), each cell
//      taking the candidate that gives the lowest score so far (with backtracking when a day can no
//      longer meet its kcal/protein window), then improve the whole week by hill climbing (replace
//      one meal, swap two days of one slot) until no move lowers the score.
import {
  loadSnapshot, pickVersion, eggsOf, weekBatchGuide, keepsOk, dayOffset, DAYS, SLOTS,
} from "./engine.js";

export const DEFAULTS = {
  kcal_tolerance: 0.07,
  max_repeats: { breakfast: 2, lunch: 2, dinner: 2, snack: 2 },
};
// Per-serving protein minimum every recipe version meets (tools/recipes_build.py TARGET): the default
// daily protein floor is their sum over the user's meals, so it is always reachable.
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
  kcal: 0.5,                // per % of distance between a day and kcal_target
  cuisine: 6,               // cuisine balance (variance of meals per cuisine)
  jitter: 0.5,              // seeded tie breaker
  fridge_day: 2,            // per day a batch portion waits in the fridge (frozen portions count 1)
  spacing: 5,               // per day short of spacing_days between two servings of a dish (any slot)
  spacing_days: 3,
};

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
  const kcal = p.kcal_target || 1800;
  return {
    cuisines: p.cuisines || [],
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
    kcal_target: kcal,
    kcal_tolerance: p.kcal_tolerance ?? DEFAULTS.kcal_tolerance,
    protein_min_g: p.protein_min_g ?? meals.reduce((t, s) => t + SLOT_PROTEIN_MIN[s], 0),
    eggs_per_week_max: p.eggs_per_week_max ?? 99,
    protein_style: p.protein_style || "classic",
    liked: p.liked || [],
    disliked: p.disliked || [],
    max_repeats: { ...DEFAULTS.max_repeats, ...(p.max_repeats || {}) },
    pins: p.pins || [],
  };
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
      if (P.cuisines.length && !P.cuisines.includes(r.cuisine)) continue;
      if (disliked.has(r.id)) continue;
      const v = pickVersion(r, P, slot, season, { db });
      if (!v) continue;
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
    produce, bases, serveActive, liked, steps: v.steps, ingredients: ings };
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
    consecutive: 0, repeat: 0, cuisine: 0, kcal: 0, jitter: 0, fridge: 0, spacing: 0 };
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
    const k = row.reduce((x, c) => x + c.macros.kcal, 0);
    t.kcal += W.kcal * Math.abs(k - P.kcal_target) / P.kcal_target * 100;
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
  let cnt = 0, eggs = c.eggs;
  cells.forEach((rw, dd) => rw.forEach((x, sj) => {
    if (!x || (dd === d && sj === si)) return;
    if (sj === si && x.id === c.id) cnt++;
    eggs += x.eggs;
  }));
  if (cnt + 1 > ctx.cap[slot]) return false;
  if (eggs > P.eggs_per_week_max + 1e-9) return false;
  if (!keepsOk(c.r, dayOffset(d, P), P)) return false;
  // day window reachable with the remaining empty slots
  let k = c.macros.kcal, p = c.macros.p, kmin = k, kmax = k, pmax = p;
  for (let j = 0; j < row.length; j++) {
    if (j === si) continue;
    if (row[j]) { kmin += row[j].macros.kcal; kmax += row[j].macros.kcal; pmax += row[j].macros.p; }
    else { const b = ctx.bounds[P.meals[j]]; kmin += b.kmin; kmax += b.kmax; pmax += b.pmax; }
  }
  const lo = P.kcal_target * (1 - P.kcal_tolerance), hi = P.kcal_target * (1 + P.kcal_tolerance);
  if (kmin > hi + 1e-9 || kmax < lo - 1e-9 || pmax < P.protein_min_g - 1e-9) return false;
  return true;
}

/** Full check of a finished week: returns a list of violated rules (empty = valid). */
export function checkWeek(db, prefs, season, days) {
  const P = normalizePrefs(prefs);
  const errs = [];
  if (days.length !== 7) errs.push(`expected 7 days, got ${days.length}`);
  let eggs = 0;
  const perSlot = new Map();
  const lo = P.kcal_target * (1 - P.kcal_tolerance), hi = P.kcal_target * (1 + P.kcal_tolerance);
  days.forEach((day, d) => {
    let k = 0, p = 0;
    const seen = new Set();
    for (const slot of P.meals) {
      const m = day[slot];
      if (!m) { errs.push(`${DAYS[d]} ${slot}: empty`); continue; }
      const r = db.recipes[m.recipe];
      if (!(r.season === "all" || r.season === season)) errs.push(`${DAYS[d]} ${slot}: ${r.id} out of season`);
      if (P.cuisines.length && !P.cuisines.includes(r.cuisine)) errs.push(`${DAYS[d]} ${slot}: cuisine ${r.cuisine}`);
      if (r.slot !== slot && !r.also_slots.includes(slot)) errs.push(`${DAYS[d]} ${slot}: ${r.id} is not a ${slot}`);
      const v = pickVersion(r, P, slot, season, { db });
      if (!v || v.variants.join("+") !== (m.variants || []).join("+")) errs.push(`${DAYS[d]} ${slot}: ${r.id} version ${m.variants} is not the user's version`);
      else {
        k += v.macros.kcal; p += v.macros.p; eggs += eggsOf(v.ingredients);
        if (slot === "dinner" && P.mild_dinners && v.flags.has("spicy")) errs.push(`${DAYS[d]} dinner: ${r.id} is spicy`);
      }
      if (!keepsOk(r, dayOffset(d, P), P)) errs.push(`${DAYS[d]} ${slot}: ${r.id} does not keep ${dayOffset(d, P)} days`);
      if (seen.has(r.id)) errs.push(`${DAYS[d]}: ${r.id} twice`);
      seen.add(r.id);
      const ks = slot + "|" + r.id;
      perSlot.set(ks, (perSlot.get(ks) || 0) + 1);
    }
    if (k < lo - 1e-9 || k > hi + 1e-9) errs.push(`${DAYS[d]}: ${k.toFixed(1)} kcal outside ${lo.toFixed(0)}-${hi.toFixed(0)}`);
    if (p < P.protein_min_g - 1e-9) errs.push(`${DAYS[d]}: protein ${p.toFixed(1)} < ${P.protein_min_g}`);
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

/** Generate a week and return {days, score, sunday_minutes, nodes}. */
export function generateWeekDetailed(snapshot, prefs, season, seed = 1, opts = {}) {
  const db = snapshot && snapshot.__indexed ? snapshot : loadSnapshot(snapshot);
  const P = normalizePrefs(prefs);
  const cand = candidates(db, P, season);
  const ctx = { db, P, seed, sunCache: new Map(), resCache: new Map(), bounds: {}, cap: {} };
  for (const slot of P.meals) {
    const cs = cand[slot];
    if (!cs.length) throw new Error(`no ${slot} recipe fits these preferences in ${season}`);
    ctx.cap[slot] = slotCap(P, slot, cs.length);
    ctx.bounds[slot] = { kmin: Math.min(...cs.map((c) => c.macros.kcal)), kmax: Math.max(...cs.map((c) => c.macros.kcal)),
      pmax: Math.max(...cs.map((c) => c.macros.p)) };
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
  // 1. constructive depth-first search, best-scoring candidate first
  const order = [];
  for (let d = 0; d < 7; d++) for (let si = 0; si < nS; si++) if (!pinned[d][si]) order.push([d, si]);
  let nodes = 0;
  // forward check: (1) every still-empty cell of the same day keeps >= 1 possible meal (kcal window);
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
  } else if (!dfs(0)) throw new Error(`no week satisfies the constraints (searched ${nodes} nodes)`);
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
  return { days, score: best, sunday_minutes: sundayMinutes(ctx, cells), nodes };
}

function validAt(ctx, cells, d, si) { return cellOk(ctx, cells, d, si, cells[d][si]); }

function dayValid(ctx, cells, d) {
  const { P } = ctx;
  const row = cells[d];
  const k = row.reduce((t, c) => t + c.macros.kcal, 0), p = row.reduce((t, c) => t + c.macros.p, 0);
  return k >= P.kcal_target * (1 - P.kcal_tolerance) - 1e-9 && k <= P.kcal_target * (1 + P.kcal_tolerance) + 1e-9
    && p >= P.protein_min_g - 1e-9;
}

/** Soft score of a given week (days as returned by generateWeek); `parts` receives the breakdown. */
export function scoreDays(snapshot, prefs, season, days, seed = 1, parts = null) {
  const db = snapshot && snapshot.__indexed ? snapshot : loadSnapshot(snapshot);
  const P = normalizePrefs(prefs);
  const cand = candidates(db, P, season);
  const ctx = { db, P, seed, sunCache: new Map(), resCache: new Map(), bounds: {}, cap: {} };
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
