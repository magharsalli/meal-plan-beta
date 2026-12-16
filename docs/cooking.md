# Voice cooking mode

Plain-English notes for the site owner. Unpublished (branch `recipes-db`); the live site does not
load any of it.

| file | what it is |
|---|---|
| `assets/engine/cooking.js` | the step player: a pure state machine (no DOM, no timers), clock / speech / chime injected |
| `assets/engine/voice.js` | Web Speech wrapper: reads aloud, chime (Web Audio), "next" / "two more minutes" (SpeechRecognition), screen Wake Lock |
| `assets/engine/settings.js` | settings in `localStorage[PREFIX + "settings"]` (`mp.settings`; `PREFIX` is the one constant in `assets/v2/store.js`, rewritten to `mpb.` on the beta) + the settings form |
| `cook.html` + `assets/cook.css` | cooking page, linked from the site nav, recipe pages (`#recipe=<id>\|<variants>\|<batch\|serve>[\|gf]`) and the Sunday guide (`#week` = the user's edited week: profile + seed + edits from the meal plan): recipe / version / part picker, big Done button, countdown cards, settings (`cook.html#settings`) |
| `tests/cooking.test.mjs` | `node tests/cooking.test.mjs` (fake clock; `-v` prints the Sunday session line by line) |

The demo needs an http server (`python -m http.server` in the repo, then `/cook.html`) because it
fetches `data/recipes.json`.

## 1. How a session runs

* The player **reads the current hands-on step** aloud and shows it with a grey count-up
  **stopwatch** next to the estimate ("0:12 / ~1 min"), never a countdown: a hands-on countdown next
  to a background countdown of the same length read like a timer that "jumped" (Cajun salmon report).
  Nothing happens by itself. The big **Done** button (or Space/Enter, or saying "next") moves on.
  **Auto-advance** (go on when the minutes are up) is a setting, off by default.
* **Work vs. "runs on its own"** (generic sentences built from the step's minutes; no recipe text
  changes). A step with a waiting part shows a tag under its text, "1 min à faire, puis 8 min sans
  vous" ("{p} min sans vous" for 0-minute and cooling steps, "~8" for doneness steps), and after its
  reading the player says (and shows) "Ça continue tout seul pendant 8 minutes." On Done: "C'est
  lancé, je vous préviens. Ensuite : ..." + the next step, or, when nothing can start, "C'est lancé.
  Rien d'autre à faire pour l'instant, je vous préviens dans 8 minutes." and the silent pause. Not for
  waits <= 2 min between two parts of a split step (the cook stays) nor overnight steps. The end of a
  wait is unchanged (chime + end_text). Speech kinds: `bgnote`, `launched`. 0-minute starts (preheat,
  cooling) only get the card label; nothing extra is spoken for them.
* When the cook taps Done on a step with a waiting part (simmer, bake, cool...), that part starts
  as a **countdown card** labelled "Tourne tout seul" — also for 1-minute waits.
* **Timer buttons.** Durations written in a hands-on step's English text become buttons (fr/ar get
  the same ones): "4 minutes, then 3 minutes on the other side" -> [⏱ 4 min] → [⏱ 3 min]; "2-3
  minutes" -> [⏱ 2–3 min] (times 3); "30 seconds", "a minute", "1 h 30"; "3 minutes a side" -> two
  chained 3-min buttons. Tapping a button starts it (tap again = stop); at its end: chime + "Retournez."
  (flip wording) or "Temps écoulé.", and a chained next button starts by itself. Durations in a row
  are chained unless the text gives alternatives ("or", a parenthesis, another sentence). Not
  buttons: temperatures, grams, counts, "a few seconds", the step's own passive minutes, and, in a
  step with a waiting part, any duration longer than its hands-on minutes (it belongs to the
  background countdown: "boil the eggs for 10 minutes"). Timers are timestamps in the session state
  (`state.bt`), so they survive reload; Done clears them. Parser: `stepTimers(text, step)`.
