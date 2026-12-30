/*
 * train-rows.mjs — trains on the Pattern grid and the Song timetable
 * ---------------------------------------------------------------------------
 * When a pad is struck a train leaves its step and its head rides with the
 * playhead. The body is the pad's real outline, laid along the row at true
 * length: what has been heard is solid, what is still to come is an outline.
 *
 *   const rows = createTrainRows({ reducedMotion });
 *   rows.ingest(feed, now);                 // ~30 times a second, any order of fields missing
 *   if (rows.active) { const f = rows.frame(now); rows.draw(g, geom, f, feed, col); }
 *   rows.hitTest(geom, x, y);               // { kind: 'signal', pad } | null
 *
 * Positions are SONG STEPS, the same number geom.xAt takes. A whole number is
 * the moment that step plays; the fraction is how much of that step has gone by.
 * In loop mode they run 0..16 and `to` may pass 16 (the train wraps). In song
 * mode they are bar * 16 + step.
 *
 * Inside the model everything is kept in musical time T, where swing pushes the
 * odd steps late, so a train always moves at an even speed.
 *
 * No DOM access at import, no dependencies, and nothing here reads a clock.
 */

const PADS = 8;
const BAR = 16;
const BINS = 96;
const COAST_MS = 200;        // a train that is cut off rolls to a stop and fades
const ARRIVE_MS = 400;       // a spent train fades where it stands, so a 50 ms tick can still be seen
const SIGNAL_MS = 120;       // the signal arm swings
const SNAP_MS = 36;          // a strike this close to a step left on that step
const JUMP_STEPS = 1.5;      // further out than this, the playhead was moved
const SLEW_MS = 90;          // smaller errors are absorbed over about this long
const DRIFT_MS = 80;         // a sound this far from its train is re-laid
const MOST = 160;            // trains kept at once
const LAP = 16.75;           // a waiting train not renewed within a lap is dropped

const isObj = v => !!v && typeof v === 'object';
const finite = v => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const unit = (v, fb) => (finite(v) ? clamp(v, 0, 1) : fb);
const mod = (v, n) => ((v % n) + n) % n;

/** Step position -> musical time. `sw` is how late the odd steps play, in steps (0..1/3). */
export function stepToTime(p, sw = 0) {
  const k = Math.floor(p), odd = mod(k, 2) === 1;
  return k + (odd ? sw : 0) + (p - k) * (odd ? 1 - sw : 1 + sw);
}
/** Musical time -> step position; the inverse of stepToTime. */
export function timeToStep(t, sw = 0) {
  const base = 2 * Math.floor(t / 2), r = t - base, even = 1 + sw;
  const p = r < even ? base + r / even : base + 1 + (r - even) / (1 - sw);
  const near = Math.round(p);
  return Math.abs(p - near) < 1e-6 ? near : p;
}

/** Copy a pad's outline, repaired: 96 finite values 0..1, never all zero. */
function readShape(p) {
  const amp = new Float32Array(BINS), teeth = new Float32Array(BINS);
  const read = (src, out, fb) => {
    const n = src && typeof src === 'object' && src.length >= 2 ? src.length : 0;
    let top = 0;
    for (let i = 0; i < BINS; i++) {
      out[i] = n ? unit(src[Math.min(n - 1, Math.floor(i / BINS * n))], 0) : fb(i / (BINS - 1));
      top = Math.max(top, out[i]);
    }
    return top;
  };
  const bright = unit(p.bright, 0.4);
  if (!read(p.amp, amp, u => (1 - u) ** 1.6)) for (let i = 0; i < BINS; i++) amp[i] = (1 - i / BINS) ** 1.6;
  read(p.teeth, teeth, () => bright);
  return { amp, teeth };
}

/** How far through its sound a train is at musical time T. */
function heardAt(b, T) {
  if (T <= b.t0) return 0;
  if (T >= b.t1) return 1;
  return T < b.tk ? b.uk * (T - b.t0) / (b.tk - b.t0) : b.uk + (1 - b.uk) * (T - b.tk) / (b.t1 - b.tk);
}
/** Loudness of the outline at u, read backwards for a reversed pad. */
function loudAt(b, u) {
  const k = (b.rev ? 1 - u : u) * (BINS - 1), i = Math.min(BINS - 2, Math.floor(k));
  return (b.amp[i] + (b.amp[i + 1] - b.amp[i]) * (k - i)) * b.peak;
}

