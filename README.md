# Meal plan — multi-cuisine batch cooking (branch `recipes-db`)

Static site (GitHub Pages): a weekly meal plan generated in the browser from the recipe database
(7 cuisines, 168 recipes), with drag-and-drop editing, a Sunday batch-cooking guide, a priced
shopping list, recipe pages and a voice cooking mode. FR/EN/AR.

- `data/recipes.json` — recipe database snapshot (`tools/supabase_sync.py --snapshot`); the site reads only this for recipes
- `assets/engine/` — engine (versions, macros, scheduler, Sunday guide), generator, voice cooking
- `assets/v2/` — the site's pages and shared modules (see `docs/site-v2.md`)
- `docs/generator.md`, `docs/cooking.md`, `docs/site-v2.md`, `docs/accounts.md` (Google sign-in setup)
- `tools/build_prices_db.py` — `data/prices.db` / `data/prices.json` (Super U prices, scraped once)
- `tools/make_v2_data.mjs` — `data/default_profile.json` (first-visit profile = test_ayoub) and `data/units.json`
- `legacy/` — the Python-generated pages of the live site (`tools/content.py` -> `data/site.json`), reference only

Local preview: `python -m http.server 8000` then open http://localhost:8000

## CI and deploy (GitHub Actions)

`ci.yml` runs on the **beta repo** (`magharsalli/meal-plan-beta`), branch `recipes-db`, on push,
pull request and `workflow_dispatch`. The live repo is never touched (`origin.pushurl` is disabled
by design — owner said beta only).

- **test** job: `python tools/recipes_build.py --check-all`, the four node suites
  (engine / cooking / v2 / slots), then a rebuild that must produce the same `data/recipes.json`
  (build timestamp ignored — `tools/check_deterministic.mjs`). No secrets, no network.
- **deploy** job (runs after a green test, push to `recipes-db` only): builds the beta transform
  (`mpb.` prefix, noindex, `BETA ·` title, robots.txt, cache-bust `?v=<sha>`) into a temp dir and
  publishes it with `configure-pages` / `upload-pages-artifact` / `deploy-pages`. No PAT, no `live`
  target. A failed run keeps the last site up instead of 404-ing.

So every push to the beta `recipes-db` branch auto-deploys the beta after tests pass. The runner is
pinned to Node 26 / Python 3.14 to match the local environment (Node 22 changed two random-fuzz
generator results).

Locally, the same test gate: `bash ci.sh`.

Tests: `node tests/engine.test.mjs`, `node tests/cooking.test.mjs`, `node tests/v2.test.mjs`, `node tests/slots.test.mjs`.