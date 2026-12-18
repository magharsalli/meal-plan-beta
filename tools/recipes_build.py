"""Recipe database builder, validator and step scheduler.

Sources (git-tracked, hand/agent-written JSON):
  tools/recipes/ingredients.json      shared ingredient table (per 100 g + flags + gf_alt)
  tools/recipes/<cuisine>.json        one file per cuisine (see tools/recipes/SCHEMA.md)

Usage:
  python tools/recipes_build.py --check tools/recipes/italian.json   validate one file (no DB write)
  python tools/recipes_build.py --check-all                          validate every cuisine file
  python tools/recipes_build.py --build                              validate all + write data/recipes.db
  python tools/recipes_build.py --show <recipe_id> [variant] [--gf]   print the scheduled recipe
                                                                     (variant may be a combination: vg+alc;
                                                                     --gf = gluten-free version)
"""
import glob, json, math, os, re, sqlite3, sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RDIR = os.path.join(ROOT, "tools", "recipes")

SLOTS = ("breakfast", "lunch", "dinner", "snack")
SEASONS = ("all", "winter", "summer")
BATCH = ("full", "partial", "fresh")
PHASES = ("batch", "serve")
VTYPES = ("vegan", "vegetarian", "pescatarian", "meat", "pork", "alcohol", "spice", "other")
DIETS = ("vegan", "vegetarian", "pescatarian", "omnivore")
ANIMAL = {"meat", "poultry", "pork", "fish", "shellfish", "dairy", "egg", "honey"}
FORBID = {"vegan": ANIMAL, "vegetarian": {"meat", "poultry", "pork", "fish", "shellfish"},
          "pescatarian": {"meat", "poultry", "pork"}, "omnivore": set()}
# per-serving targets: kcal (min, max), protein min
TARGET = {"breakfast": ((330, 500), 22), "snack": ((100, 260), 8),
          "lunch": ((520, 680), 33), "dinner": ((520, 680), 33)}
# raised just enough for the current Tunisian plan (its fats are deliberate omega-3 sources: flax, rapeseed oil, pepitas)
FAT_MAX = {"breakfast": 25.5, "snack": 14, "lunch": 39, "dinner": 39}
SERVE_ACTIVE_MAX = {"full": 6, "partial": 15, "fresh": 25}   # hands-on minutes at meal time
# kitchen model for the scheduler
CAPACITY = {"hob": 4, "micro": 1, "oven": 1}                  # oven: one temperature at a time,
OVEN_TRAYS = 2                                               # up to 2 dishes at the same temperature


def load_ing():
    return json.load(open(os.path.join(RDIR, "ingredients.json"), encoding="utf-8"))


def cuisine_files():
    return sorted(f for f in glob.glob(os.path.join(RDIR, "*.json")) if not f.endswith(("ingredients.json", "preps.json")))


# ------------------------------------------------------------------ variants
ADDON = ("spice", "alcohol", "pork", "other")


def resolve(r, vid=None, gluten_free=False, switches=None):
    """Return (ingredients [[id, g]], steps [dict]) for the default, one variant id, or a list of
    variant ids applied in order (a diet variant first, then add-ons such as spice/alcohol/other).
    An add-on's `steps_for[<earlier variant id>]` step overrides replace its plain `steps` entries for those steps.
    Step texts come back rendered ({ingredient} slots filled, see resolve_full)."""
    v = resolve_full(r, vid, gluten_free=gluten_free, switches=switches)
    return v["ings"], v["steps"]


# ------------------------------------------------------------------ ingredient slots + substitution layer
# A text may name a swappable ingredient through a slot: {id}, {id.form}, {id|literal} or {id.form|literal}.
# It renders as the literal (or the ingredient's noun) when the ingredient is not swapped in this version, and as
# the noun (same form; sg when the substitute has no such form) of whatever replaced it otherwise (variant
# `replace` 1 -> 1, the user's ingredient switches, then the gluten-free gf_alt swap), capitalised like the literal.
TOKEN = re.compile(r"\{([a-z0-9_]+)(?:\.([a-z_]+))?(?:\|([^{}]*))?\}")
_ING_CACHE = []


def ing_table():
    if not _ING_CACHE:
        _ING_CACHE.append(load_ing())
    return _ING_CACHE[0]


def noun(i, form=None, lang="en", ING=None):
    n = ((ING or ing_table()).get(i) or {}).get("noun", {}).get(lang) or {}
    return n.get(form or "sg") or n.get("sg") or ((ING or ing_table()).get(i) or {}).get("name", i).lower()


def fill_slots(text, subs, ING=None):
    if not text or "{" not in text:
        return text

    def rep(m):
        i, form, lit = m.groups()
        t = subs.get(i, i)
        if t == i or t is None:   # not swapped (or dropped: its steps are rewritten by a `by` override)
            return lit if lit is not None else noun(i, form, ING=ING)
        s = noun(t, form, ING=ING)
        # sentence-initial literal ("Bulgur, ...") -> capitalised noun; not for proper nouns ("Shaoxing wine")
        cap = lit and lit[:1].isupper() and not noun(i, form, ING=ING)[:1].isupper()
        return s[:1].upper() + s[1:] if cap else s
    return TOKEN.sub(rep, text)


def _sub(subs, old, new):
    """Record old -> new in the version's substitution map (earlier originals that had become `old` follow)."""
    for k, v in list(subs.items()):
        if v == old:
            subs[k] = new
    if old not in subs:
        subs[old] = new


def render_step(s, subs, ING=None):
    for k in ("text", "end_text"):
        if s.get(k) and "{" in s[k]:
            s[k] = fill_slots(s[k], subs, ING)
    if any("{" in c.get("text", "") for c in s.get("checks") or []):
        s["checks"] = [dict(c, text=fill_slots(c["text"], subs, ING)) for c in s["checks"]]
    return s


_PREPS_CACHE = []


def preps_table():
    """tools/recipes/preps.json: ingredient prep templates (phase 2 of docs/ingredient-steps-feasibility.md).
    {templates: {tid: {main, pre?, then?, main_boil?}}, ing: {ingredient: {use: tid}}, switch_to: {id: {id: factor}},
     auto: [{from, to, use, id, match}]}"""
    if not _PREPS_CACHE:
        p = os.path.join(RDIR, "preps.json")
        _PREPS_CACHE.append(json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {})
    return _PREPS_CACHE[0]


PART_FIELDS = ("text", "active", "passive", "equip", "end_text", "doneness", "checks", "overnight")


def sub_active(key, subs, vsubs):
    """A `by` / `name_by` / `label_by` key "a:b" (alternatives joined by "|"; b = "none" when a is dropped) is active
    when this version's switches or gluten-free swap turned a (as written, or as a variant made it) into b."""
    for alt in key.split("|"):
        a, _, b = alt.partition(":")
        b = None if b == "none" else b
        if a in subs and subs[a] == b and vsubs.get(a, a) != b:
            return True
    return False


def _part(s, p, cool=False):
    """Replace a step's method fields by a template part (fields the part doesn't set are removed)."""
    for k in PART_FIELDS:
        if k in ("active", "passive"):
            s[k] = p.get(k, 0)
        elif k in p:
            s[k] = [dict(c) for c in p[k]] if k == "checks" else p[k]
        else:
            s.pop(k, None)
    if cool and p.get("text_cool"):
        s["text"] = p["text_cool"]
    return s


