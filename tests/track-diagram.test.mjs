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
  computeSignalTrace,
  computeCompactJunctionLayout,
  normalizeMusic,
  createPatchMotion,
  createJunctionMotion,
  MUSIC_PAD_COUNT,
  TRACK_DIAGRAM_CSS,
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


/* -------------------------------------------------------------------------- *
 * Signal-graph tracer — Trace-the-Signal
 * -------------------------------------------------------------------------- */

test('computeSignalTrace follows the default patch both ways from the Oscillator', () => {
  const t = computeSignalTrace('osc', BASE);
  assert.equal(t.root, 'osc');
  assert.deepEqual(t.upstream, ['seq']);
  assert.deepEqual(t.downstream, ['filter', 'amp', 'out']);
  assert.deepEqual(t.modules, ['seq', 'osc', 'filter', 'amp', 'out']);
  assert.equal(t.summary, 'Sequencer → Oscillator → Filter → Amp → Out');
  // Only the cables on the traced route, nothing from the envelope branch.
  assert.deepEqual(t.cables, [
    'seq.pitch>osc.pitch',
    'osc.out>filter.in',
    'filter.out>amp.in',
    'amp.out>out.in',
  ]);
  assert.ok(!t.cables.includes('seq.gate>env.gate'));
  assert.ok(!t.modules.includes('env'));
  assert.ok(!t.modules.includes('lfo'));
});

test('computeSignalTrace reads the Envelope as a control branch into the Amp', () => {
  const t = computeSignalTrace('env', BASE);
  assert.deepEqual(t.upstream, ['seq']);
  assert.deepEqual(t.downstream, ['amp', 'out']);
  assert.equal(t.summary, 'Sequencer → Envelope → Amp → Out');
  assert.deepEqual(t.cables, ['seq.gate>env.gate', 'env.out>amp.mod', 'amp.out>out.in']);
});

test('computeSignalTrace walks purely downstream from the Sequencer', () => {
  const t = computeSignalTrace('seq', BASE);
  assert.deepEqual(t.upstream, []);
  assert.deepEqual(t.downstream, ['env', 'osc', 'filter', 'amp', 'out']);
  assert.equal(t.modules[0], 'seq');
  assert.equal(t.cables.length, BASE.length, 'the whole patch hangs off the clock');
});

test('computeSignalTrace walks purely upstream from the Out station', () => {
  const t = computeSignalTrace('out', BASE);
  assert.deepEqual(t.downstream, []);
  assert.equal(t.modules[t.modules.length - 1], 'out');
  // Furthest upstream reads first, so the summary runs in causal order.
  assert.equal(t.upstream[0], 'seq');
  assert.equal(t.upstream[t.upstream.length - 1], 'amp');
  assert.equal(t.cables.length, BASE.length);
});

test('computeSignalTrace picks up the Accent route to the Filter Sweep', () => {
  const t = computeSignalTrace('filter', [...BASE, 'seq.acc>filter.mod']);
  assert.ok(t.upstream.includes('seq'), 'the Accent cable makes the Sequencer upstream of the Filter');
  assert.ok(t.upstream.includes('osc'));
  assert.ok(t.cables.includes('seq.acc>filter.mod'));
  assert.deepEqual(t.downstream, ['amp', 'out']);

  // Traced from the Sequencer, the Accent spur reaches the Filter in one hop.
  const fromSeq = computeSignalTrace('seq', [...BASE, 'seq.acc>filter.mod']);
  assert.ok(fromSeq.cables.includes('seq.acc>filter.mod'));
});

test('computeSignalTrace survives a feedback patch without spinning', () => {
  const fed = [...BASE, 'osc.out>osc.mod', 'filter.out>osc.mod'];
  const t = computeSignalTrace('osc', fed);
  // The self-patch and the filter return are both reported...
  assert.ok(t.cables.includes('osc.out>osc.mod'));
  assert.ok(t.cables.includes('filter.out>osc.mod'));
  // ...and no station is ever listed twice.
  assert.equal(new Set(t.modules).size, t.modules.length);
  assert.equal(new Set(t.cables).size, t.cables.length);
  // The Filter genuinely sits on both sides of a feedback loop.
  assert.ok(t.upstream.includes('filter'));
  assert.ok(t.downstream.includes('filter'));
  assert.ok(!t.modules.includes('lfo'));

  // Every reachable root terminates on the same looped patch.
  for (const m of TRACK_MODULES) {
    const walked = computeSignalTrace(m.id, fed);
    assert.equal(walked.root, m.id);
    assert.ok(walked.modules.includes(m.id));
  }
});

test('computeSignalTrace treats a muted cable as a cut block and skips it', () => {
  const cables = BASE.map(c => (c === 'osc.out>filter.in' ? { id: c, muted: true } : c));
  const t = computeSignalTrace('osc', cables);
  assert.deepEqual(t.upstream, ['seq']);
  assert.deepEqual(t.downstream, [], 'no signal leaves the Oscillator through a cut block');
  assert.ok(!t.cables.includes('osc.out>filter.in'));
  assert.equal(t.summary, 'Sequencer → Oscillator');

  // Downstream of the cut, the Filter is only fed when the block is restored.
  assert.ok(!computeSignalTrace('filter', cables).upstream.includes('osc'));
  assert.ok(computeSignalTrace('filter', BASE).upstream.includes('osc'));
});

