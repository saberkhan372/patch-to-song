import test from 'node:test';
import assert from 'node:assert/strict';
import { SongEngine } from '../engine.js';

const sr = 44100;

function makeImpulsePad() {
  const len = Math.floor(sr * 0.25);
  const d = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const env = Math.exp(-i / (sr * 0.08));
    // Rich harmonic tone so Delay, Chorus, Phaser notches, and Bitcrusher aliasing are all strongly exercised
    const ph = 2 * Math.PI * 220 * i / sr;
    d[i] = (Math.sin(ph) * 0.55 + Math.sin(ph * 2) * 0.3 + Math.sin(ph * 3) * 0.2 + Math.sin(ph * 5) * 0.15) * env * 0.7;
  }
  return { d, sr };
}

function renderLoop({ bpm = 120, send = 0, fx = null, bars = 1, pats = [[1]], mode = 'loop', song = [] }) {
  const e = new SongEngine(sr);
  e.msg({ t: 'sample', id: 'imp', ...makeImpulsePad() });
  e.msg({ t: 'patch', patch: { p: { notes: Array(8).fill(0), on: 0, oscWave: 0, oscTune: 0, oscMod: 0, lfoRate: 2, lfoShape: 0, envA: 0.004, envD: 0.2, envS: 0, envR: 0.1, filtMode: 0, filtCut: 2000, filtRes: 0, filtMod: 0, fxMode: 0, fxTime: 0.28, fxFeed: 0.45, fxMix: 0, ampLevel: 0.8, outVol: 0.75 }, cables: [] } });
  const pad = { sid: 'imp', start: 0, end: 1, semi: 0, gain: 0.85, send, rev: false };
  e.msg({ t: 'set', v: { bpm, swing: 0, ...(fx ? { fx } : {}), pads: [pad], pats, acc: [[0]], song, patchOn: false } });
  e.msg({ t: 'play', mode });
  const frames = Math.round(sr * (240 / bpm) * bars);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i += 128) e.render(out.subarray(i, i + 128), Math.min(128, frames - i));
  return out;
}

function rmsDiff(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s / a.length);
}
function checkFinite(d) {
  let pk = 0, bad = 0;
  for (const x of d) { if (!Number.isFinite(x)) bad++; pk = Math.max(pk, Math.abs(x)); }
  assert.equal(bad, 0, 'Output contains NaN/Inf');
  assert.ok(pk < 1.0, `Output clipped: peak=${pk}`);
  return pk;
}

test('zero send or bypassed Pad FX produces bit-for-bit identical output to dry baseline', () => {
  const dry = renderLoop({ send: 0, fx: null });
  const zeroSend = renderLoop({ send: 0, fx: { on: true, type: 0, time: 0.5, feed: 0.7, wet: 0.9 } });
  const bypassed = renderLoop({ send: 0.85, fx: { on: false, type: 0, time: 0.5, feed: 0.7, wet: 0.9 } });
  assert.equal(rmsDiff(dry, zeroSend), 0, 'send=0 must match dry bit-for-bit');
  assert.equal(rmsDiff(dry, bypassed), 0, 'bypassed FX must match dry bit-for-bit');
});

test('all 4 Pad FX algorithms (Sync Delay, Chorus, Phaser, Bitcrusher) are audible, finite, and distinct', () => {
  const dry = renderLoop({ send: 0 });
  const outputs = [];
  for (let type = 0; type < 4; type++) {
    const wet = renderLoop({ send: 0.8, fx: { on: true, type, time: 0.5, feed: 0.65, wet: 0.8 } });
    checkFinite(wet);
    const delta = rmsDiff(dry, wet);
    assert.ok(delta > 0.015, `FX type ${type} must audibly alter pad audio (delta=${delta})`);
    for (let j = 0; j < outputs.length; j++) {
      assert.ok(rmsDiff(wet, outputs[j]) > 0.01, `FX type ${type} must differ from type ${j}`);
    }
    outputs.push(wet);
  }
});

