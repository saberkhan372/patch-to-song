// Unit tests for the shared schematic track & block-signaling module.
// Pure-function only: no DOM, no browser, no build step.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TRACK_MODULES,
  TRACK_PORTS,
  TRACK_ASPECTS,
  TRACK_GEOMETRY,
  JUNCTION_PATTERNS,
  normalizeCable,
  routeTrackPath,
  laneY,
  computePatchLayout,
  computeJunctionLayout,
} from '../track-diagram.mjs';

/* -------------------------------------------------------------------------- *
 * Helpers
 * -------------------------------------------------------------------------- */

/** Parse an `M ... L ...` path into absolute points. */
function pathPoints(d) {
  assert.equal(typeof d, 'string', 'path must be a string');
  const tokens = d.trim().split(/\s+/);
  const pts = [];
  for (let i = 0; i < tokens.length;) {
    const cmd = tokens[i++];
    assert.ok(cmd === 'M' || cmd === 'L', `only M/L commands allowed, got ${cmd} in "${d}"`);
    const x = Number(tokens[i++]);
    const y = Number(tokens[i++]);
    pts.push({ x, y });
  }
  return pts;
}

function pathSegments(d) {
  const pts = pathPoints(d);
  const segs = [];
  for (let i = 1; i < pts.length; i++) segs.push({ a: pts[i - 1], b: pts[i] });
  return segs;
}

/** Every segment must be horizontal, vertical or exactly 45 degrees. */
function assertOrthoOr45(d, label = 'path') {
  const segs = pathSegments(d);
  assert.ok(segs.length > 0, `${label}: expected at least one segment`);
  for (const { a, b } of segs) {
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    const ok = dx < 1e-6 || dy < 1e-6 || Math.abs(dx - dy) < 1e-6;
    assert.ok(ok, `${label}: segment (${a.x},${a.y})->(${b.x},${b.y}) is neither orthogonal nor 45 degrees in "${d}"`);
  }
}

function assertNoNaN(d, label = 'path') {
  assert.ok(!/NaN|Infinity|undefined|null/.test(d), `${label}: path contains a non-finite token: "${d}"`);
  for (const p of pathPoints(d)) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `${label}: non-finite point in "${d}"`);
  }
}

const assertCleanPath = (d, label) => { assertNoNaN(d, label); assertOrthoOr45(d, label); };

/** Sample a segment and report whether it enters the strict interior of a box. */
function segmentEntersBox(a, b, box, inset = 1.5) {
  const x1 = box.x + inset, x2 = box.x + box.w - inset;
  const y1 = box.y + inset, y2 = box.y + box.h - inset;
  const steps = Math.max(8, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = a.x + (b.x - a.x) * t;
    const py = a.y + (b.y - a.y) * t;
    if (px > x1 && px < x2 && py > y1 && py < y2) return true;
  }
  return false;
}

const BASE = [
  'seq.pitch>osc.pitch',
  'seq.gate>env.gate',
  'osc.out>filter.in',
  'filter.out>amp.in',
  'env.out>amp.mod',
  'amp.out>out.in',
];

const FX_BASE = [
  'seq.pitch>osc.pitch',
  'seq.gate>env.gate',
  'osc.out>filter.in',
  'filter.out>amp.in',
  'env.out>amp.mod',
  'amp.out>fx.in',
  'fx.out>out.in',
];

const byId = (layout, id) => layout.cables.find(c => c.id === id);
const modById = (layout, id) => layout.modules.find(m => m.id === id);

/* -------------------------------------------------------------------------- *
 * Module & port tables
 * -------------------------------------------------------------------------- */

test('TRACK_MODULES holds the eight canonical stations in dispatcher order', () => {
  assert.equal(TRACK_MODULES.length, 8);
  assert.deepEqual(TRACK_MODULES.map(m => m.id), ['seq', 'env', 'lfo', 'osc', 'filter', 'fx', 'amp', 'out']);
  assert.deepEqual(TRACK_MODULES.map(m => m.code), ['01', '02', '03', '04', '05', '06', '07', '08']);
  assert.deepEqual(TRACK_MODULES.map(m => m.short), ['SEQ', 'ENV', 'LFO', 'OSC', 'FLT', 'SPC', 'AMP', 'OUT']);
  assert.deepEqual(
    TRACK_MODULES.filter(m => m.bus === 'control').map(m => m.id),
    ['seq', 'env', 'lfo'],
    'the Control / Clock bus carries exactly SEQ, ENV, LFO',
  );
  assert.deepEqual(
    TRACK_MODULES.filter(m => m.bus === 'audio').map(m => m.id),
    ['osc', 'filter', 'fx', 'amp', 'out'],
    'the Main Audio Line carries OSC -> FLT -> SPC -> AMP -> OUT',
  );
  for (const m of TRACK_MODULES) {
    assert.ok(['time', 'mod', 'sound'].includes(m.role), `${m.id} has a Student Lab aspect role`);
    assert.ok(Array.isArray(m.ins) && Array.isArray(m.outs));
  }
  assert.deepEqual(TRACK_MODULES[0].outs, ['pitch', 'gate', 'acc']);
  assert.deepEqual(TRACK_MODULES.at(-1).outs, []);
});

