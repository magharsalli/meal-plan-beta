# Voice cooking mode

Plain-English notes for the site owner. Unpublished (branch `recipes-db`); the live site does not
load any of it.

| file | what it is |
|---|---|
| `assets/engine/cooking.js` | the step player: a pure state machine (no DOM, no timers), clock / speech / chime injected |
| `assets/engine/voice.js` | Web Speech wrapper: reads aloud, chime (Web Audio), "next" / "two more minutes" (SpeechRecognition), screen Wake Lock |
| `assets/engine/settings.js` | settings in `localStorage[PREFIX + "settings"]` (`mp.settings`; `PREFIX` is the one constant in `assets/v2/store.js`, rewritten to `mpb.` on the beta) + the settings form |
| `assets/v2/cook-view.js` + `assets/cook.css` | the cooking view, opened INSIDE the recipe page (`recipe.html`, the "Cook with voice" button of the shown phase) and the Sunday guide (`batch.html`, the week's merged session). It takes over `<main>`; "← Stop" saves the session and gives the page back. A saved unfinished session of the same recipe/version/phase (or week) turns the button into "▶ Resume" + "Discard". ⚙ opens the settings panel inside the view (voice, rate, language, auto-advance, reminders, chime volume, listen, wake lock) |
| `cook.html` | redirect stub for old links: `#recipe=<id>\|<variants>\|<phase>[\|gf]` -> `recipe.html?id=..&v=..[&gf=1]`, `#week` -> `batch.html` |
| `tests/cooking.test.mjs` | `node tests/cooking.test.mjs` (fake clock; `-v` prints the Sunday session line by line) |

The pages need an http server (`python -m http.server` in the repo) because they fetch `data/recipes.json`.

## 1. How a session runs

* The player **reads the current hands-on step** aloud and shows it (no stopwatch). Nothing happens by
  itself. The big **Done** button (or Space/Enter, or saying "next") moves on.
  **Auto-advance** (go on when the minutes are up) is a setting, off by default.
* **A step with a background part is ONE step** (owner's decision, Dec 2026): its text followed by its
  background time, read and shown as "Cover the soy mince with boiling water and leave it to soak — 10 min"
  ("— ~10 min" for doneness steps; fr/ar the same with "min"/"د"). Done starts its background timer
  (a countdown card "Running on its own") and the recipe continues at once with the next step(s);
  "Meanwhile," prefixes as before. No generic sentences ("{a} min à faire, puis...", "Ça continue tout
  seul...", "C'est lancé...") and no stopwatch any more. Other steps with 0 hands-on minutes (cooling...)
  start by themselves with the same short line and the session continues.
* **Oven preheat = a normal step** (owner, option B, Dec 2026): read and shown as the current step in its
  place ("Preheat the oven (or air fryer) to 200 °C — 10 min"); the cook presses Done when the oven is on
  and its 10-min timer starts then (chime + `end_text` when hot). Never started by itself (not even with
  auto-advance). It comes up once the engine's planned start is reached; if the cook would be on a
  hands-on step at that minute, it is read at the Done before (switch on early, never late).
* **Nothing to do:** when no hands-on step can start, the player says and shows ONCE "Nothing to do for
  now: waiting for the rice — 4 min left" (fr "Rien à faire pour l'instant : on attend ... — encore 4 min"),
  naming the running wait that ends FIRST among those a pending step needs (else among all running ones),
  then stays quiet with the countdowns until a chime (after a chime, a new pause says it again). The
  subject comes from the English `end_text` ("Check the rice: ..." -> "the rice"), else the first words
  of the step; in the Sunday guide the dish name follows in brackets. Speech kind `wait`.
* **Follow-up actions are their own steps** (data, Dec 2026): a step "simmer until tender, then drain" is
  `<id>` (the wait, `end_text` "Check the rice: it should be tender.") + `<id>_then` (hands-on, "Drain the
  rice and spread it out to cool.", 1-2 min, after `<id>`, no `with_prev`: the cook may do other work
  during the wait). 127 steps were split (106 default steps, 15 variant-only, 6 add_steps); per version
  active+passive minutes are unchanged or +1/+2 (the follow-up minute), passive unchanged.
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
  with 2 dishes). Steps with 0 hands-on minutes other than preheats ("let it cool") are just
  announced and start by themselves, even while the cook is busy.
* **Split steps stay together** (`with_prev`, see `docs/generator.md`): when a part ends (Done on
  its hands-on part, or the end of its wait), the next part of the same step starts at once. The
  player never offers another hands-on step between two parts, except during a wait of more than
  2 min, and then only a step that (on time) is over before the next part starts. If the cook is
  late on such a step, the next part waits for Done and then comes first.
* **Pause.** When nothing hands-on can start (only background work left), the screen shows the
  "Nothing to do for now: waiting for ..." line with a live countdown and the timer cards; the player is
  silent until the next chime.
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
  and action, so a reload (or closing the tab) resumes: the recipe page / Sunday guide shows "▶ Resume".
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
to the minute: test_ayoub's generated winter week = 62 steps from 10 dishes, 161 min, the same as
the guide (summer 53 steps, 142 min; 57/158 and 50/141 before the follow-up split). The merged guide is kept quieter than a single recipe: no "Back to"
lines and no generic "about N minutes left" reminders; only the `end_text`s, the 0-minute starts
(preheats, cooling) and the recipe-authored `checks` interrupt (winter week: 41 spoken interruptions
= 26 ends + 10 starts + 5 checks). Steps with a wait are read with their time and the dish name in
front ("Koshari: Rinse the lentils and simmer them ... — ~25 min"); a pause says once what it waits for.

**Merged preps (phase 3).** Batch steps expanded from the same prep template in several dishes (`prep_key`, only
after a gluten-free swap or a switch) are ONE step `prep:<key>` in the guide (`engine.mergePrepSteps`, python
`merge_prep_steps`): template text + "In one go: 105 g quinoa (70 g for A, 35 g for B).", active = longest part
(+1 min per extra dish for preps.json `merge_scales` templates), passive = longest part, one equipment slot, one
end_text; each dish's follow-up waits for it. Only templates with a wait and steps with no upstream step in the
session are merged (overnight soaks stay per dish). The card and the spoken line name every dish
("A · B: ..."); in fr/ar the line uses the template's translation `p.<template>.main` plus the `one_go` phrase when
that key exists, else English. batch.html shows one line with a chip per dish. `SESSION_V` 4.

## 3. How it stays equal to the engine

The player is the engine's list scheduler run online: at each moment it applies the same choice to
the steps whose predecessors are really finished. Two details make it exact:
* the cook is "busy" until Done is tapped (instead of start + hands-on minutes);
* a preheat is a current step (cook busy until Done, 0 min on time) that becomes ready at its planned
  start (`def.planned`: early when the bake follows within 20 min, else just in time — engine
  `PREHEAT_EARLY_MAX_GAP`), or at the last Done before it when that
  start falls inside the next hands-on step (then it starts earlier than the engine's minute, its
  "Meanwhile," moves to the step after it; the tests allow exactly that). A preheat the engine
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
p.view();          // {status: hands|paused|finished, current, timers, waiting, offers, evening, done, total, elapsedMs, plannedMs}
p.toJSON();        // saved as localStorage[C.storageKey(def)];  C.restorePlayer(saved, deps) resumes
```
`speak(u)`: `u.kind` = `step` (new hands-on step, with " — N min" when it has a wait), `wait` ("Nothing to
do for now: waiting for X — N min left", once per pause), `end` (a wait ended: interrupts), `timer` (a timer
button ran out: interrupts), `start` (a 0-minute step starts by itself, with its time), `check` / `reminder`,
`resume` ("Back to"), `more` (+N confirmed), `info` ("All done"). `p.startTimer(i)` / `p.stopTimer(i)`: timer
buttons of the current step; `view().current` has `text` (spoken line), `body` (shown text), `time` ("10",
"~10" or null), `buttons`; `view().waiting` = {id, label, remainingMs, text} in a pause.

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
