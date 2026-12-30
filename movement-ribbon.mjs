/**
 * movement-ribbon.mjs — draw on the movements inside a caught sound.
 *
 * A caught sound carries one or more control lanes (filter sweep, resonance, etc.)
 * sampled in whole samples (0 <= at < len, sorted, first point at 0, hold-until-next).
 * One lane opens at full height for drawing, erasing, smoothing, or keyboard nudging;
 * the others sit as thin 44px strips that open on a tap.
 *
 * Plain ES module, no imports, no DOM at import time. Model functions are exported for Node.
 */

export const MAX_POINTS_PER_SEC = 60;
export const KEY_EDIT_DEBOUNCE_MS = 400;

const SMOOTH_WEIGHTS = [1, 4, 8, 12, 14, 12, 8, 4, 1];
const SMOOTH_SUM = 64;
const STYLE_ID = 'movement-ribbon-styles';

const isObj = v => !!v && typeof v === 'object';
const finite = (v, fb = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function isLogLane(lane) {
  return !!lane && lane.curve === 'log' && finite(lane.lo, 0) > 0 && finite(lane.hi, 0) > finite(lane.lo, 0);
}

/** Map a lane value to 0..1 height. Log lanes map equal ratios to equal heights. */
export function valueToNorm(v, lane) {
  if (!isObj(lane)) return 0;
  const lo = finite(lane.lo, 0), hi = finite(lane.hi, 1);
  if (!(hi > lo)) return 0;
  const cv = clamp(finite(v, lo), lo, hi);
  if (isLogLane(lane)) return clamp(Math.log(cv / lo) / Math.log(hi / lo), 0, 1);
  return clamp((cv - lo) / (hi - lo), 0, 1);
}

/** Map 0..1 height back to a lane value in [lo, hi]. */
export function normToValue(u, lane) {
  if (!isObj(lane)) return 0;
  const lo = finite(lane.lo, 0), hi = finite(lane.hi, 1);
  if (!(hi > lo)) return lo;
  const cu = clamp(finite(u, 0), 0, 1);
  if (isLogLane(lane)) return clamp(lo * Math.pow(hi / lo, cu), lo, hi);
  return clamp(lo + cu * (hi - lo), lo, hi);
}

/** Value held by a lane at sample `at` (step-hold: each point holds until the next). */
export function valueAt(lane, at) {
  if (!isObj(lane)) return 0;
  const pts = Array.isArray(lane.points) ? lane.points : [];
  if (!pts.length) return finite(lane.lo, 0);
  const s = finite(at, 0);
  if (s <= pts[0].at) return pts[0].v;
  let lo = 0, hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].at <= s) lo = mid; else hi = mid - 1;
  }
  return pts[lo].v;
}

/** Normalize a lane into a fresh object with valid sorted points starting at 0. */
export function normalizeLane(lane, len, fallbackIndex = 0) {
  const safeLen = Math.max(1, Math.round(finite(len, 1)));
  const src = isObj(lane) ? lane : {};
  let lo = finite(src.lo, 0), hi = finite(src.hi, 1);
  if (hi < lo) [lo, hi] = [hi, lo];
  const curve = src.curve === 'log' ? 'log' : 'lin';
  const key = typeof src.key === 'string' && src.key ? src.key : `lane-${fallbackIndex}`;
  const label = typeof src.label === 'string' && src.label ? src.label : key;

  const raw = Array.isArray(src.points) ? src.points : [];
  const clean = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (!isObj(p) || !Number.isFinite(p.at) || !Number.isFinite(p.v)) continue;
    clean.push({
      at: clamp(Math.round(p.at), 0, safeLen - 1),
      v: clamp(p.v, lo, hi),
      _order: i,
    });
  }
  clean.sort((a, b) => (a.at - b.at) || (a._order - b._order));

  const dedup = [];
  for (const p of clean) {
    if (dedup.length && dedup[dedup.length - 1].at === p.at) {
      dedup[dedup.length - 1].v = p.v;
    } else {
      dedup.push({ at: p.at, v: p.v });
    }
  }
  if (!dedup.length) {
    const mid = curve === 'log' && lo > 0 && hi > lo ? Math.sqrt(lo * hi) : (lo + hi) / 2;
    dedup.push({ at: 0, v: mid });
  } else if (dedup[0].at > 0) {
    dedup.unshift({ at: 0, v: dedup[0].v });
  }
  return { key, label, lo, hi, curve, points: dedup };
}

/** Deep-clone and normalize a Movement without mutating the caller's object. */
export function normalizeMovement(movement) {
  const src = isObj(movement) ? movement : {};
  const len = Math.max(1, Math.round(finite(src.len, 1)));
  const sr = finite(src.sr, 48000) > 0 ? finite(src.sr, 48000) : 48000;
  const rawLanes = Array.isArray(src.lanes) ? src.lanes : [];
  const lanes = rawLanes.map((l, i) => normalizeLane(l, len, i));
  return { len, sr, lanes };
}

function minSampleStep(sr) {
  return Math.max(1, Math.ceil(finite(sr, 48000) / MAX_POINTS_PER_SEC));
}

/** True when two normalized movements have identical metadata, lanes, and points. */
export function movementsEqual(a, b) {
  if (a === b) return true;
  if (!isObj(a) || !isObj(b)) return false;
  if (a.len !== b.len || a.sr !== b.sr) return false;
  const la = Array.isArray(a.lanes) ? a.lanes : [];
  const lb = Array.isArray(b.lanes) ? b.lanes : [];
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i++) {
    const x = la[i], y = lb[i];
    if (!isObj(x) || !isObj(y)) return false;
    if (x.key !== y.key || x.label !== y.label || x.lo !== y.lo || x.hi !== y.hi || x.curve !== y.curve) return false;
    const pa = Array.isArray(x.points) ? x.points : [];
    const pb = Array.isArray(y.points) ? y.points : [];
    if (pa.length !== pb.length) return false;
    for (let j = 0; j < pa.length; j++) {
      if (pa[j].at !== pb[j].at || pa[j].v !== pb[j].v) return false;
    }
  }
  return true;
}

