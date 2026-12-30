import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createPerformYard, computeYardLayout } from '../perform-yard.mjs';

function makeAmp(peak = 0.9) {
  const a = new Float32Array(96);
  for (let i = 0; i < 96; i++) a[i] = peak * Math.exp(-3 * (i / 95));
  return a;
}

function makeTeeth(val = 0.5) {
  const t = new Float32Array(96);
  t.fill(val);
  return t;
}

function makeMix(freq = 28) {
  const m = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const u = i / 1024;
    m[i] = 0.5 * Math.sin(u * Math.PI * 8) + 0.4 * Math.sin(u * Math.PI * freq);
  }
  return m;
}

function makeFeed(overrides = {}) {
  const pads = [
    { name: 'Kick', pos: null, bright: 0.15, sec: 0.4, amp: makeAmp(0.95), teeth: makeTeeth(0.1), rev: false, held: false },
    { name: 'Snare', pos: null, bright: 0.6, sec: 0.25, amp: makeAmp(0.8), teeth: makeTeeth(0.65), rev: false, held: false },
    { name: 'Hat', pos: null, bright: 0.9, sec: 0.08, amp: makeAmp(0.6), teeth: makeTeeth(0.95), rev: false, held: false },
    { name: 'Bass', pos: null, bright: 0.4, sec: 0.6, amp: makeAmp(0.85), teeth: makeTeeth(0.35), rev: false, held: false },
    null, null, null, null,
  ];
  return {
    alive: true,
    playing: true,
    mode: 'loop',
    bpm: 116,
    swing: 0,
    step: 0,
    bar: 0,
    block: -1,
    level: 0.65,
    mix: makeMix(),
    pads,
    synth: { level: 0, on: false },
    desk: { filter: false, x: 1, y: 0, lever: null },
    ...overrides,
  };
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w - 0.01 && a.x + a.w > b.x + 0.01 && a.y < b.y + b.h - 0.01 && a.y + a.h > b.y + 0.01;
}

function mockCtx() {
  const texts = [];
  const fonts = [];
  let shadowBlurSet = false;
  let gradientCalled = false;
  const ctx = {
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    fillStyle: '',
    strokeStyle: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    _font: '',
    set font(v) { this._font = v; fonts.push(v); },
    get font() { return this._font; },
    set shadowBlur(v) { if (v) shadowBlurSet = true; },
    get shadowBlur() { return 0; },
    createLinearGradient() { gradientCalled = true; return { addColorStop() {} }; },
    createRadialGradient() { gradientCalled = true; return { addColorStop() {} }; },
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo(x, y) { assert.ok(Number.isFinite(x) && Number.isFinite(y)); },
    lineTo(x, y) { assert.ok(Number.isFinite(x) && Number.isFinite(y)); },
    arc(x, y, r) { assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(r) && r >= 0); },
    rect(x, y, w, h) { assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h)); },
    fillRect(x, y, w, h) { assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h)); },
    strokeRect(x, y, w, h) { assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h)); },
    fill() {},
    stroke() {},
    fillText(t, x, y) {
      assert.ok(Number.isFinite(x) && Number.isFinite(y));
      texts.push({ text: String(t), font: this._font, x, y });
    },
    measureText(t) { return { width: String(t).length * 7.5 }; },
    get texts() { return texts; },
    get fonts() { return fonts; },
    get shadowBlurSet() { return shadowBlurSet; },
    get gradientCalled() { return gradientCalled; },
  };
  return ctx;
}

