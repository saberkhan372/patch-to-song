/*
 * signal-diagrams.mjs — The Signal House, classroom edition
 * ---------------------------------------------------------------------------
 * Interactive teaching diagrams for the Patch to Song classroom manual. Every
 * drawing here is the SAME schematic the instrument itself draws: the station
 * board and the A/B/C/D block-signaling yard come straight out of
 * `track-diagram.mjs`, and the speed-as-slope rail out of `marey-score.mjs`
 * (Ibry/Marey graphical timetables, 1840s–1885). Nothing is re-drawn by hand,
 * so what a student clicks in the manual is exactly what they will see on the
 * Mac and on the projector.
 *
 * Layered so Node can unit test the thinking without a DOM:
 *
 *   data + pure state  CLASSROOM_PATCHES, patchCables, createJunctionDemoState,
 *                      cuePattern, advanceBar, toggleEditSplit, setFill,
 *                      describeJunction, describeTrace, SLOPE_SPEEDS
 *   mount helpers      mountPatchSchematic, mountJunctionDemo, mountSlopeDemo,
 *                      mountAllSignalDemos
 *
 * Only the mount helpers touch the document, and the auto-mount at the bottom
 * is guarded, so `import('./signal-diagrams.mjs')` is safe in plain Node.
 */

import {
  createPatchTrackDiagram,
  createPatternJunctionDiagram,
  computeSignalTrace,
  JUNCTION_PATTERNS,
  TRACK_MODULES,
} from '../track-diagram.mjs';
import { drawSpeedSlopeOverlay } from '../marey-score.mjs';

/* ========================================================================== *
 * 1. Classroom presets — real engine ports, nothing invented
 * ========================================================================== */

const MODULE_NAME = new Map(TRACK_MODULES.map(m => [m.id, m.name]));

/**
 * Four patches a class can hear the difference between in one lesson.
 *
 * `cables` is the patch as loaded; `optional` is the one extra cable a student
 * is invited to plug and pull so they can hear what a modulation line does.
 */
export const CLASSROOM_PATCHES = Object.freeze({
  rubber: Object.freeze({
    id: 'rubber',
    name: 'Rubber Bass',
    tagline: 'Pitch and gate drive a filtered bass; one extra cable makes it bounce.',
    optionalLabel: 'LFO → Filter Sweep',
    optionalNote: 'the LFO now sweeps the filter open and shut on its own',
    cables: Object.freeze([
      'seq.pitch>osc.pitch',
      'seq.gate>env.gate',
      'osc.out>filter.in',
      'filter.out>amp.in',
      'env.out>amp.mod',
      'amp.out>out.in',
    ]),
    optional: Object.freeze(['lfo.out>filter.mod']),
  }),
  ping: Object.freeze({
    id: 'ping',
    name: 'Ping the Filter',
    tagline: 'No oscillator at all — the gate rings a resonant filter like a drum.',
    cables: Object.freeze([
      'seq.gate>filter.in',
      'seq.pitch>filter.mod',
      'filter.out>amp.in',
      'env.out>amp.mod',
      'seq.gate>env.gate',
      'amp.out>out.in',
    ]),
    optional: Object.freeze([]),
  }),
  accent: Object.freeze({
    id: 'accent',
    name: 'Accent Groove',
    tagline: 'Accent strength per step flashes the filter bright on the loud hits.',
    cables: Object.freeze([
      'seq.pitch>osc.pitch',
      'seq.gate>env.gate',
      'seq.acc>filter.mod',
      'osc.out>filter.in',
      'filter.out>amp.in',
      'env.out>amp.mod',
      'amp.out>out.in',
    ]),
    optional: Object.freeze([]),
  }),
  space: Object.freeze({
    id: 'space',
    name: 'Space Echo',
    tagline: 'The voice runs through Space, and the LFO wobbles the echo itself.',
    cables: Object.freeze([
      'seq.pitch>osc.pitch',
      'seq.gate>env.gate',
      'osc.out>filter.in',
      'filter.out>fx.in',
      'fx.out>amp.in',
      'lfo.out>fx.mod',
      'env.out>amp.mod',
      'amp.out>out.in',
    ]),
    optional: Object.freeze([]),
  }),
});

