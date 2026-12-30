/*
 * track-diagram.mjs — The Signal House
 * ---------------------------------------------------------------------------
 * Shared, zero-build SVG schematic track & block-signaling module for
 * "Patch to song". Drawn in the idiom of a 1927 Ohio dispatcher's desk and the
 * AAR Signal Section plates of 1946: modules sit as crisp horizontal stations
 * along two named railway buses, and every connection is routed with straight
 * horizontal/vertical segments joined by 45 degree chamfered turnouts.
 *
 * Line-state grammar follows the 1855/56 telegraph line-state maps: each state
 * is distinguishable by GEOMETRY as well as colour, so the diagram still reads
 * correctly in monochrome, at projector distance, or for a colour-blind reader.
 *
 *   is-lit       solid illuminated stroke + dark backing halo + travelling pulse
 *   is-dim       dim continuous line, no pulse
 *   is-proposed  dashed 7 5 with a soft glow (Wild cable preview / held tap)
 *   is-muted     broken 4 7 at low opacity plus a perpendicular cut mark
 *   is-traced    emphasised while a signal path is being followed
 *   is-receded   pushed back while some other path is traced
 *
 * Junctions (plugs/sockets) are hollow when open and filled when plugged.
 *
 * The pattern yard follows the 1899 Midland Railway block-signaling plates:
 * an entry trunk, a 45 degree switch-blade fan into four parallel block tracks
 * A/B/C/D, a beat-4 Fill siding, and a re-converging exit trunk, with a
 * 16-beat milepost occupancy band beneath.
 *
 * Everything above the DOM layer is pure, deterministic and exported so it can
 * be unit tested in plain Node with no browser.
 */

/* ========================================================================== *
 * 1. Canonical module & port tables
 * ========================================================================== */

/** The eight stations of the instrument, in canonical dispatcher order. */
export const TRACK_MODULES = [
  { id: 'seq',    code: '01', name: 'Sequencer',  short: 'SEQ', role: 'time',  bus: 'control', ins: [],              outs: ['pitch', 'gate', 'acc'] },
  { id: 'env',    code: '02', name: 'Envelope',   short: 'ENV', role: 'mod',   bus: 'control', ins: ['gate'],        outs: ['out'] },
  { id: 'lfo',    code: '03', name: 'LFO',        short: 'LFO', role: 'mod',   bus: 'control', ins: ['rate'],        outs: ['out'] },
  { id: 'osc',    code: '04', name: 'Oscillator', short: 'OSC', role: 'sound', bus: 'audio',   ins: ['pitch', 'mod'], outs: ['out'] },
  { id: 'filter', code: '05', name: 'Filter',     short: 'FLT', role: 'sound', bus: 'audio',   ins: ['in', 'mod'],   outs: ['out'] },
  { id: 'fx',     code: '06', name: 'Space',      short: 'SPC', role: 'sound', bus: 'audio',   ins: ['in', 'mod'],   outs: ['out'] },
  { id: 'amp',    code: '07', name: 'Amp',        short: 'AMP', role: 'sound', bus: 'audio',   ins: ['in', 'mod'],   outs: ['out'] },
  { id: 'out',    code: '08', name: 'Out',        short: 'OUT', role: 'sound', bus: 'audio',   ins: ['in'],          outs: [] },
];

/** Human port names, matching the jack captions in the main manual exactly. */
const PORT_CAPTIONS = {
  seq:    { pitch: 'Pitch', gate: 'Gate', acc: 'Accent' },
  env:    { gate: 'Gate', out: 'Out' },
  lfo:    { rate: 'Rate', out: 'Out' },
  osc:    { pitch: 'Pitch', mod: 'Wobble', out: 'Out' },
  filter: { in: 'In', mod: 'Sweep', out: 'Out' },
  fx:     { in: 'In', mod: 'Mod', out: 'Out' },
  amp:    { in: 'In', mod: 'Level', out: 'Out' },
  out:    { in: 'In' },
};

const MODULE_BY_ID = new Map(TRACK_MODULES.map(m => [m.id, m]));
const MODULE_INDEX = new Map(TRACK_MODULES.map((m, i) => [m.id, i]));

/**
 * Every jack on the instrument, keyed 'seq.pitch', 'osc.out', ...
 * Each entry: { id, mod, key, dir, role, label, short, bus }
 */
export const TRACK_PORTS = (() => {
  const table = {};
  for (const m of TRACK_MODULES) {
    for (const [dir, keys] of [['in', m.ins], ['out', m.outs]]) {
      for (const key of keys) {
        const short = PORT_CAPTIONS[m.id]?.[key] || key;
        table[`${m.id}.${key}`] = {
          id: `${m.id}.${key}`,
          mod: m.id,
          key,
          dir,
          role: m.role,
          bus: m.bus,
          short,
          label: `${m.name} ${short}`,
        };
      }
    }
  }
  return Object.freeze(table);
})();

/** Reverse index so a stage snapshot's human label can be parsed back to an id. */
const PORT_BY_LABEL = new Map(
  Object.values(TRACK_PORTS).map(p => [p.label.toLowerCase(), p.id]),
);

/** Aspect colour per role, as CSS custom properties with safe literal fallbacks. */
export const TRACK_ASPECTS = Object.freeze({
  time:  'var(--time, #F4C83B)',
  mod:   'var(--mod, #5EB9F0)',
  sound: 'var(--sound, #FF6E50)',
});

/* ========================================================================== *
 * 2. Drawing-board geometry (natural units: 760 x 270)
 * ========================================================================== */

const BOARD = Object.freeze({
  width: 760,
  height: 270,
  padX: 28,
  boxW: 112,
  boxH: 44,
  gap: 36,
  controlTop: 24,      // BUS A station row
  audioTop: 174,       // BUS B station row
  laneTop: 88,         // first corridor lane, clear of the jack captions above
  laneStep: 11,
  laneCount: 7,        // last lane at 154, clear of the captions below
  returnLanes: [228, 238, 248],  // under-routes that skip a station
  busALabelY: 14,
  busBLabelY: 262,
  stub: 9,
  approach: 16,
  chamfer: 7,
});

const CONTROL_CY = BOARD.controlTop + BOARD.boxH / 2; // 48
const AUDIO_CY = BOARD.audioTop + BOARD.boxH / 2;     // 200

const colX = i => BOARD.padX + i * (BOARD.boxW + BOARD.gap);

/** Column each station occupies on its own bus. */
const COLUMN = { seq: 0, env: 1, lfo: 2, osc: 0, filter: 1, fx: 2, amp: 3, out: 4 };

/* -- small numeric helpers -------------------------------------------------- */

const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
/** Round to 2dp and hard-guarantee the result is never NaN/Infinity in a path. */
const fx = v => {
  const n = Number(v);
  return String(Math.round((Number.isFinite(n) ? n : 0) * 100) / 100);
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, num(v, lo)));
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (a, b) => {
  const d = dist(a, b);
  return d < 1e-9 ? { x: 0, y: 0 } : { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
};

/** Drop duplicate and collinear vertices so no zero-angle chamfer is emitted. */
function tidyPoints(points) {
  const out = [];
  for (const raw of points) {
    const p = { x: num(raw?.x), y: num(raw?.y) };
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-6 && Math.abs(last.y - p.y) < 1e-6) continue;
    out.push(p);
  }
  // Collapse A-B-C where B lies on the straight line A->C.
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1], b = out[i], c = out[i + 1];
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const forward = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if (Math.abs(cross) < 1e-6 && forward >= -1e-6) out.splice(i, 1);
  }
  return out;
}

/**
 * Emit an SVG path through an axis-aligned polyline, cutting every interior
 * corner at exactly 45 degrees — the chamfered turnout of the signal plates.
 */