test('TRACK_PORTS covers every jack with direction, role and manual caption', () => {
  const expected = TRACK_MODULES.reduce((n, m) => n + m.ins.length + m.outs.length, 0);
  assert.equal(Object.keys(TRACK_PORTS).length, expected);

  assert.deepEqual(TRACK_PORTS['seq.acc'], {
    id: 'seq.acc', mod: 'seq', key: 'acc', dir: 'out',
    role: 'time', bus: 'control', short: 'Accent', label: 'Sequencer Accent',
  });
  assert.equal(TRACK_PORTS['filter.mod'].label, 'Filter Sweep');
  assert.equal(TRACK_PORTS['amp.mod'].label, 'Amp Level');
  assert.equal(TRACK_PORTS['osc.mod'].label, 'Oscillator Wobble');
  assert.equal(TRACK_PORTS['fx.in'].label, 'Space In');
  assert.equal(TRACK_PORTS['out.in'].dir, 'in');
  assert.equal(TRACK_PORTS['seq.pitch'].dir, 'out');
  assert.equal(TRACK_PORTS['env.out'].role, 'mod');
  assert.equal(TRACK_PORTS['lfo.rate'].role, 'mod');
  assert.equal(TRACK_PORTS['osc.out'].role, 'sound');
  assert.equal(TRACK_PORTS['out.out'], undefined, 'Out has no output jack');
  assert.equal(TRACK_PORTS['seq.in'], undefined, 'Sequencer has no input jack');
});

test('aspect colours are theme variables with safe literal fallbacks', () => {
  assert.equal(TRACK_ASPECTS.time, 'var(--time, #F4C83B)');
  assert.equal(TRACK_ASPECTS.mod, 'var(--mod, #5EB9F0)');
  assert.equal(TRACK_ASPECTS.sound, 'var(--sound, #FF6E50)');
});

/* -------------------------------------------------------------------------- *
 * normalizeCable
 * -------------------------------------------------------------------------- */

test('normalizeCable canonicalises the shorthand cable string', () => {
  const c = normalizeCable('seq.pitch>osc.pitch');
  assert.equal(c.id, 'seq.pitch>osc.pitch');
  assert.equal(c.from, 'seq.pitch');
  assert.equal(c.to, 'osc.pitch');
  assert.equal(c.fromMod, 'seq');
  assert.equal(c.toMod, 'osc');
  assert.equal(c.role, 'time', 'role comes from the source station');
  assert.equal(c.label, 'Sequencer Pitch → Oscillator Pitch');
  assert.equal(c.temp, false);
  assert.equal(c.muted, false);
  assert.equal(c.valid, true);
});

test('normalizeCable derives the aspect role from the source station', () => {
  assert.equal(normalizeCable('seq.gate>env.gate').role, 'time');
  assert.equal(normalizeCable('env.out>amp.mod').role, 'mod');
  assert.equal(normalizeCable('lfo.out>filter.mod').role, 'mod');
  assert.equal(normalizeCable('osc.out>filter.in').role, 'sound');
  assert.equal(normalizeCable('filter.out>fx.in').role, 'sound');
});

test('normalizeCable accepts object forms and carries temp / muted flags', () => {
  const fromTo = normalizeCable({ from: 'seq.acc', to: 'filter.mod' });
  assert.equal(fromTo.id, 'seq.acc>filter.mod');
  assert.equal(fromTo.label, 'Sequencer Accent → Filter Sweep');

  const byIdField = normalizeCable({ id: 'lfo.out>osc.mod', temp: true });
  assert.equal(byIdField.id, 'lfo.out>osc.mod');
  assert.equal(byIdField.temp, true);
  assert.equal(byIdField.muted, false);

  const byC = normalizeCable({ c: 'amp.out>out.in', muted: true });
  assert.equal(byC.id, 'amp.out>out.in');
  assert.equal(byC.muted, true);

  const both = normalizeCable({ from: 'env.out', to: 'amp.mod', temp: true, muted: true });
  assert.equal(both.temp, true);
  assert.equal(both.muted, true);

  // Whitespace is tolerated.
  assert.equal(normalizeCable(' seq.gate > env.gate ').id, 'seq.gate>env.gate');
});

test('normalizeCable parses a stage snapshot entry that only carries a label', () => {
  // app.js ships cables to the Stage view as { label, role, temp, muted }.
  const c = normalizeCable({ label: 'Sequencer Accent → Filter Sweep', role: 'time', temp: false, muted: false });
  assert.equal(c.id, 'seq.acc>filter.mod');
  assert.equal(c.from, 'seq.acc');
  assert.equal(c.to, 'filter.mod');
  assert.equal(c.valid, true);

  // Plain ASCII arrows are accepted too.
  assert.equal(normalizeCable('Envelope Out -> Amp Level').id, 'env.out>amp.mod');
  assert.equal(normalizeCable({ label: 'LFO Out → Filter Sweep', temp: true }).id, 'lfo.out>filter.mod');
});

test('normalizeCable rejects junk and flags unknown ports as invalid', () => {
  for (const junk of [null, undefined, '', '   ', 'seq.pitch', 'not a cable', 42, true, [], {}, { label: 'Nowhere → Nothing' }]) {
    assert.equal(normalizeCable(junk), null, `expected null for ${JSON.stringify(junk)}`);
  }
  const unknown = normalizeCable('bogus.port>osc.pitch');
  assert.equal(unknown.valid, false);
  assert.equal(unknown.id, 'bogus.port>osc.pitch');

  const backwards = normalizeCable('osc.pitch>seq.pitch');
  assert.equal(backwards.valid, false, 'an input cannot feed an output');
});

/* -------------------------------------------------------------------------- *
 * routeTrackPath
 * -------------------------------------------------------------------------- */

test('routeTrackPath draws one straight rail between adjacent stations', () => {
  const d = routeTrackPath(
    { x: 140, y: 196, side: 'right' },
    { x: 176, y: 196, side: 'left' },
  );
  assert.equal(d, 'M 140 196 L 176 196');
  assertCleanPath(d, 'adjacent run');
});

