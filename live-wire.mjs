/**
 * live-wire.mjs: the patch cables, moving with what is really on them.
 *
 * Every wire is a strip of recent time, like the paper on a telegraph register. The jack the signal leaves
 * from is now, and distance along the wire is the past, at the same scale on every wire (PX_PER_BEAT).
 *   sound    the wire carries the real wave of that output, swelling and falling as its loudness did
 *   control  the wire bends by the value itself: an LFO slides along it, an envelope passes as a hump
 * A wire can also be pulled aside and let go. It rings and settles; the app plays a note.
 *
 * No dependencies and no DOM at import time. The clock is passed in, so Node can test the model.
 */

export const PX_PER_BEAT = 240;
export const CONTROL_RATE = 90;      // the engine keeps control values at this many a second
const SPACING = 3;                   // px between drawn points
const SWING = 11;                     // px the wire can move to each side
const RING_MS = 620, RING_HZ = 11;
const KEEP_MS = 3000;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, d = 0) => (Number.isFinite(v) ? v : d);

/** Sample a path into evenly spaced points with their normals. `at(s)` returns {x, y} at length s. */
export function samplePath(at, len, spacing = SPACING) {
  const n = Math.max(2, Math.ceil(finite(len) / spacing) + 1), step = finite(len) / (n - 1);
  const x = new Float32Array(n), y = new Float32Array(n), nx = new Float32Array(n), ny = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = at(i * step); x[i] = p.x; y[i] = p.y; }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), dx = x[b] - x[a], dy = y[b] - y[a], d = Math.hypot(dx, dy) || 1;
    // Always the side that faces up (or right on an upright run), so "more" bends the same way on every wire.
    const flip = dx < -0.01 || (Math.abs(dx) <= 0.01 && dy > 0) ? -1 : 1;
    nx[i] = (dy / d) * flip; ny[i] = (-dx / d) * flip;
  }
  // The turn from an upright run to a level one may flip the side. Follow it from the start instead of jumping.
  for (let i = 1; i < n; i++) if (nx[i] * nx[i - 1] + ny[i] * ny[i - 1] < 0) { nx[i] = -nx[i]; ny[i] = -ny[i]; }
  return { x, y, nx, ny, n, len: finite(len), step };
}

/** A stretch of the wave that starts and ends on a rising zero, so it can repeat along a wire without a jump. */
export function steadyWave(d) {
  if (!d || d.length < 64) return null;
  let a = -1, b = -1, top = 0, cycles = 0;
  for (let i = 0; i < d.length - 1; i++) {
    top = Math.max(top, Math.abs(finite(d[i])));
    if (d[i] <= 0 && d[i + 1] > 0) { if (a < 0) a = i; else cycles++; b = i; }
  }
  if (top < 1e-4) return null;
  if (a < 0 || b - a < 24) { a = 0; b = d.length - 1; cycles = 1; }
  // Higher notes make shorter waves on the wire, squeezed so that a deep bass and a bright lead both read as waves.
  const period = (b - a) / cycles;
  return { d, a, span: b - a, top, rate: period / (18 * Math.pow(Math.max(24, period) / 50, .45)) };
}

