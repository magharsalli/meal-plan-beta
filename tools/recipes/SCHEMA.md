# Recipe source format (tools/recipes/<cuisine>.json)

English only. One file per cuisine. `python tools/recipes_build.py --check tools/recipes/<cuisine>.json`
must report **0 errors** (warnings are allowed but keep them few). `--show <recipe_id> [variant_id]` prints a recipe
the way the scheduler orders it. Worked example: `tools/recipes/examples/example.json`.

```json
{
  "cuisine": "italian",                 // slug = file name
  "name": "Italian",
  "new_ingredients": {                  // ONLY ingredients missing from tools/recipes/ingredients.json
    "pancetta": {"name": "Pancetta", "aisle": "meat", "kcal": 300, "p": 15, "c": 0.5, "f": 27, "fib": 0,
                 "flags": ["meat", "pork"], "gf_alt": null}
  },
  "recipes": [ { ...recipe... } ]
}
```

## Recipe
| field | meaning |
|---|---|
| `id` | `<prefix>_<slug>`; prefixes it, cn, fr, us, in, ar, tn. Unique. |
| `name`, `desc` | Name of the DEFAULT version; one-sentence description. |
| `slot` | breakfast / lunch / dinner / snack |
| `also_slots` | optional, e.g. `["dinner"]` when a `spice` variant makes a lunch dish suitable for dinner |
| `season` | all / winter / summer |
| `batch` | `full` = everything cooked on the Sunday batch, meal time = reheat/assemble (<= 6 min hands-on); `partial` = components prepared on Sunday, finished fresh (<= 15 min hands-on); `fresh` = cooked at meal time (dinners <= 15 min hands-on, breakfasts <= 10, snacks <= 5) |
| `keeps_days` | fridge life of the batch part (cooked grains/legumes/meat 3-4; never > 4). Required unless fresh. |
| `freezes` | true/false: can the batch part be frozen (anything eaten from day 5 is frozen on Sunday) |
| `cook_servings` | servings the step durations assume: batch recipes 4, fresh recipes 1 |
| `flags` | taste flags: `spicy`, `acidic` (tomato/citrus/vinegar/garlic-heavy), `rich` (fatty). Dinners may not be `spicy`. |
| `diet_specific` | `"pescatarian"` or `"omnivore"` for the fish-only / meat-only dishes (no vegan version needed) |
| `ingredients` | `[[ingredient_id, grams_per_serving], ...]` of the DEFAULT version (raw/dry weights as named in ingredients.json; oil in grams, never "a drizzle") |
| `steps` | see below |
| `variants` | see below |
| `note` | optional, internal |

## Steps (the scheduler's raw material; users never see the fields)
```json
{"id": "s3", "phase": "batch", "text": "Brown the chicken in half the oil over high heat, then set aside.",
 "active": 8, "passive": 0, "equip": "hob", "after": ["s2"]}
```
- `phase`: `batch` (Sunday) or `serve` (meal time). Serve steps may depend on batch steps, never the reverse.
- `active` = hands-on minutes: the cook can do nothing else (chopping, sautéing/stir-frying on high, frying, assembling, shaping, blending, stirring constantly, draining, portioning).
- `passive` = minutes that run on their own AFTER the hands-on part: oven, simmering/cooking on low, pressure cooker, soaking, marinating, pressing tofu, salting aubergine/cucumber, resting, cooling, rising, chilling/setting, steaming roasted peppers in a closed box, infusing, bringing water to the boil, preheating.
  A step like "Simmer 25 min" = `active 1-2, passive 25`. "Bake 30 min" = `active 1, passive 30, equip oven:200`.
- Split a task when it changes nature: "fry onions (active 6)" then "add tomatoes and simmer (active 1, passive 20)".
- `overnight: true`: the step is done the evening before (overnight soaking of beans, overnight oat jars). It is shown
  under "The evening before" and never counts in Sunday or meal time; later steps may still list it in `after`.
  Any background step of 6 h or more must be overnight.
- `equip`: `hob` (4 burners), `oven:<°C>` (one temperature at a time, 2 dishes max), `micro`, or omit.
- `after`: ONLY real dependencies (what must be finished before this step can start). Independent prep must NOT
  depend on each other, so the scheduler can run it during background steps. Preheating the oven is its own step
  (`active 0, passive 10, equip oven:<°C>`) that the oven step depends on.
- `text`: short, natural, imperative; no quantities in grams (they come from the ingredient list; "half the oil",
  "the rest of the spices" are fine); temperatures in °C, doneness cues ("until golden"). Never write "meanwhile",
  "in the background", "while X": the scheduler orders steps and adds "Meanwhile," itself. Never mention
  foreground/background.
- Food safety: fish and seafood are cooked at serve time (never batch-cooked) unless canned. Cooked rice is cooled
  fast (spread out) before the fridge. Batch boxes eaten from day 5 go to the freezer on Sunday; say so in the
  portioning step for batch recipes ("fridge for the first 3 days, freezer for the rest").

## Variants
```json
{"id": "vg", "type": "vegan", "label": "Lentil ragù",
 "replace": {"beef_mince": [["lentil", 45], ["tvp", 15]]},     // swap one ingredient for 0..n ingredients (grams/serving)
 "remove": ["grana"], "add": [["nutritional_yeast", 5]],
 "steps": {"s3": {"text": "...", "active": 5, "passive": 20}},   // override fields of existing steps
 "add_steps": [{"id": "v1", "phase": "batch", "text": "...", "active": 2, "passive": 20, "after": ["s1"]}],
 "remove_steps": ["s5"]}
```
- `type`: vegan / vegetarian / pescatarian / meat (other meat) / pork / alcohol / spice / other.
- Every switch in the approved list = one variant. Vegan/vegetarian/pescatarian variants are checked against
  ingredient flags. Alcohol and pork are add-ons to the default (non-alcoholic default is fine too: then the
  `alcohol` variant adds the wine). A variant must rewrite every step text that names a replaced ingredient and
  adjust times (chicken simmers 30-40 min, tofu 10-15; fish moves to a serve step).
- Gluten-free is NOT a variant: it is automatic through `gf_alt` in ingredients.json. Every gluten ingredient needs
  a `gf_alt` (new gluten ingredients you add must have one).
- Each version (default and every variant) must hit the slot target per serving:
  breakfast 330-500 kcal & >= 22 g protein; snack 100-260 kcal & >= 8 g; lunch/dinner 520-680 kcal & >= 33 g
  protein (aim 550-650 kcal, 35-50 g), fat <= 30 g, fibre >= 6 g. Lighten classics (lean cuts, measured oil, more
  vegetables, wholegrain) rather than dropping them. Use `replace`/`add` grams to rebalance each variant.
