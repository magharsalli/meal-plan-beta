// node tools/make_v2_data.mjs
// Writes the two small static files the v2 site reads besides data/recipes.json and data/prices.json:
//   data/default_profile.json  first-visit profile = test_ayoub (preferences + favourites + edits)
//   data/units.json            piece / cup-spoon measures per ingredient (from the live site's tables)
// Re-run after `node tests/engine.test.mjs --update-ayoub` (tests/v2.test.mjs checks they match).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

export function defaultProfileFrom(user) {
  const prefs = { ...user.preferences };
  delete prefs._doc;
  return {
    _doc: "First-visit profile of the v2 site = tools/recipes/test_users/test_ayoub.json (written by tools/make_v2_data.mjs).",
    preferences: prefs,
    edits: user.edits || {},
    seeds: { winter: user.seed ?? 1, summer: user.seed ?? 1 },
  };
}

export function unitsFrom(site) {
  return { _doc: "pieces: [grams per piece, allowed fractions]; measures: [grams per cup, grams per tbsp] (from data/site.json).",
    pieces: site.pieces || {}, measures: site.measures || {} };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out1 = defaultProfileFrom(rd("tools/recipes/test_users/test_ayoub.json"));
  fs.writeFileSync(path.join(ROOT, "data/default_profile.json"), JSON.stringify(out1, null, 1) + "\n");
  if (fs.existsSync(path.join(ROOT, "data/site.json"))) {
    fs.writeFileSync(path.join(ROOT, "data/units.json"), JSON.stringify(unitsFrom(rd("data/site.json")), null, 1) + "\n");
  }
  console.log("wrote data/default_profile.json, data/units.json");
}
