// Shopping list from the recipe database: aggregate the grams of the (edited) week, then turn them into
// packs with a PRICE SOURCE. Pack logic = the live site's (assets/app.js simulate): a multi-week cycle
// where leftovers of a pack are used in the next weeks until their shelf life ends.
//
// Price source interface (swap or chain sources later, e.g. dynamic / per-location prices):
//   { id, label, scrapedAt, storeUrl, productFor(ingredientId) -> product | null }
//   product = { name, url, price_eur, pack_g, shelf_weeks, yield_factor, source, estimated, tip }
// Ingredients without a product are listed with "price not yet available" and make the total partial.
import * as E from "../engine/engine.js?v=beta";

export const CYCLE_WEEKS = 12;
export const AISLES = ["produce", "dairy", "protein", "meat", "fish", "grains", "frozen", "pantry", "spices"];
// default product variant per ingredient (the live site's first ingredient-switch option)
export const DEFAULT_VARIANT = { chickpea: "dry" };

/** Total grams per ingredient of a week (7 day objects {slot: {recipe, variants}}). */
export function weekNeed(db, prefs, week) {
  const need = {};
  for (const day of week) {
    for (const slot of E.SLOTS) {
      const m = day && day[slot];
      if (!m) continue;
      const { ingredients } = E.resolve(m.recipe, m.variants || [], { db, glutenFree: !!prefs.gluten_free, switches: prefs.switches });
      for (const [i, g] of ingredients) need[i] = (need[i] || 0) + g;
    }
  }
  return need;
}

/** Price source over data/prices.json (Super U Paris Clichy scrape + a few other shops). */
export function pricesJsonSource(prices, { variants = DEFAULT_VARIANT } = {}) {
  const by = {};
  for (const p of (prices && prices.products) || []) (by[p.ingredient] ||= []).push(p);
  return {
    id: "superu",
    label: (prices && prices.store) || "Super U",
    scrapedAt: prices && prices.scraped_at,
    storeUrl: prices && prices.store_url,
    productFor(ing) {
      const list = by[ing];
      if (!list || !list.length) return null;
      const v = variants[ing] || "";
      return list.find((p) => (p.variant || "") === v) || list.find((p) => !p.variant && p.source === "superu") || list[0];
    },
  };
}

/** First source that has a product wins (e.g. [localShopSource, pricesJsonSource]). */
export function chainSources(sources) {
  return {
    id: sources.map((s) => s.id).join("+"),
    label: sources.map((s) => s.label).join(" / "),
    scrapedAt: sources[0] && sources[0].scrapedAt,
    storeUrl: sources[0] && sources[0].storeUrl,
    productFor(ing) { for (const s of sources) { const p = s.productFor(ing); if (p) return p; } return null; },
  };
}

/** Multi-week cycle with the same weekly need (the plan repeats every week). Returns weeks[] of items
 *  {ing, need, cooked, packs, product, cost, priced}; unpriced items have product null, cost null. */
export function simulateCycle(need, source, weeks = CYCLE_WEEKS) {
  const lots = {}, out = [];
  for (let w = 0; w < weeks; w++) {
    const items = [];
    for (const ing of Object.keys(need)) {
      const p = source.productFor(ing);
      if (!p) { items.push({ ing, need: need[ing], cooked: 0, packs: 0, product: null, cost: null, priced: false }); continue; }
      lots[ing] = (lots[ing] || []).filter((l) => l.exp >= w && l.qty > 0.01);
      const yf = p.yield_factor || 1;   // e.g. dry chickpeas: recipes count cooked grams
      let rem = need[ing] / yf;
      for (const l of lots[ing]) { const take = Math.min(l.qty, rem); l.qty -= take; rem -= take; if (rem <= 0.01) break; }
      let packs = 0;
      if (rem > 0.01) {
        packs = Math.ceil(rem / p.pack_g - 1e-9);
        lots[ing].push({ qty: packs * p.pack_g - rem, exp: p.shelf_weeks ? w + p.shelf_weeks - 1 : 1e9 });
      }
      items.push({ ing, need: need[ing] / yf, cooked: yf > 1 ? need[ing] : 0, packs, product: p, cost: packs * p.price_eur, priced: true });
    }
    out.push(items);
  }
  return out;
}

/** The list of one cycle week: {items, buy, stock, unpriced, total, partial, average, weeks}.
 *  total = sum of priced packs bought that week; partial = some ingredients have no price. */
export function shoppingList(db, prefs, week, source, { weekIndex = 0, weeks = CYCLE_WEEKS } = {}) {
  const need = weekNeed(db, prefs, week);
  const sim = simulateCycle(need, source, weeks);
  const items = sim[Math.min(weekIndex, weeks - 1)];
  const aisle = (i) => { const a = (db.ing[i] || {}).aisle; const k = AISLES.indexOf(a); return k < 0 ? 99 : k; };
  const byAisle = (a, b) => aisle(a.ing) - aisle(b.ing) || a.ing.localeCompare(b.ing);
  const buy = items.filter((x) => x.priced && x.packs > 0).sort(byAisle);
  const stock = items.filter((x) => x.priced && x.packs === 0).sort(byAisle);
  const unpriced = items.filter((x) => !x.priced).sort(byAisle);
  const sum = (it) => it.reduce((a, x) => a + (x.cost || 0), 0);
  return { items, buy, stock, unpriced, total: sum(buy), partial: unpriced.length > 0,
    average: sim.reduce((a, it) => a + sum(it), 0) / weeks, weekTotals: sim.map(sum), need };
}