def expand_steps(steps, subs, vsubs, PREPS=None):
    """Ingredient-linked steps: a step `prep: {of, use, cool?, then?, boil?}` takes the template of the RESOLVED
    ingredient when a switch / gluten-free swap changed it (no swap: the recipe's own fields, unchanged); a step
    `by: {"a:b": {fields..., add: [steps], after_add: [ids]}}` overrides fields for that substitution. A template's
    `pre` part becomes <id>_pre (main waits for it), its `then` part overrides <id>_then or is inserted after the
    step (dependents of the step then wait for <id>_then). `auto` rules insert a template (dry chickpeas) when no
    step references the swapped ingredient."""
    PREPS = PREPS if PREPS is not None else preps_table()
    T, MAP = PREPS.get("templates", {}), PREPS.get("ing", {})
    ids = {s["id"] for s in steps}
    then_over, remap, out = {}, {}, []
    for s0 in steps:
        s = dict(s0)
        prep, by = s.pop("prep", None), s.pop("by", None)
        before, after = [], []
        keyed = None
        if s["id"] in then_over:
            tp, cool, tk = then_over[s["id"]]
            _part(s, tp, cool)
            keyed = ((tp["text"], tp.get("text_cool")), tk)
        if prep:
            x1, x2 = vsubs.get(prep["of"], prep["of"]), subs.get(prep["of"], prep["of"])
            # own: the recipe's own standalone grain/legume step always takes its (resolved) ingredient's template
            tid = MAP.get(x2, {}).get(prep["use"]) if x2 is not None and (x2 != x1 or prep.get("own")) else None
            if tid:
                t = T[tid]
                boil = bool(prep.get("boil") and "main_boil" in t)
                _part(s, t["main_boil"] if boil else t["main"])
                keyed = (((t["main_boil"] if boil else t["main"])["text"],), tid + (":boil" if boil else ""))
                if "pre" in t:
                    pid = s["id"] + "_pre"
                    before.append(_part({"id": pid, "phase": s["phase"], "after": list(s.get("after", []))}, t["pre"]))
                    s["after"] = list(s.get("after", [])) + [pid]
                if "rinse" in t:     # rinsing = its own short hands-on step; the cooking step waits for it
                    rid_ = s["id"] + "_rinse"
                    rs = _part({"id": rid_, "phase": s["phase"], "after": list(s.get("after", []))}, t["rinse"])
                    rs["prep_key"] = tid + ":rinse"
                    before.append(rs)
                    s["after"] = list(s.get("after", [])) + [rid_]
                if "then" in t and prep.get("then", True):
                    tid2 = s["id"] + "_then"
                    if tid2 in ids:
                        then_over[tid2] = (t["then"], prep.get("cool"), tid + ":then")
                    else:
                        th = _part({"id": tid2, "phase": s["phase"], "after": [s["id"]]}, t["then"], prep.get("cool"))
                        th["prep_key"] = tid + ":then"
                        after.append(th)
                        remap[s["id"]] = tid2
        for key, ov in (by or {}).items():
            if not sub_active(key, subs, vsubs):
                continue
            for k, v in ov.items():
                if k == "add":
                    for a in v:
                        a = dict(a, phase=a.get("phase", s["phase"]))
                        after.append(a)
                        if a["id"] == s["id"] + "_then":
                            remap[s["id"]] = a["id"]
                elif k == "after_add":
                    s["after"] = list(s.get("after", [])) + [d for d in v if d not in s.get("after", [])]
                else:
                    s[k] = [dict(c) for c in v] if k == "checks" else (list(v) if isinstance(v, list) else v)
        if keyed and s.get("text") in keyed[0]:
            s["prep_key"] = keyed[1]     # phase 3: the Sunday guide merges equal keys across dishes
        elif keyed:
            s.pop("prep_key", None)
        out += before + [s] + after
    if remap:
        new = {x["id"] for x in out}
        for s in out:
            if s.get("after") and s["id"] not in remap.values():
                s["after"] = [remap.get(d, d) if remap.get(d) in new else d for d in s["after"]]
    for rule in PREPS.get("auto", []):
        f, to = rule["from"], rule["to"]
        if subs.get(f) != to or vsubs.get(f, f) == to or any((s0.get("prep") or {}).get("of") == f for s0 in steps):
            continue
        t = T[MAP[to][rule["use"]]]
        base = rule["id"]
        add = []
        if "pre" in t:
            add.append(_part({"id": base + "_pre", "phase": "batch", "after": []}, t["pre"]))
        add.append(_part({"id": base, "phase": "batch", "after": [base + "_pre"] if "pre" in t else []}, t["main"]))
        add[-1]["prep_key"] = MAP[to][rule["use"]]
        last = base
        if "then" in t:
            add.append(_part({"id": base + "_then", "phase": "batch", "after": [base]}, t["then"]))
            add[-1]["prep_key"] = MAP[to][rule["use"]] + ":then"
            last = base + "_then"
        rx = re.compile(rule["match"], re.I)
        for s in out:
            if not s.get("overnight") and rx.search(s.get("text", "")) and last not in s.get("after", []):
                s["after"] = list(s.get("after", [])) + [last]
        out = add + out
    return out


def round5(x):
    """Nearest 5 g, half up (identical to engine.js round5g)."""
    return int(math.floor(x / 5.0 + 0.5)) * 5


def resolve_full(r, vid=None, gluten_free=False, switches=None, ING=None, PREPS=None):
    """One version: {ings, steps, subs, name, labels, name_key, label_keys}. subs = {original id: resolved id} for
    every ingredient swapped in this version (variant replace 1 -> 1, switches {id: id}, gluten-free gf_alt; a
    recipe's `gf_alt` overrides the ingredient's, null = drop it), used to render the slots of step texts / end_text
    / checks, the dish name and the labels of the applied variants. Switches and the gluten-free swap also pick the
    ingredient prep templates and the `by` / `name_by` / `label_by` overrides (expand_steps)."""
    ING = ING or ing_table()
    PREPS = PREPS if PREPS is not None else preps_table()
    vids = list(vid) if isinstance(vid, (list, tuple)) else ([vid] if vid else [])
    ings, steps = [list(x) for x in r["ingredients"]], [dict(s) for s in r["steps"]]
    subs = {}
    for n, v in enumerate(vids):
        ings, steps = _apply(r, v, ings, steps, prior=vids[:n], subs=subs)
    vsubs = dict(subs)
    switched_to = set()
    for old, new in (switches or {}).items():
        if old in r.get("switch_exclude", []) or old in switched_to:
            continue   # recipe excludes this switch, or it would re-swap a product of an earlier switch in the same call
        if any(i == old for i, _ in ings):
            f = PREPS.get("switch_to", {}).get(old, {}).get(new, 1)
            if f == "protein":   # protein-matched swap (tofu <-> egg): grams = protein-equal amount, to 5 g
                po, pn = ING[old]["p"], ING[new]["p"]
                ings = [[new, round5(g * po / pn)] if i == old else [i, g] for i, g in ings]
            else:
                ings = [[new, (round(g * f, 1) if f != 1 else g)] if i == old else [i, g] for i, g in ings]
            _sub(subs, old, new)
            switched_to.add(new)
    if gluten_free:
        out, ralt = [], r.get("gf_alt") or {}
        for i, g in ings:
            x = ING.get(i)
            if x and "gluten" in x["flags"] and (i in ralt or x.get("gf_alt")):
                alt = ralt[i] if i in ralt else x["gf_alt"]
                _sub(subs, i, alt)
                if alt is not None:
                    out.append([alt, g])
            else:
                out.append([i, g])
        ings = out
    if subs != vsubs or any((s.get("prep") or {}).get("own") for s in steps):
        steps = expand_steps(steps, subs, vsubs, PREPS)
    for s in steps:
        s.pop("prep", None)
        s.pop("by", None)
        render_step(s, subs, ING)
    name_key, name = f"r.{r['id']}.name", r["name"]
    for k, t in (r.get("name_by") or {}).items():
        if sub_active(k, subs, vsubs):
            name_key, name = f"r.{r['id']}.name.by.{k}", t
            break
    labels, label_keys = {}, {}
    for v in vids:
        vv = next(x for x in r.get("variants", []) if x["id"] == v)
        lk, lt = f"r.{r['id']}.v.{v}.label", vv.get("label", "")
        for k, t in (vv.get("label_by") or {}).items():
            if sub_active(k, subs, vsubs):
                lk, lt = f"r.{r['id']}.v.{v}.label.by.{k}", t
                break
        labels[v], label_keys[v] = fill_slots(lt, subs, ING), lk
    return {"ings": ings, "steps": steps, "subs": subs, "name": fill_slots(name, subs, ING), "labels": labels,
            "name_key": name_key, "label_keys": label_keys}


