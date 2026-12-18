// Recipe engine: variant resolution, macros, diet, step scheduler, version choice and the
// weekly Sunday batch guide. Dependency-free ES module (browser + node).
//
// Reference semantics: tools/recipes_build.py (resolve/_apply, macros, diet_of, schedule,
// split_phase, phase_minutes). Keep the two in sync: tests/engine.test.mjs checks parity
// against data/recipes.json (recipe_macro rows written by the Python builder).

export const SLOTS = ["breakfast", "lunch", "dinner", "snack"];
export const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
export const DIETS = ["vegan", "vegetarian", "pescatarian", "omnivore"];        // strictest first
const ANIMAL = ["meat", "poultry", "pork", "fish", "shellfish", "dairy", "egg", "honey"];
export const FORBID = {
  vegan: new Set(ANIMAL),
  vegetarian: new Set(["meat", "poultry", "pork", "fish", "shellfish"]),
  pescatarian: new Set(["meat", "poultry", "pork"]),
  omnivore: new Set(),
};
export const DIET_VARIANT_TYPES = new Set(["vegan", "vegetarian", "pescatarian", "meat"]);
export const ADDON_TYPES = new Set(["spice", "alcohol", "pork", "other"]);
export const CAPACITY = { hob: 4, micro: 1, oven: 1 };   // oven: one temperature at a time,
export const OVEN_TRAYS = 2;                            // up to 2 dishes at that temperature
export const EGG_GRAMS = 55;                            // one medium egg (ingredient id "egg")
export const FREEZE_FROM_OFFSET = 4;                    // day 5 counting the batch day as day 1

let CURRENT = null;

// ------------------------------------------------------------------ snapshot
/** Index the snapshot written by tools/supabase_sync.py --snapshot (tables as arrays of rows). */
export function loadSnapshot(json) {
  if (json && json.__indexed) { CURRENT = json; return json; }
  const ing = {};
  for (const r of json.ingredient) {
    ing[r.id] = { id: r.id, name: r.name, aisle: r.aisle, kcal: r.kcal, p: r.protein, c: r.carbs,
      f: r.fat, fib: r.fibre, flags: r.flags || [], gf_alt: r.gf_alt || null };
  }
  // sentence nouns of the {ingredient} slots: text_i18n i.<id>.n (+ .n.<form>), per language
  const nouns = {};
  for (const t of json.text_i18n || []) {
    const m = /^i\.([^.]+)\.n(?:\.([a-z_]+))?$/.exec(t.key);
    if (m) ((nouns[t.lang] ||= {})[m[1]] ||= {})[m[2] || "sg"] = t.text;
  }
  const nounEn = (i, form) => nounOf({ nouns, ing }, i, form, "en");
  const recipes = {}, list = [];
  json.recipe.forEach((r, n) => {
    // name / labels / step texts are raw templates; name and label hold the default rendering (no swap)
    const x = { id: r.id, cuisine: r.cuisine_id, name: renderSlots(r.name, {}, nounEn), name_tpl: r.name,
      description: r.description, slot: r.slot,
      also_slots: r.also_slots || [], season: r.season, batch: r.batch, keeps_days: r.keeps_days,
      freezes: !!r.freezes, cook_servings: r.cook_servings || 1, flags: r.taste_flags || [],
      diet_specific: r.diet_specific, default_diet: r.default_diet, order: n, swap: r.swap || null,
      ingredients: [], steps: [], variants: [] };
    recipes[r.id] = x; list.push(x);
  });
  const ri = [...json.recipe_ingredient].sort((a, b) => a.pos - b.pos);
  for (const r of ri) recipes[r.recipe_id].ingredients.push([r.ingredient_id, r.grams]);
  const st = [...json.step].sort((a, b) => a.pos - b.pos);
  for (const s of st) {
    const o = { id: s.id, phase: s.phase, text: s.text, active: s.active_min, passive: s.passive_min,
      after: [...(s.after || [])] };
    if (s.equip) o.equip = s.equip;
    if (s.overnight) o.overnight = true;
    if (s.with_prev) o.with_prev = true;
    // voice cooking fields
    if (s.end_text) o.end_text = s.end_text;
    if (s.doneness) o.doneness = true;
    if (s.checks && s.checks.length) o.checks = s.checks.map((c) => ({ ...c }));
    // ingredient-linked steps: prep template reference and per-substitution overrides (expandSteps)
    if (s.prep) o.prep = { ...s.prep };
    if (s.by_sub) o.by = clone(s.by_sub);
    recipes[s.recipe_id].steps.push(o);
  }
  for (const v of json.variant) {
    recipes[v.recipe_id].variants.push({ ...v.spec, id: v.id, type: v.type, label: renderSlots(v.label, {}, nounEn),
      label_tpl: v.label, diet: v.diet });
  }
  const macroRef = {};
  for (const m of json.recipe_macro || []) macroRef[`${m.recipe_id}|${m.variant_id}`] = m;
  // ingredient prep templates, switch factors, auto rules (tools/recipes/preps.json, shipped as meta "preps")
  const pm = (json.meta || []).find((m) => m.key === "preps");
  const preps = pm ? JSON.parse(pm.value) : {};
  const db = { __indexed: true, ing, nouns, recipes, list, macroRef, preps, cuisines: json.cuisine || [] };
  CURRENT = db;
  return db;
}

function getDb(opts) {
  const db = (opts && opts.db) || CURRENT;
  if (!db) throw new Error("engine: call loadSnapshot(json) first");
  return db;
}
function getRecipe(r, db) {
  if (typeof r !== "string") return r;
  const x = db.recipes[r];
  if (!x) throw new Error(`unknown recipe ${r}`);
  return x;
}
const clone = (o) => JSON.parse(JSON.stringify(o));

// ------------------------------------------------------------------ ingredient slots
// Texts name a swappable ingredient through a slot: {id}, {id.form}, {id|literal}, {id.form|literal}
// (tools/recipes/SCHEMA.md). Not swapped in this version: the literal (or the noun); swapped: the noun (same
// form, else sg) of what replaced it, capitalised like the literal. Same rules as recipes_build.fill_slots.
export const SLOT = /\{([a-z0-9_]+)(?:\.([a-z_]+))?(?:\|([^{}]*))?\}/g;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** Sentence noun of ingredient i (form: sg/pl/...) in `lang`, English fallback, then the lower-cased name. */
export function nounOf(db, i, form, lang = "en") {
  for (const l of lang === "en" ? ["en"] : [lang, "en"]) {
    const n = db.nouns && db.nouns[l] && db.nouns[l][i];
    if (n) return n[form || "sg"] || n.sg;
  }
  return ((db.ing[i] || {}).name || i).toLowerCase();
}
export function renderSlots(text, subs = {}, noun) {
  if (!text || text.indexOf("{") < 0) return text;
  return text.replace(SLOT, (m, i, form, lit) => {
    const t = has(subs, i) ? subs[i] : i;
    if (t === i || t === null) return lit !== undefined ? lit : noun(i, form);
    const s = noun(t, form), up = (c) => !!c && c !== c.toLowerCase();
    // sentence-initial literal ("Bulgur, ...") -> capitalised noun; not for proper nouns ("Shaoxing wine")
    return lit && up(lit[0]) && !up(noun(i, form)[0]) ? s[0].toUpperCase() + s.slice(1) : s;
  });
}
/** Record old -> new in a version's substitution map (originals that had become `old` follow it). */
function addSub(subs, old, neu) {
  for (const k of Object.keys(subs)) if (subs[k] === old) subs[k] = neu;
  if (!has(subs, old)) subs[old] = neu;
}
function renderStep(s, subs, noun) {
  for (const k of ["text", "end_text"]) if (s[k] && s[k].indexOf("{") >= 0) s[k] = renderSlots(s[k], subs, noun);
  if ((s.checks || []).some((c) => (c.text || "").indexOf("{") >= 0)) s.checks = s.checks.map((c) => ({ ...c, text: renderSlots(c.text, subs, noun) }));
  return s;
}

