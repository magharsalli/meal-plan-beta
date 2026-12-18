"""Beta-only transforms, applied on the deploy worktree (branch `beta`), never on recipes-db.

    python tools/beta_transform.py <version>

- storage prefix 'mp.' -> 'mpb.' (same origin as the live site: the beta must not touch live data)
- noindex meta + 'BETA ·' title in every root/legacy HTML page, robots.txt Disallow
- then deploy-time cache busting (tools/cache_bust.mjs <version>)
"""
import glob
import os
import re
import subprocess
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SCRIPT_DIR)
args = [a for a in sys.argv[1:] if not a.startswith("--root")]
root_i = sys.argv.index("--root") if "--root" in sys.argv else None
if root_i is not None and root_i + 1 < len(sys.argv):
    ROOT = sys.argv[root_i + 1]
V = args[0] if args else "beta"


def rw(path, fn):
    with open(path, encoding="utf-8") as f:
        s = f.read()
    t = fn(s)
    if t != s:
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(t)
        return 1
    return 0


js = glob.glob(os.path.join(ROOT, "assets", "**", "*.js"), recursive=True) + glob.glob(os.path.join(ROOT, "legacy", "*.js"))
html = glob.glob(os.path.join(ROOT, "*.html")) + glob.glob(os.path.join(ROOT, "legacy", "*.html"))
n = sum(rw(p, lambda s: re.sub(r'(["\'`])mp\.', r"\1mpb.", s)) for p in js + html)


def page(s):
    if 'name="robots"' not in s:
        s = s.replace("<head>", '<head>\n<meta name="robots" content="noindex, nofollow">', 1)
    return re.sub(r"<title>(?!BETA)", "<title>BETA · ", s, count=1)


m = sum(rw(p, page) for p in html)
os.makedirs(ROOT, exist_ok=True)
with open(os.path.join(ROOT, "robots.txt"), "w") as f:
    f.write("User-agent: *\nDisallow: /\n")
store = open(os.path.join(ROOT, "assets", "v2", "store.js"), encoding="utf-8").read()
assert 'PREFIX = "mpb."' in store, "storage prefix not rewritten"
print(f"beta_transform: prefix in {n} files, {m} pages marked")
subprocess.run(["node", os.path.join(SCRIPT_DIR, "cache_bust.mjs"), "--root", ROOT, V], check=True)
