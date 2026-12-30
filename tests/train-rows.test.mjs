import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrainRows, stepToTime, timeToStep } from '../train-rows.mjs';

const curve = f => Float32Array.from({ length: 96 }, (_, i) => f(i / 95));
const pad = (name, sec, extra = {}) => ({ name, sec, bright: 0.4, rev: false, held: false, amp: curve(u => 1 - u), teeth: curve(() => 0.4), ...extra });
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} expected ${b} ± ${eps}, got ${a}`);

/** A small sequencer that knows the truth to the millisecond and reports it only as the feed does. */
function player(rows, { pads, pattern = {}, bpm = 120, swing = 0, mode = 'loop', startBar = 0, every = 33, tellSteps = false } = {}) {
  const p = {
    now: 1000, bpm, swing, mode, pads, pattern, playing: true, T: startBar * 16, next: startBar * 16, struck: Array(8).fill(null), sinceFeed: Infinity, log: [], quiet: false,
    strike(i) { p.struck[i] = p.now; },
    feed() {
      const tick = p.next - 1;
      return {
        alive: true, playing: p.playing, mode: p.mode, bpm: p.bpm, swing: p.swing, step: p.playing ? ((tick % 16) + 16) % 16 : -1, bar: Math.floor(tick / 16), block: -1, level: 0.5,
        pads: Array.from({ length: 8 }, (_, i) => {
          if (!p.pads[i]) return null;
          const pos = p.struck[i] === null ? null : (p.now - p.struck[i]) / 1000 / p.pads[i].sec;
          return { ...p.pads[i], pos: pos === null || pos >= 1 ? null : pos, ...(tellSteps ? { steps: (p.pattern[i] || []).reduce((m, s) => m | 1 << s, 0) } : {}) };
        }),
      };
    },
    step(ms) {
      p.now += ms; p.sinceFeed += ms;
      if (p.playing) {
        p.T += ms * p.bpm / 15000;
        while (p.T >= stepToTime(p.next, p.swing / 3)) {
          for (const [i, steps] of Object.entries(p.pattern)) if (steps.includes(p.next % 16) && p.pads[i] && !p.pads[i].held) p.strike(+i);
          p.next++;
        }
      }
      if (p.sinceFeed >= every && !p.quiet) { p.sinceFeed = 0; rows.ingest(p.feed(), p.now); }
    },
    /** Run on, one frame every 1000/60 ms, and hand each frame to `see`. */
    run(ms, see) {
      let f = null;
      for (let t = 0; t < ms; t += 1) { p.step(1); if (Math.floor((p.now) / 16.667) !== Math.floor((p.now - 1) / 16.667)) { f = rows.frame(p.now); see?.(f, p); } }
      return f || rows.frame(p.now);
    },
    stop() { p.playing = false; p.struck.fill(null); },
    /** Where the playhead truly is, in steps. */
    get truth() { return timeToStep(p.T, p.swing / 3); },
  };
  return p;
}
const live = f => f.trains.filter(t => !t.ghost && !t.waiting);
const only = (f, i) => live(f).filter(t => t.pad === i);

test('musical time and step positions convert both ways, with and without swing', () => {
  for (const sw of [0, 0.2, 1 / 3]) {
    let last = -Infinity;
    for (let p = 0; p < 40; p += 0.13) {
      const t = stepToTime(p, sw);
      assert.ok(t > last); last = t;
      near(timeToStep(t, sw), p, 1e-6);
    }
    assert.equal(stepToTime(6, sw), 6);
    near(stepToTime(7, sw), 7 + sw, 1e-12);
  }
});

test('a struck pad sends one train from its step, and its head rides with the playhead', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Kick', 0.6)], pattern: { 0: [4] } });
  p.run(4 * 125 + 90);
  const ids = new Set();
  p.run(300, f => {
    const [t] = only(f, 0);
    assert.equal(t.from, 4);
    near(t.to, 4 + 600 / 125, 1e-6, 'true length');
    near(t.headX, f.head, 1e-9, 'head and playhead');
    near(t.headX, p.truth, 0.15, 'against the real sequencer');
    near(t.heard, (p.now - p.struck[0]) / 600, 0.04, 'solid part');
    ids.add(t.id);
  });
  assert.equal(ids.size, 1);
});

test('the head moves evenly at 60 frames a second although the feed is 30 a second and uneven', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 6)], pattern: { 0: [0] }, bpm: 97, every: 41 });
  p.run(900);
  let last = null; const moves = [];
  p.run(1400, f => { const [t] = only(f, 0), x = t.headX; if (last) moves.push((x - last[0]) / (p.now - last[1])); last = [x, p.now]; });
  const want = 97 / 15000;
  for (const m of moves) near(m, want, want * 0.2, 'speed of one frame');
});

test('strikes that fall between snapshots land on the step they were played on', () => {
  for (const every of [15, 33, 60, 90]) {
    const rows = createTrainRows(), p = player(rows, { pads: [pad('Snare', 0.5)], pattern: { 0: [0, 3, 7, 10] }, bpm: 133, every });
    const from = new Set();
    p.run(4000, f => { for (const t of f.trains) from.add(t.from); });
    assert.deepEqual([...from].sort((a, b) => a - b), [0, 3, 7, 10], `feed every ${every} ms`);
  }
});

test('a new strike is seen even when the next reading is not lower than the last one', () => {
  const rows = createTrainRows(), feed = (step, pos) => ({ alive: true, playing: true, mode: 'loop', bpm: 120, step, bar: 0, pads: [pad('Tick', 0.05, { pos })] });
  rows.ingest(feed(0, 0.2), 0);
  rows.ingest(feed(1, 0.3), 130);          // 125 ms on, the first tick is long over
  const f = rows.frame(130);
  assert.deepEqual(only(f, 0).map(t => t.from), [1]);
});

test('a position that rises steadily, repeats or creeps is the same strike', () => {
  const rows = createTrainRows(), feed = (step, pos) => ({ alive: true, playing: true, mode: 'loop', bpm: 120, step, bar: 0, pads: [pad('Bell', 2, { pos })] });
  let now = 0;
  for (const pos of [0, 0.016, 0.016, 0.033, 0.034, 0.05, 0.066]) { rows.ingest(feed(Math.floor(now / 125), pos), now); now += 33; }
  assert.equal(new Set(rows.frame(now).trains.map(t => t.id)).size, 1);
});

test('struck again: the old train is cut off, coasts to a stop and is gone in 200 ms', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 3)], pattern: { 0: [0, 4] } });
  p.run(4 * 125 - 20);
  const heads = [], fades = []; let start = null, gone = null;
  p.run(400, f => {
    const g = f.trains.find(t => t.ghost);
    if (g) {
      start ??= p.struck[0];
      assert.equal(g.from, 0);
      near(g.to, g.headX, 1e-9, 'nothing is still to come');
      heads.push(g.headX); fades.push(g.opacity);
      assert.equal(only(f, 0)[0].from, 4);
      assert.ok(g.headX <= only(f, 0)[0].headX + 0.05, 'the old head never passes the new one');
    } else if (start !== null) gone ??= p.now;
  });
  assert.ok(heads.length >= 8);
  const moves = heads.slice(1).map((x, i) => x - heads[i]);
  assert.ok(moves.every(m => m >= 0) && moves.at(-1) < moves[0] * 0.4, 'slowing down');
  assert.ok(fades.every((v, i) => !i || v <= fades[i - 1]) && fades.at(-1) < 0.15);
  near(gone - start, 200, 20);
});

test('a sound that plays out arrives at its end and fades there, without coasting past it', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Hat', 0.05)], pattern: { 0: [2] } });
  let seen = 0, last = 1;
  p.run(900, f => { for (const t of f.trains) { assert.ok(t.headX <= t.to + 1e-9); if (t.ghost) { seen++; near(t.heard, 1, 1e-6); assert.ok(t.opacity <= last); last = t.opacity; } } });
  assert.ok(seen >= 8, 'a 50 ms tick can still be seen');
  assert.equal(rows.frame(p.now).trains.length, 0);
});

test('a tempo change keeps the ground covered and lays the rest again', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 3)], pattern: { 0: [0] } });
  let before = only(p.run(700), 0)[0];
  p.bpm = 60;
  let first = null;
  p.run(700, f => {
    const [t] = only(f, 0);
    assert.equal(t.from, 0);
    assert.ok(t.headX >= before.headX - 1e-9 && t.headX - before.headX < 0.3, 'no jump');
    assert.ok(t.heard >= before.heard - 1e-9 && t.heard - before.heard < 0.03, 'no jump in what is heard');
    near(t.heard, (p.now - p.struck[0]) / 3000, 0.04);
    first ??= t; before = t;
  });
  // 0.7 s at 120 is 5.6 steps; the other 2.3 s take 9.2 steps at 60.
  near(before.to, 5.6 + 9.2, 0.4);
  near(p.run(20).head, p.truth, 0.2);
});

test('swing: trains leave on whole steps and still move at an even speed across the row', () => {
  const rows = createTrainRows(), swing = 1, p = player(rows, { pads: [pad('Hat', 0.2), pad('Bell', 5)], pattern: { 0: [1, 3, 5], 1: [0] }, swing });
  const xAt = s => stepToTime(s, swing / 3) * 40, from = new Set(), xs = [];
  p.run(1500, f => { for (const t of only(f, 0)) from.add(t.from); const [b] = only(f, 1); if (b && p.now > 1300) xs.push([p.now, xAt(b.headX)]); });
  assert.deepEqual([...from], [1, 3, 5]);
  for (let i = 1; i < xs.length; i++) near((xs[i][1] - xs[i - 1][1]) / (xs[i][0] - xs[i - 1][0]), 40 / 125, 0.07);
});

test('changing swing mid-train keeps every train on its step', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 4)], pattern: { 0: [3] } });
  const a = only(p.run(800), 0)[0];
  p.swing = 0.9; p.T = stepToTime(timeToStep(p.T, 0), 0.3);
  const b = only(p.run(60), 0)[0];
  assert.equal(b.from, 3);
  near(b.headX - a.headX, 0.48, 0.35);
});

test('stop: every train rolls to a stop, then the model sleeps and stays asleep', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Kick', 0.9), pad('Bell', 3)], pattern: { 0: [0], 1: [2] } });
  assert.equal(live(p.run(500)).length, 2);
  p.stop();
  assert.equal(live(p.run(60)).length, 0);
  assert.ok(rows.active);
  assert.deepEqual(p.run(220).trains, []);
  assert.equal(rows.frame(p.now).active, false);
  let woke = 0;
  p.run(500, () => { woke += rows.active ? 1 : 0; });
  assert.equal(woke, 0);
  assert.equal(rows.frame(p.now).head, -1);
});

test('stop is believed from alive:false even if an old position is still in the feed', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 3)], pattern: { 0: [0] } });
  p.run(400);
  const stale = { ...p.feed(), alive: false, playing: false, step: -1 };
  for (let i = 1; i <= 12; i++) rows.ingest(stale, p.now + i * 33);
  assert.equal(rows.frame(p.now + 420).trains.length, 0);
  assert.equal(rows.active, false);
});

test('a seek moves the playhead; a sound that rings on stays with the train it left on', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 4), pad('Kick', 0.3)], pattern: { 1: [0, 8] }, mode: 'song' });
  p.strike(0);
  const before = only(p.run(800), 0)[0];
  p.T = p.next = 80;                                    // bar 6
  const f = p.run(200);
  near(f.head, p.truth, 0.3);
  const [bell] = only(f, 0), [kick] = only(f, 1);
  assert.equal(bell.id, before.id);
  near(bell.headX - before.headX, 1.6, 0.35, 'keeps its own pace');
  assert.equal(kick.from, 80);
});

test('the bar line in a loop is not a seek: a long train runs past 16 while the playhead wraps', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 2)], pattern: { 0: [13] } });
  p.run(13 * 125 + 60);
  const id = only(rows.frame(p.now), 0)[0].id; let wrapped = false;
  p.run(1200, f => {
    const [t] = only(f, 0);
    assert.equal(t.id, id); assert.equal(t.from, 13); assert.equal(t.loop, true);
    near(((t.headX % 16) + 16) % 16, f.head, 1e-6);
    if (t.headX > 16) wrapped = true;
    assert.ok(f.head >= 0 && f.head < 16);
  });
  assert.ok(wrapped);
});

test('in a song positions are bar * 16 + step and a train crosses into the next part', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 2)], pattern: { 0: [14] }, mode: 'song', startBar: 3 });
  p.run(14 * 125 + 60);
  p.run(1000, f => { const [t] = only(f, 0); assert.equal(t.from, 62); near(t.headX, p.truth, 0.2); assert.equal(t.loop, false); });
  assert.ok(only(rows.frame(p.now), 0)[0].headX > 64);
});

test('switching from loop to song while a sound rings does not carry the train across', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 4), pad('Kick', 0.4)], pattern: { 0: [0], 1: [2] } });
  p.run(200);
  p.mode = 'song'; p.pattern = { 1: [2] }; p.T = p.next = 32;
  const f = p.run(300);
  assert.equal(only(f, 0)[0].loop, true);
  assert.equal(only(f, 1)[0].loop, false);
  assert.equal(only(f, 1)[0].from, 34);
});

test('eight pads at once make eight trains, each on its own row', () => {
  const rows = createTrainRows(), pads = Array.from({ length: 8 }, (_, i) => pad('P' + i, 0.4 + i * 0.2));
  const p = player(rows, { pads, pattern: Object.fromEntries(pads.map((_, i) => [i, [0]])) });
  const f = p.run(120);
  assert.deepEqual(live(f).map(t => t.pad).sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok(live(f).every(t => t.from === 0));
});

test('a reversed pad is read from its end', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Fwd', 1), pad('Rev', 1, { rev: true })], pattern: { 0: [0], 1: [0] } });
  p.run(120);
  const early = rows.frame(p.now); p.run(700); const late = rows.frame(p.now);
  assert.ok(only(early, 0)[0].amp > 0.8 && only(early, 1)[0].amp < 0.2);
  assert.ok(only(late, 0)[0].amp < 0.3 && only(late, 1)[0].amp > 0.7);
});

test('louder pads ride taller when the feed gives a gain', () => {
  const rows = createTrainRows(), flat = curve(() => 1), p = player(rows, { pads: [pad('A', 1, { amp: flat, gain: 0.4 }), pad('B', 1, { amp: flat })], pattern: { 0: [0], 1: [0] } });
  const f = p.run(120);
  near(only(f, 0)[0].amp, 0.4, 1e-6); near(only(f, 1)[0].amp, 1, 1e-6);
});

test('played by hand: from the playhead while running, from where it rests when stopped', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 2)] });
  p.run(6 * 125 + 62); p.strike(0); const at = p.truth;
  const [t] = only(p.run(150), 0);
  near(t.from, at, 0.2); assert.notEqual(t.from, Math.round(t.from));

  const still = createTrainRows(), q = player(still, { pads: [pad('Bell', 1)] });
  q.playing = false; q.run(100); q.strike(0);
  const a = only(q.run(200), 0)[0], b = only(q.run(400), 0)[0];
  assert.equal(a.from, 0); near(a.headX, 0.2 * 8, 0.3); near(b.headX - a.headX, 0.4 * 8, 0.3);
  assert.equal(still.frame(q.now).head, -1);
  q.run(1000); assert.equal(still.active, false);
});

test('a held pad raises its signal, and hollow trains wait on the steps it was leaving on', () => {
  const kick = pad('Kick', 0.3), rows = createTrainRows(), p = player(rows, { pads: [kick, pad('Hat', 0.1)], pattern: { 0: [0, 8], 1: [0, 4, 8, 12] } });
  p.run(2400);
  assert.equal(rows.frame(p.now).signals[0].arm, 0);
  kick.held = true;
  const f = p.run(2100);
  assert.deepEqual({ ...f.signals[0] }, { held: true, arm: 1 });
  assert.deepEqual(f.signals[1], { held: false, arm: 0 });
  assert.equal(f.signals[5], null);
  const waiting = f.trains.filter(t => t.waiting);
  assert.deepEqual(waiting.map(t => t.from).sort((a, b) => a - b), [0, 8]);
  assert.ok(waiting.every(t => t.pad === 0 && t.held && t.headX === t.from && t.amp === 0 && t.opacity === 1));
  assert.ok(live(f).every(t => t.pad === 1));
  kick.held = false;
  const g = p.run(330);
  assert.equal(g.trains.filter(t => t.waiting).length, 0);
  assert.equal(g.signals[0].arm, 0);
});

test('held from the start: `steps` in the feed is enough, and without it nothing is invented', () => {
  for (const tellSteps of [true, false]) {
    const rows = createTrainRows(), p = player(rows, { pads: [pad('Kick', 0.3, { held: true })], pattern: { 0: [2, 5] }, tellSteps });
    const f = p.run(1500);
    assert.deepEqual(f.trains.map(t => t.from).sort(), tellSteps ? [2, 5] : []);
  }
});

test('held trains stay one to a step, follow edits, and go when the music stops', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Kick', 0.3, { held: true })], pattern: { 0: [2, 5] }, tellSteps: true });
  p.run(7000);
  assert.equal(rows.frame(p.now).trains.length, 2);
  p.pattern = { 0: [5] };
  p.run(2600);
  assert.deepEqual(rows.frame(p.now).trains.map(t => t.from), [5]);
  p.stop(); p.run(300);
  assert.equal(rows.frame(p.now).trains.length, 0);
  assert.equal(rows.frame(p.now).signals[0].arm, 1);
  assert.equal(rows.active, false);
});

test('a train already past the signal turns hollow and runs on only while its sound does', () => {
  const bell = pad('Bell', 3), rows = createTrainRows(), p = player(rows, { pads: [bell], pattern: { 0: [0] } });
  const a = only(p.run(400), 0)[0];
  bell.held = true;
  const b = only(p.run(100), 0)[0];
  assert.equal(b.id, a.id); assert.equal(b.held, true); assert.ok(b.headX > a.headX);
  p.struck[0] = null;
  assert.equal(only(p.run(60), 0).length, 0);
});

test('`until` marks where the pad will cut itself off, once that is known', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 3)], pattern: { 0: [0, 6] }, tellSteps: true });
  const [t] = only(p.run(200), 0);
  assert.equal(t.until, 6); near(t.to, 24, 1e-6, 'the true length is still given');
  p.pattern = { 0: [0] };
  assert.equal(only(p.run(900), 0)[0].until, 16);
});

test('reduced motion: the same facts at rest', () => {
  const rows = createTrainRows({ reducedMotion: true }), bell = pad('Bell', 1), p = player(rows, { pads: [bell, pad('Hat', 0.3, { held: true })], pattern: { 0: [2], 1: [4] }, tellSteps: true });
  p.run(2 * 125 + 50);
  const seen = new Set(), heads = new Set();
  p.run(400, f => { const [t] = only(f, 0); seen.add(`${t.id} ${t.headX} ${t.to} ${t.amp} ${t.opacity} ${t.still}`); heads.add(f.head); assert.equal(f.signals[1].arm, 1); assert.equal(f.active, false, 'nothing to redraw'); });
  assert.equal(seen.size, 1);
  assert.ok([...heads].every(Number.isInteger));
  const f = p.run(700);
  assert.equal(f.trains.filter(t => t.pad === 0).length, 0, 'over at once, no fade');
  assert.equal(f.trains.filter(t => t.waiting).length, 1);
  rows.setReducedMotion(false);
  assert.equal(rows.reducedMotion, false);
});

test('a late feed: trains finish by themselves and the clock picks the music up again', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Kick', 0.4)], pattern: { 0: [0] } });
  p.run(200); p.quiet = true;
  const f = p.run(1000);
  assert.equal(f.trains.length, 0);
  p.quiet = false;
  near(p.run(200).head, p.truth, 0.2);
});

const JUNK = [undefined, null, NaN, Infinity, -5, 1e9, 'x', '', true, {}, [], [NaN], () => 1, new Float32Array(3)];
const finiteFrame = f => { for (const t of f.trains) for (const k of ['from', 'to', 'headX', 'amp', 'opacity']) assert.ok(Number.isFinite(t[k]), `${k} = ${t[k]}`); };
test('missing or malformed fields never throw and never leak a bad number', () => {
  const rows = createTrainRows(); let now = 0, seed = 7;
  const pick = a => a[(seed = seed * 16807 % 2147483647) % a.length];
  for (const bad of JUNK) { rows.ingest(bad, now += 33); finiteFrame(rows.frame(now)); }
  for (let i = 0; i < 6000; i++) {
    const odd = v => (pick([0, 0, 0, 1]) ? pick(JUNK) : v);
    const one = () => odd({ name: odd('A'), pos: odd(pick([null, 0, 0.2, 0.9])), sec: odd(pick([0.05, 2])), amp: odd(curve(u => 1 - u)), teeth: odd(curve(() => 1)), rev: odd(false), held: odd(false), bright: odd(0.5), steps: odd(5), gain: odd(0.5) });
    rows.ingest({ alive: odd(true), playing: odd(true), mode: odd(pick(['loop', 'song'])), bpm: odd(120), swing: odd(0.4), step: odd(i % 16), bar: odd(i >> 4), pads: odd(Array.from({ length: 8 }, one)) }, odd(now += 17));
    const f = rows.frame(odd(now)); finiteFrame(f);
    assert.ok(f.trains.length <= 160);
  }
});

test('a caller whose clock starts again does not freeze the trains', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Kick', 0.4)], pattern: { 0: [0] } });
  p.now = 9e6; p.run(200);
  assert.equal(live(rows.frame(p.now)).length, 1);
  p.now = 50; p.struck[0] = null;
  assert.equal(p.run(700).trains.length, 0);
});

/* ---------- drawing, against a canvas that only checks its numbers ---------- */
function fakeCanvas() {
  const calls = [], ok = (n, a) => { for (const v of a) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${n}(${a})`); };
  let depth = 0;
  const g = new Proxy({}, { get: (_, n) => (...a) => { ok(n, a); if (n === 'save') depth++; if (n === 'restore') depth--; calls.push([n, ...a]); }, set: (_, n, v) => { ok(n, [v]); return true; } });
  return { g, calls, get depth() { return depth; } };
}
globalThis.Path2D ??= class { constructor() { this.n = 0; } moveTo(x, y) { assert.ok(Number.isFinite(x + y)); this.n++; } lineTo(x, y) { assert.ok(Number.isFinite(x + y)); this.n++; } closePath() {} };
const col = { ink: '#fff', sound: '#f64', soundHi: '#fba', time: '#fc3', mod: '#5be', gauge: '#111', off: '#667', hair: '#999' };
const rowsAt = Array.from({ length: 8 }, (_, i) => ({ y: 20 + i * 30, h: 26 }));
const patternGeom = { w: 740, h: 260, rows: rowsAt, xAt: s => 100 + s * 40, clip: { x: 100, y: 0, w: 640, h: 260 }, signals: rowsAt.map(r => ({ x: 86, y: r.y, r: 7 })) };