// ------------------------------------------------------------------ variants
/** Resolve the default (variantIds empty), one variant id, or a list applied in order (diet variant
 *  first, then add-ons), then opts.switches ({id: id}, the user's ingredient switches) and opts.glutenFree
 *  (every gluten-flagged ingredient -> its gf_alt, same grams). One substitution layer records
 *  subs = {original id: resolved id}; step texts / end_text / checks, the dish name and the applied variants'
 *  labels come back with their {ingredient} slots rendered (opts.lang picks the nouns, default en). */
export function resolve(recipeId, variantIds = [], opts = {}) {
  const db = getDb(opts);
  const r = getRecipe(recipeId, db);
  const P = db.preps || {};
  const vids = variantIds == null ? [] : Array.isArray(variantIds) ? variantIds : [variantIds];
  let ings = r.ingredients.map((x) => [x[0], x[1]]);
  let steps = r.steps.map((s) => clone(s));
  const prior = [], subs = {};
  for (const vid of vids) if (vid) { [ings, steps] = applyVariant(r, vid, ings, steps, prior, subs); prior.push(vid); }
  const vsubs = { ...subs };
  const switchedTo = new Set();
  for (const [old, neu] of Object.entries(opts.switches || {})) {
    if (((r.swap && r.swap.switch_exclude) || []).includes(old) || switchedTo.has(old)) continue;
    if (ings.some((x) => x[0] === old)) {
      const f = ((P.switch_to || {})[old] || {})[neu] ?? 1;
      if (f === "protein") {   // protein-matched swap (tofu <-> egg): grams = protein-equal amount, to 5 g
        const po = db.ing[old].p, pn = db.ing[neu].p;
        ings = ings.map(([i, g]) => (i === old ? [neu, round5(g * po / pn)] : [i, g]));
      } else {
        ings = ings.map(([i, g]) => (i === old ? [neu, f !== 1 ? round1(g * f) : g] : [i, g]));
      }
      addSub(subs, old, neu);
      switchedTo.add(neu);
    }
  }
  if (opts.glutenFree) {
    const ralt = (r.swap && r.swap.gf_alt) || {};
    const out = [];
    for (const [i, g] of ings) {
      const x = db.ing[i];
      if (x && x.flags.includes("gluten") && (has(ralt, i) || x.gf_alt)) {
        const alt = has(ralt, i) ? ralt[i] : x.gf_alt;
        addSub(subs, i, alt);
        if (alt !== null) out.push([alt, g]);
      } else out.push([i, g]);
    }
    ings = out;
  }
  if (JSON.stringify(Object.entries(subs)) !== JSON.stringify(Object.entries(vsubs)) || steps.some((s) => s.prep && s.prep.own)) steps = expandSteps(steps, subs, vsubs, P);
  const noun = (i, form) => nounOf(db, i, form, opts.lang || "en");
  for (const s of steps) { delete s.prep; delete s.by; renderStep(s, subs, noun); }
  let nameKey = `r.${r.id}.name`, name = r.name_tpl ?? r.name;
  for (const [k, t] of Object.entries((r.swap && r.swap.name_by) || {})) {
    if (subActive(k, subs, vsubs)) { nameKey = `r.${r.id}.name.by.${k}`; name = t; break; }
  }
  const labels = {}, labelKeys = {}, labelTpls = {};
  for (const vid of vids) if (vid) {
    const v = r.variants.find((x) => x.id === vid) || {};
    let lk = `r.${r.id}.v.${vid}.label`, lt = v.label_tpl ?? "";
    for (const [k, t] of Object.entries(v.label_by || {})) {
      if (subActive(k, subs, vsubs)) { lk = `r.${r.id}.v.${vid}.label.by.${k}`; lt = t; break; }
    }
    labels[vid] = renderSlots(lt, subs, noun); labelKeys[vid] = lk; labelTpls[vid] = lt;
  }
  // nameKey / labelKeys: text_i18n keys of the name and labels used (a gluten-free or switch name when one applies)
  return { ingredients: ings, steps, subs, name: renderSlots(name, subs, noun), labels, nameKey, nameTpl: name, labelKeys, labelTpls };
}

// ------------------------------------------------------------------ ingredient prep templates (python expand_steps)
const PART_FIELDS = ["text", "active", "passive", "equip", "end_text", "doneness", "checks", "overnight"];
/** "a:b" (alternatives joined by "|", b = "none" when a is dropped): active when the switches / gluten-free swap
 *  of this version turned a (as written or as a variant made it) into b. */
