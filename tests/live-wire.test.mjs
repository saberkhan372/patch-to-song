import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveWire, samplePath, steadyWave, PX_PER_BEAT, CONTROL_RATE } from '../live-wire.mjs';

const sine = (n, period, amp = 1) => Float32Array.from({ length: n }, (_, i) => Math.sin(i / period * 2 * Math.PI) * amp);
const straight = len => samplePath(s => ({ x: s, y: 50 }), len);

test('a straight wire is sampled evenly, with a normal that points up', () => {
  const p = straight(300);
  assert.equal(p.x[0], 0); assert.equal(p.x[p.n - 1], 300);
  for (let i = 0; i < p.n; i++) { assert.ok(Math.abs(p.nx[i]) < 1e-6); assert.ok(Math.abs(p.ny[i] + 1) < 1e-6); }
});

test('normals never flip along a wire that turns', () => {
  const at = s => s < 100 ? { x: 0, y: s } : s < 300 ? { x: s - 100, y: 100 } : { x: 200, y: 100 - (s - 300) };
  const p = samplePath(at, 400);
  for (let i = 1; i < p.n; i++) assert.ok(p.nx[i] * p.nx[i - 1] + p.ny[i] * p.ny[i - 1] > 0, 'point ' + i);
});

test('a repeating wave starts and ends on a rising zero, and silence gives none', () => {
  const w = steadyWave(sine(1024, 100));
  assert.ok(Math.abs(w.d[w.a]) < .1 && Math.abs(w.d[w.a + w.span]) < .1);
  assert.equal(Math.round(w.span / 100) * 100, w.span);
  assert.equal(steadyWave(new Float32Array(1024)), null);
  assert.equal(steadyWave(null), null);
});

test('loudness travels: what left the jack a beat ago is one beat along the wire', () => {
  const w = createLiveWire(), bpm = 120; // one beat is 500 ms
  for (let t = 0; t <= 1000; t += 33) w.ingest({ bpm, alive: true, outs: { 'amp.out': { scope: sine(1024, 90, t < 500 ? .9 : .0001) } } }, t);
  const swing = from => { let m = 0; for (let s = from; s < from + 60; s++) m = Math.max(m, Math.abs(w.shift('c', 'amp.out', s, 600, 990))); return m; };
  assert.ok(swing(30) < .5, 'quiet now, so the wire is still by the jack');
  assert.ok(swing(PX_PER_BEAT * 1.2) > 5, 'the loud part is further along');
});

test('a control value bends the wire by its own amount and slides away from the jack', () => {
  const w = createLiveWire(), d = new Float32Array(128); d[127 - CONTROL_RATE / 2] = 1; // a tick half a second ago
  w.ingest({ bpm: 120, alive: true, outs: { 'env.out': { control: true, scope: d } } }, 1000);
  const at = s => w.shift('c', 'env.out', s, 700, 1000);
  assert.ok(at(PX_PER_BEAT) > 7); assert.ok(Math.abs(at(PX_PER_BEAT / 2)) < .01);
});

test('nothing moves in silence', () => {
  const w = createLiveWire();
  w.ingest({ bpm: 120, alive: false, outs: { 'amp.out': { scope: sine(1024, 90) } } }, 0);
  assert.equal(w.active(0), false); assert.equal(w.shift('c', 'amp.out', 100, 300, 0), 0);
});

test('plugs hold still while the wire between them moves', () => {
  const w = createLiveWire();
  w.ingest({ bpm: 120, alive: true, outs: { 'lfo.out': { control: true, scope: new Float32Array(128).fill(1) } } }, 0);
  assert.equal(w.shift('c', 'lfo.out', 0, 300, 0), 0); assert.equal(w.shift('c', 'lfo.out', 300, 300, 0), 0);
  assert.ok(w.shift('c', 'lfo.out', 150, 300, 0) > 8);
});

test('a pulled wire follows the finger, rings when let go, then rests', () => {
  const w = createLiveWire(); w.pull('c', 100, 30);
  assert.equal(w.active(0), true); assert.ok(Math.abs(w.shift('c', 'x', 100, 300, 0) - 30) < .01);
  assert.equal(w.shift('other', 'x', 100, 300, 0), 0);
  const force = w.letGo(0); assert.ok(force > .6 && force < .7);
  assert.ok(w.shift('c', 'x', 100, 300, 45) < 0, 'it swings to the other side');
  assert.equal(w.active(700), false); assert.equal(w.shift('c', 'x', 100, 300, 700), 0);
});

test('bad data is ignored', () => {
  const w = createLiveWire();
  w.ingest({ bpm: NaN, alive: true, outs: { a: null, b: { scope: [NaN] }, c: { control: true } } }, 0); w.ingest(undefined, 5);
  w.pull('c', 5, NaN);
  for (const o of ['a', 'b', 'c', 'zz']) assert.ok(Number.isFinite(w.shift('c', o, 20, 90, 9)));
});
