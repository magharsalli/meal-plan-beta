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
- `text`: short, natural, imperative (at most 200 characters: it is read aloud; split a longer step into
  `<id>`, `<id>b`, `<id>c` chained by `after`, the waiting time on the part that waits, and `"with_prev": true` on
  `<id>b` / `<id>c`, see below); no quantities in grams (they come from the ingredient list; "half the oil",
  "the rest of the spices" are fine); temperatures in °C, doneness cues ("until golden"). Never write "meanwhile",
  "in the background", "while X": the scheduler orders steps and adds "Meanwhile," itself. Never mention
  foreground/background.
- `with_prev: true`: the step is the next part of the same task as its FIRST dependency (`after[0]`, which must
  exist in the same version, phase and overnight group, and must not be an oven preheat). The scheduler runs the
  parts back to back: each part starts exactly when the previous one ends (end of its hands-on part or of its
  wait), with its equipment reserved; the cook is reserved for every hands-on part and for a wait of <= 2 min
  between two parts; during a longer wait other hands-on work may run only if it is over before the next part.
  Every split of a long step carries it (`"after": ["s5"], "with_prev": true` on `s5b`). Don't use it for an
  alternative step (e.g. a pan reheat offered next to the oven one).
- Voice cooking mode (the site reads steps aloud; hands-on steps wait for the cook to tap Done, and when only
  background work is left it pauses with a countdown and speaks again when a background part ends):
  ```json
  {"id": "b5", "text": "Bake, turning halfway, until crisp and golden.", "active": 1, "passive": 25, "equip": "oven:200",
   "end_text": "Check the falafel: they should be crisp and golden.", "doneness": true,
   "checks": [{"at": 0.5, "text": "Turn the falafel."}]}
  ```
  - `end_text` (**required** on every step with `passive > 0` that is not `overnight`; optional on overnight steps,
    e.g. "Next morning: drain the soaked chickpeas."): one short spoken sentence for the moment the background part
    ends, naming the food and saying what to do now ("The farro is cooked: drain it.", "The stew has cooled: you can
    box it."). A hands-on follow-up after the wait ("..., then drain") is its own step: `<id>` = the wait (its
    `end_text` names the state only: "Check the rice: it should be tender.") and `<id>_then` = the follow-up
    ("Drain the rice and spread it out to cool fast.", active 1-2, passive 0, `after: ["<id>"]`, no `with_prev`);
    later steps depend on `<id>_then`. When the end
    is judged by a look/feel cue ("until golden / tender / set / piping hot"), phrase it as a check: "Check the
    falafel: they should be crisp and golden." Preheats: "The oven is at 200 degrees and ready."
  - `doneness` (boolean): `true` when the end is judged by a cue rather than the clock; the app then offers +2 / +5 min.
  - `checks` (optional list): reminders spoken during the wait. `{"at": 0.5, "text": "Turn the falafel."}` = once,
    at that fraction of the wait (strictly between 0 and 1: "halfway", "turning once", "shaking the tray halfway",
    "stirring halfway", "add the broccoli for the last 4 minutes" of 9 = `at 0.55`). `{"every": 7, "text": "Give the
    onions a stir."}` = repeated every N minutes (3 <= N < passive) for "stirring now and then / occasionally"; for
    waits shorter than 6 min use one `{"at": 0.5}` instead. Each entry has exactly one of `at` / `every` plus a
    non-empty `text`. Leave `checks` out when nothing needs doing during the wait.
  - Short, natural spoken English; no gram quantities; never "meanwhile".
  - Variants: a `steps` override that rewrites `text` must also give its own `end_text`/`doneness` (and `checks`, or
    `"checks": []` to drop the default's reminders); `add_steps` with `passive > 0` carry them like any step. A
    variant that only changes times inherits the default's fields, so its `every` must stay below the new passive.
  - The validator checks these fields on every resolved version (default and each variant).
- Food safety: fish and seafood are cooked at serve time (never batch-cooked) unless canned. Cooked rice is cooled
  fast (spread out) before the fridge. Batch boxes eaten from day 5 go to the freezer on Sunday; say so in the
  portioning step for batch recipes ("fridge for the first 3 days, freezer for the rest").
- Cooling and boxing are two steps: the cooling wait keeps the id (`"Let the stew cool."`, active 0 (1 when it
  includes a quick stir or spreading out), passive = cooling time, `end_text` "The stew has cooled: divide it between
  boxes."), then `<id>_box` does the hands-on boxing (text with the fridge/freezer sentence, passive 0,
  `after: ["<id>"]`). Later steps depend on `<id>_box`.

## Ingredient slots (swappable ingredients in texts)
Every ingredient in `ingredients.json` has a sentence noun: `"noun": {"en": {"sg": "bulgur"}}`, with optional extra
forms (`"pl": "tortillas"`, `"crumbs": "breadcrumbs"`, `"spaghetti": "gluten-free spaghetti"`, `"adj": "rice noodle"`).
fr/ar nouns go to the text_i18n keys `i.<id>.n` / `i.<id>.n.<form>` (the snapshot ships the English ones there too).

Step `text`, `end_text`, `checks[].text`, the recipe `name` and variant `label`s (also inside variant `steps`,
`steps_for`, `add_steps`) name a **swappable** ingredient through a slot instead of plain words:

| slot | renders when the ingredient is not swapped | when it is swapped (e.g. bulgur -> quinoa) |
|---|---|---|
| `{bulgur}` | its noun (`bulgur`) | the substitute's noun (`quinoa`) |
| `{tortilla.pl}` | its `pl` form | the substitute's `pl` form (`corn tortillas`), else its `sg` |
| `{bulgur\|Bulgur}` | the literal, byte for byte | the substitute's noun, capitalised when the literal is (unless the original noun itself is, e.g. `Shaoxing wine`) |
| `{pasta.spaghetti\|spaghetti}` | the literal | the substitute's `spaghetti` form (`gluten-free spaghetti`) |

- One substitution layer in `resolve` (Python `recipes_build.resolve_full`, JS `engine.resolve`, identical) builds
  `subs = {original id: resolved id}` for the version: variant `replace` with exactly one new ingredient, then the
  user's ingredient switches (`switches={id: id}`), then the gluten-free `gf_alt` swap; chains compose (a variant's
  couscous that gluten-free turns into quinoa renders `{bulgur}` and `{couscous}` as quinoa). Slots are rendered at
  resolve time, so the recipe page, Sunday guide, voice mode and snapshot consumers get final text; the snapshot and
  text_i18n keep the raw templates (translations keep the slots).
