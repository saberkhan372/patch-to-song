// Unit tests for the classroom interactive signal diagrams.
// Pure-function only: the module must import and reason without any DOM.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CLASSROOM_PATCHES,
  CLASSROOM_PATCH_ORDER,
  SLOPE_SPEEDS,
  getPatch,
  patchCables,
  describeTrace,
  slopeExplanation,
  createJunctionDemoState,
  cuePattern,
  advanceBar,
  toggleEditSplit,
  setFill,
  describeJunction,
  junctionDiagramState,
  mountPatchSchematic,
  mountJunctionDemo,
  mountSlopeDemo,
  mountAllSignalDemos,
} from '../classroom/signal-diagrams.mjs';

import {
  TRACK_PORTS,
  JUNCTION_PATTERNS,
  computePatchLayout,
  computeJunctionLayout,
  computeSignalTrace,
  normalizeCable,
} from '../track-diagram.mjs';
import { computeSpeedSlope } from '../marey-score.mjs';

/* -------------------------------------------------------------------------- *
 * Helpers
 * -------------------------------------------------------------------------- */

const finite = v => typeof v === 'number' && Number.isFinite(v);

/** Every coordinate in an `M ... L ...` path must be a real number. */
function assertFinitePath(d, label) {
  assert.equal(typeof d, 'string', `${label}: path must be a string`);
  assert.ok(d.length > 0, `${label}: path must not be empty`);
  assert.ok(!/NaN|Infinity|undefined/.test(d), `${label}: path has a non-finite token: ${d}`);
  for (const tok of d.trim().split(/\s+/)) {
    if (tok === 'M' || tok === 'L') continue;
    assert.ok(finite(Number(tok)), `${label}: "${tok}" is not finite in "${d}"`);
  }
}

const allPatches = () => CLASSROOM_PATCH_ORDER.map(id => CLASSROOM_PATCHES[id]);

/* -------------------------------------------------------------------------- *
 * 1. Clean Node import — no browser globals touched at module scope
 * -------------------------------------------------------------------------- */

test('imports cleanly in Node with no browser globals defined', async () => {
  // Node >= 21 ships a global `navigator`, so it is deliberately not in this list.
  for (const g of ['document', 'window', 'requestAnimationFrame', 'matchMedia', 'devicePixelRatio']) {
    assert.equal(typeof globalThis[g], 'undefined', `${g} must not exist in this test environment`);
  }
  // A second, fresh import must also not throw or touch a global.
  const mod = await import('../classroom/signal-diagrams.mjs?fresh=1');
  assert.equal(typeof mod.mountPatchSchematic, 'function');
  assert.equal(typeof mod.mountJunctionDemo, 'function');
  assert.equal(typeof mod.mountSlopeDemo, 'function');
  assert.equal(typeof mod.mountAllSignalDemos, 'function');
});

test('mount helpers are exported and no-op safely on a missing container', () => {
  assert.equal(mountPatchSchematic(null), null);
  assert.equal(mountJunctionDemo(null), null);
  assert.equal(mountSlopeDemo(undefined), null);
  assert.deepEqual(mountAllSignalDemos(null), []);
  assert.deepEqual(mountAllSignalDemos({}), []);
});

/* -------------------------------------------------------------------------- *
 * 2. Presets: real ports, finite geometry, valid traces
 * -------------------------------------------------------------------------- */

test('exactly the four documented presets, in order', () => {
  assert.deepEqual(CLASSROOM_PATCH_ORDER, ['rubber', 'ping', 'accent', 'space']);
  assert.deepEqual(Object.keys(CLASSROOM_PATCHES).sort(), [...CLASSROOM_PATCH_ORDER].sort());
  assert.deepEqual(
    allPatches().map(p => p.name),
    ['Rubber Bass', 'Ping the Filter', 'Accent Groove', 'Space Echo'],
  );
  for (const p of allPatches()) {
    assert.equal(typeof p.tagline, 'string');
    assert.ok(p.tagline.length > 10, `${p.id}: needs a real tagline`);
    assert.ok(Array.isArray(p.cables) && p.cables.length >= 6, `${p.id}: too few cables`);
    assert.ok(Array.isArray(p.optional), `${p.id}: optional must be a list`);
  }
});

