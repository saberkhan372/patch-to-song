import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { SongEngine } = createRequire(import.meta.url)('../engine.js');

const CABLES = ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in'];
const fm = (over = {}, cables = CABLES) => ({ p: {
  notes: [0, 3, 5, 7, 5, 3, 2, 5], on: 255, oscWave: 6, fmRatio: 2, fmAmt: .5, fmFall: .6, fmTail: .2, oscTune: 0, oscMod: 0, lfoRate: 2, lfoShape: 0,
  envA: .002, envD: .5, envS: .4, envR: .2, filtMode: 0, filtCut: 14000, filtRes: 0, filtMod: 0, fxMode: 0, fxTime: .3, fxFeed: .4, fxMix: .4, ampLevel: .8, outVol: .75, ...over }, cables });
const raw = (over) => fm({ envS: 1, on: 0, outVol: .02, /* quiet, so Out's soft limit adds nothing */ ...over }, ['seq.pitch>osc.pitch', 'osc.out>out.in']);
const go = (e, n, each) => { const d = new Float32Array(n); for (let i = 0; i < n; i += 128) { each?.(i); e.render(d.subarray(i), Math.min(128, n - i)); } return d; };
const make = (patch, sr = 44100, v = {}) => { let got; const e = new SongEngine(sr, (m) => { if (m.t === 'captured') got = m; }); e.msg({ t: 'patch', patch }); e.msg({ t: 'set', v: { bpm: 120, pats: [Array(8).fill(0)], song: [], ...v } }); return { e, got: () => got }; };
const rms = (d, a = 0, b = d.length) => { let s = 0; for (let i = a; i < b; i++) s += d[i] ** 2; return Math.sqrt(s / (b - a)); };
const off = (a, b) => { const n = Math.min(a.length, b.length); let d = 0, s = 0; for (let i = 0; i < n; i++) { d += (a[i] - b[i]) ** 2; s += a[i] ** 2; } return Math.sqrt(d / s); };
function spectrum(d, sr) { // Blackman-Harris window, size a power of two: [hz, power] per bin
  const n = d.length, re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) { const t = 2 * Math.PI * i / n; re[i] = d[i] * (.35875 - .48829 * Math.cos(t) + .14128 * Math.cos(2 * t) - .01168 * Math.cos(3 * t)); }
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
  for (let len = 2; len <= n; len <<= 1) for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
    const a = -2 * Math.PI * k / len, c = Math.cos(a), s = Math.sin(a), p = i + k, q = p + len / 2, x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c;
    re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
  }
  return Array.from({ length: n / 2 }, (_, i) => [i * sr / n, re[i] ** 2 + im[i] ** 2]);
}
const bright = (d, sr) => { let a = 0, b = 0; for (const [f, p] of spectrum(d, sr)) { a += f * p; b += p; } return a / b; };
const held = (over, deg = 0, sr = 44100, secs = 1.2) => { const { e } = make(raw(over), sr); e.msg({ t: 'key', deg }); return go(e, Math.round(sr * secs)); };

test('no amount is a plain sine, and more amount is brighter', () => {
  const none = held({ fmAmt: 0 }), sine = held({ oscWave: 0 });
  assert.ok(off(sine, none) < 1e-6);
  const b = [0, .25, .5, .75, 1].map((fmAmt) => bright(held({ fmAmt, fmTail: 1 }).subarray(8192, 8192 + 16384), 44100));
  for (let i = 1; i < b.length; i++) assert.ok(b[i] > b[i - 1] * 1.05, `${b.map(Math.round)}`);
});

test('partials sit exactly where the ratio puts them, on every note and after long play', () => {
  for (const [ratio, deg] of [[1, 0], [2, 4], [3.52, 2], [.5, 7]]) {
    const sr = 44100, d = held({ fmRatio: ratio, fmTail: 1, fmAmt: .35 }, deg, sr, 6), s = spectrum(d.subarray(d.length - 65536), sr), f = 110 * 2 ** ([0, 3, 5, 7, 10, 12, 15, 17][deg] / 12);
    const near = (p) => { for (let k = -14; k <= 14; k++) if (Math.abs(p - Math.abs(f + k * f * ratio)) < 4) return true; return p < 6; };
    let inside = 0, outside = 0; for (const [hz, p] of s) if (near(hz)) inside += p; else outside += p;
    assert.ok(10 * Math.log10(outside / inside) < -70, `ratio ${ratio}: ${10 * Math.log10(outside / inside)}`);
  }
});

