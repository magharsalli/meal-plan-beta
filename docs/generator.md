# How the meal-plan generator works

Plain-English notes for the site owner. Code: `assets/engine/engine.js` (recipes, versions, Sunday
guide) and `assets/engine/generator.js` (the weekly plan). Both are plain JavaScript modules that
run in the browser and in node, with no dependencies. Tests: `node tests/engine.test.mjs`.

The engine reads the recipe-database snapshot `data/recipes.json` (written by
`tools/supabase_sync.py --snapshot`) and computes exactly what the Python builder
`tools/recipes_build.py` computes. The tests check this for every recipe and every version: macros,
batch and meal-time minutes, and the full step-by-step schedule.

## 1. What a user tells us (preferences)

| field | meaning | default |
|---|---|---|
| `cuisines` | cuisines to cook from (empty = all) | all |
| `extra_recipes` | recipe ids of OTHER cuisines the user also wants: treated as if their cuisine were chosen, but only those dishes (generation, `checkWeek`, dish selector) | none |
| `low_calorie` | 'Low calorie' box: a daily calorie MAXIMUM (`kcal_max`, 1,800 unless overridden) and lighter versions (section 1b) | false |
| `diet` | `omnivore`, `pescatarian`, `vegetarian` or `vegan` | omnivore |
| `gluten_free` | every gluten ingredient is swapped for its gluten-free alternative (`gf_alt`) | false |
| `pork`, `alcohol` | allow the pork / wine add-on versions | false |
| `mild_dinners` | dinners must not be spicy | false |
| `avoid` | ingredient ids or flags never to use (e.g. `pasta`, `nuts`) | none |
| `meals` | which meals to plan: `breakfast`, `lunch`, `snack`, `dinner` | all four |
| `batch_day` | the cooking day (the week runs Sunday..Saturday) | sunday |
| `midweek_top_up` | an evening for a 5-minute top-up (see section 4) | none |
| `kcal_max` | daily calorie maximum (hard): no day above it, each day as close below it as the dishes allow; never below the meals' floor (section 1b). Legacy `kcal_target` is read as `kcal_max` | none (1,800 with `low_calorie`) |
| `high_protein`, `protein_target_g` | 'High protein' box: a daily protein TARGET (soft, strongly weighted, never an error). Legacy `protein_min_g` is read as the target | none (100 g with `high_protein`) |
| `eggs_per_week_max` | weekly egg cap (one egg = 55 g) | none |
| `protein_style` | `classic` (the dish as written) or `high_protein` (the richest-in-protein version) | classic |
| `slow_carbs` | slow carbs: breakfasts capped in net carbs, legume dishes favoured over pasta and pastry (section 3) | false |
| `breakfast_carbs_max_g` | the breakfast cap used by `slow_carbs` (net carbs per breakfast) | 40 g |
| `favourite_dishes` | recipe ids offered first in the dish selector (section 5); never used to generate the week | none |
| `liked`, `disliked` | recipe ids to favour / never suggest | none |
| `max_repeats` | most times one dish may appear in a meal slot per week | 2 per slot |
| `pins` | weekday pins, e.g. "Tuesday dinner = my tofu dish" (section 3) | none |

### 1b. Calorie maximum, protein target and extra dishes

* **Calorie maximum** (`kcal_max`; the 'Low calorie' box = 1,800 kcal, the Advanced settings number
  overrides it). A hard rule: no generated day goes over it, and the score pulls each day as close
  below it as possible (`W.kcal_gap` per % of the maximum left unused). When no week keeps every day
  under it, the search is re-run with the limit raised by `OVER_STEPS` (25, 75, 200 kcal, then none)
  and every kcal over costs `W.kcal_over`: the least-over week is returned with `over_max: true` and
  `report` (`weekReport`: per-day `over` / `gap` / `short`, `days_over`, `max_over`). Never an error.
  `pickVersion` takes the **lightest** version of the diet tier when a maximum is set and the style is
  `classic` (`high_protein` keeps the richest-in-protein version).
* **Floor of the maximum** (`kcalFloor(meals)`): breakfast 300 + lunch 500 + dinner 500 + snack 150,
  meals eaten only (all four = 1,450, no snack = 1,300, lunch + dinner = 1,000). It only bounds the
  setting (not a dish filter): the profile form clamps to it and `normalizePrefs` raises a stored
  lower value (legacy or remote data) to it. The 1,800 default is above every floor.
* **Protein target** (`protein_target_g`; the 'High protein' box = 100 g, overridable): soft but
  strong, `W.protein_short` points per gram a day is below it, no bonus above. Shortfalls are reported
  (`report.protein_short_days`, `protein_short_total`), never an error.