def step_overrides(v, prior=()):
    """Step overrides of variant v when applied after the variants in `prior`: the plain `steps`, with any
    `steps_for[<prior id>][<step id>]` entry replacing the plain entry of that step (combined diet + add-on text)."""
    ovs = dict(v.get("steps", {}))
    for p in prior:
        ovs.update(v.get("steps_for", {}).get(p, {}))
    return ovs


def _apply(r, vid, ings, steps, prior=(), subs=None):
    ings = [list(x) for x in ings]
    steps = [dict(s) for s in steps]
    v = next((v for v in r.get("variants", []) if v["id"] == vid), None)
    if v is None:
        raise KeyError(f"{r['id']}: no variant {vid}")
    for old, new in v.get("replace", {}).items():
        idx = [i for i, x in enumerate(ings) if x[0] == old]
        if not idx:
            raise KeyError(f"{r['id']}/{vid}: replace target {old} not in ingredients")
        i = idx[0]
        ings[i:i + 1] = [list(n) for n in new]
        if subs is not None and len(new) == 1 and new[0][0] != old:
            _sub(subs, old, new[0][0])
    rm = set(v.get("remove", []))
    ings = [x for x in ings if x[0] not in rm]
    for a in v.get("add", []):
        hit = [x for x in ings if x[0] == a[0]]
        if hit:
            hit[0][1] += a[1]
        else:
            ings.append(list(a))
    rs = set(v.get("remove_steps", []))
    steps = [s for s in steps if s["id"] not in rs]
    ovs = step_overrides(v, prior)
    for s in steps:
        s.update(ovs.get(s["id"], {}))
        s["after"] = [d for d in s.get("after", []) if d not in rs]
    steps += [dict(s) for s in v.get("add_steps", [])]
    return ings, steps


def macros(ings, ING):
    t = dict(kcal=0, p=0, c=0, f=0, fib=0)
    for i, g in ings:
        for k in t:
            t[k] += ING[i][k] * g / 100
    return {k: round(v, 1) for k, v in t.items()}


def diet_of(ings, ING):
    fl = set().union(*[set(ING[i]["flags"]) for i, _ in ings]) if ings else set()
    for d in DIETS:
        if not (fl & FORBID[d]):
            return d, fl
    return "omnivore", fl


# ------------------------------------------------------------------ scheduler
def schedule(steps):
    """List-schedule steps for one cook.

    Each step: active (hands-on min, the cook is busy), passive (min that run on their own afterwards),
    equip ('hob' | 'micro' | 'oven:<temp>' | None), after [step ids].
    Foreground parts never overlap; background parts overlap with anything, limited by equipment.
    Priority = longest remaining chain, so long background jobs (soaking, oven) start first.
    Returns list of dicts with start/end/meanwhile, in start order, and the total minutes.

    The single oven holds one temperature at a time. Preheats are shifted just in time after the greedy pass,
    which can land them on a dish still roasting at another temperature; such a preheat gets a release time
    (it may not start before that dish leaves the oven) and the greedy pass is re-run, until no two oven
    intervals at different temperatures overlap. A released preheat's item carries `not_before` (minutes).
    """
    release = {}
    for _ in range(500):
        out, total = _schedule_pass(steps, release)
        hit = oven_conflict(out)
        if not hit:
            for o in out:
                if o["id"] in release:
                    o["not_before"] = release[o["id"]]
            return out, total
        pid, t = hit
        release[pid] = max(release.get(pid, 0), t)
    raise RuntimeError("scheduler: oven conflicts do not settle")


def is_preheat(s, succ):
    return not s.get("with_prev") and s.get("active", 0) == 0 and (s.get("equip") or "").startswith("oven") and bool(succ.get(s["id"]))


def oven_conflict(out):
    """First preheat (in start order) whose interval overlaps an oven step at another temperature:
    (preheat id, minute the oven is free of the other temperature), or None."""
    succ = defaultdict(list)
    for o in out:
        for d in o.get("after", []):
            succ[d].append(o["id"])
    ov = [o for o in out if (o.get("equip") or "").startswith("oven")]
    for o in ov:
        if not is_preheat(o, succ):
            continue
        other = [x for x in ov if x["equip"] != o["equip"] and x["start"] < o["end"] and o["start"] < x["end"]]
        if other:
            return o["id"], max(x["end"] for x in other)
    return None


PREHEAT_EARLY_MAX_GAP = 20   # owner: preheat first, unless baking comes more than 20 min after the early preheat ends
WITH_PREV_HOLD = 2   # with_prev: a waiting part of at most 2 min keeps the cook on the dish (nothing inserted)


def chain_links(steps):
    """with_prev chains of a step list: {previous part id: follow-on id}. A step with `with_prev` follows its
    FIRST dependency (`after[0]`) when that step is in the list; only the first such follow-on of a step counts
    (any other is scheduled as a normal step)."""
    ids = {s["id"] for s in steps}
    nxt = {}
    for s in steps:
        af = s.get("after") or []
        if s.get("with_prev") and af and af[0] in ids and af[0] not in nxt:
            nxt[af[0]] = s["id"]
    return nxt


def equip_ok(e, st, dur, items):
    """Can a step using equipment e run from minute st for dur minutes, given items (end, equip, id, start)
    that may start in the future (reserved chain parts)? Same limits as equip_free at every minute: hob x4,
    micro x1, oven one temperature / OVEN_TRAYS dishes. An item counts when it is running at st or starts
    before st + dur."""
    if not e:
        return True
    kind = e.split(":")[0]
    busy = [x for x in items if x[1] and x[1].split(":")[0] == kind and x[0] > st and (x[3] <= st or x[3] < st + dur)]
    if not busy:
        return True
    if kind == "oven":
        if any(x[1] != e for x in busy):
            return False
        cap = OVEN_TRAYS
    else:
        cap = CAPACITY.get(kind, 99)
    points = [st] + [x[3] for x in busy if x[3] > st]
    return all(sum(1 for x in busy if x[3] <= pt < x[0]) < cap for pt in points)