- Use slots only for ingredients that really get swapped (the gluten ingredients with a `gf_alt` today). Without a
  swap, the rendered text must equal the plain text (`tests/slots.test.mjs` checks every version against
  `tests/fixtures/slots_head.json`). The validator errors on unknown ids, missing forms and stray braces.
- A step whose ingredient is cooked *inside* the dish (frik simmered in the soup, brik folding) keeps plain words: a
  rename would give wrong instructions. These cases and dish-identity names ("Chorba frik", "Oven briks") are listed in
  `docs/gluten-free-integrated-cases.md` and allowed by `tests/fixtures/gf_text_exceptions.json`; any other gluten
  word left in a gluten-free version fails the test. `--show <id> [variant] --gf` prints the gluten-free version.

## Prep templates and per-substitution overrides (switches, gluten-free)
Templates live in `tools/recipes/preps.json` (`templates`, `ing` = {ingredient: {use: template}}, `switch_to` = the
ingredient switches offered with their gram factor, e.g. canned -> dry chickpeas 0.4, and `auto` rules). They apply only
when a user switch or the gluten-free swap changes the ingredient; **without a swap every step stays exactly as written**
(tests: `slots_head.json` texts + `steps_head.json` minutes/deps).
- `"prep": {"of": "bulgur", "use": "cook", "cool": true}` on a standalone prep step: when bulgur becomes quinoa, the step
  takes the `quinoa_cook` template (text, minutes, equipment, end_text, doneness, checks). A template's `then` part
  overrides the recipe's `<id>_then` step or is inserted (later steps then wait for `<id>_then`); `pre` becomes
  `<id>_pre`; `cool` picks the then-text that spreads the food out to cool; `"then": false` skips the then part;
  `"boil": true` picks `main_boil` (the step also brings the water to the boil).