* **`extra_recipes`**: e.g. `{"cuisines": ["tunisian"], "extra_recipes": ["it_minestrone", "cn_mapo_tofu"]}`
  lets the generator plan minestrone and mapo tofu (and the selector offer them) but no other Italian or
  Chinese dish. They do not count in the cuisine balance.
* **Favourites of any cuisine** (`favourite_dishes`) are offered first in the dish selector even when
  their cuisine is not chosen; as before, favourites never change generation.

## 2. Which version of a dish a user gets

Every recipe has a default version plus variants: diet variants (vegan, vegetarian, pescatarian,
meat) and add-ons (`spice` = mild version, `alcohol`, `pork`, `other` such as the `summer` swap).
`pickVersion(recipe, prefs, slot)` decides, always in this order:

1. **Diet version.** Take the default and each diet variant; drop every version that contains
   something the user can't eat (diet, pork, alcohol, avoided ingredients, gluten after the
   automatic swap). Among the rest, take the user's own diet first, then the next stricter one: a
   vegetarian gets a vegetarian version if there is one, else a vegan one; an omnivore gets the
   default. Inside that group: `classic` takes the default if it is there, else the first variant;
   `high_protein` takes the version with the most protein.
2. **Add-ons, on top, in data order:** the `spice` ("mild") variant for a dinner when
   `mild_dinners` is on and the dish is spicy; the variant named after the season (`summer`) in that
   season; the alcohol add-on if alcohol is allowed; the pork add-on if pork is allowed and the
   version is a meat one. An add-on that would break a restriction is skipped.
3. **Dinner check.** A dish that is still spicy at dinner for a `mild_dinners` user is not offered
   at dinner (it stays a lunch).

Worked example (Ayoub: vegetarian, high protein, mild dinners, winter):

* *Chorba frik* (default with lamb, spicy) at **dinner** -> `[veg, mild]`: the default is
  omnivore so it is out; `veg` is the only vegetarian version; then the `mild` add-on because the
  dish is spicy and it's a dinner. 557 kcal, 43.8 g protein. At **lunch** the same dish is `[veg]`.
* *Ojja with spinach*: the default (3 eggs, 35.8 g protein) and `veg` (2 eggs + tofu, 47 g) are
  both vegetarian; high protein picks `veg`.
* *Express couscous* has no vegetarian variant, so he gets the vegan one, `vg`.
* *Tofu & egg scramble* in summer -> `[summer]` (peppers and fresh tomato instead of spinach).

## 3. How the week is generated

`generateWeek(snapshot, prefs, season, seed)` returns 7 days, Sunday..Saturday, each with the
user's meals as `{recipe, variants}`.

**Candidates.** For every meal slot: the recipes of the chosen cuisines that are written for that
slot (or list it in `also_slots`), are in season (`all` or this season), are not disliked, have a
version for this user (section 2), and could fit the egg cap on their own.

**Hard rules (never broken).**
* season, diet, gluten, pork/alcohol, avoided ingredients, mild dinners (through the version);
* storage: a batch dish eaten more than `keeps_days` after the batch day must freeze (then the
  portions eaten from Thursday go to the freezer on Sunday), or be re-made on the top-up evening;
* eggs per week <= `eggs_per_week_max`;
* no day above `kcal_max` (when set; see section 1b for the least-over fallback);
* a dish at most `max_repeats` times in one slot (default 2). When a slot simply has too few
  dishes to fill 7 days (two breakfasts, say) the cap rises to what is needed (2 dishes -> 4 each);
* never the same dish twice on one day;
* `slow_carbs`: no breakfast above `breakfast_carbs_max_g` net carbs (40 g; this removes bsissa, 51 g).
  If no breakfast of the chosen cuisines fits, the generator says so ("no breakfast recipe fits");
* pins.

**Soft score (lower is better).** Among the weeks that pass the rules, the generator prefers the
one with the lowest score. Points, roughly "minutes of the user's life":

