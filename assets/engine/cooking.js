// Voice cooking mode: the step player as a pure state machine (no DOM, no timers).
//
// The UI (assets/v2/cook-view.js, inside recipe.html / batch.html) or a test drives it: player.tick() whenever time may have passed,
// player.done() when the cook taps Done or says "next", player.extend(id, 2|5) for "+2 / +5 min".
// Time comes from an injected clock (ms timestamps, Date.now() in the browser), so timers survive
// tab sleep: every deadline is an absolute timestamp and tick() replays whatever happened meanwhile.
// Speech and chime are injected callbacks; voice.js turns them into Web Speech / Web Audio calls.
//
// Scheduling = the engine scheduler (engine.js schedule) run online: at every decision point the
// player applies the same greedy rule (ready steps, equipment limits, one cook, longest remaining
// chain first, data order on ties, 0-minute hands-on steps may start while the cook is busy, oven
// oven preheats read as steps at their planned start, started on Done). If the cook taps Done exactly when each hands-on part's minutes elapse,
// every step starts and ends exactly where engine.schedule puts it (tests/cooking.test.mjs).
// with_prev chains (parts of one split step): a follow-on part starts by itself the moment the
// previous part ends (end of its hands-on part or of its wait); the greedy rule only picks chain heads,
// and only when the whole chain fits: the cook is reserved for every coming hands-on part and for
// waits <= 2 min between two parts, so another hands-on step is only offered during a longer wait and
// only when it is over (on time) before the next part starts. A late cook: the next part waits for Done
// and then comes first.
// Docs: docs/cooking.md.
import * as E from "./engine.js?v=beta";
import { PREFIX } from "../v2/store.js?v=beta";   // localStorage prefix (sessions: PREFIX + "cook.<id>")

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
    // a step with a background part is ONE step: its text + its background time (owner's wording)
    with_time: "{x} — {t} min",
    waiting: "Nothing to do for now: waiting for {x} — {n} min left.",
    flip: "Turn it over.", time_up: "Time's up.",
    // a Sunday-guide step merged across dishes (engine.mergePrepSteps): template text + this line
    one_go: "In one go: {g} g {n} ({split}).", for_dish: "{g} g for {x}",
  },
  fr: {
    meanwhile: "Pendant ce temps, ", back_to: "On reprend : {x}", left: "{x} : encore environ {n} {min}.",
    min1: "minute", minN: "minutes", more: "D'accord, {n} {min} de plus.", finished: "C'est terminé. Bon appétit !",
    also: "Maintenant : {x}", tonight: "Ce soir", morning: "Demain matin", done: "Fait", next: "suivant",
    with_time: "{x} — {t} min",
    waiting: "Rien à faire pour l'instant : on attend {x} — encore {n} min.",
    flip: "Retournez.", time_up: "Temps écoulé.",
    one_go: "En une fois : {g} g de {n} ({split}).", for_dish: "{g} g pour {x}",
  },
  ar: {
    meanwhile: "في الأثناء، ", back_to: "نعود إلى: {x}", left: "{x}: بقي حوالي {n} {min}.",
    min1: "دقيقة", minN: "دقائق", more: "حسنًا، {n} {min} إضافية.", finished: "انتهينا. بالهناء!",
    also: "الآن: {x}", tonight: "الليلة", morning: "صباح الغد", done: "تم", next: "التالي",
    with_time: "{x} — {t} د",
    waiting: "لا شيء الآن: ننتظر {x} — بقي {n} د.",
    flip: "اقلبه.", time_up: "انتهى الوقت.",
    one_go: "دفعة واحدة: {g} غ {n} ({split}).", for_dish: "{g} غ لـ {x}",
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

// ------------------------------------------------------------------ timer buttons of a hands-on step
// Durations written in the English step text ("sear 4 minutes, then 3 minutes on the other side",
// "toast 30 seconds", "simmer 2-3 minutes", "1 minute per side") become timer buttons. Translations
// show the same buttons because the English source is parsed. Not durations: "180 °C", "200 g", counts.
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, half: 0.5 };
const NUM = "(?:\\d+(?:\\.\\d+)?(?:\\s*½)?|½|" + Object.keys(NUMW).join("|") + ")";
const DUR_RE = new RegExp(`\\b(?:(${NUM})\\s*(?:-|–|to|or)\\s*)?(${NUM})(?:\\s+and\\s+a\\s+half)?(?:\\s*-\\s*|\\s+)?`
  + `(seconds?|secs?|s|minutes?|mins?|min|hours?|hrs?|h)\\b`, "gi");