test('routeTrackPath builds orthogonal runs joined by 45 degree chamfers', () => {
  const cases = [
    [{ x: 84, y: 68, side: 'bottom' }, { x: 528, y: 174, side: 'top' }, 0],
    [{ x: 84, y: 68, side: 'bottom' }, { x: 200, y: 68, side: 'bottom' }, 3],
    [{ x: 584, y: 196, side: 'right' }, { x: 324, y: 196, side: 'left' }, 1],
    [{ x: 324, y: 174, side: 'top' }, { x: 60, y: 68, side: 'bottom' }, 5],
    [{ x: 288, y: 196, side: 'right' }, { x: 472, y: 196, side: 'left' }, 2],
  ];
  for (const [a, b, lane] of cases) {
    const d = routeTrackPath(a, b, lane);
    assertCleanPath(d, `${a.side}->${b.side}`);
    const pts = pathPoints(d);
    assert.deepEqual(pts[0], { x: a.x, y: a.y }, 'starts exactly on the source jack');
    assert.deepEqual(pts.at(-1), { x: b.x, y: b.y }, 'ends exactly on the destination jack');
    assert.ok(pts.length >= 2);
  }
});

test('routeTrackPath never emits NaN, even for missing or garbage endpoints', () => {
  const junk = [
    [undefined, undefined, 0],
    [null, { x: 10, y: 10, side: 'top' }, 2],
    [{ x: NaN, y: NaN, side: 'bottom' }, { x: 100, y: 200, side: 'top' }, 1],
    [{ x: '40', y: '68' }, { x: 'nope', y: undefined, side: 'left' }, NaN],
    [{ x: 10, y: 10, side: 'bottom' }, { x: 10, y: 10, side: 'top' }, 0],
    [{ x: Infinity, y: 0, side: 'right' }, { x: 0, y: Infinity, side: 'left' }, 99],
  ];
  for (const [a, b, lane] of junk) {
    const d = routeTrackPath(a, b, lane);
    assertNoNaN(d, `junk ${JSON.stringify(a)}`);
  }
});

test('routeTrackPath separates parallel cables onto distinct lanes', () => {
  const a = { x: 84, y: 68, side: 'bottom' };
  const b = { x: 528, y: 174, side: 'top' };
  const ys = new Set();
  for (let lane = 0; lane < TRACK_GEOMETRY.BOARD.laneCount; lane++) {
    const d = routeTrackPath(a, b, lane);
    assertCleanPath(d, `lane ${lane}`);
    // The long horizontal run of each path is that cable's corridor lane.
    const run = pathSegments(d)
      .filter(s => Math.abs(s.a.y - s.b.y) < 1e-6)
      .sort((p, q) => Math.abs(q.b.x - q.a.x) - Math.abs(p.b.x - p.a.x))[0];
    ys.add(run.a.y);
    assert.equal(run.a.y, laneY(lane), `lane ${lane} sits on its own y`);
  }
  assert.equal(ys.size, TRACK_GEOMETRY.BOARD.laneCount, 'every lane is a distinct y');
});

test('routeTrackPath honours an explicit laneY and wraps out-of-range lanes', () => {
  const d = routeTrackPath({ x: 84, y: 68, side: 'bottom' }, { x: 528, y: 174, side: 'top' }, 0, { laneY: 131 });
  assertCleanPath(d, 'explicit lane');
  assert.ok(pathPoints(d).some(p => p.y === 131), 'uses the supplied lane y');

  const lanes = TRACK_GEOMETRY.BOARD.laneCount;
  assert.equal(laneY(lanes), laneY(0), 'lane indices wrap rather than run off the board');
  assert.equal(laneY(-1), laneY(lanes - 1));
  assert.ok(Number.isFinite(laneY(undefined)));
});

/* -------------------------------------------------------------------------- *
 * computePatchLayout
 * -------------------------------------------------------------------------- */

test('computePatchLayout lays out the default six-cable patch on two buses', () => {
  const layout = computePatchLayout({ cables: BASE, playing: false });

  assert.equal(layout.width, 760);
  assert.equal(layout.height, 270);
  assert.equal(layout.stats.cableCount, 6, 'the default patch is six cables');
  assert.deepEqual(layout.buses.map(b => b.id), ['control', 'audio']);
  assert.match(layout.buses[0].label, /BUS A · CONTROL & CLOCK/);
  assert.match(layout.buses[1].label, /BUS B · MAIN AUDIO LINE/);

  // Stations sit as crisp horizontal rows, one per bus.
  const control = layout.modules.filter(m => m.bus === 'control');
  const audio = layout.modules.filter(m => m.bus === 'audio');
  assert.equal(new Set(control.map(m => m.y)).size, 1, 'the control bus is one horizontal row');
  assert.equal(new Set(audio.map(m => m.y)).size, 1, 'the audio bus is one horizontal row');
  assert.ok(control[0].y < audio[0].y, 'Control / Clock bus sits above the Main Audio Line');
  for (const m of layout.modules) {
    for (const v of [m.x, m.y, m.w, m.h, m.cx, m.cy]) assert.ok(Number.isFinite(v), `${m.id} geometry is finite`);
  }
  // Audio stations run strictly left to right in signal order.
  const xs = audio.map(m => m.x);
  assert.deepEqual([...xs].sort((a, b) => a - b), xs);

  // Every cable is cleanly routed.
  for (const c of layout.cables) assertCleanPath(c.path, c.id);

  // Stopped means dim continuous lines, no pulse.
  assert.equal(layout.stats.dim, 6);
  assert.equal(layout.stats.lit, 0);
  for (const c of layout.cables) assert.equal(c.state, 'is-dim');
});

test('computePatchLayout lights the whole route when playing', () => {
  const layout = computePatchLayout({ cables: BASE, playing: true });
  assert.equal(layout.stats.lit, 6);
  assert.equal(layout.stats.dim, 0);
  for (const c of layout.cables) {
    assert.ok(c.classes.includes('is-lit'));
    assert.match(c.title, /line clear/);
  }
});

