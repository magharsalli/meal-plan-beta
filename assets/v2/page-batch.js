// Sunday guide: engine.weekBatchGuide of the (edited) week, ticks, storage table, voice guide link.
import * as E from "../engine/engine.js";
import { app, boot, T, esc, $, $$, recipeName, stepText, dayName, slotName, fmtN, link, seasonIcon } from "./core.js";
import { phrase } from "../engine/cooking.js";
import { currentWeek, usedPrefs } from "./week.js";
import { editCount, weekWarnings } from "./plan.js";
import { store } from "./store.js";

const clock = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, "0")}`;

async function render(main, redraw) {
  main.innerHTML = `<h1>${esc(T("v2.batch.title"))} ${seasonIcon()}</h1><p class="muted" role="status">${esc(T("v2.plan.generating"))}</p>`;
  const { gen, week } = await currentWeek();
  if (!week) { main.innerHTML = `<h1>${esc(T("v2.batch.title"))}</h1><p class="warn">${esc(T("v2.plan.no_week"))}</p>`; return; }
  const prefs = usedPrefs(gen);
  const g = E.weekBatchGuide(week, prefs, { db: app.db });
  const warns = weekWarnings(app.db, prefs, week).filter((w) => w.kind === "fridge");
  const key = "ticks." + app.season;
  const ticks = store.get(key, {});
  const txt = (o) => {
    const t = stepText(o.text);
    return o.meanwhile && !/^(meanwhile|while)/i.test(o.text) ? (t === o.text ? E.renderLine(o) : phrase(app.lang, "meanwhile") + t) : t;
  };
  const li = (o, k) => `<li class="${ticks[k] ? "done" : ""}"><label><input type="checkbox" data-k="${esc(k)}" ${ticks[k] ? "checked" : ""}>
    <span class="clock">${clock(o.start)}</span> <span><a class="chip" href="${link("recipe.html", { id: o.recipe })}">${esc(recipeName(o.recipe))}</a> ${esc(txt(o))}
    ${o.passive ? `<span class="muted small">(${esc(T("v2.rec.wait", { n: fmtN(o.passive) }))}${o.equip ? " · " + esc(o.equip.replace("oven:", "🔥 ") + (o.equip.startsWith("oven") ? " °C" : "")) : ""})</span>` : ""}</span></label></li>`;
  const cells = (l) => l.map((x) => `${dayName(E.DAYS.indexOf(x.day))} ${slotName(x.slot).toLowerCase()}`).join(", ");
  const nEd = editCount(app.st.edits, app.season);
  main.innerHTML = `<h1>${esc(T("v2.batch.title"))} ${seasonIcon()}</h1><p>${esc(T("v2.batch.intro"))}</p>
    ${nEd ? `<p class="note">✎ ${esc(T("v2.batch.edits", { n: nEd }))}</p>` : ""}
    <div class="totals"><div><span>${esc(T("v2.batch.total"))}</span><b>${clock(g.total)}</b></div><div><span>${esc(T("v2.batch.dishes"))}</span><b>${g.portions.length}</b></div>
      <a class="tg on big" href="cook.html#week">🎙️ ${esc(T("v2.batch.voice"))}</a></div>
    ${g.evening.length ? `<h2>🌙 ${esc(T("v2.rec.evening"))}</h2><ol class="guide">${g.evening.map((o, i) => li(o, "e" + i + o.recipe + o.step)).join("")}</ol>` : ""}
    <h2>${esc(T("v2.batch.timeline"))}</h2>
    <ol class="guide">${g.timeline.map((o) => li(o, o.recipe + ":" + o.step)).join("")}</ol>
    <p><button type="button" class="tg" id="resetTicks">${esc(T("batch.reset"))}</button></p>
    ${g.topUp ? `<h2>🔁 ${esc(T("v2.batch.topup", { day: dayName(E.DAYS.indexOf(g.topUp.day)) }))}</h2><ul>${g.topUp.steps.map((s) => `<li>${esc(recipeName(s.recipe))}: ${esc(stepText(s.text))}</li>`).join("")}</ul>` : ""}
    <h2>${esc(T("batch.where"))}</h2>
    <div class="tablewrap"><table class="plan"><thead><tr><th>${esc(T("v2.batch.dish"))}</th><th>${esc(T("v2.batch.servings"))}</th><th>🍲 ${esc(T("batch.fridge"))}</th><th>🧊 ${esc(T("batch.freezer"))}</th></tr></thead>
      <tbody>${g.portions.map((p) => `<tr><td><a href="${link("recipe.html", { id: p.recipe })}">${esc(recipeName(p.recipe))}</a></td><td class="num">${p.servings}</td><td>${esc(cells(p.fridge))}${p.top_up.length ? " · 🔁 " + esc(cells(p.top_up)) : ""}</td><td>${esc(cells(p.freezer))}</td></tr>`).join("")}</tbody></table></div>
    ${warns.length ? `<h2>⚠️ ${esc(T("v2.plan.warnings"))}</h2><ul>${warns.map((w) => `<li>${esc(dayName(w.d))}, ${esc(slotName(w.slot))}: ${esc(recipeName(w.recipe))} — ${esc(T("v2.warn.fridge", { days: w.days, keeps: w.keeps_days }))}</li>`).join("")}</ul>` : ""}`;
  $$("input[data-k]", main).forEach((c) => c.addEventListener("change", () => {
    const t = store.get(key, {}); if (c.checked) t[c.dataset.k] = 1; else delete t[c.dataset.k]; store.set(key, t);
    c.closest("li").classList.toggle("done", c.checked);
  }));
  $("#resetTicks", main).addEventListener("click", () => { store.set(key, {}); redraw(); });
}

boot("batch", render);
