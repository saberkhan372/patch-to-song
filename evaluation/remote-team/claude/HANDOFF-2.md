# Handoff 2 · Chrome shutdown and the two-speaker trial kit

Follows [HANDOFF.md](HANDOFF.md). `engine.js` and `sync/` have not changed since then. Nothing is integrated, committed or published.

## 1. Chrome shutdown hang

**Finding: there is a way for this hang to happen that involves no MusicApp code, and I can trigger it on demand. The original hangs were not captured at the time, so I cannot prove they had this cause.**

Chrome starts a crash handler that detaches into its own process group and keeps the browser's stderr pipe. Playwright's `close()` waits until every holder of that pipe has gone. Its 30-second force kill targets only the browser's group, so it misses the handler. If the handler is slow to exit, `close()` waits forever.

`shutdown/mechanism.cjs` freezes the handler of its own test browser, then closes the browser:

| Trial | Result |
|---|---|
| Normal | Closed |
| Handler frozen | Still waiting at 45 s, then closed at once when the handler resumed |
| Handler frozen, stderr not shared | Closed in 0.4 s |

### The open AudioContext theory

Not supported. The specs that hung did not include my worklet test. The app itself also leaves its context open in every spec that plays, with either engine. Same Chrome (159.0.8154.113), interleaved variants, 4 workers:

| Method | Variant | Clean | Timeouts |
|---|---|---|---|
| Direct browser, 10 s limit | released | 36 / 36 | 0 |
| | candidate | 36 / 36 | 0 |
| | released + extra open context | 36 / 36 | 0 |
| | candidate + extra open context | 36 / 36 | 0 |
| | candidate + extra context cleaned up | 36 / 36 | 0 |
| Playwright runner, 8 tests, 40 s limit | released | 36 / 36 | 0 |
| | candidate | 36 / 36 | 0 |
| | released + cleanup | 36 / 36 | 0 |
| | candidate + cleanup | 36 / 36 | 0 |

Cleanup means disconnecting the node, closing its port and awaiting `AudioContext.close()` in `finally`. **With no hangs in any variant, this shows neither a fix nor a reduction from cleanup.** Zero in 36 still allows a true rate of up to about 8%.

The hang did not recur, so whatever delayed the handler is unknown. The earlier hangs came in clusters (about 07:58 and 08:02). Google's updater was active then, but also at times with no hang, so that is only a coincidence worth noting. The earlier difference between engines (1 in 34 against 0 in 35) is too small to mean anything.

### Minimum change I recommend

No engine or app change. For local runs against installed Chrome, point Playwright's `executablePath` (or `CHROMIUM_PATH`) at `shutdown/chrome-quiet.sh`, which keeps the handler off the pipe. It hides Chrome's stderr, so remove it when debugging Chrome itself. CI uses Playwright's own Chromium build, which I did not test. If a hang appears again, look for a leftover `chrome_crashpad_handler` before suspecting the engine.

## 2. Two-speaker trial kit

- `trial/index.html`: open it from disk. Plays or saves the host and follower clicks, and measures a WAV you choose. No microphone or network.
- `trial/cli.cjs`: the same from Node.
- `trial/TRIAL.md`: the five-minute Mac and iPad instructions.

The host is a low rising chirp and the follower a high one, so each is found even when they overlap. The first beat of each bar has a second click, which identifies the bar.

### Fixture results, not physical results

Generated recordings, five minutes each unless noted. Every "measured" case recovered the offset within 0.3 ms and drift within 0.1 ms/min.

| Fixture | Verdict |
|---|---|
| Fixed offsets: +12, −37.4, +0.4, +25 (quiet follower), +700 ms | Measured |
| Drift: +12, −6, +3 ms/min with an offset | Measured, kept apart |
| Noise, hum, reflections and 8% of clicks lost | Measured |
| 30 s gap with 200 ppm drift | Measured, gap reported |
| Reflection louder than the direct sound | Measured |
| Compressed to 64 kbps AAC and back | Measured: −14.0 ms, +4.0 ms/min, as generated |
| Silent follower, both devices on one sound, noise only, silence | Inconclusive |
| 45% of clicks lost, clicks buried in noise, wrong tempo | Inconclusive |
| Playback jumps 60 ms, or one device stops early | Inconclusive |
| 960 ms apart, or under 30 s long | Inconclusive |

The jump case first came back as "measured", because the analyzer ignored the half it had lost. It now counts clicks that fall off the beat.

## Checks

Node tests: 191 of 191 pass (143 existing, 25 sync, 23 trial). The page was checked in headless Chrome from a `file://` address, at phone width. I did not rerun the app's browser specs, since app and engine are unchanged and their fixture opens a local port, which this assignment ruled out.

## Run it

From this folder:

```bash
node --test tests/trial.test.mjs tests/trial-gaps.test.mjs tests/trial-inconclusive.test.mjs
```

```bash
PW="$PWD/../../node_modules" node shutdown/mechanism.cjs
```

```bash
PW="$PWD/../../node_modules" node shutdown/run.cjs 36 4
```

```bash
PW="$PWD/../../node_modules" node shutdown/runner.cjs 36 4
```

The mechanism test takes about 50 s and needs macOS. The two comparisons take about 5 to 8 minutes each. Saved results: `shutdown/results.json`, `shutdown/runner-results.json`.

## Unresolved

- No physical trial has been done. Real speakers, rooms, recorders and Safari are untested.
- Hand-started devices show drift only. The fixed offset is meaningful only once a live shared clock starts them.
- Offsets are known only within a two-second bar. A gap of exactly one bar looks like none.
- **For integration:** if `engine.js` fails to load, `app.js` builds a fallback worklet with its own `process` function. That copy lacks the `currentFrame` line, so scheduled starts would be wrong there until it is added.
