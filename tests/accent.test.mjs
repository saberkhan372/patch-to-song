// Sequencer Accent (seq.acc, output 8). Two things matter here: it must be audible when you patch it,
// and completely invisible — bit for bit — to every song, preset and link made before it existed.
import test from 'node:test';
import assert from 'node:assert/strict';
import engine from '../engine.js';
import ProjectFile from '../project-file.js';

const { SongEngine, OUTS } = engine;
const { encodeProject, decodeProject } = ProjectFile;

const sr = 44100, bpm = 120;
const NOTE = sr * 60 / bpm / 2; // one of the eight sequencer notes = two pattern steps = 11025 samples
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
  const events = [];
  const e = new SongEngine(sr, m => { if (m.t !== 'snap') events.push(m); });
  e.msg({ t: 'patch', patch });
  e.msg({ t: 'set', v: { bpm, pats: [Array(8).fill(0)], song: [] } });
  e.msg({ t: 'play', mode: 'loop' });
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 128) { const c = out.subarray(i, i + 128); e.render(c, c.length); }
  return { e, out, events };
}
// Play begins on pattern step 0 with no swing, so the last whole bar splits into eight exact notes.
const notes = out => Array.from({ length: 8 }, (_, k) => out.subarray(out.length - BAR + k * NOTE, out.length - BAR + (k + 1) * NOTE));
const rms = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / a.length); };
const bright = a => { let s = 0; for (let i = 1; i < a.length; i++) { const d = a[i] - a[i - 1]; s += d * d; } return Math.sqrt(s / a.length) / (rms(a) || 1e-12); };
const crossings = a => { let n = 0; for (let i = 1; i < a.length; i++) if ((a[i] >= 0) !== (a[i - 1] >= 0)) n++; return n; };
const LOUD = [1, .75, .5, .25, 1, .75, .5, .25];

test('seq.acc is output 8 and leaves outputs 0..7 exactly where they were', () => {
  assert.deepEqual(OUTS.slice(0, 8), ['seq.pitch', 'seq.gate', 'lfo.out', 'env.out', 'osc.out', 'filter.out', 'amp.out', 'fx.out']);
  assert.equal(OUTS[8], 'seq.acc');
  assert.equal(OUTS.length, 9);
});

