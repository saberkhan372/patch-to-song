/**
 * movement.mjs: the continuous knobs in a caught sound.
 *
 * The first point lives in the starting patch. After that the engine needs a whole
 * patch every time a knob turns, even when a different knob made the last move.
 * Keep time in samples all the way to the editor and back.
 */

// The continuous rows of project-file.js KNOBS, with defaults for older patches.
const knobs = {
  oscMod: ['Wobble', 0, 1], oscNoise: ['Noise', 0, 1, 'lin', 0],
  fmRatio: ['Ratio', .25, 16, 'log', 2], fmAmt: ['Amount', 0, 1, 'lin', .3],
  fmFall: ['Fall', .02, 4, 'log', 1], fmTail: ['Tail', 0, 1, 'lin', .2],
  lfoRate: ['Rate', .05, 30, 'log'],
  envA: ['Attack', .001, 2, 'log'], envD: ['Decay', .02, 3, 'log'],
  envS: ['Sustain', 0, 1], envR: ['Release', .02, 4, 'log'],
  filtCut: ['Cutoff', 40, 14000, 'log'], filtRes: ['Peak', 0, 1], filtMod: ['Sweep', -1, 1],
  fxTime: ['Time', 0, 1, 'lin', .28], fxFeed: ['Feedback', 0, 1, 'lin', .45],
  fxMix: ['Mix', 0, 1, 'lin', .45], ampLevel: ['Level', 0, 1], outVol: ['Volume', 0, 1]
};
const lengthOK = n => Number.isSafeInteger(n) && n > 0;
const array = a => Array.isArray(a) ? a : [];
const order = (a, b) => a.at - b.at;
const value = (p, k) => p[k] ?? knobs[k][4];
const patchOK = q => Array.isArray(q?.p?.notes) && Array.isArray(q.cables) && q.cables.every(c => typeof c === 'string');

function events(r) {
  return array(r.evs).filter(e => Number.isInteger(e?.at) && e.at >= 0 && e.at < r.len).sort(order);
}
function snapshot(e) {
  try { const q = JSON.parse(e.patch); return patchOK(q) ? q : null; }
  catch { return null; }
}

// If two messages land on one sample, only the last value sounds.
function put(points, at, v) {
  if (points.at(-1)?.at === at) points.pop();
  if (points.at(-1)?.v !== v) points.push({ at, v });
}

export function readMovement(r) {
  if (!lengthOK(r?.len) || !patchOK(r.patch)) return null;
  const lanes = Object.entries(knobs).map(([key, [label, lo, hi, curve = 'lin']]) =>
    ({ key, label, lo, hi, curve, points: [] }));
  function take(at, q) {
    if (!q) return;
    for (const l of lanes) {
      const v = value(q.p, l.key);
      if (Number.isFinite(v) && v >= l.lo && v <= l.hi) put(l.points, at, v);
    }
  }
  take(0, r.patch);
  for (const e of events(r)) if (e.t === 'patch') take(e.at, snapshot(e));
  const moving = lanes.filter(l => l.points.length > 1 && l.points[0].at === 0);
  return moving.length ? { len: r.len, sr: r.sr || 44100, lanes: moving } : null;
}

function clean(m, len) {
  const lanes = [];
  if (!lengthOK(m?.len) || !lengthOK(len)) return lanes;
  for (const l of array(m.lanes)) {
    if (!Object.hasOwn(knobs, l?.key) || lanes.some(x => x.key === l.key)) continue;
    const [label, lo, hi, curve = 'lin'] = knobs[l.key], points = [];
    const sorted = array(l.points).filter(p => Number.isSafeInteger(p?.at) && p.at >= 0 &&
      p.at < m.len && Number.isFinite(p.v)).sort(order);
    if (sorted[0]?.at !== 0) continue;
    for (const { at, v } of sorted) {
      const t = len === m.len ? at : Math.min(len - 1, Math.round(at * len / m.len));
      put(points, t, Math.max(lo, Math.min(hi, v)));
    }
    lanes.push({ key: l.key, label, lo, hi, curve, points });
  }
  return lanes;
}