function chamferPath(points, radius = BOARD.chamfer) {
  const pts = tidyPoints(points);
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${fx(pts[0].x)} ${fx(pts[0].y)}`;
  const out = [pts[0]];
  const push = q => {
    const last = out[out.length - 1];
    if (Math.abs(last.x - q.x) < 1e-6 && Math.abs(last.y - q.y) < 1e-6) return;
    out.push(q);
  };
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], v = pts[i], n = pts[i + 1];
    const cut = Math.max(0, Math.min(num(radius, 0), dist(p, v) / 2, dist(v, n) / 2));
    if (cut < 0.05) { push(v); continue; }
    const ui = unit(p, v), uo = unit(v, n);
    push({ x: v.x - ui.x * cut, y: v.y - ui.y * cut });
    push({ x: v.x + uo.x * cut, y: v.y + uo.y * cut });
  }
  push(pts[pts.length - 1]);
  return out.map((q, i) => `${i === 0 ? 'M' : 'L'} ${fx(q.x)} ${fx(q.y)}`).join(' ');
}

/** Lane centre-line for a corridor index (wraps rather than running off-board). */
export function laneY(laneIndex = 0, { returnLane = false } = {}) {
  if (returnLane) {
    const lanes = BOARD.returnLanes;
    return lanes[((num(laneIndex, 0) % lanes.length) + lanes.length) % lanes.length];
  }
  const i = ((Math.round(num(laneIndex, 0)) % BOARD.laneCount) + BOARD.laneCount) % BOARD.laneCount;
  return BOARD.laneTop + i * BOARD.laneStep;
}

/**
 * Route one cable between two jacks.
 *
 * `fromPt` / `toPt` are `{ x, y, side }` where side is 'top' | 'bottom' |
 * 'left' | 'right' (the edge of the station the jack sits on). Returns a clean
 * `M ... L ...` string built only from horizontal, vertical and 45 degree
 * segments, and never containing NaN.
 */
export function routeTrackPath(fromPt, toPt, laneIndex = 0, meta = {}) {
  const a = { x: num(fromPt?.x), y: num(fromPt?.y), side: fromPt?.side || 'bottom' };
  const b = { x: num(toPt?.x), y: num(toPt?.y), side: toPt?.side || 'top' };
  const stub = num(meta.stub, BOARD.stub);
  const approach = num(meta.approach, BOARD.approach);
  const radius = num(meta.chamfer, BOARD.chamfer);

  // Straight run along the main audio line: right edge into the adjacent left
  // edge. `meta.direct` is set by the layout only when no station sits between
  // them — otherwise the run must be taken under the bus.
  if (meta.direct !== false && a.side === 'right' && b.side === 'left'
      && Math.abs(a.y - b.y) < 0.5 && b.x > a.x
      && (meta.direct === true || b.x - a.x <= BOARD.gap + 0.5)) {
    return `M ${fx(a.x)} ${fx(a.y)} L ${fx(b.x)} ${fx(b.y)}`;
  }
  // Straight vertical drop between two jacks sharing a column.
  if (Math.abs(a.x - b.x) < 0.5 && (a.side === 'bottom' || a.side === 'top')) {
    return `M ${fx(a.x)} ${fx(a.y)} L ${fx(b.x)} ${fx(b.y)}`;
  }

  const lane = Number.isFinite(meta.laneY)
    ? meta.laneY
    : laneY(laneIndex, { returnLane: !!meta.returnLane });

  const pts = [{ x: a.x, y: a.y }];
  // Leave the source perpendicular to its edge, then reach the lane.
  if (a.side === 'bottom' || a.side === 'top') {
    pts.push({ x: a.x, y: a.side === 'bottom' ? a.y + stub : a.y - stub });
    pts.push({ x: a.x, y: lane });
  } else {
    const off = a.side === 'right' ? a.x + approach : a.x - approach;
    pts.push({ x: off, y: a.y });
    pts.push({ x: off, y: lane });
    pts.push({ x: off, y: lane });
  }

  // Run the corridor, then turn in towards the destination edge.
  if (b.side === 'left' || b.side === 'right') {
    const off = b.side === 'left' ? b.x - approach : b.x + approach;
    pts.push({ x: off, y: lane });
    pts.push({ x: off, y: b.y });
    pts.push({ x: b.x, y: b.y });
  } else {
    pts.push({ x: b.x, y: lane });
    pts.push({ x: b.x, y: b.side === 'top' ? b.y - stub : b.y + stub });
    pts.push({ x: b.x, y: b.y });
  }

  return chamferPath(pts, radius);
}

/* ========================================================================== *
 * 3. Cable normalisation
 * ========================================================================== */

const CABLE_ROLE = { time: 'time', mod: 'mod', modu: 'mod', sound: 'sound' };

const cableLabelFor = (from, to) =>
  `${TRACK_PORTS[from]?.label || from} → ${TRACK_PORTS[to]?.label || to}`;

/** Parse 'Sequencer Accent → Filter Sweep' (or '->' / '>') back into port ids. */
function portsFromLabel(label) {
  if (typeof label !== 'string') return null;
  const parts = label.split(/\s*(?:→|->|>)\s*/);
  if (parts.length !== 2) return null;
  const from = PORT_BY_LABEL.get(parts[0].trim().toLowerCase());
  const to = PORT_BY_LABEL.get(parts[1].trim().toLowerCase());
  return from && to ? { from, to } : null;
}

/**
 * Canonicalise one cable.
 *
 * Accepts `'seq.pitch>osc.pitch'`, `{ from, to }`, `{ id: 'a.b>c.d' }`,
 * `{ c: 'a.b>c.d' }` or a stage snapshot entry carrying only a human
 * `label`. Returns `null` when nothing resolvable is present; returns an
 * object with `valid: false` when the shape parsed but the ports are unknown.
 */
export function normalizeCable(c) {
  if (c == null) return null;

  let from = null, to = null, src = null;
  if (typeof c === 'string') {
    src = c;
  } else if (typeof c === 'object') {
    if (typeof c.from === 'string' && typeof c.to === 'string') {
      from = c.from.trim();
      to = c.to.trim();
    } else {
      src = [c.id, c.c, c.cable, c.label].find(v => typeof v === 'string' && v.length) || null;
    }
  } else {
    return null;
  }

  if (!from || !to) {
    if (typeof src !== 'string' || !src.trim()) return null;
    const raw = src.trim();
    // The shorthand form is strictly `mod.key>mod.key`; anything else — such as
    // 'Envelope Out -> Amp Level' — is read as a human label.
    const shorthand = raw.match(/^([a-z]+\.[a-z]+)\s*>\s*([a-z]+\.[a-z]+)$/i);
    if (shorthand) {
      from = shorthand[1];
      to = shorthand[2];
    } else {
      const byLabel = portsFromLabel(raw);
      if (!byLabel) return null;
      from = byLabel.from;
      to = byLabel.to;
    }
  }

  if (!from || !to) return null;
  // A human label may still have been handed in through `from`/`to`.
  if (!TRACK_PORTS[from] && PORT_BY_LABEL.has(from.toLowerCase())) from = PORT_BY_LABEL.get(from.toLowerCase());
  if (!TRACK_PORTS[to] && PORT_BY_LABEL.has(to.toLowerCase())) to = PORT_BY_LABEL.get(to.toLowerCase());

  const fromPort = TRACK_PORTS[from] || null;
  const toPort = TRACK_PORTS[to] || null;
  const fromMod = from.split('.')[0];
  const toMod = to.split('.')[0];
  const explicitRole = typeof c === 'object' && c ? CABLE_ROLE[c.role] : null;
  const role = explicitRole || CABLE_ROLE[MODULE_BY_ID.get(fromMod)?.role] || 'sound';

  return {
    id: `${from}>${to}`,
    from,
    to,
    fromMod,
    toMod,
    fromPort,
    toPort,
    role,
    label: (typeof c === 'object' && c && typeof c.label === 'string' && c.label.includes('→'))
      ? c.label
      : cableLabelFor(from, to),
    temp: !!(typeof c === 'object' && c && c.temp),
    muted: !!(typeof c === 'object' && c && c.muted),
    valid: !!(fromPort && toPort && fromPort.dir === 'out' && toPort.dir === 'in'),
  };
}

/** Normalise a whole list, dropping junk and de-duplicating by canonical id. */
function normalizeCables(list) {
  const seen = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const cable = normalizeCable(raw);
    if (!cable || !cable.valid) continue;
    const prev = seen.get(cable.id);
    if (prev) {
      // A cable present both plugged and as a preview stays plugged.
      prev.temp = prev.temp && cable.temp;
      prev.muted = prev.muted || cable.muted;
      continue;
    }
    seen.set(cable.id, cable);
  }
  return [...seen.values()];
}

/* ========================================================================== *
 * 3b. Signal-graph tracer (Trace-the-Signal)
 * ========================================================================== */

/** Canonical cable order: source station, then destination station, then id. */
const byCableOrder = (a, b) =>
  (MODULE_INDEX.get(a.fromMod) ?? 99) - (MODULE_INDEX.get(b.fromMod) ?? 99)
  || (MODULE_INDEX.get(a.toMod) ?? 99) - (MODULE_INDEX.get(b.toMod) ?? 99)
  || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const EMPTY_TRACE = Object.freeze({
  root: null, modules: [], upstream: [], downstream: [], cables: [], summary: '',
});

/**
 * Follow the signal through the patch from one station, both ways.
 *
 * Pure, deterministic and cycle-safe: a feedback patch such as
 * `osc.out>osc.mod` or `filter.out>osc.mod` is walked exactly once and its
 * cable still reported, so Press-and-Hold Trace-the-Signal can never spin.
 * Muted cables are cut blocks — no signal flows through them, so they take no
 * part in the trace at all.
 *
 * @param {string} rootModId one of 'seq' 'env' 'lfo' 'osc' 'filter' 'fx' 'amp' 'out'
 * @param {Array} cables     anything `normalizeCable` accepts
 * @returns {{root:string|null, modules:string[], upstream:string[],
 *            downstream:string[], cables:string[], summary:string}}
 */
export function computeSignalTrace(rootModId, cables = []) {
  const root = typeof rootModId === 'string' && MODULE_BY_ID.has(rootModId) ? rootModId : null;
  if (!root) return { ...EMPTY_TRACE };

  // Only live blocks carry signal; a muted line is cut at the block cut.
  const live = normalizeCables(cables).filter(c => !c.muted).sort(byCableOrder);

  const forward = new Map();   // fromMod -> cables leaving it
  const backward = new Map();  // toMod   -> cables arriving at it
  for (const c of live) {
    if (!forward.has(c.fromMod)) forward.set(c.fromMod, []);
    forward.get(c.fromMod).push(c);
    if (!backward.has(c.toMod)) backward.set(c.toMod, []);
    backward.get(c.toMod).push(c);
  }

  /** Breadth-first walk out from the root; `dist` doubles as the visited set. */
  const walk = (adj, nextOf) => {
    const dist = new Map([[root, 0]]);
    const used = new Set();
    let frontier = [root];
    while (frontier.length) {
      const nextFrontier = [];
      for (const mod of frontier) {
        for (const c of adj.get(mod) || []) {
          used.add(c.id);
          const other = nextOf(c);
          if (dist.has(other)) continue;          // already placed: cycle-safe
          dist.set(other, dist.get(mod) + 1);
          nextFrontier.push(other);
        }
      }
      frontier = nextFrontier;
    }
    dist.delete(root);
    return { dist, used };
  };

  const down = walk(forward, c => c.toMod);
  const up = walk(backward, c => c.fromMod);

  // Causal display order: furthest upstream first, then the root, then onward
  // downstream. Ties inside one rank fall back to canonical station order.
  const rank = (dist, farthestFirst) => [...dist.entries()]
    .sort((a, b) =>
      (farthestFirst ? b[1] - a[1] : a[1] - b[1])
      || (MODULE_INDEX.get(a[0]) ?? 99) - (MODULE_INDEX.get(b[0]) ?? 99))
    .map(entry => entry[0]);

  const upstream = rank(up.dist, true);
  const downstream = rank(down.dist, false);

  const modules = [];
  for (const id of [...upstream, root, ...downstream]) {
    if (!modules.includes(id)) modules.push(id);
  }

  // Report the traced cables along the route, reading in display order.
  const pos = new Map(modules.map((id, i) => [id, i]));
  const onRoute = live
    .filter(c => up.used.has(c.id) || down.used.has(c.id))
    .sort((a, b) =>
      (pos.get(a.fromMod) ?? 99) - (pos.get(b.fromMod) ?? 99)
      || (pos.get(a.toMod) ?? 99) - (pos.get(b.toMod) ?? 99)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return {
    root,
    modules,
    upstream,
    downstream,
    cables: onRoute.map(c => c.id),
    summary: modules.map(id => MODULE_BY_ID.get(id).name).join(' → '),
  };
}

/* ========================================================================== *
 * 4. Patch layout model
 * ========================================================================== */

/** Where a given jack sits on its station, and which edge it leaves from. */
function portGeometry(portId) {
  const port = TRACK_PORTS[portId];
  if (!port) return null;
  const mod = MODULE_BY_ID.get(port.mod);
  const x0 = colX(COLUMN[port.mod]);

  if (mod.bus === 'control') {
    // Every control jack hangs off the bottom edge so control-to-control runs
    // never have to cross a station box.
    const keys = [...mod.ins, ...mod.outs];
    const n = keys.length;
    const i = keys.indexOf(port.key);
    const frac = n <= 1 ? 0.5 : 0.22 + (0.56 * i) / (n - 1);
    return { x: x0 + BOARD.boxW * frac, y: BOARD.controlTop + BOARD.boxH, side: 'bottom' };
  }

  // Audio stations: the main line enters left and leaves right; control drops
  // come down into the top edge.
  if (port.key === 'in') return { x: x0, y: AUDIO_CY, side: 'left' };
  if (port.key === 'out') return { x: x0 + BOARD.boxW, y: AUDIO_CY, side: 'right' };
  const tops = mod.ins.filter(k => k !== 'in');
  const i = Math.max(0, tops.indexOf(port.key));
  const frac = tops.length <= 1 ? 0.5 : 0.3 + (0.4 * i) / (tops.length - 1);
  return { x: x0 + BOARD.boxW * frac, y: BOARD.audioTop, side: 'top' };
}

/** Resolve the line state of one cable from the running instrument state. */
function cableLineState(cable, { playing, traced, receded }) {
  const classes = [];
  if (cable.muted) classes.push('is-muted');
  else if (cable.temp) classes.push('is-proposed');
  else if (playing) classes.push('is-lit');
  else classes.push('is-dim');
  if (traced.size) {
    if (traced.has(cable.id) || traced.has(cable.fromMod) || traced.has(cable.toMod)) classes.push('is-traced');
    else classes.push('is-receded');
  }
  if (receded.has(cable.id) || receded.has(cable.fromMod) || receded.has(cable.toMod)) {
    if (!classes.includes('is-receded')) classes.push('is-receded');
  }
  return classes;
}

/** Accept `{ osc: 'Mira' }`, `['osc']` or `[{ id, label }]` uniformly. */
function normalizeHighlights(raw) {
  const out = new Map();
  if (!raw) return out;
  const add = (id, label, kind) => {
    if (!id || !MODULE_BY_ID.has(id)) return;
    out.set(id, { id, label: label == null ? null : String(label), kind: kind || 'actor' });
  };
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') add(item, null);
      else if (item && typeof item === 'object') add(item.id || item.module || item.mod, item.label ?? item.actor ?? item.name, item.kind);
    }
  } else if (typeof raw === 'object') {
    for (const [id, v] of Object.entries(raw)) {
      if (v && typeof v === 'object') add(id, v.label ?? v.actor ?? v.name, v.kind);
      else if (v === true) add(id, null);
      else if (v != null && v !== false) add(id, v);
    }
  }
  return out;
}

/** Accept a string, an array, a Set or any iterable of ids, uniformly. */
const idSet = v => {
  const out = new Set();
  if (v == null || v === false || v === true) return out;
  if (typeof v === 'string') {
    if (v) out.add(v);
    return out;
  }
  if (typeof v === 'object' && typeof v[Symbol.iterator] === 'function') {
    for (const x of v) if (typeof x === 'string' && x) out.add(x);
  }
  return out;
};

/**
 * `highlights` arrives either as a bare module map/list, or as the Phase 2
 * descriptor `{ modules, cables, traceRoot }`. Tell them apart without ever
 * mistaking a descriptor key for a station id.
 */
function highlightDescriptor(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if ('modules' in raw || 'cables' in raw || 'traceRoot' in raw) return raw;
  return null;
}

/**
 * Pure, deterministic layout model for the patch track diagram.
 *
 * state: {
 *   cables, playing, fxActive, highlights: { modules }, traced, receded
 * }
 */
export function computePatchLayout(state = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const playing = !!s.playing;
  const fxActive = s.fxActive !== false;
  const descriptor = highlightDescriptor(s.highlights);
  const highlights = normalizeHighlights(descriptor ? descriptor.modules : s.highlights);

  /* --- the traced route ----------------------------------------------------- *
   * Press-and-Hold Trace-the-Signal hands the followed route down either as
   * `traced` or inside the highlight descriptor. A non-empty `highlights.cables`
   * is enough on its own: the stations it touches stay lit and EVERYTHING else
   * — lines and station boxes alike — is pushed back, so the Stage View
   * projector mirrors the Mac exactly.                                        */
  const traced = idSet(s.traced);
  if (descriptor) {
    for (const id of idSet(descriptor.cables)) traced.add(id);
    const root = descriptor.traceRoot;
    if (typeof root === 'string' && MODULE_BY_ID.has(root)) traced.add(root);
  }
  const receded = idSet(s.receded);
  const traceRoot = descriptor && typeof descriptor.traceRoot === 'string'
    && MODULE_BY_ID.has(descriptor.traceRoot) ? descriptor.traceRoot : null;

  const cables = normalizeCables(s.cables);

  /* --- which jacks are plugged ---------------------------------------------- *
   * A muted or proposed line still occupies its sockets: the plug is in, it is
   * the block between them that is cut or not yet set.                        */
  const plugged = new Set();
  const touched = new Set();
  for (const c of cables) {
    plugged.add(c.from);
    plugged.add(c.to);
    touched.add(c.fromMod);
    touched.add(c.toMod);
  }

  /* --- resolve the trace down to stations ----------------------------------- *
   * A traced id may name a station directly ('amp') or a cable
   * ('osc.out>filter.in'); a traced cable implicitly traces both of the
   * stations it couples.                                                      */
  const expandToModules = set => {
    const mods = new Set();
    if (!set.size) return mods;
    for (const id of set) if (MODULE_BY_ID.has(id)) mods.add(id);
    for (const c of cables) {
      if (!set.has(c.id)) continue;
      mods.add(c.fromMod);
      mods.add(c.toMod);
    }
    return mods;
  };
  const tracedMods = expandToModules(traced);
  const recededMods = expandToModules(receded);

  /* --- stations ------------------------------------------------------------ */
  const ports = {};
  const modules = TRACK_MODULES.map(m => {
    const x = colX(COLUMN[m.id]);
    const y = m.bus === 'control' ? BOARD.controlTop : BOARD.audioTop;
    const highlight = highlights.get(m.id) || null;
    const isTraced = traced.size ? tracedMods.has(m.id) : false;
    const isReceded = (traced.size && !isTraced) || recededMods.has(m.id);
    const modPorts = [...m.ins, ...m.outs].map(key => {
      const id = `${m.id}.${key}`;
      const g = portGeometry(id);
      const entry = {
        ...TRACK_PORTS[id],
        x: g.x,
        y: g.y,
        side: g.side,
        connected: plugged.has(id),
        state: plugged.has(id) ? 'is-plugged' : 'is-open',
        aspect: TRACK_ASPECTS[TRACK_PORTS[id].role],
      };
      ports[id] = entry;
      return entry;
    });
    return {
      ...m,
      x, y,
      w: BOARD.boxW,
      h: BOARD.boxH,
      cx: x + BOARD.boxW / 2,
      cy: y + BOARD.boxH / 2,
      aspect: TRACK_ASPECTS[m.role],
      active: touched.has(m.id),
      bypassed: m.id === 'fx' ? !fxActive : false,
      traced: isTraced,
      receded: isReceded,
      classes: [
        'td-mod',
        touched.has(m.id) ? 'is-active' : '',
        m.id === 'fx' && !fxActive ? 'is-bypassed' : '',
        highlight ? 'is-highlit' : '',
        isTraced ? 'is-traced' : '',
        isReceded ? 'is-receded' : '',
      ].filter(Boolean),
      highlight,
      ports: modPorts,
    };
  });

  /* --- lane allocation in the interlocking corridor ------------------------- *
   * Greedy interval packing on each cable's horizontal span, so parallel runs
   * are stacked rather than superimposed and nothing collides.                */
  const routed = cables.map(cable => {
    const a = portGeometry(cable.from);
    const b = portGeometry(cable.to);
    // Neighbouring stations on the main audio line connect with one straight
    // rail. Anything that skips a station — or runs backwards — is taken under
    // the bus on a return lane, so no line is ever drawn through a station.
    const fromCol = COLUMN[cable.fromMod], toCol = COLUMN[cable.toMod];
    const onAudioLine = a.side === 'right' && b.side === 'left' && Math.abs(a.y - b.y) < 0.5;
    const direct = onAudioLine && toCol === fromCol + 1;
    const vertical = Math.abs(a.x - b.x) < 0.5 && (a.side === 'bottom' || a.side === 'top');
    const under = !direct && !vertical && a.side === 'right'
      && (b.side === 'left' || b.side === 'right');
    return { cable, a, b, direct, vertical, backward: under, under };
  });

  // Deterministic order: canonical module order, then port order, then id.
  const sortKey = r => [
    MODULE_INDEX.get(r.cable.fromMod) ?? 99,
    MODULE_INDEX.get(r.cable.toMod) ?? 99,
    r.cable.id,
  ];
  const corridor = routed
    .filter(r => !r.direct && !r.vertical)
    .sort((p, q) => {
      const kp = sortKey(p), kq = sortKey(q);
      return kp[0] - kq[0] || kp[1] - kq[1] || (kp[2] < kq[2] ? -1 : kp[2] > kq[2] ? 1 : 0);
    });

  const SPAN_PAD = 12;
  const banks = { main: [], ret: [] };
  for (const r of corridor) {
    const lo = Math.min(r.a.x, r.b.x) - SPAN_PAD;
    const hi = Math.max(r.a.x, r.b.x) + SPAN_PAD;
    const bank = r.backward ? banks.ret : banks.main;
    const limit = r.backward ? BOARD.returnLanes.length : BOARD.laneCount;
    let slot = bank.findIndex(spans => spans.every(sp => hi <= sp.lo || lo >= sp.hi));
    if (slot === -1) {
      if (bank.length < limit) { bank.push([]); slot = bank.length - 1; }
      else slot = bank.length ? (bank.length - 1) : 0;         // graceful overflow
    }
    if (!bank[slot]) bank[slot] = [];
    bank[slot].push({ lo, hi });
    r.lane = slot;
    r.laneY = laneY(slot, { returnLane: r.backward });
  }

  const laidOut = routed.map(r => {
    const { cable, a, b } = r;
    const lane = Number.isFinite(r.lane) ? r.lane : 0;
    const path = routeTrackPath(a, b, lane, {
      direct: r.direct,
      laneY: r.direct || r.vertical ? undefined : r.laneY,
      returnLane: r.backward,
    });
    const classes = cableLineState(cable, { playing, traced, receded });
    const bypassed = (cable.fromMod === 'fx' || cable.toMod === 'fx') && !fxActive;
    if (bypassed && !classes.includes('is-receded')) classes.push('is-receded');
    const mid = midpointOf(a, b, r);
    return {
      ...cable,
      lane,
      laneY: Number.isFinite(r.laneY) ? r.laneY : null,
      direct: r.direct,
      vertical: r.vertical,
      backward: !!r.backward,
      under: !!r.under,
      bypassed,
      from_pt: a,
      to_pt: b,
      fromPoint: a,
      toPoint: b,
      path,
      aspect: TRACK_ASPECTS[cable.role],
      classes,
      state: classes[0],
      mid,
      title: `${cable.label} — ${STATE_WORDS[classes[0]]}`,
    };
  });

  return {
    width: BOARD.width,
    height: BOARD.height,
    board: BOARD,
    buses: [
      { id: 'control', label: 'BUS A · CONTROL & CLOCK', y: CONTROL_CY, labelY: BOARD.busALabelY, x1: BOARD.padX - 12, x2: BOARD.width - BOARD.padX + 12 },
      { id: 'audio', label: 'BUS B · MAIN AUDIO LINE', y: AUDIO_CY, labelY: BOARD.busBLabelY, x1: BOARD.padX - 12, x2: BOARD.width - BOARD.padX + 12 },
    ],
    corridor: { top: BOARD.laneTop, bottom: BOARD.laneTop + (BOARD.laneCount - 1) * BOARD.laneStep, lanes: banks.main.length, returnLanes: banks.ret.length },
    modules,
    ports,
    cables: laidOut,
    highlights: [...highlights.values()],
    trace: {
      root: traceRoot,
      active: traced.size > 0,
      modules: TRACK_MODULES.filter(m => tracedMods.has(m.id)).map(m => m.id),
      cables: laidOut.filter(c => c.classes.includes('is-traced')).map(c => c.id),
    },
    legend: LEGEND,
    playing,
    fxActive,
    stats: {
      cableCount: laidOut.length,
      lit: laidOut.filter(c => c.state === 'is-lit').length,
      dim: laidOut.filter(c => c.state === 'is-dim').length,
      proposed: laidOut.filter(c => c.state === 'is-proposed').length,
      muted: laidOut.filter(c => c.state === 'is-muted').length,
      lanes: banks.main.length,
      returnLanes: banks.ret.length,
      plugged: [...plugged].length,
      traced: laidOut.filter(c => c.classes.includes('is-traced')).length,
      recededCables: laidOut.filter(c => c.classes.includes('is-receded')).length,
      tracedModules: modules.filter(m => m.traced).length,
      recededModules: modules.filter(m => m.receded).length,
    },
  };
}

const STATE_WORDS = {
  'is-lit': 'line clear, signal lit',
  'is-dim': 'line connected, signals out',
  'is-proposed': 'route proposed, not yet set',
  'is-muted': 'line broken at the block cut',
};

const LEGEND = Object.freeze([
  { state: 'is-lit', label: 'LINE CLEAR' },
  { state: 'is-dim', label: 'CONNECTED' },
  { state: 'is-proposed', label: 'PROPOSED' },
  { state: 'is-muted', label: 'CUT' },
]);

/** Midpoint along the routed run, used for the mute cut-mark. */
function midpointOf(a, b, r) {
  if (r.direct || r.vertical) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, horizontal: r.direct };
  const y = Number.isFinite(r.laneY) ? r.laneY : laneY(0);
  return { x: (a.x + b.x) / 2, y, horizontal: true };
}

/* ========================================================================== *
 * 5. Pattern junction (block signaling) layout model
 * ========================================================================== */

const YARD = Object.freeze({
  width: 720,
  height: 210,
  trunkY: 87,
  entryX: 20,
  throatX: 130,
  railX1: 186,
  railX2: 560,
  convergeX: 616,
  exitX: 696,
  fillTakeoffX: 60,
  fillY: 162,
  fillRailX1: 135,
  fillRailX2: 565,
  fillJoinX: 640,
  rowY: [42, 72, 102, 132],
  lampX: 178,
  plaqueX: 190,
  plaqueW: 44,
  plaqueH: 24,
  tagX: 242,
  tagW: 80,
  tagH: 18,
  markerX: 336,
  occX1: 352,
  occX2: 552,
  beatY: 190,
  beatX1: 186,
  beatX2: 616,
  beatTick: 5,
  beatLabelY: 204,
  captionY: 14,
});

export const JUNCTION_PATTERNS = Object.freeze(['A', 'B', 'C', 'D']);

/** Entry turnout: horizontal off the trunk, then a single 45 degree blade. */
function entryTurnout(fromX, fromY, toX, toY) {
  const knee = Math.abs(toY - fromY);
  const diagX = toX - knee;
  return `M ${fx(fromX)} ${fx(fromY)} L ${fx(Math.max(fromX, diagX))} ${fx(fromY)} L ${fx(toX)} ${fx(toY)}`;
}

/** Exit turnout: 45 degree blade back onto the trunk, then horizontal. */
function exitTurnout(fromX, fromY, toX, toY) {
  const knee = Math.abs(toY - fromY);
  const diagX = fromX + knee;
  return `M ${fx(fromX)} ${fx(fromY)} L ${fx(Math.min(toX, diagX))} ${fx(toY)} L ${fx(toX)} ${fx(toY)}`;
}

/** Advance width of one tracked cap in .td-tag (9px, .14em) — sizes the tag plate. */
const TAG_CHAR_W = 6.9;

const TAG_WORDS = {
  playing: 'PLAYING',
  selected: 'SELECTED',
  queued: 'NEXT BAR',
  editing: 'EDITING',
  idle: 'IDLE',
};

/**
 * Pure, deterministic layout model for the A/B/C/D block-signaling yard.
 *
 * state: { current, queued, editing, fill, playing, step, actor, bpm }
 */
export function computeJunctionLayout(state = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const playing = !!s.playing;
  const current = Number.isInteger(s.current) ? clamp(s.current, 0, 3) : 0;
  const queuedRaw = Number.isInteger(s.queued) ? clamp(s.queued, 0, 3) : null;
  const queued = queuedRaw !== null && queuedRaw !== current ? queuedRaw : null;
  const editingRaw = Number.isInteger(s.editing) ? clamp(s.editing, 0, 3) : null;
  const editing = editingRaw !== null && editingRaw !== current ? editingRaw : null;
  const fill = !!s.fill;
  const step = playing && Number.isInteger(s.step) ? ((s.step % 16) + 16) % 16 : -1;
  const progress = step < 0 ? 0 : (step + 1) / 16;

  const blocks = JUNCTION_PATTERNS.map((letter, idx) => {
    const y = YARD.rowY[idx];
    const isCurrent = idx === current;
    const isQueued = queued === idx;
    const isEditing = editing === idx;
    const blockState = isCurrent ? (playing ? 'playing' : 'selected')
      : isQueued ? 'queued'
      : isEditing ? 'editing'
      : 'idle';
    const lit = isCurrent && playing;
    return {
      idx,
      letter,
      y,
      state: blockState,
      tag: TAG_WORDS[blockState],
      current: isCurrent,
      queued: isQueued,
      editing: isEditing,
      lit,
      aspect: TRACK_ASPECTS.time,
      rail: { x1: YARD.railX1, x2: YARD.railX2, y },
      entryPath: entryTurnout(YARD.throatX, YARD.trunkY, YARD.railX1, y),
      exitPath: exitTurnout(YARD.railX2, y, YARD.convergeX, YARD.trunkY),
      lamp: { x: YARD.lampX, y, lit, aspect: TRACK_ASPECTS.time },
      plaque: { x: YARD.plaqueX, y: y - YARD.plaqueH / 2, w: YARD.plaqueW, h: YARD.plaqueH, cx: YARD.plaqueX + YARD.plaqueW / 2, cy: y },
      tagBox: {
        x: YARD.tagX,
        y: y - YARD.tagH / 2,
        w: Math.round(TAG_WORDS[blockState].length * TAG_CHAR_W + 12),
        h: YARD.tagH,
        textX: YARD.tagX + 6,
        textY: y,
      },
      marker: isEditing ? { x: YARD.markerX, y, r: 5.5 } : null,
      occupancy: isCurrent
        ? {
            x: YARD.occX1,
            y,
            w: Math.max(0, (YARD.occX2 - YARD.occX1) * (playing ? progress : 0)),
            full: YARD.occX2 - YARD.occX1,
            progress: playing ? progress : 0,
          }
        : null,
    };
  });

  // Queued route: the blade pre-lined into the target block while the current
  // block runs out its bar.
  const queuedRoute = queued === null ? null : {
    idx: queued,
    letter: JUNCTION_PATTERNS[queued],
    path: entryTurnout(YARD.throatX, YARD.trunkY, YARD.railX1, YARD.rowY[queued]),
    label: 'NEXT BAR',
  };

  const beats = {
    count: 16,
    step,
    x1: YARD.beatX1,
    x2: YARD.beatX2,
    y: YARD.beatY,
    label: '16 STEPS · 4 BEATS',
    cells: Array.from({ length: 16 }, (_, i) => {
      const w = (YARD.beatX2 - YARD.beatX1) / 16;
      return {
        i,
        beat: i + 1,
        x: YARD.beatX1 + i * w,
        w,
        cx: YARD.beatX1 + (i + 0.5) * w,
        milepost: i % 4 === 0,
        now: i === step,
        passed: step >= 0 && i < step,
        fill: fill && i >= 12,
      };
    }),
    mileposts: [1, 5, 9, 13].map(beat => ({
      beat,
      x: YARD.beatX1 + (beat - 1) * ((YARD.beatX2 - YARD.beatX1) / 16),
      labelY: YARD.beatLabelY,
    })),
  };

  const actorLabel = typeof s.actor === 'string' ? s.actor
    : s.actor && typeof s.actor === 'object' ? (s.actor.label ?? s.actor.name ?? null)
    : null;

  return {
    width: YARD.width,
    height: YARD.height,
    yard: YARD,
    caption: 'BLOCK SECTION · PATTERN JUNCTION',
    current,
    queued,
    editing,
    fill,
    playing,
    step,
    progress,
    patterns: JUNCTION_PATTERNS,
    trunk: {
      entry: { x1: YARD.entryX, x2: YARD.throatX, y: YARD.trunkY, label: 'ENTRY' },
      exit: { x1: YARD.convergeX, x2: YARD.exitX, y: YARD.trunkY, label: 'EXIT' },
    },
    blocks,
    queuedRoute,
    beats,
    fillSiding: {
      active: fill,
      y: YARD.fillY,
      label: 'FILL SIDING · BEAT 4',
      aspect: TRACK_ASPECTS.sound,
      takeoffPath: `M ${fx(YARD.fillTakeoffX)} ${fx(YARD.trunkY)} L ${fx(YARD.fillRailX1)} ${fx(YARD.fillY)}`,
      railPath: `M ${fx(YARD.fillRailX1)} ${fx(YARD.fillY)} L ${fx(YARD.fillRailX2)} ${fx(YARD.fillY)}`,
      joinPath: `M ${fx(YARD.fillRailX2)} ${fx(YARD.fillY)} L ${fx(YARD.fillJoinX)} ${fx(YARD.trunkY)} L ${fx(YARD.exitX)} ${fx(YARD.trunkY)}`,
      path: `M ${fx(YARD.fillTakeoffX)} ${fx(YARD.trunkY)} L ${fx(YARD.fillRailX1)} ${fx(YARD.fillY)} L ${fx(YARD.fillRailX2)} ${fx(YARD.fillY)} L ${fx(YARD.fillJoinX)} ${fx(YARD.trunkY)} L ${fx(YARD.exitX)} ${fx(YARD.trunkY)}`,
      lamp: { x: YARD.fillRailX1 + 18, y: YARD.fillY, lit: fill, aspect: TRACK_ASPECTS.sound },
    },
    actor: actorLabel == null || actorLabel === '' ? null : {
      label: String(actorLabel),
      x: YARD.occX2 - 96,
      y: YARD.rowY[current] - 15,
      idx: current,
    },
  };
}

/* ========================================================================== *
 * 5b. Compact block-signal junction strip (Pattern column mimic board)
 * ========================================================================== */

/*
 * A 420 x 40 mimic strip, sized to drop straight into the main app's Pattern
 * column at 38-42px tall. One continuous steel main rail, four numbered block
 * stations A/B/C/D with 45 degree turnout spurs above and below, a dashed
 * pre-lined turnout for the queued block, a hollow double-ring EDIT frame, a
 * coral FILL siding along the bottom, and a compact tabular readout on the
 * right: PLAY A / A -> B / EDIT C.
 */
const CJ = Object.freeze({
  width: 420,
  height: 40,
  railY: 21,
  railX1: 10,
  railX2: 300,
  firstCx: 48,
  step: 68,
  plateW: 44,
  plateH: 13,
  spur: 7,             // 45 degree decorative turnout spur rise
  turnoutRise: 10,     // dashed queued route lane, above the main rail
  lampDx: -14,
  letterDx: 6,
  progressY: 31,
  fillY: 35,
  fillTakeoffX: 16,
  fillRailX1: 30,
  fillRailX2: 286,
  fillJoinX: 300,
  fillLampX: 40,
  dividerX: 306,
  statusX: 312,
  statusY1: 16,
  statusY2: 29,
  hitW: 68,
  hitH: 34,
  hitY: 3,
  tagH: 9,
  tagW: 26,
});

const cjCx = idx => CJ.firstCx + idx * CJ.step;

/** 45 degree spur leaving the main rail above-left of a block. */
const cjSpurUp = cx =>
  `M ${fx(cx - CJ.plateW / 2 - 4)} ${fx(CJ.railY)} `
  + `L ${fx(cx - CJ.plateW / 2 - 4 - CJ.spur)} ${fx(CJ.railY - CJ.spur)} `
  + `L ${fx(cx - CJ.plateW / 2 - 8 - CJ.spur)} ${fx(CJ.railY - CJ.spur)}`;

/** 45 degree spur leaving the main rail below-right of a block. */
const cjSpurDown = cx =>
  `M ${fx(cx + CJ.plateW / 2 + 4)} ${fx(CJ.railY)} `
  + `L ${fx(cx + CJ.plateW / 2 + 4 + CJ.spur)} ${fx(CJ.railY + CJ.spur)} `
  + `L ${fx(cx + CJ.plateW / 2 + 8 + CJ.spur)} ${fx(CJ.railY + CJ.spur)}`;

/**
 * The pre-lined route: off the playing block's rail, up a 45 degree blade onto
 * the turnout lane, across, and back down a 45 degree blade into the queued
 * block. Always runs above the main rail so it never fouls the fill siding.
 */
function cjTurnout(fromIdx, toIdx) {
  const dir = toIdx > fromIdx ? 1 : -1;
  const half = CJ.plateW / 2;
  const rise = CJ.turnoutRise;
  const lane = CJ.railY - rise;
  const a = cjCx(fromIdx) + dir * half;
  const b = cjCx(toIdx) - dir * half;
  let a2 = a + dir * rise;
  let b2 = b - dir * rise;
  // Guard against a crossed knee if the two blocks are ever packed closer
  // together than two blade lengths.
  if ((b2 - a2) * dir < 0) { const mid = (a + b) / 2; a2 = mid; b2 = mid; }
  return {
    dir,
    lane,
    midX: (a + b) / 2,
    path: `M ${fx(a)} ${fx(CJ.railY)} L ${fx(a2)} ${fx(lane)} L ${fx(b2)} ${fx(lane)} L ${fx(b)} ${fx(CJ.railY)}`,
  };
}

const cjTagPlate = (cx, cy) => ({
  x: cx - CJ.tagW / 2, y: cy - CJ.tagH / 2, w: CJ.tagW, h: CJ.tagH,
});

/**
 * Pure, deterministic layout model for the compact Pattern-column strip.
 *
 * state: { playing, mode: 'loop'|'song', current, queued, editing, step, fill }
 */
export function computeCompactJunctionLayout(state = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const playing = !!s.playing;
  const mode = s.mode === 'song' ? 'song' : 'loop';
  const current = Number.isInteger(s.current) ? clamp(s.current, 0, 3) : 0;
  const queuedRaw = Number.isInteger(s.queued) ? clamp(s.queued, 0, 3) : null;
  const queued = queuedRaw !== null && queuedRaw !== current ? queuedRaw : null;
  const editing = Number.isInteger(s.editing) ? clamp(s.editing, 0, 3) : current;
  const editingSeparate = editing !== current;
  const fill = !!s.fill;

  const step = playing && Number.isInteger(s.step) ? ((s.step % 16) + 16) % 16 : -1;
  const beat = step < 0 ? -1 : Math.floor(step / 4);          // 0..3, the 4-beat bar
  const progress = step < 0 ? 0 : (step + 1) / 16;

  const blocks = JUNCTION_PATTERNS.map((letter, idx) => {
    const cx = cjCx(idx);
    const isCurrent = idx === current;
    const isQueued = queued === idx;
    const isEditing = editingSeparate && editing === idx;
    const blockState = isCurrent ? (playing ? 'playing' : 'selected')
      : isQueued ? 'queued'
      : isEditing ? 'editing'
      : 'idle';
    const lit = isCurrent && playing;
    const x = cx - CJ.plateW / 2;
    return {
      idx,
      letter,
      cx,
      state: blockState,
      current: isCurrent,
      queued: isQueued,
      editing: isEditing,
      lit,
      aspect: TRACK_ASPECTS.time,
      plate: { x, y: CJ.railY - CJ.plateH / 2, w: CJ.plateW, h: CJ.plateH, rx: 3 },
      lamp: { x: cx + CJ.lampDx, y: CJ.railY, r: 2.6, lit },
      letterAt: { x: cx + CJ.letterDx, y: CJ.railY + 0.5 },
      spurUp: cjSpurUp(cx),
      spurDown: cjSpurDown(cx),
      // Hollow coral/ivory double-ring EDIT frame, only on the edited block.
      editRing: isEditing
        ? {
            outer: { x: cx - 29, y: 10, w: 58, h: 22, rx: 6 },
            inner: { x: cx - 25.5, y: 13, w: 51, h: 16, rx: 4.5 },
            tag: { text: 'EDIT', x: cx, y: 36, plate: cjTagPlate(cx, 36) },
          }
        : null,
      // Subtle 4-beat progress bar along the base of the playing block.
      progressBar: lit
        ? {
            x,
            y: CJ.progressY,
            w: Math.max(0, CJ.plateW * progress),
            full: CJ.plateW,
            progress,
          }
        : null,
      beatCells: Array.from({ length: 4 }, (_, i) => ({
        i,
        x: x + i * (CJ.plateW / 4) + 0.6,
        y: CJ.progressY,
        w: CJ.plateW / 4 - 1.2,
        now: lit && beat === i,
        passed: lit && beat > i,
      })),
      hit: { x: cx - CJ.hitW / 2, y: CJ.hitY, w: CJ.hitW, h: CJ.hitH, rx: 4 },
      aria: `Pattern ${letter}, ${blockState}. Tap to cue, shift-tap to edit.`,
    };
  });

  const turnout = queued === null ? null : cjTurnout(current, queued);
  const queuedRoute = turnout === null ? null : {
    idx: queued,
    letter: JUNCTION_PATTERNS[queued],
    from: current,
    dir: turnout.dir,
    lane: turnout.lane,
    path: turnout.path,
    tag: {
      text: 'NEXT',
      x: turnout.midX,
      y: turnout.lane - 6,
      plate: cjTagPlate(turnout.midX, turnout.lane - 6),
    },
  };

  const letterOf = i => JUNCTION_PATTERNS[i];
  const line1 = queued !== null ? `${letterOf(current)} → ${letterOf(queued)}`
    : playing ? `PLAY ${letterOf(current)}`
    : `STOP ${letterOf(current)}`;
  const line2 = editingSeparate ? `EDIT ${letterOf(editing)}`
    : fill ? 'FILL'
    : mode === 'song' ? 'SONG'
    : '';

  return {
    width: CJ.width,
    height: CJ.height,
    geometry: CJ,
    viewBox: `0 0 ${CJ.width} ${CJ.height}`,
    patterns: JUNCTION_PATTERNS,
    playing,
    mode,
    current,
    queued,
    editing,
    editingSeparate,
    fill,
    step,
    beat,
    progress,
    rail: { x1: CJ.railX1, x2: CJ.railX2, y: CJ.railY },
    divider: { x: CJ.dividerX, y1: 8, y2: 33 },
    blocks,
    queuedRoute,
    fillSiding: {
      active: fill,
      y: CJ.fillY,
      label: 'FILL',
      aspect: TRACK_ASPECTS.sound,
      path: `M ${fx(CJ.fillTakeoffX)} ${fx(CJ.railY)} L ${fx(CJ.fillRailX1)} ${fx(CJ.fillY)} `
        + `L ${fx(CJ.fillRailX2)} ${fx(CJ.fillY)} L ${fx(CJ.fillJoinX)} ${fx(CJ.railY)}`,
      lamp: { x: CJ.fillLampX, y: CJ.fillY, r: 2.4, lit: fill },
      labelAt: { x: CJ.fillLampX + 8, y: CJ.fillY },
      plate: { x: CJ.fillLampX + 5, y: CJ.fillY - 5, w: 24, h: 10 },
    },
    status: {
      x: CJ.statusX,
      y1: CJ.statusY1,
      y2: CJ.statusY2,
      line1,
      line2,
      text: line2 ? `${line1} · ${line2}` : line1,
    },
    aria: `Pattern junction strip: ${line1}`
      + (editingSeparate ? `, editing ${letterOf(editing)}` : '')
      + (fill ? ', fill siding set' : '') + '.',
  };
}

/* ========================================================================== *
 * 6. Scoped stylesheet (injected once, ref-counted)
 * ========================================================================== */

const STYLE_ID = 'p2s-track-diagram-styles';
let styleRefs = 0;

export const TRACK_DIAGRAM_CSS = `
.p2s-td{display:block;width:100%;height:100%;overflow:visible;
  --td-field:var(--s-gauge,#0C0F14);
  --td-well:var(--screen-lip,#0B0E11);
  --td-grid:var(--screen-grid,#3A4550);
  --td-rule:var(--i-rule,#46505F);
  --td-hair:var(--i-hair,#2F3744);
  --td-ink:var(--screen-ink,#F7F2EB);
  --td-soft:var(--screen-off,#6B7784);
  --td-time:var(--time,#F4C83B);
  --td-mod:var(--mod,#5EB9F0);
  --td-sound:var(--sound,#FF6E50);
  --td-ok:var(--ok,#46C484);
  --td-ui:var(--font-ui,"Familjen Grotesk",system-ui,sans-serif);
  --td-mono:var(--font-mono,ui-monospace,"SF Mono",Menlo,Consolas,monospace);
}
.p2s-td text{font-family:var(--td-ui);fill:var(--td-soft);dominant-baseline:middle}
.p2s-td .td-mono{font-family:var(--td-mono);font-variant-numeric:tabular-nums}

/* ---- recessed schematic field ---- */
.p2s-td .td-field{fill:var(--td-field);stroke:var(--td-hair);stroke-width:1}
.p2s-td .td-field-lip{fill:none;stroke:var(--td-well);stroke-width:2;opacity:.9}
.p2s-td .td-grid-line{stroke:var(--td-grid);stroke-width:.5;opacity:.3}
.p2s-td .td-bus-rule{stroke:var(--td-rule);stroke-width:1.25;opacity:.55;stroke-dasharray:1 5;stroke-linecap:round}
.p2s-td .td-bus-label{font-size:9.5px;font-weight:700;letter-spacing:.18em;fill:var(--td-soft);opacity:.85}

/* ---- stations ---- */
.p2s-td .td-mod-box{fill:var(--td-well);stroke:var(--td-rule);stroke-width:1.25}
.p2s-td .td-mod-inner{fill:none;stroke:var(--td-hair);stroke-width:.75;opacity:.8}
.p2s-td .td-mod-code{font-size:9.5px;font-weight:700;letter-spacing:.14em;fill:var(--td-soft);font-family:var(--td-mono)}
.p2s-td .td-mod-short{font-size:17px;font-weight:800;letter-spacing:.06em;fill:var(--td-ink)}
.p2s-td .td-mod-name{font-size:9.5px;font-weight:700;letter-spacing:.08em;fill:var(--td-soft);opacity:.9}
.p2s-td .td-mod-aspect{stroke-width:2.5;stroke-linecap:round;opacity:.28}
.p2s-td .td-mod[data-role="time"] .td-mod-aspect{stroke:var(--td-time)}
.p2s-td .td-mod[data-role="mod"] .td-mod-aspect{stroke:var(--td-mod)}
.p2s-td .td-mod[data-role="sound"] .td-mod-aspect{stroke:var(--td-sound)}
.p2s-td .td-mod.is-active .td-mod-aspect{opacity:1}
.p2s-td .td-mod.is-active .td-mod-box{stroke:var(--td-rule);stroke-width:1.5}
.p2s-td .td-mod.is-bypassed{opacity:.42}
.p2s-td .td-mod.is-bypassed .td-mod-aspect{opacity:.2;stroke-dasharray:3 4}
.p2s-td .td-mod.is-receded{opacity:.3}
.p2s-td .td-mod.is-receded .td-mod-aspect{opacity:.18}
.p2s-td .td-mod.is-traced{opacity:1}
.p2s-td .td-mod.is-traced .td-mod-box{stroke:var(--td-ink);stroke-width:1.75}
.p2s-td .td-mod.is-traced .td-mod-aspect{opacity:1}
.p2s-td .td-mod.is-traced .td-mod-short{fill:var(--td-ink)}

/* ---- performer presence ---- */
.p2s-td .td-actor{opacity:0;pointer-events:none;transition:opacity .14s ease}
.p2s-td .td-mod.is-highlit .td-actor{opacity:1}
.p2s-td .td-actor-pill{fill:var(--td-well);stroke:var(--td-mod);stroke-width:1.25}
.p2s-td .td-actor-text{font-size:9px;font-weight:800;letter-spacing:.08em;fill:var(--td-mod);text-anchor:middle}
.p2s-td .td-mod.is-highlit .td-mod-box{stroke:var(--td-mod);stroke-width:1.75}

/* ---- jacks: hollow socket vs illuminated plug ---- */
.p2s-td .td-port circle{fill:var(--s-gauge,#0C0F14);stroke:var(--td-rule);stroke-width:1.1;transition:fill .12s ease,stroke .12s ease}
.p2s-td .td-port.is-plugged circle{stroke-width:1.4}
.p2s-td .td-port.is-plugged[data-role="time"] circle{fill:var(--td-time);stroke:var(--td-time)}
.p2s-td .td-port.is-plugged[data-role="mod"] circle{fill:var(--td-mod);stroke:var(--td-mod)}
.p2s-td .td-port.is-plugged[data-role="sound"] circle{fill:var(--td-sound);stroke:var(--td-sound)}
.p2s-td .td-port-cap{font-size:7.5px;font-weight:700;letter-spacing:.06em;fill:var(--td-soft);opacity:.75;text-anchor:middle}

/* ---- cable line-state grammar ---- */
.p2s-td .td-cable-halo{fill:none;stroke:var(--td-field);stroke-width:5.5;stroke-linecap:round;stroke-linejoin:round;opacity:.92}
.p2s-td .td-cable-line{fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;transition:opacity .14s ease,stroke-width .14s ease}
.p2s-td .td-cable[data-role="time"] .td-cable-line,.p2s-td .td-cable[data-role="time"] .td-cable-pulse{stroke:var(--td-time)}
.p2s-td .td-cable[data-role="mod"] .td-cable-line,.p2s-td .td-cable[data-role="mod"] .td-cable-pulse{stroke:var(--td-mod)}
.p2s-td .td-cable[data-role="sound"] .td-cable-line,.p2s-td .td-cable[data-role="sound"] .td-cable-pulse{stroke:var(--td-sound)}
.p2s-td .td-cable-pulse{fill:none;stroke-width:2.6;stroke-linecap:round;opacity:0;stroke-dasharray:2 22}
.p2s-td .td-cable-cut{stroke:var(--td-soft);stroke-width:1.4;stroke-linecap:round;opacity:0}

.p2s-td .td-cable.is-lit .td-cable-line{opacity:1;stroke-width:2.1}
.p2s-td .td-cable.is-lit .td-cable-pulse{opacity:.95;animation:p2s-td-flow 1.5s linear infinite}
.p2s-td .td-cable.is-dim .td-cable-line{opacity:.42;stroke-width:1.7}
.p2s-td .td-cable.is-dim .td-cable-halo{opacity:.6}
.p2s-td .td-cable.is-proposed .td-cable-line{opacity:.9;stroke-dasharray:7 5;stroke-width:1.8;filter:drop-shadow(0 0 3px currentColor)}
.p2s-td .td-cable.is-proposed{color:var(--td-ink)}
.p2s-td .td-cable.is-muted .td-cable-line{opacity:.26;stroke-dasharray:4 7;stroke-width:1.6}
.p2s-td .td-cable.is-muted .td-cable-halo{opacity:.5}
.p2s-td .td-cable.is-muted .td-cable-cut{opacity:.85}
.p2s-td .td-cable.is-traced .td-cable-line{opacity:1;stroke-width:2.6}
.p2s-td .td-cable.is-receded .td-cable-line{opacity:.16}
.p2s-td .td-cable.is-receded .td-cable-pulse{opacity:0;animation:none}

@keyframes p2s-td-flow{from{stroke-dashoffset:0}to{stroke-dashoffset:-48}}

/* ---- legend ---- */
.p2s-td .td-legend-label{font-size:8.5px;font-weight:700;letter-spacing:.12em;fill:var(--td-soft);opacity:.85}
.p2s-td .td-legend-swatch{fill:none;stroke:var(--td-soft);stroke-width:1.6;stroke-linecap:round}
.p2s-td .td-legend-swatch.is-proposed{stroke-dasharray:7 5}
.p2s-td .td-legend-swatch.is-muted{stroke-dasharray:4 7;opacity:.5}
.p2s-td .td-legend-swatch.is-dim{opacity:.45}
.p2s-td .td-legend-swatch.is-lit{stroke:var(--td-time)}

/* ---- pattern junction yard ---- */
.p2s-td .td-caption{font-size:9.5px;font-weight:700;letter-spacing:.18em;fill:var(--td-soft);opacity:.85}
.p2s-td .td-trunk{fill:none;stroke:var(--td-rule);stroke-width:2.2;stroke-linecap:round;opacity:.85}
.p2s-td .td-trunk-tie{stroke:var(--td-hair);stroke-width:1}
.p2s-td .td-blade{fill:none;stroke:var(--td-rule);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;opacity:.55;transition:opacity .14s ease,stroke .14s ease}
.p2s-td .td-rail{fill:none;stroke:var(--td-rule);stroke-width:1.9;stroke-linecap:round;opacity:.55;transition:opacity .14s ease,stroke .14s ease}
.p2s-td .td-block.is-playing .td-rail,.p2s-td .td-block.is-playing .td-blade{stroke:var(--td-time);opacity:1}
.p2s-td .td-block.is-selected .td-rail,.p2s-td .td-block.is-selected .td-blade{stroke:var(--td-time);opacity:.7}
.p2s-td .td-block.is-queued .td-rail{stroke:var(--td-time);opacity:.55;stroke-dasharray:7 5}
.p2s-td .td-block.is-editing .td-rail{stroke:var(--td-mod);opacity:.5}
.p2s-td .td-lamp-ring{fill:var(--s-gauge,#0C0F14);stroke:var(--td-rule);stroke-width:1.1}
.p2s-td .td-lamp-core{fill:var(--td-soft);opacity:.35;transition:fill .12s ease,opacity .12s ease}
.p2s-td .td-block.is-playing .td-lamp-core{fill:var(--td-time);opacity:1}
.p2s-td .td-block.is-playing .td-lamp-ring{stroke:var(--td-time)}
.p2s-td .td-block.is-selected .td-lamp-core{fill:var(--td-time);opacity:.6}
.p2s-td .td-plaque{fill:var(--td-well);stroke:var(--td-rule);stroke-width:1.1}
.p2s-td .td-plaque-letter{font-size:19px;font-weight:800;letter-spacing:.02em;fill:var(--td-ink);text-anchor:middle}
.p2s-td .td-block.is-playing .td-plaque{stroke:var(--td-time)}
.p2s-td .td-block.is-playing .td-plaque-letter{fill:var(--td-time)}
.p2s-td .td-block.is-queued .td-plaque{stroke:var(--td-time);stroke-dasharray:4 3}
.p2s-td .td-tag-plate{fill:var(--td-field);stroke:none}
.p2s-td .td-tag{font-size:9px;font-weight:800;letter-spacing:.14em;fill:var(--td-soft);opacity:.7}
.p2s-td .td-block.is-playing .td-tag{fill:var(--td-time);opacity:1}
.p2s-td .td-block.is-selected .td-tag{fill:var(--td-ink);opacity:.9}
.p2s-td .td-block.is-queued .td-tag{fill:var(--td-time);opacity:.95}
.p2s-td .td-block.is-editing .td-tag{fill:var(--td-mod);opacity:.9}
.p2s-td .td-occupancy{fill:none;stroke:var(--td-time);stroke-width:4;stroke-linecap:round;opacity:0}
.p2s-td .td-block.is-playing .td-occupancy{opacity:.9}
.p2s-td .td-edit-marker{fill:none;stroke:var(--td-mod);stroke-width:1.3;opacity:0}
.p2s-td .td-block.is-editing .td-edit-marker{opacity:.85}
.p2s-td .td-block.td-interactive{cursor:pointer}
.p2s-td .td-block.td-interactive:focus{outline:none}
.p2s-td .td-block-hit{fill:transparent}
.p2s-td .td-block.td-interactive:focus-visible .td-block-hit{stroke:var(--td-mod);stroke-width:1.5;stroke-dasharray:3 3}

/* queued pre-lined route */
.p2s-td .td-queued-route{fill:none;stroke:var(--td-time);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:7 5;opacity:0;transition:opacity .14s ease}
.p2s-td .td-queued-route.is-set{opacity:.95;animation:p2s-td-flow 1.9s linear infinite}
.p2s-td .td-queued-tag{font-size:9px;font-weight:800;letter-spacing:.14em;fill:var(--td-time);opacity:0}
.p2s-td .td-queued-route-group.is-set .td-queued-tag{opacity:1}

/* fill siding */
.p2s-td .td-fill{fill:none;stroke:var(--td-rule);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;opacity:.4;transition:opacity .14s ease,stroke .14s ease}
.p2s-td .td-fill-group.is-set .td-fill{stroke:var(--td-sound);opacity:1}
.p2s-td .td-fill-label{font-size:9px;font-weight:800;letter-spacing:.14em;fill:var(--td-soft);opacity:.65}
.p2s-td .td-fill-group.is-set .td-fill-label{fill:var(--td-sound);opacity:1}
.p2s-td .td-fill-lamp{fill:var(--s-gauge,#0C0F14);stroke:var(--td-rule);stroke-width:1.1}
.p2s-td .td-fill-group.is-set .td-fill-lamp{fill:var(--td-sound);stroke:var(--td-sound)}

/* 16-beat milepost occupancy band */
.p2s-td .td-beat-rule{stroke:var(--td-hair);stroke-width:1;opacity:.8}
.p2s-td .td-beat{fill:var(--td-well);stroke:var(--td-rule);stroke-width:.6;transition:fill .05s linear,stroke .05s linear}
.p2s-td .td-beat.is-milepost{stroke:var(--td-rule)}
.p2s-td .td-beat.is-passed{fill:var(--td-grid)}
.p2s-td .td-beat.is-fill{fill:var(--td-sound);opacity:.35}
.p2s-td .td-beat.is-now{fill:var(--td-time);stroke:var(--td-time)}
.p2s-td .td-beat.is-now.is-fill{fill:var(--td-sound);stroke:var(--td-sound);opacity:1}
.p2s-td .td-beat-num{font-size:8.5px;font-weight:700;fill:var(--td-soft);opacity:.75;text-anchor:middle;font-family:var(--td-mono)}
.p2s-td .td-beat-label{font-size:8.5px;font-weight:700;letter-spacing:.14em;fill:var(--td-soft);opacity:.7}

/* ---- compact block-signal junction strip (Pattern column mimic) ---- */
.p2s-td-cj{background:var(--s-gauge,#0C0F14)}
.p2s-td .td-cj-rail{fill:none;stroke:var(--td-rule);stroke-width:2;stroke-linecap:round;opacity:.8}
.p2s-td .td-cj-divider{stroke:var(--td-hair);stroke-width:1;opacity:.9}
.p2s-td .td-cj-spur{fill:none;stroke:var(--td-rule);stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round;opacity:.42;transition:opacity .14s ease,stroke .14s ease}
.p2s-td .td-cj-plate{fill:var(--td-well);stroke:var(--td-rule);stroke-width:1.2;transition:fill .12s ease,stroke .12s ease}
.p2s-td .td-cj-letter{font-size:10px;font-weight:800;letter-spacing:.06em;fill:var(--td-soft);text-anchor:middle;transition:fill .12s ease}
.p2s-td .td-cj-lamp{fill:var(--td-well);stroke:var(--td-rule);stroke-width:1;transition:fill .12s ease,stroke .12s ease}
.p2s-td .td-cj-hit{fill:transparent}

/* playing: solid illuminated amber capsule, glowing lamp, 4-beat base bar */
.p2s-td .td-cj-block.is-playing .td-cj-plate,
.p2s-td .td-cj-block.is-selected .td-cj-plate{stroke:var(--td-time)}
.p2s-td .td-cj-block.is-playing .td-cj-plate{fill:var(--td-time)}
.p2s-td .td-cj-block.is-playing .td-cj-letter{fill:var(--s-gauge,#0C0F14)}
.p2s-td .td-cj-block.is-selected .td-cj-letter{fill:var(--td-time)}
.p2s-td .td-cj-block.is-playing .td-cj-lamp{fill:var(--td-time);stroke:var(--td-time);filter:drop-shadow(0 0 2.5px var(--td-time))}
.p2s-td .td-cj-block.is-selected .td-cj-lamp{fill:var(--td-time);stroke:var(--td-time);opacity:.6}
.p2s-td .td-cj-block.is-playing .td-cj-spur,
.p2s-td .td-cj-block.is-selected .td-cj-spur{stroke:var(--td-time);opacity:.85}
.p2s-td .td-cj-beat{fill:var(--td-well);stroke:none;height:2px;opacity:.5;transition:fill .05s linear,opacity .05s linear}
.p2s-td .td-cj-beat.is-passed{fill:var(--td-time);opacity:.4}
.p2s-td .td-cj-beat.is-now{fill:var(--td-time);opacity:1}

/* queued: dashed amber pre-lined turnout + NEXT tag */
.p2s-td .td-cj-block.is-queued .td-cj-plate{stroke:var(--td-time);stroke-dasharray:4 3}
.p2s-td .td-cj-block.is-queued .td-cj-letter{fill:var(--td-time);opacity:.95}
.p2s-td .td-cj-route{fill:none;stroke:var(--td-time);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:6 4;opacity:0;transition:opacity .14s ease}
.p2s-td .td-cj-route-group.is-set .td-cj-route{opacity:.95;animation:p2s-td-flow 1.9s linear infinite}
.p2s-td .td-cj-tag{font-size:6px;font-weight:800;letter-spacing:.12em;text-anchor:middle;fill:var(--td-time);opacity:0}
.p2s-td .td-cj-route-group.is-set .td-cj-tag{opacity:1}
.p2s-td .td-cj-tag-plate{fill:var(--s-gauge,#0C0F14);stroke:none;opacity:0}
.p2s-td .td-cj-route-group.is-set .td-cj-tag-plate{opacity:1}

/* editing: hollow coral/ivory double-ring frame */
.p2s-td .td-cj-ring{fill:none;stroke-width:1.1;opacity:0;transition:opacity .14s ease}
.p2s-td .td-cj-ring-outer{stroke:var(--td-sound)}
.p2s-td .td-cj-ring-inner{stroke:var(--td-ink)}
.p2s-td .td-cj-block.is-editing .td-cj-ring-outer{opacity:.9}
.p2s-td .td-cj-block.is-editing .td-cj-ring-inner{opacity:.55}
.p2s-td .td-cj-block.is-editing .td-cj-letter{fill:var(--td-ink)}
.p2s-td .td-cj-block.is-editing .td-cj-plate{stroke:var(--td-sound)}
.p2s-td .td-cj-edit-tag{font-size:5.5px;font-weight:800;letter-spacing:.12em;text-anchor:middle;fill:var(--td-sound);opacity:0}
.p2s-td .td-cj-block.is-editing .td-cj-edit-tag,
.p2s-td .td-cj-block.is-editing .td-cj-edit-plate{opacity:1}
.p2s-td .td-cj-edit-plate{fill:var(--s-gauge,#0C0F14);stroke:none;opacity:0}

/* fill siding along the bottom */
.p2s-td .td-cj-fill{fill:none;stroke:var(--td-rule);stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round;opacity:.32;transition:opacity .14s ease,stroke .14s ease}
.p2s-td .td-cj-fill-group.is-set .td-cj-fill{stroke:var(--td-sound);opacity:1}
.p2s-td .td-cj-fill-lamp{fill:var(--td-well);stroke:var(--td-rule);stroke-width:1}
.p2s-td .td-cj-fill-group.is-set .td-cj-fill-lamp{fill:var(--td-sound);stroke:var(--td-sound)}
.p2s-td .td-cj-fill-label{font-size:6px;font-weight:800;letter-spacing:.14em;fill:var(--td-soft);opacity:.5}
.p2s-td .td-cj-fill-group.is-set .td-cj-fill-label{fill:var(--td-sound);opacity:1}

/* right-hand compact tabular readout */
.p2s-td .td-cj-status{font-family:var(--td-mono);font-variant-numeric:tabular-nums;font-size:10px;font-weight:700;letter-spacing:.04em;fill:var(--td-ink)}
.p2s-td-cj[data-playing="false"] .td-cj-status{fill:var(--td-soft)}
.p2s-td-cj[data-queued]:not([data-queued=""]) .td-cj-status{fill:var(--td-time)}
.p2s-td .td-cj-status-2{font-family:var(--td-mono);font-size:7px;font-weight:700;letter-spacing:.1em;fill:var(--td-soft);opacity:.85}
.p2s-td-cj[data-editing-split="true"] .td-cj-status-2{fill:var(--td-sound);opacity:1}

/* interaction: role=button groups, never a <button>, never in the Tab order */
.p2s-td .td-cj-block.td-interactive{cursor:pointer}
.p2s-td .td-cj-block.td-interactive:focus{outline:none}
.p2s-td .td-cj-block.td-interactive:focus-visible .td-cj-hit{stroke:var(--td-mod);stroke-width:1.4;stroke-dasharray:3 3}

/* ---- music in motion: trains carry sound, points ride control lines ---- */
.p2s-td.has-music .td-cable-pulse{animation:none;opacity:0}
.p2s-td.has-music .td-queued-route.is-set{animation:none}
.p2s-td.has-music .td-cj-route-group.is-set .td-cj-route{animation:none}
.p2s-td .td-cable-train{fill:none;stroke-linecap:butt;opacity:0;pointer-events:none}
.p2s-td .td-cable[data-role="time"] .td-cable-train{stroke:var(--td-time)}
.p2s-td .td-cable[data-role="sound"] .td-cable-train{stroke:var(--td-sound)}
.p2s-td .td-cable[data-role="mod"] .td-cable-train{stroke:var(--td-mod)}
.p2s-td .td-cable-bead{fill:var(--td-mod);stroke:var(--td-field);stroke-width:1.6;opacity:0;pointer-events:none}
.p2s-td .td-wagon{pointer-events:none}
.p2s-td .td-wagon-body{fill:var(--td-sound);stroke:var(--td-field);stroke-width:1}
.p2s-td .td-wagon-wheel{fill:var(--td-field);stroke:var(--td-sound);stroke-width:1}
.p2s-td .td-points{pointer-events:none}
.p2s-td .td-points-halo{stroke:var(--td-field);stroke-width:8;stroke-linecap:round}
.p2s-td .td-points-blade{stroke:var(--td-time);stroke-width:4;stroke-linecap:round}
.p2s-td .td-points-lock{fill:var(--td-time);stroke:var(--td-field);stroke-width:1.2}
.p2s-td .td-cj-points{fill:var(--td-time);stroke:var(--s-gauge,#0C0F14);stroke-width:1}
.p2s-td-cj .td-wagon-body{stroke-width:.5}

@media (prefers-reduced-motion: reduce){
  .p2s-td .td-cable-pulse{animation:none!important;opacity:0!important}
  .p2s-td .td-cable.is-lit .td-cable-line{stroke-width:2.4}
  .p2s-td .td-queued-route.is-set{animation:none!important}
  .p2s-td .td-cj-route-group.is-set .td-cj-route{animation:none!important}
  .p2s-td *{transition:none!important}
}
`;

function ensureStyles(doc) {
  if (!doc) return;
  let tag = doc.getElementById(STYLE_ID);
  if (!tag) {
    tag = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
    tag.id = STYLE_ID;
    tag.textContent = TRACK_DIAGRAM_CSS;
    (doc.head || doc.documentElement).appendChild(tag);
  }
  styleRefs++;
}

function releaseStyles(doc) {
  styleRefs = Math.max(0, styleRefs - 1);
  if (styleRefs === 0) doc?.getElementById(STYLE_ID)?.remove();
}

/* ========================================================================== *
 * 6b. Music in motion — sound trains, control points and rolling stock
 * ========================================================================== */

/*
 * The diagrams show which parts are connected; with the optional `music`
 * field they also show what the music is doing. Everything here is pure and
 * clock-injected (`now` in milliseconds) so it runs under plain Node tests.
 *
 *   sound / time lines  a train leaves on each note and runs one hop per
 *                       cable, Sequencer → … → Out. Louder is longer and
 *                       heavier; a closing filter makes the next leg's train
 *                       short and faint. No signal on a port, no train.
 *   control lines       a single point rides the line at the signal's value:
 *                       an LFO swings it to and fro at its own rate, an
 *                       envelope pushes it forward and lets it fall back.
 *   pattern yard        each struck pad sends its own wagon down the playing
 *                       block — length from the pad's length, height from its
 *                       brightness — and the queued block's points travel
 *                       across beat 4 and lock on the bar line.
 *
 * Without `music` none of this exists and the diagrams are unchanged.
 */

export const MUSIC_PAD_COUNT = 8;

const finiteOrNull = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const unit01 = v => {
  const n = finiteOrNull(v);
  return n === null ? null : Math.min(1, Math.max(0, n));
};
const plainObject = v => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Sanitise the live `music` field. Returns `null` when there is no usable
 * object at all (so the diagram behaves exactly as before), otherwise a fully
 * populated, clamped record in which every field is safe to read.
 */
export function normalizeMusic(raw) {
  if (!plainObject(raw)) return null;
  const bpmRaw = finiteOrNull(raw.bpm);
  const bpm = bpmRaw !== null && bpmRaw >= 20 && bpmRaw <= 400 ? bpmRaw : null;
  const step = Number.isInteger(raw.step) && raw.step >= 0 && raw.step <= 15 ? raw.step : -1;
  const bar = Number.isInteger(raw.bar) && raw.bar >= 0 ? raw.bar : null;
  const level = unit01(raw.level);
  const isOut = k => TRACK_PORTS[k]?.dir === 'out';
  const signals = {};
  if (plainObject(raw.signals)) {
    for (const [k, v] of Object.entries(raw.signals)) {
      const n = unit01(v);
      if (isOut(k) && n !== null) signals[k] = n;
    }
  }
  const swing = {};
  if (plainObject(raw.swing)) {
    for (const [k, v] of Object.entries(raw.swing)) {
      const n = finiteOrNull(v);
      if (isOut(k) && n !== null) swing[k] = Math.min(1, Math.max(-1, n));
    }
  }
  const hits = [];
  if (Array.isArray(raw.hits)) {
    for (const h of raw.hits) {
      if (Number.isInteger(h) && h >= 0 && h < MUSIC_PAD_COUNT && !hits.includes(h)) hits.push(h);
    }
  }
  const padsRaw = Array.isArray(raw.pads) ? raw.pads : [];
  const pads = Array.from({ length: MUSIC_PAD_COUNT }, (_, i) => {
    const p = padsRaw[i];
    if (!plainObject(p)) return null;
    return {
      name: typeof p.name === 'string' ? p.name.slice(0, 40) : '',
      bright: unit01(p.bright) ?? 0.5,
      length: unit01(p.length) ?? 0.5,
    };
  });
  return { bpm, step, bar, level, signals, swing, hits, pads };
}

/** Milliseconds in one sixteenth-note step. */
const stepMsAt = bpm => 60000 / (Number.isFinite(bpm) && bpm > 0 ? bpm : 120) / 4;
/** Exponential approach factor for a frame of `dt` ms with time constant `tau`. */
const approach = (dt, tau) => 1 - Math.exp(-Math.max(0, dt) / tau);
const settleTo = (cur, target, k) => {
  const next = cur + (target - cur) * k;
  return Math.abs(target - next) < 0.002 ? target : next;
};

/**
 * Interpolates musical time between ~15 Hz updates: remembers when the current
 * step was first seen so a frame can ask for "step 13 and 40 percent".
 */
function createStepClock() {
  let step = -1, at = 0, dur = stepMsAt(null);
  return {
    ingest(next, bpm, now) {
      dur = stepMsAt(bpm);
      if (!(next >= 0)) { step = -1; return false; }
      if (next === step) return false;
      step = next;
      at = now;
      return true;
    },
    position(now) {
      return step < 0 ? -1 : step + Math.min(0.999, Math.max(0, (now - at) / dur));
    },
    get step() { return step; },
    get stepMs() { return dur; },
  };
}

/** Largest value seen in a short window — a steady reading for reduced motion. */
function heldPeak(samples, v, now, windowMs = 1200) {
  samples.push({ t: now, v });
  while (samples.length && now - samples[0].t > windowMs) samples.shift();
  return samples.reduce((m, s) => Math.max(m, s.v), 0);
}

export const TRAIN_POOL = 4;
const GATE_ON = 0.35;
const GATE_RISE = 0.25;
const TRAIN_MIN = 0.06;

/** Hops from the Sequencer along live cables; used to stagger each train. */
function hopsFromSequencer(cables) {
  const live = cables.filter(c => c && !c.muted && !c.temp);
  const depth = new Map([['seq', 0]]);
  let frontier = ['seq'];
  while (frontier.length) {
    const next = [];
    for (const mod of frontier) {
      for (const c of live) {
        if (c.fromMod !== mod || depth.has(c.toMod)) continue;
        depth.set(c.toMod, depth.get(mod) + 1);
        next.push(c.toMod);
      }
    }
    frontier = next;
  }
  return depth;
}
const fallbackHops = mod => (MODULE_BY_ID.get(mod)?.bus === 'audio' ? (COLUMN[mod] ?? 0) + 1 : 0);

/**
 * Pure motion model for the patch diagram.
 *
 *   ingest({ cables, playing, music }, now)  cables are computePatchLayout().cables
 *   frame(now) -> { present, playing, active, cables: Map(id -> line) }
 *
 * Each line is { kind: 'train'|'control'|'none', role, weight 0..1,
 * trains: [{ head 0..1, amp 0..1 }], bead: { pos 0..1, opacity, value } | null }.
 * `active` is false once everything has settled — the caller stops its loop.
 */
export function createPatchMotion({ reducedMotion = false } = {}) {
  let reduced = !!reducedMotion;
  const clock = createStepClock();
  const lines = new Map();
  let present = false, playing = false, lastGate = 0, spentStep = false, lastFrame = null;

  const lineFor = id => {
    let l = lines.get(id);
    if (!l) {
      l = {
        id, kind: 'none', role: 'sound', from: null, depth: 0, signal: 0, trains: [],
        weight: 0, weightTarget: 0, pos: 0.5, posTarget: 0.5, opacity: 0, opacityTarget: 0,
        value: 0, bipolar: false, samples: [],
      };
      lines.set(id, l);
    }
    return l;
  };

  function ingest({ cables = [], playing: isPlaying = false, music = null } = {}, now = 0) {
    const m = normalizeMusic(music);
    present = !!m;
    playing = present && !!isPlaying;
    if (!m) {
      lines.clear();
      lastGate = 0;
      clock.ingest(-1, null, now);
      return;
    }
    const list = Array.isArray(cables) ? cables : [];
    const hops = hopsFromSequencer(list);
    const seen = new Set();
    for (const c of list) {
      if (!c || typeof c.id !== 'string') continue;
      seen.add(c.id);
      const l = lineFor(c.id);
      const classes = Array.isArray(c.classes) ? c.classes : [];
      // A cut, proposed, bypassed or pushed-back line carries no signal.
      const carries = !c.muted && !c.temp && !c.bypassed && !classes.includes('is-receded');
      l.kind = !carries ? 'none' : c.role === 'mod' ? 'control' : 'train';
      l.role = c.role;
      l.from = c.from;
      l.depth = hops.get(c.fromMod) ?? fallbackHops(c.fromMod);
      if (l.kind === 'none' || !playing) {
        l.samples.length = 0;
        l.weightTarget = 0;
        l.opacityTarget = 0;
        l.signal = 0;
        // Once stopped nothing new departs; trains already running finish.
        l.trains = l.kind === 'none' ? [] : l.trains.filter(t => t.start <= now);
        continue;
      }
      if (l.kind === 'train') {
        l.signal = m.signals[c.from] ?? 0;
        l.weightTarget = reduced ? heldPeak(l.samples, l.signal, now) : l.signal;
      } else {
        const sw = m.swing[c.from];
        const sg = m.signals[c.from];
        const has = sw !== undefined || sg !== undefined;
        l.bipolar = sw !== undefined;
        const value = !has ? 0 : l.bipolar ? sw : sg;
        l.value = value;
        l.opacityTarget = has ? 1 : 0;
        if (reduced) {
          l.posTarget = 0.5;
          l.weightTarget = has ? heldPeak(l.samples, Math.abs(value), now) : 0;
        } else {
          if (has) l.posTarget = l.bipolar ? (value + 1) / 2 : value;
          l.weightTarget = Math.abs(value);
        }
      }
    }
    for (const id of [...lines.keys()]) if (!seen.has(id)) lines.delete(id);

    if (!playing) {
      clock.ingest(-1, m.bpm, now);
      lastGate = 0;
      return;
    }

    /* A note leaves the Sequencer: on a new step with the gate open, or on a
     * fresh rise of the gate between steps. Without a gate reading every step
     * counts, but each line still needs its own signal to carry a train. */
    const stepped = clock.ingest(m.step, m.bpm, now);
    if (stepped) spentStep = false;
    const gate = m.signals['seq.gate'];
    const note = m.step >= 0 && (gate === undefined
      ? stepped
      : gate >= GATE_ON && (stepped || gate - lastGate >= GATE_RISE));
    lastGate = gate ?? 0;
    if (note && !spentStep && !reduced) {
      spentStep = true;
      const hop = Math.min(600, Math.max(160, clock.stepMs * 2));
      for (const l of lines.values()) {
        if (l.kind !== 'train' || l.signal < TRAIN_MIN) continue;
        l.trains.push({ start: now + l.depth * hop, dur: hop, amp: l.signal });
        if (l.trains.length > TRAIN_POOL) l.trains.splice(0, l.trains.length - TRAIN_POOL);
      }
    }
  }

  function frame(now = 0) {
    const dt = lastFrame === null ? 16 : Math.min(120, Math.max(0, now - lastFrame));
    lastFrame = now;
    const k = reduced ? 1 : approach(dt, 70);
    const kFade = reduced ? 1 : approach(dt, 90);
    let active = false;
    const out = new Map();
    for (const l of lines.values()) {
      l.trains = l.trains.filter(t => now - t.start < t.dur);
      if (l.trains.length) active = true;
      const trains = l.trains
        .filter(t => now >= t.start)
        .map(t => ({ head: (now - t.start) / t.dur, amp: t.amp }));
      l.weight = settleTo(l.weight, l.weightTarget, k);
      l.pos = settleTo(l.pos, l.posTarget, k);
      l.opacity = settleTo(l.opacity, l.opacityTarget, kFade);
      if (l.weight !== l.weightTarget || l.pos !== l.posTarget || l.opacity !== l.opacityTarget) active = true;
      out.set(l.id, {
        kind: l.kind,
        role: l.role,
        trains,
        weight: l.weight,
        bead: l.kind === 'control' ? { pos: l.pos, opacity: l.opacity, value: l.value } : null,
      });
    }
    return { present, playing, active: present && active, cables: out };
  }

  return {
    ingest,
    frame,
    setReducedMotion(v) { reduced = !!v; for (const l of lines.values()) { l.trains = []; l.samples.length = 0; } },
    get reducedMotion() { return reduced; },
  };
}

export const WAGON_CAP = 24;
const WAGON_DEDUPE_MS = 110;
const WAGON_FADE_MS = 220;

/**
 * Pure motion model shared by the pattern yard and the compact strip.
 *
 *   ingest({ playing, current, queued, music }, now)
 *   frame(now) -> { present, playing, active, wagons, points, progress, position }
 *
 * wagons:   [{ pad, row, x 0..1 | null (reduced: parked at `slot`), slot,
 *              bright, length, opacity }]
 * points:   { from, to, phase 0..1 } — the switch blade travels from the
 *           playing block to the queued one across beat 4 (steps 13–16).
 * progress: smooth 0..1 through the bar, or null to keep the step reading.
 */
export function createJunctionMotion({ reducedMotion = false } = {}) {
  let reduced = !!reducedMotion;
  const clock = createStepClock();
  let wagons = [];
  const lastHit = new Map();
  let present = false, playing = false, current = 0, queued = null;

  function ingest({ playing: isPlaying = false, current: cur, queued: q, music = null } = {}, now = 0) {
    const m = normalizeMusic(music);
    present = !!m;
    if (!m) {
      wagons = [];
      lastHit.clear();
      playing = false;
      clock.ingest(-1, null, now);
      return;
    }
    playing = !!isPlaying;
    current = Number.isInteger(cur) ? clamp(cur, 0, 3) : 0;
    queued = Number.isInteger(q) && clamp(q, 0, 3) !== current ? clamp(q, 0, 3) : null;
    clock.ingest(playing ? m.step : -1, m.bpm, now);
    if (!playing) {
      // Stopping: wagons stop where they are and fade out.
      for (const w of wagons) if (w.fadeFrom === null) w.fadeFrom = now;
      return;
    }
    const beatMs = Math.min(1200, Math.max(300, clock.stepMs * 4));
    for (const pad of m.hits) {
      const last = lastHit.get(pad);
      if (last !== undefined && now - last < WAGON_DEDUPE_MS) continue;   // same strike, next update
      lastHit.set(pad, now);
      const info = m.pads[pad] || { bright: 0.5, length: 0.5 };
      wagons.push({ pad, row: current, born: now, dur: beatMs, bright: info.bright, length: info.length, fadeFrom: null });
    }
    if (wagons.length > WAGON_CAP) wagons.splice(0, wagons.length - WAGON_CAP);
  }

  function frame(now = 0) {
    wagons = wagons.filter(w => (w.fadeFrom !== null
      ? !reduced && now - w.fadeFrom < WAGON_FADE_MS
      : now - w.born < w.dur));
    const outWagons = wagons.map(w => {
      const travelled = Math.min(1, Math.max(0, ((w.fadeFrom ?? now) - w.born) / w.dur));
      const fade = w.fadeFrom !== null ? Math.max(0, 1 - (now - w.fadeFrom) / WAGON_FADE_MS) : 1;
      return {
        pad: w.pad,
        row: w.row,
        x: reduced ? null : travelled,
        slot: w.pad / (MUSIC_PAD_COUNT - 1),
        bright: w.bright,
        length: w.length,
        opacity: reduced ? 1 : fade * (1 - 0.3 * travelled),
      };
    });
    const position = present && playing ? clock.position(now) : -1;
    let phase = 1;
    if (queued !== null) {
      phase = position < 0 ? 0
        : reduced ? (position >= 12 ? 1 : 0)
        : Math.min(1, Math.max(0, (position - 12) / 4));
    }
    return {
      present,
      playing,
      active: present && ((playing && position >= 0 && !reduced) || wagons.length > 0),
      wagons: outWagons,
      points: present ? { from: current, to: queued ?? current, phase } : null,
      progress: position >= 0 && !reduced ? Math.min(1, position / 16) : null,
      position,
    };
  }

  return {
    ingest,
    frame,
    setReducedMotion(v) { reduced = !!v; },
    get reducedMotion() { return reduced; },
  };
}

/* -- DOM plumbing shared by the three components ---------------------------- */

const nowIn = doc => {
  const perf = doc?.defaultView?.performance || globalThis.performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
};

/** One requestAnimationFrame loop per diagram; sleeps when idle or hidden. */
function createFrameLoop(doc, tick) {
  const win = doc?.defaultView || null;
  const raf = typeof win?.requestAnimationFrame === 'function' ? win.requestAnimationFrame.bind(win) : null;
  const caf = typeof win?.cancelAnimationFrame === 'function' ? win.cancelAnimationFrame.bind(win) : null;
  let id = 0;
  let dead = false;
  const hidden = () => doc?.visibilityState === 'hidden';
  const run = () => {
    id = 0;
    if (dead || hidden()) return;
    if (tick(nowIn(doc))) id = raf(run);
  };
  const stop = () => { if (id && caf) caf(id); id = 0; };
  const kick = () => { if (!dead && !id && raf && !hidden()) id = raf(run); };
  const onVisibility = () => (hidden() ? stop() : kick());
  doc?.addEventListener?.('visibilitychange', onVisibility);
  return {
    kick,
    stop,
    get running() { return id !== 0; },
    destroy() {
      dead = true;
      stop();
      doc?.removeEventListener?.('visibilitychange', onVisibility);
    },
  };
}

/** prefers-reduced-motion, overridable with `options.reducedMotion`. */
function watchReducedMotion(doc, options, onChange) {
  if (typeof options.reducedMotion === 'boolean') return { value: options.reducedMotion, release() {} };
  const mq = doc?.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)') || null;
  const state = { value: !!mq?.matches, release() {} };
  if (mq?.addEventListener) {
    const listener = e => { state.value = !!e.matches; onChange(state.value); };
    mq.addEventListener('change', listener);
    state.release = () => mq.removeEventListener('change', listener);
  }
  return state;
}

/** Cached path length, recomputed only when the path data changes. */
function pathLength(entry, pathEl) {
  const d = pathEl.getAttribute('d') || '';
  if (entry.lenD !== d) {
    entry.lenD = d;
    try { entry.len = d ? pathEl.getTotalLength() : 0; } catch (_) { entry.len = 0; }
  }
  return entry.len || 0;
}

const yAtX = (pathFn, x) => {
  // Entry turnouts are horizontal-then-45deg; read the route's height at x.
  const parts = pathFn.split(/\s+/);
  const pts = [];
  for (let i = 0; i < parts.length; i += 3) pts.push({ x: Number(parts[i + 1]), y: Number(parts[i + 2]) });
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x) && b.x !== a.x) {
      return a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);
    }
  }
  return pts[pts.length - 1]?.y ?? 0;
};

/* ========================================================================== *
 * 7. SVG helpers
 * ========================================================================== */

const NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, ...kids) {
  if (typeof document === 'undefined') throw new Error('track-diagram: no DOM available');
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'text') node.textContent = String(v);
    else if (k === 'class') node.setAttribute('class', v);
    else node.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid != null) node.append(kid);
  return node;
}

const setClass = (node, classes) => {
  const next = classes.filter(Boolean).join(' ');
  if (node.getAttribute('class') !== next) node.setAttribute('class', next);
};
const setAttr = (node, name, value) => {
  const v = value == null ? null : String(value);
  if (v === null) node.removeAttribute(name);
  else if (node.getAttribute(name) !== v) node.setAttribute(name, v);
};
const setText = (node, value) => {
  const v = value == null ? '' : String(value);
  if (node.textContent !== v) node.textContent = v;
};

/** Uniform-fit wrapper so 45 degree geometry stays at 45 degrees at any size. */
function fitTransform(vw, vh, naturalW, naturalH) {
  const k = Math.min(vw / naturalW, vh / naturalH);
  const tx = (vw - naturalW * k) / 2;
  const ty = (vh - naturalH * k) / 2;
  return `translate(${fx(tx)} ${fx(ty)}) scale(${Math.round(k * 10000) / 10000})`;
}

function emptyHost(container) {
  if (!container || typeof container.append !== 'function') {
    throw new Error('track-diagram: a container element is required');
  }
  container.replaceChildren?.();
}

/* ========================================================================== *
 * 8. Patch track diagram component
 * ========================================================================== */

export function createPatchTrackDiagram(container, options = {}) {
  emptyHost(container);
  const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
  ensureStyles(doc);

  const vw = num(options.viewBoxWidth, BOARD.width);
  const vh = num(options.viewBoxHeight, BOARD.height);
  const showLegend = options.showLegend !== false;

  const svg = svgEl('svg', {
    class: 'p2s-td p2s-td-patch',
    viewBox: `0 0 ${fx(vw)} ${fx(vh)}`,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': 'Signal diagram of the patch: control and clock bus above, main audio line below.',
    focusable: 'false',
  });
  svg.setAttribute('style', 'width:100%;height:100%');

  const title = svgEl('title', { text: 'Patch signal diagram' });
  const desc = svgEl('desc', { text: 'Modules as stations on two railway buses, with every cable routed as a signalled block.' });
  const root = svgEl('g', { transform: fitTransform(vw, vh, BOARD.width, BOARD.height) });
  svg.append(title, desc, root);

  const base = computePatchLayout({});

  /* --- recessed field + coordinate grid ----------------------------------- */
  const field = svgEl('g', { class: 'td-field-group', 'aria-hidden': 'true' });
  field.append(svgEl('rect', { class: 'td-field', x: 4, y: 4, width: BOARD.width - 8, height: BOARD.height - 8, rx: 3 }));
  field.append(svgEl('rect', { class: 'td-field-lip', x: 7.5, y: 7.5, width: BOARD.width - 15, height: BOARD.height - 15, rx: 2 }));
  for (let gx = BOARD.padX; gx <= BOARD.width - BOARD.padX; gx += 37) {
    field.append(svgEl('line', { class: 'td-grid-line', x1: gx, y1: 10, x2: gx, y2: BOARD.height - 10 }));
  }
  for (const bus of base.buses) {
    field.append(svgEl('line', { class: 'td-bus-rule', x1: bus.x1, y1: bus.y, x2: bus.x2, y2: bus.y }));
    field.append(svgEl('text', {
      class: 'td-bus-label', x: BOARD.padX - 12, y: bus.labelY, text: bus.label,
    }));
  }
  root.append(field);

  /* --- cables sit between the field and the stations ----------------------- */
  const cableLayer = svgEl('g', { class: 'td-cable-layer' });
  root.append(cableLayer);

  /* --- stations ------------------------------------------------------------ */
  const modLayer = svgEl('g', { class: 'td-mod-layer' });
  const modNodes = new Map();
  for (const m of base.modules) {
    const g = svgEl('g', { class: 'td-mod', 'data-mod': m.id, 'data-module': m.id, 'data-role': m.role, 'data-bus': m.bus });
    g.append(svgEl('rect', { class: 'td-mod-box', x: m.x, y: m.y, width: m.w, height: m.h, rx: 2.5 }));
    g.append(svgEl('rect', { class: 'td-mod-inner', x: m.x + 3, y: m.y + 3, width: m.w - 6, height: m.h - 6, rx: 1.5 }));
    // Aspect bar: the station's colour-light indicator along its inner edge.
    const barY = m.bus === 'control' ? m.y + m.h - 6.5 : m.y + 6.5;
    g.append(svgEl('line', { class: 'td-mod-aspect', x1: m.x + 9, y1: barY, x2: m.x + m.w - 9, y2: barY }));
    g.append(svgEl('text', { class: 'td-mod-code', x: m.x + 9, y: m.y + 12, text: m.code }));
    g.append(svgEl('text', { class: 'td-mod-short', x: m.x + 9, y: m.y + m.h / 2 + 2, text: m.short }));
    g.append(svgEl('text', { class: 'td-mod-name', x: m.x + m.w - 9, y: m.y + 12, text: m.name.toUpperCase(), 'text-anchor': 'end' }));

    // Jacks
    for (const p of m.ports) {
      const pg = svgEl('g', { class: 'td-port is-open', 'data-port': p.id, 'data-role': p.role, 'data-dir': p.dir });
      pg.append(svgEl('title', { text: `${p.label} (${p.dir === 'out' ? 'output' : 'input'})` }));
      pg.append(svgEl('circle', { cx: p.x, cy: p.y, r: 3.1 }));
      const capY = p.side === 'bottom' ? p.y + 9 : p.side === 'top' ? p.y - 6.5 : p.y + 9.5;
      const capX = p.side === 'left' ? p.x + 13 : p.side === 'right' ? p.x - 13 : p.x;
      pg.append(svgEl('text', { class: 'td-port-cap', x: capX, y: capY, text: p.short.toUpperCase() }));
      g.append(pg);
    }

    // Performer presence pill, hidden until highlighted.
    const actor = svgEl('g', { class: 'td-actor' });
    const pillW = 76, pillH = 15;
    const pillY = m.bus === 'control' ? m.y - pillH - 4 : m.y + m.h + 5;
    actor.append(svgEl('rect', { class: 'td-actor-pill', x: m.cx - pillW / 2, y: pillY, width: pillW, height: pillH, rx: 7.5 }));
    const actorText = svgEl('text', { class: 'td-actor-text', x: m.cx, y: pillY + pillH / 2 + 0.5, text: '' });
    actor.append(actorText);
    g.append(actor);

    modLayer.append(g);
    modNodes.set(m.id, { g, actor, actorText });
  }
  root.append(modLayer);

  /* --- legend -------------------------------------------------------------- */
  if (showLegend) {
    const legend = svgEl('g', { class: 'td-legend', 'aria-hidden': 'true' });
    let lx = BOARD.width - BOARD.padX - 12;
    for (const item of [...LEGEND].reverse()) {
      const textW = item.label.length * 4.9;
      lx -= textW;
      legend.append(svgEl('text', { class: 'td-legend-label', x: lx, y: BOARD.busBLabelY, text: item.label }));
      lx -= 20;
      legend.append(svgEl('line', { class: `td-legend-swatch ${item.state}`, x1: lx, y1: BOARD.busBLabelY, x2: lx + 15, y2: BOARD.busBLabelY }));
      lx -= 12;
    }
    root.append(legend);
  }

  /* --- live cable diffing -------------------------------------------------- */
  const cableNodes = new Map();

  function cableNode(cable) {
    let entry = cableNodes.get(cable.id);
    if (entry) return entry;
    const g = svgEl('g', { class: 'td-cable', 'data-cable': cable.id, 'data-role': cable.role });
    const titleEl = svgEl('title', { text: cable.title });
    const halo = svgEl('path', { class: 'td-cable-halo', d: cable.path });
    const line = svgEl('path', { class: 'td-cable-line', 'data-cable': cable.id, d: cable.path });
    const pulse = svgEl('path', { class: 'td-cable-pulse', d: cable.path });
    const cut = svgEl('line', { class: 'td-cable-cut', x1: 0, y1: 0, x2: 0, y2: 0 });
    g.append(titleEl, halo, line, pulse, cut);
    entry = { g, titleEl, halo, line, pulse, cut };
    cableNodes.set(cable.id, entry);
    cableLayer.append(g);
    return entry;
  }

  /* --- music in motion (only built once `music` arrives) ------------------- */
  const motion = createPatchMotion();
  const reducedPref = watchReducedMotion(doc, options, v => {
    motion.setReducedMotion(v);
    if (musicOn) { renderMotion(nowIn(doc)); loop.kick(); }
  });
  motion.setReducedMotion(reducedPref.value);
  let musicOn = false;
  const loop = createFrameLoop(doc, now => renderMotion(now));

  function motionNodes(entry) {
    if (!entry.trains) {
      const d = entry.line.getAttribute('d') || '';
      entry.trains = Array.from({ length: TRAIN_POOL }, () => svgEl('path', { class: 'td-cable-train', d }));
      entry.bead = svgEl('circle', { class: 'td-cable-bead', cx: 0, cy: 0, r: 4.4 });
      entry.g.append(...entry.trains, entry.bead);
    }
    return entry;
  }

  function dropMotionNodes(entry) {
    if (!entry.trains) return;
    for (const t of entry.trains) t.remove();
    entry.bead.remove();
    entry.trains = null;
    entry.bead = null;
    entry.line.style.strokeWidth = '';
  }

  function renderMotion(now) {
    if (!musicOn) return false;
    const model = motion.frame(now);
    for (const [id, entry] of cableNodes) {
      const m = model.cables.get(id);
      motionNodes(entry);
      const total = pathLength(entry, entry.line);
      const trains = m && m.kind === 'train' ? m.trains : [];
      for (let i = 0; i < entry.trains.length; i++) {
        const node = entry.trains[i];
        const t = trains[i];
        if (!t || total <= 0) {
          if (node.style.opacity !== '0') node.style.opacity = '0';
          continue;
        }
        // Louder is longer and heavier; a timing tick stays short.
        const len = Math.min(total * 0.5, m.role === 'time' ? 5 + 7 * t.amp : 7 + 36 * t.amp);
        node.style.strokeDasharray = `${fx(len)} ${fx(total + len + 2)}`;
        node.style.strokeDashoffset = fx(len - t.head * (total + len));
        node.style.strokeWidth = fx(2.2 + 3 * t.amp);
        node.style.opacity = fx(0.4 + 0.6 * t.amp);
      }
      const bead = m && m.kind === 'control' ? m.bead : null;
      if (bead && bead.opacity > 0.01 && total > 0) {
        let p = { x: 0, y: 0 };
        try { p = entry.line.getPointAtLength(bead.pos * total); } catch (_) { /* detached */ }
        setAttr(entry.bead, 'cx', fx(p.x));
        setAttr(entry.bead, 'cy', fx(p.y));
        entry.bead.style.opacity = fx(bead.opacity);
      } else if (entry.bead.style.opacity !== '0') {
        entry.bead.style.opacity = '0';
      }
      // A line's weight follows its signal: a drone stays heavy, a quiet line thins.
      const weight = m && m.kind !== 'none' ? m.weight : 0;
      entry.line.style.strokeWidth = weight > 0.01 ? fx(1.9 + (m.kind === 'control' ? 2.2 : 2.6) * weight) : '';
    }
    return model.active;
  }

  function updateMusic(layout, rawMusic) {
    const music = normalizeMusic(rawMusic);
    const now = nowIn(doc);
    if (!music) {
      if (!musicOn) return;
      musicOn = false;
      svg.classList.remove('has-music');
      motion.ingest({}, now);
      loop.stop();
      for (const entry of cableNodes.values()) dropMotionNodes(entry);
      return;
    }
    if (!musicOn) { musicOn = true; svg.classList.add('has-music'); }
    motion.ingest({ cables: layout.cables, playing: layout.playing, music }, now);
    if (renderMotion(now)) loop.kick();
  }

  let lastLayout = null;

  function update(state = {}) {
    const layout = computePatchLayout(state);
    lastLayout = layout;

    // Stations
    for (const m of layout.modules) {
      const node = modNodes.get(m.id);
      if (!node) continue;
      setClass(node.g, m.classes || [
        'td-mod',
        m.active ? 'is-active' : '',
        m.bypassed ? 'is-bypassed' : '',
        m.highlight ? 'is-highlit' : '',
      ]);
      setAttr(node.g, 'data-traced', m.traced ? 'true' : null);
      setText(node.actorText, m.highlight ? (m.highlight.label || m.name) : '');
      for (const p of m.ports) {
        const pg = node.g.querySelector(`[data-port="${p.id}"]`);
        if (pg) setClass(pg, ['td-port', p.state]);
      }
    }

    // Cables: create, update, retire.
    const live = new Set();
    for (const cable of layout.cables) {
      live.add(cable.id);
      const node = cableNode(cable);
      setAttr(node.g, 'data-role', cable.role);
      setClass(node.g, ['td-cable', ...cable.classes]);
      setText(node.titleEl, cable.title);
      setAttr(node.halo, 'd', cable.path);
      setAttr(node.line, 'd', cable.path);
      setAttr(node.pulse, 'd', cable.path);
      if (node.trains) for (const t of node.trains) setAttr(t, 'd', cable.path);
      // Perpendicular cut mark at the midpoint of a broken line.
      const m = cable.mid;
      if (m.horizontal) {
        setAttr(node.cut, 'x1', fx(m.x)); setAttr(node.cut, 'y1', fx(m.y - 4));
        setAttr(node.cut, 'x2', fx(m.x)); setAttr(node.cut, 'y2', fx(m.y + 4));
      } else {
        setAttr(node.cut, 'x1', fx(m.x - 4)); setAttr(node.cut, 'y1', fx(m.y));
        setAttr(node.cut, 'x2', fx(m.x + 4)); setAttr(node.cut, 'y2', fx(m.y));
      }
    }
    for (const [id, node] of cableNodes) {
      if (live.has(id)) continue;
      node.g.remove();
      cableNodes.delete(id);
    }

    setAttr(svg, 'aria-label',
      `Patch signal diagram: ${layout.stats.cableCount} cable${layout.stats.cableCount === 1 ? '' : 's'}, `
      + `${layout.playing ? 'line clear and running' : 'signals out'}.`);
    updateMusic(layout, state && typeof state === 'object' ? state.music : null);
    return layout;
  }

  update({});
  container.append(svg);

  return {
    svg,
    update,
    get layout() { return lastLayout; },
    /** True while the diagram's animation loop has a frame scheduled. */
    get animating() { return loop.running; },
    destroy() {
      loop.destroy();
      reducedPref.release();
      musicOn = false;
      svg.remove();
      cableNodes.clear();
      modNodes.clear();
      releaseStyles(doc);
    },
  };
}

/* ========================================================================== *
 * 9. Pattern junction (block signaling) component
 * ========================================================================== */

export function createPatternJunctionDiagram(container, options = {}) {
  emptyHost(container);
  const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
  ensureStyles(doc);

  const interactive = options.interactive === true;
  const onSelect = typeof options.onSelect === 'function' ? options.onSelect : null;

  const svg = svgEl('svg', {
    class: 'p2s-td p2s-td-junction',
    viewBox: `0 0 ${YARD.width} ${YARD.height}`,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': 'Pattern junction block diagram',
    focusable: 'false',
  });
  svg.setAttribute('style', 'width:100%;height:100%');
  const titleEl = svgEl('title', { text: 'Pattern junction block diagram' });
  const descEl = svgEl('desc', { text: 'Four parallel pattern blocks A to D between an entry and exit trunk, with a beat-4 fill siding.' });
  const root = svgEl('g');
  svg.append(titleEl, descEl, root);

  const base = computeJunctionLayout({});

  /* --- field --------------------------------------------------------------- */
  const field = svgEl('g', { class: 'td-field-group', 'aria-hidden': 'true' });
  field.append(svgEl('rect', { class: 'td-field', x: 4, y: 4, width: YARD.width - 8, height: YARD.height - 8, rx: 3 }));
  field.append(svgEl('rect', { class: 'td-field-lip', x: 7.5, y: 7.5, width: YARD.width - 15, height: YARD.height - 15, rx: 2 }));
  field.append(svgEl('text', { class: 'td-caption', x: 20, y: YARD.captionY, text: base.caption }));
  root.append(field);

  /* --- trunks -------------------------------------------------------------- */
  const trunks = svgEl('g', { class: 'td-trunk-group', 'aria-hidden': 'true' });
  trunks.append(svgEl('line', { class: 'td-trunk', x1: base.trunk.entry.x1, y1: base.trunk.entry.y, x2: base.trunk.entry.x2, y2: base.trunk.entry.y }));
  trunks.append(svgEl('line', { class: 'td-trunk', x1: base.trunk.exit.x1, y1: base.trunk.exit.y, x2: base.trunk.exit.x2, y2: base.trunk.exit.y }));
  for (let tx = base.trunk.entry.x1 + 6; tx < base.trunk.entry.x2 - 2; tx += 11) {
    trunks.append(svgEl('line', { class: 'td-trunk-tie', x1: tx, y1: base.trunk.entry.y - 4, x2: tx, y2: base.trunk.entry.y + 4 }));
  }
  for (let tx = base.trunk.exit.x1 + 6; tx < base.trunk.exit.x2 - 2; tx += 11) {
    trunks.append(svgEl('line', { class: 'td-trunk-tie', x1: tx, y1: base.trunk.exit.y - 4, x2: tx, y2: base.trunk.exit.y + 4 }));
  }
  root.append(trunks);

  /* --- fill siding --------------------------------------------------------- */
  const fillGroup = svgEl('g', { class: 'td-fill-group' });
  fillGroup.append(svgEl('title', { text: 'Beat-4 fill siding' }));
  fillGroup.append(svgEl('path', { class: 'td-fill', d: base.fillSiding.path }));
  fillGroup.append(svgEl('circle', { class: 'td-fill-lamp', cx: base.fillSiding.lamp.x, cy: base.fillSiding.lamp.y, r: 4 }));
  fillGroup.append(svgEl('rect', {
    class: 'td-tag-plate', x: base.fillSiding.lamp.x + 8,
    y: base.fillSiding.y - 9, width: base.fillSiding.label.length * TAG_CHAR_W + 12, height: 18, rx: 1.5,
  }));
  fillGroup.append(svgEl('text', { class: 'td-fill-label', x: base.fillSiding.lamp.x + 14, y: base.fillSiding.y, text: base.fillSiding.label }));
  root.append(fillGroup);

  /* --- queued pre-lined route ---------------------------------------------- */
  const queuedGroup = svgEl('g', { class: 'td-queued-route-group' });
  const queuedPath = svgEl('path', { class: 'td-queued-route', d: '' });
  const queuedTag = svgEl('text', { class: 'td-queued-tag', x: 20, y: YARD.trunkY - 14, text: 'NEXT BAR' });
  queuedGroup.append(queuedPath, queuedTag);
  root.append(queuedGroup);

  /* --- blocks -------------------------------------------------------------- */
  const blockNodes = base.blocks.map(b => {
    const g = svgEl('g', {
      class: 'td-block',
      'data-block': b.letter,
      'data-idx': String(b.idx),
    });
    const blockTitle = svgEl('title', { text: `Pattern ${b.letter}` });
    g.append(blockTitle);
    g.append(svgEl('path', { class: 'td-blade td-blade-in', d: b.entryPath }));
    g.append(svgEl('path', { class: 'td-blade td-blade-out', d: b.exitPath }));
    g.append(svgEl('line', { class: 'td-rail', x1: b.rail.x1, y1: b.y, x2: b.rail.x2, y2: b.y }));
    const occ = svgEl('line', { class: 'td-occupancy', x1: YARD.occX1, y1: b.y, x2: YARD.occX1, y2: b.y });
    g.append(occ);
    g.append(svgEl('circle', { class: 'td-lamp-ring', cx: b.lamp.x, cy: b.y, r: 4.6 }));
    g.append(svgEl('circle', { class: 'td-lamp-core', cx: b.lamp.x, cy: b.y, r: 2.3 }));
    g.append(svgEl('circle', { class: 'td-edit-marker', cx: b.marker?.x ?? YARD.markerX, cy: b.y, r: 5.5 }));
    g.append(svgEl('rect', { class: 'td-plaque', x: b.plaque.x, y: b.plaque.y, width: b.plaque.w, height: b.plaque.h, rx: 2 }));
    g.append(svgEl('text', { class: 'td-plaque-letter', x: b.plaque.cx, y: b.plaque.cy + 0.5, text: b.letter }));
    const plate = svgEl('rect', {
      class: 'td-tag-plate', x: b.tagBox.x, y: b.tagBox.y, width: b.tagBox.w, height: b.tagBox.h, rx: 1.5,
    });
    g.append(plate);
    const tag = svgEl('text', { class: 'td-tag', x: b.tagBox.textX, y: b.y, text: b.tag });
    g.append(tag);

    if (interactive) {
      g.setAttribute('class', 'td-block td-interactive');
      g.setAttribute('role', 'button');
      g.setAttribute('tabindex', '0');
      g.setAttribute('aria-label', `Select pattern ${b.letter}`);
      // A transparent hit strip keeps the whole block row clickable without
      // introducing a <button> element (Stage View must stay watch-only).
      g.append(svgEl('rect', { class: 'td-block-hit', x: YARD.railX1 - 12, y: b.y - 14, width: YARD.railX2 - YARD.railX1 + 24, height: 28, rx: 4 }));
      const fire = () => onSelect?.(b.idx);
      g.addEventListener('click', fire);
      g.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); fire(); }
      });
    }

    root.append(g);
    return { g, occ, tag, plate, blockTitle, idx: b.idx, letter: b.letter };
  });

  /* --- performer presence pill on the active junction ----------------------- */
  const actorGroup = svgEl('g', { class: 'td-actor' });
  const actorPill = svgEl('rect', { class: 'td-actor-pill', x: 0, y: 0, width: 70, height: 15, rx: 7.5 });
  const actorText = svgEl('text', { class: 'td-actor-text', x: 0, y: 0, text: '' });
  actorGroup.append(actorPill, actorText);
  root.append(actorGroup);

  /* --- 16-beat milepost occupancy band -------------------------------------- */
  const beatGroup = svgEl('g', { class: 'td-beat-group', 'aria-hidden': 'true' });
  beatGroup.append(svgEl('line', { class: 'td-beat-rule', x1: 20, y1: YARD.beatY - 11, x2: YARD.width - 20, y2: YARD.beatY - 11 }));
  beatGroup.append(svgEl('text', { class: 'td-beat-label', x: 20, y: YARD.beatY, text: base.beats.label }));
  const beatNodes = base.beats.cells.map(cell => {
    const rect = svgEl('rect', {
      class: 'td-beat',
      x: cell.x + 1.2,
      y: YARD.beatY - YARD.beatTick,
      width: Math.max(1, cell.w - 2.4),
      height: YARD.beatTick * 2,
      rx: 1.2,
    });
    beatGroup.append(rect);
    return rect;
  });
  for (const mp of base.beats.mileposts) {
    beatGroup.append(svgEl('text', {
      class: 'td-beat-num',
      x: mp.x + (YARD.beatX2 - YARD.beatX1) / 32,
      y: mp.labelY,
      text: String(mp.beat),
    }));
  }
  root.append(beatGroup);

  /* --- rolling stock and travelling points (built once `music` arrives) ---- */
  const motion = createJunctionMotion();
  const reducedPref = watchReducedMotion(doc, options, v => {
    motion.setReducedMotion(v);
    if (musicOn) { renderMotion(nowIn(doc)); loop.kick(); }
  });
  motion.setReducedMotion(reducedPref.value);
  let musicOn = false;
  let motionLayer = null, wagonLayer = null, points = null;
  let wagonPool = [];
  const loop = createFrameLoop(doc, now => renderMotion(now));
  // The switch blade pivots at the throat; its tip reads each route's height here.
  const TIP_X = YARD.throatX + 50;
  const routeTipY = base.blocks.map(b => yAtX(b.entryPath, TIP_X));

  function buildMotionLayer() {
    motionLayer = svgEl('g', { class: 'td-motion', 'aria-hidden': 'true' });
    wagonLayer = svgEl('g', { class: 'td-wagons' });
    const g = svgEl('g', { class: 'td-points' });
    const y = routeTipY[0];
    points = {
      g,
      halo: svgEl('line', { class: 'td-points-halo', x1: YARD.throatX, y1: YARD.trunkY, x2: TIP_X, y2: y }),
      blade: svgEl('line', { class: 'td-points-blade', x1: YARD.throatX, y1: YARD.trunkY, x2: TIP_X, y2: y }),
      lock: svgEl('rect', { class: 'td-points-lock', x: TIP_X - 4, y: y - 4, width: 8, height: 8, rx: 1 }),
    };
    g.append(points.halo, points.blade, points.lock);
    motionLayer.append(g, wagonLayer);
    root.insertBefore(motionLayer, actorGroup);
  }

  function wagonNode(i) {
    if (!wagonPool[i]) {
      const g = svgEl('g', { class: 'td-wagon' });
      const body = svgEl('rect', { class: 'td-wagon-body', x: 0, y: 0, width: 1, height: 1, rx: 1.5 });
      const w1 = svgEl('circle', { class: 'td-wagon-wheel', cx: 0, cy: 0, r: 2.2 });
      const w2 = svgEl('circle', { class: 'td-wagon-wheel', cx: 0, cy: 0, r: 2.2 });
      g.append(body, w1, w2);
      wagonLayer.append(g);
      wagonPool[i] = { g, body, w1, w2 };
    }
    return wagonPool[i];
  }

  function renderMotion(now) {
    if (!musicOn) return false;
    const model = motion.frame(now);
    const span = YARD.railX2 - YARD.occX1;
    model.wagons.forEach((w, i) => {
      const n = wagonNode(i);
      // Each pad is its own wagon: long sounds are long wagons, bright ones tall.
      const width = 10 + 26 * w.length;
      const height = 5 + 9 * w.bright;
      const along = w.x === null ? w.slot : w.x;
      const left = YARD.occX1 + along * (span - width);
      const railY = YARD.rowY[w.row] ?? YARD.rowY[0];
      setAttr(n.body, 'x', fx(left));
      setAttr(n.body, 'y', fx(railY - 3 - height));
      setAttr(n.body, 'width', fx(width));
      setAttr(n.body, 'height', fx(height));
      setAttr(n.w1, 'cx', fx(left + 4));
      setAttr(n.w2, 'cx', fx(left + width - 4));
      setAttr(n.w1, 'cy', fx(railY - 2.5));
      setAttr(n.w2, 'cy', fx(railY - 2.5));
      setAttr(n.g, 'data-pad', String(w.pad));
      n.g.style.display = '';
      n.g.style.opacity = fx(w.opacity);
    });
    for (let i = model.wagons.length; i < wagonPool.length; i++) wagonPool[i].g.style.display = 'none';

    if (model.points) {
      const { from, to, phase } = model.points;
      const y = routeTipY[from] + (routeTipY[to] - routeTipY[from]) * phase;
      setAttr(points.halo, 'y2', fx(y));
      setAttr(points.blade, 'y2', fx(y));
      setAttr(points.lock, 'y', fx(y - 4));
      // The lock bar only shows once the blade is home.
      points.lock.style.display = phase >= 1 ? '' : 'none';
      setAttr(points.g, 'data-phase', fx(phase));
    }

    if (model.progress !== null && lastLayout?.playing) {
      const node = blockNodes[lastLayout.current];
      if (node) setAttr(node.occ, 'x2', fx(YARD.occX1 + (YARD.occX2 - YARD.occX1) * model.progress));
    }
    return model.active;
  }

  function updateMusic(layout, rawMusic) {
    const music = normalizeMusic(rawMusic);
    const now = nowIn(doc);
    if (!music) {
      if (!musicOn) return;
      musicOn = false;
      svg.classList.remove('has-music');
      motion.ingest({}, now);
      loop.stop();
      motionLayer?.remove();
      motionLayer = wagonLayer = points = null;
      wagonPool = [];
      return;
    }
    if (!musicOn) { musicOn = true; svg.classList.add('has-music'); buildMotionLayer(); }
    motion.ingest({ playing: layout.playing, current: layout.current, queued: layout.queued, music }, now);
    if (renderMotion(now)) loop.kick();
  }

  let lastLayout = null;

  function update(state = {}) {
    const layout = computeJunctionLayout(state);
    lastLayout = layout;

    for (const node of blockNodes) {
      const b = layout.blocks[node.idx];
      setClass(node.g, [
        'td-block',
        interactive ? 'td-interactive' : '',
        `is-${b.state}`,
      ]);
      setText(node.tag, b.tag);
      setAttr(node.plate, 'width', fx(b.tagBox.w));
      setText(node.blockTitle, `Pattern ${b.letter} — ${b.tag.toLowerCase()}`);
      const occEnd = YARD.occX1 + (b.occupancy ? b.occupancy.w : 0);
      setAttr(node.occ, 'x2', fx(occEnd));
      if (interactive) setAttr(node.g, 'aria-label', `Pattern ${b.letter}, ${b.tag.toLowerCase()}. Select pattern ${b.letter}.`);
    }

    setAttr(queuedPath, 'd', layout.queuedRoute ? layout.queuedRoute.path : '');
    setClass(queuedPath, ['td-queued-route', layout.queuedRoute ? 'is-set' : '']);
    setClass(queuedGroup, ['td-queued-route-group', layout.queuedRoute ? 'is-set' : '']);
    setText(queuedTag, layout.queuedRoute ? `NEXT BAR · ${layout.queuedRoute.letter}` : '');

    setClass(fillGroup, ['td-fill-group', layout.fillSiding.active ? 'is-set' : '']);

    for (let i = 0; i < beatNodes.length; i++) {
      const cell = layout.beats.cells[i];
      setClass(beatNodes[i], [
        'td-beat',
        cell.milepost ? 'is-milepost' : '',
        cell.passed ? 'is-passed' : '',
        cell.fill ? 'is-fill' : '',
        cell.now ? 'is-now' : '',
      ]);
    }

    if (layout.actor) {
      const w = Math.max(44, layout.actor.label.length * 5.6 + 16);
      setAttr(actorPill, 'x', fx(layout.actor.x - w / 2));
      setAttr(actorPill, 'y', fx(layout.actor.y - 7.5));
      setAttr(actorPill, 'width', fx(w));
      setAttr(actorText, 'x', fx(layout.actor.x));
      setAttr(actorText, 'y', fx(layout.actor.y + 0.5));
      setText(actorText, layout.actor.label.toUpperCase());
      setClass(actorGroup, ['td-actor', 'is-set']);
      setAttr(actorGroup, 'style', 'opacity:1');
    } else {
      setText(actorText, '');
      setClass(actorGroup, ['td-actor']);
      setAttr(actorGroup, 'style', 'opacity:0');
    }

    const cur = layout.patterns[layout.current];
    setAttr(svg, 'aria-label',
      `Pattern junction: block ${cur} ${layout.playing ? 'playing' : 'selected'}`
      + (layout.queuedRoute ? `, block ${layout.queuedRoute.letter} pre-lined for the next bar` : '')
      + (layout.fill ? ', fill siding set' : '') + '.');
    updateMusic(layout, state && typeof state === 'object' ? state.music : null);
    return layout;
  }

  update({});
  container.append(svg);

  return {
    svg,
    update,
    get layout() { return lastLayout; },
    /** True while the diagram's animation loop has a frame scheduled. */
    get animating() { return loop.running; },
    destroy() {
      loop.destroy();
      reducedPref.release();
      musicOn = false;
      wagonPool = [];
      svg.remove();
      releaseStyles(doc);
    },
  };
}

/* ========================================================================== *
 * 10. Compact block-signal junction strip component
 * ========================================================================== */

/**
 * Build the playable 420 x 40 mimic strip for the main app's Pattern column.
 *
 * options: { interactive?: true, onCue?: (idx) => void, onEdit?: (idx) => void }
 *
 * Every block is a `<g role="button" tabindex="-1">` — there is deliberately
 * not one `<button>` element in here, and nothing is reachable by Tab, so the
 * strict Tab-order end-to-end tests are untouched.
 */
export function createCompactJunctionStrip(container, options = {}) {
  emptyHost(container);
  const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
  ensureStyles(doc);

  const onCue = typeof options.onCue === 'function' ? options.onCue : null;
  const onEdit = typeof options.onEdit === 'function' ? options.onEdit : null;
  // Explicit `interactive` always wins; otherwise the strip is playable exactly
  // when somebody handed it something to call, so the watch-only Stage mirror
  // never grows a pointer affordance it cannot honour.
  const interactive = options.interactive === false ? false
    : options.interactive === true || !!onCue || !!onEdit;

  const base = computeCompactJunctionLayout({});

  const svg = svgEl('svg', {
    class: 'p2s-td p2s-td-cj',
    viewBox: base.viewBox,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': base.aria,
    focusable: 'false',
  });
  svg.setAttribute('style', 'width:100%;height:100%');
  const titleEl = svgEl('title', { text: 'Pattern junction strip' });
  const root = svgEl('g');
  svg.append(titleEl, root);

  /* --- continuous steel main rail + readout divider ------------------------ */
  const railGroup = svgEl('g', { class: 'td-cj-rail-group', 'aria-hidden': 'true' });
  railGroup.append(svgEl('line', {
    class: 'td-cj-rail', x1: base.rail.x1, y1: base.rail.y, x2: base.rail.x2, y2: base.rail.y,
  }));
  railGroup.append(svgEl('line', {
    class: 'td-cj-divider', x1: base.divider.x, y1: base.divider.y1, x2: base.divider.x, y2: base.divider.y2,
  }));
  root.append(railGroup);

  /* --- fill siding --------------------------------------------------------- */
  const fillGroup = svgEl('g', { class: 'td-cj-fill-group' });
  fillGroup.append(svgEl('path', { class: 'td-cj-fill', d: base.fillSiding.path }));
  fillGroup.append(svgEl('circle', {
    class: 'td-cj-fill-lamp', cx: base.fillSiding.lamp.x, cy: base.fillSiding.lamp.y, r: base.fillSiding.lamp.r,
  }));
  fillGroup.append(svgEl('rect', {
    class: 'td-cj-tag-plate', x: base.fillSiding.plate.x, y: base.fillSiding.plate.y,
    width: base.fillSiding.plate.w, height: base.fillSiding.plate.h, style: 'opacity:1',
  }));
  fillGroup.append(svgEl('text', {
    class: 'td-cj-fill-label', x: base.fillSiding.labelAt.x, y: base.fillSiding.labelAt.y,
    text: base.fillSiding.label,
  }));
  root.append(fillGroup);

  /* --- dashed pre-lined route into the queued block ------------------------ */
  const routeGroup = svgEl('g', { class: 'td-cj-route-group' });
  const routePath = svgEl('path', { class: 'td-cj-route', d: '' });
  const routePlate = svgEl('rect', { class: 'td-cj-tag-plate', x: 0, y: 0, width: CJ.tagW, height: CJ.tagH });
  const routeTag = svgEl('text', { class: 'td-cj-tag', x: 0, y: 0, text: 'NEXT' });
  routeGroup.append(routePath, routePlate, routeTag);
  root.append(routeGroup);

  /* --- the four block stations --------------------------------------------- */
  const blockNodes = base.blocks.map(b => {
    const g = svgEl('g', {
      class: 'td-cj-block',
      'data-pat': String(b.idx),
      'data-block': b.letter,
      role: 'button',
      tabindex: '-1',
      'aria-label': b.aria,
    });
    g.append(svgEl('title', { text: `Pattern ${b.letter}` }));
    g.append(svgEl('path', { class: 'td-cj-spur td-cj-spur-up', d: b.spurUp }));
    g.append(svgEl('path', { class: 'td-cj-spur td-cj-spur-down', d: b.spurDown }));
    g.append(svgEl('rect', {
      class: 'td-cj-ring td-cj-ring-outer', x: b.cx - 29, y: 10, width: 58, height: 22, rx: 6,
    }));
    g.append(svgEl('rect', {
      class: 'td-cj-ring td-cj-ring-inner', x: b.cx - 25.5, y: 13, width: 51, height: 16, rx: 4.5,
    }));
    g.append(svgEl('rect', {
      class: 'td-cj-plate', x: b.plate.x, y: b.plate.y, width: b.plate.w, height: b.plate.h, rx: b.plate.rx,
    }));
    g.append(svgEl('circle', { class: 'td-cj-lamp', cx: b.lamp.x, cy: b.lamp.y, r: b.lamp.r }));
    g.append(svgEl('text', { class: 'td-cj-letter', x: b.letterAt.x, y: b.letterAt.y, text: b.letter }));

    const beats = b.beatCells.map(cell => {
      const rect = svgEl('rect', {
        class: 'td-cj-beat', x: cell.x, y: cell.y, width: cell.w, height: 2, rx: 1,
      });
      g.append(rect);
      return rect;
    });

    const editPlate = svgEl('rect', {
      class: 'td-cj-edit-plate', x: b.cx - CJ.tagW / 2, y: 36 - CJ.tagH / 2, width: CJ.tagW, height: CJ.tagH,
    });
    const editTag = svgEl('text', { class: 'td-cj-edit-tag', x: b.cx, y: 36, text: 'EDIT' });
    g.append(editPlate, editTag);

    if (interactive) {
      g.setAttribute('class', 'td-cj-block td-interactive');
      g.append(svgEl('rect', {
        class: 'td-cj-hit', x: b.hit.x, y: b.hit.y, width: b.hit.w, height: b.hit.h, rx: b.hit.rx,
      }));
      const fire = e => {
        if (e && e.shiftKey && onEdit) onEdit(b.idx);
        else if (onCue) onCue(b.idx);
      };
      g.addEventListener('click', fire);
      g.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); fire(e); }
      });
    }

    root.append(g);
    return { g, beats, idx: b.idx, letter: b.letter };
  });

  /* --- right-hand compact tabular readout ---------------------------------- */
  const status1 = svgEl('text', { class: 'td-cj-status', x: base.status.x, y: base.status.y1, text: '' });
  const status2 = svgEl('text', { class: 'td-cj-status-2', x: base.status.x, y: base.status.y2, text: '' });
  root.append(status1, status2);

  /* --- rolling stock and travelling points (built once `music` arrives) ---- */
  const motion = createJunctionMotion();
  const reducedPref = watchReducedMotion(doc, options, v => {
    motion.setReducedMotion(v);
    if (musicOn) { renderMotion(nowIn(doc)); loop.kick(); }
  });
  motion.setReducedMotion(reducedPref.value);
  let musicOn = false;
  let motionLayer = null, pointsMark = null;
  let wagonPool = [];
  const routeLen = {};
  const loop = createFrameLoop(doc, now => renderMotion(now));

  function buildMotionLayer() {
    motionLayer = svgEl('g', { class: 'td-motion', 'aria-hidden': 'true' });
    pointsMark = svgEl('rect', { class: 'td-cj-points', x: 0, y: 0, width: 6, height: 6, rx: 1 });
    pointsMark.style.display = 'none';
    motionLayer.append(pointsMark);
    root.insertBefore(motionLayer, status1);
  }

  function wagonNode(i) {
    if (!wagonPool[i]) {
      const body = svgEl('rect', { class: 'td-wagon td-wagon-body', x: 0, y: 0, width: 1, height: 1, rx: 0.8 });
      motionLayer.append(body);
      wagonPool[i] = body;
    }
    return wagonPool[i];
  }

  function renderMotion(now) {
    if (!musicOn) return false;
    const model = motion.frame(now);
    model.wagons.forEach((w, i) => {
      const body = wagonNode(i);
      // Small wagons riding above the playing block, out to the next one.
      const width = 3 + 9 * w.length;
      const height = 2 + 5 * w.bright;
      const along = w.x === null ? w.slot : w.x;
      const left = cjCx(w.row) - CJ.plateW / 2 + along * (CJ.step - width);
      const bottom = CJ.railY - CJ.plateH / 2 - 0.8;
      setAttr(body, 'x', fx(left));
      setAttr(body, 'y', fx(bottom - height));
      setAttr(body, 'width', fx(width));
      setAttr(body, 'height', fx(height));
      setAttr(body, 'data-pad', String(w.pad));
      body.style.display = '';
      body.style.opacity = fx(w.opacity);
    });
    for (let i = model.wagons.length; i < wagonPool.length; i++) wagonPool[i].style.display = 'none';

    const pts = model.points;
    if (pts && pts.from !== pts.to && routePath.getAttribute('d')) {
      const total = pathLength(routeLen, routePath);
      let p = { x: 0, y: 0 };
      try { p = routePath.getPointAtLength(pts.phase * total); } catch (_) { /* detached */ }
      setAttr(pointsMark, 'x', fx(p.x - 3));
      setAttr(pointsMark, 'y', fx(p.y - 3));
      setAttr(pointsMark, 'data-phase', fx(pts.phase));
      pointsMark.style.display = '';
    } else {
      pointsMark.style.display = 'none';
    }
    return model.active;
  }

  function updateMusic(layout, rawMusic) {
    const music = normalizeMusic(rawMusic);
    const now = nowIn(doc);
    if (!music) {
      if (!musicOn) return;
      musicOn = false;
      svg.classList.remove('has-music');
      motion.ingest({}, now);
      loop.stop();
      motionLayer?.remove();
      motionLayer = pointsMark = null;
      wagonPool = [];
      return;
    }
    if (!musicOn) { musicOn = true; svg.classList.add('has-music'); buildMotionLayer(); }
    motion.ingest({ playing: layout.playing, current: layout.current, queued: layout.queued, music }, now);
    if (renderMotion(now)) loop.kick();
  }

  let lastLayout = null;

  function update(state = {}) {
    const layout = computeCompactJunctionLayout(state);
    lastLayout = layout;

    for (const node of blockNodes) {
      const b = layout.blocks[node.idx];
      setClass(node.g, ['td-cj-block', interactive ? 'td-interactive' : '', `is-${b.state}`]);
      setAttr(node.g, 'aria-label', b.aria);
      for (let i = 0; i < node.beats.length; i++) {
        const cell = b.beatCells[i];
        setClass(node.beats[i], ['td-cj-beat', cell.passed ? 'is-passed' : '', cell.now ? 'is-now' : '']);
      }
    }

    const route = layout.queuedRoute;
    setAttr(routePath, 'd', route ? route.path : '');
    setClass(routeGroup, ['td-cj-route-group', route ? 'is-set' : '']);
    if (route) {
      setAttr(routePlate, 'x', fx(route.tag.plate.x));
      setAttr(routePlate, 'y', fx(route.tag.plate.y));
      setAttr(routeTag, 'x', fx(route.tag.x));
      setAttr(routeTag, 'y', fx(route.tag.y));
      setText(routeTag, route.tag.text);
    } else {
      setText(routeTag, '');
    }

    setClass(fillGroup, ['td-cj-fill-group', layout.fillSiding.active ? 'is-set' : '']);

    setText(status1, layout.status.line1);
    setText(status2, layout.status.line2);

    setAttr(svg, 'data-playing', layout.playing ? 'true' : 'false');
    setAttr(svg, 'data-mode', layout.mode);
    setAttr(svg, 'data-current', layout.patterns[layout.current]);
    setAttr(svg, 'data-queued', layout.queued === null ? '' : layout.patterns[layout.queued]);
    setAttr(svg, 'data-editing', layout.patterns[layout.editing]);
    setAttr(svg, 'data-editing-split', layout.editingSeparate ? 'true' : 'false');
    setAttr(svg, 'data-fill', layout.fill ? 'true' : 'false');
    setAttr(svg, 'data-state', layout.status.text);
    setAttr(svg, 'aria-label', layout.aria);
    updateMusic(layout, state && typeof state === 'object' ? state.music : null);
    return layout;
  }

  update({});
  container.append(svg);

  return {
    svg,
    update,
    get layout() { return lastLayout; },
    /** True while the diagram's animation loop has a frame scheduled. */
    get animating() { return loop.running; },
    destroy() {
      loop.destroy();
      reducedPref.release();
      musicOn = false;
      wagonPool = [];
      svg.remove();
      blockNodes.length = 0;
      releaseStyles(doc);
    },
  };
}

/* Diagnostics for tests and the classroom manuals. */
export const TRACK_GEOMETRY = Object.freeze({ BOARD, YARD, CJ, CONTROL_CY, AUDIO_CY, colX, COLUMN });
