// Shopping list of the (edited) week from the database, priced with the price source (data/prices.json,
// Super U). Ingredients without a price are listed with "price not yet available"; the total is partial.
import { app, boot, T, esc, $, $$, ingName, fmtN, fmtQty, fmtEur, fmtPieces, fmtDate, seasonIcon } from "./core.js?v=e439de1";
import { currentWeek, usedPrefs } from "./week.js?v=e439de1";
import { shoppingList, pricesJsonSource, CYCLE_WEEKS, AISLES } from "./shopping.js?v=e439de1";
import { store } from "./store.js?v=e439de1";

async function render(main, redraw) {
  main.innerHTML = `<h1>${esc(T("shop.title"))} ${seasonIcon()}</h1><p class="muted" role="status">${esc(T("v2.plan.generating"))}</p>`;
  const { gen, week } = await currentWeek();
  if (!week) { main.innerHTML = `<h1>${esc(T("shop.title"))}</h1><p class="warn">${esc(T("v2.plan.no_week"))}</p>`; return; }
  const prefs = usedPrefs(gen);
  const source = pricesJsonSource(app.prices);
  const wi = Math.max(0, Math.min(CYCLE_WEEKS - 1, store.get("shopWeek", 0)));
  const L = shoppingList(app.db, prefs, week, source, { weekIndex: wi });
  const tkey = `shopTicks.${app.season}.${wi}`, ticks = store.get(tkey, {});
  const aisleOf = (i) => (app.db.ing[i] || {}).aisle || "pantry";
  const aisleName = (a) => (T("aisle." + a) === "aisle." + a ? T("v2.aisle." + a) : T("aisle." + a));
  const qty = (x) => `${fmtQty(x.ing, x.need)}${x.cooked ? `<br><span class="muted small">${esc(T("shop.dry", { n: fmtQty(x.ing, x.cooked) }))}</span>` : ""}${fmtPieces(x.ing, x.need) ? `<br><span class="pc">${esc(fmtPieces(x.ing, x.need))}</span>` : ""}`;
  const row = (x) => {
    const p = x.product, got = !!ticks[x.ing];
    const name = p ? (p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a>` : esc(p.name)) : "";
    const flags = p ? [p.estimated ? `<span class="flag">${esc(T("shop.estimated"))}</span>` : "", p.source !== "superu" ? `<span class="flag alt">${esc(T("shop.store." + p.source))}</span>` : ""].join(" ") : "";
    return `<tr class="shoprow ${got ? "got" : ""} ${p ? "" : "noprice"}" data-ing="${x.ing}" data-cost="${x.cost || 0}"><td><label><input type="checkbox" ${got ? "checked" : ""}> <b>${esc(ingName(x.ing))}</b></label>${p ? `<br><span class="muted small">${name} ${flags}</span>` : ""}</td>
      <td class="num">${qty(x)}</td>
      ${p ? `<td class="num">${x.packs} × ${fmtEur(p.price_eur)}<br><span class="muted small">${esc(T("shop.pack"))} ${fmtQty(x.ing, p.pack_g)}</span></td><td class="num"><b>${fmtEur(x.cost)}</b></td>`
        : `<td colspan="2" class="num muted">— ${esc(T("v2.shop.no_price"))}</td>`}</tr>`;
  };
  const section = (list) => AISLES.concat([...new Set(list.map((x) => aisleOf(x.ing)))].filter((a) => !AISLES.includes(a))).map((a) => {
    const l = list.filter((x) => aisleOf(x.ing) === a);
    return l.length ? `<tr class="aisle"><th colspan="4">${esc(aisleName(a))}</th></tr>` + l.map(row).join("") : "";
  }).join("");
  const all = L.buy.concat(L.unpriced);
  const totalTxt = fmtEur(L.total) + (L.partial ? ` (${T("v2.shop.partial")})` : "");
  main.innerHTML = `<h1>${esc(T("shop.title"))} ${seasonIcon()}</h1>
    <p>${esc(T("v2.shop.intro", { store: source.label, date: source.scrapedAt ? fmtDate(source.scrapedAt) : "?" }))}</p>
    <p class="muted">${esc(T("shop.cycle", { n: CYCLE_WEEKS }))}</p>
    <div class="weeks noprint">${L.weekTotals.map((t, i) => `<button type="button" class="tg ${i === wi ? "on" : ""}" data-w="${i}">${esc(T("shop.week"))} ${i + 1}<br><small>${fmtEur(t)}</small></button>`).join("")}</div>
    <div class="totals"><div><span>${esc(T("shop.total"))}</span><b><span id="shopGot">${fmtEur(L.buy.filter((x) => ticks[x.ing]).reduce((a, x) => a + x.cost, 0))}</span> / ${esc(totalTxt)}</b></div>
      <div><span>${esc(T("shop.avg", { n: CYCLE_WEEKS }))}</span><b>${fmtEur(L.average)}${L.partial ? "*" : ""}</b></div>
      <button type="button" class="tg noprint" id="printBtn">🖨️ ${esc(T("shop.print"))}</button></div>
    ${L.partial ? `<p class="note">${esc(T("v2.shop.partial_note", { n: L.unpriced.length }))}</p>` : ""}
    <div class="tablewrap"><table class="shop"><thead><tr><th></th><th>${esc(T("shop.need"))}</th><th>${esc(T("shop.buy"))}</th><th>${esc(T("shop.price"))}</th></tr></thead>
      <tbody>${section(all)}</tbody><tfoot><tr><th colspan="3">${esc(T("v2.shop.total"))}</th><th class="num">${esc(totalTxt)}</th></tr></tfoot></table></div>
    ${L.stock.length ? `<h2>${esc(T("shop.stock"))}</h2><p class="muted">${L.stock.map((x) => esc(ingName(x.ing))).join(" · ")}</p>` : ""}`;
  $$("[data-w]", main).forEach((b) => b.addEventListener("click", () => { store.set("shopWeek", +b.dataset.w); redraw(); }));
  $("#printBtn", main).addEventListener("click", () => window.print());
  $$("tr.shoprow", main).forEach((tr) => {
    const c = tr.querySelector("input");
    const sv = () => { const t = store.get(tkey, {}); if (c.checked) t[tr.dataset.ing] = 1; else delete t[tr.dataset.ing]; store.set(tkey, t); tr.classList.toggle("got", c.checked);
      $("#shopGot").textContent = fmtEur($$("tr.shoprow.got", main).reduce((a, r) => a + (+r.dataset.cost || 0), 0)); };
    c.addEventListener("change", sv);
    tr.addEventListener("click", (e) => { if (e.target.closest("a,input,label,button")) return; c.checked = !c.checked; sv(); });
  });
}

boot("shopping", render, { prices: true });
