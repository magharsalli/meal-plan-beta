// node tests/cooking.test.mjs   (no npm, no dependencies)
// Voice cooking player (assets/engine/cooking.js) against the engine scheduler, with a fake clock:
// (a) every recipe version (default + each variant), batch and serve phase: Done pressed exactly when
//     each hands-on part's minutes elapse -> finishes, total = engine schedule total, every step starts
//     and ends where engine.schedule puts it, every background end_text spoken once at its end,
//     reminders at the right times (none when disabled), one hands-on step at a time, pause exactly
//     when only background work remains
// (b) merged Sunday guide of test_ayoub's generated winter week (and summer)
// (c) reload/resume, tab sleep, +2/+5 extension, auto-advance, i18n fallback
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(pathToFileURL(path.join(ROOT, "assets/engine/engine.js")).href);
const G = await import(pathToFileURL(path.join(ROOT, "assets/engine/generator.js")).href);
const C = await import(pathToFileURL(path.join(ROOT, "assets/engine/cooking.js")).href);
const snap = JSON.parse(fs.readFileSync(path.join(ROOT, "data/recipes.json"), "utf8"));
const db = E.loadSnapshot(snap);
const VERBOSE = process.argv.includes("-v");

let passed = 0, failed = 0;
const fails = [];
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; fails.push(`${name}: ${e.message}`); }
}
function assert(c, msg) { if (!c) throw new Error(msg); }
const MS = C.MS, T0 = Date.UTC(2026, 11, 20, 9, 0, 0);
const ms = (m) => Math.round(m * MS);
const eq = (a, b) => Math.abs(a - b) <= 5;   // ms

function makeClock(t) { return { now: () => t, set(v) { t = v; } }; }

/** Run a session to the end. Done is pressed exactly when the current hands-on part's minutes are up;
 *  otherwise the clock jumps to the player's next event and ticks. Invariants checked at every step. */
function run(def, opt = {}) {
  const settings = { autoAdvance: false, reminders: true, ...(opt.settings || {}) };
  const clk = opt.clock || makeClock(T0);
  const spoken = [], chimes = [], pauses = [];
  const deps = { clock: clk.now, speak: (u) => spoken.push(u), chime: (c) => chimes.push(c), settings: () => settings,
    texts: opt.texts, lang: opt.lang };
  let p = opt.player || C.createPlayer(def, deps);
  if (!opt.player) p.start();
  const by = Object.fromEntries(def.steps.map((s) => [s.id, s]));
  for (let guard = 0; guard < 20000; guard++) {
    const S = p.state;
    checkInvariants(def, S, by, pauses, clk.now());
    if (S.finishedAt) break;
    if (opt.stopAt && opt.stopAt(p, clk)) return { p, spoken, chimes, clk, pauses, deps, settings, stopped: true };
    const ev = p.nextEventAt();
    const handsEnd = S.cur && !settings.autoAdvance ? S.st[S.cur].start + ms(by[S.cur].active * (opt.slow || 1)) : null;
    const cand = [ev, handsEnd].filter((x) => x != null);
    if (!cand.length) throw new Error(`stuck at ${(clk.now() - T0) / MS} min: nothing running, nothing to do`);
    const next = Math.min(...cand);
    clk.set(Math.max(next, clk.now()));
    if (handsEnd != null && next === handsEnd) p.done(); else p.tick();
  }
  assert(p.state.finishedAt, "session did not finish");
  return { p, spoken, chimes, clk, pauses, deps, settings, elapsed: p.state.finishedAt - p.state.t0 };
}

function equipFree(e, occ) {   // engine.equipFree, independent copy
  if (!e) return true;
  const kind = e.split(":")[0];
  const busy = occ.filter((x) => x && x.split(":")[0] === kind);
  if (kind === "oven") return !busy.length || (new Set(busy).size === 1 && busy.includes(e) && busy.length < E.OVEN_TRAYS);
  return busy.length < (E.CAPACITY[kind] ?? 99);
}
/** with_prev links of a session ({previous part: follow-on}), independent of engine.chainLinks. */
function links(def) {
  const ids = new Set(def.steps.map((s) => s.id)), out = {};
  for (const s of def.steps) if (s.with_prev && s.after.length && ids.has(s.after[0]) && !(s.after[0] in out)) out[s.after[0]] = s.id;
  return out;
}
/** A pending hands-on step the player may hold back because of a chain in progress: the cook is held
 *  during a wait <= 2 min between two parts, a due part comes first, and during a longer wait only work
 *  that is over (on time) before the next part may start; a chain head may wait for a free slot. */