- `"by": {"pasta:gf_pasta": {fields..., "add": [steps], "after_add": [ids]}}` on any step (also inside a variant's step
  override): field overrides for one substitution, for steps where the ingredient is cooked inside the dish. Key
  `a:b` (alternatives `a:b|c:d`; `b` = `none` when a recipe drops the ingredient) is active when the user's switches or
  the gluten-free swap turned `a` into `b` (variant replaces alone never trigger it). A variant that rewrites the text
  of a step with text `by`s must carry its own `by` (validator error). An added step `<id>_then` takes over the
  dependents of `<id>`.
- Recipe level: `"gf_alt": {"pasta": "rice"}` (gluten-free substitute for this dish, `null` = drop the ingredient),
  `"gf_exclude": true` (never offered to gluten-free profiles; the recipe page says "not available gluten-free"),
  `"name_by": {"pasta:gf_pasta": "..."}`; variant `"label_by"`. Translations: `r.<id>.name.by.<key>`,
  `r.<id>.v.<v>.label.by.<key>`, `r.<id>.s.<sid>.by.<key>` (tools/recipes/i18n/fr.json), templates `p.<template>.<part>`.
- The validator resolves every version under the gluten-free swap and each offered switch (alone and + gluten-free)
  and errors when a prep step's offered substitute has no template. Python `recipes_build.expand_steps` and JS
  `engine.expandSteps` are identical (tests/slots.test.mjs parity).
- Expanded template main steps carry `prep_key` (template id; `<tid>:boil` for `main_boil`; not set when a `by`
  override rewrote the text). The weekly Sunday guide merges equal keys across dishes (phase 3, docs/cooking.md
  "Merged preps"); preps.json `merge_scales` lists the templates whose merged hands-on time grows by 1 min per extra
  dish (rinsing, draining, wrapping); the others keep the longest part's minutes.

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
- Add-ons (`pork`, `alcohol`, `spice`, `other`) are applied AFTER the chosen diet variant, and their `steps`
  overrides would replace the diet variant's text (vegan bourguignon + wine reading "brown the beef"). When an add-on
  and a diet variant override the same step, the add-on must give the combined version for that diet variant in
  `steps_for` (the validator errors otherwise):
  ```json
  {"id": "alc", "type": "alcohol", "add": [["red_wine", 80]],
   "steps": {"s5": {"text": "Return the beef, pour in the wine ...", "active": 3, "end_text": "...", "doneness": true}},
   "steps_for": {"vg": {"s5": {"text": "Return the tempeh, pour in the wine ...", "active": 3,
                               "end_text": "The tempeh stew has simmered: add the mushrooms.", "doneness": false}}}}
  ```
  When the add-on follows diet variant X, each `steps_for[X][step]` entry is used INSTEAD of the add-on's plain
  `steps[step]` entry (other steps keep the plain overrides). It is applied on top of the diet variant's override,
  so fields it leaves out (e.g. the diet's shorter `passive`) stay; give it its own `end_text`/`doneness`/`checks`
  like any text rewrite. Only combinations that are offered need it (pork is never offered on vegan, vegetarian or
  pescatarian versions). `--show <id> vg+alc` prints a combination.
- Every switch in the approved list = one variant. Vegan/vegetarian/pescatarian variants are checked against
  ingredient flags. Alcohol and pork are add-ons to the default (non-alcoholic default is fine too: then the
  `alcohol` variant adds the wine). A variant must rewrite every step text that names a replaced ingredient and
  adjust times (chicken simmers 30-40 min, tofu 10-15; fish moves to a serve step); a 1 -> 1 `replace` of an
  ingredient written as a slot renames itself (same technique only).
- Gluten-free is NOT a variant: it is automatic through `gf_alt` in ingredients.json. Every gluten ingredient needs
  a `gf_alt` (new gluten ingredients you add must have one).
- Each version (default and every variant) must hit the slot target per serving:
  breakfast 330-500 kcal & >= 22 g protein; snack 100-260 kcal & >= 8 g; lunch/dinner 520-680 kcal & >= 33 g
  protein (aim 550-650 kcal, 35-50 g), fat <= 30 g, fibre >= 6 g. Lighten classics (lean cuts, measured oil, more
  vegetables, wholegrain) rather than dropping them. Use `replace`/`add` grams to rebalance each variant.
