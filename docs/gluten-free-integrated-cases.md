# Gluten-free: integrated-technique cases (owner decision needed)

Phase 1 of `docs/ingredient-steps-feasibility.md` added `{ingredient}` slots, so a gluten-free version renames the
gluten ingredient in its step texts, voice texts, dish name and labels. The steps below were **deliberately left
unchanged**: the gluten ingredient is cooked *inside* the dish, so renaming it would give wrong instructions. In a
gluten-free version they still name the gluten ingredient (the ingredient list and nutrition already use the
substitute). `tests/slots.test.mjs` allows exactly these texts (`tests/fixtures/gf_text_exceptions.json`) and fails
as soon as one is fixed, so the list stays current. Timings are unchanged everywhere.

## 1. The 29 integrated-technique (step, ingredient) pairs

One row per distinct step text (versions in brackets). Options: **rewrite** = a per-substitute step text/time (phase 2
`by`/`add_by` override); **exclude** = don't offer the dish to gluten-free profiles; **other** as stated.

| # | recipe | dish | step | step text | ingredient -> substitute | why a rename is not enough | suggested option |
|---:|---|---|---|---|---|---|---|
| 1 | `ar_harira` | Harira with lamb | b5 (default, m) | Add the chickpeas and the vermicelli and simmer until the pasta is soft. | pasta -> gf_pasta | The vermicelli cooks in the batch soup; gluten-free pasta falls apart over 3-4 days of reheating. | Rewrite for a per-recipe substitute: rice (a traditional harira variant), or add gluten-free vermicelli per portion at reheating. |
| 2 | `ar_harira` | Harira with lamb | b5 (vg) | Add the chickpeas, tofu and vermicelli and simmer until the pasta is soft. | pasta -> gf_pasta | The vermicelli cooks in the batch soup; gluten-free pasta falls apart over 3-4 days of reheating. | Rewrite for a per-recipe substitute: rice (a traditional harira variant), or add gluten-free vermicelli per portion at reheating. |
| 3 | `ar_mujaddara` | Mujaddara with yogurt-cucumber salad | b4 (default, vg) | Pour off the lentil water down to just covering, add the bulgur and cinnamon, cover and cook on low until the water is absorbed; fold in half the onions and put the rest on top. | bulgur -> quinoa | Bulgur is cooked by absorption in the lentil water with the lentils' timing; quinoa needs rinsing, its own water ratio and ~15 min. | Rewrite the step for quinoa, or use rice for gluten-free (classic mujaddara is made with rice). |
| 4 | `cn_dan_dan` | Dan dan noodles with pork and bok choy | s2 (default, m, vg) | Cook the noodles until just tender, adding the halved bok choy for the last minute, then drain, rinse under cold water and drain well. | wheat_noodles -> rice_noodles | Boil-then-rinse timing with the bok choy added for the last minute is set for wheat noodles; rice noodles soak or boil 3-5 min. | Rewrite the step for rice noodles (soak/boil per packet, bok choy separately). |
| 5 | `cn_mapo_tofu` | Mapo tofu with pork, broccoli and bulgur | s1 (default, doubanjiang, m, m+doubanjiang, vg, vg+doubanjiang) | Cover the bulgur with boiling salted water, put a lid on and leave until tender, then fluff and cool. | bulgur -> quinoa | Bulgur only needs soaking in boiling water; quinoa must simmer, so the soak method doesn't cook it. | Rewrite the step for quinoa (rinse + 15 min simmer); covered by the phase-2 grain template. |
| 6 | `cn_napa_hotpot` | Napa cabbage and chicken hotpot with glass noodles | s5 (p) | Add the fish balls, fish, cabbage leaves and edamame and simmer gently until the fish flakes, then add the noodles. | fish_balls -> white_fish | Fish balls are a separate processed product next to the fish; swapping them for white fish would read "add the white fish, fish, ...". | Rewrite: add more fish in chunks (merge into one fish), and relabel the variant ("Fish"). |
| 7 | `cn_sesame_noodles` | Cold sesame noodles with shredded chicken and smacked cucumber | s3 (default, vg) | Cook the noodles until just tender, adding the edamame for the last 3 minutes, then rinse under cold water and drain well. | wheat_noodles -> rice_noodles | Same as dan dan: edamame timed against wheat-noodle cooking; rice noodles cook differently. | Rewrite the step for rice noodles. |
| 8 | `cn_wonton_soup` | Pork and prawn wonton soup with bok choy | s3 (default, m, p, vg) | Put a teaspoon of filling in the centre of each wrapper, wet the edges, fold into a triangle and pinch the corners together. | wonton_wrapper -> rice_paper | Wonton wrapping, freezing and boiling relies on wheat dough; rice paper must be soaked sheet by sheet, tears, and can't be frozen and boiled. | Exclude the dish for gluten-free (or a different recipe: steamed rice-paper parcels). |
| 9 | `cn_wonton_soup` | Pork and prawn wonton soup with bok choy | s7 (default, m, p, vg) | Drop the frozen wontons, noodles, mushrooms and edamame into the boiling broth and simmer until the wontons float and the filling is cooked through. | wheat_noodles -> rice_noodles | Frozen wontons and noodles simmer together in the broth; tied to the wonton case above. | Exclude with the wonton case, or cook rice noodles separately per bowl. |
| 10 | `fr_soupe_pistou` | Soupe au pistou with white beans | s7 (default) | Bring a portion of soup to a simmer in a small pan, add the pasta and cook until tender. | pasta -> gf_pasta | The pasta cooks in a portion of soup; gluten-free pasta needs its own timing and thickens/breaks in the soup. | Rewrite: cook the gluten-free pasta separately and add it to the reheated portion. |
| 11 | `fr_soupe_pistou` | Soupe au pistou with white beans | s7 (vg) | Bring a portion of soup to a simmer in a small pan, add the pasta and the diced tofu and cook until the pasta is tender. | pasta -> gf_pasta | The pasta cooks in a portion of soup; gluten-free pasta needs its own timing and thickens/breaks in the soup. | Rewrite: cook the gluten-free pasta separately and add it to the reheated portion. |
| 12 | `it_minestrone` | Minestrone with cannellini & pesto | s6 (default, vg) | Add the pasta and simmer until al dente. | pasta -> gf_pasta | The pasta simmers in the soup until al dente; gluten-free pasta breaks up in soup. | Rewrite: cook separately and add per bowl, or use rice. |
| 13 | `it_mushroom_farrotto` | Mushroom farro-otto with egg | s5 (alc, m+alc, p+alc, vg+alc) | Add the farro, pour in the wine and let it bubble away, then add the stock dissolved in a little hot water and cook until creamy. | farro -> quinoa | Farrotto is cooked risotto-style: the farro absorbs the stock/wine for ~25 min and turns creamy; quinoa takes 15 min and doesn't go creamy. | Rewrite for quinoa ("quinotto", 15 min) or use risotto rice as the per-recipe gluten-free substitute. |
| 14 | `it_pasta_e_ceci` | Pasta e ceci (chickpea pasta soup) | s7 (default, vg) | Add the pasta and simmer, stirring now and then, until al dente. | pasta -> gf_pasta | The pasta cooks in the soup and its starch thickens the dish (the dish is the pasta + chickpeas). | Rewrite (cook gluten-free pasta separately, add at the end) and decide the gluten-free name. |
| 15 | `it_pumpkin_gnocchi` | Pumpkin & sage gnocchi with white beans | s6 (default, vg) | Crisp the gnocchi in the rest of the oil with the sage leaves in a non-stick pan over medium-high heat. | gnocchi -> potato | Crisping gnocchi in a pan has no equivalent with the gf_alt (raw potato): it's another dish. | Add a gluten-free gnocchi ingredient as gf_alt (sold in supermarkets), or exclude the dish for gluten-free. |
| 16 | `tn_brik_carrot` | Oven briks + carrot-orange salad | s4 (default, veg, veg_tofu) | Spread the filling on each brick sheet, make a hollow and crack in an egg, fold into a triangle and brush with the olive oil. | brick -> rice_paper | Spreading the filling, cracking an egg in and folding a brick triangle doesn't work with rice paper (must be soaked, tears, doesn't crisp the same in the oven). | Exclude for gluten-free, or a tested rewrite (rice-paper parcels) with its own name. |
| 17 | `tn_brik_carrot` | Oven briks + carrot-orange salad | s4 (vg) | Spread the filling on the brick sheets, fold them into triangles and brush with the olive oil. | brick -> rice_paper | Spreading the filling, cracking an egg in and folding a brick triangle doesn't work with rice paper (must be soaked, tears, doesn't crisp the same in the oven). | Exclude for gluten-free, or a tested rewrite (rice-paper parcels) with its own name. |
| 18 | `tn_brik_salad` | Oven briks + salade tunisienne | s4 (default, veg, veg_tofu) | Spread the filling on each brick sheet, make a hollow and crack in an egg, fold into a triangle and brush with the olive oil. | brick -> rice_paper | Same brik folding as above. | Exclude for gluten-free, or a tested rewrite with its own name. |
| 19 | `tn_brik_salad` | Oven briks + salade tunisienne | s4 (vg) | Spread the filling on the brick sheets, fold them into triangles and brush with the olive oil. | brick -> rice_paper | Same brik folding as above. | Exclude for gluten-free, or a tested rewrite with its own name. |
| 20 | `tn_chorba_frik` | Chorba frik + carrot-mint fromage blanc | s5 (chicken, chicken+mild) | Add the rinsed frik, the crumbled stock cube (half the usual amount) and about 450 ml water per portion, cover and simmer until the chicken and frik are tender, stirring now and then. | freekeh -> quinoa | Frik simmers 35-60 min with the meat; quinoa would turn to mush in that time. | Rewrite: quinoa added for the last 15 min (phase-2 per-substitute step), or exclude; the name "Chorba frik" needs an editorial gluten-free name. |
| 21 | `tn_chorba_frik` | Chorba frik + carrot-mint fromage blanc | s5 (default, mild) | Add the rinsed frik, the crumbled stock cube (half the usual amount) and about 450 ml water per portion, cover and simmer until the lamb is tender, stirring now and then. | freekeh -> quinoa | Frik simmers 35-60 min with the meat; quinoa would turn to mush in that time. | Rewrite: quinoa added for the last 15 min (phase-2 per-substitute step), or exclude; the name "Chorba frik" needs an editorial gluten-free name. |
| 22 | `tn_couscous_salad` | Cold couscous salad with tuna | s1 (chicken, default, vg) | Boil the kettle, pour an equal volume of boiling salted water over the couscous, cover for 5 minutes, fluff with a fork and let cool. | couscous -> quinoa | Couscous swells in boiling water in 5 min; quinoa must simmer ~15 min. | Rewrite the step for quinoa (phase-2 grain template). |
| 23 | `tn_makarouna_broccoli` | Spicy makarouna with broccoli | s7 (chicken, default, tuna, veg, vg) | Cook the pasta, adding the broccoli for the last 4 minutes, then drain. | pasta -> gf_pasta | Broccoli timed against the pasta's cooking time; gluten-free pasta has another time. | Rewrite for gluten-free pasta (packet time); decide whether "makarouna" stays as the name. |
| 24 | `tn_makarouna_courgette` | Spicy makarouna with courgette | s7 (chicken, default, tuna, veg, vg) | Cook the pasta, adding the sliced courgette for the last 3 minutes, then drain. | pasta -> gf_pasta | Courgette timed against the pasta's cooking time; gluten-free pasta has another time. | Rewrite for gluten-free pasta (packet time); decide the name. |
| 25 | `tn_malsouqa` | Tajine malsouqa with spinach & a green salad | s7 (chicken, default) | Pour into the dish, sprinkle with the rest of the cheese, fold the overhanging brick over the top and bake until set and golden. | brick -> rice_paper | The overhanging brick is folded over the filling and baked into a crust; rice paper doesn't bake crisp. | Rewrite as a crustless bake for gluten-free, or exclude the dish. |
| 26 | `tn_malsouqa` | Tajine malsouqa with spinach & a green salad | s7 (vg) | Pour into the dish, fold the overhanging brick over the top and bake until set and golden. | brick -> rice_paper | The overhanging brick is folded over the filling and baked into a crust; rice paper doesn't bake crisp. | Rewrite as a crustless bake for gluten-free, or exclude the dish. |
| 27 | `us_chicken_noodle_soup` | Chicken noodle soup | s7 (default, vg) | Add the noodles and peas and simmer until the noodles are tender. | wheat_noodles -> rice_noodles | The noodles simmer in the batch soup; rice noodles go mushy and soak up the broth in boxed portions. | Rewrite: soak the rice noodles separately and add them per bowl when reheating. |
| 28 | `us_mac_cheese` | Mac & cheese with white beans & broccoli | s2 (default, vg) | Cook the macaroni, adding the broccoli for the last 4 minutes. | pasta -> gf_pasta | The broccoli is timed against the pasta's cooking time; gluten-free macaroni cooks to a different time and breaks up when overcooked. | Rewrite the step for gluten-free pasta (packet time, broccoli for the last 4 min). |
| 29 | `us_pot_pie` | Chicken pot pie (filo top) | s6 (default, vg) | Pour the filling into a baking dish, cover with scrunched filo sheets and brush them with the rest of the oil. | filo -> rice_paper | Scrunched filo brushed with oil bakes into a crisp lid; dry rice paper baked on a stew goes leathery or chewy. | Rewrite the top for the substitute (e.g. thin potato slices or a gluten-free crumb) or exclude the dish for gluten-free. |

