# Feasibility: ingredient-linked preparation steps

Proposal: give each ingredient its own preparation steps, and build each recipe from those steps plus its own
recipe-specific steps, so that swapping an ingredient (gluten-free `gf_alt`, the owner's switches) updates texts,
timings, names and the Sunday batch guide.

**Verdict: feasible as a hybrid, not as a full rewrite.** Only about 23-28 % of steps are pure ingredient preparation.
Every other step cooks or assembles the dish and only mentions ingredients. To fix swaps you need (1) ingredient
**name slots** in step texts and dish names, (2) **prep templates** for the roughly 30 ingredients that actually get
swapped, and (3) a few hand-written per-substitute overrides. Templating every onion and carrot costs more than it
gives back.

Method: scratch scripts (`ingsteps_analyze.py`, `ingsteps_gf.py`, `ingsteps_swap.py`, `ingsteps_templates.py` in
`%LOCALAPPDATA%/hermes/cache/scratch/`) resolve every version with `recipes_build.resolve`: the default, each variant,
and each diet variant + add-on combination. They match ingredient names and aliases in the step text and classify
each step from its clause verbs. A hand check of 40 random steps gave about 90 % agreement. Most of the errors put
prep steps in class c (for example "Cover the soy mince with boiling water...", or a sausage the matcher didn't
recognise), so a+b is a lower bound.

## 1. Step classes

Corpus: 168 recipes, 452 versions, 3,626 version-steps, **1,970 unique step texts** (one text per recipe, step id and version).

| class | meaning | unique | % | all version-steps | % |
|---|---|---:|---:|---:|---:|
| **a** single-ingredient prep | rinse/soak/cook a grain or legume, toast seeds, press/sear tofu, boil eggs, dice one vegetable | 292 | 14.8 | 546 | 15.1 |
| **b** multi-ingredient prep, decomposable | "Chop the onion, celery, parsley and coriander." | 164 | 8.3 | 368 | 10.1 |
| **c** recipe-proper | | 1,514 | 76.9 | 2,712 | 74.8 |
| — c/assembly | combine, simmer the stew, season, plate | 1,072 | 54.4 | 1,765 | 48.7 |
| — c/mixed | an extractable prep clause inside a recipe step | 134 | 6.8 | 233 | 6.4 |
| — c/storage | cool, box, reheat | 170 | 8.6 | 422 | 11.6 |
| — c/aux | preheat, boil water | 59 | 3.0 | 141 | 3.9 |
| — c/intermediate | works on a made component (sauce, kofta, filling) | 79 | 4.0 | 151 | 4.2 |

Per cuisine (unique steps):

| cuisine | steps | a | b | c (of which mixed) |
|---|---:|---:|---:|---:|
| american | 278 | 42 (15 %) | 20 (7 %) | 216 (78 %) (21) |
| arabic | 249 | 38 (15 %) | 19 (8 %) | 192 (77 %) (21) |
| chinese | 308 | 46 (15 %) | 30 (10 %) | 232 (75 %) (13) |
| french | 271 | 46 (17 %) | 26 (10 %) | 199 (73 %) (15) |
| indian | 247 | 40 (16 %) | 22 (9 %) | 185 (75 %) (8) |
| italian | 223 | 32 (14 %) | 19 (9 %) | 172 (77 %) (15) |
| tunisian | 394 | 48 (12 %) | 28 (7 %) | 318 (81 %) (41) |

By phase: batch has 1,196 steps (a 206, b 103, c 887); serve has 774 (a 86, b 61, c 627).

Examples:
- a: `it_cacciatore:s1` "Rinse the farro, cover with plenty of salted water and simmer until tender but still chewy,
  then drain." (2 min hands-on + 25 min simmer). `ar_falafel_bowl:b1` "Rinse the dried chickpeas and soak them …
  overnight." `cn_cold_tofu_bowl:s3` "Toast the sesame seeds in a dry pan until golden."
- b: `us_chicken_noodle_soup:s1` "Dice the onion, carrot, celery and leek and crush the garlic."
  `in_aloo_gobi:s4` "Chop the onion, garlic, ginger and chilli, and drain and rinse the chickpeas."
- c: `tn_chorba_frik:s5` "Add the rinsed frik, the crumbled stock cube … cover and simmer until the lamb is tender."
  `ar_kofta_tomato:b10_box` "Divide the kofta, sauce and bulgur between boxes …"
- c/mixed: `tn_lentil_salad:s1` "Rinse the lentils and simmer them …, adding the bulgur for the last 8 minutes." The
  bulgur shares the lentils' pot, so this step can't be split cleanly.

The templates would also be fragmented: the a+b steps (845 ingredient-prep occurrences) contain **168 distinct
(ingredient, prep kind) pairs**. The top 25 pairs cover 63 % of them, the top 50 cover 78 % and the top 100 cover
92 %. The same job is also worded differently from recipe to recipe: brown-rice cooking has 7 wordings, covering two
methods (absorption, or plenty of water then drain); lentil cooking has 6 and chickpea draining has 6.

## 2. Swap-relevant ingredients

Today `resolve(..., glutenFree)` swaps only the ingredient id: grams and nutrition change, but text, timing and names
stay the same. **86 recipes (260 versions) contain a gluten ingredient. 508 version-steps (249 unique texts) name
one, and 125 version names in 43 recipes contain the gluten word** (for example "Kofta in tomato sauce with bulgur",
"Chorba frik", "Oven briks", "Dan dan noodles").

What the gluten-free swap needs for each (step, ingredient) pair, 254 pairs in total:

| outcome | pairs | % | example |
|---|---:|---:|---|
| already correct (the generic word fits the substitute) | 71 | 28 | "Cook the spaghetti until al dente" (gf pasta), bread, oats, tortilla, flour |
| **name slot only** (same technique) | 116 | 46 | "Divide the kofta, sauce and bulgur between boxes", every soy sauce→tamari step (50) |
| fixed by a prep template (standalone prep step) | 30 | 12 | `ar_kofta_tomato:b9` bulgur absorption becomes quinoa rinse + 15 min simmer |
| template after splitting a mixed step | 8 | 3 | `it_puttanesca:s5` "Drain the spaghetti and toss it in the pan …" |
| **integrated technique: needs recipe-level text** | 29 | 11 | `tn_chorba_frik:s5` (frik simmered 35-60 min in the soup; quinoa would turn to mush), `tn_brik_*:s4` (fold/brush brick vs rice paper), `cn_wonton_soup`, `it_pumpkin_gnocchi` (gnocchi→potato is another dish), `ar_mujaddara:b4` (bulgur cooked in the lentil water) |

Result: **178 unique step texts need a gluten-free change, 111 of them only a name change.**

Per ingredient:

| ingredient → gf_alt | recipes / versions | steps | already OK | name slot | template | recipe-level |
|---|---|---:|---:|---:|---:|---:|
| soy_sauce → tamari | 17 / 58 | 50 | – | 50 | – | – |
| bulgur → quinoa | 13 / 44 | 39 | – | 24 | 8+5 split | 2 |
| bread → gf_bread | 16 / 46 | 35 | 26 | – | 9 | – |
| farro → quinoa | 4 / 17 | 23 | – | 18 | 4 | 1 |
| pasta → gf_pasta | 12 / 37 | 20 | 5 | – | 3+3 split | 9 (cook-in-soup, cook with broccoli) |
| wheat_noodles → rice_noodles | 4 / 11 | 15 | 11 | – | – | 4 |
| flour → rice_flour | 8 / 23 | 14 | 13 | – | 1 | – |
| tortilla → corn_tortilla | 2 / 6 | 9 | 9 | – | – | – |
| pita → gf_bread | 3 / 6 | 8 | – | 5 | 3 | – |
| oats → gf_oats | 4 / 7 | 7 | 7 | – | – | – |
| shaoxing, doubanjiang, bsissa, granola | 9 / 18 | 16 | – | 16 | – | – |
| brick / filo / wonton → rice_paper | 5 / 17 | 10 | – | 1 | 1 | 8 |
| couscous / freekeh → quinoa | 3 / 10 | 6 | – | 2 | 1 | 3 |
| gnocchi → potato, fish_balls → white_fish | 2 / 3 | 2 | – | – | – | 2 |

The owner's switches:

| switch | recipes / versions | steps naming it | what the swap needs |
|---|---|---:|---|
| tofu source (Super U / Asian shop) | 89 / 120 | 201 | **nothing**: same name, same technique (price only) |
| canned → dry chickpeas | 39 / 74 (canned); dry is used only in `ar_falafel_bowl` | 89 (33 say drain/rinse) | new overnight soak + 60-90 min simmer before the first use: **a template is the right tool** (one rule covers 74 versions) |
| bulgur → quinoa | same numbers as the gluten-free row | 39 | 8 standalone cook/soak steps; 24 references; 3 cooked in the dish (`mujaddara`, `chorba`, `lentil_salad`) |
| TVP / lentils | existing variants | 41 / 46 | already handled by variants |

## 3. Proposed data model (hybrid)

**3.1 Ingredient nouns and slots.** Add to `ingredients.json`:

```json
"bulgur": {..., "noun": {"en": "bulgur", "fr": "boulgour", "ar": "البرغل"}, "kind": "grain",
           "prep": {"cook": "grain_absorb", "soak": "grain_soak"}},
"quinoa": {..., "noun": {"en": "quinoa", "fr": "quinoa"}, "kind": "grain",
           "prep": {"cook": "grain_rinse_simmer"}}
```

Recipe texts, `end_text`, `checks`, dish names and variant labels refer to the swappable ingredient by its id:
`"Divide the kofta, sauce and {bulgur} between boxes"`, name `"Kofta in tomato sauce with {bulgur}"`. `resolve()`
already builds a substitution map: variant `replace`, `gf_alt`, and later the user's switches (one generic `subs` map:
`{bulgur: quinoa, chickpea: chickpea_dry}`). Each `{x}` is rendered as the noun of the ingredient that replaces x in
this version. French needs article and gender forms (`{le:bulgur}` gives "le boulgour" / "le quinoa"; "la semoule"
must not become "la quinoa"), so a noun carries `{sg, def}` per language. Only swappable ingredients get tokens
(about 30 ids); "onion" stays plain text.

