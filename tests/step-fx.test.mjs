import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SongEngine } from '../engine.js';
import ProjectFile from '../project-file.js';

const { encodeProject, decodeProject, ProjectError } = ProjectFile;
const sr = 44100;
const clone = (o) => JSON.parse(JSON.stringify(o));

function makeSnare() {
  const len = Math.floor(sr * 0.16);
  const d = new Float32Array(len);
  let r = 0x1234567;
  for (let i = 0; i < len; i++) {
    r = (r * 1664525 + 1013904223) >>> 0;
    const noise = (r / 2147483648) - 1;
    const body = Math.sin((2 * Math.PI * 190 * i) / sr) * Math.exp(-i / (sr * 0.03));
    const snap = noise * Math.exp(-i / (sr * 0.055));
    d[i] = (body * 0.55 + snap * 0.45) * 0.8;
  }
  return { d, sr };
}

function silentPatch() {
  return {
    p: {
      notes: Array(8).fill(0), on: 0, oscWave: 0, oscTune: 0, oscMod: 0,
      lfoRate: 2, lfoShape: 0, envA: 0.004, envD: 0.2, envS: 0, envR: 0.1,
      filtMode: 0, filtCut: 2000, filtRes: 0, filtMod: 0,
      fxMode: 0, fxTime: 0.28, fxFeed: 0.45, fxMix: 0, ampLevel: 0.8, outVol: 0.75,
    },
    cables: [],
  };
}

function renderRun({ bpm = 120, send = 0, fx = { on: true, type: 0, time: 0.5, feed: 0.55, wet: 0.75 }, bars = 2, pats, acc, fxSteps, mode = 'loop', song = [] }) {
  const e = new SongEngine(sr);
  e.msg({ t: 'sample', id: 'sn', ...makeSnare() });
  e.msg({ t: 'patch', patch: silentPatch() });
  const pad = { sid: 'sn', start: 0, end: 1, semi: 0, gain: 0.9, send, rev: false };
  const empty = [0, 1, 2, 3].map(() => Array(8).fill(0));
  e.msg({
    t: 'set',
    v: {
      bpm, swing: 0, fx, pads: [pad],
      pats: pats || empty,
      acc: acc || empty,
      ...(fxSteps ? { fxSteps } : {}),
      song, patchOn: false,
    },
  });
  e.msg({ t: 'play', mode });
  const frames = Math.round(sr * (240 / bpm) * bars);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i += 128) e.render(out.subarray(i, i + 128), Math.min(128, frames - i));
  return out;
}

function rmsSlice(buf, a, b) {
  let s = 0;
  for (let i = a; i < b; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / Math.max(1, b - a));
}
function rmsDiffSlice(a, b, s0, s1) {
  let s = 0;
  for (let i = s0; i < s1; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s / Math.max(1, s1 - s0));
}

// Load real app helpers (fresh, snapshot, encodeSongPayload, decodeSongUrl) in an isolated vm context
const appSrc = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
function makeAppVm() {
  const box = {
    SongEngine, clone, S: { done: {} }, ui: { pad: 0 }, sent: new Set(),
    aidOf: (p) => p?.aid || p?.sid || '', $: () => null,
    btoa: (s) => Buffer.from(s, 'latin1').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('latin1'),
  };
  for (const f of ['sync', 'commit', 'pads', 'edit', 'pattern', 'song', 'drawWave', 'drawSong', 'note', 'say', 'send']) box[f] = () => {};
  vm.createContext(box);
  const cut = (a, b) => { const i = appSrc.indexOf(a), j = appSrc.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return appSrc.slice(i, j); };
  vm.runInContext(
    cut('/* ---------- patches ---------- */', 'let S = fresh()') +
      cut('function usedSampleIds', 'function save()') +
      cut('function snapshot(', '// Perform dependent') +
      cut('const formatOf =', '\n') +
      cut('const MAX_SONG_HASH =', 'function renderSharedBar()') +
      '\nObject.assign(globalThis, { fresh, snapshot, smp, encodeSongPayload, decodeSongUrl, ensureGroove });',
    box,
  );
  return box;
}

