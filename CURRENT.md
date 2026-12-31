# Resume on a new computer

Use branch `dev/remote-sync`. The root application is the single source of truth for the app, 16" Studio Desk, and static wireless Remote modules (`remote-host.mjs`, `remote-client.mjs`, `remote-panel.mjs`, `pair.mjs`, `pairing-panel.mjs`, `port.mjs`, `phone.html`, `phone.mjs`). The Node LAN relay (`evaluation/remote-team/codex/wireless.mjs`) serves the root app directly for `npm run remote`, while keeping the deferred two-speaker trial assets in [evaluation/remote-team/codex](evaluation/remote-team/codex). The sibling [Claude](evaluation/remote-team/claude/HANDOFF-2.md) and [Antigravity](evaluation/remote-team/antigravity/HANDOFF-2.md) snapshots preserve the original experiments. Their assignment notes are historical.

## Start on a Mac

Install Git, Node.js 22 or 24 with npm, and Chrome. The QR screenshot test also needs Swift from Xcode Command Line Tools. From a new checkout:

```sh
git clone --branch dev/remote-sync https://github.com/saberkhan372/patch-to-song.git MusicApp
cd MusicApp/evaluation
npm ci
npm run remote
```

Open [Remote](http://127.0.0.1:8043/?remote=wifi) on the Mac. In another terminal in the same evaluation directory run `npm run speakers` for [the separate two-speaker trial](http://127.0.0.1:8044/). Use Control-C to stop a helper. Both default to the Mac's en0 interface. If Wi-Fi uses en1, for example, use `npm run remote -- en1` or `npm run speakers -- en1`. Only open QR invitations on a trusted private network. Control and timing messages are unencrypted.

Use `npm test` in evaluation for the focused Chrome and protocol checks. See [the technical handoff](evaluation/remote-team/codex/HANDOFF.md) for broader tests. Install dependencies in evaluation even when working in one of its subfolders. The root Playwright config keeps release CI separate.

## Status and next step

Remote controls one Mac engine. The speaker trial plays distinct clicks on separate clocks. No independent instrument jam yet. The prior review passed 45 browser checks, 2 protocol tests and 191 Node tests. Synthetic clocks scheduled 150 bars with a maximum 4.59 ms difference in one no-network-delay scenario. Hardware alignment, physical Safari recovery and classroom Wi-Fi remain unverified.

Next, run [the two-speaker check](evaluation/remote-team/codex/SPEAKERS.md) on a Mac and iPad with an equidistant recorder. Measure the WAV locally. Record offset, drift, residual p95 and gaps before integrating instrument sync. For iPhone control only, follow [the wireless checklist](evaluation/remote-team/codex/WIRELESS.md).

## Phase 5 interface review

The route below the transport keeps Patch, Pattern, Song and Perform available at every width. On larger screens, hold a module heading to see its neighbours. Select a Song lane by name to follow that pad silently into Pattern or Perform. In Loop mode the large Perform display shows the programmed steps. In Song mode it uses the same part-relative playhead as the timetable.

The visual pass covered Patch, Pattern, Song and Perform in Chrome at 1366×768, 820×1180 and 390×844. All 12 viewport checks and 335 Node tests passed. On portrait phones, Pattern starts with the step grid. Sound scrolls to the pad editor and tapping Pattern returns to the grid. The patch rack still pans horizontally.

Double-click `Review instrument.command` on Mac to repeat the viewport checks with Chrome, Node and the installed Playwright dependencies. It uses isolated profiles and temporary local servers. Screenshots and diagnostic JSON go in a new timestamped folder under `review/`. Run `node --test tests/*.test.*` for the Node suite. The next check is physical iPad and phone Safari, especially touch gestures, browser chrome and audio recovery. The full browser regression suite was not run in this pass.

## Drum Maker and musical diagrams

The Drums button beside the keys opens 16 blendable drum voices with eight shaping settings. A drum can be sent to a pad, reopened, or used to fill the empty pads. The railway diagrams show pad hits, notes and control signals from the live music. The drums have been measured and tested but still need a listening pass, and the Stage diagrams need checking on a projector.

## The live railway

Sound now moves through a diagram in every view.

- Patch: each wire carries the last beat of its own signal. Pull a wire aside and let go to play a note; the nearer the socket it leaves from, the lower the note.
- Pattern: each hit runs along its row in the shape of its sound. The signal beside a track's name holds its steps back until it is released.
- Song: a magnifier rides with the playhead. The arrow on a part starts the song there, or sends a playing song there on the next bar line.
- Perform: the pads and the patch run down their own sidings, join, pass the filter and reach OUT. Tap a siding to play its pad or its signal to hold it. "Show landscape" brings back the earlier drawing.

Held tracks and jumps are live controls. They are not saved with the song and do not change a catch of the patch. On screens narrower than 1050 px the Pattern grid has no signal buttons, and in a phone's Perform view they are small. Reduced motion keeps the diagrams still. Still to do: watch it on a real phone, iPad and projector.

## Redraw a movement

Catch the patch while a knob is moving, select that pad and press Movement in the pad editor. Each knob that moved has a lane. Draw, Erase and Smooth change only the stretch the stroke covers, and the pad plays the new version the next time it sounds. Undo steps back one stroke at a time. Knob changes come from `movement.mjs` (Codex) and the ribbon from `movement-ribbon.mjs` (Antigravity). Claude connected them in app.js.

A Pencil takes over from a palm that landed first. Full-mix catches have no recorded moves, so they have no Movement button, and neither do moves made with Whole mix on Perform. `applyMovement` can fit a movement to a different patch, but nothing in the app uses it yet. Still to do: try it on a real iPad with a Pencil, and listen.

Ripple now keeps these moves, in the sound you edit and in every sound made from it. Turning a knob that was swept shifts the whole sweep. A frozen sound keeps the version of its parent it was made from, and stays in song links. Two limits remain. A sound that plugged in its parent part way through the catch is not updated by a Ripple. In a song rippled before this change, sounds made from the rippled one still hold their old moves, which play again after the next Ripple or redraw.

## The guides

`classroom/` is one set of eight pages with the same menu, a line at the top saying where you are, and a way onward at the end. Learn: Student Lab, Sound Labs (`playful-patching-lessons.html`), Pencil Lab (`ipad-lab.html`). Teach: Teacher Guide, Pencil Lessons (`ipad-lessons.html`), Pictures and Clips (`visuals-gallery.html`). Look up: Fix Sheet (`troubleshooting.html`). Addresses and old anchors are unchanged. Every fix lives on the Fix Sheet; the other pages link to it. The app opens the set from ⋯ → Guides and from the end of the walkthrough, and the guides' Open the app links come back to the same tab.

`tests/guide-set.test.mjs` (Codex) checks the menu, links, anchors, counts and button names against the source, so renaming a button in the app fails the test until the guides follow. Antigravity designed the home page map. Claude wrote the pages. Still to do: try the labs with students, with a real Pencil and by ear. The pictures and clips on Pictures and Clips show an earlier version of the app.

## Apple Pencil

The Pencil Lab is `classroom/ipad-lab.html`: five animated drawings of the moves (`classroom/ipad/gestures/`), six tutorials and clips recorded from the running app. The clips loop silently on screen, play with sound on request and can all be paused.

Hovering now names the drum under the tip on the Drum Maker map and previews the desk mix pad. A resting palm is ignored on both while the tip is down. A palm that lands before the tip still counts as a touch on the map, unless iPadOS filters it first. Pads and keys always accept touches, so the other hand can play.

Safari does not pass a squeeze or barrel roll to web pages. All Pencil tests use simulated pen input. Still to do: try the guide with a real Pencil, above all the palm and how hard students need to press.

The Student Lab pictures and clips match the current design. The story pictures in `classroom/story/` still show the earlier one.

## Personal music

A clone contains code and synthetic tests. Songs, recordings and browser storage stay on the original computer. Export each important project through My projects → Export file, transfer the .patchsong file privately, and import it on the new device. Song links omit full-mix audio. See [handoff checklist](evaluation/device-readiness/README.md).