**3.2 Prep templates (`tools/recipes/preps.json`).** One entry per prep kind, with parameters per ingredient:

```json
"grain_rinse_simmer": {
  "parts": [{"text": "Rinse the {ing} and simmer it in salted water until tender, then drain.",
             "active": 2, "passive": "{t}", "equip": "hob",
             "end_text": "The {ing} is cooked: drain it.", "doneness": true}],
  "params": {"quinoa": {"t": 15}, "farro": {"t": 25}, "freekeh": {"t": 35}, "brown_rice": {"t": 30}}},
"legume_ready": {
  "by": {"chickpea":     {"parts": [{"text": "Drain and rinse the chickpeas.", "active": 1}]},
         "chickpea_dry": {"parts": [{"text": "Rinse the dried chickpeas and soak them in plenty of cold water.",
                                     "active": 2, "passive": 600, "overnight": true},
                                    {"text": "Drain, cover with fresh water and simmer until tender.", "active": 2,
                                     "passive": 75, "equip": "hob", "with_prev": true,
                                     "end_text": "Check the chickpeas: they should crush easily.", "doneness": true}]}}}
```

A recipe step references a template instead of carrying its own text:

```json
{"id": "b9", "phase": "batch", "use": "cook", "of": "bulgur", "after": [],
 "extra": "then spread it out to cool"}
```

