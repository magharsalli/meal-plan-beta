# The database-driven site (v2, branch `recipes-db`)

Every page now runs from the recipe database snapshot `data/recipes.json` (written by
`tools/supabase_sync.py --snapshot` from `data/recipes.db`) and the browser engine
(`assets/engine/*.js`). `data/site.json` / `tools/content.py` are no longer read by any page (the old
pages are kept in `legacy/` for reference; the live site keeps running from `main`).

Local preview: `python -m http.server 8000` in the repo, then http://localhost:8000/ (pages fetch JSON,
so `file://` does not work).

## Pages

| page | module | what it does |
|---|---|---|
| `index.html` | `page-home.js` | today's meals, profile summary, week averages, links |
| `profile.html` | `page-profile.js` | onboarding: cuisines (multi), diet (none / vegetarian / vegan / pescatarian), gluten-free + low-calorie, pork / alcohol / mild dinners / slow carbs switches, version style, meals, kcal / protein / eggs, "also include these dishes" (other cuisines), favourites. Saving regenerates the week |
| `plan.html` | `page-plan.js` | generated week + edits: drag-and-drop (pointer events; touch via the ⠿ handle), "move to…" (⇅) keyboard fallback, dish selector (favourites first, ⚠ fridge warning), ♥ favourite, per-cell ↩ reset, whole-week reset, 🎲 new week (seed + 1), daily kcal/protein, warnings (fridge life, spicy at dinner) |
| `recipes.html` | `page-recipes.js` | all 168 recipes, filters: cuisine, meal, season, "only dishes for my diet", search |
| `recipe.html?id=&v=&slot=&n=&gf=` | `page-recipe.js` | version picker (diet variants, add-ons, gluten-free), servings, scaled grams (+ pieces / spoons), batch and meal-time steps scheduled with "Meanwhile", macros per serving, ♥, "Cook with voice" |
| `batch.html` | `page-batch.js` | `engine.weekBatchGuide` of the edited week, ticks, fridge/freezer table, "Start voice guide" (`cook.html#week`) |
| `shopping.html` | `page-shopping.js` | grams of the edited week -> packs and prices (12-week cycle with leftovers, the live site's logic); ingredients without a price: "— price not yet available", total marked partial |
| `cook.html` | inline module | voice cooking (unchanged player); new routes `#week` (the edited week) and `#recipe=<id>\|<variants>\|<batch\|serve>[\|gf]` |
| `ingredients.html` | — | redirects to the profile page (the live site's ingredient switches have no v2 equivalent yet) |

Shared modules (`assets/v2/`): `store.js` (localStorage, **one prefix constant `PREFIX = "mp."`**, also
used by `assets/engine/settings.js` and `cooking.js`; the beta deployment rewrites this line to
`"mpb."`), `core.js` (shell, i18n, formatting, header/nav/footer), `profile.js` (form <-> prefs, saved
state), `plan.js` (cached generation, warnings, move targets), `week.js` (cache -> module worker
`gen.worker.js` -> main thread), `shopping.js` (aggregation + price sources), `recipe-logic.js`,
`auth.js` + `config.js` (accounts, see `docs/accounts.md`), `v2.css`.

## Data the site reads

* `data/recipes.json` – recipes, versions, steps, macros, `text_i18n` (English today).
* `data/default_profile.json` – first-visit profile = `tools/recipes/test_users/test_ayoub.json`
  (preferences, favourites, edits). Re-run `node tools/make_v2_data.mjs` after
  `node tests/engine.test.mjs --update-ayoub` (the v2 tests fail when it is stale).
* `data/units.json` – pieces ("≈ 2 carrots") and cup/spoon measures, copied from the live site's tables.
* `data/prices.json` – Super U prices (shopping page).
* `data/i18n/{en,fr,ar}.json` – UI strings (new keys `v2.*`, `cuisine.*`, `slot.*`; `tools/content.py`
  keeps them when it rewrites en.json).

## Saved state (localStorage, PREFIX + key)

`profile` (generator preferences incl. `favourite_dishes`, `extra_recipes`), `edits`
(`{winter|summer: {"<day>.<slot>": {recipe, variants}}}`: the plan is one week per season that repeats,
as on the live site), `seeds` (`{winter, summer}`, "New week" adds 1), `onboarded`, `season`, `lang`,
`gen` (cache of the last 8 generated weeks), `ticks.<season>`, `shopTicks.*`, `shopWeek`,
`recipeFilter`, `cook.<id>` and `settings` (voice cooking), `synced_user` / `guest_backup` (accounts).
Changing preferences that affect generation clears the edits (with a confirmation).

## Translations

UI strings: en/fr/ar in `data/i18n`. Recipe texts are looked up by key in the snapshot's `text_i18n`
(`r.<id>.name`, `r.<id>.desc`, `r.<id>.v.<variant>.label`, step texts through their English text,
`i.<ingredient>`), current language first, then English. Only English rows exist today; adding fr/ar
rows to the database (and re-snapshotting) translates the recipe pages with no code change.
Ingredient names already use the live site's fr/ar translations where the ids match (77 of 218).

## Prices

`assets/v2/shopping.js` takes a **price source** `{productFor(ingredientId) -> product | null}`;
`pricesJsonSource(prices)` wraps `data/prices.json` (Super U first; dry chickpeas as on the live site)
and `chainSources([a, b])` lets a per-location or dynamic source come first later. 167 of the 245
ingredients the recipes can use have no product yet: they appear with "price not yet available" and
the total is shown as partial.

## Tests

`node tests/v2.test.mjs` (31 tests: onboarding, low_calorie, extra_recipes, moves and edits, resets,
shopping, auth guest mode and merge, schema, recipe logic, i18n keys, module syntax) plus the existing
`node tests/engine.test.mjs` and `node tests/cooking.test.mjs`.
