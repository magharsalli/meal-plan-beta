"""Build data/prices.db (SQLite) + data/prices.json from the one-off Super U scrape.

Prices were scraped ONCE on 2026-12-10 from
https://www.coursesu.com/drive-superu-parisavenuedeclichy (search result tiles),
raw results in tools/superu_search_raw_2026-12-10.json. The site only reads
data/prices.json; prices.db is the canonical store.

pack_g      = grams per purchasable unit (pieces converted with an average weight)
shelf_weeks = weeks the product stays usable after purchase (None = pantry/frozen, carried over)
"""
import json, os, re, sqlite3

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RAW = os.path.join(HERE, "superu_search_raw_2026-12-10.json")
SCRAPED = "2026-12-10"

raw = json.load(open(RAW, encoding="utf-8"))
byid = {}
for q, lst in raw.items():
    if isinstance(lst, list):
        for r in lst:
            byid[r["id"]] = r

def find(pat):
    for r in byid.values():
        if re.search(pat, r["name"], re.I) and r["price"]:
            return r
    raise KeyError(pat)

def num(s):
    return float(s.replace(",", "."))

# ingredient: (super U item id or name regex, grams per unit, shelf weeks)
SUPERU = {
    "fromage_blanc": ("3746245", 1000, 2),
    "egg": ("1950155", 825, 4),          # organic: BIO_U plein air BBC, box of 15
    "cottage": (r"Cottage cheese nature DANONE", 360, 2),
    "grana": (r"^U Fromage râpé italien Grana", 100, 8),
    "emmental": (r"Emmental râpé pasteurisé 30%MG PRIX MINI", 200, 4),
    "lentil": (r"^BIO_U Lentilles vertes", 500, None),
    "oats": (r"^BIO_U Flocons d'avoine", 500, None),
    "bulgur": (r"^BIO_U Boulgour", 500, None),
    "pasta": (r"^U Pâtes Torsades au blé complet", 500, None),
    "couscous": (r"^BIO_U Couscous semi-complet", 500, None),
    "bread": (r"^U Pain de mie sandwich complet  550g", 550, 8),     # frozen on arrival (see TIPS)
    "brick": (r"^U Feuilles de brick", 136, 4),
    "tomato_pulp": ("4861133", 1200, None),
    "tomato_paste": (r"^U Double concentré de tomates tube 150g", 150, None),
    "harissa": (r"Harissa sauce piquante Tunisie PHARE DU CAP BON, tube", 140, None),
    "cumin": (r"^Cumin moulu, DUCROS, 40g", 40, None),
    "carvi": (r"^Carvi, DUCROS", 38, None),
    "coriander": (r"Coriandre moulue MOSAÏQUE", 250, None),
    "paprika": (r"^Paprika doux moulu DUCROS flacon", 40, None),
    "ras": (r"^Ras Hel Hanout", 42, None),
    "mint_dried": (r"^Menthe, DUCROS", 9, None),
    "cinnamon": (r"^Cannelle Moulue", 39, None),
    "oregano": (r"^Origan, DUCROS, 12g", 12, None),
    "capers": (r"^U Câpres surfines", 60, None),
    "oil": (r"^U Huile d'olive vierge extra Bouteille 1L", 920, None),
    "walnut": (r"^U Cerneaux de noix, sachet, 125g", 125, None),
    "stock": (r"^U Bouillon Cube de légumes x15", 150, None),
    "strawberry_frozen": ("1925194", 650, None),
    "spinach_frozen": ("474258", 1000, None),
    "couscous_veg_frozen": ("794732", 1000, None),
    "broccoli_frozen": ("4515613", 900, None),
    "cauliflower_frozen": ("476153", 1000, None),
    "butternut": ("1865522", 1200, 4),   # whole squash; freeze leftover dice
    "carrot": ("1892766", 750, 2),
    "turnip": ("1159986", 500, 2),
    "cabbage": ("1932700", 1000, 2),
    "leek": ("1473712", 1000, None),      # frozen sliced leeks
    "onion": ("5349194", 1000, 4),
    "lemon": ("5768052", 500, 3),
    "parsley": ("6795188", 50, 1),
    "garlic": ("5654872", 250, 6),
    "clementine": ("5797392", 1000, 2),
    "orange": ("5722973", 1500, 3),
    "pear": ("7370913", 720, 1),          # 4 fruits x ~180 g (0,88 €/pce)
    "fennel": ("1906615", 600, 2),
    "radish": ("4666968", 250, 1),
    "celery": ("1934601", 500, 3),
    "tomato": ("2326474", 1000, 1),
    "pepper": ("6052410", 500, 1),
    "courgette": ("1900006", 270, 1),     # sold per piece, ~270 g
    "aubergine": ("1762666", 400, 1),     # per piece, ~400 g
    "cucumber": ("1852723", 350, 1),      # per piece
    "cherry_tomato": ("1589000", 250, 1),
    "mint_fresh": ("1761406", 20, 1),
}
ESTIMATES = [  # not on sale on scrape day (out of season)
    ("nectarine", "Nectarine — estimation (hors saison le 10/12/2026)", 3.49, 1000, 1),
    ("apricot", "Abricot — estimation (hors saison le 10/12/2026)", 2.49, 500, 1),
    ("watermelon", "Pastèque entière ~3 kg — estimation (hors saison)", 4.50, 3000, 1),
]
# World-dish ingredients added after the scrape: NOT re-scraped, typical Paris supermarket
# shelf prices (store brand), marked estimated=1 on the site.
WORLD_ESTIMATES = [
    ("red_lentil", "Lentilles corail 500 g — estimation", 2.29, 500, None),
    ("quinoa", "BIO_U Quinoa 500 g — estimation", 4.03, 500, None),
    ("kidney_bean", "Haricots rouges en conserve 400 g (250 g égouttés) — estimation", 0.99, 250, None),
    ("white_bean", "Haricots blancs au naturel 400 g (250 g égouttés) — estimation", 0.95, 250, None),
    ("peanut_butter", "Beurre de cacahuète 100 % 350 g — estimation", 3.29, 350, None),
    ("soy_sauce", "Sauce soja salée 250 ml — estimation", 1.99, 250, None),
    ("curry", "Curry en poudre 40 g — estimation", 1.79, 40, None),
    ("ginger", "Gingembre moulu 30 g — estimation", 1.89, 30, None),
]
# Nutrient-gap fixes (flax, rapeseed oil, iodised salt) added after the scrape: NOT re-scraped, typical Paris
# supermarket shelf prices, marked estimated=1. (Pumpkin seeds use the scraped Seeberger 200 g bag.)
# ingredient, name, price, grams per pack, shelf weeks once opened, shopping-list tip
NUTRIENT_ESTIMATES = [
    ("flax", "Graines de lin brun moulues 250 g — estimation", 2.99, 250, 6, "shop.tip.fridge"),
    ("rapeseed_oil", "Huile de colza 1 L — estimation", 2.79, 920, None, None),
    ("salt", "Sel fin iodé 1 kg — estimation", 0.89, 1000, None, None),
]
OTHER = [
    dict(ingredient="tofu", source="superu", estimated=1,
         name="Tofu nature végétal Bio BJORG - 2x200g",
         url="https://www.coursesu.com/p/tofu-nature-vegetal-bio-bjorg---2x200g/5471479.html",
         price=3.35, pack_g=400, shelf_weeks=3,
         note="Out of stock at Super U Clichy on 2026-12-10; regular Bjorg shelf price (Monoprix catalogue)"),
    dict(ingredient="tofu", source="asian", variant="asian", estimated=0,
         name="Pâte de soja nature (tofu) 2 pièces 500 g — Angkor Store",
         url="https://angkorepicerieasie.com/nouilles-riz-tofus-frais/2359-pate-de-soja-nature-2-p-37700",
         price=2.55, pack_g=500, shelf_weeks=2, note="Asian grocery"),
    dict(ingredient="bread", source="bakery", variant="bakery", estimated=1,
         name="Pain complet de boulangerie — demi-pain (~250 g)", url=None,
         price=1.60, pack_g=250, shelf_weeks=1,
         note="Estimated Paris bakery price (whole-grain half loaf); keeps 3-4 days"),
    dict(ingredient="doubanjiang", source="asian", estimated=0,
         name="Sauce Pixian aux fèves Doubanjiang 500 g — Juan Cheng (Asiamarché)",
         url="https://www.asiamarche.fr/products/sauce-pixian-aux-feves-doubanjiang-1-2kg",
         price=3.90, pack_g=500, shelf_weeks=None, note="Asian grocery; keeps months in the fridge once opened"),
    dict(ingredient="tvp", source="online", estimated=0,
         name="Protéines de soja texturées fines bio 1 kg (Greenweez; similar at Asian/organic shops)",
         url="https://www.greenweez.com/produit/proteines-de-soja-fines-texturees-bio-1kg/2WEEZ0466",
         price=10.95, pack_g=1000, shelf_weeks=None, note="Not sold at Super U"),
]