def _schedule_pass(steps, release):
    """Greedy list scheduling. A with_prev chain (<id>, <id>b, <id>c) is placed as one block when its first
    part is picked (every dependency of the later parts outside the chain must be finished by then): each part
    starts exactly when the previous part ends (hands-on end, or end of its waiting part), with its equipment
    reserved for those future minutes. The cook is reserved for every hands-on part and for a waiting part of
    <= WITH_PREV_HOLD min between two parts; during a longer wait other hands-on work may run, but only work
    that is over before the next part starts. Without with_prev steps this is the plain greedy pass."""
    by = {s["id"]: s for s in steps}
    succ = defaultdict(list)
    for s in steps:
        for d in s.get("after", []):
            succ[d].append(s["id"])
    memo = {}

    def tail(i):
        if i not in memo:
            s = by[i]
            memo[i] = s.get("active", 0) + s.get("passive", 0) + max([tail(j) for j in succ[i]], default=0)
        return memo[i]

    nxt_of = chain_links(steps)
    follower = set(nxt_of.values())

    def chain(h):
        c = [by[h]]
        while c[-1]["id"] in nxt_of:
            c.append(by[nxt_of[c[-1]["id"]]])
        return c

    done_at, started, out = {}, set(), []
    running = []          # (end, equip, id, start); reserved chain parts may start in the future
    cook = []             # (start, end): minutes the cook is busy or reserved
    t = 0.0
    order = {s["id"]: n for n, s in enumerate(steps)}

    def plan(h):
        """([(step, start)], cook intervals) of the chain headed by h if it can start now, else None."""
        c, st, parts, ivs, extra = chain(h), t, [], [], []
        inside = set()
        for k, s in enumerate(c):
            a, p = s.get("active", 0), s.get("passive", 0)
            if k and not all(d in done_at and done_at[d] <= t for d in s.get("after", []) if d not in inside):
                return None
            if not equip_ok(s.get("equip"), st, a + p, running + extra):
                return None
            hold = a + (p if k < len(c) - 1 and p <= WITH_PREV_HOLD else 0)
            if hold > 0:
                ivs.append((st, st + hold))
            extra.append((st + a + p, s.get("equip"), s["id"], st))
            parts.append((s, st))
            inside.add(s["id"])
            st += a + p
        if any(x < e and b < y for x, y in ivs for b, e in cook):
            return None
        return parts, ivs

    guard = 0
    while len(started) < len(steps):
        guard += 1
        if guard > 10000:
            raise RuntimeError("scheduler loop")
        running = [x for x in running if x[0] > t]
        cand = [s for s in steps if s["id"] not in started and s["id"] not in follower
                and release.get(s["id"], 0) <= t
                and all(d in done_at and done_at[d] <= t for d in s.get("after", []))]
        ready = [(s, pl) for s in cand for pl in [plan(s["id"])] if pl]
        if ready:
            s, (parts, ivs) = max(ready, key=lambda x: (tail(x[0]["id"]), -order[x[0]["id"]]))
            for x, st in parts:
                a, p = x.get("active", 0), x.get("passive", 0)
                started.add(x["id"])
                done_at[x["id"]] = st + a + p
                running.append((st + a + p, x.get("equip"), x["id"], st))
                out.append(dict(x, start=st, end=st + a + p, meanwhile=False))
            cook += ivs           # a 0-min hands-on start does not occupy the cook
            continue
        nxt = [x[0] for x in running if x[0] > t] + [e for _, e in cook if e > t]
        nxt += [done_at[d] for s in steps if s["id"] not in started for d in s.get("after", [])
                if d in done_at and done_at[d] > t]
        nxt += [release[s["id"]] for s in steps if s["id"] not in started and release.get(s["id"], 0) > t]
        if not nxt:
            raise RuntimeError("deadlock: " + ", ".join(s["id"] for s in steps if s["id"] not in started))
        t = min(nxt)
    # preheats (active 0, oven, nothing else) stay at their earliest time when their first user starts at most
    # PREHEAT_EARLY_MAX_GAP min after that early end; otherwise they run just in time (end when the user starts)
    starts = {o["id"]: o["start"] for o in out}
    for o in out:
        if is_preheat(o, succ):
            need = min(starts[j] for j in succ[o["id"]])
            late = need - o.get("passive", 0)
            if late > o["start"] and need - o["end"] > PREHEAT_EARLY_MAX_GAP:
                o["start"], o["end"] = late, need
    out.sort(key=lambda o: (o["start"], order[o["id"]]))
    # "Meanwhile," once per background job: on the first hands-on step that starts while it runs
    announced = set()
    for o in out:
        bg = [x["id"] for x in out if x is not o and x.get("passive", 0) > 0 and x["id"] not in announced
              and x["start"] + x.get("active", 0) <= o["start"] < x["end"]]
        o["meanwhile"] = bool(bg) and o.get("active", 0) > 0
        if o["meanwhile"]:
            announced.update(bg)
    total = max((o["end"] for o in out), default=0)
    return out, total


def equip_free(e, running):
    if not e:
        return True
    kind = e.split(":")[0]
    busy = [x for x in running if x[1] and x[1].split(":")[0] == kind]
    if kind == "oven":
        temps = {x[1] for x in busy}
        if not busy:
            return True
        return temps == {e} and len(busy) < OVEN_TRAYS
    return len(busy) < CAPACITY.get(kind, 99)


def split_phase(steps, phase):
    """Steps of one phase, split into (evening_before, main). Overnight steps (soaking, overnight jars) are done
    the evening before and never count in that phase's time; main steps drop dependencies on them and on
    earlier phases (those are finished by definition)."""
    st = [s for s in steps if s.get("phase") == phase]
    eve = [s for s in st if s.get("overnight")]
    main = [s for s in st if not s.get("overnight")]
    ids_e, ids_m = {s["id"] for s in eve}, {s["id"] for s in main}
    eve = [dict(s, after=[a for a in s.get("after", []) if a in ids_e]) for s in eve]
    main = [dict(s, after=[a for a in s.get("after", []) if a in ids_m]) for s in main]
    return eve, main


def phase_minutes(steps, phase):
    eve, main = split_phase(steps, phase)
    return (schedule(main)[1] if main else 0), (schedule(eve)[1] if eve else 0)


def _gram_str(x):
    return str(int(math.floor(x + 0.5)))


