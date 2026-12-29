import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SongEngine } from '../engine.js';

const sr = 44100;
const bar = sr * 2; // 120 BPM

// Extract data/helper block from app.js cleanly so tests run against the real source definitions
const appSrc = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const startIdx = appSrc.indexOf('/* ---------- patches ---------- */');
const endIdx = appSrc.indexOf('let S = fresh()');
assert.ok(startIdx >= 0 && endIdx > startIdx, 'Could not locate patches/drums section in app.js');

const clone = o => JSON.parse(JSON.stringify(o));
const sandbox = {
  SongEngine,
  clone,
  S: { done: {} },
  ui: { pad: 0 },
  sent: new Set(),
  aidOf: p => p?.aid || p?.sid || '',
  sync: () => {},
  commit: () => {},
  pads: () => {},
  edit: () => {},
  pattern: () => {},
  song: () => {},
  drawWave: () => {},
  drawSong: () => {},
  note: () => {},
  say: () => {},
  send: () => {},
  $: () => null,
};
vm.createContext(sandbox);
vm.runInContext(
  appSrc.slice(startIdx, endIdx) +
    '\nObject.assign(globalThis, { PRESETS, PRESET_GROUPS, PRESET_META, DRUM_KITS, DRUM_RANGES, smp, synthDrumAudio, synthDrumEdited, stockDrumInfo, preserveDep, pruneDeps, dropDrumPreview, starterPad, isKitDrumPad, drumSpecOf, editDrumPad, switchDrumKit, fresh, ensureGroove });',
  sandbox,
);

const {
  PRESETS,
  PRESET_GROUPS,
  PRESET_META,
  DRUM_KITS,
  smp,
  stockDrumInfo,
  starterPad,
  isKitDrumPad,
  drumSpecOf,
  editDrumPad,
  switchDrumKit,
  fresh,
  ensureGroove,
} = sandbox;

function measure(d) {
  let sum = 0, peak = 0, bad = 0;
  for (const x of d) {
    if (!Number.isFinite(x)) bad++;
    peak = Math.max(peak, Math.abs(x));
    sum += x * x;
  }
  return { rms: Math.sqrt(sum / d.length), peak, bad };
}
function rmsDiff(a, b) {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s / n);
}
function renderPresetBar(patch) {
  const e = new SongEngine(sr);
  e.msg({ t: 'patch', patch });
  e.msg({ t: 'set', v: { bpm: 120, patchOn: true, pads: [], pats: [[0]], acc: [[0]] } });
  e.msg({ t: 'play', mode: 'loop' });
  const d = new Float32Array(bar);
  for (let i = 0; i < bar; i += 128) e.render(d.subarray(i, i + 128), Math.min(128, bar - i));
  return d;
}

const REFERENCE_9 = {
  'Rubber bass': 0.08974482,
  'Kick drum': 0.04079462,
  Snare: 0.01150063,
  'Hi-hat': 0.00467678,
  'Glass bell': 0.08235993,
  'Breathing pad': 0.11618259,
  'Dub echo': 0.03067794,
  Growl: 0.33264918,
  'Bare parts': 0.24830413,
};

test('all 21 presets are grouped, explained in 1 sentence, distinct, and level-balanced', () => {
  const groupedNames = PRESET_GROUPS.flatMap(g => g.items);
  const presetNames = Object.keys(PRESETS);
  assert.equal(presetNames.length, 21, 'Expected 9 original + 12 new presets');
  assert.deepEqual([...groupedNames].sort(), [...presetNames].sort());

  const rendered = new Map();
  for (const name of presetNames) {
    const meta = PRESET_META[name];
    assert.ok(meta && meta.family && meta.why, `Missing PRESET_META for ${name}`);
    assert.ok(meta.why.endsWith('.'), `Explanation for ${name} should be a sentence`);
    assert.ok(meta.why.length <= 135, `Explanation for ${name} should stay concise`);
    assert.equal(meta.why.split(/[.!?]+(?:\s|$)/).filter(Boolean).length, 1, `Expected 1 sentence for ${name}`);

    const d = renderPresetBar(PRESETS[name]);
    const m = measure(d);
    assert.equal(m.bad, 0, `${name} had NaN/Inf`);
    assert.ok(m.peak < 0.99, `${name} clipped (peak=${m.peak})`);
    assert.ok(m.rms > 0.001, `${name} is silent`);

    if (REFERENCE_9[name] != null) {
      assert.ok(
        Math.abs(m.rms - REFERENCE_9[name]) < 1e-5,
        `Original preset ${name} RMS drifted: got ${m.rms}, expected ${REFERENCE_9[name]}`,
      );
    } else {
      assert.ok(m.rms >= 0.06 && m.rms <= 0.14, `New preset ${name} RMS out of balanced range: ${m.rms}`);
      assert.ok(m.peak < 0.6, `New preset ${name} peak too hot: ${m.peak}`);
    }

    for (const [otherName, otherD] of rendered) {
      assert.ok(rmsDiff(d, otherD) > 0.005, `${name} too similar to ${otherName}`);
    }
    rendered.set(name, d);
  }
});