export function createTrainRows({ reducedMotion = false } = {}) {
  let reduced = !!reducedMotion;
  let bpm = 120, sw = 0;
  let R = 0, at = null, owed = 0;            // musical time that never jumps, and a correction still to absorb
  let offset = 0;                            // playhead T = R + offset
  let running = false, loop = true, lastTick = null, lastIngest = null;
  let trains = [], nextId = 1, dirty = false;
  const pads = Array.from({ length: PADS }, () => ({ pos: null, held: false, present: false, heldFrom: 0, arm: 0, steps: null }));
  const seen = new Float64Array(PADS * BAR).fill(-Infinity); // when each pad last left on each step
  let armAt = null;                          // when the signal arms were last moved

  const stepMs = () => 15000 / bpm;

  function advance(now) {
    if (at === null) { at = now; return; }
    if (now < at - 1000) {                   // the caller's clock started again: carry on from here
      const back = at - now;
      for (const t of trains) t.since -= back;
      if (armAt !== null) armAt -= back;
      if (lastIngest !== null) lastIngest = now;
      at = now;
      return;
    }
    const dt = Math.max(0, now - at);
    at = Math.max(at, now);
    const even = dt / stepMs(), wish = owed * (1 - Math.exp(-dt / SLEW_MS));
    const fix = Math.max(wish, -even);       // a correction may slow the trains, never reverse them
    R += even + fix;
    owed -= fix;
  }

  const headT = t => (t.state === 'coast'
    ? (p => t.cutT + t.speed * COAST_MS * (p - p * p / 2))(clamp((at - t.since) / COAST_MS, 0, 1))
    : t.state === 'wait' || t.state === 'fade' ? t.body.t0
    : Math.max(t.body.t0, R + t.place));

  /** Move finished trains on. Called from both ingest and frame, so a sleeping canvas stays right. */
  function settle() {
    const keep = [];
    for (const t of trains) {
      if (t.state === 'run' && headT(t) >= t.body.t1) { t.state = 'arrive'; t.since = at; }
      if (t.state === 'wait' && R - t.stamp > LAP) { t.state = 'fade'; t.since = at; }
      const life = t.state === 'coast' || t.state === 'fade' ? COAST_MS : t.state === 'arrive' ? ARRIVE_MS : Infinity;
      if (life < Infinity && (reduced || at - t.since >= life)) { dirty = true; continue; }
      keep.push(t);
    }
    trains = keep;
  }

  /** Does this pad leave on this step of the bar? Told by the feed's `steps`, else learned from the last lap. */
  function leavesOn(i, k) {
    const s = pads[i];
    if (s.steps !== null) return !!(s.steps >> k & 1);
    const when = seen[i * BAR + k], before = s.heldFrom - when;
    return R - when < LAP || (s.held && before >= 0 && before < LAP);
  }
  /** The next step at which the pad would cut this train off, or null if none is known. */
  function cutoff(t, from, head) {
    const k0 = Math.floor(from + 0.5);
    for (let k = k0 + 1; k <= k0 + BAR; k++) if (leavesOn(t.pad, mod(k, BAR))) return k > head ? k : null;
    return null;
  }

  const runner = i => trains.find(t => t.pad === i && t.state === 'run');

  function cut(t, when) {
    const back = (at - when) / stepMs();
    t.cutT = clamp(headT(t) - back, t.body.t0, t.body.t1);
    t.speed = 1 / stepMs();
    t.state = 'coast';
    t.since = when;
    dirty = true;
  }
  function release(i) {
    for (const t of trains) if (t.pad === i && t.state === 'wait') { t.state = 'fade'; t.since = at; dirty = true; }
  }
  /** Lay the rest of a train again from where its head is now. */
  function relay(t, u) {
    const T = headT(t);
    t.body = { ...t.body, tk: T, uk: u, t1: T + (1 - u) * t.sec * 1000 / stepMs() };
    dirty = true;
  }
  function makeBody(p, t0, sec) {
    return { ...readShape(p), rev: p.rev === true, peak: unit(p.gain, 1), sw, t0, tk: t0, uk: 0, t1: t0 + sec * 1000 / stepMs() };
  }
  function add(t) {
    if (loop) { const lap = BAR * Math.floor(t.body.t0 / BAR); if (lap) { t.body.t0 -= lap; t.body.tk -= lap; t.body.t1 -= lap; t.place -= lap; } }
    if (trains.length >= MOST) trains.shift();
    trains.push({ id: nextId++, loop, held: false, since: at, stamp: R, ...t });
    dirty = true;
  }
  function wait(i, p, T, sec) {
    const place = loop ? mod(T, BAR) : T;
    const same = trains.find(t => t.pad === i && t.state === 'wait' && t.loop === loop && Math.abs(t.body.t0 - place) < 0.4);
    if (same) { same.stamp = R; return; }
    add({ pad: i, state: 'wait', held: true, sec, place: 0, body: makeBody(p, T, sec) });
  }

  function ingest(feed, now) {
    const f = isObj(feed) ? feed : {};
    if (!finite(now)) now = at ?? 0;
    advance(now);
    settle();
    const gap = lastIngest === null ? 0 : Math.max(0, now - lastIngest);
    lastIngest = now;

    /* Tempo and swing: a train keeps the ground it has covered; the rest of its body is laid at the new speed. */
    const newBpm = finite(f.bpm) ? clamp(f.bpm, 20, 400) : bpm;
    const newSw = finite(f.swing) ? clamp(f.swing, 0, 1) / 3 : sw;
    if (newSw !== sw) {
      const move = T => stepToTime(timeToStep(T, sw), newSw);
      for (const t of trains) {
        const h = headT(t), to = t.body;
        t.place += move(h) - h;
        if (t.cutT !== undefined) t.cutT = move(t.cutT);
        t.body = { ...to, sw: newSw, t0: move(to.t0), tk: move(to.tk), t1: move(to.t1) };
      }
      const T = R + offset; offset += move(T) - T;
      sw = newSw; dirty = true;
    }
    if (newBpm !== bpm) {
      const live = trains.filter(t => t.state === 'run').map(t => [t, heardAt(t.body, headT(t))]);
      bpm = newBpm;
      for (const [t, u] of live) relay(t, u);
      for (const t of trains) if (t.state === 'wait') { t.body = { ...t.body, t1: t.body.t0 + t.sec * 1000 / stepMs() }; dirty = true; }
    }
    const ms = stepMs();

    /* The playhead. A snapshot only says which step is playing, so the clock runs free inside that step,
     * is nudged when it leaves it, and is moved outright when the player moved. */
    const playing = f.playing === true;
    const step = Number.isInteger(f.step) && f.step >= 0 && f.step < BAR ? f.step : -1;
    const bar = Number.isInteger(f.bar) && f.bar >= 0 ? f.bar : null;
    const isLoop = !(f.mode === 'song' && bar !== null);
    const silent = f.alive === false && !playing;
    const list = Array.isArray(f.pads) ? f.pads : [];
    const due = [];
    const wasRunning = running;
    if (playing && step >= 0) {
      const tick = isLoop ? step : bar * BAR + step;
      let fresh = !running || isLoop !== loop, moved = tick !== lastTick;
      const est = R + offset + owed;
      const lap = isLoop && !fresh ? BAR * Math.round((est - stepToTime(tick, sw)) / BAR) : 0;
      const lo = stepToTime(tick + lap, sw), end = stepToTime(tick + lap + 1, sw);
      const hi = moved && gap > 0 && gap < 150 ? Math.min(end, lo + gap / ms) : end;
      const err = est < lo ? lo - est : est > hi ? hi - est : 0;
      if (fresh || Math.abs(err) > JUMP_STEPS) {
        // A strike's own age says how old the step is, better than anything else can.
        let old = wasRunning || !gap || gap > 150 ? 0 : gap / 2;
        for (let i = 0; i < PADS; i++) {
          const p = list[i], pos = isObj(p) ? readPos(p) : null;
          if (pos === null || (pads[i].pos !== null && pos >= pads[i].pos)) continue;
          const age = pos * readSec(p) * 1000;
          if (age < (end - lo) * ms) old = Math.max(old, age);
        }
        offset = lo + old / ms - R;
        owed = 0;
        fresh = true;
      } else owed += err;
      const span = fresh ? 1 : isLoop ? mod(tick - lastTick, BAR) : tick - lastTick;
      if (moved || fresh) for (let k = span >= 1 && span <= 4 ? span - 1 : 0; k >= 0; k--) due.push(stepToTime(tick + lap - k, sw));
      running = true; loop = isLoop; lastTick = tick;
    } else {
      if (running) for (const t of trains) if (t.state === 'wait') { t.state = 'fade'; t.since = at; dirty = true; }
      running = false; owed = 0; lastTick = null; loop = isLoop;
    }
    const rest = isLoop ? Math.max(0, step) : Math.max(0, bar * BAR + Math.max(0, step));

    for (let i = 0; i < PADS; i++) {
      const s = pads[i], p = isObj(list[i]) ? list[i] : null;
      if (s.present !== !!p) { s.present = !!p; dirty = true; }
      const pos = p && !silent ? readPos(p) : null;
      const sec = p ? readSec(p) : 0.3, held = !!p && p.held === true;
      let train = runner(i);

      if (held !== s.held) {
        if (!armsMoving()) armAt = now;
        s.held = held; s.heldFrom = R; dirty = true;
        if (!held) release(i);
        if (train) train.held = held;
      }

      /* Struck? The sound came out of silence, jumped back, or is younger than the last snapshot. */
      const age = pos === null ? 0 : pos * sec * 1000;
      const expected = s.pos === null ? 0 : s.pos * sec * 1000 + gap;
      const struck = pos !== null && (s.pos === null || pos < s.pos - 0.004 || (age <= gap + 2 && expected - age > 40));
      s.pos = pos;
      s.steps = p && Number.isInteger(p.steps) ? p.steps : null;

      if (struck) {
        if (train) { cut(train, Math.max(now - age, now - COAST_MS)); train = null; }
        let T = running ? R + offset + owed - age / ms : stepToTime(rest, sw);
        let onStep = null;
        if (running) {
          const k = Math.round(timeToStep(T, sw)), tick = stepToTime(k, sw);
          if (Math.abs(tick - T) * ms <= SNAP_MS) { T = tick; onStep = k; }
          else if (T < 0 && !isLoop) T = 0;
        }
        if (onStep !== null) seen[i * BAR + mod(onStep, BAR)] = R;
        if (held && running) wait(i, p, T, sec);
        else if (!held) {
          const place = running ? offset : T + age / ms - R;
          add({ pad: i, state: 'run', sec, place, body: makeBody(p, T, sec) });
        }
      } else if (train && pos === null) {
        // Silence before the end is a cut. Silence at the very end is just the end.
        if ((1 - heardAt(train.body, headT(train))) * train.sec * 1000 > 90) cut(train, now);
      } else if (train && pos !== null) {
        const u = heardAt(train.body, headT(train));
        if (Math.abs(pos - u) * train.sec * 1000 > DRIFT_MS) relay(train, pos);
      }

      /* A held pad that the engine never strikes still has departures: the steps it was leaving on. */
      if (held && running) {
        for (const T of due) if (leavesOn(i, mod(Math.round(timeToStep(T, sw)), BAR))) wait(i, p, T, sec);
      }
    }
  }

  const armsMoving = () => pads.some(s => s.arm !== (s.held ? 1 : 0));
  const moving = () => trains.some(t => t.state !== 'wait' && !(reduced && t.state === 'run')) || armsMoving();

  function frame(now) {
    if (!finite(now)) now = at ?? 0;
    advance(now);
    settle();
    const swing = armAt === null || reduced ? 1 : Math.max(0, now - armAt) / SIGNAL_MS;
    armAt = now;
    for (const s of pads) {
      const goal = s.held ? 1 : 0;
      s.arm = reduced ? goal : s.arm < goal ? Math.min(goal, s.arm + swing) : Math.max(goal, s.arm - swing);
    }
    const out = [];
    for (const t of trains) {
      const b = t.body, T = headT(t), live = t.state === 'run', ghost = !live && t.state !== 'wait';
      const from = timeToStep(b.t0, b.sw);
      const p = ghost ? clamp((at - t.since) / (t.state === 'arrive' ? ARRIVE_MS : COAST_MS), 0, 1) : 0;
      const still = reduced && live;
      const u = t.state === 'coast' ? heardAt(b, t.cutT) : heardAt(b, T);
      const waiting = t.state === 'wait' || t.state === 'fade';
      const headX = still ? from : timeToStep(Math.min(T, b.t1), b.sw);
      out.push({
        id: t.id, pad: t.pad, from,
        to: t.state === 'coast' ? headX : timeToStep(b.t1, b.sw),
        until: ghost ? null : cutoff(t, from, timeToStep(T, b.sw)),
        headX,
        amp: waiting ? 0 : (still ? peakOf(b) : loudAt(b, u)) * (1 - p),
        held: t.held, ghost, waiting, still, loop: t.loop, heard: u,
        opacity: t.state === 'arrive' ? (1 - p) ** 1.6 : 1 - p,
        body: b,
      });
    }
    out.sort((a, b) => rank(a) - rank(b));
    dirty = false;
    let head = -1;
    if (running) { head = timeToStep(R + offset, sw); if (loop) head = mod(head, BAR); if (reduced) head = Math.floor(head); }
    return { active: moving(), head, loop, reduced, trains: out, signals: pads.map(s => (s.present ? { held: s.held, arm: s.arm } : null)) };
  }

  return {
    ingest,
    frame,
    draw: createPainter(),
    hitTest,
    setReducedMotion(v) { reduced = !!v; dirty = true; },
    get reducedMotion() { return reduced; },
    /** True while the picture is changing, or has changed since the last frame(). */
    get active() { return dirty || moving(); },
  };
}

