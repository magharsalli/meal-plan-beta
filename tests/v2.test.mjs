// node tests/v2.test.mjs   (no npm, no dependencies)
// The database-driven site (assets/v2): onboarding -> prefs, low_calorie and extra_recipes in the
// generator, drag-and-drop move rules and edits, resets, shopping aggregation and partial totals,
// auth guest mode and first sign-in merge, recipe page logic, i18n keys, module syntax.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const E = await imp("assets/engine/engine.js");
const G = await imp("assets/engine/generator.js");
const C = await imp("assets/engine/cooking.js");
const SET = await imp("assets/engine/settings.js");
const ST = await imp("assets/v2/store.js");
const PR = await imp("assets/v2/profile.js");
const PL = await imp("assets/v2/plan.js");
const SH = await imp("assets/v2/shopping.js");
const AU = await imp("assets/v2/auth.js");
const RL = await imp("assets/v2/recipe-logic.js");
const MK = await imp("tools/make_v2_data.mjs");
const rd = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const raw = rd("data/recipes.json");
const db = E.loadSnapshot(raw);
const AY = rd("tools/recipes/test_users/test_ayoub.json");
const AYP = { ...AY.preferences }; delete AYP._doc;
const prices = rd("data/prices.json");

let passed = 0, failed = 0;
const fails = [];
async function test(name, fn) {
  try { await fn(); passed++; } catch (e) { failed++; fails.push(`${name}: ${e.message}`); }
}
function assert(c, msg) { if (!c) throw new Error(msg); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------ store prefix
await test("one localStorage prefix for the site, settings and cooking sessions", () => {
  assert(ST.PREFIX === "mp.", "PREFIX");
  const mem = ST.memoryStorage(), s = ST.makeStore(mem);
  s.set("profile", { a: 1 });
  assert(mem.d["mp.profile"] === '{"a":1}' && eq(s.get("profile"), { a: 1 }) && eq(s.keys("pro"), ["profile"]), "store keys");
  s.del("profile"); assert(s.get("profile", 7) === 7, "del/default");
  assert(SET.SETTINGS_KEY === ST.PREFIX + "settings", "settings key");
  assert(C.storageKey({ id: "x" }) === ST.PREFIX + "cook.x", "cook key");
  // no other hard-coded "mp." key in the site code
  for (const f of ["assets/v2", "assets/engine"].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((x) => x.endsWith(".js")).map((x) => d + "/" + x))) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && !l.includes("export const PREFIX"));
    assert(!src.some((l) => /["'`]mp\./.test(l)), `hard-coded mp. key in ${f}`);
  }
  const cook = fs.readFileSync(path.join(ROOT, "cook.html"), "utf8");
  assert(!/["'`]mp\./.test(cook), "hard-coded mp. key in cook.html");
});

// ------------------------------------------------------------------ onboarding -> prefs
await test("onboarding form -> prefs normalisation", () => {
  const p = PR.prefsFromForm({ cuisines: ["italian", "klingon", "tunisian"], diet: "none", gluten_free: "on", low_calorie: "on", pork: "on",
    mild_dinners: "on", kcal_max: "5000", protein_target_g: "", extra_recipes: ["cn_mapo_tofu", "it_minestrone", "nope"] }, db);
  assert(eq(p.cuisines, ["tunisian", "italian"]), "cuisines filtered and ordered: " + p.cuisines);
  assert(p.diet === "omnivore" && p.gluten_free && p.low_calorie && p.pork && !p.alcohol && p.mild_dinners && !p.slow_carbs, "flags");
  assert(p.kcal_max === 3500 && p.protein_target_g === null && !p.high_protein, "numbers: " + JSON.stringify(p));
  assert(!("kcal_target" in p) && !("protein_min_g" in p), "legacy fields written");
  assert(eq(p.extra_recipes, ["cn_mapo_tofu"]), "extras: unknown and selected-cuisine dishes dropped: " + p.extra_recipes);
  assert(eq(p.meals, ["breakfast", "lunch", "snack", "dinner"]), "meals default");
  // boxes ticked without numbers = the defaults (1800 kcal max, 100 g target); numbers clamp
  const v = PR.prefsFromForm({ diet: ["vegan"], low_calorie: "on", high_protein: "on", kcal_max: "", protein_target_g: "" });
  assert(v.diet === "vegan" && v.kcal_max === 1800 && v.protein_target_g === 100 && eq(v.cuisines, []), "vegan form " + JSON.stringify(v));
  const h = PR.prefsFromForm({ high_protein: "on", protein_target_g: "400", low_calorie: "", kcal_max: "1600" });
  assert(h.protein_target_g === 250 && h.kcal_max === null && !h.low_calorie, "unticked box ignores its number; protein clamp " + JSON.stringify(h));
  let threw = false;
  try { PR.prefsFromForm({ diet: ["vegan", "pescatarian"] }); } catch (e) { threw = true; }
  assert(threw, "two diets must be refused");
  assert(PR.prefsFromForm({ diet: "keto" }).diet === "omnivore", "unknown diet -> no restriction");
});

await test("calorie floor from the meals: kcalFloor, form clamp, UI clamp helper, legacy profiles raised", () => {
  const all = ["breakfast", "lunch", "snack", "dinner"];
  assert(PR.kcalFloor(all) === 1450 && PR.kcalFloor(["breakfast", "lunch", "dinner"]) === 1300, "1450 / 1300");
  assert(PR.kcalFloor(["lunch", "dinner"]) === 1000 && PR.kcalFloor(["lunch", "snack", "dinner"]) === 1150, "1000 / 1150");
  assert(eq(PR.kcalFloorParts(all), [["breakfast", 300], ["lunch", 500], ["dinner", 500], ["snack", 150]]), "parts order");
  assert(PR.KCAL_DEFAULT >= PR.kcalFloor(all), "1800 default above every floor");
  // the form never stores a maximum below the floor of its meals
  assert(PR.prefsFromForm({ low_calorie: "on", kcal_max: "1200" }).kcal_max === 1450, "form clamp 4 meals");
  assert(PR.prefsFromForm({ low_calorie: "on", kcal_max: "1200", meals: ["breakfast", "lunch", "dinner"] }).kcal_max === 1300, "form clamp 3 meals");
  assert(PR.prefsFromForm({ low_calorie: "on", kcal_max: "1100", meals: ["lunch", "dinner"] }).kcal_max === 1100, "1100 ok with lunch+dinner");
  // the page's field: raised to the floor, `below` blocks saving, empty stays empty, capped at 3500
  assert(eq(PR.clampKcalInput("1200", all), { value: 1450, floor: 1450, below: true }), "below");
  assert(eq(PR.clampKcalInput("1450", all), { value: 1450, floor: 1450, below: false }), "at floor");
  assert(eq(PR.clampKcalInput("1320", ["breakfast", "lunch", "dinner"]), { value: 1320, floor: 1300, below: false }), "3 meals");
  assert(eq(PR.clampKcalInput("", all), { value: "", floor: 1450, below: false }), "empty");
  assert(PR.clampKcalInput("9000", all).value === 3500, "upper cap");
  // unticking the snack lowers the floor; ticking it back raises a 1300 value to 1450
  assert(!PR.clampKcalInput("1300", ["breakfast", "lunch", "dinner"]).below && PR.clampKcalInput("1300", all).value === 1450, "meal change");
  // stored (legacy / remote) values below the floor are raised by normalizePrefs; formFromPrefs shows it
  assert(G.normalizePrefs({ kcal_target: 1200 }).kcal_max === 1450 && G.normalizePrefs({ kcal_max: 1250, meals: ["breakfast", "lunch", "dinner"] }).kcal_max === 1300, "normalize floor");
  assert(PR.formFromPrefs({ kcal_max: 1200 }).kcal_max === 1450, "form shows the raised value");
  // the profile page wires it: min attribute from the floor, live update on meal change, submit blocked
  const page = fs.readFileSync(path.join(ROOT, "assets/v2/page-profile.js"), "utf8");
  assert(/name="kcal_max" min="\$\{kcalFloor\(F\.meals\)\}"/.test(page) && page.includes("kIn.min = String(kcalFloor(meals()))") && page.includes("if (kc.below)"), "page wiring");
});

await test("owner profile survives form round trip (same generated week key)", () => {
  const f = PR.formFromPrefs(AYP);
  assert(f.diet === "vegetarian" && f.low_calorie && f.kcal_max === 1850 && f.high_protein && f.protein_target_g === 130, "form values " + JSON.stringify(f));
  const back = PR.prefsFromForm(f, db, { favourite_dishes: AYP.favourite_dishes });
  assert(back.kcal_max === 1850 && back.protein_target_g === 130, "numbers back");
  assert(PR.generationKey(back) === PR.generationKey(AYP), "generation key changed by the round trip");
  // defaults stay out of the advanced fields
  const d = PR.formFromPrefs({ low_calorie: true, high_protein: true });
  assert(d.low_calorie && d.high_protein && d.kcal_max === "" && d.protein_target_g === "", "defaults shown as empty fields");
});

await test("default profile file = test_ayoub (preferences + edits)", () => {
  const def = rd("data/default_profile.json");
  const want = MK.defaultProfileFrom(AY);
  assert(eq(def.preferences, want.preferences) && eq(def.edits, want.edits), "run node tools/make_v2_data.mjs");
  const st = PR.loadState(ST.makeStore(ST.memoryStorage()), def);
  assert(!st.onboarded && eq(st.edits, AY.edits) && st.profile.diet === "vegetarian" && st.seeds.winter === 1, "first visit state");
  const mem = ST.memoryStorage(), s = ST.makeStore(mem);
  PR.saveState(s, { profile: { diet: "vegan" }, edits: {}, seeds: { winter: 3 }, onboarded: true });
  const st2 = PR.loadState(s, def);
  assert(st2.onboarded && st2.profile.diet === "vegan" && st2.seeds.winter === 3 && st2.seeds.summer === 1 && eq(st2.edits, {}), "saved state wins");
});

await test("favourites toggle; favourites never change the generation key", () => {
  const a = PR.toggleFavourite(AYP, "it_minestrone");
  assert(a.favourite_dishes.includes("it_minestrone") && PR.generationKey(a) === PR.generationKey(AYP), "add");
  assert(!PR.toggleFavourite(a, "it_minestrone").favourite_dishes.includes("it_minestrone"), "remove");
});

// ------------------------------------------------------------------ calorie maximum / protein target
await test("calorie maximum and protein target: boxes, overrides, legacy fields", () => {
  const n = (p) => G.normalizePrefs(p);
  assert(n({ low_calorie: true }).kcal_max === 1800 && n({}).kcal_max === null, "'Low calorie' = 1800 kcal max; none otherwise");
  assert(n({ low_calorie: true, kcal_max: 1650 }).kcal_max === 1650, "override");
  assert(n({ kcal_target: 1780 }).kcal_max === 1780 && n({ kcal_target: 1780 }).low_calorie, "legacy kcal_target = the maximum");
  assert(n({ kcal_max: null, kcal_target: 1780 }).kcal_max === null, "kcal_max null wins over legacy");
  assert(n({ high_protein: true }).protein_target_g === 100 && n({}).protein_target_g === null, "'High protein' = 100 g target");
  assert(n({ protein_min_g: 130 }).protein_target_g === 130, "legacy protein_min_g = the target");
  const P = n({ low_calorie: true, kcal_max: 2000, high_protein: true, protein_target_g: 120 });
  assert(eq(n(P), P), "idempotent");
  assert(!("kcal_target" in P) && !("kcal_tolerance" in P) && !("protein_min_g" in P), "old fields gone");
});

await test("calorie maximum: the lightest version of the diet tier (classic style; every recipe, every slot)", () => {
  let lighter = 0;
  for (const diet of ["vegetarian", "omnivore", "pescatarian"]) for (const r of db.list) {
    const a = E.pickVersion(r, { diet }, r.slot, "winter", { db }), b = E.pickVersion(r, { diet, low_calorie: true }, r.slot, "winter", { db });
    assert(!!a === !!b, `${r.id}: availability changed`);
    if (!a) continue;
    assert(b.macros.kcal <= a.macros.kcal + 1e-9, `${r.id} ${diet}: low_calorie version heavier`);
    if (b.macros.kcal < a.macros.kcal) lighter++;
    // the high_protein style keeps the richest-in-protein version even with a maximum
    const hp = E.pickVersion(r, { diet, protein_style: "high_protein" }, r.slot, "winter", { db });
    const hpl = E.pickVersion(r, { diet, protein_style: "high_protein", low_calorie: true }, r.slot, "winter", { db });
    assert(hp.variants.join("+") === hpl.variants.join("+"), `${r.id}: high_protein version changed by the maximum`);
  }
  assert(lighter > 0, "no recipe got a lighter version");
});

await test("'Low calorie' week: every day at or under 1800 kcal, close below it (omnivore all cuisines)", () => {
  const p = { low_calorie: true };
  const r = G.generateWeekDetailed(db, p, "winter", 1);
  assert(r.kcal_max === 1800 && !r.over_max, "max " + r.kcal_max + " over " + r.over_max);
  const errs = G.checkWeek(db, p, "winter", r.days);
  assert(!errs.length, errs.join("; "));
  assert(r.report.days.every((d) => d.kcal <= 1800 + 1e-9) && r.report.mean_gap < 100, "gap " + r.report.mean_gap);
  // a maximum over a heavy normal week makes it lighter
  const plain = G.weekNutrition(db, {}, G.generateWeek(db, {}, "winter", 1)).avg.kcal;
  const low = G.generateWeekDetailed(db, { kcal_max: 1500 }, "winter", 1);
  assert(low.report.days.every((d) => d.kcal <= 1500 + 1e-9) || low.over_max, "1500 max");
  assert(G.weekNutrition(db, {}, low.days).avg.kcal < plain - 50, "1500 kcal week not lighter than the unconstrained one");
});

await test("calorie maximum no week can meet: the least-over week is returned and reported, never an error", () => {
  // two meals floor 1000: a vegan Tunisian lunch + dinner under 1000 kcal does not exist
  const p = { cuisines: ["tunisian"], diet: "vegan", meals: ["lunch", "dinner"], kcal_max: 1000, high_protein: true, protein_target_g: 250 };
  const cand = G.candidates(db, p, "winter");
  const floor = Math.min(...cand.lunch.map((c) => c.macros.kcal)) + Math.min(...cand.dinner.map((c) => c.macros.kcal));
  assert(floor > 1000, `fixture: lightest day ${floor} kcal fits 1000`);
  const r = G.generateWeekDetailed(db, p, "winter", 1);
  assert(r.over_max && r.report.days_over === 7 && r.report.max_over > 0, "overshoot not reported " + JSON.stringify(r.report));
  assert(r.report.protein_short_days === 7 && r.report.protein_short_total > 0, "protein shortfall not reported");
  const errs = G.checkWeek(db, p, "winter", r.days);
  assert(errs.every((e) => / kcal over the 1000 kcal maximum$/.test(e)), "other rule broken: " + errs.join("; "));
});

await test("owner profile: hard 1850 kcal maximum, 130 g protein target met", () => {
  for (const s of ["winter", "summer"]) {
    const r = G.generateWeekDetailed(db, AYP, s, 1);
    assert(!r.over_max && r.report.days.every((d) => d.kcal <= 1850 + 1e-9), `${s}: over the maximum`);
    assert(r.report.protein_short_days === 0, `${s}: protein short on ${r.report.protein_short_days} days`);
    assert(!G.checkWeek(db, AYP, s, r.days).length, `${s}: rules`);
  }
});

// ------------------------------------------------------------------ extra_recipes and favourites of other cuisines
const TNX = { cuisines: ["tunisian"], diet: "vegetarian", extra_recipes: ["it_minestrone", "cn_mapo_tofu"] };
await test("extra_recipes: generator candidates, valid week, selector", () => {
  const cand = G.candidates(db, TNX, "winter");
  const ids = new Set(Object.values(cand).flat().map((c) => c.id));
  assert(ids.has("it_minestrone") && ids.has("cn_mapo_tofu"), "extras are candidates");
  assert(![...ids].some((i) => !i.startsWith("tn_") && !TNX.extra_recipes.includes(i)), "only those dishes of other cuisines");
  const plain = new Set(Object.values(G.candidates(db, { ...TNX, extra_recipes: [] }, "winter")).flat().map((c) => c.id));
  assert(!plain.has("it_minestrone"), "not a candidate without extra_recipes");
  const r = G.generateWeekDetailed(db, TNX, "winter", 1);
  assert(!G.checkWeek(db, TNX, "winter", r.days).length, "extras week invalid");
  const sc = G.swapCandidates(db, TNX, r.days, 2, "dinner", "winter").map((c) => c.recipe);
  assert(sc.includes("it_minestrone") && !sc.includes("it_pasta_e_ceci"), "selector offers extras only");
});

await test("favourites of other cuisines are offered first in swaps, never generated", () => {
  const p = { ...AYP, favourite_dishes: ["it_pasta_e_ceci", "tn_markat"] };
  const gen = G.generateWeek(db, AYP, "winter", 1);
  const sc = G.swapCandidates(db, p, gen, 1, "dinner", "winter");
  assert(sc[0].recipe === "it_pasta_e_ceci" && sc[0].favourite, "foreign favourite first: " + sc.slice(0, 3).map((c) => c.recipe));
  assert(!sc.slice(2).some((c) => !c.recipe.startsWith("tn_")), "other foreign dishes not offered");
  assert(eq(G.generateWeek(db, p, "winter", 1), gen), "favourites changed generation");
  assert(G.cellAccepts(db, p, "winter", "it_pasta_e_ceci", "dinner"), "cellAccepts agrees");
  assert(!G.cellAccepts(db, AYP, "winter", "it_pasta_e_ceci", "dinner"), "not without the favourite");
});

await test("cellAccepts = swapCandidates membership and version (owner profile, every cell slot)", () => {
  const gen = G.generateWeek(db, AYP, "summer", 1);
  for (const slot of G.SWAP_SLOTS) {
    const sc = G.swapCandidates(db, AYP, gen, 3, slot, "summer");
    const m = new Map(sc.map((c) => [c.recipe, c.variants.join("+")]));
    for (const r of db.list) {
      const a = G.cellAccepts(db, AYP, "summer", r.id, slot);
      assert(!!a === m.has(r.id), `${slot} ${r.id}: cellAccepts ${!!a} vs selector ${m.has(r.id)}`);
      if (a) assert(a.variants.join("+") === m.get(r.id), `${slot} ${r.id}: version differs`);
    }
  }
});

// ------------------------------------------------------------------ drag-and-drop move rules and edits
const GEN_W = G.generateWeek(db, AYP, "winter", 1);
await test("move rules: lunch<->lunch swap, breakfast->snack place, snack->breakfast refused", () => {
  const W = GEN_W;
  let d2 = 1; while (W[d2].lunch.recipe === W[0].lunch.recipe) d2++;
  assert(G.moveMode(db, AYP, "winter", W, { day: 0, slot: "lunch" }, { day: d2, slot: "lunch" }) === "swap", "lunch swap");
  assert(G.moveMode(db, AYP, "winter", W, { day: 0, slot: "breakfast" }, { day: 3, slot: "snack" }) === "place", "breakfast -> snack");
  assert(G.moveMode(db, AYP, "winter", W, { day: 0, slot: "snack" }, { day: 3, slot: "breakfast" }) === null, "snack -> breakfast");
  assert(G.moveMode(db, AYP, "winter", W, { day: 0, slot: "lunch" }, { day: 0, slot: "lunch" }) === null, "same cell");
  // a lunch-only dish never goes to dinner
  const lunchOnly = [0, 1, 2, 3, 4, 5, 6].find((d) => { const r = db.recipes[W[d].lunch.recipe]; return !r.also_slots.includes("dinner"); });
  if (lunchOnly != null) assert(G.moveMode(db, AYP, "winter", W, { day: lunchOnly, slot: "lunch" }, { day: 2, slot: "dinner" }) === null, "lunch-only to dinner");
});

await test("a move = two edits; moving back restores the generated week (no edits left)", () => {
  const W = GEN_W;
  let d2 = 1; while (W[d2].lunch.recipe === W[0].lunch.recipe) d2++;
  const r = G.moveEdit(db, AYP, "winter", {}, "winter", W, { day: 0, slot: "lunch" }, { day: d2, slot: "lunch" });
  assert(r.mode === "swap" && Object.keys(r.edits.winter).length === 2, "two edits: " + JSON.stringify(r.edits));
  const E2 = G.applyEdits(W, r.edits, "winter");
  assert(E2[0].lunch.recipe === W[d2].lunch.recipe && E2[d2].lunch.recipe === W[0].lunch.recipe, "dishes exchanged");
  const back = G.moveEdit(db, AYP, "winter", r.edits, "winter", W, { day: d2, slot: "lunch" }, { day: 0, slot: "lunch" });
  assert(eq(back.edits, {}), "edits left after moving back: " + JSON.stringify(back.edits));
  const pl = G.moveEdit(db, AYP, "winter", {}, "winter", W, { day: 0, slot: "breakfast" }, { day: 3, slot: "snack" });
  assert(pl.mode === "place" && eq(Object.keys(pl.edits.winter), ["wednesday.snack"]), "place = one edit on the target");
  assert(G.applyEdits(W, pl.edits, "winter")[3].snack.recipe === W[0].breakfast.recipe, "breakfast copied into the snack");
  let threw = false;
  try { G.moveEdit(db, AYP, "winter", {}, "winter", W, { day: 0, slot: "snack" }, { day: 3, slot: "breakfast" }); } catch (e) { threw = true; }
  assert(threw, "refused move must throw");
});

await test("dinner moves/swaps take the mild version for mild_dinners", () => {
  const r = db.list.find((x) => x.also_slots.includes("dinner") && x.variants.some((v) => v.type === "spice") && x.cuisine === "tunisian");
  assert(r, "fixture: a lunch dish with a mild dinner version");
  const spice = r.variants.find((v) => v.type === "spice").id;
  const season = r.season === "all" ? "winter" : r.season;
  const atD = G.cellAccepts(db, AYP, season, r.id, "dinner"), atL = G.cellAccepts(db, AYP, season, r.id, "lunch");
  assert(atD && atD.variants.includes(spice) && atL && !atL.variants.includes(spice), `${r.id}: dinner ${atD && atD.variants} lunch ${atL && atL.variants}`);
  const W = G.generateWeek(db, AYP, season, 1);
  const d = [0, 1, 2, 3, 4, 5, 6].find((x) => W[x].dinner.recipe !== r.id && W[x].lunch.recipe !== r.id);
  const ed = G.setCell(db, AYP, season, {}, season, W, { day: d, slot: "dinner" }, r.id);
  const cell = G.applyEdits(W, ed, season)[d].dinner;
  assert(cell.recipe === r.id && cell.variants.includes(spice), "swap at dinner is mild");
  assert(!PL.weekWarnings(db, AYP, G.applyEdits(W, ed, season)).some((w) => w.kind === "spicy"), "no spicy warning");
});

await test("per-cell reset and whole-week reset back to the generated dishes", () => {
  const W = GEN_W, ed = AY.edits;
  const cells = Object.keys(ed.winter);
  const [dn, slot] = cells[0].split(".");
  const one = G.resetEdit(ed, "winter", dn, slot);
  assert(Object.keys(one.winter).length === cells.length - 1 && eq(G.applyEdits(W, one, "winter")[E.DAYS.indexOf(dn)][slot], W[E.DAYS.indexOf(dn)][slot]), "resetEdit");
  assert(eq(one.summer, ed.summer), "other season untouched");
  const all = G.resetWeek(ed, "winter");
  assert(!all.winter && eq(G.applyEdits(W, all, "winter"), W), "resetWeek");
  const same = G.setCell(db, AYP, "winter", ed, "winter", W, { day: E.DAYS.indexOf(dn), slot }, W[E.DAYS.indexOf(dn)][slot].recipe);
  assert(!(cells[0] in (same.winter || {})), "setting the generated dish drops the edit");
});

await test("owner's edited week: warnings after edits (fridge life) and daily nutrition", () => {
  const W = G.applyEdits(GEN_W, AY.edits, "winter");
  const ws = PL.weekWarnings(db, AYP, W);
  const got = ws.map((w) => `${w.day}.${w.slot}`).sort();
  assert(eq(got, ["friday.snack", "saturday.breakfast", "saturday.snack"]), "warnings " + got);
  assert(PL.cellStorage(db, AYP, 6, "snack", W[6].snack) === "warn" && PL.cellStorage(db, AYP, 1, "lunch", W[1].lunch) !== "warn", "cell storage");
  const n = G.weekNutrition(db, AYP, W);
  // the edited week is his plan exactly, so its nutrition is the plan's (1777.1 kcal before the
  // calorie-maximum change, which did not touch his dishes)
  const want = G.weekNutrition(db, AYP, AY.expected_plan.winter).avg.kcal;
  assert(Math.abs(n.avg.kcal - want) < 0.05 && Math.abs(n.avg.kcal - 1777.1) < 0.2, `edited avg kcal ${n.avg.kcal} (plan ${want})`);
  assert(PL.editCount(AY.edits, "winter") === Object.keys(AY.edits.winter).length, "edit count");
});

await test("moveTargets lists only allowed cells, with modes", () => {
  const t = PL.moveTargets(db, AYP, "winter", GEN_W, { day: 0, slot: "breakfast" });
  assert(t.length && t.every((x) => x.slot === "breakfast" || (x.slot === "snack" && x.mode === "place")), JSON.stringify(t.slice(0, 4)));
  const s = PL.moveTargets(db, AYP, "winter", GEN_W, { day: 0, slot: "snack" });
  assert(s.every((x) => x.slot === "snack"), "snack targets");
});

await test("generated week cache (store) and genKey", () => {
  const s = ST.makeStore(ST.memoryStorage());
  const a = PL.generatedWeek(db, AYP, "winter", 1, { store: s, builtAt: "x" });
  assert(eq(a.days, GEN_W), "same as generateWeek");
  const k = PL.genKey(AYP, "winter", 1, "x");
  assert(PL.getCache(s, k) && PL.genKey({ ...AYP, favourite_dishes: ["x"] }, "winter", 1, "x") === k, "cache key ignores favourites");
  assert(PL.genKey(AYP, "winter", 2, "x") !== k && PL.genKey(AYP, "summer", 1, "x") !== k, "seed/season in key");
  // calories never make an error: an impossible maximum gives the least-over week (cached as such)
  const over = PL.generatedWeek(db, { cuisines: ["tunisian"], diet: "vegan", kcal_max: 1200 }, "winter", 1, { store: s });
  assert(over.days && over.over_max && !over.error && over.kcal_max === 1450, "impossible maximum: " + JSON.stringify({ ...over, days: !!over.days }));
  // a real rule error (a pinned dish that does not exist) is reported and cached
  const bad = PL.generatedWeek(db, { cuisines: ["tunisian"], pins: [{ day: "monday", slot: "lunch", recipe: "no_such_dish" }] }, "winter", 1, { store: s });
  assert(!bad.days && bad.error, "error reported");
});

// ------------------------------------------------------------------ shopping
await test("shopping: weekly grams = sum of the resolved versions", () => {
  const W = G.applyEdits(GEN_W, AY.edits, "winter");
  const need = SH.weekNeed(db, AYP, W);
  let egg = 0;
  for (const day of W) for (const s of E.SLOTS) if (day[s]) for (const [i, g] of E.resolve(day[s].recipe, day[s].variants, { db }).ingredients) if (i === "egg") egg += g;
  assert(Math.abs(need.egg - egg) < 1e-9 && egg > 0, "eggs " + need.egg);
  const gf = SH.weekNeed(db, { ...AYP, gluten_free: true }, W);
  assert(!Object.keys(gf).some((i) => db.ing[i].flags.includes("gluten") && db.ing[i].gf_alt), "gluten-free swap applied");
});

await test("shopping: packs, leftovers across weeks (app.js logic), partial totals", () => {
  const src = { id: "t", label: "t", productFor: (i) => (i === "a" ? { price_eur: 2, pack_g: 1000, shelf_weeks: 3, yield_factor: 1, source: "superu" } : i === "c" ? { price_eur: 1, pack_g: 500, yield_factor: 2.5, source: "superu" } : null) };
  const sim = SH.simulateCycle({ a: 600, b: 50, c: 1000 }, src, 4);
  const a = sim.map((w) => w.find((x) => x.ing === "a").packs);
  assert(eq(a, [1, 1, 0, 1]), "packs of a over 4 weeks: " + a);   // 400 left after w1 (+400 w2 ...) shelf 3 weeks
  const c0 = sim[0].find((x) => x.ing === "c");
  assert(c0.need === 400 && c0.cooked === 1000 && c0.packs === 1, "yield factor (dry vs cooked)");
  const b0 = sim[0].find((x) => x.ing === "b");
  assert(!b0.priced && b0.cost === null && !b0.product, "unpriced item kept");
  const fakeDb = { ing: { a: { aisle: "produce" }, b: { aisle: "pantry" }, c: { aisle: "grains" } } };
  const chained = SH.chainSources([{ id: "x", label: "x", productFor: (i) => (i === "b" ? { price_eur: 3, pack_g: 100, yield_factor: 1, source: "local" } : null) }, src]);
  assert(chained.productFor("b").price_eur === 3 && chained.productFor("a").price_eur === 2 && chained.productFor("z") === null, "chainSources");
});

await test("shopping list of the owner's week with data/prices.json: priced + 'price not yet available' rows, partial total", () => {
  const W = G.applyEdits(GEN_W, AY.edits, "winter");
  const src = SH.pricesJsonSource(prices);
  assert(src.productFor("chickpea").variant === "dry", "chickpea default = dry (live site default)");
  assert(src.productFor("tofu").source === "superu", "Super U first");
  const L = SH.shoppingList(db, AYP, W, src, { weekIndex: 0 });
  const sum = L.buy.reduce((t, x) => t + x.cost, 0);
  assert(Math.abs(L.total - sum) < 1e-9 && L.total > 10, "total " + L.total);
  assert(L.items.length === Object.keys(L.need).length, "every ingredient listed");
  assert(L.unpriced.every((x) => !src.productFor(x.ing)) && L.partial === (L.unpriced.length > 0), "partial flag");
  const allNew = SH.shoppingList(db, { cuisines: ["chinese"] }, G.generateWeek(db, { cuisines: ["chinese"] }, "winter", 1), src);
  assert(allNew.partial && allNew.unpriced.length > 0, "a Chinese week has unpriced ingredients");
  assert(L.weekTotals.length === SH.CYCLE_WEEKS && L.average > 0, "cycle");
});

// ------------------------------------------------------------------ auth
await test("auth guest mode (config null): coming soon, no sync", async () => {
  const CFG = await imp("assets/v2/config.js");
  assert(eq(CFG.AUTH_PROVIDERS, ["google"]), "google only");
  assert(!/service_role|sb_secret_/.test(JSON.stringify(CFG)), "no secret key in config");
  const NULLCFG = { ...CFG, SUPABASE_URL: null, SUPABASE_ANON_KEY: null };
  assert(!AU.authConfigured(NULLCFG), "not configured");
  const a = AU.createAuth({ cfg: NULLCFG, store: ST.makeStore(ST.memoryStorage()) });
  assert(a.state.mode === "guest" && eq(a.providers(), ["google"]), "guest");
  const r = await a.signIn("google");
  assert(r.comingSoon, "sign-in says coming soon");
  assert(a.push({ profile: {}, edits: {} }) === false, "no push for guests");
  const st = await a.init(() => ({}), () => { throw new Error("applyState in guest mode"); });
  assert(st.mode === "guest", "init guest");
});

await test("auth: edits <-> rows, first sign-in merge rule", () => {
  const rows = AU.editsToRows("u1", AY.edits);
  assert(rows.length === Object.keys(AY.edits.winter).length + Object.keys(AY.edits.summer).length && rows[0].user_id === "u1", "rows");
  assert(eq(AU.rowsToEdits(rows), AY.edits), "round trip");
  const local = { profile: AYP, edits: AY.edits, seeds: { winter: 2 }, onboarded: true };
  assert(AU.mergeOnSignIn({ profile: null, edits: [] }, local).action === "upload", "empty account -> upload local");
  const pay = AU.profilePayload({ profile: { diet: "vegan", switches: { egg: "tofu" } }, seeds: { summer: 4 }, onboarded: true });
  const m = AU.mergeOnSignIn({ profile: { prefs: pay.prefs, switches: pay.switches }, edits: rows }, local);
  assert(m.action === "download" && m.state.profile.diet === "vegan" && eq(m.state.profile.switches, { egg: "tofu" }) && m.state.seeds.summer === 4 && m.state.onboarded && eq(m.state.edits, AY.edits) && !("_seeds" in m.state.profile) && !("_onboarded" in m.state.profile), "account data wins");
});

await test("auth configured (fake Supabase client): session restore uploads guest data to an empty account", async () => {
  const calls = [];
  const went = [];
  const LOC = { origin: "http://localhost:8000", pathname: "/plan.html", search: "?x=1", assign: (u) => went.push(u) };
  const q = (table) => {
    const o = { table, op: null, filters: [] };
    const api = {
      select() { o.op = "select"; return api; }, eq(k, v) { o.filters.push([k, v]); return api; },
      maybeSingle: async () => { calls.push(["select1", table]); return { data: null, error: null }; },
      upsert: async (row) => { calls.push(["upsert", table, row]); return { error: null }; },
      delete() { o.op = "delete"; return api; },
      insert: async (rows) => { calls.push(["insert", table, rows.length]); return { error: null }; },
      then(res) { calls.push([o.op, table]); return Promise.resolve({ data: [], error: null }).then(res); },
    };
    return api;
  };
  const client = { from: q, auth: { getSession: async () => ({ data: { session: { user: { id: "u9", email: "a@b.c", user_metadata: { full_name: "A" } } } } }),
    onAuthStateChange() {}, signInWithOAuth: async (o) => { calls.push(["oauth", o.provider, o.options.redirectTo]); return { error: null }; }, signOut: async () => {} } };
  const cfg = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_JS_URL: "x", AUTH_PROVIDERS: ["google"], AUTH_REDIRECT_URL: null };
  const s = ST.makeStore(ST.memoryStorage());
  const a = AU.createAuth({ cfg, store: s, loadClient: async () => ({ createClient: () => client }), location: LOC });
  const local = { profile: AYP, edits: AY.edits, seeds: {}, onboarded: true };
  await a.init(() => local, () => { throw new Error("should upload, not download"); });
  assert(a.state.mode === "signed_in" && a.state.user.id === "u9", "signed in: " + JSON.stringify(a.state));
  assert(calls.some((c) => c[0] === "upsert" && c[1] === "profile" && c[2].user_id === "u9"), "profile uploaded");
  assert(calls.some((c) => c[0] === "insert" && c[1] === "plan_edit" && c[2] === AU.editsToRows("u9", AY.edits).length), "edits uploaded");
  assert(s.get("synced_user") === "u9", "merge done once");
  assert(eq(went, ["http://localhost:8000/profile.html?welcome=1"]) && a.state.newAccount, "new account -> profile page: " + went);
  await a.signIn("google");
  assert(calls.some((c) => c[0] === "oauth" && c[1] === "google" && c[2] === "http://localhost:8000/plan.html?x=1"), "OAuth returns to the page signed in from");
});

await test("auth: returning account (profile exists) stays on its page and downloads", async () => {
  const went = [];
  const row = { prefs: { ...AYP, _seeds: {}, _onboarded: true }, updated_at: "2026-12-16" };
  const q = () => { const api = { select() { return api; }, eq() { return api; }, maybeSingle: async () => ({ data: row, error: null }),
    then(res) { return Promise.resolve({ data: [], error: null }).then(res); } }; return api; };
  const client = { from: q, auth: { getSession: async () => ({ data: { session: { user: { id: "u7" } } } }), onAuthStateChange() {} } };
  const cfg = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_JS_URL: "x", AUTH_PROVIDERS: ["google"], AUTH_REDIRECT_URL: null };
  let applied = null;
  const a = AU.createAuth({ cfg, store: ST.makeStore(ST.memoryStorage()), loadClient: async () => ({ createClient: () => client }),
    location: { origin: "http://localhost:8000", pathname: "/plan.html", assign: (u) => went.push(u) } });
  await a.init(() => ({ profile: {}, edits: {}, seeds: {} }), (st) => { applied = st; });
  assert(applied && applied.onboarded, "account data applied");
  assert(went.length === 0 && !a.state.newAccount, "no redirect for a returning account");
});

await test("schema: profile + plan_edit tables with own-rows RLS", () => {
  const sql = fs.readFileSync(path.join(ROOT, "db/schema.sql"), "utf8");
  assert(/create table if not exists profile \(\s*user_id\s+uuid primary key references auth\.users/i.test(sql), "profile table");
  assert(/alter table profile add column if not exists switches jsonb/i.test(sql), "profile.switches column");
  assert(/create table if not exists plan_edit/i.test(sql) && /primary key \(user_id, week_key, cell\)/i.test(sql), "plan_edit table");
  assert((sql.match(/auth\.uid\(\) = user_id/g) || []).length >= 2, "own rows policies");
});

await test("ingredient switch egg -> tofu reaches the generated week (persisted profile)", () => {
  const mem = ST.memoryStorage(), s = ST.makeStore(mem);
  PR.saveState(s, { profile: { ...AYP, switches: { egg: "tofu" } }, edits: {}, seeds: { winter: 1, summer: 1 }, onboarded: true });
  const st = PR.loadState(s, {});
  assert(eq(st.profile.switches, { egg: "tofu" }), "switches persisted under the profile key");
  const gen = G.generateWeekDetailed(db, st.profile, "winter", 1);
  assert(gen.days, "week generated");
  const bfs = gen.days.map((d) => d.breakfast).filter(Boolean);
  assert(bfs.length === 7, "7 breakfasts");
  for (const b of bfs) {
    const ids = E.resolve(b.recipe, b.variants || [], { db, switches: st.profile.switches }).ingredients.map(([i]) => i);
    assert(!ids.includes("egg"), `${b.recipe}: breakfast still uses egg`);
  }
  const anyTofu = bfs.some((b) => E.resolve(b.recipe, b.variants || [], { db, switches: st.profile.switches }).ingredients.some(([i]) => i === "tofu"));
  assert(anyTofu, "at least one breakfast uses tofu");
});

// ------------------------------------------------------------------ recipe page logic + browser
await test("recipe page: phases.scratch iff the version has batch steps (= cooking.scratchSteps scheduled)", () => {
  let withB = 0, without = 0;
  for (const r of db.list) {
    const sel = { variants: [], addons: [], diet: null, gluten_free: false };
    const v = RL.recipeView(db, r, sel), steps = E.resolve(r.id, []).steps;
    const hasB = steps.some((s) => s.phase === "batch");
    assert(!!v.phases.scratch === hasB && !!v.phases.batch === hasB, `${r.id}: scratch ${!!v.phases.scratch} batch steps ${hasB}`);
    if (hasB) {
      withB++;
      const { main } = E.splitPhase(C.scratchSteps(steps), "scratch");
      assert(Math.abs(v.phases.scratch.total - E.schedule(main).total) < 1e-9, `${r.id}: scratch minutes`);
    } else { without++; assert(v.phases.serve, `${r.id}: fresh-only recipe without meal-time steps`); }
  }
  assert(withB > 0 && without > 0, `fixture: ${withB} with batch steps, ${without} fresh-only`);
  // the page: one voice button per shown schedule, the Sunday steps folded without one, fresh URL params
  const page = fs.readFileSync(path.join(ROOT, "assets/v2/page-recipe.js"), "utf8");
  assert(page.includes('phaseHtml("batch", false)') && page.includes("phaseHtml(shownPhase)") && page.includes('store.get("batch", true)'), "batch toggle wiring");
  assert(page.includes("new URLSearchParams(location.search)") && !/import \{[^}]*\bqs\b[^}]*\} from "\.\/core\.js"/.test(page), "recipe page must read fresh URL params");
  // no other page reads the module-load `qs` of core.js (stale after history.replaceState)
  for (const f of fs.readdirSync(path.join(ROOT, "assets/v2")).filter((x) => /^page-.*\.js$/.test(x))) {
    const src = fs.readFileSync(path.join(ROOT, "assets/v2", f), "utf8");
    assert(!/import \{[^}]*\bqs\b[^}]*\} from "\.\/core\.js"/.test(src), `${f} imports the stale qs`);
  }
  const cook = fs.readFileSync(path.join(ROOT, "cook.html"), "utf8");
  assert(page.includes("recipeSession(r.id, sel.variants, ph") && cook.includes("recipe.html"), "voice mode in the recipe page (scratch phase too); cook.html redirects");
});