test('all 4 drum kits are finite, distinct, level-matched, and Classic preserves start0-start2', () => {
  assert.equal(DRUM_KITS.length, 4);
  const roleBufs = [[], [], []];
  const roleRms = [[], [], []];

  for (const kit of DRUM_KITS) {
    assert.equal(kit.drums.length, 3);
    for (let role = 0; role < 3; role++) {
      const p = starterPad(null, role, kit.id);
      const buf = smp[p.sid].d;
      const m = measure(buf);
      assert.equal(m.bad, 0);
      assert.ok(m.peak < 0.99);
      assert.ok(m.rms > 0.02);
      if (kit.id === 0) assert.equal(p.sid, 'start' + role);
      else assert.equal(p.sid, `kit${kit.id}-${role}`);
      for (const [prevKit, prevBuf] of roleBufs[role]) {
        assert.ok(rmsDiff(buf, prevBuf) > 0.015, `${kit.name} slot ${role} too close to ${prevKit}`);
      }
      roleBufs[role].push([kit.name, buf]);
      roleRms[role].push(m.rms);
    }
  }

  // Perceived loudness spread within each drum role stays tight (< 4 dB across all 4 kits)
  for (let role = 0; role < 3; role++) {
    const hi = Math.max(...roleRms[role]), lo = Math.min(...roleRms[role]);
    const dbSpread = 20 * Math.log10(hi / lo);
    assert.ok(dbSpread < 4.0, `Drum role ${role} spread too wide across kits: ${dbSpread.toFixed(2)} dB`);
  }
});

test('kit switching preserves patterns, accents, song, and captured pads', () => {
  sandbox.S = fresh();
  const origPats = clone(sandbox.S.pats);
  const origAcc = clone(sandbox.S.acc);
  const origSong = clone(sandbox.S.song);
  // Put a user-captured pad on slot 0 (replacing Kick) and slot 3
  const captured0 = { name: 'Sound 1', sid: 's_user0', aid: 's_user0', start: 0, end: 1, semi: 0, gain: .85, rev: false, patch: clone(PRESETS['Acid 303']), changed: false, recipe: null, parents: [], parentAids: [], role: null, frozen: false };
  const captured3 = { name: 'Sound 2', sid: 's_user3', aid: 's_user3', start: 0, end: 1, semi: 0, gain: .8, rev: false, patch: null, changed: false, recipe: null, parents: [], parentAids: [], role: null, frozen: false };
  sandbox.S.pads[0] = captured0;
  sandbox.S.pads[3] = captured3;
  sandbox.S.pads[1].gain = 0.77;

  assert.equal(isKitDrumPad(captured0), false);
  assert.equal(isKitDrumPad(sandbox.S.pads[1]), true);

  const ok = switchDrumKit(1); // 808 Deep
  assert.equal(ok, true);
  assert.equal(sandbox.S.kit, 1);
  assert.equal(sandbox.S.pads[0].sid, 's_user0', 'Captured pad in slot 0 must not be overwritten');
  assert.equal(sandbox.S.pads[3].sid, 's_user3', 'Captured pad in slot 3 must not be overwritten');
  assert.equal(sandbox.S.pads[1].sid, 'kit1-1');
  assert.equal(sandbox.S.pads[1].name, '808 Snare');
  assert.equal(sandbox.S.pads[1].gain, 0.77, 'User pad gain preserved across kit switch');
  assert.equal(sandbox.S.pads[2].sid, 'kit1-2');
  assert.deepEqual(clone(sandbox.S.pats), origPats, 'Patterns must remain untouched');
  assert.deepEqual(clone(sandbox.S.acc), origAcc, 'Accents must remain untouched');
  assert.deepEqual(clone(sandbox.S.song), origSong, 'Song arrangement must remain untouched');
});