test('computeSignalTrace reports an unpatched station as isolated', () => {
  const t = computeSignalTrace('lfo', BASE);
  assert.deepEqual(t, {
    root: 'lfo',
    modules: ['lfo'],
    upstream: [],
    downstream: [],
    cables: [],
    summary: 'LFO',
  });
});

test('computeSignalTrace handles an unknown root and malformed cables gracefully', () => {
  const empty = { root: null, modules: [], upstream: [], downstream: [], cables: [], summary: '' };
  assert.deepEqual(computeSignalTrace('nope', BASE), empty);
  assert.deepEqual(computeSignalTrace(undefined), empty);
  assert.deepEqual(computeSignalTrace(null, BASE), empty);
  assert.deepEqual(computeSignalTrace(42, BASE), empty);

  const junk = computeSignalTrace('osc', [null, 7, {}, 'nonsense', 'osc.nope>filter.in', 'seq.pitch>osc.pitch']);
  assert.deepEqual(junk.upstream, ['seq']);
  assert.deepEqual(junk.cables, ['seq.pitch>osc.pitch']);
  assert.deepEqual(computeSignalTrace('osc', 'not-an-array').modules, ['osc']);
});

test('computeSignalTrace is pure and deterministic', () => {
  const cables = [...FX_BASE, 'lfo.out>osc.mod', 'seq.acc>filter.mod'];
  const frozen = JSON.stringify(cables);
  const a = computeSignalTrace('filter', cables);
  const b = computeSignalTrace('filter', cables);
  assert.deepEqual(a, b);
  assert.notEqual(a, b, 'a fresh object every call');
  assert.equal(JSON.stringify(cables), frozen, 'the input list is never mutated');
  // Shuffling the input never changes the answer.
  assert.deepEqual(computeSignalTrace('filter', [...cables].reverse()), a);
});

/* -------------------------------------------------------------------------- *
 * Trace dimming inside the patch layout
 * -------------------------------------------------------------------------- */

test('computePatchLayout dims unrelated lines AND stations for highlights.cables', () => {
  const trace = computeSignalTrace('osc', BASE);
  const layout = computePatchLayout({
    cables: BASE,
    playing: true,
    highlights: { cables: trace.cables, traceRoot: 'osc' },
  });

  // Traced lines stay bright.
  for (const id of trace.cables) {
    const cable = byId(layout, id);
    assert.ok(cable.classes.includes('is-traced'), `${id} should be traced`);
    assert.ok(!cable.classes.includes('is-receded'), `${id} should not be receded`);
  }
  // Everything off the route is pushed back.
  const off = byId(layout, 'seq.gate>env.gate');
  assert.ok(off.classes.includes('is-receded'));
  assert.ok(!off.classes.includes('is-traced'));

  // Stations recede too, so the Stage projector mirrors the Mac.
  for (const id of trace.modules) {
    const m = modById(layout, id);
    assert.equal(m.traced, true, `${id} station should be traced`);
    assert.equal(m.receded, false);
    assert.ok(m.classes.includes('is-traced'));
    assert.ok(!m.classes.includes('is-receded'));
  }
  for (const id of ['env', 'lfo', 'fx']) {
    const m = modById(layout, id);
    assert.equal(m.traced, false, `${id} station should not be traced`);
    assert.equal(m.receded, true, `${id} station should be receded`);
    assert.ok(m.classes.includes('is-receded'));
  }

  assert.equal(layout.trace.root, 'osc');
  assert.equal(layout.trace.active, true);
  assert.deepEqual(layout.trace.modules, ['seq', 'osc', 'filter', 'amp', 'out']);
  assert.deepEqual([...layout.trace.cables].sort(), [...trace.cables].sort());
  assert.equal(layout.stats.traced, trace.cables.length);
  assert.equal(layout.stats.tracedModules, trace.modules.length);
});

test('computePatchLayout accepts highlights.cables as a Set with no modules', () => {
  const layout = computePatchLayout({
    cables: BASE,
    highlights: { cables: new Set(['osc.out>filter.in']), modules: [] },
  });
  assert.ok(byId(layout, 'osc.out>filter.in').classes.includes('is-traced'));
  assert.ok(byId(layout, 'amp.out>out.in').classes.includes('is-receded'));
  assert.equal(modById(layout, 'osc').traced, true);
  assert.equal(modById(layout, 'filter').traced, true);
  assert.equal(modById(layout, 'amp').receded, true);
  assert.deepEqual(layout.highlights, [], 'an empty module list adds no presence tags');
  assert.equal(layout.trace.root, null);
});

test('computePatchLayout leaves everything bright when no trace is held', () => {
  const layout = computePatchLayout({ cables: BASE, playing: true, highlights: { cables: [] } });
  assert.equal(layout.trace.active, false);
  for (const cable of layout.cables) {
    assert.ok(!cable.classes.includes('is-receded'), `${cable.id} should not be receded`);
    assert.ok(!cable.classes.includes('is-traced'));
  }
  for (const m of layout.modules) {
    assert.equal(m.traced, false);
    assert.equal(m.receded, false);
  }
  assert.equal(layout.stats.tracedModules, 0);
  assert.equal(layout.stats.recededModules, 0);
});