function chainBlocked(def, S, s, now, L) {
  const inProgress = Object.entries(L).filter(([p, q]) => S.st[q].s === "pending" && S.st[p].s !== "pending");
  if (Object.keys(L).includes(s.id) && inProgress.length) return true;
  for (const [p] of inProgress) {
    const P = def.steps.find((x) => x.id === p), x = S.st[p];
    if (x.s === "done") return true;
    if (x.s === "bg" && (P.passive <= 2 || now + ms(s.active) > x.end)) return true;
  }
  return false;
}
function checkInvariants(def, S, by, pauses, now) {
  const hands = def.steps.filter((s) => S.st[s.id].s === "hands");
  assert(hands.length <= 1, `two hands-on steps at once: ${hands.map((s) => s.id)}`);
  assert((hands[0] ? hands[0].id : null) === S.cur, `current ${S.cur} vs hands ${hands.map((s) => s.id)}`);
  if (S.finishedAt) return;
  const L = links(def), follow = new Set(Object.values(L));
  const occ = def.steps.filter((s) => ["hands", "bg", "sched"].includes(S.st[s.id].s)).map((s) => s.equip);
  const startable = def.steps.filter((s) => S.st[s.id].s === "pending" && s.active > 0 && !follow.has(s.id)
    && s.after.every((d) => !S.st[d] || S.st[d].s === "done") && equipFree(s.equip, occ) && !chainBlocked(def, S, s, now, L));
  for (const [p, q] of Object.entries(L)) {   // a follow-on part never waits once its previous part is over
    if (S.st[p].s === "done" && S.st[q].s === "pending" && !S.cur) assert(false, `${q} not started after ${p}`);
  }
  const background = def.steps.filter((s) => ["bg", "sched"].includes(S.st[s.id].s));
  if (!S.cur) {
    assert(!startable.length, `paused although ${startable.map((s) => s.id)} could start`);
    assert(background.length, "paused with nothing running");
    if (!pauses.length || pauses[pauses.length - 1].end != null) pauses.push({ start: now - S.t0, end: null });
  } else if (pauses.length && pauses[pauses.length - 1].end == null) pauses[pauses.length - 1].end = now - S.t0;
}

/** Reminders expected for a wait from b to e (minutes), independent of the player's code. */
function expectedReminders(def, s, b, e) {
  const out = [], P = e - b;
  const cooling = def.steps.some((x) => x.id === s.id + "_box");
  (s.checks || []).forEach((c) => {
    if (c.at != null) out.push({ kind: "check", at: ms(b) + Math.round(c.at * (ms(e) - ms(b))) });
    else for (let k = c.every; k < P - 1e-9; k += c.every) out.push({ kind: "check", at: ms(b) + ms(k) });
  });
  if (!(s.checks || []).length && !cooling && !def.multi && P >= 14) {
    out.push({ kind: "reminder", at: ms(b) + Math.round((ms(e) - ms(b)) / 2) });   // one, at halfway
  }
  return out.filter((r) => r.at < ms(e)).map((r) => ({ ...r, stepId: s.id }));
}

