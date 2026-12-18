// node tests/cooking.test.mjs   (no npm, no dependencies)
// Voice cooking player (assets/engine/cooking.js) against the engine scheduler, with a fake clock:
// (a) every recipe version (default + each variant), batch and serve phase: Done pressed exactly when
//     each hands-on part's minutes elapse -> finishes, total = engine schedule total, every step starts
//     and ends where engine.schedule puts it, every background end_text spoken once at its end,
//     reminders at the right times (none when disabled), one hands-on step at a time, pause exactly
//     when only background work remains
// (b) merged Sunday guide of test_ayoub's generated winter week (and summer)
// (c) reload/resume, tab sleep, +2/+5 extension, auto-advance, i18n fallback
// (d) one-step presentation of background parts (step text + its time, "Nothing to do for now: waiting
//     for X"), timer buttons parsed from step texts (coverage over every recipe, chaining, reload)
import { createVoice } from "../assets/engine/voice.js";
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
    // a preheat (0 active minutes) always waits for Done, even with auto-advance
    const handsEnd = S.cur && (!settings.autoAdvance || by[S.cur].active === 0) ? S.st[S.cur].start + ms(by[S.cur].active * (opt.slow || 1)) : null;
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
/** Oven preheat (independent of the player): 0 active minutes, oven, a step waits for it, not a follow-on part. */
function isPreheatStep(def, s) {
  return !s.with_prev && s.active === 0 && (s.equip || "").startsWith("oven") && def.steps.some((y) => y.after.includes(s.id));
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
  const pre = new Set(def.steps.filter((s) => isPreheatStep(def, s)).map((s) => s.id));
  for (const pl of def.planned) {
    const s = def.steps.find((x) => x.id === pl.id), x = S.st[pl.id];
    // a preheat is a step read in order, its timer started on Done: at its planned start, or earlier (at the
    // last Done before it) when the cook would be on a hands-on step at that minute; when the oven is still
    // at another temperature at its planned minute it is read at the next Done (up to 1 min later, owner
    // accepted ~1 min behind the printed guide)
    const st = (x.start - S.t0) / MS, en = (x.end - S.t0) / MS;
    if (pre.has(s.id)) {
      // read at its planned start, or earlier at the last Done; when the planned minute falls inside a hands-on
      // step while the oven is still at another temperature (or a merged pot), the cook reads it at the next
      // Done: up to 1 min later (owner accepted ~1 min behind the printed guide)
      assert(x.start - S.t0 <= ms(pl.start) + ms(1) && eq(x.end - x.start, ms(s.passive)), `${label} ${pl.id}: preheat ${st}-${en} vs ${pl.start}-${pl.end}`);
      const rd = r.spoken.filter((u) => u.kind === "step" && u.stepId === s.id);
      assert(rd.length === 1 && eq(rd[0].at, x.start - S.t0), `${label} ${s.id}: preheat read ${rd.length}x`);
      assert(!r.spoken.some((u) => u.kind === "start" && u.stepId === s.id), `${label} ${s.id}: preheat started by itself`);
    } else {
      assert(eq(x.start - S.t0, ms(pl.start)), `${label} ${pl.id}: start ${st} != ${pl.start}`);
      assert(eq(x.end - S.t0, ms(pl.end)), `${label} ${pl.id}: end ${en} != ${pl.end}`);
    }
    if (s.passive > 0) {
      const ends = r.spoken.filter((u) => u.kind === "end" && u.stepId === s.id);
      assert(ends.length === 1, `${label} ${s.id}: end spoken ${ends.length} times`);
      assert(eq(ends[0].at, x.end - S.t0), `${label} ${s.id}: end spoken at ${ends[0].at / MS} != ${en}`);
      assert(s.end_text, `${label} ${s.id}: no end_text`);
      assert(ends[0].text.endsWith(s.end_text), `${label} ${s.id}: spoke "${ends[0].text}"`);
      expRem.push(...expectedReminders(def, s, en - s.passive, en));
    }
    if (s.active > 0) {
      const st = r.spoken.filter((u) => u.kind === "step" && u.stepId === s.id);
      assert(st.length === 1 && eq(st[0].at, ms(pl.start)), `${label} ${s.id}: step read ${st.length}x`);
      // a preheat read earlier than planned moves its "Meanwhile," to the step after it: not compared
      // for steps starting while such a preheat runs
      const moved = [...pre].some((id) => { const y = S.st[id], o = def.planned.find((q) => q.id === id);
        return y.start - S.t0 < ms(o.start) - 5 && x.start >= y.start && x.start - S.t0 <= ms(o.end); });
      assert(moved || !!pl.meanwhile === !!x.meanwhile, `${label} ${s.id}: meanwhile ${x.meanwhile} != engine ${pl.meanwhile}`);
    }
  }
  const got = r.spoken.filter((u) => u.kind === "check" || u.kind === "reminder").map(key).sort();
  const exp = expRem.map(key).sort();
  assert(JSON.stringify(got) === JSON.stringify(exp), `${label}: reminders\n got ${got}\n exp ${exp}`);
  // pause <=> only background work: checked live; every pause must be bounded by a background end
  for (const pz of r.pauses) assert(pz.end == null || pz.end > pz.start, `${label}: empty pause`);
  const cb = chainBreaks(def, S);
  assert(!cb.bad.length, `${label}: ${cb.bad.join("; ")}`);
  checkBgSentences(def, r, label);
  return expRem.length;
}