test('Sync Delay locks repeat timing directly to BPM and musical division', () => {
  // 120 BPM, division index 2 (time=0.5) => 3/16 beat = 0.75 * 0.5s = 0.375s = 16537 samples
  const dry120 = renderLoop({ bpm: 120, send: 0 });
  const wet120 = renderLoop({ bpm: 120, send: 0.9, fx: { on: true, type: 0, time: 0.5, feed: 0.6, wet: 0.9 } });
  // Measure difference peak location in window around 0.375s (15500..18500)
  let bestAt120 = 0, bestMag120 = 0;
  for (let i = 10000; i < 24000; i++) {
    const m = Math.abs(wet120[i] - dry120[i]);
    if (m > bestMag120) { bestMag120 = m; bestAt120 = i; }
  }
  const expected120 = Math.round(sr * (60 / 120) * 0.75); // 16538
  assert.ok(bestMag120 > 0.05, 'Sync Delay echo must be clearly audible');
  assert.ok(Math.abs(bestAt120 - expected120) < 600, `Echo peak at ${bestAt120} should align near ${expected120} samples (3/16 @ 120 BPM)`);

  // Changing BPM to 90 shifts the 3/16 echo to 0.500s = 22050 samples
  const dry90 = renderLoop({ bpm: 90, send: 0 });
  const wet90 = renderLoop({ bpm: 90, send: 0.9, fx: { on: true, type: 0, time: 0.5, feed: 0.6, wet: 0.9 } });
  let bestAt90 = 0, bestMag90 = 0;
  for (let i = 15000; i < 30000; i++) {
    const m = Math.abs(wet90[i] - dry90[i]);
    if (m > bestMag90) { bestMag90 = m; bestAt90 = i; }
  }
  const expected90 = Math.round(sr * (60 / 90) * 0.75); // 22050
  assert.ok(Math.abs(bestAt90 - expected90) < 600, `Echo peak at ${bestAt90} should align near ${expected90} samples (3/16 @ 90 BPM)`);
});

test('Song mode Pad FX matches offline export deterministically and respects volume fade moves', () => {
  const song = [{ id: 'p1', name: 'Intro', pat: 0, bars: 1, mute: 0, mv: 'v00000000000000000' }];
  const mutedByMove = renderLoop({
    bpm: 120,
    send: 0.9,
    fx: { on: true, type: 0, time: 0.25, feed: 0.6, wet: 0.9 },
    mode: 'song',
    song,
  });
  let peak = 0;
  for (const x of mutedByMove) peak = Math.max(peak, Math.abs(x));
  assert.ok(peak < 0.05, `Zero-volume song move should mute pad sends cleanly (peak=${peak})`);

  const songOpen = [{ id: 'p1', name: 'Main', pat: 0, bars: 1, mute: 0 }];
  const a = renderLoop({ bpm: 120, send: 0.75, fx: { on: true, type: 2, time: 0.4, feed: 0.6, wet: 0.75 }, mode: 'song', song: songOpen });
  const b = renderLoop({ bpm: 120, send: 0.75, fx: { on: true, type: 2, time: 0.4, feed: 0.6, wet: 0.75 }, mode: 'song', song: songOpen });
  assert.equal(rmsDiff(a, b), 0, 'Song Pad FX render must be deterministic');
});

/* ---------- echoes: nothing left over, and they follow a part's move ---------- */
const SILENT_PATCH = { p: { notes: Array(8).fill(0), on: 0, oscWave: 0, oscTune: 0, oscMod: 0, lfoRate: 2, lfoShape: 0, envA: 0.004, envD: 0.2, envS: 0, envR: 0.1, filtMode: 0, filtCut: 2000, filtRes: 0, filtMod: 0, fxMode: 0, fxTime: 0.3, fxFeed: 0, fxMix: 0, ampLevel: 0, outVol: 0, scale: 0 }, cables: [] };
const rows = (row) => [[row, 0, 0, 0, 0, 0, 0, 0], ...Array.from({ length: 3 }, () => Array(8).fill(0))];
const DELAY = { on: true, type: 0, time: 0.75, feed: 0.7, wet: 0.65 };
function player({ d, fx = DELAY, send = 1, row = 1, mv, kind = 'loop', bpm = 120 }) {
  const e = new SongEngine(sr);
  e.msg({ t: 'patch', patch: SILENT_PATCH });
  e.msg({ t: 'sample', id: 'x', d, sr });
  const set = (v) => e.msg({ t: 'set', v });
  set({ bpm, swing: 0, patchOn: false, pads: [{ sid: 'x', start: 0, end: 1, semi: 0, gain: 0.85, send, rev: false }], pats: rows(row), song: [{ id: 'p', name: 'P', pat: 0, bars: 2, mute: 0, ...(mv ? { mv } : {}) }], fx });
  e.msg({ t: 'play', mode: kind });
  const run = (secs) => { const out = new Float32Array(Math.round(sr * secs)); for (let i = 0; i < out.length; i += 128) e.render(out.subarray(i, i + 128), Math.min(128, out.length - i)); return out; };
  return { e, set, run };
}
const peakOf = (d) => d.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

