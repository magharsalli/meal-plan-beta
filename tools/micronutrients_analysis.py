"""Micronutrient / essential-fatty-acid / amino-acid coverage of the site's weekly plans.

Analysis only: does NOT touch data/ or the site. content.py is executed in-memory up to its
"write" section, so no site file is regenerated.

Data sources
  * ANSES-CIQUAL 2025 (Table Ciqual 2025_ENG_2025_11_03.xlsx, Zenodo record 17550133; the
    2020 download links on ciqual.anses.fr are dead) -> energy, protein, fibre, vitamins,
    minerals incl. iodine & vitamin D, LA/ALA/EPA/DHA.  "< x" values = 0 (lower bound),
    "traces" = 0, "-" = missing -> USDA fallback.
  * USDA FoodData Central SR Legacy (2018-04 CSV) -> the 9 essential amino acids (as g AA per g
    protein, applied to the CIQUAL protein), choline, vitamin K1 and any nutrient missing in
    CIQUAL. Biotin: no usable data in either base (reported as "no data").
Raw files are expected in RAW (env MICRO_RAW, default the Hermes scratch dir). When they are
absent, the cached per-ingredient table tools/micronutrients_table.csv is used instead.

Run:  python tools/micronutrients_analysis.py   -> prints a summary, writes the CSV + MD report.
"""
import csv, json, os, re, sys, zipfile
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.environ.get("MICRO_RAW", r"C:/Users/Na/AppData/Local/hermes/cache/scratch/micro")
TABLE_CSV = os.path.join(HERE, "micronutrients_table.csv")
REPORT_TABLES = os.environ.get("MICRO_REPORT", r"C:/Users/Na/AppData/Local/hermes/cache/scratch/micro_report_tables.md")

# ------------------------------------------------------------------ plan (from content.py, no write)
def load_content():
    p = os.path.join(HERE, "content.py")
    src = open(p, encoding="utf-8").read().split("# ---------------------------------------------------------------- write")[0]
    ns = {"__file__": p, "__name__": "content_noop"}
    exec(compile(src, p, "exec"), ns)
    return ns

