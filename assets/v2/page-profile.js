// Profile / onboarding page: preferences -> generator prefs; saving regenerates the week.
import { app, boot, T, esc, $, $$, save, recipeName, cuisineName, slotName, fmtN } from "./core.js?v=e439de1";
import { CUISINES, DIET_CHOICES, MEALS, KCAL_DEFAULT, PROTEIN_DEFAULT, KCAL_MAX_LIMIT, PROTEIN_RANGE, kcalFloor, kcalFloorParts, clampKcalInput, prefsFromForm, formFromPrefs, effectiveTargets, generationKey, toggleFavourite } from "./profile.js?v=e439de1";
import { editCount } from "./plan.js?v=e439de1";

function readForm(f) {
  const fd = new FormData(f);
  return {
    cuisines: fd.getAll("cuisines"), diet: fd.get("diet") || "none", extra_recipes: fd.getAll("extra"), meals: fd.getAll("meals"),
    gluten_free: fd.get("gluten_free"), low_calorie: fd.get("low_calorie"), high_protein: fd.get("high_protein"),
    pork: fd.get("pork"), alcohol: fd.get("alcohol"),
    mild_dinners: fd.get("mild_dinners"), slow_carbs: fd.get("slow_carbs"), protein_style: fd.get("protein_style"),
    kcal_max: fd.get("kcal_max"), protein_target_g: fd.get("protein_target_g"), eggs_per_week_max: fd.get("eggs_per_week_max"),
  };
}

/** "Every day at most 1,780 kcal … · Aim: 130 g protein a day" (or the "no maximum, no target" line). */
function targetsText(tg) {
  const parts = [];
  if (tg.kcal_max != null) parts.push(T("v2.prof.targets.kcal", { kcal: fmtN(tg.kcal_max) }));
  if (tg.protein_target_g != null) parts.push(T("v2.prof.targets.protein", { p: fmtN(tg.protein_target_g) }));
  return parts.length ? parts.join(" ") : T("v2.prof.targets.none");
}

/** "Minimum 1,450 kcal: breakfast 300 + lunch 500 + dinner 500 + snack 150 (...)" for the ticked meals. */
function floorText(meals) {
  const parts = kcalFloorParts(meals).map(([m, k]) => `${slotName(m).toLocaleLowerCase()} ${fmtN(k)}`).join(" + ");
  return T("v2.prof.kcal_floor", { kcal: fmtN(kcalFloor(meals)), parts });
}