test('layout has zero overlaps, valid 45-degree ladder, and font minimums across five sizes', () => {
  const sizes = [
    [340, 150],
    [360, 170],
    [760, 300],
    [1280, 420],
    [1900, 600],
  ];
  const yard = createPerformYard();

  for (const [w, h] of sizes) {
    const lay = yard.layout(w, h);
    assert.equal(lay.tracks.length, 9, `9 tracks at ${w}x${h}`);
    assert.ok(lay.fontSize >= 11, `fontSize >= 11 at ${w}x${h}, got ${lay.fontSize}`);
    assert.ok(lay.outFontSize >= 11, `outFontSize >= 11 at ${w}x${h}`);
    if (w > 1000) {
      assert.ok(lay.fontSize >= 14, `wide fontSize >= 14 at ${w}x${h}, got ${lay.fontSize}`);
      assert.ok(lay.outFontSize >= 14, `wide outFontSize >= 14 at ${w}x${h}`);
    }

    // Left-to-right zone monotonicity
    assert.ok(lay.labelRect.x >= 0);
    assert.ok(lay.labelRect.x + lay.labelRect.w < lay.sidingX0, `label before siding at ${w}x${h}`);
    assert.ok(lay.sidingX0 < lay.signalX, `siding before signal at ${w}x${h}`);
    assert.ok(lay.signalX < lay.ladderStartX, `signal before ladder at ${w}x${h}`);
    assert.ok(lay.ladderStartX < lay.mergeX, `ladder before merge at ${w}x${h}`);
    assert.ok(lay.mergeX < lay.gate.x0, `merge before gate at ${w}x${h}`);
    assert.ok(lay.gate.x0 < lay.gate.x1, `gate positive width at ${w}x${h}`);
    assert.ok(lay.gate.x1 < lay.main.x1, `gate before main end at ${w}x${h}`);
    assert.ok(lay.main.x1 <= lay.platform.x, `main before platform at ${w}x${h}`);
    assert.ok(lay.platform.x + lay.platform.w <= w, `platform inside width at ${w}x${h}`);

    // No overlapping labels, no overlapping hit boxes, exact 45-degree switches
    for (let i = 0; i < lay.tracks.length; i++) {
      const a = lay.tracks[i];
      assert.ok(a.labelBox.y >= 0 && a.labelBox.y + a.labelBox.h <= h, `label ${i} in bounds at ${w}x${h}`);
      const dx = lay.mergeX - a.switchX;
      const dy = Math.abs(lay.mainY - a.y);
      assert.ok(Math.abs(dx - dy) <= 1.5, `45-deg ladder on track ${i} at ${w}x${h}: dx=${dx}, dy=${dy}`);

      if (!a.isSynth) {
        assert.ok(!rectsOverlap(a.hitSignal, a.hitSiding), `signal & siding disjoint on pad ${i} at ${w}x${h}`);
        assert.ok(a.hitSignal.w >= 36, `signal hit width generous at ${w}x${h}: ${a.hitSignal.w}`);
        if (lay.rowPitch >= 44) {
          assert.ok(a.hitSignal.h >= 44 && a.hitSignal.w >= 44, `>=44px touch target at ${w}x${h}`);
          assert.ok(a.hitSiding.h >= 44 && a.hitSiding.w >= 44, `>=44px siding target at ${w}x${h}`);
        }
      }

      for (let j = i + 1; j < lay.tracks.length; j++) {
        const b = lay.tracks[j];
        assert.ok(!rectsOverlap(a.labelBox, b.labelBox), `labels ${i}&${j} overlap at ${w}x${h}`);
        if (a.hitSignal && b.hitSignal) {
          assert.ok(!rectsOverlap(a.hitSignal, b.hitSignal), `signals ${i}&${j} overlap at ${w}x${h}`);
          assert.ok(!rectsOverlap(a.hitSiding, b.hitSiding), `sidings ${i}&${j} overlap at ${w}x${h}`);
        }
      }
    }

    // Platform gauge and OUT label don't overlap
    assert.ok(!rectsOverlap(lay.platform.gauge, lay.platform.label), `gauge & OUT overlap at ${w}x${h}`);
  }
});