/**
 * Decide how pointerdown should interact with any active stroke.
 * Returns 'start' | 'takeover' | 'ignore'.
 * A pen takes over from a touch stroke (palm-first on iPad); touch never takes over from pen.
 */
export function decidePointerDown(activeType, incoming) {
  if (!isObj(incoming)) return 'ignore';
  const type = incoming.pointerType || 'mouse';
  if (type === 'mouse' && incoming.button !== undefined && incoming.button !== 0) return 'ignore';
  if (activeType !== null) {
    if (activeType === 'touch' && type === 'pen') return 'takeover';
    return 'ignore';
  }
  if (type === 'touch' && ((finite(incoming.width, 0) >= 80 && finite(incoming.height, 0) >= 80) || incoming.isPrimary === false)) {
    return 'ignore';
  }
  return 'start';
}

/**
 * Debounce keyboard edits so rapid nudges coalesce into a single onEdit callback.
 * Flushes after `delay` ms of quiet, or immediately on flush(); cancel() drops any pending edit.
 */
export function createKeyEditBuffer(onCommit, {
  delay = KEY_EDIT_DEBOUNCE_MS,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = id => clearTimeout(id),
} = {}) {
  let baseline = null;
  let latest = null;
  let timer = null;

  function clear() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }
  function flush() {
    clear();
    if (baseline === null || latest === null) {
      baseline = null;
      latest = null;
      return false;
    }
    const baseSnap = baseline;
    const nextSnap = latest;
    baseline = null;
    latest = null;
    if (!movementsEqual(baseSnap, nextSnap)) {
      if (typeof onCommit === 'function') onCommit(normalizeMovement(nextSnap));
      return true;
    }
    return false;
  }
  return {
    record(before, after) {
      if (baseline === null) baseline = before;
      latest = after;
      clear();
      timer = setTimer(flush, delay);
    },
    flush,
    cancel() {
      clear();
      baseline = null;
      latest = null;
    },
    get pending() { return baseline !== null; },
  };
}

function cloneWithLanePoints(norm, laneIndex, newPoints) {
  return {
    len: norm.len,
    sr: norm.sr,
    lanes: norm.lanes.map((lane, i) => ({
      key: lane.key,
      label: lane.label,
      lo: lane.lo,
      hi: lane.hi,
      curve: lane.curve,
      points: i === laneIndex ? newPoints : lane.points.map(p => ({ at: p.at, v: p.v })),
    })),
  };
}

/**
 * Assemble edited points for [t0, t1], guaranteeing that every sample < t0 and > t1
 * keeps its exact original value and every original point outside [t0, t1] stays intact.
 */
function spliceRange(origLane, len, t0, t1, innerPoints) {
  const out = [];
  const pushPoint = (at, v, force = false) => {
    if (!out.length) {
      out.push({ at, v });
      return;
    }
    const prev = out[out.length - 1];
    if (prev.at === at) {
      prev.v = v;
      return;
    }
    if (!force && prev.v === v) return;
    out.push({ at, v });
  };

  for (const p of origLane.points) {
    if (p.at < t0) out.push({ at: p.at, v: p.v });
    else break;
  }

  for (const p of innerPoints) {
    pushPoint(p.at, p.v, out.length === 0);
  }

  let hasAfterBoundary = false;
  for (const p of origLane.points) {
    if (p.at === t1 + 1) { hasAfterBoundary = true; break; }
    if (p.at > t1 + 1) break;
  }

  if (t1 + 1 < len && !hasAfterBoundary) {
    const afterVal = valueAt(origLane, t1 + 1);
    pushPoint(t1 + 1, afterVal, false);
  }

  for (const p of origLane.points) {
    if (p.at > t1) out.push({ at: p.at, v: p.v });
  }

  if (!out.length || out[0].at !== 0) {
    out.unshift({ at: 0, v: valueAt(origLane, 0) });
  }
  return out;
}

/**
 * Apply a Draw stroke: array of chronological { at, v } samples.
 * Replaces only [min(at), max(at)], interpolates across gaps, and respects the 60 pts/s cap.
 */
export function applyDrawStroke(movement, laneIndex, rawSamples) {
  const norm = normalizeMovement(movement);
  if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= norm.lanes.length) return norm;
  const lane = norm.lanes[laneIndex];
  const samples = [];
  if (Array.isArray(rawSamples)) {
    for (const s of rawSamples) {
      if (!isObj(s) || !Number.isFinite(s.at) || !Number.isFinite(s.v)) continue;
      samples.push({
        at: clamp(Math.round(s.at), 0, norm.len - 1),
        u: valueToNorm(s.v, lane),
      });
    }
  }
  if (!samples.length) return norm;

  let t0 = samples[0].at, t1 = samples[0].at;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].at < t0) t0 = samples[i].at;
    if (samples[i].at > t1) t1 = samples[i].at;
  }

  const step = minSampleStep(norm.sr);
  if (t1 - t0 <= step) return norm;

  const count = Math.floor((t1 - t0) / step) + 1;
  const binsAt = new Array(count);
  const binsU = new Array(count);
  for (let k = 0; k < count; k++) binsAt[k] = t0 + k * step;

  // Rasterize segments in chronological order so later backtracking overwrites earlier passes.
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    if (i === 0) {
      const k = clamp(Math.round((a.at - t0) / step), 0, count - 1);
      binsU[k] = a.u;
      continue;
    }
    const prev = samples[i - 1];
    if (prev.at === a.at) {
      const k = clamp(Math.round((a.at - t0) / step), 0, count - 1);
      binsU[k] = a.u;
      continue;
    }
    const loS = Math.min(prev.at, a.at), hiS = Math.max(prev.at, a.at);
    const kStart = Math.max(0, Math.ceil((loS - t0) / step));
    const kEnd = Math.min(count - 1, Math.floor((hiS - t0) / step));
    if (kStart <= kEnd) {
      for (let k = kStart; k <= kEnd; k++) {
        const frac = (binsAt[k] - prev.at) / (a.at - prev.at);
        binsU[k] = prev.u + (a.u - prev.u) * frac;
      }
    } else {
      const k = clamp(Math.round((a.at - t0) / step), 0, count - 1);
      binsU[k] = a.u;
    }
  }

  // Ensure every bin has a value (fill any untouched bin from its nearest defined neighbor).
  let lastU = samples[0].u;
  for (let k = 0; k < count; k++) {
    if (binsU[k] !== undefined) lastU = binsU[k];
    else binsU[k] = lastU;
  }

  const inner = [];
  for (let k = 0; k < count; k++) {
    inner.push({ at: binsAt[k], v: normToValue(binsU[k], lane) });
  }
  return cloneWithLanePoints(norm, laneIndex, spliceRange(lane, norm.len, t0, t1, inner));
}

