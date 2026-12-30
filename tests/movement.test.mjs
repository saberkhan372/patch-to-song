import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import engine from '../engine.js';
import { readMovement, writeMovement, applyMovement, thin, rebase } from '../movement.mjs';

const { SongEngine } = engine;
const sr = 44100, len = 2 * sr;
// Expose the file reader's private recipe check only inside this test.
const file = readFileSync(new URL('../project-file.js', import.meta.url), 'utf8');
const { recipe: check, KNOBS } = vm.runInNewContext(file.replace('return { encodeProject', 'return { recipe, encodeProject'),
  { module: {}, require: createRequire(new URL('../project-file.js', import.meta.url)) });
const validate = r => check(r, 'catch', new Set());
const keys = r => r.evs.filter(e => e.t === 'key');
const audio = r => SongEngine.regrow(r, {}).d;

function caught(kind = 'filter', start = 800) {
  let recipe;
  const e = new SongEngine(sr, m => { if (m.t === 'captured') recipe = m.recipe; });
  const p = { on: 255, notes: Array(8).fill(0), lfoRate: 2, lfoShape: 0,
    envA: .01, envD: .2, envS: .5, envR: .1, oscTune: 0, oscMod: 0,
    oscWave: kind === 'FM' ? 6 : 2, filtCut: start, filtRes: .2, filtMod: .2,
    filtMode: 0, ampLevel: .8, outVol: .7 };
  const cables = ['seq.pitch>osc.pitch', 'osc.out>filter.in', 'filter.out>out.in'];
  const send = () => e.msg({ t: 'patch', patch: structuredClone({ p, cables }) });
  send();
  e.msg({ t: 'set', v: { bpm: 120, pats: [[0], [0]] } });
  e.msg({ t: 'play', mode: 'loop' });
  const buffer = new Float32Array(128);
  function run(n) { for (; n > 0; n -= 128) e.render(buffer, Math.min(n, 128)); }
  for (let i = 1; i <= 20; i++) {
    run(len / 20);
    if (i === 20) break;
    if (kind === 'keys' && i % 4 === 0) e.msg({ t: 'key', deg: i === 16 ? null : i / 2 });
    if (kind === 'mixed' && i === 7) { cables.push('lfo.out>filter.mod'); p.oscWave = 3; }
    if (kind === 'FM') { p.fmRatio = 2 + i / 4; p.fmAmt = i / 20; }
    else p.filtCut = 300 + i * 240;
    send();
  }
  run(128);
  e.msg({ t: 'capture', src: 'patch', beats: 4 });
  assert.equal(recipe.len, len);
  return recipe;
}

for (const kind of ['filter', 'FM', 'keys', 'mixed']) test(kind + ' sweep regrows exactly', () => {
  const r = caught(kind), before = structuredClone(r), m = readMovement(r);
  assert.deepEqual(m.lanes.map(l => l.key), kind === 'FM' ? ['fmRatio', 'fmAmt'] : ['filtCut']);
  assert.equal(m.lanes[0].points.length, 20);
  if (kind === 'keys') assert.equal(keys(r).length, 4);
  const out = writeMovement(r, m);
  validate(out);
  assert.deepEqual(r, before);
  assert.deepEqual(keys(out), keys(r));
  if (kind === 'mixed') {
    assert.deepEqual(out.evs, r.evs);
    const q = JSON.parse(out.evs.find(e => e.at === 7 * len / 20).patch);
    assert.equal(q.p.oscWave, 3);
    assert.ok(q.cables.includes('lfo.out>filter.mod'));
  }
  assert.deepEqual(audio(out), audio(r));
});

test('a new hold survives later snapshots without changing earlier samples', () => {
  const r = caught('mixed'), m = readMovement(r), at = len / 4 + 17;
  m.lanes[0].points = [...m.lanes[0].points.filter(p => p.at < at), { at, v: 75 }];
  const out = writeMovement(r, m), a = audio(r), b = audio(out);
  validate(out);
  assert.deepEqual(a.slice(0, at), b.slice(0, at));
  assert.ok(b.slice(at).some((x, i) => Math.abs(x - a[at + i]) > .01));
  assert.deepEqual(readMovement(out), m);
  assert.equal(JSON.parse(out.evs.at(-1).patch).p.oscWave, 3);
});

