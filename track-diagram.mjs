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

const idSet = v => new Set(
  (Array.isArray(v) ? v : v == null || v === false ? [] : [v]).filter(x => typeof x === 'string'),
);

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
  const traced = idSet(s.traced);
  const receded = idSet(s.receded);
  const highlights = normalizeHighlights(s.highlights?.modules ?? s.highlights);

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

  /* --- stations ------------------------------------------------------------ */
  const ports = {};
  const modules = TRACK_MODULES.map(m => {
    const x = colX(COLUMN[m.id]);
    const y = m.bus === 'control' ? BOARD.controlTop : BOARD.audioTop;
    const highlight = highlights.get(m.id) || null;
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
        w: Math.round(TAG_WORDS[blockState].length * 5.6 + 12),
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
    label: '16 BEATS · OCCUPANCY',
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
 * 6. Scoped stylesheet (injected once, ref-counted)
 * ========================================================================== */

const STYLE_ID = 'p2s-track-diagram-styles';
let styleRefs = 0;

const CSS = `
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
.p2s-td .td-bus-label{font-size:8px;font-weight:700;letter-spacing:.18em;fill:var(--td-soft);opacity:.85}

/* ---- stations ---- */
.p2s-td .td-mod-box{fill:var(--td-well);stroke:var(--td-rule);stroke-width:1.25}
.p2s-td .td-mod-inner{fill:none;stroke:var(--td-hair);stroke-width:.75;opacity:.8}
.p2s-td .td-mod-code{font-size:8px;font-weight:700;letter-spacing:.14em;fill:var(--td-soft);font-family:var(--td-mono)}
.p2s-td .td-mod-short{font-size:15px;font-weight:800;letter-spacing:.06em;fill:var(--td-ink)}
.p2s-td .td-mod-name{font-size:8px;font-weight:600;letter-spacing:.1em;fill:var(--td-soft);opacity:.9}
.p2s-td .td-mod-aspect{stroke-width:2.5;stroke-linecap:round;opacity:.28}
.p2s-td .td-mod[data-role="time"] .td-mod-aspect{stroke:var(--td-time)}
.p2s-td .td-mod[data-role="mod"] .td-mod-aspect{stroke:var(--td-mod)}
.p2s-td .td-mod[data-role="sound"] .td-mod-aspect{stroke:var(--td-sound)}
.p2s-td .td-mod.is-active .td-mod-aspect{opacity:1}
.p2s-td .td-mod.is-active .td-mod-box{stroke:var(--td-rule);stroke-width:1.5}
.p2s-td .td-mod.is-bypassed{opacity:.42}
.p2s-td .td-mod.is-bypassed .td-mod-aspect{opacity:.2;stroke-dasharray:3 4}
.p2s-td .td-mod.is-receded{opacity:.3}

/* ---- performer presence ---- */
.p2s-td .td-actor{opacity:0;pointer-events:none;transition:opacity .14s ease}
.p2s-td .td-mod.is-highlit .td-actor{opacity:1}
.p2s-td .td-actor-pill{fill:var(--td-well);stroke:var(--td-mod);stroke-width:1.25}
.p2s-td .td-actor-text{font-size:8px;font-weight:800;letter-spacing:.08em;fill:var(--td-mod);text-anchor:middle}
.p2s-td .td-mod.is-highlit .td-mod-box{stroke:var(--td-mod);stroke-width:1.75}

/* ---- jacks: hollow socket vs illuminated plug ---- */
.p2s-td .td-port circle{fill:var(--s-gauge,#0C0F14);stroke:var(--td-rule);stroke-width:1.1;transition:fill .12s ease,stroke .12s ease}
.p2s-td .td-port.is-plugged circle{stroke-width:1.4}
.p2s-td .td-port.is-plugged[data-role="time"] circle{fill:var(--td-time);stroke:var(--td-time)}
.p2s-td .td-port.is-plugged[data-role="mod"] circle{fill:var(--td-mod);stroke:var(--td-mod)}
.p2s-td .td-port.is-plugged[data-role="sound"] circle{fill:var(--td-sound);stroke:var(--td-sound)}
.p2s-td .td-port-cap{font-size:6.5px;font-weight:700;letter-spacing:.06em;fill:var(--td-soft);opacity:.75;text-anchor:middle}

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
.p2s-td .td-legend-label{font-size:7px;font-weight:700;letter-spacing:.12em;fill:var(--td-soft);opacity:.85}
.p2s-td .td-legend-swatch{fill:none;stroke:var(--td-soft);stroke-width:1.6;stroke-linecap:round}
.p2s-td .td-legend-swatch.is-proposed{stroke-dasharray:7 5}
.p2s-td .td-legend-swatch.is-muted{stroke-dasharray:4 7;opacity:.5}
.p2s-td .td-legend-swatch.is-dim{opacity:.45}
.p2s-td .td-legend-swatch.is-lit{stroke:var(--td-time)}

/* ---- pattern junction yard ---- */
.p2s-td .td-caption{font-size:8px;font-weight:700;letter-spacing:.18em;fill:var(--td-soft);opacity:.85}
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
.p2s-td .td-plaque-letter{font-size:15px;font-weight:800;letter-spacing:.02em;fill:var(--td-ink);text-anchor:middle}
.p2s-td .td-block.is-playing .td-plaque{stroke:var(--td-time)}
.p2s-td .td-block.is-playing .td-plaque-letter{fill:var(--td-time)}
.p2s-td .td-block.is-queued .td-plaque{stroke:var(--td-time);stroke-dasharray:4 3}
.p2s-td .td-tag-plate{fill:var(--td-field);stroke:none}
.p2s-td .td-tag{font-size:7.5px;font-weight:800;letter-spacing:.14em;fill:var(--td-soft);opacity:.7}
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
.p2s-td .td-queued-tag{font-size:7.5px;font-weight:800;letter-spacing:.14em;fill:var(--td-time);opacity:0}
.p2s-td .td-queued-route-group.is-set .td-queued-tag{opacity:1}

/* fill siding */
.p2s-td .td-fill{fill:none;stroke:var(--td-rule);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;opacity:.4;transition:opacity .14s ease,stroke .14s ease}
.p2s-td .td-fill-group.is-set .td-fill{stroke:var(--td-sound);opacity:1}
.p2s-td .td-fill-label{font-size:7.5px;font-weight:800;letter-spacing:.14em;fill:var(--td-soft);opacity:.65}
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
.p2s-td .td-beat-num{font-size:7px;font-weight:700;fill:var(--td-soft);opacity:.75;text-anchor:middle;font-family:var(--td-mono)}
.p2s-td .td-beat-label{font-size:7px;font-weight:700;letter-spacing:.14em;fill:var(--td-soft);opacity:.7}

@media (prefers-reduced-motion: reduce){
  .p2s-td .td-cable-pulse{animation:none!important;opacity:0!important}
  .p2s-td .td-cable.is-lit .td-cable-line{stroke-width:2.4}
  .p2s-td .td-queued-route.is-set{animation:none!important}
  .p2s-td *{transition:none!important}
}
`;

function ensureStyles(doc) {
  if (!doc) return;
  let tag = doc.getElementById(STYLE_ID);
  if (!tag) {
    tag = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
    tag.id = STYLE_ID;
    tag.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(tag);
  }
  styleRefs++;
}

function releaseStyles(doc) {
  styleRefs = Math.max(0, styleRefs - 1);
  if (styleRefs === 0) doc?.getElementById(STYLE_ID)?.remove();
}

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

  let lastLayout = null;

  function update(state = {}) {
    const layout = computePatchLayout(state);
    lastLayout = layout;

    // Stations
    for (const m of layout.modules) {
      const node = modNodes.get(m.id);
      if (!node) continue;
      setClass(node.g, [
        'td-mod',
        m.active ? 'is-active' : '',
        m.bypassed ? 'is-bypassed' : '',
        m.highlight ? 'is-highlit' : '',
      ]);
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
    return layout;
  }

  update({});
  container.append(svg);

  return {
    svg,
    update,
    get layout() { return lastLayout; },
    destroy() {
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
    y: base.fillSiding.y - 9, width: base.fillSiding.label.length * 5.6 + 12, height: 18, rx: 1.5,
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
    return layout;
  }

  update({});
  container.append(svg);

  return {
    svg,
    update,
    get layout() { return lastLayout; },
    destroy() {
      svg.remove();
      releaseStyles(doc);
    },
  };
}

/* Diagnostics for tests and the classroom manuals. */
export const TRACK_GEOMETRY = Object.freeze({ BOARD, YARD, CONTROL_CY, AUDIO_CY, colX, COLUMN });