def merge_prep_steps(steps, PREPS=None):
    """Phase 3 (docs/ingredient-steps-feasibility.md): in the weekly Sunday guide, batch steps expanded from the
    same prep template (`prep_key`) in different dishes become ONE step. Input = the guide's namespaced batch steps,
    a template step carrying prep_key, prep_g (grams of the resolved ingredient for the servings cooked), prep_noun
    and dish (rendered dish name). Rules (identical in engine.js mergePrepSteps):
    - only non-overnight batch steps whose template has a wait (passive > 0: one pot / kettle / press shared);
      pure hands-on templates (sear, dip sheets, drain a can) stay per dish;
    - only steps with no upstream dependency inside the Sunday session (dependencies on overnight soaks are kept
      and unioned; the soaks themselves stay per dish, as today), so a merge can never create a cycle; steps with
      such dependencies are counted in `excluded`;
    - text = the template text + "In one go: <total> g <noun> (<g> g for <dish>, ...)."; active = max of the
      parts + 1 per extra dish when the template is in preps.json `merge_scales` (hands-on work that handles the
      food itself: rinsing, draining, wrapping), else max of the parts; passive = max of the parts; equip,
      end_text, doneness and checks once (first part); dependents of every part wait for the merged step.
    Returns (steps, merges, excluded)."""
    # Rinse split (preps.json `rinse` parts): keys are <tid> (main), <tid>:boil, <tid>:rinse and <tid>:then. Rinse
    # parts merge without a wait; then parts (drain / fluff) merge when their pot did, with the cool text when any
    # dish cools; a step whose every in-session upstream step was merged (a pot after its merged rinse) counts as
    # free. Groups are merged in the order rinse, main, then.
    PREPS = PREPS if PREPS is not None else preps_table()
    T, scales = PREPS.get("templates", {}), set(PREPS.get("merge_scales", []))
    main_ids = {s["id"] for s in steps if s.get("phase") == "batch" and not s.get("overnight")}

    def kind(k):
        return 0 if k.endswith(":rinse") else 2 if k.endswith(":then") else 1
    cand = {}
    for s in steps:
        k = s.get("prep_key")
        if not k or s["id"] not in main_ids or s.get("prep_g") is None:
            continue
        if kind(k) == 1 and not (s.get("passive") or 0) > 0:
            continue
        if k.split(":")[0] not in T:
            continue
        cand.setdefault(k, []).append(s)
    excluded = 0
    remap, merged_at, merges = {}, {}, []
    for kd in (0, 1, 2):
        for k, lst in cand.items():
            if kind(k) != kd:
                continue
            free = [s for s in lst if all(d in remap for d in s.get("after", []) if d in main_ids)]
            if kd == 2:   # a drain / fluff merges only after one merged pot
                tgt = [sorted({remap[d] for d in s.get("after", []) if d in main_ids}) for s in free]
                free = [s for s, t in zip(free, tgt) if t and t == tgt[0]] if free and tgt[0] else []
            if len(lst) > 1 and kd < 2:
                excluded += len(lst) - len(free)
            if len(free) < 2:
                continue
            parts = free
            p0 = parts[0]
            tid = k.split(":")[0]
            mid = "prep:" + k
            dishes = []
            for p in parts:
                d = next((x for x in dishes if x[0] == p["dish"]), None)
                if d:
                    d[1] += p["prep_g"]
                else:
                    dishes.append([p["dish"], p["prep_g"]])
            tot = sum(p["prep_g"] for p in parts)
            split = ", ".join(f"{_gram_str(g)} g for {d}" for d, g in dishes)
            base, part = p0["text"], "main_boil" if k.endswith(":boil") else "main"
            if kd == 0:
                part = "rinse"
            elif kd == 2:
                tc = T[tid].get("then", {}).get("text_cool")
                cool = bool(tc) and any(p["text"] == tc for p in parts)
                base, part = (tc, "then.cool") if cool else (T[tid]["then"]["text"], "then")
            text = f"{base} In one go: {_gram_str(tot)} g {p0.get('prep_noun') or ''} ({split})."
            act = max(p.get("active") or 0 for p in parts) + ((len(parts) - 1) if (k in scales or tid in scales) else 0)
            after = []
            for p in parts:
                for d in p.get("after", []):
                    d = remap.get(d, d)
                    if d not in after:
                        after.append(d)
            m = {"id": mid, "phase": "batch", "text": text, "active": act,
                 "passive": max(p.get("passive") or 0 for p in parts), "after": after}
            for f in ("equip", "end_text", "doneness", "checks"):
                if f in p0:
                    m[f] = p0[f]
            recipes = []
            for p in parts:
                if p["recipe"] not in recipes:
                    recipes.append(p["recipe"])
            m.update({"recipe": p0["recipe"], "step_id": p0["step_id"], "servings": sum(p["servings"] for p in parts),
                      "recipes": recipes, "prep_key": k, "prep_g": tot, "prep_ing": p0.get("prep_ing"),
                      "prep_noun": p0.get("prep_noun"),
                      "text_key": f"p.{tid}.{part}",
                      "merged": [{"recipe": p["recipe"], "step": p["step_id"], "dish": p["dish"], "grams": p["prep_g"]}
                                 for p in parts]})
            for p in parts:
                remap[p["id"]] = mid
            merged_at[p0["id"]] = m
            merges.append({"key": k, "id": mid, "parts": m["merged"], "active": act, "passive": m["passive"],
                           "parts_active": [p.get("active") or 0 for p in parts]})
    if not merges:
        return list(steps), [], excluded
    out = []
    for s in steps:
        if s["id"] in merged_at:
            out.append(merged_at[s["id"]])
        elif s["id"] in remap:
            continue
        else:
            if any(d in remap for d in s.get("after", [])):
                aft = []
                for d in s["after"]:
                    d = remap.get(d, d)
                    if d not in aft:
                        aft.append(d)
                s = dict(s, after=aft)
            out.append(s)
    return out, merges, excluded


def render(sched):
    lines = []
    for o in sched:
        txt = o["text"]
        if o["meanwhile"] and not txt.lower().startswith(("meanwhile", "while")):
            txt = "Meanwhile, " + txt[0].lower() + txt[1:]
        lines.append(txt)
    return lines


# ------------------------------------------------------------------ validation
def _num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def check_voice(rid, s, errs):
    """Voice cooking-mode fields (see SCHEMA.md, Steps): end_text / doneness / checks."""
    tag = f"{rid}/{s.get('id')}"
    p = s.get("passive", 0) or 0
    et = s.get("end_text")
    if et is not None and not (isinstance(et, str) and et.strip()):
        errs.append(f"{tag}: end_text must be a non-empty string")
    elif p > 0 and not s.get("overnight") and not et:
        errs.append(f"{tag}: step with {p} min passive needs an end_text (spoken when the background part ends)")
    if "doneness" in s and not isinstance(s["doneness"], bool):
        errs.append(f"{tag}: doneness must be true/false")
    checks = s.get("checks", [])
    if not isinstance(checks, list):
        errs.append(f"{tag}: checks must be a list"); return
    for c in checks:
        if not isinstance(c, dict):
            errs.append(f"{tag}: checks entry {c!r} must be an object"); continue
        if set(c) - {"at", "every", "text"}:
            errs.append(f"{tag}: checks entry has unknown keys {sorted(set(c) - {'at', 'every', 'text'})}")
        if ("at" in c) == ("every" in c):
            errs.append(f"{tag}: checks entry needs exactly one of 'at' or 'every'")
        elif "at" in c and not (_num(c["at"]) and 0 < c["at"] < 1):
            errs.append(f"{tag}: checks 'at' {c['at']!r} must be a fraction of the wait, strictly between 0 and 1")
        elif "every" in c and not (_num(c["every"]) and 3 <= c["every"] < p):
            errs.append(f"{tag}: checks 'every' {c['every']!r} must be >= 3 and < passive ({p})")
        if not (isinstance(c.get("text"), str) and c["text"].strip()):
            errs.append(f"{tag}: checks entry needs a non-empty text")


def check_steps(rid, steps, errs):
    ids = [s["id"] for s in steps]
    if len(ids) != len(set(ids)):
        errs.append(f"{rid}: duplicate step ids")
    for s in steps:
        for k in ("id", "text", "active", "passive", "phase"):
            if k not in s:
                errs.append(f"{rid}/{s.get('id')}: step missing '{k}'")
        if s.get("phase") not in PHASES:
            errs.append(f"{rid}/{s.get('id')}: bad phase {s.get('phase')}")
        e = s.get("equip")
        if e and not (e in ("hob", "micro") or (e.startswith("oven:") and e[5:].isdigit())):
            errs.append(f"{rid}/{s['id']}: bad equip {e}")
        for d in s.get("after", []):
            if d not in ids:
                errs.append(f"{rid}/{s['id']}: unknown dependency {d}")
        if any(ch.isdigit() for ch in s.get("text", "")) and " g " in f" {s.get('text', '')} ":
            errs.append(f"{rid}/{s['id']}: gram quantity in step text (quantities belong in the ingredient list)")
        check_voice(rid, s, errs)
    # with_prev: the step runs straight after its first dependency (parts of one split step)
    by = {s["id"]: s for s in steps}
    for s in steps:
        if "with_prev" not in s:
            continue
        if not isinstance(s["with_prev"], bool):
            errs.append(f"{rid}/{s['id']}: with_prev must be true/false")
            continue
        if not s["with_prev"]:
            continue
        af = s.get("after") or []
        prev = by.get(af[0]) if af else None
        if prev is None:
            errs.append(f"{rid}/{s['id']}: with_prev needs after[0] = an existing step of this version (the previous part)")
        elif prev.get("phase") != s.get("phase") or bool(prev.get("overnight")) != bool(s.get("overnight")):
            errs.append(f"{rid}/{s['id']}: with_prev step and its previous part {af[0]} must share phase and overnight")
        elif prev.get("active", 0) == 0 and (prev.get("equip") or "").startswith("oven"):
            errs.append(f"{rid}/{s['id']}: with_prev cannot follow an oven preheat ({af[0]} runs just in time)")
    # phase order: serve steps may depend on batch steps, never the reverse
    ph = {s["id"]: s.get("phase") for s in steps}
    for s in steps:
        if s.get("phase") == "batch" and any(ph.get(d) == "serve" for d in s.get("after", [])):
            errs.append(f"{rid}/{s['id']}: batch step depends on a serve step")