/** Canonical presentation order for the preset buttons. */
export const CLASSROOM_PATCH_ORDER = Object.freeze(['rubber', 'ping', 'accent', 'space']);

/** Resolve an id or a preset object to a preset, or `null`. */
export function getPatch(ref) {
  if (typeof ref === 'string') return CLASSROOM_PATCHES[ref] || null;
  if (ref && typeof ref === 'object' && typeof ref.id === 'string') {
    return CLASSROOM_PATCHES[ref.id] || null;
  }
  return null;
}

/** The cable list for a preset, with or without its invited extra cable. */
export function patchCables(ref, includeOptional = true) {
  const patch = getPatch(ref);
  if (!patch) return [];
  return includeOptional ? [...patch.cables, ...patch.optional] : [...patch.cables];
}

/**
 * Plain-language recital of a trace, student-friendly:
 * `Tracing: Sequencer → Envelope → Oscillator → Filter → Amp → Out`.
 */
export function describeTrace(modId, cables = []) {
  const trace = computeSignalTrace(modId, cables);
  if (!trace.root) return '';
  if (trace.modules.length <= 1) {
    return `${MODULE_NAME.get(trace.root)} is not patched to anything yet.`;
  }
  return `Tracing: ${trace.summary}`;
}

/* ========================================================================== *
 * 2. Pattern junction teaching state machine (pure)
 * ========================================================================== */

const PATTERN_COUNT = JUNCTION_PATTERNS.length;

const inRange = i => Number.isInteger(i) && i >= 0 && i < PATTERN_COUNT;

/** Freeze-free shallow copy with the invariants re-applied. */
function tidy(next) {
  const playing = inRange(next.playing) ? next.playing : 0;
  const queued = inRange(next.queued) && next.queued !== playing ? next.queued : null;
  const editing = inRange(next.editing) ? next.editing : null;
  const bar = Number.isInteger(next.bar) && next.bar >= 1 ? next.bar : 1;
  return { playing, queued, editing, fill: !!next.fill, bar };
}

/**
 * The teaching state: which block is PLAYING, which is pre-lined for the NEXT
 * BAR, which one the class is EDITING off-line, and whether the beat-4 fill
 * siding is set.
 */
export function createJunctionDemoState(overrides = {}) {
  return tidy({ playing: 0, queued: null, editing: null, fill: false, bar: 1, ...overrides });
}

/**
 * Cue a pattern. Cueing the block already playing cancels a pending cue rather
 * than queueing the thing that is already running — that is the whole point of
 * an interlocking: you cannot line a route into the block you are standing in.
 */
export function cuePattern(state, idx) {
  const s = tidy(state || {});
  if (!inRange(idx)) return s;
  return tidy({ ...s, queued: idx === s.playing ? null : idx });
}

/** The bar ends: a pre-lined route becomes the running route. */
export function advanceBar(state) {
  const s = tidy(state || {});
  const playing = s.queued === null ? s.playing : s.queued;
  return tidy({ ...s, playing, queued: null, bar: s.bar + 1 });
}

/** Toggle off-line editing of one block (the `Edit C separately` switch). */
export function toggleEditSplit(state, idx = 2) {
  const s = tidy(state || {});
  if (!inRange(idx)) return s;
  return tidy({ ...s, editing: s.editing === idx ? null : idx });
}

/** Set (or clear) the beat-4 fill siding. Momentary: press and hold. */
export function setFill(state, on) {
  return tidy({ ...tidy(state || {}), fill: !!on });
}

/** One short sentence a teacher can read straight off the board. */
export function describeJunction(state) {
  const s = tidy(state || {});
  const letter = i => JUNCTION_PATTERNS[i];
  const parts = [`Playing ${letter(s.playing)}`];
  if (s.queued !== null) parts.push(`Next bar queued → ${letter(s.queued)}`);
  if (s.editing !== null && s.editing !== s.playing) parts.push(`Editing ${letter(s.editing)}`);
  if (s.fill) parts.push('Beat-4 fill held');
  return parts.join(' · ');
}

