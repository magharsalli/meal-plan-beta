// Meal plan page: generated week + edits; drag-and-drop moves (pointer events, touch via the ⠿ handle),
// "move to…" keyboard fallback, dish selector (favourites first, fridge warnings), favourites, resets.
import * as E from "../engine/engine.js?v=e439de1";
import * as G from "../engine/generator.js?v=e439de1";
import { app, boot, T, esc, $, $$, save, recipeName, versionText, cuisineName, slotName, dayName, fmtN, nutrRow, FLAG_IC, link, seasonIcon } from "./core.js?v=e439de1";
import { currentWeek, usedPrefs, seedFor } from "./week.js?v=e439de1";
import { weekWarnings, cellStorage, editCount, moveTargets, SLOT_ORDER } from "./plan.js?v=e439de1";
import { toggleFavourite, weekKeyFor, effectiveTargets } from "./profile.js?v=e439de1";

const ST_IC = { fresh: "⚡", fridge: "🍲", freezer: "🧊", top_up: "🔁", warn: "⚠️" };
let ctx = null;   // {gen, week, prefs, season, weekKey}

function cellHtml(d, slot) {
  const { week, gen, prefs, warns } = ctx;
  const m = week[d][slot];
  if (!m) return `<td></td>`;
  const r = app.db.recipes[m.recipe];
  const key = G.editKey(d, slot);
  const edited = !!((app.st.edits[ctx.weekKey] || {})[key]);
  const g = gen.days[d][slot];
  const st = cellStorage(app.db, prefs, d, slot, m);
  const fl = [...E.tasteFlags(m.recipe, m.variants || [], { db: app.db })].map((f) => FLAG_IC[f] || "").join("");
  const w = warns.filter((x) => x.d === d && x.slot === slot);
  const fav = (app.st.profile.favourite_dishes || []).includes(m.recipe);
  const ver = versionText(m.recipe, m.variants);
  return `<td class="cell ${edited ? "swapped" : ""}" data-d="${d}" data-s="${slot}">
    <div class="dish" data-d="${d}" data-s="${slot}" tabindex="0" aria-label="${esc(recipeName(m.recipe, m.variants) + " — " + dayName(d) + ", " + slotName(slot))}">
      <span class="handle noprint" title="${esc(T("v2.plan.drag"))}" aria-hidden="true">⠿</span>
      <a href="${link("recipe.html", { id: m.recipe, v: (m.variants || []).join("+"), slot })}">${esc(recipeName(m.recipe, m.variants))}</a>
      <span class="ic" title="${esc(T("v2.store." + st))}">${ST_IC[st]}</span>${fl ? ` <span class="ic">${fl}</span>` : ""}
      ${ctx.P.cuisines.length !== 1 || !ctx.P.cuisines.includes(r.cuisine) ? `<span class="muted small">· ${esc(cuisineName(r.cuisine))}</span>` : ""}
      <div class="ver small muted">${esc(ver || T("v2.plan.default_version"))}</div>
      ${edited ? `<span class="wbadge">✎ ${esc(T("v2.plan.edited"))}</span>` : ""}
      ${w.map((x) => `<div class="rwarn" role="note">⚠️ ${esc(x.kind === "fridge" ? T("v2.warn.fridge", { days: x.days, keeps: x.keeps_days }) : T("v2.warn.spicy"))}</div>`).join("")}
    </div>
    <div class="cellctl noprint">
      <select class="wsel" data-d="${d}" data-s="${slot}" aria-label="${esc(T("v2.plan.swap") + " — " + dayName(d) + ", " + slotName(slot))}">
        <option value="" selected>⇄ ${esc(T("v2.plan.swap"))}…</option></select>
      <button type="button" class="tg mini ${fav ? "on" : ""}" data-fav="${m.recipe}" aria-pressed="${fav}" title="${esc(T(fav ? "v2.fav.remove" : "v2.fav.add"))}">${fav ? "♥" : "♡"}</button>
      <button type="button" class="tg mini" data-move="${d}|${slot}" title="${esc(T("v2.plan.move_to"))}" aria-label="${esc(T("v2.plan.move_to"))}">⇅</button>
      ${edited ? `<button type="button" class="tg mini" data-reset="${d}|${slot}" title="${esc(T("v2.plan.reset_cell", { name: recipeName(g.recipe) }))}" aria-label="${esc(T("v2.plan.reset_cell", { name: recipeName(g.recipe) }))}">↩</button>` : ""}
    </div></td>`;
}