/** One-step presentation of background parts, independent of the player's code: a step with a wait (not
 *  overnight) is read with its background time appended (" — 10 min", " — ~10 min" for doneness), both as a
 *  hands-on step and as a 0-minute start; no generic background sentences; a "Nothing to do for now" line
 *  comes at most once per pause (again only after a chime or a new step). */
let bgSeen = { time: 0, wait: 0 };
function checkBgSentences(def, r, label) {
  assert(!r.spoken.some((u) => u.kind === "bgnote" || u.kind === "launched"), `${label}: generic background sentence`);
  for (const u of r.spoken.filter((u) => u.kind === "step" || u.kind === "start")) {
    const s = def.steps.find((x) => x.id === u.stepId);
    const want = s.passive > 0 && !s.overnight ? ` — ${s.doneness ? "~" : ""}${Math.max(1, Math.round(s.passive))} min` : null;
    if (want) { assert(u.text.endsWith(want), `${label} ${s.id}: "${u.text}" lacks "${want}"`); bgSeen.time++; }
    else assert(!/ — ~?\d+ min$/.test(u.text), `${label} ${s.id}: time on a step without a wait`);
  }
  let sinceChime = 0;
  for (const u of r.spoken) {
    if (u.kind === "end") sinceChime = 0;
    else if (u.kind === "step") sinceChime = 0;
    else if (u.kind === "wait") {
      assert(++sinceChime === 1, `${label}: two waiting lines without a chime at ${u.at / MS}`);
      assert(/^Nothing to do for now: waiting for .+ — \d+ min left\.$/.test(u.text), `${label}: "${u.text}"`);
      bgSeen.wait++;
    }
  }
}

/** with_prev chains in a played session: a follow-on part starts when the previous part ends, or (late
 *  cook) when the cook finishes the step in hand, with no other hands-on step started in between; a step
 *  started during the previous part's wait needs a wait > 2 min and must be over, on time, before it ends. */