test('computePatchLayout renders hollow sockets and filled plugs', () => {
  const layout = computePatchLayout({ cables: BASE });

  assert.equal(layout.ports['seq.pitch'].state, 'is-plugged');
  assert.equal(layout.ports['osc.pitch'].state, 'is-plugged');
  assert.equal(layout.ports['amp.out'].state, 'is-plugged');
  // Unused in the default patch.
  assert.equal(layout.ports['seq.acc'].state, 'is-open');
  assert.equal(layout.ports['lfo.out'].state, 'is-open');
  assert.equal(layout.ports['fx.in'].state, 'is-open');
  assert.equal(layout.ports['filter.mod'].state, 'is-open');

  assert.equal(layout.ports['seq.pitch'].connected, true);
  assert.equal(layout.ports['seq.acc'].connected, false);
  assert.equal(layout.ports['seq.pitch'].aspect, TRACK_ASPECTS.time);
  assert.equal(layout.ports['env.out'].aspect, TRACK_ASPECTS.mod);
  assert.equal(layout.ports['osc.out'].aspect, TRACK_ASPECTS.sound);

  // Every jack has finite geometry and a real edge of its station.
  for (const p of Object.values(layout.ports)) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `${p.id} has finite geometry`);
    assert.ok(['top', 'bottom', 'left', 'right'].includes(p.side));
  }
});

test('computePatchLayout marks touched stations active and idle ones inactive', () => {
  const layout = computePatchLayout({ cables: BASE });
  for (const id of ['seq', 'env', 'osc', 'filter', 'amp', 'out']) {
    assert.equal(modById(layout, id).active, true, `${id} is on the route`);
  }
  assert.equal(modById(layout, 'lfo').active, false, 'the LFO is unpatched in the default patch');
  assert.equal(modById(layout, 'fx').active, false);
});

test('computePatchLayout inserts the Space station and dims the bypassed siding', () => {
  const inserted = computePatchLayout({ cables: FX_BASE, playing: true, fxActive: true });
  assert.equal(inserted.stats.cableCount, 7, 'the Space insert adds a seventh cable');
  assert.equal(modById(inserted, 'fx').active, true);
  assert.equal(modById(inserted, 'fx').bypassed, false);
  assert.ok(byId(inserted, 'amp.out>fx.in'), 'Amp Out reaches Space In');
  assert.ok(byId(inserted, 'fx.out>out.in'), 'Space Out reaches the Out station');
  assert.equal(byId(inserted, 'fx.out>out.in').classes.includes('is-receded'), false);

  const bypassed = computePatchLayout({ cables: FX_BASE, playing: true, fxActive: false });
  assert.equal(modById(bypassed, 'fx').bypassed, true, 'the Space siding dims when fxActive is false');
  assert.equal(modById(bypassed, 'osc').bypassed, false);
  for (const id of ['amp.out>fx.in', 'fx.out>out.in']) {
    const c = byId(bypassed, id);
    assert.equal(c.bypassed, true);
    assert.ok(c.classes.includes('is-receded'), `${id} recedes while Space is bypassed`);
  }
  assert.equal(byId(bypassed, 'osc.out>filter.in').bypassed, false);
});

test('computePatchLayout routes the Sequencer Accent cable to Filter Sweep', () => {
  const layout = computePatchLayout({ cables: [...BASE, 'seq.acc>filter.mod'], playing: true });
  assert.equal(layout.stats.cableCount, 7);
  const acc = byId(layout, 'seq.acc>filter.mod');
  assert.ok(acc, 'the accent cable is present');
  assert.equal(acc.role, 'time');
  assert.equal(acc.aspect, TRACK_ASPECTS.time);
  assert.equal(acc.label, 'Sequencer Accent → Filter Sweep');
  assert.equal(acc.state, 'is-lit');
  assertCleanPath(acc.path, 'accent cable');
  assert.equal(layout.ports['seq.acc'].state, 'is-plugged');
  assert.equal(layout.ports['filter.mod'].state, 'is-plugged');
  // It leaves the Sequencer's bottom edge and drops into the Filter's top edge.
  assert.equal(acc.fromPoint.side, 'bottom');
  assert.equal(acc.toPoint.side, 'top');
});

test('computePatchLayout renders a Wild cable preview as a proposed dashed route', () => {
  const layout = computePatchLayout({
    cables: [...BASE, { from: 'lfo.out', to: 'filter.mod', temp: true }],
    playing: true,
  });
  const wild = byId(layout, 'lfo.out>filter.mod');
  assert.equal(wild.temp, true);
  assert.equal(wild.state, 'is-proposed');
  assert.ok(wild.classes.includes('is-proposed'));
  assert.ok(!wild.classes.includes('is-lit'), 'a proposed route is never shown as line clear');
  assert.match(wild.title, /not yet set/);
  assert.equal(layout.stats.proposed, 1);
  assert.equal(layout.stats.lit, 6, 'the six plugged cables stay lit');
  // Its sockets still read as plugged: the plug is in, the route is not set.
  assert.equal(layout.ports['lfo.out'].state, 'is-plugged');
  assertCleanPath(wild.path, 'wild cable');
});

test('computePatchLayout breaks a Hold-muted line and places a cut mark', () => {
  const layout = computePatchLayout({
    cables: BASE.map(c => (c === 'env.out>amp.mod' ? { id: c, muted: true } : c)),
    playing: true,
  });
  const cut = byId(layout, 'env.out>amp.mod');
  assert.equal(cut.muted, true);
  assert.equal(cut.state, 'is-muted');
  assert.ok(cut.classes.includes('is-muted'));
  assert.ok(!cut.classes.includes('is-lit'));
  assert.match(cut.title, /broken at the block cut/);
  assert.equal(layout.stats.muted, 1);
  assert.equal(layout.stats.lit, 5);
  // The cut mark sits at the midpoint of the routed run.
  assert.ok(Number.isFinite(cut.mid.x) && Number.isFinite(cut.mid.y));
  assert.equal(typeof cut.mid.horizontal, 'boolean');
  assert.ok(cut.mid.x > Math.min(cut.fromPoint.x, cut.toPoint.x));
  assert.ok(cut.mid.x < Math.max(cut.fromPoint.x, cut.toPoint.x));

  // Mute wins over playing but not over nothing else: the rest still run.
  assert.equal(byId(layout, 'osc.out>filter.in').state, 'is-lit');
});

