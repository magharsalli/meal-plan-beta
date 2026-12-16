# Meal plan — multi-cuisine batch cooking (branch `recipes-db`)

Static site (GitHub Pages, no build step): a weekly meal plan generated in the browser from the
recipe database (7 cuisines, 168 recipes), with drag-and-drop editing, a Sunday batch-cooking guide,
a priced shopping list, recipe pages and a voice cooking mode. FR/EN/AR.

- `data/recipes.json` — recipe database snapshot (`tools/supabase_sync.py --snapshot`); the site reads only this for recipes
- `assets/engine/` — engine (versions, macros, scheduler, Sunday guide), generator, voice cooking
- `assets/v2/` — the site's pages and shared modules (see `docs/site-v2.md`)
- `docs/generator.md`, `docs/cooking.md`, `docs/site-v2.md`, `docs/accounts.md` (Google sign-in setup)
- `tools/build_prices_db.py` — `data/prices.db` / `data/prices.json` (Super U prices, scraped once)
- `tools/make_v2_data.mjs` — `data/default_profile.json` (first-visit profile = test_ayoub) and `data/units.json`
- `legacy/` — the Python-generated pages of the live site (`tools/content.py` -> `data/site.json`), reference only

Local preview: `python -m http.server 8000` then open http://localhost:8000

Tests: `node tests/engine.test.mjs`, `node tests/cooking.test.mjs`, `node tests/v2.test.mjs`.
