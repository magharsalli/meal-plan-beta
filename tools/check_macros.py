"""Print per-day and weekly-average nutrition for each season x tofu source."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s = json.load(open(os.path.join(ROOT, "data", "site.json"), encoding="utf-8"))
I = s["ingredients"]; R = {r["id"]: r for r in s["recipes"]}


def expand(rid, mult=1, mode="asian"):
    out = {}
    r = R[rid]
    for ing, g in r["ingredients"]:
        if mode == "superu" and ing in s["subs_superu"]:
            for sub, f in s["subs_superu"][ing]:
                out[sub] = out.get(sub, 0) + g * f * mult
        else:
            out[ing] = out.get(ing, 0) + g * mult
    for b, n in r["uses"]:
        for k, v in expand(b, n * mult, mode).items():
            out[k] = out.get(k, 0) + v
    return out


for mode in ("asian", "superu"):
    for season in ("winter", "summer"):
        avg = [0] * 5; eggs = 0
        for d, day in enumerate(s["plan"][season]):
            tot = [0] * 5
            for rid in day:
                for ing, g in expand(rid, 1, mode).items():
                    n = I[ing]
                    for j, k in enumerate(["kcal", "p", "c", "f", "fib"]):
                        tot[j] += n[k] * g / 100
                    if ing == "egg":
                        eggs += g / 55
            avg = [a + b / 7 for a, b in zip(avg, tot)]
            print(mode, season, d, [round(x) for x in tot])
        print("AVG", mode, season, [round(x) for x in avg], "eggs/wk", round(eggs, 1))


# per-portion macros of the swappable world dishes (target ~550-650 kcal, 40-50 g protein)
for mode in ("asian", "superu"):
    for r in s["recipes"]:
        if r["kind"] == "world":
            tot = [0] * 5
            for ing, g in expand(r["id"], 1, mode).items():
                for j, k in enumerate(["kcal", "p", "c", "f", "fib"]):
                    tot[j] += I[ing][k] * g / 100
            print("WORLD", mode, r["season"], r["id"], ",".join(r.get("flags", [])) or "mild", [round(x) for x in tot])