const readPos = p => (finite(p.pos) && p.pos > -0.01 && p.pos <= 1 ? Math.max(0, p.pos) : null);
const readSec = p => (finite(p.sec) && p.sec > 0 ? clamp(p.sec, 0.01, 60) : 0.3);
const rank = t => (t.ghost ? 0 : t.waiting ? 1 : 2);
function peakOf(b) { let m = 0; for (const v of b.amp) if (v > m) m = v; return m * b.peak; }

/* ========================================================================== *
 * Drawing
 * ========================================================================== */

const BODY = 0.62;          // share of the row's height a full-volume train may fill
const TOOTH = 2.5;          // px between outline points; long trains use up to twice this
const MIN_LEN = 6;          // px: a tick shorter than this would not be seen

function hitTest(geom, x, y) {
  const list = isObj(geom) && Array.isArray(geom.signals) ? geom.signals : [];
  let best = null, bestD = Infinity;
  for (let pad = 0; pad < PADS; pad++) {
    const s = list[pad];
    if (!isObj(s) || !finite(s.x) || !finite(s.y)) continue;
    const row = geom.rows?.[pad], dx = Math.abs(x - s.x), dy = Math.abs(y - s.y);
    const reach = Math.max(22, (s.r || 0) + 6), tall = Math.min(reach, Math.max((s.r || 0) + 2, (row?.h || 0) / 2 + 2));
    if (dx > reach || dy > tall) continue;
    const d = Math.hypot(dx, dy);
    if (d < bestD) { bestD = d; best = pad; }
  }
  return best === null ? null : { kind: 'signal', pad: best };
}