export function createLiveWire() {
  const outs = new Map();   // output id -> { control, wave, prev, level: [{t, v}], scope, at }
  const ring = new Map();   // cable id -> { s, amp, t0 } after a pluck
  let bend = null;          // { id, s, d } while a finger holds the wire
  let bpm = 120, alive = false, last = 0;

  function ingest({ outs: list = {}, bpm: b, alive: on = false } = {}, now = 0) {
    bpm = clamp(finite(b, 120), 20, 400); alive = !!on; last = now;
    for (const [id, o] of Object.entries(list)) {
      if (!o) continue;
      let r = outs.get(id);
      if (!r) outs.set(id, r = { control: false, wave: null, level: [], scope: null, at: 0 });
      r.control = !!o.control; r.at = now;
      if (r.control) { r.scope = o.scope || null; continue; }
      const w = alive ? steadyWave(o.scope) : null;
      if (w) r.wave = w;
      r.level.push({ t: now, v: w ? Math.min(1, w.top) : 0 });
      while (r.level.length > 2 && now - r.level[1].t > KEEP_MS) r.level.shift();
    }
  }

  /** Loudness of a sound output `ago` ms before `now`. */
  function levelAt(id, t) {
    const l = outs.get(id)?.level; if (!l?.length) return 0;
    if (t >= l[l.length - 1].t) return l[l.length - 1].v;
    for (let i = l.length - 1; i > 0; i--) if (t >= l[i - 1].t) {
      const p = l[i - 1], q = l[i]; return p.v + (q.v - p.v) * (t - p.t) / Math.max(1, q.t - p.t);
    }
    return 0;
  }
  /** Value of a control output at time t. The scope is newest last. */
  function controlAt(id, t) {
    const r = outs.get(id), d = r?.scope; if (!d?.length) return 0;
    const k = d.length - 1 - Math.max(0, r.at - t) / 1000 * CONTROL_RATE;
    if (k < 0) return 0;
    const i = Math.floor(k), f = k - i;
    return clamp(finite(d[i]) * (1 - f) + finite(d[Math.min(d.length - 1, i + 1)]) * f, -1.5, 1.5);
  }

  /** How far the wire is off its line, in px, at length s. */
  function shift(id, out, s, len, now) {
    const r = outs.get(out), ago = s / PX_PER_BEAT * 60000 / bpm;
    // A plug does not move, so the wire is still at both ends.
    const ends = Math.min(1, s / 16, (len - s) / 16);
    let y = 0;
    if (r && alive) {
      if (r.control) y = controlAt(out, now - ago) * SWING;
      else if (r.wave) {
        const { d, a, span, top, rate } = r.wave, lv = levelAt(out, now - ago);
        if (lv > .004) {
          let k = (s - now * .06) * rate % span; if (k < 0) k += span;
          y = finite(d[a + Math.floor(k)]) / top * Math.pow(lv, .7) * SWING;
        }
      }
    }
    const tent = (at) => { const u = s < at ? s / Math.max(1, at) : (len - s) / Math.max(1, len - at); return u * u * (3 - 2 * u); };
    if (bend?.id === id) y = y * .3 + bend.d * tent(bend.s);
    const p = ring.get(id);
    if (p) {
      const age = now - p.t0;
      if (age < RING_MS) y += p.d * tent(p.s) * Math.exp(-age / 170) * Math.cos(age / 1000 * RING_HZ * 2 * Math.PI);
    }
    return y * ends;
  }

  function active(now) {
    for (const [id, p] of ring) if (now - p.t0 >= RING_MS) ring.delete(id);
    return alive || !!bend || ring.size > 0;
  }
  const moves = (id, out) => bend?.id === id || ring.has(id) || (alive && outs.has(out));

  /** wires: [{ id, out, pts, color, width, alpha }] */
  function draw(g, wires, now) {
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const w of wires) {
      const { pts } = w; if (!pts || pts.n < 2) continue;
      g.beginPath();
      for (let i = 0; i < pts.n; i++) {
        const y = shift(w.id, w.out, i * pts.step, pts.len, now), px = pts.x[i] + pts.nx[i] * y, py = pts.y[i] + pts.ny[i] * y;
        i ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.globalAlpha = w.alpha ?? 1;
      g.strokeStyle = w.edge; g.lineWidth = w.width + 3; g.stroke();
      g.strokeStyle = w.color; g.lineWidth = w.width; g.stroke();
    }
    g.globalAlpha = 1;
  }

  return {
    ingest, active, moves, draw, shift, levelAt, controlAt,
    pull(id, s, d) { bend = { id, s, d: clamp(finite(d), -46, 46) }; },
    letGo(now = last) { if (!bend) return 0; const b = bend; bend = null; ring.set(b.id, { s: b.s, d: b.d, t0: now }); return Math.abs(b.d) / 46; },
    get bend() { return bend; },
    drop() { bend = null; ring.clear(); outs.clear(); alive = false; },
  };
}