test('computePatchLayout attaches performer presence tags to highlighted stations', () => {
  const asMap = computePatchLayout({ cables: BASE, highlights: { modules: { osc: 'Mira', filter: 'Dev' } } });
  assert.equal(modById(asMap, 'osc').highlight.label, 'Mira');
  assert.equal(modById(asMap, 'filter').highlight.label, 'Dev');
  assert.equal(modById(asMap, 'amp').highlight, null);
  assert.equal(asMap.highlights.length, 2);

  const asArray = computePatchLayout({ cables: BASE, highlights: { modules: [{ id: 'amp', label: 'Player 2' }, 'out'] } });
  assert.equal(modById(asArray, 'amp').highlight.label, 'Player 2');
  assert.equal(modById(asArray, 'out').highlight.label, null, 'a bare id highlights with no caption');
  assert.equal(modById(asArray, 'osc').highlight, null);

  // Unknown station ids are ignored rather than throwing.
  const bogus = computePatchLayout({ cables: BASE, highlights: { modules: { nope: 'Ghost' } } });
  assert.equal(bogus.highlights.length, 0);
});

test('computePatchLayout traces one path and recedes the rest', () => {
  const layout = computePatchLayout({ cables: BASE, playing: true, traced: ['osc.out>filter.in'] });
  const traced = byId(layout, 'osc.out>filter.in');
  assert.ok(traced.classes.includes('is-traced'));
  assert.ok(!traced.classes.includes('is-receded'));
  const other = byId(layout, 'seq.gate>env.gate');
  assert.ok(other.classes.includes('is-receded'));

  // Tracing by station id emphasises everything touching that station.
  const byStation = computePatchLayout({ cables: BASE, playing: true, traced: 'amp' });
  assert.ok(byId(byStation, 'filter.out>amp.in').classes.includes('is-traced'));
  assert.ok(byId(byStation, 'amp.out>out.in').classes.includes('is-traced'));
  assert.ok(byId(byStation, 'seq.pitch>osc.pitch').classes.includes('is-receded'));
});

test('computePatchLayout gives parallel cables separate lanes in the corridor', () => {
  const layout = computePatchLayout({
    cables: [
      ...FX_BASE,
      'seq.acc>filter.mod',
      'lfo.out>osc.mod',
      'lfo.out>fx.mod',
    ],
    playing: true,
  });
  assert.equal(layout.stats.cableCount, 10, 'a ten-cable patch still reads cleanly');

  const corridor = layout.cables.filter(c => !c.direct && !c.vertical);
  assert.ok(corridor.length >= 6);

  // No two cables sharing a lane may overlap horizontally.
  const groups = new Map();
  for (const c of corridor) {
    const key = `${c.backward ? 'under' : 'main'}:${c.laneY}`;
    const span = {
      id: c.id,
      lo: Math.min(c.fromPoint.x, c.toPoint.x),
      hi: Math.max(c.fromPoint.x, c.toPoint.x),
    };
    const list = groups.get(key) || [];
    for (const other of list) {
      const overlap = span.lo < other.hi && other.lo < span.hi;
      assert.ok(!overlap, `${span.id} and ${other.id} collide on lane ${key}`);
    }
    list.push(span);
    groups.set(key, list);
  }

  // Lanes stay inside the interlocking corridor, clear of both station rows.
  const { BOARD } = TRACK_GEOMETRY;
  for (const c of corridor.filter(c => !c.backward)) {
    assert.ok(c.laneY >= BOARD.laneTop, `${c.id} lane is below the control row`);
    assert.ok(c.laneY < BOARD.audioTop, `${c.id} lane is above the audio row`);
  }
  for (const c of corridor.filter(c => c.backward)) {
    assert.ok(BOARD.returnLanes.includes(c.laneY), `${c.id} uses a declared return lane`);
    assert.ok(c.laneY > BOARD.audioTop + BOARD.boxH, `${c.id} passes under the audio row`);
  }
  for (const c of layout.cables) assertCleanPath(c.path, c.id);
});

test('computePatchLayout never draws a cable through a station box', () => {
  for (const cables of [BASE, FX_BASE, [...FX_BASE, 'seq.acc>filter.mod', 'lfo.out>osc.mod', 'lfo.out>fx.mod']]) {
    const layout = computePatchLayout({ cables, playing: true });
    const boxes = layout.modules.map(m => ({ id: m.id, x: m.x, y: m.y, w: m.w, h: m.h }));
    for (const c of layout.cables) {
      for (const { a, b } of pathSegments(c.path)) {
        for (const box of boxes) {
          // The cable's own endpoints legitimately sit on their station edge.
          if (box.id === c.fromMod || box.id === c.toMod) continue;
          assert.ok(
            !segmentEntersBox(a, b, box),
            `${c.id} runs through station ${box.id} on segment (${a.x},${a.y})->(${b.x},${b.y})`,
          );
        }
      }
    }
  }
});

