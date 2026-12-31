# MusicApp decisions

See [remote design decisions](evaluation/remote-team/codex/DECISIONS.md). Earlier private research and guidance remain local.

2026-12-28 — Preserve coral audio cables and sockets across timbres so the Student Lab’s signal legend stays reliable. Show timbre changes on the pads and screens.
2026-12-28 — Gate the automatic Dare invitation on natural song completion because Catch occurs mid-lab. Keep manual Dares available throughout.

2026-12-28 — Use the combined main release 305871d for classroom captures. The earlier living-instrument version lacks the laptop layout and audio fixes included in the live app.

2026-12-28 — Treat pressure and hover as optional input for the iPad prototype. Reserve pressure above the 0.5 fallback for extra expression and retain existing finger, mouse and keyboard controls. Keep tilt and aftertouch out of the first hardware trial so the pressure mapping can be evaluated independently.

2026-12-28 — Publish iPad trials as private snapshots on a separate Sites origin so testing cannot overwrite the production origin’s IndexedDB songs. The preview tracks the last manually deployed commit and leaves production Pages tied to main.

2026-12-28 — Use a shared Perform and Pocket surface with the existing engine. Evaluate real-time controls on current sounds first, then add two-operator FM inside the oscillator so a caught sound can still be reopened and rebuilt. Defer a separate phone app and additional engines.

Keep the integrated prototype and both agent snapshots side by side on dev/remote-sync. A shared evaluation/package-lock.json replaces the original machine-specific dependency symlinks. The release files at the repository root stay independent of the trials.

2026-12-29 — Build new drums from one shared recipe of eight settings instead of separate engines, so any drum can blend into any other and a song link carries only numbers. Changing how drum-voices.js sounds changes the drums in links already shared: raise its VERSION and keep the old version playable.

2026-12-29 — Feed the railway diagrams from one `musicFeed()` in app.js, limited to about 15 updates a second and empty when nothing is sounding.

2026-12-30 — Draw moving sound with three small modules (live-wire.mjs, train-rows.mjs, perform-yard.mjs), each fed by one `soundFeed()` in app.js. They import nothing from the app, so they can be tested alone, and the app still works if one fails to load.

2026-12-30 — Place the filter gate in the Perform yard one bar after a sound is heard. In a loop the same sound is playing again as the first one passes the gate, so the measured effect of the filter can be drawn on it. During a change of pattern the two differ for up to one bar.

2026-12-30 — Keep held tracks and song jumps out of the saved song. They belong to a performance, and a song link should always sound the same.

2026-12-30 — When the web font cannot load, use a common font scaled to its width (`Familjen Stand-in` in theme.css). Without it, a wide system font pushed the Perform buttons over each other, which is why three tests failed on GitHub and passed on the Mac.

2026-12-30 — Edit the moves inside a caught sound by rewriting its recipe and rebuilding the audio, with no change to the engine, the project file or the link format. A redrawn sound is an ordinary caught sound, so older saves and links keep working. Slices of one catch share a recording and move together. Frozen slices stay as they are.

2026-12-30 — When a song link has room for only 64 of a sound's moves, keep the 64 that shape it most instead of every nth one. In the test example the rebuilt sound went from 0.7% off to 0.02% off.

2026-12-30 — Ripple replays a sound's recorded moves on the edited patch instead of flattening them (`rebase` in movement.mjs). An edit reaches the whole recording. A knob that was moving keeps its gesture, shifted by the same amount and held inside its range, because leaving the sweep where it was would make the edit silent after the first recorded move. Switches, notes and cables the recording had already changed stay as recorded.

2026-12-30 — Keep one name per guide and one home per fact. Fixes live only on the Fix Sheet, the order of the pages is the same everywhere, and page addresses stay as they were so links teachers have shared keep working.

2026-12-30 — Reset a shared device with My projects → New song, not Start over. Start over leaves the next student on the Song screen with the patch off, and New song keeps the last person's work.

2026-12-30 — Leave phone pairing out of the guides. The published site cannot pair devices without the local helper, so the group lab uses Stage view and one computer.