test('a train past the end of a Pattern row is drawn at its start, and nothing leaves the row', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 1.2)], pattern: { 0: [12] } });
  const f = p.run(17.5 * 125), c = fakeCanvas();
  rows.draw(c.g, patternGeom, f, p.feed(), col);
  assert.equal(c.depth, 0);
  const strips = c.calls.filter(([n, , y]) => n === 'rect' && y !== 0).map(([, x, , w]) => [x, x + w]);
  assert.ok(strips.some(([a]) => a === 100), 'starts again at the left');
  assert.ok(strips.some(([a, b]) => a >= 570 && b === 740), 'and reaches the right edge');
  assert.ok(strips.every(([a, b]) => a >= 100 && b <= 740 && b > a));
});

test('a row wraps by what it is, not by what is playing: geom.wrap', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 1.2)], pattern: { 0: [2] }, mode: 'song', startBar: 5 });
  const f = p.run(500), strips = geom => { const c = fakeCanvas(); rows.draw(c.g, geom, f, p.feed(), col); return c.calls.filter(([n, , y]) => n === 'rect' && y !== 0).map(([, x]) => x); };
  assert.equal(only(f, 0)[0].from, 82);
  assert.ok(Math.min(...strips({ ...patternGeom, wrap: 16 })) === 180, 'song music on a Pattern row');
  const loop = createTrainRows(), q = player(loop, { pads: [pad('Bell', 1.2)], pattern: { 0: [2] } }), h = q.run(500), c = fakeCanvas();
  loop.draw(c.g, { ...patternGeom, wrap: 0 }, h, q.feed(), col);
  assert.equal(c.calls.filter(([n, , y]) => n === 'rect' && y !== 0).length, 0, 'loop music has no place on the timetable');
});