test('computePatchLayout is pure and deterministic', () => {
  const state = { cables: [...FX_BASE, 'seq.acc>filter.mod'], playing: true, highlights: { modules: { osc: 'Mira' } } };
  const frozen = JSON.stringify(state);
  const a = computePatchLayout(state);
  const b = computePatchLayout(state);
  assert.equal(JSON.stringify(state), frozen, 'the input state is not mutated');
  assert.deepEqual(a.cables.map(c => [c.id, c.path, c.lane, c.state]), b.cables.map(c => [c.id, c.path, c.lane, c.state]));

  // Input order must not change the drawing.
  const shuffled = computePatchLayout({ ...state, cables: [...state.cables].reverse() });
  assert.deepEqual(
    [...a.cables].map(c => c.id).sort(),
    [...shuffled.cables].map(c => c.id).sort(),
  );
  for (const c of a.cables) {
    assert.equal(byId(shuffled, c.id).path, c.path, `${c.id} routes identically regardless of input order`);
  }
});

test('computePatchLayout survives an empty, absent or malformed state', () => {
  for (const state of [undefined, {}, null, { cables: null }, { cables: 'nope' }, { cables: [null, '', 'junk', 7] }]) {
    const layout = computePatchLayout(state);
    assert.equal(layout.modules.length, 8);
    assert.equal(layout.cables.length, 0);
    assert.equal(layout.stats.cableCount, 0);
    assert.equal(Object.keys(layout.ports).length, Object.keys(TRACK_PORTS).length);
    for (const p of Object.values(layout.ports)) assert.equal(p.state, 'is-open');
  }
});

test('computePatchLayout de-duplicates a cable that is both plugged and previewed', () => {
  const layout = computePatchLayout({
    cables: ['lfo.out>filter.mod', { id: 'lfo.out>filter.mod', temp: true }],
    playing: true,
  });
  assert.equal(layout.stats.cableCount, 1);
  assert.equal(byId(layout, 'lfo.out>filter.mod').state, 'is-lit', 'a plugged cable is not demoted to a preview');
});

/* -------------------------------------------------------------------------- *
 * computeJunctionLayout
 * -------------------------------------------------------------------------- */

const yardBlock = (layout, letter) => layout.blocks.find(b => b.letter === letter);

function assertYardPathsClean(layout) {
  for (const b of layout.blocks) {
    assertCleanPath(b.entryPath, `block ${b.letter} entry blade`);
    assertCleanPath(b.exitPath, `block ${b.letter} exit blade`);
  }
  assertCleanPath(layout.fillSiding.path, 'fill siding');
  if (layout.queuedRoute) assertCleanPath(layout.queuedRoute.path, 'queued route');
}

test('computeJunctionLayout draws a four-block yard on a 720 x 210 board', () => {
  const layout = computeJunctionLayout({});
  assert.equal(layout.width, 720);
  assert.equal(layout.height, 210);
  assert.deepEqual(layout.patterns, ['A', 'B', 'C', 'D']);
  assert.deepEqual(JUNCTION_PATTERNS, ['A', 'B', 'C', 'D']);
  assert.equal(layout.blocks.length, 4);
  assert.match(layout.caption, /BLOCK SECTION/);

  // Four parallel block tracks between a shared entry and exit trunk.
  const ys = layout.blocks.map(b => b.y);
  assert.equal(new Set(ys).size, 4, 'each block has its own track');
  assert.deepEqual([...ys].sort((a, b) => a - b), ys, 'A to D run top to bottom');
  for (const b of layout.blocks) {
    assert.equal(b.rail.x1, layout.blocks[0].rail.x1, 'block tracks are parallel');
    assert.equal(b.rail.x2, layout.blocks[0].rail.x2);
    assert.ok(b.rail.x2 > b.rail.x1);
  }
  assert.ok(layout.trunk.entry.x2 <= layout.blocks[0].rail.x1, 'the entry trunk stops at the throat');
  assert.ok(layout.trunk.exit.x1 >= layout.blocks[0].rail.x2, 'the exit trunk starts past the blocks');
  assert.ok(layout.trunk.exit.x2 <= layout.width);
  assertYardPathsClean(layout);
});

test('computeJunctionLayout fans the throat out at exactly 45 degrees', () => {
  const layout = computeJunctionLayout({});
  for (const b of layout.blocks) {
    const diag = pathSegments(b.entryPath).find(s => Math.abs(s.b.x - s.a.x) > 1e-6 && Math.abs(s.b.y - s.a.y) > 1e-6);
    assert.ok(diag, `block ${b.letter} has a turnout blade`);
    assert.ok(
      Math.abs(Math.abs(diag.b.x - diag.a.x) - Math.abs(diag.b.y - diag.a.y)) < 1e-6,
      `block ${b.letter} blade is a true 45 degree turnout`,
    );
    assert.deepEqual(pathPoints(b.entryPath).at(-1), { x: b.rail.x1, y: b.y }, 'the blade lands on the block track');
    assert.deepEqual(pathPoints(b.exitPath)[0], { x: b.rail.x2, y: b.y }, 'the exit blade leaves the block track');
    assert.equal(pathPoints(b.exitPath).at(-1).y, layout.trunk.exit.y, 'it re-converges onto the exit trunk');
  }
});

test('computeJunctionLayout reads idle with every signal out', () => {
  const layout = computeJunctionLayout({});
  assert.equal(layout.playing, false);
  assert.equal(layout.step, -1);
  assert.equal(layout.progress, 0);
  assert.equal(layout.queued, null);
  assert.equal(layout.queuedRoute, null);
  assert.equal(layout.editing, null);
  assert.equal(layout.fill, false);
  assert.equal(layout.fillSiding.active, false);
  assert.equal(layout.fillSiding.lamp.lit, false);
  assert.equal(layout.actor, null);

  // Block A is selected by default; B, C and D are idle muted rails.
  assert.equal(yardBlock(layout, 'A').state, 'selected');
  assert.equal(yardBlock(layout, 'A').tag, 'SELECTED');
  assert.equal(yardBlock(layout, 'A').lit, false, 'selected but not running means the lamp stays dim');
  for (const letter of ['B', 'C', 'D']) {
    const b = yardBlock(layout, letter);
    assert.equal(b.state, 'idle');
    assert.equal(b.tag, 'IDLE');
    assert.equal(b.lamp.lit, false);
    assert.equal(b.occupancy, null);
  }
  assert.equal(layout.beats.cells.filter(c => c.now).length, 0, 'nothing is occupied while stopped');
});