At resolve time, `of` goes through the substitution map (bulgur→quinoa). The step takes the template of the
**resolved** ingredient (`ING[quinoa].prep.cook`) and expands it into ordinary steps. They keep the recipe's `id`,
`phase` and `after`; a multi-part template produces `b9`, `b9b`, … with `with_prev`, and later steps depend on the
last part. Fields set on the recipe step win (`text`, `passive`, …), so odd wordings can stay.

**3.3 Recipe-level overrides per resolved ingredient** (the 29 integrated-technique steps). This uses the same idea
as `steps_for`, keyed by the substitute instead of the variant:

```json
{"id": "s5", "text": "Add the rinsed {freekeh}, the crumbled stock cube …", "passive": 60,
 "by": {"quinoa": {"text": "Add the stock cube and water …", "passive": 45, "end_text": "…"}},
 "add_by": {"quinoa": [{"id": "s5q", "text": "Add the rinsed quinoa for the last 15 minutes.", …}]}}
```

The validator errors when a version, under any gluten-free or switch combination it offers, resolves a `use`/`by`
to an ingredient that has no template. This guarantees that every gluten-free version has correct text.

**3.4 How existing features fit**
- **Variants / steps_for**: unchanged. `replace` feeds the same substitution map, so a variant that only swaps an
  ingredient no longer needs to rewrite the text of steps that use tokens.
- **Scheduler, with_prev, voice fields, cooking.js**: unchanged, because they consume steps after expansion.
  `loadSnapshot` and `supabase_sync` must ship `preps` and `noun` so the JS engine can expand at runtime. This has to
  happen on the client, because the gluten-free setting and switches are per-user choices made in the browser.