test('hitTest returns signal or siding for pads 0..7 and null for synth or out-of-bounds', () => {
  const yard = createPerformYard();
  const lay = yard.layout(1280, 420);

  for (let i = 0; i < 8; i++) {
    const tr = lay.tracks[i];
    const sigHit = yard.hitTest(1280, 420, tr.hitSignal.x + tr.hitSignal.w / 2, tr.hitSignal.y + tr.hitSignal.h / 2);
    assert.deepEqual(sigHit, { kind: 'signal', pad: i });
    const sidHit = yard.hitTest(1280, 420, tr.hitSiding.x + tr.hitSiding.w / 2, tr.hitSiding.y + tr.hitSiding.h / 2);
    assert.deepEqual(sidHit, { kind: 'siding', pad: i });
  }

  // Synth track (index 8) is not a pad hit target
  const synthTr = lay.tracks[8];
  assert.equal(yard.hitTest(1280, 420, synthTr.sidingX0 + 20, synthTr.y), null);
  assert.equal(yard.hitTest(1280, 420, -10, 100), null);
  assert.equal(yard.hitTest(1280, 420, NaN, 100), null);
});

test('retrigger spawns a new train only when pos jumps back toward 0, not when rising steadily', () => {
  const yard = createPerformYard();
  const f = makeFeed();

  // Strike pad 0 at pos = 0.02
  f.pads[0].pos = 0.02;
  yard.ingest(f, 0);
  let fr = yard.frame(16);
  assert.equal(fr.trains.length, 1);

  // Rising pos: same strike -> still 1 train
  f.pads[0].pos = 0.25;
  yard.ingest(f, 48);
  f.pads[0].pos = 0.55;
  yard.ingest(f, 80);
  fr = yard.frame(96);
  assert.equal(fr.trains.length, 1);

  // Retrigger: pos jumps back toward 0 -> 2nd train spawns
  f.pads[0].pos = 0.03;
  yard.ingest(f, 112);
  fr = yard.frame(128);
  assert.equal(fr.trains.length, 2);
  assert.ok(fr.trains[0].progress > fr.trains[1].progress);
});

test('held pad raises signal, queues up to 3 hollow trains, and releases them when unheld', () => {
  const yard = createPerformYard();
  const f = makeFeed();
  f.pads[1].held = true;

  // Strike pad 1 five times while held
  for (let k = 0; k < 5; k++) {
    f.pads[1].pos = 0.01;
    yard.ingest(f, k * 100);
    f.pads[1].pos = 0.5;
    yard.ingest(f, k * 100 + 40);
  }
  let fr = yard.frame(500);
  assert.equal(fr.signals[1].held, true);
  assert.ok(fr.signals[1].arm > 0.8, 'stop signal arm should raise');
  assert.equal(fr.signals[1].queueCount, 3, 'queue capped at 3');
  const queued = fr.trains.filter((t) => t.pad === 1 && t.queued);
  assert.equal(queued.length, 3);
  assert.ok(queued.every((t) => t.held === true));

  // Release held signal
  f.pads[1].held = false;
  f.pads[1].pos = null;
  yard.ingest(f, 550);
  fr = yard.frame(600);
  assert.equal(fr.signals[1].held, false);
  assert.equal(fr.signals[1].queueCount, 0);
  const released = fr.trains.filter((t) => t.pad === 1 && !t.queued);
  assert.equal(released.length, 3, 'all 3 queued trains released onto track');

  // Advance time so released trains pass through points and merge
  for (let t = 620; t <= 2200; t += 40) {
    fr = yard.frame(t);
  }
  assert.equal(fr.trains.filter((t) => t.pad === 1).length, 0, 'released trains cleared onto main line');
});

test('stop settles model.active to false', () => {
  const yard = createPerformYard();
  const f = makeFeed();
  f.pads[0].pos = 0.01;
  f.synth = { on: true, level: 0.7 };
  yard.ingest(f, 0);
  let fr = yard.frame(30);
  assert.equal(fr.active, true);
  assert.equal(yard.active, true);

  // Stop everything
  const stopped = makeFeed({
    alive: false,
    playing: false,
    step: -1,
    level: 0,
    mix: null,
    synth: { on: false, level: 0 },
  });
  for (const p of stopped.pads) if (p) p.pos = null;
  yard.ingest(stopped, 100);

  for (let t = 120; t <= 2000; t += 33) {
    fr = yard.frame(t);
  }
  assert.equal(fr.active, false, 'frame.active must settle to false when stopped');
  assert.equal(yard.active, false, 'yard.active must settle to false when stopped');
});

