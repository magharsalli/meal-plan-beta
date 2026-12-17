// CI: rebuilding the recipe database must not change the data, except the build timestamp
import fs from "fs";
const norm = (p) => {
  const d = JSON.parse(fs.readFileSync(p, "utf8"));
  delete d.built_at;
  return JSON.stringify(d);
};
const a = norm(process.argv[2]);
const b = norm(process.argv[3]);
if (a !== b) {
  console.error("data/recipes.json changed by a rebuild (other than built_at): the build is not deterministic");
  process.exit(1);
}
console.log("build is deterministic");