/** Translate the demo state into the shape `computeJunctionLayout` wants. */
export function junctionDiagramState(state, { step = 0 } = {}) {
  const s = tidy(state || {});
  return {
    playing: true,
    current: s.playing,
    queued: s.queued,
    editing: s.editing,
    fill: s.fill,
    step,
  };
}

/* ========================================================================== *
 * 3. Speed-as-slope services
 * ========================================================================== */

/** The four services a class compares on the tape. */
export const SLOPE_SPEEDS = Object.freeze([
  Object.freeze({
    rate: -1,
    label: '−1× Reverse',
    short: 'Reverse',
    why: 'The line slopes DOWN: the tape is read back to front, so the sound plays in reverse.',
  }),
  Object.freeze({
    rate: 0.5,
    label: '0.5× Half',
    short: 'Half',
    why: 'A shallow climb covers half the tape in the same time — half speed, an octave lower.',
  }),
  Object.freeze({
    rate: 1,
    label: '1× Normal',
    short: 'Normal',
    why: 'One steady diagonal across the window: real time, real pitch.',
  }),
  Object.freeze({
    rate: 2,
    label: '2× Express',
    short: 'Express',
    why: 'Twice as steep means twice the tape in the same time — double speed, an octave higher.',
  }),
]);

/** The 1-sentence explanation for a rate (falls back to the normal service). */
export function slopeExplanation(rate) {
  const hit = SLOPE_SPEEDS.find(s => s.rate === rate);
  return (hit || SLOPE_SPEEDS[2]).why;
}

/* ========================================================================== *
 * 4. DOM helpers (only ever reached from a mount call)
 * ========================================================================== */

/** Signal-box screen tokens, matching theme.css exactly. */
const SCREEN_COL = Object.freeze({
  time: '#F4C83B',
  mod: '#5EB9F0',
  sound: '#FF6E50',
  ink: '#F7F2EB',
  hair: '#939B9F',
  grid: '#3A4550',
  gauge: '#0E1117',
  lip: '#0B0E11',
});

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}

function button(label, { pressed = null, title = null } = {}) {
  const b = h('button', { type: 'button', class: 'sig-btn', text: label, title });
  if (pressed !== null) b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  return b;
}

function setPressed(btn, on) {
  if (btn) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
}