# Ingredient-switch variants (the site's "My ingredients" page picks one per ingredient).
# ingredient, variant, super U id, grams per unit, shelf weeks, yield (cooked g per bought g)
VARIANTS = [
    ("chickpea", "dry", "5924331", 500, None, 2.2),
    ("chickpea", "canned", "2389797", 530, None, 1),
    ("tomato_pulp", "puree", "2015373", 500, None, 1),
    ("parsley", "frozen", "5203672", 50, None, 1),
    ("ricotta", "", "5548326", 250, 2, 1),
    ("apple", "", "1837378", 150, 3, 1),
    ("skyr", "", "6554754", 850, 2, 1),
    ("baby_spinach", "", "3793294", 100, 1, 1),
    ("pepitas", "", "6685990", 200, None, 1),
    ("shallot", "", "7504663", 250, 4, 1),
    ("vinegar", "", "1990829", 750, None, 1),
    ("mustard", "", "1993635", 370, None, 1),
]
YIELD = {}
TIPS = {"bread": "shop.tip.freeze"}   # i18n key shown on the shopping list row

rows = []
for ing, (key, pack_g, shelf) in SUPERU.items():
    r = byid[key] if key in byid else find(key)
    rows.append(dict(ingredient=ing, source="superu", estimated=0, name=r["name"].strip(), url=r["url"],
                     price=num(r["price"]), pack_g=pack_g, shelf_weeks=shelf, note=r["unit"],
                     yield_factor=YIELD.get(ing, 1), variant="", tip=TIPS.get(ing)))