test('computePatchLayout still reads highlights.modules as performer presence', () => {
  const layout = computePatchLayout({
    cables: BASE,
    highlights: { modules: { osc: 'Mira' }, cables: ['osc.out>filter.in'] },
  });
  const osc = modById(layout, 'osc');
  assert.equal(osc.highlight.label, 'Mira');
  assert.ok(osc.classes.includes('is-highlit'));
  assert.ok(osc.classes.includes('is-traced'));
  // The bare legacy form keeps working untouched.
  const legacy = computePatchLayout({ cables: BASE, highlights: { osc: 'Mira' } });
  assert.equal(modById(legacy, 'osc').highlight.label, 'Mira');
  assert.equal(legacy.trace.active, false);
});

/* -------------------------------------------------------------------------- *
 * Compact block-signal junction strip
 * -------------------------------------------------------------------------- */

const cjBlock = (layout, letter) => layout.blocks.find(b => b.letter === letter);

test('computeCompactJunctionLayout reads idle on a 420 x 40 mimic strip', () => {
  const l = computeCompactJunctionLayout();
  assert.equal(l.width, 420);
  assert.equal(l.height, 40);
  assert.equal(l.viewBox, '0 0 420 40');
  assert.deepEqual(l.patterns, ['A', 'B', 'C', 'D']);
  assert.equal(l.blocks.length, 4);
  assert.equal(l.playing, false);
  assert.equal(l.mode, 'loop');
  assert.equal(l.current, 0);
  assert.equal(l.queued, null);
  assert.equal(l.queuedRoute, null);
  assert.equal(l.editingSeparate, false);
  assert.equal(l.fill, false);
  assert.equal(l.fillSiding.active, false);
  assert.equal(l.step, -1);
  assert.equal(l.beat, -1);
  assert.equal(l.progress, 0);
  assert.equal(l.status.line1, 'STOP A');
  assert.equal(l.status.line2, '');

  // One continuous horizontal main rail with four evenly spaced stations on it.
  assert.ok(l.rail.x2 > l.rail.x1);
  const centres = l.blocks.map(b => b.cx);
  const gaps = centres.slice(1).map((c, i) => c - centres[i]);
  assert.ok(gaps.every(g => Math.abs(g - gaps[0]) < 1e-9), `stations unevenly spaced: ${centres}`);
  for (const b of l.blocks) {
    assert.equal(b.plate.y + b.plate.h / 2, l.rail.y, 'the block capsule straddles the main rail');
    assert.equal(b.lamp.y, l.rail.y);
    assert.equal(b.state, b.idx === 0 ? 'selected' : 'idle');
    assert.equal(b.progressBar, null);
    assert.equal(b.editRing, null);
    assertCleanPath(b.spurUp, `block ${b.letter} up spur`);
    assertCleanPath(b.spurDown, `block ${b.letter} down spur`);
  }
  assertCleanPath(l.fillSiding.path, 'fill siding');
});

test('computeCompactJunctionLayout illuminates the playing block with a 4-beat bar', () => {
  const l = computeCompactJunctionLayout({ playing: true, current: 0, step: 5 });
  const a = cjBlock(l, 'A');
  assert.equal(a.state, 'playing');
  assert.equal(a.lit, true);
  assert.equal(a.lamp.lit, true);
  assert.equal(a.aspect, TRACK_ASPECTS.time);
  assert.equal(a.aspect, 'var(--time, #F4C83B)', 'the playing block is amber');
  assert.equal(l.status.line1, 'PLAY A');

  // Beat 2 of 4 (steps 4-7) is live, beat 1 has passed.
  assert.equal(l.beat, 1);
  assert.deepEqual(a.beatCells.map(c => c.now), [false, true, false, false]);
  assert.deepEqual(a.beatCells.map(c => c.passed), [true, false, false, false]);

  // The progress bar runs along the base of the capsule only.
  assert.ok(a.progressBar);
  assert.equal(a.progressBar.x, a.plate.x);
  assert.ok(a.progressBar.y > a.plate.y + a.plate.h, 'the bar sits under the capsule');
  assert.equal(a.progressBar.full, a.plate.w);
  assert.ok(a.progressBar.w > 0 && a.progressBar.w <= a.progressBar.full);
  for (const b of l.blocks.slice(1)) assert.equal(b.progressBar, null);

  // Stopped, the capsule stays selected but the bar and the beats go out.
  const stopped = computeCompactJunctionLayout({ playing: false, current: 0, step: 5 });
  assert.equal(cjBlock(stopped, 'A').state, 'selected');
  assert.equal(cjBlock(stopped, 'A').progressBar, null);
  assert.deepEqual(cjBlock(stopped, 'A').beatCells.map(c => c.now), [false, false, false, false]);
  assert.equal(stopped.status.line1, 'STOP A');
});