test('computeJunctionLayout lights block A with live occupancy while playing', () => {
  const layout = computeJunctionLayout({ current: 0, playing: true, step: 7 });
  const a = yardBlock(layout, 'A');
  assert.equal(a.state, 'playing');
  assert.equal(a.tag, 'PLAYING');
  assert.equal(a.current, true);
  assert.equal(a.lit, true);
  assert.equal(a.lamp.lit, true, 'the signal aspect glows');
  assert.equal(a.aspect, TRACK_ASPECTS.time, 'the main route illuminates in Student Lab amber');
  assert.ok(a.occupancy, 'the running block carries an occupancy bar');
  assert.equal(a.occupancy.progress, 8 / 16);
  assert.ok(a.occupancy.w > 0 && a.occupancy.w <= a.occupancy.full);
  for (const letter of ['B', 'C', 'D']) {
    assert.equal(yardBlock(layout, letter).state, 'idle');
    assert.equal(yardBlock(layout, letter).occupancy, null);
  }

  // The 16-beat milepost band tracks the playhead.
  assert.equal(layout.beats.count, 16);
  assert.equal(layout.beats.cells.length, 16);
  assert.equal(layout.step, 7);
  const now = layout.beats.cells.filter(c => c.now);
  assert.equal(now.length, 1);
  assert.equal(now[0].beat, 8);
  assert.equal(layout.beats.cells.filter(c => c.passed).length, 7);
  assert.deepEqual(layout.beats.mileposts.map(m => m.beat), [1, 5, 9, 13], 'four-beat mileposts');
  for (const mp of layout.beats.mileposts) assert.ok(Number.isFinite(mp.x));
  assert.deepEqual(layout.beats.cells.filter(c => c.milepost).map(c => c.beat), [1, 5, 9, 13]);
  // Cells tile the band exactly, left to right, with no gaps.
  const cells = layout.beats.cells;
  assert.equal(cells[0].x, layout.beats.x1);
  assert.ok(Math.abs(cells.at(-1).x + cells.at(-1).w - layout.beats.x2) < 1e-6);
});

test('computeJunctionLayout pre-lines a dashed turnout into the queued block', () => {
  const layout = computeJunctionLayout({ current: 0, queued: 1, playing: true, step: 14 });
  assert.equal(layout.queued, 1);
  assert.ok(layout.queuedRoute, 'a route is set up for the next bar');
  assert.equal(layout.queuedRoute.idx, 1);
  assert.equal(layout.queuedRoute.letter, 'B');
  assert.equal(layout.queuedRoute.label, 'NEXT BAR');
  assertCleanPath(layout.queuedRoute.path, 'queued route');
  assert.equal(
    layout.queuedRoute.path,
    yardBlock(layout, 'B').entryPath,
    'the pre-lined route follows block B\'s own turnout blade',
  );

  assert.equal(yardBlock(layout, 'B').state, 'queued');
  assert.equal(yardBlock(layout, 'B').tag, 'NEXT BAR');
  assert.equal(yardBlock(layout, 'B').queued, true);
  // The current block keeps running out its bar.
  assert.equal(yardBlock(layout, 'A').state, 'playing');
  assert.ok(yardBlock(layout, 'A').occupancy.w > 0);

  // Queueing the block that is already playing is not a pending route.
  const same = computeJunctionLayout({ current: 2, queued: 2, playing: true, step: 0 });
  assert.equal(same.queued, null);
  assert.equal(same.queuedRoute, null);
  assert.equal(yardBlock(same, 'C').state, 'playing');
});

test('computeJunctionLayout illuminates the beat-4 fill siding in coral', () => {
  const off = computeJunctionLayout({ current: 0, playing: true, step: 13, fill: false });
  assert.equal(off.fillSiding.active, false);
  assert.equal(off.beats.cells.filter(c => c.fill).length, 0);

  const on = computeJunctionLayout({ current: 0, playing: true, step: 13, fill: true });
  assert.equal(on.fill, true);
  assert.equal(on.fillSiding.active, true);
  assert.equal(on.fillSiding.lamp.lit, true);
  assert.equal(on.fillSiding.aspect, TRACK_ASPECTS.sound, 'the fill turnout is coral, not amber');
  assert.match(on.fillSiding.label, /FILL/);
  assert.match(on.fillSiding.label, /BEAT 4/);

  // The siding runs clear of all four block tracks.
  const lowest = Math.max(...on.blocks.map(b => b.y));
  assert.ok(on.fillSiding.y > lowest, 'the siding sits below block D');
  assertCleanPath(on.fillSiding.path, 'fill siding');
  assertCleanPath(on.fillSiding.takeoffPath, 'fill takeoff');
  assertCleanPath(on.fillSiding.joinPath, 'fill rejoin');
  assert.equal(pathPoints(on.fillSiding.path)[0].y, on.trunk.entry.y, 'it takes off from the entry trunk');
  assert.equal(pathPoints(on.fillSiding.path).at(-1).y, on.trunk.exit.y, 'it rejoins the exit trunk');

  // Beat 4 of the bar — the last four sixteenths — is marked on the band.
  assert.deepEqual(on.beats.cells.filter(c => c.fill).map(c => c.beat), [13, 14, 15, 16]);
});

