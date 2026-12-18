"""Publish the recipe database: validated JSON sources -> static snapshot (+ Supabase when configured).

  python tools/supabase_sync.py --snapshot     write data/recipes.json (the site's offline copy)
  python tools/supabase_sync.py --push         snapshot + replace all rows in Supabase (needs env vars)
  python tools/supabase_sync.py --ping         one read request (keeps the free project awake)

Env (read from the process or from C:/Users/Na/AppData/Local/hermes/.env):
  SUPABASE_URL                 https://<ref>.supabase.co
  SUPABASE_ANON_KEY            public read key (also embedded in the site)
  SUPABASE_SERVICE_ROLE_KEY    secret write key (never printed, never committed)
The schema (db/schema.sql) is applied once in the Supabase SQL editor.
"""
import json, os, sys, time, urllib.request, urllib.error

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import recipes_build as rb  # noqa: E402

ROOT = rb.ROOT
SNAP = os.path.join(ROOT, "data", "recipes.json")
ENV_FILE = os.path.join(os.path.expanduser("~"), "AppData", "Local", "hermes", ".env")


def env(k):
    if os.environ.get(k):
        return os.environ[k]
    if os.path.exists(ENV_FILE):
        for line in open(ENV_FILE, encoding="utf-8"):
            if line.strip().startswith(k + "="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return None


def load_all():
    ING = rb.load_ing()
    datas = []
    for f in rb.cuisine_files():
        d, errs, _ = rb.check_file(f, ING, quiet=True)
        if errs:
            raise SystemExit(f"{os.path.basename(f)} has {len(errs)} validator errors: fix them first")
        datas.append(d)
        ING.update({k: dict(v, gf_alt=v.get("gf_alt")) for k, v in d.get("new_ingredients", {}).items()})
    return ING, datas


def voice_texts(key, s):
    """English rows for a step's text, its end-of-wait sentence and its wait reminders."""
    out = []
    if s.get("text"):
        out.append(dict(key=key, lang="en", text=s["text"]))
    if s.get("end_text"):
        out.append(dict(key=f"{key}.end", lang="en", text=s["end_text"]))
    for n, c in enumerate(s.get("checks", [])):
        out.append(dict(key=f"{key}.check.{n}", lang="en", text=c["text"]))
    return out


def by_texts(key, s):
    """English rows for a step's per-substitution overrides: <key>.by.<a:b> (+ .end/.check.n) and added steps
    <key>.by.<a:b>.add.<id>."""
    out = []
    for k, o in (s.get("by") or {}).items():
        out += voice_texts(f"{key}.by.{k}", o)
        for a in o.get("add", []):
            out += voice_texts(f"{key}.by.{k}.add.{a['id']}", a)
    return out


def tables():
    ING, datas = load_all()
    T = {k: [] for k in ("cuisine", "ingredient", "recipe", "recipe_ingredient", "step", "variant", "recipe_macro", "text_i18n", "meta")}
    for k, v in ING.items():
        T["ingredient"].append(dict(id=k, name=v["name"], aisle=v["aisle"], kcal=v["kcal"], protein=v["p"], carbs=v["c"],
                                    fat=v["f"], fibre=v["fib"], flags=v["flags"], gf_alt=v.get("gf_alt")))
        T["text_i18n"].append(dict(key=f"i.{k}", lang="en", text=v["name"]))
        # sentence nouns for {ingredient} slots: i.<id>.n (singular / default form), i.<id>.n.<form> (pl, crumbs...)
        for lang, forms in (v.get("noun") or {}).items():
            for form, txt in forms.items():
                T["text_i18n"].append(dict(key=f"i.{k}.n" + ("" if form == "sg" else f".{form}"), lang=lang, text=txt))
    for d in datas:
        T["cuisine"].append(dict(id=d["cuisine"], name=d.get("name", d["cuisine"])))
        for r in d["recipes"]:
            ings, steps = rb.resolve(r)
            T["recipe"].append(dict(id=r["id"], cuisine_id=d["cuisine"], name=r["name"], description=r.get("desc", ""),
                                    slot=r["slot"], also_slots=r.get("also_slots", []), season=r["season"], batch=r["batch"],
                                    keeps_days=r.get("keeps_days"), freezes=bool(r.get("freezes")),
                                    cook_servings=r.get("cook_servings", 1), taste_flags=r.get("flags", []),
                                    diet_specific=r.get("diet_specific"), default_diet=rb.diet_of(ings, ING)[0], note=r.get("note"),
                                    swap={k: r[k] for k in ("gf_alt", "gf_exclude", "name_by", "switch_exclude") if k in r} or None))
            T["text_i18n"] += [dict(key=f"r.{r['id']}.name", lang="en", text=r["name"]),
                               dict(key=f"r.{r['id']}.desc", lang="en", text=r.get("desc", ""))]
            for k, t in (r.get("name_by") or {}).items():
                T["text_i18n"].append(dict(key=f"r.{r['id']}.name.by.{k}", lang="en", text=t))
            for n, (i, g) in enumerate(r["ingredients"]):
                T["recipe_ingredient"].append(dict(recipe_id=r["id"], pos=n, ingredient_id=i, grams=g))
            for n, s in enumerate(r["steps"]):
                T["step"].append(dict(recipe_id=r["id"], id=s["id"], pos=n, phase=s["phase"], text=s["text"],
                                      active_min=s["active"], passive_min=s["passive"], equip=s.get("equip"),
                                      overnight=bool(s.get("overnight")), after=s.get("after", []), with_prev=bool(s.get("with_prev")),
                                      end_text=s.get("end_text"), doneness=bool(s.get("doneness")),
                                      checks=s.get("checks", []), prep=s.get("prep"), by_sub=s.get("by")))
                T["text_i18n"] += voice_texts(f"r.{r['id']}.s.{s['id']}", s) + by_texts(f"r.{r['id']}.s.{s['id']}", s)
            for vid in [None] + [v["id"] for v in r.get("variants", [])]:
                vi, vs = rb.resolve(r, vid)
                m = rb.macros(vi, ING)
                tb, _ = rb.phase_minutes(vs, "batch")
                tv, _ = rb.phase_minutes(vs, "serve")
                T["recipe_macro"].append(dict(recipe_id=r["id"], variant_id=vid or "default", kcal=m["kcal"], protein=m["p"],
                                              carbs=m["c"], fat=m["f"], fibre=m["fib"], batch_min=tb, serve_min=tv))
                if vid:
                    v = next(v for v in r["variants"] if v["id"] == vid)
                    spec = {k: v[k] for k in ("replace", "add", "remove", "steps", "steps_for", "add_steps", "remove_steps", "label_by") if k in v}
                    T["variant"].append(dict(recipe_id=r["id"], id=vid, type=v["type"], label=v.get("label", ""),
                                             diet=rb.diet_of(vi, ING)[0], spec=spec))
                    T["text_i18n"].append(dict(key=f"r.{r['id']}.v.{vid}.label", lang="en", text=v.get("label", "")))
                    for k, t in (v.get("label_by") or {}).items():
                        T["text_i18n"].append(dict(key=f"r.{r['id']}.v.{vid}.label.by.{k}", lang="en", text=t))
                    for sid, o in v.get("steps", {}).items():
                        T["text_i18n"] += voice_texts(f"r.{r['id']}.v.{vid}.s.{sid}", o) + by_texts(f"r.{r['id']}.v.{vid}.s.{sid}", o)
                    for dv, ovs in v.get("steps_for", {}).items():   # add-on text combined with diet variant dv
                        for sid, o in ovs.items():
                            T["text_i18n"] += voice_texts(f"r.{r['id']}.v.{vid}.for.{dv}.s.{sid}", o) + by_texts(f"r.{r['id']}.v.{vid}.for.{dv}.s.{sid}", o)
                    for s in v.get("add_steps", []):
                        T["text_i18n"] += voice_texts(f"r.{r['id']}.v.{vid}.s.{s['id']}", s) + by_texts(f"r.{r['id']}.v.{vid}.s.{s['id']}", s)
    # ingredient prep templates (tools/recipes/preps.json): shipped whole as meta "preps"; texts as p.<template>.<part>
    P = rb.preps_table()
    for tid, t in P.get("templates", {}).items():
        for part, o in t.items():
            T["text_i18n"] += voice_texts(f"p.{tid}.{part}", o)
            if o.get("text_cool"):
                T["text_i18n"].append(dict(key=f"p.{tid}.{part}.cool", lang="en", text=o["text_cool"]))
    T["meta"].append(dict(key="preps", value=json.dumps(P, ensure_ascii=False, separators=(",", ":"))))
    # translations kept next to the sources: tools/recipes/i18n/<lang>.json  {key: text}
    for lang in ("fr", "ar"):
        p = os.path.join(rb.RDIR, "i18n", f"{lang}.json")
        if os.path.exists(p):
            for k, v in json.load(open(p, encoding="utf-8")).items():
                T["text_i18n"].append(dict(key=k, lang=lang, text=v))
    T["meta"].append(dict(key="built_at", value=time.strftime("%Y-%m-%dT%H:%M:%S")))
    return T


def snapshot(T=None):
    T = T or tables()
    json.dump(T, open(SNAP, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {SNAP}: " + ", ".join(f"{k} {len(v)}" for k, v in T.items()))
    return T


def rest(method, path, body=None, key=None):
    url = (env("SUPABASE_URL") or "").rstrip("/") + "/rest/v1/" + path
    key = key or env("SUPABASE_SERVICE_ROLE_KEY") or ""
    req = urllib.request.Request(url, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json",
                                          "Prefer": "return=minimal"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{method} {path}: HTTP {e.code} {e.read()[:300]!r}")


ORDER = ["cuisine", "ingredient", "recipe", "recipe_ingredient", "step", "variant", "recipe_macro", "text_i18n", "meta"]
DELETE_FILTER = {"cuisine": "id=not.is.null", "ingredient": "id=not.is.null", "recipe": "id=not.is.null",
                 "recipe_ingredient": "recipe_id=not.is.null", "step": "recipe_id=not.is.null", "variant": "recipe_id=not.is.null",
                 "recipe_macro": "recipe_id=not.is.null", "text_i18n": "key=not.is.null", "meta": "key=not.is.null"}


def push():
    if not (env("SUPABASE_URL") and env("SUPABASE_SERVICE_ROLE_KEY")):
        raise SystemExit("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing (see the docstring)")
    T = snapshot()
    for t in reversed(ORDER):
        rest("DELETE", f"{t}?{DELETE_FILTER[t]}")
    for t in ORDER:
        rows = T[t]
        if t == "ingredient":   # gf_alt references other ingredients: insert without, then patch
            rows = [dict(r, gf_alt=None) for r in rows]
        for i in range(0, len(rows), 500):
            rest("POST", t, rows[i:i + 500])
        if t == "ingredient":
            for r in T[t]:
                if r["gf_alt"]:
                    rest("PATCH", f"ingredient?id=eq.{r['id']}", {"gf_alt": r["gf_alt"]})
        print(f"pushed {t}: {len(T[t])}")


def ping():
    code, body = rest("GET", "meta?select=key,value", key=env("SUPABASE_ANON_KEY"))
    print("ping", code, body[:120])


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["--snapshot"]:
        snapshot()
    elif a[:1] == ["--push"]:
        push()
    elif a[:1] == ["--ping"]:
        ping()
    else:
        print(__doc__)