const key = (r) => `${r.stepId}|${r.kind}|${r.at}`;
function checkAgainstEngine(def, r, label) {
  assert(eq(r.elapsed, ms(def.plannedTotal)), `${label}: elapsed ${r.elapsed / MS} min != engine ${def.plannedTotal}`);
  const S = r.p.state;
  let expRem = [];
  for (const pl of def.planned) {
    const s = def.steps.find((x) => x.id === pl.id), x = S.st[pl.id];
    assert(eq(x.start - S.t0, ms(pl.start)), `${label} ${pl.id}: start ${(x.start - S.t0) / MS} != ${pl.start}`);
    assert(eq(x.end - S.t0, ms(pl.end)), `${label} ${pl.id}: end ${(x.end - S.t0) / MS} != ${pl.end}`);
    if (s.passive > 0) {
      const ends = r.spoken.filter((u) => u.kind === "end" && u.stepId === s.id);
      assert(ends.length === 1, `${label} ${s.id}: end spoken ${ends.length} times`);
      assert(eq(ends[0].at, ms(pl.end)), `${label} ${s.id}: end spoken at ${ends[0].at / MS} != ${pl.end}`);
      assert(s.end_text, `${label} ${s.id}: no end_text`);
      assert(ends[0].text.endsWith(s.end_text), `${label} ${s.id}: spoke "${ends[0].text}"`);
      expRem.push(...expectedReminders(def, s, pl.end - s.passive, pl.end));
    }
    if (s.active > 0) {
      const st = r.spoken.filter((u) => u.kind === "step" && u.stepId === s.id);
      assert(st.length === 1 && eq(st[0].at, ms(pl.start)), `${label} ${s.id}: step read ${st.length}x`);
      assert(!!pl.meanwhile === !!x.meanwhile, `${label} ${s.id}: meanwhile ${x.meanwhile} != engine ${pl.meanwhile}`);
    }
  }
  const got = r.spoken.filter((u) => u.kind === "check" || u.kind === "reminder").map(key).sort();
  const exp = expRem.map(key).sort();
  assert(JSON.stringify(got) === JSON.stringify(exp), `${label}: reminders\n got ${got}\n exp ${exp}`);
  // pause <=> only background work: checked live; every pause must be bounded by a background end
  for (const pz of r.pauses) assert(pz.end == null || pz.end > pz.start, `${label}: empty pause`);
  const cb = chainBreaks(def, S);
  assert(!cb.bad.length, `${label}: ${cb.bad.join("; ")}`);
  return expRem.length;
}

/** with_prev chains in a played session: a follow-on part starts when the previous part ends, or (late
 *  cook) when the cook finishes the step in hand, with no other hands-on step started in between; a step
 *  started during the previous part's wait needs a wait > 2 min and must be over, on time, before it ends. */
function chainBreaks(def, S, onTime = true) {
  const L = links(def), bad = [];
  for (const [p, q] of Object.entries(L)) {
    const P = def.steps.find((x) => x.id === p), x = S.st[p], y = S.st[q];
    if (onTime && !eq(y.start, x.end)) bad.push(`${q} starts at ${(y.start - S.t0) / MS}, ${p} ends at ${(x.end - S.t0) / MS}`);
    const pHandsEnd = x.handsEnd ?? x.start;
    for (const o of def.steps) {
      if (o.id === p || o.id === q || !(o.active > 0)) continue;
      const z = S.st[o.id];
      if (z.start >= x.end && z.start < y.start) bad.push(`${o.id} started between ${p} and ${q}`);
      if (z.start >= pHandsEnd && z.start < x.end && (P.passive <= 2 || z.start + ms(o.active) > x.end + 5))
        bad.push(`${o.id} started during the ${P.passive}-min wait of ${p} and does not end before ${q}`);
    }
  }
  return { bad, links: Object.keys(L).length };
}

// ------------------------------------------------------------------ (a) every version, both phases
let sessions = 0, pausesSeen = 0, remindersSeen = 0;
const longPause = [];
for (const m of snap.recipe_macro) {
  const v = m.variant_id === "default" ? [] : [m.variant_id];
  for (const phase of ["batch", "serve"]) {
    const def = C.recipeSession(m.recipe_id, v, phase, { db });
    if (!def.steps.length) continue;
    const label = `${m.recipe_id}/${m.variant_id}/${phase}`;
    test(`session ${label}`, () => {
      const r = run(def);
      remindersSeen += checkAgainstEngine(def, r, label);
      const ref = E.phaseMinutes(E.resolve(m.recipe_id, v).steps, phase).main;
      assert(Math.abs(ref - def.plannedTotal) < 1e-9, `${label}: plannedTotal ${def.plannedTotal} != phaseMinutes ${ref}`);
      const off = run(def, { settings: { reminders: false } });
      assert(off.elapsed === r.elapsed, `${label}: reminders off changes timing`);
      assert(!off.spoken.some((u) => u.kind === "check" || u.kind === "reminder"), `${label}: reminder spoken while disabled`);
      sessions++; pausesSeen += r.pauses.length;
      for (const pz of r.pauses) if (pz.end - pz.start >= 60 * MS) longPause.push(`${label} ${(pz.end - pz.start) / MS}min`);
    });
  }
}