test('Rubber Bass carries the toggleable LFO sweep cable as its optional line', () => {
  const rubber = CLASSROOM_PATCHES.rubber;
  assert.deepEqual([...rubber.optional], ['lfo.out>filter.mod']);
  assert.ok(!rubber.cables.includes('lfo.out>filter.mod'));
  assert.ok(patchCables('rubber', true).includes('lfo.out>filter.mod'));
  assert.ok(!patchCables('rubber', false).includes('lfo.out>filter.mod'));
  assert.equal(patchCables('rubber', true).length, patchCables('rubber', false).length + 1);
});

test('every preset cable names real engine ports and normalises as valid', () => {
  for (const patch of allPatches()) {
    for (const spec of patchCables(patch)) {
      const [from, to] = spec.split('>');
      assert.ok(TRACK_PORTS[from], `${patch.id}: unknown source port ${from}`);
      assert.ok(TRACK_PORTS[to], `${patch.id}: unknown destination port ${to}`);
      assert.equal(TRACK_PORTS[from].dir, 'out', `${patch.id}: ${from} is not an output`);
      assert.equal(TRACK_PORTS[to].dir, 'in', `${patch.id}: ${to} is not an input`);
      const cable = normalizeCable(spec);
      assert.ok(cable && cable.valid, `${patch.id}: ${spec} did not normalise`);
      assert.equal(cable.id, spec);
    }
    // No duplicate cables inside one preset.
    const ids = patchCables(patch);
    assert.equal(new Set(ids).size, ids.length, `${patch.id}: duplicate cable`);
  }
});

test('every preset reaches the Out station and has an amp level line', () => {
  for (const patch of allPatches()) {
    const cables = patchCables(patch);
    assert.ok(cables.includes('amp.out>out.in'), `${patch.id}: never reaches Out`);
    assert.ok(cables.includes('env.out>amp.mod'), `${patch.id}: no envelope on the amp`);
    const trace = computeSignalTrace('out', cables);
    assert.ok(trace.modules.includes('amp'), `${patch.id}: Out is not fed by Amp`);
  }
});

test('every preset produces finite geometry through computePatchLayout', () => {
  for (const patch of allPatches()) {
    for (const withOptional of [false, true]) {
      const cables = patchCables(patch, withOptional);
      const layout = computePatchLayout({ playing: true, cables, fxActive: true });
      const label = `${patch.id}/${withOptional ? 'with' : 'without'}-optional`;

      assert.equal(layout.cables.length, cables.length, `${label}: cable count`);
      for (const cable of layout.cables) {
        assertFinitePath(cable.path, `${label}:${cable.id}`);
        assert.ok(finite(cable.mid.x) && finite(cable.mid.y), `${label}:${cable.id} mid`);
        assert.ok(Array.isArray(cable.classes) && cable.classes.length > 0);
      }
      for (const m of layout.modules) {
        for (const key of ['x', 'y', 'w', 'h', 'cx', 'cy']) {
          assert.ok(finite(m[key]), `${label}:${m.id}.${key} must be finite`);
        }
        assert.ok(m.w > 0 && m.h > 0, `${label}:${m.id} must have real extent`);
        for (const p of m.ports) {
          assert.ok(finite(p.x) && finite(p.y), `${label}:${p.id} jack must be finite`);
        }
      }
      assert.ok(finite(layout.stats.cableCount));
    }
  }
});

