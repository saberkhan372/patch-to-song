# Remote host trial

Run from evaluation/remote-team/codex. This is an ignored local snapshot. Nothing was published or merged.

## Try the local demo
Run `python3 -m http.server 8042 --bind 127.0.0.1` and open http://127.0.0.1:8042/?remote in Chrome. Use a fresh browser profile with a synthetic song. Click Pair test controller, keep both windows visible and start a loop on the host. Cue B, hold Fill or drag Whole mix. Disconnect on the host. Closing the popup should expire the connection after 1.5 seconds.

## Code
- app.js exposes a narrow adapter inside the existing Perform closure. Recording locks out gestures. Local Fill and Whole mix take priority. No engine or storage schema changes.
- remote-host.mjs and remote-client.mjs use a dedicated MessagePort, a 15-second pairing window, monotonic sequence numbers, host-issued tickets valid for 600 ms and 100 ms state updates. Host suspension or disconnection revokes the session. This assumes an ordered reliable channel. A lost individual release on an unreliable transport could leave a hold active while heartbeats continue.
- controller.html loads a snapshot of Antigravity's remote-panel.mjs. Compare it with the original before further integration. Claude's experiment remains separate.
- tests/app-fixture.mjs serves trial assets. tests/remote.spec.mjs covers popup pairing, two isolated browser contexts with a simulated bridge and local takeover. tests/remote-host.test.mjs covers validation and expiry.

## Reproduce
On this branch run npm ci in evaluation/ to install the shared test dependencies.
```sh
node --test tests/remote-host.test.mjs
CHROMIUM_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' ../../node_modules/.bin/playwright test tests/remote.spec.mjs tests/fill.spec.mjs tests/perform.spec.mjs --workers=2 --reporter=list
```

32 existing Fill and Perform checks passed. After panel integration all three Remote browser checks and one protocol check passed. Synthetic two-touch run in a 390×844 context held Fill during a ten-move sweep. The host audio engine switched A to B on the next bar (one trial), then released both inputs on link loss. Song JSON was unchanged with zero readwrite IndexedDB transactions during observation. The controller loads no audio engine. No speaker output was measured.

One same-machine Playwright bridge run measured 13 messages from client send to host dispatch, median 2.2 ms, range 1.7–4.7 ms. This excludes touch processing, audio and Wi-Fi. No physical device, AirDrop, Files, wireless pairing, network latency or synchronized speakers verified.

## Next
Add a trusted-network transport behind the port interface with explicit host approval and a short-lived single-use pairing credential. Keep the server on loopback until network exposure is authorized. Verify on a physical phone and Mac with repeat cues near bar boundaries, link loss, backgrounding and fresh pairing. Compare the latest panel against this snapshot first.

## Final team review

Integrated Antigravity’s final locked-state CSS, remote-test.html and tests/remote-panel.spec.mjs. The panel matches the final handoff byte for byte. Reran all 18 panel checks including capture, three integrated browser checks and the protocol test. Regenerate artifacts with CAPTURE_ARTIFACTS=1 and the Chrome path above.

Claude’s engine remains isolated. Ran `node --test ../claude/tests/*.test.*` (168 passed). Ran the worklet spec in a temporary copy three times in Chrome. All passed and exited. The reported intermittent shutdown hang is unresolved. Exact sample positions were checked offline. The live test checks when a bar notification arrives, not sound at a speaker.

Reran sync/measure.cjs in a separate copy. All 75 individual results and 15 summary rows matched. See review-clock/reproduced.json and review-clock/measure.log. Over five simulated minutes per run, corrected absolute downbeat error at the 95th percentile was 1.09 ms for home, 4.34 ms for busy school and 5.74 ms for uneven paths. No missed or doubled beats. The network and clock behavior are simulated. No timing changes were made to this host.

Next, implement a loopback-only pairing helper with two separate browser clients. Require host approval, reject a reused invitation and test release after loss. Physical Wi-Fi testing still needs permission to expose the helper beyond loopback.

## Wireless pairing update

The loopback-only helper task above is complete. See [WIRELESS.md](WIRELESS.md). Added wireless.mjs, Start Remote.command, pair.mjs, phone.html, phone.mjs and port.mjs. app.js selects this path with ?remote=wifi. remote-host.mjs drops a session on stale input during a remote hold. tests/wireless.spec.mjs, tests/read-qr.swift and tests/remote-host.test.mjs verify the new behavior. All 56 Chrome and two Node checks passed. The helper served the Mac dialog on 127.0.0.1:8043. No physical Wi-Fi trial yet.

## Reliability and integration

The host and phone now use Antigravity's pairing-panel.mjs and the countdown from the helper. Tests include machine decoding of the QR rendered inside the actual Mac dialog. The live header keeps the existing Disconnect phone action and adds Link stats. See WIRELESS.md for the definitions and exclusions. The test harness in pairing-test.html and tests/pairing-panel.spec.mjs uses synthetic data. The first physical invitation opened a listener on the Mac private interface and closed without a confirmed phone. This provides no evidence of iOS reachability.

The isolated tests/clock-bridge.spec.mjs reads Claude's engine and ClockFollower from the neighboring experiment at test time. It uses actual localhost origins and real WebSocket approval, two Chrome profiles with 48 kHz and 44.1 kHz AudioContexts, and separate synthetic click engines. An observer after each worklet detects signal frames and silences output. It checks four successive downbeats per engine and compares notification arrival only as a coarse sanity check. Delivery differences include browser scheduling. They are not speaker alignment measurements. The regular phone client has no audio engine. Run with ../../node_modules/.bin/playwright test tests/clock-bridge.spec.mjs --workers=1 --reporter=list.

## Second handoffs and speaker trial

Antigravity's final panel and tests match the integrated snapshots. Verified 324 clean shutdown comparisons from Claude's two result files. Did not repeat the handler suspension experiment. The crash-handler explanation remains plausible. No shutdown workaround applied. The backup AudioWorklet in app.js now copies currentFrame each block. A forced primary worklet failure exercised the backup.

Copied Claude's trial.js and analyzer into trial.js and measure.html, adapted the ClockFollower export in clock.mjs, and added speaker.html, speaker-phone.html, speaker.mjs and Start Speaker Trial.command. wireless.mjs selects separate allowlists and home pages for --speakers. pair.mjs and phone.mjs route approved sessions. Only one connection is allowed per helper. The speaker trial uses Web Audio buffers independently of the experimental engine.

From this directory run
~~~sh
node --test ../claude/tests/*.test.*
node --test tests/remote-host.test.mjs
CAPTURE_ARTIFACTS=1 CHROMIUM_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' ../../node_modules/.bin/playwright test tests/{speaker,wireless,remote,remote-panel,pairing-panel,backup-clock,clock-bridge}.spec.mjs --reporter=list --workers=2
~~~
191, 2 and 45 passed respectively. See review-clock/round2.log and final-trial.log. Five accelerated minutes with synthetic 48 kHz and 44.1 kHz clocks, 200 ppm apart and no network delay, scheduled all 150 bars on each with maximum difference 4.59 ms. Both showed completion after a last-bar race was corrected. Real WebSockets and muted Chrome audio were checked over a short loopback run. Use SPEAKERS.md for physical testing.