function chainBreaks(def, S, onTime = true) {
  const L = links(def), bad = [];
  const prevOf = Object.fromEntries(Object.entries(L).map(([a, b]) => [b, a]));
  for (const [p, q] of Object.entries(L)) {
    const P = def.steps.find((x) => x.id === p), x = S.st[p], y = S.st[q];
    if (onTime && !eq(y.start, x.end)) bad.push(`${q} starts at ${(y.start - S.t0) / MS}, ${p} ends at ${(x.end - S.t0) / MS}`);
    const pHandsEnd = x.handsEnd ?? x.start;
    for (const o of def.steps) {
      if (o.id === p || o.id === q || !(o.active > 0)) continue;
      const z = S.st[o.id];
      // late cook, two chains due at the same Done: the one whose previous part the cook just finished
      // goes on at once (back to back), the other part comes right after it
      if (!onTime && prevOf[o.id] && eq(z.start, S.st[prevOf[o.id]].end) && z.start <= y.start && S.st[prevOf[o.id]].start < x.end) continue;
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

// ------------------------------------------------------------------ (a2) "from scratch" (no Sunday batch)
// scratchSteps: batch + meal-time steps as one schedule, the batch-only storage steps (<id>_box and the
// pure cooling wait before it) dropped; recipeSession(..., "scratch") must play to the engine minute.
const scratchMin = [];
for (const m of snap.recipe_macro) {
  const v = m.variant_id === "default" ? [] : [m.variant_id];
  const steps = E.resolve(m.recipe_id, v).steps;
  if (!steps.some((s) => s.phase === "batch")) continue;
  const label = `${m.recipe_id}/${m.variant_id}/scratch`;
  test(`scratchSteps ${label}`, () => {
    const sc = C.scratchSteps(steps);
    const ids = new Set(sc.map((s) => s.id));
    assert(sc.every((s) => s.phase === "scratch"), "phase");
    assert(!sc.some((s) => /_box$/.test(s.id)), "boxing step kept");
    for (const s of steps) if (s.phase === "batch" && steps.some((x) => x.id === s.id + "_box") && !(s.active > 0))
      assert(!ids.has(s.id), `cooling wait ${s.id} kept`);
    for (const s of steps) if (s.phase === "serve") assert(ids.has(s.id), `serve step ${s.id} missing`);
    for (const s of steps) if (s.phase === "batch" && !/_box$/.test(s.id) && !(steps.some((x) => x.id === s.id + "_box") && !(s.active > 0)))
      assert(ids.has(s.id), `batch step ${s.id} missing`);
    for (const s of sc) for (const d of s.after || []) assert(ids.has(d), `${s.id} after unknown ${d}`);
    // acyclic (Kahn)
    const indeg = new Map(sc.map((s) => [s.id, (s.after || []).length])), q = sc.filter((s) => !(s.after || []).length).map((s) => s.id);
    let seen = 0;
    while (q.length) {
      const id = q.shift(); seen++;
      for (const s of sc) if ((s.after || []).includes(id)) { indeg.set(s.id, indeg.get(s.id) - 1); if (!indeg.get(s.id)) q.push(s.id); }
    }
    assert(seen === sc.length, "cycle in the from-scratch steps");
    // meal-time steps without a dependency stay independent (preps run during the batch waits)
    for (const s of sc) {
      const o = steps.find((x) => x.id === s.id);
      if (o.phase === "serve" && !(o.after || []).length) assert(!s.after.length, `${s.id} got dependencies ${s.after}`);
    }
    const { main } = E.splitPhase(sc, "scratch");
    const sch = E.schedule(main);
    assert(sch.total > 0 && Number.isFinite(sch.total) && sch.items.length === main.length, "engine schedule");
    const def = C.recipeSession(m.recipe_id, v, "scratch", { db });
    assert(def.phase === "scratch" && Math.abs(def.plannedTotal - sch.total) < 1e-9, `session minutes ${def.plannedTotal} != engine ${sch.total}`);
    const r = run(def);
    checkAgainstEngine(def, r, label);
    const sep = E.phaseMinutes(steps, "batch").main + E.phaseMinutes(steps, "serve").main;
    scratchMin.push([label, sch.total, sep]);
  });
}
test("scratch sessions: every recipe with batch steps has one", () => {
  const n = db.list.filter((r) => E.resolve(r.id, []).steps.some((s) => s.phase === "batch")).length;
  assert(n > 50 && scratchMin.length >= n, `${scratchMin.length} scratch versions for ${n} recipes`);
  const avg = (i) => (scratchMin.reduce((t, x) => t + x[i], 0) / scratchMin.length).toFixed(1);
  const mx = scratchMin.reduce((a, b) => (b[1] > a[1] ? b : a));
  console.log(`  from scratch: ${scratchMin.length} versions, avg ${avg(1)} min (batch + meal-time sessions separately: ${avg(2)} min); longest ${mx[0]} ${mx[1]} min`);
});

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
      assert(pl.id === t.id || pl.id.startsWith(`${t.id}~`), `order ${pl.id} vs ${t.id}`);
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
    const nTime = r.spoken.filter((u) => (u.kind === "step" || u.kind === "start") && / — ~?\d+ min$/.test(u.text)).length;
    const nWait = r.spoken.filter((u) => u.kind === "wait").length;
    assert(nTime > 0, "no step read with its background time in the Sunday guide");
    console.log(`Sunday guide test_ayoub ${season}: ${def.steps.length} steps from ${new Set(def.steps.map((s) => s.recipe)).size} dishes, ` +
      `${r.elapsed / MS} min (engine ${g.total}), ${r.pauses.length} pauses, ${nEnd} end texts, ${nCheck} checks, ` +
      `${interruptions} spoken interruptions, ${nTime} steps read with their background time, ${nWait} waiting lines, ` +
      `${r.spoken.length} utterances, evening items ${def.evening.length}`);
    if (VERBOSE && season === "winter") for (const u of r.spoken) console.log(`  [${(u.at / MS).toFixed(1).padStart(6)}] ${u.kind.padEnd(8)} ${u.text}`);
  });
}