Distinct (recipe, step, ingredient) triples: 23. Related texts of the same cases, also left unchanged:

- `tn_brik_carrot` / `tn_brik_salad` b/s5 end text "Check the brik: ..." (the dish word, follows the brik decision).
- `us_pot_pie` s7 "Bake until the filo is golden." (follows the filo-top decision).
- `it_mushroom_farrotto` s5 in the versions without wine ("Add the farro and the stock ... until creamy"): same risotto-style technique as row(s) for s5.

## 2. Dish names and labels left as they are (editorial)

The gluten ingredient *is* the dish here, so a mechanical rename ("Express lamb quinoa", "Oven rice papers") reads
wrong. These keep their name in gluten-free versions until the owner picks a name or excludes the dish:

| recipe | name / label | gluten ingredient -> substitute |
|---|---|---|
| `cn_napa_hotpot` | label.p: Fish balls | fish_balls -> white_fish |
| `fr_cassoulet` | label.vg: Smoked tofu & veggie sausage | veg_sausage -> smoked_tofu |
| `it_pasta_e_ceci` | name: Pasta e ceci (chickpea pasta soup) | pasta -> gf_pasta |
| `it_pumpkin_gnocchi` | name: Pumpkin & sage gnocchi with white beans | gnocchi -> potato |
| `tn_brik_carrot` | name: Oven briks + carrot-orange salad | brick -> rice_paper |
| `tn_brik_salad` | name: Oven briks + salade tunisienne | brick -> rice_paper |
| `tn_bsissa` | name: Bsissa with fromage blanc & dates | bsissa_flour -> chickpea_flour |
| `tn_chorba_frik` | name: Chorba frik + carrot-mint fromage blanc | freekeh -> quinoa |
| `tn_couscous_express` | label.fish: Fish couscous (Sfax style) | couscous -> quinoa |
| `tn_couscous_express` | name: Express lamb couscous | couscous -> quinoa |
| `tn_makarouna_broccoli` | name: Spicy makarouna with broccoli | pasta -> gf_pasta |
| `tn_makarouna_courgette` | name: Spicy makarouna with courgette | pasta -> gf_pasta |
| `us_pot_pie` | name: Chicken pot pie (filo top) | filo -> rice_paper |