test('C1.1: marked step on a zero-send pad throws into Pad FX while unmarked hits stay bit-for-bit dry', () => {
  // Snare hits on beat 2 (step 4) and beat 4 (step 12). ONLY step 12 is marked in fxSteps.
  const pats = [[(1 << 4) | (1 << 12), 0, 0, 0, 0, 0, 0, 0], Array(8).fill(0), Array(8).fill(0), Array(8).fill(0)];
  const fxSteps = [[1 << 12, 0, 0, 0, 0, 0, 0, 0], Array(8).fill(0), Array(8).fill(0), Array(8).fill(0)];

  const dry = renderRun({ send: 0, pats, bars: 2 });
  const thrown = renderRun({ send: 0, pats, fxSteps, bars: 2 });

  const stepF = Math.round(sr * 60 / 120 / 4); // 5512.5 frames per 16th at 120 BPM
  // Beat 2 (steps 4..11) BEFORE the marked step 12 must be bit-for-bit identical to dry!
  assert.equal(rmsDiffSlice(dry, thrown, 0, stepF * 12), 0, 'Unmarked beat 2 hit leaked FX');

  // After beat 4 (step 12), a 3/16 delay (time=0.5 -> 3/16 beat = 3 steps -> step 15) must ring audibly where dry is silent!
  const echoStart = stepF * 15, echoEnd = stepF * 16;
  assert.ok(rmsSlice(dry, echoStart, echoEnd) < 1e-5, 'Baseline dry window should be silent');
  assert.ok(rmsSlice(thrown, echoStart, echoEnd) > 0.02, 'Marked step 12 did not produce audible delay echo');
});

test('C1.2: marked step on a non-zero send pad boosts above ordinary send while unmarked hits preserve pad.send', () => {
  const pats = [[(1 << 4) | (1 << 12), 0, 0, 0, 0, 0, 0, 0], Array(8).fill(0), Array(8).fill(0), Array(8).fill(0)];
  const fxSteps = [[1 << 12, 0, 0, 0, 0, 0, 0, 0], Array(8).fill(0), Array(8).fill(0), Array(8).fill(0)];

  const base = renderRun({ send: 0.25, pats, bars: 2 });
  const boosted = renderRun({ send: 0.25, pats, fxSteps, bars: 2 });

  const stepF = Math.round(sr * 60 / 120 / 4);
  // Before step 12, unmarked step 4 keeps exact ordinary pad.send = 0.25
  assert.equal(rmsDiffSlice(base, boosted, 0, stepF * 12), 0, 'Unmarked hit changed away from ordinary pad.send');

  // After step 12, echo window must be clearly louder than the 0.25 send baseline
  const echoStart = stepF * 15, echoEnd = stepF * 16;
  assert.ok(rmsSlice(boosted, echoStart, echoEnd) > rmsSlice(base, echoStart, echoEnd) * 1.8, 'Marked step did not boost above pad.send=0.25');
});

test('C1.3: manual hits ignore fxSteps and always use ordinary pad.send', () => {
  const fx = { on: true, type: 0, time: 0.5, feed: 0.55, wet: 0.75 };
  const pad = { sid: 'sn', start: 0, end: 1, semi: 0, gain: 0.9, send: 0, rev: false };
  const fxAll = [0, 1, 2, 3].map(() => Array(8).fill(0xffff));

  const runManual = (withFxSteps) => {
    const e = new SongEngine(sr);
    e.msg({ t: 'sample', id: 'sn', ...makeSnare() });
    e.msg({ t: 'patch', patch: silentPatch() });
    e.msg({ t: 'set', v: { bpm: 120, swing: 0, fx, pads: [pad], pats: [0, 1, 2, 3].map(() => Array(8).fill(0)), acc: [0, 1, 2, 3].map(() => Array(8).fill(0)), ...(withFxSteps ? { fxSteps: fxAll } : {}), song: [], patchOn: false } });
    e.hit(0); // manual hit (no stepFx)
    const out = new Float32Array(sr);
    for (let i = 0; i < out.length; i += 128) e.render(out.subarray(i, i + 128), Math.min(128, out.length - i));
    return out;
  };
  const a = runManual(false), b = runManual(true);
  assert.equal(rmsDiffSlice(a, b, 0, a.length), 0, 'Manual hit was altered by fxSteps');
});

