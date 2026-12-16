// node tests/slots.test.mjs   (no npm, no dependencies)
// {ingredient} slots + the substitution layer (docs/ingredient-steps-feasibility.md, phase 1):
// (a) golden: every version WITHOUT a swap renders byte-identical step texts / end_text / checks, dish names and
//     variant labels to the pre-slot sources (tests/fixtures/slots_head.json, generated before the slots went in)
// (b) Python parity (tools/recipes_build.resolve_full) for every version with gluten_free on, and with user
//     switches: ingredients, subs map, rendered texts, name, labels
// (c) gluten-free versions: no rendered text names a gluten ingredient, except the listed integrated-technique steps
//     and dish-identity names (tests/fixtures/gf_text_exceptions.json, see docs/gluten-free-integrated-cases.md)
// (d) slot rendering rules (literal, forms, capitalisation, variant replace -> gf chain)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(pathToFileURL(path.join(ROOT, "assets/engine/engine.js")).href);
const snap = JSON.parse(fs.readFileSync(path.join(ROOT, "data/recipes.json"), "utf8"));
const db = E.loadSnapshot(snap);
const HEAD = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/slots_head.json"), "utf8"));
const EXC = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/gf_text_exceptions.json"), "utf8"));

let passed = 0, failed = 0;
const fails = [];
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; fails.push(`${name}: ${e.message}`); }
}
function assert(c, msg) { if (!c) throw new Error(msg); }
const J = JSON.stringify;
const ADDON = ["spice", "alcohol", "pork", "other"];
const combos = (r) => {
  const out = [[]], dv = r.variants.filter((v) => !ADDON.includes(v.type));
  for (const v of r.variants) out.push([v.id]);
  for (const a of r.variants.filter((v) => ADDON.includes(v.type))) for (const d of dv) out.push([d.id, a.id]);
  return out;
};
const tryResolve = (rid, c, opts) => { try { return E.resolve(rid, c, opts); } catch (e) { return null; } };
const stepTexts = (steps) => Object.fromEntries(steps.map((s) => [s.id, [s.text, s.end_text ?? null, (s.checks || []).map((k) => k.text)]]));

// ------------------------------------------------------------------ (a) golden: no swap = HEAD texts
let goldenVersions = 0;
for (const r of db.list) {
  const fx = HEAD[r.id];
  test(`golden name/labels ${r.id}`, () => {
    assert(fx, "recipe missing from the fixture");
    assert(r.name === fx.name, `name ${J(r.name)} != ${J(fx.name)}`);
    for (const v of r.variants) assert(v.label === fx.labels[v.id], `label ${v.id} ${J(v.label)} != ${J(fx.labels[v.id])}`);
  });
  for (const c of combos(r)) {
    const key = c.join("+") || "default";
    const res = tryResolve(r.id, c);
    if (!res) continue;
    goldenVersions++;
    test(`golden ${r.id}/${key}`, () => {
      const want = fx.v[key];
      assert(want, "version missing from the fixture");
      const got = stepTexts(res.steps);
      assert(J(Object.keys(got).sort()) === J(Object.keys(want).sort()), "step ids differ");
      for (const sid of Object.keys(want)) assert(J(got[sid]) === J(want[sid]), `${sid}: ${J(got[sid])} vs ${J(want[sid])}`);
      assert(res.name === fx.name, `name ${res.name}`);
      for (const v of c) assert(res.labels[v] === fx.labels[v], `label ${v}: ${res.labels[v]}`);
    });
  }
}