## 3. Renamed now, technique fixed in phase 2

34 (recipe, step, ingredient) triples (38 version-text pairs) are standalone grain/bread prep steps (e.g. `ar_kofta_tomato` b9 bulgur absorption) or
mixed steps. Phase 1 renames them ("Simmer the quinoa covered with twice its volume of water...") but keeps the
original method and time; the phase-2 prep templates (quinoa: rinse + 15 min simmer) will fix the technique:

- `ar_chickpea_fatteh` f1 (pita -> gf_bread)
- `ar_fattoush` b2 (pita -> gf_bread)
- `ar_fattoush` b4 (pita -> gf_bread)
- `ar_kofta_tomato` b1 (bread -> gf_bread)
- `ar_kofta_tomato` b9 (bulgur -> quinoa)
- `ar_koshari` b3 (pasta -> gf_pasta)
- `ar_tabbouleh_halloumi` b1 (bulgur -> quinoa)
- `fr_tartine_fromage_blanc` s3 (bread -> gf_bread)
- `it_cacciatore` s1 (farro -> quinoa)
- `it_caprese_pasta_salad` s2 (pasta -> gf_pasta)
- `it_chicken_piccata` s2 (flour -> rice_flour)
- `it_courgette_farro_prawns` s1 (farro -> quinoa)
- `it_farro_salad_tofu` s1 (farro -> quinoa)
- `it_mushroom_farrotto` s1 (farro -> quinoa)
- `it_panzanella` s2 (bread -> gf_bread)
- `it_panzanella` s3 (bread -> gf_bread)
- `it_puttanesca` s4 (pasta -> gf_pasta)
- `it_puttanesca` s5 (pasta -> gf_pasta)
- `it_ribollita` s7 (bread -> gf_bread)
- `it_tofu_ricotta_toast` s1 (bread -> gf_bread)
- `tn_bulgur_bowl_s` s1 (bulgur -> quinoa)
- `tn_bulgur_bowl_w` s1 (bulgur -> quinoa)
- `tn_chorba_frik` s5 (bulgur -> quinoa)
- `tn_couscous_express` s8 (couscous -> quinoa)
- `tn_felfel_mahchi` s2 (bulgur -> quinoa)
- `tn_lablabi` s6 (bread -> gf_bread)
- `tn_lentil_courgette` s1 (bulgur -> quinoa)
- `tn_lentil_salad` s1 (bulgur -> quinoa)
- `tn_ojja_spinach` s2 (bread -> gf_bread)
- `tn_sea_bream_mechouia` s6 (bulgur -> quinoa)
- `tn_tofu_broccoli` s1 (bulgur -> quinoa)
- `tn_tofu_courgette` s1 (bulgur -> quinoa)
- `us_mac_cheese` s5 (pasta -> gf_pasta)
- `us_sloppy_joes` s8 (bread -> gf_bread)