const H_MIN = /^\s*(\d{1,2})\b(?!\s*(?:°|%|g\b|kg\b|ml\b|cl\b|l\b|cm\b|mm\b|min|minutes?|s\b|sec))/;   // "1 h 30"
const FLIP_AFTER = /^\s*(?:a|per|each|on each)\s+side\b/i;                         // "2 min per side"
const FLIP_WORDS = /\b(?:other side|turn(?:ing)?\b|flip(?:ping)?\b|second side)/i;
const num = (x) => {
  const w = String(x).toLowerCase().trim();
  if (w in NUMW) return NUMW[w];
  const h = w.includes("½") ? 0.5 : 0;
  return (parseFloat(w.replace("½", "")) || 0) + h;
};
const unitSec = (u) => (/^h/i.test(u) ? 3600 : /^m/i.test(u) ? 60 : 1);

/** Timer buttons of a hands-on step from its English text (step = {active, passive} minutes).
 *  Returns [{sec, loSec, chain, cue, side}]: sec = seconds timed (the upper bound of a range), loSec =
 *  lower bound when the text gives a range, chain = when this one ends the next button starts by
 *  itself (durations of one step are done one after the other, unless the text gives alternatives:
 *  "or", a parenthesis, "meanwhile"), cue = what is said when it ends ("flip" = turn it over, "up" =
 *  time's up), side = one side of an "N minutes a side" pair.
 *  Skipped (they are the background countdown, not hands-on work): a duration equal to the step's
 *  passive minutes, and, in a step with a background part, any duration longer than its hands-on
 *  minutes ("boil the eggs for 10 minutes": 1 min hands-on + 14 min on its own). opts.all = no skipping. */
export function stepTimers(text, step = {}, opts = {}) {
  const t = String(text || "").replace(/\bhalf an hour\b/gi, "30 minutes");
  const active = step.active || 0, passive = step.passive || 0;
  const found = [];
  DUR_RE.lastIndex = 0;
  for (let m; (m = DUR_RE.exec(t));) {
    const u = m[3];
    if (/^(s|sec|secs|seconds?)$/i.test(u) && !/^\d|^½/.test(m[2])) continue;   // "a second tray"
    if (/^h$/i.test(u) && !/^\d/.test(m[2])) continue;
    const k = unitSec(u);
    let hi = num(m[2]) * k + (/and\s+a\s+half/i.test(m[0]) ? 0.5 * k : 0);
    let end = m.index + m[0].length;
    if (k === 3600) {
      const hm = H_MIN.exec(t.slice(end));
      if (hm) { hi += Number(hm[1]) * 60; end += hm[0].length; DUR_RE.lastIndex = end; }
    }
    const lo = m[1] != null ? num(m[1]) * k : null;
    if (!(hi > 0) || (lo != null && !(lo < hi))) continue;
    if (k === 1 && hi > 600) continue;                                       // "900 s"? not a cooking timer
    if (!opts.all && passive > 0 && (Math.abs(hi - passive * 60) < 1 || hi > active * 60 + 1)) continue;
    found.push({ sec: hi, loSec: lo, at: m.index, end, perSide: FLIP_AFTER.test(t.slice(end)) });
  }
  const out = [];
  found.forEach((f, i) => {
    const b = { sec: f.sec, loSec: f.loSec, chain: false, cue: "up" };
    let last = b;
    if (f.perSide) {                                                         // one side, turn, the other side
      out.push({ ...b, chain: true, cue: "flip", side: true });
      last = { ...b, side: true };
    }
    out.push(last);
    const nx = found[i + 1];
    if (!nx) return;
    const between = t.slice(f.end, nx.at);
    if (/\bor\b|[()]|meanwhile|\bwhile\b|;|\.\s/i.test(between)) return;  // alternatives / another sentence
    last.chain = true;
    const tail = t.slice(nx.end, nx.end + 30);
    if (FLIP_WORDS.test(between) || /^\s*(?:more\s+)?(?:on\s+)?the\s+(?:other|second)\s+side/i.test(tail)) last.cue = "flip";
  });
  return out;
}

