"""Single source of truth for the site content (English strings + structure).

Run:  python tools/content.py   -> writes data/site.json and data/i18n/en.json
French/Arabic live in data/i18n/fr.json and data/i18n/ar.json (same keys).
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = {}  # i18n key -> English text


def t(key, text):
    S[key] = text
    return key


# ---------------------------------------------------------------- ingredients
# id: (aisle, kcal, protein, net carbs, fat, fibre) per 100 g, english name
ING = {
    "fromage_blanc": ("dairy", 46, 7.5, 4, 0.2, 0, "Fromage blanc 0%"),
    "egg": ("dairy", 140, 12.5, 0.5, 10, 0, "Eggs"),
    "cottage": ("dairy", 100, 11, 3, 4.5, 0, "Cottage cheese"),
    "ricotta": ("dairy", 140, 9.5, 3, 10, 0, "Ricotta"),
    "baby_spinach": ("produce", 23, 2.9, 1.5, 0.4, 2.2, "Baby spinach"),
    "shallot": ("produce", 72, 2.5, 14, 0.1, 3.2, "Shallots"),
    "pepitas": ("pantry", 560, 30, 5, 49, 6, "Pumpkin seeds (pepitas)"),
    "flax": ("pantry", 534, 18, 1.6, 42, 27, "Ground flaxseed (linseed)"),
    "rapeseed_oil": ("pantry", 900, 0, 0, 100, 0, "Rapeseed (colza) oil"),
    "salt": ("pantry", 0, 0, 0, 0, 0, "Iodised salt"),
    "vinegar": ("pantry", 20, 0, 0.3, 0, 0, "Red wine vinegar"),
    "mustard": ("pantry", 150, 7, 4, 11, 4, "Dijon mustard"),
    "skyr": ("dairy", 60, 10, 4, 0.2, 0, "Skyr 0%"),
    "apple": ("produce", 52, 0.3, 12, 0.2, 2.4, "Apples"),
    "grana": ("dairy", 390, 33, 0, 28, 0, "Grated Grana Padano"),
    "emmental": ("dairy", 380, 28, 0, 30, 0, "Grated emmental"),
    "tofu": ("protein", 125, 13, 1.5, 7.5, 1, "Firm tofu"),
    "tvp": ("protein", 340, 50, 15, 1.5, 17, "Textured soy protein (TVP), dry"),
    "lentil": ("protein", 340, 24, 46, 1.5, 12, "Green lentils, dry"),
    "chickpea": ("protein", 130, 7.5, 17, 2.5, 7, "Chickpeas, cooked"),
    "oats": ("grains", 370, 13, 58, 7, 10, "Rolled oats"),
    "bulgur": ("grains", 350, 12, 64, 1.5, 10, "Bulgur, dry"),
    "quinoa": ("grains", 368, 14, 57, 6, 7, "Quinoa, dry"),
    "pasta": ("grains", 350, 13, 62, 2.5, 8, "Wholewheat pasta, dry"),
    "couscous": ("grains", 355, 12, 68, 1.8, 6, "Semi-wholewheat couscous, dry"),
    "bread": ("grains", 250, 9, 42, 4, 6, "Wholegrain bread"),
    "brick": ("grains", 300, 8, 62, 1.5, 2, "Brick pastry sheets"),
    "tomato_pulp": ("pantry", 22, 1.1, 3.5, 0.2, 1.2, "Canned diced tomatoes"),
    "tomato_paste": ("pantry", 85, 4.5, 14, 0.4, 4, "Tomato paste"),
    "harissa": ("pantry", 70, 3, 8, 3, 5, "Harissa"),
    "capers": ("pantry", 23, 2.4, 1.7, 0.9, 3, "Capers"),
    "oil": ("pantry", 900, 0, 0, 100, 0, "Olive oil"),
    "walnut": ("pantry", 690, 15, 7, 65, 6.5, "Walnuts"),
    "stock": ("pantry", 250, 10, 30, 10, 0, "Vegetable stock cube"),
    "cumin": ("spices", 375, 18, 34, 22, 10, "Ground cumin"),
    "carvi": ("spices", 330, 20, 12, 15, 38, "Caraway (carvi)"),
    "coriander": ("spices", 300, 12, 13, 18, 42, "Ground coriander"),
    "paprika": ("spices", 280, 14, 20, 13, 35, "Paprika"),
    "ras": ("spices", 300, 12, 30, 12, 30, "Ras el hanout"),
    "mint_dried": ("spices", 280, 20, 20, 6, 40, "Dried mint"),
    "cinnamon": ("spices", 250, 4, 30, 1.2, 53, "Ground cinnamon"),
    "oregano": ("spices", 270, 9, 26, 4, 42, "Dried oregano"),
    "strawberry_frozen": ("frozen", 32, 0.7, 6, 0.3, 2, "Frozen strawberries"),
    "spinach_frozen": ("frozen", 23, 2.9, 1.5, 0.4, 2.2, "Frozen chopped spinach"),
    "couscous_veg_frozen": ("frozen", 30, 1.2, 5, 0.2, 2.3, "Frozen couscous vegetables"),
    "broccoli_frozen": ("frozen", 34, 2.8, 4, 0.4, 2.6, "Frozen broccoli"),
    "cauliflower_frozen": ("frozen", 25, 1.9, 3, 0.3, 2, "Frozen cauliflower florets"),
    "butternut": ("produce", 45, 1, 10, 0.1, 2, "Butternut squash"),
    "carrot": ("produce", 36, 0.8, 6.5, 0.3, 2.7, "Carrots"),
    "turnip": ("produce", 22, 0.8, 3.5, 0.2, 2, "Turnips"),
    "cabbage": ("produce", 28, 1.5, 4, 0.2, 2.5, "Savoy cabbage"),
    "leek": ("frozen", 30, 1.5, 4.5, 0.3, 2.2, "Frozen sliced leeks"),
    "onion": ("produce", 34, 1.2, 6, 0.2, 1.8, "Onions"),
    "lemon": ("produce", 29, 1, 6, 0.3, 2.8, "Lemons"),
    "parsley": ("produce", 36, 3, 4, 0.8, 3.3, "Flat parsley"),
    "garlic": ("produce", 130, 6, 26, 0.5, 2, "Garlic"),
    "clementine": ("produce", 47, 0.9, 10, 0.2, 1.7, "Clementines"),
    "orange": ("produce", 47, 0.9, 9.5, 0.1, 2.2, "Oranges"),
    "pear": ("produce", 57, 0.4, 12, 0.1, 3.1, "Pears"),
    "fennel": ("produce", 25, 1.2, 3, 0.2, 3, "Fennel"),
    "radish": ("produce", 16, 0.7, 2, 0.1, 1.6, "Radishes"),
    "celery": ("produce", 16, 0.7, 2, 0.2, 1.6, "Celery sticks"),
    "tomato": ("produce", 18, 0.9, 3, 0.2, 1.2, "Tomatoes"),
    "pepper": ("produce", 26, 1, 4.5, 0.3, 1.8, "Peppers"),
    "courgette": ("produce", 17, 1.2, 2.2, 0.3, 1, "Courgettes"),
    "aubergine": ("produce", 25, 1, 3, 0.2, 3, "Aubergine"),
    "cucumber": ("produce", 13, 0.6, 2, 0.1, 0.7, "Cucumbers"),
    "cherry_tomato": ("produce", 20, 1, 3.5, 0.2, 1.3, "Cherry tomatoes"),
    "mint_fresh": ("produce", 44, 3.3, 5, 0.7, 6.8, "Fresh mint"),
    "nectarine": ("produce", 44, 1, 9, 0.3, 1.7, "Nectarines / peaches"),
    "apricot": ("produce", 48, 1.4, 9, 0.4, 2, "Apricots"),
    "watermelon": ("produce", 30, 0.6, 7.5, 0.2, 0.4, "Watermelon"),
    # world dishes
    "red_lentil": ("protein", 345, 24, 52, 1.5, 11, "Red lentils, dry"),
    "kidney_bean": ("protein", 110, 7.5, 14, 0.5, 6.5, "Red kidney beans, canned (drained)"),
    "white_bean": ("protein", 100, 7, 13, 0.5, 6, "White beans, canned (drained)"),
    "peanut_butter": ("pantry", 600, 25, 12, 50, 6, "Peanut butter (100% peanuts)"),
    "soy_sauce": ("pantry", 60, 8, 5, 0.1, 0.8, "Soy sauce"),
    "curry": ("spices", 325, 14, 25, 14, 33, "Curry powder"),
    "ginger": ("spices", 335, 9, 58, 4, 14, "Ground ginger"),
    # mapo tofu chilli paste: switch between harissa (default) and doubanjiang
    "mapo_chilli": ("pantry", 70, 3, 8, 3, 5, "Chilli paste for mapo tofu"),
    "doubanjiang": ("pantry", 180, 8, 15, 10, 5, "Chilli bean paste (doubanjiang)"),
}
for k, v in ING.items():
    t(f"i.{k}", v[6])
for a, n in {"dairy": "Dairy & eggs", "protein": "Protein", "grains": "Grains & bread", "produce": "Fruit & vegetables",
             "frozen": "Frozen", "pantry": "Pantry", "spices": "Spices"}.items():
    t(f"aisle.{a}", n)

# Super U-only mode: TVP is not sold there -> per gram of TVP use lentils + tofu
SUBS = {"tvp": [["lentil", 0.85], ["tofu", 1.7]]}

# ---------------------------------------------------------------- recipes
R = []


def recipe(id, season, kind, name, desc, ings, steps, uses=(), time=10, batch_portions=None,
           storage=None, steps_superu=None, fresh_only=False, keeps_days=None, freezes=None,
           flags=(), world=False):
    r = dict(id=id, season=season, kind=kind, ingredients=[list(x) for x in ings], uses=[list(u) for u in uses],
             time=time, name=t(f"r.{id}.name", name), desc=t(f"r.{id}.desc", desc),
             steps=[t(f"r.{id}.s{i+1}", s) for i, s in enumerate(steps)])
    if flags:    # strong-dish flags (kept for lunch): "spicy", "acidic" (tomato/citrus/garlic-heavy), "rich" (fatty)
        r["flags"] = list(flags)
    if world:    # world-dish component (base) or meal; bases are hidden from the recipe index
        r["world"] = True
    if steps_superu:
        r["steps_superu"] = [t(f"r.{id}.su{i+1}", s) for i, s in enumerate(steps_superu)]
    if batch_portions:
        r["batch_portions"] = batch_portions
    if storage:
        r["storage"] = t(f"r.{id}.storage", storage)
    if keeps_days:
        r["keeps_days"] = keeps_days
    if freezes is not None:
        r["freezes"] = freezes
    r["fresh_only"] = fresh_only
    R.append(r)


# ---- bases (batch components), quantities per portion
recipe("chorba", "winter", "base", "Lentil chorba",
       "Tunisian lentil and frik soup, the backbone of winter lunches. Cooked mild; the harissa goes in at lunch.",
       [("lentil", 85), ("bulgur", 6), ("oil", 2), ("onion", 40), ("carrot", 60), ("celery", 30), ("leek", 20),
        ("tomato_paste", 15), ("paprika", 1), ("cumin", 1), ("coriander", 1), ("garlic", 2), ("stock", 1.5)],
       ["Rinse the lentils.",
        "Dice the onion, carrot, celery and leek. Soften them in the oil for 5 min with the garlic.",
        "Stir in the tomato paste, paprika, cumin and coriander; cook 1 min. (No harissa in the pot: it's added per bowl at lunch, so the same soup works as a mild dinner.)",
        "Add lentils, bulgur, the crumbled stock cube (half the usual amount, or a low-salt cube) and 450 ml water per portion. Simmer 30 min, stirring now and then."],
       time=40, keeps_days=4, freezes=True,
       storage="Fridge 4 days, freezer 3 months. Reheat until it bubbles.")
recipe("tvp_mince", "both", "base", "TVP mince (kefta-style)",
       "Cheap, high-protein soy mince in a cumin-tomato sauce. Cooked mild for dinners; harissa is added at lunch.",
       [("tvp", 60), ("oil", 3), ("onion", 50), ("garlic", 3), ("tomato_pulp", 100), ("tomato_paste", 15),
        ("cumin", 1), ("carvi", 1), ("paprika", 2), ("stock", 3)],
       ["Dissolve the stock cube in boiling water (130 ml per portion) and pour it over the TVP. Leave 10 min.",
        "Fry the chopped onion and garlic in the oil for 4 min.",
        "Add tomato paste, cumin, carvi and paprika; stir 1 min (no harissa: it's added per bowl at lunch).",
        "Add the soaked TVP and the diced tomatoes. Cook 10 min until thick and fairly dry."],
       steps_superu=[
        "Simmer the lentils in plenty of water for 20 min, then drain. (No TVP at Super U: lentils + tofu replace it.)",
        "Fry the chopped onion and garlic in the oil for 4 min, then add the crumbled tofu and brown it 5 min.",
        "Add tomato paste, cumin, carvi and paprika; stir 1 min (no harissa: it's added per bowl at lunch).",
        "Add the lentils, the diced tomatoes and the stock cube. Cook 10 min until thick."],
       time=25, keeps_days=4, freezes=True, storage="Fridge 4 days, freezer 3 months.")
recipe("omek_houria", "winter", "base", "Omek houria",
       "Tunisian mashed carrot salad with caraway and a little harissa (kept light so it also works at dinner). Served cold.",
       [("carrot", 170), ("garlic", 1.5), ("harissa", 3), ("carvi", 1), ("cumin", 0.5), ("oil", 2), ("salt", 0.3)],
       ["Peel and slice the carrots. Steam or boil them 15 min until very soft.",
        "Drain well and mash roughly with a fork.",
        "Mix in crushed garlic, a little harissa, carvi, cumin and oil. Salt to taste. Add more harissa or lemon to your own bowl at lunch, not to the box."],
       time=20, keeps_days=4, freezes=True, storage="Fridge 4 days; freezes well.")
recipe("roast_veg", "winter", "base", "Harissa roasted cauliflower & butternut",
       "One oven tray, used in the winter salads.",
       [("cauliflower_frozen", 150), ("butternut", 100), ("harissa", 5), ("cumin", 1), ("salt", 0.3)],
       ["Heat the oven to 220 °C. Peel and dice the butternut.",
        "Toss the cauliflower florets (straight from frozen) and butternut with harissa, cumin and a pinch of salt.",
        "Spread on a lined tray and roast 30 min, turning once."],
       time=35, keeps_days=5, freezes=False, storage="Fridge 5 days.")
recipe("markat", "winter", "base", "Marqet sebnakh (spinach & chickpea stew)",
       "Tunisian spinach stew with chickpeas and soy, adapted to be lean, quick and mild enough for dinner.",
       [("spinach_frozen", 300), ("chickpea", 130), ("tvp", 30), ("tomato_pulp", 60), ("tomato_paste", 10),
        ("onion", 40), ("oil", 3), ("paprika", 1), ("cumin", 0.5), ("garlic", 2), ("coriander", 1)],
       ["Soak the TVP in boiling water 10 min.",
        "Fry the onion and garlic in the oil 4 min. Add tomato paste, paprika, cumin and coriander (no harissa: it's eaten at dinner).",
        "Add the frozen spinach, diced tomatoes, chickpeas and TVP. Simmer 15 min, uncovered, until thick."],
       steps_superu=[
        "Cook the lentils 20 min and drain (they replace the TVP).",
        "Fry the onion and garlic in the oil 4 min. Add the crumbled tofu, tomato paste, paprika, cumin and coriander (no harissa: it's eaten at dinner).",
        "Add the frozen spinach, diced tomatoes, chickpeas and lentils. Simmer 15 min until thick."],
       time=25, keeps_days=4, freezes=True, storage="Fridge 4 days, freezer 3 months.")
recipe("couscous_broth", "winter", "base", "Winter couscous broth",
       "Spicy vegetable and chickpea broth (marqa) for a quick couscous.",
       [("couscous_veg_frozen", 220), ("butternut", 100), ("onion", 30), ("tomato_paste", 15),
        ("harissa", 5), ("ras", 2), ("chickpea", 80), ("oil", 2), ("stock", 1.5)],
       ["Cut the butternut into large chunks.",
        "Fry the onion in the oil 3 min, add tomato paste, harissa and ras el hanout.",
        "Add the frozen couscous vegetables, butternut, chickpeas, the stock cube (half the usual amount, or a low-salt cube) and 300 ml water per portion. Simmer 25 min."],
       time=35, keeps_days=4, freezes=True, storage="Fridge 4 days, freezer 3 months.")
recipe("tajine_spinach", "winter", "base", "Tajine tunisien with spinach",
       "Baked Tunisian egg-and-cheese 'tajine' (like a thick frittata), lightened with cottage cheese.",
       [("egg", 165), ("cottage", 180), ("spinach_frozen", 200), ("onion", 50), ("parsley", 10),
        ("emmental", 10), ("oil", 3), ("carvi", 1), ("salt", 0.4)],
       ["Thaw the spinach (microwave 3 min) and squeeze out the water.",
        "Soften the chopped onion in the oil 4 min.",
        "Beat the eggs with cottage cheese, emmental, parsley, carvi, salt and pepper. Stir in onion and spinach.",
        "Pour into a small oiled dish and bake 25 min at 180 °C (or cook covered in a pan on low heat 12 min)."],
       time=35, keeps_days=4, freezes=True, storage="Fridge 4 days; freezes by the slice.")
recipe("tajine_courgette", "summer", "base", "Tajine tunisien with courgette",
       "The summer version of the baked egg tajine.",
       [("egg", 165), ("cottage", 180), ("courgette", 250), ("onion", 50), ("parsley", 10),
        ("emmental", 10), ("oil", 3), ("carvi", 1), ("salt", 0.5)],
       ["Grate the courgette, salt it and squeeze out the water after 5 min.",
        "Soften the chopped onion in the oil 4 min.",
        "Beat the eggs with cottage cheese, emmental, parsley, carvi, salt and pepper. Stir in onion and courgette.",
        "Pour into a small oiled dish and bake 25 min at 180 °C (or cook covered in a pan on low heat 12 min)."],
       time=35, keeps_days=4, freezes=True, storage="Fridge 4 days; freezes by the slice.")
recipe("bulgur", "both", "base", "Bulgur", "Plain bulgur for the bowls.",
       [("bulgur", 35), ("salt", 0.4)],
       ["Pour boiling salted water over the bulgur (twice its volume). Cover and leave 15 min. Fluff with a fork."],
       time=15, keeps_days=4, freezes=True, storage="Fridge 4 days, freezer 3 months.")
recipe("tofu_feta", "both", "base", "Tofu 'feta'",
       "Tofu cubes marinated like feta: salty, lemony, herby.",
       [("tofu", 100), ("lemon", 10), ("mint_dried", 0.5), ("oregano", 0.3), ("salt", 0.5)],
       ["Pat the tofu dry and cut into small cubes.",
        "Toss with lemon juice, dried mint, oregano, a good pinch of salt and chilli flakes. Keep in a closed box."],
       time=5, keeps_days=5, freezes=False, storage="Fridge 5 days.")
recipe("boiled_egg", "both", "base", "Hard-boiled eggs", "For the salads.",
       [("egg", 55)],
       ["Lower the eggs into boiling water, cook 10 min, cool in cold water. Keep them in their shell."],
       time=12, keeps_days=7, freezes=False, storage="Fridge 7 days in the shell.")
recipe("oat_jar", "both", "base", "Breakfast jar (dry mix)",
       "Pre-portioned oats, walnuts, fruit and cinnamon. Add fromage blanc the night before.",
       [("oats", 24), ("walnut", 8), ("strawberry_frozen", 100), ("cinnamon", 1)],
       ["Put oats, chopped walnuts and cinnamon into a jar. Keep the frozen fruit in the freezer until the evening before."],
       time=2, keeps_days=30, freezes=False, storage="Dry mix keeps for weeks.")
recipe("dip", "both", "base", "Spicy fromage blanc dip",
       "Garlic-cumin-harissa dip for vegetable sticks.",
       [("fromage_blanc", 250), ("garlic", 2), ("cumin", 0.5), ("harissa", 3), ("salt", 0.4)],
       ["Mix the fromage blanc with crushed garlic, cumin, harissa and salt. Keep in a closed box."],
       time=3, keeps_days=5, freezes=False, storage="Fridge until the fromage blanc's date (max 5 days once mixed).")
recipe("lentil_salad_base", "summer", "base", "Cooked lentils & bulgur (for the salad)",
       "Lentils cooked al dente with a little bulgur, cooled, for the cold Tunisian lentil salad.",
       [("lentil", 85), ("bulgur", 12), ("salt", 0.3)],
       ["Simmer the lentils 20 min in salted water until just tender. Add the bulgur for the last 8 min.",
        "Drain, spread out to cool quickly, then box."],
       time=25, keeps_days=4, freezes=True, storage="Fridge 4 days, freezer 3 months.")
recipe("mechouia", "summer", "base", "Salade mechouia",
       "Grilled pepper, tomato and onion salad, smoky and spicy.",
       [("pepper", 100), ("tomato", 80), ("onion", 20), ("garlic", 3), ("oil", 1), ("carvi", 1), ("coriander", 1),
        ("lemon", 5), ("harissa", 3)],
       ["Grill the peppers, tomatoes, onion and garlic under the oven grill (250 °C) for 25 min, turning once.",
        "Put the peppers in a closed box for 5 min, then peel the peppers and tomatoes roughly.",
        "Chop everything finely and mix with oil, carvi, coriander, lemon and harissa."],
       time=35, keeps_days=4, freezes=True, storage="Fridge 4 days; freezes fine.")
recipe("chakchouka_base", "summer", "base", "Chakchouka sauce",
       "Pepper-tomato-onion stew; eggs and tofu are added when you eat it.",
       [("pepper", 150), ("tomato", 200), ("onion", 50), ("garlic", 5), ("oil", 2), ("harissa", 8), ("carvi", 1)],
       ["Slice the peppers and onion, dice the tomatoes.",
        "Fry onion and garlic in the oil 3 min, add peppers 5 min, then tomatoes, harissa and carvi.",
        "Simmer 15 min until soft and jammy."],
       time=25, keeps_days=4, freezes=True, storage="Fridge 4 days, freezer 3 months.")
recipe("felfel_mahchi", "summer", "base", "Felfel mahchi (stuffed peppers)",
       "Tunisian stuffed peppers with spiced soy and bulgur, baked in a light tomato sauce. Mild (no harissa), so they suit dinner.",
       [("pepper", 300), ("tvp", 40), ("bulgur", 20), ("egg", 55), ("tomato_pulp", 60), ("onion", 30),
        ("parsley", 10), ("oil", 5), ("paprika", 1), ("cumin", 1), ("salt", 0.3)],
       ["Soak the TVP and the bulgur together in boiling water for 10 min; drain.",
        "Mix with chopped onion, parsley, egg, paprika, cumin and salt.",
        "Cut the tops off the peppers, remove seeds, fill them.",
        "Stand them in a dish with the diced tomatoes and oil, cover with foil and bake 35 min at 190 °C."],
       steps_superu=[
        "Cook the lentils 20 min and drain; soak the bulgur 10 min in boiling water.",
        "Mix lentils, bulgur, crumbled tofu, chopped onion, parsley, egg, paprika, cumin and salt.",
        "Cut the tops off the peppers, remove seeds, fill them.",
        "Stand them in a dish with the diced tomatoes and oil, cover with foil and bake 35 min at 190 °C."],
       time=50, keeps_days=4, freezes=True, storage="Fridge 4 days, freezer 3 months.")

# ---- breakfasts
recipe("bf_jar", "both", "breakfast", "Overnight fromage blanc & oat jar",
       "High-protein breakfast prepared the night before in 1 minute.",
       [("fromage_blanc", 350), ("flax", 10)], ["The evening before: add the fromage blanc, 1½ level tbsp ground flaxseed (kept in a closed jar in the fridge) and a handful of frozen fruit to the jar, stir, close, fridge.",
                                  "In the morning: stir and eat."],
       uses=[("oat_jar", 1)], time=1)
recipe("bf_scramble_w", "winter", "breakfast", "Spinach & tomato tofu scramble",
       "Ojja-style scramble: tofu and egg in a spicy tomato-spinach sauce.",
       [("egg", 55), ("tofu", 150), ("bread", 15), ("spinach_frozen", 100), ("tomato_pulp", 100), ("oil", 3),
        ("harissa", 5), ("cumin", 0.5), ("flax", 10)],
       ["Heat the oil, add spinach, diced tomatoes, harissa and cumin; cook 3 min.",
        "Crumble in the tofu, crack in the egg and stir 2 min until just set.",
        "Off the heat, stir in 1½ level tbsp ground flaxseed (kept in the fridge); eat with the bread."], time=7, fresh_only=True)
recipe("bf_scramble_s", "summer", "breakfast", "Pepper & tomato tofu scramble",
       "Summer version of the ojja-style scramble.",
       [("egg", 55), ("tofu", 150), ("bread", 15), ("pepper", 80), ("tomato", 80), ("oil", 3), ("harissa", 5),
        ("cumin", 0.5), ("flax", 10)],
       ["Dice the pepper and tomato; cook them in the oil with harissa and cumin 3 min.",
        "Crumble in the tofu, crack in the egg and stir 2 min until just set.",
        "Off the heat, stir in 1½ level tbsp ground flaxseed (kept in the fridge); eat with the bread."], time=7, fresh_only=True)

# ---- lunches
recipe("lu_chorba", "winter", "lunch", "Chorba + carrot-mint fromage blanc",
       "Reheated chorba with a cool, minty fromage blanc side.",
       [("fromage_blanc", 250), ("carrot", 100), ("mint_dried", 0.5), ("harissa", 5), ("lemon", 10), ("parsley", 5), ("salt", 0.2), ("rapeseed_oil", 5), ("pepitas", 8)],
       ["Reheat the chorba until boiling; stir a teaspoon of harissa into your bowl and add lemon and parsley.",
        "Grate the carrot into the fromage blanc with dried mint and a pinch of salt.",
        "Before eating, drizzle 1 tsp rapeseed (colza) oil over it (raw, not cooked) and sprinkle 1 level tbsp toasted pumpkin seeds on top."],
       uses=[("chorba", 1)], time=5)
recipe("lu_bowl_w", "winter", "lunch", "Bulgur, spicy mince & omek houria bowl",
       "Bulgur, kefta-style mince and carrot salad with a garlic fromage blanc sauce.",
       [("fromage_blanc", 100), ("garlic", 1), ("lemon", 5), ("harissa", 5), ("salt", 0.2), ("rapeseed_oil", 5), ("pepitas", 8)],
       ["Reheat the bulgur and the mince (2 min microwave); stir the harissa into the mince.",
        "Add the cold omek houria.",
        "Top with fromage blanc mixed with garlic, lemon and salt.",
        "Before eating, drizzle 1 tsp rapeseed (colza) oil over it (raw, not cooked) and sprinkle 1 level tbsp toasted pumpkin seeds on top."],
       uses=[("bulgur", 1), ("tvp_mince", 1), ("omek_houria", 1)], time=4)
recipe("lu_winter_salad", "winter", "lunch", "Warm winter salad",
       "Chickpeas, roasted harissa vegetables, tofu feta and egg.",
       [("chickpea", 160), ("lemon", 15), ("rapeseed_oil", 5), ("harissa", 5), ("parsley", 7), ("pepitas", 8), ("salt", 0.3)],
       ["Rinse the chickpeas.",
        "Combine with roasted vegetables (warm them 1 min if you like), tofu feta and the sliced egg.",
        "Dress with lemon, oil, harissa, parsley and salt.",
        "Use 1 tsp rapeseed (colza) oil, raw, for the dressing, and top with 1 level tbsp toasted pumpkin seeds."],
       uses=[("roast_veg", 1), ("tofu_feta", 1), ("boiled_egg", 1)], time=4)
recipe("lu_lentil_salad", "summer", "lunch", "Cold Tunisian lentil salad + cucumber fromage blanc",
       "Lentils and bulgur with tomato, cucumber, herbs and harissa dressing.",
       [("tomato", 100), ("cucumber", 100), ("onion", 20), ("parsley", 10), ("mint_fresh", 3), ("rapeseed_oil", 5),
        ("lemon", 15), ("harissa", 5), ("fromage_blanc", 250), ("salt", 0.4), ("carrot", 50), ("pepitas", 8)],
       ["Dice tomato, half the cucumber and the onion; chop parsley and mint.",
        "Mix with the lentils, oil, lemon, harissa and salt.",
        "Grate the rest of the cucumber into the fromage blanc with a little mint and salt.",
        "Grate ½ carrot into the salad. Use 1 tsp rapeseed (colza) oil, raw, for the dressing, and top with 1 level tbsp toasted pumpkin seeds."],
       uses=[("lentil_salad_base", 1)], time=6)
recipe("lu_bowl_s", "summer", "lunch", "Bulgur, spicy mince & mechouia bowl",
       "Bulgur, kefta-style mince and grilled pepper salad with garlic fromage blanc.",
       [("fromage_blanc", 100), ("garlic", 1), ("lemon", 5), ("harissa", 5), ("salt", 0.2), ("carrot", 50), ("rapeseed_oil", 5), ("pepitas", 8)],
       ["Reheat the bulgur and the mince (2 min microwave); stir the harissa into the mince.",
        "Add the cold mechouia.",
        "Top with fromage blanc mixed with garlic, lemon and salt.",
        "Grate ½ carrot on the side. Before eating, drizzle 1 tsp rapeseed (colza) oil over it (raw, not cooked) and sprinkle 1 level tbsp toasted pumpkin seeds on top."],
       uses=[("bulgur", 1), ("tvp_mince", 1), ("mechouia", 1)], time=4)
recipe("lu_salade_tunisienne", "summer", "lunch", "Salade tunisienne",
       "Chickpeas, tomato, cucumber, pepper, tofu feta and egg with capers and harissa.",
       [("chickpea", 160), ("tomato", 120), ("cucumber", 100), ("pepper", 50), ("onion", 20), ("parsley", 10),
        ("capers", 5), ("rapeseed_oil", 5), ("lemon", 15), ("harissa", 5), ("salt", 0.3), ("carrot", 50), ("pepitas", 8)],
       ["Dice the tomato, cucumber, pepper and onion very small (Tunisian style).",
        "Add the chickpeas, tofu feta, capers, parsley and the egg in quarters.",
        "Dress with lemon, oil, harissa and salt.",
        "Grate ½ carrot into the salad. Use 1 tsp rapeseed (colza) oil, raw, for the dressing, and top with 1 level tbsp toasted pumpkin seeds."],
       uses=[("tofu_feta", 1), ("boiled_egg", 1)], time=6)

# ---- snacks
recipe("sn_fruit_w", "winter", "snack", "Fromage blanc & citrus",
       "Fromage blanc with cinnamon and clementines (or an orange or a pear).",
       [("fromage_blanc", 250), ("clementine", 120), ("cinnamon", 0.5)],
       ["Sprinkle cinnamon on the fromage blanc; eat with the fruit."], time=1)
recipe("sn_fruit_s", "summer", "snack", "Fromage blanc & summer fruit",
       "Fromage blanc with a nectarine, 3 apricots or a slice of watermelon.",
       [("fromage_blanc", 250), ("nectarine", 150), ("cinnamon", 0.5)],
       ["Slice the fruit over the fromage blanc."], time=1)
recipe("sn_dip_w", "winter", "snack", "Spicy dip & winter crudités",
       "The batch dip with carrot, fennel and radish sticks.",
       [("carrot", 50), ("fennel", 75), ("radish", 60)],
       ["Cut the vegetables into sticks and dip."], uses=[("dip", 1)], time=3)
recipe("sn_dip_s", "summer", "snack", "Spicy dip & summer crudités",
       "The batch dip with cucumber, pepper and cherry tomatoes.",
       [("cucumber", 70), ("pepper", 50), ("cherry_tomato", 60)],
       ["Cut the vegetables into sticks and dip."], uses=[("dip", 1)], time=3)

# ---- spicy Tunisian mains: kept for LUNCH (dinners stay mild)
recipe("di_ojja", "winter", "lunch", "Spinach ojja with tofu",
       "Eggs poached in a spicy tomato-spinach sauce with tofu cubes. Sunday lunch (too spicy and tomato-rich for dinner).",
       [("tomato_pulp", 400), ("spinach_frozen", 150), ("onion", 40), ("garlic", 5), ("oil", 5), ("harissa", 10),
        ("carvi", 1), ("egg", 110), ("tofu", 150), ("bread", 15), ("rapeseed_oil", 5), ("pepitas", 8)],
       ["Fry onion and garlic in the oil 3 min, add harissa and carvi.",
        "Add the diced tomatoes and spinach; simmer 5 min.",
        "Add the tofu cubes, make 2 hollows, crack in the eggs, cover and cook 5 min.",
        "Eat with the bread.",
        "Before eating, drizzle 1 tsp rapeseed (colza) oil over it (raw, not cooked) and sprinkle 1 level tbsp toasted pumpkin seeds on top."], time=15, fresh_only=True, flags=("spicy", "acidic"))
recipe("lablabi_broth", "winter", "base", "Lablabi broth",
       "Chickpeas simmered with garlic, cumin and stock, ready for a 3-minute lablabi at lunch.",
       [("chickpea", 220), ("garlic", 5), ("cumin", 2), ("stock", 1.5)],
       ["Put the chickpeas in a small pan with crushed garlic, cumin, the stock cube (half the usual amount, or a low-salt cube) and 400 ml water per portion.",
        "Simmer 10 min. Cool and box with its broth."],
       time=12, keeps_days=4, freezes=True, storage="Fridge 4 days, freezer 3 months.")
recipe("di_lablabi", "winter", "lunch", "Light lablabi",
       "Tunisia's winter street-food chickpea soup: cumin, garlic, harissa, egg, a little bread. Monday lunch.",
       [("rapeseed_oil", 5), ("pepitas", 8), ("bread", 15), ("harissa", 5), ("capers", 5), ("lemon", 10), ("cumin", 0.5), ("fromage_blanc", 150)],
       ["Reheat the chickpeas and broth until boiling (microwave 3 min).",
        "Tear the bread into the bowl, ladle chickpeas and broth over it.",
        "Top with the halved egg, oil, harissa, capers, cumin and lemon. Fromage blanc with cumin on the side.",
        "The oil on top is 1 tsp rapeseed (colza) oil, used raw. Add 1 level tbsp toasted pumpkin seeds."],
       uses=[("lablabi_broth", 1), ("boiled_egg", 1)], time=5, flags=("spicy", "acidic"))
recipe("di_makarouna_w", "winter", "lunch", "Spicy makarouna with broccoli",
       "Wholewheat pasta with the kefta-style mince and broccoli. A weekend lunch idea (too spicy for dinner).",
       [("pasta", 50), ("broccoli_frozen", 250), ("grana", 10), ("harissa", 8)],
       ["Boil the pasta; add the broccoli for the last 4 min.",
        "Reheat the mince with the harissa and a splash of pasta water.",
        "Toss everything together and top with the cheese."],
       uses=[("tvp_mince", 1)], time=12, flags=("spicy", "acidic"))
recipe("di_brik_w", "winter", "lunch", "Oven briks + carrot-orange salad",
       "Two crisp baked briks with egg, tofu and capers, with a Tunisian carrot-orange salad. A weekend lunch idea.",
       [("brick", 30), ("egg", 110), ("tofu", 100), ("parsley", 5), ("capers", 5), ("harissa", 5), ("oil", 5),
        ("carrot", 150), ("orange", 60), ("carvi", 0.5), ("lemon", 5), ("fromage_blanc", 150), ("cinnamon", 0.5)],
       ["Heat the oven or air fryer to 200 °C.",
        "On each brick sheet put crumbled tofu, parsley, capers and harissa, make a hollow and crack in an egg.",
        "Fold into a triangle, brush with oil, bake 8-10 min until golden (yolk stays soft).",
        "Salad: grated carrot, orange pieces, carvi, lemon, a pinch of chilli.",
        "Dessert: fromage blanc with cinnamon."], time=15, fresh_only=True, flags=("spicy", "acidic"))
recipe("di_couscous_w", "winter", "lunch", "Express winter couscous with harissa tofu",
       "Couscous with the winter vegetable broth and browned harissa tofu. Saturday lunch.",
       [("couscous", 25), ("tofu", 200), ("oil", 2), ("harissa", 5), ("salt", 0.3), ("rapeseed_oil", 5), ("pepitas", 8)],
       ["Pour an equal volume of boiling salted water over the couscous; cover 5 min, fluff.",
        "Brown the tofu cubes in the oil with harissa, 5 min.",
        "Reheat the broth; ladle it over the couscous and top with the tofu.",
        "Before eating, drizzle 1 tsp rapeseed (colza) oil over it (raw, not cooked) and sprinkle 1 level tbsp toasted pumpkin seeds on top."],
       uses=[("couscous_broth", 1)], time=10, flags=("spicy",))

# ---- mild dinners winter (no harissa/chilli, little tomato/garlic/citrus, low fat)
recipe("di_chorba_mild", "winter", "dinner", "Mild chorba + carrot-mint fromage blanc",
       "The Sunday chorba without harissa or lemon, with a cool, minty fromage blanc side.",
       [("fromage_blanc", 250), ("carrot", 100), ("mint_dried", 0.5), ("parsley", 5), ("salt", 0.2)],
       ["Reheat the chorba until boiling and add the parsley (no harissa or lemon in the evening).",
        "Grate the carrot into the fromage blanc with dried mint and a pinch of salt."],
       uses=[("chorba", 1)], time=5)
recipe("di_bowl_w", "winter", "dinner", "Mild bulgur, mince & omek houria bowl",
       "The Monday bowl moved to dinner: bulgur, kefta-style mince and carrot salad, no extra harissa, herb fromage blanc.",
       [("fromage_blanc", 100), ("mint_dried", 0.5), ("cumin", 0.5), ("salt", 0.2)],
       ["Reheat the bulgur and the mince (2 min microwave). No extra harissa tonight.",
        "Add the omek houria (it has only a little harissa).",
        "Top with fromage blanc mixed with dried mint, cumin and salt (no garlic or lemon)."],
       uses=[("bulgur", 1), ("tvp_mince", 1), ("omek_houria", 1)], time=4)
recipe("di_tofu_broccoli", "winter", "dinner", "Cumin tofu, broccoli & bulgur + herb fromage blanc",
       "A quick, mild plate: browned cumin tofu, steamed broccoli and bulgur.",
       [("tofu", 200), ("broccoli_frozen", 250), ("oil", 3), ("cumin", 1), ("fromage_blanc", 150), ("parsley", 5),
        ("mint_dried", 0.5), ("salt", 0.3)],
       ["Steam or microwave the broccoli 5 min.",
        "Brown the tofu cubes in the oil with the cumin and a pinch of salt, 5 min on medium heat.",
        "Reheat the bulgur; serve with the tofu, the broccoli and the fromage blanc mixed with parsley and mint."],
       uses=[("bulgur", 1)], time=10)
recipe("di_tajine_w", "winter", "dinner", "Spinach tajine tunisien + salad",
       "A thick slice of the baked tajine with a lemony endive salad.",
       [("carrot", 100), ("lemon", 5)],
       ["Reheat the tajine 2 min in the microwave or 5 min in a covered pan.",
        "Serve with grated carrot dressed with lemon, salt and a pinch of carvi."],
       uses=[("tajine_spinach", 1)], time=5)
recipe("di_markat", "winter", "dinner", "Marqet sebnakh",
       "Spinach and chickpea stew with a cumin fromage blanc on the side.",
       [("fromage_blanc", 150), ("cumin", 0.5)],
       ["Reheat the stew until bubbling.",
        "Serve with the fromage blanc sprinkled with cumin."],
       uses=[("markat", 1)], time=5)
recipe("di_leek_chickpea", "winter", "dinner", "Leek, carrot & chickpea stew with tofu",
       "A gentle one-pan stew with cumin and coriander, no chilli or tomato.",
       [("leek", 200), ("carrot", 100), ("chickpea", 150), ("tofu", 150), ("oil", 4), ("cumin", 1),
        ("coriander", 0.5), ("stock", 1.5), ("fromage_blanc", 120), ("parsley", 5)],
       ["Soften the leeks (straight from frozen) and the sliced carrot in the oil with cumin and coriander, 5 min, covered.",
        "Add the chickpeas, the tofu cubes, the stock cube (half the usual amount, or a low-salt cube) and 150 ml water; simmer 8 min.",
        "Serve with parsley, and the fromage blanc on the side."], time=15, fresh_only=True)

# ---- spicy summer mains: kept for LUNCH
recipe("di_chakchouka", "summer", "lunch", "Chakchouka with tofu & eggs",
       "Summer pepper stew with eggs and tofu cooked in it. Sunday lunch (too spicy for dinner).",
       [("tofu", 150), ("egg", 110), ("bread", 20), ("carrot", 50), ("rapeseed_oil", 5), ("pepitas", 8)],
       ["Heat the chakchouka sauce in a pan.",
        "Add the tofu cubes, make 2 hollows, crack in the eggs, cover and cook 5 min.",
        "Eat with the bread.",
        "Grate ½ carrot on the side. Before eating, drizzle 1 tsp rapeseed (colza) oil over it (raw, not cooked) and sprinkle 1 level tbsp toasted pumpkin seeds on top."], uses=[("chakchouka_base", 1)], time=8, flags=("spicy", "acidic"))
recipe("di_makarouna_s", "summer", "lunch", "Spicy makarouna with courgette",
       "Wholewheat pasta with the kefta-style mince and courgette. A weekend lunch idea (too spicy for dinner).",
       [("pasta", 50), ("courgette", 250), ("grana", 10), ("harissa", 8)],
       ["Boil the pasta; add the sliced courgette for the last 3 min.",
        "Reheat the mince with the harissa and a splash of pasta water.",
        "Toss everything together and top with the cheese."],
       uses=[("tvp_mince", 1)], time=12, flags=("spicy", "acidic"))
recipe("di_brik_s", "summer", "lunch", "Oven briks + salade tunisienne",
       "Two crisp baked briks with egg, tofu and capers, with a small chopped salad. A weekend lunch idea.",
       [("brick", 30), ("egg", 110), ("tofu", 100), ("parsley", 10), ("capers", 5), ("harissa", 5), ("oil", 5),
        ("tomato", 100), ("cucumber", 80), ("onion", 20), ("lemon", 5), ("fromage_blanc", 200), ("cinnamon", 0.5)],
       ["Heat the oven or air fryer to 200 °C.",
        "On each brick sheet put crumbled tofu, parsley, capers and harissa, make a hollow and crack in an egg.",
        "Fold into a triangle, brush with oil, bake 8-10 min until golden (yolk stays soft).",
        "Salad: dice tomato, cucumber and onion; dress with lemon and salt.",
        "Dessert: fromage blanc with cinnamon."], time=15, fresh_only=True, flags=("spicy", "acidic"))
recipe("di_couscous_s", "summer", "lunch", "Cold couscous salad with grilled harissa tofu",
       "A Tunisian-style tabbouleh: couscous, chickpeas, tomato, cucumber, mint and grilled tofu. Saturday lunch.",
       [("couscous", 35), ("chickpea", 120), ("tofu", 200), ("tomato", 120), ("cucumber", 100), ("mint_fresh", 3),
        ("parsley", 10), ("oil", 2), ("lemon", 15), ("harissa", 5), ("salt", 0.4), ("carrot", 50), ("rapeseed_oil", 5), ("pepitas", 8)],
       ["Pour an equal volume of boiling salted water over the couscous; cover 5 min, fluff, let cool.",
        "Brown the tofu cubes with harissa in part of the oil, 5 min.",
        "Dice tomato and cucumber; chop the herbs.",
        "Mix everything with chickpeas, the rest of the oil, lemon and salt.",
        "Grate ½ carrot into the salad. Use 1 tsp rapeseed (colza) oil, raw, for the dressing, and top with 1 level tbsp toasted pumpkin seeds."], time=12, fresh_only=True,
       flags=("spicy", "acidic"))

# ---- mild dinners summer
recipe("di_lentil_courgette", "summer", "dinner", "Warm cumin lentils & courgette + herb fromage blanc",
       "The batch lentils served warm with courgette and tofu: no tomato, lemon or harissa.",
       [("courgette", 200), ("onion", 30), ("oil", 4), ("cumin", 1), ("tofu", 80), ("parsley", 10),
        ("mint_fresh", 2), ("fromage_blanc", 200)],
       ["Slice the courgette and onion; cook them in the oil with the cumin 6 min, covered.",
        "Add the lentils and the tofu cubes with a splash of water; warm through 3 min.",
        "Finish with parsley and mint; fromage blanc with a little mint on the side."],
       uses=[("lentil_salad_base", 1)], time=10)
recipe("di_felfel", "summer", "dinner", "Felfel mahchi + fromage blanc",
       "Stuffed peppers, reheated, with a cool fromage blanc on the side.",
       [("fromage_blanc", 150), ("mint_fresh", 2)],
       ["Reheat the peppers covered (microwave 3 min or oven 10 min).",
        "Serve with fromage blanc and chopped mint."], uses=[("felfel_mahchi", 1)], time=5)
recipe("di_tofu_courgette", "summer", "dinner", "Cumin tofu, courgette & bulgur + herb fromage blanc",
       "A quick, mild plate: browned cumin tofu, sautéed courgette and bulgur.",
       [("tofu", 200), ("courgette", 250), ("oil", 4), ("cumin", 1), ("oregano", 0.3), ("fromage_blanc", 150),
        ("parsley", 5), ("mint_fresh", 2), ("salt", 0.3)],
       ["Slice the courgette and cook it in half the oil with the oregano, 5 min.",
        "Brown the tofu cubes in the rest of the oil with the cumin and a pinch of salt, 5 min on medium heat.",
        "Reheat the bulgur; serve with the tofu, the courgette and the fromage blanc mixed with parsley and mint."],
       uses=[("bulgur", 1)], time=10)
recipe("di_tajine_s", "summer", "dinner", "Courgette tajine tunisien + cucumber salad",
       "A thick slice of the baked tajine with a cucumber-mint salad.",
       [("cucumber", 150), ("mint_fresh", 2)],
       ["Reheat the tajine 2 min in the microwave or 5 min in a covered pan.",
        "Slice the cucumber; season with salt, chopped mint and a pinch of carvi."],
       uses=[("tajine_courgette", 1)], time=5)
recipe("di_kafteji", "summer", "dinner", "Mild kafteji",
       "Tunisia's chopped vegetable-and-egg dish, pan-cooked instead of fried, with tofu. No harissa or tomato, so it suits dinner.",
       [("pepper", 120), ("courgette", 120), ("onion", 30), ("egg", 55), ("tofu", 200), ("oil", 4),
        ("carvi", 1), ("cumin", 0.5), ("bread", 25), ("fromage_blanc", 150), ("mint_fresh", 2)],
       ["Dice the pepper, courgette and onion; cook them in the oil 7 min, covered.",
        "Add carvi, cumin and the crumbled tofu; cook 2 min.",
        "Crack in the egg and scramble 1 min.",
        "Chop everything together on the board (that's the kafteji way). Eat with the bread; fromage blanc with mint on the side."],
       time=12, fresh_only=True)
recipe("di_chickpea_courgette", "summer", "dinner", "Courgette, pepper & chickpea stew with tofu",
       "A gentle one-pan summer stew with cumin and mint, no chilli or tomato.",
       [("courgette", 200), ("pepper", 80), ("onion", 30), ("chickpea", 150), ("tofu", 150), ("oil", 4),
        ("cumin", 1), ("coriander", 0.5), ("stock", 3), ("fromage_blanc", 120), ("mint_fresh", 2)],
       ["Dice the courgette, pepper and onion; soften them in the oil with cumin and coriander, 5 min, covered.",
        "Add the chickpeas, the tofu cubes, the stock cube and 150 ml water; simmer 8 min.",
        "Serve with chopped mint, and the fromage blanc on the side."], time=15, fresh_only=True)

# ---------------------------------------------------------------- world dishes
# Swappable into ANY plan slot from the plan page. Each has a batch base ("wb_*", cooked on Sunday)
# and a meal ("w_*") that uses it, so the batch / from-scratch toggle works like the other recipes.
WORLD_STORE = "Fridge 4 days, freezer 3 months."


def world(id, season, name, desc, base_name, base_ings, base_steps, meal_ings, meal_steps, meal_uses=(),
          flags=(), base_time=25, meal_time=5, keeps=4, freezes=True, storage=WORLD_STORE):
    recipe("wb_" + id, season, "base", base_name, desc, base_ings, base_steps, time=base_time,
           keeps_days=keeps, freezes=freezes, storage=storage, world=True)
    recipe("w_" + id, season, "world", name, desc, meal_ings, meal_steps,
           uses=[("wb_" + id, 1)] + list(meal_uses), time=meal_time, flags=flags, world=True)


world("mapo", "both", "Mapo tofu (vegan) with broccoli & bulgur",
      "Sichuan-style soft tofu in a spicy, garlicky soy sauce. Chilli bean paste is replaced by harissa + paprika.",
      "Mapo tofu sauce (batch)",
      [("tofu", 200), ("onion", 40), ("garlic", 4), ("ginger", 0.5), ("oil", 5), ("soy_sauce", 12), ("mapo_chilli", 8),
       ("paprika", 1), ("stock", 3)],
      ["Fry the chopped onion, garlic and ginger in the oil 2 min; add harissa, paprika and soy sauce.",
       "Add the stock cube and 100 ml water per portion, then the tofu cut in big cubes.",
       "Simmer gently 6 min without stirring much (the tofu should stay in pieces)."],
      [("broccoli_frozen", 200), ("fromage_blanc", 100), ("cinnamon", 0.3)],
      ["Reheat the mapo tofu until bubbling.", "Steam or microwave the broccoli 4 min.", "Serve over the bulgur.",
       "Dessert: fromage blanc with cinnamon (it also cools the chilli)."],
      meal_uses=[("bulgur", 1)], flags=("spicy",), base_time=15)
world("curry", "both", "Chickpea & spinach curry with raita",
      "Indian-style chickpea, spinach and tofu curry, with a minty fromage blanc raita.",
      "Chickpea & spinach curry (batch)",
      [("chickpea", 110), ("tofu", 100), ("spinach_frozen", 150), ("onion", 50), ("garlic", 4), ("ginger", 0.5),
       ("curry", 3), ("harissa", 4), ("tomato_pulp", 80), ("oil", 4), ("stock", 3)],
      ["Fry the onion, garlic and ginger in the oil 4 min; add curry powder and harissa, stir 1 min.",
       "Add the tomatoes, frozen spinach, chickpeas, tofu cubes, stock cube and 80 ml water per portion.",
       "Simmer 15 min until thick."],
      [("fromage_blanc", 150), ("mint_dried", 0.5), ("cucumber", 50)],
      ["Reheat the curry until bubbling.", "Raita: grate the cucumber into the fromage blanc with mint and salt.",
       "Serve with the bulgur."],
      meal_uses=[("bulgur", 1)], flags=("spicy",), base_time=25)
world("dal", "both", "Red lentil dal with spinach & cumin tofu",
      "A mild Indian dal (dal palak): red lentils, spinach, cumin, a little ginger. Gentle enough for dinner.",
      "Red lentil dal (batch)",
      [("red_lentil", 75), ("spinach_frozen", 120), ("onion", 40), ("garlic", 2), ("ginger", 0.5), ("cumin", 1),
       ("curry", 1), ("tomato_paste", 5), ("oil", 4), ("stock", 3)],
      ["Rinse the red lentils.",
       "Soften the onion, garlic and ginger in the oil 4 min; add cumin, curry powder and tomato paste.",
       "Add the lentils, spinach, stock cube and 350 ml water per portion; simmer 20 min, stirring, until creamy."],
      [("tofu", 120), ("oil", 2), ("cumin", 0.5), ("fromage_blanc", 120), ("bread", 25)],
      ["Reheat the dal with a splash of water.", "Brown the tofu cubes with cumin in the oil, 4 min.",
       "Serve the dal topped with tofu, with fromage blanc and the bread on the side."],
      base_time=30, meal_time=8)
world("mujaddara", "both", "Mujaddara (lentils, bulgur & onions) + yogurt-mint sauce",
      "Levantine lentils and bulgur with slow-cooked onions and cumin. Mild and very cheap.",
      "Mujaddara (batch)",
      [("lentil", 65), ("bulgur", 30), ("onion", 120), ("oil", 6), ("cumin", 1), ("cinnamon", 0.3), ("stock", 3)],
      ["Simmer the lentils 15 min in plenty of water with the stock cube.",
       "Meanwhile slice the onions and cook them slowly in the oil with cumin, 15 min, until golden (not burnt).",
       "Add the bulgur and cinnamon to the lentils with just enough water to cover; cook 10 min covered, then fold in half the onions and put the rest on top."],
      [("tofu", 100), ("fromage_blanc", 200), ("mint_dried", 0.5), ("cucumber", 80)],
      ["Reheat the mujaddara with a splash of water, with the tofu cubes on top.",
       "Mix the fromage blanc with mint, salt and grated cucumber; serve on the side."],
      base_time=35)
world("maffe", "winter", "Maffé (West African peanut stew) with tofu",
      "Senegalese-style peanut stew with cabbage, carrot, butternut, chickpeas and tofu. Spicy and fairly rich.",
      "Maffé stew (batch)",
      [("peanut_butter", 20), ("tomato_paste", 15), ("onion", 50), ("garlic", 3), ("carrot", 80), ("cabbage", 100),
       ("butternut", 100), ("chickpea", 120), ("tofu", 120), ("harissa", 5), ("oil", 3), ("stock", 3)],
      ["Fry the onion and garlic in the oil 3 min; add tomato paste and harissa.",
       "Add diced carrot, butternut, sliced cabbage, chickpeas, stock cube and 250 ml water per portion; simmer 20 min.",
       "Stir in the peanut butter and the tofu cubes; simmer 5 min until thick."],
      [("fromage_blanc", 100), ("cinnamon", 0.3)],
      ["Reheat the maffé until bubbling.", "Dessert: fromage blanc with cinnamon."],
      flags=("spicy", "rich"), base_time=35)
world("chili", "winter", "Chili sin carne",
      "Tex-Mex bean, lentil and tofu chili with cumin and paprika, a spoon of fromage blanc instead of sour cream.",
      "Chili sin carne (batch)",
      [("kidney_bean", 120), ("lentil", 25), ("tofu", 100), ("onion", 50), ("garlic", 3), ("carrot", 60),
       ("tomato_pulp", 150), ("tomato_paste", 10), ("cumin", 1.5), ("paprika", 2), ("harissa", 8), ("oil", 4),
       ("stock", 3)],
      ["Fry the onion, garlic, diced carrot and crumbled tofu in the oil 6 min; add tomato paste, cumin, paprika and harissa.",
       "Add the rinsed lentils, tomatoes, stock cube and 200 ml water per portion; simmer 20 min.",
       "Add the drained beans and cook 10 min more until thick."],
      [("fromage_blanc", 150), ("parsley", 5), ("bread", 20)],
      ["Reheat the chili until bubbling.", "Serve with fromage blanc, parsley and the toasted bread."],
      flags=("spicy", "acidic"), base_time=40)
world("ribollita", "winter", "Ribollita (Tuscan bean & cabbage soup)",
      "Thick Italian winter soup of white beans, cabbage, carrot and leek with bread and parmesan. Mild.",
      "Ribollita (batch)",
      [("white_bean", 200), ("cabbage", 150), ("carrot", 80), ("leek", 60), ("onion", 40), ("celery", 30),
       ("tomato_paste", 10), ("garlic", 2), ("oil", 5), ("oregano", 0.3), ("stock", 3)],
      ["Dice the onion, carrot and celery; soften them with the leek and garlic in the oil 5 min.",
       "Add tomato paste, oregano, sliced cabbage, beans, stock cube and 350 ml water per portion.",
       "Simmer 30 min; crush some beans against the pot to thicken."],
      [("bread", 25), ("grana", 15), ("fromage_blanc", 200), ("cinnamon", 0.3)],
      ["Reheat the soup until it bubbles; pour it over the torn bread.",
       "Top with the grated cheese. Dessert: fromage blanc with cinnamon."],
      base_time=40)
world("tray", "winter", "Roasted vegetable, chickpea & tofu tray + herb sauce",
      "Oven-roasted cauliflower, carrot, butternut, chickpeas and tofu with cumin and oregano. Mild.",
      "Roasted tray (batch)",
      [("cauliflower_frozen", 200), ("carrot", 100), ("butternut", 120), ("onion", 50), ("chickpea", 150), ("tofu", 150),
       ("oil", 6), ("cumin", 1), ("paprika", 1), ("oregano", 0.3)],
      ["Heat the oven to 220 °C. Cut the carrot, butternut and onion into chunks, the tofu into cubes.",
       "Toss everything with the chickpeas, oil, cumin, paprika, oregano and salt on a lined tray.",
       "Roast 35 min, turning once."],
      [("fromage_blanc", 150), ("parsley", 5), ("mint_dried", 0.5)],
      ["Reheat the tray (oven 10 min or microwave 3 min).", "Sauce: fromage blanc with chopped parsley, mint and salt."],
      base_time=40)
world("gazpacho", "summer", "Gazpacho + cumin tofu, egg & chickpeas",
      "Cold Andalusian tomato-cucumber soup with a protein plate on the side. Acidic: better at lunch.",
      "Gazpacho (batch)",
      [("tomato", 300), ("cucumber", 100), ("pepper", 60), ("onion", 15), ("garlic", 2), ("oil", 4), ("lemon", 5),
       ("bread", 20)],
      ["Roughly chop the tomatoes, cucumber, pepper, onion and garlic.",
       "Blend with the bread, oil, lemon, salt and a little cold water until smooth.",
       "Chill in closed jars."],
      [("tofu", 150), ("chickpea", 90), ("oil", 1), ("cumin", 0.5), ("fromage_blanc", 100)],
      ["Shake the gazpacho jar and pour into a bowl.",
       "Brown the tofu cubes and chickpeas with cumin in the oil, 4 min.",
       "Serve with the halved egg and the fromage blanc."],
      meal_uses=[("boiled_egg", 1)], flags=("acidic",), base_time=10, keeps=3,
      storage="Fridge 3 days, freezer 2 months (shake well after thawing).")
world("thai", "summer", "Thai-style crunchy tofu salad with peanut dressing",
      "Cabbage, carrot, cucumber and noodles with soy-glazed tofu and a spicy peanut-lemon dressing.",
      "Soy-glazed tofu (batch)",
      [("tofu", 230), ("soy_sauce", 6), ("oil", 3), ("ginger", 0.3)],
      ["Cut the tofu into sticks and brown them in the oil 6 min.",
       "Add the soy sauce and ginger; toss 1 min until glazed. Cool and box."],
      [("pasta", 35), ("cabbage", 120), ("carrot", 80), ("cucumber", 100), ("mint_fresh", 3), ("peanut_butter", 15),
       ("soy_sauce", 6), ("lemon", 15), ("harissa", 5), ("garlic", 1)],
      ["Boil the pasta (as noodles), rinse it cold.",
       "Shred the cabbage, grate the carrot, cut the cucumber into sticks; chop the mint.",
       "Dressing: peanut butter, soy sauce, lemon juice, harissa, grated garlic and 2 tbsp water. Toss everything with the tofu."],
      flags=("spicy", "acidic"), base_time=10, meal_time=12)
world("ratatouille", "summer", "Ratatouille with tofu & bulgur",
      "Provençal stewed courgette, aubergine and pepper with herbs, served with tofu and bulgur. Mild.",
      "Ratatouille (batch)",
      [("courgette", 150), ("aubergine", 150), ("pepper", 100), ("onion", 50), ("tomato", 100), ("garlic", 2),
       ("oil", 5), ("oregano", 0.5)],
      ["Dice all the vegetables.",
       "Soften the onion and pepper in the oil 5 min, add aubergine and courgette 5 min, then tomato, garlic and oregano.",
       "Simmer covered 25 min, then uncovered 5 min."],
      [("tofu", 200), ("fromage_blanc", 100), ("parsley", 5)],
      ["Reheat the ratatouille with the tofu cubes in it.", "Serve with the bulgur, parsley and fromage blanc."],
      meal_uses=[("bulgur", 1)], base_time=40)
world("beans", "summer", "Mexican bean & pepper bowl with salsa",
      "Smoky cumin-paprika kidney beans with peppers, bulgur, a fresh tomato salsa and fromage blanc.",
      "Mexican beans (batch)",
      [("kidney_bean", 150), ("pepper", 100), ("onion", 40), ("garlic", 2), ("cumin", 1.5), ("paprika", 2),
       ("harissa", 6), ("tomato_paste", 10), ("oil", 4)],
      ["Fry the onion and sliced pepper in the oil 5 min; add garlic, cumin, paprika, harissa and tomato paste.",
       "Add the beans and 80 ml water per portion; simmer 10 min."],
      [("tomato", 100), ("onion", 10), ("lemon", 10), ("parsley", 5), ("fromage_blanc", 150), ("tofu", 80)],
      ["Reheat the beans with the crumbled tofu.",
       "Salsa: dice the tomato and onion, mix with lemon, parsley and salt.",
       "Serve over the bulgur with the salsa and fromage blanc."],
      meal_uses=[("bulgur", 1)], flags=("spicy", "acidic"), base_time=20)

# clean zero-quantity placeholder
for r in R:
    r["ingredients"] = [x for x in r["ingredients"] if x[1] > 0]

world("spinach_salad", "both", "Baby spinach salad with pepitas, radishes & shallot vinaigrette",
      "Crunchy baby spinach, toasted pumpkin seeds and radishes with a shallot-mustard vinaigrette; chickpeas and marinated tofu make it a full meal.",
      "Shallot vinaigrette (batch)",
      [("shallot", 15), ("oil", 7), ("vinegar", 8), ("mustard", 3)],
      ["Chop the shallot very finely.",
       "Shake it in a jar with the vinegar, mustard, oil, salt and pepper. It keeps a week in the fridge; shake before use."],
      [("baby_spinach", 80), ("pepitas", 20), ("radish", 60), ("chickpea", 150), ("tofu", 150), ("lemon", 5), ("oregano", 0.3)],
      ["Cut the tofu into small cubes and toss with lemon, oregano and salt (2 min).",
       "Toast the pumpkin seeds in a dry pan 2-3 min until they pop.",
       "Slice the radishes. Put the spinach, radishes, chickpeas and tofu in a bowl.",
       "Pour over the vinaigrette, toss and top with the seeds."],
      flags=("acidic",), base_time=5, meal_time=8, keeps=7, freezes=False,
      storage="Fridge 1 week in a closed jar.")
world("quiche", "both", "Tajine malsouqa with spinach & a green salad",
      "Tunisian tajine malsouqa: a spinach, egg and cottage cheese (or tofu cream) filling baked in crisp brick sheets, with baby spinach on the side.",
      "Tajine malsouqa with spinach (batch)",
      [("brick", 25), ("egg", 82.5), ("cottage", 120), ("spinach_frozen", 150), ("onion", 30), ("emmental", 15),
       ("oil", 3), ("garlic", 2)],
      ["Heat the oven to 180 °C. Thaw the spinach (microwave 4 min) and squeeze out all the water.",
       "Soften the chopped onion and garlic in a little of the oil, 4 min.",
       "Line an oiled dish with overlapping brick sheets, letting them hang over the edges, and brush them with the rest of the oil.",
       "Beat the eggs with the cottage cheese (or tofu cream: firm tofu blended with a splash of water), salt, pepper and a pinch of nutmeg. Stir in spinach, onion and half the cheese.",
       "Pour into the dish, sprinkle the rest of the cheese, fold the overhanging brick over the top and bake 30-35 min until set and golden. Cut into portions once cool."],
      [("baby_spinach", 60), ("oil", 4), ("fromage_blanc", 150), ("cinnamon", 0.3)],
      ["Reheat a slice 2 min in the microwave or 8 min in the oven (crisper).",
       "Dress the baby spinach with the oil and a pinch of salt (no vinegar at dinner, to keep it mild).",
       "Dessert: fromage blanc with cinnamon."],
      base_time=45, meal_time=5, keeps=4, freezes=True,
      storage="Fridge 4 days; freezes by the slice (reheat in the oven).")


# ---------------------------------------------------------------- plans (Sun..Sat)
# Mild dinners: spicy/tomato/citrus dishes are at lunch.
PLAN = {
    "winter": [
        ["bf_jar", "di_ojja", "sn_fruit_w", "di_chorba_mild"],
        ["bf_scramble_w", "di_lablabi", "sn_dip_w", "di_bowl_w"],
        ["bf_jar", "lu_winter_salad", "sn_fruit_w", "di_tofu_broccoli"],
        ["bf_scramble_w", "lu_chorba", "sn_dip_w", "di_tajine_w"],
        ["bf_jar", "lu_winter_salad", "sn_fruit_w", "di_markat"],
        ["bf_scramble_w", "lu_bowl_w", "sn_dip_w", "di_leek_chickpea"],
        ["bf_jar", "di_couscous_w", "sn_dip_w", "di_chorba_mild"],
    ],
    "summer": [
        ["bf_jar", "di_chakchouka", "sn_fruit_s", "di_lentil_courgette"],
        ["bf_scramble_s", "lu_bowl_s", "sn_dip_s", "di_felfel"],
        ["bf_jar", "lu_salade_tunisienne", "sn_fruit_s", "di_tofu_courgette"],
        ["bf_scramble_s", "lu_lentil_salad", "sn_dip_s", "di_tajine_s"],
        ["bf_jar", "lu_salade_tunisienne", "sn_fruit_s", "di_kafteji"],
        ["bf_scramble_s", "lu_bowl_s", "sn_dip_s", "di_chickpea_courgette"],
        ["bf_jar", "di_couscous_s", "sn_dip_s", "di_lentil_courgette"],
    ],
}
MOVE = ["walk", "walk", "strength", "walk", "walk", "walk", "strength"]
t("move.walk", "20-min brisk walk (within 30 min after the most carb-heavy meal)")
t("move.strength", "Strength session (40 min) + 20-min walk")

# ---------------------------------------------------------------- batch guides
GUIDE = {}


def guide(season, steps):
    """Steps are tuples (clock, text, recipes, superu_text) or dicts with an explicit 'key'
    (explicit keys keep existing translation keys stable when steps are inserted)."""
    out, n = [], 0
    for st in steps:
        if isinstance(st, dict):
            key = f"g.{st['key']}"
            g = {"clock": st["clock"], "text": t(key, st["text"]), "recipes": st.get("recipes", [])}
            if st.get("requires"):
                g["requires"] = st["requires"]
            out.append(g)
            continue
        n += 1
        clock, text = st[0], st[1]
        g = {"clock": clock, "text": t(f"g.{season}.{n}", text), "recipes": list(st[2]) if len(st) > 2 else []}
        if len(st) > 3 and st[3]:
            g["text_superu"] = t(f"g.{season}.{n}.su", st[3])
        out.append(g)
    GUIDE[season] = out


CHICK_SOAK = {"key": "chick.soak", "clock": "-12 h", "requires": "chickpea:dry",
              "text": "Saturday evening: soak {chickpeas} of dry chickpeas in 3 times their volume of cold water."}
CHICK_COOK = {"key": "chick.cook", "clock": "0:02", "requires": "chickpea:dry",
              "text": "Drain the chickpeas, cover with fresh water (no salt) and pressure-cook 25 min, or simmer 1 h 30 until tender. Drain, keep in boxes: fridge for Sunday-Wednesday, freezer for Thursday-Saturday. They give {cooked} cooked."}


SEEDS_TXT = ("Toast the week's pumpkin seeds (about 60 g: 1 level tbsp per lunch) in a dry pan for 2-3 min until they pop; "
             "cool and keep them in a jar. Keep the ground flaxseed in a closed jar in the fridge.")


guide("winter", [
    CHICK_SOAK,
    ("0:00", "Get out: 2 pots, 1 small saucepan, 1 large frying pan, 1 baking tray, 1 small oven dish, boxes and freezer bags with labels. Heat the oven to 220 °C and boil a full kettle."),
    CHICK_COOK,
    ("0:05", "Pour boiling stock over the TVP and leave it to soak.", ["tvp_mince"],
     "Start the lentils for the mince and the markat: one pot, plenty of water, 20 min."),
    ("0:08", "Peel and dice the butternut (all of it: some goes on the tray, some in the couscous broth). Toss the tray part with the frozen cauliflower, harissa and cumin. Roast 30 min.", ["roast_veg", "couscous_broth"]),
    ("0:15", "Carrots for omek houria: peel, slice, put on to boil/steam 15 min.", ["omek_houria"]),
    ("0:18", "Chorba: dice onion, carrot, celery, leek; soften in pot 1, add spices, lentils, bulgur, stock and water. Simmer 30 min.", ["chorba"]),
    ("0:25", "TVP mince in the large pan: onion, garlic, spices, then TVP and tomatoes, 10 min. Box it.", ["tvp_mince"],
     "Lentil-tofu mince in the large pan: onion, garlic, crumbled tofu 5 min, spices, then drained lentils and tomatoes, 10 min. Box it."),
    ("0:35", "Drain and mash the carrots with garlic, harissa, carvi, oil and lemon (omek houria). Box it.", ["omek_houria"]),
    ("0:40", "Same pan, no washing needed: Marqet sebnakh (onion, spices, spinach, tomatoes, chickpeas, soaked TVP), 15 min.", ["markat"],
     "Same pan, no washing needed: Marqet sebnakh (onion, tofu, spices, spinach, tomatoes, chickpeas, lentils), 15 min."),
    ("0:40", "Take the tray out. Turn the oven down to 180 °C.", ["roast_veg"]),
    ("0:45", "Couscous broth in pot 2: onion, tomato paste, harissa, ras el hanout, frozen couscous vegetables, butternut, chickpeas, water. Simmer 25 min.", ["couscous_broth"]),
    ("0:50", "Tajine: squeeze the thawed spinach, beat eggs + cottage cheese + emmental + parsley, pour into the oiled dish, bake 25 min.", ["tajine_spinach"]),
    ("0:55", "Kettle again: bulgur in a bowl, covered, 15 min. Put the eggs on to boil 10 min.", ["bulgur", "boiled_egg"]),
    ("0:58", "Lablabi broth in the small saucepan: chickpeas, crushed garlic, cumin, stock cube and 400 ml water per portion; simmer 10 min.", ["lablabi_broth"]),
    ("1:05", "Tofu feta, breakfast jars, and the fromage blanc dip.", ["tofu_feta", "oat_jar", "dip"]),
    {"key": "seeds.toast", "clock": "1:10", "text": SEEDS_TXT},
    ("1:15", "Turn off the chorba and broth. Let everything cool (max 2 hours out of the fridge), then portion and label each box with the day."),
    ("1:30", "Fridge: everything eaten Sunday to Wednesday. Freezer: everything for Thursday to Saturday (see the table below). The night before, move the next day's box from freezer to fridge."),
])
guide("summer", [
    CHICK_SOAK,
    ("0:00", "Get out: 2 pots, 1 large frying pan, 1 baking tray, 2 oven dishes, boxes and freezer bags with labels. Turn the oven grill to 250 °C and boil a full kettle."),
    CHICK_COOK,
    ("0:05", "Mechouia: peppers, tomatoes, onion and garlic under the grill 25 min, turn once.", ["mechouia"]),
    ("0:07", "Pour boiling stock over the TVP for the mince, and boiling water over the TVP + bulgur for the stuffed peppers.", ["tvp_mince", "felfel_mahchi"],
     "Lentils for the mince and the stuffed peppers: one pot, plenty of water, 20 min. Bulgur for the peppers: soak in boiling water."),
    ("0:10", "Lentils for the salad in pot 2: simmer 20 min, add the bulgur for the last 8 min.", ["lentil_salad_base"]),
    ("0:15", "Chakchouka sauce in the large pan: onion, garlic, peppers, tomatoes, harissa, carvi. Simmer 15 min. Box it.", ["chakchouka_base"]),
    ("0:30", "Take out the grilled vegetables, close them in a box 5 min. Oven down to 190 °C.", ["mechouia"]),
    ("0:32", "Stuffed peppers: mix the filling, fill the peppers, into a dish with tomatoes and oil, foil on, bake 35 min.", ["felfel_mahchi"]),
    ("0:35", "Drain the lentils + bulgur, spread on a tray to cool fast.", ["lentil_salad_base"]),
    ("0:38", "TVP mince in the large pan: onion, garlic, spices, then TVP and tomatoes, 10 min.", ["tvp_mince"],
     "Lentil-tofu mince in the large pan: onion, garlic, crumbled tofu 5 min, spices, then lentils and tomatoes, 10 min."),
    ("0:50", "Peel and chop the grilled vegetables; season the mechouia. Box it.", ["mechouia"]),
    ("0:55", "Courgette tajine: grate and squeeze the courgette, beat with eggs + cottage cheese + emmental + parsley; into the oven with the peppers for 25 min.", ["tajine_courgette"]),
    ("1:00", "Kettle: bulgur for the bowls, 15 min covered. Eggs on to boil 10 min.", ["bulgur", "boiled_egg"]),
    ("1:10", "Tofu feta, breakfast jars, and the fromage blanc dip.", ["tofu_feta", "oat_jar", "dip"]),
    {"key": "seeds.toast", "clock": "1:15", "text": SEEDS_TXT},
    ("1:25", "Let everything cool (max 2 hours out of the fridge), portion and label with the day."),
    ("1:40", "Fridge: everything eaten Sunday to Wednesday. Freezer: everything for Thursday to Saturday (see the table below). The night before, move the next day's box from freezer to fridge."),
])

# ---------------------------------------------------------------- UI strings
UI = {
    "site.title": "Tunisian batch-cooking meal plan",
    "site.tagline": "Vegetarian, high-protein, spicy, quick. Winter and summer versions.",
    "nav.home": "Home", "nav.plan": "Meal plan", "nav.recipes": "Recipes", "nav.batch": "Batch cooking",
    "nav.shopping": "Shopping list",
    "season.winter": "Winter", "season.summer": "Summer",
    "src.label": "Tofu & soy from", "src.asian": "Asian market", "src.superu": "Supermarket only",
    "src.help.asian": "Tofu and textured soy (TVP) bought at an Asian or organic shop; everything else at Super U.",
    "src.help.superu": "Everything at Super U. Super U doesn't sell TVP, so lentils + tofu replace it (a little less protein, a few more calories).",
    "batch.toggle": "I batch-cooked on Sunday",
    "batch.on": "Batch version: uses the components you prepared on Sunday.",
    "batch.off": "Cook-from-scratch version: makes everything for this one meal.",
    "batch.fresh_only": "Nothing to prepare ahead for this one: it's quick to make fresh.",
    "r.ingredients": "Ingredients", "r.steps": "Steps", "r.uses": "Uses from your batch",
    "r.portion": "portion", "r.portions": "portions", "r.min": "min", "r.time": "Time",
    "r.per_portion": "Per portion", "r.storage": "Storage", "r.make_first": "First make",
    "r.batch_qty": "Batch quantities", "r.used_in": "Used in", "r.back": "All recipes",
    "kind.base": "Batch components", "kind.breakfast": "Breakfasts", "kind.lunch": "Lunches",
    "kind.snack": "Snacks", "kind.dinner": "Dinners",
    "day.0": "Sunday", "day.1": "Monday", "day.2": "Tuesday", "day.3": "Wednesday", "day.4": "Thursday",
    "day.5": "Friday", "day.6": "Saturday",
    "meal.0": "Breakfast", "meal.1": "Lunch", "meal.2": "Snack", "meal.3": "Dinner",
    "plan.title": "Weekly meal plan", "plan.move": "Movement", "plan.avg": "Weekly average",
    "plan.intro": "Sunday is batch-cooking day. Per-day nutrition is calculated from the recipes (estimates, ±10%).",
    "n.kcal": "kcal", "n.protein": "Protein", "n.carbs": "Net carbs", "n.fat": "Fat", "n.fibre": "Fibre",
    "batch.title": "Sunday batch cooking, step by step",
    "batch.intro": "About 1 h 30 to 1 h 45, mostly waiting time. Tick the steps as you go (saved on this device).",
    "batch.reset": "Reset ticks", "batch.produces": "What you'll have at the end",
    "batch.where": "Where each portion goes", "batch.fridge": "Fridge", "batch.freezer": "Freezer",
    "batch.component": "Component", "batch.days": "Eaten on",
    "shop.title": "Shopping list", "shop.week": "Week",
    "shop.intro": "Prices from Super U Paris Clichy (coursesu.com), stored once on {date}. Pantry items, spices and frozen packs last several weeks, so they only appear in the weeks you need to restock. Fresh items are bought every week.",
    "shop.total": "Total this week (ticked / planned)", "shop.avg": "Average per week over {n} weeks",
    "shop.need": "Needed this week", "shop.buy": "Buy", "shop.price": "Price", "shop.stock": "Still in stock — nothing to buy",
    "shop.estimated": "estimated price", "shop.other_shop": "not at Super U",
    "shop.pack": "pack", "shop.lasts": "lasts ~{n} weeks", "shop.print": "Print", "shop.hide_got": "👁️ Hide ticked", "shop.show_got": "👁️ Show ticked",
    "shop.cycle": "The list repeats in a {n}-week cycle: week 1 is the big first shop.",
    "home.targets": "Daily targets", "home.targets.text": "About 1,700 kcal and 135-140 g protein a day, slow carbs from whole grains and legumes (≈150-165 g net), 40 g+ fibre, eggs capped at ~14 a week.",
    "home.how": "How it works",
    "home.how.1": "Sunday: follow the batch-cooking guide (≈1 h 45).",
    "home.how.2": "Weekdays: breakfasts and lunches take 1-6 minutes, dinners 5-15.",
    "home.how.3": "Each recipe has a switch: with your Sunday batch, or cooked from scratch.",
    "home.move": "Movement", "home.move.text": "A 20-minute brisk walk every day, right after the most carb-heavy meal, plus two 40-minute home strength sessions (Tuesday and Saturday).",
    "home.safety": "Food safety", "home.safety.text": "Cooked legumes, grains and soy keep 3-4 days in the fridge. Anything eaten from Thursday on is frozen on Sunday and moved to the fridge the night before.",
    "home.gaps": "Nutrients to watch", "home.gaps.text": "Vitamin D (October-March), vitamin B12 (borderline from dairy and eggs), long-chain omega-3. Iron absorbs better with lemon/peppers and without tea at meals.",
    "home.disclaimer": "Nutrition values are estimates from standard food tables. This is not medical advice.",
    "footer.prices": "Prices scraped once from coursesu.com on {date}; they will drift.",
    "batch.cupboard": "Cupboard (dry mix)",
    "shop.dry": "dry weight (≈ {n} once cooked)",
    "batch.midweek": "Doesn't keep that long and doesn't freeze: make this portion on Wednesday evening (3 min).",
    "legend.batch": "from the Sunday batch (fridge)",
    "legend.freezer": "from the freezer: move it to the fridge the night before",
    "legend.fresh": "made fresh",
    "plan.week_of": "Week of {date}", "plan.this_week": "this week",
    "plan.prev": "Previous week", "plan.next": "Next week",
    "world.swap": "Replace this meal", "world.planned": "Planned dish",
    "world.badge": "Favourite dish", "world.reset": "Undo this week's swaps",
    "world.legend": "Lunch and dinner, any day, can be replaced with the selector under them: by a favourite dish, or by another dish of the plan to change the order (say couscous on Monday and the ojja on Saturday). The choice is saved for that week, and the batch-cooking guide and shopping list follow it.",
    "flag.spicy": "spicy", "flag.rich": "rich",
    "kind.world": "Favourite dishes",
    "world.intro": "Your favourite vegetarian dishes, from Tunisia and around the world, adapted to the same targets (about 550-650 kcal and 35-50 g protein a portion). Swap them into any meal from the weekly plan.",
    "batch.world_step": "Favourite dish of the week: {name} — {n} portion(s)",
    "batch.swaps": "Includes this week's favourite-dish swaps; steps for dishes you swapped out are hidden.",
    "shop.restart": "Restart the cycle this week",
    "home.how.5": "Bored of a dish? On the meal plan, swap any meal for a favourite dish (mapo tofu, curry, dal, maffé, tajine malsouqa...). The batch guide and the shopping list update automatically.",
}
for k, v in UI.items():
    t(k, v)



# ---------------------------------------------------------------- kitchen measures
# grams per US cup (240 ml) and per tablespoon (15 ml; 1 tsp = 1/3 tbsp). None = not measured that way.
# Only for things that pour or scoop easily (no fromage blanc, tofu, cottage...). Piece counts win when shown.
MEASURES = {
    "oats": (90, 5.5), "bulgur": (150, 9.5), "quinoa": (170, 10.5), "couscous": (175, 11), "pasta": (100, None),
    "lentil": (190, 12), "red_lentil": (190, 12), "tvp": (95, 6),
    "chickpea": (165, None), "kidney_bean": (175, None), "white_bean": (175, None),
    "tomato_pulp": (240, 15), "tomato_paste": (None, 16), "harissa": (None, 15), "mustard": (None, 15),
    "vinegar": (240, 15), "soy_sauce": (255, 16), "oil": (216, 13.5), "peanut_butter": (None, 16), "capers": (None, 9),
    "pepitas": (130, 8), "flax": (112, 7), "rapeseed_oil": (216, 13.5), "salt": (None, 18), "walnut": (100, 6.5), "emmental": (100, 6.5), "grana": (90, 5.5),
    "lemon": (None, 15), "parsley": (60, 3.8), "mint_fresh": (45, 2.8),
    "cumin": (None, 6.3), "carvi": (None, 6.3), "coriander": (None, 5.4), "paprika": (None, 6.9), "ras": (None, 6),
    "mint_dried": (None, 1.5), "cinnamon": (None, 7.8), "oregano": (None, 3), "curry": (None, 6.3), "ginger": (None, 5.4),
}
MEASURES = {k: v for k, v in MEASURES.items() if k in ING}

# ---------------------------------------------------------------- piece counts
# ingredient: (average grams per piece, (en one, en other), (fr one, fr other), (ar unit, ar item))
AR_UNITS = {"hab": ("حبة", "حبتا", "حبات", "حبة"), "fass": ("فص", "فصا", "فصوص", "فصًا"),
            "ud": ("عود", "عودا", "أعواد", "عودًا"), "shariha": ("شريحة", "شريحتا", "شرائح", "شريحة")}
PIECES = {
    "walnut": (4, ("walnut", "walnuts"), ("noix", "noix"), ("hab", "جوز")),
    "carrot": (90, ("carrot", "carrots"), ("carotte", "carottes"), ("hab", "جزر")),
    "onion": (110, ("onion", "onions"), ("oignon", "oignons"), ("hab", "بصل")),
    "garlic": (3.5, ("garlic clove", "garlic cloves"), ("gousse d'ail", "gousses d'ail"), ("fass", "ثوم")),
    "lemon": (30, ("lemon (juice)", "lemons (juice)"), ("citron (jus)", "citrons (jus)"), ("hab", "ليمون (العصير)")),
    "clementine": (70, ("clementine", "clementines"), ("clémentine", "clémentines"), ("hab", "كليمنتين")),
    "orange": (150, ("orange", "oranges"), ("orange", "oranges"), ("hab", "برتقال")),
    "pear": (170, ("pear", "pears"), ("poire", "poires"), ("hab", "إجاص")),
    "fennel": (250, ("fennel bulb", "fennel bulbs"), ("bulbe de fenouil", "bulbes de fenouil"), ("hab", "بسباس")),
    "radish": (12, ("radish", "radishes"), ("radis", "radis"), ("hab", "فجل")),
    "celery": (40, ("celery stick", "celery sticks"), ("branche de céleri", "branches de céleri"), ("ud", "كرافس")),
    "tomato": (120, ("tomato", "tomatoes"), ("tomate", "tomates"), ("hab", "طماطم")),
    "pepper": (150, ("pepper", "peppers"), ("poivron", "poivrons"), ("hab", "فلفل")),
    "courgette": (250, ("courgette", "courgettes"), ("courgette", "courgettes"), ("hab", "كوسة")),
    "aubergine": (350, ("aubergine", "aubergines"), ("aubergine", "aubergines"), ("hab", "باذنجان")),
    "cucumber": (300, ("cucumber", "cucumbers"), ("concombre", "concombres"), ("hab", "خيار")),
    "cherry_tomato": (12, ("cherry tomato", "cherry tomatoes"), ("tomate cerise", "tomates cerises"), ("hab", "طماطم كرزية")),
    "nectarine": (140, ("nectarine", "nectarines"), ("nectarine", "nectarines"), ("hab", "نكتارين")),
    "apricot": (40, ("apricot", "apricots"), ("abricot", "abricots"), ("hab", "مشمش")),
    "watermelon": (250, ("slice of watermelon", "slices of watermelon"), ("tranche de pastèque", "tranches de pastèque"), ("shariha", "دلاع")),
    "butternut": (1200, ("butternut squash", "butternut squashes"), ("courge butternut", "courges butternut"), ("hab", "قرع")),
    "shallot": (30, ("shallot", "shallots"), ("échalote", "échalotes"), ("hab", "بصل أحمر صغير (شالوط)")),
    "apple": (150, ("apple", "apples"), ("pomme", "pommes"), ("hab", "تفاح")),
    "turnip": (150, ("turnip", "turnips"), ("navet", "navets"), ("hab", "لفت")),
    "strawberry_frozen": (12, ("strawberry", "strawberries"), ("fraise", "fraises"), ("hab", "فراولة")),
}
# how each item can sensibly be split (denominators); default halves/thirds/quarters
DIVIDE = {"radish": [1], "cherry_tomato": [1], "strawberry_frozen": [1], "garlic": [2],
          "walnut": [2], "clementine": [2], "apricot": [2], "nectarine": [2], "pear": [2], "watermelon": [2],
          "butternut": [2, 3, 4, 6, 8], "cucumber": [2, 3, 4, 6], "courgette": [2, 3, 4, 6], "aubergine": [2, 3, 4, 6]}
EXTRA = {"fr": {}, "ar": {}}
for k, (g, en, fr, ar) in PIECES.items():
    t(f"pc.{k}.one", en[0]); t(f"pc.{k}.other", en[1])
    EXTRA["fr"][f"pc.{k}.one"] = fr[0]; EXTRA["fr"][f"pc.{k}.other"] = fr[1]
    u = AR_UNITS[ar[0]]
    for form, word in zip(("one", "two", "few", "many"), u):
        EXTRA["ar"][f"pc.{k}.{form}"] = f"{word} {ar[1]}"

EXTRA["fr"]["src.superu"] = "Supermarché uniquement"
EXTRA["fr"]["i.mapo_chilli"] = "Pâte de piment du mapo tofu"; EXTRA["ar"]["i.mapo_chilli"] = "معجون الفلفل الحار لتوفو مابو"
EXTRA["fr"]["i.doubanjiang"] = "Pâte de piment aux fèves (doubanjiang)"; EXTRA["ar"]["i.doubanjiang"] = "معجون الفول الحار (دوبانجيانغ)"
EXTRA["fr"]["g.chick.soak"] = "Samedi soir : faites tremper {chickpeas} de pois chiches secs dans 3 fois leur volume d'eau froide."
EXTRA["ar"]["g.chick.soak"] = "مساء السبت: انقع {chickpeas} من الحمص الجاف في ثلاثة أضعاف حجمه من الماء البارد."
EXTRA["fr"]["g.chick.cook"] = "Égouttez les pois chiches, couvrez d'eau fraîche (sans sel) et faites cuire 25 min à l'autocuiseur, ou 1 h 30 à petit feu jusqu'à ce qu'ils soient tendres. Égouttez et mettez en boîtes : réfrigérateur pour dimanche-mercredi, congélateur pour jeudi-samedi. Cela donne {cooked} de pois chiches cuits."
EXTRA["ar"]["g.chick.cook"] = "صفّ الحمص وغطّه بماء جديد (بدون ملح) واطبخه 25 دقيقة في طنجرة الضغط، أو ساعة ونصف على نار هادئة حتى ينضج. صفّه ووزّعه في علب: الثلاجة من الأحد إلى الأربعاء، والمجمّد من الخميس إلى السبت. ستحصل على {cooked} من الحمص المطبوخ."
EXTRA["fr"]["shop.dry"] = "poids sec (≈ {n} une fois cuits)"
EXTRA["ar"]["shop.dry"] = "الوزن الجاف (≈ {n} بعد الطبخ)"
EXTRA["ar"]["src.superu"] = "السوبرماركت فقط"


# ---------------------------------------------------------------- ingredient switches ("My ingredients")
# One switch per ingredient. Option kinds: original (first), "to" = replace by another ingredient
# (factor f on the quantity), "variant" = same ingredient, different product (e.g. dry vs canned).
ISW = [
    {"ing": "bulgur", "options": [{"id": "bulgur"},
        {"id": "quinoa", "to": "quinoa", "f": 1,
         "note": "Same dry weight. Rinse it, then simmer 12-15 min (soaking is not enough). Gluten-free; a little more protein and fat, a little less fibre.",
         "words": True, "steps": {"r.bulgur.s1": "Rinse the quinoa well in a sieve. Simmer it covered in twice its volume of salted water for 12-15 min, until the water is absorbed. Leave 5 min off the heat, then fluff with a fork.", "r.lentil_salad_base.s1": "Simmer the lentils 20 min in salted water until just tender. Add the rinsed quinoa for the last 12 min.", "r.felfel_mahchi.s1": "Soak the TVP in boiling water for 10 min and drain. Simmer the rinsed quinoa 10 min in water and drain.", "r.felfel_mahchi.su1": "Cook the lentils 20 min and drain, adding the rinsed quinoa for the last 12 min.", "r.wb_mujaddara.s3": "Add the rinsed quinoa and the cinnamon to the lentils with just enough water to cover; cook 15 min covered, then fold in half the onions and put the rest on top.", "g.winter.12": "Small pan: rinsed quinoa with twice its volume of salted water, simmer covered 12-15 min. Put the eggs on to boil 10 min.", "g.summer.12": "Small pan: rinsed quinoa for the bowls, twice its volume of water, 12-15 min covered. Eggs on to boil 10 min.", "g.summer.3": "Pour boiling stock over the TVP for the mince, and boiling water over the TVP for the stuffed peppers. Simmer the rinsed quinoa for the peppers 10 min.", "g.summer.3.su": "Lentils for the mince and the stuffed peppers: one pot, plenty of water, 20 min. Add the rinsed quinoa for the peppers for the last 12 min.", "g.summer.4": "Lentils for the salad in pot 2: simmer 20 min, add the rinsed quinoa for the last 12 min."}}]},
    {"ing": "bread", "options": [
        {"id": "supermarket", "variant": "", "name": "Super U wholegrain sandwich bread (frozen)", "note": "550 g bag: freeze it on arrival and toast slices straight from frozen. One bag lasts about 4-5 weeks."},
        {"id": "bakery", "variant": "bakery", "name": "Wholegrain bread from the bakery", "note": "Buy a half loaf each week (keeps 3-4 days). Estimated price."}]},
    {"ing": "tofu", "options": [
        {"id": "superu", "variant": "", "name": "Super U (Bjorg 2 × 200 g)", "note": "Estimated price: it was out of stock at Super U Clichy on 10/12/2026."},
        {"id": "asian", "variant": "asian", "name": "Asian grocery (500 g block)", "note": "Cheaper, but a second shop."}]},
    {"ing": "tvp", "options": [
        {"id": "replace", "to": [["lentil", 0.85], ["tofu", 1.7]], "name": "Replaced by lentils + tofu (all from Super U)", "note": "Super U doesn't sell TVP. Recipes switch to their lentil-and-tofu version."},
        {"id": "tvp", "name": "Textured soy (TVP) from an organic shop or online", "note": "1 kg lasts about 5 weeks. Slightly fewer calories and carbs, a little more protein."}]},
    {"ing": "chickpea", "options": [
        {"id": "dry", "variant": "dry", "name": "Dry, cooked on batch day", "note": "Soak on Saturday evening, 25 min in the pressure cooker on Sunday. Cheapest."},
        {"id": "canned", "variant": "canned", "name": "Canned", "note": "No soaking or cooking; just rinse."}]},
    {"ing": "tomato_pulp", "options": [
        {"id": "diced", "variant": "", "name": "Canned diced tomatoes", "note": "Keeps some texture in sauces."},
        {"id": "puree", "variant": "puree", "name": "Tomato purée (carton)", "note": "Smoother sauces, about half the price."}]},
    {"ing": "parsley", "options": [
        {"id": "fresh", "variant": "", "name": "Fresh bunch", "note": "Cheapest per gram, but keeps about a week."},
        {"id": "frozen", "variant": "frozen", "name": "Frozen chopped", "note": "No waste, keeps for months; more expensive per gram."}]},
    {"ing": "cottage", "options": [{"id": "cottage"}, {"id": "ricotta", "to": "ricotta", "f": 1},
                                   {"id": "fromage_blanc", "to": "fromage_blanc", "f": 1},
                                   {"id": "tofu_cream", "to": [["tofu", 0.8]], "name": "Tofu cream (firm tofu blended with a splash of water)",
                                    "note": "Dairy-free; about the same protein as cottage cheese. The tofu comes from the shop chosen in the Tofu switch."}]},
    {"ing": "pepitas", "options": [{"id": "pepitas"}, {"id": "walnut", "to": "walnut", "f": 1}]},
    {"ing": "walnut", "options": [{"id": "walnut"}, {"id": "pepitas", "to": "pepitas", "f": 1,
                                   "note": "More protein; walnuts give more omega-3 (ALA)."}]},
    {"ing": "strawberry_frozen", "options": [{"id": "strawberry_frozen"}, {"id": "clementine", "to": "clementine", "f": 1},
                                             {"id": "apple", "to": "apple", "f": 1}]},
    {"ing": "fennel", "options": [{"id": "fennel"}, {"id": "carrot", "to": "carrot", "f": 1},
                                  {"id": "cabbage", "to": "cabbage", "f": 1}]},
    {"ing": "radish", "options": [{"id": "radish"}, {"id": "celery", "to": "celery", "f": 1},
                                  {"id": "pepper", "to": "pepper", "f": 1}]},
    {"ing": "mapo_chilli", "scoped": True, "options": [
        {"id": "harissa", "to": "harissa", "f": 1, "name": "Harissa + paprika (Super U)",
         "note": "The supermarket stand-in: hot and smoky, without the fermented depth."},
        {"id": "doubanjiang", "to": "doubanjiang", "f": 1.5, "name": "Chilli bean paste (doubanjiang), Asian grocery",
         "note": "The authentic Sichuan paste of fermented broad beans and chilli: deeper and saltier, so the recipe uses half the soy sauce. A 500 g jar keeps months in the fridge. Contains wheat.",
         "steps": {"r.wb_mapo.s1": "Fry the chopped onion, garlic and ginger in the oil 2 min; add the chilli bean paste and fry 1 min until the oil turns red, then the paprika and half the soy sauce (the paste is already salty).", "r.w_mapo.desc": "Sichuan-style soft tofu in a spicy, garlicky sauce made with chilli bean paste (doubanjiang).", "r.wb_mapo.desc": "Sichuan-style soft tofu in a spicy, garlicky sauce made with chilli bean paste (doubanjiang)."}}]},
    {"ing": "fromage_blanc", "options": [{"id": "fromage_blanc"},
        {"id": "skyr", "to": "skyr", "f": 0.75, "note": "Three quarters of the quantity gives the same protein; thicker."}]},
]
ISW_FR = {"mapo_chilli.harissa": ("Harissa + paprika (Super U)", "Le remplaçant du supermarché : piquant et fumé, sans la profondeur fermentée."),
          "mapo_chilli.doubanjiang": ("Pâte de piment aux fèves (doubanjiang), épicerie asiatique", "La vraie pâte du Sichuan, à base de fèves fermentées et de piment : plus profonde et plus salée, la recette utilise donc moitié moins de sauce soja. Un pot de 500 g se garde des mois au réfrigérateur. Contient du blé."),
          "bulgur.quinoa": (None, "Même poids sec. Rincez-le, puis faites-le cuire 12-15 min à frémissement (le tremper ne suffit pas). Sans gluten ; un peu plus de protéines et de lipides, un peu moins de fibres."),
          "bread.supermarket": ("Pain de mie complet Super U (congelé)", "Sachet de 550 g : congelez-le dès l'achat et faites griller les tranches surgelées. Un sachet dure environ 4-5 semaines."),
          "bread.bakery": ("Pain complet de boulangerie", "Un demi-pain chaque semaine (se garde 3-4 jours). Prix estimé."),
          "cottage.tofu_cream": ("Crème de tofu (tofu ferme mixé avec un peu d'eau)", "Sans produit laitier ; à peu près autant de protéines que le cottage cheese. Le tofu vient du magasin choisi dans le choix « Tofu »."),
          "walnut.pepitas": (None, "Plus de protéines ; les noix apportent plus d'oméga-3 (ALA)."),
          "tofu.superu": ("Super U (Bjorg 2 × 200 g)", "Prix estimé : il était en rupture chez Super U Clichy le 10/12/2026."),
          "tofu.asian": ("Épicerie asiatique (bloc de 500 g)", "Moins cher, mais un deuxième magasin."),
          "tvp.replace": ("Remplacées par lentilles + tofu (tout chez Super U)", "Super U ne vend pas de PST. Les recettes passent à leur version lentilles-tofu."),
          "tvp.tvp": ("PST (protéines de soja texturées) en magasin bio ou en ligne", "1 kg dure environ 5 semaines. Un peu moins de calories et de glucides, un peu plus de protéines."),
"chickpea.dry": ("Secs, cuits le jour du batch", "Trempage le samedi soir, 25 min à l'autocuiseur le dimanche. Le moins cher."),
          "chickpea.canned": ("En conserve", "Ni trempage ni cuisson : il suffit de rincer."),
          "tomato_pulp.diced": ("Tomates en dés en conserve", "Garde un peu de texture dans les sauces."),
          "tomato_pulp.puree": ("Purée de tomates (brique)", "Sauces plus lisses, environ moitié prix."),
          "parsley.fresh": ("Botte fraîche", "Le moins cher au gramme, mais se garde environ une semaine."),
          "parsley.frozen": ("Surgelé haché", "Aucun gaspillage, se garde des mois ; plus cher au gramme."),
          "fromage_blanc.skyr": (None, "Les trois quarts de la quantité donnent autant de protéines ; plus épais.")}
ISW_AR = {"mapo_chilli.harissa": ("هريسة + بابريكا (Super U)", "البديل المتوفر في السوبرماركت: حار ومدخّن، دون عمق التخمير."),
          "mapo_chilli.doubanjiang": ("معجون الفول الحار (دوبانجيانغ)، محل آسيوي", "المعجون الأصلي من سيتشوان، من الفول المخمّر والفلفل الحار: أعمق نكهة وأكثر ملوحة، لذلك تستعمل الوصفة نصف كمية صلصة الصويا. علبة 500 غ تبقى أشهرًا في الثلاجة. يحتوي على القمح."),
          "bulgur.quinoa": (None, "نفس الوزن الجاف. اغسلها ثم اطبخها 12-15 دقيقة على نار هادئة (النقع لا يكفي). خالية من الغلوتين؛ بروتين ودهون أكثر بقليل وألياف أقل بقليل."),
          "bread.supermarket": ("خبز صندويتش كامل من Super U (مجمّد)", "كيس 550 غ: جمّده فور الشراء وحمّص الشرائح وهي مجمّدة. الكيس يكفي نحو 4-5 أسابيع."),
          "bread.bakery": ("خبز كامل من المخبزة", "نصف خبزة كل أسبوع (تدوم 3-4 أيام). سعر تقديري."),
          "cottage.tofu_cream": ("كريمة التوفو (توفو صلب مخلوط مع قليل من الماء)", "بلا حليب؛ بروتين قريب من الكوتاج. يأتي التوفو من المحل المختار في خيار «التوفو»."),
          "walnut.pepitas": (None, "بروتين أكثر؛ الجوز يعطي أوميغا-3 (ALA) أكثر."),
          "tofu.superu": ("Super U (Bjorg 2 × 200 غ)", "سعر تقديري: كان غير متوفر في Super U Clichy يوم 10/12/2026."),
          "tofu.asian": ("محل آسيوي (قطعة 500 غ)", "أرخص، لكنه محل ثانٍ."),
          "tvp.replace": ("يُعوَّض بالعدس + التوفو (كل شيء من Super U)", "لا يبيع Super U بروتين الصويا المحبب. تنتقل الوصفات إلى نسخة العدس والتوفو."),
          "tvp.tvp": ("بروتين الصويا المحبب من محل عضوي أو عبر الإنترنت", "الكيلوغرام يكفي نحو 5 أسابيع. سعرات وكربوهيدرات أقل قليلًا، وبروتين أكثر قليلًا."),
"chickpea.dry": ("جاف، يُطبخ يوم التحضير", "انقعه مساء السبت، و25 دقيقة في طنجرة الضغط يوم الأحد. الأرخص."),
          "chickpea.canned": ("معلّب", "بلا نقع ولا طبخ: يكفي شطفه."),
          "tomato_pulp.diced": ("طماطم مقطّعة معلّبة", "تحافظ على بعض القوام في الصلصات."),
          "tomato_pulp.puree": ("طماطم مهروسة (علبة كرتون)", "صلصات أنعم، بنحو نصف السعر."),
          "parsley.fresh": ("حزمة طازجة", "الأرخص للغرام، لكنها تدوم نحو أسبوع."),
          "parsley.frozen": ("مفروم مجمّد", "بلا هدر ويدوم أشهرًا؛ أغلى للغرام."),
          "fromage_blanc.skyr": (None, "ثلاثة أرباع الكمية تعطي البروتين نفسه؛ أكثف قوامًا.")}
# word swaps applied to recipe and guide texts when the option is on ("old>new|Old>New")
ISW_WORDS = {"bulgur.quinoa": ("bulgur>quinoa|Bulgur>Quinoa", "boulgour>quinoa|Boulgour>Quinoa", "برغل>كينوا")}
ISW_STEPS_FR = {
 "mapo_chilli.doubanjiang|r.wb_mapo.s1": "Faites revenir l'oignon haché, l'ail et le gingembre dans l'huile 2 min ; ajoutez la pâte de piment aux fèves et faites-la revenir 1 min jusqu'à ce que l'huile rougisse, puis le paprika et la moitié de la sauce soja (la pâte est déjà salée).",
 "mapo_chilli.doubanjiang|r.w_mapo.desc": "Tofu fondant à la sichuanaise dans une sauce épicée et aillée à la pâte de piment aux fèves (doubanjiang).",
 "mapo_chilli.doubanjiang|r.wb_mapo.desc": "Tofu fondant à la sichuanaise dans une sauce épicée et aillée à la pâte de piment aux fèves (doubanjiang).",
 "r.bulgur.s1": "Rincez bien le quinoa dans une passoire. Faites-le cuire à couvert dans deux fois son volume d'eau salée, 12-15 min à frémissement, jusqu'à absorption. Laissez reposer 5 min hors du feu, puis égrenez à la fourchette.",
 "r.lentil_salad_base.s1": "Faites cuire les lentilles 20 min à frémissement dans de l'eau salée, juste tendres. Ajoutez le quinoa rincé pour les 12 dernières minutes.",
 "r.felfel_mahchi.s1": "Faites gonfler les PST 10 min dans de l'eau bouillante et égouttez. Faites cuire le quinoa rincé 10 min dans de l'eau et égouttez.",
 "r.felfel_mahchi.su1": "Faites cuire les lentilles 20 min et égouttez, en ajoutant le quinoa rincé pour les 12 dernières minutes.",
 "r.wb_mujaddara.s3": "Ajoutez le quinoa rincé et la cannelle aux lentilles avec juste assez d'eau pour couvrir ; faites cuire 15 min à couvert, puis incorporez la moitié des oignons et mettez le reste dessus.",
 "g.winter.12": "Petite casserole : quinoa rincé avec deux fois son volume d'eau salée, 12-15 min à couvert à frémissement. Mettez les œufs à cuire 10 min.",
 "g.summer.12": "Petite casserole : quinoa rincé pour les bols, deux fois son volume d'eau, 12-15 min à couvert. Œufs à cuire 10 min.",
 "g.summer.3": "Versez du bouillon bouillant sur les PST pour le hachis, et de l'eau bouillante sur les PST pour les poivrons farcis. Faites cuire le quinoa rincé pour les poivrons 10 min.",
 "g.summer.3.su": "Lentilles pour le hachis et les poivrons farcis : une casserole, beaucoup d'eau, 20 min. Ajoutez le quinoa rincé pour les poivrons pour les 12 dernières minutes.",
 "g.summer.4": "Lentilles pour la salade dans la casserole 2 : laissez mijoter 20 min, ajoutez le quinoa rincé pour les 12 dernières minutes."
}
ISW_STEPS_AR = {
 "mapo_chilli.doubanjiang|r.wb_mapo.s1": "اقلِ البصل المفروم والثوم والزنجبيل في الزيت دقيقتين؛ أضف معجون الفول الحار وحرّكه دقيقة حتى يحمرّ الزيت، ثم البابريكا ونصف صلصة الصويا (المعجون مالح أصلًا).",
 "mapo_chilli.doubanjiang|r.w_mapo.desc": "توفو طري على طريقة سيتشوان في صلصة حارة بالثوم ومعجون الفول الحار (دوبانجيانغ).",
 "mapo_chilli.doubanjiang|r.wb_mapo.desc": "توفو طري على طريقة سيتشوان في صلصة حارة بالثوم ومعجون الفول الحار (دوبانجيانغ).",
 "r.bulgur.s1": "اغسل الكينوا جيدًا في مصفاة. اطبخها مغطاة في ضعف حجمها من الماء المملح على نار هادئة 12-15 دقيقة حتى يُمتص الماء. اتركها 5 دقائق بعيدًا عن النار ثم فكّكها بالشوكة.",
 "r.lentil_salad_base.s1": "اسلق العدس 20 دقيقة في ماء مملح حتى ينضج بالكاد. أضف الكينوا المغسولة في آخر 12 دقيقة.",
 "r.felfel_mahchi.s1": "انقع بروتين الصويا المحبب في ماء مغلي 10 دقائق وصفّه. اسلق الكينوا المغسولة 10 دقائق وصفّها.",
 "r.felfel_mahchi.su1": "اسلق العدس 20 دقيقة وصفّه، وأضف الكينوا المغسولة في آخر 12 دقيقة.",
 "r.wb_mujaddara.s3": "أضف الكينوا المغسولة والقرفة إلى العدس مع ماء يكفي لتغطيتها؛ اطبخها 15 دقيقة مغطاة، ثم اخلط نصف البصل وضع الباقي فوقها.",
 "g.winter.12": "قدر صغير: كينوا مغسولة مع ضعف حجمها من الماء المملح، 12-15 دقيقة مغطاة على نار هادئة. ضع البيض ليُسلق 10 دقائق.",
 "g.summer.12": "قدر صغير: كينوا مغسولة للأطباق، ضعف حجمها من الماء، 12-15 دقيقة مغطاة. البيض يُسلق 10 دقائق.",
 "g.summer.3": "اسكب المرق المغلي على بروتين الصويا للمفروم، والماء المغلي على بروتين الصويا للفلفل المحشي. اسلق الكينوا المغسولة للفلفل 10 دقائق.",
 "g.summer.3.su": "العدس للمفروم والفلفل المحشي: قدر واحد، ماء كثير، 20 دقيقة. أضف الكينوا المغسولة للفلفل في آخر 12 دقيقة.",
 "g.summer.4": "عدس السلاطة في القدر 2: اتركه يغلي بهدوء 20 دقيقة، وأضف الكينوا المغسولة في آخر 12 دقيقة."
}
def _isw_step_key(k):  # "sw.opt|orig" -> isw.step.sw.opt.orig (plain keys belong to bulgur.quinoa)
    sw, orig = k.split("|") if "|" in k else ("bulgur.quinoa", k)
    return f"isw.step.{sw}.{orig}"


for _k, _v in ISW_STEPS_FR.items():
    EXTRA["fr"][_isw_step_key(_k)] = _v
for _k, _v in ISW_STEPS_AR.items():
    EXTRA["ar"][_isw_step_key(_k)] = _v
for sw in ISW:
    for o in sw["options"]:
        k = f'{sw["ing"]}.{o["id"]}'
        if o.get("name"):
            o["name"] = t(f"isw.opt.{k}", o["name"])
        if o.get("note"):
            o["note"] = t(f"isw.note.{k}", o["note"])
        if o.get("steps"):
            o["steps"] = {orig: t(f"isw.step.{k}.{orig}", txt) for orig, txt in o["steps"].items()}
        if o.get("words"):
            o["words"] = t(f"isw.words.{k}", ISW_WORDS[k][0])
            EXTRA["fr"][f"isw.words.{k}"] = ISW_WORDS[k][1]; EXTRA["ar"][f"isw.words.{k}"] = ISW_WORDS[k][2]
        if k in ISW_FR:
            if ISW_FR[k][0]:
                EXTRA["fr"][f"isw.opt.{k}"] = ISW_FR[k][0]; EXTRA["ar"][f"isw.opt.{k}"] = ISW_AR[k][0]
            EXTRA["fr"][f"isw.note.{k}"] = ISW_FR[k][1]; EXTRA["ar"][f"isw.note.{k}"] = ISW_AR[k][1]
ISW_UI = {
    "home.how.4": ("Use the buttons at the top to switch season and language. Change ingredients, and where you buy tofu or soy, on the My ingredients page.",
                   "Utilisez les boutons en haut pour changer de saison et de langue. Changez d'ingrédients, et de magasin pour le tofu ou le soja, dans la page Mes ingrédients.",
                   "استعمل الأزرار في الأعلى لتغيير الموسم واللغة. غيّر المكوّنات، ومكان شراء التوفو أو الصويا، من صفحة مكوّناتي."),
    "shop.store.superu": ("Super U", "Super U", "Super U"),
    "shop.store.asian": ("Asian grocery", "Épicerie asiatique", "محل آسيوي"),
    "shop.store.online": ("Organic shop / online", "Magasin bio / en ligne", "محل عضوي / عبر الإنترنت"),
    "shop.subtotal": ("Subtotal", "Sous-total", "المجموع الفرعي"),
    "plan.group_regular": ("Dishes of this plan", "Plats du menu", "أطباق البرنامج"),
    "plan.moved": ("Moved here", "Déplacé ici", "نُقل إلى هنا"),
    "m.cup.one": ("cup", "tasse", "كوب"),
    "m.cup.other": ("cups", "tasses", "أكواب"),
    "m.tbsp": ("tbsp", "c. à s.", "ملعقة كبيرة"),
    "m.tsp": ("tsp", "c. à c.", "ملعقة صغيرة"),
    "m.pinch": ("a pinch", "une pincée", "رشة"),
    "m.legend": ("1 cup = 240 ml · 1 tbsp = 15 ml · 1 tsp = 5 ml. Grams stay the reference; cups and spoons are level, approximate.",
                 "1 tasse = 240 ml · 1 c. à s. = 15 ml · 1 c. à c. = 5 ml. Les grammes restent la référence ; tasses et cuillères sont rases et approximatives.",
                 "1 كوب = 240 مل · 1 ملعقة كبيرة = 15 مل · 1 ملعقة صغيرة = 5 مل. الغرامات هي المرجع؛ الأكواب والملاعق مسطّحة وتقريبية."),
    "shop.tip.freeze": ("Freeze on arrival; toast slices straight from frozen.", "À congeler dès l'achat ; faites griller les tranches directement surgelées.", "جمّده فور الشراء؛ حمّص الشرائح مباشرة وهي مجمّدة."),
    "shop.store.bakery": ("Bakery", "Boulangerie", "مخبزة"),
    "i.bread": (None, "Pain complet", "خبز كامل"),

    "nav.swaps": ("My ingredients", "Mes ingrédients", "مكوّناتي"),
    "isw.title": ("My ingredients", "Mes ingrédients", "مكوّناتي"),
    "isw.intro": ("Choose an alternative for any of these ingredients. Your choice applies everywhere: recipes, batch guide, shopping list, prices and nutrition, and is saved on this device. You can also switch from the ⇄ button next to an ingredient.",
                  "Choisissez une alternative pour chacun de ces ingrédients. Votre choix s'applique partout : recettes, guide du batch, liste de courses, prix et valeurs nutritionnelles, et il est enregistré sur cet appareil. Vous pouvez aussi changer depuis le bouton ⇄ à côté d'un ingrédient.",
                  "اختر بديلًا لأيّ من هذه المكوّنات. يُطبَّق اختيارك في كل مكان: الوصفات ودليل التحضير وقائمة المشتريات والأسعار والقيم الغذائية، ويُحفظ على هذا الجهاز. يمكنك أيضًا التبديل من زر ⇄ بجانب المكوّن."),
    "isw.vs": ("Differences are per week, compared with your current choice ({season}, average over {n} weeks).",
               "Les écarts sont par semaine, par rapport à votre choix actuel ({season}, moyenne sur {n} semaines).",
               "الفروق أسبوعية، مقارنةً باختيارك الحالي ({season}، المعدّل على {n} أسابيع)."),
    "isw.current": ("current", "actuel", "الحالي"),
    "isw.same": ("same cost", "même coût", "التكلفة نفسها"),
    "isw.week": ("/ week", "/ semaine", "/ أسبوع"),
    "isw.day": ("/ day", "/ jour", "/ يوم"),
    "isw.unused": ("Not used in this season's plan.", "Pas utilisé dans le menu de cette saison.", "غير مستعمل في قائمة هذا الموسم."),
    "isw.reset": ("Back to defaults", "Revenir aux choix par défaut", "العودة إلى الاختيارات الافتراضية"),
    "isw.switch": ("Switch ingredient", "Changer d'ingrédient", "تبديل المكوّن"),
    "isw.compare": ("Compare prices and nutrition", "Comparer prix et nutrition", "قارن الأسعار والقيم الغذائية"),
    "isw.changed": ("{n} ingredient(s) switched", "{n} ingrédient(s) changé(s)", "عدد المكوّنات المبدّلة: {n}"),
    "i.ricotta": (None, "Ricotta", "ريكوتا"),
    "i.skyr": (None, "Skyr 0 %", "سكير 0%"),
    "i.apple": (None, "Pommes", "تفاح"),
    "i.chickpea": (None, "Pois chiches cuits", "حمص مطبوخ"),
}
for k, (en, fr, ar) in ISW_UI.items():
    if en:
        t(k, en)
    EXTRA["fr"][k] = fr; EXTRA["ar"][k] = ar


# renamed 'world' -> 'favourite' dishes + new favourite dishes (hand-written FR/AR)
EXTRA['fr'].update({
 "world.swap": "Remplacer par un plat favori",
 "world.badge": "Plat favori",
 "world.legend": "Chaque repas, chaque jour, peut être remplacé par un plat favori grâce au menu sous le plat. Le choix est enregistré pour cette semaine, et le guide du batch cooking et la liste de courses suivent.",
 "kind.world": "Plats favoris",
 "world.intro": "Vos plats végétariens favoris, de Tunisie et du monde entier, adaptés aux mêmes objectifs (environ 550-650 kcal et 35-50 g de protéines par portion). Placez-les à n'importe quel repas depuis le menu de la semaine.",
 "batch.world_step": "Plat favori de la semaine : {name} — {n} portion(s)",
 "batch.swaps": "Inclut les plats favoris choisis cette semaine ; les étapes des plats remplacés sont masquées.",
 "home.how.5": "Lassé d'un plat ? Dans le menu, remplacez n'importe quel repas par un plat favori (mapo tofu, curry, dal, mafé, quiche aux épinards...). Le guide du batch et la liste de courses se mettent à jour automatiquement.",
 "r.wb_spinach_salad.name": "Vinaigrette à l'échalote (batch)",
 "r.wb_spinach_salad.desc": "Jeunes pousses d'épinard croquantes, graines de courge grillées et radis, vinaigrette échalote-moutarde ; pois chiches et tofu mariné en font un vrai repas.",
 "r.wb_spinach_salad.s1": "Hachez l'échalote très finement.",
 "r.wb_spinach_salad.s2": "Secouez-la dans un bocal avec le vinaigre, la moutarde, l'huile, du sel et du poivre. Elle se garde une semaine au réfrigérateur ; secouez avant usage.",
 "r.wb_spinach_salad.storage": "1 semaine au réfrigérateur, en bocal fermé.",
 "r.w_spinach_salad.name": "Salade de pousses d'épinard, graines de courge, radis et vinaigrette à l'échalote",
 "r.w_spinach_salad.desc": "Jeunes pousses d'épinard croquantes, graines de courge grillées et radis, vinaigrette échalote-moutarde ; pois chiches et tofu mariné en font un vrai repas.",
 "r.w_spinach_salad.s1": "Coupez le tofu en petits dés et mélangez-le avec citron, origan et sel (2 min).",
 "r.w_spinach_salad.s2": "Faites griller les graines de courge à sec 2-3 min jusqu'à ce qu'elles éclatent.",
 "r.w_spinach_salad.s3": "Émincez les radis. Mettez les épinards, les radis, les pois chiches et le tofu dans un saladier.",
 "r.w_spinach_salad.s4": "Versez la vinaigrette, mélangez et parsemez de graines.",
 "r.wb_quiche.name": "Quiche aux épinards (batch)",
 "r.wb_quiche.desc": "Une quiche légère sur fond croustillant de feuilles de brick : épinards, œufs et cottage cheese (ou crème de tofu), avec des pousses d'épinard à côté.",
 "r.wb_quiche.s1": "Préchauffez le four à 180 °C. Décongelez les épinards (4 min au micro-ondes) et pressez-les bien pour retirer l'eau.",
 "r.wb_quiche.s2": "Faites revenir l'oignon et l'ail hachés dans un peu de l'huile, 4 min.",
 "r.wb_quiche.s3": "Tapissez un moule à tarte huilé de feuilles de brick qui se chevauchent, en les badigeonnant avec le reste de l'huile.",
 "r.wb_quiche.s4": "Battez les œufs avec le cottage cheese (ou la crème de tofu : tofu ferme mixé avec un peu d'eau), sel, poivre et une pincée de muscade. Ajoutez les épinards, l'oignon et la moitié du fromage.",
 "r.wb_quiche.s5": "Versez dans le moule, parsemez du reste de fromage et enfournez 30-35 min jusqu'à ce que ce soit pris et doré. Coupez en portions une fois refroidie.",
 "r.wb_quiche.storage": "4 jours au réfrigérateur ; se congèle par part (réchauffer au four).",
 "r.w_quiche.name": "Quiche aux épinards et salade verte",
 "r.w_quiche.desc": "Une quiche légère sur fond croustillant de feuilles de brick : épinards, œufs et cottage cheese (ou crème de tofu), avec des pousses d'épinard à côté.",
 "r.w_quiche.s1": "Réchauffez une part 2 min au micro-ondes ou 8 min au four (plus croustillant).",
 "r.w_quiche.s2": "Assaisonnez les pousses d'épinard avec l'huile et une pincée de sel (pas de vinaigre au dîner, pour rester doux).",
 "r.w_quiche.s3": "Dessert : fromage blanc à la cannelle.",
 "i.baby_spinach": "Jeunes pousses d'épinard",
 "i.shallot": "Échalotes",
 "i.pepitas": "Graines de courge",
 "i.vinegar": "Vinaigre de vin rouge",
 "i.mustard": "Moutarde de Dijon"
})
EXTRA['ar'].update({
 "world.swap": "استبدل بطبق مفضّل",
 "world.badge": "طبق مفضّل",
 "world.legend": "يمكن تبديل أي وجبة في أي يوم بطبق مفضّل عبر القائمة تحتها. يُحفظ الاختيار لذلك الأسبوع، ويتحدّث دليل الطبخ المسبق وقائمة التسوق تلقائيًا.",
 "kind.world": "الأطباق المفضّلة",
 "world.intro": "أطباقك النباتية المفضّلة، من تونس ومن كل أنحاء العالم، معدّلة لنفس الأهداف (حوالي 550-650 سعرة و35-50 غ بروتين للحصة). ضعها مكان أي وجبة من برنامج الأسبوع.",
 "batch.world_step": "الطبق المفضّل لهذا الأسبوع: {name} — {n} حصة/حصص",
 "batch.swaps": "يشمل الأطباق المفضّلة المختارة هذا الأسبوع؛ خطوات الأطباق المستبدلة مخفية.",
 "home.how.5": "مللت من طبق؟ في برنامج الوجبات، استبدل أي وجبة بطبق مفضّل (توفو مابو، كاري، دال، مافي، كيش السبانخ...). يتحدّث دليل الطبخ المسبق وقائمة التسوق تلقائيًا.",
 "r.wb_spinach_salad.name": "صلصة الخل بالشالوط (تحضير مسبق)",
 "r.wb_spinach_salad.desc": "أوراق سبانخ صغيرة مقرمشة، وبذور قرع محمّصة وفجل، مع صلصة خل بالشالوط والخردل؛ الحمص والتوفو المتبّل يجعلانها وجبة كاملة.",
 "r.wb_spinach_salad.s1": "افرم الشالوط فرمًا ناعمًا جدًا.",
 "r.wb_spinach_salad.s2": "رجّه في برطمان مع الخل والخردل والزيت والملح والفلفل. تدوم أسبوعًا في الثلاجة؛ رجّها قبل الاستعمال.",
 "r.wb_spinach_salad.storage": "أسبوع في الثلاجة في برطمان مغلق.",
 "r.w_spinach_salad.name": "سلاطة سبانخ صغيرة ببذور القرع والفجل وصلصة الشالوط",
 "r.w_spinach_salad.desc": "أوراق سبانخ صغيرة مقرمشة، وبذور قرع محمّصة وفجل، مع صلصة خل بالشالوط والخردل؛ الحمص والتوفو المتبّل يجعلانها وجبة كاملة.",
 "r.w_spinach_salad.s1": "قطّع التوفو مكعبات صغيرة وقلّبه مع الليمون والزعتر البري والملح (دقيقتان).",
 "r.w_spinach_salad.s2": "حمّص بذور القرع في مقلاة جافة 2-3 دقائق حتى تطقطق.",
 "r.w_spinach_salad.s3": "قطّع الفجل شرائح. ضع السبانخ والفجل والحمص والتوفو في وعاء.",
 "r.w_spinach_salad.s4": "اسكب الصلصة وقلّب ثم رشّ البذور فوقها.",
 "r.wb_quiche.name": "كيش السبانخ (تحضير مسبق)",
 "r.wb_quiche.desc": "كيش خفيف على قاعدة مقرمشة من ورق البريك: سبانخ وبيض وجبن كوتاج (أو كريمة توفو)، مع أوراق سبانخ صغيرة بجانبه.",
 "r.wb_quiche.s1": "سخّن الفرن على 180 °م. أذب السبانخ (4 دقائق في الميكروويف) واعصره جيدًا لإخراج الماء.",
 "r.wb_quiche.s2": "شوّح البصل والثوم المفرومين في قليل من الزيت 4 دقائق.",
 "r.wb_quiche.s3": "افرش قالب تارت مدهونًا بأوراق البريك متراكبة، وادهنها ببقية الزيت.",
 "r.wb_quiche.s4": "اخفق البيض مع جبن الكوتاج (أو كريمة التوفو: توفو صلب مخلوط مع قليل من الماء) والملح والفلفل ورشة جوزة الطيب. أضف السبانخ والبصل ونصف الجبن.",
 "r.wb_quiche.s5": "اسكب الخليط في القالب، ورشّ بقية الجبن واخبزه 30-35 دقيقة حتى يتماسك ويتحمّر. قطّعه حصصًا بعد أن يبرد.",
 "r.wb_quiche.storage": "4 أيام في الثلاجة؛ يُجمَّد بالقطعة (يُسخَّن في الفرن).",
 "r.w_quiche.name": "كيش السبانخ مع سلاطة خضراء",
 "r.w_quiche.desc": "كيش خفيف على قاعدة مقرمشة من ورق البريك: سبانخ وبيض وجبن كوتاج (أو كريمة توفو)، مع أوراق سبانخ صغيرة بجانبه.",
 "r.w_quiche.s1": "سخّن قطعة دقيقتين في الميكروويف أو 8 دقائق في الفرن (أكثر قرمشة).",
 "r.w_quiche.s2": "تبّل أوراق السبانخ بالزيت ورشة ملح (بلا خل في العشاء ليبقى خفيفًا).",
 "r.w_quiche.s3": "تحلية: جبن أبيض طري بالقرفة.",
 "i.baby_spinach": "أوراق سبانخ صغيرة",
 "i.shallot": "شالوط",
 "i.pepitas": "بذور القرع",
 "i.vinegar": "خل العنب الأحمر",
 "i.mustard": "خردل ديجون"
})


EXTRA["fr"].update({"world.swap": "Remplacer ce repas",
    "world.legend": "Le déjeuner et le dîner, chaque jour, peuvent être remplacés grâce au menu sous le plat : par un plat favori, ou par un autre plat du menu pour changer l'ordre (par exemple le couscous le lundi et l'ojja le samedi). Le choix est enregistré pour cette semaine, et le guide du batch cooking et la liste de courses suivent."})
EXTRA["ar"].update({"world.swap": "استبدل هذه الوجبة",
    "world.legend": "يمكن استبدال الغداء والعشاء في أي يوم عبر القائمة تحتهما: بطبق مفضّل، أو بطبق آخر من البرنامج لتغيير الترتيب (مثلًا الكسكسي يوم الاثنين والعجة يوم السبت). يُحفظ الاختيار لذلك الأسبوع، ويتحدّث دليل الطبخ المسبق وقائمة التسوق تلقائيًا."})


# tajine malsouqa rename
EXTRA['fr'].update({"r.wb_quiche.name": "Tajine malsouqa aux épinards (batch)", "r.w_quiche.name": "Tajine malsouqa aux épinards et salade verte", "r.wb_quiche.desc": "Tajine malsouqa tunisien : une farce aux épinards, œufs et cottage cheese (ou crème de tofu) cuite dans des feuilles de brick croustillantes, avec des pousses d'épinard à côté.", "r.w_quiche.desc": "Tajine malsouqa tunisien : une farce aux épinards, œufs et cottage cheese (ou crème de tofu) cuite dans des feuilles de brick croustillantes, avec des pousses d'épinard à côté.", "r.wb_quiche.s3": "Tapissez un plat huilé de feuilles de brick qui se chevauchent en les laissant dépasser des bords, et badigeonnez-les avec le reste de l'huile.", "r.wb_quiche.s5": "Versez dans le plat, parsemez du reste de fromage, rabattez les feuilles de brick qui dépassent sur le dessus et enfournez 30-35 min jusqu'à ce que ce soit pris et doré. Coupez en portions une fois refroidi.", "home.how.5": "Lassé d'un plat ? Dans le menu, remplacez n'importe quel repas par un plat favori (mapo tofu, curry, dal, mafé, tajine malsouqa...). Le guide du batch et la liste de courses se mettent à jour automatiquement."})
EXTRA['ar'].update({"r.wb_quiche.name": "طاجين ملسوقة بالسبانخ (تحضير مسبق)", "r.w_quiche.name": "طاجين ملسوقة بالسبانخ مع سلاطة خضراء", "r.wb_quiche.desc": "طاجين ملسوقة تونسي: حشوة من السبانخ والبيض وجبن الكوتاج (أو كريمة التوفو) مخبوزة في أوراق بريك مقرمشة، مع أوراق سبانخ صغيرة بجانبه.", "r.w_quiche.desc": "طاجين ملسوقة تونسي: حشوة من السبانخ والبيض وجبن الكوتاج (أو كريمة التوفو) مخبوزة في أوراق بريك مقرمشة، مع أوراق سبانخ صغيرة بجانبه.", "r.wb_quiche.s3": "افرش صحنًا مدهونًا بأوراق البريك متراكبة واتركها تتدلّى من الحواف، وادهنها ببقية الزيت.", "r.wb_quiche.s5": "اسكب الخليط في الصحن، ورشّ بقية الجبن، واطوِ أطراف البريك المتدلّية فوقه، واخبزه 30-35 دقيقة حتى يتماسك ويتحمّر. قطّعه حصصًا بعد أن يبرد.", "home.how.5": "مللت من طبق؟ في برنامج الوجبات، استبدل أي وجبة بطبق مفضّل (توفو مابو، كاري، دال، مافي، طاجين ملسوقة...). يتحدّث دليل الطبخ المسبق وقائمة التسوق تلقائيًا."})


# ---------------------------------------------------------------- nutrient-gap fixes (flax, rapeseed oil, pumpkin seeds,
# summer carrot, iodised salt / half stock cube) + "Nutrient coverage" card. FR/AR hand-written.
_TPL = {  # English step text -> (fr, ar); applied to every recipe step with that exact text
    "Use 1 tsp rapeseed (colza) oil, raw, for the dressing, and top with 1 level tbsp toasted pumpkin seeds.":
        ("Utilisez 1 c. à c. d'huile de colza, crue, pour l'assaisonnement, et parsemez d'1 c. à s. rase de graines de courge grillées.",
         "استعمل ملعقة صغيرة من زيت الكولزا (السلجم) نيئًا للتتبيلة، ورشّ فوقها ملعقة كبيرة مسطّحة من بذور القرع المحمّصة."),
    "Before eating, drizzle 1 tsp rapeseed (colza) oil over it (raw, not cooked) and sprinkle 1 level tbsp toasted pumpkin seeds on top.":
        ("Avant de manger, arrosez d'1 c. à c. d'huile de colza (crue, pas cuite) et parsemez d'1 c. à s. rase de graines de courge grillées.",
         "قبل الأكل، رشّ فوقه ملعقة صغيرة من زيت الكولزا (السلجم) نيئًا (غير مطبوخ) وملعقة كبيرة مسطّحة من بذور القرع المحمّصة."),
    "The oil on top is 1 tsp rapeseed (colza) oil, used raw. Add 1 level tbsp toasted pumpkin seeds.":
        ("L'huile sur le dessus : 1 c. à c. d'huile de colza, crue. Ajoutez 1 c. à s. rase de graines de courge grillées.",
         "الزيت فوق الطبق: ملعقة صغيرة من زيت الكولزا (السلجم) نيئًا. أضف ملعقة كبيرة مسطّحة من بذور القرع المحمّصة."),
    "Off the heat, stir in 1½ level tbsp ground flaxseed (kept in the fridge); eat with the bread.":
        ("Hors du feu, incorporez 1 c. à s. et demie rase de graines de lin moulues (gardées au réfrigérateur) ; dégustez avec le pain.",
         "بعيدًا عن النار، أضف ملعقة كبيرة ونصف مسطّحة من بذور الكتان المطحونة (المحفوظة في الثلاجة) وحرّك؛ كُله مع الخبز."),
}
_PRE = {"Grate ½ carrot into the salad. ": ("Râpez ½ carotte dans la salade. ", "ابشر نصف جزرة في السلاطة. "),
        "Grate ½ carrot on the side. ": ("Râpez ½ carotte en accompagnement. ", "ابشر نصف جزرة إلى جانب الطبق. ")}
for _en, (_fr, _ar) in list(_TPL.items()):
    for _p, (_pf, _pa) in _PRE.items():
        _TPL[_p + _en] = (_pf + _fr, _pa + _ar)
for _r in R:
    for _k in _r["steps"]:
        if S[_k] in _TPL:
            EXTRA["fr"][_k], EXTRA["ar"][_k] = _TPL[S[_k]]
_HALF_FR = " (moitié de la dose habituelle, ou un cube allégé en sel)"
_HALF_AR = " (نصف الكمية المعتادة، أو مكعب قليل الملح)"
NUTRI = {
    "home.mild": ("Mild dinners",
        "Dîners doux",
        "عشاء خفيف"),
    "home.mild.text": ("Dinners are mild: no harissa or chilli, little tomato, garlic or citrus, low fat. Spicy dishes are eaten at lunch. Finish eating about 3 hours before bed.",
        "Les dîners sont doux : pas de harissa ni de piment, peu de tomate, d'ail ou d'agrumes, peu gras. Les plats épicés se mangent au déjeuner. Finissez de manger environ 3 heures avant le coucher.",
        "وجبات العشاء خفيفة: بدون هريسة ولا فلفل حار، وقليل من الطماطم والثوم والحمضيات، وقليلة الدهون. الأطباق الحارة تؤكل في الغداء. أنهِ الأكل قبل النوم بحوالي 3 ساعات."),
    "plan.mild": ("Mild dinners: no harissa or chilli, little tomato, garlic or citrus, low fat; the spicy Tunisian dishes are at lunch. Finish eating about 3 hours before bed.",
        "Dîners doux : pas de harissa ni de piment, peu de tomate, d'ail ou d'agrumes, peu gras ; les plats tunisiens épicés sont au déjeuner. Finissez de manger environ 3 heures avant le coucher.",
        "عشاء خفيف: بدون هريسة ولا فلفل حار، وقليل من الطماطم والثوم والحمضيات، وقليل الدهون؛ الأطباق التونسية الحارة في الغداء. أنهِ الأكل قبل النوم بحوالي 3 ساعات."),
    "world.warn_dinner": ("This dish is {flags}: better at lunch than at dinner.",
        "Ce plat est {flags} : mieux au déjeuner qu'au dîner.",
        "هذا الطبق {flags}: الأفضل في الغداء لا في العشاء."),
    "flag.acidic": ("tangy",
        "acidulé",
        "حمضي"),
    "world.flags": ("🌶️ spicy · 🍅 tangy (tomato, citrus, garlic) · 🧈 rich: keep these for lunch.",
        "🌶️ épicé · 🍅 acidulé (tomate, agrumes, ail) · 🧈 riche : à garder pour le déjeuner.",
        "🌶️ حار · 🍅 حمضي (طماطم، حمضيات، ثوم) · 🧈 دسم: الأفضل في الغداء."),
    "i.flax": (None, "Graines de lin moulues", "بذور الكتان المطحونة"),
    "i.rapeseed_oil": (None, "Huile de colza", "زيت الكولزا (السلجم)"),
    "i.salt": (None, "Sel iodé", "ملح مُيوَّد"),
    "i.quinoa": (None, "Quinoa, sec", "كينوا جافة"),
    "r.bf_jar.s1": (None, "La veille au soir : ajoutez le fromage blanc, 1 c. à s. et demie rase de graines de lin moulues (conservées en bocal fermé au réfrigérateur) et une poignée de fruits surgelés dans le bocal, mélangez, fermez, mettez au réfrigérateur.",
                    "في المساء السابق: أضف الجبن الأبيض الطري، وملعقة كبيرة ونصف مسطّحة من بذور الكتان المطحونة (تُحفظ في برطمان مغلق في الثلاجة)، وحفنة من الفواكه المجمدة إلى البرطمان، حرّك، أغلق، وضعه في الثلاجة."),
    "r.chorba.s4": (None, "Ajoutez les lentilles, le boulgour, le bouillon cube émietté" + _HALF_FR + " et 450 ml d'eau par portion. Laissez mijoter 30 min en remuant de temps en temps.",
                    "أضف العدس والبرغل ومكعب المرق المفتت" + _HALF_AR + " و450 مل ماء لكل حصة. اتركها تغلي على نار هادئة 30 دقيقة مع التحريك من حين لآخر."),
    "r.lablabi_broth.s1": (None, "Mettez les pois chiches dans une petite casserole avec l'ail écrasé, le cumin, le bouillon cube" + _HALF_FR + " et 400 ml d'eau par portion.",
                           "ضع الحمص في قدر صغير مع الثوم المهروس والكمون ومكعب المرق" + _HALF_AR + " و400 مل ماء لكل حصة."),
    "r.couscous_broth.s3": (None, "Ajoutez les légumes pour couscous surgelés, la butternut, les pois chiches, le bouillon cube" + _HALF_FR + " et 300 ml d'eau par portion. Laissez mijoter 25 min.",
                            "أضف خضار الكسكسي المجمّدة والقرع والحمص ومكعب المرق" + _HALF_AR + " و300 مل ماء لكل حصة. اتركها على نار هادئة 25 دقيقة."),
    "r.di_leek_chickpea.s2": (None, "Ajoutez les pois chiches, les dés de tofu, le bouillon cube" + _HALF_FR + " et 150 ml d'eau ; laissez mijoter 8 min.",
                              "أضف الحمص ومكعبات التوفو ومكعب المرق" + _HALF_AR + " و150 مل ماء؛ اتركه على نار هادئة 8 دقائق."),
    "g.seeds.toast": (None, "Faites griller les graines de courge de la semaine (environ 60 g : 1 c. à s. rase par déjeuner) à sec dans une poêle 2-3 min jusqu'à ce qu'elles éclatent ; laissez refroidir et gardez-les en bocal. Gardez les graines de lin moulues en bocal fermé au réfrigérateur.",
                      "حمّص بذور القرع للأسبوع (حوالي 60 غ: ملعقة كبيرة مسطّحة لكل غداء) في مقلاة جافة 2-3 دقائق حتى تطقطق؛ اتركها تبرد واحفظها في برطمان. احفظ بذور الكتان المطحونة في برطمان مغلق في الثلاجة."),
    "shop.tip.fridge": ("Once opened, keep it in a closed jar in the fridge (ground flax goes rancid at room temperature).",
                        "Une fois ouvert, à garder en bocal fermé au réfrigérateur (le lin moulu rancit à température ambiante).",
                        "بعد الفتح، احفظه في برطمان مغلق في الثلاجة (بذور الكتان المطحونة تتزنّخ في حرارة الغرفة)."),
    "home.targets.text": ("About 1,750-1,800 kcal and ~140 g protein a day, slow carbs from whole grains and legumes (≈140-160 g net), 40 g+ fibre, eggs capped at ~14 a week.",
                          "Environ 1 750-1 800 kcal et ~140 g de protéines par jour, glucides lents issus des céréales complètes et des légumineuses (≈140-160 g nets), 40 g+ de fibres, œufs limités à ~14 par semaine.",
                          "حوالي 1750-1800 سعرة و~140 غ بروتين يوميًا، كربوهيدرات بطيئة من الحبوب الكاملة والبقول (≈140-160 غ صافية)، 40 غ ألياف أو أكثر، والبيض محدود بحوالي 14 بيضة في الأسبوع."),
    "home.nutri": ("Nutrient coverage", "Couverture en nutriments", "التغطية الغذائية"),
    "home.nutri.1": ("Protein and all 9 essential amino acids: fully covered (2.5 to 5 times the needs) by dairy, eggs, soy and legumes.",
                     "Protéines et les 9 acides aminés essentiels : entièrement couverts (2,5 à 5 fois les besoins) grâce aux laitages, aux œufs, au soja et aux légumineuses.",
                     "البروتين والأحماض الأمينية الأساسية التسعة: مغطّاة بالكامل (2.5 إلى 5 أضعاف الحاجة) بفضل الألبان والبيض والصويا والبقول."),
    "home.nutri.2": ("Added to the plan: 1½ tbsp ground flaxseed at breakfast and 1 tsp rapeseed (colza) oil instead of olive oil at lunch (omega-3 ALA); 1 tbsp pumpkin seeds at lunch (zinc, magnesium); in summer, ½ grated carrot at lunch (vitamin A). Iodised salt for any salt you add, and half a stock cube (or a low-salt one) in winter soups, to stay under 2 g of sodium a day.",
                     "Ajouté au menu : 1 c. à s. et demie de graines de lin moulues au petit-déjeuner et 1 c. à c. d'huile de colza à la place de l'huile d'olive au déjeuner (oméga-3 ALA) ; 1 c. à s. de graines de courge au déjeuner (zinc, magnésium) ; en été, ½ carotte râpée au déjeuner (vitamine A). Sel iodé pour tout sel ajouté, et un demi-cube de bouillon (ou un cube allégé en sel) dans les soupes d'hiver, pour rester sous 2 g de sodium par jour.",
                     "أُضيف إلى البرنامج: ملعقة كبيرة ونصف من بذور الكتان المطحونة في الفطور، وملعقة صغيرة من زيت الكولزا بدل زيت الزيتون في الغداء (أوميغا 3 ALA)؛ وملعقة كبيرة من بذور القرع في الغداء (زنك، مغنيسيوم)؛ وفي الصيف نصف جزرة مبشورة في الغداء (فيتامين أ). ملح مُيوَّد لأي ملح تضيفه، ونصف مكعب مرق (أو مكعب قليل الملح) في شوربات الشتاء، لتبقى تحت 2 غ صوديوم يوميًا."),
    "home.nutri.3": ("Food alone doesn't fully cover these; a pharmacist or doctor can advise on supplements: vitamin D (October-March; usually 10-25 µg a day or a prescribed vial, ideally after a 25(OH)D blood test); vitamin B12 (25-100 µg a day or 1,000 µg once or twice a week, or a blood test first); optionally, microalgae oil with 250-500 mg EPA+DHA a day.",
                     "L'alimentation seule ne les couvre pas entièrement ; un pharmacien ou un médecin peut conseiller des compléments : vitamine D (d'octobre à mars ; souvent 10-25 µg par jour ou une ampoule prescrite, idéalement après un dosage de 25(OH)D) ; vitamine B12 (25-100 µg par jour ou 1 000 µg une à deux fois par semaine, ou une prise de sang d'abord) ; en option, huile de microalgues apportant 250-500 mg d'EPA+DHA par jour.",
                     "الغذاء وحده لا يغطي هذه العناصر بالكامل؛ يمكن للصيدلي أو الطبيب أن ينصح بمكمّلات: فيتامين د (من أكتوبر إلى مارس؛ عادةً 10-25 ميكروغرام يوميًا أو أمبولة بوصفة، ويُفضّل بعد تحليل 25(OH)D)؛ فيتامين ب12 (25-100 ميكروغرام يوميًا أو 1000 ميكروغرام مرة أو مرتين في الأسبوع، أو تحليل دم أولًا)؛ واختياريًا زيت الطحالب الدقيقة بـ250-500 ملغ EPA+DHA يوميًا."),
    "home.nutri.4": ("Iron: have lemon or peppers with meals, and keep tea and coffee at least an hour away from meals.",
                     "Fer : du citron ou des poivrons aux repas, et pas de thé ni de café dans l'heure autour des repas.",
                     "الحديد: تناول الليمون أو الفلفل مع الوجبات، وأبعد الشاي والقهوة ساعة على الأقل عن الوجبات."),
}
for k, (en, fr, ar) in NUTRI.items():
    if en:
        t(k, en)
    EXTRA["fr"][k] = fr; EXTRA["ar"][k] = ar

# ---------------------------------------------------------------- write
os.makedirs(os.path.join(ROOT, "data", "i18n"), exist_ok=True)
site = {
    "ingredients": {k: {"aisle": v[0], "kcal": v[1], "p": v[2], "c": v[3], "f": v[4], "fib": v[5]} for k, v in ING.items()},
    "subs_superu": SUBS,
    "recipes": R,
    "plan": PLAN,
    "move": MOVE,
    "guide": GUIDE,
    "pieces": {k: [v[0], DIVIDE.get(k, [2, 3, 4])] for k, v in PIECES.items()},
    "measures": MEASURES,
    "ingredient_switches": ISW,
}
json.dump(site, open(os.path.join(ROOT, "data", "site.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
_en_path = os.path.join(ROOT, "data", "i18n", "en.json")
if os.path.exists(_en_path):  # keep the v2 site's UI strings (added by hand, not generated here)
    for _k, _v in json.load(open(_en_path, encoding="utf-8")).items():
        if _k.startswith(("v2.", "cuisine.", "slot.")) and _k not in S:
            S[_k] = _v
json.dump(S, open(_en_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
for lang, extra in EXTRA.items():  # hand-written piece names merged into the translated files
    p = os.path.join(ROOT, "data", "i18n", lang + ".json")
    d = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {}
    d.update(extra)
    json.dump(d, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(R), "recipes,", len(S), "strings")