test('computeCompactJunctionLayout pre-lines a dashed 45 degree turnout into the queued block', () => {
  const l = computeCompactJunctionLayout({ playing: true, current: 0, queued: 1, step: 2 });
  const route = l.queuedRoute;
  assert.ok(route, 'a queued block pre-lines a route');
  assert.equal(route.idx, 1);
  assert.equal(route.letter, 'B');
  assert.equal(route.from, 0);
  assert.equal(cjBlock(l, 'B').state, 'queued');
  assert.equal(l.status.line1, 'A → B');

  assertCleanPath(route.path, 'queued turnout');
  const pts = pathPoints(route.path);
  // It leaves the playing block's rail and lands on the queued block's rail,
  // by way of a turnout lane clear of the main rail.
  assert.equal(pts[0].y, l.rail.y);
  assert.equal(pts[pts.length - 1].y, l.rail.y);
  assert.ok(pts.some(pt => pt.y !== l.rail.y), 'the route visibly leaves the main rail');
  assert.equal(route.lane, pts[1].y);
  assert.ok(route.lane < l.rail.y, 'the turnout lane runs clear above the rail');
  assert.ok(pts[0].x >= cjBlock(l, 'A').plate.x);
  assert.ok(pts[pts.length - 1].x <= cjBlock(l, 'B').plate.x + cjBlock(l, 'B').plate.w);
  // At least one segment is a true 45 degree blade.
  const blades = pathSegments(route.path)
    .filter(sg => Math.abs(Math.abs(sg.b.x - sg.a.x) - Math.abs(sg.b.y - sg.a.y)) < 1e-9
      && Math.abs(sg.b.x - sg.a.x) > 0);
  assert.equal(blades.length, 2, 'one blade off the rail and one back on');

  // The NEXT tag rides above the lane, inside the strip.
  assert.equal(route.tag.text, 'NEXT');
  assert.ok(route.tag.y < route.lane);
  assert.ok(route.tag.y > 0 && route.tag.y < l.height);

  // A queue that points back at the playing block is no queue at all.
  const same = computeCompactJunctionLayout({ playing: true, current: 2, queued: 2 });
  assert.equal(same.queued, null);
  assert.equal(same.queuedRoute, null);
  assert.equal(same.status.line1, 'PLAY C');

  // Queuing backwards mirrors the blade.
  const back = computeCompactJunctionLayout({ playing: true, current: 3, queued: 0 });
  assert.equal(back.queuedRoute.dir, -1);
  assertCleanPath(back.queuedRoute.path, 'backward turnout');
  assert.equal(back.status.line1, 'D → A');
});

test('computeCompactJunctionLayout rings the edited block apart from the playing one', () => {
  const l = computeCompactJunctionLayout({ playing: true, current: 0, editing: 2, step: 0 });
  assert.equal(l.editing, 2);
  assert.equal(l.editingSeparate, true);
  assert.equal(l.status.line1, 'PLAY A');
  assert.equal(l.status.line2, 'EDIT C');
  assert.equal(l.status.text, 'PLAY A · EDIT C');

  const c = cjBlock(l, 'C');
  assert.equal(c.state, 'editing');
  assert.ok(c.editRing, 'the edited block wears a double ring');
  assert.equal(c.editRing.tag.text, 'EDIT');
  // A hollow double-ring frame: the outer ring strictly encloses the inner one,
  // which in turn encloses the capsule.
  const { outer, inner } = c.editRing;
  assert.ok(outer.x < inner.x && outer.y < inner.y);
  assert.ok(outer.x + outer.w > inner.x + inner.w);
  assert.ok(outer.y + outer.h > inner.y + inner.h);
  assert.ok(inner.x <= c.plate.x && inner.y <= c.plate.y);
  assert.ok(inner.x + inner.w >= c.plate.x + c.plate.w);
  assert.ok(outer.y >= 0 && outer.y + outer.h <= l.height, 'the ring stays inside the strip');

  // What is playing is never confused with what is being edited.
  assert.equal(cjBlock(l, 'A').state, 'playing');
  assert.equal(cjBlock(l, 'A').editing, false);
  assert.equal(cjBlock(l, 'C').current, false);
  assert.equal(cjBlock(l, 'C').progressBar, null);

  // Editing the playing block needs no ring at all.
  const together = computeCompactJunctionLayout({ playing: true, current: 1, editing: 1 });
  assert.equal(together.editingSeparate, false);
  assert.equal(together.status.line2, '');
  assert.ok(together.blocks.every(b => b.editRing === null));
  assert.equal(cjBlock(together, 'B').state, 'playing');

  // Playing A, queued B, editing C: all three read at once.
  const all3 = computeCompactJunctionLayout({ playing: true, current: 0, queued: 1, editing: 2 });
  assert.deepEqual(all3.blocks.map(b => b.state), ['playing', 'queued', 'editing', 'idle']);
  assert.equal(all3.status.text, 'A → B · EDIT C');
});

test('computeCompactJunctionLayout lights the beat-4 fill siding in coral', () => {
  const l = computeCompactJunctionLayout({ playing: true, current: 0, step: 12, fill: true });
  assert.equal(l.fill, true);
  assert.equal(l.beat, 3, 'step 12 is the fourth beat of the bar');
  assert.equal(l.fillSiding.active, true);
  assert.equal(l.fillSiding.label, 'FILL');
  assert.equal(l.fillSiding.aspect, TRACK_ASPECTS.sound);
  assert.equal(l.fillSiding.aspect, 'var(--sound, #FF6E50)');
  assert.equal(l.fillSiding.lamp.lit, true);
  assert.ok(l.fillSiding.y > l.rail.y, 'the fill spur hangs below the main rail');
  assert.ok(l.fillSiding.y < l.height);
  assertCleanPath(l.fillSiding.path, 'fill siding');
  assert.equal(l.status.line2, 'FILL');
  assert.deepEqual(cjBlock(l, 'A').beatCells.map(c => c.now), [false, false, false, true]);

  const off = computeCompactJunctionLayout({ playing: true, current: 0, step: 12 });
  assert.equal(off.fillSiding.active, false);
  assert.equal(off.fillSiding.lamp.lit, false);
  assert.equal(off.fillSiding.path, l.fillSiding.path, 'the siding is always drawn, only lit on demand');

  // An EDIT readout outranks the FILL readout; the siding still lights.
  const both = computeCompactJunctionLayout({ playing: true, current: 0, editing: 3, fill: true });
  assert.equal(both.status.line2, 'EDIT D');
  assert.equal(both.fillSiding.active, true);
});