test('every station of every preset produces a valid, cycle-safe trace', () => {
  for (const patch of allPatches()) {
    const cables = patchCables(patch);
    const touched = new Set(cables.flatMap(c => [c.split('>')[0].split('.')[0], c.split('>')[1].split('.')[0]]));
    for (const mod of touched) {
      const trace = computeSignalTrace(mod, cables);
      const label = `${patch.id}:${mod}`;
      assert.equal(trace.root, mod, `${label}: root`);
      assert.ok(trace.modules.includes(mod), `${label}: root missing from modules`);
      assert.equal(new Set(trace.modules).size, trace.modules.length, `${label}: repeated station`);
      assert.ok(trace.modules.length > 1, `${label}: a patched station must reach something`);
      assert.ok(trace.summary.includes('→'), `${label}: summary should read as a chain`);
      for (const id of trace.cables) {
        assert.ok(cables.includes(id), `${label}: traced a cable not in the patch: ${id}`);
      }
      assert.equal(new Set(trace.cables).size, trace.cables.length, `${label}: repeated cable`);
    }
  }
});

test('describeTrace recites the chain in student-friendly words', () => {
  const cables = patchCables('rubber', false);
  assert.equal(describeTrace('seq', cables), 'Tracing: Sequencer → Envelope → Oscillator → Filter → Amp → Out');
  const fromAmp = describeTrace('amp', cables);
  assert.ok(fromAmp.startsWith('Tracing: '), fromAmp);
  assert.ok(fromAmp.endsWith('Out'), fromAmp);
  // An unpatched station says so plainly rather than printing an empty chain.
  assert.equal(describeTrace('lfo', cables), 'LFO is not patched to anything yet.');
  assert.equal(describeTrace('nope', cables), '');
  assert.equal(describeTrace(null, cables), '');
});

test('getPatch and patchCables are total on junk input', () => {
  assert.equal(getPatch('nope'), null);
  assert.equal(getPatch(null), null);
  assert.equal(getPatch({ id: 'nope' }), null);
  assert.equal(getPatch(CLASSROOM_PATCHES.space).id, 'space');
  assert.deepEqual(patchCables('nope'), []);
  assert.deepEqual(patchCables(undefined), []);
});

/* -------------------------------------------------------------------------- *
 * 3. Junction state machine invariants
 * -------------------------------------------------------------------------- */

test('createJunctionDemoState starts on block A with nothing queued', () => {
  const s = createJunctionDemoState();
  assert.deepEqual(s, { playing: 0, queued: null, editing: null, fill: false, bar: 1 });
});

test('createJunctionDemoState sanitises overrides', () => {
  assert.deepEqual(createJunctionDemoState({ playing: 9, queued: 'B', bar: 0 }),
    { playing: 0, queued: null, editing: null, fill: false, bar: 1 });
  assert.deepEqual(createJunctionDemoState({ playing: 2, queued: 2 }).queued, null,
    'cannot queue the block already playing');
});

test('cueing a different pattern sets queued and leaves playing alone', () => {
  const a = createJunctionDemoState();
  const b = cuePattern(a, 1);
  assert.equal(b.playing, 0);
  assert.equal(b.queued, 1);
  assert.equal(a.queued, null, 'transitions must be pure');
  // Re-cueing replaces the pending route rather than stacking it.
  const c = cuePattern(b, 3);
  assert.equal(c.queued, 3);
  assert.equal(c.playing, 0);
});

test('cueing the block already playing cancels the pending route', () => {
  const s = cuePattern(cuePattern(createJunctionDemoState(), 2), 0);
  assert.equal(s.queued, null);
  assert.equal(s.playing, 0);
});

test('out-of-range cues are ignored', () => {
  const base = cuePattern(createJunctionDemoState(), 1);
  for (const bad of [-1, 4, 1.5, null, undefined, 'B', NaN]) {
    assert.deepEqual(cuePattern(base, bad), base, `cue ${String(bad)} should be ignored`);
  }
});