// ------------------------------------------------------------------ session definitions
const pick = (s) => ({ id: s.id, text: s.text, active: s.active || 0, passive: s.passive || 0,
  equip: s.equip || null, after: [...(s.after || [])], end_text: s.end_text || null, doneness: !!s.doneness,
  checks: (s.checks || []).map((c) => ({ ...c })), overnight: !!s.overnight, with_prev: !!s.with_prev });

function finishDef(def, main, evening, db, names = {}) {
  const sched = main.length ? E.schedule(main) : { items: [], total: 0 };
  const nb = {};
  for (const o of sched.items) if (o.not_before != null) nb[o.id] = o.not_before;
  // dish name of the version cooked ({ingredient} slots rendered: gluten-free / variant swaps)
  const nameOf = (rid) => (names[rid] && names[rid].name) || (db.recipes[rid] || {}).name || "";
  def.subs = Object.fromEntries(Object.entries(names).map(([rid, x]) => [rid, x.subs || {}]));
  // a prep merged across dishes (engine.mergePrepSteps): one step, every dish named
  const mergedOf = (s) => (s.merged ? { recipes: [...s.recipes], recipeNames: s.recipes.map(nameOf), text_key: s.text_key,
    prep_ing: s.prep_ing, merged: s.merged.map((p) => ({ ...p })) } : {});
  def.steps = main.map((s, n) => ({ ...pick(s), order: n, recipe: s.recipe || def.recipe,
    recipeName: s.merged ? s.recipes.map(nameOf).join(" · ") : nameOf(s.recipe || def.recipe), ...mergedOf(s),
    ...(s.id in nb ? { notBefore: nb[s.id] } : {}) }));
  def.evening = evening.map((s) => ({ ...pick(s), recipe: s.recipe || def.recipe,
    recipeName: nameOf(s.recipe || def.recipe) }));
  def.plannedTotal = sched.total;
  def.planned = sched.items.map((o) => ({ id: o.id, start: o.start, end: o.end, meanwhile: o.meanwhile }));
  return def;
}

/** One recipe version, one phase ("batch" = cooking day, "serve" = meal time). */
export function recipeSession(recipeId, variants = [], phase = "batch", opts = {}) {
  const db = opts.db;
  const r = db.recipes[recipeId];
  if (!r) throw new Error(`unknown recipe ${recipeId}`);
  const res = E.resolve(recipeId, variants, { db, glutenFree: !!opts.glutenFree, switches: opts.switches });
  const { evening, main } = E.splitPhase(phase === "scratch" ? scratchSteps(res.steps) : res.steps, phase);
  return finishDef({ id: `${recipeId}|${(variants || []).join("+") || "default"}|${phase}`, kind: "recipe",
    recipe: recipeId, variants: [...(variants || [])], phase, title: res.name, multi: false }, main, evening, db,
    { [recipeId]: { name: res.name, subs: res.subs } });
}

/** "From scratch" version of a recipe (the cook did NOT batch-cook on Sunday): the batch steps and then the
 *  meal-time steps as one session, for this meal. The batch-only storage steps are dropped: every
 *  "<id>_box" boxing step, and its cooling wait when that is a pure wait (dependents inherit the dropped
 *  steps' dependencies).
 *  Meal-time steps keep only their own (resolved) dependencies: those without any are independent preps
 *  that run during the batch waits (reheat steps name the batch steps they need).
 *  Every step gets phase "scratch"; overnight steps stay overnight (evening before). */
export function scratchSteps(steps) {
  const ids = new Set(steps.map((s) => s.id));
  const drop = new Map();   // dropped id -> the deps that replace it
  // every boxing step goes; its cooling wait too when it is only a wait (no hands-on part: a cooling
  // step with an action, e.g. "toss with the za'atar while hot and leave to cool", is kept)
  for (const s of steps) if (s.phase === "batch" && /_box$/.test(s.id)) drop.set(s.id, [...(s.after || [])]);
  for (const s of steps) if (s.phase === "batch" && ids.has(s.id + "_box") && !(s.active > 0)) drop.set(s.id, [...(s.after || [])]);
  const resolveDeps = (deps) => {
    const out = [];
    for (const d of deps || []) { if (drop.has(d)) out.push(...resolveDeps(drop.get(d))); else out.push(d); }
    return [...new Set(out)];
  };
  const batch = steps.filter((s) => s.phase === "batch" && !drop.has(s.id)).map((s) => ({ ...s, after: resolveDeps(s.after) }));
  const serve = steps.filter((s) => s.phase === "serve").map((s) => ({ ...s, after: resolveDeps(s.after) }));
  return [...batch, ...serve].map((s) => ({ ...s, phase: "scratch" }));
}

