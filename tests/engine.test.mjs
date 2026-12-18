// node tests/engine.test.mjs   (no npm, no dependencies)
// (a) parity with the Python reference (tools/recipes_build.py) for every recipe and version
// (b) test_ayoub: generated week + favourites + saved edits = the hand-made plan on lunch/dinner;
//     resetEdit/resetWeek restore the generated dishes
// (c) 12 random preference sets produce weeks that satisfy every hard constraint
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(pathToFileURL(path.join(ROOT, "assets/engine/engine.js")).href);
const G = await import(pathToFileURL(path.join(ROOT, "assets/engine/generator.js")).href);
const snap = JSON.parse(fs.readFileSync(path.join(ROOT, "data/recipes.json"), "utf8"));
const db = E.loadSnapshot(snap);

let passed = 0, failed = 0;
const fails = [];
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; fails.push(`${name}: ${e.message}`); }
}
function assert(c, msg) { if (!c) throw new Error(msg); }
const near = (a, b) => Math.abs(a - b) <= 0.1 + 1e-9;

// ------------------------------------------------------------------ (a) parity
for (const m of snap.recipe_macro) {
  test(`parity ${m.recipe_id}/${m.variant_id}`, () => {
    const v = m.variant_id === "default" ? [] : [m.variant_id];
    const { ingredients, steps } = E.resolve(m.recipe_id, v);
    const x = E.macros(ingredients);
    for (const [a, b, k] of [[x.kcal, m.kcal, "kcal"], [x.p, m.protein, "protein"], [x.c, m.carbs, "carbs"],
      [x.f, m.fat, "fat"], [x.fib, m.fibre, "fibre"]]) assert(near(a, b), `${k} ${a} != ${b}`);
    const b = E.phaseMinutes(steps, "batch").main, s = E.phaseMinutes(steps, "serve").main;
    assert(near(b, m.batch_min), `batch_min ${b} != ${m.batch_min}`);
    assert(near(s, m.serve_min), `serve_min ${s} != ${m.serve_min}`);
    for (const ph of ["batch", "serve"]) {
      const sp = E.splitPhase(steps, ph);
      for (const part of [sp.main, sp.evening]) {
        if (!part.length) continue;
        const ov = E.handsOnOverlaps(E.schedule(part).items);
        assert(!ov.length, `${ph}: hands-on overlap ${JSON.stringify(ov)}`);
      }
    }
    const rec = db.recipes[m.recipe_id];
    const dietRow = m.variant_id === "default" ? rec.default_diet : rec.variants.find((z) => z.id === m.variant_id).diet;
    assert(E.dietOf(ingredients).diet === dietRow, `diet ${E.dietOf(ingredients).diet} != ${dietRow}`);
  });
}