test('computeCompactJunctionLayout clamps and normalises hostile input', () => {
  const l = computeCompactJunctionLayout({
    playing: 'yes', mode: 'nonsense', current: 99, queued: -4, editing: 7.5, step: -5, fill: 1,
  });
  assert.equal(l.playing, true);
  assert.equal(l.mode, 'loop');
  assert.equal(l.current, 3);
  assert.equal(l.queued, 0);
  assert.equal(l.editing, 3, 'a non-integer editing index falls back to the playing block');
  assert.equal(l.editingSeparate, false);
  assert.equal(l.step, 11, 'a negative step wraps into the 16-step bar');
  assert.equal(l.beat, 2);
  assert.equal(l.fill, true);
  assert.ok(l.progress > 0 && l.progress <= 1);

  // Strings, floats and nonsense never escape as indices or NaN.
  for (const hostile of [
    undefined, null, 'nope', 42, [],
    { current: '2', queued: '1', editing: null, step: 'x' },
    { current: NaN, queued: NaN, editing: NaN, step: NaN, playing: true },
    { current: 1.5, queued: 2.5, editing: -0.5 },
  ]) {
    const out = computeCompactJunctionLayout(hostile);
    assert.ok(Number.isInteger(out.current) && out.current >= 0 && out.current <= 3);
    assert.ok(out.queued === null || (Number.isInteger(out.queued) && out.queued >= 0 && out.queued <= 3));
    assert.ok(Number.isInteger(out.editing) && out.editing >= 0 && out.editing <= 3);
    assert.equal(out.blocks.length, 4);
    assert.equal(out.blocks.filter(b => b.current).length, 1, 'exactly one block plays');
    assert.ok(out.blocks.filter(b => b.queued).length <= 1);
    assert.ok(out.blocks.filter(b => b.editing).length <= 1);
    for (const b of out.blocks) {
      assertCleanPath(b.spurUp, `block ${b.letter} up spur`);
      assertCleanPath(b.spurDown, `block ${b.letter} down spur`);
    }
    if (out.queuedRoute) assertCleanPath(out.queuedRoute.path, 'queued turnout');
    assertCleanPath(out.fillSiding.path, 'fill siding');
  }

  // Song mode is carried through for the readout.
  assert.equal(computeCompactJunctionLayout({ mode: 'song' }).mode, 'song');
  assert.equal(computeCompactJunctionLayout({ mode: 'song', playing: true }).status.line2, 'SONG');
});

test('computeCompactJunctionLayout keeps the readout clear of the rail and is deterministic', () => {
  const state = { playing: true, current: 1, queued: 3, editing: 0, step: 9, fill: true };
  const a = computeCompactJunctionLayout(state);
  const b = computeCompactJunctionLayout(state);
  assert.deepEqual(a, b);
  assert.notEqual(a, b);
  assert.equal(JSON.stringify(state), JSON.stringify({
    playing: true, current: 1, queued: 3, editing: 0, step: 9, fill: true,
  }), 'the input state is never mutated');

  // The right-hand readout sits beyond the end of the main rail.
  assert.ok(a.divider.x >= a.rail.x2, 'the divider closes off the rail');
  assert.ok(a.status.x > a.divider.x);
  assert.ok(a.status.x < a.width);
  assert.ok(a.status.y1 < a.status.y2);
  assert.ok(a.status.y2 < a.height);
  // Nothing drawn on the rail reaches into the readout.
  for (const blk of a.blocks) {
    assert.ok(blk.plate.x + blk.plate.w < a.divider.x, `${blk.letter} capsule fouls the readout`);
    assert.ok(blk.hit.x + blk.hit.w <= a.divider.x, `${blk.letter} hit strip fouls the readout`);
    assert.ok(blk.hit.x >= 0 && blk.hit.y >= 0 && blk.hit.y + blk.hit.h <= a.height);
  }
  // The hit strips tile the rail without overlapping one another.
  const hits = a.blocks.map(blk => blk.hit).sort((p, q) => p.x - q.x);
  for (let i = 1; i < hits.length; i++) {
    assert.ok(hits[i].x >= hits[i - 1].x + hits[i - 1].w - 1e-9, 'adjacent hit strips overlap');
  }
});

test('every geometric value in the compact strip is finite', () => {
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
  for (let current = 0; current < 4; current++) {
    for (let queued = 0; queued < 4; queued++) {
      for (const step of [-1, 0, 7, 15]) {
        walk(
          computeCompactJunctionLayout({ playing: true, current, queued, editing: (current + 2) % 4, step, fill: true }),
          `strip(${current},${queued},${step})`,
        );
      }
    }
  }
  assert.equal(TRACK_GEOMETRY.CJ.width, 420);
  assert.equal(TRACK_GEOMETRY.CJ.height, 40);
});


/* -------------------------------------------------------------------------- *
 * Projector legibility (Stage View reads from the back of the classroom)
 * -------------------------------------------------------------------------- */

