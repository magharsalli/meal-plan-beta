/* Meal-plan site: shared logic + page renderers. No build step, no dependencies. */
(function () {
  "use strict";

  const LANGS = { fr: "fr-FR", en: "en-GB", ar: "ar-TN" };
  const DAY_FRIDGE_MAX = 3;          // Sun..Wed from the fridge, Thu..Sat from the freezer
  const CYCLE_WEEKS = 12;
  const NUTR = ["kcal", "p", "c", "f", "fib"];
  const PIECE_G = { egg: 55 };       // show these ingredients as pieces

  // ------------------------------------------------------------------ state
  const qs = new URLSearchParams(location.search);
  const store = {
    get(k, d) { try { const v = localStorage.getItem("mpb." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("mpb." + k, JSON.stringify(v)); } catch (e) {} },
  };
  function defaultSeason() { const m = new Date().getMonth() + 1; return (m >= 5 && m <= 9) ? "summer" : "winter"; }
  function defaultLang() {
    const n = (navigator.language || "fr").slice(0, 2);
    return LANGS[n] ? n : "fr";
  }
  // weeks run Sunday..Saturday (Sunday = batch day); a week is identified by its Sunday (YYYY-MM-DD)
  const pad2 = (n) => String(n).padStart(2, "0");
  const isoDay = (d) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const sundayOf = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - x.getDay()); return x; };
  const addWeeks = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + 7 * n); return isoDay(d); };
  const weeksBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / (7 * 864e5));
  const THIS_WEEK = isoDay(sundayOf(new Date()));
  const validWeek = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) ? isoDay(sundayOf(parseDay(s))) : null;
  function initialWeek() {
    const w = validWeek(qs.get("week")) || validWeek(store.get("week", null));
    return w && w >= THIS_WEEK ? w : THIS_WEEK;   // past weeks are not restored on a new visit
  }
  const state = {
    season: qs.get("season") || store.get("season", defaultSeason()),
    lang: qs.get("lang") || store.get("lang", defaultLang()),
    batch: store.get("batch", true),
    week: initialWeek(),
    isw: store.get("isw", {}),      // ingredient switches: { ingredient: optionId }
  };
  // migration: the old header toggle "Asian market" becomes the tofu + TVP switches
  if (store.get("src2", null) === "asian" && !("tofu" in state.isw) && !("tvp" in state.isw)) {
    state.isw.tofu = "asian"; state.isw.tvp = "tvp"; store.set("isw", state.isw);
  }
  try { localStorage.removeItem("mpb.src2"); } catch (e) {}

  let DATA, PRICES, STR = {}, STR_EN = {};

  // ------------------------------------------------------------------ helpers
  const $ = (sel, el) => (el || document).querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // ingredient switches can rewrite recipe/guide texts: whole-step overrides + word swaps (bulgur -> quinoa)
  let _tx = { sig: null, steps: {}, words: [] };
  function textSwaps() {
    const sig = state.lang + JSON.stringify(state.isw);
    if (_tx.sig === sig || !DATA) return _tx;
    _tx = { sig, steps: {}, words: [] };
    for (const sw of DATA.ingredient_switches || []) {
      const o = sw.options.find((x) => x.id === state.isw[sw.ing]);
      if (!o) continue;
      if (o.steps) Object.assign(_tx.steps, o.steps);
      if (o.words) {
        const w = STR[o.words] !== undefined ? STR[o.words] : STR_EN[o.words];
        if (w) w.split("|").forEach((p) => { const [f, r] = p.split(">"); if (f) _tx.words.push([f, r]); });
      }
    }
    return _tx;
  }
  function T(key, vars) {
    const sx = (key.startsWith("r.") || key.startsWith("g.")) ? textSwaps() : null;
    if (sx && sx.steps[key]) key = sx.steps[key];
    let s = (STR[key] !== undefined ? STR[key] : STR_EN[key]);
    if (sx && s !== undefined) for (const [f, r] of sx.words) s = s.split(f).join(r);
    if (s === undefined) s = key;
    if (vars) for (const k in vars) s = s.split("{" + k + "}").join(vars[k]);
    return s;
  }
  const locale = () => LANGS[state.lang] || "fr-FR";
  const fmtN = (n, d = 0) => new Intl.NumberFormat(locale(), { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
  const fmtEur = (n) => new Intl.NumberFormat(locale(), { style: "currency", currency: "EUR" }).format(n);
  const fmtDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" });
  function fmtQty(ing, g) {
    if (PIECE_G[ing]) { const n = g / PIECE_G[ing]; return fmtN(n, n % 1 ? 1 : 0) + " ×"; }
    if (g >= 1000) return fmtN(g / 1000, 2) + " kg";
    if (g < 1) return fmtN(g, 1) + " g";
    return fmtN(Math.round(g)) + " g";
  }
  // "≈ 2 walnuts" / "⅓ cucumber" for fruit, veg and nuts when the count is small
  const GLYPH = { "1/2": "½", "1/3": "⅓", "2/3": "⅔", "1/4": "¼", "3/4": "¾", "1/6": "⅙", "5/6": "⅚",
    "1/8": "⅛", "3/8": "⅜", "5/8": "⅝", "7/8": "⅞" };
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  function fmtPieces(ing, g) {
    const def = DATA.pieces && DATA.pieces[ing];
    if (!def) return "";
    const [w, denoms] = def, raw = g / w;
    if (raw > 12.4) return "";
    // closest value k/d (d among the item's allowed splits); finer splits only below 3 pieces
    let best = null;
    for (const d of (raw < 3 ? denoms.concat([1]) : [1])) {
      const k = Math.max(1, Math.round(raw * d)), v = k / d;
      if (!best || Math.abs(v - raw) < Math.abs(best.v - raw) - 1e-9) best = { k, d, v };
    }
    if (Math.abs(best.v - raw) / raw > 0.25) return "";   // too approximate: grams only
    const whole = Math.floor(best.k / best.d), rem = best.k % best.d, gd = gcd(rem, best.d);
    const fr = rem ? (GLYPH[rem / gd + "/" + best.d / gd] || rem / gd + "/" + best.d / gd) : "";
    const n = best.v, num = (whole ? fmtN(whole) : "") + fr;
    let txt;
    if (state.lang === "ar") {
      if (n === 2) txt = T("pc." + ing + ".two");
      else txt = num + " " + T("pc." + ing + "." + (n < 2 ? "one" : n <= 10 ? "few" : "many"));
    } else {
      const one = state.lang === "fr" ? n < 2 : n <= 1;
      txt = num + " " + T("pc." + ing + "." + (one ? "one" : "other"));
    }
    return "≈ " + txt;
  }
  // "≈ ⅓ cup" / "≈ 1½ tbsp" / "≈ ½ tsp" for things that pour or scoop easily
  function fracTxt(v, denoms, tol) {
    let best = null;
    for (const d of denoms) { const k = Math.round(v * d); if (k < 1) continue; const e = Math.abs(k / d - v);
      if (!best || e < best.e - 1e-9) best = { k, d, e }; }
    if (!best || best.e / v > tol) return null;
    const whole = Math.floor(best.k / best.d), rem = best.k % best.d, gd = gcd(rem, best.d);
    const fr = rem ? (GLYPH[rem / gd + "/" + best.d / gd] || rem / gd + "/" + best.d / gd) : "";
    return { txt: (whole ? fmtN(whole) : "") + fr, v: best.k / best.d };
  }
  function fmtMeasure(ing, g) {
    const m = DATA.measures && DATA.measures[ing];
    if (!m || !g) return "";
    const [cupG, tbspG] = m;
    const cups = cupG ? g / cupG : 0, tbsp = tbspG ? g / tbspG : 0;
    if (cupG && (cups >= 0.25 || !tbspG) && cups <= 12) {
      const f = fracTxt(cups, [1, 2, 3, 4], 0.2);
      if (f) return "≈ " + f.txt + " " + T(f.v <= 1 || (state.lang === "fr" && f.v < 2) ? "m.cup.one" : "m.cup.other");
      return "";
    }
    if (!tbspG) return "";
    if (tbsp >= 1) { const f = fracTxt(tbsp, [1, 2], 0.2); return f ? "≈ " + f.txt + " " + T("m.tbsp") : ""; }
    const tsp = tbsp * 3;
    if (tsp < 0.19) return "≈ " + T("m.pinch");
    const f = fracTxt(tsp, tsp >= 1 ? [1, 2, 4] : tsp < 0.3 ? [8] : [2, 4], 0.3);
    return f ? "≈ " + f.txt + " " + T("m.tsp") : "";
  }
  const pcBadge = (ing, g) => {
    const p = fmtPieces(ing, g) || fmtMeasure(ing, g);
    return p ? ` <span class="pc" title="${esc(T("m.legend"))}">${esc(p)}</span>` : "";
  };
  const R = (id) => DATA.recipes.find((r) => r.id === id);
  const inSeason = (r) => r.season === "both" || r.season === state.season;
  const link = (page, params) => {
    const p = new URLSearchParams(params || {});
    const s = p.toString();
    return page + (s ? "?" + s : "");
  };

  // Ingredient expansion (handles Super U substitution and base components)
  // ------------------------------------------------------------------ ingredient switches
  const iswSlot = (ing) => (DATA.ingredient_switches || []).find((x) => x.ing === ing);
  function iswChoice(ing) {
    const sl = iswSlot(ing); if (!sl) return null;
    return sl.options.find((o) => o.id === state.isw[ing]) || sl.options[0];
  }
  // follows switches (A -> B), never back to an ingredient already visited (pepitas <-> walnuts)
  function iswResolve(ing, g, out, seen) {
    seen = Array.isArray(seen) ? seen : [];
    const o = seen.length < 4 && iswChoice(ing);
    const targets = o && o.to ? (Array.isArray(o.to) ? o.to : [[o.to, o.f || 1]]) : null;
    if (targets && targets.every(([t]) => !seen.includes(t) && t !== ing)) {
      for (const [t, f] of targets) iswResolve(t, g * f, out, seen.concat(ing));
      return;
    }
    out[ing] = (out[ing] || 0) + g;
  }
  // recipes/guide steps written for "TVP replaced by lentils + tofu"
  const tvpReplaced = () => { const o = iswChoice("tvp"); return !o || o.id === "replace"; };
  const iswOptName = (sl, o) => o.name ? T(o.name) : T("i." + (Array.isArray(o.to) ? o.to[0][0] : (o.to || sl.ing)));
  // ingredient shown on screen -> switch slots that control it
  function iswSlotsFor(shown) {
    // scoped switches (one dish only, e.g. the mapo tofu chilli paste) live on the My ingredients page only
    return (DATA.ingredient_switches || []).filter((sl) => { if (sl.scoped) return false; const m = {}; iswResolve(sl.ing, 1, m, 0); return m[shown] !== undefined; });
  }
  function iswButton(shown) {
    const slots = iswSlotsFor(shown); if (!slots.length) return "";
    const body = slots.map((sl) => `<fieldset><legend>${esc(T("i." + sl.ing))}</legend>${sl.options.map((o) =>
      `<label><input type="radio" name="isw-${sl.ing}-${shown}" data-isw="${sl.ing}" value="${o.id}" ${iswChoice(sl.ing).id === o.id ? "checked" : ""}> ${esc(iswOptName(sl, o))}</label>`).join("")}</fieldset>`).join("");
    return ` <details class="isw noprint"><summary title="${esc(T("isw.switch"))}" aria-label="${esc(T("isw.switch"))}">⇄</summary><div class="iswpop">${body}<a href="ingredients.html">${esc(T("isw.compare"))} →</a></div></details>`;
  }
  function bindIsw() {
    document.querySelectorAll("input[data-isw]").forEach((el) => el.addEventListener("change", () => {
      const sl = iswSlot(el.dataset.isw);
      if (el.value === sl.options[0].id) delete state.isw[el.dataset.isw]; else state.isw[el.dataset.isw] = el.value;
      store.set("isw", state.isw); render();
    }));
  }
  function ownIngredients(r) {
    const out = {};
    for (const [ing, g] of r.ingredients) iswResolve(ing, g, out, 0);
    return out;
  }
  function expand(rid, mult) {
    const r = R(rid), out = {};
    const own = ownIngredients(r);
    for (const k in own) out[k] = (out[k] || 0) + own[k] * mult;
    for (const [b, n] of r.uses) {
      const sub = expand(b, n * mult);
      for (const k in sub) out[k] = (out[k] || 0) + sub[k];
    }
    return out;
  }
  function nutrition(map) {
    const t = { kcal: 0, p: 0, c: 0, f: 0, fib: 0 };
    for (const ing in map) { const n = DATA.ingredients[ing]; for (const k of NUTR) t[k] += n[k] * map[ing] / 100; }
    return t;
  }
  // ------------------------------------------------------------------ world-dish swaps (per season + week)
  // localStorage mp.swaps = { winter: { "2026-12-06": { "1.1": "w_mapo" } } }  (key = day.meal)
  // only lunch (1) and dinner (3) can be replaced: by a favourite dish or by another lunch/dinner of the plan
  const SWAP_MEALS = [1, 3];
  function regularFor(season) {
    const out = [];
    DATA.plan[season].forEach((day) => SWAP_MEALS.forEach((m) => { if (!out.includes(day[m])) out.push(day[m]); }));
    return out;
  }
  function swapsFor(season, week) {
    const all = store.get("swaps", {}), w = (all[season] && all[season][week || state.week]) || {};
    const ok = {};
    for (const k in w) {
      const m = +k.split(".")[1], r = R(w[k]);
      if (r && SWAP_MEALS.includes(m) && (r.kind === "world" ? (r.season === "both" || r.season === season) : regularFor(season).includes(w[k]))) ok[k] = w[k];
    }
    return ok;
  }
  function setSwap(season, week, d, m, id) {
    const all = store.get("swaps", {});
    const s = all[season] = all[season] || {};
    const w = s[week] = s[week] || {};
    if (id) w[d + "." + m] = id; else delete w[d + "." + m];
    if (!Object.keys(w).length) delete s[week];
    store.set("swaps", all);
  }
  function clearSwaps(season, week) { const all = store.get("swaps", {}); if (all[season]) delete all[season][week]; store.set("swaps", all); }
  // the plan actually eaten that week: base plan with the world-dish swaps applied
  function effPlan(season, week) {
    const sw = swapsFor(season, week);
    return DATA.plan[season].map((day, d) => day.map((rid, m) => sw[d + "." + m] || rid));
  }
  const FLAG_IC = { spicy: "🌶️", acidic: "🍅", rich: "🧈" };
  const flagIcons = (r) => (r.flags || []).map((f) => FLAG_IC[f]).join("");
  const flagNames = (r) => (r.flags || []).map((f) => T("flag." + f)).join(state.lang === "ar" ? "، " : ", ");

  function dayNutrition(season, d) {
    const map = {};
    for (const rid of effPlan(season)[d]) { const e = expand(rid, 1); for (const k in e) map[k] = (map[k] || 0) + e[k]; }
    return nutrition(map);
  }
  function weekAverage(season) {
    const a = { kcal: 0, p: 0, c: 0, f: 0, fib: 0 };
    for (let d = 0; d < 7; d++) { const n = dayNutrition(season, d); for (const k of NUTR) a[k] += n[k] / 7; }
    return a;
  }
  // base id -> [{day, meal}] for the season's plan
  function baseUses(season, week) {
    const uses = {};
    effPlan(season, week).forEach((day, d) => day.forEach((rid) => {
      for (const [b, n] of R(rid).uses) for (let i = 0; i < n; i++) (uses[b] = uses[b] || []).push({ day: d, meal: rid });
    }));
    return uses;
  }
  function storagePlace(base, day) {
    if ((base.keeps_days || 0) >= 30) return "cupboard";
    if (day <= DAY_FRIDGE_MAX && day <= (base.keeps_days || 4)) return "fridge";
    if (base.freezes) return "freezer";
    if (day <= (base.keeps_days || 4)) return "fridge";
    return "midweek";
  }
  function stepsOf(r) { return (tvpReplaced() && r.steps_superu) ? r.steps_superu : r.steps; }
  function nutrRow(n) {
    return `<div class="nutr">
      <span><b>${fmtN(n.kcal)}</b> ${esc(T("n.kcal"))}</span>
      <span><b>${fmtN(n.p)} g</b> ${esc(T("n.protein"))}</span>
      <span>${fmtN(n.c)} g ${esc(T("n.carbs"))}</span>
      <span>${fmtN(n.f)} g ${esc(T("n.fat"))}</span>
      <span>${fmtN(n.fib)} g ${esc(T("n.fibre"))}</span></div>`;
  }

  // ------------------------------------------------------------------ header / footer
  function header() {
    const page = document.body.dataset.page;
    const nav = [["index.html", "home"], ["plan.html", "plan"], ["recipes.html", "recipes"], ["batch.html", "batch"], ["shopping.html", "shopping"], ["ingredients.html", "swaps"]];
    const btn = (group, val, label, extra) =>
      `<button type="button" class="tg ${state[group] === val ? "on" : ""}" data-set="${group}" data-val="${val}" aria-pressed="${state[group] === val}" ${extra || ""}>${label}</button>`;
    $("#hdr").innerHTML = `
      <div class="bar">
        <a class="brand" href="index.html">🌶️ ${esc(T("site.title"))}</a>
        <nav>${nav.map(([h, k]) => `<a href="${h}" class="${page === k || (page === "recipe" && k === "recipes") ? "cur" : ""}">${esc(T("nav." + k))}</a>`).join("")}</nav>
      </div>
      <div class="controls">
        <div class="grp" role="group" aria-label="season">${btn("season", "winter", "❄️ " + esc(T("season.winter")))}${btn("season", "summer", "☀️ " + esc(T("season.summer")))}</div>
        <div class="grp" role="group" aria-label="language">${btn("lang", "fr", "FR")}${btn("lang", "en", "EN")}${btn("lang", "ar", "عربي")}</div>
      </div>`;
    $("#hdr").querySelectorAll("[data-set]").forEach((b) => b.addEventListener("click", async () => {
      const g = b.dataset.set, v = b.dataset.val;
      if (state[g] === v) return;
      state[g] = v; store.set(g, v);
      const u = new URL(location.href); u.searchParams.delete(g); history.replaceState(null, "", u);
      if (g === "lang") await loadLang();
      render();
    }));
  }
  function footer() {
    $("#ftr").innerHTML = `<p>${esc(T("home.disclaimer"))} · ${esc(T("footer.prices", { date: fmtDate(PRICES.scraped_at) }))}
      <a href="${esc(PRICES.store_url)}" target="_blank" rel="noopener">coursesu.com</a></p>`;
  }

  // ------------------------------------------------------------------ pages
  function pageHome() {
    const a = weekAverage(state.season);
    return `<section class="hero"><h1>${esc(T("site.title"))}</h1><p>${esc(T("site.tagline"))}</p></section>
      <div class="cards">
        <div class="card"><h2>${esc(T("home.targets"))}</h2><p>${esc(T("home.targets.text"))}</p>
          <p class="muted">${esc(T("plan.avg"))} — ${state.season === "winter" ? "❄️" : "☀️"}</p>${nutrRow(a)}</div>
        <div class="card"><h2>${esc(T("home.how"))}</h2><ol>${[1, 2, 3, 4, 5].map((i) => `<li>${esc(T("home.how." + i))}</li>`).join("")}</ol>
          <p><a class="cta" href="plan.html">${esc(T("nav.plan"))} →</a> <a class="cta" href="batch.html">${esc(T("nav.batch"))} →</a> <a class="cta" href="shopping.html">${esc(T("nav.shopping"))} →</a></p></div>
        <div class="card"><h2>${esc(T("home.move"))}</h2><p>${esc(T("home.move.text"))}</p></div>
        <div class="card"><h2>🔥 ${esc(T("home.mild"))}</h2><p>${esc(T("home.mild.text"))}</p></div>
        <div class="card"><h2>${esc(T("home.safety"))}</h2><p>${esc(T("home.safety.text"))}</p></div>
        <div class="card"><h2>🥗 ${esc(T("home.nutri"))}</h2><ul>${[1, 2, 3, 4].map((i) => `<li>${esc(T("home.nutri." + i))}</li>`).join("")}</ul></div>
      </div>`;
  }

  // week navigator shared by the plan and batch pages
  function weekNav(withReset) {
    const sw = swapsFor(state.season), n = Object.keys(sw).length;
    return `<div class="weeknav noprint">
      <button type="button" class="tg" data-wk="-1" aria-label="${esc(T("plan.prev"))}" title="${esc(T("plan.prev"))}">${state.lang === "ar" ? "▶" : "◀"}</button>
      <b>${esc(T("plan.week_of", { date: fmtDate(state.week) }))}</b>${state.week === THIS_WEEK ? ` <span class="pill">${esc(T("plan.this_week"))}</span>` : ""}
      <button type="button" class="tg" data-wk="1" aria-label="${esc(T("plan.next"))}" title="${esc(T("plan.next"))}">${state.lang === "ar" ? "◀" : "▶"}</button>
      ${withReset && n ? `<button type="button" class="tg" id="resetSwaps">↩ ${esc(T("world.reset"))} (${n})</button>` : ""}</div>`;
  }
  function bindWeekNav() {
    document.querySelectorAll("[data-wk]").forEach((b) => b.addEventListener("click", () => {
      state.week = addWeeks(state.week, +b.dataset.wk); store.set("week", state.week); render();
    }));
    const rs = $("#resetSwaps");
    if (rs) rs.addEventListener("click", () => { clearSwaps(state.season, state.week); render(); });
  }

  function pagePlan() {
    const s = state.season, plan = effPlan(s);
    const worlds = DATA.recipes.filter((r) => r.kind === "world" && inSeason(r));
    const rows = plan.map((day, d) => {
      const n = dayNutrition(s, d);
      const cells = day.map((rid, m) => {
        const r = R(rid), orig = DATA.plan[s][d][m], swapped = rid !== orig;
        const icons = r.uses.map(([b]) => storagePlace(R(b), d) === "freezer" ? "🧊" : "🍲");
        const ic = icons.length ? (icons.includes("🧊") ? "🧊" : "🍲") : "⚡";
        const warn = m === 3 && (r.flags || []).length
          ? `<div class="rwarn" role="note">⚠️ ${esc(T("world.warn_dinner", { flags: flagNames(r) }))}</div>` : "";
        const opt = (x, star) => `<option value="${x.id}"${swapped && x.id === rid ? " selected" : ""}>${star ? "⭐ " : ""}${esc(T(x.name))}${x.flags ? " " + flagIcons(x) : ""}${x.id === orig ? " · " + esc(T("world.planned")) : ""}</option>`;
        const opts = `<option value=""${swapped ? "" : " selected"}>↩ ${esc(T("world.planned"))}: ${esc(T(R(orig).name))}</option>` +
          `<optgroup label="⭐ ${esc(T("kind.world"))}">${worlds.map((w) => opt(w, true)).join("")}</optgroup>` +
          `<optgroup label="🍽️ ${esc(T("plan.group_regular"))}">${regularFor(s).map((id) => opt(R(id), false)).join("")}</optgroup>`;
        return `<td class="${swapped ? "swapped" : ""}">${swapped ? (r.kind === "world" ? `<span class="wbadge">⭐ ${esc(T("world.badge"))}</span> ` : `<span class="wbadge">↔ ${esc(T("plan.moved"))}</span> `) : ""}<a href="${link("recipe.html", { id: rid })}">${esc(T(r.name))}</a> <span class="ic" title="${ic === "⚡" ? "fresh" : ic === "🧊" ? "freezer" : "batch"}">${ic}</span>${r.flags && m !== 3 ? ` <span class="ic" title="${esc(flagNames(r))}">${flagIcons(r)}</span>` : ""}
          ${warn}${SWAP_MEALS.includes(m) ? `<select class="wsel noprint" data-d="${d}" data-m="${m}" aria-label="${esc(T("world.swap") + " — " + T("day." + d) + ", " + T("meal." + m))}" title="${esc(T("world.swap"))}">${opts}</select>` : ""}</td>`;
      }).join("");
      const mv = DATA.move[d];
      return `<tr><th>${esc(T("day." + d))}${d === 0 ? ` <span class="pill">🍲 ${esc(T("nav.batch"))}</span>` : ""}</th>${cells}
        <td class="mv">${mv === "strength" ? "🏋️" : "🚶"} ${esc(T("move." + mv))}</td>
        <td class="num"><b>${fmtN(n.kcal)}</b><br><span class="muted">${fmtN(n.p)} g P</span></td></tr>`;
    }).join("");
    const a = weekAverage(s);
    setTimeout(() => {
      bindWeekNav();
      document.querySelectorAll("select.wsel").forEach((el) => el.addEventListener("change", () => {
        const orig = DATA.plan[s][+el.dataset.d][+el.dataset.m];
        setSwap(s, state.week, +el.dataset.d, +el.dataset.m, el.value === orig ? "" : el.value); render();
      }));
    });
    return `<h1>${esc(T("plan.title"))} ${s === "winter" ? "❄️" : "☀️"}</h1><p>${esc(T("plan.intro"))}</p>
      <p class="note mild">🔥 ${esc(T("plan.mild"))}</p>
      ${weekNav(true)}
      <p class="legend">🍲 ${esc(T("legend.batch"))} · 🧊 ${esc(T("legend.freezer"))} · ⚡ ${esc(T("legend.fresh"))}</p>
      <p class="legend">⭐ ${esc(T("world.legend"))} ${esc(T("world.flags"))}</p>
      <div class="tablewrap"><table class="plan"><thead><tr><th></th>${[0, 1, 2, 3].map((i) => `<th>${esc(T("meal." + i))}</th>`).join("")}<th>${esc(T("plan.move"))}</th><th>${esc(T("n.kcal"))}</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <h2>${esc(T("plan.avg"))}</h2>${nutrRow(a)}`;
  }

  function recipeCard(r) {
    const n = nutrition(expand(r.id, 1));
    return `<a class="rcard" href="${link("recipe.html", { id: r.id })}">
      <h3>${esc(T(r.name))}${r.flags ? ` <span title="${esc(flagNames(r))}">${flagIcons(r)}</span>` : ""}</h3><p>${esc(T(r.desc))}</p>
      <p class="muted">⏱ ${r.time} ${esc(T("r.min"))} · ${fmtN(n.kcal)} ${esc(T("n.kcal"))} · ${fmtN(n.p)} g ${esc(T("n.protein"))}${r.kind === "base" ? " / " + esc(T("r.portion")) : ""}</p></a>`;
  }
  function pageRecipes() {
    const kinds = ["breakfast", "lunch", "snack", "dinner", "world", "base"];
    return `<h1>${esc(T("nav.recipes"))} ${state.season === "winter" ? "❄️" : "☀️"}</h1>` + kinds.map((k) => {
      const list = DATA.recipes.filter((r) => r.kind === k && inSeason(r) && !(k === "base" && r.world));
      return `<h2 id="kind-${k}">${k === "world" ? "⭐ " : ""}${esc(T("kind." + k))}</h2>${k === "world" ? `<p class="muted">${esc(T("world.intro"))} ${esc(T("world.flags"))}</p>` : ""}<div class="grid">${list.map(recipeCard).join("")}</div>`;
    }).join("");
  }

  function ingList(map, mult) {
    const aisles = ["protein", "dairy", "grains", "produce", "frozen", "pantry", "spices"];
    const ids = Object.keys(map).sort((a, b) => aisles.indexOf(DATA.ingredients[a].aisle) - aisles.indexOf(DATA.ingredients[b].aisle));
    return `<ul class="ings">${ids.map((i) => `<li><span class="q">${fmtQty(i, map[i] * (mult || 1))}</span> ${esc(T("i." + i))}${pcBadge(i, map[i] * (mult || 1))}${iswButton(i)}</li>`).join("")}</ul>`;
  }
  function pageRecipe() {
    const r = R(qs.get("id"));
    if (!r) return `<p><a href="recipes.html">← ${esc(T("r.back"))}</a></p>`;
    const isBase = r.kind === "base";
    const season = inSeason(r) ? state.season : (r.season === "both" ? state.season : r.season);
    const uses = baseUses(season);
    const batchPortions = isBase ? Math.max(1, (uses[r.id] || []).length) : 1;
    const hasBatch = isBase || r.uses.length > 0;
    const on = state.batch && hasBatch;
    let html = `<p><a href="recipes.html">← ${esc(T("r.back"))}</a></p>
      <h1>${esc(T(r.name))}</h1><p class="lead">${esc(T(r.desc))}</p>`;
    if (r.flags) html += `<p class="rwarn">${flagIcons(r)} ${esc(flagNames(r))} — ${esc(T("world.flags"))}</p>`;
    if (r.kind === "world") html += `<p class="muted">⭐ ${esc(T("world.legend"))} <a href="plan.html">${esc(T("nav.plan"))} →</a></p>`;
    if (!inSeason(r)) html += `<p class="warn">${r.season === "winter" ? "❄️ " + esc(T("season.winter")) : "☀️ " + esc(T("season.summer"))}</p>`;
    if (hasBatch) {
      html += `<label class="switch"><input type="checkbox" id="batchT" ${on ? "checked" : ""}> <span>${esc(T("batch.toggle"))}</span></label>
        <p class="muted">${esc(T(on ? "batch.on" : "batch.off"))}</p>`;
    } else html += `<p class="muted">⚡ ${esc(T("batch.fresh_only"))}</p>`;

    const perPortion = nutrition(expand(r.id, 1));
    let ingHtml = "", stepsHtml = "", time = r.time;
    if (isBase) {
      const mult = on ? batchPortions : 1;
      ingHtml = `<h2>${esc(T("r.ingredients"))} — ${mult} ${esc(T(mult > 1 ? "r.portions" : "r.portion"))}</h2>${ingList(ownIngredients(r), mult)}`;
      stepsHtml = `<h2>${esc(T("r.steps"))}</h2><ol class="steps">${stepsOf(r).map((k) => `<li>${esc(T(k))}</li>`).join("")}</ol>`;
      if (r.storage) stepsHtml += `<h2>${esc(T("r.storage"))}</h2><p>${esc(T(r.storage))}</p>`;
      const u = uses[r.id] || [];
      if (u.length) stepsHtml += `<h2>${esc(T("r.used_in"))}</h2><ul>${u.map((x) => {
        const pl = storagePlace(r, x.day);
        const ic = { fridge: "🍲", freezer: "🧊", cupboard: "🗄️", midweek: "⚠️" }[pl];
        return `<li>${ic} ${esc(T("day." + x.day))} — <a href="${link("recipe.html", { id: x.meal })}">${esc(T(R(x.meal).name))}</a></li>`;
      }).join("")}</ul>`;
    } else if (on) {
      ingHtml = `<h2>${esc(T("r.uses"))}</h2><ul class="ings">${r.uses.map(([b, n]) => `<li><span class="q">${n} ×</span> <a href="${link("recipe.html", { id: b })}">${esc(T(R(b).name))}</a></li>`).join("")}</ul>`;
      if (r.ingredients.length) ingHtml += `<h2>${esc(T("r.ingredients"))}</h2>${ingList(ownIngredients(r))}`;
      stepsHtml = `<h2>${esc(T("r.steps"))}</h2><ol class="steps">${r.steps.map((k) => `<li>${esc(T(k))}</li>`).join("")}</ol>`;
    } else {
      ingHtml = `<h2>${esc(T("r.ingredients"))}</h2>${ingList(expand(r.id, 1))}`;
      stepsHtml = `<h2>${esc(T("r.steps"))}</h2>`;
      for (const [b, n] of r.uses) {
        const br = R(b); time += br.time;
        stepsHtml += `<h3>${esc(T("r.make_first"))}: ${esc(T(br.name))} (${n} ${esc(T("r.portion"))})</h3><ol class="steps">${stepsOf(br).map((k) => `<li>${esc(T(k))}</li>`).join("")}</ol>`;
      }
      if (r.uses.length) stepsHtml += `<h3>${esc(T(r.name))}</h3>`;
      stepsHtml += `<ol class="steps">${r.steps.map((k) => `<li>${esc(T(k))}</li>`).join("")}</ol>`;
    }
    html += `<p class="muted">⏱ ${esc(T("r.time"))}: ${time} ${esc(T("r.min"))}</p>
      <h2>${esc(T("r.per_portion"))}</h2>${nutrRow(perPortion)}
      <div class="cols"><div>${ingHtml}</div><div>${stepsHtml}</div></div>`;
    setTimeout(() => {
      const c = $("#batchT");
      if (c) c.addEventListener("change", () => { state.batch = c.checked; store.set("batch", c.checked); render(); });
    });
    return html;
  }

  function pageBatch() {
    const s = state.season, uses = baseUses(s), key = "ticks." + s + "." + state.week;
    const ticks = store.get(key, {});
    const used = (id) => !!uses[id];
    const li = (tk, clock, text, chips, extra) => `<li class="${ticks[tk] ? "done" : ""}"><label><input type="checkbox" data-i="${tk}" ${ticks[tk] ? "checked" : ""}>
        <span class="clock">${esc(clock)}</span> <span>${text}</span></label>${extra || ""}${chips ? `<div class="chips">${chips}</div>` : ""}</li>`;
    const chip = (id) => `<a class="chip" href="${link("recipe.html", { id })}">${esc(T(R(id).name))}</a>`;
    // steps of the fixed timeline whose components are no longer eaten this week are hidden
    const reqOk = (g) => { if (!g.requires) return true; const [ing, id] = g.requires.split(":"); const o = iswChoice(ing); return o && o.id === id; };
    const fixed = DATA.guide[s].map((g, i) => ({ g, i })).filter(({ g }) => reqOk(g) && (!g.recipes.length || g.recipes.some(used)));
    const html = fixed.map(({ g, i }) => {
      const txt = (tvpReplaced() && g.text_superu) ? g.text_superu : g.text;
      const ck = (weeklyNeed(s, state.week).chickpea || 0), yf = (productFor("chickpea") || {}).yield_factor || 1;
      return li("g" + i, g.clock, esc(T(txt, { chickpeas: fmtQty("chickpea", ck / yf), cooked: fmtQty("chickpea", ck) })), g.recipes.filter(used).map(chip).join(" "));
    });
    // world dishes swapped into this week: their batch base is cooked on Sunday too
    const worldBases = [];
    effPlan(s).forEach((day) => day.forEach((rid) => { for (const [b] of R(rid).uses) if (R(b).world && !worldBases.includes(b)) worldBases.push(b); }));
    const wsteps = worldBases.map((b) => {
      const br = R(b), n = uses[b].length;
      return li("w:" + b, "⭐", esc(T("batch.world_step", { name: T(br.name), n: fmtN(n) })), chip(b),
        `<ol class="substeps">${stepsOf(br).map((k) => `<li>${esc(T(k))}</li>`).join("")}</ol>`);
    });
    const cut = Math.max(0, html.length - 2);   // before "let everything cool / portion"
    const steps = html.slice(0, cut).concat(wsteps, html.slice(cut)).join("");
    const order = DATA.recipes.filter((r) => r.kind === "base" && uses[r.id]);
    const rows = order.map((b) => {
      const byPlace = { fridge: [], freezer: [], cupboard: [], midweek: [] };
      for (const u of uses[b.id]) byPlace[storagePlace(b, u.day)].push(T("day." + u.day));
      const cell = (k) => byPlace[k].join(", ");
      const fr = [cell("fridge"), cell("cupboard") && "🗄️ " + cell("cupboard"), cell("midweek") && "⚠️ " + cell("midweek")].filter(Boolean).join(" · ");
      return `<tr><td>${b.world ? "⭐ " : ""}<a href="${link("recipe.html", { id: b.id })}">${esc(T(b.name))}</a></td><td class="num">${uses[b.id].length}</td><td>${esc(fr)}</td><td>${esc(cell("freezer"))}</td></tr>`;
    }).join("");
    const nsw = Object.keys(swapsFor(s)).length;
    setTimeout(() => {
      bindWeekNav();
      document.querySelectorAll(".guide input[type=checkbox]").forEach((c) => c.addEventListener("change", () => {
        const t = store.get(key, {}); t[c.dataset.i] = c.checked; store.set(key, t);
        c.closest("li").classList.toggle("done", c.checked);
      }));
      const rb = $("#resetTicks"); if (rb) rb.addEventListener("click", () => { store.set(key, {}); render(); });
    });
    return `<h1>${esc(T("batch.title"))} ${s === "winter" ? "❄️" : "☀️"}</h1><p>${esc(T("batch.intro"))}</p>
      ${weekNav(false)}${nsw ? `<p class="note">⭐ ${esc(T("batch.swaps"))} (${nsw})</p>` : ""}
      <ol class="guide">${steps}</ol><p><button type="button" class="tg" id="resetTicks">${esc(T("batch.reset"))}</button></p>
      <h2>${esc(T("batch.where"))}</h2>
      <p class="legend">🗄️ ${esc(T("batch.cupboard"))} · ⚠️ ${esc(T("batch.midweek"))}</p>
      <div class="tablewrap"><table class="plan"><thead><tr><th>${esc(T("batch.component"))}</th><th>${esc(T("r.portions"))}</th><th>🍲 ${esc(T("batch.fridge"))}</th><th>🧊 ${esc(T("batch.freezer"))}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  // ------------------------------------------------------------------ shopping
  function productFor(ing) {
    const list = PRICES.products.filter((p) => p.ingredient === ing);
    if (!list.length) return null;
    const o = iswChoice(ing), v = (o && o.variant) || "";
    return list.find((p) => (p.variant || "") === v) || list.find((p) => !p.variant && p.source === "superu") || list[0];
  }
  function weeklyNeed(season, week) {
    const map = {};
    for (const day of effPlan(season, week)) for (const rid of day) { const e = expand(rid, 1); for (const k in e) map[k] = (map[k] || 0) + e[k]; }
    return map;
  }
  // The shopping cycle is anchored on a calendar week (mp.cycleStart, set on the first visit) and repeats
  // every CYCLE_WEEKS weeks. Each simulated week uses that calendar week's plan, world-dish swaps included.
  function cycleFor(week) {
    let cs = validWeek(store.get("cycleStart", null));
    if (!cs) { cs = THIS_WEEK; store.set("cycleStart", cs); }
    const diff = weeksBetween(cs, week), k = Math.floor(diff / CYCLE_WEEKS);
    return { start: addWeeks(cs, k * CYCLE_WEEKS), index: diff - k * CYCLE_WEEKS };
  }
  function simulate(season, start) {
    const lots = {}, weeks = [];
    for (let w = 0; w < CYCLE_WEEKS; w++) {
      const need = weeklyNeed(season, addWeeks(start, w)), items = [];
      for (const ing in need) {
        const p = productFor(ing); if (!p) continue;
        lots[ing] = (lots[ing] || []).filter((l) => l.exp >= w && l.qty > 0.01);
        const yf = p.yield_factor || 1;   // e.g. dry chickpeas: recipes count cooked grams
        let rem = need[ing] / yf;
        for (const l of lots[ing]) { const take = Math.min(l.qty, rem); l.qty -= take; rem -= take; if (rem <= 0.01) break; }
        let packs = 0;
        if (rem > 0.01) {
          packs = Math.ceil(rem / p.pack_g - 1e-9);
          const left = packs * p.pack_g - rem;
          lots[ing].push({ qty: left, exp: p.shelf_weeks ? w + p.shelf_weeks - 1 : 1e9 });
        }
        items.push({ ing, need: need[ing] / yf, cooked: yf > 1 ? need[ing] : 0, packs, product: p, cost: packs * p.price_eur });
      }
      weeks.push(items);
    }
    return weeks;
  }
  function pageShopping() {
    const s = state.season, cyc = cycleFor(state.week), weeks = simulate(s, cyc.start);
    const w = cyc.index + 1;
    const items = weeks[w - 1];
    const total = items.reduce((a, x) => a + x.cost, 0);
    const avg = weeks.reduce((a, it) => a + it.reduce((b, x) => b + x.cost, 0), 0) / CYCLE_WEEKS;
    const aisles = ["produce", "dairy", "protein", "grains", "frozen", "pantry", "spices"];
    const buy = items.filter((x) => x.packs > 0), stock = items.filter((x) => x.packs === 0);
    const lasts = (x) => { const wk = Math.min(x.product.pack_g * x.packs / x.need, x.product.shelf_weeks || 1e9); return wk >= 1.95 ? ` · ${esc(T("shop.lasts", { n: fmtN(Math.floor(wk)) }))}` : ""; };
    const shopKey = `shopTicks-${s}-${state.week}`;
    const row = (x) => {
      const p = x.product;
      const flags = [p.estimated ? `<span class="flag">${esc(T("shop.estimated"))}</span>` : "", p.source !== "superu" ? `<span class="flag alt">${esc(T("shop.other_shop"))}</span>` : ""].join(" ");
      const name = p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a>` : esc(p.name);
      const got = !!store.get(shopKey, {})[x.ing];
      return `<tr data-ing="${x.ing}" class="shoprow ${got ? "got" : ""}" data-cost="${x.cost}"><td><label><input type="checkbox" ${got ? "checked" : ""}> <b>${esc(T("i." + x.ing))}</b></label>${iswButton(x.ing)}<br><span class="muted small">${name} ${flags}</span>${p.tip ? `<br><span class="tip small">❄️ ${esc(T(p.tip))}</span>` : ""}</td>
        <td class="num">${fmtQty(x.ing, x.need)}${x.cooked ? `<br><span class="muted small">${esc(T("shop.dry", { n: fmtQty(x.ing, x.cooked) }))}</span>` : ""}${fmtPieces(x.ing, x.need) ? `<br><span class="pc">${esc(fmtPieces(x.ing, x.need))}</span>` : ""}</td><td class="num">${x.packs} × ${fmtEur(p.price_eur)}<br><span class="muted small">${esc(T("shop.pack"))} ${fmtQty(x.ing, p.pack_g)}${lasts(x)}</span></td><td class="num"><b>${fmtEur(x.cost)}</b></td></tr>`;
    };
    // one section per shop (Super U first), aisles inside; subtotals only when there is more than one shop
    const shops = ["superu", "bakery", "asian", "online"].concat([...new Set(buy.map((x) => x.product.source))]).filter((v, i, arr) => arr.indexOf(v) === i)
      .filter((sh) => buy.some((x) => x.product.source === sh));
    const body = shops.map((sh) => {
      const inShop = buy.filter((x) => x.product.source === sh);
      const head = shops.length > 1 ? `<tr class="shophead"><th colspan="3">🏪 ${esc(T("shop.store." + sh))}</th><th class="num">${esc(T("shop.subtotal"))}: ${fmtEur(inShop.reduce((t, x) => t + x.cost, 0))}</th></tr>` : "";
      return head + aisles.map((a) => {
        const list = inShop.filter((x) => DATA.ingredients[x.ing].aisle === a);
        return list.length ? `<tr class="aisle"><th colspan="4">${esc(T("aisle." + a))}</th></tr>` + list.map(row).join("") : "";
      }).join("");
    }).join("");
    const short = (iso) => parseDay(iso).toLocaleDateString(locale(), { day: "numeric", month: "short" });
    const tabs = Array.from({ length: CYCLE_WEEKS }, (_, i) => {
      const t = weeks[i].reduce((a, x) => a + x.cost, 0), wk = addWeeks(cyc.start, i);
      const nsw = Object.keys(swapsFor(s, wk)).length;
      return `<button type="button" class="tg ${i + 1 === w ? "on" : ""}" data-week="${wk}">${esc(T("shop.week"))} ${i + 1}${wk === THIS_WEEK ? " •" : ""}${nsw ? " ⭐" : ""}<br><small>${esc(short(wk))} · ${fmtEur(t)}</small></button>`;
    }).join("");
    const nsw = Object.keys(swapsFor(s)).length;
    setTimeout(() => {
      document.querySelectorAll("[data-week]").forEach((b) => b.addEventListener("click", () => { state.week = b.dataset.week; store.set("week", state.week); render(); }));
      const updGot = () => { const g = $("#shopGot"); if (g) g.textContent = fmtEur([...document.querySelectorAll("tr.shoprow.got")].reduce((a, r) => a + (+r.dataset.cost || 0), 0)); };
      // the whole row toggles the tick (links, buttons and the swap picker keep their own click)
      document.querySelectorAll("tr.shoprow").forEach((tr) => {
        const c = tr.querySelector("input[type=checkbox]");
        const save = () => { const t = store.get(shopKey, {}); if (c.checked) t[tr.dataset.ing] = 1; else delete t[tr.dataset.ing]; store.set(shopKey, t); tr.classList.toggle("got", c.checked); updGot(); };
        c.addEventListener("change", save);
        tr.addEventListener("click", (e) => {
          if (e.target.closest("a,button,input,select,textarea,label,.isw,.iswopt,fieldset,details")) return;
          c.checked = !c.checked; save();
        });
      });
      const hg = $("#hideGotBtn"); if (hg) hg.addEventListener("click", () => {
        const on = !store.get("hideGot", false); store.set("hideGot", on);
        const tb = document.querySelector("table.shop"); if (tb) tb.classList.toggle("hidegot", on);
        hg.classList.toggle("on", on); hg.textContent = T(on ? "shop.show_got" : "shop.hide_got");
      });
      const pb = $("#printBtn"); if (pb) pb.addEventListener("click", () => window.print());
      const rc = $("#restartCycle"); if (rc) rc.addEventListener("click", () => { store.set("cycleStart", THIS_WEEK); state.week = THIS_WEEK; store.set("week", THIS_WEEK); render(); });
    });
    return `<h1>${esc(T("shop.title"))} ${s === "winter" ? "❄️" : "☀️"}</h1>
      <p>${esc(T("shop.intro", { date: fmtDate(PRICES.scraped_at) }))}</p><p class="muted">${esc(T("shop.cycle", { n: CYCLE_WEEKS }))}
      <button type="button" class="tg noprint" id="restartCycle">${esc(T("shop.restart"))}</button></p>
      <p><b>${esc(T("plan.week_of", { date: fmtDate(state.week) }))}</b>${nsw ? ` — ⭐ ${esc(T("batch.swaps"))} (${nsw})` : ""}</p>
      <div class="weeks">${tabs}</div>
      <div class="totals"><div><span>${esc(T("shop.total"))}</span><b id="shopTotal"><span id="shopGot">${fmtEur(buy.filter((x) => store.get(shopKey, {})[x.ing]).reduce((a, x) => a + x.cost, 0))}</span> / ${fmtEur(total)}</b></div>
        <div><span>${esc(T("shop.avg", { n: CYCLE_WEEKS }))}</span><b>${fmtEur(avg)}</b></div>
        <button type="button" class="tg noprint ${store.get("hideGot", false) ? "on" : ""}" id="hideGotBtn">${esc(T(store.get("hideGot", false) ? "shop.show_got" : "shop.hide_got"))}</button>
        <button type="button" class="tg noprint" id="printBtn">🖨️ ${esc(T("shop.print"))}</button></div>
      <div class="tablewrap"><table class="shop ${store.get("hideGot", false) ? "hidegot" : ""}"><thead><tr><th></th><th>${esc(T("shop.need"))}</th><th>${esc(T("shop.buy"))}</th><th>${esc(T("shop.price"))}</th></tr></thead>
      <tbody>${body}</tbody><tfoot><tr><th colspan="3">${esc(T("shop.total"))}</th><th class="num">${fmtEur(total)}</th></tr></tfoot></table></div>
      ${stock.length ? `<h2>${esc(T("shop.stock"))}</h2><p class="muted">${stock.map((x) => esc(T("i." + x.ing))).join(" · ")}</p>` : ""}`;
  }

  // ------------------------------------------------------------------ "My ingredients" page
  function avgCost(season) {
    const weeks = simulate(season, cycleFor(state.week).start);
    return weeks.reduce((a, it) => a + it.reduce((b, x) => b + x.cost, 0), 0) / CYCLE_WEEKS;
  }
  function withChoice(ing, id, fn) {
    const saved = state.isw[ing]; state.isw[ing] = id;
    try { return fn(); } finally { if (saved === undefined) delete state.isw[ing]; else state.isw[ing] = saved; }
  }
  function pageSwaps() {
    const s = state.season, base = avgCost(s), baseN = weekAverage(s);
    const sign = (v, f) => (v > 0 ? "+" : v < 0 ? "−" : "") + f(Math.abs(v));
    const cards = (DATA.ingredient_switches || []).map((sl) => {
      const used = withChoice(sl.ing, sl.options[0].id, () => { const m = weeklyNeed(s, state.week); const r = {}; iswResolve(sl.ing, 1, r, 0); return Object.keys(r).some((k) => m[k]); });
      const cur = iswChoice(sl.ing).id;
      const opts = sl.options.map((o) => {
        let delta = "";
        if (used) {
          const c = withChoice(sl.ing, o.id, () => avgCost(s)), n = withChoice(sl.ing, o.id, () => weekAverage(s));
          const dc = c - base, dp = n.p - baseN.p, dk = n.kcal - baseN.kcal;
          delta = o.id === cur ? `<span class="pill">${esc(T("isw.current"))}</span>` :
            `<span class="dc ${dc < -0.05 ? "save" : dc > 0.05 ? "more" : ""}">${Math.abs(dc) < 0.05 ? esc(T("isw.same")) : sign(dc, fmtEur) + " " + esc(T("isw.week"))}</span>` +
            (Math.abs(dp) >= 0.5 || Math.abs(dk) >= 5 ? ` <span class="muted small">${[Math.abs(dk) >= 5 ? sign(dk, (v) => fmtN(v)) + " " + esc(T("n.kcal")) : "", Math.abs(dp) >= 0.5 ? sign(dp, (v) => fmtN(v, 1)) + " g " + esc(T("n.protein")) : ""].filter(Boolean).join(", ")} ${esc(T("isw.day"))}</span>` : "");
        }
        return `<label class="iswopt ${o.id === cur ? "on" : ""}"><input type="radio" name="sw-${sl.ing}" data-isw="${sl.ing}" value="${o.id}" ${o.id === cur ? "checked" : ""}>
          <span><b>${esc(iswOptName(sl, o))}</b>${o.id === sl.options[0].id ? "" : ""} ${delta}${o.note ? `<br><span class="muted small">${esc(T(o.note))}</span>` : ""}</span></label>`;
      }).join("");
      return `<div class="card" id="isw-${sl.ing}"><h2>${esc(T("i." + sl.ing))}</h2>${used ? "" : `<p class="muted small">${esc(T("isw.unused"))}</p>`}${opts}</div>`;
    }).join("");
    const n = Object.keys(state.isw).length;
    setTimeout(() => { const b = $("#iswReset"); if (b) b.addEventListener("click", () => { state.isw = {}; store.set("isw", {}); render(); }); });
    return `<h1>${esc(T("isw.title"))} ${s === "winter" ? "❄️" : "☀️"}</h1><p>${esc(T("isw.intro"))}</p>
      <p class="muted">${esc(T("isw.vs", { season: T("season." + s), n: CYCLE_WEEKS }))}</p>
      ${n ? `<p><button type="button" class="tg" id="iswReset">↩ ${esc(T("isw.reset"))}</button> <span class="muted">${esc(T("isw.changed", { n }))}</span></p>` : ""}
      <div class="cards">${cards}</div>`;
  }

  // ------------------------------------------------------------------ boot
  async function getJSON(u) { const r = await fetch(u, { cache: "no-cache" }); if (!r.ok) throw new Error(u + " " + r.status); return r.json(); }
  async function loadLang() {
    if (state.lang === "en") { STR = STR_EN; return; }
    try { STR = await getJSON("data/i18n/" + state.lang + ".json"); } catch (e) { STR = STR_EN; }
  }
  function render() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
    document.documentElement.dataset.season = state.season;   // picks the dark-mode palette
    header();
    const page = document.body.dataset.page;
    const fn = { home: pageHome, plan: pagePlan, recipes: pageRecipes, recipe: pageRecipe, batch: pageBatch, shopping: pageShopping, swaps: pageSwaps }[page];
    $("#main").innerHTML = fn();
    bindIsw();
    const h1 = $("#main h1");
    document.title = (h1 ? h1.textContent + " · " : "") + T("site.title");
    footer();
  }
  async function boot() {
    try {
      [DATA, PRICES, STR_EN] = await Promise.all([getJSON("data/site.json"), getJSON("data/prices.json"), getJSON("data/i18n/en.json")]);
      if (!LANGS[state.lang]) state.lang = "fr";
      await loadLang();
      render();
    } catch (e) {
      $("#main").innerHTML = `<p class="warn">Could not load data: ${esc(e.message)}</p>`;
    }
  }
  window.MP = { state, expand, nutrition, weekAverage, simulate, dayNutrition, effPlan, setSwap, swapsFor, baseUses, weeklyNeed, render };
  boot();
})();
