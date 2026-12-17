// User profile: onboarding form <-> generator preferences, and the saved state (profile, favourites,
// edits, seeds) in localStorage. Pure functions except loadState/save* (which take a store).
// No health data: everything is phrased as dietary preferences and restrictions.
import { normalizePrefs, CALORIE_DEFAULTS, kcalFloor, KCAL_FLOOR_PER_MEAL } from "../engine/generator.js?v=e439de1";

export { kcalFloor, KCAL_FLOOR_PER_MEAL };
export const CUISINES = ["tunisian", "italian", "chinese", "french", "american", "indian", "arabic"];
/** Diet restriction radio: "none" = no restriction (meat dishes allowed) = generator "omnivore". */
export const DIET_CHOICES = ["none", "vegetarian", "vegan", "pescatarian"];
export const MEALS = ["breakfast", "lunch", "snack", "dinner"];
export const KCAL_DEFAULT = CALORIE_DEFAULTS.kcal_max;              // 'Low calorie' = at most 1800 kcal a day
export const PROTEIN_DEFAULT = CALORIE_DEFAULTS.protein_target_g;    // 'High protein' = 100 g protein a day
/** Upper bound of the daily calorie maximum; the lower bound is kcalFloor(meals) (kcalRange). */
export const KCAL_MAX_LIMIT = 3500;
export const kcalRange = (meals = MEALS) => [kcalFloor(meals), KCAL_MAX_LIMIT];
/** The advanced 'Daily calorie maximum' field: {value, floor, below}. value = the typed number raised
 *  to the floor of the ticked meals (and capped at KCAL_MAX_LIMIT), "" stays "" (= the 1800 default);
 *  below = the typed number was under the floor (the page blocks saving while it is). */
export function clampKcalInput(raw, meals = MEALS) {
  const floor = kcalFloor(meals);
  const x = num(raw);
  if (x == null) return { value: "", floor, below: false };
  return { value: Math.round(Math.min(KCAL_MAX_LIMIT, Math.max(floor, x))), floor, below: x < floor };
}
/** [[meal, kcal], ...] of the floor, in breakfast, lunch, dinner, snack order (meals eaten only). */
export const kcalFloorParts = (meals = MEALS) =>
  ["breakfast", "lunch", "dinner", "snack"].filter((m) => meals.includes(m)).map((m) => [m, KCAL_FLOOR_PER_MEAL[m]]);
export const PROTEIN_RANGE = [20, 250];
export const SEASONS = ["winter", "summer"];

const bool = (v) => v === true || v === "on" || v === "true" || v === 1 || v === "1";
const num = (v) => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const clamp = (x, [a, b]) => Math.min(b, Math.max(a, x));

/** Onboarding form values -> stored preferences (generator fields). `db` (optional, indexed snapshot)
 *  drops unknown extra dishes and extras whose cuisine is already selected. Throws on two diets.
 *  Calories / protein: the 'Low calorie' box sets kcal_max (the advanced 'Daily calorie maximum' when
 *  filled, else 1800); the 'High protein' box sets protein_target_g (the advanced 'Daily protein
 *  target' when filled, else 100). An unticked box = no maximum / no target (its advanced number is
 *  ignored; the page ticks the box when a number is typed). */
export function prefsFromForm(form = {}, db = null, keep = {}) {
  let diet = form.diet ?? "none";
  if (Array.isArray(diet)) {
    const d = diet.filter((x) => x && x !== "none");
    if (d.length > 1) throw new Error("choose at most one of vegan / vegetarian / pescatarian");
    diet = d[0] || "none";
  }
  if (!DIET_CHOICES.includes(diet)) diet = "none";
  const cuisines = CUISINES.filter((c) => (form.cuisines || []).includes(c));
  let extras = [...new Set(form.extra_recipes || [])];
  if (db) extras = extras.filter((id) => db.recipes[id] && !(cuisines.length && cuisines.includes(db.recipes[id].cuisine)));
  const meals = MEALS.filter((m) => (form.meals && form.meals.length ? form.meals : MEALS).includes(m));
  const kcal = num(form.kcal_max);
  const prot = num(form.protein_target_g);
  const lowCal = bool(form.low_calorie), highProt = bool(form.high_protein);
  const eggs = num(form.eggs_per_week_max);
  const p = {
    cuisines,
    extra_recipes: extras,
    diet: diet === "none" ? "omnivore" : diet,
    gluten_free: bool(form.gluten_free),
    low_calorie: lowCal,
    kcal_max: lowCal ? Math.round(clamp(kcal ?? KCAL_DEFAULT, kcalRange(meals))) : null,
    high_protein: highProt,
    protein_target_g: highProt ? Math.round(clamp(prot ?? PROTEIN_DEFAULT, PROTEIN_RANGE)) : null,
    pork: bool(form.pork),
    alcohol: bool(form.alcohol),
    mild_dinners: bool(form.mild_dinners),
    slow_carbs: bool(form.slow_carbs),
    protein_style: form.protein_style === "high_protein" ? "high_protein" : "classic",
    meals,
    batch_day: "sunday",
    favourite_dishes: [...(keep.favourite_dishes || form.favourite_dishes || [])],
  };
  if (eggs != null && eggs >= 0) p.eggs_per_week_max = Math.round(eggs);
  // vegan users: dairy/egg-free anyway; pork/alcohol stay as chosen (they only add add-on versions)
  return p;
}

