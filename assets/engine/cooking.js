// Voice cooking mode: the step player as a pure state machine (no DOM, no timers).
//
// The UI (cook.html) or a test drives it: player.tick() whenever time may have passed,
// player.done() when the cook taps Done or says "next", player.extend(id, 2|5) for "+2 / +5 min".
// Time comes from an injected clock (ms timestamps, Date.now() in the browser), so timers survive
// tab sleep: every deadline is an absolute timestamp and tick() replays whatever happened meanwhile.
// Speech and chime are injected callbacks; voice.js turns them into Web Speech / Web Audio calls.
//
// Scheduling = the engine scheduler (engine.js schedule) run online: at every decision point the
// player applies the same greedy rule (ready steps, equipment limits, one cook, longest remaining
// chain first, data order on ties, 0-minute hands-on steps may start while the cook is busy, oven
// preheats just in time). If the cook taps Done exactly when each hands-on part's minutes elapse,
// every step starts and ends exactly where engine.schedule puts it (tests/cooking.test.mjs).
// with_prev chains (parts of one split step): a follow-on part starts by itself the moment the
// previous part ends (end of its hands-on part or of its wait); the greedy rule only picks chain heads,
// and only when the whole chain fits: the cook is reserved for every coming hands-on part and for
// waits <= 2 min between two parts, so another hands-on step is only offered during a longer wait and
// only when it is over (on time) before the next part starts. A late cook: the next part waits for Done
// and then comes first.
// Docs: docs/cooking.md.
import * as E from "./engine.js";
import { PREFIX } from "../v2/store.js";   // localStorage prefix (sessions: PREFIX + "cook.<id>")

export const MS = 60000;
export const REMINDER = {
  halfwayMin: 14,      // waits >= 14 min without checks: one "about N minutes left" at halfway (single-recipe
                       // sessions only; the end itself is announced by end_text)
  staleMin: 2,         // after a tab sleep, reminders more than 2 min late are dropped (ends never are)
};
export const OFFER_MIN = 5;   // the +2 / +5 buttons stay offered 5 min after a doneness step ends

// ------------------------------------------------------------------ texts
export const PHRASES = {
  en: {
    meanwhile: "Meanwhile, ", back_to: "Back to: {x}", left: "{x}: about {n} {min} left.",
    min1: "minute", minN: "minutes", more: "OK, {n} more {min}.", finished: "All done. Well cooked!",
    also: "Now: {x}", tonight: "Tonight", morning: "Next morning", done: "Done", next: "next",
  },
  fr: {
    meanwhile: "Pendant ce temps, ", back_to: "On reprend : {x}", left: "{x} : encore environ {n} {min}.",
    min1: "minute", minN: "minutes", more: "D'accord, {n} {min} de plus.", finished: "C'est terminé. Bon appétit !",
    also: "Maintenant : {x}", tonight: "Ce soir", morning: "Demain matin", done: "Fait", next: "suivant",
  },
  ar: {
    meanwhile: "في الأثناء، ", back_to: "نعود إلى: {x}", left: "{x}: بقي حوالي {n} {min}.",
    min1: "دقيقة", minN: "دقائق", more: "حسنًا، {n} {min} إضافية.", finished: "انتهينا. بالهناء!",
    also: "الآن: {x}", tonight: "الليلة", morning: "صباح الغد", done: "تم", next: "التالي",
  },
};
export function phrase(lang, key, vars = {}) {
  const t = (PHRASES[lang] && PHRASES[lang][key]) || PHRASES.en[key] || key;
  return t.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : ""));
}
const minWord = (lang, n) => phrase(lang, n === 1 || (lang === "fr" && n < 2) ? "min1" : "minN");

/** Index of the snapshot's text_i18n rows (keys r.<recipe>.s.<step>[.end|.check.<n>], r.<recipe>.name...).
 *  A resolved step only carries its English text, so translations are found through the English
 *  text: any key whose English row equals it. Returns {get(enText, lang), key(key, lang)}. */