- **Sunday merging**: today `weekBatchGuide` merges only identical steps of *versions of the same dish*. The
  generator's `shared_base` is only a score bonus; the guide still cooks rice once per dish. Expanded template steps
  carry `prep_key = cook:brown_rice`, so the guide can merge them **across dishes** (one pot of rice for 3 dishes,
  servings summed, `after` links remapped). This is the batch-time gain the owner is after. Brown-rice cooking
  alone appears in 35 recipes.
- **i18n**: template texts get keys `p.<template>.<part>` instead of one key per recipe step, so translating about
  30 templates covers about 600 version-steps. Recipe texts keep their `r.<rid>.s.<sid>` keys and add `{tokens}`.

## 4. Effort and risk

| | A. full model (every step decomposed) | **B. hybrid (recommended)** | C. per-swap text overrides only |
|---|---|---|---|
| templates | about 168 (ingredient, kind) × 3 languages ≈ 500 texts | about 25-30 (grains, legumes, tofu, TVP, wrappers, bread) | 0 |
| steps rewritten | 456 a/b + 134 mixed splits + tokens in about 1,500 c steps | about 40 standalone prep steps → `use`; about 250 token insertions (scripted); about 30 hand overrides (`by`) | **178 gluten-free texts** + 125 names/labels (43 recipes) + about 2 `add_steps` × 74 versions for dry chickpeas; every new switch adds more |
| automatic | tokens; a steps with canonical wording (about 60 %) | tokens (a fixed list of words per ingredient, high precision) and standalone grain/legume steps | none |
| manual | b splits (time apportionment), every non-canonical wording, fr/ar list grammar ("dice the onion, carrot and celery") | the 29 integrated steps; gluten-free dish names (editorial: what is "Chorba frik" with quinoa?) | all of it |
| engine | large: expansion and grammar in py/js | medium: tokens + subs + expansion + cross-dish merge, about 150 lines each in py/js | small: a `gf` override hook |
| risk | splitting 164 b steps turns about 3 Done taps into 1 per job (voice UX regression), changes active-minute rounding and every schedule/test_ayoub baseline | low if migrated under the byte-identical rule below | text drift: nothing ties an override to its ingredient |
| size | about 3-4 weeks | about 4-6 days | about 3-4 days now, growing with each switch |

**Keeping parity and the 2,500+ tests green.** Migrate with a golden check: for every version and add-on combination
*without* substitution, the expanded steps (text, active, passive, equip, after, voice fields) must equal today's
resolved steps byte for byte. Use the same apply-then-verify scripts that were used for the cooling/boxing split.
Templates take an optional `text` override from the recipe step, so normalising wordings is a separate later
decision. After that, the existing Python↔JS parity tests (resolve, schedule, weekBatchGuide, cooking.js) only need
a second pass with `glutenFree: true` and with each switch. test_ayoub stays unchanged until cross-dish merging is
switched on, which needs `--update-ayoub`.

**What can't be automated:** techniques built into the dish (frik or bulgur cooked in the soup or the lentil water,
pasta cooked in the soup, brick lining and folding, wonton wrapping, gnocchi→potato), dish names that are the gluten
ingredient (couscous, makarouna, brik, dan dan noodles), and the fr/ar gender and article forms of nouns.

## 5. Recommendation and phases

**Status (phase 3 done, Dec 2026).** Template-expanded steps carry `prep_key` (the template id, `pasta_cook:boil`
for the boil form; the auto dry-chickpea simmer too), identical in Python `expand_steps` and JS `expandSteps`.
`weekBatchGuide` merges Sunday-session batch steps with the same key across dishes (`engine.mergePrepSteps` =
`recipes_build.merge_prep_steps`, parity-tested): only templates with a wait (passive > 0), only steps without an
upstream step in the session (overnight soaks stay per dish, as before); text = template text + "In one go: 105 g
quinoa (70 g for ..., 35 g for ...)", active = max of the parts + 1 per extra dish for the templates listed in
preps.json `merge_scales`, passive = max, equipment/end_text/checks once, dependents wait for the merged step;
batch.html and the voice week session show one step with every dish named. **Measured gain is negligible**: keys
exist only when a gluten-free swap (or a switch) expands a template, and the guide applies no switches yet, so
test_ayoub's own weeks are unchanged (winter 161 min / 62 steps, summer edited 134 min / 52 steps); with
gluten-free on the same dishes one quinoa pot merges per season (163 -> 162 and 136 -> 135 min, one step fewer);
20 random weeks (seeds 5000-5019, half gluten-free): 1 merge, 0.05 min saved on average. Two pots simmer in
parallel already, so a merge saves at most the duplicated hands-on minute. The real gain would need the recipes'
own grain/legume steps (brown rice in 35 recipes) keyed too, without a swap: an owner decision (it changes the
merged step's wording vs the recipe's own text).