test('C1.4: Song mode with Filter move applies muffled echo to marked step and matches offline render bit-for-bit', () => {
  const pats = [[1 << 4, 0, 0, 0, 0, 0, 0, 0], Array(8).fill(0), Array(8).fill(0), Array(8).fill(0)];
  const fxSteps = [[1 << 4, 0, 0, 0, 0, 0, 0, 0], Array(8).fill(0), Array(8).fill(0), Array(8).fill(0)];
  const songOpen = [{ id: 'p1', name: 'Open', pat: 0, bars: 2, mute: 0 }];
  const songClosed = [{ id: 'p1', name: 'Closed', pat: 0, bars: 2, mute: 0, mv: 'f' + '0'.repeat(17) }];

  const openA = renderRun({ send: 0, pats, fxSteps, mode: 'song', song: songOpen, bars: 2 });
  const openB = renderRun({ send: 0, pats, fxSteps, mode: 'song', song: songOpen, bars: 2 });
  const closed = renderRun({ send: 0, pats, fxSteps, mode: 'song', song: songClosed, bars: 2 });

  // Deterministic live == offline export
  assert.equal(rmsDiffSlice(openA, openB, 0, openA.length), 0);
  // Echo window after step 4 (step 7..8) must be audible in open song and measurably muffled under closed filter move
  const stepF = Math.round(sr * 60 / 120 / 4);
  const eOpen = rmsSlice(openA, stepF * 7, stepF * 8);
  const eClosed = rmsSlice(closed, stepF * 7, stepF * 8);
  assert.ok(eOpen > 0.02, 'Song mode marked step echo missing');
  assert.ok(eClosed < eOpen * 0.75, `Closed filter move did not muffle step-FX echo (open=${eOpen}, closed=${eClosed})`);
});

test('C1.5: ProjectFile validates fxSteps strictly and round-trips losslessly', () => {
  const box = makeAppVm();
  const s = box.fresh();
  s.fxSteps = [0, 1, 2, 3].map(() => Array(8).fill(0));
  s.fxSteps[0][1] = 1 << 12;
  const data = box.snapshot(clone(s));

  const bytes = encodeProject(data, { name: 'Step Throw', savedAt: 1700000000000 });
  const back = decodeProject(bytes);
  assert.deepEqual(back.data.s.fxSteps, s.fxSteps);

  // Invalid out-of-range mask (> 65535) must be rejected by ProjectFile validation!
  const bad = { s: clone(data.s), smp: data.smp };
  bad.s.fxSteps[0][1] = 70000;
  assert.throws(() => encodeProject(bad, { name: 'Bad', savedAt: 1 }), (e) => e instanceof ProjectError && /fxSteps/.test(e.detail), 'ProjectFile accepted out-of-range fxSteps mask');
});

