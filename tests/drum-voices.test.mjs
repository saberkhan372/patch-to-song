import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import drums from '../drum-voices.js';

const { VOICES, KEYS, clean, mix, vary, render } = drums;
const sr = 44100;
const presets = Object.fromEntries(VOICES.map(({ id, p }) => [id, p]));
const hits = Object.fromEntries(VOICES.map(({ id, p }) => [id, render(p)]));
const rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const db = x => 20 * Math.log10(x);

test('classic script and CommonJS expose the same immutable bank', () => {
  const context = { Float32Array };
  runInNewContext(readFileSync(new URL('../drum-voices.js', import.meta.url), 'utf8'), context);
  assert.deepEqual(context.DrumVoices.render(presets.kick), hits.kick);
  assert.equal(drums.VERSION, 1);
  assert.deepEqual(KEYS, 'tune drop ring air bright metal flam dirt'.split(' '));
  assert.equal(Object.keys(presets).join(' '),
    'kick deep snare clap rim lotom hitom hat openhat crash cowbell shaker clack steam anvil bell');
  assert.equal(VOICES.map(v => v.name).join('/'),
    'Kick/Deep kick/Snare/Clap/Rim/Low tom/High tom/Closed hat/Open hat/Crash/Cowbell/Shaker/Rail clack/Steam/Anvil/Signal bell');
  for (const item of [drums, KEYS, VOICES, ...VOICES, ...Object.values(presets)]) assert.ok(Object.isFrozen(item));
  for (const { p } of VOICES) assert.deepEqual(clean(p), p);
});

test('clean, mix and reflected variation preserve valid patches', () => {
  const zero = Array(8).fill(0), one = Array(8).fill(1);
  assert.deepEqual(clean([, NaN, Infinity, -1, 9, .1237, '0']), [.5,.5,.5,0,1,.124,.5,.5]);
  assert.notEqual(clean(one), one);
  assert.equal(clean(null), null);
  assert.equal(mix(null, one, .3), null);
  assert.equal(vary({}, 3), null);
  assert.deepEqual(mix(zero, one, -.1), zero);
  assert.deepEqual(mix(zero, one, 2), one);
  assert.deepEqual(mix(zero, one, NaN), clean([]));
  assert.deepEqual(mix(zero, one, 1/3), Array(8).fill(.333));
  assert.deepEqual(vary(one, 1, 0), one);
  assert.deepEqual(vary(one, 1), vary(one, 1, .2));
  assert.notDeepEqual(vary(one, 1), vary(one, 2));
  for (let seed = 0; seed < 32; seed++) {
    const lo = vary(zero, seed), hi = vary(one, seed);
    lo.forEach((v, i) => {
      assert.ok(v <= .2 && v >= 0 && Math.abs(v + hi[i] - 1) < 1e-9);
    });
  }
  assert.ok(vary(zero, 4).every(v => v > 0));
});

test('identical seeds reproduce samples independently of intervening calls', () => {
  for (const { p } of VOICES) {
    const x = render(p, { seed: 0 });
    assert.notDeepEqual(x, render(p, { seed: 2 }));
    assert.deepEqual(x, render(p, { seed: 0 }));
  }
});

function check(x, rate, label) {
  assert.ok(x instanceof Float32Array && x.length >= .06 * rate && x.length <= 1.6 * rate, label);
  let peak = 0, sum = 0, early = 0;
  for (let i = 0; i < x.length; i++) {
    peak = Math.max(peak, Math.abs(x[i]));
    sum += x[i];
    if (i < .002 * rate) early = peak;
  }
  assert.ok(peak >= .35 && peak <= .95, label + ' peak ' + peak);
  assert.ok(Math.abs(sum / x.length) < 1e-6, label);
  assert.ok(early > .01, label + ' attack ' + early);
  assert.ok(rms(x.subarray(-Math.floor(.001 * rate))) < .01 && x.at(-1) === 0, label);
  return peak;
}

test('all corners, reproducible random patches and preset blends', () => {
  for (let mask = 0; mask < 256; mask++) {
    const p = KEYS.map((_, i) => (mask >> i) & 1);
    check(render(p), sr, String(p));
  }
  let seed = 37;
  for (let i = 0; i < 96; i++) {
    const rate = [22050, 44100, 48000][i % 3];
    const p = KEYS.map(() => (seed = seed * 16807 % 2147483647) / 2147483647);
    check(render(p, { sr: rate, seed: i }), rate, String(p));
  }
  for (const [i, { p }] of VOICES.entries()) {
    for (const { p: q } of VOICES.slice(i + 1)) check(render(mix(p, q, .5)), sr, String(p));
  }
});

test('default peak and RMS balance', t => {
  const peaks = Object.entries(hits).map(([id, x]) => check(x, sr, id));
  const levels = Object.values(hits).map(x => db(rms(x)));
  const spread = Math.max(...levels) - Math.min(...levels);
  t.diagnostic(`peak ${Math.min(...peaks).toFixed(2)}–${Math.max(...peaks).toFixed(2)}, RMS spread ${spread.toFixed(2)} dB`);
  assert.ok(spread < 6);
  assert.ok(rms(hits.hat) < rms(hits.kick));
});