/**
 * Apply an Erase stroke over [startAt, endAt]: holds the value from just before
 * the erased stretch, and restores the original value immediately after endAt.
 */
export function applyEraseStroke(movement, laneIndex, startAt, endAt) {
  const norm = normalizeMovement(movement);
  if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= norm.lanes.length) return norm;
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) return norm;

  const lane = norm.lanes[laneIndex];
  const a = clamp(Math.round(startAt), 0, norm.len - 1);
  const b = clamp(Math.round(endAt), 0, norm.len - 1);
  const t0 = Math.min(a, b), t1 = Math.max(a, b);
  if (t1 - t0 <= minSampleStep(norm.sr)) return norm;

  const holdVal = t0 > 0 ? valueAt(lane, t0 - 1) : valueAt(lane, 0);
  const inner = t0 === 0 ? [{ at: 0, v: holdVal }] : [];
  return cloneWithLanePoints(norm, laneIndex, spliceRange(lane, norm.len, t0, t1, inner));
}

/**
 * Apply a Smooth stroke over [startAt, endAt]: rounds only what the stroke covers,
 * in normalized (perceptual/log-aware) space, at <= 60 points per second.
 */
export function applySmoothStroke(movement, laneIndex, startAt, endAt) {
  const norm = normalizeMovement(movement);
  if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= norm.lanes.length) return norm;
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) return norm;

  const lane = norm.lanes[laneIndex];
  const a = clamp(Math.round(startAt), 0, norm.len - 1);
  const b = clamp(Math.round(endAt), 0, norm.len - 1);
  const t0 = Math.min(a, b), t1 = Math.max(a, b);
  const step = minSampleStep(norm.sr);
  if (t1 - t0 <= step) return norm;

  const radius = Math.max(step * 2, Math.min(Math.round(norm.sr * 0.08), Math.round((t1 - t0) * 0.35)));
  const count = Math.floor((t1 - t0) / step) + 1;
  const inner = [];

  for (let k = 0; k < count; k++) {
    const s = t0 + k * step;
    let acc = 0;
    for (let j = -4; j <= 4; j++) {
      const sampleAt = clamp(Math.round(s + (j / 4) * radius), 0, norm.len - 1);
      acc += valueToNorm(valueAt(lane, sampleAt), lane) * SMOOTH_WEIGHTS[j + 4];
    }
    inner.push({ at: s, v: normToValue(acc / SMOOTH_SUM, lane) });
  }
  return cloneWithLanePoints(norm, laneIndex, spliceRange(lane, norm.len, t0, t1, inner));
}

/** Move a single point by keyboard (dAt in samples, dNorm in 0..1 lane height). */
export function movePoint(movement, laneIndex, pointIndex, { dAt = 0, dNorm = 0 } = {}) {
  const norm = normalizeMovement(movement);
  if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= norm.lanes.length) {
    return { movement: norm, index: 0 };
  }
  const lane = norm.lanes[laneIndex];
  const idx = clamp(Math.round(finite(pointIndex, 0)), 0, lane.points.length - 1);
  const pts = lane.points.map(p => ({ at: p.at, v: p.v }));
  const pt = pts[idx];

  if (idx > 0 && finite(dAt, 0) !== 0) {
    const minAt = pts[idx - 1].at + 1;
    const maxAt = idx + 1 < pts.length ? pts[idx + 1].at - 1 : norm.len - 1;
    if (minAt <= maxAt) {
      pt.at = clamp(Math.round(pt.at + dAt), minAt, maxAt);
    }
  }
  if (finite(dNorm, 0) !== 0) {
    pt.v = normToValue(clamp(valueToNorm(pt.v, lane) + dNorm, 0, 1), lane);
  }
  return { movement: cloneWithLanePoints(norm, laneIndex, pts), index: idx };
}

/** Delete a point by keyboard (point 0 cannot be deleted). */
export function deletePoint(movement, laneIndex, pointIndex) {
  const norm = normalizeMovement(movement);
  if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= norm.lanes.length) {
    return { movement: norm, index: 0 };
  }
  const lane = norm.lanes[laneIndex];
  const idx = clamp(Math.round(finite(pointIndex, 0)), 0, lane.points.length - 1);
  if (idx === 0 || lane.points.length <= 1) return { movement: norm, index: idx };
  const pts = lane.points.filter((_, i) => i !== idx).map(p => ({ at: p.at, v: p.v }));
  return { movement: cloneWithLanePoints(norm, laneIndex, pts), index: Math.max(0, idx - 1) };
}