test('advancing a bar promotes queued to playing and clears queued', () => {
  const s = advanceBar(cuePattern(createJunctionDemoState(), 2));
  assert.equal(s.playing, 2);
  assert.equal(s.queued, null);
  assert.equal(s.bar, 2);
});

test('advancing with nothing queued keeps the same block running', () => {
  const s = advanceBar(createJunctionDemoState());
  assert.equal(s.playing, 0);
  assert.equal(s.queued, null);
  assert.equal(s.bar, 2);
  assert.equal(advanceBar(s).bar, 3);
});

test('a full cue-and-advance cycle round-trips through every block', () => {
  let s = createJunctionDemoState();
  for (let i = 1; i < JUNCTION_PATTERNS.length; i++) {
    s = advanceBar(cuePattern(s, i));
    assert.equal(s.playing, i);
    assert.equal(s.queued, null);
    assert.equal(s.bar, i + 1);
  }
  s = advanceBar(cuePattern(s, 0));
  assert.equal(s.playing, 0);
});

test('fill toggles cleanly and independently of the route', () => {
  const base = cuePattern(createJunctionDemoState(), 1);
  const held = setFill(base, true);
  assert.equal(held.fill, true);
  assert.equal(held.queued, 1, 'holding fill must not disturb the queue');
  assert.equal(base.fill, false, 'setFill must be pure');
  assert.equal(setFill(held, true).fill, true, 'idempotent');
  assert.equal(setFill(held, false).fill, false);
  assert.equal(setFill(held, 0).fill, false);
  // A fill survives the bar line, so a held key keeps filling.
  assert.equal(advanceBar(held).fill, true);
});

test('split edit tracks independently of playing and queued', () => {
  let s = createJunctionDemoState();
  s = toggleEditSplit(s, 2);
  assert.equal(s.editing, 2);
  assert.equal(s.playing, 0);
  assert.equal(s.queued, null);

  s = cuePattern(s, 1);
  assert.equal(s.editing, 2, 'cueing must not move the edit head');
  s = advanceBar(s);
  assert.equal(s.playing, 1);
  assert.equal(s.editing, 2, 'the bar line must not move the edit head');

  // Toggling the same block clears it; a different block moves it.
  assert.equal(toggleEditSplit(s, 2).editing, null);
  assert.equal(toggleEditSplit(s, 3).editing, 3);
  assert.equal(toggleEditSplit(s, 99).editing, 2, 'junk index is ignored');
  assert.equal(toggleEditSplit(createJunctionDemoState()).editing, 2, 'defaults to block C');
});

test('editing the block that is playing is allowed in state but hidden on the board', () => {
  const s = toggleEditSplit(createJunctionDemoState(), 0);
  assert.equal(s.editing, 0);
  assert.equal(describeJunction(s), 'Playing A', 'no contradictory "Editing A" sentence');
  assert.equal(computeJunctionLayout(junctionDiagramState(s)).editing, null);
});

test('describeJunction reads as one short dispatcher sentence', () => {
  let s = createJunctionDemoState();
  assert.equal(describeJunction(s), 'Playing A');
  s = cuePattern(s, 1);
  assert.equal(describeJunction(s), 'Playing A · Next bar queued → B');
  s = toggleEditSplit(s, 2);
  assert.equal(describeJunction(s), 'Playing A · Next bar queued → B · Editing C');
  s = setFill(s, true);
  assert.equal(describeJunction(s), 'Playing A · Next bar queued → B · Editing C · Beat-4 fill held');
  assert.equal(describeJunction(advanceBar(s)), 'Playing B · Editing C · Beat-4 fill held');
  assert.equal(describeJunction(null), 'Playing A');
});