export function subActive(key, subs, vsubs) {
  for (const alt of key.split("|")) {
    const n = alt.indexOf(":");
    const a = n < 0 ? alt : alt.slice(0, n);
    let b = n < 0 ? "" : alt.slice(n + 1);
    if (b === "none") b = null;
    if (has(subs, a) && subs[a] === b && (has(vsubs, a) ? vsubs[a] : a) !== b) return true;
  }
  return false;
}
function part(s, p, cool = false) {
  for (const k of PART_FIELDS) {
    if (k === "active" || k === "passive") s[k] = p[k] ?? 0;
    else if (has(p, k)) s[k] = k === "checks" ? p[k].map((c) => ({ ...c })) : p[k];
    else delete s[k];
  }
  if (cool && p.text_cool) s.text = p.text_cool;
  return s;
}
function expandSteps(steps, subs, vsubs, P) {
  const T = P.templates || {}, MAP = P.ing || {};
  const ids = new Set(steps.map((s) => s.id));
  const thenOver = {}, remap = {};
  let out = [];
  for (const s0 of steps) {
    const s = clone(s0);
    const prep = s.prep, by = s.by;
    delete s.prep; delete s.by;
    const before = [], after = [];
    let keyed = null;
    if (has(thenOver, s.id)) {
      const [tp, cool, tk] = thenOver[s.id];
      part(s, tp, cool);
      keyed = [[tp.text, tp.text_cool ?? null], tk];
    }
    if (prep) {
      const x1 = has(vsubs, prep.of) ? vsubs[prep.of] : prep.of, x2 = has(subs, prep.of) ? subs[prep.of] : prep.of;
      // own: the recipe's own standalone grain/legume step always takes its (resolved) ingredient's template
      const tid = x2 !== null && (x2 !== x1 || prep.own) ? (MAP[x2] || {})[prep.use] : null;
      if (tid) {
        const t = T[tid];
        const boil = !!(prep.boil && t.main_boil);
        part(s, boil ? t.main_boil : t.main);
        keyed = [[(boil ? t.main_boil : t.main).text], tid + (boil ? ":boil" : "")];
        if (t.pre) {
          const pid = s.id + "_pre";
          before.push(part({ id: pid, phase: s.phase, after: [...(s.after || [])] }, t.pre));
          s.after = [...(s.after || []), pid];
        }
        if (t.rinse) {   // rinsing = its own short hands-on step; the cooking step waits for it
          const rid = s.id + "_rinse";
          const rs = part({ id: rid, phase: s.phase, after: [...(s.after || [])] }, t.rinse);
          rs.prep_key = tid + ":rinse";
          before.push(rs);
          s.after = [...(s.after || []), rid];
        }
        if (t.then && prep.then !== false) {
          const tid2 = s.id + "_then";
          if (ids.has(tid2)) thenOver[tid2] = [t.then, !!prep.cool, tid + ":then"];
          else {
            const th = part({ id: tid2, phase: s.phase, after: [s.id] }, t.then, !!prep.cool);
            th.prep_key = tid + ":then";
            after.push(th); remap[s.id] = tid2;
          }
        }
      }
    }
    for (const [key, ov] of Object.entries(by || {})) {
      if (!subActive(key, subs, vsubs)) continue;
      for (const [k, v] of Object.entries(ov)) {
        if (k === "add") {
          for (const a0 of v) {
            const a = { ...clone(a0), phase: a0.phase ?? s.phase };
            after.push(a);
            if (a.id === s.id + "_then") remap[s.id] = a.id;
          }
        } else if (k === "after_add") {
          const cur = s.after || [];
          s.after = [...cur, ...v.filter((d) => !cur.includes(d))];
        } else s[k] = clone(v);
      }
    }
    if (keyed && keyed[0].includes(s.text)) s.prep_key = keyed[1];   // phase 3: the Sunday guide merges equal keys across dishes
    else if (keyed) delete s.prep_key;
    out.push(...before, s, ...after);
  }
  if (Object.keys(remap).length) {
    const neu = new Set(out.map((x) => x.id)), targets = new Set(Object.values(remap));
    for (const s of out) {
      if (s.after && s.after.length && !targets.has(s.id)) s.after = s.after.map((d) => (has(remap, d) && neu.has(remap[d]) ? remap[d] : d));
    }
  }
  for (const rule of P.auto || []) {
    const f = rule.from, to = rule.to;
    if (subs[f] !== to || (has(vsubs, f) ? vsubs[f] : f) === to || steps.some((s0) => (s0.prep || {}).of === f)) continue;
    const t = T[MAP[to][rule.use]], base = rule.id, add = [];
    if (t.pre) add.push(part({ id: base + "_pre", phase: "batch", after: [] }, t.pre));
    add.push(part({ id: base, phase: "batch", after: t.pre ? [base + "_pre"] : [] }, t.main));
    add[add.length - 1].prep_key = MAP[to][rule.use];
    let last = base;
    if (t.then) { add.push(part({ id: base + "_then", phase: "batch", after: [base] }, t.then)); add[add.length - 1].prep_key = MAP[to][rule.use] + ":then"; last = base + "_then"; }
    const rx = new RegExp(rule.match, "i");
    for (const s of out) if (!s.overnight && rx.test(s.text || "") && !(s.after || []).includes(last)) s.after = [...(s.after || []), last];
    out = [...add, ...out];
  }
  return out;
}

function applyVariant(r, vid, ings0, steps0, prior = [], subs = null) {
  let ings = ings0.map((x) => [x[0], x[1]]);
  let steps = steps0.map((s) => clone(s));
  const v = r.variants.find((v) => v.id === vid);
  if (!v) throw new Error(`${r.id}: no variant ${vid}`);
  for (const [old, neu] of Object.entries(v.replace || {})) {
    const i = ings.findIndex((x) => x[0] === old);
    if (i < 0) throw new Error(`${r.id}/${vid}: replace target ${old} not in ingredients`);
    ings.splice(i, 1, ...neu.map((n) => [n[0], n[1]]));
    if (subs && neu.length === 1 && neu[0][0] !== old) addSub(subs, old, neu[0][0]);
  }
  const rm = new Set(v.remove || []);
  ings = ings.filter((x) => !rm.has(x[0]));
  for (const a of v.add || []) {
    const hit = ings.find((x) => x[0] === a[0]);
    if (hit) hit[1] += a[1]; else ings.push([a[0], a[1]]);
  }
  const rs = new Set(v.remove_steps || []);
  steps = steps.filter((s) => !rs.has(s.id));
  // add-on combined texts: steps_for[<earlier variant id>] replaces the plain override of those steps
  const over = Object.assign({}, v.steps || {});
  for (const p of prior) Object.assign(over, (v.steps_for || {})[p] || {});
  for (const s of steps) {
    Object.assign(s, clone(over[s.id] || {}));
    s.after = (s.after || []).filter((d) => !rs.has(d));
  }
  for (const s of v.add_steps || []) steps.push(clone(s));
  return [ings, steps];
}

/** Python round(x, 1): correctly rounded on the exact binary value (toFixed does that), with
 *  round-half-even on the only exact ties a double can hold (x = m/4, m odd: 0.25, 0.75...). */
export function round1(x) {
  if (Number.isInteger(x * 4) && !Number.isInteger(x * 2)) {
    const f = Math.floor(x * 10);   // exact: x*10 = 2.5m
    return (f % 2 === 0 ? f : f + 1) / 10;
  }
  return Number(x.toFixed(1));
}

/** Nearest 5 g, half up (identical to recipes_build.round5). */
export const round5 = (x) => Math.floor(x / 5 + 0.5) * 5;

export function macros(ings, opts = {}) {
  const db = getDb(opts);
  const t = { kcal: 0, p: 0, c: 0, f: 0, fib: 0 };
  for (const [i, g] of ings) {
    const x = db.ing[i];
    if (!x) throw new Error(`unknown ingredient ${i}`);
    for (const k of Object.keys(t)) t[k] += (x[k] * g) / 100;
  }
  for (const k of Object.keys(t)) t[k] = round1(t[k]);
  return t;
}

/** The strictest diet the ingredient list satisfies (vegan < vegetarian < pescatarian < omnivore),
 *  plus its flag set (python diet_of). */