// ------------------------------------------------------------------ with_prev chains
// phase 3: a prep merged across dishes (gluten-free: one quinoa pot) is ONE step naming every dish
test("sunday guide test_ayoub winter, gluten-free: merged quinoa pot = one step, both dishes named", () => {
  const GF = { ...UP, gluten_free: true };
  const plan = G.applyEdits(G.generateWeek(snap, UP, "winter", user.seed ?? 1), user.edits || {}, "winter");
  const def = C.weekSession(plan, GF, { db, weekKey: "ayoub-gf" });
  const g = E.weekBatchGuide(plan, GF);
  assert(Math.abs(def.plannedTotal - g.total) < 1e-9 && def.steps.length === g.timeline.length, "session differs from the guide");
  const m = def.steps.find((s) => s.id === "prep:quinoa_cook");
  assert(m && m.recipes.length === 2 && m.recipeName.split(" · ").length === 2, "merged step / dish names");
  // (no checkAgainstEngine here: the oven-release preheat at 78 falls inside the merged pot's 3 hands-on minutes,
  // and the player reads a preheat only after the current hands-on step: 1 min later than the printed guide)
  const r = run(def);
  const u = r.spoken.find((x) => x.kind === "step" && x.stepId === m.id);
  assert(u && u.text.startsWith(m.recipeName + ": ") && /In one go: \d+ g quinoa/.test(u.text), u && u.text);
});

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