test('computeJunctionLayout rings an edited block without stealing the route', () => {
  const layout = computeJunctionLayout({ current: 0, playing: true, step: 3, editing: 2 });
  const c = yardBlock(layout, 'C');
  assert.equal(layout.editing, 2);
  assert.equal(c.state, 'editing');
  assert.equal(c.tag, 'EDITING');
  assert.equal(c.editing, true);
  assert.ok(c.marker, 'an edited block carries a hollow ring marker');
  assert.ok(Number.isFinite(c.marker.x) && Number.isFinite(c.marker.y) && c.marker.r > 0);
  assert.equal(c.marker.y, c.y);
  assert.equal(c.occupancy, null, 'editing does not occupy the block');
  assert.equal(c.lamp.lit, false);

  // The running block is untouched.
  assert.equal(yardBlock(layout, 'A').state, 'playing');
  assert.equal(yardBlock(layout, 'B').marker, null);

  // Editing the block that is already playing is not a separate state.
  const same = computeJunctionLayout({ current: 2, playing: true, editing: 2, step: 1 });
  assert.equal(same.editing, null);
  assert.equal(yardBlock(same, 'C').state, 'playing');
  assert.equal(yardBlock(same, 'C').marker, null);
});

test('computeJunctionLayout resolves overlapping block states by precedence', () => {
  // Playing beats queued beats editing; current always wins its own row.
  const layout = computeJunctionLayout({ current: 1, queued: 2, editing: 2, playing: true, step: 5 });
  assert.equal(yardBlock(layout, 'B').state, 'playing');
  assert.equal(yardBlock(layout, 'C').state, 'queued', 'a block both queued and edited reads as the next bar');
  assert.equal(yardBlock(layout, 'C').tag, 'NEXT BAR');
  assert.equal(yardBlock(layout, 'D').state, 'idle');
  assert.equal(yardBlock(layout, 'A').state, 'idle');
});

test('computeJunctionLayout tags performer presence on the active junction', () => {
  const asString = computeJunctionLayout({ current: 1, playing: true, step: 2, actor: 'Mira' });
  assert.ok(asString.actor);
  assert.equal(asString.actor.label, 'Mira');
  assert.equal(asString.actor.idx, 1);
  const runningRow = yardBlock(asString, 'B').y;
  assert.ok(
    asString.actor.y < runningRow && runningRow - asString.actor.y < 24,
    'the pill sits just above the running junction, clear of its occupancy bar',
  );
  assert.ok(asString.actor.y > 0, 'the pill stays on the board');
  assert.ok(Number.isFinite(asString.actor.x));

  const asObject = computeJunctionLayout({ current: 0, playing: true, actor: { label: 'Player 2' } });
  assert.equal(asObject.actor.label, 'Player 2');

  for (const actor of [undefined, null, '', false, {}, { label: '' }]) {
    assert.equal(computeJunctionLayout({ actor }).actor, null, `no pill for ${JSON.stringify(actor)}`);
  }
});

test('computeJunctionLayout clamps and normalises hostile input', () => {
  const wild = computeJunctionLayout({ current: 99, queued: -5, editing: 3.7, step: 41, playing: true, fill: 'yes' });
  assert.ok(wild.current >= 0 && wild.current <= 3);
  assert.ok(wild.queued === null || (wild.queued >= 0 && wild.queued <= 3));
  assert.ok(wild.step >= 0 && wild.step < 16);
  assert.equal(wild.fill, true);
  assert.equal(wild.blocks.length, 4);
  assertYardPathsClean(wild);

  for (const state of [undefined, null, 'nope', 7, [], { current: 'A', queued: 'B', step: 'x' }]) {
    const layout = computeJunctionLayout(state);
    assert.equal(layout.blocks.length, 4);
    assert.equal(layout.current, 0);
    assert.equal(layout.queued, null);
    assert.equal(layout.step, -1);
    for (const v of [layout.width, layout.height, layout.progress]) assert.ok(Number.isFinite(v));
    assertYardPathsClean(layout);
  }

  // A negative step while playing still lands inside the bar.
  const negative = computeJunctionLayout({ playing: true, step: -3 });
  assert.ok(negative.step >= 0 && negative.step < 16, `wrapped step was ${negative.step}`);
});

test('computeJunctionLayout is pure and deterministic', () => {
  const state = { current: 1, queued: 3, editing: 2, playing: true, step: 9, fill: true, actor: 'Dev' };
  const frozen = JSON.stringify(state);
  const a = computeJunctionLayout(state);
  const b = computeJunctionLayout(state);
  assert.equal(JSON.stringify(state), frozen, 'the input state is not mutated');
  assert.deepEqual(
    a.blocks.map(x => [x.letter, x.state, x.entryPath, x.exitPath]),
    b.blocks.map(x => [x.letter, x.state, x.entryPath, x.exitPath]),
  );
  assert.equal(a.queuedRoute.path, b.queuedRoute.path);
  assert.deepEqual(a.beats.cells, b.beats.cells);
});

test('every geometric value in both layout models is finite', () => {
  const walk = (value, path) => {
    if (typeof value === 'number') {
      assert.ok(Number.isFinite(value), `${path} is not finite (${value})`);
    } else if (typeof value === 'string') {
      assert.ok(!/NaN|Infinity/.test(value), `${path} contains a non-finite token: ${value}`);
    } else if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, `${path}[${i}]`));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) if (typeof v !== 'function') walk(v, `${path}.${k}`);
    }
  };
  walk(computePatchLayout({ cables: [...FX_BASE, 'seq.acc>filter.mod', 'lfo.out>osc.mod'], playing: true }), 'patch');
  walk(computeJunctionLayout({ current: 2, queued: 0, editing: 1, playing: true, step: 15, fill: true, actor: 'Mira' }), 'junction');
});
