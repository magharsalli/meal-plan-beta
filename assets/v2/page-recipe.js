// Recipe page from the database: version picker (diet variants + add-ons + gluten-free), servings,
// scaled ingredients, scheduled batch / meal-time steps ("Meanwhile"), macros, favourite, voice cooking.
import * as E from "../engine/engine.js?v=beta";
import { app, boot, T, esc, $, $$, save, recipeName, recipeDesc, variantLabel, ingName, stepText, cuisineName, slotName,
  fmtN, fmtQty, pcBadge, nutrRow, FLAG_IC, link } from "./core.js?v=beta";
import { phrase, recipeSession } from "../engine/cooking.js?v=beta";
import { openCook, isCooking, savedSession, discardSession, cookLabel } from "./cook-view.js?v=beta";
import { toggleFavourite } from "./profile.js?v=beta";
import { store } from "./store.js?v=beta";
import { versionChoices, parseVersion, recipeView } from "./recipe-logic.js?v=beta";

// version box: collapsed unless the user opens it or changes the version on this page (kept across redraws)
let pickOpen = null;

function render(main, redraw) {
  if (isCooking()) return;          // the voice cooking view owns <main> until its Stop button
  const db = app.db;
  const qs = new URLSearchParams(location.search);   // fresh each redraw (setQ rewrites the URL)
  const r = db.recipes[qs.get("id")];
  if (!r) { main.innerHTML = `<p><a href="recipes.html">← ${esc(T("v2.rec.back"))}</a></p><p class="warn">${esc(T("v2.rec.unknown"))}</p>`; return; }
  const prefs = app.st.profile;
  const slot = qs.get("slot") || r.slot;
  const ch = versionChoices(db, r);
  const sel = parseVersion(db, r, qs, prefs, slot, app.season);
  const view = recipeView(db, r, sel);
  const servings = Math.max(1, Math.min(24, Number(qs.get("n")) || r.cook_servings || 1));
  const fav = (prefs.favourite_dishes || []).includes(r.id);
  const setQ = (patch) => {
    const u = new URL(location.href);
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === "") u.searchParams.delete(k); else u.searchParams.set(k, v); }
    if (!("n" in patch)) pickOpen = true;   // a version change keeps the box open; servings don't
    history.replaceState(null, "", u); redraw();
  };
  const vstr = sel.variants.join("+");
  // "I batch-cooked on Sunday" (stored, default on, as on the old site): on = meal-time steps only,
  // off = from scratch (Sunday steps + meal-time steps as one schedule, storage steps dropped)
  const hasBatch = !!view.phases.batch;
  const batched = hasBatch ? store.get("batch", true) !== false : false;
  const shownPhase = !hasBatch ? "serve" : batched ? "serve" : "scratch";
  const ing = view.ingredients.map(([i, g]) => `<li><span class="q">${fmtQty(i, g * servings)}</span> ${esc(ingName(i))}${pcBadge(i, g * servings)}</li>`).join("");
  const phaseHtml = (ph, withVoice = true) => {
    const p = view.phases[ph];
    if (!p) return "";
    const line = (o) => {
      let txt = stepText(o.text);
      if (o.meanwhile && !/^(meanwhile|while)/i.test(o.text)) txt = txt === o.text ? E.renderLine(o) : phrase(app.lang, "meanwhile") + txt;
      return `<li><span class="clock">${fmtN(o.start)}′</span> <span>${esc(txt)}</span>${o.passive ? ` <span class="muted small">(${esc(T("v2.rec.wait", { n: fmtN(o.passive) }))})</span>` : ""}</li>`;
    };
    const title = T("v2.rec.phase." + ph);
    const head = withVoice ? `<h3>${esc(title)} · ${esc(T("v2.rec.minutes", { n: fmtN(p.total) }))}</h3>` : "";
    return `${head}
      ${p.evening.length ? `<p class="muted">🌙 ${esc(T("v2.rec.evening"))}</p><ol class="steps">${p.evening.map((o) => `<li>${esc(stepText(o.text))}</li>`).join("")}</ol>` : ""}
      <ol class="guide sched">${p.items.map(line).join("")}</ol>
      ${!withVoice ? "" : voiceButtons(ph)}`;
  };
  // voice cooking runs inside this page: one session per recipe version and phase (PREFIX + "cook.<id>")
  const sessionId = (ph) => `${r.id}|${vstr || "default"}|${ph}`;
  const voiceButtons = (ph) => savedSession(sessionId(ph))
    ? `<p class="noprint"><button type="button" class="cta" data-cook="${ph}">▶ ${esc(cookLabel(app.lang, "resume"))} · 🎙️ ${esc(T("v2.rec.cook_voice"))}</button>
        <button type="button" class="tg" data-discard="${ph}">${esc(cookLabel(app.lang, "discard"))}</button></p>`
    : `<p class="noprint"><button type="button" class="cta" data-cook="${ph}">🎙️ ${esc(T("v2.rec.cook_voice"))}</button></p>`;
  const flags = [...view.flags].map((f) => `${FLAG_IC[f] || ""} ${esc(T("flag." + f))}`).join(" · ");
  // version box collapsed by default (it already follows the profile); open when the user picked a version
  // in this page (URL ?v= / gf), when the profile has no version of this dish, or on an error
  const curLabel = [sel.diet ? variantLabel(r.id, sel.diet, sel.variants, sel.gluten_free) : T("v2.rec.default"), ...sel.addons.map((v) => variantLabel(r.id, v, sel.variants, sel.gluten_free)),
    ...(sel.gluten_free ? [T("v2.prof.gluten_free")] : [])].join(" · ");
  const openPick = pickOpen ?? !!(view.error || !sel.picked);
  main.innerHTML = `<p><a href="recipes.html">← ${esc(T("v2.rec.back"))}</a></p>
    <h1>${esc(recipeName(r.id, sel.variants, sel.gluten_free))} <button type="button" class="tg mini ${fav ? "on" : ""}" id="fav" aria-pressed="${fav}" title="${esc(T(fav ? "v2.fav.remove" : "v2.fav.add"))}">${fav ? "♥" : "♡"}</button></h1>
    <p class="lead">${esc(recipeDesc(r.id))}</p>
    <p class="muted">${esc(cuisineName(r.cuisine))} · ${esc(slotName(r.slot))}${r.also_slots.length ? " / " + r.also_slots.map(slotName).map(esc).join(" / ") : ""} · ${esc(r.season === "all" ? T("v2.rec.all_year") : T("season." + r.season))}
      · ${esc(T("v2.batch." + r.batch))}${r.batch !== "fresh" ? ` · ${esc(T("v2.rec.keeps", { n: r.keeps_days }))}${r.freezes ? " · 🧊 " + esc(T("v2.rec.freezes")) : ""}` : ""}</p>
    ${flags ? `<p class="rwarn">${flags}</p>` : ""}
    ${E.gfExcluded(r.id, { db: app.db }) && (sel.gluten_free || !!(app.st.profile || {}).gluten_free) ? `<p class="warn" id="gfx">${esc(T("v2.rec.gf_excluded"))}</p>` : ""}
    <details class="card vpick noprint" ${openPick ? "open" : ""}><summary><h2>${esc(T("v2.rec.version"))}</h2> <span class="muted">· ${esc(curLabel)}</span></summary>
      <div class="chips">${ch.diets.map((v) => `<label class="chipsel"><input type="radio" name="dv" value="${v.id || ""}" ${(sel.diet || "") === (v.id || "") ? "checked" : ""} ${view.allowed(v.id) ? "" : "disabled"}> ${esc(v.id ? variantLabel(r.id, v.id, null, sel.gluten_free) : T("v2.rec.default"))} <span class="muted small">(${esc(T("v2.diet." + (v.diet === "omnivore" ? "none" : v.diet)))})</span></label>`).join("")}</div>
      ${ch.addons.length ? `<div class="chips">${ch.addons.map((v) => `<label class="switch"><input type="checkbox" data-addon="${v.id}" ${sel.addons.includes(v.id) ? "checked" : ""} ${view.addonOk(v.id) ? "" : "disabled"}> <span>${esc(T("v2.addon." + v.type))}: ${esc(variantLabel(r.id, v.id, null, sel.gluten_free))}</span></label>`).join("")}</div>` : ""}
      ${ch.glutenSwap ? `<label class="switch"><input type="checkbox" id="gf" ${sel.gluten_free ? "checked" : ""}> <span>${esc(T("v2.prof.gluten_free"))}</span></label>` : ""}
      ${view.error ? `<p class="warn">${esc(view.error)}</p>` : ""}
      <p class="muted small">${esc(T("v2.rec.your_version"))}: ${esc(sel.picked ? (sel.picked.variants.map((v) => variantLabel(r.id, v, sel.picked.variants, sel.gluten_free)).join(" · ") || T("v2.rec.default")) : T("v2.rec.not_for_you"))}</p></details>
    <h2>${esc(T("v2.rec.per_serving"))}</h2>${nutrRow(view.macros)}
    <div class="cols"><div><h2>${esc(T("v2.rec.ingredients"))}</h2>
      <label class="row noprint">${esc(T("v2.rec.servings"))} <input type="number" id="srv" min="1" max="24" value="${servings}"></label>
      <ul class="ings">${ing}</ul></div>
      <div><h2>${esc(T("v2.rec.steps"))}</h2>
        ${hasBatch ? `<label class="switch noprint"><input type="checkbox" id="batchT" ${batched ? "checked" : ""}> <span>${esc(T("batch.toggle"))}</span></label>
          <p class="muted">${esc(T(batched ? "batch.on" : "batch.off"))}</p>` : `<p class="muted">⚡ ${esc(T("batch.fresh_only"))}</p>`}
        ${phaseHtml(shownPhase)}
        ${hasBatch && batched ? `<details class="sunday-steps"><summary>${esc(T("v2.rec.phase.batch"))} · ${esc(T("v2.rec.minutes", { n: fmtN(view.phases.batch.total) }))}</summary>${phaseHtml("batch", false)}</details>` : ""}</div></div>`;
  const bt = $("#batchT", main);
  if (bt) bt.addEventListener("change", () => { store.set("batch", bt.checked); redraw(); });
  const vp = $("details.vpick", main);
  if (vp) vp.addEventListener("toggle", () => { pickOpen = vp.open; });
  $$('input[name="dv"]', main).forEach((x) => x.addEventListener("change", () => setQ({ v: [x.value, ...sel.addons].filter(Boolean).join("+") || "-" })));
  $$("[data-addon]", main).forEach((x) => x.addEventListener("change", () => {
    const ad = sel.addons.filter((a) => a !== x.dataset.addon).concat(x.checked ? [x.dataset.addon] : []);
    const order = ch.addons.map((a) => a.id).filter((a) => ad.includes(a));
    setQ({ v: [sel.diet, ...order].filter(Boolean).join("+") || "-" });
  }));
  const gf = $("#gf", main); if (gf) gf.addEventListener("change", () => setQ({ gf: gf.checked ? "1" : "0" }));
  $("#srv", main).addEventListener("change", (e) => setQ({ n: e.target.value }));
  $("#fav", main).addEventListener("click", () => { app.st.profile = toggleFavourite(app.st.profile, r.id); save(); redraw(); });
  $$("[data-cook]", main).forEach((b) => b.addEventListener("click", () => {
    const ph = b.dataset.cook;
    const def = recipeSession(r.id, sel.variants, ph, { db, glutenFree: !!sel.gluten_free, switches: sel.switches });
    openCook(main, def, { texts: app.texts, onExit: redraw });
  }));
  $$("[data-discard]", main).forEach((b) => b.addEventListener("click", () => { discardSession(sessionId(b.dataset.discard)); redraw(); }));
}

boot("recipe", render);