def slot_texts(r):
    """(where, text) for every user-visible text of a recipe source: name, step text/end_text/checks, variant labels,
    variant step overrides, steps_for and add_steps (where = a readable location tag)."""
    yield "name", r.get("name", "")

    def step_fields(tag, s):
        for k in ("text", "end_text"):
            if s.get(k):
                yield f"{tag}.{k}", s[k]
        for n, c in enumerate(s.get("checks") or []):
            yield f"{tag}.check.{n}", c.get("text", "")
    for s in r.get("steps", []):
        yield from step_fields(f"s.{s['id']}", s)
    for v in r.get("variants", []):
        yield f"v.{v['id']}.label", v.get("label", "")
        for sid, o in v.get("steps", {}).items():
            yield from step_fields(f"v.{v['id']}.s.{sid}", o)
        for dv, ovs in v.get("steps_for", {}).items():
            for sid, o in ovs.items():
                yield from step_fields(f"v.{v['id']}.for.{dv}.s.{sid}", o)
        for s in v.get("add_steps", []):
            yield from step_fields(f"v.{v['id']}.add.{s['id']}", s)


def check_slots(rid, r, ING, errs):
    for where, t in slot_texts(r):
        for m in TOKEN.finditer(t or ""):
            i, form, lit = m.groups()
            if i not in ING:
                errs.append(f"{rid}/{where}: slot {m.group(0)} names an unknown ingredient")
            elif not ING[i].get("noun", {}).get("en", {}).get("sg"):
                errs.append(f"{rid}/{where}: slot {m.group(0)}: ingredient {i} has no noun.en.sg")
            elif lit is None and form and form not in ING[i]["noun"]["en"]:
                errs.append(f"{rid}/{where}: slot {m.group(0)}: {i} has no noun form '{form}'")
        if "{" in TOKEN.sub("", t or "") or "}" in TOKEN.sub("", t or ""):
            errs.append(f"{rid}/{where}: stray brace outside an {{ingredient}} slot")


def check_swaps(rid, r, ING, errs, warns):
    """Ingredient-linked steps: prep references, `by` keys, and every version under each OFFERED substitution
    (gluten-free swap with the recipe's gf_alt, each switch of preps.json switch_to, each switch + gluten-free)
    must resolve to valid steps; a prep step whose ingredient is swapped must find the substitute's template."""
    P = preps_table()
    T, MAP, SW = P.get("templates", {}), P.get("ing", {}), P.get("switch_to", {})
    for tid, t in T.items():
        for part, o in t.items():
            check_voice(f"preps/{tid}", dict(o, id=part), errs)
    for i, uses in MAP.items():
        for u, tid in uses.items():
            if tid not in T:
                errs.append(f"preps.json: ing {i}.{u} -> unknown template {tid}")
    ralt = r.get("gf_alt") or {}

    def gf_of(i):
        x = ING.get(i, {})
        if "gluten" not in x.get("flags", []):
            return i
        return ralt[i] if i in ralt else x.get("gf_alt")

    def check_by(tag, by):
        for k in by or {}:
            for alt in k.split("|"):
                a, _, b = alt.partition(":")
                if a not in ING or (b != "none" and b not in ING):
                    errs.append(f"{tag}: by key {k!r} names an unknown ingredient")
    base = {s["id"]: s for s in r.get("steps", [])}
    for s in r.get("steps", []):
        check_by(f"{rid}/{s['id']}", s.get("by"))
        pr = s.get("prep")
        if pr:
            if set(pr) - {"of", "use", "cool", "then", "boil", "own"}:
                errs.append(f"{rid}/{s['id']}: prep has unknown keys {sorted(set(pr) - {'of', 'use', 'cool', 'then', 'boil', 'own'})}")
            if pr.get("use") not in MAP.get(pr.get("of"), {}):
                errs.append(f"{rid}/{s['id']}: prep {pr.get('of')}.{pr.get('use')} has no template in preps.json")
            subs_offered = set(SW.get(pr["of"], {})) | {gf_of(pr["of"])}
            subs_offered |= {gf_of(y) for y in SW.get(pr["of"], {})}
            for y in sorted(x for x in subs_offered if x and x != pr["of"]):
                if pr.get("use") not in MAP.get(y, {}):
                    errs.append(f"{rid}/{s['id']}: offered substitute {y} of {pr['of']} has no '{pr.get('use')}' template in preps.json")
    for v in r.get("variants", []):
        for sid, o in list(v.get("steps", {}).items()) + [(sid, o) for ovs in v.get("steps_for", {}).values() for sid, o in ovs.items()]:
            check_by(f"{rid}/{v['id']}/{sid}", o.get("by"))
            b = (base.get(sid) or {}).get("by") or {}
            if "text" in o and "by" not in o and any("text" in x for x in b.values()):
                errs.append(f"{rid}/{v['id']}/{sid}: override rewrites the text of a step with per-substitution `by` texts: give it its own `by`")
    vs = r.get("variants", [])
    dv = [v for v in vs if v["type"] not in ADDON]
    combos = [None] + [v["id"] for v in vs] + [[d["id"], a["id"]] for a in vs if a["type"] in ADDON for d in dv
                                                  if not (a["type"] == "pork" and d["type"] in ("vegan", "vegetarian", "pescatarian"))]
    for c in combos:
        try:
            plain = resolve_full(r, c, ING=ING)
        except KeyError:
            continue
        modes = [] if r.get("gf_exclude") else [("gf", True, None)]
        for old in sorted(SW):
            if old in r.get("switch_exclude", []):
                continue
            if any(i == old for i, _ in plain["ings"]):
                for new in SW[old]:
                    modes += [(f"{old}>{new}", False, {old: new}), (f"{old}>{new}+gf", True, {old: new})]
        for tagm, gf, sw in modes:
            if gf and not sw and not any("gluten" in ING[i]["flags"] for i, _ in plain["ings"]):
                continue
            tag = f"{rid}/{'+'.join(c) if isinstance(c, list) else (c or 'default')} [{tagm}]"
            v = resolve_full(r, c, gluten_free=gf, switches=sw, ING=ING)
            check_steps(tag, v["steps"], errs)
            if sw and sw.get("egg") == "tofu":
                for s in v["steps"]:
                    for t in [s.get("text"), s.get("end_text")] + [k.get("text") for k in s.get("checks") or []]:
                        if t and re.search(r"(?:crack[^.!?]*egg|egg[^.!?]*crack)", t, re.I):
                            errs.append(f"{tag}/{s['id']}: egg->tofu switch leaves 'crack' egg text: {t!r}")
            for s in v["steps"]:
                for t in [s.get("text"), s.get("end_text")] + [k.get("text") for k in s.get("checks") or []]:
                    if t and ("{" in t or "}" in t):
                        errs.append(f"{tag}/{s['id']}: unrendered slot in {t!r}")
                if len(s.get("text", "")) > 200:
                    warns.append(f"{tag}/{s['id']}: step text is {len(s['text'])} characters (> 200)")


