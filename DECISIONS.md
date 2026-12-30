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
