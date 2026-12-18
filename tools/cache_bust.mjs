// Deploy-time cache busting for the static site (GitHub Pages caches files ~10 min, so after a deploy a
// browser can mix new pages with old ES modules and break). Rewrites, in the root *.html files and in
// assets/**/*.js (not legacy/):
//   - relative module specifiers  from "./x.js" | import "../y.js" | import("./z.js") | new URL("./w.js", ...)
//   - <script src="....js"> and <link href="....css">
//   - fetch("data/....json") literals
// so every URL carries ?v=<version>. Every import of a module gets the same version, so modules are
// still shared (one instance each). Run it only on a deploy branch/worktree, never on the source branch:
//   node tools/cache_bust.mjs <version>        (e.g. the short commit hash)
import fs from "fs";
import path from "path";

const args = process.argv.slice(2);
const rootIdx = args.indexOf("--root");
const ROOT = rootIdx >= 0 && args[rootIdx + 1]
  ? path.resolve(args[rootIdx + 1])
  : path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const V = [...args].reverse().find((a) => !a.startsWith("--"));
if (!V || !/^[\w.-]+$/.test(V)) { console.error("usage: node tools/cache_bust.mjs <version>"); process.exit(1); }

const strip = (u) => u.replace(/\?v=[^"'`]*$/, "");
const tag = (u) => `${strip(u)}?v=${V}`;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (p.endsWith(".js")) out.push(p);
  }
  return out;
}

const files = [
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith(".html")).map((f) => path.join(ROOT, f)),
  ...walk(path.join(ROOT, "assets")),
];

let changed = 0, refs = 0;
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  let s = src;
  const rel = `(\\.{1,2}/[^"'\`?]+?\\.js)(\\?v=[^"'\`]*)?`;
  // static import/export ... from "./x.js"  and  import "./x.js"
  s = s.replace(new RegExp(`(\\bfrom\\s*|\\bimport\\s*)(["'])${rel}\\2`, "g"), (m, kw, q, u) => { refs++; return `${kw}${q}${tag(u)}${q}`; });
  // dynamic import("./x.js") and new URL("./x.js", import.meta.url)
  s = s.replace(new RegExp(`(\\bimport\\(\\s*|\\bnew URL\\(\\s*)(["'])${rel}\\2`, "g"), (m, kw, q, u) => { refs++; return `${kw}${q}${tag(u)}${q}`; });
  if (f.endsWith(".html")) {
    // root-relative imports inside inline module scripts ("./assets/...") are covered above;
    // script src / stylesheet href
    s = s.replace(/(<script\b[^>]*\bsrc=")([^"]+?\.js)(\?v=[^"]*)?"/g, (m, a, u) => { refs++; return `${a}${tag(u)}"`; });
    s = s.replace(/(<link\b[^>]*\bhref=")([^"]+?\.css)(\?v=[^"]*)?"/g, (m, a, u) => { refs++; return `${a}${tag(u)}"`; });
  }
  // fetch("data/....json") literals
  s = s.replace(/(\bfetch\(\s*)(["'])((?:\.\/)?data\/[^"'?]+\.json)(\?v=[^"']*)?\2/g, (m, a, q, u) => { refs++; return `${a}${q}${tag(u)}${q}`; });
  if (s !== src) { fs.writeFileSync(f, s); changed++; }
}
console.log(`cache_bust ${V}: ${refs} references in ${changed} files`);
