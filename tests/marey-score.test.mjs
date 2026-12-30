// Unit tests for the shared Marey graphic-timetable & telegraph-register module.
// Pure geometry plus mocked-2D-context smoke tests: no DOM, no browser, no build step.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeSpeedSlope,
  drawSpeedSlopeOverlay,
  projectRegisterEvents,
  drawTelegraphRegister,
  computeTimetableSpans,
  drawTimetableContinuity,
  drawRailwayScoreCover,
  railWeight,
} from '../marey-score.mjs';

/* -------------------------------------------------------------------------- *
 * Helpers
 * -------------------------------------------------------------------------- */

/** Every number anywhere in the structure must be finite. */
function assertAllFinite(value, path = 'value') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${path} must be finite, got ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertAllFinite(v, `${path}[${i}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertAllFinite(v, `${path}.${k}`);
  }
}

/**
 * A recording CanvasRenderingContext2D stand-in. It logs every call and every
 * style assignment, and deliberately omits nothing a real context has, so the
 * draw helpers are exercised along their full path (gradients included).
 */
function mockCtx({ gradients = true, metrics = true } = {}) {
  const calls = [];
  const log = (name, args) => { calls.push({ name, args }); };
  const grad = () => ({ addColorStop(stop, color) { log('addColorStop', [stop, color]); } });
  const ctx = {
    calls,
    canvas: { width: 1080, height: 1080 },
    globalAlpha: 1, lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', font: '',
    fillStyle: '', strokeStyle: '',
    save: (...a) => log('save', a),
    restore: (...a) => log('restore', a),
    beginPath: (...a) => log('beginPath', a),
    closePath: (...a) => log('closePath', a),
    moveTo: (...a) => log('moveTo', a),
    lineTo: (...a) => log('lineTo', a),
    quadraticCurveTo: (...a) => log('quadraticCurveTo', a),
    arc: (...a) => log('arc', a),
    rect: (...a) => log('rect', a),
    fill: (...a) => log('fill', a),
    stroke: (...a) => log('stroke', a),
    clip: (...a) => log('clip', a),
    fillRect: (...a) => log('fillRect', a),
    strokeRect: (...a) => log('strokeRect', a),
    setLineDash: (...a) => log('setLineDash', a),
    translate: (...a) => log('translate', a),
    rotate: (...a) => log('rotate', a),
    scale: (...a) => log('scale', a),
    fillText: (...a) => log('fillText', a),
  };
  if (metrics) ctx.measureText = s => { log('measureText', [s]); return { width: String(s).length * 6 }; };
  if (gradients) {
    ctx.createLinearGradient = (...a) => { log('createLinearGradient', a); return grad(); };
    ctx.createRadialGradient = (...a) => { log('createRadialGradient', a); return grad(); };
  }
  // Styles are recorded too, so tests can assert that no NaN leaks into colours.
  return new Proxy(ctx, {
    set(target, key, value) {
      if (typeof value === 'string' || typeof value === 'number') calls.push({ name: `set:${String(key)}`, args: [value] });
      target[key] = value;
      return true;
    },
  });
}

const callNames = g => g.calls.map(c => c.name);
const callsTo = (g, name) => g.calls.filter(c => c.name === name);

/** No drawing call may ever receive a non-finite coordinate. */
function assertNoBadCoords(g) {
  for (const { name, args } of g.calls) {
    if (name.startsWith('set:') || name === 'measureText') {
      const v = args[0];
      if (typeof v === 'string') assert.ok(!/NaN|Infinity|undefined/.test(v), `${name} got "${v}"`);
      else assert.ok(Number.isFinite(v), `${name} got ${v}`);
      continue;
    }
    args.forEach((a, i) => {
      if (typeof a === 'number') assert.ok(Number.isFinite(a), `${name} arg ${i} is ${a}`);
      if (typeof a === 'string') assert.ok(!/NaN|Infinity|undefined/.test(a), `${name} arg ${i} is "${a}"`);
    });
  }
}

const COL = {
  time: '#F4C83B', mod: '#5EB9F0', sound: '#FF6E50', ink: '#F7F2EB',
  hair: '#A69E8B', grid: '#3A3446', gauge: '#18161E', lip: '#100D14',
  fontUI: 'UIFont, sans-serif', fontMono: 'MonoFont, monospace', fontManual: 'ManualFont, serif',
};

/* ========================================================================== *
 * 1. computeSpeedSlope
 * ========================================================================== */

test('computeSpeedSlope: 1x draws one forward diagonal climbing the whole band', () => {
  const s = computeSpeedSlope(1, 10, 210, 20, 120);
  assertAllFinite(s);
  assert.equal(s.rate, 1);
  assert.equal(s.direction, 1);
  assert.equal(s.label, '1× NORMAL');
  assert.equal(s.segments.length, 1);
  assert.deepEqual(s.segments[0], { x1: 10, y1: 120, x2: 210, y2: 20 });
  assert.ok(s.angleDeg > 0 && s.angleDeg < 90, 'forward 1x climbs');
  assert.equal(s.dot, null);
});

test('computeSpeedSlope: 2x draws two steep parallel express diagonals', () => {
  const s = computeSpeedSlope(2, 0, 200, 0, 100);
  assertAllFinite(s);
  assert.equal(s.label, '2× EXPRESS');
  assert.equal(s.segments.length, 2);
  assert.deepEqual(s.segments[0], { x1: 0, y1: 100, x2: 100, y2: 0 });
  assert.deepEqual(s.segments[1], { x1: 100, y1: 100, x2: 200, y2: 0 });
  // Twice the distance per unit time: strictly steeper than the 1x service.
  const one = computeSpeedSlope(1, 0, 200, 0, 100);
  assert.ok(s.angleDeg > one.angleDeg, 'express is steeper than normal');
  // Parallel: identical slope on both halves.
  const slopeOf = seg => (seg.y2 - seg.y1) / (seg.x2 - seg.x1);
  assert.equal(slopeOf(s.segments[0]), slopeOf(s.segments[1]));
});

test('computeSpeedSlope: 0.5x climbs exactly half the vertical rise', () => {
  const s = computeSpeedSlope(0.5, 40, 240, 100, 300);
  assertAllFinite(s);
  assert.equal(s.label, '0.5× HALF');
  assert.equal(s.segments.length, 1);
  assert.deepEqual(s.segments[0], { x1: 40, y1: 300, x2: 240, y2: 200 });
  const one = computeSpeedSlope(1, 40, 240, 100, 300);
  assert.ok(s.angleDeg < one.angleDeg, 'half service is shallower than normal');
});

test('computeSpeedSlope: -1x slopes downward from the top of the band', () => {
  const s = computeSpeedSlope(-1, 0, 100, 10, 110);
  assertAllFinite(s);
  assert.equal(s.direction, -1);
  assert.equal(s.label, '−1× REVERSE');
  assert.equal(s.segments.length, 1);
  assert.deepEqual(s.segments[0], { x1: 0, y1: 10, x2: 100, y2: 110 });
  assert.ok(s.angleDeg < 0, 'reverse running descends');
});

test('computeSpeedSlope: unnamed rates get a generic multiplier label', () => {
  assert.equal(computeSpeedSlope(3, 0, 10, 0, 10).label, '3×');
  assert.equal(computeSpeedSlope(0.25, 0, 10, 0, 10).label, '0.25×');
  assert.equal(computeSpeedSlope(-2, 0, 10, 0, 10).label, '−2×');
});

test('computeSpeedSlope: playhead dot rides the active diagonal', () => {
  const mid = computeSpeedSlope(1, 0, 200, 0, 100, 0.5);
  assert.deepEqual(mid.dot, { x: 100, y: 50 });
  assert.deepEqual(computeSpeedSlope(1, 0, 200, 0, 100, 0).dot, { x: 0, y: 100 });
  assert.deepEqual(computeSpeedSlope(1, 0, 200, 0, 100, 1).dot, { x: 200, y: 0 });
  // At 2x the dot restarts on the second express diagonal past the halfway mark.
  const ex = computeSpeedSlope(2, 0, 200, 0, 100, 0.75);
  assert.deepEqual(ex.dot, { x: 150, y: 50 });
  // Reverse: the dot descends.
  const rev = computeSpeedSlope(-1, 0, 200, 0, 100, 0.5);
  assert.deepEqual(rev.dot, { x: 100, y: 50 });
});

test('computeSpeedSlope: out-of-range or absent playFrac yields no dot', () => {
  for (const f of [null, undefined, -0.01, 1.01, NaN, Infinity, 'x', true, {}]) {
    assert.equal(computeSpeedSlope(1, 0, 10, 0, 10, f).dot, null, `playFrac ${String(f)}`);
  }
});

test('computeSpeedSlope: hostile input still returns finite geometry', () => {
  const cases = [
    [NaN, NaN, NaN, NaN, NaN],
    [undefined, undefined, undefined, undefined, undefined],
    [0, 0, 0, 0, 0],
    ['fast', 'a', 'b', 'c', 'd'],
    [Infinity, -Infinity, Infinity, 0, 0],
    [-0, 50, 50, 70, 70],
    [1e9, 0, 100, 0, 100],
    [1e-9, 0, 100, 0, 100],
  ];
  for (const [rate, x0, x1, yt, yb] of cases) {
    const s = computeSpeedSlope(rate, x0, x1, yt, yb, 0.5);
    assertAllFinite(s, `slope(${String(rate)})`);
    assert.ok(s.segments.length >= 1 && s.segments.length <= 8);
    assert.ok(Math.abs(s.angleDeg) <= 90);
    assert.ok(s.direction === 1 || s.direction === -1);
    assert.equal(typeof s.label, 'string');
    assert.ok(s.label.length > 0);
    assert.notEqual(s.rate, 0, 'a zero rate becomes the 1x service');
  }
  // Degenerate boxes still produce a non-vertical, finite angle.
  const degenerate = computeSpeedSlope(1, 50, 50, 70, 70);
  assert.ok(Number.isFinite(degenerate.angleDeg));
  assert.ok(degenerate.segments[0].x2 > degenerate.segments[0].x1);
});

test('computeSpeedSlope: rate 0 becomes the 1x service and is deterministic', () => {
  const a = computeSpeedSlope(0, 0, 100, 0, 50, 0.3);
  const b = computeSpeedSlope(0, 0, 100, 0, 50, 0.3);
  assert.equal(a.rate, 1);
  assert.deepEqual(a, b);
});

test('computeSpeedSlope: reversed bounds are normalised, not mirrored', () => {
  const a = computeSpeedSlope(1, 210, 10, 120, 20);
  const b = computeSpeedSlope(1, 10, 210, 20, 120);
  assert.deepEqual(a.segments, b.segments);
});

/* ========================================================================== *
 * 2. drawSpeedSlopeOverlay (mocked context)
 * ========================================================================== */

test('drawSpeedSlopeOverlay: draws diagonal, chevron, pill and no dot when stopped', () => {
  const g = mockCtx();
  const slope = drawSpeedSlopeOverlay(g, { rate: 1, x0: 10, x1: 210, yTop: 20, yBot: 120, playFrac: null, col: COL });
  assertNoBadCoords(g);
  assert.equal(slope.label, '1× NORMAL');
  const names = callNames(g);
  assert.ok(names.includes('save') && names.includes('restore'), 'context state is balanced');
  assert.ok(names.includes('stroke'), 'strokes the train line');
  assert.ok(callsTo(g, 'fillText').some(c => c.args[0] === '1× NORMAL'), 'prints the service pill');
  assert.equal(callsTo(g, 'arc').length, 0, 'no train dot while stopped');
});

test('drawSpeedSlopeOverlay: glowing amber dot appears while playing', () => {
  const g = mockCtx();
  drawSpeedSlopeOverlay(g, { rate: 2, x0: 0, x1: 300, yTop: 0, yBot: 120, playFrac: 0.4, col: COL });
  assertNoBadCoords(g);
  assert.ok(callsTo(g, 'arc').length >= 1, 'draws the train dot');
  assert.ok(callsTo(g, 'createRadialGradient').length >= 1, 'glows around the dot');
  assert.ok(callsTo(g, 'fillText').some(c => c.args[0] === '2× EXPRESS'));
});

test('drawSpeedSlopeOverlay: reverse service is inked differently from forward', () => {
  const fwd = mockCtx(), rev = mockCtx();
  drawSpeedSlopeOverlay(fwd, { rate: 1, x0: 0, x1: 100, yTop: 0, yBot: 50, col: COL });
  drawSpeedSlopeOverlay(rev, { rate: -1, x0: 0, x1: 100, yTop: 0, yBot: 50, col: COL });
  const inks = g => new Set(g.calls.filter(c => c.name === 'set:strokeStyle').map(c => c.args[0]));
  assert.ok([...inks(fwd)].some(v => v.startsWith('rgba(244,200,59')), 'forward uses the time ink');
  assert.ok([...inks(rev)].some(v => v.startsWith('rgba(94,185,240')), 'reverse uses the mod ink');
  assert.ok(callsTo(rev, 'fillText').some(c => c.args[0] === '−1× REVERSE'));
});

test('drawSpeedSlopeOverlay: survives a null context, a bare context and no options', () => {
  assert.doesNotThrow(() => drawSpeedSlopeOverlay(null, { rate: 1, x0: 0, x1: 10, yTop: 0, yBot: 10 }));
  assert.doesNotThrow(() => drawSpeedSlopeOverlay(undefined));
  const bare = mockCtx({ gradients: false, metrics: false });
  assert.doesNotThrow(() => drawSpeedSlopeOverlay(bare, { rate: 0.5, x0: 0, x1: 80, yTop: 0, yBot: 40, playFrac: 0.9, col: null }));
  assertNoBadCoords(bare);
  assert.ok(callsTo(bare, 'fillText').some(c => c.args[0] === '0.5× HALF'));
  // A null context still returns usable geometry for the caller.
  const s = drawSpeedSlopeOverlay(null, { rate: 2, x0: 0, x1: 100, yTop: 0, yBot: 50 });
  assert.equal(s.segments.length, 2);
});

test('drawSpeedSlopeOverlay: hostile numbers never reach the canvas', () => {
  const g = mockCtx();
  drawSpeedSlopeOverlay(g, { rate: NaN, x0: NaN, x1: undefined, yTop: Infinity, yBot: 'x', playFrac: NaN, col: COL });
  assertNoBadCoords(g);
});

/* ========================================================================== *
 * 3. projectRegisterEvents
 * ========================================================================== */

const ev = (t, label, kind = 'knob') => ({ t, label, kind });

test('projectRegisterEvents: filters to the window and maps t to x linearly', () => {
  const out = projectRegisterEvents(
    [ev(-50, 'Before'), ev(0, 'Start'), ev(500, 'Middle'), ev(1000, 'End'), ev(1500, 'After')],
    0, 1000, 1000, 0,
  );
  assert.deepEqual(out.map(e => e.label), ['Start', 'Middle', 'End']);
  assert.equal(out[1].x, 500);
  assertAllFinite(out);
});

test('projectRegisterEvents: clamps x into the 6px gutters at both edges', () => {
  const out = projectRegisterEvents([ev(0, 'A'), ev(1000, 'B')], 0, 1000, 200, 0);
  assert.equal(out[0].x, 6);
  assert.equal(out[1].x, 194);
  // A very narrow strip must not produce an inverted clamp range.
  const tiny = projectRegisterEvents([ev(0, 'A'), ev(1000, 'B')], 0, 1000, 8, 0);
  assertAllFinite(tiny);
  tiny.forEach(e => assert.ok(e.x >= 0 && e.x <= 8, `x ${e.x} stays on the strip`));
});

test('projectRegisterEvents: greedy collision avoidance never stacks labels', () => {
  // A dense knob drag: eleven events inside 100ms.
  const drag = Array.from({ length: 11 }, (_, i) => ev(i * 10, `Filter ${i}`));
  const out = projectRegisterEvents(drag, 0, 1000, 1000, 56);
  assert.equal(out.length, 11, 'every diamond is still plotted');
  const shown = out.filter(e => e.showLabel);
  assert.ok(shown.length >= 1 && shown.length < out.length, 'some labels are dropped');
  assert.equal(shown[0].label, 'Filter 0', 'the first label always prints');
  for (let i = 1; i < shown.length; i++) {
    assert.ok(shown[i].x - shown[i - 1].x >= 56, `labels ${i - 1}->${i} keep 56px apart`);
  }
});

test('projectRegisterEvents: well-spaced events all keep their labels', () => {
  const out = projectRegisterEvents([ev(0, 'A'), ev(400, 'B'), ev(800, 'C')], 0, 1000, 1000, 56);
  assert.deepEqual(out.map(e => e.showLabel), [true, true, true]);
});

test('projectRegisterEvents: labels are suppressed for blank captions', () => {
  const out = projectRegisterEvents([ev(0, ''), ev(10, '   '), ev(500, 'Cable', 'cable')], 0, 1000, 1000, 56);
  assert.deepEqual(out.map(e => e.showLabel), [false, false, true]);
  assert.equal(out[2].kind, 'cable');
});

test('projectRegisterEvents: unknown or missing kinds fall back to knob', () => {
  const out = projectRegisterEvents([{ t: 1, label: 'X' }, { t: 2, label: 'Y', kind: 'bogus' }], 0, 10, 100);
  assert.deepEqual(out.map(e => e.kind), ['knob', 'knob']);
});

test('projectRegisterEvents: output is sorted chronologically', () => {
  const out = projectRegisterEvents([ev(900, 'C'), ev(100, 'A'), ev(500, 'B')], 0, 1000, 1000, 0);
  assert.deepEqual(out.map(e => e.label), ['A', 'B', 'C']);
});

test('projectRegisterEvents: empty and malformed input yields an empty array', () => {
  assert.deepEqual(projectRegisterEvents(), []);
  assert.deepEqual(projectRegisterEvents([]), []);
  assert.deepEqual(projectRegisterEvents(null, 0, 10, 100), []);
  assert.deepEqual(projectRegisterEvents('nope', 0, 10, 100), []);
  assert.deepEqual(projectRegisterEvents([ev(1, 'A')], 10, 10, 100), [], 'a zero-length window is empty');
  assert.deepEqual(projectRegisterEvents([ev(1, 'A')], 100, 0, 100), [], 'a reversed window is empty');
  assert.deepEqual(projectRegisterEvents([ev(1, 'A')], 0, 10, 0), [], 'a zero-width strip is empty');
  assert.deepEqual(projectRegisterEvents([ev(1, 'A')], NaN, 10, 100), []);
  assert.deepEqual(projectRegisterEvents([null, undefined, 5, { label: 'no t' }, { t: NaN, label: 'bad' }], 0, 10, 100), []);
});

test('projectRegisterEvents: invalid spacing falls back to the 56px default', () => {
  const drag = Array.from({ length: 11 }, (_, i) => ev(i * 10, `Knob ${i}`));
  const base = projectRegisterEvents(drag, 0, 1000, 1000, 56);
  for (const bad of [NaN, undefined, 'x', null]) {
    assert.deepEqual(projectRegisterEvents(drag, 0, 1000, 1000, bad).map(e => e.showLabel), base.map(e => e.showLabel), `spacing ${String(bad)}`);
  }
  // A negative spacing is treated as "no minimum", so every label prints.
  assert.ok(projectRegisterEvents(drag, 0, 1000, 1000, -20).every(e => e.showLabel));
});

test('projectRegisterEvents: is deterministic', () => {
  const args = [[ev(10, 'A'), ev(20, 'B', 'cable'), ev(30, 'C', 'wave')], 0, 100, 400, 56];
  assert.deepEqual(projectRegisterEvents(...args), projectRegisterEvents(...args));
});

/* ========================================================================== *
 * 4. drawTelegraphRegister (mocked context)
 * ========================================================================== */

test('drawTelegraphRegister: draws the band, margin names, baseline and diamonds', () => {
  const g = mockCtx();
  const marks = drawTelegraphRegister(g, {
    w: 600, h: 160,
    events: [ev(0, 'Filter'), ev(300, 'Cable', 'cable'), ev(600, 'Wave', 'wave'), ev(640, 'Preset', 'preset')],
    startMs: 0, endMs: 1000, col: COL,
  });
  assertNoBadCoords(g);
  assert.equal(marks.length, 4);
  const texts = callsTo(g, 'fillText').map(c => c.args[0]);
  assert.ok(texts.includes('SIGNAL') && texts.includes('GATE') && texts.includes('PATCH'), 'all three micro-tracks are named');
  assert.ok(texts.includes('Filter') && texts.includes('Cable'), 'spaced labels print');
  // The recessed strip is the bottom 26px by default.
  assert.ok(callsTo(g, 'fillRect').some(c => c.args[1] === 160 - 26 && c.args[3] === 26), 'band occupies h-26..h');
  // One closed diamond path per event.
  assert.ok(callsTo(g, 'closePath').length >= 4);
  assert.ok(callNames(g).includes('save') && callNames(g).includes('restore'));
});

test('drawTelegraphRegister: diamond ink is chosen by event kind', () => {
  const inkFor = kind => {
    const g = mockCtx();
    drawTelegraphRegister(g, { w: 400, h: 120, events: [ev(500, 'E', kind)], startMs: 0, endMs: 1000, col: COL });
    const fills = g.calls.filter(c => c.name === 'set:fillStyle').map(c => c.args[0]);
    return fills.find(v => v === COL.sound || v === COL.time || v === COL.mod);
  };
  assert.equal(inkFor('cable'), COL.sound);
  assert.equal(inkFor('wave'), COL.time);
  assert.equal(inkFor('preset'), COL.time);
  assert.equal(inkFor('knob'), COL.mod);
});

test('drawTelegraphRegister: respects a custom bandHeight', () => {
  const g = mockCtx();
  drawTelegraphRegister(g, { w: 300, h: 200, events: [], startMs: 0, endMs: 10, col: COL, bandHeight: 40 });
  assertNoBadCoords(g);
  assert.ok(callsTo(g, 'fillRect').some(c => c.args[1] === 160 && c.args[3] === 40));
});

test('drawTelegraphRegister: accepts already-projected marks without reprojecting', () => {
  const projected = projectRegisterEvents([ev(500, 'Filter')], 0, 1000, 400, 56);
  const g = mockCtx();
  const out = drawTelegraphRegister(g, { w: 400, h: 120, events: projected, startMs: 0, endMs: 1000, col: COL });
  assert.equal(out, projected, 'pre-projected marks are passed straight through');
  assertNoBadCoords(g);
});

test('drawTelegraphRegister: degenerate sizes and null context are safe', () => {
  assert.doesNotThrow(() => drawTelegraphRegister(null, { w: 100, h: 50 }));
  assert.doesNotThrow(() => drawTelegraphRegister(mockCtx(), {}));
  assert.doesNotThrow(() => drawTelegraphRegister(mockCtx(), { w: 0, h: 0, events: [ev(1, 'A')] }));
  assert.doesNotThrow(() => drawTelegraphRegister(mockCtx(), { w: NaN, h: NaN, events: null, col: COL }));
  const bare = mockCtx({ gradients: false, metrics: false });
  drawTelegraphRegister(bare, { w: 120, h: 40, events: [ev(5, 'A')], startMs: 0, endMs: 10, col: COL, bandHeight: 999 });
  assertNoBadCoords(bare);
});

/* ========================================================================== *
 * 5. computeTimetableSpans
 * ========================================================================== */

const PADS8 = Array.from({ length: 8 }, (_, i) => ({ name: `pad${i}` }));
// Pattern 0: pads 0 and 1 play. Pattern 1: pads 1 and 2 play. Pattern 2: silent.
const PATS = [
  [0xffff, 0x8888, 0, 0, 0, 0, 0, 0],
  [0, 0x8888, 0x2222, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

test('computeTimetableSpans: cumulative mileposts run 1,5,9,13 for four 4-bar parts', () => {
  const song = [
    { name: 'Intro', pat: 0, bars: 4, mute: 0 },
    { name: 'Build', pat: 0, bars: 4, mute: 0 },
    { name: 'Main', pat: 1, bars: 4, mute: 0 },
    { name: 'Ending', pat: 1, bars: 4, mute: 0 },
  ];
  const { totalBars, parts } = computeTimetableSpans(song, PATS, PADS8);
  assert.equal(totalBars, 16);
  assert.deepEqual(parts.map(p => p.startBar), [1, 5, 9, 13]);
  assert.deepEqual(parts.map(p => p.endBar), [4, 8, 12, 16]);
  assert.deepEqual(parts.map(p => p.index), [0, 1, 2, 3]);
  assert.deepEqual(parts.map(p => p.name), ['Intro', 'Build', 'Main', 'Ending']);
  parts.forEach(p => assert.equal(p.rows.length, 8));
  assertAllFinite(parts.map(p => ({ s: p.startBar, e: p.endBar, b: p.bars, pat: p.pat })));
});

test('computeTimetableSpans: mileposts accumulate across uneven part lengths', () => {
  const song = [{ pat: 0, bars: 2 }, { pat: 0, bars: 8 }, { pat: 0, bars: 1 }];
  const { totalBars, parts } = computeTimetableSpans(song, PATS, PADS8);
  assert.equal(totalBars, 11);
  assert.deepEqual(parts.map(p => [p.startBar, p.endBar]), [[1, 2], [3, 10], [11, 11]]);
});

test('computeTimetableSpans: continuity flags join seamlessly across adjacent parts', () => {
  const song = [
    { pat: 0, bars: 4, mute: 0 }, // pads 0,1
    { pat: 1, bars: 4, mute: 0 }, // pads 1,2
    { pat: 1, bars: 4, mute: 0 }, // pads 1,2
  ];
  const { parts } = computeTimetableSpans(song, PATS, PADS8);
  // Pad 1 plays throughout: its rail joins at every interior edge.
  assert.deepEqual(parts.map(p => p.rows[1].active), [true, true, true]);
  assert.deepEqual(parts.map(p => p.rows[1].prevActive), [false, true, true]);
  assert.deepEqual(parts.map(p => p.rows[1].nextActive), [true, true, false]);
  // Pad 0 leaves after part 0: it must be capped on the right.
  assert.deepEqual(parts.map(p => p.rows[0].active), [true, false, false]);
  assert.equal(parts[0].rows[0].nextActive, false, 'pad 0 is capped where it exits');
  // Pad 2 enters at part 1: capped on the left, joined on the right.
  assert.deepEqual(parts.map(p => p.rows[2].active), [false, true, true]);
  assert.equal(parts[1].rows[2].prevActive, false, 'pad 2 is capped where it enters');
  assert.equal(parts[1].rows[2].nextActive, true);
});

test('computeTimetableSpans: a muted part breaks continuity and is flagged muted', () => {
  const song = [
    { pat: 0, bars: 4, mute: 0 },
    { pat: 0, bars: 4, mute: 0b10 },  // pad 1 muted here
    { pat: 0, bars: 4, mute: 0 },
  ];
  const { parts } = computeTimetableSpans(song, PATS, PADS8);
  assert.deepEqual(parts.map(p => p.rows[1].active), [true, false, true]);
  assert.deepEqual(parts.map(p => p.rows[1].muted), [false, true, false]);
  // The join is genuinely broken on both sides of the muted stretch.
  assert.equal(parts[0].rows[1].nextActive, false);
  assert.equal(parts[2].rows[1].prevActive, false);
  // Pad 0 is untouched by pad 1's mute bit.
  assert.deepEqual(parts.map(p => p.rows[0].active), [true, true, true]);
  assert.deepEqual(parts.map(p => p.rows[0].nextActive), [true, true, false]);
});

test('computeTimetableSpans: a pad with no steps is neither active nor muted', () => {
  const song = [{ pat: 2, bars: 4, mute: 0xff }];
  const { parts } = computeTimetableSpans(song, PATS, PADS8);
  parts[0].rows.forEach((row, r) => {
    assert.equal(row.active, false, `row ${r} silent pattern`);
    assert.equal(row.muted, false, `row ${r} has nothing to mute`);
  });
});

test('computeTimetableSpans: a missing pad silences its row even with steps', () => {
  const pads = [null, { name: 'live' }, undefined, null, null, null, null, null];
  const { parts } = computeTimetableSpans([{ pat: 0, bars: 4, mute: 0 }], PATS, pads);
  assert.equal(parts[0].rows[0].active, false, 'pattern has steps but no pad');
  assert.equal(parts[0].rows[1].active, true);
});

test('computeTimetableSpans: empty and malformed input is graceful', () => {
  assert.deepEqual(computeTimetableSpans(), { totalBars: 0, parts: [] });
  assert.deepEqual(computeTimetableSpans([], [], []), { totalBars: 0, parts: [] });
  assert.deepEqual(computeTimetableSpans(null, null, null), { totalBars: 0, parts: [] });
  assert.deepEqual(computeTimetableSpans('nope'), { totalBars: 0, parts: [] });

  const junk = computeTimetableSpans(
    [null, { bars: NaN, pat: NaN, mute: NaN }, { bars: -5 }, { bars: 2.7, pat: '1', name: '   ' }, 42],
    PATS, PADS8,
  );
  assert.equal(junk.parts.length, 5);
  assertAllFinite(junk.parts.map(p => ({ b: p.bars, s: p.startBar, e: p.endBar, pat: p.pat })));
  junk.parts.forEach((p, i) => {
    assert.ok(Number.isInteger(p.bars) && p.bars >= 1, `part ${i} has at least one bar`);
    assert.equal(p.endBar, p.startBar + p.bars - 1);
    assert.ok(p.name.length > 0, `part ${i} is named`);
    assert.equal(p.rows.length, 8);
  });
  assert.deepEqual(junk.parts.map(p => p.name), ['Part 1', 'Part 2', 'Part 3', 'Part 4', 'Part 5']);
  assert.equal(junk.totalBars, junk.parts.reduce((a, p) => a + p.bars, 0));
});

test('computeTimetableSpans: tolerates typed-array and sparse pattern tables', () => {
  const pats = [new Int32Array([0xffff, 0, 0, 0, 0, 0, 0, 0])];
  const a = computeTimetableSpans([{ pat: 0, bars: 1 }], pats, PADS8);
  assert.equal(a.parts[0].rows[0].active, true);
  // A pattern index that does not exist must simply read as silent.
  const b = computeTimetableSpans([{ pat: 99, bars: 1 }], pats, PADS8);
  assert.ok(b.parts[0].rows.every(r => !r.active && !r.muted));
});

test('computeTimetableSpans: is deterministic', () => {
  const song = [{ pat: 0, bars: 4, mute: 0 }, { pat: 1, bars: 4, mute: 2 }];
  assert.deepEqual(computeTimetableSpans(song, PATS, PADS8), computeTimetableSpans(song, PATS, PADS8));
});

/* ========================================================================== *
 * 6. drawTimetableContinuity (mocked context)
 * ========================================================================== */

const ROW_YS = [20, 40, 60, 80, 100, 120, 140, 160];

test('drawTimetableContinuity: joined rails reach both edges, capped rails inset', () => {
  const { parts } = computeTimetableSpans(
    [{ pat: 0, bars: 4 }, { pat: 1, bars: 4 }, { pat: 1, bars: 4 }], PATS, PADS8,
  );
  const g = mockCtx();
  drawTimetableContinuity(g, { w: 200, h: 180, partSpan: parts[1], rowYs: ROW_YS, col: COL });
  assertNoBadCoords(g);
  // Pad 1 is active on both sides of this part: its rail spans 0..w.
  const moves = callsTo(g, 'moveTo').map(c => c.args);
  const lines = callsTo(g, 'lineTo').map(c => c.args);
  assert.ok(moves.some(([x, y]) => x === 0 && Math.abs(y - 40.5) < 0.01), 'pad 1 rail starts at x=0');
  assert.ok(lines.some(([x, y]) => x === 200 && Math.abs(y - 40.5) < 0.01), 'pad 1 rail runs to x=w');
  // Pad 2 enters here: inset on the left, joined on the right, with a station dot.
  assert.ok(moves.some(([x, y]) => x === 7 && Math.abs(y - 60.5) < 0.01), 'pad 2 rail is inset where it enters');
  assert.ok(callsTo(g, 'arc').length >= 1, 'hollow station dot at the entry');
  assert.ok(callNames(g).includes('save') && callNames(g).includes('restore'));
});

test('drawTimetableContinuity: prints cumulative milepost numerals from startBar', () => {
  const { parts } = computeTimetableSpans([{ pat: 0, bars: 4 }, { pat: 0, bars: 8 }], PATS, PADS8);
  const g = mockCtx();
  drawTimetableContinuity(g, { w: 400, h: 180, partSpan: parts[1], rowYs: ROW_YS, col: COL });
  const texts = callsTo(g, 'fillText').map(c => c.args[0]);
  assert.deepEqual(texts, ['05', '09'], 'part two starts at milepost 05 and rules every 4 bars');
});

test('drawTimetableContinuity: single-bar parts print one zero-padded numeral', () => {
  const { parts } = computeTimetableSpans([{ pat: 0, bars: 1 }], PATS, PADS8);
  const g = mockCtx();
  drawTimetableContinuity(g, { w: 120, h: 100, partSpan: parts[0], rowYs: ROW_YS, col: COL });
  assert.deepEqual(callsTo(g, 'fillText').map(c => c.args[0]), ['01']);
});

test('drawTimetableContinuity: inactive and muted rows draw no presence rail', () => {
  const { parts } = computeTimetableSpans([{ pat: 0, bars: 4, mute: 0b11 }], PATS, PADS8);
  const g = mockCtx();
  drawTimetableContinuity(g, { w: 200, h: 180, partSpan: parts[0], rowYs: ROW_YS, col: COL });
  assertNoBadCoords(g);
  const railYs = callsTo(g, 'moveTo').map(c => c.args[1]);
  assert.ok(!railYs.includes(20.5) && !railYs.includes(40.5), 'muted pads 0 and 1 get no rail');
});

test('drawTimetableContinuity: rows without a y, and junk options, are skipped safely', () => {
  const { parts } = computeTimetableSpans([{ pat: 0, bars: 4 }], PATS, PADS8);
  const g = mockCtx();
  drawTimetableContinuity(g, { w: 200, h: 180, partSpan: parts[0], rowYs: [null, NaN, 'x', { y: 80 }], col: COL });
  assertNoBadCoords(g);
  assert.doesNotThrow(() => drawTimetableContinuity(null, { w: 10, h: 10, partSpan: parts[0] }));
  assert.doesNotThrow(() => drawTimetableContinuity(mockCtx(), {}));
  assert.doesNotThrow(() => drawTimetableContinuity(mockCtx(), { w: 0, h: 0, partSpan: parts[0], rowYs: ROW_YS }));
  assert.doesNotThrow(() => drawTimetableContinuity(mockCtx(), { w: 100, h: 100, partSpan: { rows: null }, rowYs: null }));
  assert.doesNotThrow(() => drawTimetableContinuity(mockCtx(), { w: NaN, h: NaN, partSpan: parts[0], rowYs: ROW_YS }));
});

/* ========================================================================== *
 * 7. drawRailwayScoreCover (mocked context)
 * ========================================================================== */

const SCORE_SONG = [
  { name: 'Intro', pat: 0, bars: 4, mute: 0, tr: 0, mv: null },
  { name: 'Build', pat: 0, bars: 4, mute: 0, tr: 1, mv: ['v', 0, 1] },
  { name: 'Main', pat: 1, bars: 4, mute: 0b1, tr: 0, mv: ['f', 1, 0] },
  { name: 'Ending', pat: 1, bars: 4, mute: 0, tr: -1, mv: null },
];
const SCORE_ACC = [
  [0x1111, 0x0808, 0, 0, 0, 0, 0, 0],
  [0, 0x1010, 0x0101, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];
const SILS = Array.from({ length: 8 }, (_, r) =>
  r % 3 === 2 ? null : Float32Array.from({ length: 96 }, (_, k) => 0.2 + 0.7 * Math.abs(Math.sin((k + r) / 7))));

const SCORE_OPTS = {
  size: 1080,
  song: SCORE_SONG, pats: PATS, acc: SCORE_ACC, pads: PADS8, bpm: 128,
  meta: { tot: 16, usedRows: [0, 1, 2], scale: 'Minor', title: 'Night Mail', footer: '128 BPM  ·  Minor  ·  16 bars (0:30)' },
  pal: { main: '#5EB9F0', mainRgb: [94, 185, 240], hi: '#F4C83B', hiRgb: [244, 200, 59], scrRgb: [20, 18, 28], bg: '#0B0E18', bgRgb: [11, 14, 24] },
  col: COL,
  silhouettes: SILS,
  evalMove: (mv, u) => (mv && mv[0] === 'v' ? u : 1 - u),
};

test('drawRailwayScoreCover: renders the full plate — ground, border, masthead, axis, block', () => {
  const g = mockCtx();
  drawRailwayScoreCover(g, SCORE_OPTS);
  assertNoBadCoords(g);
  const texts = callsTo(g, 'fillText').map(c => c.args[0]);
  assert.ok(texts.includes('GRAPHICAL TIMETABLE · SCORE PLATE'), 'masthead cartouche');
  assert.ok(texts.includes('Night Mail'), 'bold italic title');
  assert.ok(texts.some(t => /128 BPM/.test(t) && /16 BARS/.test(t) && /0:30/.test(t)), 'BPM and duration');
  assert.ok(texts.includes('MP 01') && texts.includes('MP 05') && texts.includes('MP 13'), 'continuous milepost axis');
  assert.deepEqual(['INTRO', 'BUILD', 'MAIN', 'ENDING'].filter(s => texts.includes(s)), ['INTRO', 'BUILD', 'MAIN', 'ENDING'], 'section brackets');
  assert.ok(texts.includes('01 PAD0') || texts.some(t => /^01 /.test(t)), 'numbered station rails');
  assert.ok(texts.includes(SCORE_OPTS.meta.footer), 'footer prints verbatim in the title block');
  assert.ok(texts.includes('TITLE') && texts.includes('REV'), 'AAR revision block cells');
  assert.ok(texts.includes('DYNAMOMETER'), 'automation band is labelled');
  // Ground, double rule, and a balanced state stack.
  assert.ok(callsTo(g, 'fillRect').some(c => c.args[0] === 0 && c.args[2] === 1080 && c.args[3] === 1080), 'enamel ground fills the plate');
  assert.ok(callsTo(g, 'strokeRect').length >= 3, 'double-ruled plate border plus the title block');
  assert.equal(callsTo(g, 'save').length, callsTo(g, 'restore').length);
  // Hits and amber accent peaks are actually struck.
  assert.ok(callsTo(g, 'fillRect').length > 20, 'waveform hits are drawn');
  const fills = new Set(g.calls.filter(c => c.name === 'set:fillStyle').map(c => c.args[0]));
  assert.ok([...fills].some(v => v.startsWith('rgba(244,200,59')), 'amber accents present');
  assert.ok([...fills].some(v => v.startsWith('rgba(255,110,80')), 'coral hits present');
  // Automation curves: two parts carry a move.
  assert.ok(callsTo(g, 'stroke').length >= 4);
});

test('drawRailwayScoreCover: honours a custom plate size', () => {
  const g = mockCtx();
  drawRailwayScoreCover(g, { ...SCORE_OPTS, size: 540 });
  assertNoBadCoords(g);
  assert.ok(callsTo(g, 'fillRect').some(c => c.args[2] === 540 && c.args[3] === 540));
  g.calls.forEach(({ args }) => args.forEach(a => {
    if (typeof a === 'number') assert.ok(a >= -40 && a <= 580, `coordinate ${a} stays near the 540px plate`);
  }));
});

test('drawRailwayScoreCover: defaults to 1080 when size is absent or junk', () => {
  for (const size of [undefined, NaN, 'big', null, 0]) {
    const g = mockCtx();
    drawRailwayScoreCover(g, { ...SCORE_OPTS, size });
    assertNoBadCoords(g);
    assert.ok(callsTo(g, 'fillRect').some(c => c.args[2] === 1080), `size ${String(size)} falls back to 1080`);
  }
});

test('drawRailwayScoreCover: falls back to sounding rows when meta.usedRows is absent', () => {
  const g = mockCtx();
  drawRailwayScoreCover(g, { ...SCORE_OPTS, meta: { title: 'Untitled', footer: '' } });
  assertNoBadCoords(g);
  const stations = callsTo(g, 'fillText').map(c => c.args[0]).filter(t => /^0\d /.test(t));
  assert.ok(stations.length >= 1 && stations.length <= 8, 'derives its own station list');
});

test('drawRailwayScoreCover: an empty song still yields a complete, finite plate', () => {
  const g = mockCtx();
  drawRailwayScoreCover(g, { size: 1080, song: [], pats: [], acc: [], pads: [], bpm: 120, meta: {}, pal: {}, col: COL, silhouettes: [], evalMove: null });
  assertNoBadCoords(g);
  const texts = callsTo(g, 'fillText').map(c => c.args[0]);
  assert.ok(texts.includes('GRAPHICAL TIMETABLE · SCORE PLATE'));
  assert.ok(texts.includes('Patch to Song'), 'falls back to the default title');
  assert.ok(texts.includes('MP 01'), 'always rules at least one milepost');
  assert.equal(callsTo(g, 'save').length, callsTo(g, 'restore').length);
});

test('drawRailwayScoreCover: survives wholly malformed input', () => {
  assert.doesNotThrow(() => drawRailwayScoreCover(null, SCORE_OPTS));
  assert.doesNotThrow(() => drawRailwayScoreCover(undefined));
  assert.doesNotThrow(() => drawRailwayScoreCover(mockCtx()));
  assert.doesNotThrow(() => drawRailwayScoreCover(mockCtx(), {}));
  const g = mockCtx();
  drawRailwayScoreCover(g, {
    size: NaN,
    song: [null, { bars: 'x', pat: NaN, mv: 'v' }, 7],
    pats: null, acc: 'nope', pads: [undefined, {}, null],
    bpm: NaN,
    meta: { title: '   ', footer: null, usedRows: [NaN, 99, -3, 2] },
    pal: { main: 'not-a-colour' }, col: { time: '' },
    silhouettes: [new Float32Array(0), 'junk', null],
    evalMove: () => NaN,
  });
  assertNoBadCoords(g);
  assert.equal(callsTo(g, 'save').length, callsTo(g, 'restore').length);
});

test('drawRailwayScoreCover: a throwing evalMove is contained', () => {
  const g = mockCtx();
  assert.doesNotThrow(() => drawRailwayScoreCover(g, { ...SCORE_OPTS, evalMove: () => { throw new Error('boom'); } }));
  assertNoBadCoords(g);
});

test('drawRailwayScoreCover: works on a bare context with no gradients or metrics', () => {
  const bare = mockCtx({ gradients: false, metrics: false });
  assert.doesNotThrow(() => drawRailwayScoreCover(bare, SCORE_OPTS));
  assertNoBadCoords(bare);
  assert.ok(callsTo(bare, 'fillText').map(c => c.args[0]).includes('Night Mail'));
});

test('drawRailwayScoreCover: is deterministic across runs', () => {
  const a = mockCtx(), b = mockCtx();
  drawRailwayScoreCover(a, SCORE_OPTS);
  drawRailwayScoreCover(b, SCORE_OPTS);
  assert.deepEqual(a.calls, b.calls);
});

/* -------------------------------------------------------------------------- *
 * 7b. Wall-print polish: density-weighted rails, dynamometer contour, bar counts
 * -------------------------------------------------------------------------- */

/** The `lineWidth` set immediately after a given `strokeStyle` (see `rule`). */
function widthAfterStroke(g, color) {
  const widths = [];
  g.calls.forEach((call, i) => {
    if (call.name !== 'set:strokeStyle' || call.args[0] !== color) return;
    const next = g.calls[i + 1];
    if (next && next.name === 'set:lineWidth') widths.push(next.args[0]);
  });
  return widths;
}

/** The `fillStyle` in force for each `fill()` call. */
function fillStylesAtFill(g) {
  const out = [];
  let current = '';
  for (const { name, args } of g.calls) {
    if (name === 'set:fillStyle') current = args[0];
    else if (name === 'fill') out.push(current);
  }
  return out;
}

test('railWeight: rhythmic density sets rail weight, 1.5 for sparse up to 4 for dense', () => {
  // A silent mask draws no rail at all, so it has no weight.
  assert.equal(railWeight(0), 0);
  // 1-2 hits sit on the floor; 12-16 hits sit on the ceiling.
  for (const sparse of [0x0001, 0x8000, 0x8080]) assert.equal(railWeight(sparse), 1.5, `mask ${sparse}`);
  for (const dense of [0x0fff, 0x7fff, 0xffff]) assert.equal(railWeight(dense), 4, `mask ${dense}`);
  // Four-on-the-floor lands squarely between the two.
  assert.equal(railWeight(0x8888), 2);
  // Strictly increasing in between, and finite everywhere.
  let prev = -1;
  for (let hits = 1; hits <= 16; hits++) {
    const w = railWeight((1 << hits) - 1);
    assert.ok(Number.isFinite(w) && w >= 1.5 && w <= 4, `${hits} hits -> ${w}`);
    assert.ok(w >= prev, `${hits} hits must not be lighter than ${hits - 1}`);
    prev = w;
  }
  // Total on junk: nothing throws, nothing goes non-finite.
  for (const junk of [null, undefined, NaN, 'x', {}, -1, 1e30]) {
    assert.ok(Number.isFinite(railWeight(junk)), `railWeight(${String(junk)})`);
  }
});

test('drawRailwayScoreCover: presence rails are stroked in proportion to density', () => {
  const plate = pats => {
    const g = mockCtx();
    drawRailwayScoreCover(g, {
      ...SCORE_OPTS,
      song: [{ name: 'Main', pat: 0, bars: 4, mute: 0, mv: null }],
      pats, acc: [], meta: { ...SCORE_OPTS.meta, usedRows: [0] },
    });
    assertNoBadCoords(g);
    // The brightened presence rail is the only stroke in this colour.
    return widthAfterStroke(g, 'rgba(94,185,240,0.55)');
  };

  const sparse = plate([[0x0001, 0, 0, 0, 0, 0, 0, 0]]);
  const dense = plate([[0xffff, 0, 0, 0, 0, 0, 0, 0]]);
  const four = plate([[0x8888, 0, 0, 0, 0, 0, 0, 0]]);

  assert.deepEqual(sparse, [1.5], 'a one-hit part draws the thinnest rail');
  assert.deepEqual(dense, [4], 'a sixteenth part draws the heaviest rail');
  assert.deepEqual(four, [2], 'four-on-the-floor sits in between');
  assert.ok(sparse[0] < four[0] && four[0] < dense[0], 'weight rises with density');

  // The full fixture carries both a 16-hit kick and a 4-hit hat, so one plate
  // shows the whole range at once.
  const g = mockCtx();
  drawRailwayScoreCover(g, SCORE_OPTS);
  const widths = new Set(widthAfterStroke(g, 'rgba(94,185,240,0.55)'));
  assert.ok(widths.has(4), 'the 0xffff kick rail is heavy');
  assert.ok(widths.has(2), 'the 0x8888 hat rail is light');
});

test('drawRailwayScoreCover: dynamometer curves sit on a translucent filled contour', () => {
  const g = mockCtx();
  drawRailwayScoreCover(g, SCORE_OPTS);
  assertNoBadCoords(g);

  // One contour per automated part: amber for a volume move, sky for a filter move.
  const contours = fillStylesAtFill(g).filter(v => /,0\.16\)$/.test(v));
  assert.deepEqual(contours.sort(), ['rgba(244,200,59,0.16)', 'rgba(94,185,240,0.16)'],
    'both automation lanes are filled at 0.16 alpha');

  // Each contour closes down to the dynamometer floor (plotBot + 54 at 1080px).
  const dynBot = 1080 - 248 + 54;
  assert.ok(callsTo(g, 'moveTo').some(c => c.args[1] === dynBot), 'contour starts on the lane floor');
  assert.ok(callsTo(g, 'lineTo').some(c => c.args[1] === dynBot), 'contour returns to the lane floor');
  // The curve is still stroked on top of its own fill.
  assert.ok(g.calls.some(c => c.name === 'set:strokeStyle' && c.args[0] === COL.time));
  assert.ok(g.calls.some(c => c.name === 'set:strokeStyle' && c.args[0] === COL.mod));

  // A song with no automation at all draws no contour and still balances.
  const bare = mockCtx();
  drawRailwayScoreCover(bare, { ...SCORE_OPTS, evalMove: null });
  assert.equal(fillStylesAtFill(bare).filter(v => /,0\.16\)$/.test(v)).length, 0);
  assert.equal(callsTo(bare, 'save').length, callsTo(bare, 'restore').length);
});

test('drawRailwayScoreCover: section brackets carry a bar-count sub-caption when it fits', () => {
  const g = mockCtx();
  drawRailwayScoreCover(g, SCORE_OPTS);
  const texts = callsTo(g, 'fillText').map(c => c.args[0]);
  assert.equal(texts.filter(t => t === '4B').length, 4, 'all four 4-bar sections are captioned');
  // The caption sits below its section word, inside the axis gutter.
  const word = callsTo(g, 'fillText').find(c => c.args[0] === 'INTRO');
  const cap = callsTo(g, 'fillText').find(c => c.args[0] === '4B');
  assert.equal(cap.args[1], word.args[1], 'flush with the bracket label');
  assert.equal(cap.args[2], word.args[2] + 12, 'one line under the bracket label');

  // Mixed lengths print their own duration.
  const mixed = mockCtx();
  drawRailwayScoreCover(mixed, {
    ...SCORE_OPTS,
    song: [{ name: 'Intro', pat: 0, bars: 8 }, { name: 'Main', pat: 0, bars: 16 }],
  });
  const mixedTexts = callsTo(mixed, 'fillText').map(c => c.args[0]);
  assert.ok(mixedTexts.includes('8B') && mixedTexts.includes('16B'));

  // Too narrow to hold it: the caption is dropped, never crowded on top of the rule.
  const tight = mockCtx();
  drawRailwayScoreCover(tight, {
    ...SCORE_OPTS,
    song: Array.from({ length: 64 }, (_, i) => ({ name: `P${i}`, pat: 0, bars: 1 })),
  });
  assertNoBadCoords(tight);
  assert.ok(!callsTo(tight, 'fillText').map(c => c.args[0]).includes('1B'),
    'a 12px-wide bracket prints no sub-caption');
});

/* ========================================================================== *
 * 8. Cross-cutting invariants
 * ========================================================================== */

test('pure helpers never mutate their inputs', () => {
  const song = [{ name: 'Intro', pat: 0, bars: 4, mute: 0 }];
  const pats = PATS.map(row => [...row]);
  const pads = PADS8.map(p => ({ ...p }));
  const events = [ev(10, 'A'), ev(20, 'B', 'cable')];
  const songSnap = JSON.stringify(song), patsSnap = JSON.stringify(pats), padsSnap = JSON.stringify(pads), evSnap = JSON.stringify(events);
  computeTimetableSpans(song, pats, pads);
  projectRegisterEvents(events, 0, 100, 400);
  drawRailwayScoreCover(mockCtx(), { ...SCORE_OPTS, song, pats, pads });
  assert.equal(JSON.stringify(song), songSnap);
  assert.equal(JSON.stringify(pats), patsSnap);
  assert.equal(JSON.stringify(pads), padsSnap);
  assert.equal(JSON.stringify(events), evSnap);
});

test('every draw helper leaves the context state balanced', () => {
  const run = fn => { const g = mockCtx(); fn(g); assert.equal(callsTo(g, 'save').length, callsTo(g, 'restore').length); };
  run(g => drawSpeedSlopeOverlay(g, { rate: 2, x0: 0, x1: 100, yTop: 0, yBot: 50, playFrac: 0.5, col: COL }));
  run(g => drawTelegraphRegister(g, { w: 200, h: 80, events: [ev(1, 'A')], startMs: 0, endMs: 10, col: COL }));
  run(g => {
    const { parts } = computeTimetableSpans([{ pat: 0, bars: 4 }], PATS, PADS8);
    drawTimetableContinuity(g, { w: 200, h: 100, partSpan: parts[0], rowYs: ROW_YS, col: COL });
  });
  run(g => drawRailwayScoreCover(g, SCORE_OPTS));
});