// Zero-padded radix-2 FFT. Use power bins, so phase and peak gain don't affect comparisons.
function spectrum(x, rate = sr) {
  const n = 2 ** Math.ceil(Math.log2(x.length));
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = x[i] || 0;
    let bit = n >> 1;
    while (j & bit) { j ^= bit; bit >>= 1; }
    j |= bit;
  }
  for (let step = 1; step < n; step *= 2) {
    for (let j = 0; j < step; j++) {
      const c = Math.cos(Math.PI * j / step), s = -Math.sin(Math.PI * j / step);
      for (let i = j; i < n; i += step * 2) {
        const k = i + step;
        const u = c * re[k] - s * im[k], v = s * re[k] + c * im[k];
        re[k] = re[i] - u; im[k] = im[i] - v;
        re[i] += u; im[i] += v;
      }
    }
  }
  const bins = re.slice(0, n / 2).map((v, i) => v * v + im[i] ** 2);
  const total = bins.reduce((a, b) => a + b);
  const band = (low, high) => bins.slice(Math.ceil(low * n / rate), Math.ceil(high * n / rate)).reduce((a,b) => a+b, 0) / total;
  return { band, pitch: bins.indexOf(Math.max(...bins)) * rate / n };
}

test('kick weight, hat brightness and tom fundamentals', t => {
  const bass = spectrum(hits.kick).band(0, 200);
  const top = spectrum(hits.hat).band(5000, sr/2);
  t.diagnostic(`kick below 200 Hz ${(100*bass).toFixed(1)}%, hat above 5 kHz ${(100*top).toFixed(1)}%`);
  assert.ok(bass > .75 && top > .6);
  for (const id of ['lotom', 'hitom']) {
    const target = 35 * (2000/35) ** presets[id][0];
    const { pitch } = spectrum(hits[id]);
    t.diagnostic(`${id} ${pitch.toFixed(1)} Hz, target ${target.toFixed(1)}`);
    assert.ok(Math.abs(pitch / target - 1) < .05);
  }
});

test('struck metal retains inharmonic modes and omits modes above the cutoff', () => {
  const rate = 8000;
  const x = render([1,0,.8,0,1,1,0,0], { sr: rate });
  const { band } = spectrum(x, rate);
  // 2 kHz fundamental, 1.483x mode, and the would-be alias of the 2.713x mode.
  assert.ok(band(1990, 2010) > .15);
  assert.ok(band(2956, 2976) > .4);
  assert.ok(band(2564, 2584) < .001);
  check(render([1,1,0,0,0,1,0,1], { sr: rate }), rate, 'low-rate sweep');
});

function onsets(x) {
  const step = Math.round(sr * .002);
  let armed = true, count = 0;
  for (let i = 0; i < x.length; i += step) {
    const level = rms(x.subarray(i, i + step));
    if (level < .05) armed = true;
    if (armed && level > .15) { count++; armed = false; }
  }
  return count;
}

test('clap bursts, flam count, audible ring and dirt harmonics', t => {
  t.diagnostic(`clap onsets ${onsets(hits.clap)}`);
  assert.equal(onsets(hits.clap), 4);
  assert.ok(rms(hits.clap.subarray(5000, 6000)) > .07);
  for (let i = 0; i <= 4; i++) assert.equal(onsets(render([.6,0,.6,1,.5,0,i/4,.2])), 1+i);
  const pure = [.5,0,0,0,0,0,0,0];
  const short = render(pure);
  pure[2] = 1;
  const long = render(pure);
  assert.ok(long.length > 10 * short.length && rms(long.subarray(10000, 15000)) > .05);
  pure[7] = 1;
  const third = x => spectrum(x).band(780, 808);
  assert.ok(third(render(pure)) > third(long) + .01);
});

test('all 120 pairs differ in their distribution of energy across time and frequency', () => {
  const profiles = Object.values(hits).map(x => {
    const { band } = spectrum(x);
    const edges = [0,80,140,240,400,650,1000,1600,2500,4000,6500,10000,15000,sr/2];
    const freq = edges.slice(1).map((hi, i) => band(edges[i], hi));
    const time = Array(40).fill(0);
    x.forEach((v, i) => time[Math.floor(i / (.04 * sr))] += v*v);
    const sum = time.reduce((a,b) => a+b);
    return freq.concat(time.map(v => v / sum));
  });
  profiles.forEach((p,i) => profiles.slice(i+1).forEach(q => {
    assert.ok(p.reduce((d,v,k) => d + Math.abs(v-q[k]), 0) > .3);
  }));
});

test('render budget including long tails', t => {
  const times = [];
  for (const { p } of [...VOICES, { p: Array(8).fill(1) }]) {
    const start = performance.now();
    for (let i = 0; i < 3; i++) render(p);
    times.push((performance.now() - start) / 3);
  }
  t.diagnostic(`slowest three-hit average ${Math.max(...times).toFixed(2)} ms/hit`);
  assert.ok(Math.max(...times) < 40);
});