test('drawing survives bad geometry, and an xAt that runs out or wraps at 16', () => {
  const rows = createTrainRows(), p = player(rows, { pads: [pad('Bell', 3), pad('Hat', 0.02, { held: true })], pattern: { 0: [0], 1: [0, 14] }, tellSteps: true });
  const f = p.run(1900);
  for (const geom of [undefined, null, {}, { ...patternGeom, rows: null }, { ...patternGeom, rows: [null, {}, { y: NaN, h: 3 }] }, { ...patternGeom, signals: [null, {}] }, { ...patternGeom, signals: null }, { ...patternGeom, clip: null },
    { ...patternGeom, xAt: s => 100 + (s % 16) * 40 }, { ...patternGeom, xAt: () => NaN }, { ...patternGeom, xAt: s => (s > 9 ? undefined : s * 40) }, { ...patternGeom, w: 'x' }]) {
    const c = fakeCanvas(); rows.draw(c.g, geom, f, null, geom === undefined ? null : col); assert.equal(c.depth, 0);
  }
  rows.draw(null, patternGeom, f, null, col);
  rows.draw(fakeCanvas().g, patternGeom, null, null, col);
});

test('hitTest finds the signal of the row that was touched', () => {
  const { hitTest } = createTrainRows();
  assert.deepEqual(hitTest(patternGeom, 86, 50), { kind: 'signal', pad: 1 });
  assert.deepEqual(hitTest(patternGeom, 70, 62), { kind: 'signal', pad: 1 }, 'a finger is wider than the arm');
  assert.deepEqual(hitTest(patternGeom, 86, 66), { kind: 'signal', pad: 2 }, 'the nearer row wins');
  assert.equal(hitTest(patternGeom, 140, 50), null);
  for (const g of [null, {}, { signals: null }, { signals: [null, { x: 'a' }] }]) assert.equal(hitTest(g, 1, 1), null);
});
