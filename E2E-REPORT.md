# Patch to Song E2E

Tested `61e6668` on `test-e2e-codex` with Playwright 1.56.1 and headless Chromium 156 on Linux. Each run serves the unchanged app from a fresh loopback port. External Google Fonts requests are blocked. Phone coverage uses Chromium touch emulation.

## Results

Both consecutive Stage 1 runs (2.1 and 2.2 minutes, one worker, no retries) produced **26 passes, 7 expected failures, 0 unexpected failures** in 33 E2E tests. Six failures cover five keyboard issues and one covers autosave. After the hosted menu adjustment, the completed local reruns (3.0 and 2.0 minutes) gave the same result.

CI runs syntax checks, engine tests and the E2E and audio suites on pushes and pull requests. The touch matrix runs separately. [Hosted CI passed after the menu navigation change](https://github.com/saberkhan372/patch-to-song/actions/runs/52140681437). Playwright counts expected failures in its passing total. Each known failure includes a reproduction in the console. A fix produces an unexpected pass until the test is updated.

- The existing engine suite passed all 26 tests. Across the three browser suites, 38 tests passed and 8 reproduced expected failures. The two clipping findings are measured in passing layout checks.
- Core coverage includes cable drags, Space routing and Undo, tape access, both groove editors, song canvas pixels, WAV contents, fresh-context song links, tempo-aware tape catches, ancestry, challenges 1–5, saved work, shared previews and suspended-autoplay puzzles.
- The responsive audit covers seven viewport sizes, including 1366×650 and 390×844. See the target-size tables below.
- Adversarial cases cover malformed song and puzzle links, repeated Undo/Redo through Chop and three-generation Ripple, confirmed replacement with eight full pads and recording A → B → A with 55% swing and accents.

## Keyboard and accessibility

No Tab cycles blocked entry or exit on the tested paths. Keyboard checks cover header controls, all eight rack scrubbers, Swing, Accent, all 128 grid steps, all 16 hand steps, and the 30s panel. Lost focus and unreachable controls remain separate issues.

| Finding | Reproduce at 1366×768 | Observed |
| --- | --- | --- |
| [APP BUG] Unnamed rack sliders | Tab through Attack, Decay, Sustain, Release, Cutoff, Peak, Time and Repeat. Inspect each slider in the accessibility tree. | All eight have value text but an empty name. Swing has a name. |
| [APP BUG] Step edits drop focus (two tests) | Tab to Kick drum step 2 in the grid and press Enter. Repeat on a fresh page after selecting Steps in the bottom bar. | Both buttons switch on, then focus moves to the document body. |
| [APP BUG] Cable panel unreachable | Tab to Amp Out, press Enter and Escape. Continue through Out Vol and press Tab. | The jack offers unplugging. Tab skips every cable and lands on Pad name. The Listen panel cannot be opened by keyboard. |
| [APP BUG] Unnamed cable region | Select a cable with a pointer and Tab to Listen. Inspect its containing region. | Its accessible name is empty. Tab reaches Unplug and Close and exits to Pad name. Escape closes it. This supplemental check requires a pointer to open the panel. |
| [APP BUG] Closing 30s drops focus | Tab to 30s, press Enter, Shift+Tab to Close the tape and press Escape. | The panel closes and collapses, but focus moves to the body instead of 30s. |

## [APP BUG] A pending autosave can overwrite a saved patch with Challenge 1

1. On a fresh page, click **+ Insert** on Space. Wait at least one second for the patch to save.
2. Set BPM to 160. Within 500 ms of the change, open **⋯ → Challenges**.
3. Leave Challenge 1 open for at least one second, then reload without exiting.

**Expected** — The saved Amp → Space → Out routing survives reload.

**Observed** — BPM is 160, but Amp connects directly to Out and Space shows **+ Insert**. Entering after autosave completes preserves the routing.

The delayed callback in `app.js` reads the current state after the challenge has replaced the patch. The test controls the debounce interval with Playwright’s clock and marks only the final known mismatch as an expected failure.

## Audio regression

Both runs passed all five tests with zero nonfinite or clipped samples. RMS differences use the sample-by-sample residual on a full scale of 1. The tests check float PCM before encoding as well as signed 16-bit WAV samples.

### Presets and Space

Each render contains 88,200 mono samples at 44.1 kHz (one 120 BPM bar). Every preset had zero RMS difference on re-render. The last three rows use Rubber bass with Space inserted and compare it with dry Rubber bass. Results matched across runs.


| Sound | RMS | Peak | RMS difference from dry |
| --- | --- | --- | --- |
| Rubber bass | 0.08974481837636501 | 0.28558212518692017 | — |
| Kick drum | 0.04079461963217373 | 0.31257370114326477 | — |
| Snare | 0.011500631689735924 | 0.22132007777690887 | — |
| Hi-hat | 0.004676779712433392 | 0.11658211052417755 | — |
| Glass bell | 0.08235993450851294 | 0.26413947343826294 | — |
| Breathing pad | 0.11618258517779967 | 0.2866680324077606 | — |
| Dub echo | 0.03067794133438447 | 0.1701347678899765 | — |
| Growl | 0.3326491842449886 | 0.42302897572517395 | — |
| Bare parts | 0.24830412834443982 | 0.40359243750572205 | — |
| Echo | 0.06253807750485739 | 0.23657652735710144 | 0.05876899676438805 |
| Room | 0.06612291814537236 | 0.21786309778690338 | 0.044805630437267506 |
| Grit | 0.19827270504757227 | 0.37969598174095154 | 0.1165232882248269 |

### Swing and accents

A three-hit test signal measured 0.006507543519733072 RMS without an accent and 0.007398685050569299 with the second hit accented. Its RMS gain was 1.370363506763709× and the full-bar RMS difference was 0.0013915730652842581 at all three swing values. Other samples were identical. The even hit at 100% was one frame late, within the one-frame rounding tolerance.

| Swing | Odd onset (frame) | Next even onset | RMS difference from straight |
| --- | --- | --- | --- |
| 0% | 5513 | 11025 | 0 |
| 55% | 6524 | 11025 | 0.005313387034100434 |
| 100% | 7350 | 11026 | 0.005315855347189942 |

### Three-generation Ripple

Each generation retained its 1.5 s length at 160 BPM. Undo restored all samples with zero RMS difference. Live captures can vary between runs.

| Run | Generation | Frames | Before RMS | After RMS | RMS difference |
| --- | --- | --- | --- | --- | --- |
| 1 | 1 | 66150 | 0.12438683107535235 | 0.12197745138726789 | 0.17273015414480014 |
| 1 | 2 | 66150 | 0.12743366744381793 | 0.1274886458872999 | 0.001590648043432448 |
| 1 | 3 | 66150 | 0.11724788567742395 | 0.11728547643417454 | 0.0008668223931692454 |
| 2 | 1 | 66150 | 0.12438683107535235 | 0.12197745138726789 | 0.17273015414480014 |
| 2 | 2 | 66150 | 0.12787644684190952 | 0.1279253043841225 | 0.002039027760167159 |
| 2 | 3 | 66150 | 0.11780884906912988 | 0.1178158778169424 | 0.0008878692380974881 |

### WAV export and fresh-context song links

Both arrangements use 55% swing and an accented kick. Every file had 1,064,960 frames at 44.1 kHz (24 s plus 6,560 frames of final-block padding). Starter drums must match exactly. The captured Dub echo recipe is regenerated from a compact link, with a regression ceiling of 0.01 RMS difference.

| Run | Arrangement | Local RMS | Shared RMS | RMS difference |
| --- | --- | --- | --- | --- |
| 1 | WAV drums | 0.1753659484832888 | 0.1753659484832888 | 0 |
| 1 | WAV echo | 0.17603815323584138 | 0.17603529799823897 | 0.0011104235034836776 |
| 2 | WAV drums | 0.1753659484832888 | 0.1753659484832888 | 0 |
| 2 | WAV echo | 0.17603815323584138 | 0.17603529799823897 | 0.0011104235034836776 |

## Responsive and touch audit

**Seven viewport checks passed. One additional test reproduced a phone swipe bug.** Chromium emulated a coarse touch pointer. Each viewport exercised Patch, Ear, 30s with recorded bars, the cable panel, both menus, the pattern grid, hand steps and Song. Wide was available at 1440 and 1366 px. Tests used real browser touch input, including 24 px upward drags to accent in both editors.

- **[APP BUG] Swiping from a cable cancels patching.** At 390×844 scroll right to LFO Out, tap it, swipe right from a cable near the left edge of the patch bay, then tap Oscillator Wobble. The rack scrolls back but only Wobble is armed. Starting the same swipe on a module heading preserves the connection gesture. LFO Out → Wobble works across the full 318 px scroll in Patch and Ear.
- **[APP BUG] Pad menu clips on the phone.** At 390×844 choose Pad as the LFO shape, play a bar, catch it, then open Pattern → pad actions. Lineage, Freeze, Reverse and Clear extend 36 px left of the editor and 24 px beyond the viewport. Their centers remain tappable locally. On the hosted 1366×768 run, the wrapped menu also put Lineage over the rack. The LFO Pad button intercepted the click after a second-generation catch was used as an oscillator and caught again. The ancestry test now selects these actions with Tab and Enter. [Hosted failure log](https://github.com/saberkhan372/patch-to-song/actions/runs/52140059361)
- **[APP BUG] Song crops the bar controls.** Open Song at any tested size. Every part header clips the bottom 2 px of its − and + buttons. Their centers remain reachable.
- The document itself had zero horizontal and vertical overflow. The 1366×650 rack had 1 px of horizontal overflow without requiring a scroll to patch. Other non-phone racks fit. At 390 px the cable panel needs horizontal scrolling and the rack and step editor need vertical scrolling. At 820 and 390 px, scroll Song horizontally for later parts.

### Targets below 44 CSS px

The audit flags controls narrower or shorter than the 44 px ergonomic benchmark. Each entry is width × height in CSS pixels, rounded down to tenths. Ranges combine repeated controls and tested states. A dash means no undersized target was measured there. Each group with a range includes all of its enabled members. The six original cable paths each have a 24 px hit stroke. All eight performance pads, Catch, LFO Out and Oscillator Wobble met the benchmark across all sizes.

The matrix covers enabled controls in the exercised views. It uses the enclosing label for pointer-transparent scrubbers. Each viewport test writes the per-state dimensions, counts, clipping and scroll details to its Playwright output directory in `audit.json`.

| Control | 1440×900 | 1366×768 | 1366×650 | 1024×768 | 820×768 | 820×1180 | 390×844 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| play | 110.1–113.5×40 | 110.1–113.5×40 | 110.1–113.5×36 | 106.1–109.5×40 | 92.7–98×40 | 92.7–98×40 | 95–98×40 |
| live | 87.6×40 | 87.6×40 | 87.6×36 | 83.6×40 | 71.1–72.8×40 | 71.1–72.8×40 | 72.8×40 |
| bpm | 129×20 | 129×20 | 129×18 | 56×20 | 40.6–44×20 | 40.6–44×20 | 44×20 |
| cue A–D | 32×34 | 32×34 | 32×36 | 28×34 | 28×34 | 28×34 | 28×34 |
| Patch | 60.5×34 | 60.5×34 | 60.5×36 | 60.5×34 | 53.2–54.8×34 | 53.2–54.8×34 | 54.8×34 |
| Song | 54.9×34 | 54.9×34 | 54.9×36 | 54.9×34 | 48.5–49.9×34 | 48.5–49.9×34 | 49.9×34 |
| preset | 118×40 | 118×40 | 118×36 | 96×40 | 84×40 | 84×40 | 84×40 |
| wideBtn | 71.8–75.9×40 | 71.8–75.9×40 | 71.8–75.9×36 | — | — | — | — |
| earBtn | 46.2×40 | 46.2×40 | 46.2×36 | 42.2×40 | 36.4–37×40 | 36.4–37×40 | 37×40 |
| tools menu trigger | 39×40 | 39×40 | 39×36 | 39×40 | 39×40 | 39×40 | 39×40 |
| pitch ×8 | 26×103.5 | 26×103.5 | 26×75.5 | 26×103.5 | 26×91.5 | 26×91.5 | 26×91.5 |
| gates ×8 | 43–70.7×30 | 40.3–66.6×30 | 40.6–66.8×30 | 47.8×30 | 28.2×30 | 28.2×30 | 23.3×30 |
| Decay | 43.1×44 | 40.3×44 | 40.7×44 | — | — | — | 43.3×44 |
| m-lfo modes | 38.4–63×28 | 36–59.4×28 | 36.5–59.8×24 | 42.7×28 | 33.6×28 | 33.6×28 | 27.8×28 |
| p-lfoRate | 204.4–327.3×20 | 192.5–309.3×20 | 194.5–311.3×18 | 225.8×20 | 180.2×20 | 180.2×20 | 151.4×20 |
| m-osc modes | 30.5–50.7×28 | 28.5–47.7×28 | 28.9–48×24 | 34×28 | 25.6–25.7×28 | 25.6–25.7×28 | 21–21.1×28 |
| p-oscTune | 94.5–155.1×20 | 88.7–146.2×20 | 89.7–147.2×18 | 105.1×20 | 80×20 | 80×20 | 66.2×20 |
| p-oscMod | 94.5–155.1×20 | 88.7–146.2×20 | 89.7–147.2×18 | 105.1×20 | 80.1×20 | 80.1×20 | 66.3×20 |
| m-filter modes | 64–104.4×28 | 60.1–98.5×28 | 60.8–99.1×24 | 71–71.1×28 | 54.3–54.4×28 | 54.3–54.4×28 | 45.2×28 |
| Filter Sweep | 84.1–205.3×20 | 72.4–187.5×20 | 74.4–189.5×18 | 105.3×20 | 167.2×20 | 167.2×20 | 139.6×20 |
| m-fx modes | 64–104.4×28 | 60.1–98.5×28 | 60.8–99.1×24 | 71–71.1×28 | 54.3–54.4×28 | 54.3–54.4×28 | 45.2×28 |
| Space Mix | 84.1–205.3×20 | 72.4–187.5×20 | 74.4–189.5×18 | 105.3×20 | 167.2×20 | 167.2×20 | 139.6×20 |
| p-ampLevel | 24×116.8 | 24×116.8 | 24×86.8 | 24×116.8 | 24×122.8 | 24×122.8 | 24×122.8 |
| p-outVol | 24×116.8 | 24×116.8 | 24×86.8 | 24×116.8 | 24×122.8 | 24×122.8 | 24×122.8 |
| pad name | 120×34 | 95.3×34 | 95.3×34 | 643.6×34 | 440.2×34 | 440.2×34 | 102.3×34 |
| pad menu trigger | 33×34 | 33×34 | 33×36 | 33×34 | 33×34 | 33×34 | 33×34 |
| pad sliders ×4 | 106.7×20 | 100.5×20 | 100.5×18 | 237.6×20 | 186.7×20 | 186.7×20 | 79.2×20 |
| grid steps ×128 | 21.3×54.1 | 19.8×32 | 19.8×22 | 54×37.6 | 41.3×37.6 | 41.3×89.1 | 14.5×22 |
| 30s | 43.3×42 | 43.3×42 | 43.3×36 | 43.3×42 | 43.3×42 | 43.3×42 | 43.3×42 |
| liveTape | 1275.1×42 | 1202.8×42 | 1202.8×34 | 869×42 | 665.6×42 | 665.6×42 | 235.6×42 |
| playable keys ×8 | 155.4×42 | 146.3×42 | 146.3×36 | 104.6×42 | 79.2×42 | 79.2×42 | 25.4–25.5×42 |
| Pattern | 75×34 | 75×34 | 75×36 | 75×34 | 65.2–67.4×34 | 65.2–67.4×34 | 67.4×34 |
| tape bar buttons | 404.8–932.2×29 | 361–893.5×29 | 317.2–953.6×29 | 220.1–724.7×29 | 179.2–565.5×29 | 174.6–572.6×29 | 77.2–250.5×29 |
| undo | 61.9×40 | 61.9×40 | 61.9×36 | 57.9×40 | 50.6×40 | 50.6×40 | 50.6×40 |
| hand steps ×16 | 71.1×42 | 66.6×42 | 66.6×36 | 45.7×42 | 33×42 | 33×42 | 26.3×42 |
| Attack | — | 43.3×44 | 43.7×44 | — | — | — | — |
| grid row labels ×8 | — | 78×32 | 78×22 | 78×37.6 | 78×37.6 | — | 78×22 |
| Song mute cells | — | 192×36.7–36.8 | 192×26.5 | 192×36.7–36.8 | 192×36.7–36.8 | — | 192×24 |
| Cutoff | — | — | — | — | 82.5×33.3 | 82.5×33.3 | 68.8×33.3 |
| Peak | — | — | — | — | 82.6×33.3 | 82.6×33.3 | 68.8×33.3 |
| Space Time | — | — | — | — | 82.5×33.3 | 82.5×33.3 | 68.7×33.3 |
| Repeat | — | — | — | — | 82.6×33.3 | 82.6×33.3 | 68.8×33.3 |

#### Same dimensions at every viewport

| Control | Width × height |
| --- | --- |
| + Insert | 58.4×22 |
| Amp and Out jacks ×4 | 34×46 |
| edit.Open its patch | 112.5×34 |
| edit.→ Osc | 57.8×34 |
| edit.→ LFO | 59.2×34 |
| edit.Chop | 51.1×34 |
| edit tabs A–D | 27.5–29.1×34 |
| swing | 56×36 |
| Accent | 64.2×36 |
| Copy | 91.1×40 |
| Clear | 60.4×40 |
| Keys | 52.5×34 |
| Steps | 58.5×34 |
| tools menu ×9 | 210×38 |
| cablePop.Listen | 51.5×28 |
| cablePop.Unplug | 58×28 |
| cable close | 18.5×26 |
| 1 beat | 64.4×34 |
| 1 bar | 55.8×34 |
| 2 bars | 63.3×34 |
| 30s Patch | 60.5×34 |
| 30s Everything | 99.4×34 |
| 30s Refresh | 77.7×40 |
| 30s Close | 32.5×40 |
| loomHold | 57.2×40 |
| reverse speed | 43.9×34 |
| half speed | 48×34 |
| normal speed, double speed | 35.1×34 |
| edit.Lineage, Freeze / Reverse / Clear | 128×34 |
| Record pattern changes | 192.4×40 |
| Add part | 85.1×40 |
| wav | 111.4×40 |
| shareSong | 102.9×40 |
| part name ×4 | 118×32 |
| duplicate / remove / − / + ×4 | 28×34 |
| part pattern ×4 | 81×40 |

## Reproduce

```sh
npm install --no-save --no-package-lock @playwright/test@1.56.1
export CHROMIUM_PATH=/usr/bin/chromium
node --check engine.js && node --check app.js && node --test tests/engine.test.js
npx playwright test tests/e2e.spec.mjs tests/audio-regression.spec.mjs --workers=1 --retries=0 --reporter=list
npx playwright test tests/layout-matrix.spec.mjs --workers=1 --retries=0 --reporter=list
```

For bundled Chromium, run `npx playwright install chromium` and omit `CHROMIUM_PATH`.
