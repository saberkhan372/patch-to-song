# Harmony spec and audit of `61e6668`

Findings were reproduced in Node or headless Chromium against the unmodified app. All 26 existing tests pass. Safari and a physical iPad were not tested. "New" means introduced in `61e6668`.

## 1. Audit

### Fix first

**A. A pending save can overwrite the student's song (older).** `save()` checks for a temporary session when it schedules the write, not when the write runs 500 ms later (`app.js:159-162`). Opening a `#song=` link immediately after an edit wrote the *shared* song to IndexedDB. "Return to mine" restored the screen but did not save, so a reload brought back the shared song. *Fix:* cancel the timer on entry and write the student's own state, then save again on "Return to mine".

**B. Friend puzzles often do not notice the right answer (new).** Wave/mode buttons, step gates and note sliders never call `checkChallenge()` (`app.js:1057-1058, 1077`). Restoring a wave, gate or note left the puzzle unsolved; a cable repair worked. *Fix:* call it from those three handlers and `bindPadTo`.

**C. A crafted puzzle link silences the app until reload (older).** `smp` and `this.samples` are plain objects, so a sample id of `constructor` finds a built-in. Audio stayed dead after Exit, and "Keep my fix" broke autosave. This is denial of service only. `#song=` rejected the same id. *Fix:* use `Object.create(null)` for both stores and drop puzzle sources that are not local.

**D. Large families lose pads in links (older).** Decoding stops after six passes and resolves one generation per pass (`app.js:2509`). Chains of 5 and 6 pads arrived whole; 7 lost one and 8 lost two. *Fix:* loop until a pass makes no progress.

**E. Toggling a step drops keyboard focus (new).** `setStepState` rebuilds the grid (`app.js:1486`), so Enter on a step moves focus to `<body>`. *Fix:* update the button in place, or refocus the same row and step.

### `snapshot()`, `regrow()` and `#song=`

|Finding|Evidence|Fix|
|---|---|---|
|Swing is missing from `snapshot()` (new)|Regrow matches up to about 60% Swing, then drifts: 5.7% RMS error at 70, 18.7% at 100.|Store, restore and link `swing` per recipe (local fix: zero error).|
|Slow Random LFO + Noise changes in links (older)|`lfoPhase` is rounded to 4 decimals. 9 of 12 patches at 0.3–0.75 Hz diverged, by up to 134%; 0 of 36 at 1 Hz and faster did.|Send 9 decimals (0 of 12 diverged).|
|Mid-catch patch edits vanish in links (older)|Only key events are sent. A mid-bar cutoff jump regrew exactly locally; the link differed by 74%.|Send patch events, or say so when sharing.|
|Long hand takes are cut silently (older)|A 12.3 s take with 99 events arrived as 8.0 s with 64.|Report the cut before copying.|
|Bad or oversized links fail silently (older)|`#song=AAAA` shows no message.|Show "This link could not be opened."|

Accents (`acc`) round-tripped exactly.

**Link size**, with every step filled and accented, Swing 67:

|Song|JSON (cap 12,000)|Full URL|
|---|---:|---:|
|3 drums + 5 simple living pads, 4 parts|6,092|8,174|
|8-pad living family, 4 parts|10,822|14,481|
|Same, 32 parts|11,662|**15,601**|
|Same, 32 parts, Bengali names|11,662|17,761: **copied, but will not open**|
|8-pad family, each pad with about 70 key presses|over cap|refused with a clear message|

The encoder counts characters, but the decoder limits encoded bytes (`app.js:2478, 2484`). *Fix:* apply the decoder's 16,500 limit to the finished hash. Decoding blocked the page for 0.8–1.1 s here.

### Puzzle matching (`puzzleMatches`, new)

- `outVol` is ignored. A puzzle broken only by Out Vol = 0 was declared solved, while silent, when another knob moved. An unchanged puzzle does the same. Compare volume and refuse to copy a puzzle that already matches.
- A Space Time difference blocked a solve although Space was unplugged. Skip settings for modules with no path to Out.
- Attack uses ratios, so 3 ms fails against 4 ms. Accept differences under 10 ms.
- A Pad-wave puzzle is silent for the friend because links omit samples. Block copying and explain.

### Temporary sessions, storage and fallback

- Opening a song link during a Challenge, then "Return to mine", restored the Challenge patch (cutoff 600 Hz, not 7,793). Restore `chSnap` before copying `S` (`app.js:2609-2610`).
- Catching during a Challenge, exiting, then pressing Undo removed the catch *and* the previous edit. `exitChallenge` replaces `last` without adding history (`app.js:1815`); push it first.
- The Blob worklet and `ScriptProcessorNode` fallbacks both played; the latter also caught a full bar. WAV export may cause dropouts in the latter: each uninterrupted render took 109 ms, against a 23 ms buffer. There, yield after every block, not every 40.

### Keyboard and touch (new)

- After pointer use, Space on a button focused without Tab started playback. *Fix:* track focus changes, not only Tab.
- On coarse pointers, Swing is 56×36 px and Accent 60×36. `#patTools .sw-num` overrides the 44 px rule (`index.html:235, 424`). Restore it for both.

**Dropped, did not reproduce:** touch-drag accents failing on tablet layouts; Random LFO drift with Saw; audible Swing loss at moderate settings.

## 2. Harmony: which transposition works?

Tested on a throwaway `SongEngine` with a steady sine and a plucked bass. "Groove" is loudness-shape correlation with the original bass bar.

