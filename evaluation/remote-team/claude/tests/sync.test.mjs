import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { SongEngine, clicker, patch, Ear } = require('../sync/rig.cjs');
const SR = 44100, BAR = SR * 2;
function rig(emit) {
  const events = [], e = clicker(SR, 120, m => { if (m.t !== 'snap') events.push({ f: e?.frame, ...m }); }), ear = new Ear(SR); let f = 0;
  const run = n => { const b = new Float32Array(n); for (let i = 0; i < n; i += 128) e.render(b.subarray(i, Math.min(n, i + 128)), Math.min(128, n - i)); ear.hear(b, f); f += n; return b; };
  return { e, run, ear, events, downs: () => ear.hits.filter(h => h.pk > .4).map(h => h.f) };
}
test('a scheduled start is silent until its frame, then lands on it', () => {
  const r = rig(); r.run(1000); r.e.msg({ t: 'play', mode: 'loop', at: 50000, run: 7 }); r.run(BAR * 2);
  assert.deepEqual(r.downs(), [50000, 50000 + BAR]); assert.equal(r.e.runId, 7);
});
test('a fractional start frame does not accumulate rounding', () => {
  const r = rig(); r.e.msg({ t: 'play', mode: 'loop', at: 1000.6 }); r.run(BAR * 8);
  r.downs().forEach((f, k) => assert.equal(f, Math.ceil(1000.6 + k * BAR)));
});
test('Stop cancels a waiting start and reports the stop once', () => {
  const r = rig(); r.e.msg({ t: 'play', mode: 'loop', at: 50000, run: 3 }); r.run(20000); r.e.msg({ t: 'stop' }); r.run(BAR);
  assert.equal(r.ear.hits.length, 0); assert.deepEqual(r.events.filter(m => m.t === 'stopped').map(m => m.run), [3]);
});
test('a late start joins at the next bar line with the right bar number', () => {
  const r = rig(); r.run(60000); r.e.msg({ t: 'play', mode: 'loop', at: 50000 }); r.run(BAR * 2);
  assert.equal(r.ear.hits[0].f, 50000 + BAR); assert.equal(r.events.find(m => m.t === 'bar').bar, 1);
});
test('a late Song start lands in the right part, and a start later than the Song ends', () => {
  const song = [{ pat: 0, bars: 1, mute: 0, id: 1 }, { pat: 1, bars: 2, mute: 0, id: 2 }];
  const go = late => { const r = rig(); r.e.msg({ t: 'set', v: { song, pats: [[1], [1]] } }); r.run(late); r.e.msg({ t: 'play', mode: 'song', at: 0, run: 1 }); r.run(BAR * 4); return r.events; };
  assert.deepEqual(go(500).filter(m => m.t === 'bar').map(m => [m.bar, m.pat]), [[1, 1], [2, 1]]);
  const over = go(BAR * 5); assert.equal(over.filter(m => m.t === 'bar').length, 0); assert.equal(over.filter(m => m.t === 'stopped').length, 1);
});
test('a second schedule or an immediate Play replaces the first', () => {
  const r = rig(); r.e.msg({ t: 'play', mode: 'loop', at: 40000 }); r.e.msg({ t: 'play', mode: 'loop', at: 60000 }); r.run(70000);
  assert.deepEqual(r.downs(), [60000]);
  const q = rig(); q.e.msg({ t: 'play', mode: 'loop', at: 40000 }); q.e.msg({ t: 'play', mode: 'loop' }); q.run(BAR); assert.deepEqual(q.downs(), [0]);
});
test('restart after Stop starts a clean grid, and an old sync message is ignored', () => {
  const r = rig(); r.e.msg({ t: 'play', mode: 'loop', at: 0, run: 1 }); r.run(30000); r.e.msg({ t: 'stop' }); r.run(10000);
  r.e.msg({ t: 'play', mode: 'loop', at: 50000, run: 2 }); r.e.msg({ t: 'sync', run: 1, bar: 0, at: 49000, len: BAR }); r.run(BAR * 3);
  assert.deepEqual(r.downs(), [0, 50000, 50000 + BAR, 50000 + BAR * 2]); assert.equal(r.e.sync, null);
});
test('a sync for a waiting start leaves the loop that is still playing alone', () => {
  const r = rig(); r.e.msg({ t: 'play', mode: 'loop', run: 1 }); r.run(1000);
  r.e.msg({ t: 'play', mode: 'loop', at: BAR * 3 + 5000, run: 2 }); r.e.msg({ t: 'sync', run: 2, bar: 0, at: BAR * 3 + 5000, len: BAR }); r.run(BAR * 4);
  assert.deepEqual(r.downs(), [0, BAR, BAR * 2, BAR * 3, BAR * 3 + 5000]); assert.ok(r.e.sync);
});
for (const swing of [0, 60]) test(`an 80 ms offset closes without a skip, a double or a rushed beat (swing ${swing})`, () => {
  const r = rig(); r.e.msg({ t: 'set', v: { swing } }); r.e.msg({ t: 'play', mode: 'loop' }); r.e.msg({ t: 'sync', bar: 0, at: 3528, len: BAR }); r.run(BAR * 12);
  const d = r.downs(); assert.ok(Math.abs(d.at(-1) - (d.length - 1) * BAR - 3528) <= 1, String(d.at(-1)));
  const beats = r.ear.hits.map(h => h.f), gap = beats.slice(1).map((f, i) => f - beats[i]);
  assert.ok(gap.every(g => g >= SR / 2 - 1 && g <= SR / 2 * 1.005 + 2)); assert.equal(beats.length, d.length * 4 - (4 - beats.length % 4) % 4);
});
test('steering changes step times, not pitch: a held note is identical sample for sample', () => {
  const out = on => { const e = new SongEngine(SR); e.msg({ t: 'patch', patch: patch({ oscWave: 2 }, ['seq.pitch>osc.pitch', 'osc.out>out.in']) }); e.msg({ t: 'set', v: { bpm: 120, pats: [[0]] } }); e.msg({ t: 'key', deg: 4 }); e.msg({ t: 'play', mode: 'loop' }); if (on) e.msg({ t: 'sync', bar: 0, at: 3528, len: BAR }); const b = new Float32Array(BAR * 4); for (let i = 0; i < b.length; i += 128) e.render(b.subarray(i, i + 128), Math.min(128, b.length - i)); return [b, e.syncErr]; };
  const [a] = out(false), [b, err] = out(true); assert.ok(err > 0); assert.ok(a.some(x => Math.abs(x) > .1)); assert.deepEqual(b, a);
});
test('a grid more than a beat away and malformed sync messages are not chased', () => {
  const r = rig(); r.e.msg({ t: 'play', mode: 'loop' }); r.e.msg({ t: 'sync', bar: 0, at: BAR / 2, len: BAR }); r.e.msg({ t: 'sync', bar: 0, at: NaN, len: 0 }); r.run(BAR * 3);
  assert.deepEqual(r.downs(), [0, BAR, BAR * 2]);
});
for (const [ppm, off] of [[50, 0], [-200, 0], [200, 400], [0, 3528]]) for (const beats of [1, 4, 8]) test(`Catch keeps its recipe while steering: ${ppm} ppm, ${off} frames out, ${beats} beats`, () => {
  const got = [], e = new SongEngine(SR, m => { if (m.t === 'captured') got.push(m); }), b = new Float32Array(128);
  e.msg({ t: 'patch', patch: patch() }); e.msg({ t: 'set', v: { bpm: 120, pats: [[0]] } }); e.msg({ t: 'play', mode: 'loop' }); e.msg({ t: 'sync', bar: 0, at: off, len: BAR * (1 + ppm / 1e6) });
  for (let i = 0; i < BAR * 4 + 2000; i += 128) e.render(b, 128);
  e.msg({ t: 'capture', id: 'x', src: 'patch', beats }); const c = got[0], want = beats * SR / 2;
  assert.ok(c.recipe); assert.equal(c.recipe.len, c.d.length); assert.ok(Math.abs(c.d.length - want) <= want * .005 + 6);
});
// Identity: with no `at` and no `sync`, output and messages match the released engine exactly.
const released = new URL('../../../../engine.js', import.meta.url);
test('without a schedule everything matches the released engine bit for bit', { skip: !fs.existsSync(released) }, () => {
  const Old = require(released.pathname).SongEngine;
  const script = Engine => {
    const log = [], e = new Engine(48000, m => log.push(m)), audio = [], run = n => { for (let i = 0; i < n; i += 128) { const b = new Float32Array(128); e.render(b, 128); audio.push(b); } };
    run(1280); const p = patch({ on: 255, notes: [0, 2, 4, 1, 3, 5, 7, 2], oscWave: 6, fmAmt: .5 }, ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>fx.in', 'fx.out>out.in']);
    e.msg({ t: 'patch', patch: p }); const d = Float32Array.from({ length: 6000 }, (_, i) => Math.sin(i / 9) * (1 - i / 6000)); e.msg({ t: 'sample', id: 's', d, sr: 44100 });
    const pads = [0, 1, 2].map(i => ({ sid: 's', start: i / 3, end: (i + 1) / 3, semi: i, gain: .7, send: .3 }));
    e.msg({ t: 'set', v: { bpm: 133, swing: 45, pads, pats: [[0x1111, 0x2424, 0x8080], [0x00ff, 0, 0x1010]], fxSteps: [[1, 0, 128], []], fx: { on: true, type: 0, time: .5, feed: .5, wet: .6 }, song: [{ id: 1, pat: 0, bars: 2, mute: 0, mv: 'f' + '0123456789abcdefz' }, { id: 2, pat: 1, bars: 1, mute: 1 }] } });
    e.msg({ t: 'play', mode: 'loop' }); run(100000); e.msg({ t: 'fill', on: true }); e.msg({ t: 'queue', pat: 1 }); run(90000); e.msg({ t: 'fill', on: false }); e.msg({ t: 'perf', on: true, cut: 700, res: .5 }); run(60000);
    e.msg({ t: 'perf', on: false }); e.msg({ t: 'capture', id: 'c', src: 'patch', beats: 4 }); run(256); e.msg({ t: 'set', v: { bpm: 97 } }); run(40000); e.msg({ t: 'stop' }); run(60000); e.msg({ t: 'key', deg: 3 }); run(9000); e.msg({ t: 'key', deg: null }); run(9000);
    e.msg({ t: 'play', mode: 'song', run: 9 }); run(480000);
    const rec = log.find(m => m.t === 'captured' && m.recipe)?.recipe; return { log, audio, regrown: rec && Engine.regrow(rec, { s: { d, sr: 44100 } }).d };
  };
  const a = script(Old), b = script(SongEngine);
  assert.ok(a.regrown && a.regrown.some(x => x)); assert.ok(a.log.some(m => m.t === 'stopped' && m.mode === 'song'));
  assert.deepEqual(b.audio, a.audio); assert.deepEqual(b.log, a.log); assert.deepEqual(b.regrown, a.regrown);
});