test('malformed feeds and colors never throw', () => {
  const yard = createPerformYard();
  const ctx = mockCtx();
  const badInputs = [
    undefined,
    null,
    'bad',
    42,
    [],
    {
      alive: 'yes',
      playing: NaN,
      bpm: -999,
      level: Infinity,
      mix: 'not-array',
      pads: [null, 'bad', { name: 123, pos: NaN, sec: -5, bright: 99, amp: 'x', teeth: null }],
      synth: null,
      desk: { filter: 1, x: NaN, y: -2, lever: 'unknown' },
    },
  ];

  for (let i = 0; i < badInputs.length; i++) {
    assert.doesNotThrow(() => {
      yard.ingest(badInputs[i], i * 33);
      const fr = yard.frame(i * 33 + 16);
      yard.draw(ctx, 800, 320, fr, badInputs[i], null);
    });
  }
  assert.doesNotThrow(() => yard.draw(null, 800, 320, null, null, null));
});

test('reducedMotion disables travel while preserving held signals and level state', () => {
  const yard = createPerformYard({ reducedMotion: true });
  const f = makeFeed();
  f.pads[0].pos = 0.2;
  f.pads[1].held = true;
  f.pads[1].pos = 0.05;
  yard.ingest(f, 0);
  const fr1 = yard.frame(16);
  const fr2 = yard.frame(400);

  assert.equal(fr1.reducedMotion, true);
  assert.ok(fr2.trains.every((t) => t.queued || t.progress === fr1.trains.find((q) => q.id === t.id)?.progress), 'nothing travels in reducedMotion');
  assert.ok(fr1.sidings[0].level > 0.1, 'active pad still shows level');
  assert.equal(fr1.signals[1].arm, 1, 'held signal snaps immediately to stop');
  assert.equal(fr1.signals[1].queueCount, 1, 'held train still queues');

  const ctx = mockCtx();
  yard.draw(ctx, 1280, 420, fr2, f);
  assert.equal(ctx.shadowBlurSet, false);
  assert.equal(ctx.gradientCalled, false);
});

test('gate responds to filter x/y, brake, and wash, shaping post-gate wave', () => {
  const yard = createPerformYard();
  const f = makeFeed({ desk: { filter: true, x: 0.1, y: 0.9, lever: null } });
  yard.ingest(f, 0);
  let fr;
  for (let t = 16; t <= 400; t += 16) fr = yard.frame(t);

  assert.ok(fr.gate.aperture < 0.4, `dark filter narrows tunnel: ${fr.gate.aperture}`);
  assert.ok(fr.gate.sharpness > 0.8, `high y sharpens mouth: ${fr.gate.sharpness}`);

  // Brake clamps tighter
  yard.ingest(makeFeed({ desk: { filter: false, x: 1, y: 0, lever: 'brake' } }), 420);
  for (let t = 436; t <= 800; t += 16) fr = yard.frame(t);
  assert.ok(fr.gate.brake > 0.8);
  assert.ok(fr.gate.aperture < 0.25);

  // Wash opens wide
  yard.ingest(makeFeed({ desk: { filter: false, x: 1, y: 0, lever: 'wash' } }), 820);
  for (let t = 836; t <= 1200; t += 16) fr = yard.frame(t);
  assert.ok(fr.gate.wash > 0.8);
  assert.ok(fr.gate.aperture > 0.95);
});