/** Pull `font-size:<n>px` out of the scoped stylesheet for one `.p2s-td` class. */
function labelSize(cls) {
  const re = new RegExp(`\\.p2s-td \\.${cls}\\{[^}]*?font-size:([0-9.]+)px`);
  const m = TRACK_DIAGRAM_CSS.match(re);
  assert.ok(m, `expected a font-size for .${cls} in the scoped stylesheet`);
  return Number(m[1]);
}

test('the scoped stylesheet sizes patch station labels for a projector', () => {
  // createPatchTrackDiagram: station codes, short codes and names.
  assert.ok(labelSize('td-mod-short') >= 17, 'station short code reads from the back of the room');
  assert.ok(labelSize('td-mod-code') >= 9, 'station number reads from the back of the room');
  assert.ok(labelSize('td-mod-name') >= 9, 'station name reads from the back of the room');
  assert.ok(labelSize('td-bus-label') >= 9, 'bus heads read from the back of the room');
  assert.ok(labelSize('td-port-cap') >= 7, 'jack captions read from the back of the room');
  assert.ok(labelSize('td-legend-label') >= 8, 'legend reads from the back of the room');

  // The three station labels must still stack inside the 44px-tall station box:
  // code and name sit on the top line (y + 12), the short code on the centre line.
  const { BOARD } = TRACK_GEOMETRY;
  const topLine = 12;
  const centreLine = BOARD.boxH / 2 + 2;
  const capHalf = px => px * 0.72 / 2;
  assert.ok(
    capHalf(labelSize('td-mod-code')) + capHalf(labelSize('td-mod-short')) < centreLine - topLine,
    'the enlarged code and short code still clear each other inside the station box',
  );
  assert.ok(capHalf(labelSize('td-mod-short')) < BOARD.boxH / 2 - 2, 'the short code stays inside the box');
});

test('the scoped stylesheet sizes junction block letters and status labels for a projector', () => {
  // createPatternJunctionDiagram: block plaque letters, status tags, beat rail, caption.
  assert.ok(labelSize('td-plaque-letter') >= 18, 'block letters read from the back of the room');
  assert.ok(labelSize('td-tag') >= 9, 'block status tags read from the back of the room');
  assert.ok(labelSize('td-queued-tag') >= 9, 'the NEXT BAR tag reads from the back of the room');
  assert.ok(labelSize('td-fill-label') >= 9, 'the fill siding label reads from the back of the room');
  assert.ok(labelSize('td-beat-num') >= 8, 'milepost numbers read from the back of the room');
  assert.ok(labelSize('td-beat-label') >= 8, 'the beat rail caption reads from the back of the room');
  assert.ok(labelSize('td-caption') >= 9, 'the board caption reads from the back of the room');

  // The 19px block letter still fits the 44 x 24 cast plaque.
  const { YARD } = TRACK_GEOMETRY;
  assert.ok(labelSize('td-plaque-letter') * 0.72 < YARD.plaqueH, 'the block letter fits its plaque');
});

test('junction status tag plates grow with the projector type scale and stay clear of the edit marker', () => {
  const { YARD } = TRACK_GEOMETRY;
  const widest = computeJunctionLayout({ playing: true, current: 1, queued: 2, editing: 3, step: 4 });
  const plain = computeJunctionLayout({});

  for (const b of plain.blocks) {
    assert.equal(b.tagBox.h, YARD.tagH);
    assert.equal(b.tagBox.x, YARD.tagX);
    assert.equal(b.tagBox.textX, YARD.tagX + 6);
  }
  assert.deepEqual(plain.blocks.map(b => b.tag), ['SELECTED', 'IDLE', 'IDLE', 'IDLE']);
  // 'SELECTED' is the longest tag word: round(8 * 6.9 + 12) = 67 at the enlarged 9px .td-tag size.
  assert.equal(plain.blocks[0].tagBox.w, 67);
  // 'IDLE' is 4 tracked caps: round(4 * 6.9 + 12) = 40.
  assert.equal(plain.blocks[1].tagBox.w, 40);
  assert.deepEqual(widest.blocks.map(b => b.tag), ['IDLE', 'PLAYING', 'NEXT BAR', 'EDITING']);
  // 'NEXT BAR' is 8 characters including the space: round(8 * 6.9 + 12) = 67.
  assert.equal(widest.blocks[2].tagBox.w, 67);

  for (const b of [...widest.blocks, ...plain.blocks]) {
    assert.ok(b.tagBox.w > b.tag.length * 6, `${b.tag} plate is wide enough for 9px tracked caps`);
    assert.ok(
      b.tagBox.x + b.tagBox.w <= YARD.markerX,
      `${b.tag} plate stays clear of the edit marker at x=${YARD.markerX}`,
    );
    assert.ok(b.tagBox.x >= YARD.plaqueX + YARD.plaqueW, `${b.tag} plate stays clear of the block plaque`);
  }
});