| term | points |
|---|---|
| Sunday batch timeline (all dishes scheduled together, section 4) | 1 per minute |
| shared Sunday work: a cooked base (grain, legume, tofu...) used by several dishes | -6 per extra dish |
| distinct fresh produce to buy | 3 each |
| hands-on minutes at meal time | 1 per minute (0.3 on the batch day) |
| the same dish again in the same slot | 30 per extra lunch/dinner, 2 per extra breakfast/snack |
| the same dish in both lunch and dinner | 4 per extra serving |
| the same dish on two consecutive days in a slot | 12 |
| two servings of a dish less than 3 days apart | 5 per missing day |
| a batch portion waiting in the fridge | 2 per day (a frozen one counts 1) |
| a liked dish | -8 per meal |
| `slow_carbs`: a pasta/brick/filo-based dish | +60 per meal |
| `slow_carbs`: a legume-based dish | -6 per meal |
| each day below `kcal_max` | 1.5 per % of the maximum left unused |
| each day above `kcal_max` (fallback only) | 20 per kcal |
| each day below `protein_target_g` | 10 per missing g |
| uneven mix of the chosen cuisines | 6 x variance |
| seeded jitter (only breaks ties; same seed = same week) | 0..0.5 per meal |

**Search.** The week is filled cell by cell, meals in the user's order; each cell takes the candidate
that gives the lowest score so far. Before accepting a candidate it checks that the rest of that
day can still stay under the calorie maximum, and that the remaining days of that slot can still all
be filled with the caps and storage rules (a small matching). If a choice leads to a dead end the
search backs up and tries the next candidate. Then it improves the finished week by hill climbing:
replace one meal, or swap two days of one slot, whenever that lowers the score, until nothing
helps. This runs twice, filling the days from Sunday and from Saturday back (the late days have the
fewest dishes that still keep and fit, so filling them first often finds a better week); the lower
score wins. `slow_carbs` only acts through the score (section 3): there is no extra search pass
without pasta/brick/filo dishes, so one still appears when no better-scoring week is found.
Everything is deterministic: the same preferences, season and seed always give the same week.

**Slow carbs: what counts.** Ingredient carbs are net carbs (EU labels). A dish is *pasta/brick/filo-based*
when pasta, gluten-free pasta, brick, filo or wheat noodles give at least a quarter of its net carbs
(makarouna, brik, malsouqa, lasagne; a spoon of vermicelli in harira does not count), and
*legume-based* when lentils, chickpeas, beans, split peas, dal, chickpea flour or legume pasta give at
least a quarter (lablabi, markat, chorba, lentil salad). Whole grains (bulgur, freekeh, oats) are
neutral. +60 is twice the cost of a repeated lunch, so a pasta dish only comes in when the alternative
is worse (e.g. a third repeat); it is a preference, not a ban (use `avoid: ["pasta"]` for a ban).
Favourites play no part here: the same preferences without `favourite_dishes` give the same week.

**Pins** (optional, no test user needs them). `{"day": "tuesday", "slot": "dinner", "recipe": ["tn_tofu_broccoli", "tn_tofu_courgette"]}`
fixes a meal. A pin may list alternatives (typically the winter and the summer version of the same
idea); the first one in season applies, and a pin with nothing in season sleeps until its season.

## 4. The Sunday guide

`weekBatchGuide(plan, prefs)` turns the week into one cooking session.

1. **Collect.** For every batch dish of the week, its batch-phase steps, with the number of
   servings = times it is eaten that week. Two versions of one dish share every identical step
   (one pot); steps that differ stay separate. Step ids get the recipe id in front
   (`tn_chorba_frik:s5`) so dishes don't clash.
2. **Scale.** Step times are written for `cook_servings` (4 for batch dishes). Up to that, times
   are unchanged; beyond it, hands-on minutes grow with the square root (8 servings of a 10-minute
   chopping step = 14.1 min). Waiting times never change.
