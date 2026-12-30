/*
 * marey-score.mjs — The Signal House
 * ---------------------------------------------------------------------------
 * Shared, zero-build Marey graphic-timetable & telegraph-register module.
 *
 * Étienne-Jules Marey's 1885 graphical train timetables plotted distance up the
 * page against time across it, so a train became a single diagonal line and its
 * SPEED became that line's SLOPE. An express is simply a steeper line; a train
 * running the other way slopes the other way. Nothing is labelled that the
 * geometry does not already say. The same grammar is used here for playback
 * rate on the 30-second tape.
 *
 * The event strip beneath the tape follows the Smithsonian's multi-trace
 * telegraph registers of the 1850s: a handful of parallel ink traces on one
 * moving paper band, each track named once in the left margin, each event a
 * crisp diamond stylus mark. Labels are dropped — never stacked — when marks
 * crowd, exactly as a register operator would annotate only what fits.
 *
 * The song view and the printable 1080x1080 score plate use Marey's continuous
 * station rails: an instrument that plays through two adjacent song parts draws
 * one unbroken horizontal rail across the join, and only gains a terminal tick
 * and hollow station dot where it genuinely enters or leaves the composition.
 *
 * Everything above the canvas layer is pure, deterministic, finite and exported
 * so it can be unit tested in plain Node with no browser and no build step.
 */

/* ========================================================================== *
 * 0. Small numeric & colour helpers (all total, all finite)
 * ========================================================================== */

const PAD_ROWS = 8;

/**
 * Coerce to a finite number, falling back to `fb`.
 *
 * `null`, `''`, booleans and objects are treated as ABSENT rather than as zero,
 * so an omitted option reaches its documented default instead of collapsing to
 * 0 (which silently disabled label spacing and plate sizing).
 */
function num(v, fb = 0) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fb;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : fb;
  }
  return fb;
}

/** Coerce to a finite integer in `[lo, hi]`. */
function int(v, fb = 0, lo = -1e9, hi = 1e9) {
  const n = Math.round(num(v, fb));
  return Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : fb));
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, num(v, lo)));
const clamp01 = v => clamp(v, 0, 1);
const lerp = (a, b, u) => a + (b - a) * u;

/** Snap to the pixel grid a hairline wants, so 1px rules stay 1px. */
const hair = v => Math.round(num(v, 0)) + 0.5;

/** Default theme tokens, so a missing/partial `col` never throws. */
const DEFAULT_COL = Object.freeze({
  time: '#F4C83B',
  mod: '#5EB9F0',
  sound: '#FF6E50',
  ink: '#F7F2EB',
  hair: '#A69E8B',
  grid: '#3A3446',
  gauge: '#18161E',
  lip: '#100D14',
  fontUI: '"Familjen Grotesk", system-ui, sans-serif',
  fontMono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  fontManual: '"Familjen Grotesk", system-ui, sans-serif',
});

/** Merge caller tokens over the defaults, dropping blanks. */
function tokens(col) {
  const out = { ...DEFAULT_COL };
  if (col && typeof col === 'object') {
    for (const k of Object.keys(DEFAULT_COL)) {
      const v = col[k];
      if (typeof v === 'string' && v.trim()) out[k] = v.trim();
    }
  }
  return out;
}