export function buildTexts(raw) {
  const byKey = {}, enKeys = new Map();
  for (const r of (raw && raw.text_i18n) || []) {
    (byKey[r.lang] ||= {})[r.key] = r.text;
    if (r.lang === "en") { if (!enKeys.has(r.text)) enKeys.set(r.text, []); enKeys.get(r.text).push(r.key); }
  }
  return {
    get(en, lang) {
      if (!en || !lang || lang === "en" || !byKey[lang]) return null;
      for (const k of enKeys.get(en) || []) if (byKey[lang][k]) return byKey[lang][k];
      return null;
    },
    key(k, lang) { return (byKey[lang] && byKey[lang][k]) || null; },
    langs() { return Object.keys(byKey); },
  };
}

/** First clause of a step text, for "Back to: ..." and timer labels. */
export function shortText(t, words = 8) {
  const s = String(t || "").split(/[,.;:!?،]/)[0].trim().split(/\s+/);
  return s.length > words ? s.slice(0, words).join(" ") + "…" : s.join(" ");
}

/** What a wait is about, for "The lentils: about 9 minutes left." (English end_text only). */
export function waitSubject(endText) {
  const t = String(endText || "");
  let m = /^check (?:on )?((?:the|your) [^:,.;]+?)(?::|,|\.|;| to | is | are | should )/i.exec(t);
  if (!m) m = /^((?:the|your) [^:,.;]+?) (?:is|are|has|have|should|will|can|looks?)\b/i.exec(t);
  if (!m) return null;
  return m[1][0].toUpperCase() + m[1].slice(1);
}

// ------------------------------------------------------------------ session definitions
const pick = (s) => ({ id: s.id, text: s.text, active: s.active || 0, passive: s.passive || 0,
  equip: s.equip || null, after: [...(s.after || [])], end_text: s.end_text || null, doneness: !!s.doneness,
  checks: (s.checks || []).map((c) => ({ ...c })), overnight: !!s.overnight, with_prev: !!s.with_prev });

function finishDef(def, main, evening, db) {
  const sched = main.length ? E.schedule(main) : { items: [], total: 0 };
  const nb = {};
  for (const o of sched.items) if (o.not_before != null) nb[o.id] = o.not_before;
  def.steps = main.map((s, n) => ({ ...pick(s), order: n, recipe: s.recipe || def.recipe,
    recipeName: (db.recipes[s.recipe || def.recipe] || {}).name || "", ...(s.id in nb ? { notBefore: nb[s.id] } : {}) }));
  def.evening = evening.map((s) => ({ ...pick(s), recipe: s.recipe || def.recipe,
    recipeName: (db.recipes[s.recipe || def.recipe] || {}).name || "" }));
  def.plannedTotal = sched.total;
  def.planned = sched.items.map((o) => ({ id: o.id, start: o.start, end: o.end, meanwhile: o.meanwhile }));
  return def;
}

/** One recipe version, one phase ("batch" = cooking day, "serve" = meal time). */
export function recipeSession(recipeId, variants = [], phase = "batch", opts = {}) {
  const db = opts.db;
  const r = db.recipes[recipeId];
  if (!r) throw new Error(`unknown recipe ${recipeId}`);
  const res = E.resolve(recipeId, variants, { db, glutenFree: !!opts.glutenFree });
  const { evening, main } = E.splitPhase(res.steps, phase);
  return finishDef({ id: `${recipeId}|${(variants || []).join("+") || "default"}|${phase}`, kind: "recipe",
    recipe: recipeId, variants: [...(variants || [])], phase, title: r.name, multi: false }, main, evening, db);
}

/** The merged Sunday guide of a week: engine.weekBatchGuide's merged, namespaced batch steps
 *  ("<recipe>:<step>", identical steps of two versions shared, sqrt servings scaling), scheduled
 *  with the same equipment limits. plan = 7 day objects {slot: {recipe, variants}}. */
export function weekSession(plan, prefs = {}, opts = {}) {
  const db = opts.db;
  const g = E.weekBatchGuide(plan, prefs, { db, withSteps: true });
  const { evening, main } = E.splitPhase(g.steps, "batch");
  const def = finishDef({ id: `week-${opts.weekKey || "current"}`, kind: "week", title: opts.title || "Sunday batch",
    phase: "batch", multi: true, guideTotal: g.total, portions: g.portions, warnings: g.warnings }, main, evening, db);
  return def;
}

