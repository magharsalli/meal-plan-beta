// Voice layer for the cooking player: Web Speech synthesis (read aloud), an end-of-wait chime
// (Web Audio), optional SpeechRecognition for "next" / "two more minutes", and the screen Wake Lock.
// Everything degrades quietly: no speechSynthesis -> silent; no SpeechRecognition -> no voice commands
// (the UI hides the microphone); no Wake Lock -> the screen may sleep (timers still survive it).

const LOCALE = { en: "en-GB", fr: "fr-FR", ar: "ar-SA" };
// spoken commands per language (lowercased, accents kept)
const NEXT = { en: ["next", "done", "next step"], fr: ["suivant", "suivante", "fini", "c'est fait", "étape suivante"],
  ar: ["التالي", "تم", "الخطوة التالية"] };
const MORE = {
  2: { en: ["two more minutes", "2 more minutes", "two minutes more"], fr: ["deux minutes de plus", "2 minutes de plus", "encore deux minutes"],
    ar: ["دقيقتان إضافيتان", "دقيقتين إضافيتين", "دقيقتين كمان"] },
  5: { en: ["five more minutes", "5 more minutes", "five minutes more"], fr: ["cinq minutes de plus", "5 minutes de plus", "encore cinq minutes"],
    ar: ["خمس دقائق إضافية", "خمس دقائق كمان"] },
};

/** Which spoken command a transcript holds: "next" | 2 | 5 | null (pure, unit-testable). */
export function parseCommand(transcript, lang = "en") {
  const t = String(transcript || "").toLowerCase().trim();
  if (!t) return null;
  for (const n of [2, 5]) for (const l of [lang, "en"]) if ((MORE[n][l] || []).some((p) => t.includes(p))) return n;
  for (const l of [lang, "en"]) if ((NEXT[l] || []).some((p) => t === p || t.endsWith(" " + p) || t.startsWith(p + " ") || t.includes(p))) return "next";
  return null;
}

export function speechSupport(w = globalThis) {
  return { tts: !!(w && w.speechSynthesis && w.SpeechSynthesisUtterance),
    stt: !!(w && (w.SpeechRecognition || w.webkitSpeechRecognition)),
    wakeLock: !!(w && w.navigator && w.navigator.wakeLock) };
}

/**
 * createVoice({getSettings, onNext, onMore, win})
 *  speak(u)  u from cooking.js: {kind, text, lang}. Kinds: "end" and "timer" interrupt what is being
 *            read (not another end); "step" drops stale queued step/resume/reminder/bgnote lines and
 *            interrupts the reading, except a "launched" line ("It's started... Next:"); the rest queue.
 *  chime(c)  two-tone chime at the settings volume; the next utterance waits for it.
 *  listen(lang) / stopListening()
 */