# ------------------------------------------------------------------ ingredient -> database IDs
# key: (CIQUAL alim_code or None, USDA SR fdc_id or None, note)
MAP = {
    "fromage_blanc": ("19644", "170894", "CIQUAL Quark plain 0% (=fromage blanc 0%); USDA Greek yogurt nonfat for K/choline, AA profile from USDA nonfat cottage cheese"),
    "egg": ("22000", "171287", ""),
    "cottage": (None, "172182", "not in CIQUAL -> USDA cottage cheese 2% (iodine/vit D missing)"),
    "tofu": ("20904", "172475", "USDA tofu firm, CaSO4-set"),
    "tvp": (None, "174275", "USDA defatted soy flour (= TVP raw material, 51 % protein like the site's 50 %); CIQUAL only has 'Soy protein' (80 %, isolate-like) or rehydrated TVP. Iodine/vit D not reported"),
    "lentil": ("20585", "172420", ""),
    "chickpea": ("20507", "173757", "cooked"),
    "oats": ("32140", "173904", ""),
    "bulgur": ("9690", "170688", ""),
    "pasta": ("9870", "169738", ""),
    "couscous": ("9681", "169699", "CIQUAL refined couscous (site uses semi-wholewheat: slight underestimate of fibre/minerals)"),
    "bread": ("7110", "172688", ""),
    "brick": (None, None, "no match"),
    "tomato_pulp": ("20137", "170051", ""),
    "tomato_paste": ("20068", "170459", ""),
    "harissa": ("11112", None, ""),
    "capers": ("11040", "172238", ""),
    "oil": ("17270", "171413", "extra-virgin olive oil"),
    "walnut": ("15005", "170187", ""),
    "stock": ("11041", None, "vegetable stock, dehydrated"),
    "cumin": ("11042", "170923", ""),
    "carvi": ("11064", "170918", ""),
    "coriander": ("11026", "170922", ""),
    "paprika": ("11049", "171329", ""),
    "ras": ("11005", "170924", "no ras el hanout entry: curry powder used as proxy (<=0.3 g/day)"),
    "mint_dried": ("11029", "172239", ""),
    "mint_fresh": ("11027", "173475", ""),
    "cinnamon": ("11025", "171320", ""),
    "oregano": ("11035", "171328", ""),
    "strawberry_frozen": ("13014", "168173", "CIQUAL raw strawberry"),
    "spinach_frozen": ("20083", "169287", ""),
    "baby_spinach": ("20270", None, ""),
    "couscous_veg_frozen": ("20496", "170471", ""),
    "broccoli_frozen": ("20204", "169968", ""),
    "cauliflower_frozen": ("20082", "170398", ""),
    "butternut": ("20138", "169295", ""),
    "carrot": ("20009", "170393", ""),
    "turnip": ("20064", None, ""),
    "leek": ("20236", "169246", ""),
    "onion": ("20034", "170000", ""),
    "lemon": ("2028", "167747", "lemon juice (recipes use the juice)"),
    "parsley": ("11014", "170416", ""),
    "garlic": ("11000", "169230", ""),
    "clementine": ("13024", "168195", ""),
    "orange": ("13034", None, ""),
    "pear": ("13037", None, ""),
    "fennel": ("20028", "169385", ""),
    "radish": ("20045", "169276", ""),
    "celery": ("20023", "169988", ""),
    "tomato": ("20385", "170457", ""),
    "pepper": ("20041", "170108", ""),
    "courgette": ("20020", "169291", ""),
    "aubergine": ("20053", None, ""),
    "cucumber": ("20019", "168409", ""),
    "cherry_tomato": ("20172", "170457", "USDA uses ordinary tomato"),
    "nectarine": ("13399", "169914", ""),
    "apricot": ("13000", None, ""),
    "watermelon": ("13036", None, ""),
    "emmental": ("12118", "171251", ""),
    # ---- candidate fix foods
    "rapeseed_oil": ("17130", "172336", ""),
    "flax_ground": ("15034", "169414", ""),
    "pumpkin_seeds": (None, "170556", "not in CIQUAL -> USDA"),
    "tahini": ("15203", "170189", ""),
    "brazil_nut": ("15008", "170569", "selenium varies 10-fold by soil"),
    "iodised_salt": ("11017", "173468", "CIQUAL non-fortified salt + 15 mg I/kg (French legal 15-20 mg/kg, arrêté 24/04/2007, lower bound)"),
    "milk_semi": ("19033", "172205", ""),
    "sesame_seeds": ("15010", "170150", ""),
}
# site ingredient ids of the fix foods (now part of the published plan)
MAP["pepitas"] = MAP["pumpkin_seeds"]
MAP["flax"] = MAP["flax_ground"]
MAP["salt"] = MAP["iodised_salt"]

# USDA foods used ONLY for the amino-acid profile when the main USDA match has no AA data
AA_PROXY = {"fromage_blanc": "172181", "pasta": "168910", "bread": "172690", "baby_spinach": "168462", "turnip": "170465",
            "clementine": "169105", "orange": "169097", "pear": "167776", "aubergine": "169228", "apricot": "171697",
            "watermelon": "167765", "pumpkin_seeds": "169415", "pepitas": "169415"}
MAP["fromage_blanc_vitd"] = ("19645", "170894", "CIQUAL Quark plain 0% fortified with vitamin D (scenario)")
AA_PROXY["fromage_blanc_vitd"] = "172181"

