// My ingredients page: every ingredient switch offered by the database (preps.json switch_to, shipped
// in the snapshot's meta "preps"). Pick a target per source (or none); the selection lives in
// profile.switches and flows through the same save/auth path as the rest of the profile, so the
// generator, the Sunday guide, the recipe pages and the shopping list all read it.
import { app, boot, T, esc, $, $$, save, ingName } from "./core.js?v=beta";
import { generationKey } from "./profile.js?v=beta";
import { editCount } from "./plan.js?v=beta";

// Display-only presentation overrides (never touch the data layer): these are the labels/hints the
// task specifies; the ingredient names themselves come from the database via ingName().
const HINTS = { rice_vinegar: "v2.ing.hint.rice_vinegar", zaatar: "v2.ing.hint.zaatar" };

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
/** [x, y] = a/b reduced to the smallest whole numbers (a, b may be decimal, up to 1 dp). */
function reducedRatio(a, b) {
  const x = Math.round(a * 10), y = Math.round(b * 10), g = gcd(x, y);
  return [x / g, y / g];
}
/** The effect shown to the user: "X g <target> per Y g <source>" (+ " (protein-matched)"). */
function effectText(source, target, factor) {
  const sName = ingName(source), tName = ingName(target);
  const [x, y] = factor === "protein" ? reducedRatio(app.db.ing[source].p, app.db.ing[target].p) : reducedRatio(factor, 1);
  const base = T("v2.ing.effect", { x, y, target: tName, source: sName });
  return factor === "protein" ? base + " (" + T("v2.ing.protein_matched") + ")" : base;
}

function render(main, redraw) {
  const sw = app.db.preps.switch_to || {};
  const cur = (app.st.profile.switches) || {};
  const rows = Object.entries(sw).map(([source, targets]) => {
    const hint = HINTS[source] ? ` <span class="muted small">${esc(T(HINTS[source]))}</span>` : "";
    const opts = Object.entries(targets).map(([target, factor]) => {
      const on = cur[source] === target;
      return `<label class="switch"><input type="radio" name="sw:${esc(source)}" value="${esc(target)}" ${on ? "checked" : ""}>
        <span>${esc(ingName(target))}</span> <span class="muted small">· ${esc(effectText(source, target, factor))}</span></label>`;
    }).join("");
    return `<fieldset class="card isw"><legend>${esc(ingName(source))}${hint}</legend>
      <label class="switch"><input type="radio" name="sw:${esc(source)}" value="" ${cur[source] ? "" : "checked"}> <span>${esc(T("v2.ing.none"))}</span></label>${opts}</fieldset>`;
  }).join("");
  main.innerHTML = `<h1>${esc(T("v2.ing.title"))}</h1><p>${esc(T("v2.ing.intro"))}</p>
    <form id="ingf">${rows}<p class="actions"><button type="submit" class="tg on big">${esc(T("v2.ing.save"))}</button> <span id="pmsg" role="status" class="muted"></span></p></form>`;
  const f = $("#ingf");
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const switches = {};
    $$('input[name^="sw:"]:checked', f).forEach((r) => { if (r.value) switches[r.name.slice(3)] = r.value; });
    const next = { ...app.st.profile, switches };
    const changed = generationKey(next) !== generationKey(app.st.profile);
    const n = editCount(app.st.edits, "winter") + editCount(app.st.edits, "summer");
    if (changed && n && !confirm(T("v2.ing.confirm_reset", { n }))) return;
    app.st.profile = next;
    if (changed) { app.st.edits = {}; app.st.seeds = { winter: 1, summer: 1 }; }
    save();
    $("#pmsg").textContent = T("v2.ing.saved");
  });
}

boot("ingredients", render);