function render(main, redraw) {
  const db = app.db, F = formFromPrefs(app.st.profile);
  const chk = (name, val, on, label) => `<label class="chipsel"><input type="checkbox" name="${name}" value="${esc(val)}" ${on ? "checked" : ""}> ${label}</label>`;
  const sw = (name, on) => `<label class="switch"><input type="checkbox" name="${name}" role="switch" ${on ? "checked" : ""}> <span>${esc(T("v2.prof." + name))}</span></label>
    <p class="muted small">${esc(T("v2.prof." + name + ".help"))}</p>`;
  const others = (sel) => db.list.filter((r) => sel.length && !sel.includes(r.cuisine));
  const extraList = (sel) => {
    const list = others(sel);
    if (!sel.length) return `<p class="muted">${esc(T("v2.prof.extra_all"))}</p>`;
    return CUISINES.filter((c) => !sel.includes(c)).map((c) => `<details class="xgroup"><summary>${esc(cuisineName(c))} (<span data-xcount="${c}">${list.filter((r) => r.cuisine === c && F.extra_recipes.includes(r.id)).length}</span>)</summary>
      <div class="xlist">${list.filter((r) => r.cuisine === c).map((r) => `<label><input type="checkbox" name="extra" value="${r.id}" ${F.extra_recipes.includes(r.id) ? "checked" : ""}> ${esc(recipeName(r.id))} <span class="muted small">· ${esc(slotName(r.slot))}${r.season !== "all" ? " · " + esc(T("season." + r.season)) : ""}</span></label>`).join("")}</div></details>`).join("");
  };
  const tg = effectiveTargets(app.st.profile);
  const favs = F.favourite_dishes.filter((id) => db.recipes[id]);
  main.innerHTML = `<h1>${esc(T("v2.prof.title"))}</h1><p>${esc(T("v2.prof.intro"))}</p>
    ${app.st.onboarded ? "" : `<p class="note">${esc(T("v2.prof.sample"))}</p>`}
    <form id="pf" class="pform">
      <fieldset class="card"><legend>${esc(T("v2.prof.cuisines"))}</legend><p class="muted small">${esc(T("v2.prof.cuisines.help"))}</p>
        <div class="chips">${CUISINES.map((c) => chk("cuisines", c, F.cuisines.includes(c), esc(cuisineName(c)))).join("")}</div></fieldset>
      <fieldset class="card"><legend>${esc(T("v2.prof.diet"))}</legend><p class="muted small">${esc(T("v2.prof.diet.help"))}</p>
        <div class="chips">${DIET_CHOICES.map((d) => `<label class="chipsel"><input type="radio" name="diet" value="${d}" ${F.diet === d ? "checked" : ""}> ${esc(T("v2.diet." + d))}</label>`).join("")}</div>
        <div class="chips">${chk("gluten_free", "on", F.gluten_free, esc(T("v2.prof.gluten_free")))}</div></fieldset>
      <fieldset class="card"><legend>${esc(T("v2.prof.taste"))}</legend>
        ${sw("pork", F.pork)}${sw("alcohol", F.alcohol)}${sw("mild_dinners", F.mild_dinners)}${sw("slow_carbs", F.slow_carbs)}
        <label class="row">${esc(T("v2.prof.protein_style"))} <select name="protein_style">
          <option value="classic" ${F.protein_style === "classic" ? "selected" : ""}>${esc(T("v2.prof.ps.classic"))}</option>
          <option value="high_protein" ${F.protein_style === "high_protein" ? "selected" : ""}>${esc(T("v2.prof.ps.high_protein"))}</option></select></label></fieldset>
      <fieldset class="card"><legend>${esc(T("v2.prof.meals"))}</legend>
        <div class="chips">${MEALS.map((m) => chk("meals", m, F.meals.includes(m), esc(slotName(m)))).join("")}</div>
        <div class="chips">${chk("low_calorie", "on", F.low_calorie, esc(T("v2.prof.low_calorie")))}${chk("high_protein", "on", F.high_protein, esc(T("v2.prof.high_protein")))}</div>
        <p class="muted small">${esc(T("v2.prof.low_calorie.help"))}</p>
        <p class="muted small">${esc(T("v2.prof.high_protein.help"))}</p>
        <details class="adv" ${F.kcal_max !== "" || F.protein_target_g !== "" || F.eggs_per_week_max !== "" ? "open" : ""}><summary>${esc(T("v2.prof.advanced"))}</summary>
          <p class="muted small">${esc(T("v2.prof.advanced.help"))}</p>
          <div class="nums">
            <label>${esc(T("v2.prof.kcal_max"))} <input type="number" name="kcal_max" min="${kcalFloor(F.meals)}" max="${KCAL_MAX_LIMIT}" step="10" value="${esc(F.kcal_max)}" placeholder="${KCAL_DEFAULT}" data-box="low_calorie" aria-describedby="kfloor"> <span class="muted small" id="kfloor">${esc(floorText(F.meals))}</span></label>
            <label>${esc(T("v2.prof.protein_target"))} <input type="number" name="protein_target_g" min="${PROTEIN_RANGE[0]}" max="${PROTEIN_RANGE[1]}" step="1" value="${esc(F.protein_target_g)}" placeholder="${PROTEIN_DEFAULT}" data-box="high_protein"></label>
            <label>${esc(T("v2.prof.eggs"))} <input type="number" name="eggs_per_week_max" min="0" max="40" step="1" value="${esc(F.eggs_per_week_max)}" placeholder="${esc(T("v2.prof.eggs.none"))}"></label>
          </div></details>
        <p class="muted small" id="tgt" role="status">${esc(targetsText(tg))}</p></fieldset>
      <fieldset class="card"><legend>${esc(T("v2.prof.extra"))}</legend><p class="muted small">${esc(T("v2.prof.extra.help"))}</p>
        <div id="extras">${extraList(F.cuisines)}</div></fieldset>
      <fieldset class="card"><legend>♥ ${esc(T("v2.prof.favs"))}</legend>
        ${favs.length ? `<ul class="favs">${favs.map((id) => `<li><a href="recipe.html?id=${id}">${esc(recipeName(id))}</a> <button type="button" class="tg" data-unfav="${id}" aria-label="${esc(T("v2.fav.remove"))}">✕</button></li>`).join("")}</ul>` : `<p class="muted">${esc(T("v2.prof.favs.none"))}</p>`}</fieldset>
      <p class="actions"><button type="submit" class="tg on big">${esc(T("v2.prof.save"))}</button> <span id="pmsg" role="status" class="muted"></span></p>
    </form>`;
  const f = $("#pf");
  // a number typed in an advanced field ticks its box; the summary line follows the form
  const showTargets = () => {
    let p = null;
    try { p = prefsFromForm(readForm(f)); } catch (err) { return; }
    $("#tgt").textContent = targetsText(effectiveTargets(p));
  };
  $$("input[data-box]", f).forEach((inp) => inp.addEventListener("input", () => {
    const box = f.querySelector(`input[name="${inp.dataset.box}"]`);
    if (box && inp.value !== "") box.checked = true;
    showTargets();
  }));
  $$('input[name="low_calorie"], input[name="high_protein"]', f).forEach((b) => b.addEventListener("change", showTargets));
  // calorie maximum: min = the floor of the ticked meals (live); a value below it shows the field as
  // invalid while typing, is raised to the floor when the field is left, and blocks saving
  const kIn = f.querySelector('input[name="kcal_max"]');
  const meals = () => new FormData(f).getAll("meals");
  const checkKcal = (fix) => {
    const c = clampKcalInput(kIn.value, meals());
    if (fix && c.value !== "" && String(c.value) !== kIn.value) kIn.value = String(c.value);
    kIn.setCustomValidity(!fix && c.below ? T("v2.prof.kcal_below", { kcal: fmtN(c.floor) }) : "");
    return c;
  };
  kIn.addEventListener("input", () => checkKcal(false));
  kIn.addEventListener("change", () => { checkKcal(true); showTargets(); });
  $$('input[name="meals"]', f).forEach((m) => m.addEventListener("change", () => {
    kIn.min = String(kcalFloor(meals()));
    $("#kfloor").textContent = floorText(meals());
    checkKcal(true);
    showTargets();
  }));
  // the extra-dish list follows the cuisine selection
  $$('input[name="cuisines"]', f).forEach((c) => c.addEventListener("change", () => {
    const keep = new FormData(f).getAll("extra");
    F.extra_recipes = keep;
    $("#extras").innerHTML = extraList(new FormData(f).getAll("cuisines"));
  }));
  // live count of ticked dishes per cuisine group
  $("#extras").addEventListener("change", (e) => {
    const g = e.target.closest && e.target.closest("details.xgroup");
    if (!g || e.target.name !== "extra") return;
    const n = g.querySelectorAll('input[name="extra"]:checked').length;
    const span = g.querySelector("[data-xcount]");
    if (span) span.textContent = String(n);
  });
  $$("[data-unfav]", f).forEach((b) => b.addEventListener("click", () => { app.st.profile = toggleFavourite(app.st.profile, b.dataset.unfav); save(); redraw(); }));
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const kc = clampKcalInput(kIn.value, meals());
    if (kc.below) {
      kIn.value = String(kc.value);
      $("#pmsg").textContent = T("v2.prof.kcal_below", { kcal: fmtN(kc.floor) });
      kIn.closest("details").open = true;
      kIn.focus();
      return;
    }
    let prefs;
    try { prefs = prefsFromForm(readForm(f), db, { favourite_dishes: app.st.profile.favourite_dishes }); }
    catch (err) { $("#pmsg").textContent = err.message; return; }
    if (!prefs.meals.length) { $("#pmsg").textContent = T("v2.prof.need_meal"); return; }
    const changed = generationKey(prefs) !== generationKey(app.st.profile);
    const n = editCount(app.st.edits, "winter") + editCount(app.st.edits, "summer");
    if (changed && n && !confirm(T("v2.prof.confirm_reset", { n }))) return;
    app.st.profile = prefs;
    if (changed) { app.st.edits = {}; app.st.seeds = { winter: 1, summer: 1 }; }
    app.st.onboarded = true;
    save();
    location.href = "plan.html";
  });
}

boot("profile", render);