test('every reachable demo state draws a finite junction board', () => {
  for (let playing = 0; playing < 4; playing++) {
    for (const queued of [null, 0, 1, 2, 3]) {
      for (const editing of [null, 2]) {
        for (const fill of [false, true]) {
          let s = createJunctionDemoState({ playing });
          if (queued !== null) s = cuePattern(s, queued);
          if (editing !== null) s = toggleEditSplit(s, editing);
          s = setFill(s, fill);

          const layout = computeJunctionLayout(junctionDiagramState(s, { step: 7 }));
          const label = `p${playing}/q${queued}/e${editing}/f${fill}`;
          assert.equal(layout.current, s.playing, `${label}: current block`);
          assert.equal(layout.queued, s.queued, `${label}: queued block`);
          assert.equal(layout.fill, s.fill, `${label}: fill siding`);
          assert.equal(layout.blocks.length, 4, `${label}: four blocks`);
          assert.equal(layout.blocks.filter(b => b.current).length, 1, `${label}: exactly one current`);
          assert.equal(layout.blocks.filter(b => b.queued).length, s.queued === null ? 0 : 1,
            `${label}: at most one queued`);
          for (const block of layout.blocks) {
            assertFinitePath(block.entryPath, `${label}:${block.letter} entry`);
            assertFinitePath(block.exitPath, `${label}:${block.letter} exit`);
            assert.ok(finite(block.y), `${label}:${block.letter} y`);
          }
          assertFinitePath(layout.fillSiding.path, `${label}: fill siding`);
          assert.ok(layout.beats.cells.every(c => finite(c.x) && finite(c.w)), `${label}: beat band`);
        }
      }
    }
  }
});

test('junctionDiagramState clamps the playhead step into the board', () => {
  const s = createJunctionDemoState();
  assert.equal(junctionDiagramState(s, { step: 15 }).step, 15);
  assert.equal(computeJunctionLayout(junctionDiagramState(s, { step: 15 })).step, 15);
  assert.equal(computeJunctionLayout(junctionDiagramState(s, { step: 16 })).step, 0);
  assert.equal(junctionDiagramState(s).step, 0);
  assert.equal(junctionDiagramState(s).playing, true);
});

/* -------------------------------------------------------------------------- *
 * 4. Speed-as-slope services
 * -------------------------------------------------------------------------- */

test('the four services cover reverse, half, normal and express', () => {
  assert.deepEqual(SLOPE_SPEEDS.map(s => s.rate), [-1, 0.5, 1, 2]);
  assert.deepEqual(SLOPE_SPEEDS.map(s => s.label),
    ['−1× Reverse', '0.5× Half', '1× Normal', '2× Express']);
  for (const s of SLOPE_SPEEDS) {
    assert.ok(s.why.length > 20, `${s.label}: needs a real explanation`);
    assert.equal(slopeExplanation(s.rate), s.why);
  }
  assert.equal(slopeExplanation(999), SLOPE_SPEEDS[2].why, 'unknown rate falls back to normal');
});

test('each service yields finite slope geometry, and steeper means faster', () => {
  const box = [34, 606, 32, 148];
  const angles = new Map();
  for (const s of SLOPE_SPEEDS) {
    const slope = computeSpeedSlope(s.rate, ...box, 0.5);
    assert.ok(slope.segments.length >= 1, `${s.label}: no segments`);
    for (const seg of slope.segments) {
      for (const k of ['x1', 'y1', 'x2', 'y2']) {
        assert.ok(finite(seg[k]), `${s.label}: ${k} must be finite`);
      }
    }
    assert.ok(finite(slope.angleDeg), `${s.label}: angle must be finite`);
    assert.ok(slope.dot && finite(slope.dot.x) && finite(slope.dot.y), `${s.label}: train dot`);
    angles.set(s.rate, slope.angleDeg);
  }
  // Reverse slopes DOWN the page; everything else climbs.
  assert.ok(angles.get(-1) < 0, 'reverse must slope downward');
  assert.ok(angles.get(0.5) > 0 && angles.get(1) > 0 && angles.get(2) > 0);
  assert.ok(angles.get(0.5) < angles.get(1), 'half service is shallower than normal');
  assert.ok(angles.get(1) < angles.get(2), 'express is steeper than normal');
});