# nutrient key: (label, unit, CIQUAL column header prefix(es), USDA nutrient id(s))
NUTR = [
    ("kcal", "Energy", "kcal", ["Energy, Regulation EU No 1169 2011 (kcal"], ["1008"]),
    ("prot", "Protein", "g", ["Protein (g"], ["1003"]),
    ("fib", "Fibre", "g", ["Fibres (g"], ["1079"]),
    ("la", "Linoleic acid LA (n-6)", "g", ["FA 18:2 9c,12c (n-6)"], ["1316", "1269"]),
    ("ala", "Alpha-linolenic acid ALA (n-3)", "g", ["FA 18:3 c9,c12,c15 (n-3)"], ["1404", "1270"]),
    ("epa", "EPA", "g", ["FA 20:5"], ["1278"]),
    ("dha", "DHA", "g", ["FA 22:6"], ["1272"]),
    ("vita", "Vitamin A (RE)", "µg", ["Vitamin A activity"], ["1106"]),
    ("retinol", "Retinol (preformed A)", "µg", ["Retinol (µg"], ["1105"]),
    ("b1", "Vitamin B1 thiamin", "mg", ["Vitamin B1"], ["1165"]),
    ("b2", "Vitamin B2 riboflavin", "mg", ["Vitamin B2"], ["1166"]),
    ("b3", "Vitamin B3 niacin (preformed)", "mg", ["Vitamin B3"], ["1167"]),
    ("b5", "Vitamin B5 pantothenic acid", "mg", ["Vitamin B5"], ["1170"]),
    ("b6", "Vitamin B6", "mg", ["Vitamin B6"], ["1175"]),
    ("biotin", "Vitamin B8 biotin", "µg", [], ["1176"]),
    ("b9", "Vitamin B9 folate (DFE)", "µg", ["Vitamin B9 or total folates, dietary", "Vitamin B9 or total folates (µg"], ["1190", "1177"]),
    ("b12", "Vitamin B12", "µg", ["Vitamin B12"], ["1178"]),
    ("vitc", "Vitamin C", "mg", ["Vitamin C"], ["1162"]),
    ("vitd", "Vitamin D", "µg", ["Vitamin D (µg"], ["1114"]),
    ("vite", "Vitamin E (alpha-tocopherol)", "mg", ["Alpha-tocopherol", "Vitamin E (mg"], ["1109"]),
    ("vitk", "Vitamin K1 phylloquinone", "µg", ["Vitamin K1"], ["1185"]),
    ("ca", "Calcium", "mg", ["Calcium"], ["1087"]),
    ("fe", "Iron", "mg", ["Iron"], ["1089"]),
    ("zn", "Zinc", "mg", ["Zinc"], ["1095"]),
    ("mg", "Magnesium", "mg", ["Magnesium"], ["1090"]),
    ("k", "Potassium", "mg", ["Potassium"], ["1092"]),
    ("p", "Phosphorus", "mg", ["Phosphorus"], ["1091"]),
    ("i", "Iodine", "µg", ["Iodine"], ["1100"]),
    ("se", "Selenium", "µg", ["Selenium"], ["1103"]),
    ("cu", "Copper", "mg", ["Copper"], ["1098"]),
    ("mn", "Manganese", "mg", ["Manganese"], ["1101"]),
    ("na", "Sodium", "mg", ["Sodium"], ["1093"]),
    ("choline", "Choline", "mg", [], ["1180"]),
]
AA = [("his", "Histidine", "1221"), ("ile", "Isoleucine", "1212"), ("leu", "Leucine", "1213"), ("lys", "Lysine", "1214"),
      ("met", "Methionine", "1215"), ("cys", "Cystine", "1216"), ("phe", "Phenylalanine", "1217"), ("tyr", "Tyrosine", "1218"),
      ("thr", "Threonine", "1211"), ("trp", "Tryptophan", "1210"), ("val", "Valine", "1219")]
KEYS = [n[0] for n in NUTR] + [a[0] for a in AA]


def num(s):
    s = (s or "").strip().replace(",", ".")
    if s in ("", "-"):
        return None
    if s.lower() == "traces":
        return 0.0
    if s.startswith("<"):
        # below the quantification limit: caller uses min(USDA value, limit) when USDA has one, else 0.
        # (x/2 was tried: for 670 g/day of 0 % fromage blanc it invents ~1 g EPA+DHA.)
        return ("<", float(s[1:].strip()))
    try:
        return float(s)
    except ValueError:
        return None


def read_xlsx_rows(path):
    z = zipfile.ZipFile(path)
    m = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    ss = ["".join(t.text or "" for t in si.iter(m + "t")) for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall(m + "si")]
    rows = []
    for r in ET.fromstring(z.read("xl/worksheets/sheet1.xml")).find(m + "sheetData"):
        row = {}
        for c in r:
            col = 0
            for ch in re.match(r"[A-Z]+", c.get("r")).group():
                col = col * 26 + ord(ch) - 64
            v = c.find(m + "v")
            if v is None:
                isv = c.find(m + "is")
                val = "".join(t.text or "" for t in isv.iter(m + "t")) if isv is not None else ""
            else:
                val = ss[int(v.text)] if c.get("t") == "s" else v.text
            row[col - 1] = val
        rows.append([row.get(i, "") for i in range(max(row) + 1)] if row else [])
    return rows