function usable(r) {
  const sr = r?.sr ?? 44100;
  return lengthOK(r?.len) && Number.isInteger(sr) && sr >= 8000 && sr <= 192000 &&
    r.len <= sr * 31 && patchOK(r.patch) && Number.isFinite(r.st?.bpm) && r.st.bpm >= 20 && r.st.bpm <= 400 && Array.isArray(r.st.v);
}

/** Merge the edited lanes with the untouched parts of each snapshot. */
export function writeMovement(recipe, movement) {
  if (!usable(recipe)) return null;
  const lanes = clean(movement, recipe.len), changes = new Map(), evs = [];
  for (const { key, points } of lanes) for (const { at, v } of points) {
    if (!changes.has(at)) changes.set(at, {});
    changes.get(at)[key] = v;
  }
  const held = { ...changes.get(0) };
  const overlay = q => ({ ...q, p: { ...q.p, ...held } });
  const patch = overlay(recipe.patch);
  let base = recipe.patch, last = JSON.stringify(patch);
  const timeline = events(recipe);
  const snapshots = new Set(timeline.filter(e => e.t === 'patch').map(e => e.at));
  for (const at of changes.keys()) if (at && !snapshots.has(at)) timeline.push({ at, t: 'move' });
  for (const e of timeline.sort(order)) {
    if (e.t === 'key') { evs.push({ ...e }); continue; }
    if (e.t === 'patch') {
      base = snapshot(e) || base;
    }
    Object.assign(held, changes.get(e.at));
    const json = JSON.stringify(overlay(base));
    if (json !== last) evs.push({ at: e.at, t: 'patch', patch: json });
    last = json;
  }
  return { ...recipe, patch, evs };
}

// Follow the cables back from the speaker. A loop can feed itself.
function accepts({ p, cables }) {
  const heard = new Set(['out']), inputs = new Set();
  for (const module of heard) for (const cable of cables) {
    const [from, to] = cable.split('>');
    if (to?.startsWith(module + '.')) { heard.add(from.split('.')[0]); inputs.add(to); }
  }
  return k => {
    if (k.startsWith('fm')) return heard.has('osc') && p.oscWave === 6;
    if (k === 'oscNoise' && p.oscWave === 4) return false;
    if (k === 'oscMod' && (!inputs.has('osc.mod') || p.oscWave === 4)) return false;
    if (k === 'filtMod' && !inputs.has('filter.mod')) return false;
    return heard.has(k.startsWith('filt') ? 'filter' : k.match(/^[a-z]+/)[0]);
  };
}