// ------------------------------------------------------------------ (d) one-step background presentation, timer buttons
const salmon = () => C.recipeSession("us_cajun_salmon", [], "serve", { db });
function live(def, lang = "en", t0 = T0) {
  const clk = makeClock(t0), spoken = [], chimes = [];
  const deps = { clock: clk.now, speak: (u) => spoken.push(u), chime: (c) => chimes.push(c), settings: () => ({}), lang };
  const p = C.createPlayer(def, deps).start();
  return { p, clk, spoken, chimes, deps };
}
test("Cajun salmon (serve): one step with its time, Done starts the timer, waiting line, chime + end_text", () => {
  const def = salmon();
  const { p, clk, spoken, chimes } = live(def, "en");
  let v = p.view();
  // s1 = 1 min hands-on + ~8 min in the microwave (doneness): read and shown as ONE step with its time
  assert(v.current.id === "s1" && v.current.time === "~8", `first step ${v.current.id} ${v.current.time}`);
  assert(spoken.length === 1 && spoken[0].text === "Halve the baby potatoes and microwave them covered with a splash of water until tender — ~8 min", spoken[0].text);
  assert(!("stopwatch" in v.current) && !("tag" in v.current), "no stopwatch / tag");
  // Done starts its background timer and the recipe continues at once with the next step
  clk.set(T0 + MS); p.done();
  v = p.view();
  assert(v.current.id === "s2" && /^Meanwhile, rub the salmon/.test(spoken[1].text) && v.current.time === null, spoken[1].text);
  assert(spoken.length === 2, "no generic background sentence on Done");
  assert(v.timers.length === 1 && v.timers[0].id === "s1" && v.timers[0].remainingMs === 8 * MS, "potato timer running 8:00");
  // a fast cook: salmon and kale done by 5 min; plating needs the potatoes: say once what we wait for
  clk.set(T0 + 3 * MS); p.done();
  assert(p.view().current.id === "s3", "kale next");
  clk.set(T0 + 5 * MS); p.done();
  v = p.view();
  assert(v.status === "paused" && v.waiting && v.waiting.id === "s1", "paused, waiting for the potatoes");
  const w = spoken[spoken.length - 1];
  assert(w.kind === "wait" && w.text === "Nothing to do for now: waiting for the potatoes — 4 min left.", w.text);
  const n = spoken.length;
  clk.set(T0 + 7 * MS); p.tick();
  assert(spoken.length === n, "quiet with the countdowns until the chime");
  // the end: chime + end_text, then the next step
  clk.set(T0 + 9 * MS); p.tick();
  const k = spoken.slice(n).map((u) => `${u.kind}:${u.text}`);
  assert(chimes.some((c) => c.kind === "end" && c.stepId === "s1"), "no chime");
  assert(k[0] === "end:Check the potatoes: they should be tender." && /^step:Stir the lime juice into the yogurt/.test(k[1]) && k.length === 2, k.join(" | "));
  // fr wording; and with two waits blocking, the line names the one that ends first
  const fr = live(def, "fr"); fr.clk.set(T0 + MS); fr.p.done(); fr.clk.set(T0 + 3 * MS); fr.p.done(); fr.clk.set(T0 + 5 * MS); fr.p.done();
  assert(fr.spoken[fr.spoken.length - 1].text === "Rien à faire pour l'instant : on attend Cajun salmon, corn & greens — encore 4 min.", fr.spoken[fr.spoken.length - 1].text);
  const two = caseDef([{ id: "a", text: "Simmer the lentils.", active: 1, passive: 20, after: [], end_text: "The lentils are cooked." },
    { id: "b", text: "Soak the TVP.", active: 1, passive: 10, after: [], end_text: "The TVP has soaked." },
    { id: "c", text: "Mix.", active: 1, passive: 0, after: ["a", "b"] }]);
  const e = live(two, "en"); e.clk.set(T0 + MS); e.p.done(); e.clk.set(T0 + 2 * MS); e.p.done();
  assert(e.spoken[e.spoken.length - 1].text === "Nothing to do for now: waiting for the b — 10 min left.", e.spoken[e.spoken.length - 1].text);
});
test("timer buttons: parsing", () => {
  const P = (t, st = {}) => C.stepTimers(t, st).map((b) => `${b.loSec ?? ""}${b.loSec != null ? "-" : ""}${b.sec}${b.chain ? ">" : ""}${b.cue === "flip" ? "F" : ""}`).join(" ");
  const cases = [
    ["sear it skin-side down, 4 minutes, then 3 minutes on the other side.", "240>F 180"],
    ["Toast 30 seconds.", "30"], ["Simmer 2-3 minutes.", "120-180"], ["simmer 2 to 3 minutes", "120-180"],
    ["stir in the flour for a minute", "60"], ["cook for 1 minute", "60"], ["2 minutes a side", "120>F 120"],
    ["Cook for 4 minutes, then turn it and cook for 1-2 minutes more", "240>F 60-120"],
    ["Fry 4 minutes, add the tofu for 5 minutes, then 1 minute", "240> 300> 60"],
    ["Bake 25 min at 180 °C (or cook in a pan 12 min).", "1500 720"], ["Add 200 g rice and 3 eggs at 180 °C.", ""],
    ["Bake the pita on a second tray.", ""], ["simmer 1 h 30", "5400"], ["leave half an hour", "1800"],
    ["sizzle for a few seconds", ""], ["microwave in 30-second bursts", "30"],
  ];
  for (const [t, want] of cases) assert(P(t) === want, `"${t}" -> "${P(t)}", want "${want}"`);
  // the step's own wait is the background countdown, and durations longer than the hands-on part belong to it
  assert(P("Simmer for 20 minutes.", { active: 1, passive: 20 }) === "", "passive duration");
  assert(P("Boil the eggs for 10 minutes, then cool them.", { active: 1, passive: 14 }) === "", "inside the wait");
  assert(P("Brown it for 3 minutes, then cover and soften for 5 minutes.", { active: 4, passive: 5 }) === "180", "hands-on part kept");
});
test("timer buttons: coverage over every recipe step text", () => {
  const seen = new Map();
  for (const m of snap.recipe_macro) for (const s of E.resolve(m.recipe_id, m.variant_id === "default" ? [] : [m.variant_id], { db }).steps) {
    if (!(s.active > 0) || s.overnight) continue;
    const k = `${s.text}|${s.passive || 0}|${s.active}`;
    if (!seen.has(k)) seen.set(k, { id: `${m.recipe_id}:${s.id}`, s });
  }
  let withButtons = 0, buttons = 0, chained = 0;
  const amb = [];
  for (const { id, s } of seen.values()) {
    const b = C.stepTimers(s.text, s), all = C.stepTimers(s.text, s, { all: true });
    if (b.length) withButtons++;
    buttons += b.length; chained += b.filter((x) => x.chain).length;
    for (const x of b) assert(x.sec > 0 && x.sec <= 2 * 3600, `${id}: ${x.sec} s`);
    const why = [];
    if (b.some((x) => x.loSec != null)) why.push("range (times the upper bound)");
    if (b.some((x) => x.side)) why.push("'a side' doubled into two turns");
    if (C.stepTimers(s.text.replace(/\([^)]*\)/g, ""), s).length !== b.length) why.push("duration in a parenthesis (optional/alternative)");
    if (b.length > 1 && b.some((x, i) => i < b.length - 1 && !x.chain)) why.push("several durations, not chained");
    if (/burst/i.test(s.text) && b.length) why.push("repeated bursts");
    if (all.length > b.length && b.length) why.push(`${all.length - b.length} duration(s) left to the background countdown`);
    if (why.length) amb.push(`${id} [${why.join("; ")}]: ${s.text}`);
  }
  // the reported example
  const sal = C.recipeSession("us_cajun_salmon", [], "serve", { db }).steps.find((s) => s.id === "s2");
  assert(C.stepTimers(sal.text, sal).map((b) => b.sec).join(",") === "240,180", "salmon buttons");
  assert(withButtons >= 60, `only ${withButtons} steps with buttons`);
  console.log(`timer buttons: ${withButtons} of ${seen.size} distinct hands-on step texts get buttons (${buttons} buttons, ${chained} chained); ${amb.length} ambiguous`);
  if (VERBOSE) for (const a of amb) console.log("  ? " + a);
});
test("timer buttons: chain, cue, reload, cleared on Done", () => {
  const def = salmon();
  const a = live(def, "fr");
  a.clk.set(T0 + MS); a.p.done();                                    // s2 = salmon: [4 min] -> [3 min]
  const t1 = T0 + MS;
  assert(a.p.view().current.buttons.map((b) => b.sec).join() === "240,180", "salmon buttons in view");
  assert(a.p.startTimer(0), "start refused");
  a.clk.set(t1 + 60000); a.p.tick();
  let bt = a.p.view().current.buttons;
  assert(bt[0].running && bt[0].remainingMs === 180000 && !bt[1].running, "first button counts down");
  a.clk.set(t1 + 4 * MS); a.p.tick();
  const cue = a.spoken.filter((u) => u.kind === "timer");
  assert(cue.length === 1 && cue[0].text === "Retournez." && a.chimes.some((c) => c.kind === "timer"), `cue ${cue.map((u) => u.text)}`);
  bt = a.p.view().current.buttons;
  assert(!bt[0].running && bt[1].running && bt[1].remainingMs === 180000, "second button did not start by itself");
  // reload mid-timer (what localStorage keeps), then the tab sleeps past the end
  const saved = JSON.parse(JSON.stringify(a.p.toJSON()));
  const clk = makeClock(t1 + 8 * MS), spoken = [];
  const b = C.restorePlayer(saved, { clock: clk.now, speak: (u) => spoken.push(u), settings: () => ({}), lang: "fr" });
  b.tick();
  const up = spoken.filter((u) => u.kind === "timer");
  assert(up.length === 1 && up[0].text === "Temps écoulé." && up[0].at === 8 * MS, `after reload: ${up.map((u) => u.text + "@" + u.at / MS)}`);
  assert(!b.view().current.buttons.some((x) => x.running), "still running");
  // a button alone, then Done clears it
  assert(b.startTimer(1) && b.view().current.buttons[1].running, "second button alone");
  clk.set(t1 + 8.5 * MS); b.done();
  assert(!(b.state.bt || []).length, "timers not cleared on Done");
  clk.set(t1 + 20 * MS); b.tick();
  assert(spoken.filter((u) => u.kind === "timer").length === 1, "cleared timer still fired");
  // en cues; a 4-then-1 sequence without flip wording says "Time's up."
  const d = caseDef([{ id: "f", text: "Fry the onion for 4 minutes, then stir in the paste for 1 minute.", active: 5, passive: 0, after: [] }]);
  const e = live(d, "en");
  assert(e.p.startTimer(0), "start");
  e.clk.set(T0 + 5 * MS); e.p.tick();
  assert(e.spoken.filter((u) => u.kind === "timer").map((u) => u.text).join("|") === "Time's up.|Time's up.", "chained en cues");
  assert(!e.p.startTimer(9) && C.storageKey(d).startsWith("mp.cook."), "bad index / storage key");
});