/** Stored preferences -> form values (for the onboarding page). Legacy profiles (kcal_target,
 *  protein_min_g) come through normalizePrefs: kcal_target -> the maximum, protein_min_g -> the target.
 *  The advanced fields stay empty when the number is the default (1800 kcal / 100 g). */
export function formFromPrefs(prefs = {}) {
  const P = normalizePrefs(prefs);
  return {
    cuisines: [...P.cuisines],
    extra_recipes: [...P.extra_recipes],
    diet: P.diet === "omnivore" ? "none" : P.diet,
    gluten_free: P.gluten_free, low_calorie: P.kcal_max != null, high_protein: P.protein_target_g != null,
    pork: P.pork, alcohol: P.alcohol,
    mild_dinners: P.mild_dinners, slow_carbs: P.slow_carbs, protein_style: P.protein_style,
    meals: [...P.meals],
    kcal_max: P.kcal_max != null && P.kcal_max !== KCAL_DEFAULT ? P.kcal_max : "",
    protein_target_g: P.protein_target_g != null && P.protein_target_g !== PROTEIN_DEFAULT ? P.protein_target_g : "",
    eggs_per_week_max: prefs.eggs_per_week_max ?? "",
    favourite_dishes: [...P.favourite_dishes],
  };
}

/** The generator's numbers for display: {kcal_max, protein_target_g, eggs} (null = not set). */
export function effectiveTargets(prefs) {
  const P = normalizePrefs(prefs);
  return { kcal_max: P.kcal_max, protein_target_g: P.protein_target_g, eggs: P.eggs_per_week_max >= 99 ? null : P.eggs_per_week_max };
}

/** Add/remove a favourite (returns new prefs). */
export function toggleFavourite(prefs, recipeId) {
  const fav = [...(prefs.favourite_dishes || [])];
  const i = fav.indexOf(recipeId);
  if (i >= 0) fav.splice(i, 1); else fav.push(recipeId);
  return { ...prefs, favourite_dishes: fav };
}

/** Week key of the saved edits: the plan is a weekly plan per season (it repeats every week, as on the
 *  live site), so edits are keyed "winter" / "summer" (same keys as test_ayoub). */
export const weekKeyFor = (season) => season;

// ------------------------------------------------------------------ saved state
/** Default (first visit) = the owner's profile: data/default_profile.json
 *  {preferences, edits: {winter, summer}, seeds}. */
export function stateFromDefault(def) {
  const prefs = { ...(def.preferences || {}) };
  delete prefs._doc;
  return { profile: prefs, edits: JSON.parse(JSON.stringify(def.edits || {})), seeds: { winter: 1, summer: 1, ...(def.seeds || {}) },
    onboarded: false };
}

/** {profile, edits, seeds, onboarded} from the store, falling back to the default profile. */
export function loadState(store, def) {
  const d = stateFromDefault(def || {});
  const profile = store.get("profile", null);
  return {
    profile: profile || d.profile,
    edits: store.get("edits", null) || (profile ? {} : d.edits),
    seeds: { ...d.seeds, ...(store.get("seeds", null) || {}) },
    onboarded: !!store.get("onboarded", false),
  };
}

export function saveState(store, st, { touch = true } = {}) {
  store.set("profile", st.profile);
  store.set("edits", st.edits || {});
  store.set("seeds", st.seeds || {});
  store.set("onboarded", !!st.onboarded);
  if (touch) store.set("updated_at", new Date().toISOString());
}

/** Changing the preferences changes the generated week, so the edits (cells of the old week) and
 *  seeds are dropped unless the generator-relevant preferences are unchanged (favourites only). */
export function generationKey(prefs) {
  const P = normalizePrefs(prefs);
  const { favourite_dishes, ...rest } = P;   // favourites never change generation
  return JSON.stringify(rest);
}