/** Format a value cleanly according to the lane's range. */
export function formatValue(v, lane) {
  const val = finite(v, 0);
  const span = Math.abs(finite(lane?.hi, 1) - finite(lane?.lo, 0));
  if (span >= 100) return String(Math.round(val));
  if (span >= 10) return val.toFixed(1);
  return val.toFixed(2);
}

/** Slider aria-valuenow (0..100 integer height) for the selected point. */
export function pointAriaValueNow(movement, laneIndex, pointIndex) {
  const norm = normalizeMovement(movement);
  const lane = norm.lanes[laneIndex];
  if (!lane || !lane.points.length) return 0;
  const idx = clamp(Math.round(finite(pointIndex, 0)), 0, lane.points.length - 1);
  return Math.round(valueToNorm(lane.points[idx].v, lane) * 100);
}

/** Build a concise spoken announcement for a selected point's time and value. */
export function formatPointAnnouncement(movement, laneIndex, pointIndex, beats = null) {
  const norm = normalizeMovement(movement);
  const lane = norm.lanes[laneIndex];
  if (!lane || !lane.points.length) return '';
  const idx = clamp(Math.round(finite(pointIndex, 0)), 0, lane.points.length - 1);
  const pt = lane.points[idx];
  const sec = (pt.at / norm.sr).toFixed(2);
  let timeText = `${sec} seconds`;
  if (finite(beats, 0) > 0) {
    const beatPos = (pt.at / norm.len) * beats;
    const bar = Math.floor(beatPos / 4) + 1;
    const beatInBar = (beatPos % 4) + 1;
    const beatStr = Math.abs(beatInBar - Math.round(beatInBar)) < 0.05
      ? String(Math.round(beatInBar))
      : beatInBar.toFixed(1);
    timeText = `bar ${bar}, beat ${beatStr}, ${sec} seconds`;
  }
  return `${lane.label}, point ${idx + 1} of ${lane.points.length}, ${timeText}, value ${formatValue(pt.v, lane)}`;
}

/* ========================================================================== *
 * DOM & Canvas Ribbon UI (no DOM touched until createMovementRibbon is called)
 * ========================================================================== */

const RIBBON_CSS = `
.mr-root{
  display:flex;flex-direction:column;gap:8px;width:100%;max-width:100%;min-width:0;
  padding:10px;border-radius:var(--r-panel,10px);
  background:var(--s-plate,#1E2530);border:var(--w-frame,2px) solid var(--i-rule,#6E7A88);
  box-shadow:var(--plate-rule,none);
  color:var(--i-full,#F3EFE6);font-family:var(--font-ui,system-ui,sans-serif);
  box-sizing:border-box;
}
.mr-root *,.mr-root *::before,.mr-root *::after{box-sizing:border-box}
.mr-bar{
  display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;min-width:0;
}
.mr-meta{
  display:flex;align-items:baseline;gap:8px;min-width:0;flex:1 1 auto;
}
.mr-title{
  font-size:14px;font-weight:700;letter-spacing:.04em;color:var(--i-full,#F3EFE6);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.mr-scale{
  font:600 12px/1 var(--font-mono,ui-monospace,monospace);color:var(--i-soft,#A8B2BF);
  white-space:nowrap;
}
.mr-tools{
  display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;max-width:100%;
}
.mr-tool{
  min-height:44px;min-width:64px;padding:0 14px;
  border-radius:var(--r-key,7px);border:var(--w-frame,2px) solid var(--i-rule,#6E7A88);
  background:var(--s-stock,#28313F);color:var(--i-full,#F3EFE6);
  font:700 14px/1 var(--font-ui,system-ui,sans-serif);cursor:pointer;
  touch-action:manipulation;
}
.mr-tool[aria-pressed="true"]{
  border-color:var(--time,#F4C83B);color:var(--time,#F4C83B);
  background:var(--s-gauge,#14191E);
}
.mr-tool:focus-visible,.mr-strip:focus-visible,.mr-well:focus-visible{
  outline:2px solid var(--time,#F4C83B);outline-offset:2px;
}
.mr-lanes{
  display:flex;flex-direction:column;gap:6px;width:100%;min-width:0;
}
.mr-well{
  position:relative;width:100%;height:176px;min-width:0;
  background:var(--screen,#14191E);border:var(--w-frame,2px) solid var(--screen-line,#56636F);
  border-radius:var(--r-screen,4px);overflow:hidden;
  touch-action:none;user-select:none;-webkit-user-select:none;
  cursor:crosshair;
}
.mr-well[data-tool="erase"]{cursor:cell}
.mr-well[data-tool="smooth"]{cursor:ew-resize}
.mr-canvas{
  display:block;width:100%;height:100%;
}
.mr-playhead{
  position:absolute;top:0;bottom:0;left:0;width:2px;
  background:var(--time,#F4C83B);pointer-events:none;
  will-change:transform;transform:translateX(0);
}
.mr-playhead[hidden]{display:none}
.mr-bounds{
  position:absolute;left:6px;top:4px;bottom:4px;
  display:flex;flex-direction:column;justify-content:space-between;
  pointer-events:none;
  font:600 11px/1 var(--font-mono,ui-monospace,monospace);color:var(--screen-off,#76838F);
}
.mr-strip{
  position:relative;display:flex;align-items:center;gap:10px;width:100%;min-width:0;
  min-height:44px;height:44px;padding:0 10px;
  border-radius:var(--r-screen,4px);border:var(--w-hair,1px) solid var(--screen-line,#56636F);
  background:var(--screen,#14191E);color:var(--screen-ink,#F7F2EB);
  font:700 13px/1 var(--font-ui,system-ui,sans-serif);text-align:left;cursor:pointer;
  overflow:hidden;touch-action:manipulation;
}
.mr-strip-label{
  flex:0 0 auto;max-width:42%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  color:var(--screen-ink,#F7F2EB);z-index:1;
}
.mr-strip-well{
  position:relative;flex:1 1 auto;height:28px;min-width:0;overflow:hidden;
}
.mr-strip-canvas{
  display:block;width:100%;height:100%;
}
.mr-sr{
  position:absolute;width:1px;height:1px;padding:0;margin:-1px;
  overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;
}
.mr-empty{
  padding:18px 12px;text-align:center;color:var(--i-soft,#A8B2BF);
  font-size:14px;border:var(--w-hair,1px) dashed var(--i-rule,#6E7A88);
  border-radius:var(--r-screen,4px);
}
@media (max-width:480px){
  .mr-root{padding:8px}
  .mr-well{height:156px}
  .mr-tool{padding:0 10px;min-width:56px;font-size:13px}
}
@media (prefers-reduced-motion: reduce){
  .mr-root,.mr-root *{transition:none !important;animation:none !important}
}
`;