test('the junction beat rail is captioned 16 STEPS · 4 BEATS and fits the 720 x 210 board', () => {
  const { YARD } = TRACK_GEOMETRY;
  const layout = computeJunctionLayout({ playing: true, current: 0, step: 5, fill: true });

  assert.equal(layout.beats.label, '16 STEPS · 4 BEATS');
  assert.equal(layout.beats.count, 16);
  assert.equal(layout.beats.cells.length, 16);
  assert.equal(layout.beats.y, YARD.beatY);
  assert.equal(layout.beats.x1, YARD.beatX1);
  assert.equal(layout.beats.x2, YARD.beatX2);

  // Four mileposts, one per beat, each on the enlarged label baseline inside the board.
  assert.deepEqual(layout.beats.mileposts.map(m => m.beat), [1, 5, 9, 13]);
  for (const m of layout.beats.mileposts) {
    assert.equal(m.labelY, YARD.beatLabelY);
    assert.ok(m.labelY <= layout.height, 'the milepost number stays on the board');
    assert.ok(m.x >= YARD.beatX1 && m.x <= YARD.beatX2);
  }
  // Every cell is finite, in order and inside the rail.
  let prev = -Infinity;
  for (const c of layout.beats.cells) {
    for (const v of [c.x, c.w, c.cx]) assert.ok(Number.isFinite(v), 'beat cell geometry is finite');
    assert.ok(c.x >= prev, 'beat cells run left to right');
    prev = c.x;
    assert.ok(c.x + c.w <= YARD.beatX2 + 1e-6, 'beat cells stay inside the rail');
  }
  assert.equal(layout.beats.cells.filter(c => c.now).length, 1);
  assert.equal(layout.beats.cells.filter(c => c.milepost).length, 4);
  assert.equal(layout.beats.cells.filter(c => c.fill).length, 4, 'the fill lights beat 4');
});

test('the enlarged fill siding label still fits its plate inside the yard', () => {
  const { YARD } = TRACK_GEOMETRY;
  const layout = computeJunctionLayout({ fill: true });
  assert.equal(layout.fillSiding.label, 'FILL SIDING · BEAT 4');
  // The render sizes the plate as label.length * 6.9 + 12 at the enlarged 9px .td-fill-label size.
  const plateW = layout.fillSiding.label.length * 6.9 + 12;
  assert.ok(
    layout.fillSiding.lamp.x + 8 + plateW <= YARD.fillRailX2,
    'the fill siding plate stays inside the siding rail',
  );
});

/* ========================================================================== *
 * 11. Music in motion — pure model unit tests
 * ========================================================================== */

test('normalizeMusic returns null for missing or non-object input and sanitises malformed fields', () => {
  assert.equal(normalizeMusic(undefined), null);
  assert.equal(normalizeMusic(null), null);
  assert.equal(normalizeMusic(42), null);
  assert.equal(normalizeMusic('loud'), null);
  assert.equal(normalizeMusic([]), null);

  const m = normalizeMusic({
    bpm: NaN,
    step: 99,
    bar: -3,
    level: 5,
    signals: {
      'osc.out': 1.8,
      'filter.out': -0.5,
      'filter.in': 0.9,         // input port — ignored
      'bogus.out': 0.7,         // unknown port — ignored
      'amp.out': Infinity,      // non-finite — ignored
    },
    swing: {
      'lfo.out': -2.5,
      'osc.pitch': 0.5,         // input port — ignored
      'env.out': 'nope',        // non-number — ignored
    },
    hits: [0, 2, 2, -1, 8, 1.5, '3', null],
    pads: [
      { name: 'Kick', bright: -1, length: 2 },
      'bad',
      { bright: NaN, length: 0.1 },
    ],
  });

  assert.equal(m.bpm, null);
  assert.equal(m.step, -1);
  assert.equal(m.bar, null);
  assert.equal(m.level, 1);
  assert.deepEqual(m.signals, { 'osc.out': 1, 'filter.out': 0 });
  assert.deepEqual(m.swing, { 'lfo.out': -1 });
  assert.deepEqual(m.hits, [0, 2]);
  assert.equal(m.pads.length, MUSIC_PAD_COUNT);
  assert.deepEqual(m.pads[0], { name: 'Kick', bright: 0, length: 1 });
  assert.equal(m.pads[1], null);
  assert.deepEqual(m.pads[2], { name: '', bright: 0.5, length: 0.1 });
  assert.equal(m.pads[7], null);
});

test('createPatchMotion launches staggered trains only for real signals and moves control beads', () => {
  const layout = computePatchLayout({
    playing: true,
    cables: [
      'seq.gate>env.gate',
      'osc.out>filter.in',
      'filter.out>amp.in',
      'lfo.out>filter.mod',
      'env.out>amp.mod',
    ],
  });
  const motion = createPatchMotion();
  motion.ingest({
    cables: layout.cables,
    playing: true,
    music: {
      bpm: 120,
      step: 0,
      signals: { 'seq.gate': 1, 'osc.out': 0.9, 'filter.out': 0, 'env.out': 0.7 },
      swing: { 'lfo.out': -0.8 },
    },
  }, 0);

  // At t=125ms, the hop-0 seq.gate train is halfway; filter.out had 0 signal so never spawns.
  const f1 = motion.frame(125);
  assert.equal(f1.present, true);
  assert.equal(f1.active, true);
  assert.equal(f1.cables.get('seq.gate>env.gate').trains.length, 1);
  assert.equal(f1.cables.get('filter.out>amp.in').trains.length, 0, 'no train without a real signal');

  // Control bead moves toward the LFO swing (-0.8 -> pos 0.1) and env signal (0.7 -> pos 0.7).
  const f2 = motion.frame(400);
  assert.ok(f2.cables.get('lfo.out>filter.mod').bead.pos < 0.25);
  assert.ok(f2.cables.get('env.out>amp.mod').bead.pos > 0.6);
});