async function render(main, redraw) {
  main.innerHTML = `<h1>${esc(T("v2.plan.title"))} ${seasonIcon()}</h1><p class="muted" role="status">${esc(T("v2.plan.generating"))}</p>`;
  const season = app.season;
  const { gen, week, weekKey } = await currentWeek(season);
  if (!week) {
    main.innerHTML = `<h1>${esc(T("v2.plan.title"))} ${seasonIcon()}</h1><p class="warn">${esc(T("v2.plan.no_week"))}<br><small>${esc(gen.error || "")}</small></p>
      <p><a class="cta" href="profile.html">${esc(T("v2.nav.profile"))} →</a></p>`;
    return;
  }
  const prefs = usedPrefs(gen);
  const P = G.normalizePrefs(prefs);
  ctx = { gen, week, prefs, P, season, weekKey, warns: weekWarnings(app.db, prefs, week) };
  const nut = G.weekNutrition(app.db, prefs, week);
  const meals = SLOT_ORDER.filter((s) => P.meals.includes(s));
  const tg = effectiveTargets(prefs);
  const rep = G.weekReport(app.db, prefs, week);   // the week shown (with edits) against the max / target
  const nEd = editCount(app.st.edits, season);
  const rows = week.map((day, d) => {
    const n = nut.days[d], x = rep.days[d];
    const over = x.over > 0.05, short = x.short > 0.05;
    return `<tr><th scope="row">${esc(dayName(d))}${d === 0 ? ` <span class="pill">🍲 ${esc(T("v2.nav.batch"))}</span>` : ""}</th>
      ${meals.map((s) => cellHtml(d, s)).join("")}
      <td class="num"><b class="${over ? "bad" : ""}"${over ? ` title="${esc(T("v2.plan.day_over", { kcal: fmtN(x.over) }))}"` : ""}>${fmtN(n.kcal)}${over ? " ▲" : ""}</b><br><span class="muted ${short ? "bad" : ""}"${short ? ` title="${esc(T("v2.plan.day_short", { g: fmtN(x.short) }))}"` : ""}>${fmtN(n.p)} g P${short ? " ▼" : ""}</span></td></tr>`;
  }).join("");
  const limits = [tg.kcal_max != null ? T("v2.plan.max", { kcal: fmtN(tg.kcal_max) }) : "", tg.protein_target_g != null ? T("v2.plan.ptarget", { p: fmtN(tg.protein_target_g) }) : ""].filter(Boolean).join(" · ");
  const summary = [
    tg.kcal_max == null ? "" : rep.days_over ? T("v2.plan.sum_over", { n: rep.days_over, kcal: fmtN(rep.max_over) })
      : T("v2.plan.sum_under", { kcal: fmtN(rep.mean_gap ?? 0) }),
    tg.protein_target_g == null ? "" : rep.protein_short_days ? T("v2.plan.sum_short", { n: rep.protein_short_days, g: fmtN(rep.protein_short_total) })
      : T("v2.plan.sum_p_ok"),
  ].filter(Boolean);
  const chips = [...P.cuisines.map(cuisineName), T("v2.diet." + (P.diet === "omnivore" ? "none" : P.diet)),
    ...["gluten_free", "low_calorie", "high_protein", "mild_dinners", "slow_carbs"].filter((k) => P[k]).map((k) => T("v2.prof." + k))];
  main.innerHTML = `<h1>${esc(T("v2.plan.title"))} ${seasonIcon()}</h1>
    <p>${esc(T("v2.plan.intro"))}</p>
    <p class="muted small">${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join(" ")} <a href="profile.html">${esc(T("v2.plan.edit_profile"))}</a></p>
    ${app.st.onboarded ? "" : `<p class="note">${esc(T("v2.prof.sample"))} <a href="profile.html">${esc(T("v2.home.start"))} →</a></p>`}
    ${gen.over_max ? `<p class="note">${esc(T("v2.plan.gen_over", { kcal: fmtN(tg.kcal_max) }))}</p>` : ""}
    <div class="weeknav noprint">
      ${limits ? `<span class="muted">${esc(limits)}</span>` : ""}
      ${nEd ? `<button type="button" class="tg" id="resetWeek">↩ ${esc(T("v2.plan.reset_week"))} (${nEd})</button>` : ""}
      <button type="button" class="tg" id="regen">🎲 ${esc(T("v2.plan.regen"))}</button>
      <a class="tg" href="batch.html">🍲 ${esc(T("v2.nav.batch"))}</a> <a class="tg" href="shopping.html">🛒 ${esc(T("v2.nav.shopping"))}</a></div>
    <p class="legend">⠿ ${esc(T("v2.plan.drag_help"))}</p>
    <p class="legend">${Object.entries(ST_IC).map(([k, v]) => `${v} ${esc(T("v2.store." + k))}`).join(" · ")} · ♥ ${esc(T("v2.prof.favs"))}</p>
    <div class="tablewrap"><table class="plan v2plan"><thead><tr><th></th>${meals.map((s) => `<th>${esc(slotName(s))}</th>`).join("")}<th>${esc(T("n.kcal"))}</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <div id="mvbox" class="card mvbox" hidden></div>
    <p id="pmsg" role="status" class="muted"></p>
    ${ctx.warns.length ? `<h2>⚠️ ${esc(T("v2.plan.warnings"))}</h2><ul>${ctx.warns.map((w) => `<li>${esc(dayName(w.d))}, ${esc(slotName(w.slot))}: ${esc(recipeName(w.recipe))} — ${esc(w.kind === "fridge" ? T("v2.warn.fridge", { days: w.days, keeps: w.keeps_days }) : T("v2.warn.spicy"))}</li>`).join("")}</ul>` : ""}
    ${summary.length ? `<p class="muted small" id="wsum">${summary.map(esc).join("<br>")}</p>` : ""}
    <h2>${esc(T("plan.avg"))}</h2>${nutrRow(nut.avg)}`;
  bind(main, redraw);
}

