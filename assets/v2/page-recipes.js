// Recipes browser: all recipes of the database, filterable by cuisine, slot, season, text and
// compatibility with the profile (a version exists for the user's diet and restrictions).
import * as E from "../engine/engine.js?v=e439de1";
import { app, boot, T, esc, $, $$, recipeName, recipeDesc, versionText, cuisineName, slotName, fmtN, FLAG_IC, link } from "./core.js?v=e439de1";
import { CUISINES } from "./profile.js?v=e439de1";
import { store } from "./store.js?v=e439de1";
import { filterRecipes } from "./recipe-logic.js?v=e439de1";

function render(main, redraw) {
  const f = { cuisine: "all", slot: "all", season: app.season, compat: true, q: "", ...(store.get("recipeFilter", null) || {}) };
  const opts = (name, vals, label) => `<label>${esc(T("v2.recs." + name))} <select data-f="${name}">${vals.map((v) => `<option value="${v}" ${f[name] === v ? "selected" : ""}>${esc(label(v))}</option>`).join("")}</select></label>`;
  const rows = filterRecipes(app.db, app.st.profile, f, (r) => recipeName(r.id));
  const fav = new Set(app.st.profile.favourite_dishes || []);
  main.innerHTML = `<h1>${esc(T("v2.recs.title"))}</h1><p>${esc(T("v2.recs.intro", { n: app.db.list.length }))}</p>
    <div class="filters card noprint">
      ${opts("cuisine", ["all", ...CUISINES], (v) => (v === "all" ? T("v2.recs.all") : cuisineName(v)))}
      ${opts("slot", ["all", "breakfast", "lunch", "snack", "dinner"], (v) => (v === "all" ? T("v2.recs.all") : slotName(v)))}
      ${opts("season", ["all", "winter", "summer"], (v) => (v === "all" ? T("v2.recs.all") : T("season." + v)))}
      <label class="switch"><input type="checkbox" data-f="compat" ${f.compat ? "checked" : ""}> <span>${esc(T("v2.recs.compat"))}</span></label>
      <label>${esc(T("v2.recs.search"))} <input type="search" data-f="q" value="${esc(f.q)}"></label></div>
    <p class="muted" role="status">${esc(T("v2.recs.count", { n: rows.length }))}</p>
    <div class="grid">${rows.map(({ r, v }) => {
      const m = v ? v.macros : E.macros(r.ingredients, { db: app.db });
      const fl = [...(v ? v.flags : new Set(r.flags))].map((x) => FLAG_IC[x] || "").join("");
      return `<a class="rcard ${v ? "" : "incompat"}" href="${link("recipe.html", v ? { id: r.id, v: v.variants.join("+") || "-" } : { id: r.id })}">
        <h3>${fav.has(r.id) ? "♥ " : ""}${esc(recipeName(r.id))} ${fl}</h3><p>${esc(recipeDesc(r.id))}</p>
        <p class="muted small">${esc(cuisineName(r.cuisine))} · ${esc(slotName(r.slot))} · ${esc(r.season === "all" ? T("v2.rec.all_year") : T("season." + r.season))}</p>
        <p class="muted small">${v ? `${esc(versionText(r.id, v.variants) || T("v2.rec.default"))} · ` : `${esc(T("v2.rec.not_for_you"))} · `}${fmtN(m.kcal)} ${esc(T("n.kcal"))} · ${fmtN(m.p)} g ${esc(T("n.protein"))}</p></a>`;
    }).join("")}</div>`;
  $$("[data-f]", main).forEach((el) => el.addEventListener(el.type === "search" ? "input" : "change", () => {
    const nf = { ...f, [el.dataset.f]: el.type === "checkbox" ? el.checked : el.value };
    store.set("recipeFilter", nf);
    if (el.type === "search") { clearTimeout(render.t); render.t = setTimeout(() => redraw().then(() => { const s = $('[data-f="q"]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }), 250); }
    else redraw();
  }));
}

if (globalThis.document) boot("recipes", render);