test('a whole-number ratio sounds the same whatever played before it', () => {
  const steady = (before) => { const { e } = make(raw({ oscWave: 2, fmRatio: 1, fmTail: 1 })); e.msg({ t: 'key', deg: 0 }); go(e, before); e.msg({ t: 'patch', patch: raw({ fmRatio: 1, fmTail: 1 }) }); e.msg({ t: 'key', deg: 0 }); return bright(go(e, 30000).subarray(8192, 8192 + 16384), 44100); };
  const all = [1000, 1111, 1234, 1313].map(steady); assert.ok(Math.max(...all) - Math.min(...all) < 2, `${all}`);
  const { e } = make(raw({ fmRatio: 1, fmTail: 1 })); e.msg({ t: 'key', deg: 0 }); go(e, 5000); // the ratio was swept past other values and came back
  for (let r = 1; r < 3; r += .01) { e.msg({ t: 'patch', patch: raw({ fmRatio: r, fmTail: 1 }) }); go(e, 128); }
  e.msg({ t: 'patch', patch: raw({ fmRatio: 1, fmTail: 1 }) }); e.msg({ t: 'key', deg: 0 });
  assert.ok(Math.abs(bright(go(e, 30000).subarray(8192, 8192 + 16384), 44100) - all[0]) < 2);
});

test('each strike starts bright and settles to the tail, including repeated keys with no gap', () => {
  const { e } = make(raw({ fmFall: .4, fmTail: .1, fmAmt: .6 })), sr = 44100, b = () => bright(go(e, 4096), sr);
  e.msg({ t: 'key', deg: 0 }); const first = b(); go(e, sr); const later = b();
  assert.ok(first > later * 1.5, `${first} ${later}`);
  e.msg({ t: 'key', deg: 0 }); assert.ok(b() > later * 1.5, 'second key without letting go');
  const seq = make(raw({ on: 255, notes: Array(8).fill(0), fmFall: .1, fmTail: 0, fmAmt: .6 })); seq.e.msg({ t: 'play', mode: 'loop' }); go(seq.e, 88200);
  const step = 44100 * .25, d = go(seq.e, step); assert.ok(bright(d.subarray(0, 2048), sr) > bright(d.subarray(step - 2048), sr) * 1.2);
});

test('release fades to silence, and strikes do not click', () => {
  const { e } = make(fm({ on: 0, envR: .1 })); e.msg({ t: 'key', deg: 0 }); go(e, 20000); e.msg({ t: 'key', deg: null }); go(e, 22050);
  assert.ok(rms(go(e, 4096)) < 1e-4);
  const jump = (d) => { let m = 0; for (let i = 2; i < d.length; i++) m = Math.max(m, Math.abs(d[i] - 2 * d[i - 1] + d[i - 2])); return m; };
  for (const fmRatio of [1, 2, 3.52]) {
    const a = make(raw({ fmRatio, fmAmt: .5, fmTail: 1 })); a.e.msg({ t: 'key', deg: 0 }); go(a.e, 20000); const calm = jump(go(a.e, 8000)); a.e.msg({ t: 'key', deg: 0 });
    assert.ok(jump(go(a.e, 2000)) < calm * 1.6, `ratio ${fmRatio}`);
  }
});

test('high notes do not fold back, and nothing clips or goes bad at the extremes', () => {
  for (const sr of [44100, 48000]) for (const deg of [5, 10]) for (const fmRatio of [2, 3, 7]) { // whole ratios: every true partial is a multiple of the note
    const d = held({ fmRatio, fmAmt: 1, fmTail: 1, oscTune: 24 }, deg, sr, 1), s = spectrum(d.subarray(8192, 8192 + 32768), sr), f = 440 * 2 ** (deg / 5);
    let good = 0, bad = 0; for (const [hz, p] of s) if (Math.abs(hz / f - Math.round(hz / f)) * f < 12) good += p; else bad += p;
    assert.ok(10 * Math.log10(bad / good) < -48, `${sr} deg ${deg} ratio ${fmRatio}: ${(10 * Math.log10(bad / good)).toFixed(1)} dB`);
  }
  for (const over of [{ fmRatio: 16, fmAmt: 1, fmFall: 4, fmTail: 1, oscTune: 24, oscMod: 1 }, { fmRatio: .25, fmAmt: 1, fmFall: .02, fmTail: 0, oscTune: -24 }, { fmRatio: undefined, fmAmt: undefined, fmFall: undefined, fmTail: undefined }]) {
    const { e } = make(fm({ outVol: 1, ampLevel: 1, ...over }, [...CABLES, 'lfo.out>osc.mod'])); e.msg({ t: 'play', mode: 'loop' });
    const d = go(e, 88200); assert.ok(d.every((x) => Number.isFinite(x) && Math.abs(x) < 1)); assert.ok(rms(d) > .01);
  }
});

