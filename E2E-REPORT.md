# Patch to Song E2E

Tested `61e6668` on `test-e2e-codex` with Playwright 1.56.1 and headless Chromium 156 on Linux. Each run serves the unchanged app from a fresh loopback port. External Google Fonts requests are blocked. Phone coverage uses Chromium touch emulation.

## Results

Both consecutive runs (2.1 and 2.2 minutes, one worker, no retries) produced **26 passes, 7 expected failures, 0 unexpected failures** in 33 E2E tests. Six failures cover five keyboard issues and one covers autosave.

CI runs syntax checks, engine tests and headless Playwright on pushes and pull requests. Playwright counts expected failures in its passing total. Each known failure includes a reproduction in the console. A fix produces an unexpected pass until the test is updated.

- The existing engine suite passed all 26 tests.
- Core coverage includes cable drags, Space routing and Undo, tape access, both groove editors, song canvas pixels, WAV contents, fresh-context song links, tempo-aware tape catches, ancestry, challenges 1–5, saved work, shared previews and suspended-autoplay puzzles.
- Layouts tested were 1366×768, 1024×768, 820×768, 820×1180 and 390×844, including a phone patch across horizontal scrolling.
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

## Reproduce

```sh
npm install --no-save --no-package-lock @playwright/test@1.56.1
CHROMIUM_PATH=/usr/bin/chromium npx playwright test tests/e2e.spec.mjs tests/audio-regression.spec.mjs --workers=1 --retries=0 --reporter=list
```

For bundled Chromium, run `npx playwright install chromium` and omit `CHROMIUM_PATH`.