test('direct Tune, Tone, and Decay edit appropriate drums cleanly and extend decay buffer', () => {
  sandbox.S = fresh();
  // Classic Kick (pitched) exposes tune + tone + decay; Classic Snare (noise) exposes tone + decay only
  const kickSpec = drumSpecOf(sandbox.S.pads[0]);
  const snareSpec = drumSpecOf(sandbox.S.pads[1]);
  assert.equal(kickSpec.pitched, true);
  assert.equal(snareSpec.pitched, false);

  const kickBefore = smp[sandbox.S.pads[0].sid].d.slice();
  const ok1 = editDrumPad(0, { tune: -20, tone: 1400, decay: 0.75 });
  assert.equal(ok1, true);
  const kickAfter = smp[sandbox.S.pads[0].sid].d;
  assert.ok(kickAfter.length > kickBefore.length, 'Longer decay should extend sample buffer length');
  assert.equal(measure(kickAfter).bad, 0);
  assert.ok(measure(kickAfter).peak < 0.99);
  assert.ok(rmsDiff(kickBefore, kickAfter) > 0.05);
  assert.equal(sandbox.S.pads[0].patch.p.oscTune, -20);
  assert.equal(sandbox.S.pads[0].patch.p.filtCut, 1400);
  assert.equal(sandbox.S.pads[0].patch.p.envD, 0.75);
  assert.equal(sandbox.S.pads[0].drum.edited, true);

  // Sculpted drum regrows bit-for-bit from its own recipe (exact match with #song= sharing)
  const regrown = SongEngine.regrow(sandbox.S.pads[0].recipe, {}, sandbox.S.pads[0].patch);
  assert.ok(regrown && regrown.d.length === kickAfter.length);
  let pk = 1e-6;
  for (const x of regrown.d) pk = Math.max(pk, Math.abs(x));
  for (let j = 0; j < regrown.d.length; j++) regrown.d[j] *= sandbox.S.pads[0].recipe.drumAmp / pk * Math.min(1, (regrown.d.length - j) / 800);
  assert.equal(rmsDiff(kickAfter, regrown.d), 0, 'Sculpted drum must regrow bit-for-bit from recipe');

  // Noise snare edits tone & decay cleanly and ignores tune
  const snareBefore = smp[sandbox.S.pads[1].sid].d.slice();
  const snareOldTune = sandbox.S.pads[1].patch.p.oscTune;
  editDrumPad(1, { tune: 12, tone: 900, decay: 0.35 });
  assert.equal(sandbox.S.pads[1].patch.p.oscTune, snareOldTune, 'Noise snare must ignore tune');
  assert.equal(sandbox.S.pads[1].patch.p.filtCut, 900);
  const snareAfter = smp[sandbox.S.pads[1].sid].d;
  assert.equal(measure(snareAfter).bad, 0);
  assert.ok(rmsDiff(snareBefore, snareAfter) > 0.02);

  // Legacy saved state without kit field defaults to 0 cleanly
  const legacy = ensureGroove({ v: 1, bpm: 100, swing: 0, song: [] });
  assert.equal(legacy.kit, 0);
});

test('20-step preview drag reuses one buffer and retains at most 1 final buffer on commit', () => {
  for (const k of Object.keys(smp)) delete smp[k];
  sandbox.S = fresh();
  const beforeCount = Object.keys(smp).length;
  const orig = clone(sandbox.S.pads[0]);
  for (let i = 1; i <= 20; i++) {
    editDrumPad(0, { tone: 6000 - i * 200 }, { preview: true });
    assert.ok(Object.keys(smp).length <= beforeCount + 1, 'Preview must reuse single transient slot');
  }
  editDrumPad(0, { tone: 2000 }, { commitNow: true, prevPad: orig });
  assert.equal(smp._drumPrev0, undefined, 'Transient preview buffer must be cleaned up');
  assert.equal(Object.keys(smp).length - beforeCount, 1, 'Committed drag retains exactly 1 new buffer');
  assert.ok(stockDrumInfo('start0') && stockDrumInfo('kit2-1') && !stockDrumInfo(sandbox.S.pads[0].sid));
});