export function dietOf(ings, opts = {}) {
  const db = getDb(opts);
  const fl = new Set();
  for (const [i] of ings) for (const f of db.ing[i].flags) fl.add(f);
  for (const d of DIETS) if (![...FORBID[d]].some((f) => fl.has(f))) return { diet: d, flags: fl };
  return { diet: "omnivore", flags: fl };
}

export function eggsOf(ings) {
  return ings.reduce((n, [i, g]) => n + (i === "egg" ? g / EGG_GRAMS : 0), 0);
}

// ------------------------------------------------------------------ scheduler
function equipFree(e, running) {
  if (!e) return true;
  const kind = e.split(":")[0];
  const busy = running.filter((x) => x.equip && x.equip.split(":")[0] === kind);
  if (kind === "oven") {
    if (!busy.length) return true;
    const temps = new Set(busy.map((x) => x.equip));
    return temps.size === 1 && temps.has(e) && busy.length < OVEN_TRAYS;
  }
  return busy.length < (CAPACITY[kind] ?? 99);
}

/** List-schedule steps for one cook (see recipes_build.schedule). Returns {items, total}; items are
 *  copies of the steps with start/end/meanwhile, in start order.
 *  One oven, one temperature at a time: a just-in-time preheat that would overlap a dish at another
 *  temperature gets a release time (no start before that dish leaves the oven) and the greedy pass is
 *  re-run until no two oven intervals at different temperatures overlap. Released preheats carry
 *  `not_before` (minutes; cooking.js uses it to replay the same schedule). */
export function schedule(steps) {
  const release = {};
  for (let k = 0; k < 500; k++) {
    const res = schedulePass(steps, release);
    const hit = ovenConflict(res.items);
    if (!hit) {
      for (const o of res.items) if (o.id in release) o.not_before = release[o.id];
      return res;
    }
    release[hit[0]] = Math.max(release[hit[0]] || 0, hit[1]);
  }
  throw new Error("scheduler: oven conflicts do not settle");
}

/** First preheat (in start order) overlapping an oven step at another temperature:
 *  [preheat id, minute the oven is free of that temperature], or null (python oven_conflict). */
export function ovenConflict(items) {
  const succ = {};
  for (const o of items) for (const d of o.after || []) (succ[d] ||= []).push(o.id);
  const ov = items.filter((o) => (o.equip || "").startsWith("oven"));
  for (const o of ov) {
    if (!isPreheatStep(o, succ)) continue;
    const other = ov.filter((x) => x.equip !== o.equip && x.start < o.end && o.start < x.end);
    if (other.length) return [o.id, Math.max(...other.map((x) => x.end))];
  }
  return null;
}

/** with_prev chains of a step list: {previous part id: follow-on id} (python chain_links). A step with
 *  `with_prev` follows its FIRST dependency (after[0]) when that step is in the list; only the first such
 *  follow-on of a step counts (any other is scheduled as a normal step). */
export function chainLinks(steps) {
  const ids = new Set(steps.map((s) => s.id)), nxt = {};
  for (const s of steps) {
    const af = s.after || [];
    if (s.with_prev && af.length && ids.has(af[0]) && !(af[0] in nxt)) nxt[af[0]] = s.id;
  }
  return nxt;
}
/** Owner: preheat first, unless baking comes more than 20 min after the early preheat ends (python). */
export const PREHEAT_EARLY_MAX_GAP = 20;
export const WITH_PREV_HOLD = 2;   // a waiting part of <= 2 min between two parts keeps the cook on the dish

/** Python equip_ok: can a step using equipment e run from st for dur minutes, given items
 *  {end, equip, id, start} that may start in the future (reserved chain parts)? An item counts when it
 *  is running at st or starts before st + dur; limits are checked at every minute. */
export function equipOk(e, st, dur, items) {
  if (!e) return true;
  const kind = e.split(":")[0];
  const busy = items.filter((x) => x.equip && x.equip.split(":")[0] === kind && x.end > st
    && (x.start <= st || x.start < st + dur));
  if (!busy.length) return true;
  let cap;
  if (kind === "oven") {
    if (busy.some((x) => x.equip !== e)) return false;
    cap = OVEN_TRAYS;
  } else cap = CAPACITY[kind] ?? 99;
  const points = [st, ...busy.filter((x) => x.start > st).map((x) => x.start)];
  return points.every((pt) => busy.filter((x) => x.start <= pt && pt < x.end).length < cap);
}

const isPreheatStep = (s, succ) => !s.with_prev && (s.active || 0) === 0 && (s.equip || "").startsWith("oven")
  && (succ[s.id] || []).length > 0;

/** Greedy pass (python _schedule_pass). A with_prev chain is placed as one block when its first part is
 *  picked (dependencies of later parts outside the chain must be finished by then): each part starts when
 *  the previous one ends, its equipment reserved for those minutes; the cook is reserved for every
 *  hands-on part and for waits <= WITH_PREV_HOLD min between two parts. */