export function createVoice(opts = {}) {
  const w = opts.win || globalThis;
  const getSettings = opts.getSettings || (() => ({ voice: true, rate: 1, chimeVolume: 0.6 }));
  const sup = speechSupport(w);
  const queue = [];
  let speaking = null, holdUntil = 0, audio = null, rec = null, wantListen = false, listenLang = "en";

  function pickVoice(lang) {
    if (!sup.tts) return null;
    const s = getSettings();
    const all = w.speechSynthesis.getVoices() || [];
    if (s.voiceName) {
      const v = all.find((x) => x.name === s.voiceName && (x.lang || "").toLowerCase().startsWith(lang));
      if (v) return v;
    }
    return all.find((x) => (x.lang || "").toLowerCase().startsWith(lang) && x.localService)
      || all.find((x) => (x.lang || "").toLowerCase().startsWith(lang)) || null;
  }
  function pump() {
    if (speaking || !queue.length || !sup.tts) return;
    const wait = holdUntil - Date.now();
    if (wait > 0) { setTimeout(pump, wait); return; }
    const u = queue.shift();
    const ut = new w.SpeechSynthesisUtterance(u.text);
    const v = pickVoice(u.lang || "en");
    ut.lang = (v && v.lang) || LOCALE[u.lang] || "en-GB";
    if (v) ut.voice = v;
    ut.rate = getSettings().rate || 1;
    speaking = u;
    const next = () => { if (speaking === u) { speaking = null; pump(); } };
    ut.onend = next; ut.onerror = next;
    w.speechSynthesis.speak(ut);
  }
  function speak(u) {
    if (!getSettings().voice || !sup.tts || !u || !u.text) return;
    if (u.kind === "step") {
      // stale lines of the previous step go; "It's started... Next:" (launched) was said for this one
      for (let i = queue.length - 1; i >= 0; i--) if (["step", "resume", "reminder", "bgnote"].includes(queue[i].kind)) queue.splice(i, 1);
    }
    // an end of wait / timer-button end interrupts what is being read (not another end); a new step
    // interrupts too, except the "It's started... Next:" line that introduces it
    const urgent = (k) => k === "end" || k === "timer";
    // short announcements that must be heard whole (a preheat / auto-started step, the waiting line)
    // are never cut: the new line queues right after them
    const protectedKind = (k) => urgent(k) || k === "start" || k === "wait" || k === "launched";
    if ((urgent(u.kind) || u.kind === "step") && speaking && !protectedKind(speaking.kind)) {
      const cut = speaking;
      speaking = null;
      w.speechSynthesis.cancel();                 // interrupt the current reading
      // a step cut by an end of wait is read again after it (it would be lost otherwise)
      if (urgent(u.kind) && cut.kind === "step") { queue.unshift(u, cut); pump(); return; }
    }
    if (urgent(u.kind)) {
      // an end of wait goes before queued step lines, after other urgent / protected lines
      let i = 0;
      while (i < queue.length && protectedKind(queue[i].kind)) i++;
      queue.splice(i, 0, u);
    } else queue.push(u);
    pump();
  }
  // Audio unlock: Firefox (and Safari) keep an AudioContext created outside a user gesture suspended,
  // and resume() called from a timer is refused, so the end-of-wait chime was silent there. The context
  // is created and resumed on the first tap / key press (and every later one, in case the browser
  // suspended it again in a background tab); the chime then plays once the context is running.
  function audioCtx() {
    const AC = w.AudioContext || w.webkitAudioContext;
    if (!AC) return null;
    audio = audio || new AC();
    return audio;
  }
  function unlock() {
    try {
      const a = audioCtx();
      if (!a) return;
      if (a.state !== "running") a.resume();
      // a silent one-sample buffer marks the context as user-started in older Safari/Firefox builds
      const b = a.createBuffer(1, 1, 22050), src = a.createBufferSource();
      src.buffer = b; src.connect(a.destination); src.start(0);
    } catch (e) { /* ignore */ }
  }
  if (w && typeof w.addEventListener === "function") {
    for (const ev of ["pointerdown", "keydown", "touchend"]) w.addEventListener(ev, unlock, { capture: true, passive: true });
  }
  function playChime(a, vol) {
    const t0 = a.currentTime + 0.02;
    [[880, 0], [1320, 0.22]].forEach(([f, d]) => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * 0.5), t0 + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.5);
      o.connect(g).connect(a.destination);
      o.start(t0 + d); o.stop(t0 + d + 0.55);
    });
  }
  function chime() {
    const vol = getSettings().chimeVolume;
    if (!(vol > 0)) return;
    try {
      const a = audioCtx();
      if (!a) return;
      if (a.state === "running") playChime(a, vol);
      else {
        const p = a.resume();
        if (p && typeof p.then === "function") p.then(() => playChime(a, vol)).catch(() => {});
      }
      holdUntil = Date.now() + 700;
    } catch (e) { /* no audio: the spoken end text still follows */ }
  }
  /** Start listening for commands (needs a user gesture first in most browsers). */
  function listen(lang = "en") {
    listenLang = lang;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR || !getSettings().listen) return false;
    wantListen = true;
    if (rec) { try { rec.lang = LOCALE[lang] || "en-GB"; } catch (e) {} return true; }
    rec = new SR();
    rec.continuous = true; rec.interimResults = false; rec.lang = LOCALE[lang] || "en-GB";
    rec.onresult = (ev) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (!ev.results[i].isFinal) continue;
        const cmd = parseCommand(ev.results[i][0].transcript, listenLang);
        if (cmd === "next" && opts.onNext) opts.onNext();
        else if ((cmd === 2 || cmd === 5) && opts.onMore) opts.onMore(cmd);
      }
    };
    rec.onend = () => { if (wantListen) setTimeout(() => { try { rec.start(); } catch (e) {} }, 300); };
    rec.onerror = (e) => { if (e && (e.error === "not-allowed" || e.error === "service-not-allowed")) wantListen = false; };
    try { rec.start(); } catch (e) {}
    return true;
  }
  function stopListening() { wantListen = false; if (rec) try { rec.stop(); } catch (e) {} }
  function cancel() { queue.length = 0; speaking = null; if (sup.tts) w.speechSynthesis.cancel(); }
  return { speak, chime, unlock, listen, stopListening, cancel, support: sup,
    voices: () => (sup.tts ? w.speechSynthesis.getVoices() : []) };
}

/** Keep the screen awake while enabled() is true; re-acquired when the tab becomes visible again. */
export function createWakeLock(enabled, w = globalThis) {
  let lock = null;
  async function acquire() {
    if (!enabled() || !w.navigator || !w.navigator.wakeLock || lock) return;
    try { lock = await w.navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } catch (e) { lock = null; }
  }
  function release() { if (lock) { lock.release().catch(() => {}); lock = null; } }
  if (w.document) w.document.addEventListener("visibilitychange", () => { if (w.document.visibilityState === "visible") acquire(); });
  return { acquire, release, get held() { return !!lock; } };
}