test('createPatchMotion settles and becomes idle when stopped or when music is removed', () => {
  const layout = computePatchLayout({
    playing: true,
    cables: ['seq.gate>env.gate', 'osc.out>filter.in', 'lfo.out>filter.mod'],
  });
  const motion = createPatchMotion();
  motion.ingest({
    cables: layout.cables,
    playing: true,
    music: { bpm: 120, step: 0, signals: { 'seq.gate': 1, 'osc.out': 0.8 }, swing: { 'lfo.out': 0.9 } },
  }, 0);
  motion.frame(100);

  // Stop playback
  motion.ingest({
    cables: layout.cables,
    playing: false,
    music: { bpm: 120, step: -1, signals: { 'seq.gate': 0, 'osc.out': 0 }, swing: { 'lfo.out': 0 } },
  }, 100);

  // Advance time until trains finish and weights/beads settle
  let settled = null;
  for (let t = 200; t <= 2000; t += 100) settled = motion.frame(t);
  assert.equal(settled.playing, false);
  assert.equal(settled.active, false, 'patch motion sleeps once settled after stop');
  for (const line of settled.cables.values()) {
    assert.equal(line.trains.length, 0);
    assert.equal(line.weight, 0);
  }

  // Removing music clears immediately
  motion.ingest({ cables: layout.cables, playing: false, music: null }, 2100);
  const none = motion.frame(2116);
  assert.equal(none.present, false);
  assert.equal(none.active, false);
});

test('createPatchMotion honours reducedMotion with steady weights and no travelling trains', () => {
  const layout = computePatchLayout({
    playing: true,
    cables: ['seq.gate>env.gate', 'osc.out>filter.in', 'lfo.out>filter.mod'],
  });
  const motion = createPatchMotion({ reducedMotion: true });
  motion.ingest({
    cables: layout.cables,
    playing: true,
    music: { bpm: 120, step: 0, signals: { 'seq.gate': 1, 'osc.out': 0.75 }, swing: { 'lfo.out': -0.9 } },
  }, 0);
  const f = motion.frame(100);
  assert.equal(f.cables.get('seq.gate>env.gate').trains.length, 0);
  assert.equal(f.cables.get('osc.out>filter.in').trains.length, 0);
  assert.equal(f.cables.get('osc.out>filter.in').weight, 0.75);
  assert.equal(f.cables.get('lfo.out>filter.mod').bead.pos, 0.5, 'control bead does not travel in reduced motion');
  assert.equal(f.cables.get('lfo.out>filter.mod').weight, 0.9);
  assert.equal(f.active, false, 'reduced motion settles in one frame without continuous animation');
});

test('createJunctionMotion spawns distinct pad wagons, travels queued points across beat 4, and sleeps when stopped', () => {
  const pads = [
    { name: 'Kick', bright: 0.1, length: 0.7 },
    null,
    { name: 'Hat', bright: 0.95, length: 0.05 },
  ];
  const motion = createJunctionMotion();
  motion.ingest({
    playing: true, current: 0, queued: 2,
    music: { bpm: 120, step: 12, hits: [0, 2], pads },
  }, 0);
  // Duplicate hit within 110ms should not spawn a second wagon
  motion.ingest({
    playing: true, current: 0, queued: 2,
    music: { bpm: 120, step: 12, hits: [0], pads },
  }, 60);

  const mid = motion.frame(250);
  assert.equal(mid.wagons.length, 2);
  assert.ok(mid.wagons[0].length > mid.wagons[1].length, 'kick is longer than hat');
  assert.ok(mid.wagons[1].bright > mid.wagons[0].bright, 'hat is brighter than kick');
  assert.ok(mid.wagons[0].x > 0 && mid.wagons[0].x < 1, 'wagons travel along the rail');
  assert.ok(mid.points.phase > 0 && mid.points.phase < 1, 'queued points travel across beat 4');

  // Step 15 near end of bar approaches lock
  motion.ingest({
    playing: true, current: 0, queued: 2,
    music: { bpm: 120, step: 15, hits: [], pads },
  }, 400);
  const late = motion.frame(520);
  assert.ok(late.points.phase > 0.9);

  // Stop playback: wagons fade and loop becomes inactive
  motion.ingest({
    playing: false, current: 0, queued: null,
    music: { bpm: 120, step: -1, hits: [], pads },
  }, 600);
  const stopped = motion.frame(900);
  assert.equal(stopped.wagons.length, 0);
  assert.equal(stopped.active, false);
});

test('createJunctionMotion honours reducedMotion by parking wagons and snapping points', () => {
  const pads = [{ name: 'Kick', bright: 0.2, length: 0.8 }];
  const motion = createJunctionMotion({ reducedMotion: true });
  motion.ingest({
    playing: true, current: 0, queued: 1,
    music: { bpm: 120, step: 11, hits: [0], pads },
  }, 0);
  const beforeBeat4 = motion.frame(50);
  assert.equal(beforeBeat4.wagons[0].x, null, 'wagons do not travel in reduced motion');
  assert.equal(beforeBeat4.points.phase, 0, 'points stay at 0 before beat 4');
  assert.equal(beforeBeat4.progress, null, 'no continuous progress interpolation');

  motion.ingest({
    playing: true, current: 0, queued: 1,
    music: { bpm: 120, step: 12, hits: [], pads },
  }, 200);
  const onBeat4 = motion.frame(210);
  assert.equal(onBeat4.points.phase, 1, 'points snap to locked on beat 4 in reduced motion');
});