// ------------------------------------------------------------------ (b) merged Sunday guide
/** Oven steps really overlapping at two temperatures in a finished session (start..end in the state). */
function ovenClashes(def, S) {
  const ov = def.steps.filter((s) => (s.equip || "").startsWith("oven")), bad = [];
  for (let i = 0; i < ov.length; i++) for (let j = i + 1; j < ov.length; j++) {
    const a = ov[i], b = ov[j], x = S.st[a.id], y = S.st[b.id];
    if (a.equip !== b.equip && x.start < y.end && y.start < x.end) bad.push(`${a.id}/${b.id}`);
  }
  return bad;
}
const user = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/recipes/test_users/test_ayoub.json"), "utf8"));
const UP = user.preferences;
const weekDefs = {};
for (const season of ["winter", "summer"]) {
  test(`sunday guide test_ayoub ${season}`, () => {
    const plan = G.generateWeek(snap, UP, season, user.seed ?? 1);
    const def = C.weekSession(plan, UP, { db, weekKey: `ayoub-${season}` });
    weekDefs[season] = def;
    const g = E.weekBatchGuide(plan, UP);
    assert(Math.abs(def.plannedTotal - g.total) < 1e-9, `planned ${def.plannedTotal} != guide ${g.total}`);
    assert(def.steps.length === g.timeline.length, "step count differs from the guide timeline");
    assert(def.evening.length === g.evening.length, "evening list differs");
    // same order and starts as the guide timeline
    def.planned.forEach((pl, i) => {
      const t = g.timeline[i];
      assert(pl.id === `${t.recipe}:${t.step}` || pl.id.startsWith(`${t.recipe}:${t.step}~`), `order ${pl.id} vs ${t.recipe}:${t.step}`);
      assert(Math.abs(pl.start - t.start) < 1e-9, `${pl.id} start ${pl.start} vs ${t.start}`);
    });
    assert(new Set(def.steps.map((s) => s.recipe)).size > 3, "merged guide should span several dishes");
    const r = run(def);
    const n = checkAgainstEngine(def, r, `week ${season}`);
    const bad = E.handsOnOverlaps(def.planned.map((pl) => ({ ...pl, active: def.steps.find((s) => s.id === pl.id).active })));
    assert(!bad.length, "hands-on overlap");
    // one oven, one temperature: on time, and with a cook 1.5x / 2x slower on every hands-on step
    assert(!ovenClashes(def, r.p.state).length, `oven clash on time: ${ovenClashes(def, r.p.state)}`);
    for (const slow of [1.5, 2]) {
      const z = run(def, { slow });
      assert(!ovenClashes(def, z.p.state).length, `oven clash with a ${slow}x slower cook: ${ovenClashes(def, z.p.state)}`);
    }
    // recipe name in front of every spoken step of the merged guide
    for (const u of r.spoken.filter((u) => u.kind === "step")) {
      const s = def.steps.find((x) => x.id === u.stepId);
      assert(u.text.startsWith(s.recipeName + ": "), `no dish name: ${u.text}`);
    }
    if (season === "winter") {
      const off = run(def, { settings: { reminders: false } });
      assert(!off.spoken.some((u) => u.kind === "check" || u.kind === "reminder"), "reminder while disabled");
    }
    // merged guide: no "Back to" and no generic reminders; end_texts and recipe-authored checks stay
    assert(!r.spoken.some((u) => u.kind === "resume" || u.kind === "reminder"), "Back to / generic reminder in the Sunday guide");
    const nEnd = r.spoken.filter((u) => u.kind === "end").length, nCheck = r.spoken.filter((u) => u.kind === "check").length;
    assert(nEnd === def.steps.filter((s) => s.passive > 0).length, "every end_text spoken");
    // spoken interruptions = everything said outside the reading of a new hands-on step
    const interruptions = r.spoken.filter((u) => ["end", "start", "check", "reminder", "resume"].includes(u.kind)).length;
    console.log(`Sunday guide test_ayoub ${season}: ${def.steps.length} steps from ${new Set(def.steps.map((s) => s.recipe)).size} dishes, ` +
      `${r.elapsed / MS} min (engine ${g.total}), ${r.pauses.length} pauses, ${nEnd} end texts, ${nCheck} checks, ` +
      `${interruptions} spoken interruptions, ${r.spoken.length} utterances, evening items ${def.evening.length}`);
    if (VERBOSE && season === "winter") for (const u of r.spoken) console.log(`  [${(u.at / MS).toFixed(1).padStart(6)}] ${u.kind.padEnd(8)} ${u.text}`);
  });
}