function createPainter() {
  const paths = new WeakMap();
  const known = new Map();                   // step -> x, refilled every draw
  let xAt = null, wrap = 0, span = 0, x0 = 0;

  /** x of a whole step, repaired when the app has no answer (past the end of the song). */
  function whole(k) {
    let x = known.get(k);
    if (x !== undefined) return x;
    x = Number(xAt(k));
    if (!Number.isFinite(x)) x = k > 0 ? whole(k - 1) + (k > 1 ? whole(k - 1) - whole(k - 2) : 0) : 0;
    known.set(k, x);
    return x;
  }
  /** x of any step position. Only whole steps are asked for, so a swung xAt stays in a straight line between them. */
  function X(p) {
    let lap = 0;
    if (wrap) { lap = Math.floor(p / wrap); p -= lap * wrap; }
    const k = Math.floor(p), a = whole(k), f = p - k;
    let b = f ? (wrap && k + 1 === wrap ? x0 + span : whole(k + 1)) : a;
    if (b < a) b = a;
    return a + (b - a) * f + lap * span;
  }
  function aim(geom, rounds) {
    known.clear();
    xAt = geom.xAt; wrap = rounds; span = 0;
    if (!wrap) return;
    x0 = whole(0);
    let end = Number(xAt(wrap));
    const last = whole(wrap - 1);
    if (!(end > last)) end = last + Math.max(1, last - whole(wrap - 2));   // xAt wrapped back to the first step
    span = end - x0;
  }

  /**
   * The train's shape, x from its departure point, y about the row centre: `body` to fill, `rim` a dark band just
   * outside it, `back` both together, `line` a thin band just inside. Built once and kept until its ground changes.
   * Fills are far cheaper to raster than stroking a thousand teeth every frame.
   */
  function outline(b, left, width, half, smooth) {
    const from = timeToStep(b.t0, b.sw), to = timeToStep(b.t1, b.sw);
    let sig = half * 7.13 + width + (smooth ? 0.5 : 0);
    for (let k = Math.ceil(from); k < to; k++) sig = (sig * 1.0009 + (X(k) - left)) % 1e7;
    const kept = paths.get(b);
    if (kept && Math.abs(kept.sig - sig) < 0.02) return kept;
    const stretch = Math.max(1, MIN_LEN / Math.max(0.01, width));
    const long = width * stretch, n = clamp(Math.ceil(long / clamp(long / 220, TOOTH, 2 * TOOTH)), 6, 800);
    const xs = new Float32Array(n + 1), ys = new Float32Array(n + 1);
    for (let j = 0; j <= n; j++) {
      const T = b.t0 + (b.t1 - b.t0) * j / n, reach = (b.t1 - b.t0) / n / 2;
      let u0 = heardAt(b, T - reach), u1 = heardAt(b, T + reach);
      if (b.rev) [u0, u1] = [1 - u1, 1 - u0];
      let v = 0, z = 0;
      const k1 = Math.min(BINS - 1, Math.round(u1 * (BINS - 1)));
      for (let k = Math.max(0, Math.round(u0 * (BINS - 1))); k <= k1; k++) if (b.amp[k] >= v) { v = b.amp[k]; z = b.teeth[k]; }
      xs[j] = (X(timeToStep(T, b.sw)) - left) * stretch;
      ys[j] = Math.max(0.8, v * b.peak * half * (j % 2 && !smooth ? 1 - 0.8 * z : 1));
    }
    const ring = (path, grow) => {
      path.moveTo(xs[0], -grow(0));
      for (let j = 1; j <= n; j++) path.lineTo(xs[j], -grow(j));
      for (let j = n; j >= 0; j--) path.lineTo(xs[j], grow(j));
      path.closePath();
    };
    const thick = j => {                       // the band keeps its width on steep teeth
      const rise = Math.max(Math.abs(ys[j] - ys[Math.max(0, j - 1)]), Math.abs(ys[Math.min(n, j + 1)] - ys[j]));
      return Math.min(3.2, 1.2 * Math.hypot(1, rise / Math.max(0.5, xs[n] / n)));
    };
    const made = { sig, body: new Path2D(), back: new Path2D(), rim: new Path2D(), line: new Path2D() };
    ring(made.body, j => ys[j]);
    ring(made.back, j => ys[j] + 1.5);
    ring(made.rim, j => ys[j] + 1.5);
    ring(made.rim, j => ys[j]);
    ring(made.line, j => ys[j]);
    ring(made.line, j => Math.max(0, ys[j] - thick(j)));
    paths.set(b, made);
    return made;
  }

  /** Paint one stretch of a train, a..b px from its departure, once for every lap it touches. */
  function stretch(g, left, a, b, y, half, clip, paint) {
    if (!(b > a)) return;
    const first = wrap ? Math.floor((left + a - x0) / span + 1e-6) : 0;
    const last = wrap ? Math.ceil((left + b - x0) / span - 1e-6) - 1 : 0;
    for (let lap = first; lap <= last; lap++) {
      const shift = left - lap * span;
      const l = wrap ? Math.max(shift + a, x0) : shift + a, r = wrap ? Math.min(shift + b, x0 + span) : shift + b;
      if (r <= l || r < clip.x || l > clip.x + clip.w) continue;
      g.save();
      g.beginPath(); g.rect(l, y - half - 3, r - l, half * 2 + 6); g.clip();
      g.translate(shift, y);
      paint();
      g.restore();
    }
  }
  const onRow = (x, left) => (wrap ? x0 + mod(left + x - x0, span) : left + x);

  function train(g, t, row, share, clip, col) {
    const b = t.body, half = row.h * share / 2, left = X(t.from);
    const end = X(timeToStep(b.t1, b.sw)) - left, width = Math.max(0.01, end), wide = Math.max(1, MIN_LEN / width);
    const px = p => (X(p) - left) * wide;
    const shape = outline(b, left, width, half, t.waiting);
    const dark = col.gauge || '#14191E', sound = col.sound || '#FF6E50', hi = col.soundHi || sound, ink = col.ink || '#F7F2EB';
    const head = px(t.headX), to = px(Math.min(t.to, t.until ?? Infinity));

    /* On a row that wraps, a very long train is cut to one lap so it never runs over itself. */
    const lap = wrap ? span : Infinity;
    const ahead = t.ghost ? 0 : t.still ? Math.min(lap, to) : Math.min(to - head, Math.max(lap / 4, lap - head));
    const behind = Math.min(head, lap - ahead);
    /* A dark edge keeps the train apart from a lit step of the same colour. */
    const solid = () => {
      g.globalAlpha = 0.62 * t.opacity; g.fillStyle = dark; g.fill(shape.rim, 'evenodd');
      g.globalAlpha = 0.95 * t.opacity; g.fillStyle = hi; g.fill(shape.body);
    };
    const hollow = line => {
      g.globalAlpha = 0.72 * t.opacity; g.fillStyle = dark; g.fill(shape.back);
      g.globalAlpha = 0.9 * t.opacity; g.fillStyle = line; g.fill(shape.line, 'evenodd');
    };

    if (t.waiting) {                                       // hollow, behind a stop bar, standing at its step
      stretch(g, left, 0, Math.min(lap, to), row.y, half, clip, () => hollow(ink));
      const x = onRow(0, left), h = Math.max(3, half), bar = wrap || X(t.from + 1) - left > 8 ? 3 : 1.6;
      g.globalAlpha = t.opacity;
      g.fillStyle = dark; g.fillRect(x - 1, row.y - h - 1, bar + 2, h * 2 + 2);
      g.fillStyle = ink; g.fillRect(x, row.y - h, bar, h * 2);
      g.globalAlpha = 1;
      return;
    }
    if (t.still) {                                         // no travel: the whole track is lit, with a level bar at its step
      stretch(g, left, 0, ahead, row.y, half, clip, t.held ? () => hollow(ink) : solid);
      const x = onRow(0, left), h = Math.max(3, t.amp * half + 2);
      g.globalAlpha = 1;
      g.fillStyle = dark; g.fillRect(x - 1, row.y - h - 1, 6, h * 2 + 2);
      g.fillStyle = ink; g.fillRect(x, row.y - h, 4, h * 2);
      return;
    }
    if (ahead > 0.5) stretch(g, left, head, head + ahead, row.y, half, clip, () => hollow(t.held ? ink : hi));
    if (behind > 0) stretch(g, left, head - behind, head, row.y, half, clip, t.held ? () => hollow(ink) : solid);

    /* The head stands as tall as the sound is loud at this moment. */
    const x = onRow(head, left), h = Math.max(2.5, t.amp * half + 1.5), n = Math.min(h, 4.5);
    if (x < clip.x - 8 || x > clip.x + clip.w + 8) return;
    const nose = grow => {
      g.beginPath();
      g.moveTo(x - 2 - grow, row.y - h - grow); g.lineTo(x + 1 + grow, row.y - h - grow);
      g.lineTo(x + 1 + grow, row.y - n); g.lineTo(x + 5 + grow, row.y); g.lineTo(x + 1 + grow, row.y + n);
      g.lineTo(x + 1 + grow, row.y + h + grow); g.lineTo(x - 2 - grow, row.y + h + grow);
      g.closePath();
    };
    const bold = t.ghost ? t.opacity ** 3 : 1;
    g.globalAlpha = 0.8 * bold; g.fillStyle = dark; nose(1.2); g.fill();
    g.globalAlpha = bold;
    nose(0);
    if (t.held) { g.strokeStyle = ink; g.lineWidth = 1.2; g.stroke(); } else { g.fillStyle = ink; g.fill(); }
    g.globalAlpha = 1;
  }

  /** A semaphore. Arm down, thin and grey: clear. Arm level, thick and notched: stop. */
  function signal(g, s, state, col) {
    const r = clamp(finite(s.r) ? s.r : 6, 3, 40), on = state.arm > 0.5;
    const ink = col.ink || '#F7F2EB', rest = col.off || '#6B7784', tone = on ? ink : rest;
    const thick = r * (0.34 + 0.5 * state.arm), long = r * (1.15 + 0.35 * state.arm);
    g.save();
    g.translate(s.x - r * 0.7, s.y);
    g.fillStyle = tone;
    g.fillRect(-r * 0.13, -r, r * 0.26, r * 2);
    g.fillRect(-r * 0.4, r - r * 0.2, r * 0.8, r * 0.2);
    g.translate(0, -r * 0.5);
    g.rotate((1 - state.arm) * 0.95);
    g.beginPath();
    g.moveTo(0, -thick / 2); g.lineTo(long, -thick / 2);
    if (on) g.lineTo(long - thick * 0.45, 0);
    g.lineTo(long, thick / 2); g.lineTo(0, thick / 2);
    g.closePath(); g.fill();
    g.restore();
  }

  return function draw(g, geom, frame, feed, col) {
    if (!g || !isObj(geom) || !isObj(frame) || !Array.isArray(frame.trains)) return;
    const c = isObj(col) ? col : {};
    const w = finite(geom.w) ? geom.w : 0, h = finite(geom.h) ? geom.h : 0;
    const clip = isObj(geom.clip) ? geom.clip : { x: 0, y: 0, w, h };
    g.save();
    g.clearRect(0, 0, w, h);
    if (typeof geom.xAt === 'function' && Array.isArray(geom.rows)) {
      g.save();
      g.beginPath(); g.rect(clip.x, clip.y, clip.w, clip.h); g.clip();
      const share = finite(geom.body) ? clamp(geom.body, 0.1, 1) : BODY;
      let aimed = null;
      for (const t of frame.trains) {
        const row = geom.rows[t.pad];
        if (!isObj(row) || !finite(row.y) || !(row.h > 0) || !t.body) continue;
        // geom.wrap says what the row is: 16 for a Pattern row whatever is playing, 0 for the Song timetable.
        const rounds = geom.wrap === undefined ? (t.loop ? BAR : 0) : geom.wrap ? BAR : 0;
        if (!rounds && t.loop) continue;                   // a loop has no place on the song's timetable
        if (rounds !== aimed) aim(geom, aimed = rounds);
        train(g, t, row, share, clip, c);
      }
      g.restore();
    }
    const states = Array.isArray(frame.signals) ? frame.signals : [];
    for (let pad = 0; pad < PADS; pad++) {
      const state = states[pad], s = Array.isArray(geom.signals) ? geom.signals[pad] : null, row = geom.rows?.[pad];
      if (!state) continue;
      if (isObj(s) && finite(s.x) && finite(s.y)) signal(g, s, state, c);
      else if (geom.signals !== false && state.arm > 0 && isObj(row) && finite(row.y)) { // no signals shown: put one up beside the first step while held
        const r = clamp(row.h * 0.28, 4, 7), x = clip.x - r * 1.3;
        if (x > r) {
          g.globalAlpha = 0.85; g.fillStyle = c.gauge || '#14191E'; g.fillRect(x - r * 1.3, row.y - r - 2, r * 2.5, r * 2 + 4); g.globalAlpha = 1;
          signal(g, { x, y: row.y, r }, state, c);
        }
      }
    }
    g.restore();
  };
}