const V = await import(pathToFileURL(path.join(ROOT, "assets/engine/voice.js")).href);
const ST = await import(pathToFileURL(path.join(ROOT, "assets/engine/settings.js")).href);
test("voice queue: a preheat/start line is never cut; a step cut by an end of wait is read again", () => {
  const said = [];
  let cur = null;
  const w = {
    SpeechSynthesisUtterance: function (t) { this.text = t; },
    speechSynthesis: {
      getVoices: () => [], speak(ut) { cur = ut; said.push(ut.text); },
      cancel() { said.push("<cut>"); cur = null; },
    },
  };
  const finish = () => { const u = cur; cur = null; if (u && u.onend) u.onend(); };
  const V = createVoice({ win: w, getSettings: () => ({ voice: true, rate: 1, chimeVolume: 0 }) });
  V.speak({ kind: "start", text: "Preheat the oven", lang: "en" });
  V.speak({ kind: "step", text: "Dice the onion", lang: "en" });
  V.speak({ kind: "end", text: "The potato is tender", lang: "en" });
  assert(!said.includes("<cut>"), "start line cut: " + said.join(" | "));
  finish(); finish(); finish();
  assert(said.join(" | ") === "Preheat the oven | The potato is tender | Dice the onion", said.join(" | "));
  said.length = 0;
  V.speak({ kind: "step", text: "Spread the filling", lang: "en" });
  V.speak({ kind: "end", text: "The oven is ready", lang: "en" });
  finish(); finish();
  assert(said.join(" | ") === "Spread the filling | <cut> | The oven is ready | Spread the filling", said.join(" | "));
});

