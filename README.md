# Meal plan — Tunisian & Mediterranean batch cooking

Static site (GitHub Pages): weekly vegetarian high-protein meal plan, winter/summer versions, FR/EN/AR,
batch-cooking guide, recipes (batch / from-scratch toggle) and weekly shopping lists priced from
Super U Paris Clichy (prices scraped once, see `data/prices.db`).

- `tools/content.py` — recipes, plans, guides, English strings → `data/site.json`, `data/i18n/en.json`
- `tools/build_prices_db.py` — builds `data/prices.db` (SQLite) and `data/prices.json` from the one-off scrape
- `tools/check_macros.py` — per-day nutrition check
- Translations: `data/i18n/fr.json`, `data/i18n/ar.json`

Local preview: `python -m http.server` then open http://localhost:8000

Mild dinners: spicy/tomato/citrus dishes are planned at lunch. Any plan slot can be swapped
for a "world dish" (stored per week in localStorage); the batch guide and shopping list follow the swaps.