function schedulePass(steps, release) {
  const by = {}, succ = {}, order = {};
  steps.forEach((s, n) => { by[s.id] = s; order[s.id] = n; });
  for (const s of steps) for (const d of s.after || []) (succ[d] ||= []).push(s.id);
  const memo = {};
  const act = (s) => s.active || 0, pas = (s) => s.passive || 0;
  const tail = (i) => {
    if (!(i in memo)) {
      const s = by[i];
      memo[i] = act(s) + pas(s) + Math.max(0, ...(succ[i] || []).map(tail));
    }
    return memo[i];
  };
  const nxtOf = chainLinks(steps), follower = new Set(Object.values(nxtOf));
  const chain = (h) => { const c = [by[h]]; while (c[c.length - 1].id in nxtOf) c.push(by[nxtOf[c[c.length - 1].id]]); return c; };
  const doneAt = {}, started = new Set(), out = [];
  let running = [];   // {end, equip, id, start}; reserved chain parts may start in the future
  let cook = [];      // [start, end] minutes the cook is busy or reserved
  let t = 0, guard = 0;
  const plan = (h) => {
    const c = chain(h), parts = [], ivs = [], extra = [], inside = new Set();
    let st = t;
    for (let k = 0; k < c.length; k++) {
      const s = c[k], a = act(s), p = pas(s);
      if (k && !(s.after || []).every((d) => inside.has(d) || (d in doneAt && doneAt[d] <= t))) return null;
      if (!equipOk(s.equip, st, a + p, running.concat(extra))) return null;
      const hold = a + (k < c.length - 1 && p <= WITH_PREV_HOLD ? p : 0);
      if (hold > 0) ivs.push([st, st + hold]);
      extra.push({ end: st + a + p, equip: s.equip, id: s.id, start: st });
      parts.push([s, st]);
      inside.add(s.id);
      st += a + p;
    }
    if (ivs.some(([x, y]) => cook.some(([b, e]) => x < e && b < y))) return null;
    return { parts, ivs };
  };
  while (started.size < steps.length) {
    if (++guard > 10000) throw new Error("scheduler loop");
    running = running.filter((x) => x.end > t);
    let best = null, bestPlan = null;
    for (const s of steps) {
      if (started.has(s.id) || follower.has(s.id) || (release[s.id] || 0) > t) continue;
      if (!(s.after || []).every((d) => d in doneAt && doneAt[d] <= t)) continue;
      const pl = plan(s.id);
      if (!pl) continue;
      if (!best) { best = s; bestPlan = pl; continue; }
      const a = tail(s.id), b = tail(best.id);
      if (a > b || (a === b && order[s.id] < order[best.id])) { best = s; bestPlan = pl; }
    }
    if (best) {
      for (const [x, st] of bestPlan.parts) {
        const a = act(x), p = pas(x);
        started.add(x.id);
        doneAt[x.id] = st + a + p;
        running.push({ end: st + a + p, equip: x.equip, id: x.id, start: st });
        out.push({ ...clone(x), start: st, end: st + a + p, meanwhile: false });
      }
      cook = cook.concat(bestPlan.ivs);   // a 0-min hands-on start does not occupy the cook
      continue;
    }
    const nxt = running.filter((x) => x.end > t).map((x) => x.end);
    for (const [, e] of cook) if (e > t) nxt.push(e);
    for (const s of steps) {
      if (started.has(s.id)) continue;
      for (const d of s.after || []) if (d in doneAt && doneAt[d] > t) nxt.push(doneAt[d]);
    }
    for (const s of steps) if (!started.has(s.id) && (release[s.id] || 0) > t) nxt.push(release[s.id]);
    if (!nxt.length) {
      throw new Error("deadlock: " + steps.filter((s) => !started.has(s.id)).map((s) => s.id).join(", "));
    }
    t = Math.min(...nxt);
  }
  // preheats (active 0, oven, not a chain part) stay at their earliest time when their first user starts at most
  // PREHEAT_EARLY_MAX_GAP min after that early end; otherwise they run just in time (end when the user starts)
  const starts = {};
  for (const o of out) starts[o.id] = o.start;
  for (const o of out) {
    if (isPreheatStep(o, succ)) {
      const need = Math.min(...succ[o.id].map((j) => starts[j]));
      const late = need - pas(o);
      if (late > o.start && need - o.end > PREHEAT_EARLY_MAX_GAP) { o.start = late; o.end = need; }
    }
  }
  out.sort((a, b) => a.start - b.start || order[a.id] - order[b.id]);
  // "Meanwhile," once per background job: on the first hands-on step that starts while it runs
  const announced = new Set();
  for (const o of out) {
    const bg = out.filter((x) => x !== o && pas(x) > 0 && !announced.has(x.id)
      && x.start + act(x) <= o.start && o.start < x.end).map((x) => x.id);
    o.meanwhile = bg.length > 0 && act(o) > 0;
    if (o.meanwhile) bg.forEach((i) => announced.add(i));
  }
  const total = out.reduce((m, o) => Math.max(m, o.end), 0);
  return { items: out, total };
}

/** Text as shown to the user ("Meanwhile, ..." prefix added by the scheduler). */
export function renderLine(o) {
  const txt = o.text || "";
  if (o.meanwhile && !/^(meanwhile|while)/i.test(txt)) return "Meanwhile, " + txt[0].toLowerCase() + txt.slice(1);
  return txt;
}

/** Steps of one phase split into {evening, main}: overnight steps are done the evening before. */
export function splitPhase(steps, phase) {
  const st = steps.filter((s) => s.phase === phase);
  const eve = st.filter((s) => s.overnight), main = st.filter((s) => !s.overnight);
  const ie = new Set(eve.map((s) => s.id)), im = new Set(main.map((s) => s.id));
  return {
    evening: eve.map((s) => ({ ...s, after: (s.after || []).filter((a) => ie.has(a)) })),
    main: main.map((s) => ({ ...s, after: (s.after || []).filter((a) => im.has(a)) })),
  };
}

/** {main, evening} minutes of a phase (python phase_minutes returns (main, evening)). */
export function phaseMinutes(steps, phase) {
  const { evening, main } = splitPhase(steps, phase);
  return { main: main.length ? schedule(main).total : 0, evening: evening.length ? schedule(evening).total : 0 };
}

// ------------------------------------------------------------------ version choice
/** True when the owner excluded the dish for gluten-free profiles (recipe `gf_exclude`, snapshot recipe.swap). */
export function gfExcluded(r, opts = {}) {
  const x = typeof r === "string" ? getRecipe(r, getDb(opts)) : r;
  return !!(x && x.swap && x.swap.gf_exclude);
}

/** Forbidden ingredient flags/ids for a user. */
export function forbiddenFor(prefs) {
  const f = new Set(FORBID[prefs.diet || "omnivore"]);
  if (!prefs.pork) f.add("pork");
  if (!prefs.alcohol) f.add("alcohol");
  return f;
}

function versionInfo(r, variants, prefs, db) {
  let res;
  try { res = resolve(r, variants, { glutenFree: !!prefs.gluten_free, switches: prefs.switches, db }); } catch (e) { return null; }
  const { diet, flags } = dietOf(res.ingredients, { db });
  return { variants, ingredients: res.ingredients, steps: res.steps, diet, flags, macros: macros(res.ingredients, { db }) };
}

function compatible(info, prefs, db) {
  const bad = forbiddenFor(prefs);
  for (const f of info.flags) if (bad.has(f)) return false;
  const avoid = new Set(prefs.avoid || []);
  if (avoid.size) {
    for (const [i] of info.ingredients) {
      if (avoid.has(i) || db.ing[i].flags.some((f) => avoid.has(f))) return false;
    }
  }
  if (prefs.gluten_free && info.flags.has("gluten")) return false;
  return true;
}

/** Effective taste flags of a version: a `spice` add-on makes the dish mild (drops 'spicy'). */
export function tasteFlags(r, variants, opts = {}) {
  const db = getDb(opts);
  r = getRecipe(r, db);
  const fl = new Set(r.flags);
  for (const vid of variants || []) {
    const v = r.variants.find((x) => x.id === vid);
    if (v && v.type === "spice") fl.delete("spicy");
  }
  return fl;
}

/** Daily calorie maximum of a preference object (null = none). `kcal_max` wins when present (null =
 *  no maximum); else the legacy `kcal_target` (older saved profiles) is read as the maximum; else
 *  `low_calorie` alone means CALORIE_DEFAULTS.kcal_max (1800). */
export const CALORIE_DEFAULTS = { kcal_max: 1800, protein_target_g: 100 };
/** Lowest daily calorie maximum a user may set, from the meals eaten (per-meal allowances, not a dish
 *  filter): breakfast 300 + lunch 500 + dinner 500 + snack 150 (all four = 1450, no snack = 1300). */