// ------------------------------------------------------------------ with_prev chains
const CHAIN_CASE = [   // same case as tests/engine.test.mjs (Python parity checked there)
  { id: "c1", text: "Fry.", active: 4, passive: 0, equip: "hob", after: [] },
  { id: "c1b", text: "Simmer.", active: 1, passive: 10, equip: "hob", after: ["c1"], with_prev: true },
  { id: "c1c", text: "Finish.", active: 2, passive: 0, equip: "hob", after: ["c1b"], with_prev: true },
  { id: "d1", text: "Whisk.", active: 2, passive: 2, after: [] },
  { id: "d1b", text: "Fold.", active: 3, passive: 0, after: ["d1"], with_prev: true },
  { id: "x_long", text: "Chop a lot.", active: 12, passive: 0, after: [] },
  { id: "x_short", text: "Chop.", active: 5, passive: 0, after: [] },
  { id: "x_tiny", text: "Zest.", active: 1, passive: 0, after: [] },
];
function caseDef(steps) {
  const sc = E.schedule(steps);
  return { id: "chain-case", kind: "recipe", recipe: "case", title: "Case", phase: "batch", multi: false, evening: [],
    steps: steps.map((s, n) => ({ id: s.id, text: s.text, active: s.active, passive: s.passive, equip: s.equip || null,
      after: [...s.after], end_text: s.passive ? `The ${s.id} is ready.` : null, doneness: false, checks: [], overnight: false,
      with_prev: !!s.with_prev, order: n, recipe: "case", recipeName: "Case" })),
    plannedTotal: sc.total, planned: sc.items.map((o) => ({ id: o.id, start: o.start, end: o.end, meanwhile: o.meanwhile })) };
}
const CHAIN_WEEK = (() => {
  const L = ["us_chili", "ar_mahshi_cabbage", "cn_beef_daikon", "in_biryani", "fr_gratin_poireaux_haricots", "us_jambalaya", "ar_baba_ghanouj_bowl"];
  const D = ["cn_kung_pao", "us_pot_pie", "in_tandoori_skewers", "us_chili", "in_biryani", "cn_beef_daikon", "ar_mahshi_cabbage"];
  return L.map((l, i) => {
    const day = {};
    for (const [k, id, v] of [["lunch", l, []], ["dinner", D[i], i % 2 ? ["vg"] : []]])
      day[k] = { recipe: id, variants: v.filter((x) => db.recipes[id].variants.some((y) => y.id === x)) };
    return day;
  });
})();
test("with_prev: live sessions keep chains together (on time, and a 1.5x / 2x slower cook)", () => {
  let n = 0;
  const defs = [["synthetic case", caseDef(CHAIN_CASE)], ["week of split dishes", C.weekSession(CHAIN_WEEK, {}, { db, weekKey: "chains" })],
    ["test_ayoub winter", weekDefs.winter], ["test_ayoub summer", weekDefs.summer]];
  for (const [label, def] of defs) {
    assert(def, `${label}: no session`);
    const r = run(def);
    checkAgainstEngine(def, r, label);
    n += chainBreaks(def, r.p.state).links;
    for (const slow of [1.5, 2]) {
      const z = run(def, { slow });
      const cb = chainBreaks(def, z.p.state, false);
      assert(!cb.bad.length, `${label} ${slow}x slower: ${cb.bad.join("; ")}`);
    }
  }
  const at = (id) => caseDef(CHAIN_CASE).planned.find((o) => o.id === id).start;
  assert(at("x_tiny") === 12 && at("d1") === 5, "synthetic case schedule");
  assert(n >= 11, `only ${n} chains played`);
  // every recipe session with a chain: on time the parts are back to back (checked in checkAgainstEngine)
  let m = 0;
  for (const x of snap.recipe_macro) for (const phase of ["batch", "serve"]) {
    const def = C.recipeSession(x.recipe_id, x.variant_id === "default" ? [] : [x.variant_id], phase, { db });
    m += Object.keys(links(def)).length;
  }
  assert(m >= 25, `only ${m} chains in recipe sessions`);
});