* **One hands-on step at a time.** The next step is chosen with exactly the engine's scheduler rule
  (ready steps, longest remaining chain first, 4 burners / 1 microwave / 1 oven at one temperature
  with 2 dishes, preheats just in time). Steps with 0 hands-on minutes (preheat, "let it cool") are
  just announced ("Preheat the oven to 220 °C") and start by themselves, even while the cook is busy.
* **Split steps stay together** (`with_prev`, see `docs/generator.md`): when a part ends (Done on
  its hands-on part, or the end of its wait), the next part of the same step starts at once. The
  player never offers another hands-on step between two parts, except during a wait of more than
  2 min, and then only a step that (on time) is over before the next part starts. If the cook is
  late on such a step, the next part waits for Done and then comes first.
* **Pause.** When nothing hands-on can start (only background work left), the screen shows
  "Nothing to do right now" with the countdowns and the player stays silent.
* **A wait ends:** chime + its `end_text` immediately ("The lentils are tender: drain them."), even
  in the middle of a hands-on step; then, in a single-recipe session, "Back to: <first words of the
  current step>" (not in the merged Sunday guide). If the step
  has `doneness`, the card offers **+2 / +5 min** (also by voice: "two more minutes", "five more
  minutes") for 5 minutes or until the next step that depends on it is done. +2 re-opens the wait;
  a step that had already started because of it (the cook hasn't finished it) is put back.
* **Wait reminders** (setting, on by default): each recipe-authored `checks` text at its `at`
  fraction or every `every` minutes (stirring, turning...), in every session. For waits without
  checks, a single-recipe session adds ONE generic "The lentils: about 9 minutes left." at halfway,
  for waits of 14 min or more (the end itself is announced by `end_text`); the merged Sunday guide
  adds no generic reminder. Cooling waits (a step followed by `<id>_box`) get no generic reminder. The subject comes from
  the English `end_text` ("The farro is cooked..." -> "The farro"); otherwise the dish name.
* **Overnight steps** never block: they are listed as "Tonight ... / next morning: <end_text>".
* **Timers survive tab sleep.** Every deadline is a `Date.now()` timestamp; each tick replays what
  happened since the last one (ends are always announced, even late; reminders more than 2 minutes
  late are dropped). The whole session is saved in `localStorage["mp.cook.<id>"]` after every tick
  and action, so a reload (or closing the tab) resumes; the picker lists sessions in progress.
* **Language**: the settings language, or the site's (`?lang=`, `mp.lang`). Step, end and check
  texts are looked up in the snapshot's `text_i18n` rows (fr/ar from `tools/recipes/i18n/<lang>.json`
  when they exist; today the snapshot has English only), else spoken in English with an English
  voice. The player's own sentences ("Back to", "about N minutes left", "Meanwhile,") exist in
  en/fr/ar.

## 2. The merged Sunday session

`weekSession(plan, prefs, {db})` asks the engine for exactly the Sunday guide it already builds
(`weekBatchGuide(plan, prefs, {withSteps: true})`, the one small export added to engine.js): all
batch steps of the week's dishes, ids prefixed by recipe (`tn_chorba_frik:s5`), identical steps of
two versions of a dish shared (one pot), hands-on minutes scaled by sqrt(servings / 4), overnight
steps moved to "the evening before". The player then runs those steps with the same scheduler rule,
equipment limits and preheat timing, and reads the dish name in front of each step
("Chorba frik: Dice the onion..."). If Done is tapped right on time it reproduces the printed guide
to the minute: test_ayoub's generated winter week = 57 steps from 10 dishes, 158 min, the same as
the guide (summer 50 steps, 141 min). The merged guide is kept quieter than a single recipe: no "Back to"
lines and no generic "about N minutes left" reminders; only the `end_text`s, the 0-minute starts
(preheats, cooling) and the recipe-authored `checks` interrupt (winter week: 41 spoken interruptions
= 26 ends + 10 starts + 5 checks, down from 66). The background sentences do apply there, with the
dish name in front: winter 16 "carries on" + 16 "It's started... Next:" (121 utterances in all,
was 89); summer 16 + 16 (110, was 78). They are said with a step reading or on Done, so they are
not counted as interruptions.

## 3. How it stays equal to the engine

The player is the engine's list scheduler run online: at each moment it applies the same choice to
the steps whose predecessors are really finished. Two details make it exact:
* the cook is "busy" until Done is tapped (instead of start + hands-on minutes);
* a preheat that the engine shifts "just in time" is held, for the scheduler's bookkeeping, from the
  moment the greedy rule picks it, and really announced at (first use - preheat minutes); that first
  use is found by simulating the rest of the session with every step on time. A preheat the engine
  had to delay for another oven temperature carries the engine's `not_before` minute
  (`step.notBefore`) and is not picked earlier;
* with_prev chains: the greedy rule only picks the first part of a chain, and only when the whole
  chain fits around what is already reserved, computed from the session state with every step on
  time from now (running steps, chain parts still to come with their equipment, the cook held for
  the current hands-on step, for coming hands-on parts and for waits <= 2 min between parts); the
  later parts start by themselves when the previous one ends;
* the oven holds one temperature at a time also when the cook is late: a preheat whose announce time
  comes while a dish at another temperature is still in the oven waits until that dish comes out, and
  no oven step starts while a running preheat holds the oven at another temperature (on time, neither
  rule ever fires, since the engine schedule has no such overlap).

The tests check, for each of the 426 versions (default + every variant) and both parts (batch /
meal time, 762 sessions) and the merged weeks: the session finishes; total = engine total; each step
starts and ends where `engine.schedule` puts it; "Meanwhile," on the same steps; every `end_text` is
spoken once, at its end; reminders exactly at the expected times and none when switched off; never
two hands-on steps at once; a pause only when no hands-on step could start, and never with nothing
running. Plus reload mid-session (identical result), tab sleep, +2 / +5, auto-advance and the
language fallback.

## 4. Player API (cooking.js)

```js
const def = C.recipeSession("tn_markat", ["v"], "batch", { db });  // or C.weekSession(plan, prefs, { db })
const p = C.createPlayer(def, { clock: Date.now, speak, chime, settings: () => s, texts: C.buildTexts(raw), lang: "fr" });
p.start(); p.tick(); p.done(); p.extend(stepId, 2); p.extendLatest(5); p.dismissOffer(stepId);
p.view();          // {status: hands|paused|finished, current, timers, offers, evening, done, total, elapsedMs, plannedMs}
p.toJSON();        // saved as localStorage[C.storageKey(def)];  C.restorePlayer(saved, deps) resumes
```
`speak(u)`: `u.kind` = `step` (new hands-on step), `bgnote` ("It carries on by itself for N
minutes", right after a step with a waiting part), `launched` ("It's started..." on Done, said
before the next step), `end` (a wait ended: interrupts), `timer` (a timer button ran out:
interrupts), `start` (a 0-minute step starts by itself), `check` / `reminder`, `resume` ("Back to"),
`more` (+N confirmed), `info` ("All done"). `p.startTimer(i)` / `p.stopTimer(i)`: timer buttons of
the current step; `view().current` has `stopwatch, estimateMin, tag, note, buttons`; `view().launched`
the "It's started" line shown above the next step or in the pause.

## 5. Limits

* Speech recognition: Chrome / Edge (desktop and Android) and Safari (`webkitSpeechRecognition`,
  online, needs microphone permission). Firefox has none, so the microphone hint is hidden and only
  the Done button works. Chrome stops listening after a while or when the tab is hidden; voice.js
  restarts it, but a phone in a pocket will not hear "next".
* Speech synthesis needs a first tap (Start) on iOS/Android; voices depend on the device (Arabic
  voices are missing on many desktops: then it speaks with the default voice).
* Wake Lock: Chrome/Edge/Safari 16.4+; Firefox recent only. Without it the screen may sleep: timers
  stay right (timestamps) but a sleeping phone may not speak until it wakes.
* A background tab's timers are throttled: chimes may arrive a few seconds late; ends are never lost.
* Timer buttons only time what the text writes as a number ("turn once", "until golden", "a few
  minutes" get none); 74 of the 1,643 distinct hands-on step texts have buttons
  (`node tests/cooking.test.mjs -v` lists the 18 ambiguous ones: ranges, "a side" pairs, 30-second
  bursts, optional durations in parentheses).