await test("recipe page: URL version, choices, scheduled phases = engine minutes", () => {
  const r = db.recipes.tn_chorba_frik;
  const ch = RL.versionChoices(db, r);
  assert(ch.diets[0].id === null && ch.diets.some((d) => d.id === "veg") && ch.addons.some((a) => a.type === "spice"), "choices");
  const s1 = RL.parseVersion(db, r, { v: "veg+mild" }, AYP, "dinner", "winter");
  assert(s1.diet === "veg" && eq(s1.addons, ["mild"]) && eq(s1.variants, ["veg", "mild"]), "url version");
  const s2 = RL.parseVersion(db, r, {}, AYP, "dinner", "winter");
  assert(eq(s2.variants, ["veg", "mild"]), "profile version at dinner: " + s2.variants);
  assert(eq(RL.parseVersion(db, r, { v: "-" }, AYP, "dinner", "winter").variants, []), "'-' = default");
  const v = RL.recipeView(db, r, s1);
  const pm = E.phaseMinutes(E.resolve(r.id, ["veg", "mild"], { db }).steps, "batch").main;
  assert(v.phases.batch && v.phases.batch.total === pm && v.phases.serve, "batch schedule");
  assert(db.list.some((x) => { const w = RL.recipeView(db, x, { variants: [], addons: [], diet: null, gluten_free: false }); return Object.values(w.phases).some((p) => p.items.some((o) => o.meanwhile)); }), "Meanwhile somewhere");
  assert(eq(v.macros, E.macros(E.resolve(r.id, ["veg", "mild"], { db }).ingredients, { db })), "macros per serving");
  const bad = RL.recipeView(db, r, { variants: ["nope"], addons: [], diet: null, gluten_free: false });
  assert(bad.error && eq(bad.variants, []), "bad combination falls back to default");
  const pork = db.list.find((x) => x.variants.some((y) => y.type === "pork"));
  const pv = pork.variants.find((y) => y.type === "pork").id;
  const veg = pork.variants.find((y) => y.type === "vegetarian" || y.type === "vegan");
  if (veg) assert(!RL.recipeView(db, pork, { variants: [veg.id], diet: veg.id, addons: [], gluten_free: false }).addonOk(pv), "pork add-on not on a meatless version");
});