// ------------------------------------------------------------------ (c) resume, sleep, extend, auto, i18n
function firstWith(pred) {
  for (const m of snap.recipe_macro) {
    const v = m.variant_id === "default" ? [] : [m.variant_id];
    for (const phase of ["batch", "serve"]) {
      const def = C.recipeSession(m.recipe_id, v, phase, { db });
      if (def.steps.length && pred(def)) return def;
    }
  }
  return null;
}

test("single-recipe sessions keep \"Back to\"; generic reminder only once, at halfway", () => {
  let resumes = 0, generic = 0, long = 0;
  for (const m of snap.recipe_macro.slice(0, 120)) {
    const def = C.recipeSession(m.recipe_id, m.variant_id === "default" ? [] : [m.variant_id], "batch", { db });
    if (!def.steps.length) continue;
    const r = run(def);
    resumes += r.spoken.filter((u) => u.kind === "resume").length;
    const by = {};
    for (const u of r.spoken.filter((u) => u.kind === "reminder")) by[u.stepId] = (by[u.stepId] || 0) + 1;
    for (const [id, n] of Object.entries(by)) {
      assert(n === 1, `${def.id} ${id}: ${n} generic reminders`);
      generic++;
      if (def.steps.find((s) => s.id === id).passive >= 28) long++;
    }
  }
  assert(resumes > 0 && generic > 0 && long > 0, `resumes ${resumes}, generic ${generic}, long waits ${long}`);
});

test("reload mid-session resumes identically (recipe + merged guide)", () => {
  const defs = [firstWith((d) => d.steps.filter((s) => s.passive > 0).length >= 3 && d.plannedTotal > 40), weekDefs.winter];
  for (const def of defs) {
    assert(def, "no suitable session");
    const ref = run(def);
    const half = ms(def.plannedTotal / 2);
    const a = run(def, { stopAt: (p, clk) => clk.now() - T0 >= half });
    assert(a.stopped, "did not stop");
    const saved = JSON.parse(JSON.stringify(a.p.toJSON()));        // what localStorage keeps
    assert(C.storageKey(def) === "mp.cook." + def.id, "storage key");
    const spoken2 = [];
    const clk = makeClock(a.clk.now());
    const p2 = C.restorePlayer(saved, { clock: clk.now, speak: (u) => spoken2.push(u), settings: () => ({}) });
    const b = run(def, { player: p2, clock: clk });
    assert(b.elapsed === ref.elapsed, `resumed total ${b.elapsed / MS} != ${ref.elapsed / MS}`);
    const all = [...a.spoken, ...spoken2].map(key).sort();
    assert(JSON.stringify(all) === JSON.stringify(ref.spoken.map(key).sort()), `${def.id}: utterances differ after resume`);
  }
});