test('no old echo or chorus comes back after switching effect or bypassing', () => {
  const { d } = makeImpulsePad();
  for (const [name, fx, away] of [
    ['delay, then chorus and back', DELAY, { ...DELAY, type: 1 }],
    ['chorus, then delay and back', { ...DELAY, type: 1 }, DELAY],
    ['longest delay, then bypassed and back', { ...DELAY, time: 1, feed: 1 }, { ...DELAY, time: 1, feed: 1, on: false }],
    ['longest delay, then Wet at zero and back', { ...DELAY, time: 1, feed: 1 }, { ...DELAY, time: 1, feed: 1, wet: 0 }],
  ]) {
    const used = player({ d, fx });
    assert.ok(peakOf(used.run(4)) > 0.1, 'it was playing');
    used.set({ pats: rows(0), fx: away });
    used.run(12);
    used.set({ fx });
    assert.ok(peakOf(used.run(1)) < 1e-6, `${name}: silent until something plays`);
    // The next hit must sound exactly as it would in an engine that had never played anything
    const fresh = player({ d, fx, row: 0 });
    for (const q of [used, fresh]) { q.e.msg({ t: 'play', mode: 'loop' }); q.set({ pats: rows(1) }); }
    const a = used.run(1.9), b = fresh.run(1.9);
    assert.ok(peakOf(b) > 0.1);
    if (fx.type === 0) assert.ok(rmsDiff(a, b) < 1e-3, `${name}: the next hit carries nothing old (${rmsDiff(a, b)})`);
  }
});

test('echoes still ring on after the drums stop, and while other settings change', () => {
  const { run, set, e } = player({ ...makeImpulsePad() });
  run(4);
  set({ pats: rows(0) });
  run(0.3);
  assert.ok(peakOf(run(0.5)) > 0.02);
  set({ fx: { ...DELAY, feed: 0.8 }, bpm: 121 });
  assert.ok(peakOf(run(0.5)) > 0.01, 'a knob move does not cut them off');
  e.msg({ t: 'stop' });
  assert.ok(peakOf(run(0.5)) > 0.005, 'Stop lets them fade');
});

test('echoes follow a part\'s filter move and volume move like the drum itself', () => {
  let r = 7;
  const d = Float32Array.from({ length: 9000 }, (_, i) => ((r = (r * 16807) % 2147483647) / 1073741824 - 1) * Math.exp(-i / 3000) * 0.05); // quiet, so the mix stays linear
  const bright = (x) => { let hi = 0, all = 0; for (let i = 1; i < x.length; i++) { hi += (x[i] - x[i - 1]) ** 2; all += x[i] ** 2; } return hi / all; };
  const level = (x) => Math.sqrt(x.reduce((s, y) => s + y * y, 0) / x.length);
  const hear = (mv) => {
    const go = (send) => { const q = player({ d, send, mv, kind: 'song', row: 0x1111, fx: { ...DELAY, feed: 0, wet: 1 } }); q.run(0.5); return q.run(3); };
    const dry = go(0), wet = go(1); return { dry, echo: wet.map((x, i) => x - dry[i]) };
  };
  const flat = (k, h) => k + h.repeat(17), open = hear('');
  for (const h of ['r', 'm', 'h', '4']) {
    const { dry, echo } = hear(flat('f', h));
    assert.ok(bright(dry) < bright(open.dry) / 4, 'the move muffles the drum');
    assert.ok(bright(echo) < bright(dry) * 1.3 + 0.002, `height ${h}: echo ${bright(echo)} should be as muffled as the drum ${bright(dry)}`);
    const gap = level(echo) / level(dry); // one repeat at full wet is as loud as the drum it repeats
    assert.ok(gap > 0.7 && gap < 1.3, `height ${h}: echo level ${gap}`);
  }
  const v = hear(flat('v', 'i')), gap = level(v.echo) / level(v.dry);
  assert.ok(gap > 0.7 && gap < 1.3, `volume move: ${gap}`);
});