await test("recipes browser filter: 168 recipes, cuisine/slot/season/diet", () => {
  assert(RL.filterRecipes(db, {}, { cuisine: "all", slot: "all", season: "all", compat: false }).length === 168, "all");
  const it = RL.filterRecipes(db, {}, { cuisine: "italian", slot: "dinner", season: "winter", compat: false });
  assert(it.length && it.every(({ r }) => r.cuisine === "italian" && (r.slot === "dinner" || r.also_slots.includes("dinner")) && r.season !== "summer"), "filters");
  const vg = RL.filterRecipes(db, { diet: "vegan" }, { cuisine: "all", slot: "all", season: "all", compat: true });
  assert(vg.length < 168 && vg.every(({ v }) => v && v.diet === "vegan"), "vegan compatible");
  assert(RL.filterRecipes(db, {}, { q: "chorba", compat: false }).every(({ r }) => /chorba/i.test(r.name)), "search");
});

// ------------------------------------------------------------------ i18n + syntax
await test("i18n: every UI key used by assets/v2 exists in en, fr and ar", () => {
  const L = { en: rd("data/i18n/en.json"), fr: rd("data/i18n/fr.json"), ar: rd("data/i18n/ar.json") };
  const keys = new Set();
  for (const f of fs.readdirSync(path.join(ROOT, "assets/v2")).filter((x) => x.endsWith(".js"))) {
    const s = fs.readFileSync(path.join(ROOT, "assets/v2", f), "utf8");
    for (const m of s.matchAll(/\bT\(\s*"([^"]+)"/g)) if (!m[1].endsWith(".") && !m[1].endsWith("_")) keys.add(m[1]);
    for (const m of s.matchAll(/\bT\(\s*[\w.]+\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"/g)) { keys.add(m[1]); keys.add(m[2]); }
  }
  const dyn = { "v2.nav.": ["home", "profile", "ingredients", "plan", "recipes", "batch", "shopping", "cook"], "v2.auth.signin.": ["google", "facebook"],
    "cuisine.": PR.CUISINES, "slot.": PR.MEALS, "day.": ["0", "1", "2", "3", "4", "5", "6"], "v2.diet.": PR.DIET_CHOICES,
    "v2.prof.": ["pork", "alcohol", "mild_dinners", "slow_carbs", "pork.help", "alcohol.help", "mild_dinners.help", "slow_carbs.help", "gluten_free", "low_calorie"],
    "v2.store.": ["fresh", "fridge", "freezer", "top_up", "warn"], "v2.plan.mode_": ["swap", "place"], "v2.rec.phase.": ["batch", "serve", "scratch"],
    "v2.batch.": ["full", "partial", "fresh"], "v2.addon.": ["spice", "alcohol", "pork", "other"], "flag.": ["spicy", "acidic", "rich"],
    "v2.recs.": ["cuisine", "slot", "season"], "v2.home.how.": ["1", "2", "3", "4", "5"], "season.": ["winter", "summer"],
    "shop.store.": ["superu", "asian", "bakery", "online"], "aisle.": ["produce", "dairy", "protein", "grains", "frozen", "pantry", "spices"], "v2.aisle.": ["meat", "fish"] };
  for (const [p, l] of Object.entries(dyn)) for (const x of l) keys.add(p + x);
  const miss = [];
  for (const k of keys) for (const lang of ["en", "fr", "ar"]) if (!L[lang][k]) miss.push(`${lang}:${k}`);
  assert(!miss.length, miss.join(", "));
  const v2 = [...keys].filter((k) => k.startsWith("v2."));
  const untranslated = v2.filter((k) => L.fr[k] === L.en[k] && L.en[k].length > 12);
  assert(untranslated.length === 0, "fr = en for " + untranslated.join(", "));
  assert(v2.every((k) => /[\u0600-\u06FF]/.test(L.ar[k]) || /^[{}\d\s+\-·–]*$/.test(L.ar[k]) || /Google|Facebook/.test(L.ar[k])), "ar text not Arabic");
});

await test("no health data in the v2 UI strings", () => {
  const L = rd("data/i18n/en.json");
  const bad = Object.entries(L).filter(([k, v]) => k.startsWith("v2.") && /reflux|diabet|weight loss|BMI|medical condition|allerg/i.test(v));
  assert(!bad.length, bad.map((x) => x[0]).join(", "));
});

await test("syntax: every module and cook.html's inline module (node --check)", () => {
  const files = ["assets/v2", "assets/engine"].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((x) => x.endsWith(".js")).map((x) => path.join(ROOT, d, x)));
  for (const f of files) {
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    assert(r.status === 0, `${f}: ${r.stderr}`);
  }
  const html = fs.readFileSync(path.join(ROOT, "cook.html"), "utf8");
  const src = html.split('<script type="module">')[1].split("</script>")[0];
  const r = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: src, encoding: "utf8" });
  assert(r.status === 0, "cook.html: " + r.stderr);
  for (const p of ["index", "profile", "ingredients", "plan", "recipes", "recipe", "batch", "shopping"]) {
    const h = fs.readFileSync(path.join(ROOT, p + ".html"), "utf8");
    const m = /src="assets\/v2\/(page-[a-z]+\.js)/.exec(h);
    assert(m && fs.existsSync(path.join(ROOT, "assets/v2", m[1])), `${p}.html module`);
    assert(!h.includes("site.json") && !h.includes("app.js"), `${p}.html still loads the old site`);
  }
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) { for (const f of fails) console.log("  FAIL " + f); process.exit(1); }