test('a patch with no seq.acc cable sounds identical whatever p.acc says, and old 8-value snapshots regrow unchanged', () => {
  const old = mk({}, ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in']);
  const len = BAR * 2 + 256;
  const { out: plain, e } = play(JSON.parse(JSON.stringify(old)), len);
  // p.acc may be present, absent, silly or extreme: with nothing carrying it, not one sample may move
  for (const acc of [undefined, null, Array(8).fill(1), [0, 0, 0, 0, 0, 0, 0, 0], LOUD, [2, -1, NaN, .5, .5, .5, .5, .5]]) {
    const q = JSON.parse(JSON.stringify(old));
    if (acc !== undefined) q.p.acc = acc;
    assert.deepEqual(play(q, len).out, plain, 'p.acc = ' + JSON.stringify(acc) + ' changed the sound');
  }
  // Snapshots now carry nine values; one saved by an older build carries eight and must still land cleanly
  const snap = e.snapshot();
  assert.equal(snap.v.length, 9);
  assert.ok(snap.v.every(Number.isFinite));

  const events = [];
  const f = new SongEngine(sr, m => { if (m.t === 'captured') events.push(m); });
  f.msg({ t: 'patch', patch: old });
  f.msg({ t: 'set', v: { bpm, pats: [Array(8).fill(0)], song: [] } });
  f.msg({ t: 'play', mode: 'loop' });
  const b = new Float32Array(128); for (let left = len; left > 0; left -= 128) f.render(b, Math.min(128, left));
  f.msg({ t: 'capture', beats: 4, src: 'patch', id: 'patch' });
  const cap = events[0];
  assert.ok(cap?.d && cap.recipe, 'capture should include a recipe');
  assert.equal(cap.recipe.st.v.length, 9);

  const now = SongEngine.regrow(JSON.parse(JSON.stringify(cap.recipe)), {});
  const older = JSON.parse(JSON.stringify(cap.recipe)); older.st.v = older.st.v.slice(0, 8); // exactly what a pre-Accent file holds
  const then = SongEngine.regrow(older, {});
  assert.ok(now && then && now.d.length === then.d.length);
  assert.ok(then.d.every(Number.isFinite), 'an 8-value snapshot must not regrow NaN');
  assert.deepEqual(then.d, now.d);
  let maxDiff = 0; for (let i = 0; i < cap.d.length; i++) maxDiff = Math.max(maxDiff, Math.abs(cap.d[i] - now.d[i]));
  assert.equal(maxDiff, 0, `expected bit-exact regrow (maxDiff=${maxDiff})`);
});

test('seq.acc into Level makes each step as loud as p.acc says, and an off step silent', () => {
  const cables = ['osc.out>amp.in', 'seq.acc>amp.mod', 'amp.out>out.in'];
  const n = notes(play(mk({ acc: LOUD }, cables), BAR * 4).out).map(rms);
  for (const k of [0, 4]) {
    assert.ok(n[k] > n[k + 1] && n[k + 1] > n[k + 2] && n[k + 2] > n[k + 3], 'loudness should fall with p.acc: ' + n.join(', '));
    assert.ok(n[k] > n[k + 3] * 3, 'a full step should be far louder than a quarter one: ' + n.join(', '));
  }
  // Defaulting: with no p.acc at all, every on step is a full 1
  const flat = notes(play(mk({}, cables), BAR * 4).out).map(rms);
  assert.ok(Math.max(...flat) - Math.min(...flat) < Math.max(...flat) * 0.02, 'no p.acc should mean every step at full: ' + flat.join(', '));
  assert.ok(Math.abs(flat[0] - n[0]) < n[0] * 0.02);
  // An off step holds the accent at 0, so Level closes
  const gaps = notes(play(mk({ on: 0b01010101, acc: Array(8).fill(1) }, cables), BAR * 4).out).map(rms);
  for (let k = 0; k < 8; k++) assert.ok(k % 2 ? gaps[k] < 1e-6 : gaps[k] > 1e-3, 'step ' + k + ' = ' + gaps[k]);
});

test('seq.acc into Filter Mod makes louder steps brighter', () => {
  const b = notes(play(mk({ oscWave: 2, filtCut: 300, filtMod: 1, filtRes: .2, acc: LOUD },
    ['osc.out>filter.in', 'seq.acc>filter.mod', 'filter.out>out.in']), BAR * 4).out).map(bright);
  for (const k of [0, 4]) assert.ok(b[k] > b[k + 1] && b[k + 1] > b[k + 2] && b[k + 2] > b[k + 3], 'brightness should fall with p.acc: ' + b.join(', '));
  assert.ok(b[0] > b[3] * 2, 'a full step should be much brighter than a quarter one: ' + b.join(', '));
});

test('seq.acc into LFO Rate makes louder steps wobble faster', () => {
  const n = notes(play(mk({ lfoRate: 4, lfoShape: 0, acc: [1, 1, .25, .25, 1, 1, .25, .25] },
    ['seq.acc>lfo.rate', 'lfo.out>out.in']), BAR * 4).out).map(crossings);
  const fast = n[0] + n[1] + n[4] + n[5], slow = n[2] + n[3] + n[6] + n[7];
  assert.ok(fast > slow * 2, 'accented steps should cross zero far more often: ' + n.join(', '));
});

test('regrow reproduces a seq.acc patch bit for bit', () => {
  const events = [];
  const e = new SongEngine(sr, m => { if (m.t === 'captured') events.push(m); });
  const patch = mk({ notes: [0, 2, 5, 3, 7, 1, 4, 0], on: 0b11011101, oscWave: 2, filtCut: 400, filtRes: .6, filtMod: .8, acc: [1, .2, .9, .35, .55, 1, .15, .75] },
    ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'seq.acc>filter.mod', 'filter.out>amp.in', 'env.out>amp.mod', 'seq.acc>amp.mod', 'amp.out>out.in']);
  e.msg({ t: 'patch', patch });
  e.msg({ t: 'set', v: { bpm, pats: [Array(8).fill(0)], song: [] } });
  e.msg({ t: 'play', mode: 'loop' });
  const b = new Float32Array(128); for (let left = BAR * 2 + 256; left > 0; left -= 128) e.render(b, Math.min(128, left));
  e.msg({ t: 'capture', beats: 4, src: 'patch', id: 'patch' });
  const cap = events[0];
  assert.ok(cap?.d && cap.recipe, 'capture should include a recipe');
  assert.deepEqual(cap.recipe.patch.p.acc, patch.p.acc);
  const regrown = SongEngine.regrow(JSON.parse(JSON.stringify(cap.recipe)), {});
  assert.ok(regrown && regrown.d.length === cap.d.length);
  let maxDiff = 0; for (let i = 0; i < cap.d.length; i++) maxDiff = Math.max(maxDiff, Math.abs(cap.d[i] - regrown.d[i]));
  assert.equal(maxDiff, 0, `expected bit-exact regrow (maxDiff=${maxDiff})`);
  // Flattening the accent must actually change what comes back, or the cables above proved nothing
  const flat = JSON.parse(JSON.stringify(cap.recipe)); delete flat.patch.p.acc;
  const d = SongEngine.regrow(flat, {});
  assert.ok(d && d.d.some((x, i) => x !== regrown.d[i]), 'dropping p.acc should change a patched sound');
});

