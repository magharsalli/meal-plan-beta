// Home page: what the site does, the profile in one line, today's meals and the week's averages.
import * as G from "../engine/generator.js";
import { app, boot, T, esc, recipeName, versionText, slotName, dayName, cuisineName, nutrRow, link, seasonIcon } from "./core.js";
import { currentWeek, usedPrefs } from "./week.js";
import { SLOT_ORDER } from "./plan.js";

async function render(main) {
  const P = G.normalizePrefs(app.st.profile);
  const head = `<section class="hero"><h1>${esc(T("v2.site.title"))}</h1><p>${esc(T("v2.site.tagline"))}</p></section>
    ${app.st.onboarded ? "" : `<p class="note">${esc(T("v2.prof.sample"))} <a class="cta" href="profile.html">${esc(T("v2.home.start"))} →</a></p>`}`;
  main.innerHTML = head + `<p class="muted" role="status">${esc(T("v2.plan.generating"))}</p>`;
  const { gen, week } = await currentWeek();
  const today = new Date().getDay();   // 0 = Sunday, as the plan
  let todayHtml = `<p class="warn">${esc(T("v2.plan.no_week"))}</p>`, avg = "";
  if (week) {
    const prefs = usedPrefs(gen);
    todayHtml = `<ul class="ings">${SLOT_ORDER.filter((s) => week[today][s]).map((s) => { const m = week[today][s];
      return `<li><span class="q">${esc(slotName(s))}</span> <a href="${link("recipe.html", { id: m.recipe, v: (m.variants || []).join("+") || "-", slot: s })}">${esc(recipeName(m.recipe, m.variants))}</a> <span class="muted small">${esc(versionText(m.recipe, m.variants))}</span></li>`; }).join("")}</ul>`;
    avg = nutrRow(G.weekNutrition(app.db, prefs, week).avg);
  }
  main.innerHTML = head + `<div class="cards">
      <div class="card"><h2>${esc(T("v2.home.today", { day: dayName(today) }))} ${seasonIcon()}</h2>${todayHtml}<p><a class="cta" href="plan.html">${esc(T("v2.nav.plan"))} →</a></p></div>
      <div class="card"><h2>${esc(T("v2.home.profile"))}</h2><p>${P.cuisines.length ? P.cuisines.map(cuisineName).map(esc).join(", ") : esc(T("v2.recs.all"))} · ${esc(T("v2.diet." + (P.diet === "omnivore" ? "none" : P.diet)))}</p>
        <p class="muted">${esc(T("plan.avg"))}</p>${avg}<p><a class="cta" href="profile.html">${esc(T("v2.nav.profile"))} →</a></p></div>
      <div class="card"><h2>${esc(T("v2.home.how"))}</h2><ol>${[1, 2, 3, 4, 5].map((i) => `<li>${esc(T("v2.home.how." + i))}</li>`).join("")}</ol>
        <p><a class="cta" href="batch.html">${esc(T("v2.nav.batch"))} →</a> <a class="cta" href="shopping.html">${esc(T("v2.nav.shopping"))} →</a> <a class="cta" href="cook.html">${esc(T("v2.nav.cook"))} →</a></p></div>
      <div class="card"><h2>${esc(T("home.safety"))}</h2><p>${esc(T("v2.home.safety"))}</p></div>
      <div class="card"><h2>👤 ${esc(T("v2.home.accounts"))}</h2><p>${esc(T(app.auth && app.auth.configured() ? "v2.home.accounts.on" : "v2.home.accounts.off"))}</p></div>
    </div>`;
}

boot("home", render);
