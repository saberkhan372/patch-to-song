import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_POINTS_PER_SEC,
  KEY_EDIT_DEBOUNCE_MS,
  createMovementRibbon,
  isLogLane,
  valueToNorm,
  normToValue,
  valueAt,
  normalizeLane,
  normalizeMovement,
  movementsEqual,
  decidePointerDown,
  createKeyEditBuffer,
  applyDrawStroke,
  applyEraseStroke,
  applySmoothStroke,
  movePoint,
  deletePoint,
  pointAriaValueNow,
  formatPointAnnouncement,
} from '../movement-ribbon.mjs';

const near = (a, b, eps, msg = '') =>
  assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${b} ± ${eps}, got ${a}`);

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const val of Object.values(obj)) deepFreeze(val);
  return obj;
}

function assertValidLane(lane, len) {
  assert.ok(Array.isArray(lane.points) && lane.points.length >= 1, 'at least one point');
  assert.equal(lane.points[0].at, 0, 'first point at 0');
  for (let i = 0; i < lane.points.length; i++) {
    const p = lane.points[i];
    assert.ok(Number.isInteger(p.at), `at must be integer, got ${p.at}`);
    assert.ok(p.at >= 0 && p.at < len, `at out of range: ${p.at}`);
    assert.ok(Number.isFinite(p.v), `v must be finite, got ${p.v}`);
    assert.ok(p.v >= lane.lo - 1e-9 && p.v <= lane.hi + 1e-9, `v out of [${lane.lo}, ${lane.hi}]: ${p.v}`);
    if (i > 0) assert.ok(p.at > lane.points[i - 1].at, `points must be strictly sorted at index ${i}`);
  }
}

function makeSweep() {
  return {
    len: 96000,
    sr: 48000,
    lanes: [
      {
        key: 'cutoff',
        label: 'Filter cutoff',
        lo: 80,
        hi: 12800,
        curve: 'log',
        points: [
          { at: 0, v: 200 },
          { at: 24000, v: 800 },
          { at: 48000, v: 3200 },
          { at: 72000, v: 1600 },
        ],
      },
      {
        key: 'res',
        label: 'Resonance',
        lo: 0,
        hi: 1,
        curve: 'lin',
        points: [
          { at: 0, v: 0.2 },
          { at: 48000, v: 0.7 },
        ],
      },
    ],
  };
}

test('a draw stroke changes only its own time range and leaves everything outside identical', () => {
  const orig = makeSweep();
  const t0 = 20000, t1 = 40000;
  const next = applyDrawStroke(orig, 0, [
    { at: t0, v: 5000 },
    { at: 30000, v: 6400 },
    { at: t1, v: 4000 },
  ]);
  assertValidLane(next.lanes[0], next.len);
  assertValidLane(next.lanes[1], next.len);

  // Every sample before t0 and after t1 must hold the exact original value.
  for (let s = 0; s < t0; s += 317) {
    assert.equal(valueAt(next.lanes[0], s), valueAt(orig.lanes[0], s), `before t0 at ${s}`);
  }
  assert.equal(valueAt(next.lanes[0], t0 - 1), valueAt(orig.lanes[0], t0 - 1), 'just before t0');
  assert.equal(valueAt(next.lanes[0], t1 + 1), valueAt(orig.lanes[0], t1 + 1), 'just after t1');
  for (let s = t1 + 1; s < orig.len; s += 317) {
    assert.equal(valueAt(next.lanes[0], s), valueAt(orig.lanes[0], s), `after t1 at ${s}`);
  }
  // Inside [t0, t1], the drawn curve took effect.
  near(valueAt(next.lanes[0], 30000), 6400, 120, 'midpoint of drawn stroke');
  // Other lane is untouched.
  assert.deepEqual(next.lanes[1], orig.lanes[1]);
});

test('a fast draw stroke fills gaps cleanly and works right-to-left or backtracking', () => {
  const orig = {
    len: 48000,
    sr: 48000,
    lanes: [{ key: 'mix', label: 'Mix', lo: 0, hi: 1, curve: 'lin', points: [{ at: 0, v: 0 }] }],
  };
  // Fast stroke with only two endpoints spanning 0.5 s (24000 samples).
  const fast = applyDrawStroke(orig, 0, [{ at: 4000, v: 0.2 }, { at: 28000, v: 0.8 }]);
  assertValidLane(fast.lanes[0], fast.len);
  near(valueAt(fast.lanes[0], 16000), 0.5, 0.03, 'interpolated midpoint has no gap');
  assert.equal(valueAt(fast.lanes[0], 3999), 0);
  assert.equal(valueAt(fast.lanes[0], 28001), 0);

  // Right-to-left stroke.
  const rtl = applyDrawStroke(orig, 0, [{ at: 28000, v: 0.9 }, { at: 4000, v: 0.1 }]);
  assertValidLane(rtl.lanes[0], rtl.len);
  near(valueAt(rtl.lanes[0], 4000), 0.1, 0.03);
  near(valueAt(rtl.lanes[0], 16000), 0.5, 0.03);

  // Backtracking: later pass overwrites earlier pass in overlapped region.
  const back = applyDrawStroke(orig, 0, [
    { at: 4000, v: 0.9 },
    { at: 24000, v: 0.9 },
    { at: 12000, v: 0.2 },
  ]);
  near(valueAt(back.lanes[0], 18000), 0.55, 0.05);
  near(valueAt(back.lanes[0], 6000), 0.9, 0.02);
});

test('erase holds the value from just before the erased stretch and restores after', () => {
  const orig = makeSweep();
  // Erase across [10000, 60000]: value at 9999 is 200; value at 60001 is 3200.
  const erased = applyEraseStroke(orig, 0, 10000, 60000);
  assertValidLane(erased.lanes[0], erased.len);

  for (let s = 0; s <= 60000; s += 500) {
    assert.equal(valueAt(erased.lanes[0], s), 200, `held before-value at ${s}`);
  }
  assert.equal(valueAt(erased.lanes[0], 60001), 3200, 'restored immediately after erase');
  assert.equal(valueAt(erased.lanes[0], 72000), 1600, 'later points preserved');

  // Erasing from sample 0 keeps point at 0 and holds its value.
  const fromZero = applyEraseStroke(orig, 0, 0, 30000);
  assertValidLane(fromZero.lanes[0], fromZero.len);
  assert.equal(fromZero.lanes[0].points[0].at, 0);
  assert.equal(valueAt(fromZero.lanes[0], 25000), 200);
  assert.equal(valueAt(fromZero.lanes[0], 30001), 800);
});

test('smooth rounds only what the stroke covers and leaves outside untouched', () => {
  const orig = {
    len: 48000,
    sr: 48000,
    lanes: [{
      key: 'lvl',
      label: 'Level',
      lo: 0,
      hi: 1,
      curve: 'lin',
      points: [
        { at: 0, v: 0.1 },
        { at: 12000, v: 0.1 },
        { at: 20000, v: 0.9 },
        { at: 22000, v: 0.1 },
        { at: 24000, v: 0.9 },
        { at: 36000, v: 0.2 },
      ],
    }],
  };
  const smoothed = applySmoothStroke(orig, 0, 16000, 28000);
  assertValidLane(smoothed.lanes[0], smoothed.len);

  // Outside [16000, 28000] is untouched.
  assert.equal(valueAt(smoothed.lanes[0], 15999), 0.1);
  assert.equal(valueAt(smoothed.lanes[0], 28001), 0.9);
  assert.equal(valueAt(smoothed.lanes[0], 36000), 0.2);

  // Inside [16000, 28000], the sharp 0.1 dip at 22000 is rounded upward.
  const midVal = valueAt(smoothed.lanes[0], 22000);
  assert.ok(midVal > 0.25 && midVal < 0.85, `expected rounded midpoint, got ${midVal}`);

  // Smoothing a flat stretch keeps it flat.
  const flat = applySmoothStroke(orig, 0, 1000, 10000);
  for (let s = 0; s < 12000; s += 500) {
    near(valueAt(flat.lanes[0], s), 0.1, 1e-9);
  }
});

test('log lanes map equal heights to equal ratios and interpolate/smooth geometrically', () => {
  const lane = { key: 'f', label: 'Cutoff', lo: 100, hi: 10000, curve: 'log', points: [{ at: 0, v: 100 }] };
  assert.equal(isLogLane(lane), true);
  // 100 -> 1000 -> 10000 are equal 10x ratios, so 1000 sits at height 0.5.
  near(valueToNorm(1000, lane), 0.5, 1e-9);
  near(normToValue(0.5, lane), 1000, 1e-6);
  near(valueToNorm(1000, lane) - valueToNorm(100, lane), valueToNorm(10000, lane) - valueToNorm(1000, lane), 1e-9);

  // Draw stroke across a log lane interpolates through the geometric mean (1000, not 5050).
  const mov = { len: 48000, sr: 48000, lanes: [lane] };
  const drawn = applyDrawStroke(mov, 0, [{ at: 0, v: 100 }, { at: 40000, v: 10000 }]);
  near(valueAt(drawn.lanes[0], 20000), 1000, 40, 'log draw midpoint is geometric mean');

  // Smooth over a log step from 100 to 10000 rounds near 1000 at the step edge.
  const stepMov = {
    len: 48000,
    sr: 48000,
    lanes: [{ ...lane, points: [{ at: 0, v: 100 }, { at: 24000, v: 10000 }] }],
  };
  const sm = applySmoothStroke(stepMov, 0, 12000, 36000);
  const atEdge = valueAt(sm.lanes[0], 24000);
  assert.ok(atEdge > 500 && atEdge < 2500, `expected geometric smoothing around 1000, got ${atEdge}`);
});

test('point rate limit: dense strokes and smooth never add more than ~60 points a second', () => {
  const sr = 48000;
  const orig = {
    len: sr * 2,
    sr,
    lanes: [{ key: 'x', label: 'X', lo: 0, hi: 1, curve: 'lin', points: [{ at: 0, v: 0.5 }] }],
  };
  // Feed 1000 samples over 1 second (samples 10000..58000).
  const dense = [];
  for (let i = 0; i <= 1000; i++) {
    dense.push({ at: 10000 + Math.round((i / 1000) * sr), v: 0.5 + 0.4 * Math.sin(i * 0.2) });
  }
  const drawn = applyDrawStroke(orig, 0, dense);
  assertValidLane(drawn.lanes[0], drawn.len);
  const inRange = drawn.lanes[0].points.filter(p => p.at >= 10000 && p.at <= 10000 + sr);
  assert.ok(inRange.length <= MAX_POINTS_PER_SEC + 1, `expected <= ${MAX_POINTS_PER_SEC + 1} pts/s, got ${inRange.length}`);

  const smoothed = applySmoothStroke(drawn, 0, 10000, 10000 + sr);
  const smInRange = smoothed.lanes[0].points.filter(p => p.at >= 10000 && p.at <= 10000 + sr);
  assert.ok(smInRange.length <= MAX_POINTS_PER_SEC + 1, `smooth expected <= ${MAX_POINTS_PER_SEC + 1} pts/s, got ${smInRange.length}`);
});

test('never mutates the input movement object or arrays', () => {
  const orig = deepFreeze(makeSweep());
  const samples = deepFreeze([{ at: 5000, v: 1000 }, { at: 15000, v: 4000 }]);

  const a = normalizeMovement(orig);
  const b = applyDrawStroke(orig, 0, samples);
  const c = applyEraseStroke(orig, 0, 10000, 30000);
  const d = applySmoothStroke(orig, 0, 10000, 50000);
  const e = movePoint(orig, 0, 1, { dAt: 500, dNorm: 0.1 }).movement;
  const f = deletePoint(orig, 0, 1).movement;

  for (const res of [a, b, c, d, e, f]) {
    assert.notEqual(res, orig);
    assert.notEqual(res.lanes, orig.lanes);
    assert.notEqual(res.lanes[0], orig.lanes[0]);
    assert.notEqual(res.lanes[0].points, orig.lanes[0].points);
  }
});

test('keyboard helpers move and delete points safely and format spoken labels', () => {
  const orig = makeSweep();
  // Point 0 cannot move in time, only in value.
  const moved0 = movePoint(orig, 0, 0, { dAt: 1000, dNorm: 0.25 });
  assert.equal(moved0.movement.lanes[0].points[0].at, 0);
  assert.ok(moved0.movement.lanes[0].points[0].v > orig.lanes[0].points[0].v);

  // Interior point clamps between neighbors.
  const moved1 = movePoint(orig, 0, 1, { dAt: 999999, dNorm: 0 });
  assert.equal(moved1.movement.lanes[0].points[1].at, 47999);

  // Point 0 cannot be deleted; interior point can.
  assert.equal(deletePoint(orig, 0, 0).movement.lanes[0].points.length, 4);
  assert.equal(deletePoint(orig, 0, 1).movement.lanes[0].points.length, 3);

  // Spoken label includes lane name, time, and value.
  const withBeats = formatPointAnnouncement(orig, 0, 2, 8);
  assert.match(withBeats, /Filter cutoff/);
  assert.match(withBeats, /bar 2, beat 1/);
  assert.match(withBeats, /1\.00 seconds/);
  assert.match(withBeats, /3200/);

  const noBeats = formatPointAnnouncement(orig, 1, 0, null);
  assert.match(noBeats, /Resonance/);
  assert.match(noBeats, /0\.00 seconds/);
  assert.match(noBeats, /0\.20/);
});

test('awkward and malformed inputs never throw and always produce valid normalized output', () => {
  const junk = [undefined, null, {}, { len: -5, sr: NaN, lanes: 'nope' }, { len: 0, sr: 0, lanes: [null, 42] }];
  for (const j of junk) {
    const m = normalizeMovement(j);
    assert.ok(m.len >= 1 && m.sr > 0 && Array.isArray(m.lanes));
    for (const l of m.lanes) assertValidLane(l, m.len);
  }

  // Unsorted, duplicate, out-of-bounds, NaN points, swapped lo/hi, log lane with lo <= 0.
  const weird = normalizeLane({
    key: '',
    label: '',
    lo: 10,
    hi: -5,
    curve: 'log',
    points: [
      { at: 500, v: 999 },
      { at: 10.6, v: 2 },
      { at: 11, v: 3 },
      { at: -20, v: -999 },
      { at: NaN, v: 1 },
      null,
    ],
  }, 100);
  assertValidLane(weird, 100);
  assert.equal(weird.lo, -5);
  assert.equal(weird.hi, 10);
  assert.equal(isLogLane(weird), false, 'log with lo <= 0 falls back safely to linear');
  near(valueToNorm(2.5, weird), 0.5, 1e-9);

  // Operations with out-of-range lane index or bad samples never throw.
  const base = makeSweep();
  assert.deepEqual(applyDrawStroke(base, 99, [{ at: 0, v: 1 }]).lanes, base.lanes);
  assert.deepEqual(applyDrawStroke(base, 0, [null, { at: NaN, v: Infinity }]).lanes, base.lanes);
  assert.deepEqual(applyEraseStroke(base, 0, NaN, 1000).lanes, base.lanes);
  assert.deepEqual(applySmoothStroke(base, 0, 500, 500).lanes, base.lanes);

  // createMovementRibbon with null host returns safe no-op handle in Node (no DOM).
  const ribbon = createMovementRibbon(null);
  ribbon.set(base, { beats: 8 });
  ribbon.playhead(0.5);
  ribbon.destroy();
});

test('a tap or press spanning at most one grid step (1/60 s) changes nothing with any tool', () => {
  const orig = makeSweep(); // sr = 48000 -> 1 grid step = 800 samples
  const tap = applyDrawStroke(orig, 0, [{ at: 38400, v: 7249 }]);
  assert.equal(movementsEqual(tap, orig), true, 'single-sample draw tap changes nothing');

  const shortDraw = applyDrawStroke(orig, 0, [{ at: 38400, v: 7249 }, { at: 39200, v: 9000 }]);
  assert.equal(movementsEqual(shortDraw, orig), true, 'exact 1-step draw changes nothing');

  const shortErase = applyEraseStroke(orig, 0, 23800, 24600);
  assert.equal(movementsEqual(shortErase, orig), true, '1-step erase changes nothing');

  const shortSmooth = applySmoothStroke(orig, 0, 23800, 24600);
  assert.equal(movementsEqual(shortSmooth, orig), true, '1-step smooth changes nothing');

  // Spanning more than 1 grid step (801 samples) DOES apply.
  const realDraw = applyDrawStroke(orig, 0, [{ at: 38400, v: 7249 }, { at: 39201, v: 7249 }]);
  assert.equal(movementsEqual(realDraw, orig), false, 'stroke > 1 grid step applies');

  // Drawing the exact same value that is already there produces an equal movement (no-op).
  const sameDraw = applyDrawStroke(orig, 0, [{ at: 1000, v: 200 }, { at: 10000, v: 200 }]);
  assert.equal(movementsEqual(sameDraw, orig), true, 'identical result detected as equal');
});

test('palm-first pointer takeover: pen takes over from touch, touch never takes over from pen', () => {
  // No active stroke
  assert.equal(decidePointerDown(null, { pointerType: 'touch', isPrimary: true, width: 20, height: 20 }), 'start');
  assert.equal(decidePointerDown(null, { pointerType: 'pen', isPrimary: true }), 'start');
  assert.equal(decidePointerDown(null, { pointerType: 'touch', isPrimary: false }), 'ignore');
  assert.equal(decidePointerDown(null, { pointerType: 'touch', width: 90, height: 90, isPrimary: true }), 'ignore');
  assert.equal(decidePointerDown(null, { pointerType: 'mouse', button: 2 }), 'ignore');

  // Touch active -> pen lands: pen takes over!
  assert.equal(decidePointerDown('touch', { pointerType: 'pen' }), 'takeover');
  // Touch active -> second touch lands: ignored!
  assert.equal(decidePointerDown('touch', { pointerType: 'touch', isPrimary: true }), 'ignore');
  // Pen active -> touch lands: ignored until pen lifts!
  assert.equal(decidePointerDown('pen', { pointerType: 'touch', isPrimary: true }), 'ignore');
  // Pen active -> another pen: ignored!
  assert.equal(decidePointerDown('pen', { pointerType: 'pen' }), 'ignore');
});

test('keyboard edit buffer debounces rapid nudges to one edit after 400 ms, flushes on blur/pointer, drops on cancel', () => {
  const orig = makeSweep();
  let scheduledFn = null, scheduledMs = null, cleared = 0, idSeq = 1;
  const committed = [];
  const buf = createKeyEditBuffer(m => committed.push(m), {
    setTimer(fn, ms) { scheduledFn = fn; scheduledMs = ms; return idSeq++; },
    clearTimer() { cleared++; scheduledFn = null; },
  });

  // Three rapid nudges coalesce into one pending edit at 400 ms.
  const m1 = movePoint(orig, 0, 1, { dNorm: 0.02 }).movement;
  const m2 = movePoint(m1, 0, 1, { dNorm: 0.02 }).movement;
  const m3 = movePoint(m2, 0, 1, { dNorm: 0.02 }).movement;
  buf.record(orig, m1);
  buf.record(m1, m2);
  buf.record(m2, m3);
  assert.equal(scheduledMs, KEY_EDIT_DEBOUNCE_MS);
  assert.equal(committed.length, 0);
  assert.equal(buf.pending, true);
  assert.ok(cleared >= 2, 'earlier timers cleared');

  // Timer fires -> single commit with final movement m3.
  scheduledFn();
  assert.equal(committed.length, 1);
  assert.equal(movementsEqual(committed[0], m3), true);
  assert.equal(buf.pending, false);

  // Flush immediately (blur / pointerdown).
  const m4 = movePoint(m3, 0, 1, { dNorm: 0.05 }).movement;
  buf.record(m3, m4);
  assert.equal(buf.flush(), true);
  assert.equal(committed.length, 2);

  // Cancel (set() / destroy()) drops pending edit without calling onEdit.
  const m5 = movePoint(m4, 0, 1, { dNorm: 0.05 }).movement;
  buf.record(m4, m5);
  buf.cancel();
  assert.equal(buf.pending, false);
  assert.equal(committed.length, 2);

  // Nudging up then back down to baseline before flush stays quiet.
  buf.record(m4, m5);
  buf.record(m5, m4);
  assert.equal(buf.flush(), false);
  assert.equal(committed.length, 2);
});

test('slider aria-valuenow maps point height to 0..100 for both linear and log lanes', () => {
  const mov = {
    len: 48000,
    sr: 48000,
    lanes: [
      { key: 'log', label: 'Cutoff', lo: 100, hi: 10000, curve: 'log', points: [{ at: 0, v: 100 }, { at: 16000, v: 1000 }, { at: 32000, v: 10000 }] },
      { key: 'lin', label: 'Res', lo: 0, hi: 1, curve: 'lin', points: [{ at: 0, v: 0.25 }, { at: 24000, v: 0.75 }] },
    ],
  };
  assert.equal(pointAriaValueNow(mov, 0, 0), 0);
  assert.equal(pointAriaValueNow(mov, 0, 1), 50);
  assert.equal(pointAriaValueNow(mov, 0, 2), 100);
  assert.equal(pointAriaValueNow(mov, 1, 0), 25);
  assert.equal(pointAriaValueNow(mov, 1, 1), 75);
});