/* ---------- project files ---------- */
const song = (patch = mk()) => ({
  v: 1, bpm: 120, title: 'Accent', patch,
  pads: Array(8).fill(null),
  pats: [0, 1, 2, 3].map(() => Array(8).fill(0)),
  acc: [0, 1, 2, 3].map(() => Array(8).fill(0)),
  song: [], done: {}, deps: {},
});
const rejects = (s, why) => assert.throws(() => encodeProject({ s, smp: {} }), e => e.code === 'invalid' && why.test(e.detail), why);

test('a project file carries p.acc and seq.acc cables unchanged, as version 2', () => {
  const s = song(mk({ acc: [1, .2, .9, .35, .55, 1, .15, .75] }, ['seq.acc>amp.mod', 'osc.out>amp.in', 'amp.out>out.in']));
  const { meta, data } = decodeProject(encodeProject({ s, smp: {} }));
  assert.equal(meta.version, 2);
  assert.deepEqual(data.s, JSON.parse(JSON.stringify(s)));
  assert.deepEqual(data.s.patch.p.acc, s.patch.p.acc);
  // Either one on its own is enough to mark the file, wherever in the song it sits
  assert.equal(decodeProject(encodeProject({ s: song(mk({ acc: Array(8).fill(1) })), smp: {} })).meta.version, 2);
  assert.equal(decodeProject(encodeProject({ s: song(mk({}, ['seq.acc>filter.mod', 'osc.out>out.in'])), smp: {} })).meta.version, 2);
  const deep = song(); deep.deps = { ghost: { sid: 'ghost', name: 'Ghost', patch: mk({ acc: Array(8).fill(.5) }) } };
  const got = decodeProject(encodeProject({ s: deep, smp: {} }));
  assert.equal(got.meta.version, 2);
  assert.deepEqual(got.meta.missing, ['ghost']);
});

test('a song with no Accent and no FM is still a version 1 file', () => {
  assert.equal(decodeProject(encodeProject({ s: song(), smp: {} })).meta.version, 1);
  // s.acc (which steps hit hard on the drum pads) is an old field and must not be mistaken for Accent
  const s = song(); s.acc = [0, 1, 2, 3].map(() => Array(8).fill(255));
  assert.equal(decodeProject(encodeProject({ s, smp: {} })).meta.version, 1);
});

test('a bad p.acc is refused by name', () => {
  rejects(song(mk({ acc: Array(7).fill(1) })), /p\.acc is not a list of 8 to 8/);
  rejects(song(mk({ acc: Array(9).fill(1) })), /p\.acc is not a list of 8 to 8/);
  rejects(song(mk({ acc: 1 })), /p\.acc is not a list of 8 to 8/);
  rejects(song(mk({ acc: [1, 1, 1, 1, 1, 1, 1, 1.5] })), /p\.acc\[7\] is not a number from 0 to 1/);
  rejects(song(mk({ acc: [-0.1, 1, 1, 1, 1, 1, 1, 1] })), /p\.acc\[0\] is not a number from 0 to 1/);
  rejects(song(mk({ acc: ['1', 1, 1, 1, 1, 1, 1, 1] })), /p\.acc\[0\] is not a number from 0 to 1/);
  rejects(song(mk({ acc: [NaN, 1, 1, 1, 1, 1, 1, 1] })), /is not a finite number/); // caught even earlier, as plain JSON
  // and the edges of the range are fine
  for (const acc of [Array(8).fill(0), Array(8).fill(1)]) assert.ok(encodeProject({ s: song(mk({ acc })), smp: {} }).length > 0);
});
