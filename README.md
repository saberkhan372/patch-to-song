# Patch to song

A zero-build static browser instrument for learning modular synthesis, sampling from it with patch-linked retrospective capture, and arranging patterns into a song.

**Play it live:** https://saberkhan372.github.io/patch-to-song/

**Teach or learn with it:** https://saberkhan372.github.io/patch-to-song/classroom/ has a 12-step Student Lab, a 45-minute Teacher Guide, and a one-page fix sheet. The pages are in [`classroom/`](classroom/).

## What it does
- **Patch:** Eight flat, color-coded modules (Sequencer, Envelope, LFO, Oscillator, Filter, Space FX, Amp, Output) with any-to-any cable routing, five clash-free scales, playable OLED screens, cable listening + mini signal trace, and 5 built-in predict-and-repair challenges.
- **Capture:** A rolling 30-second audio buffer that saves the exact patch behind every captured pad (**Open its patch**) and opens as one ribbon of tape (**30s**): tap a bar to pick it, or drag to loop any moment. One **Catch** button takes whatever you are holding.
- **Sequence & Song:** Eight sample pads (trim, pitch, reverse, 4-way chop), four 16-step patterns (`A–D`), a block song arranger with per-part pad mutes, a key for each part (living sounds are replayed from their patch, so timing never changes), a drawn filter or volume move for each part, live pattern-change recording, local `IndexedDB` autosave, and WAV export.

## Run locally
Serve the folder with any static server (HTTPS or `localhost` is required for `AudioWorklet`):

```bash
python3 -m http.server 8000
```

Run the sound-engine tests with Node:

```bash
node --test tests/engine.test.js
```
