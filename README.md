> **Remote development branch** · [Start here on a new computer](CURRENT.md). The trials are in `evaluation/remote-team/`. The root app is the release baseline.

# Patch to song

A zero-build static browser instrument for learning modular synthesis, sampling from it with patch-linked retrospective capture, and arranging patterns into a song.

**Play it live:** https://saberkhan372.github.io/patch-to-song/

**Teach or learn with it:** https://saberkhan372.github.io/patch-to-song/classroom/ holds the Guides. **Learn** goes from the 12-step Student Lab to eight Sound Labs and six Pencil Lab tutorials. **Teach** has a 45-minute Teacher Guide, four Pencil Lessons, and Pictures and Clips for a projector. The Fix Sheet collects every fix in one place. The app opens them from **⋯ → Guides**, and the pages are in [`classroom/`](classroom/).

## What it does
- **Patch & Playful Synthesis:** Eight flat, color-coded modules (Sequencer with Pitch, Gate, and per-step **Accent** output; Envelope; LFO; Oscillator with 7 waveforms including FM and equal-power **Noise+Tone mix**; Filter; Space FX; Amp; Output), any-to-any cable routing, **Drum Lab** & **Lead Lab** presets, momentary **held cables** (two-finger touch or Shift-press), **Cable A/B (`Hold mute`)**, zero-Undo **`+ Try a cable`** previews, playable OLED screens, and 5 built-in predict-and-repair challenges.
- **Drum Maker:** Sixteen drums on a playable map. Tap one, drag between them to blend, shape it with eight settings, then send it to a pad or fill every empty pad with a matching set. A made drum is stored as eight numbers and a seed, so song links rebuild it exactly.
- **Capture:** A rolling 30-second audio buffer that saves the exact patch behind every captured pad (**Open its patch**) and opens as one ribbon of tape (**30s**): tap a bar to pick it, or drag to loop any moment. One **Catch** button takes whatever you are holding.
- **Sequence, Wander & Song:** Eight sample pads (trim, pitch, reverse, 4-way chop, Pad FX send bus), four 16-step patterns (`A–D`) with downbeat-safe **Wander** groove mutation (`Keep` / `Go back`), a block song arranger with per-part pad mutes, part keys, drawn filter/volume moves, live pattern-change recording, local `IndexedDB` autosave, `.patchsong` project export, `#song=` sharing, and WAV export.
- **Studio Desk, Multi-Device Remote & Projector Stage View:** On wide displays (`≥1560×860`), Pad FX and Live Mix dock into a 3-column Studio Desk. Up to two companion devices (iPhone **Groove** + iPad **Lead** / **Pads**) can pair over local Wi-Fi with first-touch `P1`/`P2` ownership and **`Abs | Rel`** XY pads, while **⋯ → Stage view** (`stage.html`) opens a watch-only classroom projector display synced over `BroadcastChannel`.

## Play with a pen and keyboard

- **Write a beat.** In Pattern or Steps, sweep sideways along one row. Press harder for a gold accent. Lift to apply the row. Undo takes back the whole stroke. A light tap toggles one step. If pressure is unavailable, use Accent.
- **Play the tape.** Start a loop and let a few beats go by. Drag across the tape to find a sound. Start low on the strip for a wide loop, then press harder to squeeze it down to a buzz. Ease off to bring the beat back. Lift and press Catch to save the loop.
- **Watch the sound travel.** Wires carry their own signal, hits run along the Pattern rows, a magnifier follows the Song, and Perform shows every pad joining the main line, passing the filter and reaching OUT. Pull a wire aside to play a note, use a track's signal to hold it back, or use the arrow on a Song part to go there on the next bar line.
- **Aim before playing.** Hover a supported pen over Filter or Perform to preview frequency and peak, or over a socket to outline possible connections. Hold Shift while moving a trackpad pointer for the same preview. Ear mode hides these hints.
- **Find a drum before you hit it.** Open the Drum Maker and hover a supported pen over the map. The tip names the drum or blend under it. Once the tip is on the glass, a resting palm does not strike drums.
- **Use both hands.** Play notes with A S D F G H J K or trigger pads with 1–8 while drawing with the pen. Try holding one note and tracing a slow arc across Filter.

The [Pencil Lab](classroom/ipad-lab.html) shows each move in a short clip.

Drawing uses browser pointer events. Pressure and hover depend on the pen, screen and browser. Safari does not report an Apple Pencil Pro squeeze or roll to web pages, so they do nothing on the site. Adding the site to the Home Screen requests a standalone window. Save important work before switching contexts. The app still needs a connection to load.

## Run locally
Serve the folder with any static server (HTTPS or `localhost` is required for `AudioWorklet`):

```bash
python3 -m http.server 8000
```

Run the sound-engine tests with Node:

```bash
node --test tests/engine.test.js
```