test('reuse keeps the receiving keys and starts at the new cutoff', t => {
  const r = caught('keys'), m = readMovement(caught('filter', 6000));
  const patch = structuredClone(r.patch);
  patch.p.oscWave = 3;
  m.lanes.push(...readMovement(caught('FM')).lanes);
  const out = applyMovement(m, r, patch);
  validate(out);
  assert.deepEqual(keys(out), keys(r));
  assert.deepEqual(out.skipped, ['fmRatio', 'fmAmt']);
  assert.deepEqual(readMovement(out).lanes, [m.lanes[0]]);
  assert.equal(out.patch.p.oscWave, 3);
  assert.equal(patch.p.filtCut, 800);
  assert.equal(out.st.sm.cut, 6000);
  const a = audio(out), b = audio({ ...out, st: { ...out.st, sm: r.st.sm } });
  const fixed = audio({ ...out, evs: keys(out) });
  assert.deepEqual(a.slice(0, 4410), fixed.slice(0, 4410));
  assert.ok(a.slice(4410).some((x, i) => Math.abs(x - fixed[4410 + i]) > .01));
  const rms = i => Math.sqrt(a.slice(i, i + 441).reduce((s, x, j) => s + (x - b[i + j]) ** 2, 0) / 441);
  const jump = d => Math.max(...d.slice(1, 89).map((x, i) => Math.abs(x - d[i])));
  t.diagnostic(JSON.stringify({ oldCut: r.st.sm.cut, first: [a[0], b[0]], jump: [jump(a), jump(b)], rms: [rms(0), rms(3528)] }));
  assert.ok(rms(0) > .001 && rms(3528) < rms(0) / 10);
  assert.ok(a[0] === 0 && b[0] === 0);
});

test('every continuous knob has the project range and the right scale', () => {
  const r = caught(), q = structuredClone(r.patch);
  const continuous = Object.keys(KNOBS).filter(k => !KNOBS[k][2]);
  for (const k of continuous) { r.patch.p[k] = KNOBS[k][0]; q.p[k] = KNOBS[k][1]; }
  r.evs = [{ t: 'patch', at: 10, patch: JSON.stringify(q) }];
  const { lanes } = readMovement(r);
  assert.deepEqual(lanes.map(l => l.key).sort(), continuous.sort());
  for (const l of lanes) {
    assert.deepEqual([l.lo, l.hi], [...KNOBS[l.key]].slice(0, 2));
    assert.equal(l.curve, ['fmRatio','fmFall','lfoRate','envA','envD','envR','filtCut'].includes(l.key) ? 'log' : 'lin');
  }
});

test('64 shared times keep a one-step peak better than even spacing', t => {
  const m = readMovement(caught()), l = m.lanes[0];
  l.points = Array.from({ length: 201 }, (_, i) => ({ at: i * 400, v: i === 100 ? 14000 : 200 + i * 5 }));
  const even = Array.from({ length: 64 }, (_, i) => l.points[Math.round(i * 200 / 63)]);
  const result = thin(m, 64).lanes[0].points;
  function error(points) {
    let sum = 0, j = 0;
    for (let i = 0; i < l.points.length; i++) {
      const { at, v } = l.points[i];
      while (points[j + 1]?.at <= at) j++;
      sum += ((l.points[i + 1]?.at ?? len) - at) * Math.log2(v / points[j].v) ** 2;
    }
    return Math.sqrt(sum / len);
  }
  t.diagnostic(JSON.stringify({ thin: error(result), even: error(even) }));
  assert.equal(result.length, 64);
  assert.ok(result.some(p => p.v === 14000));
  assert.ok(error(result) < error(even));
  m.lanes.push(...readMovement(caught('FM')).lanes);
  assert.ok(new Set(thin(m, 64).lanes.flatMap(l => l.points.map(p => p.at))).size <= 64);
});

test('invalid points, empty lanes and zero lengths are safe', () => {
  const r = caught(), m = readMovement(r);
  assert.equal(readMovement({ ...r, evs: [] }), null);
  assert.equal(writeMovement({ ...r, len: 0 }, m), null);
  const points = [{ at: 40, v: 100 }, { at: NaN, v: 200 }, { at: 5, v: NaN },
    { at: 0, v: 300 }, { at: 40, v: 500 }, { at: -1, v: 600 }, { at: len, v: 700 }];
  for (const bad of [null, { ...m, lanes: [] }, { ...m, len: 0 }, { ...m, lanes: [{ ...m.lanes[0], points }] }]) {
    thin(bad, 64);
    for (const out of [writeMovement(r, bad), applyMovement(bad, r, r.patch)]) {
      validate(out);
      assert.ok(audio(out).every(Number.isFinite));
    }
  }
});

test('reuse fits a shorter catch and skips disconnected modules', () => {
  const r = caught('keys'), patch = structuredClone(r.patch);
  const m = readMovement(caught('FM'));
  m.lanes.push(...readMovement(r).lanes);
  patch.cables = ['seq.pitch>osc.pitch', 'osc.out>out.in'];
  patch.p.oscWave = 6;
  const shorter = { ...r, len: len / 2, evs: r.evs.filter(e => e.at < len / 2) };
  const out = applyMovement(m, shorter, patch);
  validate(out);
  assert.deepEqual(keys(out), keys(shorter));
  assert.deepEqual(out.skipped, ['filtCut']);
  assert.deepEqual(readMovement(out).lanes[0].points, m.lanes[0].points.map(({ at, v }) => ({ at: at / 2, v })));
  assert.ok(audio(out).every(Number.isFinite));
});

test('only the last snapshot on a sample counts, even when it cancels a move', () => {
  const r = caught(), first = r.evs[0];
  r.evs = [first, { ...first, patch: JSON.stringify(r.patch) }];
  assert.equal(readMovement(r), null);
  r.evs.push({ ...r.evs[0], at: 9000 });
  assert.deepEqual(readMovement(r).lanes[0].points, [{ at: 0, v: 800 }, { at: 9000, v: 540 }]);
});