// ------------------------------------------------------------------ player
const clone = (o) => JSON.parse(JSON.stringify(o));

function prepare(def) {
  const by = {}, succ = {};
  def.steps.forEach((s) => { by[s.id] = s; });
  for (const s of def.steps) for (const d of s.after) if (by[d]) (succ[d] ||= []).push(s.id);
  const memo = {};
  const tail = (i) => {
    if (!(i in memo)) { const s = by[i]; memo[i] = s.active + s.passive + Math.max(0, ...(succ[i] || []).map(tail)); }
    return memo[i];
  };
  for (const s of def.steps) tail(s.id);
  const ids = new Set(def.steps.map((s) => s.id));
  // with_prev chains (engine.chainLinks): next[id] = follow-on part, prev[follow-on] = id
  const next = E.chainLinks(def.steps), prev = {};
  for (const [a, b] of Object.entries(next)) prev[b] = a;
  const chain = (h) => { const c = [by[h]]; while (next[c[c.length - 1].id]) c.push(by[next[c[c.length - 1].id]]); return c; };
  const heads = def.steps.filter((s) => next[s.id] && !prev[s.id]).map((s) => s.id);
  return { by, succ, tail: memo, cooling: new Set(def.steps.filter((s) => ids.has(s.id + "_box")).map((s) => s.id)),
    next, prev, chain, heads };
}

function equipFree(e, occ) {
  if (!e) return true;
  const kind = e.split(":")[0];
  const busy = occ.filter((x) => x && x.split(":")[0] === kind);
  if (kind === "oven") {
    if (!busy.length) return true;
    const temps = new Set(busy);
    return temps.size === 1 && temps.has(e) && busy.length < E.OVEN_TRAYS;
  }
  return busy.length < (E.CAPACITY[kind] ?? 99);
}

const isPreheat = (s, P) => !s.with_prev && s.active === 0 && (s.equip || "").startsWith("oven") && (P.succ[s.id] || []).length > 0;
const mins = (m) => Math.round(m * MS);

/** New session state (plain JSON, persisted as localStorage 'mp.cook.<def.id>'). */
export function newState(def, t0) {
  const st = {};
  for (const s of def.steps) st[s.id] = { s: "pending" };
  return { v: 1, t0, t: t0, st, cur: null, announced: [], offers: [], rem: {}, finishedAt: null, log: [] };
}

/**
 * createPlayer(def, deps)
 *  deps.clock()            -> ms timestamp (default Date.now)
 *  deps.speak(u)           u = {kind: step|end|start|check|reminder|resume|info|more, text, lang, stepId, at}
 *  deps.chime(c)           c = {kind: "end", stepId, at}
 *  deps.settings()         -> {autoAdvance, reminders} (read live; default autoAdvance off, reminders on)
 *  deps.texts              buildTexts(snapshot) (optional), deps.lang "en"|"fr"|"ar"
 *  deps.state              saved state to resume (player.toJSON().state)
 */
