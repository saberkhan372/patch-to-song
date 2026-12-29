import test from 'node:test';
import assert from 'node:assert/strict';
import { SongEngine } from '../engine.js';

const sr = 48000, bpm = 120, step = (sr * 60) / bpm / 4;
const z = () => [0, 1, 2, 3].map(() => Array(8).fill(0));
const bits = (...s) => s.reduce((a, k) => a | (1 << k), 0);
const tone = (f) => Float32Array.from({ length: sr }, (_, i) => Math.sin((i * f * 2 * Math.PI) / sr) * 0.5);
const drum = (sid, extra) => ({ sid, start: 0, end: 1, semi: 0, gain: 1, send: 0, rev: false, ...extra });
// Slices a b c d of one sound on pads 3 4 5 6, one per beat, over a kick on pad 0 and a hat on pad 2
const slices = [0, 1, 2, 3].map((k) => drum('loop', { start: k / 4, end: (k + 1) / 4 }));
const chopped = { pads: [drum('kick'), null, drum('hat'), ...slices, null], row: [bits(0, 12), 0, bits(2, 6, 10, 14), bits(0), bits(4), bits(8), bits(12), 0] };

// Plays bars and logs every hit as [step, pad, accent, fx]; `at` runs a message just before that step
function run({ pads, row }, { bars = 2, at = {}, mode = 'loop', song = [], acc, fxSteps, engine = {} } = {}) {
  const e = new SongEngine(sr), log = [], real = e.hit.bind(e);
  for (const [id, f] of [['kick', 60], ['hat', 5000], ['loop', 300], ['snare', 200]]) e.msg({ t: 'sample', id, d: tone(f), sr });
  e.msg({ t: 'patch', patch: { p: { notes: Array(8).fill(0), on: 0, oscWave: 0, oscTune: 0, oscMod: 0, lfoRate: 2, lfoShape: 0, envA: 0.004, envD: 0.2, envS: 0, envR: 0.1, filtMode: 0, filtCut: 2000, filtRes: 0, filtMod: 0, fxMode: 0, fxTime: 0.28, fxFeed: 0.45, fxMix: 0, ampLevel: 0.8, outVol: 0.75 }, cables: [] } });
  const pats = z(); pats[0] = [...row];
  const v = { bpm, swing: 0, pads, pats, acc: acc || z(), fxSteps: fxSteps || z(), song, patchOn: false, cur: 0, ...engine };
  const before = JSON.stringify(v);
  e.msg({ t: 'set', v });
  e.hit = (i, a, f) => { log.push([e.step, i, !!a, !!f]); real(i, a, f); };
  e.msg({ t: 'play', mode });
  const out = new Float32Array(Math.round(step * 16 * bars)), n = 60;
  for (let i = 0; i < out.length; i += n) {
    const s = i / step; if (at[s]) { for (const m of at[s]) e.msg(m); }
    e.render(out.subarray(i, i + n), Math.min(n, out.length - i));
  }
  assert.equal(JSON.stringify(v), before, 'Fill must never write to the song');
  return { log, out, e };
}
const on = [{ t: 'fill', on: true }], off = [{ t: 'fill', on: false }];
const beat4 = (log, bar = 0, pads = null) => log.filter(([s, i]) => s >= bar * 16 + 12 && s < bar * 16 + 16 && (!pads || pads.includes(i))).map(([s, i]) => [s % 16, i]);

test('Held Fill runs the slices backward on beat 4 and leaves every other sound alone', () => {
  const plain = run(chopped), fill = run(chopped, { at: { 2: on } });
  assert.deepEqual(beat4(fill.log, 0, [3, 4, 5, 6]), [[12, 6], [13, 5], [14, 4], [15, 3]]);
  assert.deepEqual(beat4(fill.log, 0, [0, 2]), beat4(plain.log, 0, [0, 2]));
  assert.deepEqual(fill.log.filter(([s]) => s < 12), plain.log.filter(([s]) => s < 12));
  assert.deepEqual(fill.out.subarray(0, 12 * step), plain.out.subarray(0, 12 * step));
  assert.deepEqual(beat4(fill.log, 1), beat4(fill.log, 0), 'it repeats while held');
});