def build_table():
    """Extract per-100 g values for every mapped ingredient from the raw databases."""
    rows = read_xlsx_rows(os.path.join(RAW, "ciqual2025.xlsx"))
    hdr = [h.replace("\n", " ") for h in rows[0]]
    ciq = {r[6]: r for r in rows[1:] if len(r) > 7}
    usdir = os.path.join(RAW, "FoodData_Central_sr_legacy_food_csv_2018-04")
    want = {v[1] for v in MAP.values() if v[1]} | set(AA_PROXY.values())
    usda = {}
    with open(os.path.join(usdir, "food_nutrient.csv"), encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["fdc_id"] in want:
                usda.setdefault(r["fdc_id"], {})[r["nutrient_id"]] = float(r["amount"])
    udesc = {}
    with open(os.path.join(usdir, "food.csv"), encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["fdc_id"] in want:
                udesc[r["fdc_id"]] = r["description"]

    def ccol(prefixes):
        for p in prefixes:
            for i, h in enumerate(hdr):
                if h.startswith(p):
                    yield i

    out = []
    for ing, (cc, uid, note) in MAP.items():
        row = {"ingredient": ing, "ciqual_code": cc or "", "ciqual_name": ciq[cc][7].replace("\n", " ") if cc else "",
               "usda_fdc_id": uid or "", "usda_name": udesc.get(uid, ""), "note": note}
        u = usda.get(uid, {})
        src = []
        for key, _, _, cpre, uids in NUTR:
            val, s = None, ""
            if cc:
                for i in ccol(cpre):
                    val = num(ciq[cc][i])
                    if isinstance(val, tuple):          # "< LOQ"
                        lim = val[1]
                        uv = next((u[n] for n in uids if n in u), None)
                        val, s = (min(uv, lim), "C<U") if uv is not None else (0.0, "C<0")
                        break
                    if val is not None:
                        s = "C"
                        break
            if val is None:
                for nid in uids:
                    if nid in u:
                        val, s = u[nid], "U"
                        break
            if key == "i" and ing in ("iodised_salt", "salt"):
                val, s = 1500.0, "R"   # 15 mg/kg = 1500 µg/100 g (French regulation, lower bound)
            if key == "prot" and ing == "tvp" and val is not None:
                pass
            row[key] = "" if val is None else round(val, 4)
            src.append(f"{key}:{s or 'NA'}")
        row["se_usda"] = u.get("1103", "")   # selenium sensitivity (CIQUAL limits are often "< 20")
        # amino acids as g per g protein (USDA), scaled to the protein used above
        ua = usda.get(AA_PROXY.get(ing, uid), {})
        uprot = ua.get("1003")
        for key, _, nid in AA:
            if uprot and nid in ua and row["prot"] != "":
                row[key] = round(ua[nid] / uprot * float(row["prot"]), 5)
            else:
                row[key] = ""
        row["aa_source_fdc"] = AA_PROXY.get(ing, uid) if row["lys"] != "" else ""
        row["sources"] = " ".join(src)
        out.append(row)
    cols = ["ingredient", "ciqual_code", "ciqual_name", "usda_fdc_id", "usda_name", "note"] + KEYS + ["se_usda", "aa_source_fdc", "sources"]
    with open(TABLE_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(out)
    return out


def load_table():
    if os.path.exists(os.path.join(RAW, "ciqual2025.xlsx")):
        build_table()
    with open(TABLE_CSV, encoding="utf-8") as f:
        return {r["ingredient"]: r for r in csv.DictReader(f)}


# ------------------------------------------------------------------ reference values (adult man, 36 y)
REF_WEIGHT = 100  # kg; reference body weight for per-kg requirements (between goal and current 122 kg)
def references(kcal):
    mj = kcal * 4.184 / 1000
    return {
        # key: (value, type, source, upper/limit or None)
        "prot": (0.83 * REF_WEIGHT, "PRI", "EFSA 0.83 g/kg x 100 kg (site target 140 g)", None),
        "fib": (30, "AI", "ANSES 30 g (EFSA 25 g; plan target 40 g)", None),
        "la": (0.04 * kcal / 9, "AI", "EFSA/ANSES 4 % energy", None),
        "ala": (0.01 * kcal / 9, "AI", "ANSES 1 % energy (EFSA 0.5 %)", None),
        "epadha": (0.5, "AI", "ANSES 500 mg/d (EFSA 250 mg)", None),
        "vita": (750, "PRI", "EFSA 750 µg RE", None),
        "retinol": (None, "UL", "EFSA UL 3000 µg preformed retinol", 3000),
        "b1": (0.1 * mj, "PRI", f"EFSA 0.1 mg/MJ x {mj:.1f} MJ", None),
        "b2": (1.6, "PRI", "EFSA 1.6 mg", None),
        "ne": (1.6 * mj, "PRI", f"EFSA 1.6 mg NE/MJ x {mj:.1f} MJ (NE = niacin + Trp/60)", None),
        "b5": (5, "AI", "EFSA 5 mg", None),
        "b6": (1.7, "PRI", "EFSA 1.7 mg", None),
        "biotin": (40, "AI", "EFSA 40 µg", None),
        "b9": (330, "PRI", "EFSA 330 µg DFE", None),
        "b12": (4, "AI", "EFSA/ANSES 4 µg", None),
        "vitc": (110, "PRI", "EFSA 110 mg (men)", None),
        "vitd": (15, "AI", "EFSA/ANSES 15 µg (assumes no skin synthesis)", 100),
        "vite": (13, "AI", "EFSA 13 mg (men)", 300),
        "vitk": (70, "AI", "EFSA 70 µg", None),
        "ca": (950, "PRI", "EFSA 950 mg (>=25 y)", 2500),
        "fe": (11, "PRI", "EFSA/ANSES 11 mg (men); IOM: x1.8 for vegetarians", None),
        "zn": (14.0, "PRI", "EFSA/ANSES 14.0 mg at 900 mg phytate/day (high-phytate legume/whole-grain diet; 11.7 at 600 mg)", 25),
        "mg": (350, "AI", "EFSA 350 mg (ANSES 420 mg)", None),
        "k": (3500, "AI", "EFSA/ANSES 3500 mg", None),
        "p": (550, "AI", "EFSA 550 mg (ANSES 700 mg)", None),
        "i": (150, "AI", "EFSA/ANSES 150 µg", 600),
        "se": (70, "AI", "EFSA/ANSES 70 µg", 255),
        "cu": (1.6, "AI", "EFSA 1.6 mg (men)", 5),
        "mn": (3, "AI", "EFSA 3 mg", None),
        "na": (None, "limit", "EFSA safe & adequate 2000 mg (=5 g salt)", 2000),
        "choline": (400, "AI", "EFSA 400 mg", None),
    }
# WHO/FAO/UNU 2007 adult requirements, mg/kg/day
AA_REQ = {"his": 10, "ile": 20, "leu": 39, "lys": 30, "metcys": 15, "phetyr": 25, "thr": 15, "trp": 4, "val": 26}
AA_LABEL = {"his": "Histidine", "ile": "Isoleucine", "leu": "Leucine", "lys": "Lysine", "metcys": "Methionine+Cysteine",
            "phetyr": "Phenylalanine+Tyrosine", "thr": "Threonine", "trp": "Tryptophan", "val": "Valine"}

# ------------------------------------------------------------------ fixes (grams per day, weekly average)
FIXES_BASE = {
    # name: grams/day  (pieces/measures explained in the report)
    "rapeseed_oil": 5,     # 1 tsp (5 ml = 4.6 g); REPLACES the same amount of olive oil -> kcal neutral
    "flax_ground": 10,     # 1 heaped tbsp ground flaxseed in the breakfast jar
    "pumpkin_seeds": 8,    # 1 level tbsp (~8.5 g) on the lunch salad/bowl
}
FIXES = {"winter": dict(FIXES_BASE), "summer": dict(FIXES_BASE, carrot=50)}   # summer: + 1/2 carrot (vit A)
# fixes that REPLACE something already on the plan (grams/day removed)
FIX_SWAPS = {"rapeseed_oil": ("oil", 5)}
# optional kcal offset: trim dry grains so the fixes stay ~kcal-neutral (also lowers net carbs)
OFFSET = {"bulgur": 8, "bread": 6, "oats": 3}


def week_intake(ns, table, season, mode, extra=None, swaps=None, offset=None, replace=None):
    R = {r["id"]: r for r in ns["R"]}
    SUBS = ns["SUBS"]

    def expand(rid, mult=1):
        out = {}
        r = R[rid]
        for ing, g in r["ingredients"]:
            if mode == "superu" and ing in SUBS:
                for sub, f in SUBS[ing]:
                    out[sub] = out.get(sub, 0) + g * f * mult
            else:
                out[ing] = out.get(ing, 0) + g * mult
        for b, n in r["uses"]:
            for k, v in expand(b, n * mult).items():
                out[k] = out.get(k, 0) + v
        return out

    grams = {}
    for day in ns["PLAN"][season]:
        for rid in day:
            for k, v in expand(rid).items():
                grams[k] = grams.get(k, 0) + v / 7
    for k, v in (extra or {}).items():
        grams[k] = grams.get(k, 0) + v
    for k, (src, g) in (swaps or {}).items():
        if k in (extra or {}):
            grams[src] = max(0, grams.get(src, 0) - g)
    for k, g in (offset or {}).items():
        grams[k] = max(0, grams.get(k, 0) - g)
    for old, new in (replace or {}).items():      # e.g. plain -> vitamin-D-fortified fromage blanc
        if old in grams:
            grams[new] = grams.get(new, 0) + grams.pop(old)
    tot = {k: 0.0 for k in KEYS}
    missing = {k: 0.0 for k in KEYS}   # grams of food with no value for this nutrient
    for ing, g in grams.items():
        row = table.get(ing)
        for k in KEYS:
            v = row.get(k, "") if row else ""
            if v == "":
                missing[k] += g
            else:
                tot[k] += float(v) * g / 100
    # site's own macro table (content.py) for kcal/protein comparison
    site = [0.0] * 5
    for ing, g in grams.items():
        if ing in ns["ING"]:
            for j in range(5):
                site[j] += ns["ING"][ing][1 + j] * g / 100
        elif ing in table:    # fix foods are not in the site table -> database kcal/protein/fibre
            r = table[ing]
            site[0] += float(r["kcal"] or 0) * g / 100
            site[1] += float(r["prot"] or 0) * g / 100
            site[4] += float(r["fib"] or 0) * g / 100
    tot["se_usda"] = sum(float((table.get(i) or {}).get("se_usda") or (table.get(i) or {}).get("se") or 0) * gg / 100 for i, gg in grams.items())
    tot["site_kcal"], tot["site_prot"], tot["site_fib"] = site[0], site[1], site[4]
    tot["epadha"] = tot["epa"] + tot["dha"]
    tot["metcys"] = tot["met"] + tot["cys"]
    tot["phetyr"] = tot["phe"] + tot["tyr"]
    tot["ne"] = tot["b3"] + tot["trp"] * 1000 / 60
    return grams, tot, missing


def status(pct, upper_hit=False):
    if upper_hit:
        return "EXCESS"
    if pct is None:
        return "n/a"
    if pct < 100:
        return "SHORT"
    if pct < 120:
        return "borderline"
    return "ok"


def main():
    ns = load_content()
    if "flax" in ns["ING"]:
        # The fixes (flax, rapeseed oil, pumpkin seeds, summer carrot, iodised salt, grain trim) are now in
        # content.py itself: the "base" rows are the published plan, so don't add them a second time.
        for s_ in FIXES:
            FIXES[s_] = {}
        FIX_SWAPS.clear(); OFFSET.clear()
        print("NOTE: fixes already in the published plan -> 'base' = current site plan; FIX/offset rows are identical")
    table = load_table()
    lines = []
    W = lines.append
    results = {}
    for mode in ("asian", "superu"):
        for season in ("winter", "summer"):
            for fx in (False, True):
                g, t, miss = week_intake(ns, table, season, mode, FIXES[season] if fx else None, FIX_SWAPS if fx else None)
                results[(mode, season, fx)] = (g, t, miss)
            results[(mode, season, "offset")] = week_intake(ns, table, season, mode, FIXES[season], FIX_SWAPS, OFFSET)
            results[(mode, season, "vitd_fb")] = week_intake(ns, table, season, mode, replace={"fromage_blanc": "fromage_blanc_vitd"})
    # ---- report
    W("# Micronutrient, essential-fatty-acid and amino-acid check: Ayoub's meal plan\n")
    W("Generated by `tools/micronutrients_analysis.py` (analysis only, site not modified). "
      "Weekly-average daily intake of the 7-day plans as published in `tools/content.py` "
      "(breakfast + lunch + snack + dinner; favourite-dish swaps not included; default ingredient switches).\n")
    W("**Sources:** ANSES-CIQUAL 2025 (vitamins, minerals, iodine, vitamin D, fatty acids, fibre); "
      "USDA FoodData Central SR Legacy 2018 (essential amino acids as g/g protein, choline, vitamin K1, gaps). "
      "Per-ingredient IDs and values: `tools/micronutrients_table.csv` (column `sources`: C = CIQUAL, U = USDA, R = regulation value, NA = no data). "
      "References: EFSA DRVs (adult men) / ANSES 2021, WHO/FAO/UNU 2007 for amino acids. "
      f"Per-kg requirements use a {REF_WEIGHT} kg reference weight (current ~122 kg would raise AA needs by 22 %).\n")
    W("Salt: counted as the iodised-salt quantities written in the recipes (pinches beyond those are not). Not counted: tea/coffee/water. "
      "'< x' (below quantification limit) lab values counted as 0 (lower bound, conservative).\n")

    def table_block(mode, season, fx):
        g, t, miss = results[(mode, season, fx)]
        kcal = t["kcal"]
        ref = references(t["site_kcal"])
        W(f"\n### {season.capitalize()} plan, {'Asian-market tofu/TVP' if mode=='asian' else 'Super U only (TVP -> lentils + tofu)'}"
          f"{' + FIXES' if fx else ''}\n")
        W(f"Energy: {kcal:.0f} kcal (CIQUAL) / {t['site_kcal']:.0f} kcal (site table). Protein: {t['prot']:.0f} g (CIQUAL) / {t['site_prot']:.0f} g (site). Eggs: {g.get('egg',0)*7/55:.1f}/week.\n")
        W("| Nutrient | Intake/day | Reference | % | Status | Note |")
        W("|---|---|---|---|---|---|")
        labels = {n[0]: (n[1], n[2]) for n in NUTR}
        labels.update({"epadha": ("EPA + DHA", "g"), "ne": ("Vitamin B3 (niacin equivalents)", "mg NE")})
        order = ["prot", "fib", "la", "ala", "epadha", "vita", "retinol", "b1", "b2", "ne", "b5", "b6", "biotin", "b9", "b12",
                 "vitc", "vitd", "vite", "vitk", "ca", "fe", "zn", "mg", "k", "p", "i", "se", "cu", "mn", "na", "choline"]
        rows_out = {}
        for k in order:
            lab, unit = labels[k]
            val, typ, src, ul = ref[k]
            x = t[k]
            gaps = miss.get(k, 0) if k in miss else (miss["epa"] if k == "epadha" else 0)
            note = []
            if gaps > 1 and k not in ("biotin",):
                note.append(f"{gaps:.0f} g/day of food without data")
            if k == "biotin":
                note.append("no usable data in CIQUAL/USDA SR -> cannot assess")
            pct = x / val * 100 if val else None
            hit = ul is not None and x > ul
            st = status(pct, hit) if val or ul else "n/a"
            if k in ("retinol", "na") and not hit:
                st = "under limit"
            if k == "biotin":
                st = "no data"
            if ul and k not in ("na", "retinol"):
                note.append(f"UL {ul}")
            if k == "fe":
                note.append(f"vegetarian x1.8 rule -> {x/19.8*100:.0f} % of 19.8 mg")
            if k == "zn":
                note.append(f"{x/11.7*100:.0f} % of 11.7 mg (600 mg phytate)")
            if k == "ala":
                note.append(f"{x/(0.005*t['site_kcal']/9)*100:.0f} % of EFSA 0.5 % E; LA:ALA = {t['la']/max(t['ala'],1e-9):.1f}")
            if k == "epadha":
                note.append(f"EPA {t['epa']*1000:.0f} mg, DHA {t['dha']*1000:.0f} mg")
            if k == "vitd" and "fromage_blanc" in g:
                fbd = float(table["fromage_blanc"]["vitd"] or 0) * g["fromage_blanc"] / 100
                note.append(f"{fbd:.1f} µg of it from CIQUAL's fromage-blanc average (plain 0% products are normally NOT fortified -> realistic {x-fbd:.1f} µg)")
            if k == "i":
                fbi = float(table["fromage_blanc"]["i"] or 0) * g.get("fromage_blanc", 0) / 100
                note.append(f"{fbi:.0f} µg from fromage blanc; dairy iodine varies with season/farm")
            disp = f"{x*1000:.0f} mg" if k in ("epadha",) else f"{x:.1f} {unit}" if x < 100 else f"{x:.0f} {unit}"
            refd = (f"{val*1000:.0f} mg" if k == "epadha" else f"{val:.1f} {unit}" if val and val < 100 else f"{val:.0f} {unit}" if val else f"max {ul} {unit}")
            W(f"| {lab} | {disp} | {refd} ({typ}) | {'' if pct is None else f'{pct:.0f} %'} | {st} | {'; '.join(note)} |")
            rows_out[k] = (x, pct, st)
        # amino acids
        W("\n| Essential amino acid | mg/day | WHO/FAO need (mg/day @100 kg) | % | at 122 kg |")
        W("|---|---|---|---|---|")
        for k, req in AA_REQ.items():
            mgd = t[k] * 1000
            W(f"| {AA_LABEL[k]} | {mgd:.0f} | {req*REF_WEIGHT} | {mgd/(req*REF_WEIGHT)*100:.0f} % | {mgd/(req*122)*100:.0f} % |")
        cov = sum(float(table[i]["prot"] or 0) * gg / 100 for i, gg in g.items() if i in table and table[i]["lys"] != "") / max(t["prot"], 1) * 100
        W(f"\nAmino-acid data cover {cov:.0f} % of the protein eaten (rest = spices, harissa, stock).")
        return rows_out

    summary = {}
    for mode in ("asian", "superu"):
        W(f"\n## Mode: {'Asian-market tofu/TVP (default)' if mode=='asian' else 'Super U only'}")
        for season in ("winter", "summer"):
            for fx in (False, True):
                summary[(mode, season, fx)] = table_block(mode, season, fx)
    # per-ingredient top contributors for key nutrients (default mode)
    W("\n## Main sources (default mode, before fixes)")
    for season in ("winter", "summer"):
        g, t, _ = results[("asian", season, False)]
        W(f"\n**{season}**")
        for k in ("fe", "zn", "i", "b12", "vitd", "ala", "se", "ca", "na", "choline", "vitk"):
            contrib = sorted(((float(table[i][k]) * gg / 100, i) for i, gg in g.items() if i in table and table[i][k] != ""), reverse=True)[:4]
            tot = t[k] or 1
            W(f"- {k}: " + ", ".join(f"{i} {v/tot*100:.0f} %" for v, i in contrib))
    # fix deltas
    W("\n## Effect of the fixes (default mode)")
    for season in ("winter", "summer"):
        a = results[("asian", season, False)][1]
        b = results[("asian", season, True)][1]
        W(f"- {season}: kcal {a['kcal']:.0f} -> {b['kcal']:.0f} (CIQUAL; site table {a['site_kcal']:.0f} -> {b['site_kcal']:.0f}), "
          f"ALA {a['ala']:.2f} -> {b['ala']:.2f} g, Zn {a['zn']:.1f} -> {b['zn']:.1f} mg, Fe {a['fe']:.1f} -> {b['fe']:.1f} mg, "
          f"Se {a['se']:.0f} -> {b['se']:.0f} µg, Mg {a['mg']:.0f} -> {b['mg']:.0f} mg, Vit E {a['vite']:.1f} -> {b['vite']:.1f} mg, "
          f"protein {a['prot']:.0f} -> {b['prot']:.0f} g")
    W("\n## Scenarios")
    for mode in ("asian", "superu"):
        for season in ("winter", "summer"):
            o = results[(mode, season, "offset")][1]
            v = results[(mode, season, "vitd_fb")][1]
            b = results[(mode, season, False)][1]
            W(f"- {mode}/{season}: fixes + grain trim {OFFSET}: site-table kcal {b['site_kcal']:.0f} -> {o['site_kcal']:.0f}, "
              f"CIQUAL kcal {b['kcal']:.0f} -> {o['kcal']:.0f}, protein {o['prot']:.0f} g, fibre {o['fib']:.0f} g, ALA {o['ala']:.1f} g, Zn {o['zn']:.1f} mg, "
              f"Fe {o['fe']:.1f} mg, Mg {o['mg']:.0f} mg, vit A {o['vita']:.0f} µg, vit E {o['vite']:.1f} mg")
            W(f"  - vitamin-D-fortified 0 % fromage blanc (CIQUAL 19645, 2.41 µg/100 g) instead of plain: vitamin D {b['vitd']:.1f} -> {v['vitd']:.1f} µg/day "
              f"(iodine not reported for the fortified item -> {v['i']:.0f} µg counted)")
            W(f"  - selenium sensitivity: {b['se']:.0f} µg (CIQUAL, USDA where CIQUAL is '< limit') vs {b['se_usda']:.0f} µg (USDA values where available)")
    open(REPORT_TABLES, "w", encoding="utf-8").write("\n".join(lines))
    # compact console summary
    for (mode, season, fx), rows_out in summary.items():
        if mode == "superu":
            continue
        print(mode, season, "FIX" if fx else "base", {k: (round(v[0], 2), None if v[1] is None else round(v[1])) for k, v in rows_out.items()})
    return results, summary


if __name__ == "__main__":
    main()
