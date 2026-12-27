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

## Reproduce

```sh
npm install --no-save --no-package-lock @playwright/test@1.56.1
CHROMIUM_PATH=/usr/bin/chromium npx playwright test tests/e2e.spec.mjs --workers=1 --retries=0 --reporter=list
```

For bundled Chromium, run `npx playwright install chromium` and omit `CHROMIUM_PATH`.