function ensureStyles(doc) {
  if (!doc || !doc.head || doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = RIBBON_CSS;
  doc.head.appendChild(style);
}

function readTokens(el) {
  const win = el?.ownerDocument?.defaultView;
  const cs = win ? win.getComputedStyle(el) : null;
  const get = (name, fb) => (cs ? cs.getPropertyValue(name).trim() || fb : fb);
  return {
    screen: get('--screen', '#14191E'),
    line: get('--screen-line', '#56636F'),
    grid: get('--screen-grid', '#46515F'),
    ink: get('--screen-ink', '#F7F2EB'),
    off: get('--screen-off', '#76838F'),
    mod: get('--mod', '#5EB9F0'),
    modEdge: get('--mod-edge', '#2A7DB3'),
    time: get('--time', '#F4C83B'),
    danger: get('--danger', '#E04050'),
    fontMono: get('--font-mono', 'ui-monospace, monospace'),
  };
}

function fitCanvas(canvas) {
  const win = canvas.ownerDocument?.defaultView;
  const dpr = Math.min(2, win?.devicePixelRatio || 1);
  const w = Math.max(1, canvas.clientWidth);
  const h = Math.max(1, canvas.clientHeight);
  const tw = Math.round(w * dpr), th = Math.round(h * dpr);
  if (canvas.width !== tw) canvas.width = tw;
  if (canvas.height !== th) canvas.height = th;
  const g = canvas.getContext('2d');
  if (g) g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

function drawStepCurve(g, lane, len, w, h, padY, col, { selectedIdx = -1, showPoints = false, strokeBand = null, tool = 'draw' } = {}) {
  const innerH = Math.max(1, h - padY * 2);
  const xOf = at => (len > 1 ? (at / len) * w : 0);
  const yOf = v => padY + (1 - valueToNorm(v, lane)) * innerH;
  const pts = lane.points;
  if (!pts.length) return;

  if (strokeBand) {
    const x0 = xOf(strokeBand.t0);
    const x1 = Math.max(x0 + 2, xOf(strokeBand.t1 + 1));
    g.save();
    g.fillStyle = tool === 'erase' ? col.danger : tool === 'smooth' ? col.time : col.mod;
    g.globalAlpha = 0.14;
    g.fillRect(x0, 0, x1 - x0, h);
    g.globalAlpha = 0.55;
    g.fillRect(x0, 0, 1, h);
    g.fillRect(x1 - 1, 0, 1, h);
    g.restore();
  }

  // Subtle fill under the step-hold trace.
  g.save();
  g.beginPath();
  g.moveTo(0, h - padY);
  let lastY = yOf(pts[0].v);
  g.lineTo(0, lastY);
  for (let i = 1; i < pts.length; i++) {
    const x = xOf(pts[i].at);
    const y = yOf(pts[i].v);
    g.lineTo(x, lastY);
    g.lineTo(x, y);
    lastY = y;
  }
  g.lineTo(w, lastY);
  g.lineTo(w, h - padY);
  g.closePath();
  g.fillStyle = col.mod;
  g.globalAlpha = 0.14;
  g.fill();
  g.restore();

  // Crisp step-hold line.
  g.save();
  g.beginPath();
  lastY = yOf(pts[0].v);
  g.moveTo(0, lastY);
  for (let i = 1; i < pts.length; i++) {
    const x = xOf(pts[i].at);
    const y = yOf(pts[i].v);
    g.lineTo(x, lastY);
    g.lineTo(x, y);
    lastY = y;
  }
  g.lineTo(w, lastY);
  g.strokeStyle = col.mod;
  g.lineWidth = showPoints ? 2 : 1.5;
  g.lineJoin = 'miter';
  g.stroke();
  g.restore();

  // Point markers when focused (or sparse) and keyboard selection ring.
  if (showPoints) {
    g.save();
    for (let i = 0; i < pts.length; i++) {
      const x = xOf(pts[i].at), y = yOf(pts[i].v);
      if (i === selectedIdx) {
        g.beginPath();
        g.arc(x, y, 6, 0, Math.PI * 2);
        g.fillStyle = col.screen;
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = col.time;
        g.stroke();
        g.beginPath();
        g.arc(x, y, 2.5, 0, Math.PI * 2);
        g.fillStyle = col.time;
        g.fill();
      } else if (pts.length <= 64) {
        g.beginPath();
        g.arc(x, y, 2.2, 0, Math.PI * 2);
        g.fillStyle = col.ink;
        g.globalAlpha = 0.7;
        g.fill();
        g.globalAlpha = 1;
      }
    }
    g.restore();
  }
}

export function createMovementRibbon(host, { onEdit } = {}) {
  if (!host || !host.ownerDocument) {
    return { set() {}, playhead() {}, destroy() {} };
  }
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  ensureStyles(doc);

  let base = null;               // committed normalized Movement
  let preview = null;            // live Movement while a stroke is active
  let beats = null;              // positive number of beats, or null
  let openIndex = 0;             // index of the currently expanded lane
  let tool = 'draw';             // 'draw' | 'erase' | 'smooth'
  let selectedPoint = 0;         // keyboard-selected point index in open lane
  let wellFocused = false;
  let playheadFrac = null;       // 0..1 or null
  let destroyed = false;

  // Active pointer stroke state
  let activePointerId = null;
  let activePointerType = null;
  let strokeSamples = [];
  let strokeMinAt = 0;
  let strokeMaxAt = 0;

  const keyEditBuffer = createKeyEditBuffer(next => {
    if (typeof onEdit === 'function') onEdit(next);
  }, {
    delay: KEY_EDIT_DEBOUNCE_MS,
    setTimer: (fn, ms) => (win ? win.setTimeout(fn, ms) : setTimeout(fn, ms)),
    clearTimer: id => (win ? win.clearTimeout(id) : clearTimeout(id)),
  });

  // Build root structure
  const root = doc.createElement('section');
  root.className = 'mr-root';
  root.setAttribute('aria-label', 'Movement ribbon');

  const bar = doc.createElement('div');
  bar.className = 'mr-bar';

  const meta = doc.createElement('div');
  meta.className = 'mr-meta';
  const titleEl = doc.createElement('span');
  titleEl.className = 'mr-title';
  const scaleEl = doc.createElement('span');
  scaleEl.className = 'mr-scale';
  meta.append(titleEl, scaleEl);

  const toolsEl = doc.createElement('div');
  toolsEl.className = 'mr-tools';
  toolsEl.setAttribute('role', 'group');
  toolsEl.setAttribute('aria-label', 'Ribbon tools');

  const toolButtons = {};
  for (const [id, label] of [['draw', 'Draw'], ['erase', 'Erase'], ['smooth', 'Smooth']]) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'mr-tool';
    btn.textContent = label;
    btn.dataset.tool = id;
    btn.setAttribute('aria-pressed', id === tool ? 'true' : 'false');
    btn.addEventListener('click', () => {
      tool = id;
      for (const [k, b] of Object.entries(toolButtons)) {
        b.setAttribute('aria-pressed', k === tool ? 'true' : 'false');
      }
      if (wellEl) wellEl.dataset.tool = tool;
    });
    toolButtons[id] = btn;
    toolsEl.appendChild(btn);
  }
  bar.append(meta, toolsEl);

  const lanesEl = doc.createElement('div');
  lanesEl.className = 'mr-lanes';

  const liveEl = doc.createElement('div');
  liveEl.className = 'mr-sr';
  liveEl.setAttribute('aria-live', 'polite');
  liveEl.setAttribute('aria-atomic', 'true');

  root.append(bar, lanesEl, liveEl);
  host.replaceChildren(root);

  let wellEl = null;
  let openCanvas = null;
  let openPlayhead = null;
  let hiLabel = null;
  let loLabel = null;
  let stripCanvases = [];

  function currentMovement() {
    return preview || base;
  }

  function announce(text) {
    if (!text) return;
    liveEl.textContent = '';
    liveEl.textContent = text;
  }

  function updatePlayheadDOM() {
    if (!openPlayhead || !wellEl) return;
    if (playheadFrac === null || !Number.isFinite(playheadFrac) || playheadFrac < 0 || playheadFrac > 1) {
      openPlayhead.hidden = true;
      return;
    }
    const w = wellEl.clientWidth;
    openPlayhead.hidden = false;
    openPlayhead.style.transform = `translateX(${(playheadFrac * w).toFixed(2)}px)`;
  }

  function drawOpenLane() {
    const mov = currentMovement();
    if (!mov || !openCanvas || !mov.lanes[openIndex]) return;
    const lane = mov.lanes[openIndex];
    const col = readTokens(root);
    const { g, w, h } = fitCanvas(openCanvas);
    if (!g) return;

    g.clearRect(0, 0, w, h);

    // Beat and bar lines from `beats`.
    if (finite(beats, 0) > 0) {
      g.save();
      g.font = `600 10px ${col.fontMono}`;
      g.textBaseline = 'top';
      for (let b = 1; b < beats; b++) {
        const x = Math.round((b / beats) * w) + 0.5;
        const isBar = b % 4 === 0;
        g.strokeStyle = isBar ? col.line : col.grid;
        g.lineWidth = isBar ? 1.5 : 1;
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, h);
        g.stroke();
        if (isBar && w >= 200) {
          g.fillStyle = col.off;
          g.fillText(String(b / 4 + 1), x + 4, 4);
        }
      }
      g.restore();
    }

    const strokeBand = activePointerId !== null && (strokeMaxAt - strokeMinAt > minSampleStep(mov.sr))
      ? { t0: strokeMinAt, t1: strokeMaxAt }
      : null;
    drawStepCurve(g, lane, mov.len, w, h, 10, col, {
      selectedIdx: wellFocused ? clamp(selectedPoint, 0, lane.points.length - 1) : -1,
      showPoints: true,
      strokeBand,
      tool,
    });
  }

  function drawStrips() {
    const mov = currentMovement();
    if (!mov) return;
    const col = readTokens(root);
    for (const item of stripCanvases) {
      const lane = mov.lanes[item.index];
      if (!lane) continue;
      const { g, w, h } = fitCanvas(item.canvas);
      if (!g) continue;
      g.clearRect(0, 0, w, h);
      drawStepCurve(g, lane, mov.len, w, h, 3, col, { showPoints: false });
    }
  }

  function drawAll() {
    drawOpenLane();
    drawStrips();
    updatePlayheadDOM();
  }

  function updateHeader() {
    const mov = currentMovement();
    const lane = mov?.lanes[openIndex];
    if (!lane) {
      titleEl.textContent = 'No movement';
      scaleEl.textContent = '';
      return;
    }
    titleEl.textContent = lane.label;
    scaleEl.textContent = `${formatValue(lane.lo, lane)}–${formatValue(lane.hi, lane)} · ${lane.curve}`;
    if (hiLabel) hiLabel.textContent = formatValue(lane.hi, lane);
    if (loLabel) loLabel.textContent = formatValue(lane.lo, lane);
  }

  function pointerToSample(e, lane, len) {
    const rect = wellEl.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const padY = 10;
    const innerH = Math.max(1, h - padY * 2);
    const fx = clamp((e.clientX - rect.left) / w, 0, 1);
    const fy = clamp((e.clientY - rect.top - padY) / innerH, 0, 1);
    const at = clamp(Math.round(fx * (len - 1)), 0, len - 1);
    const v = normToValue(1 - fy, lane);
    return { at, v };
  }

  function updateSliderAria() {
    if (!wellEl || !base || !base.lanes[openIndex]) return;
    const label = formatPointAnnouncement(base, openIndex, selectedPoint, beats);
    wellEl.setAttribute('aria-valuenow', String(pointAriaValueNow(base, openIndex, selectedPoint)));
    wellEl.setAttribute('aria-valuetext', label);
    return label;
  }

  function updatePreview() {
    if (!base || !strokeSamples.length) return;
    if (tool === 'draw') {
      preview = applyDrawStroke(base, openIndex, strokeSamples);
    } else if (tool === 'erase') {
      preview = applyEraseStroke(base, openIndex, strokeMinAt, strokeMaxAt);
    } else if (tool === 'smooth') {
      preview = applySmoothStroke(base, openIndex, strokeMinAt, strokeMaxAt);
    }
    drawOpenLane();
  }

  function cancelStroke() {
    if (activePointerId === null) return;
    const prevId = activePointerId;
    activePointerId = null;
    activePointerType = null;
    strokeSamples = [];
    preview = null;
    if (wellEl) {
      try { wellEl.releasePointerCapture(prevId); } catch {}
    }
    drawOpenLane();
  }

  function onPointerDown(e) {
    if (!base || !base.lanes[openIndex]) return;
    const action = decidePointerDown(activePointerType, e);
    if (action === 'ignore') return;
    if (action === 'takeover') cancelStroke();

    keyEditBuffer.flush();
    e.preventDefault();
    activePointerId = e.pointerId;
    activePointerType = e.pointerType || 'mouse';
    try { wellEl.setPointerCapture(e.pointerId); } catch {}
    const lane = base.lanes[openIndex];
    const sample = pointerToSample(e, lane, base.len);
    strokeSamples = [sample];
    strokeMinAt = sample.at;
    strokeMaxAt = sample.at;
    updatePreview();
  }

  function onPointerMove(e) {
    if (activePointerId === null || e.pointerId !== activePointerId || !base) return;
    e.preventDefault();
    const lane = base.lanes[openIndex];
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
    const list = events && events.length ? events : [e];
    for (const ev of list) {
      const sample = pointerToSample(ev, lane, base.len);
      strokeSamples.push(sample);
      if (sample.at < strokeMinAt) strokeMinAt = sample.at;
      if (sample.at > strokeMaxAt) strokeMaxAt = sample.at;
    }
    updatePreview();
  }

  function onPointerUp(e) {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    e.preventDefault();
    try { wellEl.releasePointerCapture(e.pointerId); } catch {}
    const committed = preview;
    const prevBase = base;
    activePointerId = null;
    activePointerType = null;
    strokeSamples = [];
    preview = null;
    if (committed && !movementsEqual(committed, prevBase)) {
      base = committed;
      const lane = base.lanes[openIndex];
      selectedPoint = clamp(selectedPoint, 0, lane.points.length - 1);
      updateSliderAria();
      drawAll();
      if (typeof onEdit === 'function') onEdit(normalizeMovement(base));
    } else {
      drawOpenLane();
    }
  }

  function onPointerCancel(e) {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    cancelStroke();
  }

  function onWellKeyDown(e) {
    if (!base || !base.lanes[openIndex]) return;
    const lane = base.lanes[openIndex];
    const n = lane.points.length;
    if (!n) return;
    selectedPoint = clamp(selectedPoint, 0, n - 1);

    const stepVal = e.shiftKey ? 0.1 : e.altKey ? 0.005 : 0.02;
    const stepTime = Math.max(1, Math.round(base.sr / (e.shiftKey ? 15 : 60)));

    let handled = true;
    let edited = false;
    const before = base;

    if (e.key === 'ArrowLeft' && !e.shiftKey) {
      selectedPoint = Math.max(0, selectedPoint - 1);
    } else if (e.key === 'ArrowRight' && !e.shiftKey) {
      selectedPoint = Math.min(n - 1, selectedPoint + 1);
    } else if (e.key === 'Home') {
      selectedPoint = 0;
    } else if (e.key === 'End') {
      selectedPoint = n - 1;
    } else if (e.key === 'ArrowLeft' && e.shiftKey) {
      const res = movePoint(base, openIndex, selectedPoint, { dAt: -stepTime });
      base = res.movement; selectedPoint = res.index; edited = true;
    } else if (e.key === 'ArrowRight' && e.shiftKey) {
      const res = movePoint(base, openIndex, selectedPoint, { dAt: stepTime });
      base = res.movement; selectedPoint = res.index; edited = true;
    } else if (e.key === 'ArrowUp') {
      const res = movePoint(base, openIndex, selectedPoint, { dNorm: stepVal });
      base = res.movement; selectedPoint = res.index; edited = true;
    } else if (e.key === 'ArrowDown') {
      const res = movePoint(base, openIndex, selectedPoint, { dNorm: -stepVal });
      base = res.movement; selectedPoint = res.index; edited = true;
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (selectedPoint > 0) {
        const res = deletePoint(base, openIndex, selectedPoint);
        base = res.movement; selectedPoint = res.index; edited = true;
      }
    } else {
      handled = false;
    }

    if (!handled) return;
    e.preventDefault();
    const label = updateSliderAria();
    announce(label);
    drawAll();
    if (edited && !movementsEqual(before, base)) {
      keyEditBuffer.record(before, base);
    }
  }

  function rebuildLanes({ focusWell = false } = {}) {
    cancelStroke();
    wellEl = null;
    openCanvas = null;
    openPlayhead = null;
    hiLabel = null;
    loLabel = null;
    stripCanvases = [];

    if (!base || !base.lanes.length) {
      const empty = doc.createElement('div');
      empty.className = 'mr-empty';
      empty.textContent = 'No movement lanes';
      lanesEl.replaceChildren(empty);
      updateHeader();
      return;
    }

    openIndex = clamp(openIndex, 0, base.lanes.length - 1);
    const activeLane = base.lanes[openIndex];
    selectedPoint = clamp(selectedPoint, 0, activeLane.points.length - 1);

    const nodes = [];
    for (let i = 0; i < base.lanes.length; i++) {
      const lane = base.lanes[i];
      if (i === openIndex) {
        wellEl = doc.createElement('div');
        wellEl.className = 'mr-well';
        wellEl.dataset.tool = tool;
        wellEl.tabIndex = 0;
        wellEl.setAttribute('role', 'slider');
        wellEl.setAttribute('aria-valuemin', '0');
        wellEl.setAttribute('aria-valuemax', '100');
        wellEl.setAttribute('aria-label', `${lane.label} movement lane. Left and right arrows choose a point, up and down move value, Shift with left and right moves time.`);
        updateSliderAria();

        openCanvas = doc.createElement('canvas');
        openCanvas.className = 'mr-canvas';
        openCanvas.setAttribute('aria-hidden', 'true');

        openPlayhead = doc.createElement('div');
        openPlayhead.className = 'mr-playhead';
        openPlayhead.hidden = true;

        const bounds = doc.createElement('div');
        bounds.className = 'mr-bounds';
        hiLabel = doc.createElement('span');
        loLabel = doc.createElement('span');
        bounds.append(hiLabel, loLabel);

        wellEl.append(openCanvas, bounds, openPlayhead);
        wellEl.addEventListener('pointerdown', onPointerDown);
        wellEl.addEventListener('pointermove', onPointerMove);
        wellEl.addEventListener('pointerup', onPointerUp);
        wellEl.addEventListener('pointercancel', onPointerCancel);
        wellEl.addEventListener('keydown', onWellKeyDown);
        wellEl.addEventListener('focus', () => {
          wellFocused = true;
          const label = updateSliderAria();
          announce(label);
          drawOpenLane();
        });
        wellEl.addEventListener('blur', () => {
          wellFocused = false;
          keyEditBuffer.flush();
          drawOpenLane();
        });
        nodes.push(wellEl);
      } else {
        const strip = doc.createElement('button');
        strip.type = 'button';
        strip.className = 'mr-strip';
        strip.setAttribute('aria-label', `Open ${lane.label} lane`);
        const lbl = doc.createElement('span');
        lbl.className = 'mr-strip-label';
        lbl.textContent = lane.label;
        const sw = doc.createElement('span');
        sw.className = 'mr-strip-well';
        const sc = doc.createElement('canvas');
        sc.className = 'mr-strip-canvas';
        sc.setAttribute('aria-hidden', 'true');
        sw.appendChild(sc);
        strip.append(lbl, sw);
        const idx = i;
        strip.addEventListener('click', () => {
          keyEditBuffer.flush();
          openIndex = idx;
          selectedPoint = 0;
          rebuildLanes({ focusWell: true });
        });
        stripCanvases.push({ index: i, canvas: sc });
        nodes.push(strip);
      }
    }

    lanesEl.replaceChildren(...nodes);
    updateHeader();
    if (focusWell && wellEl) {
      wellFocused = true;
      wellEl.focus({ preventScroll: true });
    }
    drawAll();
  }

  let resizeObserver = null;
  if (win && typeof win.ResizeObserver === 'function') {
    resizeObserver = new win.ResizeObserver(() => {
      if (!destroyed) drawAll();
    });
    resizeObserver.observe(root);
  }
  const onResize = () => { if (!destroyed) drawAll(); };
  if (win) win.addEventListener('resize', onResize);

  return {
    set(movement, opts = {}) {
      if (destroyed) return;
      keyEditBuffer.cancel();
      const hadWellFocus = !!wellEl && doc.activeElement === wellEl;
      const prevKey = base?.lanes?.[openIndex]?.key ?? null;
      base = movement ? normalizeMovement(movement) : null;
      beats = isObj(opts) && finite(opts.beats, 0) > 0 ? opts.beats : null;
      let sameLaneOpen = false;
      if (base && prevKey !== null) {
        const found = base.lanes.findIndex(l => l.key === prevKey);
        if (found >= 0) {
          openIndex = found;
          sameLaneOpen = true;
        } else {
          openIndex = 0;
        }
      } else {
        openIndex = 0;
      }
      rebuildLanes({ focusWell: hadWellFocus && sameLaneOpen });
    },
    playhead(fraction) {
      if (destroyed) return;
      playheadFrac = finite(fraction, NaN);
      if (!Number.isFinite(playheadFrac) || playheadFrac < 0 || playheadFrac > 1) {
        playheadFrac = null;
      }
      updatePlayheadDOM();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      keyEditBuffer.cancel();
      cancelStroke();
      if (resizeObserver) resizeObserver.disconnect();
      if (win) win.removeEventListener('resize', onResize);
      host.replaceChildren();
    },
  };
}