function commit(edits, redraw, msg) {
  app.st.edits = edits;
  save();
  redraw().then(() => { const p = $("#pmsg"); if (p && msg) p.textContent = msg; });
}

function doMove(from, to, redraw) {
  try {
    const r = G.moveEdit(app.db, ctx.prefs, ctx.season, app.st.edits, ctx.weekKey, ctx.gen.days, from, to);
    commit(r.edits, redraw, T(r.mode === "swap" ? "v2.plan.moved_swap" : "v2.plan.moved_place"));
  } catch (e) { const p = $("#pmsg"); if (p) p.textContent = T("v2.plan.move_no"); }
}

function bind(main, redraw) {
  const { db } = app;
  // dish selector: filled on first use (swapCandidates for that cell)
  $$("select.wsel", main).forEach((sel) => {
    const fill = () => {
      if (sel.dataset.filled) return;
      sel.dataset.filled = "1";
      const d = +sel.dataset.d, slot = sel.dataset.s;
      const g = ctx.gen.days[d][slot], cur = ctx.week[d][slot];
      const cands = G.swapCandidates(db, ctx.prefs, ctx.week, d, slot, ctx.season);
      const opt = (c) => `<option value="${c.recipe}">${c.favourite ? "♥ " : ""}${esc(recipeName(c.recipe, c.variants))}${c.variants.length ? " (" + esc(versionText(c.recipe, c.variants)) + ")" : ""}${c.fridge_warning ? " ⚠️" : ""}${c.current ? " ✓" : ""}</option>`;
      const fav = cands.filter((c) => c.favourite), rest = cands.filter((c) => !c.favourite);
      sel.innerHTML = `<option value="" selected>⇄ ${esc(T("v2.plan.swap"))}…</option>`
        + (cur.recipe !== g.recipe ? `<option value="__reset">↩ ${esc(T("v2.plan.generated"))}: ${esc(recipeName(g.recipe))}</option>` : "")
        + (fav.length ? `<optgroup label="♥ ${esc(T("v2.prof.favs"))}">${fav.map(opt).join("")}</optgroup>` : "")
        + `<optgroup label="${esc(T("v2.plan.all_dishes"))}">${rest.map(opt).join("")}</optgroup>`;
    };
    sel.addEventListener("focus", fill);
    sel.addEventListener("pointerdown", fill);
    sel.addEventListener("change", () => {
      const d = +sel.dataset.d, slot = sel.dataset.s;
      if (!sel.value) return;
      if (sel.value === "__reset") return commit(G.resetEdit(app.st.edits, ctx.weekKey, d, slot), redraw);
      commit(G.setCell(db, ctx.prefs, ctx.season, app.st.edits, ctx.weekKey, ctx.gen.days, { day: d, slot }, sel.value), redraw);
    });
  });
  $$("[data-fav]", main).forEach((b) => b.addEventListener("click", () => {
    app.st.profile = toggleFavourite(app.st.profile, b.dataset.fav); save(); redraw();
  }));
  $$("[data-reset]", main).forEach((b) => b.addEventListener("click", () => {
    const [d, slot] = b.dataset.reset.split("|");
    commit(G.resetEdit(app.st.edits, ctx.weekKey, +d, slot), redraw);
  }));
  const rw = $("#resetWeek", main);
  if (rw) rw.addEventListener("click", () => { if (confirm(T("v2.plan.reset_week_confirm"))) commit(G.resetWeek(app.st.edits, ctx.weekKey), redraw); });
  $("#regen", main).addEventListener("click", () => {
    const n = editCount(app.st.edits, ctx.season);
    if (n && !confirm(T("v2.plan.regen_confirm", { n }))) return;
    app.st.seeds = { ...app.st.seeds, [ctx.season]: seedFor(ctx.season) + 1 };
    app.st.edits = G.resetWeek(app.st.edits, weekKeyFor(ctx.season));
    save(); redraw();
  });
  // keyboard / button fallback: "move to…"
  $$("[data-move]", main).forEach((b) => b.addEventListener("click", () => {
    const [d, slot] = b.dataset.move.split("|");
    const from = { day: +d, slot };
    const tg = moveTargets(db, ctx.prefs, ctx.season, ctx.week, from);
    const box = $("#mvbox");
    box.hidden = false;
    box.innerHTML = `<label>${esc(T("v2.plan.move_title", { name: recipeName(ctx.week[from.day][slot].recipe), day: dayName(from.day), slot: slotName(slot) }))}
      <select id="mvsel"><option value="">—</option>${tg.map((t) => `<option value="${t.day}|${t.slot}">${esc(dayName(t.day))}, ${esc(slotName(t.slot))}: ${esc(recipeName(ctx.week[t.day][t.slot].recipe))} (${esc(T("v2.plan.mode_" + t.mode))})</option>`).join("")}</select></label>
      <button type="button" class="tg on" id="mvgo">${esc(T("v2.plan.move_do"))}</button> <button type="button" class="tg" id="mvx">${esc(T("v2.cancel"))}</button>`;
    box.scrollIntoView({ block: "nearest" });
    $("#mvsel").focus();
    $("#mvx").onclick = () => { box.hidden = true; b.focus(); };
    $("#mvgo").onclick = () => { const v = $("#mvsel").value; if (!v) return; const [td, ts] = v.split("|"); doMove(from, { day: +td, slot: ts }, redraw); };
  }));
  bindDrag(main, redraw);
}