export function createPlayer(def, deps = {}) {
  const clock = deps.clock || (() => Date.now());
  const speakCb = deps.speak || (() => {});
  const chimeCb = deps.chime || (() => {});
  const settings = () => ({ autoAdvance: false, reminders: true, ...(deps.settings ? deps.settings() : {}) });
  const texts = deps.texts || null;
  let lang = deps.lang || "en";
  const P = prepare(def);
  let S = deps.state ? clone(deps.state) : null;

  // --- text helpers
  const tr = (en) => {
    const x = texts && texts.get(en, lang);
    return x ? { text: x, lang } : { text: en || "", lang: "en" };
  };
  const recipeName = (s) => {
    const x = texts && texts.key(`r.${s.recipe}.name`, lang);
    return x ? { text: x, lang } : { text: s.recipeName || s.recipe || "", lang: "en" };
  };
  function stepLine(s, meanwhile) {
    const t = tr(s.text);
    let txt = t.text;
    if (meanwhile && !/^(meanwhile|while|pendant|في الأثناء)/i.test(txt)) {
      txt = phrase(t.lang, "meanwhile") + (t.lang === "en" || t.lang === "fr" ? txt[0].toLowerCase() + txt.slice(1) : txt);
    }
    if (def.multi) txt = recipeName(s).text + ": " + txt;
    return { text: txt, lang: t.lang };
  }
  function subjectOf(s) {
    const t = tr(s.end_text);
    if (t.lang === "en") { const x = waitSubject(s.end_text); if (x) return { text: x, lang: "en" }; }
    return recipeName(s);
  }

  // --- emission (suppressed while simulating ahead)
  let sim = false;
  function say(kind, s, u, at) {
    if (sim) return;
    const msg = { kind, text: u.text, lang: u.lang, stepId: s ? s.id : null, at: at - S.t0 };
    S.log.push({ kind, stepId: msg.stepId, at: msg.at });
    speakCb(msg);
  }

  // --- reminders of one wait (background part from b to e)
  function planReminders(s, b, e) {
    const list = [], P_ = (e - b) / MS;
    (s.checks || []).forEach((c, n) => {
      if (c.at != null) list.push({ t: b + Math.round(c.at * (e - b)), kind: "check", n });
      else if (c.every) for (let k = c.every; k < P_ - 1e-9; k += c.every) list.push({ t: b + mins(k), kind: "check", n });
    });
    // generic reminder: one at halfway, never in the merged Sunday guide (it already speaks a lot)
    if (!(s.checks || []).length && !P.cooling.has(s.id) && !def.multi && P_ >= REMINDER.halfwayMin) {
      list.push({ t: b + Math.round((e - b) / 2), kind: "reminder", left: Math.round(P_ / 2) });
    }
    list.sort((x, y) => x.t - y.t);
    S.rem[s.id] = list;
  }
  function fireReminder(s, r, at) {
    r.fired = true;
    if (!settings().reminders) return;
    if (clock() - at > REMINDER.staleMin * MS) return;      // tab was asleep: stale, skip silently
    if (r.kind === "check") say("check", s, tr(s.checks[r.n].text), at);
    else {
      const sub = subjectOf(s);
      say("reminder", s, { text: phrase(sub.lang, "left", { x: sub.text, n: r.left, min: minWord(sub.lang, r.left) }),
        lang: sub.lang }, at);
    }
  }

  // --- the online scheduler
  // A just-in-time preheat keeps the engine's bookkeeping: for the scheduler it holds the oven from
  // the moment the greedy rule picked it (reservedAt) for its passive minutes (until vEnd), exactly as
  // engine.schedule does before shifting preheats; its real run later (deferred) holds nothing.
  function occupying() {
    const o = [];
    for (const s of def.steps) {
      const x = S.st[s.id];
      if (x.s === "hands" || (x.s === "bg" && !x.deferred) || (x.s === "sched" && x.vEnd > S.t)) o.push(s.equip);
    }
    return o;
  }
  function readyList(t) {
    const occ = occupying();
    const res = reservations(t);
    return def.steps.filter((s) => S.st[s.id].s === "pending" && !P.prev[s.id]
      && s.after.every((d) => !S.st[d] || S.st[d].s === "done")
      && (s.notBefore == null || t >= S.t0 + mins(s.notBefore))
      && equipFree(s.equip, occ) && !ovenOther(s).length && (S.cur === null || s.active === 0)
      && fits(s, t, res));
  }
  /** Predicted end (on time from now) of a hands-on part that is running. */
  const handsEnd = (s, x, t) => Math.max(x.start + mins(s.active), t + 1);
  /** What the scheduler must keep free from now on (engine bookkeeping, in ms):
   *  equip = items {start, end, equip} running or reserved; cook = [start, end] intervals in which the
   *  cook is busy (current hands-on step) or reserved for a coming part of a chain in progress. */
  function reservations(t) {
    const equip = [], cook = [];
    for (const s of def.steps) {
      const x = S.st[s.id];
      if (x.s === "hands") equip.push({ start: x.start, end: handsEnd(s, x, t) + mins(s.passive), equip: s.equip });
      else if (x.s === "bg" && !x.deferred) equip.push({ start: x.start ?? x.bgStart, end: x.end, equip: s.equip });
      else if (x.s === "sched" && x.vEnd > t) equip.push({ start: x.reservedAt, end: x.vEnd, equip: s.equip });
    }
    if (S.cur) { const s = P.by[S.cur], x = S.st[S.cur]; cook.push([x.start, handsEnd(s, x, t)]); }
    for (const h of P.heads) {
      const c = P.chain(h);
      const k0 = c.findIndex((s) => S.st[s.id].s !== "done");
      if (k0 < 0 || (k0 === 0 && S.st[c[0].id].s === "pending")) continue;   // finished / not started
      let st;
      const s0 = c[k0], x0 = S.st[s0.id], last0 = k0 === c.length - 1;
      if (x0.s === "hands") {
        const he = handsEnd(s0, x0, t);
        st = he + mins(s0.passive);
        if (!last0 && s0.passive <= E.WITH_PREV_HOLD && s0.passive > 0) cook.push([he, st]);
      } else if (x0.s === "bg") {
        st = x0.end;
        if (!last0 && s0.passive <= E.WITH_PREV_HOLD) cook.push([x0.bgStart, st]);
      } else {                                 // a part due now that waits for the cook or its equipment
        st = S.cur ? handsEnd(P.by[S.cur], S.st[S.cur], t) : t;
        const hold = mins(s0.active) + (!last0 && s0.passive <= E.WITH_PREV_HOLD ? mins(s0.passive) : 0);
        if (hold > 0) cook.push([st, st + hold]);
        equip.push({ start: st, end: st + mins(s0.active + s0.passive), equip: s0.equip });
        st += mins(s0.active + s0.passive);
      }
      for (let k = k0 + 1; k < c.length; k++) {
        const s = c[k], dur = mins(s.active + s.passive);
        const hold = mins(s.active) + (k < c.length - 1 && s.passive <= E.WITH_PREV_HOLD ? mins(s.passive) : 0);
        if (hold > 0) cook.push([st, st + hold]);
        equip.push({ start: st, end: st + dur, equip: s.equip });
        st += dur;
      }
    }
    return { equip, cook };
  }
  /** engine plan(): can s (a single step or the head of a chain) start at t without touching what is
   *  reserved? Later parts need their other dependencies finished now. */
  function fits(s, t, res) {
    const c = P.chain(s.id), inside = new Set(), ivs = [], extra = [];
    let st = t;
    for (let k = 0; k < c.length; k++) {
      const y = c[k], dur = mins(y.active + y.passive);
      if (k && !y.after.every((d) => inside.has(d) || !S.st[d] || S.st[d].s === "done")) return false;
      if (!E.equipOk(y.equip, st, dur, res.equip.concat(extra))) return false;
      const hold = mins(y.active) + (k < c.length - 1 && y.passive <= E.WITH_PREV_HOLD ? mins(y.passive) : 0);
      if (hold > 0) ivs.push([st, st + hold]);
      extra.push({ start: st, end: st + dur, equip: y.equip });
      inside.add(y.id);
      st += dur;
    }
    return !ivs.some(([a, b]) => res.cook.some(([x, y]) => a < y && x < b));
  }
  /** Follow-on parts whose previous part has ended start at once (the cook and the equipment allowing). */
  function startFollowers(t) {
    for (const s of def.steps) {
      const pv = P.prev[s.id];
      if (!pv || S.st[s.id].s !== "pending" || S.st[pv].s !== "done") continue;
      if (!s.after.every((d) => !S.st[d] || S.st[d].s === "done")) continue;
      if (s.active > 0 && S.cur !== null) continue;
      if (!equipFree(s.equip, occupying()) || ovenOther(s).length) continue;
      startStep(s, t);
    }
  }
  /** Steps really in the oven (hands-on or waiting, incl. a just-in-time preheat that is running) at
   *  another temperature than s: the oven holds one temperature at a time. */
  function ovenOther(s) {
    if (!(s.equip || "").startsWith("oven")) return [];
    return def.steps.filter((y) => y.id !== s.id && (y.equip || "").startsWith("oven") && y.equip !== s.equip
      && (S.st[y.id].s === "hands" || S.st[y.id].s === "bg"));
  }
  function startBg(s, t, kindSpoken) {
    const x = S.st[s.id];
    if (s.passive > 0) {
      Object.assign(x, { s: "bg", start: x.start ?? t, bgStart: t, end: t + mins(s.passive) });
      planReminders(s, t, x.end);
    } else Object.assign(x, { s: "done", start: x.start ?? t, end: t });
    if (kindSpoken) say(kindSpoken, s, def.multi ? stepLine(s, false) : tr(s.text), t);
  }
  function startStep(s, t) {
    const x = S.st[s.id];
    if (s.active > 0) {
      Object.assign(x, { s: "hands", start: t, meanwhile: false });
      S.cur = s.id;
      return;                                  // read aloud at the end of choose(t)
    }
    if (!sim && isPreheat(s, P)) {
      const need = predictNeed(s, t);
      const at = Math.max(t, need - mins(s.passive));
      if (at > t) { Object.assign(x, { s: "sched", reservedAt: t, vEnd: t + mins(s.passive), at }); return; }
    }
    startBg(s, t, "start");
  }
  function presentCurrent(t) {
    const s = P.by[S.cur], x = S.st[S.cur];
    // "Meanwhile," once per background job: the first hands-on step that starts while it runs
    // (after every 0-minute start of this instant, like the engine's post-pass)
    const bg = def.steps.filter((y) => S.st[y.id].s === "bg" && y.passive > 0 && !S.announced.includes(y.id)
      && S.st[y.id].bgStart <= t && t < S.st[y.id].end).map((y) => y.id);
    x.meanwhile = bg.length > 0;
    S.announced.push(...bg);
    say("step", s, stepLine(s, x.meanwhile), t);
  }
  function choose(t) {
    const before = S.cur;
    choose1(t);
    if (S.cur && S.cur !== before) presentCurrent(t);
  }
  function choose1(t) {
    for (let guard = 0; guard < 10000; guard++) {
      startFollowers(t);
      const ready = readyList(t);
      if (!ready.length) break;
      let b = ready[0];
      for (const s of ready) {
        const a = P.tail[s.id], c = P.tail[b.id];
        if (a > c || (a === c && s.order < b.order)) b = s;
      }
      startStep(b, t);
    }
    if (!S.finishedAt && def.steps.every((s) => S.st[s.id].s === "done")) {
      S.finishedAt = t;
      say("info", null, { text: phrase(lang, "finished"), lang }, t);
    }
  }
  /** When would the first user of preheat s start if the cook keeps to the minutes from now on? */
  function predictNeed(s, t) {
    const saved = S, savedSim = sim;
    S = clone(S); sim = true;
    try {
      startBg(s, t, null);
      choose(t);
      const users = P.succ[s.id];
      for (let guard = 0; guard < 100000; guard++) {
        const hit = users.filter((u) => S.st[u].s !== "pending").map((u) => S.st[u].start);
        if (hit.length) return Math.min(...hit);
        const e = nextEvent();
        if (e == null) break;
        step(Math.max(e, S.t));
      }
      return t + mins(s.passive);
    } finally { S = saved; sim = savedSim; }
  }

  function finishHands(t) {
    const s = P.by[S.cur], x = S.st[S.cur];
    S.cur = null;
    x.handsEnd = t;
    if (s.passive > 0) {
      Object.assign(x, { s: "bg", bgStart: t, end: t + mins(s.passive) });
      planReminders(s, t, x.end);
    } else Object.assign(x, { s: "done", end: t });
    // a dependent step was carried out: its predecessor can no longer get +2/+5
    S.offers = S.offers.filter((o) => !s.after.includes(o.id));
  }

  // --- events
  function nextEvent() {
    let e = null;
    const m = (v) => { if (v != null && (e === null || v < e)) e = v; };
    for (const s of def.steps) {
      const x = S.st[s.id];
      if (x.s === "bg") m(x.end);
      else if (x.s === "sched") { m(x.at); if (x.vEnd > S.t) m(x.vEnd); }
      else if (x.s === "hands" && s.active > 0 && (sim || settings().autoAdvance)) m(x.start + mins(s.active));
      else if (x.s === "pending" && s.notBefore != null && S.t0 + mins(s.notBefore) > S.t) m(S.t0 + mins(s.notBefore));
    }
    if (!sim) {
      for (const [id, list] of Object.entries(S.rem)) {
        if (S.st[id].s !== "bg") continue;
        for (const r of list) if (!r.fired && r.t < S.st[id].end) { m(r.t); break; }
      }
      for (const o of S.offers) m(o.until);
    }
    return e;
  }
  function step(e, noChoose = false) {
    S.t = Math.max(S.t, e);
    const t = S.t;
    let ended = false;
    for (const s of def.steps) {
      const x = S.st[s.id];
      if (x.s === "bg" && x.end <= t) {
        x.s = "done";
        if (s.passive > 0 && !sim) {
          chimeCb({ kind: "end", stepId: s.id, at: x.end - S.t0 });
          const u = s.end_text ? tr(s.end_text) : { text: shortText(s.text), lang: "en" };
          say("end", s, def.multi ? { text: recipeName(s).text + ": " + u.text, lang: u.lang } : u, x.end);
          ended = true;
          if (s.doneness) S.offers.push({ id: s.id, until: x.end + OFFER_MIN * MS });
        }
      }
    }
    for (const s of def.steps) {
      const x = S.st[s.id];
      if (x.s === "sched" && x.at <= t) {
        // a late cook: another temperature is still in the oven, so the preheat waits until it leaves
        const other = ovenOther(s);
        if (other.length) {
          x.at = Math.max(t + 1000, ...other.map((y) => (S.st[y.id].s === "bg" ? S.st[y.id].end
            : S.st[y.id].start + mins(y.active))));
          continue;
        }
        x.start = x.at; x.deferred = true; startBg(s, x.at, "start");
      }
    }
    if (S.cur && P.by[S.cur].active > 0 && (sim || settings().autoAdvance)
      && S.st[S.cur].start + mins(P.by[S.cur].active) <= t) { finishHands(t); noChoose = false; }
    if (!sim) {
      for (const [id, list] of Object.entries(S.rem)) {
        if (S.st[id].s !== "bg") continue;
        for (const r of list) if (!r.fired && r.t <= t && r.t < S.st[id].end) fireReminder(P.by[id], r, r.t);
      }
      S.offers = S.offers.filter((o) => o.until > t);
    }
    const before = S.cur;
    if (!noChoose) choose(t);
    // a background end interrupted the current reading: say where we were (not when Done follows now;
    // not in the merged Sunday guide, where the dish name in front of each line is enough)
    if (ended && !noChoose && S.cur && S.cur === before && !sim && !def.multi) {
      const s = P.by[S.cur];
      const u = tr(s.text);
      say("resume", s, { text: phrase(u.lang, "back_to", { x: shortText(u.text) }), lang: u.lang }, t);
    }
  }
  function runUntil(now, deferAtNow = false) {
    for (let guard = 0; guard < 100000; guard++) {
      const e = nextEvent();
      if (e === null || e > now) break;
      step(e, deferAtNow && e >= now);
    }
    S.t = Math.max(S.t, now);
  }

  // --- public API
  const api = {
    def,
    get state() { return S; },
    start() {
      if (!S) S = newState(def, clock());
      if (!S.started) { S.started = true; choose(S.t); }
      return api;
    },
    tick() { if (!S) return api; runUntil(clock()); return api; },
    /** The cook finished the current hands-on step (Done button or "next"). */
    done() {
      if (!S) return false;
      const now = clock();
      runUntil(now, true);
      if (!S.cur) { choose(now); return false; }
      finishHands(now);
      choose(now);
      return true;
    },
    /** +2 / +5 minutes on a doneness step that just ended (or is still running). */
    extend(id, minutes) {
      if (!S) return false;
      const now = clock();
      runUntil(now);
      const s = P.by[id], x = S.st[id];
      if (!s || !x) return false;
      if (x.s === "bg") { x.end = Math.max(x.end, now) + mins(minutes); return api._more(s, minutes, now); }
      if (x.s !== "done" || !S.offers.some((o) => o.id === id)) return false;
      const deps = def.steps.filter((y) => y.after.includes(id) && S.st[y.id].s !== "pending");
      // only undo what the cook has not carried out: the current hands-on step, or a 0-minute start
      // (cooling, preheat) that is still running
      if (deps.some((y) => !(S.cur === y.id || (y.active === 0 && S.st[y.id].s !== "done")))) return false;
      for (const y of deps) {               // undo what started because the step had ended
        if (S.cur === y.id) S.cur = null;
        S.st[y.id] = { s: "pending" };
        delete S.rem[y.id];
      }
      Object.assign(x, { s: "bg", end: now + mins(minutes) });
      S.offers = S.offers.filter((o) => o.id !== id);
      const r = api._more(s, minutes, now);
      choose(now);
      return r;
    },
    _more(s, minutes, now) {
      say("more", s, { text: phrase(lang, "more", { n: minutes, min: minWord(lang, minutes) }), lang }, now);
      return true;
    },
    /** "two more minutes" by voice: the most recent offer (or the running doneness step ending first). */
    extendLatest(minutes) {
      if (!S) return false;
      runUntil(clock());
      const o = S.offers[S.offers.length - 1];
      if (o) return api.extend(o.id, minutes);
      const run = def.steps.filter((s) => S.st[s.id].s === "bg" && s.doneness).sort((a, b) => S.st[a.id].end - S.st[b.id].end);
      return run.length ? api.extend(run[0].id, minutes) : false;
    },
    dismissOffer(id) { if (S) S.offers = S.offers.filter((o) => o.id !== id); },
    setLang(l) { lang = l; },
    nextEventAt() { return S ? nextEvent() : null; },
    /** Plain model for the UI. */
    view() {
      const now = clock();
      if (!S) return { status: "idle", evening: def.evening };
      const cur = S.cur ? P.by[S.cur] : null;
      const timers = [];
      for (const s of def.steps) {
        const x = S.st[s.id];
        if (x.s === "bg") timers.push({ id: s.id, label: shortText(tr(s.text).text), recipe: recipeName(s).text,
          endsAt: x.end, remainingMs: Math.max(0, x.end - now), totalMs: x.end - x.bgStart, doneness: s.doneness });
        else if (x.s === "sched") timers.push({ id: s.id, label: shortText(tr(s.text).text), recipe: recipeName(s).text,
          startsAt: x.at, remainingMs: Math.max(0, x.at - now), upcoming: true });
      }
      timers.sort((a, b) => a.remainingMs - b.remainingMs);
      return {
        status: S.finishedAt ? "finished" : cur ? "hands" : "paused",
        current: cur ? { id: cur.id, ...stepLine(cur, S.st[cur.id].meanwhile), recipe: recipeName(cur).text,
          activeMs: mins(cur.active), elapsedMs: now - S.st[cur.id].start,
          remainingMs: Math.max(0, S.st[cur.id].start + mins(cur.active) - now) } : null,
        timers,
        offers: S.offers.map((o) => ({ id: o.id, label: shortText(tr(P.by[o.id].text).text), recipe: recipeName(P.by[o.id]).text })),
        evening: def.evening.map((s) => ({ id: s.id, recipe: recipeName(s).text, text: tr(s.text).text,
          end_text: s.end_text ? tr(s.end_text).text : null })),
        done: def.steps.filter((s) => S.st[s.id].s === "done").length, total: def.steps.length,
        elapsedMs: (S.finishedAt ?? now) - S.t0, plannedMs: mins(def.plannedTotal),
      };
    },
    toJSON() { return { v: 1, def, state: S }; },
  };
  return api;
}

/** Resume a saved session (player.toJSON()); missed ends are announced on the first tick. */
export function restorePlayer(saved, deps = {}) {
  return createPlayer(saved.def, { ...deps, state: saved.state });
}
export const storageKey = (def) => PREFIX + "cook." + def.id;