for ing, variant, key, pack_g, shelf, yf in VARIANTS:
    r = byid[key]
    rows.append(dict(ingredient=ing, source="superu", estimated=0, name=r["name"].strip(), url=r["url"],
                     price=num(r["price"]), pack_g=pack_g, shelf_weeks=shelf, note=r["unit"],
                     yield_factor=yf, variant=variant))
for ing, name, price, pack_g, shelf in ESTIMATES:
    rows.append(dict(ingredient=ing, source="superu", estimated=1, name=name, url=None, price=price,
                     pack_g=pack_g, shelf_weeks=shelf, note="summer price estimate"))
for ing, name, price, pack_g, shelf in WORLD_ESTIMATES:
    rows.append(dict(ingredient=ing, source="superu", estimated=1, name=name, url=None, price=price,
                     pack_g=pack_g, shelf_weeks=shelf, note="estimated Paris supermarket price (not scraped)"))
for ing, name, price, pack_g, shelf, tip in NUTRIENT_ESTIMATES:
    rows.append(dict(ingredient=ing, source="superu", estimated=1, name=name, url=None, price=price,
                     pack_g=pack_g, shelf_weeks=shelf, note="estimated Paris supermarket price (not scraped)", tip=tip))
rows += OTHER

db = os.path.join(ROOT, "data", "prices.db")
if os.path.exists(db):
    os.remove(db)
con = sqlite3.connect(db)
con.execute("""create table products(
  ingredient text, source text, estimated int, name text, url text,
  price_eur real, pack_g real, shelf_weeks int, note text, scraped_at text,
  yield_factor real default 1, variant text default '', tip text)""")
for r in rows:
    con.execute("insert into products values(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (r["ingredient"], r["source"], r["estimated"], r["name"], r["url"], r["price"],
                 r["pack_g"], r["shelf_weeks"], r["note"], SCRAPED, r.get("yield_factor", 1), r.get("variant", ""), r.get("tip")))
con.commit()
cols = [d[0] for d in con.execute("select * from products").description]
out = [dict(zip(cols, row)) for row in con.execute("select * from products")]
json.dump({"scraped_at": SCRAPED,
           "store": "Super U Paris Clichy",
           "store_url": "https://www.coursesu.com/drive-superu-parisavenuedeclichy",
           "products": out},
          open(os.path.join(ROOT, "data", "prices.json"), "w", encoding="utf-8"),
          ensure_ascii=False, indent=1)
print(len(out), "products written")