test('the same patch sounds the same at 44.1 and 48 kHz', () => {
  for (const fmRatio of [1, 2, 3.52]) {
    const a = held({ fmRatio, fmAmt: .45 }, 2, 44100), b = held({ fmRatio, fmAmt: .45 }, 2, 48000);
    for (const t of [.05, .3, .7]) { const x = bright(a.subarray(44100 * t, 44100 * t + 8192), 44100), y = bright(b.subarray(48000 * t, 48000 * t + 8192), 48000); assert.ok(Math.abs(x / y - 1) < .04, `${fmRatio} at ${t}: ${x} ${y}`); }
    assert.ok(Math.abs(rms(a, 4410) / rms(b, 4800) - 1) < .01);
  }
});

function caught(patch, { sr = 44100, during, hand, bpm = 120 } = {}) {
  const m = make(patch, sr, { bpm }), bar = Math.round(sr * 240 / bpm);
  if (hand) { hand(m.e, (n) => go(m.e, n)); m.e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'patch' }); } else { m.e.msg({ t: 'play', mode: 'loop' }); go(m.e, bar * 2 + 256, (i) => during?.(m.e, i, bar)); m.e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'patch' }); }
  return m.got();
}
test('a catch rebuilds exactly from its recipe: steady, swept, hand played and at 48 kHz', () => {
  const cases = { bell: caught(fm({ fmRatio: 3.52, envD: 1.5, envR: 1.2, fmFall: 2 })), at48: caught(fm({ fmRatio: 3.52 }), { sr: 48000, bpm: 97 }),
    swept: caught(fm(), { during: (e, i, bar) => { if (i > bar * 1.2 && i < bar * 1.8 && i % 1024 === 0) e.msg({ t: 'patch', patch: fm({ fmAmt: .5 + .4 * Math.sin(i / 9000), fmRatio: 1 + i / bar }) }); } }),
    entering: caught(fm({ oscWave: 2 }), { during: (e, i, bar) => { if (i === Math.round(bar * 1.4 / 128) * 128) e.msg({ t: 'patch', patch: fm() }); } }),
    leaving: caught(fm(), { during: (e, i, bar) => { if (i === Math.round(bar * 1.4 / 128) * 128) e.msg({ t: 'patch', patch: fm({ oscWave: 2 }) }); } }),
    firstBar: (() => { const m = make(fm({ fmRatio: 3.52 })); m.e.msg({ t: 'play', mode: 'loop' }); go(m.e, 88200 + 256); m.e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'patch' }); assert.equal(m.got().recipe.st.fm, undefined); return m.got(); })(),
    hand: caught(fm({ on: 0 }), { hand: (e, run) => { for (const k of [0, 2, 2, 4]) { e.msg({ t: 'key', deg: k }); run(9000); } e.msg({ t: 'key', deg: null }); run(6000); } }) };
  for (const [name, c] of Object.entries(cases)) {
    assert.ok(c?.d && c.recipe, name);
    const r = SongEngine.regrow(JSON.parse(JSON.stringify(c.recipe)), {}); // a hand take on any wave differs in its first 3 ms, while the sound fades in
    const a = name === 'hand' ? 128 : 0; assert.ok(off(c.d.subarray(a), r.d.subarray(a)) < 1e-5, `${name} ${off(c.d.subarray(a), r.d.subarray(a))}`);
  }
});

test('Ripple can turn FM on, off or up, and a song key moves the pitch but not the length', () => {
  const saw = caught(fm({ oscWave: 2 })), f = caught(fm());
  const on = SongEngine.regrow(saw.recipe, {}, fm()), wasOff = SongEngine.regrow(f.recipe, {}, fm({ oscWave: 2 })), up = SongEngine.regrow(f.recipe, {}, fm({ fmAmt: .8 }));
  assert.ok(off(f.d, on.d) < .05, `${off(f.d, on.d)}`); assert.ok(off(saw.d, wasOff.d) < .05); assert.ok(bright(up.d.subarray(0, 32768), 44100) > bright(f.d.subarray(0, 32768), 44100));
  const pad = { sid: 'a', recipe: f.recipe, patch: fm() }; assert.equal(SongEngine.follows(pad), true);
  const t = SongEngine.retune(pad, { a: { d: f.d, sr: 44100 } }, 5); assert.equal(t.d.length, f.d.length);
  const peak = (d) => spectrum(d.subarray(2000, 2000 + 8192), 44100).reduce((a, b) => (b[1] > a[1] ? b : a))[0]; assert.ok(Math.abs(12 * Math.log2(peak(t.d) / peak(f.d)) - 5) < .7);
});

test('songs without FM keep exactly the state they had', () => {
  const c = caught(fm({ oscWave: 1 })); assert.equal('fm' in c.recipe.st, false); assert.equal(Object.keys(c.recipe.st.sm).sort().join(), 'amp,cut,fxT,live,patch,vol');
});