// ------------------------------------------------------------------ (b) Python parity (gluten-free, switches)
const SWITCHES = { bulgur: "couscous", soy_sauce: "tamari", chickpea: "chickpea_dry" };
const PY = `
import json, sys
sys.path.insert(0, sys.argv[1])
import recipes_build as rb
sw = json.loads(sys.argv[2])
out = []
for f in rb.cuisine_files():
    x = json.load(open(f, encoding="utf-8"))
    for r in x["recipes"]:
        vs = r.get("variants", [])
        combos = [[]] + [[v["id"]] for v in vs]
        dv = [v for v in vs if v["type"] not in rb.ADDON]
        combos += [[d["id"], a["id"]] for a in vs if a["type"] in rb.ADDON for d in dv]
        for c in combos:
            for mode in ("gf", "sw", "sw+gf"):
                try:
                    v = rb.resolve_full(r, c, gluten_free="gf" in mode, switches=sw if "sw" in mode else None)
                except KeyError:
                    continue
                out.append({"r": r["id"], "v": c, "mode": mode, "ings": v["ings"], "subs": v["subs"], "name": v["name"],
                            "labels": v["labels"],
                            "texts": {s["id"]: [s["text"], s.get("end_text"), [k["text"] for k in s.get("checks") or []]] for s in v["steps"]}})
print(json.dumps(out))
`;
let py = null;
for (const exe of ["python", "python3"]) {
  const r = spawnSync(exe, ["-", path.join(ROOT, "tools"), J(SWITCHES)], { input: PY, encoding: "utf8", maxBuffer: 256 << 20,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  if (r.status === 0) { py = JSON.parse(r.stdout); break; }
}
if (py) {
  for (const x of py) {
    test(`python parity ${x.mode} ${x.r}/${x.v.join("+") || "default"}`, () => {
      const res = E.resolve(x.r, x.v, { glutenFree: x.mode.includes("gf"), switches: x.mode.includes("sw") ? SWITCHES : undefined });
      assert(J(res.ingredients) === J(x.ings), `ingredients ${J(res.ingredients)} vs ${J(x.ings)}`);
      assert(J(Object.entries(res.subs).sort()) === J(Object.entries(x.subs).sort()), `subs ${J(res.subs)} vs ${J(x.subs)}`);
      assert(res.name === x.name, `name ${J(res.name)} vs ${J(x.name)}`);
      assert(J(res.labels) === J(x.labels), `labels ${J(res.labels)} vs ${J(x.labels)}`);
      const got = stepTexts(res.steps);
      for (const sid of Object.keys(x.texts)) assert(J(got[sid]) === J(x.texts[sid]), `${sid}: ${J(got[sid])} vs ${J(x.texts[sid])}`);
      assert(Object.keys(got).length === Object.keys(x.texts).length, "step count");
    });
  }
} else {
  console.log("note: python not found, gluten-free/switch parity skipped");
}

// ------------------------------------------------------------------ (c) gluten-free texts are clean
// words naming a gluten ingredient (checked for the gluten ingredients the version contains before the swap)
const GLW = { bulgur: "bulgur", couscous: "couscous(?! vegetables)", farro: "farro|farrotto", freekeh: "frik|freekeh",
  pasta: "pasta|spaghetti|macaroni|tagliatelle|lasagne|vermicelli|makarouna", bread: "bread|breadcrumbs",
  pita: "pitas?", brick: "brick|briks?|malsouka", filo: "filo", soy_sauce: "soy sauce", wheat_noodles: "noodles?",
  tortilla: "tortillas?", flour: "flour", oats: "oats", granola: "granola", doubanjiang: "doubanjiang|chilli bean paste",
  black_bean_sauce: "black-bean sauce", shaoxing: "shaoxing", wonton_wrapper: "wonton wrappers?|wrappers?",
  bsissa_flour: "bsissa", gnocchi: "gnocchi", fish_balls: "fish balls?", veg_sausage: "veggie sausages?", seitan: "seitan" };
// nouns of the gluten-free substitutes ("gluten-free bread", "rice flour"...) are masked before the scan
const ALTS = new Set(Object.values(db.ing).filter((x) => x.flags.includes("gluten") && x.gf_alt).map((x) => x.gf_alt));
const SUBN = [...new Set([...ALTS].flatMap((i) => Object.values((db.nouns.en || {})[i] || {})))].sort((a, b) => b.length - a.length);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const seen = new Set();
let gfVersions = 0, gfTexts = 0, gfChanged = 0;
for (const r of db.list) {
  for (const c of combos(r)) {
    const plain = tryResolve(r.id, c);
    if (!plain) continue;
    const gl = [...new Set(plain.ingredients.map(([i]) => i).filter((i) => db.ing[i].flags.includes("gluten") && db.ing[i].gf_alt))];
    if (!gl.length) continue;
    gfVersions++;
    const key = c.join("+") || "default";
    test(`gluten-free texts ${r.id}/${key}`, () => {
      const g = E.resolve(r.id, c, { glutenFree: true });
      const items = [["name", g.name, plain.name], ...c.map((v) => [`label.${v}`, g.labels[v], plain.labels[v]])];
      g.steps.forEach((s, n) => {
        const p = plain.steps[n];
        items.push([s.id, s.text, p.text]);
        if (s.end_text) items.push([s.id, s.end_text, p.end_text]);
        (s.checks || []).forEach((k, m) => items.push([s.id, k.text, p.checks[m].text]));
      });
      const bad = [];
      for (const [where, txt, before] of items) {
        gfTexts++;
        if (txt !== before) gfChanged++;
        assert(!/[{}]/.test(txt), `${where}: unrendered slot in ${J(txt)}`);
        let m = txt;
        for (const sn of SUBN) m = m.replace(new RegExp(esc(sn), "gi"), " ");
        for (const i of gl) {
          if (!new RegExp(`(?<![\\w-])(?:${GLW[i] || i})(?![\\w-])`, "i").test(m)) continue;
          const k = `${r.id}|${where}|${i}`;
          if (EXC[k]) seen.add(k); else bad.push(`${where} [${i}] ${txt}`);
        }
      }
      assert(!bad.length, `gluten word left: ${bad.join(" || ")}`);
    });
  }
}
test("gluten-free exception list is current (every listed case still occurs)", () => {
  const stale = Object.keys(EXC).filter((k) => !seen.has(k));
  assert(!stale.length, `fixed or gone, remove from tests/fixtures/gf_text_exceptions.json: ${stale.join(", ")}`);
});

// ------------------------------------------------------------------ (d) rendering rules
test("slot rendering rules", () => {
  const noun = (i, f) => E.nounOf(db, i, f);
  const R = (t, subs) => E.renderSlots(t, subs, noun);
  assert(R("Cook the {bulgur}.", {}) === "Cook the bulgur.", "plain noun");
  assert(R("Cook the {bulgur}.", { bulgur: "quinoa" }) === "Cook the quinoa.", "swapped noun");
  assert(R("{bulgur|Bulgur}, mince", { bulgur: "quinoa" }) === "Quinoa, mince", "capitalised like the literal");
  assert(R("{bulgur|Bulgur}, mince", {}) === "Bulgur, mince", "literal kept when not swapped");
  assert(R("Pour in the {shaoxing|Shaoxing wine}.", { shaoxing: "dry_sherry" }) === "Pour in the dry sherry.", "proper noun literal: no capital");
  assert(R("Cook the {pasta.spaghetti|spaghetti}.", { pasta: "gf_pasta" }) === "Cook the gluten-free spaghetti.", "form");
  assert(R("Fill the {tortilla.pl|tortillas}.", { tortilla: "corn_tortilla" }) === "Fill the corn tortillas.", "plural");
  assert(R("the {bread.crumbs|breadcrumbs}", { bread: "tofu" }) === "the tofu", "missing form falls back to sg");
  assert(R("no slot here", { bulgur: "quinoa" }) === "no slot here", "untouched");
});
test("substitution chain: variant replace, switch, then gluten-free", () => {
  const r = { id: "t_chain", name: "{bulgur|Bulgur} bowl", ingredients: [["bulgur", 60], ["soy_sauce", 5]],
    steps: [{ id: "s1", phase: "serve", text: "Mix the {bulgur} with the {soy_sauce}.", active: 2, passive: 0, after: [] }],
    variants: [{ id: "v", type: "other", label: "With {couscous}", replace: { bulgur: [["couscous", 60]] } }] };
  r.name_tpl = r.name; r.variants[0].label_tpl = r.variants[0].label;
  const x = E.resolve(r, ["v"], { db, glutenFree: true });
  assert(J(x.subs) === J({ bulgur: "quinoa", couscous: "quinoa", soy_sauce: "tamari" }), `subs ${J(x.subs)}`);
  assert(x.steps[0].text === "Mix the quinoa with the tamari.", x.steps[0].text);
  assert(x.name === "Quinoa bowl" && x.labels.v === "With quinoa", `${x.name} / ${x.labels.v}`);
  const y = E.resolve(r, [], { db, switches: { bulgur: "freekeh" }, glutenFree: true });
  assert(J(y.subs) === J({ bulgur: "quinoa", freekeh: "quinoa", soy_sauce: "tamari" }), `switch then gf ${J(y.subs)}`);
  const z = E.resolve(r, [], { db, switches: { bulgur: "freekeh" } });
  assert(z.steps[0].text === "Mix the frik with the soy sauce.", z.steps[0].text);
});
test("every ingredient has an English sentence noun", () => {
  const miss = Object.keys(db.ing).filter((i) => !((db.nouns.en || {})[i] || {}).sg);
  assert(!miss.length, miss.join(", "));
});

console.log(`golden: ${goldenVersions} versions without a swap identical to the pre-slot texts`);
console.log(`gluten-free: ${gfVersions} versions, ${gfTexts} texts scanned, ${gfChanged} renamed; exceptions still open: ${seen.size} ` +
  `(${Object.values(EXC).filter((x) => x.kind === "integrated-technique").length} integrated-technique, ` +
  `${Object.values(EXC).filter((x) => x.kind === "dish-name").length} dish names)`);
for (const f of fails.slice(0, 30)) console.log("FAIL", f);
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
