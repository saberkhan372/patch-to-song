# Handoff · independent playback timing

**Recommendation: go ahead with a physical two-speaker trial, after the Remote milestone.** In simulation two engines with separate clocks held the same downbeat within about 2 ms (95th percentile) on ordinary Wi-Fi for five minutes, with no skipped or doubled beats. Simulation says nothing about speaker latency, which is now the biggest unknown.

Nothing here is integrated, committed or deployed. Uncorrected drift is real but slow: at 50 ppm between clocks it is 15 ms after five minutes, at 200 ppm it is 60 ms.

## Results

120 BPM, 150 downbeats per run, 5 random seeds per row (750 downbeats). Host 48 kHz, follower 44.1 kHz. Error is absolute, in true time, from clicks detected in the rendered audio with a frame counter outside the engine.

| Condition | Strategy | Median ms | 95% ms | Worst ms | Skipped / doubled |
|---|---|---|---|---|---|
| home wifi | naive | 13.67 | 22.32 | 25.52 | 0 / 0 |
| home wifi | scheduled | 7.61 | 14.36 | 15.54 | 0 / 0 |
| home wifi | **corrected** | 0.41 | 1.09 | 1.59 | 0 / 0 |
| bad drift | naive | 35.57 | 62.5 | 67.97 | 0 / 0 |
| bad drift | scheduled | 30.31 | 57.36 | 60.75 | 0 / 0 |
| bad drift | **corrected** | 1.24 | 2.51 | 4.61 | 0 / 0 |
| busy school | naive | 27.64 | 53.75 | 57.45 | 0 / 0 |
| busy school | scheduled | 6.36 | 14.78 | 17.07 | 0 / 0 |
| busy school | **corrected** | 1.51 | 4.34 | 7.41 | 0 / 0 |
| 30 s dropout | naive | 13.67 | 22.32 | 25.52 | 0 / 0 |
| 30 s dropout | scheduled | 7.61 | 14.36 | 15.54 | 0 / 0 |
| 30 s dropout | **corrected** | 0.47 | 1.32 | 3.37 | 0 / 0 |
| uneven path | naive | 13.67 | 22.32 | 25.52 | 0 / 0 |
| uneven path | scheduled | 3.75 | 9.41 | 11.25 | 0 / 0 |
| uneven path | **corrected** | 4.84 | 5.74 | 6.35 | 0 / 0 |

*naive*: the follower starts when a Play message arrives. *scheduled*: both start at an agreed frame, then run free. *corrected*: scheduled, plus steering.

### Assumed conditions

| Condition | Clock error, host / follower | One-way delay | Loss |
|---|---|---|---|
| home wifi | +20 / −30 ppm | 2 ms + random (mean 4 ms), 2% of trips 50–250 ms slower | one ping lost |
| bad drift | +100 / −100 ppm | same | one ping lost |
| busy school | +20 / −30 ppm | 5 ms + random (mean 25 ms), 10% spikes | one ping lost |
| 30 s dropout | +20 / −30 ppm | as home | nothing for 30 s |
| uneven path | +20 / −30 ppm | as home, but 10 ms slower one way | one ping lost |

These are my assumptions, not measurements of a real network. Clock error is constant within a run. Clocks are read, and messages handled, only at 128-sample block edges. The follower pings 20 times in two seconds, then once a second, starting about 3 s before the downbeat.

### What the numbers mean

- **Uneven delay cannot be corrected.** Pings cannot see a path that is slower one way. The error is half the difference, so 10 ms uneven gives 5 ms. A by-ear offset control would cover this and speaker latency together.
- **Correction is gentle.** A step changes length by at most 0.5%. The largest beat-to-beat change measured was 2.52 ms on a 500 ms beat. An 80 ms error closes in about 16 s.
- **Pitch does not move.** A held note is identical sample for sample with and without steering.
- The estimator subtracts a known half-block rounding at each end. Without that, everything sat about 2 ms late. Real browsers may add their own fixed delay.

## Smallest engine change

About 35 lines in `engine.js`, all inactive unless asked for:

1. `{t:'play', mode, run, at}`: `at` is the audio frame of the first downbeat and may be fractional. Stop cancels it. A start that arrives late joins at the next bar line with the right bar number.
2. `{t:'sync', run, bar, at, len}`: bar `bar` belongs at frame `at`, and a bar lasts `len` local frames. Steps bend toward that. Old runs, malformed messages and errors over one beat are ignored.
3. A frame counter that also runs through silence. The worklet sets it from `currentFrame`.
4. **Catch needed a fix.** It accepted only bars within 6 samples of nominal length, so at 50 ppm a two-bar Catch silently lost its editable recipe. The tolerance now widens, only while syncing.

`sync/clock.cjs` turns ping results into sync messages. It knows nothing about the network, so it can sit behind Codex's connection.

## Checks

| Check | Result |
|---|---|
| Existing engine, FM, FX-step, Fill, cuts, sound, Pad FX, project-file tests | 143 of 143 pass |
| New `tests/sync.test.mjs` | 25 of 25 pass |
| No schedule supplied, against released engine | Audio, messages and offline regrow bit-identical |
| `tests/sync-worklet.spec.mjs` in real Chrome | Passes: 44.1 and 48 kHz contexts start on the exact frame |
| Fill, FX-step, FM, Perform, audio-regression browser specs | Every test passes; see below |

**Update:** a likely mechanism was found, outside the engine. See [HANDOFF-2.md](HANDOFF-2.md).

**Unexplained at the time:** Chrome sometimes hung while Playwright was shutting down, after the tests had passed. It happened in several early runs of this copy, then once in 34 repeats. The released engine hung in none of 35. I found no cause, so watch for it before merging. The remaining browser specs (e2e, projects, sampling, layout and others) were not run.

## Run it

From this folder, with Node only:

    node sync/measure.cjs
    node --test tests/sync.test.mjs

`measure.cjs` takes about a minute and rewrites `sync/results.json`. The bit-identity test compares with `engine.js` in the parent repository. Browser specs need `@playwright/test`.

## Files

- Changed: `engine.js`
- Added: `sync/rig.cjs`, `sync/clock.cjs`, `sync/sim.cjs`, `sync/measure.cjs`, `sync/results.json`, `tests/sync.test.mjs`, `tests/sync-worklet.spec.mjs`

## Not covered, needs devices

- Speaker latency: iPhone, iPad and Mac built-in speakers, and Bluetooth, which I would exclude from the first trial.
- iOS interruptions, screen lock, and audio that stalls mid-play.
- Real school Wi-Fi, including networks that block device-to-device traffic.
- Tempo changes mid-play. A new tempo drops the sync until a fresh one arrives.
- LFO and oscillator phase are not aligned across devices. That changes tone, not timing.

**Suggested trial:** Mac and iPad side by side on built-in speakers, both playing the click pattern, recorded by one phone for five minutes. Measure the gap between clicks at the start and end. A constant gap is latency and can be dialled out. A growing gap means correction is failing. I would call it good if the gap stays within 10 ms of its starting value.