**Status (phase 2 done, Dec 2026).** `tools/recipes/preps.json` holds 29 prep templates (bulgur, quinoa, couscous,
millet and corn couscous, freekeh, farro, basmati/brown/risotto rice, pasta and gluten-free pasta, wheat and rice
noodles, canned and dry chickpeas, lentils, tofu press/sear, smoked tofu, TVP soak, brick and rice-paper sheets,
bread and gluten-free bread toast, oats and gluten-free oats, gnocchi and gluten-free gnocchi), the offered switches
(bulgur -> quinoa, couscous -> millet/corn couscous, canned -> dry chickpeas at 0.4 g dry per g cooked) and one auto
rule (dry chickpeas: overnight soak + 75 min simmer inserted before every step naming chickpeas, in 74 versions). 20
standalone prep steps reference a template (`prep`), and the owner's section-4 decisions in
`docs/gluten-free-integrated-cases.md` are per-substitution overrides (`by`, recipe `gf_alt`, `gf_exclude`,
`name_by`, `label_by`). Without a swap all 452 versions keep byte-identical texts and identical minutes/dependencies
(`tests/fixtures/slots_head.json`, `steps_head.json`); Python/JS parity covers gluten-free, two switch sets and both.
Gluten words left in gluten-free versions: only the 4 names the owner chose ("Pasta e ceci (gluten-free pasta)",
"Bsissa (barley-free) ...", "Spicy makarouna ... (gluten-free pasta)" x2); 3 dishes are excluded. Phase 3 (cross-dish
merge in weekBatchGuide, `prep_key`): see above.

**Status (phase 1 done, Dec 2026).** Every ingredient has a sentence noun (`noun.en`, forms `pl`/`crumbs`/pasta
shapes/`adj`; text_i18n `i.<id>.n[.<form>]` for fr/ar later). One substitution layer in Python `resolve_full` and JS
`resolve` (variant 1 -> 1 replace, user `switches`, gluten-free `gf_alt`) records `subs` and renders slots in step
texts, end_text, checks, dish names and variant labels at resolve time; Python/JS parity is tested for every version
with gluten-free on, with switches and both (`tests/slots.test.mjs`). 338 slots were inserted by script (309 in
step/voice texts, 20 dish names, 9 labels). Golden check: all 452 versions without a swap render byte-identical
texts, names and labels to the pre-slot sources. Gluten-free: 260 versions, 747 texts renamed; the only gluten
words left are the 29 integrated-technique step texts (23 recipe/step/ingredient triples, + 3 related texts) and 13
dish-identity names/labels, listed with suggested options in `docs/gluten-free-integrated-cases.md` for the owner.
No timing changed and no prep template was written (phase 2); the 34 standalone prep steps are renamed but keep the
original method/time until then.

1. **Phase 1, slots (about 2 days).** Add `noun` (en, fr later) and a generic `subs` layer in `resolve` (gf_alt,
   variant replace, user switches), with `{id}` tokens in texts, voice fields, names and labels for the about 30
   swappable ids. Insert tokens with a script, then run the golden check. This fixes 187 of 254 gluten-free pairs
   (already OK + name only) and the 125 names, and makes the tofu, soy and bread switches free.
2. **Phase 2, templates for swappable ingredients (about 2 days).** Add about 25-30 templates: grain cook/soak
   (bulgur, quinoa, couscous, millet, farro, freekeh, rice, brown rice), pasta and noodles, legume_ready (canned/dry
   chickpeas, lentils), tofu press/sear, TVP soak, wrappers, bread toast. Convert the about 40 standalone steps,
   write `by` overrides for the 29 integrated ones, and add the validator rule "every offered substitution resolves".
   The canned→dry chickpea switch then works in 74 versions.
3. **Phase 3, cross-dish merge in weekBatchGuide (about 1 day + test_ayoub refresh).** Merge identical `prep_key`
   batch steps across dishes and measure the Sunday minutes saved on test_ayoub.
4. **Phase 4, optional.** Add vegetable cut templates (onion, garlic, carrot: the top 3 pairs, 198 occurrences) only
   if merged "dice all the week's onions at once" turns out to be worth it. Defer the fr/ar list grammar until then.

Don't decompose every step (option A): about 77 % of steps are recipe-proper, and the gain on non-swapped vegetables
is only cosmetic. Don't pick option C either: it fixes gluten-free once but scales linearly with every new switch
and doesn't help batch merging.
