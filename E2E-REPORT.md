# Patch to Song E2E

Tested `61e6668` on `test-e2e-codex` with Playwright 1.56.1 and headless Chromium 156 on Linux. Each run serves the unchanged app from a fresh loopback port. External Google Fonts requests are blocked. Phone coverage uses Chromium touch emulation.

## Results

Two consecutive fresh-server runs (2.1 and 2.4 minutes) each produced **21 passes, 1 expected failure, 0 unexpected failures** with one worker and no retries. Playwright includes the expected failure in its “22 passed” total.

- The existing engine suite passed all 26 tests.
- Core coverage includes cable drags, Space routing and Undo, tape access, both groove editors, song canvas pixels, WAV contents, fresh-context song links, tempo-aware tape catches, ancestry, challenges 1–5, saved work, shared previews and suspended-autoplay puzzles.
- Layouts tested were 1366×768, 1024×768, 820×768, 820×1180 and 390×844, including a phone patch across horizontal scrolling.
- Adversarial cases cover malformed song and puzzle links, repeated Undo/Redo through Chop and three-generation Ripple, confirmed replacement with eight full pads and recording A → B → A with 55% swing and accents.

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