|Method|Bar length at −5 / +7|Bass groove at −5 / +3 / +7|Result|
|---|---|---|---|
|**Regrow at new pitch**|1.000 / 1.000|.990 / .995 / .995|Correct pitch and time|
|Change playback speed|1.335 / 0.667|.225 / .190 / .118|Drifts; at −5 it leaked into the next part|
|Simple 50 ms grains|1.000 / 1.000|.844 / .866 / .673|Lost the target pitch at −5 and +7|
|Retrigger 8th-note slices|1.000 / 1.000|.981 / .984 / .964|Good on plucks; .675–.885 on held notes, with gaps|

**Decision: regrow only.** One bar cost 41 ms dry and 110 ms with Echo here. Phase-vocoder stretching was not tested. Tape and Mix pads have no recipe, so they stay unchanged, and the app says so. The pad Pitch slider remains the tape-speed effect.

## 3. Harmony spec

### Beginner pressure test

The first minute is Play, patch, shape, Catch. Harmony must ask nothing there. I cut a semitone slider, global root-key menu, dissonant scale, tape-speed options and retune button. One small menu remains, already set to "Minor", plus a Song menu shown only when useful. The guide and Challenges do not change.

### Scales

Add four five-note scales. None contains a semitone or tritone, so notes within one combine safely. Five notes per octave also preserve slider ranges and melody shapes.

|Index|Label|Semitones|Notes from A|
|---:|---|---|---|
|0|Minor (default)|0 3 5 7 10|A C D E G|
|1|Major|0 2 4 7 9|A B C♯ E F♯|
|2|Open|0 2 5 7 10|A B D E G|
|3|Deep|0 3 5 8 10|A C D F G|
|4|Folk|0 2 5 7 9|A B D E F♯|

An old Minor loop can still clash with a new Major patch. If living pads differ after a change, show once: "Caught pads keep their old scale. Open one and Ripple to change it."

**Placement:** a native `<select aria-label="Scale">` at the right of the Sequencer heading. In a mock-up at six sizes from 768×1024 to 1440×900, rack scroll stayed **0 px**; note sliders lost 6 px of height. Give it a 44 px coarse-pointer hit area without adding layout height. Relabel steps and keys on change. Hide it in blind puzzles.

### Part key

Add `Key` beside each part's Pattern menu: **E↓ (−5), G↓ (−2), A (0), C (+3), D (+5), E (+7)**. In the mock-up it shared the Pattern row with no added height. On narrow 1–2 bar parts, shorten "Pattern C" to "C" (not yet mocked up). Hide the menu unless the part's pattern uses a pad that follows key.

A pad follows key when it has a recipe, is not a starter drum or Noise, has Sequencer Pitch patched to Oscillator Pitch, and is not kick-shaped (one repeated note plus Envelope to Wobble). This sorted all nine presets as intended. A "Follow key" toggle in the pad's `⋯` menu corrects mistakes. For Tape pads in a shifted part, say: "Mix 1 stays in A because it is a recording."

### Data model (keep `v: 1`)

|Where|Field|Default if missing|
|---|---|---|
|`patch.p.scale`|integer 0–4|0|
|`song[i].tr`|one of −5, −2, 0, 3, 5, 7|0|
|`pads[i].kt`|0/1, stored only when overridden|classifier above|
|`#song=` part|fifth item `tr`, only if non-zero|0|
|`#song=` pad|`kt`, only if overridden|classifier|

Scale belongs in the patch so that recipes, Undo, Ripple, puzzles and links carry it automatically. Old cached apps will open new links but ignore Harmony.

### Engine and app changes

1. Add `SCALES` and `degToOct(degree, scale = 0)`. Pass the patch scale at all three call sites. **Also add `SCALES` to the Blob worklet source (`app.js:220`)**, or that fallback will break.
2. In `regrow`, when a new patch overrides a held key, recompute `keyPitch`. Without this, a C rippled to Major kept its old pitch.
3. Add `SongEngine.tr` to the oscillator pitch sum, and `regrow(recipe, samples, patchOverride, tr = 0)`. Do not change `oscTune`: mid-catch patch events would undo it.
4. `ensureVariants()` regrows each needed pad/key pair into a separate `variants` store under `sid@tr`. Render one per task; finish before Play song or export. Pad or trim to the base length: hand clips varied by up to 433 samples, which would move trims.
5. In Song mode, `hit()` uses `samples[sid + '@' + tr]` when the pad follows key, otherwise the original. Never change playback rate for part key.
6. Live playback, `renderSong()` and links use the same function. Never save variants in IndexedDB or links; remove unused ones from the page and engine.
7. Add `scale` to `CLAMP`, or `sanitizePatch` will discard it. Compare it explicitly in `puzzleMatches`, which skips integer fields. Preset loading keeps the current scale.

With these fields, the worst 8-pad, 32-part JSON was 11,894 characters (URL 15,910), 106 below the cap.

### Acceptance tests

1. A recipe without `scale` regrows identically to `61e6668` (prototype: identical).
2. No two notes in a scale are 1, 6 or 11 semitones apart; labels match pitches.
3. For all five shifts, a variant is exactly as long as its base, within 1% of target pitch, and at least .98 groove correlation on the default bass.
4. Drums and Tape pads are sample-identical at `tr` 0 and +5 (drum prototype: 0 difference).
5. Live 128-sample blocks and WAV 8,192-sample blocks match exactly (prototype: 0 difference).
6. A −5 part leaves no melody in a following empty part.
7. Local and shared +5 variants differ by under 1% RMS (prototype: 0.02%).
8. Old saves and links sound unchanged. New fields survive Undo, duplicate, reload and links; invalid values become defaults.
9. Existing tests pass. Playback, tuning and export work in worklet, Blob and ScriptProcessor modes, and on a real iPad.
10. Rack scroll is 0 px at all six sizes; both menus work by keyboard and touch.
11. A new student finishes the guide's first four steps without opening either menu.

**Build order:** fix A–E and the link limit, then scales, then part key.