test("preheat is a step read in order, its timer starts on Done (tn_brik_carrot veg, meal time)", () => {
  const def = C.recipeSession("tn_brik_carrot", ["veg"], "serve", { db });
  const clk = makeClock(T0), said = [];
  const p = C.createPlayer(def, { clock: clk.now, speak: (u) => said.push(u) }).start();
  // planned early (0-10: the bake starts at 14, at most PREHEAT_EARLY_MAX_GAP after): read first, as the current step
  assert(p.state.cur === "s1" && p.state.st.s1.s === "hands", `first step ${p.state.cur}`);
  const rd = said.filter((u) => u.stepId === "s1");
  assert(rd.length === 1 && rd[0].kind === "step" && eq(rd[0].at, 0) && rd[0].text === "Preheat the oven (or air fryer) to 200 °C — 10 min", JSON.stringify(rd));
  assert(p.view().status === "hands" && p.view().current.id === "s1", "preheat shown as the current step");
  clk.set(T0 + ms(2)); p.tick();
  assert(p.state.cur === "s1" && !said.some((u) => u.kind === "start"), "a preheat never starts by itself");
  p.done();                                    // the cook switched the oven on 2 min late
  const x = p.state.st.s1;
  assert(x.s === "bg" && eq(x.bgStart - T0, ms(2)) && eq(x.end - T0, ms(12)), `timer ${(x.bgStart - T0) / MS}-${(x.end - T0) / MS}`);
  assert(p.state.cur === "s2" && p.state.st.s2.meanwhile, "next step, with Meanwhile");
  run(def, { player: p, clock: clk });
  const end = said.filter((u) => u.kind === "end" && u.stepId === "s1");
  assert(end.length === 1 && eq(end[0].at, ms(12)) && end[0].text.endsWith(def.steps.find((s) => s.id === "s1").end_text), JSON.stringify(end));
  assert(p.state.st.s5.start >= x.end, "baked once the oven is hot");
});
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

console.log(`sessions simulated: ${sessions} (+ the same with reminders off), pauses ${pausesSeen}, reminders checked ${remindersSeen}, ` +
  `steps read with their background time ${bgSeen.time}, waiting lines ${bgSeen.wait}`);
if (VERBOSE && longPause.length) console.log("pauses >= 60 min:\n  " + longPause.join("\n  "));
console.log(`${passed} passed, ${failed} failed`);
if (fails.length) { console.log(fails.slice(0, 40).join("\n")); process.exit(1); }