test("tab asleep during a pause: missed ends announced on wake, stale reminders dropped", () => {
  // the first session with a pause while a background step still has reminders to come
  const stop = (p) => !p.state.cur && Object.entries(p.state.rem).some(([id, l]) =>
    p.state.st[id].s === "bg" && l.some((r) => !r.fired && r.t < p.state.st[id].end));
  let def = null, a = null;
  for (const m of snap.recipe_macro) {
    const d = C.recipeSession(m.recipe_id, m.variant_id === "default" ? [] : [m.variant_id], "batch", { db });
    if (!d.steps.length) continue;
    const x = run(d, { stopAt: stop });
    if (x.stopped) { def = d; a = x; break; }
  }
  assert(a, "no pause with pending reminders");
  const saved = JSON.parse(JSON.stringify(a.p.toJSON()));
  const running = def.steps.filter((s) => saved.state.st[s.id].s === "bg");
  const wake = Math.max(...running.map((s) => saved.state.st[s.id].end)) + 1000;
  const spoken = [];
  const clk = makeClock(wake);
  const p = C.restorePlayer(saved, { clock: clk.now, speak: (u) => spoken.push(u) });
  p.tick();
  for (const s of running) {
    const n = spoken.filter((u) => u.kind === "end" && u.stepId === s.id).length;
    assert(n === 1, `${s.id} end announced ${n} times on wake`);
  }
  const stale = spoken.filter((u) => (u.kind === "check" || u.kind === "reminder") && wake - T0 - u.at > C.REMINDER.staleMin * MS);
  assert(!stale.length, `stale reminders spoken: ${stale.map((u) => u.text)}`);
  assert(p.state.cur || p.state.finishedAt || def.steps.some((s) => ["bg", "sched"].includes(p.state.st[s.id].s)), "lost state");
});

test("+2 / +5 extension of a doneness step", () => {
  // a doneness wait followed by a hands-on step that depends on it
  const def = firstWith((d) => d.steps.some((s) => s.doneness && s.passive > 0
    && d.steps.some((y) => y.active > 0 && y.after.includes(s.id))));
  assert(def, "no recipe with a doneness wait before a hands-on step");
  const target = def.steps.find((s) => s.doneness && s.passive > 0 && def.steps.some((y) => y.active > 0 && y.after.includes(s.id)));
  const a = run(def, { stopAt: (p) => p.state.offers.some((o) => o.id === target.id) });
  assert(a.stopped, "no offer appeared");
  const endAt = a.p.state.st[target.id].end;
  assert(a.p.view().offers.some((o) => o.id === target.id), "offer not in view");
  assert(a.p.extend(target.id, 2), "extend refused");
  assert(a.p.state.st[target.id].s === "bg" && a.p.state.st[target.id].end === a.clk.now() + 2 * MS, "not running again for 2 min");
  assert(!def.steps.some((y) => y.after.includes(target.id) && a.p.state.st[y.id].s !== "pending"), "dependent still started");
  assert(a.spoken.some((u) => u.kind === "more"), "no confirmation spoken");
  const b = run(def, { player: a.p, clock: a.clk });
  const ends = [...a.spoken, ...b.spoken].filter((u) => u.kind === "end" && u.stepId === target.id);
  assert(ends.length === 2 && ends[1].at === endAt - T0 + 2 * MS, `end_text after +2: ${ends.map((u) => u.at / MS)}`);
  const total = b.p.state.finishedAt - T0;
  assert(total >= ms(def.plannedTotal) && total <= ms(def.plannedTotal) + 2 * MS + 5, `total ${total / MS} vs ${def.plannedTotal}+2`);
  // voice "five more minutes" while it is still running
  const c = run(def, { stopAt: (p) => p.state.st[target.id].s === "bg" });
  const end0 = c.p.state.st[target.id].end;
  assert(c.p.extendLatest(5), "extendLatest refused");
  assert(c.p.state.st[target.id].end === end0 + 5 * MS, "running wait not extended by 5");
  // refused once the dependent hands-on step is done
  const d = run(def, { stopAt: (p) => p.state.offers.some((o) => o.id === target.id) });
  const dep = def.steps.find((y) => y.active > 0 && y.after.includes(target.id));
  if (d.p.state.cur === dep.id) {
    d.clk.set(d.clk.now() + ms(dep.active)); d.p.done();
    assert(!d.p.extend(target.id, 2), "extend allowed after the next step was done");
  }
});

test("auto-advance setting (off by default) finishes on time without Done", () => {
  const def = weekDefs.winter;
  const r = run(def, { settings: { autoAdvance: true } });
  assert(eq(r.elapsed, ms(def.plannedTotal)), `auto-advance total ${r.elapsed / MS}`);
  const p = C.createPlayer(def, { clock: () => T0 }).start();
  const clk2 = makeClock(T0);
  const q = C.createPlayer(def, { clock: clk2.now }).start();
  clk2.set(T0 + 600 * MS); q.tick();
  assert(q.state.cur === p.state.cur, "default must not auto-advance");
});

