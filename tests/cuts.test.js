const test = require('node:test'), assert = require('node:assert/strict');
const { SongEngine, Cuts } = require('../engine.js');
const sr = 44100;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
const add = (d, at, f) => { for (let i = 0; at + i < d.length && i < sr * 0.6; i++) d[at + i] += f(i / sr); };
const kick = t => Math.sin(2 * Math.PI * (55 * t + 6 * (1 - Math.exp(-t * 40)))) * Math.exp(-t * 9) * .9;
const snare = t => rnd() * Math.exp(-t * 22) * .5, hat = t => rnd() * Math.exp(-t * 70) * .16;
const drums = () => {
  const d = new Float32Array(sr * 2.4), step = d.length / 16, at = new Set();
  const row = (s, f) => [...s].forEach((c, i) => { if (c === 'x') { add(d, Math.round(i * step), f); at.add(Math.round(i * step)); } });
  row('x.....x.x.......', kick); row('....x.......x...', snare); row('x.x.x.x.x.x.x.xx', hat);
  return { d, at: [...at].sort((a, b) => a - b) };
};
const ms = x => x / sr * 1000;

test('finds every drum hit within 4 ms, quiet hats over a ringing kick included, and nothing extra', () => {
  const { d, at } = drums(), hits = Cuts.hits(d, sr);
  assert.equal(hits.length, at.length, 'found ' + hits.map(h => Math.round(ms(h.at))) + ' want ' + at.map(x => Math.round(ms(x))));
  at.forEach((x, i) => assert.ok(Math.abs(ms(hits[i].at - x)) < 4, `hit ${i} off by ${ms(hits[i].at - x)} ms`));
});
test('strong hits rank above soft ones', () => {
  const { d } = drums(), hits = Cuts.hits(d, sr), by = i => hits.reduce((a, h) => Math.abs(h.at - i * d.length / 16) < Math.abs(a.at - i * d.length / 16) ? h : a);
  assert.ok(by(4).s > by(2).s && by(12).s > by(10).s);
});
test('silence, a steady tone and a slow swell have no false hits', () => {
  assert.deepEqual(Cuts.hits(new Float32Array(sr), sr), []);
  assert.deepEqual(Cuts.hits(new Float32Array(0), sr), []);
  for (const f of [55, 110, 440]) {
    const tone = Float32Array.from({ length: sr }, (_, i) => Math.sin(i / sr * 2 * Math.PI * f) * .5);
    assert.ok(Cuts.hits(tone, sr).every(h => ms(h.at) < 20), f + ' Hz tone: ' + Cuts.hits(tone, sr).map(h => ms(h.at)));
  }
  const swell = Float32Array.from({ length: sr }, (_, i) => Math.sin(i * .06) * .5 * i / sr);
  assert.ok(Cuts.hits(swell, sr).filter(h => ms(h.at) > 100).length === 0);
});
test('zero crossings sit between samples of opposite sign, and back never moves later', () => {
  const d = Float32Array.from({ length: 4000 }, (_, i) => Math.sin(i * .05 + .3));
  for (let at = 200; at < 3800; at += 37) {
    const z = Cuts.zero(d, at, 80), b = Cuts.zero(d, at, 80, true);
    assert.ok(d[z - 1] <= 0 !== d[z] <= 0); assert.ok(b <= at && d[b - 1] <= 0 !== d[b] <= 0);
  }
  assert.equal(Cuts.zero(d, 0, 80), 0); assert.equal(Cuts.zero(d, 4000, 80), 4000);
});
test('snap prefers a hit, then a quiet spot, then leaves the cut almost where it was', () => {
  const { d, at } = drums(), c = Cuts.contour(d, sr), hits = Cuts.hits(d, sr, c);
  const s = Cuts.snap(d, sr, at[3] + 400, 1000, hits, c);
  assert.equal(s.kind, 'hit'); assert.ok(Math.abs(s.at - at[3]) < 180);
  assert.notEqual(Cuts.snap(d, sr, at[3] + 2000, 100, hits, c).kind, 'hit');
  const dip = Float32Array.from({ length: sr }, (_, i) => Math.sin(i * .06) * (Math.abs(i - sr / 2) < 2000 ? .02 : .5));
  const q = Cuts.snap(dip, sr, sr / 2 + 2500, 2500, [], Cuts.contour(dip, sr));
  assert.equal(q.kind, 'quiet'); assert.ok(Math.abs(q.at - sr / 2) < 2200);
  const tone = Float32Array.from({ length: sr }, (_, i) => Math.sin(i * .06) * .5);
  const f = Cuts.snap(tone, sr, 20000, 1000, [], Cuts.contour(tone, sr));
  assert.equal(f.kind, 'free'); assert.ok(Math.abs(f.at - 20000) < sr * .004);
});
test('smart cuts land on hits when equal cuts would miss them', () => {
  const { d, at } = drums(), off = Math.round(sr * .07), late = new Float32Array(d.length); late.set(d.subarray(0, d.length - off), off);
  const want = at.map(x => x + off);
  for (const n of [2, 3, 4]) {
    const cuts = Cuts.smart(late, sr, 0, late.length, n);
    assert.equal(cuts.length, n - 1);
    for (const c of cuts) assert.ok(want.some(x => Math.abs(ms(x - c)) < 4), n + ' slices, cut at ' + ms(c));
    const eq = Cuts.equal(0, late.length, n);
    assert.ok(eq.some(c => want.every(x => Math.abs(ms(x - c)) > 4)));
  }
});
test('smart always gives the count asked for, in order, inside the trim, even with no hits', () => {
  const tone = Float32Array.from({ length: sr }, (_, i) => Math.sin(i * .06) * .5), { d } = drums();
  for (const [x, a, b] of [[tone, 0, sr], [new Float32Array(sr), 0, sr], [d, 10000, 60000], [d, 5000, 9000], [d, 0, 1200]]) for (const n of [2, 3, 4]) {
    const cuts = Cuts.smart(x, sr, a, b, n), edges = [a, ...cuts, b];
    assert.equal(cuts.length, n - 1);
    for (let i = 1; i < edges.length; i++) assert.ok(edges[i] - edges[i - 1] > 32, JSON.stringify(edges));
  }
});
test('reads 30 seconds of tape quickly enough to open without a stall', () => {
  const { d } = drums(), tape = new Float32Array(sr * 30); for (let i = 0; i < tape.length; i++) tape[i] = d[i % d.length];
  const t = performance.now(), c = Cuts.contour(tape, sr); Cuts.hits(tape, sr, c);
  assert.ok(performance.now() - t < 250, performance.now() - t + ' ms');
});