/** Card scaffold shared by all three demos. */
function card(container, { title, hint, kind }) {
  container.classList.add('sig-demo', `sig-demo-${kind}`);
  container.textContent = '';
  const head = h('div', { class: 'sig-head' },
    h('h3', { class: 'sig-title', text: title }),
    hint ? h('p', { class: 'sig-hint', text: hint }) : null);
  const screen = h('div', { class: 'sig-screen' });
  const controls = h('div', { class: 'sig-controls' });
  const status = h('p', { class: 'sig-status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  container.append(head, screen, controls, status);
  return { screen, controls, status };
}

/** Bind a press-and-hold control to pointer AND keyboard, accessibly. */
function bindHold(btn, onDown, onUp) {
  const down = e => { e.preventDefault(); onDown(); };
  const up = () => onUp();
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
  btn.addEventListener('keydown', e => {
    if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Spacebar') return;
    if (e.repeat) return;
    e.preventDefault();
    onDown();
  });
  btn.addEventListener('keyup', e => {
    if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Spacebar') return;
    e.preventDefault();
    onUp();
  });
  btn.addEventListener('blur', up);
}

const prefersReducedMotion = () => {
  try {
    return typeof matchMedia === 'function'
      && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return false; }
};

/* ========================================================================== *
 * 5. Demo 1 — the patch schematic with Trace-the-Signal
 * ========================================================================== */

/**
 * Mount the station board: four presets, one invited extra cable, and a click
 * on any station to follow the signal through the whole patch.
 */
export function mountPatchSchematic(container, options = {}) {
  if (!container) return null;
  const { screen, controls, status } = card(container, {
    kind: 'patch',
    title: options.title || 'Try the Signal Box',
    hint: options.hint
      || 'Pick a patch, then click any station to follow the signal all the way through.',
  });

  const board = h('div', { class: 'sig-board' });
  screen.append(board);
  const diagram = createPatchTrackDiagram(board, { showLegend: options.showLegend !== false });

  let presetId = CLASSROOM_PATCH_ORDER.includes(options.preset) ? options.preset : 'rubber';
  let extras = true;
  let traceRoot = null;

  const presetRow = h('div', { class: 'sig-row', role: 'group', 'aria-label': 'Patch presets' });
  const presetBtns = new Map();
  for (const id of CLASSROOM_PATCH_ORDER) {
    const patch = CLASSROOM_PATCHES[id];
    const b = button(patch.name, { pressed: id === presetId, title: patch.tagline });
    b.addEventListener('click', () => selectPreset(id));
    presetBtns.set(id, b);
    presetRow.append(b);
  }

  const toolRow = h('div', { class: 'sig-row sig-row-tools' });
  const wobbleBtn = button('LFO → Filter Sweep', { pressed: true, title: 'Plug or pull the modulation cable' });
  wobbleBtn.addEventListener('click', () => { extras = !extras; render(); });
  const clearBtn = button('Clear trace');
  clearBtn.addEventListener('click', () => { traceRoot = null; render(); });
  toolRow.append(wobbleBtn, clearBtn);

  controls.append(presetRow, toolRow);

  function selectPreset(id) {
    if (!CLASSROOM_PATCHES[id]) return;
    presetId = id;
    extras = true;
    traceRoot = null;
    render();
  }

  /** Clicking a station toggles the trace rooted there. */
  board.addEventListener('click', e => {
    const node = e.target?.closest?.('[data-module],[data-mod]');
    if (!node) return;
    const id = node.getAttribute('data-module') || node.getAttribute('data-mod');
    if (!id) return;
    traceRoot = traceRoot === id ? null : id;
    render();
  });

  function render() {
    const patch = CLASSROOM_PATCHES[presetId];
    const cables = patchCables(patch, extras);
    const hasOptional = patch.optional.length > 0;
    const trace = traceRoot ? computeSignalTrace(traceRoot, cables) : null;

    diagram.update({
      playing: true,
      cables,
      fxActive: cables.some(c => c.startsWith('fx.') || c.includes('>fx.')),
      highlights: trace ? { cables: trace.cables, traceRoot: trace.root } : null,
    });

    for (const [id, b] of presetBtns) setPressed(b, id === presetId);
    wobbleBtn.hidden = !hasOptional;
    if (hasOptional) {
      wobbleBtn.textContent = patch.optionalLabel || 'Extra cable';
      setPressed(wobbleBtn, extras);
    }
    clearBtn.disabled = !traceRoot;

    if (trace && trace.root) {
      status.textContent = describeTrace(traceRoot, cables);
    } else {
      const extraNote = hasOptional
        ? (extras
          ? ` The extra cable is in, so ${patch.optionalNote}.`
          : ' The extra cable is pulled out — the sound sits still.')
        : '';
      status.textContent = `${patch.name}: ${patch.tagline}${extraNote} Click a station to trace the signal.`;
    }
    return trace;
  }

  render();

  return {
    el: container,
    diagram,
    render,
    selectPreset,
    get preset() { return presetId; },
    get traceRoot() { return traceRoot; },
    setTrace(id) { traceRoot = id || null; return render(); },
    destroy() { diagram.destroy(); container.textContent = ''; },
  };
}

/* ========================================================================== *
 * 6. Demo 2 — the pattern junction interlocking
 * ========================================================================== */

/**
 * Mount the A/B/C/D block yard with cue, bar-advance, hold-fill and split-edit
 * controls, so a class can see Playing vs Queued vs Editing vs Fill at once.
 */
export function mountJunctionDemo(container, options = {}) {
  if (!container) return null;
  const { screen, controls, status } = card(container, {
    kind: 'junction',
    title: options.title || 'Playing, Queued, Editing',
    hint: options.hint
      || 'Cue a pattern and it waits for the bar line. Editing one block never interrupts the one that is playing.',
  });

  const board = h('div', { class: 'sig-board' });
  screen.append(board);
  const diagram = createPatternJunctionDiagram(board, { interactive: false });

  let state = createJunctionDemoState(options.state);
  let step = 0;

  const cueRow = h('div', { class: 'sig-row', role: 'group', 'aria-label': 'Cue a pattern' });
  const cueBtns = JUNCTION_PATTERNS.map((letter, idx) => {
    const b = button(`Cue ${letter}`, { pressed: false, title: `Line the route into block ${letter}` });
    b.addEventListener('click', () => { state = cuePattern(state, idx); render(); });
    cueRow.append(b);
    return b;
  });

  const actRow = h('div', { class: 'sig-row sig-row-tools' });
  const barBtn = button('Advance 1 Bar', { title: 'Run out the bar and take the pre-lined route' });
  barBtn.addEventListener('click', () => {
    state = advanceBar(state);
    step = 0;
    render();
  });
  const fillBtn = button('Hold Fill', { pressed: false, title: 'Press and hold for the beat-4 fill siding' });
  bindHold(fillBtn,
    () => { state = setFill(state, true); render(); },
    () => { if (state.fill) { state = setFill(state, false); render(); } });
  const editBtn = button(`Edit ${JUNCTION_PATTERNS[2]} separately`, { pressed: false });
  editBtn.addEventListener('click', () => { state = toggleEditSplit(state, 2); render(); });
  actRow.append(barBtn, fillBtn, editBtn);

  controls.append(cueRow, actRow);

  function render() {
    diagram.update(junctionDiagramState(state, { step }));
    cueBtns.forEach((b, idx) => setPressed(b,
      state.queued === null ? state.playing === idx : state.queued === idx));
    setPressed(fillBtn, state.fill);
    setPressed(editBtn, state.editing === 2);
    const letter = JUNCTION_PATTERNS[state.queued === null ? state.playing : state.queued];
    barBtn.textContent = state.queued === null ? 'Advance 1 Bar' : `Advance 1 Bar → ${letter}`;
    status.textContent = describeJunction(state);
    return state;
  }

  render();

  return {
    el: container,
    diagram,
    render,
    get state() { return { ...state }; },
    setState(next) { state = createJunctionDemoState(next); return render(); },
    destroy() { diagram.destroy(); container.textContent = ''; },
  };
}

/* ========================================================================== *
 * 7. Demo 3 — speed as slope on the Marey rail
 * ========================================================================== */

const SLOPE_W = 640;
const SLOPE_H = 176;

/** Paint the recessed signal-box rail the diagonal is drawn on. */
function drawSlopeField(g) {
  g.save();
  g.fillStyle = SCREEN_COL.gauge;
  g.fillRect(0, 0, SLOPE_W, SLOPE_H);
  g.strokeStyle = SCREEN_COL.lip;
  g.lineWidth = 2;
  g.strokeRect(1, 1, SLOPE_W - 2, SLOPE_H - 2);
  g.strokeStyle = 'rgba(147,155,159,0.34)';
  g.lineWidth = 1;
  g.strokeRect(6.5, 6.5, SLOPE_W - 13, SLOPE_H - 13);
  g.font = '700 9px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  g.fillStyle = 'rgba(247,242,235,0.62)';
  g.fillText('DISTANCE ALONG THE TAPE ↑', 18, 22);
  g.fillText('TIME →', SLOPE_W - 66, SLOPE_H - 12);
  g.restore();
}

/**
 * Mount the 1840s graphical-timetable rail: a rate is a slope, and that is the
 * whole lesson.
 */
export function mountSlopeDemo(container, options = {}) {
  if (!container) return null;
  const { screen, controls, status } = card(container, {
    kind: 'slope',
    title: options.title || 'Speed as Slope (30s Tape)',
    hint: options.hint
      || 'Distance up the page, time across it. A faster service is simply a steeper line.',
  });

  const canvas = h('canvas', {
    class: 'sig-canvas',
    width: SLOPE_W,
    height: SLOPE_H,
    role: 'img',
    'aria-label': 'Graphic timetable of playback speed: distance along the tape against time.',
  });
  screen.append(canvas);

  const reduced = prefersReducedMotion();
  let rate = SLOPE_SPEEDS.find(s => s.rate === options.rate)?.rate ?? 1;
  let playing = !reduced;
  let playFrac = 0;
  let raf = 0;
  let last = 0;

  const speedRow = h('div', { class: 'sig-row', role: 'group', 'aria-label': 'Playback service' });
  const speedBtns = SLOPE_SPEEDS.map(s => {
    const b = button(s.label, { pressed: s.rate === rate, title: s.why });
    b.addEventListener('click', () => { rate = s.rate; playFrac = 0; render(); });
    speedRow.append(b);
    return b;
  });

  const transportRow = h('div', { class: 'sig-row sig-row-tools' });
  const playBtn = button(playing ? 'Pause' : 'Play', { pressed: playing });
  playBtn.addEventListener('click', () => { playing = !playing; tick(); render(); });
  transportRow.append(playBtn);

  controls.append(speedRow, transportRow);

  function draw() {
    const dpr = Math.max(1, Math.min(3, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) || 1));
    if (canvas.width !== Math.round(SLOPE_W * dpr)) {
      canvas.width = Math.round(SLOPE_W * dpr);
      canvas.height = Math.round(SLOPE_H * dpr);
    }
    canvas.style.width = '100%';
    canvas.style.aspectRatio = `${SLOPE_W} / ${SLOPE_H}`;
    const g = canvas.getContext ? canvas.getContext('2d') : null;
    if (!g) return null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSlopeField(g);
    return drawSpeedSlopeOverlay(g, {
      rate,
      x0: 34,
      x1: SLOPE_W - 34,
      yTop: 32,
      yBot: SLOPE_H - 28,
      playFrac: playing ? playFrac : null,
      col: SCREEN_COL,
    });
  }

  function tick() {
    if (typeof cancelAnimationFrame === 'function' && raf) cancelAnimationFrame(raf);
    raf = 0;
    if (!playing || typeof requestAnimationFrame !== 'function') return;
    last = 0;
    const frame = now => {
      if (!playing) { raf = 0; return; }
      if (last) playFrac = (playFrac + (now - last) / 4000) % 1;
      last = now;
      draw();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  function render() {
    draw();
    for (const [i, b] of speedBtns.entries()) setPressed(b, SLOPE_SPEEDS[i].rate === rate);
    playBtn.textContent = playing ? 'Pause' : 'Play';
    setPressed(playBtn, playing);
    const service = SLOPE_SPEEDS.find(s => s.rate === rate) || SLOPE_SPEEDS[2];
    status.textContent = `${service.short}: ${service.why}`
      + (reduced && !playing ? ' (Motion is paused because this device asks for reduced motion.)' : '');
    canvas.setAttribute('aria-label',
      `Graphic timetable: ${service.short} service. ${service.why}`);
    return service;
  }

  render();
  tick();

  return {
    el: container,
    canvas,
    render,
    draw,
    get rate() { return rate; },
    get playing() { return playing; },
    setRate(next) { rate = next; playFrac = 0; return render(); },
    destroy() {
      playing = false;
      if (typeof cancelAnimationFrame === 'function' && raf) cancelAnimationFrame(raf);
      container.textContent = '';
    },
  };
}

/* ========================================================================== *
 * 8. Auto-mount
 * ========================================================================== */

const MOUNTERS = Object.freeze({
  patch: mountPatchSchematic,
  junction: mountJunctionDemo,
  slope: mountSlopeDemo,
});

/** Mount every `[data-signal-demo]` host under `root`, once each. */
export function mountAllSignalDemos(root = (typeof document !== 'undefined' ? document : null)) {
  const mounted = [];
  if (!root || typeof root.querySelectorAll !== 'function') return mounted;
  for (const el of root.querySelectorAll('[data-signal-demo]')) {
    if (el.dataset.signalMounted === 'true') continue;
    const mount = MOUNTERS[el.getAttribute('data-signal-demo')];
    if (!mount) continue;
    const api = mount(el, { preset: el.getAttribute('data-preset') || undefined });
    if (api) {
      el.dataset.signalMounted = 'true';
      mounted.push(api);
    }
  }
  return mounted;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountAllSignalDemos(), { once: true });
  } else {
    mountAllSignalDemos();
  }
}