export const KCAL_FLOOR_PER_MEAL = { breakfast: 300, lunch: 500, dinner: 500, snack: 150 };
export const kcalFloor = (meals = SLOTS) => [...new Set(meals || [])].reduce((t, s) => t + (KCAL_FLOOR_PER_MEAL[s] || 0), 0);
const numOrNull = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
export function calorieMax(p = {}) {
  const k = p.kcal_max !== undefined ? numOrNull(p.kcal_max) : numOrNull(p.kcal_target);
  return k == null && p.low_calorie ? CALORIE_DEFAULTS.kcal_max : k;
}
/** Daily protein target (g) of a preference object (null = none): `protein_target_g`, else the legacy
 *  `protein_min_g`, else `high_protein` alone = CALORIE_DEFAULTS.protein_target_g (100 g). */
export function proteinTarget(p = {}) {
  const t = p.protein_target_g !== undefined ? numOrNull(p.protein_target_g) : numOrNull(p.protein_min_g);
  return t == null && p.high_protein ? CALORIE_DEFAULTS.protein_target_g : t;
}

/** Choose the version of a recipe for this user, slot and season. Returns
 *  {variants, diet, ingredients, steps, macros, flags} or null when no version fits.
 *
 *  1. Diet version (default or one diet variant: vegan/vegetarian/pescatarian/meat). A version is
 *     compatible when its ingredient flags avoid the user's diet bans, pork (unless pork allowed),
 *     alcohol (unless allowed), every `avoid` entry (ingredient id or flag) and gluten when
 *     gluten_free (after the automatic gf_alt swap). Among compatible versions take the closest
 *     diet tier: the user's own diet first, then the next stricter (vegetarian -> vegan). An
 *     omnivore ("no restriction") also counts the default as own tier. Inside the tier:
 *     protein_style "high_protein" -> most protein (ties: default, then data order);
 *     otherwise ("classic") -> the default if present, else the first variant in data order.
 *     A daily calorie maximum (calorieMax(prefs) != null: the 'Low calorie' preference) with the
 *     classic style takes the lowest-kcal version of the tier instead (high_protein keeps the
 *     richest-in-protein version: the protein style the user chose wins).
 *  2. Add-ons on top, in data order: spice variant at dinner when mild_dinners and the dish is
 *     spicy (no spice variant -> not allowed at dinner); a variant whose id is the season name
 *     ("summer") in that season; alcohol variant when alcohol allowed; pork variant when pork
 *     allowed and the diet version is omnivore. Add-ons that break compatibility are skipped.
 *  3. Dinner rules: no spicy dinner when mild_dinners; no 'acidic'/'rich' dinner when light_dinners.
 */
export function pickVersion(recipe, prefs, slot, season = prefs.season, opts = {}) {
  const db = getDb(opts);
  const r = getRecipe(recipe, db);
  if (prefs.gluten_free && gfExcluded(r)) return null;   // owner: dish not offered to gluten-free profiles
  const diet = prefs.diet || "omnivore";
  const versions = [null, ...r.variants.filter((v) => DIET_VARIANT_TYPES.has(v.type)).map((v) => v.id)];
  const infos = [];
  for (const vid of versions) {
    const info = versionInfo(r, vid ? [vid] : [], prefs, db);
    if (info && compatible(info, prefs, db)) infos.push({ vid, info });
  }
  if (!infos.length) return null;
  const tiers = DIETS.slice(0, DIETS.indexOf(diet) + 1).reverse();   // own diet first, then stricter
  let tier = [];
  for (const t of tiers) {
    tier = infos.filter((x) => x.info.diet === t || (diet === "omnivore" && t === "omnivore" && x.vid === null));
    if (tier.length) break;
  }
  if (!tier.length) return null;
  let pick;
  if (prefs.protein_style === "high_protein") {
    pick = tier[0];
    for (const x of tier) if (x.info.macros.p > pick.info.macros.p) pick = x;
  } else if (calorieMax(prefs) != null) {
    // a calorie maximum ('Low calorie'): the lightest version of the tier (ties keep data order, default first)
    pick = tier[0];
    for (const x of tier) if (x.info.macros.kcal < pick.info.macros.kcal - 1e-12) pick = x;
  } else {
    pick = tier.find((x) => x.vid === null) || tier[0];
  }
  let variants = pick.vid ? [pick.vid] : [];
  let info = pick.info;
  const spicy = r.flags.includes("spicy");
  let needMild = slot === "dinner" && prefs.mild_dinners && spicy;
  for (const v of r.variants.filter((v) => ADDON_TYPES.has(v.type))) {
    let want = false;
    if (v.type === "spice") want = needMild;
    else if (v.type === "other") want = !!season && v.id === season;
    else if (v.type === "alcohol") want = !!prefs.alcohol;
    else if (v.type === "pork") want = !!prefs.pork && info.diet === "omnivore";
    if (!want) continue;
    const cand = versionInfo(r, [...variants, v.id], prefs, db);
    if (!cand || !compatible(cand, prefs, db)) continue;
    variants = [...variants, v.id]; info = cand;
    if (v.type === "spice") needMild = false;
  }
  if (needMild) return null;
  const flags = tasteFlags(r, variants, { db });
  if (slot === "dinner" && prefs.light_dinners && (flags.has("acidic") || flags.has("rich"))) return null;
  return { variants, diet: info.diet, ingredients: info.ingredients, steps: info.steps, macros: info.macros, flags };
}

// ------------------------------------------------------------------ weekly batch guide
const round10 = (x) => Math.round(x * 10) / 10;

/** Ingredient of a prep_key ("quinoa_cook", "pasta_cook:boil"): the preps.json `ing` entry using that template. */
export function prepIngOf(db, key) {
  const tid = String(key).split(":")[0], MAP = (db.preps || {}).ing || {};
  for (const [i, uses] of Object.entries(MAP)) if (Object.values(uses).includes(tid)) return i;
  return null;
}
const gramStr = (x) => String(Math.floor(x + 0.5));

/** Phase 3 (docs/ingredient-steps-feasibility.md, python recipes_build.merge_prep_steps, identical): batch steps
 *  expanded from the same prep template (prep_key) in different dishes of the week become ONE step.
 *  - only non-overnight batch steps whose template waits (passive > 0: one pot / kettle / press shared);
 *  - only steps with no dependency inside the Sunday session (overnight-soak dependencies are unioned, the soaks
 *    stay per dish as today): no cycle possible; steps left out for that reason are counted in `excluded`;
 *  - text = template text + "In one go: <total> g <noun> (<g> g for <dish>, ...)."; active = max of the parts
 *    + 1 per extra dish when the template is in preps.json merge_scales (rinsing, draining, wrapping), else the
 *    max; passive = max; equip / end_text / doneness / checks once; dependents wait for the merged step.
 *  Returns {steps, merges, excluded}. */