test('Letting go returns to the exact pattern on the next step', () => {
  const plain = run(chopped, { bars: 3 });
  for (const s of [5, 13, 16]) {
    const r = run(chopped, { bars: 3, at: { 2: on, [s]: off } });
    assert.deepEqual(r.log.filter(([k]) => k >= s), plain.log.filter(([k]) => k >= s), 'released at ' + s);
  }
  const early = run(chopped, { bars: 3, at: { 2: on, 5: off } });
  assert.deepEqual(early.out, plain.out, 'released before beat 4, nothing was heard');
  const late = run(chopped, { bars: 3, at: { 2: on, 16: off } });
  assert.deepEqual(late.out.subarray(36 * step), plain.out.subarray(36 * step), 'the sound is identical again too');
});

test('Each fill slice stops when the next one starts, so slices never pile up', () => {
  const { e } = run(chopped, { bars: 1, at: { 2: on } });
  assert.ok(e.voices.filter((v) => v.pad >= 3 && !v.fade).length <= 1);
});

test('Without slices, the first hit of beat 4 becomes a roll', () => {
  const kit = { pads: [drum('kick'), drum('snare'), drum('hat'), null, null, null, null, null], row: [bits(0, 6, 8), bits(4, 12), bits(0, 2, 4, 6, 8, 10, 12, 14), 0, 0, 0, 0, 0] };
  const { log } = run(kit, { at: { 0: on } });
  assert.deepEqual(beat4(log, 0, [1]).map(([s]) => s), [12, 13, 14, 15]);
  assert.deepEqual(beat4(log, 0, [2]).map(([s]) => s), [12, 13, 14, 15], 'a step already playing is not doubled');
  assert.deepEqual(beat4(log, 0, [0]), []);
});

test('Only a real chop counts: overlapping copies and lone slices roll instead', () => {
  const p = (a, b) => drum('loop', { start: a, end: b }), rows = [1, 1, 0, 0, 0, 0, 0, 0];
  assert.deepEqual(SongEngine.fillSlices(rows, 0, [p(0, 1), p(0, 1)]), []);
  assert.deepEqual(SongEngine.fillSlices(rows, 0, [p(0, 0.5), p(0.5, 1)]), [0, 1]);
  assert.deepEqual(SongEngine.fillSlices(rows, 2, [p(0, 0.5), p(0.5, 1)]), [], 'a muted slice is out');
  assert.deepEqual(SongEngine.fillSlices([1, 0], 0, [p(0, 0.5), p(0.5, 1)]), [], 'so is one with no steps');
});

test('Accents and FX marks travel with their slice', () => {
  const acc = z(), fxSteps = z(); acc[0][3] = bits(0); fxSteps[0][5] = bits(8);
  const { log } = run(chopped, { bars: 1, at: { 2: on }, acc, fxSteps });
  assert.deepEqual(log.filter(([s, i]) => s >= 12 && i >= 3), [[12, 6, false, false], [13, 5, false, true], [14, 4, false, false], [15, 3, true, false]]);
});

test('Song parts keep their mutes, and an empty or muted pattern stays silent', () => {
  const song = [{ id: 'a', name: 'A', pat: 0, bars: 1, mute: bits(0, 6) }, { id: 'b', name: 'B', pat: 0, bars: 1, mute: 255 }, { id: 'c', name: 'C', pat: 1, bars: 1, mute: 0 }];
  const { log } = run(chopped, { bars: 3, mode: 'song', song, at: { 1: on } });
  assert.deepEqual(beat4(log, 0, [3, 4, 5, 6]), [[12, 5], [13, 4], [14, 3], [15, 5]]);
  assert.ok(!log.some(([s, i]) => s < 16 && (i === 0 || i === 6)));
  assert.ok(!log.some(([s]) => s >= 16));
});

test('Stop clears Fill, so the next Play starts clean', () => {
  const plain = run(chopped), again = run(chopped, { at: { 2: on, 8: [{ t: 'stop' }, { t: 'play', mode: 'loop' }] }, bars: 3 });
  assert.equal(again.e.fillOn, false);
  assert.deepEqual(again.log.filter(([s]) => s >= 12), run(chopped, { bars: 3, at: { 8: [{ t: 'stop' }, { t: 'play', mode: 'loop' }] } }).log.filter(([s]) => s >= 12));
  assert.ok(plain.log.length);
});
