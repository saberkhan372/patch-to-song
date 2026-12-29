> **Remote development branch** · [Start here on a new computer](CURRENT.md). The trials are in `evaluation/remote-team/`. The root app is the release baseline.

# Patch to song

A zero-build static browser instrument for learning modular synthesis, sampling from it with patch-linked retrospective capture, and arranging patterns into a song.

**Play it live:** https://saberkhan372.github.io/patch-to-song/

**Teach or learn with it:** https://saberkhan372.github.io/patch-to-song/classroom/ has a 12-step Student Lab, a 45-minute Teacher Guide, five iPad and Pencil tutorials with four lessons, and a one-page fix sheet. The pages are in [`classroom/`](classroom/).

## What it does
- **Patch:** Eight flat, color-coded modules (Sequencer, Envelope, LFO, Oscillator, Filter, Space FX, Amp, Output) with any-to-any cable routing, five clash-free scales, playable OLED screens, cable listening + mini signal trace, and 5 built-in predict-and-repair challenges.
- **Capture:** A rolling 30-second audio buffer that saves the exact patch behind every captured pad (**Open its patch**) and opens as one ribbon of tape (**30s**): tap a bar to pick it, or drag to loop any moment. One **Catch** button takes whatever you are holding.
- **Sequence & Song:** Eight sample pads (trim, pitch, reverse, 4-way chop), four 16-step patterns (`A–D`), a block song arranger with per-part pad mutes, a key for each part (living sounds are replayed from their patch, so timing never changes), a drawn filter or volume move for each part, live pattern-change recording, local `IndexedDB` autosave, and WAV export.

## Play with a pen and keyboard

- **Write a beat.** In Pattern or Steps, sweep sideways along one row. Press harder for a gold accent. Lift to apply the row. Undo takes back the whole stroke. A light tap toggles one step. If pressure is unavailable, use Accent.
- **Play the tape.** Start a loop and let a few beats go by. Drag across the tape to find a sound. Start low on the strip for a wide loop, then press harder to squeeze it down to a buzz. Ease off to bring the beat back. Lift and press Catch to save the loop.
- **Aim before playing.** Hover a supported pen over Filter or Perform to preview frequency and peak, or over a socket to outline possible connections. Hold Shift while moving a trackpad pointer for the same preview. Ear mode hides these hints.
- **Use both hands.** Play notes with A S D F G H J K or trigger pads with 1–8 while drawing with the pen. Try holding one note and tracing a slow arc across Filter.

Drawing uses browser pointer events. Pressure and hover depend on the pen, screen and browser. Adding the site to the Home Screen requests a standalone window. Save important work before switching contexts. The app still needs a connection to load.

## Run locally
Serve the folder with any static server (HTTPS or `localhost` is required for `AudioWorklet`):

```bash
python3 -m http.server 8000
```

Run the sound-engine tests with Node:

```bash
node --test tests/engine.test.js
```