export function mergePrepSteps(steps, preps = {}) {
  // rinse split: keys <tid> / <tid>:boil (main), <tid>:rinse, <tid>:then; merged in that order (rinse, main, then);
  // a step whose every in-session upstream step was merged counts as free (a pot after its merged rinse)
  const T = preps.templates || {}, scales = new Set(preps.merge_scales || []);
  const mainIds = new Set(steps.filter((s) => s.phase === "batch" && !s.overnight).map((s) => s.id));
  const kind = (k) => (k.endsWith(":rinse") ? 0 : k.endsWith(":then") ? 2 : 1);
  const cand = new Map();
  for (const s of steps) {
    const k = s.prep_key;
    if (!k || !mainIds.has(s.id) || s.prep_g == null || !has(T, k.split(":")[0])) continue;
    if (kind(k) === 1 && !((s.passive || 0) > 0)) continue;
    if (!cand.has(k)) cand.set(k, []);
    cand.get(k).push(s);
  }
  let excluded = 0;
  const remap = {}, mergedAt = {}, merges = [];
  for (const kd of [0, 1, 2]) {
    for (const [k, lst] of cand) {
      if (kind(k) !== kd) continue;
      let free = lst.filter((s) => (s.after || []).every((d) => !mainIds.has(d) || has(remap, d)));
      if (kd === 2) {   // a drain / fluff merges only after one merged pot
        const tgt = free.map((s) => JSON.stringify([...new Set((s.after || []).filter((d) => mainIds.has(d)).map((d) => remap[d]))].sort()));
        free = free.length && tgt[0] !== "[]" ? free.filter((s, i) => tgt[i] === tgt[0]) : [];
      }
      if (lst.length > 1 && kd < 2) excluded += lst.length - free.length;
      if (free.length < 2) continue;
      const parts = free;
      const p0 = parts[0], tid = k.split(":")[0], mid = "prep:" + k;
      const dishes = [];
      for (const p of parts) {
        const d = dishes.find((x) => x[0] === p.dish);
        if (d) d[1] += p.prep_g; else dishes.push([p.dish, p.prep_g]);
      }
      let tot = 0;
      for (const p of parts) tot += p.prep_g;
      const split = dishes.map(([d, g]) => `${gramStr(g)} g for ${d}`).join(", ");
      let base = p0.text, prt = k.endsWith(":boil") ? "main_boil" : "main";
      if (kd === 0) prt = "rinse";
      else if (kd === 2) {
        const tc = (T[tid].then || {}).text_cool;
        const cool = !!tc && parts.some((p) => p.text === tc);
        [base, prt] = cool ? [tc, "then.cool"] : [T[tid].then.text, "then"];
      }
      const text = `${base} In one go: ${gramStr(tot)} g ${p0.prep_noun || ""} (${split}).`;
      const act = Math.max(...parts.map((p) => p.active || 0)) + (scales.has(k) || scales.has(tid) ? parts.length - 1 : 0);
      const after = [];
      for (const p of parts) for (const d0 of p.after || []) { const d = has(remap, d0) ? remap[d0] : d0; if (!after.includes(d)) after.push(d); }
      const m = { id: mid, phase: "batch", text, active: act, passive: Math.max(...parts.map((p) => p.passive || 0)), after };
      for (const f of ["equip", "end_text", "doneness", "checks"]) if (has(p0, f)) m[f] = p0[f];
      const recipes = [];
      for (const p of parts) if (!recipes.includes(p.recipe)) recipes.push(p.recipe);
      let servings = 0;
      for (const p of parts) servings += p.servings;
      Object.assign(m, { recipe: p0.recipe, step_id: p0.step_id, servings, recipes, prep_key: k, prep_g: tot,
        prep_ing: p0.prep_ing ?? null, prep_noun: p0.prep_noun ?? null, text_key: `p.${tid}.${prt}`,
        merged: parts.map((p) => ({ recipe: p.recipe, step: p.step_id, dish: p.dish, grams: p.prep_g })) });
      for (const p of parts) remap[p.id] = mid;
      mergedAt[p0.id] = m;
      merges.push({ key: k, id: mid, parts: m.merged, active: act, passive: m.passive, parts_active: parts.map((p) => p.active || 0) });
    }
  }
  if (!merges.length) return { steps: [...steps], merges: [], excluded };
  const out = [];
  for (const s of steps) {
    if (has(mergedAt, s.id)) out.push(mergedAt[s.id]);
    else if (has(remap, s.id)) continue;
    else if ((s.after || []).some((d) => has(remap, d))) {
      const aft = [];
      for (const d0 of s.after) { const d = has(remap, d0) ? remap[d0] : d0; if (!aft.includes(d)) aft.push(d); }
      out.push({ ...s, after: aft });
    } else out.push(s);
  }
  return { steps: out, merges, excluded };
}

/** Merge the batch-phase steps of every recipe of the week into one Sunday guide.
 *  plan: 7 day objects {slot: {recipe, variants}} (Sunday..Saturday).
 *  Servings = times the recipe is eaten in the week. Versions of the same recipe share identical
 *  steps (one pot); steps that differ between versions stay separate. Durations are kept up to
 *  cook_servings; beyond that active minutes scale by sqrt(servings / cook_servings).
 *  Returns {evening, timeline, total, eveningTotal, portions, warnings}. */