## 4. Owner decisions (2026-12-16): apply these in phase 2

| # | Dish | Gluten-free version |
|---|---|---|
| 1 | `ar_harira` | Rice instead of vermicelli (traditional harira variant): rice added with the chickpeas, simmered until tender |
| 2 | `ar_mujaddara` | Rice instead of bulgur (classic mujaddara): rice cooked by absorption in the lentil water with rice timing |
| 3 | `cn_dan_dan` | Rice noodles: soak/boil per packet, bok choy blanched separately |
| 4 | `cn_sesame_noodles` | Rice noodles, edamame cooked separately |
| 5 | `cn_wonton_soup` | EXCLUDED for gluten-free profiles |
| 6 | `fr_soupe_pistou` | Gluten-free pasta cooked separately, added to each reheated portion |
| 7 | `it_minestrone` | Gluten-free pasta cooked separately, added per bowl |
| 8 | `it_pasta_e_ceci` | Gluten-free pasta cooked separately, added at the end; name "Pasta e ceci (gluten-free pasta)" / fr "Pasta e ceci (pâtes sans gluten)" |
| 9 | `it_mushroom_farrotto` | Risotto rice instead of farro, risotto method (~18 min, creamy), all versions incl. wine / no wine |
| 10 | `it_pumpkin_gnocchi` | New ingredient `gf_gnocchi` (gluten-free gnocchi, supermarket) as gnocchi's gf_alt, same method |
| 11 | `tn_brik_carrot`, `tn_brik_salad` | EXCLUDED for gluten-free profiles |
| 12 | `tn_malsouqa` | Crustless bake (no sheets, oiled dish); name "Tajine malsouqa (crustless)" / fr "Tajine malsouqa sans feuilles" |
| 13 | `tn_chorba_frik` | veg/vg: lentils cooked first, quinoa added at the combine step and simmered 15 min; default/chicken: quinoa for the last 15 min of the simmer; name "Chorba with quinoa" / fr "Chorba au quinoa" |
| 14 | `tn_makarouna_broccoli`, `tn_makarouna_courgette` | Gluten-free pasta at packet time, vegetables for the same last minutes; name + "(gluten-free pasta)" / fr "(pâtes sans gluten)" |
| 15 | `us_mac_cheese` | Gluten-free macaroni at packet time, broccoli last 4 min |
| 16 | `us_chicken_noodle_soup` | Rice noodles soaked separately, added per bowl when reheating |
| 17 | `us_pot_pie` | Thin potato-slice top instead of filo (brushed with the oil, baked golden); name "Chicken pot pie (potato top)" |
| 18 | `cn_mapo_tofu` side, `tn_couscous_salad` | Phase-2 quinoa template |
| 19 | `cn_napa_hotpot` p | More white fish instead of fish balls, label "Fish" |