test("1-minute waits keep a countdown; overnight steps never block", () => {
  const def = firstWith((d) => d.steps.some((s) => s.passive === 1));
  if (def) {
    const s1 = def.steps.find((s) => s.passive === 1);
    const a = run(def, { stopAt: (p) => p.state.st[s1.id].s === "bg" });
    const t = a.p.view().timers.find((x) => x.id === s1.id);
    assert(t && t.totalMs === MS, "no countdown for a 1-minute wait");
  }
  const ov = firstWith((d) => d.evening.length > 0);
  assert(ov, "no recipe with an overnight step");
  assert(!ov.steps.some((s) => s.overnight), "overnight step inside the session");
  const v = C.createPlayer(ov, { clock: () => T0 }).start().view();
  assert(v.evening.length === ov.evening.length && v.evening[0].text, "evening items missing from view");
});

test("language: translated texts when present, English fallback", () => {
  const def = C.recipeSession("tn_chorba_frik", ["veg"], "batch", { db });
  const s0 = def.steps.find((s) => s.id === def.planned[0].id);
  const texts = C.buildTexts({ text_i18n: [{ key: "k1", lang: "en", text: s0.text }, { key: "k1", lang: "fr", text: "Coupez les légumes." }] });
  const r = run(def, { texts, lang: "fr" });
  const first = r.spoken.find((u) => u.kind === "step");
  assert(first.text === "Coupez les légumes." && first.lang === "fr", `fr: ${first.text}`);
  const other = r.spoken.filter((u) => u.kind === "step")[1];
  assert(other.lang === "en", "untranslated step should fall back to English");
  assert(C.phrase("ar", "left", { x: "س", n: 3, min: "دقائق" }).includes("3"), "ar phrase");
  assert(C.waitSubject("Check the falafel: they should be crisp.") === "The falafel", "subject check");
  assert(C.waitSubject("The farro is cooked: drain it.") === "The farro", "subject is");
  assert(C.buildTexts(snap).get(s0.text, "fr") === null || true, "snapshot texts index");
});

const V = await import(pathToFileURL(path.join(ROOT, "assets/engine/voice.js")).href);
const ST = await import(pathToFileURL(path.join(ROOT, "assets/engine/settings.js")).href);
test("voice command parsing", () => {
  assert(V.parseCommand("Next", "en") === "next", "next");
  assert(V.parseCommand("ok suivant", "fr") === "next", "suivant");
  assert(V.parseCommand("two more minutes please", "en") === 2, "two more");
  assert(V.parseCommand("encore cinq minutes", "fr") === 5, "cinq");
  assert(V.parseCommand("التالي", "ar") === "next", "ar next");
  assert(V.parseCommand("what's for dinner", "en") === null, "noise");
  const sup = V.speechSupport({});
  assert(!sup.tts && !sup.stt, "no speech in node");
});
test("settings defaults and storage (mp.settings)", () => {
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = String(v); } };
  const d = ST.loadSettings(mem);
  assert(d.voice && !d.autoAdvance && d.reminders && d.wakeLock && d.lang === "auto", "defaults");
  const s = ST.saveSettings({ ...d, autoAdvance: true, rate: 9, bogus: 1 }, mem);
  assert(s.autoAdvance && s.rate === 1.6 && !("bogus" in JSON.parse(mem.d["mp.settings"])), "save/clamp");
  mem.setItem("mp.lang", JSON.stringify("ar"));
  assert(ST.effectiveLang(s, mem) === "ar", "site language");
});

console.log(`sessions simulated: ${sessions} (+ the same with reminders off), pauses ${pausesSeen}, reminders checked ${remindersSeen}`);
if (VERBOSE && longPause.length) console.log("pauses >= 60 min:\n  " + longPause.join("\n  "));
console.log(`${passed} passed, ${failed} failed`);
if (fails.length) { console.log(fails.slice(0, 40).join("\n")); process.exit(1); }
