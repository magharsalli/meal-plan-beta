// node tests/engine.test.mjs   (no npm, no dependencies)
// (a) parity with the Python reference (tools/recipes_build.py) for every recipe and version
// (b) test_ayoub: generateWeek reproduces the hand-made plan for winter and summer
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
            for ph in rb.PHASES:
                eve, main = rb.split_phase(steps, ph)
                for lab, st in (("eve", eve), ("main", main)):
                    if st:
                        sc, tot = rb.schedule(st)
                        out.append({"r": r["id"], "v": c, "ph": ph, "part": lab, "total": tot, "m": rb.macros(ings, ING),
                                    "items": [[o["id"], o["start"], o["end"], o["meanwhile"]] for o in sc]})
print(json.dumps(out))
`;
let py = null;
for (const exe of ["python", "python3"]) {
  const r = spawnSync(exe, ["-", path.join(ROOT, "tools")], { input: PY, encoding: "utf8", maxBuffer: 64 << 20,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  if (r.status === 0) { py = JSON.parse(r.stdout); break; }
}
if (py) {
  for (const x of py) {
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
const user = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/recipes/test_users/test_ayoub.json"), "utf8"));
for (const season of ["winter", "summer"]) {
  test(`test_ayoub ${season} reproduces expected_plan`, () => {
    const days = G.generateWeek(snap, user.preferences, season, user.seed ?? 1);
    const exp = user.expected_plan[season];
    const diffs = [];
    exp.forEach((e, d) => {
      for (const slot of user.preferences.meals) {
        const g = days[d][slot];
        if (g.recipe !== e[slot].recipe || g.variants.join("+") !== e[slot].variants.join("+")) {
          diffs.push(`${E.DAYS[d]} ${slot}: got ${g.recipe}[${g.variants}] expected ${e[slot].recipe}[${e[slot].variants}]`);
        }
      }
    });
    assert(!diffs.length, `${diffs.length} differences:\n    ` + diffs.join("\n    "));
    const errs = G.checkWeek(db, user.preferences, season, days);
    assert(!errs.length, errs.join("; "));
  });
  test(`test_ayoub ${season} Sunday guide`, () => {
    const days = G.generateWeek(snap, user.preferences, season, user.seed ?? 1);
    const g = E.weekBatchGuide(days, user.preferences);
    assert(!E.handsOnOverlaps(g.timeline).length, "hands-on overlap in the Sunday timeline");
    assert(!g.warnings.length, g.warnings.join("; "));
    assert(g.total > 0 && g.timeline.every((o) => o.recipe && o.end <= g.total + 1e-9), "timeline");
  });
}

// ------------------------------------------------------------------ (c) random preference sets
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; s ^= s >>> 12; return (s >>> 0) / 4294967296; };
}
const CUISINES = snap.cuisine.map((c) => c.id);
const MEALSETS = [["breakfast", "lunch", "snack", "dinner"], ["breakfast", "lunch", "dinner"], ["lunch", "dinner"],
  ["breakfast", "lunch", "snack", "dinner"], ["lunch", "snack", "dinner"]];
for (let k = 0; k < 12; k++) {
  const R = rng(1000 + k);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const nc = 1 + Math.floor(R() * 3);
  const cuisines = [...CUISINES].sort(() => R() - 0.5).slice(0, nc).sort();
  const prefs = {
    cuisines, diet: pick(["omnivore", "pescatarian", "vegetarian", "vegan"]), gluten_free: R() < 0.3,
    pork: R() < 0.4, alcohol: R() < 0.4, mild_dinners: R() < 0.5, meals: pick(MEALSETS), batch_day: "sunday",
    eggs_per_week_max: pick([0, 4, 7, 14]), protein_style: pick(["classic", "high_protein"]),
  };
  const season = pick(["winter", "summer"]);
  // a sensible target for these meals: the average kcal of the candidates of each slot, +-3 %
  const cand = G.candidates(db, prefs, season);
  let kc = 0;
  for (const s of prefs.meals) kc += cand[s].reduce((t, c) => t + c.macros.kcal, 0) / Math.max(1, cand[s].length);
  prefs.kcal_target = Math.round(kc * (0.97 + 0.06 * R()));
  const seed = 1 + Math.floor(R() * 1000);
  test(`random #${k + 1} ${season} ${JSON.stringify(prefs)}`, () => {
    const a = G.generateWeek(snap, prefs, season, seed);
    const b = G.generateWeek(snap, prefs, season, seed);
    assert(JSON.stringify(a) === JSON.stringify(b), "not deterministic for a seed");
    assert(a.length === 7, "7 days");
    const errs = G.checkWeek(db, prefs, season, a);
    assert(!errs.length, errs.join("; "));
    const g = E.weekBatchGuide(a, prefs);
    assert(!E.handsOnOverlaps(g.timeline).length && !E.handsOnOverlaps(g.evening).length, "hands-on overlap");
    assert(!g.warnings.length, g.warnings.join("; "));
    for (const day of a) for (const s of prefs.meals) {
      const r = db.recipes[day[s].recipe];
      assert(cuisines.includes(r.cuisine), `cuisine ${r.cuisine}`);
    }
  });
}

console.log(`${passed} passed, ${failed} failed`);
for (const f of fails.slice(0, 40)) console.log("FAIL " + f);
process.exit(failed ? 1 : 0);