/* ---------- rebase: the same recording on an edited start patch ---------- */
const edit = (r, change) => { const q = structuredClone(r.patch); change(q); return q; };
const heldAt = (r, at) => r.evs.reduce((q, e) => e.t === 'patch' && e.at <= at ? JSON.parse(e.patch) : q, r.patch); // a move that repeats the last one can be left out
const steps = r => [r.patch, ...r.evs.filter(e => e.t === 'patch').map(e => JSON.parse(e.patch))];

for (const kind of ['filter', 'mixed', 'FM', 'keys']) test(`rebase without an edit leaves ${kind} moves sounding the same`, () => {
  const r = caught(kind), again = rebase(r, structuredClone(r.patch));
  assert.deepEqual(audio(again), audio(r));
  assert.deepEqual(steps(again), steps(r));
  assert.deepEqual(keys(again), keys(r));
  validate(again);
});

test('an edited knob that never moved takes its new value everywhere, and the sweep stays put', () => {
  const r = caught('keys'), before = JSON.stringify(r), next = rebase(r, edit(r, q => { q.p.filtRes = .7; }));
  assert.ok(steps(next).every(q => q.p.filtRes === .7));
  assert.deepEqual(steps(next).map(q => q.p.filtCut), steps(r).map(q => q.p.filtCut));
  assert.deepEqual(next.evs.map(e => [e.at, e.t]), r.evs.map(e => [e.at, e.t]));
  assert.notDeepEqual(audio(next), audio(r));
  assert.equal(JSON.stringify(r), before); // the recording passed in is left alone
  validate(next);
});

test('turning the knob that moved shifts the whole gesture and stays inside its range', () => {
  const r = caught(), up = rebase(r, edit(r, q => { q.p.filtCut *= 4; })), fm = caught('FM'), less = rebase(fm, edit(fm, q => { q.p.fmAmt = .1; })); // the starting patch leaves the Amount out: it counts as .3
  for (const { at } of r.evs) assert.ok(Math.abs(heldAt(up, at).p.filtCut - Math.min(14000, heldAt(r, at).p.filtCut * 4)) < 1e-6);
  assert.equal(heldAt(up, len).p.filtCut, 14000);
  for (const { at } of fm.evs) assert.ok(Math.abs(heldAt(less, at).p.fmAmt - Math.max(0, heldAt(fm, at).p.fmAmt - .2)) < 1e-9);
  assert.deepEqual([validate(up), validate(less)], [undefined, undefined]);
});

test('edited cables, notes and steps reach every move, except where the recording had already changed them', () => {
  const r = caught('mixed'), next = steps(rebase(r, edit(r, q => {
    q.cables = q.cables.filter(c => c !== 'seq.pitch>osc.pitch').concat('env.out>amp.mod');
    q.p.notes[2] = 5; q.p.on = 255 ^ 8; q.p.oscWave = 0;
  })));
  for (const [i, q] of steps(r).entries()) {
    assert.ok(!next[i].cables.includes('seq.pitch>osc.pitch') && next[i].cables.includes('env.out>amp.mod'));
    assert.equal(next[i].cables.includes('lfo.out>filter.mod'), q.cables.includes('lfo.out>filter.mod')); // plugged in during the catch
    assert.equal(next[i].p.oscWave, q.p.oscWave === 3 ? 3 : 0);
    assert.deepEqual([next[i].p.notes[2], next[i].p.on], [5, 247]);
  }
  const own = structuredClone(r), last = JSON.parse(own.evs.at(-1).patch); last.p.notes[2] = 9; last.p.on = 255 ^ 1; own.evs.at(-1).patch = JSON.stringify(last);
  const end = steps(rebase(own, edit(own, q => { q.p.notes[2] = 5; q.p.notes[3] = 6; q.p.on = 255 ^ 8; }))).at(-1).p;
  assert.deepEqual([end.notes[2], end.notes[3], end.on], [9, 6, 255 ^ 1 ^ 8]);
});

test('a source is swapped in every move, and a recording left with nothing moving has no moves', () => {
  const r = caught(), src = { sid: 'old', aid: 'a', start: 0, end: 1 };
  r.patch.p.oscSrc = src; r.evs = r.evs.map(e => { const q = JSON.parse(e.patch); q.p.oscSrc = src; return { ...e, patch: JSON.stringify(q) }; });
  const next = rebase(r, edit(r, q => { q.p.oscSrc.sid = 'new'; }), s => ({ ...s, sid: 'new' }));
  assert.ok(steps(next).every(q => q.p.oscSrc.sid === 'new' && q.p.oscSrc.aid === 'a'));
  const wave = caught(), saw = edit(wave, q => { q.p.oscWave = 1; }); wave.evs = [{ at: 9000, t: 'patch', patch: JSON.stringify(saw) }];
  assert.deepEqual(rebase(wave, saw).evs, []); // the edit starts where the recording was going
});
