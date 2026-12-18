// Recipe page logic (pure): version choices, URL -> version, resolved view with scheduled steps.
import { scratchSteps } from "../engine/cooking.js?v=beta";
import * as E from "../engine/engine.js?v=beta";

/** {diets: [{id|null, diet}], addons: [{id, type, label}], glutenSwap} for a recipe. */
export function versionChoices(db, r) {
  const diets = [{ id: null, diet: r.default_diet }, ...r.variants.filter((v) => E.DIET_VARIANT_TYPES.has(v.type)).map((v) => ({ id: v.id, diet: v.diet, label: v.label }))];
  const addons = r.variants.filter((v) => E.ADDON_TYPES.has(v.type)).map((v) => ({ id: v.id, type: v.type, label: v.label }));
  const ids = new Set(r.ingredients.map(([i]) => i));
  for (const v of r.variants) {
    for (const a of v.add || []) ids.add(a[0]);
    for (const k of Object.keys(v.replace || {})) for (const x of v.replace[k]) ids.add(x[0]);
  }
  const glutenSwap = [...ids].some((i) => db.ing[i] && db.ing[i].flags.includes("gluten") && db.ing[i].gf_alt);
  return { diets, addons, glutenSwap };
}

/** Version from the URL (?v=veg+mild, "-" = the default without add-ons; ?gf=1|0), else the profile's
 *  version (pickVersion for that slot and season). Returns {diet, addons, variants, gluten_free, picked}. */
export function parseVersion(db, r, params, prefs, slot, season) {
  const picked = E.pickVersion(r, prefs, slot, season, { db });
  const get = (k) => (params && typeof params.get === "function" ? params.get(k) : params && params[k]);
  const vq = get("v");
  const ids = vq == null ? (picked ? picked.variants : []) : vq === "-" ? [] : String(vq).split("+").filter(Boolean);
  const by = Object.fromEntries(r.variants.map((v) => [v.id, v]));
  const diet = ids.find((i) => by[i] && E.DIET_VARIANT_TYPES.has(by[i].type)) || null;
  const addons = r.variants.filter((v) => E.ADDON_TYPES.has(v.type) && ids.includes(v.id)).map((v) => v.id);
  const gq = get("gf");
  const gluten_free = gq == null ? !!prefs.gluten_free : gq === "1";
  return { diet, addons, variants: [...(diet ? [diet] : []), ...addons], gluten_free, switches: prefs.switches, picked };
}

let SW;   // the user's ingredient switches (profile `switches`), set by recipeView from sel.switches
const tryResolve = (db, r, variants, gf) => { try { return E.resolve(r.id, variants, { db, glutenFree: gf, switches: SW }); } catch (e) { return null; } };

/** Recipes browser filter: {cuisine, slot, season, compat, q} -> rows {r, v (the profile's version or null)}. */
export function filterRecipes(db, prefs, f, nameOf = (r) => r.name) {
  const q = (f.q || "").trim().toLowerCase();
  const out = [];
  for (const r of db.list) {
    if (f.cuisine && f.cuisine !== "all" && r.cuisine !== f.cuisine) continue;
    if (f.slot && f.slot !== "all" && r.slot !== f.slot && !r.also_slots.includes(f.slot)) continue;
    if (f.season && f.season !== "all" && !(r.season === "all" || r.season === f.season)) continue;
    if (q && !(nameOf(r).toLowerCase().includes(q) || r.name.toLowerCase().includes(q))) continue;
    const v = E.pickVersion(r, prefs, f.slot && f.slot !== "all" ? f.slot : r.slot, f.season === "all" ? null : f.season, { db });
    if (f.compat && !v) continue;
    out.push({ r, v });
  }
  return out;
}

/** {ingredients, macros, flags, phases: {batch|serve: {items, total, evening}}, allowed(dietId), addonOk(id), error}. */
export function recipeView(db, r, sel) {
  SW = sel.switches;
  let variants = sel.variants, res = tryResolve(db, r, variants, sel.gluten_free), error = null;
  if (!res) { error = "This combination is not available; showing the default."; variants = []; res = tryResolve(db, r, [], sel.gluten_free); }
  const phases = {};
  const hasBatch = res.steps.some((s) => s.phase === "batch");
  const all = hasBatch ? [...res.steps, ...scratchSteps(res.steps)] : res.steps;
  for (const ph of ["batch", "serve", ...(hasBatch ? ["scratch"] : [])]) {
    const { evening, main } = E.splitPhase(all, ph);
    if (!evening.length && !main.length) continue;
    const s = main.length ? E.schedule(main) : { items: [], total: 0 };
    phases[ph] = { items: s.items, total: s.total, evening };
  }
  return {
    variants, error, ingredients: res.ingredients, macros: E.macros(res.ingredients, { db }),
    flags: E.tasteFlags(r, variants, { db }), phases,
    allowed: (dietId) => !!tryResolve(db, r, [...(dietId ? [dietId] : []), ...sel.addons], sel.gluten_free) || !!tryResolve(db, r, dietId ? [dietId] : [], sel.gluten_free),
    addonOk: (id) => {
      const base = sel.diet ? [sel.diet] : [];
      const v = r.variants.find((x) => x.id === id);
      if (v && v.type === "pork") { const b = tryResolve(db, r, base, sel.gluten_free); if (!b || E.dietOf(b.ingredients, { db }).diet !== "omnivore") return false; }
      return !!tryResolve(db, r, [...base, id], sel.gluten_free);
    },
  };
}