/** Fit the gesture to this catch. The returned recipe also lists skipped knob keys. */
export function applyMovement(movement, recipe, patch) {
  if (!usable(recipe) || !patchOK(patch)) return null;
  const can = accepts(patch), lanes = [], skipped = [];
  for (const l of clean(movement, recipe.len)) {
    if (can(l.key)) lanes.push(l);
    else skipped.push(l.key);
  }
  const evs = events(recipe).filter(e => e.t === 'key');
  const r = writeMovement({ ...recipe, patch, evs }, { len: recipe.len, lanes });
  const p = r.patch.p, st = r.st;
  const parents = new Set();
  if (p.oscWave === 5 && p.oscSrc?.sid) parents.add(p.oscSrc.sid);
  if (p.lfoShape === 4 && p.lfoSrc?.sid) parents.add(p.lfoSrc.sid);
  // Start at the new knob positions. Echo remembers seconds, not the dial fraction.
  const sm = { ...st.sm, cut: p.filtCut, amp: p.ampLevel, vol: p.outVol, fxT: .02 + .63 * value(p, 'fxTime') };
  return { ...r, parents: [...parents], skipped, st: { ...st, sm, fm: null, ic1: 0, ic2: 0 } };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// One setting after the start patch was edited from a to b, at a moment when the recording had it at v.
function carried(k, a, b, v) {
  if (same(a, b)) return v;
  if (same(v, a)) return b; // the recording had not touched it
  if (k === 'on') return v ^ ((a ^ b) & ~(a ^ v)); // steps, one bit each
  if (Array.isArray(a) && Array.isArray(b) && Array.isArray(v)) return v.map((x, i) => x === a[i] ? b[i] : x);
  const [, lo, hi, curve = 'lin', usual] = k === 'oscTune' ? ['', -24, 24] : knobs[k] || [];
  if (lo == null || !Number.isFinite(v)) return v; // a switch the recording had already changed
  const from = a ?? usual, to = b ?? usual;
  return Math.max(lo, Math.min(hi, curve === 'log' ? v * (to / from) : v + to - from));
}

/**
 * Replay a recording on an edited start patch. Every edit reaches the whole recording:
 * a knob that was moving keeps its gesture, turned up or down by the same amount.
 * `source` can replace the pads a sound is made from.
 */
export function rebase(recipe, patch, source = x => x) {
  const was = recipe.patch, evs = [];
  const added = patch.cables.filter(c => !was.cables.includes(c)), removed = was.cables.filter(c => !patch.cables.includes(c));
  let last = JSON.stringify(patch);
  for (const e of array(recipe.evs)) {
    const q = e.t === 'patch' && snapshot(e);
    if (!q) { if (e.t !== 'patch') evs.push({ ...e }); continue; }
    const p = {};
    for (const k of new Set([...Object.keys(patch.p), ...Object.keys(q.p)])) { // in the patch's own order, so equal patches read the same
      const v = carried(k, was.p[k], patch.p[k], q.p[k]);
      if (v !== undefined) p[k] = v;
    }
    for (const k of ['oscSrc', 'lfoSrc']) if (p[k]) p[k] = source(p[k]);
    const cables = q.cables.filter(c => !removed.includes(c));
    cables.push(...added.filter(c => !cables.includes(c)));
    const json = JSON.stringify({ ...patch, ...q, p, cables: same([...cables].sort(), [...patch.cables].sort()) ? patch.cables : cables });
    if (json !== last) evs.push({ at: e.at, t: 'patch', patch: json });
    last = json;
  }
  return { ...recipe, patch, evs };
}

/** Spend one place per sample time, however many knobs turn together. */
export function thin(movement, max) {
  const len = movement?.len, lanes = clean(movement, len);
  if (!lanes.length || !Number.isFinite(max) || max < 1) return null;
  max = Math.floor(max);
  const times = [...new Set(lanes.flatMap(l => l.points.map(p => p.at)))].sort((a, b) => a - b);
  // Measure distance in turns of the knob. Dropping a step holds the previous
  // value for longer, so its squared error counts for every sample it covers.
  const rows = times.map(at => ({ at, values: [] }));
  for (const { points, lo, hi, curve } of lanes) {
    let i = 0;
    for (const row of rows) {
      while (points[i + 1]?.at <= row.at) i++;
      const v = points[i].v;
      row.values.push(curve === 'log' ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo));
    }
  }
  let kept = rows;
  while (kept.length > max) {
    const costs = [];
    for (let i = 1; i < kept.length; i++) {
      const span = (kept[i + 1]?.at ?? len) - kept[i].at;
      const error = kept[i].values.reduce((s, v, j) => s + (v - kept[i - 1].values[j]) ** 2, 0);
      costs.push({ i, cost: span * error });
    }
    // Neighbours change cost when a step goes. Reconsider them on the next pass.
    const drop = new Set();
    for (const { i } of costs.sort((a, b) => a.cost - b.cost)) {
      if (!drop.has(i - 1) && !drop.has(i + 1)) drop.add(i);
      if (kept.length - drop.size <= max || drop.size >= kept.length / 5) break;
    }
    kept = kept.filter((_, i) => !drop.has(i));
  }
  for (const lane of lanes) {
    const points = [];
    let i = 0;
    for (const { at } of kept) {
      while (lane.points[i + 1]?.at <= at) i++;
      put(points, at, lane.points[i].v);
    }
    lane.points = points;
  }
  return { len, sr: movement.sr, lanes };
}