def check_file(path, ING, quiet=False):
    data = json.load(open(path, encoding="utf-8"))
    errs, warns, rows = [], [], []
    ING = dict(ING)
    for k, v in data.get("new_ingredients", {}).items():
        if k in ING and ING[k] != v:
            errs.append(f"new ingredient {k} already exists in ingredients.json (reuse it)")
        for f in ("name", "aisle", "kcal", "p", "c", "f", "fib", "flags"):
            if f not in v:
                errs.append(f"new ingredient {k}: missing {f}")
        ING[k] = dict(v, gf_alt=v.get("gf_alt"))
    seen = set()
    for r in data["recipes"]:
        rid = r.get("id", "?")
        if rid in seen:
            errs.append(f"{rid}: duplicate recipe id")
        seen.add(rid)
        for k, allowed in (("slot", SLOTS), ("season", SEASONS), ("batch", BATCH)):
            if r.get(k) not in allowed:
                errs.append(f"{rid}: bad {k} {r.get(k)}")
        if r.get("batch") != "fresh" and not r.get("keeps_days"):
            errs.append(f"{rid}: batch recipe needs keeps_days")
        if r.get("slot") == "dinner" and "spicy" in r.get("flags", []):
            errs.append(f"{rid}: dinners must be mild (no 'spicy' flag); move it to lunch or add a mild default")
        for i, g in r.get("ingredients", []):
            if i not in ING:
                errs.append(f"{rid}: unknown ingredient {i}")
        check_slots(rid, r, ING, errs)
        check_swaps(rid, r, ING, errs, warns)
        vids = [None] + [v["id"] for v in r.get("variants", [])]
        for v in r.get("variants", []):
            if v.get("type") not in VTYPES:
                errs.append(f"{rid}/{v['id']}: bad variant type {v.get('type')}")
            base = {s["id"]: s for s in r.get("steps", [])}
            ovsets = [(v["id"], v.get("steps", {}))] + [(f"{v['id']}/for {k}", o) for k, o in v.get("steps_for", {}).items()]
            for tagv, ovset in ovsets:
                for sid, ov in ovset.items():   # rewritten text needs its own spoken end
                    p = ov.get("passive", base.get(sid, {}).get("passive", 0))
                    if "text" in ov and p > 0 and not base.get(sid, {}).get("overnight") and "end_text" not in ov:
                        errs.append(f"{rid}/{tagv}/{sid}: override rewrites the text but has no end_text of its own")
            if v.get("steps_for") and v.get("type") not in ADDON:
                errs.append(f"{rid}/{v['id']}: steps_for is only for add-on variants ({', '.join(ADDON)})")
            for k, o in v.get("steps_for", {}).items():
                kv = next((x for x in r.get("variants", []) if x["id"] == k), None)
                if kv is None or kv.get("type") in ADDON:
                    errs.append(f"{rid}/{v['id']}: steps_for key {k} is not a diet variant of this recipe")
                    continue
                known = set(base) | {s["id"] for s in kv.get("add_steps", [])}
                for sid in o:
                    if sid not in known:
                        errs.append(f"{rid}/{v['id']}: steps_for {k} overrides unknown step {sid}")
        diets_avail = set()
        for vid in vids:
            tag = f"{rid}/{vid or 'default'}"
            try:
                ings, steps = resolve(r, vid)
            except KeyError as e:
                errs.append(str(e)); continue
            unknown = [i for i, _ in ings if i not in ING]
            if unknown:
                errs.append(f"{tag}: unknown ingredients {unknown}"); continue
            check_steps(tag, steps, errs)
            for s in steps:
                if len(s.get("text", "")) > 200:
                    warns.append(f"{tag}/{s['id']}: step text is {len(s['text'])} characters (> 200): split it for voice mode")
            m = macros(ings, ING)
            d, fl = diet_of(ings, ING)
            v = next((v for v in r.get("variants", []) if v["id"] == vid), {})
            vt = v.get("type")
            if vt in ("vegan", "vegetarian", "pescatarian") and FORBID[vt] & fl:
                errs.append(f"{tag}: variant type {vt} but contains {sorted(FORBID[vt] & fl)}")
            diets_avail.add(d)
            (lo, hi), pmin = TARGET[r["slot"]]
            if not (lo <= m["kcal"] <= hi):
                errs.append(f"{tag}: {m['kcal']} kcal outside {lo}-{hi}")
            if m["p"] < pmin:
                errs.append(f"{tag}: protein {m['p']} g < {pmin}")
            veggie = d in ("vegan", "vegetarian")   # fat/fibre limits apply to vegetarian versions only
            if veggie and m["f"] > FAT_MAX[r["slot"]]:
                warns.append(f"{tag}: fat {m['f']} g > {FAT_MAX[r['slot']]}")
            if veggie and r["slot"] in ("lunch", "dinner") and m["fib"] < 6:
                warns.append(f"{tag}: fibre {m['fib']} g < 6")
            gl = [i for i, _ in ings if "gluten" in ING[i]["flags"] and not ING[i].get("gf_alt")]
            if gl:
                errs.append(f"{tag}: gluten ingredient without gf_alt {gl}")
            try:
                bs = [s for s in steps if s.get("phase") == "batch"]
                ss = [s for s in steps if s.get("phase") == "serve"]
                tb, _ = phase_minutes(steps, "batch")
                tv, _ = phase_minutes(steps, "serve")
                for s in steps:
                    if s.get("overnight") and s.get("passive", 0) < 240:
                        warns.append(f"{tag}/{s['id']}: overnight step with only {s.get('passive')} min passive")
                    if not s.get("overnight") and s.get("passive", 0) >= 360:
                        errs.append(f"{tag}/{s['id']}: {s['passive']} min background step must be marked overnight")
                serve_active = sum(s.get("active", 0) for s in ss if not s.get("overnight"))
                if r.get("batch") in ("full", "partial") and not bs:
                    errs.append(f"{tag}: batch={r['batch']} but no batch-phase steps")
                if r.get("batch") == "fresh" and bs:
                    errs.append(f"{tag}: fresh recipe has batch-phase steps")
                if serve_active > SERVE_ACTIVE_MAX[r["batch"]]:
                    errs.append(f"{tag}: {serve_active} hands-on min at meal time > {SERVE_ACTIVE_MAX[r['batch']]} for batch={r['batch']}")
                if not ss:
                    errs.append(f"{tag}: no serve-phase step")
            except RuntimeError as e:
                errs.append(f"{tag}: {e}"); tb = tv = 0
            if vid is None:
                rows.append((rid, r["slot"][0].upper(), r["season"][:3], d, m["kcal"], m["p"], m["f"], m["fib"], round(tb), round(tv)))
        # combinations: every add-on (spice/alcohol/other; pork only on meat versions) on top of every diet variant
        vs = r.get("variants", [])
        diet_v = [v for v in vs if v["type"] not in ADDON]
        for a in [v for v in vs if v["type"] in ADDON]:
            for dv in diet_v:
                if a["type"] == "pork" and dv["type"] in ("vegan", "vegetarian", "pescatarian"):
                    continue
                tag = f"{rid}/{dv['id']}+{a['id']}"
                try:
                    ci, cs = resolve(r, [dv["id"], a["id"]])
                except KeyError:
                    continue   # add-on targets an ingredient the diet variant removed: not offered together
                clash = (set(a.get("steps", {})) & set(dv.get("steps", {}))) - set(a.get("steps_for", {}).get(dv["id"], {}))
                for sid in sorted(clash):
                    errs.append(f"{tag}/{sid}: add-on and diet variant both override this step; write the combined "
                                f"text in {a['id']}.steps_for.{dv['id']}.{sid} (otherwise the add-on text wins)")
                check_steps(tag, cs, errs)
                cm = macros(ci, ING)
                (lo, hi), pmin = TARGET[r["slot"]]
                if not (lo - 20 <= cm["kcal"] <= hi + 20) or cm["p"] < pmin - 2:
                    errs.append(f"{tag}: combination {cm['kcal']} kcal / {cm['p']} g protein out of range")
                dt = dv["type"]
                if dt in FORBID and FORBID[dt] & diet_of(ci, ING)[1]:
                    errs.append(f"{tag}: combination breaks {dt}")
        if "vegan" not in diets_avail and not r.get("diet_specific"):
            errs.append(f"{rid}: no vegan version (add a vegan variant or set diet_specific)")
    # coverage: per season, vegan-capable lunches/dinners >= 6 each, breakfasts>=2, snacks>=2
    for season in ("winter", "summer"):
        for slot, need in (("lunch", 6), ("dinner", 6), ("breakfast", 2), ("snack", 2)):
            n = sum(1 for r in data["recipes"] if r.get("season") in ("all", season)
                    and (r.get("slot") == slot or slot in r.get("also_slots", []))
                    and not r.get("diet_specific"))
            if n < need:
                errs.append(f"coverage {season} {slot}: {n} < {need}")
    if not quiet:
        print(f"{'recipe':34} sl sea diet         kcal    P     F   fib  batch serve")
        for x in rows:
            print(f"{x[0]:34} {x[1]:2} {x[2]:3} {x[3]:11} {x[4]:6} {x[5]:5} {x[6]:5} {x[7]:5} {x[8]:5} {x[9]:5}")
        for w in warns:
            print("WARN ", w)
        for e in errs:
            print("ERROR", e)
        print(f"{os.path.basename(path)}: {len(data['recipes'])} recipes, {len(errs)} errors, {len(warns)} warnings")
    return data, errs, warns