// ------------------------------------------------------------------ drag and drop (pointer events)
function bindDrag(main, redraw) {
  if (main.dataset.dragBound) return;   // listeners live on <main>, which survives re-renders
  main.dataset.dragBound = "1";
  let drag = null;
  const clear = () => {
    if (!drag) return;
    if (drag.ghost) drag.ghost.remove();
    $$("td.cell", main).forEach((td) => td.classList.remove("drop-swap", "drop-place", "drop-over", "drag-src"));
    drag = null;
  };
  main.addEventListener("pointerdown", (e) => {
    const dish = e.target.closest(".dish");
    if (!dish || e.button > 0) return;
    const onHandle = !!e.target.closest(".handle");
    if (!onHandle && (e.pointerType !== "mouse" || e.target.closest("a,button,select"))) return;   // touch: handle only (page scroll stays)
    drag = { from: { day: +dish.dataset.d, slot: dish.dataset.s }, x: e.clientX, y: e.clientY, started: false, dish, id: e.pointerId };
    if (onHandle) e.preventDefault();
  });
  main.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.started = true;
      try { drag.dish.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      drag.targets = moveTargets(app.db, ctx.prefs, ctx.season, ctx.week, drag.from);
      drag.dish.closest("td").classList.add("drag-src");
      for (const t of drag.targets) { const td = main.querySelector(`td.cell[data-d="${t.day}"][data-s="${t.slot}"]`); if (td) td.classList.add("drop-" + t.mode); }
      const g = document.createElement("div");
      g.className = "dragghost"; g.textContent = drag.dish.querySelector("a").textContent;
      document.body.appendChild(g); drag.ghost = g;
    }
    e.preventDefault();
    drag.ghost.style.left = e.clientX + 8 + "px"; drag.ghost.style.top = e.clientY + 8 + "px";
    $$("td.drop-over", main).forEach((td) => td.classList.remove("drop-over"));
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const td = el && el.closest("td.cell");
    if (td && (td.classList.contains("drop-swap") || td.classList.contains("drop-place"))) td.classList.add("drop-over");
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.started) { drag = null; return; }
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const td = el && el.closest("td.cell");
    const from = drag.from;
    const ok = td && drag.targets.some((t) => t.day === +td.dataset.d && t.slot === td.dataset.s);
    clear();
    if (ok) doMove(from, { day: +td.dataset.d, slot: td.dataset.s }, redraw);
    else if (td) { const p = $("#pmsg"); if (p) p.textContent = T("v2.plan.move_no"); }
  };
  main.addEventListener("pointerup", end);
  main.addEventListener("pointercancel", () => clear());
  main.addEventListener("click", (e) => { if (e.target.closest(".handle")) e.preventDefault(); });
}

boot("plan", render);