/** The merged Sunday guide of a week: engine.weekBatchGuide's merged, namespaced batch steps
 *  ("<recipe>:<step>", identical steps of two versions shared, sqrt servings scaling), scheduled
 *  with the same equipment limits. plan = 7 day objects {slot: {recipe, variants}}. */
export function weekSession(plan, prefs = {}, opts = {}) {
  const db = opts.db;
  const g = E.weekBatchGuide(plan, prefs, { db, withSteps: true, mergePreps: opts.mergePreps });
  // the player schedules the same (merged) guide, so its plan matches the printed guide
  const { evening, main } = E.splitPhase(g.steps, "batch");
  const names = {};   // first planned version of each dish: its rendered name ({ingredient} slots)
  for (const day of Array.isArray(plan) ? plan : plan.days) {
    for (const m of Object.values(day || {})) {
      if (!m || !m.recipe || names[m.recipe] || !db.recipes[m.recipe]) continue;
      try { const x = E.resolve(m.recipe, m.variants || [], { db, glutenFree: !!prefs.gluten_free, switches: prefs.switches }); names[m.recipe] = { name: x.name, subs: x.subs }; } catch (e) { /* not offered */ }
    }
  }
  const def = finishDef({ id: `week-${opts.weekKey || "current"}`, kind: "week", title: opts.title || "Sunday batch",
    phase: "batch", multi: true, guideTotal: g.total, portions: g.portions, warnings: g.warnings }, main, evening, db, names);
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
  // oven preheats are read as steps in their planned place (owner, option B): the cook presses Done when
  // the oven is on, its timer starts then; it comes up once the engine's planned start is reached
  const pre = {};
  for (const o of def.planned || []) if (by[o.id] && isPreheat(by[o.id], { succ })) pre[o.id] = o.start;
  return { by, succ, tail: memo, pre, cooling: new Set(def.steps.filter((s) => ids.has(s.id + "_box")).map((s) => s.id)),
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

/** New session state (plain JSON, persisted as localStorage 'mpb.cook.<def.id>'). */
export function newState(def, t0) {
  const st = {};
  for (const s of def.steps) st[s.id] = { s: "pending" };
  return { v: 1, t0, t: t0, st, cur: null, announced: [], offers: [], rem: {}, finishedAt: null, log: [], bt: [] };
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
    if (s.recipes && s.recipes.length > 1) {   // merged prep: every dish, in this language when translated
      const xs = s.recipes.map((rid, i) => recipeName({ recipe: rid, recipeName: (s.recipeNames || [])[i] || rid }));
      return { text: xs.map((x) => x.text).join(" · "), lang: xs.every((x) => x.lang === lang) ? lang : "en" };
    }
    // translated name (raw template: fill its {ingredient} slots with this version's swaps, nouns in `lang`);
    // English = the engine-rendered s.recipeName
    let x = lang !== "en" && texts && texts.key(`r.${s.recipe}.name`, lang);
    if (x && x.indexOf("{") >= 0) {
      const noun = (i, f) => (f && f !== "sg" && (texts.key(`i.${i}.n.${f}`, lang) || texts.key(`i.${i}.n.${f}`, "en")))
        || texts.key(`i.${i}.n`, lang) || texts.key(`i.${i}.n`, "en") || i;
      x = E.renderSlots(x, (def.subs || {})[s.recipe] || {}, noun);
    }
    return x ? { text: x, lang } : { text: s.recipeName || s.recipe || "", lang: "en" };
  };
  // A step with a background part is read and shown as ONE step: its text + its background time
  // ("Cover the soy mince with boiling water and leave it to soak — 10 min"; doneness steps "~10 min").
  // Not for overnight steps (evening list).
  const rmin = (x) => Math.max(1, Math.round(x));
  const timeOf = (s) => (s.passive > 0 && !s.overnight ? (s.doneness ? "~" : "") + rmin(s.passive) : null);
  // merged prep: the template's translation (p.<template>.main) + "In one go: ..." in this language; else English
  const stepTr = (s) => {
    const base = s.merged && lang !== "en" && texts && texts.key(s.text_key, lang);
    if (!base) return tr(s.text);
    const noun = texts.key(`i.${s.prep_ing}.n`, lang) || texts.key(`i.${s.prep_ing}.n`, "en") || s.prep_ing;
    const g = (x) => String(Math.floor(x + 0.5));
    const dishes = [];
    for (const p of s.merged) {
      const d = dishes.find((x) => x[0] === p.recipe);
      if (d) d[1] += p.grams; else dishes.push([p.recipe, p.grams, p.dish]);
    }
    let tot = 0;
    for (const p of s.merged) tot += p.grams;
    const split = dishes.map(([rid, gr, dish]) => phrase(lang, "for_dish", { g: g(gr), x: recipeName({ recipe: rid, recipeName: dish }).text })).join(", ");
    return { text: `${base} ${phrase(lang, "one_go", { g: g(tot), n: noun, split })}`, lang };
  };
  function stepLine(s, meanwhile) {
    const t = stepTr(s);
    let txt = t.text;
    if (meanwhile && !/^(meanwhile|while|pendant|في الأثناء)/i.test(txt)) {
      txt = phrase(t.lang, "meanwhile") + (t.lang === "en" || t.lang === "fr" ? txt[0].toLowerCase() + txt.slice(1) : txt);
    }
    const tm = timeOf(s);
    const body = tm ? txt.replace(/[.。]\s*$/, "") : txt;
    if (tm) txt = phrase(t.lang, "with_time", { x: body, t: tm });
    if (def.multi) txt = recipeName(s).text + ": " + txt;
    return { text: txt, lang: t.lang, body, time: tm };
  }
  function subjectOf(s) {
    const t = tr(s.end_text);
    if (t.lang === "en") { const x = waitSubject(s.end_text); if (x) return { text: x, lang: "en" }; }
    return recipeName(s);
  }
  // --- "Nothing to do for now: waiting for X — N min left": X = the running background step that ends
  // first among those a pending step waits for (else among all running ones), said once per pause
  function blockingWait(t) {
    const run = def.steps.filter((s) => S.st[s.id].s === "bg");
    if (!run.length) return null;
    const need = new Set(), stack = def.steps.filter((s) => ["pending", "sched"].includes(S.st[s.id].s)).flatMap((s) => s.after);
    while (stack.length) { const d = stack.pop(); if (need.has(d) || !P.by[d]) continue; need.add(d); stack.push(...P.by[d].after); }
    const cand = run.filter((s) => need.has(s.id));
    const list = (cand.length ? cand : run).sort((a, b) => S.st[a.id].end - S.st[b.id].end || a.order - b.order);
    return list[0];
  }
  function waitLabel(s) {
    const en = tr(s.end_text).lang === "en" ? waitSubject(s.end_text) : null;
    // other languages: the dish name until recipe texts are translated (owner: "on attend la chorba")
    if (lang !== "en") return recipeName(s).text;
    let x = en ? en[0].toLowerCase() + en.slice(1) : shortText(stepTr(s).text);
    if (def.multi) x += " (" + recipeName(s).text + ")";
    return x;
  }
  function waitingLine(s, t) {
    const n = rmin((S.st[s.id].end - t) / MS);
    return { text: phrase(lang, "waiting", { x: waitLabel(s), n }), lang };
  }
  // --- timer buttons of hands-on steps (parsed once from the English text)
  const btMemo = {};
  const buttonsOf = (s) => (btMemo[s.id] ||= stepTimers(s.text, s));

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
  // ("sched" = a preheat deferred just in time by older players; no longer created, kept harmless)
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
      && (P.pre[s.id] == null || t >= S.t0 + mins(P.pre[s.id]))
      && equipFree(s.equip, occ) && !ovenOther(s).length && (S.cur === null || (s.active === 0 && P.pre[s.id] == null))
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
    if (kindSpoken) say(kindSpoken, s, stepLine(s, false), t);   // "Preheat the oven to 200 °C — 10 min"
  }
  function startStep(s, t) {
    const x = S.st[s.id];
    if (s.active > 0 || P.pre[s.id] != null) {   // hands-on, or a preheat (current step until Done)
      Object.assign(x, { s: "hands", start: t, meanwhile: false });
      S.cur = s.id;
      return;                                  // read aloud at the end of choose(t)
    }
    startBg(s, t, "start");
  }
  function presentCurrent(t) {
    const s = P.by[S.cur], x = S.st[S.cur];
    // "Meanwhile," once per background job: the first hands-on step that starts while it runs
    // (after every 0-minute start of this instant, like the engine's post-pass)
    const bg = def.steps.filter((y) => S.st[y.id].s === "bg" && y.passive > 0 && !S.announced.includes(y.id)
      && S.st[y.id].bgStart <= t && t < S.st[y.id].end).map((y) => y.id);
    if (s.active === 0) x.meanwhile = false;   // a preheat: no "Meanwhile," (kept for the next hands-on step)
    else { x.meanwhile = bg.length > 0; S.announced.push(...bg); }
    say("step", s, stepLine(s, x.meanwhile), t);
  }
  function choose(t) {
    const before = S.cur;
    choose1(t);
    const started = S.cur && S.cur !== before;
    if (started) { S.waitSaid = false; presentCurrent(t); }
    else if (!S.cur && !S.finishedAt && !S.waitSaid && !sim) {
      // nothing hands-on can start: say once what we are waiting for, then stay quiet until a chime
      const w = blockingWait(t);
      if (w) { S.waitSaid = true; say("wait", w, waitingLine(w, t), t); }
    }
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
      if (b.active > 0) b = preheatFirst(t, b) || b;
      startStep(b, t);
    }
    if (!S.finishedAt && def.steps.every((s) => S.st[s.id].s === "done")) {
      S.finishedAt = t;
      say("info", null, { text: phrase(lang, "finished"), lang }, t);
    }
  }
  /** A preheat whose planned start falls while the cook would be on hands-on step b (on time) is read
   *  now, before b: the oven is switched on at the last moment the cook is free, never later. */
  function preheatFirst(t, b) {
    const end = t + mins(b.active), res = reservations(t), occ = occupying();
    return def.steps.find((s) => P.pre[s.id] != null && S.st[s.id].s === "pending"
      && S.t0 + mins(P.pre[s.id]) < end && s.after.every((d) => !S.st[d] || S.st[d].s === "done")
      && (s.notBefore == null || t >= S.t0 + mins(s.notBefore))
      && equipFree(s.equip, occ) && !ovenOther(s).length && fits(s, t, res)) || null;
  }
  function finishHands(t) {
    const s = P.by[S.cur], x = S.st[S.cur];
    S.cur = null;
    x.handsEnd = t;
    if (s.passive > 0) {
      Object.assign(x, { s: "bg", bgStart: t, end: t + mins(s.passive) });
      planReminders(s, t, x.end);
    } else Object.assign(x, { s: "done", end: t });
    S.bt = (S.bt || []).filter((b) => b.step !== s.id);       // its timer buttons are over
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
      else if (x.s === "hands" && (sim || (s.active > 0 && settings().autoAdvance))) m(x.start + mins(s.active));
      else if (x.s === "pending" && s.notBefore != null && S.t0 + mins(s.notBefore) > S.t) m(S.t0 + mins(s.notBefore));
      if (x.s === "pending" && P.pre[s.id] != null && S.t0 + mins(P.pre[s.id]) > S.t) m(S.t0 + mins(P.pre[s.id]));
    }
    if (!sim) {
      for (const [id, list] of Object.entries(S.rem)) {
        if (S.st[id].s !== "bg") continue;
        for (const r of list) if (!r.fired && r.t < S.st[id].end) { m(r.t); break; }
      }
      for (const o of S.offers) m(o.until);
      for (const b of S.bt || []) m(b.end);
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
          S.waitSaid = false;                  // after a chime, a new pause says what it waits for again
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
    if (!sim) fireButtons(t);
    if (S.cur && (sim || (P.by[S.cur].active > 0 && settings().autoAdvance))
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
      const u = stepTr(s);
      say("resume", s, { text: phrase(u.lang, "back_to", { x: shortText(u.text) }), lang: u.lang }, t);
    }
  }
  /** Timer buttons that ran out: chime + "Turn it over." / "Time's up."; a chained one starts the next. */
  function fireButtons(t) {
    for (let guard = 0; guard < 100; guard++) {
      const due = (S.bt || []).filter((b) => b.end <= t).sort((a, b) => a.end - b.end);
      if (!due.length) return;
      const b = due[0];
      S.bt = S.bt.filter((y) => y !== b);
      const s = P.by[b.step], list = s ? buttonsOf(s) : [], btn = list[b.i];
      if (!btn) continue;
      chimeCb({ kind: "timer", stepId: b.step, at: b.end - S.t0 });
      say("timer", s, { text: phrase(lang, btn.cue === "flip" ? "flip" : "time_up"), lang }, b.end);
      const nx = list[b.i + 1];
      if (btn.chain && nx && S.cur === b.step && !S.bt.some((y) => y.step === b.step && y.i === b.i + 1)) {
        S.bt.push({ step: b.step, i: b.i + 1, start: b.end, end: b.end + Math.round(nx.sec * 1000) });
      }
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
        S.bt = (S.bt || []).filter((b) => b.step !== y.id);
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
    /** Start timer button i of the current hands-on step (again from zero if it is running). */
    startTimer(i) {
      if (!S) return false;
      const now = clock();
      runUntil(now);
      const s = S.cur ? P.by[S.cur] : null, b = s && buttonsOf(s)[i];
      if (!b) return false;
      S.bt = (S.bt || []).filter((y) => !(y.step === s.id && y.i === i));
      S.bt.push({ step: s.id, i, start: now, end: now + Math.round(b.sec * 1000) });
      return true;
    },
    stopTimer(i) {
      if (!S || !S.cur) return false;
      const n = (S.bt || []).length;
      S.bt = (S.bt || []).filter((y) => !(y.step === S.cur && y.i === i));
      return S.bt.length < n;
    },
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
        if (x.s === "bg") timers.push({ id: s.id, label: shortText(stepTr(s).text), recipe: recipeName(s).text,
          endsAt: x.end, remainingMs: Math.max(0, x.end - now), totalMs: x.end - x.bgStart, doneness: s.doneness, own: true });
        else if (x.s === "sched") timers.push({ id: s.id, label: shortText(stepTr(s).text), recipe: recipeName(s).text,
          startsAt: x.at, remainingMs: Math.max(0, x.at - now), upcoming: true });
      }
      timers.sort((a, b) => a.remainingMs - b.remainingMs);
      const w = !cur && !S.finishedAt ? blockingWait(now) : null;
      return {
        status: S.finishedAt ? "finished" : cur ? "hands" : "paused",
        // the current hands-on step: text (with "Meanwhile,"), its background time when it has one
        // ("~8" = doneness), timer buttons parsed from the text; no stopwatch
        current: cur ? { id: cur.id, ...stepLine(cur, S.st[cur.id].meanwhile), recipe: recipeName(cur).text,
          buttons: buttonsOf(cur).map((b, i) => {
            const r = (S.bt || []).find((y) => y.step === cur.id && y.i === i);
            return { i, sec: b.sec, loSec: b.loSec, chain: b.chain, cue: b.cue, running: !!r,
              remainingMs: r ? Math.max(0, r.end - now) : Math.round(b.sec * 1000) };
          }) } : null,
        timers,
        // the pause: what we are waiting for (the running wait a pending step needs that ends first)
        waiting: w ? { id: w.id, label: waitLabel(w), recipe: recipeName(w).text, remainingMs: Math.max(0, S.st[w.id].end - now),
          text: waitingLine(w, now).text } : null,
        offers: S.offers.map((o) => ({ id: o.id, label: shortText(stepTr(P.by[o.id]).text), recipe: recipeName(P.by[o.id]).text })),
        evening: def.evening.map((s) => ({ id: s.id, recipe: recipeName(s).text, text: tr(s.text).text,
          end_text: s.end_text ? tr(s.end_text).text : null })),
        done: def.steps.filter((s) => S.st[s.id].s === "done").length, total: def.steps.length,
        elapsedMs: (S.finishedAt ?? now) - S.t0, plannedMs: mins(def.plannedTotal),
      };
    },
    toJSON() { return { v: SESSION_V, def, state: S }; },
  };
  return api;
}

/** Resume a saved session (player.toJSON()); missed ends are announced on the first tick. */
export function restorePlayer(saved, deps = {}) {
  return createPlayer(saved.def, { ...deps, state: saved.state });
}
// saved-session format; sessions saved with an older format are discarded (their step list is outdated)
export const SESSION_V = 4;   // 3: preheats are steps started on Done; 4: preps merged across dishes (prep:<key> steps)
export const storageKey = (def) => PREFIX + "cook." + def.id;
