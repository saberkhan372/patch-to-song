// Oscillator Noise + Tone mix (p.oscNoise). Two things matter here: a sine must be able to crack like a snare,
// and a patch without oscNoise — or with it at 0 — must sound bit for bit the way it did before this existed.
// The second half is the delicate one: the mix draws from the same random stream as the Random LFO, so the
// guard has to skip the draw entirely rather than draw and discard.
import test from 'node:test';
import assert from 'node:assert/strict';
import engine from '../engine.js';
import ProjectFile from '../project-file.js';

const { SongEngine } = engine;
const { encodeProject, decodeProject } = ProjectFile;

const sr = 44100, bpm = 120;
const NOTE = sr * 60 / bpm / 2;
const BAR = NOTE * 8;

const mk = (over = {}, cables = ['osc.out>out.in']) => ({
  p: {
    notes: Array(8).fill(0), on: 255, scale: 0,
    oscWave: 0, oscTune: 0, oscMod: 0,
    lfoRate: 2, lfoShape: 0,
    envA: .01, envD: .2, envS: .5, envR: .1,
    filtMode: 0, filtCut: 800, filtRes: .2, filtMod: 0,
    ampLevel: .8, outVol: .7, ...over,
  },
  cables,
});

function play(patch, n) {
  const e = new SongEngine(sr, () => {});
  e.msg({ t: 'patch', patch: JSON.parse(JSON.stringify(patch)) });
  e.msg({ t: 'set', v: { bpm, pats: [Array(8).fill(0)], song: [] } });
  e.msg({ t: 'play', mode: 'loop' });
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 128) { const c = out.subarray(i, i + 128); e.render(c, c.length); }
  return out;
}
const rms = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / a.length); };
const bright = a => { let s = 0; for (let i = 1; i < a.length; i++) { const d = a[i] - a[i - 1]; s += d * d; } return Math.sqrt(s / a.length) / (rms(a) || 1e-12); };
const tail = a => a.subarray(a.length - BAR);
const LEN = BAR * 2 + 256;

/* ---------- 1. nothing moves for a song made before Noise + Tone ---------- */

test('a patch with no oscNoise, or oscNoise at 0, is bit for bit what it always was', () => {
  // Shape 3 is the Random LFO: it pulls from the very same random stream the mix would. If the mix draws a
  // number it does not need, every later sample of the wobble shifts, so this is the test that really bites.
  for (const extra of [{}, { lfoShape: 3, lfoRate: 8 }, { lfoShape: 3, lfoRate: 20, oscWave: 2 }]) {
    const cables = ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'lfo.out>filter.mod',
      'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in'];
    const base = play(mk({ filtMod: .7, ...extra }, cables), LEN);
    assert.ok(base.some(x => x !== 0), 'the baseline should make a sound');
    for (const oscNoise of [undefined, 0]) {
      const q = mk({ filtMod: .7, ...extra }, cables);
      if (oscNoise !== undefined) q.p.oscNoise = oscNoise;
      assert.deepEqual(play(q, LEN), base, 'oscNoise = ' + oscNoise + ' with ' + JSON.stringify(extra) + ' changed the sound');
    }
  }
  // A Random LFO on its own, with the oscillator feeding nothing, must also be untouched
  const lfo = ['lfo.out>out.in'];
  const only = play(mk({ lfoShape: 3, lfoRate: 12 }, lfo), LEN);
  assert.deepEqual(play(mk({ lfoShape: 3, lfoRate: 12, oscNoise: 0 }, lfo), LEN), only);
});

/* ---------- 2. the blend itself ---------- */

test('oscNoise blends noise into a sine at equal power, and wave 4 ignores it', () => {
  const pure = tail(play(mk({ oscWave: 0 }), LEN));
  const half = tail(play(mk({ oscWave: 0, oscNoise: .5 }), LEN));
  const all = tail(play(mk({ oscWave: 0, oscNoise: 1 }), LEN));
  const noise = tail(play(mk({ oscWave: 4 }), LEN));

  assert.ok(half.some((x, i) => x !== pure[i]), 'oscNoise = .5 should change the sound');
  assert.ok(half.every(Number.isFinite) && all.every(Number.isFinite), 'no NaN');
  for (const a of [half, all]) assert.ok(Math.max(...a.map(Math.abs)) <= 1, 'the mix must not clip past full scale');

  // Broadband energy: a 110 Hz sine barely moves sample to sample, noise moves every sample
  assert.ok(bright(half) > bright(pure) * 10, `oscNoise = .5 should add crack: ${bright(pure)} -> ${bright(half)}`);
  assert.ok(bright(all) > bright(half), 'all the way up should be brightest of the three');
  // Equal power, so the level barely budges: sqrt(1 - nz) and sqrt(nz) keep the sum of squares about where it was
  assert.ok(Math.abs(rms(half) - rms(pure)) < rms(pure) * .25, `level should hold: ${rms(pure)} -> ${rms(half)}`);

  // Fully up on a sine is pure noise, and matches the Noise wave's own character
  assert.ok(Math.abs(bright(all) - bright(noise)) < bright(noise) * .1, `${bright(all)} vs ${bright(noise)}`);
  assert.ok(Math.abs(rms(all) - rms(noise)) < rms(noise) * .1, `${rms(all)} vs ${rms(noise)}`);

  // Wave 4 is already noise: oscNoise must not touch it, or it would draw twice and come back half as loud
  const plain4 = play(mk({ oscWave: 4 }), LEN);
  for (const nz of [.5, 1, .01]) assert.deepEqual(play(mk({ oscWave: 4, oscNoise: nz }), LEN), plain4, 'oscNoise = ' + nz + ' moved the Noise wave');
});