test('draw obeys font minimums, uses no shadowBlur or gradients, and stays within 1.5ms/frame budget at 1400x500', () => {
  const yard = createPerformYard();
  const f = makeFeed({
    synth: { on: true, level: 0.75 },
    desk: { filter: true, x: 0.4, y: 0.7, lever: null },
  });
  f.pads[0].pos = 0.02;
  f.pads[1].pos = 0.02;
  f.pads[2].held = true;
  f.pads[2].pos = 0.02;
  yard.ingest(f, 0);

  // Check wide (1400x500)
  const ctxWide = mockCtx();
  const frWide = yard.frame(16);
  yard.draw(ctxWide, 1400, 500, frWide, f);
  assert.equal(ctxWide.shadowBlurSet, false, 'no shadowBlur');
  assert.equal(ctxWide.gradientCalled, false, 'no per-frame gradients');
  for (const font of ctxWide.fonts) {
    const m = /(\d+(?:\.\d+)?)px/.exec(font);
    assert.ok(m && Number(m[1]) >= 14, `wide display font >= 14px, got ${font}`);
  }
  assert.ok(ctxWide.texts.some((t) => t.text === 'OUT'), 'OUT label rendered');

  // Check narrow (360x170) drops labels to pad numbers
  const ctxNarrow = mockCtx();
  yard.draw(ctxNarrow, 360, 170, frWide, f);
  for (const font of ctxNarrow.fonts) {
    const m = /(\d+(?:\.\d+)?)px/.exec(font);
    assert.ok(m && Number(m[1]) >= 11, `narrow display font >= 11px, got ${font}`);
  }
  assert.ok(ctxNarrow.texts.some((t) => t.text === '1'), 'narrow mode uses pad number 1');
  assert.ok(!ctxNarrow.texts.some((t) => t.text === 'Kick'), 'narrow mode drops full pad name');

  // Performance budget check at 1400x500 (120 frames)
  const t0 = performance.now();
  for (let i = 0; i < 120; i++) {
    const fr = yard.frame(100 + i * 16.67);
    yard.draw(ctxWide, 1400, 500, fr, f);
  }
  const avgMs = (performance.now() - t0) / 120;
  assert.ok(avgMs < 1.5, `expected < 1.5ms/frame at 1400x500, got ${avgMs.toFixed(3)}ms`);
});

/** Play a feed for a while at 30 readings a second and return the last frame, with what was filled on the main line. */
function drive(yard, feedAt, ms, from = 0) {
  let fr; for (let t = from; t <= from + ms; t += 33) { yard.ingest(feedAt(t), t); fr = yard.frame(t); }
  return fr;
}
const loudMix = Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i / 4) * 0.5);

test('only loaded pads get a siding, and few pads make tall rows', () => {
  const all = computeYardLayout(1280, 300), three = computeYardLayout(1280, 300, 0b10101);
  assert.equal(three.tracks.filter(Boolean).length, 4, 'three pads and the patch');
  assert.ok(three.tracks[0] && !three.tracks[1] && three.tracks[2] && three.tracks[8]);
  assert.ok(three.rowPitch > all.rowPitch * 1.5);
});

test('a train ends where the next strike cuts it, and takes two beats to run its siding', () => {
  const yard = createPerformYard(), at = (t) => { const f = makeFeed({ bpm: 120 }); f.pads[0].sec = 1; f.pads[0].pos = (t % 500) / 1000; return f; };
  const fr = drive(yard, at, 900);
  assert.equal(fr.trains.length, 2);
  assert.ok(Math.abs(fr.trains[0].cut - 0.5) < 0.05, `cut at half: ${fr.trains[0].cut}`);
  assert.ok(Math.abs(fr.trains[0].progress - 0.9) < 0.05, `900 ms of a 1000 ms run: ${fr.trains[0].progress}`);
});

test('the main line keeps moving after Stop until the last sound has reached OUT, then rests', () => {
  const yard = createPerformYard(), at = (t) => { const f = makeFeed({ bpm: 120, mix: loudMix }); f.pads[0].sec = 0.4; f.pads[0].pos = t < 400 ? t / 400 : null; return f; };
  drive(yard, at, 500);
  const quiet = makeFeed({ bpm: 120, alive: false, playing: false, step: -1, level: 0, mix: null, synth: { on: false, level: 0 } });
  for (const p of quiet.pads) if (p) p.pos = null;
  assert.equal(drive(yard, () => quiet, 600, 533).active, true);
  assert.equal(drive(yard, () => quiet, 3200, 1166).active, false);
});