export function weekBatchGuide(plan, prefs = {}, opts = {}) {
  const db = getDb(opts);
  const days = Array.isArray(plan) ? plan : plan.days;
  const groups = new Map();   // rid -> Map(vkey -> {variants, servings, days})
  days.forEach((day, di) => {
    for (const slot of SLOTS) {
      const m = day[slot];
      if (!m) continue;
      const r = db.recipes[m.recipe];
      if (!r) throw new Error(`unknown recipe ${m.recipe}`);
      if (!groups.has(r.id)) groups.set(r.id, new Map());
      const g = groups.get(r.id), key = (m.variants || []).join("+");
      if (!g.has(key)) g.set(key, { variants: m.variants || [], servings: 0, days: [] });
      const e = g.get(key); e.days.push({ day: di, slot });
      // portions re-made on the mid-week top-up are not cooked on the batch day
      if (keepsOk(r, dayOffset(di, prefs), prefs) !== "top_up") e.servings += 1;
    }
  });
  let all = [];
  const portions = [], warnings = [], topUp = [];
  for (const [rid, vers] of groups) {
    const r = db.recipes[rid];
    const nodes = [], bySig = new Map(), idCount = {};
    const perVersion = [];
    for (const [, v] of vers) {
      if (!v.servings) continue;              // every portion of this version comes from the top-up
      const ck = `${rid}|${v.variants.join("+")}|${prefs.gluten_free ? 1 : 0}|${JSON.stringify(prefs.switches || {})}`;
      let res = opts.cache && opts.cache.get(ck);
      if (!res) {
        res = resolve(r, v.variants, { glutenFree: !!prefs.gluten_free, switches: prefs.switches, db });   // same resolution as the recipe page
        if (opts.cache) opts.cache.set(ck, res);
      }
      const { steps } = res;
      const bs = steps.filter((s) => s.phase === "batch");
      const gOf = (key) => {   // grams per serving of a prep template's ingredient in this version
        const i = prepIngOf(db, key);
        return i == null ? null : res.ingredients.filter((x) => x[0] === i).reduce((t, x) => t + x[1], 0);
      };
      const idmap = {};
      for (const s of bs) {
        const sig = JSON.stringify(s);
        let node = bySig.get(sig);
        if (!node) {
          idCount[s.id] = (idCount[s.id] || 0) + 1;
          const nid = `${rid}:${s.id}` + (idCount[s.id] > 1 ? `~${idCount[s.id]}` : "");
          node = { nid, step: s, servings: 0, links: [], dish: res.name, g: s.prep_key ? 0 : null };
          bySig.set(sig, node); nodes.push(node);
        }
        node.servings += v.servings;
        if (node.g != null) { const g = gOf(s.prep_key); node.g = g == null || !g ? null : node.g + g * v.servings; }
        idmap[s.id] = node.nid;
        node.links.push({ idmapRef: idmap, after: s.after || [] });
      }
      perVersion.push({ v, bs });
    }
    if (r.batch === "fresh" || (!nodes.length && ![...vers.values()].some((v) => v.days.length))) continue;
    const cs = r.cook_servings || 1;
    for (const n of nodes) {
      const after = new Set();
      for (const l of n.links) for (const d of l.after) if (l.idmapRef[d]) after.add(l.idmapRef[d]);
      const s = { ...n.step, id: n.nid, after: [...after], recipe: rid, step_id: n.step.id, servings: n.servings };
      if (n.servings > cs) s.active = round10((s.active || 0) * Math.sqrt(n.servings / cs));
      if (s.prep_key && n.g != null) {
        s.prep_g = round10(n.g); s.dish = n.dish; s.prep_ing = prepIngOf(db, s.prep_key);
        s.prep_noun = nounOf(db, s.prep_ing, null, "en");
      }
      all.push(s);
    }
    // portioning: from day 5 (offset >= 4) to the freezer
    const eaten = [];
    for (const [, v] of vers) for (const e of v.days) eaten.push(e);
    eaten.sort((a, b) => a.day - b.day);
    const fridge = [], freezer = [], topped = [];
    for (const e of eaten) {
      const off = dayOffset(e.day, prefs);
      const label = { day: DAYS[e.day], slot: e.slot };
      const k = keepsOk(r, off, prefs);
      if (k === "freezer") freezer.push(label);
      else if (k === "top_up") topped.push(label);
      else fridge.push(label);
      if (!k) {
        warnings.push(`${rid}: eaten on ${DAYS[e.day]} (${off} days after the batch) but keeps ${r.keeps_days} days and does not freeze`);
      }
    }
    portions.push({ recipe: rid, name: r.name, servings: eaten.length, fridge, freezer, top_up: topped });
    if (topped.length) {
      const v0 = [...vers.values()][0];
      const st = resolve(r, v0.variants, { glutenFree: !!prefs.gluten_free, switches: prefs.switches, db }).steps.filter((s) => s.phase === "batch");
      topUp.push(...st.map((s) => ({ recipe: rid, step: s.id, text: s.text, active: s.active || 0, servings: topped.length })));
    }
  }
  // phase 3: one pot for the same prep template across dishes (opts.mergePreps === false: the unmerged guide)
  let merges = [], mergeExcluded = 0;
  if (opts.mergePreps !== false) ({ steps: all, merges, excluded: mergeExcluded } = mergePrepSteps(all, db.preps));
  const { evening, main } = splitPhase(all, "batch");
  const sm = main.length ? schedule(main) : { items: [], total: 0 };
  const se = evening.length ? schedule(evening) : { items: [], total: 0 };
  const fmt = (o) => ({ id: o.id, start: o.start, end: o.end, recipe: o.recipe, step: o.step_id, text: o.text,
    line: renderLine(o), meanwhile: o.meanwhile, active: o.active || 0, passive: o.passive || 0,
    equip: o.equip || null, servings: o.servings, ...(o.recipes ? { recipes: o.recipes, merged: o.merged } : {}) });
  return { evening: se.items.map(fmt), eveningTotal: se.total, timeline: sm.items.map(fmt), total: sm.total,
    portions, warnings, merges, mergeExcluded, topUp: topUp.length ? { day: prefs.midweek_top_up, steps: topUp } : null,
    // opts.withSteps: the merged, namespaced batch steps themselves (voice cooking player, cooking.js)
    ...(opts.withSteps ? { steps: all } : {}) };
}

/** Days between the batch day and day index d (0 = Sunday) of the plan week. */
export function dayOffset(d, prefs = {}) {
  const b = Math.max(0, DAYS.indexOf(prefs.batch_day || "sunday"));
  return (d - b + 7) % 7;
}

/** A recipe's batch part is tiny enough to redo on the mid-week top-up evening: at most
 *  TOP_UP_MAX_ACTIVE hands-on minutes, no equipment and no waiting time (mixing a dip, filling jars). */
export const TOP_UP_MAX_ACTIVE = 10;
export function topUpEligible(r) {
  const bs = r.steps.filter((s) => s.phase === "batch");
  if (!bs.length) return false;
  const act = bs.reduce((n, s) => n + (s.active || 0), 0);
  return act <= TOP_UP_MAX_ACTIVE && bs.every((s) => !s.equip && !(s.passive > 0) && !s.overnight);
}

/** Storage of a batch portion eaten `off` days after the batch day:
 *  "fridge" | "freezer" | "top_up" (re-made on prefs.midweek_top_up) | null (not allowed).
 *  Fresh recipes are always "fridge" (nothing is stored). Portions eaten from day 5 (Thursday when the
 *  batch day is Sunday, offset >= FREEZE_FROM_OFFSET) of a freezable recipe go to the freezer. */
export function keepsOk(r, off, prefs = {}) {
  if (r.batch === "fresh") return "fridge";
  if (r.freezes) return off >= FREEZE_FROM_OFFSET ? "freezer" : "fridge";
  const keeps = r.keeps_days == null ? 99 : r.keeps_days;
  if (off <= keeps) return "fridge";
  if (prefs.midweek_top_up && topUpEligible(r)) {
    const t = dayOffset(DAYS.indexOf(prefs.midweek_top_up), prefs);
    if (t > 0 && off > t && off - t <= keeps) return "top_up";
  }
  return null;
}

/** True when no two hands-on parts overlap in a scheduled list. */
export function handsOnOverlaps(items) {
  const parts = items.filter((o) => (o.active || 0) > 0).map((o) => [o.start, o.start + o.active, o.id || o.step]);
  parts.sort((a, b) => a[0] - b[0]);
  const bad = [];
  for (let i = 1; i < parts.length; i++) if (parts[i][0] < parts[i - 1][1] - 1e-9) bad.push([parts[i - 1][2], parts[i][2]]);
  return bad;
}