/** Parse `#rgb`, `#rrggbb` and `rgb()/rgba()` into a byte triplet, else null. */
function rgbOf(color) {
  if (typeof color !== 'string') return null;
  const s = color.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [0, 1, 2].map(i => parseInt(m[1][i] + m[1][i], 16));
  m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgba?\(\s*([0-9.]+)[\s,]+([0-9.]+)[\s,]+([0-9.]+)/i.exec(s);
  if (m) return [1, 2, 3].map(i => clamp(Math.round(Number(m[i])), 0, 255));
  return null;
}

/**
 * `color` at opacity `a`. Hex and rgb() become a plain `rgba()` so the result is
 * readable by a Node test mock; anything exotic falls back to `color-mix`.
 */
function alpha(color, a) {
  const o = clamp01(a), rgb = rgbOf(color);
  if (rgb) return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.round(o * 1000) / 1000})`;
  if (typeof color !== 'string' || !color.trim()) return `rgba(247,242,235,${Math.round(o * 1000) / 1000})`;
  return `color-mix(in srgb, ${color.trim()} ${Math.round(o * 100)}%, transparent)`;
}

/** Mix two colours by `u`, byte-wise, with a graceful non-hex fallback. */
function mix(a, b, u) {
  const ra = rgbOf(a), rb = rgbOf(b), t = clamp01(u);
  if (!ra || !rb) return t < 0.5 ? a : b;
  return `rgb(${ra.map((v, i) => Math.round(lerp(v, rb[i], t))).join(',')})`;
}

/* ========================================================================== *
 * 0b. Defensive canvas shims
 *
 * The module must run against a real CanvasRenderingContext2D, a headless
 * polyfill, and a bare recording mock in the unit tests. Every optional method
 * is probed before use and every path is written with moveTo/lineTo primitives
 * that all three are guaranteed to have.
 * ========================================================================== */

const can = (g, name) => !!g && typeof g[name] === 'function';

/** Approximate text width; falls back to a mono-ish estimate without metrics. */
function textW(g, str, px) {
  const s = String(str ?? '');
  if (can(g, 'measureText')) {
    try {
      const m = g.measureText(s);
      const w = num(m && m.width, NaN);
      if (Number.isFinite(w) && w > 0) return w;
    } catch { /* fall through to the estimate */ }
  }
  return s.length * num(px, 10) * 0.58;
}

function setFont(g, weight, px, family) {
  if (!g) return;
  g.font = `${weight} ${Math.max(1, Math.round(num(px, 10)))}px ${family || DEFAULT_COL.fontMono}`;
}

function dash(g, pattern) {
  if (can(g, 'setLineDash')) g.setLineDash(pattern);
}

/** Straight 1px rule between two points. */
function rule(g, x1, y1, x2, y2, color, width = 1) {
  if (!g) return;
  g.beginPath();
  g.moveTo(num(x1), num(y1));
  g.lineTo(num(x2), num(y2));
  g.strokeStyle = color;
  g.lineWidth = Math.max(0.5, num(width, 1));
  g.stroke();
}

/** Rounded-rect path built from primitives, so no `roundRect` is required. */
function roundPath(g, x, y, w, h, r) {
  const X = num(x), Y = num(y), W = Math.max(0, num(w)), H = Math.max(0, num(h));
  const R = Math.max(0, Math.min(num(r, 0), W / 2, H / 2));
  g.beginPath();
  g.moveTo(X + R, Y);
  g.lineTo(X + W - R, Y);
  if (R > 0 && can(g, 'quadraticCurveTo')) g.quadraticCurveTo(X + W, Y, X + W, Y + R); else g.lineTo(X + W, Y + R);
  g.lineTo(X + W, Y + H - R);
  if (R > 0 && can(g, 'quadraticCurveTo')) g.quadraticCurveTo(X + W, Y + H, X + W - R, Y + H); else g.lineTo(X + W - R, Y + H);
  g.lineTo(X + R, Y + H);
  if (R > 0 && can(g, 'quadraticCurveTo')) g.quadraticCurveTo(X, Y + H, X, Y + H - R); else g.lineTo(X, Y + H - R);
  g.lineTo(X, Y + R);
  if (R > 0 && can(g, 'quadraticCurveTo')) g.quadraticCurveTo(X, Y, X + R, Y); else g.lineTo(X + R, Y);
  g.closePath();
}

/** Crisp filled diamond (the telegraph stylus mark) centred on x,y. */
function diamond(g, x, y, r) {
  const X = num(x), Y = num(y), R = Math.max(1, num(r, 3));
  g.beginPath();
  g.moveTo(X, Y - R);
  g.lineTo(X + R, Y);
  g.lineTo(X, Y + R);
  g.lineTo(X - R, Y);
  g.closePath();
}

/** Hollow station dot — an instrument entering or leaving the composition. */
function stationDot(g, x, y, r, color, bg) {
  g.beginPath();
  g.arc(num(x), num(y), Math.max(1, num(r, 3)), 0, Math.PI * 2);
  g.fillStyle = bg;
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.stroke();
}

/* ========================================================================== *
 * 1. 1840s speed-as-slope (30s tape / Time Loom)
 * ========================================================================== */

/** Named services, in the idiom of a printed timetable's train column. */
const RATE_LABELS = new Map([
  [1, '1× NORMAL'],
  [2, '2× EXPRESS'],
  [0.5, '0.5× HALF'],
  [-1, '−1× REVERSE'],
]);

/** Round away float dust so 0.5000000001 still reads as the HALF service. */
const tidyRate = r => Math.round(r * 1e6) / 1e6;

function rateLabel(rate) {
  if (RATE_LABELS.has(rate)) return RATE_LABELS.get(rate);
  // Keep the typographic minus of the printed plate for reverse running.
  const body = rate < 0 ? `−${tidyRate(Math.abs(rate))}` : `${tidyRate(rate)}`;
  return `${body}×`;
}

/**
 * Marey speed-as-slope geometry for a playback rate inside one loop window.
 *
 * Slower than real time climbs a shallower line; an express climbs the full
 * height of the band more than once; reverse running slopes downward. Always
 * returns finite numbers, whatever it is handed.
 */
export function computeSpeedSlope(rate, x0, x1, yTop, yBot, playFrac = null) {
  // --- sanitise the rate -----------------------------------------------
  let r = tidyRate(num(rate, 1));
  if (r === 0) r = 1;
  if (Math.abs(r) > 16) r = Math.sign(r) * 16;
  if (Math.abs(r) < 1 / 16) r = Math.sign(r) / 16;
  const direction = r < 0 ? -1 : 1;
  const mag = Math.abs(r);

  // --- sanitise the plot box -------------------------------------------
  const ax = num(x0, 0), bx = num(x1, 0);
  let lo = Math.min(ax, bx), hi = Math.max(ax, bx);
  if (hi - lo < 1) hi = lo + 1;
  const ty = num(yTop, 0), by = num(yBot, 0);
  let top = Math.min(ty, by), bot = Math.max(ty, by);
  if (bot - top < 1) bot = top + 1;
  const midY = (top + bot) / 2;

  // --- the diagonals ----------------------------------------------------
  // At or below real time one diagonal climbs `mag` of the band's height; above
  // real time the train covers the whole height `n` times across the window,
  // which is precisely "twice the distance in the same time" for the express.
  const n = mag > 1 ? Math.max(1, Math.min(8, Math.round(mag))) : 1;
  const span = (hi - lo) / n;
  const rise = mag > 1 ? bot - top : (bot - top) * mag;
  const segments = [];
  for (let i = 0; i < n; i++) {
    const sx = lo + span * i, ex = lo + span * (i + 1);
    segments.push(direction < 0
      ? { x1: sx, y1: top, x2: ex, y2: top + rise }
      : { x1: sx, y1: bot, x2: ex, y2: bot - rise });
  }
  // Exact spec geometry for the half service: (x0,yBot) -> (x1, midY).
  if (mag === 0.5) segments[0].y2 = midY;

  // --- slope angle, signed so climbing reads positive --------------------
  const s0 = segments[0];
  const angleDeg = Math.atan2(-(s0.y2 - s0.y1), s0.x2 - s0.x1) * 180 / Math.PI;

  // --- live train position ----------------------------------------------
  let dot = null;
  const f = num(playFrac, NaN);
  if (Number.isFinite(f) && f >= 0 && f <= 1) {
    const idx = Math.max(0, Math.min(n - 1, Math.floor(f * n)));
    const seg = segments[idx];
    const u = clamp01(f * n - idx);
    dot = { x: lerp(seg.x1, seg.x2, u), y: lerp(seg.y1, seg.y2, u) };
  }

  return { rate: r, direction, label: rateLabel(r), angleDeg, segments, dot };
}

/**
 * Draw the Marey train-slope overlay on the tape: reference ticks, the
 * diagonal(s), a directional chevron, a compact service pill and — while
 * playing — the glowing amber train dot.
 *
 * Returns the computed slope so callers can hit-test or label elsewhere.
 */
export function drawSpeedSlopeOverlay(g, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const slope = computeSpeedSlope(o.rate, o.x0, o.x1, o.yTop, o.yBot, o.playFrac ?? null);
  if (!g || !can(g, 'beginPath')) return slope;
  const c = tokens(o.col);

  const xs = slope.segments.flatMap(s => [s.x1, s.x2]);
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const ty = Math.min(num(o.yTop, 0), num(o.yBot, 0));
  const by = Math.max(num(o.yTop, 0), num(o.yBot, 0));
  const line = slope.direction < 0 ? c.mod : c.time;

  if (can(g, 'save')) g.save();
  g.globalAlpha = 1;
  g.lineJoin = 'round';
  g.lineCap = 'butt';

  // --- faint reference graticule: the timetable's own ruling ------------
  dash(g, [2, 4]);
  for (let k = 0; k <= 4; k++) {
    const x = hair(lerp(lo, hi, k / 4));
    rule(g, x, ty, x, by, alpha(c.grid, 0.5), 1);
  }
  for (let k = 0; k <= 2; k++) {
    const y = hair(lerp(by, ty, k / 2));
    rule(g, lo, y, hi, y, alpha(c.grid, k === 1 ? 0.34 : 0.5), 1);
  }
  dash(g, []);

  // --- the train line(s) -------------------------------------------------
  for (const s of slope.segments) {
    // A dark backing stroke keeps the diagonal legible over bright waveform.
    rule(g, s.x1, s.y1, s.x2, s.y2, alpha(c.lip, 0.62), 4.2);
    rule(g, s.x1, s.y1, s.x2, s.y2, line, 1.8);
  }

  // --- directional chevron at the head of the service --------------------
  const head = slope.segments[slope.segments.length - 1];
  const dx = head.x2 - head.x1, dy = head.y2 - head.y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len, k = 7;
  g.beginPath();
  g.moveTo(head.x2 - ux * k - uy * k * 0.52, head.y2 - uy * k + ux * k * 0.52);
  g.lineTo(head.x2, head.y2);
  g.lineTo(head.x2 - ux * k + uy * k * 0.52, head.y2 - uy * k - ux * k * 0.52);
  g.strokeStyle = line;
  g.lineWidth = 1.8;
  g.stroke();

  // --- compact service pill ---------------------------------------------
  setFont(g, 700, 9, c.fontMono);
  const label = slope.label;
  const padX = 6, pw = Math.ceil(textW(g, label, 9)) + padX * 2, ph = 15;
  const px = clamp(lo + 6, lo, Math.max(lo, hi - pw)), py = ty + 5;
  roundPath(g, px, py, pw, ph, 3);
  g.fillStyle = alpha(c.lip, 0.88);
  g.fill();
  g.strokeStyle = alpha(line, 0.7);
  g.lineWidth = 1;
  g.stroke();
  g.fillStyle = c.ink;
  if (can(g, 'fillText')) g.fillText(label, px + padX, py + ph - 4.5);

  // --- the train itself ---------------------------------------------------
  if (slope.dot) {
    const { x, y } = slope.dot;
    if (can(g, 'createRadialGradient')) {
      try {
        const rg = g.createRadialGradient(x, y, 0, x, y, 11);
        if (rg && typeof rg.addColorStop === 'function') {
          rg.addColorStop(0, alpha(c.time, 0.5));
          rg.addColorStop(1, alpha(c.time, 0));
          g.beginPath();
          g.arc(x, y, 11, 0, Math.PI * 2);
          g.fillStyle = rg;
          g.fill();
        }
      } catch { /* a mock without gradients still gets the solid dot below */ }
    }
    g.beginPath();
    g.arc(x, y, 3.2, 0, Math.PI * 2);
    g.fillStyle = c.time;
    g.fill();
    g.strokeStyle = alpha(c.lip, 0.8);
    g.lineWidth = 1;
    g.stroke();
  }

  if (can(g, 'restore')) g.restore();
  return slope;
}

/* ========================================================================== *
 * 2. Smithsonian multi-trace telegraph register
 * ========================================================================== */

const REGISTER_KINDS = new Set(['knob', 'cable', 'wave', 'preset']);

/** Which ink a stylus mark is struck in. */
function registerColor(kind, c) {
  if (kind === 'cable') return c.sound;
  if (kind === 'wave' || kind === 'preset') return c.time;
  return c.mod;
}

/**
 * Project timestamped gestures onto the register strip's x axis, dropping any
 * label that would collide with the last one printed. Dense knob drags leave a
 * dense diamond trace but never a pile of unreadable text.
 */
export function projectRegisterEvents(events = [], startMs, endMs, width, minSpacingPx = 56) {
  if (!Array.isArray(events) || !events.length) return [];
  const a = num(startMs, NaN), b = num(endMs, NaN), w = num(width, NaN);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(w)) return [];
  const span = b - a;
  if (!(span > 0) || !(w > 0)) return [];
  const gap = Math.max(0, num(minSpacingPx, 56));

  const loX = Math.min(6, w / 2), hiX = Math.max(loX, w - 6);
  const inWindow = [];
  for (const e of events) {
    if (!e || typeof e !== 'object') continue;
    const t = num(e.t, NaN);
    if (!Number.isFinite(t) || t < a || t > b) continue;
    const kind = typeof e.kind === 'string' && REGISTER_KINDS.has(e.kind) ? e.kind : 'knob';
    const label = typeof e.label === 'string' ? e.label.trim() : '';
    inWindow.push({ x: clamp(((t - a) / span) * w, loX, hiX), kind, label, t });
  }
  // Chronological, so greedy label placement always runs left to right.
  inWindow.sort((p, q) => (p.t - q.t) || (p.x - q.x));

  let lastLabelX = -Infinity;
  for (const e of inWindow) {
    const fits = !!e.label && e.x - lastLabelX >= gap;
    e.showLabel = fits;
    if (fits) lastLabelX = e.x;
  }
  return inWindow;
}

/**
 * Draw the recessed bottom telegraph register: a hairline separator, the three
 * named micro-tracks in the left margin, a continuous baseline, and the diamond
 * stylus marks with whatever labels survived collision avoidance.
 */
export function drawTelegraphRegister(g, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const w = num(o.w, 0), h = num(o.h, 0);
  const bandHeight = clamp(num(o.bandHeight, 26), 10, Math.max(10, h));
  const marks = Array.isArray(o.events) && o.events.length && typeof o.events[0]?.showLabel === 'boolean'
    ? o.events
    : projectRegisterEvents(o.events || [], o.startMs, o.endMs, w, num(o.minSpacingPx, 56));
  if (!g || !can(g, 'beginPath') || !(w > 0) || !(h > 0)) return marks;
  const c = tokens(o.col);

  const bandTop = h - bandHeight, baseY = hair(bandTop + bandHeight * 0.58);

  if (can(g, 'save')) g.save();
  g.globalAlpha = 1;

  // --- recessed paper band ------------------------------------------------
  g.fillStyle = alpha(c.lip, 0.72);
  g.fillRect(0, bandTop, w, bandHeight);
  rule(g, 0, hair(bandTop), w, hair(bandTop), alpha(c.hair, 0.38), 1);

  // --- left-margin micro-track names, struck once each --------------------
  setFont(g, 700, 8, c.fontMono);
  g.fillStyle = alpha(c.hair, 0.64);
  if (can(g, 'fillText')) {
    g.fillText('SIGNAL', 6, 12);
    g.fillText('GATE', 6, Math.max(20, bandTop - 6));
    g.fillStyle = alpha(c.hair, 0.78);
    g.fillText('PATCH', 6, baseY + 3);
  }

  // --- the continuous register baseline -----------------------------------
  const traceX0 = 44;
  rule(g, traceX0, baseY, Math.max(traceX0, w - 4), baseY, c.grid, 1);

  // --- stylus marks --------------------------------------------------------
  for (const e of marks) {
    const x = num(e && e.x, NaN);
    if (!Number.isFinite(x)) continue;
    const ink = registerColor(e.kind, c);
    diamond(g, x, baseY, 3.4);
    g.fillStyle = ink;
    g.fill();
    g.strokeStyle = alpha(c.lip, 0.7);
    g.lineWidth = 0.8;
    g.stroke();
    if (e.showLabel && e.label) {
      setFont(g, 600, 8, c.fontMono);
      g.fillStyle = alpha(c.ink, 0.82);
      if (can(g, 'fillText')) g.fillText(e.label, x + 6, baseY + 3);
    }
  }

  if (can(g, 'restore')) g.restore();
  return marks;
}

/* ========================================================================== *
 * 3. Continuous Marey graphic timetable
 * ========================================================================== */

/** 16-step row mask for `pat`/`row`, as a plain finite integer. */
function rowSteps(pats, pat, r) {
  const table = Array.isArray(pats) ? pats[pat] : null;
  if (!table) return 0;
  const v = Array.isArray(table) || ArrayBuffer.isView(table) ? table[r] : table?.[r];
  const n = num(v, 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

const muteBit = (mute, r) => (int(mute, 0, 0, 0xffff) >> r) & 1;

/** Number of struck steps in a 16-step mask. */
function popcount16(steps) {
  let n = int(steps, 0, -0xffffffff, 0xffffffff) & 0xffff, c = 0;
  while (n) { n &= n - 1; c++; }
  return c;
}

/**
 * Density-weighted rail stroke, in UNSCALED plate units (multiply by the plate
 * scale before drawing).
 *
 * Marey's rails were uniform because a train is a train. A part is not: a
 * four-on-the-floor kick and a sixteenth hat carry very different weight
 * through a bar, and a wall print has to say so from across the room. A sparse
 * 1–2 hit part draws the thinnest rail the plate allows; a dense 12–16 hit part
 * draws the heaviest. Everything between reads as a proportional swell, so the
 * song's architectural rise and fall is legible before a single label is.
 *
 * Total and finite: junk masks weigh the minimum rather than vanishing.
 */
export function railWeight(steps) {
  const hits = popcount16(steps);
  if (hits <= 0) return 0;
  // 2 hits and below sit at the floor; 12 hits and above sit at the ceiling.
  const t = clamp01((hits - 2) / 10);
  return lerp(1.5, 4, t);
}

/**
 * Cumulative milepost bar positions plus per-pad continuity across adjacent
 * parts, so a rail can be drawn unbroken wherever an instrument plays through
 * a join and capped wherever it truly enters or leaves.
 */
export function computeTimetableSpans(song = [], pats = [], pads = []) {
  const list = Array.isArray(song) ? song : [];
  const padList = Array.isArray(pads) ? pads : [];
  const parts = [];
  let cursor = 1;

  for (let i = 0; i < list.length; i++) {
    const b = list[i] && typeof list[i] === 'object' ? list[i] : {};
    const bars = int(b.bars, 1, 1, 4096);
    const pat = int(b.pat, 0, 0, 4095);
    const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim() : `Part ${i + 1}`;
    const rows = [];
    for (let r = 0; r < PAD_ROWS; r++) {
      const live = !!padList[r] && rowSteps(pats, pat, r) !== 0;
      const mutedHere = live && muteBit(b.mute, r) === 1;
      rows.push({ active: live && !mutedHere, muted: mutedHere, prevActive: false, nextActive: false });
    }
    parts.push({ index: i, name, pat, bars, startBar: cursor, endBar: cursor + bars - 1, rows });
    cursor += bars;
  }

  // Second pass: a rail only joins where the NEIGHBOURING part also sounds.
  for (let i = 0; i < parts.length; i++) {
    for (let r = 0; r < PAD_ROWS; r++) {
      parts[i].rows[r].prevActive = i > 0 && parts[i - 1].rows[r].active;
      parts[i].rows[r].nextActive = i + 1 < parts.length && parts[i + 1].rows[r].active;
    }
  }

  return { totalBars: cursor - 1, parts };
}

/** Normalise a `rowYs` entry (bare number or `{ y }`) to a finite y, else null. */
function rowY(rowYs, r) {
  const v = Array.isArray(rowYs) ? rowYs[r] : null;
  const y = num(v && typeof v === 'object' ? v.y : v, NaN);
  return Number.isFinite(y) ? y : null;
}

/**
 * Draw one part's continuous station presence rails plus its cumulative
 * milepost numerals. Deliberately subtle: hairline rails under the coral hit
 * silhouettes, numerals tucked into the top ruler.
 */
export function drawTimetableContinuity(g, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const w = num(o.w, 0), h = num(o.h, 0);
  const span = o.partSpan && typeof o.partSpan === 'object' ? o.partSpan : null;
  if (!g || !can(g, 'beginPath') || !span || !(w > 0) || !(h > 0)) return;
  const c = tokens(o.col);
  const rows = Array.isArray(span.rows) ? span.rows : [];
  const inset = Math.min(7, w / 4);

  if (can(g, 'save')) g.save();
  g.globalAlpha = 1;
  dash(g, []);

  // --- presence rails -------------------------------------------------------
  for (let r = 0; r < rows.length && r < PAD_ROWS; r++) {
    const row = rows[r] || {};
    const y = rowY(o.rowYs, r);
    if (y === null || !row.active) continue;
    const x0 = row.prevActive ? 0 : inset;
    const x1 = row.nextActive ? w : w - inset;
    if (!(x1 > x0)) continue;
    const yy = hair(y);
    rule(g, x0, yy, x1, yy, alpha(c.hair, 0.3), 1);
    // Terminal ticks + hollow station dots where the instrument enters/exits.
    if (!row.prevActive) {
      rule(g, hair(x0), y - 5, hair(x0), y + 5, alpha(c.hair, 0.5), 1);
      stationDot(g, x0, y, 2.6, alpha(c.hair, 0.72), alpha(c.lip, 0.9));
    }
    if (!row.nextActive) {
      rule(g, hair(x1), y - 5, hair(x1), y + 5, alpha(c.hair, 0.5), 1);
      stationDot(g, x1, y, 2.6, alpha(c.hair, 0.72), alpha(c.lip, 0.9));
    }
  }

  // --- cumulative milepost numerals along the top ruler ---------------------
  const bars = int(span.bars, 1, 1, 4096), startBar = int(span.startBar, 1, 1, 1e6);
  setFont(g, 700, 8, c.fontMono);
  g.fillStyle = alpha(c.hair, 0.52);
  for (let k = 0; k < bars; k += 4) {
    const x = (k / bars) * w;
    if (x > w - 2) break;
    if (can(g, 'fillText')) g.fillText(String(startBar + k).padStart(2, '0'), x + 2, 9);
  }

  if (can(g, 'restore')) g.restore();
}

/* ========================================================================== *
 * 4. The printable 1080x1080 Archival Railway Graphical Score plate
 * ========================================================================== */

/** Canonical section brackets, matched against the song's own part names. */
const SECTION_WORDS = ['INTRO', 'BUILD', 'MAIN', 'BREAK', 'RETURN', 'DOUBLE', 'OUTRO', 'ENDING'];

function sectionWord(name, i, total) {
  const up = String(name || '').trim().toUpperCase();
  if (SECTION_WORDS.includes(up)) return up;
  if (total <= 1) return 'MAIN';
  if (i === 0) return 'INTRO';
  if (i === total - 1) return 'ENDING';
  return i === 1 && total > 3 ? 'BUILD' : 'MAIN';
}

/** Default station names when a pad has no name of its own. */
const STATION_NAMES = ['KICK', 'SNARE', 'HAT', 'PERC', 'BASS', 'LEAD', 'CHORD', 'NOISE'];

function stationName(pads, r) {
  const p = Array.isArray(pads) ? pads[r] : null;
  const n = p && typeof p === 'object' && typeof p.name === 'string' ? p.name.trim() : '';
  return (n || STATION_NAMES[r] || `PAD ${r + 1}`).toUpperCase().slice(0, 12);
}

/** Read a silhouette envelope at 0..1 along its length. */
function silAt(sil, u) {
  if (!sil) return 0.5;
  const arr = sil.amp && typeof sil.amp.length === 'number' ? sil.amp : sil;
  const len = num(arr.length, 0);
  if (!(len > 0)) return 0.5;
  const i = clamp(Math.floor(clamp01(u) * len), 0, len - 1);
  return clamp01(num(arr[i], 0));
}

/** Safe wrapper around the host's automation evaluator. */
function moveAt(evalMove, mv, u) {
  if (typeof evalMove !== 'function' || !mv) return null;
  try {
    const v = num(evalMove(mv, clamp01(u)), NaN);
    return Number.isFinite(v) ? clamp01(v) : null;
  } catch {
    return null;
  }
}

/**
 * Render the museum-grade Archival Railway Graphical Score plate: night
 * blueprint ground, AAR double rule, masthead cartouche, continuous milepost
 * axis with section brackets, one unbroken station rail per sounding pad with
 * its waveform hits and amber accents, dynamometer automation curves, and the
 * tabular-mono revision block at the foot.
 */
export function drawRailwayScoreCover(g, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  // A missing or non-positive size means "the standard plate", not a tiny one.
  const sizeRaw = num(o.size, 1080);
  const size = clamp(sizeRaw > 0 ? sizeRaw : 1080, 240, 8192);
  if (!g || !can(g, 'fillRect')) return;

  const c = tokens(o.col);
  const pal = o.pal && typeof o.pal === 'object' ? o.pal : {};
  const base = typeof pal.main === 'string' && pal.main.trim() ? pal.main.trim() : c.mod;
  const high = typeof pal.hi === 'string' && pal.hi.trim() ? pal.hi.trim() : c.time;
  const ground = typeof pal.bg === 'string' && pal.bg.trim() ? pal.bg.trim() : '#0B0E18';

  const meta = o.meta && typeof o.meta === 'object' ? o.meta : {};
  const title = (typeof meta.title === 'string' && meta.title.trim()) || 'Patch to Song';
  const footer = (typeof meta.footer === 'string' && meta.footer.trim()) || '';
  const bpm = int(o.bpm, 120, 1, 999);

  const spans = computeTimetableSpans(o.song, o.pats, o.pads);
  const totalBars = Math.max(1, spans.totalBars);
  const secs = Math.round(totalBars * 240 / bpm);
  const dur = `${Math.floor(secs / 60)}:${String(Math.max(0, secs % 60)).padStart(2, '0')}`;

  // Rows that actually sound somewhere; `meta.usedRows` wins when supplied.
  const metaRows = Array.isArray(meta.usedRows) ? meta.usedRows.map(v => int(v, -1, -1, 7)).filter(r => r >= 0) : [];
  const soundingRows = [];
  for (let r = 0; r < PAD_ROWS; r++) if (spans.parts.some(p => p.rows[r].active)) soundingRows.push(r);
  const used = (metaRows.length ? metaRows : soundingRows);
  const rowsToDraw = used.length ? [...new Set(used)].sort((a, b) => a - b) : [0];

  const u = size / 1080;
  const px = v => v * u;
  const sils = Array.isArray(o.silhouettes) ? o.silhouettes : [];
  const acc = Array.isArray(o.acc) ? o.acc : [];
  const song = Array.isArray(o.song) ? o.song : [];

  if (can(g, 'save')) g.save();
  g.globalAlpha = 1;
  g.lineJoin = 'miter';
  dash(g, []);

  /* ---- 1. archival enamel ground ------------------------------------- */
  g.fillStyle = ground;
  g.fillRect(0, 0, size, size);
  if (can(g, 'createLinearGradient')) {
    try {
      const lg = g.createLinearGradient(0, 0, 0, size);
      if (lg && typeof lg.addColorStop === 'function') {
        lg.addColorStop(0, alpha(mix(ground, base, 0.3), 0.85));
        lg.addColorStop(0.58, alpha(ground, 0));
        lg.addColorStop(1, alpha('#05060B', 0.6));
        g.fillStyle = lg;
        g.fillRect(0, 0, size, size);
      }
    } catch { /* flat enamel ground is an acceptable fallback */ }
  }
  // Blueprint graticule, quarter-inch on the plate.
  for (let x = px(36); x <= size - px(36) + 0.5; x += px(36)) rule(g, hair(x), px(36), hair(x), size - px(36), alpha(c.grid, 0.22), 1);
  for (let y = px(36); y <= size - px(36) + 0.5; y += px(36)) rule(g, px(36), hair(y), size - px(36), hair(y), alpha(c.grid, 0.18), 1);

  /* ---- 2. AAR double-ruled outer plate border ------------------------- */
  g.strokeStyle = alpha(c.ink, 0.5);
  g.lineWidth = px(3);
  g.strokeRect(px(28), px(28), size - px(56), size - px(56));
  g.strokeStyle = alpha(c.hair, 0.42);
  g.lineWidth = px(1);
  g.strokeRect(px(38), px(38), size - px(76), size - px(76));

  /* ---- 3. masthead cartouche ------------------------------------------ */
  const left = px(76), right = size - px(76), plotW = right - left;
  setFont(g, 700, px(17), c.fontMono);
  g.fillStyle = alpha(c.time, 0.9);
  if (can(g, 'fillText')) g.fillText('GRAPHICAL TIMETABLE · SCORE PLATE', left, px(84));
  rule(g, left, hair(px(96)), right, hair(px(96)), alpha(c.hair, 0.45), px(1));
  g.fillStyle = c.ink;
  g.font = `italic 700 ${Math.round(px(50))}px ${c.fontManual || c.fontUI}`;
  if (can(g, 'fillText')) g.fillText(title, left, px(148));
  setFont(g, 600, px(19), c.fontMono);
  g.fillStyle = alpha(c.hair, 0.95);
  if (can(g, 'fillText')) g.fillText(`${bpm} BPM   ·   ${totalBars} BARS   ·   ${dur}`, left, px(180));

  /* ---- 4. milepost axis + section brackets ---------------------------- */
  const plotLeft = px(208), trackW = right - plotLeft;
  const axisY = px(228), barX = k => plotLeft + (clamp(k, 0, totalBars) / totalBars) * trackW;
  rule(g, left, hair(axisY), right, hair(axisY), alpha(c.hair, 0.6), px(1));
  setFont(g, 700, px(12), c.fontMono);
  g.fillStyle = alpha(c.hair, 0.72);
  if (can(g, 'fillText')) g.fillText('STATION', left, axisY - px(11));
  setFont(g, 700, px(13), c.fontMono);
  const mpStep = totalBars > 64 ? 16 : totalBars > 24 ? 8 : 4;
  for (let bar = 1; bar <= totalBars; bar += mpStep) {
    const x = barX(bar - 1);
    rule(g, hair(x), axisY - px(7), hair(x), axisY + px(7), alpha(c.hair, 0.7), px(1));
    g.fillStyle = alpha(c.hair, 0.8);
    if (can(g, 'fillText')) g.fillText(`MP ${String(bar).padStart(2, '0')}`, x + px(4), axisY - px(11));
  }
  spans.parts.forEach((p, i) => {
    const x0 = barX(p.startBar - 1), x1 = barX(p.endBar);
    const by = axisY + px(22);
    rule(g, x0, hair(by), x1 - px(3), hair(by), alpha(c.time, 0.55), px(1));
    rule(g, hair(x0), by - px(5), hair(x0), by, alpha(c.time, 0.55), px(1));
    rule(g, hair(x1 - px(3)), by - px(5), hair(x1 - px(3)), by, alpha(c.time, 0.55), px(1));
    setFont(g, 700, px(12), c.fontMono);
    g.fillStyle = alpha(c.time, 0.85);
    if (can(g, 'fillText')) g.fillText(sectionWord(p.name, i, spans.parts.length), x0 + px(4), by + px(14));
    // Bar duration, tucked under the bracket in muted tabular mono, so the
    // composition's proportions are explicit. Dropped — never crowded — when
    // the bracket is too narrow to hold it.
    const cap = `${p.bars}B`;
    setFont(g, 600, px(10.5), c.fontMono);
    if (can(g, 'fillText') && x1 - x0 >= textW(g, cap, px(10.5)) + px(10)) {
      g.fillStyle = alpha(c.hair, 0.6);
      g.fillText(cap, x0 + px(4), by + px(26));
    }
  });

  /* ---- 5. continuous station rails ------------------------------------ */
  const plotTop = axisY + px(58), plotBot = size - px(248);
  const laneH = Math.max(px(18), (plotBot - plotTop) / Math.max(1, rowsToDraw.length));
  const laneY = idx => plotTop + laneH * (idx + 0.5);
  rule(g, hair(plotLeft), axisY, hair(plotLeft), plotBot + px(54), alpha(c.hair, 0.42), px(1));

  rowsToDraw.forEach((r, idx) => {
    const y = laneY(idx);
    // Station name in the dedicated left column, like Ibry/Marey's station axis.
    setFont(g, 700, px(12.5), c.fontMono);
    g.fillStyle = alpha(c.ink, 0.82);
    if (can(g, 'fillText')) g.fillText(`${String(r + 1).padStart(2, '0')} ${stationName(o.pads, r).slice(0, 11)}`, left, y + px(4));
    // The unbroken rail itself.
    rule(g, plotLeft, hair(y), right, hair(y), alpha(c.hair, 0.3), px(1));

    const sil = sils[r] || null;
    for (const p of spans.parts) {
      const row = p.rows[r];
      if (!row.active) {
        if (row.muted) {
          // Muted stretch: a broken rail, legible in monochrome.
          dash(g, [px(5), px(7)]);
          rule(g, barX(p.startBar - 1), hair(y), barX(p.endBar), hair(y), alpha(c.hair, 0.3), px(1));
          dash(g, []);
        }
        continue;
      }
      const x0 = barX(p.startBar - 1), x1 = barX(p.endBar);
      const steps = rowSteps(o.pats, p.pat, r), accs = rowSteps(acc, p.pat, r);
      // Presence rail, brightened across the part and joined to its neighbours.
      // Its WEIGHT carries the part's rhythmic density, so the song's rise and
      // fall is readable as line thickness from across a room; the silent
      // stretches either side stay untouched negative space.
      rule(g, row.prevActive ? x0 - px(2) : x0, hair(y), row.nextActive ? x1 + px(2) : x1, hair(y),
        alpha(base, 0.55), px(railWeight(steps) || 2));
      if (!row.prevActive) stationDot(g, x0, y, px(4), alpha(base, 0.9), ground);
      if (!row.nextActive) stationDot(g, x1, y, px(4), alpha(base, 0.9), ground);

      // Waveform hits across every bar of the part.
      if (!steps) continue;
      const stepW = (x1 - x0) / Math.max(1, p.bars * 16);
      for (let k = 0; k < p.bars * 16; k++) {
        const s = k % 16;
        if (!((steps >> s) & 1)) continue;
        const isAcc = !!((accs >> s) & 1);
        const hx = x0 + k * stepW;
        const hw = Math.max(px(2), stepW * 0.74);
        const hh = laneH * 0.42 * (0.45 + silAt(sil, s / 16) * 0.85) * (isAcc ? 1.18 : 1);
        g.fillStyle = isAcc ? alpha(c.time, 0.95) : alpha(c.sound, 0.86);
        g.fillRect(hx, y - hh, hw, hh * 2);
        if (isAcc) {
          // Amber accent peak, struck above the rail.
          rule(g, hair(hx + hw / 2), y - hh - px(8), hair(hx + hw / 2), y - hh, alpha(high, 0.9), px(1));
        }
      }
    }
  });

  /* ---- 6. dynamometer automation curves -------------------------------- */
  const dynTop = plotBot + px(10), dynBot = plotBot + px(54);
  rule(g, left, hair(dynBot), right, hair(dynBot), alpha(c.hair, 0.4), px(1));
  setFont(g, 700, px(11), c.fontMono);
  g.fillStyle = alpha(c.hair, 0.72);
  if (can(g, 'fillText')) g.fillText('DYNAMOMETER', left, dynBot - px(16));
  spans.parts.forEach(p => {
    const mv = song[p.index] && song[p.index].mv;
    if (moveAt(o.evalMove, mv, 0) === null) return;
    const x0 = barX(p.startBar - 1), x1 = barX(p.endBar);
    const curveCol = (Array.isArray(mv) || typeof mv === 'string') && mv[0] === 'v' ? c.time : c.mod;
    // Sample once; the contour and its outline must trace the same profile.
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const v = moveAt(o.evalMove, mv, k / 16) ?? 0;
      pts.push([lerp(x0, x1, k / 16), dynBot - v * (dynBot - dynTop)]);
    }
    // Filled contour down to the lane floor, so a filter sweep or a volume
    // swell reads as a sweeping topographic profile rather than a thin wire.
    if (can(g, 'fill')) {
      g.beginPath();
      g.moveTo(x0, dynBot);
      for (const [mx, my] of pts) g.lineTo(mx, my);
      g.lineTo(x1, dynBot);
      if (can(g, 'closePath')) g.closePath();
      g.fillStyle = alpha(curveCol, 0.16);
      g.fill();
    }
    g.beginPath();
    pts.forEach(([mx, my], k) => { k ? g.lineTo(mx, my) : g.moveTo(mx, my); });
    g.strokeStyle = curveCol;
    g.lineWidth = px(3);
    g.lineJoin = 'round';
    g.stroke();
  });

  /* ---- 7. AAR revision / title block ----------------------------------- */
  const blkTop = size - px(176), blkH = px(108), blkW = plotW;
  g.strokeStyle = alpha(c.hair, 0.55);
  g.lineWidth = px(1.5);
  g.strokeRect(hair(left), hair(blkTop), blkW, blkH);
  rule(g, left, hair(blkTop + px(34)), left + blkW, hair(blkTop + px(34)), alpha(c.hair, 0.4), px(1));
  rule(g, hair(left + blkW * 0.62), blkTop, hair(left + blkW * 0.62), blkTop + px(34), alpha(c.hair, 0.4), px(1));
  setFont(g, 700, px(12), c.fontMono);
  g.fillStyle = alpha(c.hair, 0.8);
  if (can(g, 'fillText')) {
    g.fillText('TITLE', left + px(8), blkTop + px(14));
    g.fillText('REV', left + blkW * 0.62 + px(8), blkTop + px(14));
    setFont(g, 700, px(15), c.fontMono);
    g.fillStyle = alpha(c.ink, 0.92);
    g.fillText(title.toUpperCase().slice(0, 42), left + px(8), blkTop + px(29));
    g.fillText(`${rowsToDraw.length} TRK`, left + blkW * 0.62 + px(8), blkTop + px(29));
    setFont(g, 600, px(16), c.fontMono);
    g.fillStyle = alpha(c.ink, 0.86);
    g.fillText(footer, left + px(8), blkTop + px(62));
    setFont(g, 700, px(12), c.fontMono);
    g.fillStyle = alpha(c.time, 0.85);
    g.fillText('THE SIGNAL HOUSE · ARCHIVAL RAILWAY GRAPHICAL SCORE', left + px(8), blkTop + px(92));
  }

  if (can(g, 'restore')) g.restore();
}