// Full schedules (start/end/"Meanwhile") and macros of every version and diet+add-on combination,
// compared with the Python scheduler itself when python is available.
const PY = `
import json, sys
sys.path.insert(0, sys.argv[1])
import recipes_build as rb
out = []
for f in rb.cuisine_files():
    x = json.load(open(f, encoding="utf-8"))
    ING = dict(rb.load_ing()); ING.update(x.get("new_ingredients", {}))
    for r in x["recipes"]:
        vs = r.get("variants", [])
        combos = [[]] + [[v["id"]] for v in vs]
        dv = [v for v in vs if v["type"] not in rb.ADDON]
        combos += [[d["id"], a["id"]] for a in vs if a["type"] in rb.ADDON for d in dv]
        for c in combos:
            try:
                ings, steps = rb.resolve(r, c)
            except KeyError:
                continue
            out.append({"r": r["id"], "v": c, "texts": {s["id"]: [s["text"], s.get("end_text"), bool(s.get("doneness")), s.get("checks") or []] for s in steps}})
            for ph in rb.PHASES:
                eve, main = rb.split_phase(steps, ph)
                for lab, st in (("eve", eve), ("main", main)):
                    if st:
                        sc, tot = rb.schedule(st)
                        out.append({"r": r["id"], "v": c, "ph": ph, "part": lab, "total": tot, "m": rb.macros(ings, ING),
                                    "items": [[o["id"], o["start"], o["end"], o["meanwhile"]] for o in sc]})
print(json.dumps(out))
`;
const OVEN_CASE = [
  { id: "a_pre", text: "Preheat to 220.", active: 0, passive: 10, equip: "oven:220", after: [] },
  { id: "a_roast", text: "Roast.", active: 1, passive: 30, equip: "oven:220", after: ["a_pre"] },
  { id: "b_prep", text: "Prep.", active: 40, passive: 0, after: [] },
  { id: "b_pre", text: "Preheat to 180.", active: 0, passive: 10, equip: "oven:180", after: [] },
  { id: "b_bake", text: "Bake.", active: 1, passive: 25, equip: "oven:180", after: ["b_prep", "b_pre"] },
];
const PY_OVEN = `
import json, sys
sys.path.insert(0, sys.argv[1])
import recipes_build as rb
print(json.dumps([[o["id"], o["start"], o["end"], o["meanwhile"]] for o in rb.schedule(json.loads(sys.argv[2]))[0]]))
`;
// with_prev: a 3-part chain (wait 10 min between parts 2 and 3), a 2-part chain with a 2-min wait
// (cook held), and loose hands-on work that may only use the long wait when it ends in time
const CHAIN_CASE = [
  { id: "c1", text: "Fry.", active: 4, passive: 0, equip: "hob", after: [] },
  { id: "c1b", text: "Simmer.", active: 1, passive: 10, equip: "hob", after: ["c1"], with_prev: true },
  { id: "c1c", text: "Finish.", active: 2, passive: 0, equip: "hob", after: ["c1b"], with_prev: true },
  { id: "d1", text: "Whisk.", active: 2, passive: 2, after: [], with_prev: false },
  { id: "d1b", text: "Fold.", active: 3, passive: 0, after: ["d1"], with_prev: true },
  { id: "x_long", text: "Chop a lot.", active: 12, passive: 0, after: [] },
  { id: "x_short", text: "Chop.", active: 5, passive: 0, after: [] },
  { id: "x_tiny", text: "Zest.", active: 1, passive: 0, after: [] },
];
// owner rule PREHEAT_EARLY_MAX_GAP = 20: the preheat (0-10) stays early when the bake starts 19 min after it
// ends (prep 29 min), and runs just in time when that gap is 21 min (prep 31 min)
const gapCase = (prep) => [
  { id: "g_pre", text: "Preheat to 200.", active: 0, passive: 10, equip: "oven:200", after: [] },
  { id: "g_prep", text: "Prep.", active: prep, passive: 0, after: [] },
  { id: "g_bake", text: "Bake.", active: 1, passive: 10, equip: "oven:200", after: ["g_pre", "g_prep"] },
];
const GAP_CASES = { 19: gapCase(29), 21: gapCase(31) };
const pyGap = {};
let pyChain = null;
let pyOven = null;
let py = null;
for (const exe of ["python", "python3"]) {
  const r = spawnSync(exe, ["-", path.join(ROOT, "tools")], { input: PY, encoding: "utf8", maxBuffer: 64 << 20,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  if (r.status === 0) {
    py = JSON.parse(r.stdout);
    const o = spawnSync(exe, ["-", path.join(ROOT, "tools"), JSON.stringify(OVEN_CASE)], { input: PY_OVEN, encoding: "utf8",
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    if (o.status === 0) pyOven = JSON.parse(o.stdout);
    const c = spawnSync(exe, ["-", path.join(ROOT, "tools"), JSON.stringify(CHAIN_CASE)], { input: PY_OVEN, encoding: "utf8",
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    if (c.status === 0) pyChain = JSON.parse(c.stdout);
    for (const [gap, cs] of Object.entries(GAP_CASES)) {
      const g = spawnSync(exe, ["-", path.join(ROOT, "tools"), JSON.stringify(cs)], { input: PY_OVEN, encoding: "utf8",
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
      if (g.status === 0) pyGap[gap] = JSON.parse(g.stdout);
    }
    break;
  }
}
if (py) {
  for (const x of py.filter((x) => x.texts)) {
    test(`step texts + voice fields ${x.r}/${x.v.join("+") || "default"}`, () => {
      const got = Object.fromEntries(E.resolve(x.r, x.v).steps.map((s) => [s.id, [s.text, s.end_text ?? null, !!s.doneness, s.checks || []]]));
      assert(JSON.stringify(Object.keys(got).sort()) === JSON.stringify(Object.keys(x.texts).sort()), "step ids differ");
      for (const [sid, want] of Object.entries(x.texts))
        assert(JSON.stringify(got[sid]) === JSON.stringify(want), `${sid}: ${JSON.stringify(got[sid])} vs ${JSON.stringify(want)}`);
    });
  }
  for (const x of py.filter((x) => !x.texts)) {
    test(`schedule ${x.r}/${x.v.join("+") || "default"}/${x.ph}/${x.part}`, () => {
      const { ingredients, steps } = E.resolve(x.r, x.v);
      const sp = E.splitPhase(steps, x.ph);
      const s = E.schedule(x.part === "eve" ? sp.evening : sp.main);
      const got = s.items.map((o) => [o.id, o.start, o.end, o.meanwhile]);
      assert(JSON.stringify(got) === JSON.stringify(x.items), `schedule differs: ${JSON.stringify(got)} vs ${JSON.stringify(x.items)}`);
      assert(s.total === x.total, `total ${s.total} != ${x.total}`);
      const m = E.macros(ingredients);
      for (const k of ["kcal", "p", "c", "f", "fib"]) assert(m[k] === x.m[k], `${k} ${m[k]} != ${x.m[k]}`);
    });
  }
} else {
  console.log("note: python not found, full-schedule parity skipped (recipe_macro parity still ran)");
}

// one oven, one temperature at a time: no two overlapping oven intervals at different temperatures
function ovenClashes(items) {
  const ov = items.filter((o) => (o.equip || "").startsWith("oven")), bad = [];
  for (let i = 0; i < ov.length; i++) for (let j = i + 1; j < ov.length; j++) {
    const a = ov[i], b = ov[j];
    if (a.equip !== b.equip && a.start < b.end - 1e-9 && b.start < a.end - 1e-9)
      bad.push(`${a.id || a.recipe + ":" + a.step} ${a.equip} [${a.start}-${a.end}] x ${b.id || b.recipe + ":" + b.step} ${b.equip} [${b.start}-${b.end}]`);
  }
  return bad;
}
test("oven: no overlapping intervals at different temperatures (every version and combination)", () => {
  const bad = [];
  let n = 0;
  for (const r of db.list) {
    const dv = r.variants.filter((v) => !E.ADDON_TYPES.has(v.type));
    const combos = [[], ...r.variants.map((v) => [v.id]),
      ...r.variants.filter((a) => E.ADDON_TYPES.has(a.type)).flatMap((a) => dv.map((d) => [d.id, a.id]))];
    for (const c of combos) {
      let steps;
      try { steps = E.resolve(r.id, c).steps; } catch { continue; }
      for (const ph of ["batch", "serve"]) {
        const sp = E.splitPhase(steps, ph);
        for (const part of [sp.main, sp.evening]) if (part.length) {
          n++;
          for (const b of ovenClashes(E.schedule(part).items)) bad.push(`${r.id}/${c.join("+") || "default"}/${ph}: ${b}`);
        }
      }
    }
  }
  assert(n > 700, `only ${n} schedules`);
  assert(!bad.length, bad.slice(0, 5).join("; "));
});
// the old bug: a just-in-time preheat shifted onto a dish still roasting at another temperature
test("oven: a just-in-time preheat waits for a dish at another temperature (Python parity)", () => {
  const got = E.schedule(OVEN_CASE).items.map((o) => [o.id, o.start, o.end, o.meanwhile]);
  const pre = got.find((o) => o[0] === "b_pre"), roast = got.find((o) => o[0] === "a_roast");
  assert(pre[1] >= roast[2], `preheat 180 at ${pre[1]} while the 220 roast runs until ${roast[2]}`);
  assert(!ovenClashes(E.schedule(OVEN_CASE).items).length, "clash");
  if (py) {
    assert(pyOven, "python oven case did not run");
    assert(JSON.stringify(got) === JSON.stringify(pyOven), `python ${JSON.stringify(pyOven)} vs js ${JSON.stringify(got)}`);
  }
});
test("preheat early unless the bake starts > PREHEAT_EARLY_MAX_GAP min after it (19 vs 21 min, Python parity)", () => {
  assert(E.PREHEAT_EARLY_MAX_GAP === 20, `gap ${E.PREHEAT_EARLY_MAX_GAP}`);
  const want = { 19: [0, 10, 29], 21: [21, 31, 31] };
  for (const [gap, cs] of Object.entries(GAP_CASES)) {
    const got = E.schedule(cs).items.map((o) => [o.id, o.start, o.end, o.meanwhile]);
    const pre = got.find((o) => o[0] === "g_pre"), bake = got.find((o) => o[0] === "g_bake");
    assert(JSON.stringify([pre[1], pre[2], bake[1]]) === JSON.stringify(want[gap]), `gap ${gap}: preheat ${pre[1]}-${pre[2]}, bake ${bake[1]}`);
    if (py) {
      assert(pyGap[gap], `python gap ${gap} case did not run`);
      assert(JSON.stringify(got) === JSON.stringify(pyGap[gap]), `gap ${gap}: python ${JSON.stringify(pyGap[gap])} vs js ${JSON.stringify(got)}`);
    }
  }
});
// with_prev chains: each part starts when the previous part ends; no other hands-on work during a
// wait <= 2 min between parts; during a longer wait only hands-on work that is over before the next part
function chainIssues(items) {
  const by = Object.fromEntries(items.map((o) => [o.id, o])), bad = [];
  const links = Object.entries(E.chainLinks(items));
  for (const [p, q] of links) {
    const P = by[p], Q = by[q];
    if (Math.abs(Q.start - P.end) > 1e-9) bad.push(`${p}->${q}: ${q} starts at ${Q.start}, ${p} ends at ${P.end}`);
    const holdEnd = (P.passive || 0) <= E.WITH_PREV_HOLD ? P.end : P.start + (P.active || 0);
    for (const o of items) {
      if (o.id === p || o.id === q || !(o.active > 0)) continue;
      const hs = o.start, he = o.start + o.active;
      if (hs < Q.start - 1e-9 && he > P.start + 1e-9 && (hs < holdEnd - 1e-9 || he > Q.start + 1e-9))
        bad.push(`${o.id} [${hs}-${he}] inside ${p}->${q} (${P.start}-${Q.start})`);
    }
  }
  return { bad, links: links.length };
}
function guideChainIssues(plan, prefs) {
  const g = E.weekBatchGuide(plan, prefs, { withSteps: true });
  const main = E.splitPhase(g.steps, "batch").main;
  const sc = main.length ? E.schedule(main) : { items: [], total: 0 };
  assert(Math.abs(sc.total - g.total) < 1e-9, `guide total ${g.total} vs schedule ${sc.total}`);
  return chainIssues(sc.items);
}
test("with_prev: chained parts back to back, nothing inserted (every version and combination)", () => {
  const bad = [];
  let n = 0;
  for (const r of db.list) {
    const dv = r.variants.filter((v) => !E.ADDON_TYPES.has(v.type));
    const combos = [[], ...r.variants.map((v) => [v.id]),
      ...r.variants.filter((a) => E.ADDON_TYPES.has(a.type)).flatMap((a) => dv.map((d) => [d.id, a.id]))];
    for (const c of combos) {
      let steps;
      try { steps = E.resolve(r.id, c).steps; } catch { continue; }
      for (const ph of ["batch", "serve"]) {
        const sp = E.splitPhase(steps, ph);
        for (const part of [sp.main, sp.evening]) if (part.length) {
          const x = chainIssues(E.schedule(part).items);
          n += x.links;
          for (const b of x.bad) bad.push(`${r.id}/${c.join("+") || "default"}/${ph}: ${b}`);
        }
      }
    }
  }
  assert(n >= 30, `only ${n} chain links`);
  assert(!bad.length, bad.slice(0, 5).join("; "));
});
test("with_prev: every split part (<id>b after <id>, <id>c after <id>b) is chained", () => {
  const miss = [];
  for (const r of db.list) for (const c of [[], ...r.variants.map((v) => [v.id])]) {
    let steps;
    try { steps = E.resolve(r.id, c).steps; } catch { continue; }
    const ids = new Set(steps.map((s) => s.id));
    for (const s of steps) {
      const m = /^(.+?)([bc])$/.exec(s.id);
      if (!m) continue;
      const prev = m[2] === "b" ? m[1] : m[1] + "b";
      if (ids.has(prev) && (s.after || []).includes(prev) && !(s.with_prev && s.after[0] === prev))
        miss.push(`${r.id}/${c.join("+") || "default"}/${s.id}`);
    }
  }
  assert(!miss.length, `split parts without with_prev: ${miss.join(", ")}`);
});
test("with_prev: synthetic case (Python parity, long wait used, short wait held)", () => {
  const items = E.schedule(CHAIN_CASE).items;
  const got = items.map((o) => [o.id, o.start, o.end, o.meanwhile]);
  const at = Object.fromEntries(items.map((o) => [o.id, o]));
  const x = chainIssues(items);
  assert(x.links === 3 && !x.bad.length, x.bad.join("; "));
  assert(at.c1b.start === 4 && at.c1c.start === 15, `chain c1 at ${at.c1b.start}/${at.c1c.start}`);
  assert(at.d1.start === 5 && at.d1b.end <= at.c1c.start, `d1 chain should run in the 10-min wait: ${at.d1.start}-${at.d1b.end}`);
  assert(at.x_tiny.start === 12, `x_tiny at ${at.x_tiny.start} (the 2-min wait of d1 holds the cook)`);
  assert(at.x_long.start >= 17, `x_long at ${at.x_long.start} does not fit before c1c`);
  assert(!E.handsOnOverlaps(items).length, "hands-on overlap");
  if (py) {
    assert(pyChain, "python chain case did not run");
    assert(JSON.stringify(got) === JSON.stringify(pyChain), `python ${JSON.stringify(pyChain)} vs js ${JSON.stringify(got)}`);
  }
});
// a week full of split dishes (merged Sunday guide: shared steps, sqrt servings scaling)
const CHAIN_WEEK = (() => {
  const L = ["us_chili", "ar_mahshi_cabbage", "cn_beef_daikon", "in_biryani", "fr_gratin_poireaux_haricots", "us_jambalaya", "ar_baba_ghanouj_bowl"];
  const D = ["cn_kung_pao", "us_pot_pie", "in_tandoori_skewers", "us_chili", "in_biryani", "cn_beef_daikon", "ar_mahshi_cabbage"];
  return L.map((l, i) => ({ lunch: { recipe: l, variants: [] }, dinner: { recipe: D[i], variants: i % 2 ? ["vg"] : [] } }));
})();
test("with_prev: merged Sunday guide of a week of split dishes keeps every chain together", () => {
  const plan = CHAIN_WEEK.map((d) => Object.fromEntries(Object.entries(d).map(([k, m]) => {
    const r = db.recipes[m.recipe];
    return [k, { recipe: m.recipe, variants: m.variants.filter((v) => r.variants.some((x) => x.id === v)) }];
  })));
  const x = guideChainIssues(plan, {});
  assert(x.links >= 8, `only ${x.links} chains in the guide`);
  assert(!x.bad.length, x.bad.slice(0, 5).join("; "));
});

// gluten-free: every gluten ingredient is replaced by its gf_alt
test("gluten-free resolve", () => {
  let n = 0;
  for (const r of db.list) {
    const { ingredients } = E.resolve(r.id, [], { glutenFree: true });
    for (const [i] of ingredients) assert(!db.ing[i].flags.includes("gluten"), `${r.id}: ${i} still gluten`);
    n++;
  }
  assert(n === db.list.length, "count");
});

// ------------------------------------------------------------------ (b) test_ayoub
// His week = generated week (no pins) + favourites + saved edits. favourite_dishes = every dish of
// expected_plan missing from the generated week; edits = for each lunch/dinner cell where the generated
// dish differs from expected_plan, the expected dish (when it is a valid swap for that cell). Both are
// stored in test_ayoub.json; `node tests/engine.test.mjs --update-ayoub` rewrites them after a recipe
// or generator change. All four slots can be switched (a breakfast dish may fill a snack slot, not the reverse).
const AYOUB = path.join(ROOT, "tools/recipes/test_users/test_ayoub.json");
const user = JSON.parse(fs.readFileSync(AYOUB, "utf8"));
const UP = user.preferences;
const SEASONS = ["winter", "summer"];
const same = (x, y) => x.recipe === y.recipe && (x.variants || []).join("+") === (y.variants || []).join("+");
const short = (m) => m.recipe.replace(/^tn_/, "") + (m.variants && m.variants.length ? `[${m.variants}]` : "");
const gen = {};
for (const s of SEASONS) gen[s] = G.generateWeek(snap, UP, s, user.seed ?? 1);

function deriveAyoub() {
  const favourites = [];
  for (const s of SEASONS) {
    const inGen = new Set(gen[s].flatMap((d) => UP.meals.map((sl) => d[sl].recipe)));
    for (const day of user.expected_plan[s]) for (const sl of UP.meals) {
      const id = day[sl].recipe;
      if (!inGen.has(id) && !favourites.includes(id)) favourites.push(id);
    }
  }
  const prefs = { ...UP, favourite_dishes: favourites };
  const edits = {}, blocked = [], fixed = [];
  for (const s of SEASONS) {
    user.expected_plan[s].forEach((e, d) => {
      for (const sl of UP.meals) {
        const g = gen[s][d][sl];
        if (same(g, e[sl])) continue;
        const where = `${s} ${E.DAYS[d]} ${sl}: generated ${short(g)}, expected ${short(e[sl])}`;
        if (!G.SWAP_SLOTS.includes(sl)) { fixed.push(where); continue; }
        const c = G.swapCandidates(snap, prefs, gen[s], d, sl, s).find((x) => same(x, e[sl]));
        if (!c) { blocked.push(where + " (not a valid swap)"); continue; }
        (edits[s] ||= {})[G.editKey(d, sl)] = { recipe: c.recipe, variants: c.variants };
      }
    });
  }
  return { favourites, edits, blocked, fixed };
}
const AY = deriveAyoub();
if (process.argv.includes("--update-ayoub")) {
  user.preferences.favourite_dishes = AY.favourites;
  user.edits = AY.edits;
  fs.writeFileSync(AYOUB, JSON.stringify(user, null, 1) + "\n");
  console.log(`test_ayoub.json updated: ${AY.favourites.length} favourites, ` +
    SEASONS.map((s) => `${Object.keys(AY.edits[s] || {}).length} ${s} edits`).join(", "));
}
const FAV = user.preferences.favourite_dishes || [], EDITS = user.edits || {};

test("test_ayoub has no pins, avoid list or mid-week top-up; slow_carbs on", () => {
  assert(!UP.pins && !UP.avoid && !UP.midweek_top_up, "pins/avoid/midweek_top_up still present");
  assert(UP.slow_carbs === true, "slow_carbs");
});
test("test_ayoub stored favourites and edits are up to date (else run with --update-ayoub)", () => {
  assert(JSON.stringify(FAV) === JSON.stringify(AY.favourites), `favourites ${JSON.stringify(FAV)} != derived ${JSON.stringify(AY.favourites)}`);
  assert(JSON.stringify(EDITS) === JSON.stringify(AY.edits), `edits differ from derived ${JSON.stringify(AY.edits)}`);
});
test("favourites do not change the generated week", () => {
  for (const s of SEASONS) {
    const a = G.generateWeek(snap, { ...UP, favourite_dishes: [] }, s, user.seed ?? 1);
    const b = G.generateWeek(snap, { ...UP, favourite_dishes: [...FAV].reverse() }, s, user.seed ?? 1);
    assert(JSON.stringify(a) === JSON.stringify(gen[s]) && JSON.stringify(b) === JSON.stringify(gen[s]), `${s}: depends on favourites`);
  }
});
for (const s of SEASONS) {
  const wk = gen[s], ed = EDITS[s] || {}, mine = applyEditsSafe(wk, s);
  test(`test_ayoub ${s} generated week satisfies every rule`, () => {
    const errs = G.checkWeek(db, UP, s, wk);
    assert(!errs.length, errs.join("; "));
  });
  test(`test_ayoub ${s} Sunday guide`, () => {
    const g = E.weekBatchGuide(wk, UP);
    assert(!E.handsOnOverlaps(g.timeline).length, "hands-on overlap in the Sunday timeline");
    const oc = ovenClashes(g.timeline);
    assert(!oc.length, `oven at two temperatures: ${oc.join("; ")}`);
    const ge = E.weekBatchGuide(mine, UP);
    assert(!ovenClashes(ge.timeline).length, `edited week: oven at two temperatures: ${ovenClashes(ge.timeline).join("; ")}`);
    assert(!g.warnings.length, g.warnings.join("; "));
    assert(g.total > 0 && g.timeline.every((o) => o.recipe && o.end <= g.total + 1e-9), "timeline");
    for (const [w, lab] of [[wk, "generated"], [mine, "edited"]]) {
      const x = guideChainIssues(w, UP);
      assert(!x.bad.length, `${lab} week: ${x.bad.join("; ")}`);
    }
  });
  test(`test_ayoub ${s} generated + edits = expected_plan on every swappable cell`, () => {
    const bad = [];
    user.expected_plan[s].forEach((e, d) => {
      for (const sl of G.SWAP_SLOTS) {
        const k = G.editKey(d, sl);
        if (!same(mine[d][sl], e[sl]) && !AY.blocked.some((x) => x.startsWith(`${s} ${E.DAYS[d]} ${sl}:`))) bad.push(`${k}: ${short(mine[d][sl])} != ${short(e[sl])}`);
        if (!ed[k]) assert(JSON.stringify(mine[d][sl]) === JSON.stringify(wk[d][sl]), `${k}: unedited cell changed`);
      }
      for (const sl of UP.meals) if (!G.SWAP_SLOTS.includes(sl)) assert(JSON.stringify(mine[d][sl]) === JSON.stringify(wk[d][sl]), `${s} ${sl} changed`);
    });
    assert(!bad.length, bad.join("; "));
  });
  test(`test_ayoub ${s} every edit is a swap candidate (setEdit rebuilds the same edits)`, () => {
    let rebuilt = {};
    for (const k of Object.keys(ed)) {
      const [dn, sl] = k.split(".");
      rebuilt = G.setEdit(snap, { ...UP, favourite_dishes: FAV }, s, rebuilt, s, wk, dn, sl, ed[k].recipe);
    }
    assert(JSON.stringify(rebuilt[s] || {}) === JSON.stringify(ed), "setEdit versions differ from the stored edits");
  });
  test(`test_ayoub ${s} resetEdit restores each generated dish, resetWeek the whole week`, () => {
    for (const k of Object.keys(ed)) {
      const [dn, sl] = k.split("."), d = E.DAYS.indexOf(dn);
      const after = G.applyEdits(wk, G.resetEdit(EDITS, s, dn, sl), s);
      assert(JSON.stringify(after[d][sl]) === JSON.stringify(wk[d][sl]), `${k} not restored`);
      for (const k2 of Object.keys(ed)) if (k2 !== k) {
        const [dn2, sl2] = k2.split(".");
        assert(same(after[E.DAYS.indexOf(dn2)][sl2], ed[k2]), `reset of ${k} dropped ${k2}`);
      }
    }
    const back = G.applyEdits(wk, G.resetWeek(EDITS, s), s);
    assert(JSON.stringify(back) === JSON.stringify(wk), "resetWeek did not restore the generated week");
    const other = SEASONS.find((x) => x !== s);
    assert(JSON.stringify(G.resetWeek(EDITS, s)[other]) === JSON.stringify(EDITS[other]), "resetWeek touched another week");
  });
  test(`test_ayoub ${s} dish selector: favourites first, slot rules, fridge warnings`, () => {
    const prefs = { ...UP, favourite_dishes: FAV };
    for (let d = 0; d < 7; d++) for (const sl of G.SWAP_SLOTS) {
      const cs = G.swapCandidates(snap, prefs, wk, d, sl, s);
      assert(cs.length > 0, `${E.DAYS[d]} ${sl}: no candidate`);
      const nf = cs.filter((c) => c.favourite).length;
      assert(cs.slice(0, nf).every((c) => c.favourite) && cs.slice(nf).every((c) => !c.favourite), "favourites not first");
      for (const fw of [false, true]) {   // dishes that keep come first; favourites keep their own order within each group
        const favOrder = cs.slice(0, nf).filter((c) => c.fridge_warning === fw).map((c) => c.recipe);
        assert(JSON.stringify(favOrder) === JSON.stringify(FAV.filter((f) => favOrder.includes(f))), "favourite order");
      }
      const rk = (c) => (c.favourite ? 0 : 2) + (c.fridge_warning ? 1 : 0);
      assert(cs.every((c, i) => !i || rk(cs[i - 1]) <= rk(c)), "kept dishes not before fridge-warning ones");
      assert(new Set(cs.map((c) => c.recipe)).size === cs.length, "duplicate candidate");
      for (const c of cs) {
        const r = db.recipes[c.recipe], fits = r.slot === sl || r.also_slots.includes(sl);
        assert(fits || G.SWAP_FROM[sl].includes(r.slot), `${c.recipe} (${r.slot}) offered for ${sl}`);
        assert(!(sl === "breakfast" && r.slot === "snack"), "snack offered for breakfast");
        assert(c.fridge_warning === !E.keepsOk(r, E.dayOffset(d, prefs), prefs), `${c.recipe}: fridge flag`);
        const v = E.pickVersion(r, prefs, fits ? sl : r.slot, s, { db });
        assert(v && v.variants.join("+") === c.variants.join("+"), `${c.recipe}: version is not pickVersion's`);
        assert(db.recipes[c.recipe].cuisine === "tunisian", "cuisine");
      }
      assert(cs.some((c) => c.current), "current dish missing from the selector");
    }
    // breakfast dishes may fill a snack slot; snacks never fill a breakfast slot
    const snackC = G.swapCandidates(snap, prefs, wk, 1, "snack", s).map((c) => db.recipes[c.recipe].slot);
    assert(snackC.includes("breakfast") && snackC.includes("snack"), "snack slot: breakfast and snack dishes expected");
    const bfC = G.swapCandidates(snap, prefs, wk, 1, "breakfast", s).map((c) => db.recipes[c.recipe].slot);
    assert(bfC.length && !bfC.includes("snack"), "breakfast slot: no snack dishes");
    let threw = false;
    try { G.setEdit(snap, prefs, s, {}, s, wk, 1, "breakfast", wk[1].snack.recipe); } catch { threw = true; }
    assert(threw, "setEdit put a snack in a breakfast slot");
  });
}
function applyEditsSafe(wk, s) { return G.applyEdits(wk, EDITS, s); }

// phase 3: preps merged across dishes in the Sunday guide (engine.mergePrepSteps = python merge_prep_steps)
const PY_MERGE = `
import json, sys
sys.path.insert(0, sys.argv[1])
import recipes_build as rb
out = []
for st in json.loads(sys.stdin.readline()):
    m, merges, exc = rb.merge_prep_steps(st)
    eve, main = rb.split_phase(m, "batch")
    sc, tot = rb.schedule(main) if main else ([], 0)
    out.append({"steps": [[s["id"], s["text"], s["active"], s["passive"], s.get("after", []), s.get("recipes")] for s in m],
                "items": [[o["id"], o["start"], o["end"]] for o in sc], "total": tot, "excluded": exc, "n": len(merges)})
print(json.dumps(out))
`;
{
  const GF = { ...UP, gluten_free: true };
  const cases = SEASONS.flatMap((s) => [applyEditsSafe(gen[s], s), gen[s]]);
  const raw = cases.map((w) => E.weekBatchGuide(w, GF, { withSteps: true, mergePreps: false }).steps);
  let pm = null;
  for (const exe of ["python", "python3"]) {
    const r = spawnSync(exe, ["-", path.join(ROOT, "tools")], { input: PY_MERGE.replace("sys.stdin.readline()", JSON.stringify(JSON.stringify(raw))),
      encoding: "utf8", maxBuffer: 64 << 20, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    if (r.status === 0) { pm = JSON.parse(r.stdout); break; }
  }
  test("merged Sunday guide: python merge_prep_steps = engine mergePrepSteps (test_ayoub weeks, gluten-free)", () => {
    assert(pm, "python merge case did not run");
    let merged = 0;
    cases.forEach((w, n) => {
      const g = E.weekBatchGuide(w, GF, { withSteps: true });
      const js = g.steps.map((s) => [s.id, s.text, s.active, s.passive, s.after || [], s.recipes ?? null]);
      assert(JSON.stringify(js) === JSON.stringify(pm[n].steps), `case ${n}: steps differ`);
      const sc = E.schedule(E.splitPhase(g.steps, "batch").main);
      assert(JSON.stringify(sc.items.map((o) => [o.id, o.start, o.end])) === JSON.stringify(pm[n].items), `case ${n}: schedule differs`);
      assert(g.total === pm[n].total && g.mergeExcluded === pm[n].excluded && g.merges.length === pm[n].n, `case ${n}: totals`);
      merged += g.merges.length;
    });
    assert(merged > 0, "no merge exercised");
  });
  test("test_ayoub winter Sunday guide: no swap = lentil + bulgur pots merged; gluten-free = one quinoa pot for two dishes", () => {
    const mine = applyEditsSafe(gen.winter, "winter");
    const a = E.weekBatchGuide(mine, UP, { withSteps: true }), b = E.weekBatchGuide(mine, UP, { withSteps: true, mergePreps: false });
    const ak = a.merges.map((m) => m.key).sort();
    assert(JSON.stringify(ak) === JSON.stringify(["bulgur_cook", "bulgur_cook:then", "lentil_cook", "lentil_cook:rinse", "lentil_cook:then"])
      && JSON.stringify(a.timeline) !== JSON.stringify(b.timeline), `his own week changed: ${JSON.stringify(ak)}`);
    const g = E.weekBatchGuide(mine, GF, { withSteps: true }), u = E.weekBatchGuide(mine, GF, { withSteps: true, mergePreps: false });
    assert(g.merges.filter((m) => m.key === "quinoa_cook").length === 1 && g.merges.filter((m) => m.key === "quinoa_cook:rinse").length === 1, `merges ${JSON.stringify(g.merges.map((m) => m.key))}`);
    const m = g.steps.find((s) => s.id === "prep:quinoa_cook");
    assert(m && m.recipes.length === 2 && /In one go: \d+ g quinoa \(\d+ g for .+, \d+ g for .+\)\.$/.test(m.text), m && m.text);
    assert(m.active === Math.max(...g.merges[0].parts_active) && m.passive === 15 && m.equip === "hob", "merged minutes");
    const partIds = new Set(m.merged.map((p) => `${p.recipe}:${p.step}`));
    assert(!g.steps.some((s) => partIds.has(s.id)), "a part is left");
    const rinseIds = new Set(g.steps.filter((s) => s.id === "prep:quinoa_cook:rinse").flatMap((s) => (s.merged || []).map((p) => `${p.recipe}:${p.step}`)));
    assert(g.steps.some((s) => s.id === "prep:quinoa_cook:rinse"), "the rinse pot is merged too");
    const mergedIds = new Set(g.merges.flatMap((x) => (x.merged || []).map((p) => `${p.recipe}:${p.step}`)));
    assert(!g.steps.some((s) => mergedIds.has(s.id)), "a merged part is still in the guide");
    for (const x of g.merges) assert(x.parts && x.parts.length === 2 && new Set(x.parts.map((p) => p.recipe)).size === 2, `${x.key} parts`);
    assert(g.timeline.length === u.timeline.length - g.merges.length && g.total <= u.total, `steps ${u.timeline.length}->${g.timeline.length}, ${u.total}->${g.total}`);
    assert(JSON.stringify(g.portions) === JSON.stringify(u.portions), "portions changed");
  });
}

test("test_ayoub: edited week = his plan exactly; fridge warnings only where a switch goes past fridge life", () => {
  for (const s of SEASONS) {
    const mine = G.applyEdits(gen[s], EDITS, s);
    for (let d = 0; d < 7; d++) for (const sl of UP.meals)
      assert(same(mine[d][sl], user.expected_plan[s][d][sl]), `${s} ${E.DAYS[d]} ${sl} differs`);
    assert(!G.fridgeWarnings(snap, UP, gen[s]).length, `${s}: generated week has fridge warnings`);
    const w = G.fridgeWarnings(snap, UP, mine).map((x) => `${x.day} ${x.slot} ${x.recipe}`);
    for (const x of w) {
      const [dn, sl] = x.split(" ");
      assert(EDITS[s][`${dn}.${sl}`], `${s}: warning on a cell the user did not switch: ${x}`);
    }
    console.log(`  ${s} fridge warnings: ${w.join("; ") || "none"}`);
    const back = G.applyEdits(gen[s], G.resetWeek(EDITS, s), s);
    assert(JSON.stringify(back) === JSON.stringify(gen[s]), "resetWeek");
    for (const k of Object.keys(EDITS[s] || {})) {
      const [dn, sl] = k.split("."), d = E.DAYS.indexOf(dn);
      const one = G.applyEdits(gen[s], G.resetEdit(EDITS, s, dn, sl), s);
      assert(same(one[d][sl], gen[s][d][sl]), `reset ${s} ${k}`);
    }
  }
});

test("dish selector lists favourites first in their own order, skipping unfit ones", () => {
  const favs = ["tn_markat", "no_such_dish", "tn_bsissa", "tn_tofu_broccoli", "tn_markat", "tn_lentil_courgette"];
  const cs = G.swapCandidates(snap, { ...UP, favourite_dishes: favs }, gen.winter, 3, "dinner", "winter");
  const head = cs.slice(0, 2).map((c) => c.recipe);
  assert(JSON.stringify(head) === JSON.stringify(["tn_markat", "tn_tofu_broccoli"]), `head ${head}`);
  assert(cs[0].favourite && cs[1].favourite && !cs[2].favourite, "favourite flags");
  assert(!cs.some((c) => ["tn_bsissa", "tn_lentil_courgette"].includes(c.recipe)), "breakfast / summer dish offered");
  const plain = G.swapCandidates(snap, UP, gen.winter, 3, "dinner", "winter");
  assert(JSON.stringify(plain.map((c) => c.recipe).sort()) === JSON.stringify(cs.map((c) => c.recipe).sort()), "favourites changed the set");
});

test("dinner swap gets the mild version of a spicy dish (mild_dinners)", () => {
  const prefs = { ...UP, favourite_dishes: FAV };
  let n = 0;
  for (const s of SEASONS) for (const c of G.swapCandidates(snap, prefs, gen[s], 2, "dinner", s)) {
    const r = db.recipes[c.recipe];
    if (!r.flags.includes("spicy")) continue;
    const ed = G.setEdit(snap, prefs, s, {}, "w", gen[s], 2, "dinner", c.recipe)["w"]["tuesday.dinner"];
    const mild = r.variants.find((v) => v.type === "spice");
    assert(mild && ed.variants.includes(mild.id), `${c.recipe} at dinner: ${ed.variants}`);
    assert(!E.tasteFlags(r, ed.variants).has("spicy"), `${c.recipe} still spicy`);
    const lunch = E.pickVersion(r, prefs, "lunch", s, { db });
    if (lunch) assert(!lunch.variants.includes(mild.id), `${c.recipe} mild at lunch`);
    n++;
  }
  assert(n > 0, "no spicy dinner candidate to test");
});
test("slow_carbs: breakfast cap and pasta/brick/filo vs legume scoring", () => {
  for (const s of SEASONS) {
    const on = G.candidates(db, UP, s), off = G.candidates(db, { ...UP, slow_carbs: false }, s);
    assert(on.breakfast.every((c) => c.macros.c <= G.SLOW_CARBS.breakfast_carbs_max_g + 1e-9), "breakfast over cap");
    assert(off.breakfast.length > on.breakfast.length, "cap removed nothing (bsissa expected out)");
    assert(!on.breakfast.some((c) => c.id === "tn_bsissa") && off.breakfast.some((c) => c.id === "tn_bsissa"), "bsissa");
  }
  assert(G.carbBase(db, E.resolve("tn_makarouna_broccoli", ["veg"]).ingredients).refined, "makarouna refined");
  assert(G.carbBase(db, E.resolve("tn_brik_carrot", []).ingredients).refined, "brik refined");
  assert(G.carbBase(db, E.resolve("tn_lablabi", ["veg"]).ingredients).legume, "lablabi legume");
  assert(!G.carbBase(db, E.resolve("ar_harira", []).ingredients).refined, "harira: a little pasta is not pasta-based");
  // soft preference: the score term is applied per meal (pasta/brick/filo dishes may still appear)
  for (const s of SEASONS) {
    const pOn = {}, pOff = {};
    G.scoreDays(snap, UP, s, gen[s], 1, pOn);
    G.scoreDays(snap, { ...UP, slow_carbs: false }, s, gen[s], 1, pOff);
    let want = 0;
    for (const d of gen[s]) for (const sl of UP.meals) {
      const cb = G.carbBase(db, E.resolve(d[sl].recipe, d[sl].variants).ingredients);
      want += (cb.refined ? G.W.slow_refined : 0) + (cb.legume ? G.W.slow_legume : 0);
    }
    assert(Math.abs(pOn.slow - want) < 1e-9 && pOff.slow === 0, `${s}: slow term ${pOn.slow} (want ${want}) / ${pOff.slow}`);
  }
  // other things equal (same week, one lunch swapped), a legume dish scores better than a refined one
  const lun = G.candidates(db, UP, "winter").lunch;
  const ref = lun.find((c) => c.carb.refined), leg = lun.find((c) => c.carb.legume && !c.carb.refined);
  assert(ref && leg, "need a refined and a legume winter lunch");
  const withLunch = (c) => gen.winter.map((d, i) => (i === 1 ? { ...d, lunch: { recipe: c.id, variants: [] } } : d));
  const slowOf = (prefs, c) => { const p = {}; G.scoreDays(snap, prefs, "winter", withLunch(c), 1, p); return p.slow; };
  const dOn = slowOf(UP, ref) - slowOf(UP, leg);
  assert(Math.abs(dOn - (G.W.slow_refined - G.W.slow_legume)) < 1e-9 && dOn > 0, `refined - legume slow term ${dOn}`);
  const off = { ...UP, slow_carbs: false };
  assert(slowOf(off, ref) === 0 && slowOf(off, leg) === 0, "slow term without slow_carbs");
});

// report: weeks, favourites, edits, remaining differences, nutrition (generated vs edited)
console.log("test_ayoub (generated; * = edited to the expected dish):");
for (const s of SEASONS) {
  const ed = EDITS[s] || {};
  gen[s].forEach((d, i) => console.log(`  ${s.slice(0, 1)} ${E.DAYS[i].slice(0, 3)} ` + UP.meals.map((sl) => {
    const k = G.editKey(i, sl);
    return `${sl[0]}:${short(d[sl])}` + (ed[k] ? ` *${short(ed[k])}` : "");
  }).join(" | ")));
}
console.log(`  favourites: ${FAV.join(", ")}`);
console.log(`  edits: ${SEASONS.map((s) => `${s} ${Object.keys(EDITS[s] || {}).length}`).join(", ")}; not swappable: ${AY.blocked.length}`);
console.log(`  remaining differences (${AY.fixed.length + AY.blocked.length}):\n    ` + [...AY.fixed, ...AY.blocked].join("\n    "));
for (const s of SEASONS) {
  const a = G.weekNutrition(snap, UP, gen[s]).avg, b = G.weekNutrition(snap, UP, G.applyEdits(gen[s], EDITS, s)).avg;
  const f = (x) => `${x.kcal} kcal P${x.p} C${x.c} F${x.f} fib${x.fib}`;
  const ev = G.checkWeek(db, UP, s, G.applyEdits(gen[s], EDITS, s));
  console.log(`  ${s} daily avg: generated ${f(a)} | edited ${f(b)}` + (ev.length ? ` | edited week breaks: ${ev.join("; ")}` : ""));
}

// ------------------------------------------------------------------ (c) random preference sets
// Deterministic across machines: one fixed seed per case (FUZZ_SEEDS in tools/fuzz_cases.mjs),
// drawn with a seeded mulberry32 PRNG (no Math.random), generated with a named search budget.
// Expected outcomes are recorded in tests/fixtures/fuzz_expected.json (generated once by a scratch
// script); the tests only compare against them.
const FUZZ = await import(pathToFileURL(path.join(ROOT, "tools/fuzz_cases.mjs")).href);
const SEARCH_NODE_BUDGET = FUZZ.SEARCH_NODE_BUDGET;
const fuzzExpected = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/fuzz_expected.json"), "utf8"));
// Exhaustive check that NO week keeps every day under the calorie maximum (the rules of checkWeek:
// per-slot caps, eggs, storage, never one dish twice a day; no pins). Day combos under the maximum,
// then a depth-first search over the 7 days. {decided, found, nodes}.
function noWeekUnder(prefs, season, budget = FUZZ.EXHAUSTIVE_NODE_BUDGET) {
  const P = G.normalizePrefs(prefs);
  const cand = G.candidates(db, P, season);
  const caps = Object.fromEntries(P.meals.map((s) => [s, G.slotCap(P, s, cand[s].length)]));
  const combos = [];
  const rec = (si, cur, k) => {
    if (si === P.meals.length) { combos.push([...cur]); return; }
    for (const c of cand[P.meals[si]]) {
      if (cur.some((x) => x.id === c.id) || k + c.macros.kcal > P.kcal_max + 1e-9) continue;
      cur.push(c); rec(si + 1, cur, k + c.macros.kcal); cur.pop();
    }
  };
  rec(0, [], 0);
  const uses = new Map();
  let nodes = 0, found = null;
  const dfs = (d, acc) => {
    if (++nodes > budget) return false;
    if (d === 7) { found = acc.map((cb) => cb.map((c) => c.id).join("+")).join(" / "); return true; }
    for (const cb of combos) {
      let ok = true;
      for (let si = 0; si < cb.length && ok; si++) {
        const c = cb[si];
        ok = (uses.get(si + c.id) || 0) < caps[P.meals[si]] && E.keepsOk(c.r, E.dayOffset(d, P), P);
      }
      if (!ok) continue;
      cb.forEach((c, si) => uses.set(si + c.id, (uses.get(si + c.id) || 0) + 1));
      acc.push(cb);
      if (dfs(d + 1, acc)) return true;
      acc.pop();
      cb.forEach((c, si) => uses.set(si + c.id, uses.get(si + c.id) - 1));
      if (nodes > budget) return false;
    }
    return false;
  };
  dfs(0, []);
  return { decided: !!found || nodes <= budget, found, nodes };
}

test("calorie floor: kcalFloor(meals) bounds the daily maximum (normalizePrefs raises lower values)", () => {
  const F = G.kcalFloor;
  assert(F(["breakfast", "lunch", "snack", "dinner"]) === 1450, "all four");
  assert(F(["breakfast", "lunch", "dinner"]) === 1300, "no snack");
  assert(F(["lunch", "dinner"]) === 1000, "lunch + dinner");
  assert(F(["lunch", "snack", "dinner"]) === 1150, "no breakfast");
  assert(G.CALORIE_DEFAULTS.kcal_max >= F(E.SLOTS), "1800 default above every floor");
  assert(G.normalizePrefs({ kcal_max: 1200 }).kcal_max === 1450, "stored 1200 not raised to 1450");
  assert(G.normalizePrefs({ kcal_target: 1100, meals: ["lunch", "dinner"] }).kcal_max === 1100, "legacy 1100 above the 1000 floor changed");
  assert(G.normalizePrefs({ kcal_max: 900, meals: ["lunch", "dinner"] }).kcal_max === 1000, "lunch+dinner floor");
  assert(G.normalizePrefs({ kcal_max: null }).kcal_max === null && G.normalizePrefs({}).kcal_max === null, "no maximum stays none");
  assert(G.normalizePrefs({ low_calorie: true }).kcal_max === 1800, "low_calorie default");
});
test("random preference set #2 (1577 kcal, 3 meals) is above its floor and has no week under it (exhaustive)", () => {
  const p = { cuisines: ["arabic"], diet: "vegetarian", gluten_free: true, pork: true, alcohol: true, mild_dinners: true,
    meals: ["breakfast", "lunch", "dinner"], batch_day: "sunday", protein_style: "classic", slow_carbs: false, kcal_target: 1577 };
  assert(G.normalizePrefs(p).kcal_max === 1577 && G.kcalFloor(p.meals) === 1300, "floor");
  const ex = noWeekUnder(p, "winter");
  assert(ex.decided && !ex.found, `exhaustive: ${JSON.stringify(ex)}`);
  const r = G.generateWeekDetailed(snap, p, "winter", 1);
  assert(r.over_max && r.report.days_over > 0 && r.report.max_over > 0, "least-over week not reported");
});

for (const [label, seed] of Object.entries(FUZZ.FUZZ_SEEDS)) {
  const k = Number(label.split("#")[1]) - 1;
  const { prefs, season, spec } = FUZZ.drawCase(seed, k);
  test(`random #${k + 1} ${season} ${JSON.stringify(prefs)}`, () => {
    const entry = fuzzExpected[label];
    assert(entry && entry.seed === seed, `fixture missing or mismatched for ${label}`);
    assert(JSON.stringify(spec) === JSON.stringify(entry.spec), `drawn spec drifted from the fixture for ${label}`);
    const det = G.generateWeekDetailed(snap, prefs, season, seed);
    assert(det.nodes <= SEARCH_NODE_BUDGET, `searched ${det.nodes} nodes > budget ${SEARCH_NODE_BUDGET}`);
    const rep = det.report;
    const mean_kcal = Math.round((rep.days.reduce((t, d) => t + d.kcal, 0) / 7) * 10) / 10;
    const status = det.over_max ? "no_week_fits" : "ok";
    assert(status === entry.status, `status ${status} != ${entry.status}`);
    assert(rep.kcal_max === entry.kcal_max, `kcal_max ${rep.kcal_max} != ${entry.kcal_max}`);
    assert(rep.days_over === entry.days_over, `days_over ${rep.days_over} != ${entry.days_over}`);
    assert(rep.max_over === entry.max_over, `max_over ${rep.max_over} != ${entry.max_over}`);
    assert(rep.total_over === entry.total_over, `total_over ${rep.total_over} != ${entry.total_over}`);
    assert(mean_kcal === entry.mean_kcal, `mean_kcal ${mean_kcal} != ${entry.mean_kcal}`);
    const a = det.days;
    const b = G.generateWeek(snap, prefs, season, seed);
    assert(JSON.stringify(a) === JSON.stringify(b), "not deterministic for a seed");
    assert(a.length === 7, "7 days");
    const errs = G.checkWeek(db, prefs, season, a);
    // the calorie maximum: when no week keeps every day under it, the least-over week is returned and
    // reported (never an error); the other rules must all hold
    const over = errs.filter((e) => / kcal over the \d+ kcal maximum$/.test(e));
    const other = errs.filter((e) => !over.includes(e));
    assert(!other.length, other.join("; "));
    assert(det.over_max === over.length > 0 && rep.days_over === over.length, `overshoot not reported: ${over.length} days over, report ${rep.days_over}`);
    if (over.length) {
      assert(rep.max_over > 0 && rep.max_over <= G.OVER_STEPS[G.OVER_STEPS.length - 2], `max_over ${rep.max_over}`);
      const ex = noWeekUnder(prefs, season);
      assert(ex.decided, `could not decide in ${ex.nodes} nodes whether a week under ${rep.kcal_max} kcal exists`);
      assert(!ex.found, `a week with every day under ${rep.kcal_max} kcal exists: ${ex.found}`);
      console.log(`  ${label}: no week fits ${rep.kcal_max} kcal (exhaustive, ${ex.nodes} nodes); least-over week: ${rep.days_over} days over, max +${rep.max_over} kcal`);
    }
    const g = E.weekBatchGuide(a, prefs);
    assert(!E.handsOnOverlaps(g.timeline).length && !E.handsOnOverlaps(g.evening).length, "hands-on overlap");
    assert(!ovenClashes(g.timeline).length, `oven at two temperatures: ${ovenClashes(g.timeline).join("; ")}`);
    assert(!g.warnings.length, g.warnings.join("; "));
    for (const day of a) for (const s of prefs.meals) {
      const r = db.recipes[day[s].recipe];
      assert(prefs.cuisines.includes(r.cuisine), `cuisine ${r.cuisine}`);
    }
  });
}

console.log(`${passed} passed, ${failed} failed`);
const shownFails = [...fails.filter((f) => !f.startsWith("schedule ")), ...fails.filter((f) => f.startsWith("schedule "))];
for (const f of shownFails.slice(0, 40)) console.log("FAIL " + f);
process.exit(failed ? 1 : 0);
