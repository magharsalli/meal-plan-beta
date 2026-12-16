// node tools/make_v2_pages.mjs — writes the thin HTML shells of the v2 pages (one module each).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const V = "1";   // cache-busting version of assets/v2/*.js and v2.css
const PAGES = { index: "home", profile: "profile", plan: "plan", recipes: "recipes", recipe: "recipe", batch: "batch", shopping: "shopping" };

for (const [file, page] of Object.entries(PAGES)) {
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Meal plan</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🌶️</text></svg>">
<link rel="stylesheet" href="assets/style.css?v=20">
<link rel="stylesheet" href="assets/v2/v2.css?v=${V}">
<script type="module" src="assets/v2/page-${page}.js?v=${V}"></script>
</head>
<body data-page="${page}">
<header id="hdr"></header>
<main id="main"><p>…</p></main>
<footer id="ftr"></footer>
<noscript><p>This site needs JavaScript.</p></noscript>
</body>
</html>
`;
  fs.writeFileSync(path.join(ROOT, file + ".html"), html);
}
// the live site's "My ingredients" page has no v2 equivalent yet: send old links to the profile page
fs.writeFileSync(path.join(ROOT, "ingredients.html"), `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=profile.html"><title>Meal plan</title></head>
<body><p><a href="profile.html">Profile</a></p></body></html>
`);
console.log("wrote", Object.keys(PAGES).map((f) => f + ".html").join(", "), "+ ingredients.html (redirect)");