3. **Schedule** with the same scheduler as a single recipe:
   * one cook. **Hands-on** minutes (`active`: chopping, frying, stirring) never overlap.
     **Background** minutes (`passive`: simmering, roasting, soaking, cooling) run on their own after
     the hands-on part, while the cook does something else;
   * **equipment** limits background work: 4 hob burners, 1 microwave, 1 oven at one temperature at
     a time with at most 2 dishes in it;
   * **priority**: when several steps are ready, the one with the longest chain still behind it
     goes first, so long simmers and roasts start early;
   * a step with 0 hands-on minutes (preheating) can start even while the cook is busy, and it does
     not make the cook free earlier;
   * **preheat early unless the bake is far** (owner, `PREHEAT_EARLY_MAX_GAP = 20`, Python and JS): a preheat
     stays at its earliest time when the dish goes in at most 20 min after that early preheat ends; otherwise
     it is moved later (just in time) so that it ends exactly when the dish goes in;
   * **one oven temperature at a time**: if that shift lands a preheat on a dish still in the oven at
     another temperature (Sunday guide: the tajine's 180 °C preheat while the salad roasts at 220 °C),
     the preheat gets a "not before" time (when that dish comes out) and the schedule is recomputed,
     until no two oven steps at different temperatures overlap. Same-temperature dishes still share
     the oven (2 at most), as before;
   * **split steps stay together** (`with_prev`): the parts of a long step that was split for voice
     mode (`s5`, `s5b`, `s5c`) run back to back. A `with_prev` step follows its first dependency
     (`after[0]`). The whole chain is placed when its first part is picked (dependencies of the later
     parts outside the chain must be finished by then): each part starts exactly when the previous one
     ends (end of its hands-on part, or end of its wait), its equipment reserved for those minutes.
     The cook is reserved for every hands-on part and for waits of 2 min or less between two parts;
     during a longer wait (the aubergine draining 10 min before it is mashed) other hands-on work may
     run, but only work that is over before the next part starts. Preheats inside a chain are not
     allowed (the validator refuses `with_prev` after a preheat), so the just-in-time shift never
     moves a chain part;
   * "**Meanwhile,**" is added once per background job, to the first hands-on step that starts
     while it runs (computed after the preheat shift).
4. **Evening before.** Overnight steps (soaking pulses, overnight oat jars) form a separate "the
   evening before" list and never count in Sunday's time.
5. **Storage.** For each dish: which portions stay in the fridge and which go to the **freezer**
   (portions eaten from Thursday on, when the dish freezes). With `midweek_top_up`, dishes whose
   whole Sunday part is tiny (<= 10 hands-on minutes, no equipment, no waiting: a dip, the dry mix
   of the oat jars) are re-made that evening for the portions eaten after it, so they don't break
   their fridge life; those portions are not cooked on Sunday.

It returns the evening-before list, the Sunday timeline (start, end, text, recipe, "Meanwhile"),
the total minutes, the per-dish fridge/freezer/top-up portions and any storage warning.

**Worked example: Ayoub's generated winter week.** 10 batch dishes; Sunday takes **158 minutes**
(summer: 141. It was 145 before the one-oven-temperature rule, then 156 while the courgette tajine
baked at 180 °C and had to wait for the stuffed peppers at 190 °C to come out; the tajine now bakes
at 190 °C for 3 min less and shares the oven with the peppers. His edited summer week: 133 min).
Excerpt:

```
[  0- 10] chorba    Dice the onion, celery and part of the carrots ... and crush the garlic.
[ 10- 15] chorba    Soften the diced vegetables, leek and garlic in the oil ... (hob)
[ 21- 29] salad     Peel and dice the butternut and toss it with the frozen cauliflower ...
[ 30- 51] markat    Meanwhile, simmer the lentils in plenty of water until just tender ...
[ 37- 47] salad     Preheat the oven to 220 °C.              <- shifted to end as the tray goes in
[ 38- 71] chorba    Rinse the lentils and add them with the bulgur ... simmer
[ 41- 45] couscous  Meanwhile, fry the onion in half the oil ...   <- chorba simmers meanwhile
[ 47- 78] salad     Roast, turning once ... (oven 220 °C)
```

Chorba is eaten twice (Monday dinner, Thursday lunch): the Thursday portion goes to the freezer.
Without a top-up evening the dip and the oat jars (4 days, don't freeze) are only planned up to
Thursday; Friday and Saturday get the fruit snack and the scramble.

## 5. Favourite dishes and the user's own edits

The generated week is the starting point; the user can then change **any meal**. Code: `generator.js`.

* **Slot rules** (`SWAP_FROM`): breakfast <- breakfast dishes; snack <- snack or breakfast dishes;
  lunch <- lunch dishes; dinner <- dinner dishes (plus any dish listing the slot in `also_slots`).
  A snack never fills a breakfast slot. A breakfast dish in a snack slot keeps its breakfast version.
* **Dish selector.** `swapCandidates(snapshot, prefs, plan, day, slot[, season])` lists the dishes the
  user can put in that cell: **favourites first** (`favourite_dishes`, in the user's order), then every
  other allowed dish of the user's cuisines, in season, not disliked, with a version for the user.
  Each comes with the version `pickVersion` picks (mild at dinner for `mild_dinners`) and flags
  `favourite`, `current`, `in_week` and **`fridge_warning`**: dishes eaten later than they keep are
  still offered (the user decides) but flagged, and listed after the ones that keep within each group.
  Kcal, eggs and repeats are not checked: the nutrition shown follows the edit.
* **Fridge warnings.** `fridgeWarnings(snapshot, prefs, week)` lists every cell eaten past its dish's
  fridge life; the site shows a warning on that meal. The generator itself never produces one.
* **Saved edits.** `edits = {weekKey: {"<day>.<slot>": {recipe, variants}}}`, e.g.
  `{"2026-W51": {"tuesday.dinner": {"recipe": "tn_chorba_frik", "variants": ["veg", "mild"]}}}`.
  `setEdit(snapshot, prefs, season, edits, weekKey, plan, day, slot, recipe)` adds one (version chosen
  by `pickVersion`; refuses dishes not in the selector, e.g. a snack in a breakfast slot).
  `applyEdits(week, edits, weekKey)` returns the week with the edits on top (edits on other slots
  or unknown days are ignored). `resetEdit(edits, weekKey, day, slot)` removes one edit (the cell
  shows the generated dish again); `resetWeek(edits, weekKey)` removes every edit of that week. All
  three return new objects. Because the generated week is deterministic, storing only the edits is
  enough to rebuild what the user sees.
* `weekNutrition(snapshot, prefs, week)` gives daily and average kcal/protein/carbs/fat/fibre of any
  week (generated or edited).
* **Moves (drag-and-drop on the site).** `cellAccepts(snapshot, prefs, season, recipe, slot)` is the
  selector rule for one dish (same answer and version as `swapCandidates`, cheap enough to highlight drop
  targets). `moveMode(snapshot, prefs, season, week, from, to)` with `from`/`to` = `{day, slot}`:
  `"swap"` when each cell accepts the other's dish (lunch <-> lunch, dinner <-> dinner, breakfast <->
  breakfast, snack <-> snack, and lunch <-> dinner only for dishes listing that slot in `also_slots`);
  `"place"` when only the target accepts (a breakfast dropped on a snack: the snack can't go to breakfast,
  so the source keeps its dish and the breakfast is copied); `null` otherwise (a snack onto a breakfast, a
  spicy lunch-only dish onto a mild dinner). `moveEdit(snapshot, prefs, season, edits, weekKey, plan, from,
  to)` returns `{edits, mode}`: a swap is **two edits** (one per cell), versions re-picked for the target
  slot (mild at dinner), and `setCell` drops an edit whose dish equals the generated one, so moving back
  leaves no edit.

## 6. The test user (test_ayoub)

`tools/recipes/test_users/test_ayoub.json` holds the live hand-made Tunisian plan (`expected_plan`,
winter and summer, mapped to database ids and versions) and his profile: vegetarian, high protein,
`slow_carbs`, mild dinners, at most 1,850 kcal a day (`kcal_max`), 130 g protein target, <= 14 eggs; no pins, no avoid list, no
top-up evening. His plan is rebuilt as **generated week + favourites + edits**:

* `favourite_dishes` = every dish of `expected_plan` missing from the generated week of that season.
  Today: none (the generated weeks contain every dish of his plan).
* `edits` = for each cell where the generated dish differs from his plan, an edit to his dish (all
  are valid swaps): 19 in winter, 20 in summer. Generated + edits = his plan on **every** cell.
* Fridge warnings on his edited week (both seasons): dip on Friday and Saturday, oat jar on Saturday
  (5-6 days after Sunday, past their 4-day fridge life). He chose to keep them; the site warns.

`node tests/engine.test.mjs` checks that generated + edits equals his plan on every cell, that fridge warnings only appear on cells he switched,
that each `resetEdit` brings back exactly the generated dish (and keeps the other edits), that
`resetWeek` brings back the whole generated week, that favourites don't change the generated week,
that the selector puts favourites first with the right versions (mild at dinner), and prints the
weeks, the remaining differences and the nutrition of generated vs edited weeks (winter
generated 1,794 vs edited 1,777 kcal, 143.7 vs 142.6 g protein a day). His own plan stays under the
1,850 kcal maximum every day (winter up to 1,841, summer up to 1,826); generated days peak at 1,846
(winter) and 1,841 (summer), with no pasta/brick/filo dish in either season. After a recipe or generator change,
`node tests/engine.test.mjs --update-ayoub` rewrites the favourites and edits.

## 7. Limits

* The score weights were set by hand; other sensible weights give other, equally valid weeks.
* Portions are fixed per recipe (no portion scaling), so a low `kcal_max` may not be reachable with
  the chosen dishes: the least-over week is then returned and reported (section 1b).
* Identical steps of different dishes (toasting pumpkin seeds for several dishes) are not merged.
* The search is a heuristic (best-first with backtracking, then hill climbing): it always returns
  a valid week when it finds one within its budget, but not necessarily the best possible one.
* `favourite_dishes` only orders the selector; a user who wants a dish more often must add it by
  hand (or list it in `liked`, which does change generation).
* `slow_carbs` is a soft preference: it caps breakfasts only; pasta/brick/filo lunches and dinners
  only cost score (section 3), so they still appear when the rest of the week is better with them.