/* ---------- 3. regrow ---------- */

test('regrow reproduces an oscNoise patch bit for bit', () => {
  const events = [];
  const e = new SongEngine(sr, m => { if (m.t === 'captured') events.push(m); });
  const patch = mk({ notes: [0, 2, 5, 3, 7, 1, 4, 0], on: 0b11011101, oscWave: 0, oscNoise: .45, lfoShape: 3, lfoRate: 9, filtCut: 900, filtRes: .5, filtMod: .6 },
    ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'lfo.out>filter.mod', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in']);
  e.msg({ t: 'patch', patch });
  e.msg({ t: 'set', v: { bpm, pats: [Array(8).fill(0)], song: [] } });
  e.msg({ t: 'play', mode: 'loop' });
  const b = new Float32Array(128); for (let left = LEN; left > 0; left -= 128) e.render(b, Math.min(128, left));
  e.msg({ t: 'capture', beats: 4, src: 'patch', id: 'patch' });
  const cap = events[0];
  assert.ok(cap?.d && cap.recipe, 'capture should include a recipe');
  assert.equal(cap.recipe.patch.p.oscNoise, .45);
  const regrown = SongEngine.regrow(JSON.parse(JSON.stringify(cap.recipe)), {});
  assert.ok(regrown && regrown.d.length === cap.d.length);
  let maxDiff = 0; for (let i = 0; i < cap.d.length; i++) maxDiff = Math.max(maxDiff, Math.abs(cap.d[i] - regrown.d[i]));
  assert.equal(maxDiff, 0, `expected bit-exact regrow (maxDiff=${maxDiff})`);
  // Dropping oscNoise must actually change what comes back, or the recipe above proved nothing
  const without = JSON.parse(JSON.stringify(cap.recipe)); delete without.patch.p.oscNoise;
  const d = SongEngine.regrow(without, {});
  assert.ok(d && d.d.some((x, i) => x !== regrown.d[i]), 'dropping oscNoise should change the sound');
});

/* ---------- 4. project files ---------- */

const song = (patch = mk()) => ({
  v: 1, bpm: 120, title: 'Noise', patch,
  pads: Array(8).fill(null),
  pats: [0, 1, 2, 3].map(() => Array(8).fill(0)),
  song: [], done: {}, deps: {},
});
const rejects = (s, why) => assert.throws(() => encodeProject({ s, smp: {} }), e => e.code === 'invalid' && why.test(e.detail), why);

test('a project file carries oscNoise unchanged, and stays a version 1 file', () => {
  const s = song(mk({ oscNoise: .45 }));
  const { meta, data } = decodeProject(encodeProject({ s, smp: {} }));
  // Version stays 1 on purpose: an older build that does not know oscNoise can still open the song and simply
  // plays the tone without the noise, which is a far kinder failure than refusing the file.
  assert.equal(meta.version, 1);
  assert.deepEqual(data.s, JSON.parse(JSON.stringify(s)));
  assert.equal(data.s.patch.p.oscNoise, .45);
  // Anywhere in the song, not just the live patch
  const deep = song(); deep.deps = { ghost: { sid: 'ghost', name: 'Ghost', patch: mk({ oscNoise: 1 }) } };
  const got = decodeProject(encodeProject({ s: deep, smp: {} }));
  assert.equal(got.meta.version, 1);
  assert.equal(got.data.s.deps.ghost.patch.p.oscNoise, 1);
  // Both ends of the range round-trip, and a song that simply omits it is unchanged
  for (const oscNoise of [0, 1, .001, .999]) {
    assert.equal(decodeProject(encodeProject({ s: song(mk({ oscNoise })), smp: {} })).data.s.patch.p.oscNoise, oscNoise);
  }
  assert.equal('oscNoise' in decodeProject(encodeProject({ s: song(), smp: {} })).data.s.patch.p, false);
});

test('a bad oscNoise is refused by name', () => {
  rejects(song(mk({ oscNoise: -0.1 })), /p\.oscNoise is not a number from 0 to 1/);
  rejects(song(mk({ oscNoise: 1.2 })), /p\.oscNoise is not a number from 0 to 1/);
  rejects(song(mk({ oscNoise: '0.5' })), /p\.oscNoise is not a number from 0 to 1/);
  rejects(song(mk({ oscNoise: NaN })), /is not a finite number/); // caught even earlier, as plain JSON
  rejects(song(mk({ oscNoise: Infinity })), /is not a finite number/);
});