Names: `tn_couscous_express` keeps "couscous" with a millet/corn couscous switch, "... with quinoa" with quinoa (gluten-free default); `tn_bsissa` gluten-free name "Bsissa (barley-free)" / fr "Bsissa (sans orge)"; `fr_cassoulet` vg label in gluten-free "Smoked tofu" / fr "Tofu fumé".
Exclusion = not a generator candidate nor a swap candidate for gluten_free profiles; the recipe page says "not available gluten-free".

## 5. Implemented (phase 2, 2026-12-17)

All rows of section 4 are in the recipe sources (`by` overrides keyed `<ingredient>:<substitute>`, recipe `gf_alt`,
`gf_exclude`, `name_by`, variant `label_by`; see tools/recipes/SCHEMA.md). Choices the table left open, made by the
nightly run (easy to change):
- Full names keep the side dish: "Chorba with quinoa + carrot-mint fromage blanc", "Tajine malsouqa (crustless) with
  spinach & a green salad", "Bsissa (barley-free) with fromage blanc & dates"; French as given, completed the same way.
- `it_mushroom_farrotto` gluten-free is also renamed "Mushroom risotto with egg" (no fr yet). Risotto method split
  as the dish already was: rice par-cooked 12 min on Sunday (cooled fast), finished 6-7 min with the stock at meal time
  (~18-19 min in total, creamy).
- `ar_mujaddara`: the bulgur -> quinoa switch also gets its own text (quinoa, 15 min); `tn_chorba_frik` veg/vg (bulgur)
  and `tn_lentil_salad`/`tn_lentil_courgette` (bulgur added to the lentils) get quinoa texts (15 min before the end).
- `us_pot_pie` potato top uses the filo grams (25 g potato per portion, thin slices); `tn_malsouqa` crustless drops
  the brick (about 75 kcal less per portion).
- `cn_dan_dan` / `cn_sesame_noodles`: bok choy / edamame cooked in the same boiling water after the rice noodles are
  lifted out.
- `it_pumpkin_gnocchi`: `gf_gnocchi` (Schär, per 100 g: 177 kcal, 2.5 g protein, 38 g carbs, 0.7 g fat, 2.5 g fibre).
- `tests/fixtures/gf_text_exceptions.json` now lists only the 4 owner-chosen names that keep a gluten word
  ("pasta", "makarouna", "bsissa"); excluded dishes are skipped by the scan and checked by a dedicated test.