# ------------------------------------------------------------------ database
SCHEMA = """
CREATE TABLE cuisine(id TEXT PRIMARY KEY, name TEXT);
CREATE TABLE ingredient(id TEXT PRIMARY KEY, name TEXT, aisle TEXT, kcal REAL, protein REAL, carbs REAL, fat REAL,
  fibre REAL, gf_alt TEXT);
CREATE TABLE ingredient_flag(ingredient_id TEXT, flag TEXT, PRIMARY KEY(ingredient_id, flag));
CREATE TABLE recipe(id TEXT PRIMARY KEY, cuisine_id TEXT, name TEXT, description TEXT, slot TEXT, season TEXT,
  batch TEXT, keeps_days INTEGER, freezes INTEGER, cook_servings INTEGER, default_diet TEXT, diet_specific TEXT,
  taste_flags TEXT, note TEXT);
CREATE TABLE recipe_ingredient(recipe_id TEXT, ingredient_id TEXT, grams REAL, pos INTEGER);
CREATE TABLE step(recipe_id TEXT, step_id TEXT, pos INTEGER, phase TEXT, text TEXT, active_min REAL, passive_min REAL,
  equip TEXT, overnight INTEGER, PRIMARY KEY(recipe_id, step_id));
CREATE TABLE step_dep(recipe_id TEXT, step_id TEXT, after_step_id TEXT);
CREATE TABLE variant(recipe_id TEXT, id TEXT, type TEXT, label TEXT, diet TEXT, spec_json TEXT, PRIMARY KEY(recipe_id, id));
CREATE TABLE recipe_macro(recipe_id TEXT, variant_id TEXT, kcal REAL, protein REAL, carbs REAL, fat REAL, fibre REAL,
  batch_min REAL, serve_min REAL);
"""


def build():
    ING = load_ing()
    all_errs = 0
    datas = []
    for f in cuisine_files():
        d, errs, _ = check_file(f, ING, quiet=True)
        print(f"{os.path.basename(f)}: {len(d['recipes'])} recipes, {len(errs)} errors")
        all_errs += len(errs)
        datas.append(d)
    if all_errs:
        print("not writing the DB: fix the errors first (--check-all for details)")
        return 1
    db = os.path.join(ROOT, "data", "recipes.db")
    if os.path.exists(db):
        os.remove(db)
    con = sqlite3.connect(db)
    con.executescript(SCHEMA)
    ING2 = dict(ING)
    for d in datas:
        ING2.update(d.get("new_ingredients", {}))
    for k, v in ING2.items():
        con.execute("INSERT INTO ingredient VALUES(?,?,?,?,?,?,?,?,?)",
                    (k, v["name"], v["aisle"], v["kcal"], v["p"], v["c"], v["f"], v["fib"], v.get("gf_alt")))
        for fl in v["flags"]:
            con.execute("INSERT INTO ingredient_flag VALUES(?,?)", (k, fl))
    for d in datas:
        con.execute("INSERT INTO cuisine VALUES(?,?)", (d["cuisine"], d.get("name", d["cuisine"])))
        for r in d["recipes"]:
            ings, steps = resolve(r)   # default version, slots rendered (raw templates stay in variant spec_json)
            con.execute("INSERT INTO recipe VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (r["id"], d["cuisine"], fill_slots(r["name"], {}), r.get("desc", ""), r["slot"], r["season"], r["batch"],
                         r.get("keeps_days"), int(bool(r.get("freezes"))), r.get("cook_servings", 1),
                         diet_of(ings, ING2)[0], r.get("diet_specific"), ",".join(r.get("flags", [])), r.get("note")))
            for n, (i, g) in enumerate(r["ingredients"]):
                con.execute("INSERT INTO recipe_ingredient VALUES(?,?,?,?)", (r["id"], i, g, n))
            for n, s in enumerate(steps):
                con.execute("INSERT INTO step VALUES(?,?,?,?,?,?,?,?,?)", (r["id"], s["id"], n, s["phase"], s["text"],
                            s["active"], s["passive"], s.get("equip"), int(bool(s.get("overnight")))))
                for a in s.get("after", []):
                    con.execute("INSERT INTO step_dep VALUES(?,?,?)", (r["id"], s["id"], a))
            for vid in [None] + [v["id"] for v in r.get("variants", [])]:
                vi, vs = resolve(r, vid)
                m = macros(vi, ING2)
                tb, _ = phase_minutes(vs, "batch")
                tv, _ = phase_minutes(vs, "serve")
                con.execute("INSERT INTO recipe_macro VALUES(?,?,?,?,?,?,?,?,?)",
                            (r["id"], vid or "default", m["kcal"], m["p"], m["c"], m["f"], m["fib"], tb, tv))
                if vid:
                    v = next(v for v in r["variants"] if v["id"] == vid)
                    con.execute("INSERT INTO variant VALUES(?,?,?,?,?,?)", (r["id"], vid, v["type"], fill_slots(v.get("label", ""), {}),
                                diet_of(vi, ING2)[0], json.dumps(v, ensure_ascii=False)))
    con.commit()
    n = con.execute("SELECT count(*) FROM recipe").fetchone()[0]
    print(f"wrote {db}: {n} recipes")
    return 0


def show(rid, vid=None, gluten_free=False):
    ING = load_ing()
    for f in cuisine_files():
        d = json.load(open(f, encoding="utf-8"))
        ING.update(d.get("new_ingredients", {}))
        for r in d["recipes"]:
            if r["id"] == rid:
                full = resolve_full(r, vid, gluten_free=gluten_free)
                ings, steps = full["ings"], full["steps"]
                print(full["name"], f"[{vid or 'default'}{' gluten-free' if gluten_free else ''}]", macros(ings, ING))
                for i, g in ings:
                    print(f"  {g:>6} g  {ING[i]['name']}")
                for ph in PHASES:
                    eve, main = split_phase(steps, ph)
                    for label, st in ((f"{ph}: the evening before", eve), (ph, main)):
                        if not st:
                            continue
                        sc, tot = schedule(st)
                        print(f" -- {label} ({tot:.0f} min)")
                        for o, line in zip(sc, render(sc)):
                            print(f"  [{o['start']:>4.0f}-{o['end']:>4.0f}] {line}")
                return
    print("not found")


if __name__ == "__main__":
    a = sys.argv[1:]
    if a and a[0] == "--check":
        _, e, _ = check_file(a[1], load_ing())
        sys.exit(1 if e else 0)
    if a and a[0] == "--check-all":
        bad = 0
        for f in cuisine_files():
            bad += len(check_file(f, load_ing())[1])
        sys.exit(1 if bad else 0)
    if a and a[0] == "--build":
        sys.exit(build())
    if a and a[0] == "--show":
        gf = "--gf" in a
        a = [x for x in a if x != "--gf"]
        show(a[1], (a[2].split("+") if "+" in a[2] else a[2]) if len(a) > 2 else None, gluten_free=gf)
        sys.exit(0)
    print(__doc__)