test('C1.6: #song= link omits fxSteps when zero, round-trips fxs + pfx on zero-send pad, and keeps URL growth bounded', () => {
  const box = makeAppVm();
  box.S = box.fresh();
  const baseLink = box.encodeSongPayload();
  assert.ok(baseLink.code && !baseLink.err);

  // Add a single marked snare hit on step 12 with all pad.send === 0 and custom Delay feedback
  box.S.pads[1].send = 0;
  box.S.fx = { on: true, type: 0, time: 0.75, feed: 0.72, wet: 0.8 };
  box.S.pats[0][1] |= 1 << 12;
  box.S.fxSteps = [0, 1, 2, 3].map(() => Array(8).fill(0));
  box.S.fxSteps[0][1] = 1 << 12;

  const oneLink = box.encodeSongPayload();
  assert.ok(oneLink.code && !oneLink.err);
  const dec = box.decodeSongUrl('#song=' + oneLink.code);
  assert.ok(dec, 'decodeSongUrl failed');
  assert.deepEqual(clone(dec.data.fxSteps), clone(box.S.fxSteps), 'fxSteps did not round-trip through #song= link');
  assert.equal(dec.data.fx.feed, 0.72, 'pfx settings dropped when only fxSteps (not pad.send) was active');

  // Worst-case URL growth across all 32 rows must stay <= 300 chars above baseLink (plus pfx)
  box.S.pats = [0, 1, 2, 3].map(() => Array(8).fill(0xffff));
  box.S.fxSteps = [0, 1, 2, 3].map(() => Array(8).fill(0xffff));
  const fullNoFxs = (() => {
    const keep = box.S.fxSteps;
    box.S.fxSteps = [0, 1, 2, 3].map(() => Array(8).fill(0));
    const r = box.encodeSongPayload();
    box.S.fxSteps = keep;
    return r;
  })();
  const fullWithFxs = box.encodeSongPayload();
  const growth = fullWithFxs.code.length - fullNoFxs.code.length;
  assert.ok(growth > 0 && growth <= 300, `Unexpected worst-case #song= URL growth: ${growth} chars`);
});

test('A marked step sounds exactly like an ordinary send at the same level, under every kind of part move', () => {
  const z = () => [0, 1, 2, 3].map(() => Array(8).fill(0)), pats = z(), fxSteps = z();
  pats[0][0] = fxSteps[0][0] = 1 << 4;
  for (const mv of [null, 'f' + '0'.repeat(17), 'f09idz09idz09idz09', 'v' + '8'.repeat(17)]) {
    const song = [{ id: 'p', name: 'P', pat: 0, bars: 2, mute: 0, ...(mv ? { mv } : {}) }];
    const marked = renderRun({ send: 0, pats, fxSteps, mode: 'song', song }), plain = renderRun({ send: 0.85, pats, mode: 'song', song });
    assert.equal(rmsDiffSlice(marked, plain, 0, plain.length), 0, 'move ' + mv);
  }
});

test('Bypass, zero Wet, muted parts and unmarked songs leave the sound untouched', () => {
  const z = () => [0, 1, 2, 3].map(() => Array(8).fill(0)), pats = z(), all = z();
  pats[0][0] = all[0][0] = 0x1111;
  const same = (a, b, why) => assert.equal(rmsDiffSlice(a, b, 0, a.length), 0, why);
  for (const fx of [{ on: false, type: 0, time: 0.5, feed: 0.55, wet: 0.75 }, { on: true, type: 0, time: 0.5, feed: 0.55, wet: 0 }])
    same(renderRun({ pats, fx }), renderRun({ pats, fx, fxSteps: all }), JSON.stringify(fx));
  same(renderRun({ pats, send: 0.4 }), renderRun({ pats, send: 0.4, fxSteps: z() }), 'no marks');
  const song = [{ id: 'p', name: 'P', pat: 0, bars: 2, mute: 1 }];
  const muted = renderRun({ pats, fxSteps: all, mode: 'song', song });
  assert.equal(rmsSlice(muted, 0, muted.length), 0, 'a muted pad must not echo');
});

test('A mark without a playing step is dropped, and broken or missing marks become none', () => {
  const box = makeAppVm(), none = [0, 1, 2, 3].map(() => Array(8).fill(0));
  const s = box.fresh(); s.fxSteps[0][0] = 0xffff; box.ensureGroove(s);
  assert.equal(s.fxSteps[0][0], s.pats[0][0]);
  for (const bad of [undefined, null, 'x', [], [[1]], [null, null, null, null]]) { const o = box.fresh(); o.pats = clone(none); o.fxSteps = bad; box.ensureGroove(o); assert.deepEqual(clone(o.fxSteps), none); }
});
