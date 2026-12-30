// Perform Yard — signal-house mimic display for Patch to song.
// Zero dependencies, no DOM access at import time, injected clock.

const PAD_COUNT = 8;
const TRACK_COUNT = 9; // 8 pads + 1 live patch (synth)
const MAX_QUEUE = 3;
const MAX_ACTIVE_TRAINS = 48;
const TRAIN_SAMPLES = 48;
// One clock moves everything. A sound takes two beats to run its siding, two more to reach the gate and two more to reach OUT.
// So it meets the gate exactly one bar after it was heard, when a loop is playing the same thing again: what the filter does
// to that sound now can be drawn on the one that is passing.
const SIDING_BEATS = 2;
const MAIN_BEATS = 4;
const RIDE_LEN = 1024;     // strip chart of the main line: about eight seconds at four readings a frame
const READINGS = 4;        // readings taken from each feed
const EPS = 0.004;

const DEFAULT_COL = Object.freeze({
  ink: '#F7F2EB',
  sound: '#FF6E50',
  soundHi: '#F4C83B',
  time: '#F4C83B',
  mod: '#5EB9F0',
  screen: '#14191E',
  grid: '#3A4550',
  off: '#6B7784',
  hair: '#495560',
  gauge: '#14191E',
  fontUI: '"Familjen Grotesk", system-ui, sans-serif',
  fontMono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
});

const DEFAULT_AMP = new Float32Array(96);
const DEFAULT_TEETH = new Float32Array(96);
for (let i = 0; i < 96; i++) {
  const t = i / 95;
  DEFAULT_AMP[i] = Math.exp(-3.2 * t) * Math.min(1, t * 14);
  DEFAULT_TEETH[i] = 0.25;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function num(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function bool(v) {
  return Boolean(v);
}

function expApproach(cur, target, dtSec, tauSec) {
  if (tauSec <= 0 || dtSec <= 0) return target;
  const k = 1 - Math.exp(-dtSec / tauSec);
  const next = cur + (target - cur) * k;
  return Math.abs(target - next) < EPS ? target : next;
}

function normalizeCol(col) {
  if (!col || typeof col !== 'object') return DEFAULT_COL;
  return {
    ink: typeof col.ink === 'string' && col.ink ? col.ink : DEFAULT_COL.ink,
    sound: typeof col.sound === 'string' && col.sound ? col.sound : DEFAULT_COL.sound,
    soundHi: typeof col.soundHi === 'string' && col.soundHi ? col.soundHi : DEFAULT_COL.soundHi,
    time: typeof col.time === 'string' && col.time ? col.time : DEFAULT_COL.time,
    mod: typeof col.mod === 'string' && col.mod ? col.mod : DEFAULT_COL.mod,
    screen: typeof col.screen === 'string' && col.screen ? col.screen : DEFAULT_COL.screen,
    grid: typeof col.grid === 'string' && col.grid ? col.grid : DEFAULT_COL.grid,
    off: typeof col.off === 'string' && col.off ? col.off : DEFAULT_COL.off,
    hair: typeof col.hair === 'string' && col.hair ? col.hair : DEFAULT_COL.hair,
    gauge: typeof col.gauge === 'string' && col.gauge ? col.gauge : DEFAULT_COL.gauge,
    fontUI: typeof col.fontUI === 'string' && col.fontUI ? col.fontUI : DEFAULT_COL.fontUI,
    fontMono: typeof col.fontMono === 'string' && col.fontMono ? col.fontMono : DEFAULT_COL.fontMono,
  };
}

function copyProfile(src, dst, fallback) {
  const len = src && typeof src.length === 'number' ? src.length : 0;
  if (len <= 0) {
    for (let i = 0; i < TRAIN_SAMPLES; i++) {
      const idx = Math.min(fallback.length - 1, Math.round((i / (TRAIN_SAMPLES - 1)) * (fallback.length - 1)));
      dst[i] = fallback[idx];
    }
    return;
  }
  for (let i = 0; i < TRAIN_SAMPLES; i++) {
    const idx = Math.min(len - 1, Math.round((i / (TRAIN_SAMPLES - 1)) * (len - 1)));
    const v = src[idx];
    dst[i] = typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : 0;
  }
}

function profilePeak(arr) {
  let peak = 0;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] > peak) peak = arr[i];
  }
  return peak;
}

function sanitizeFeed(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const rawPads = Array.isArray(f.pads) ? f.pads : [];
  const pads = new Array(PAD_COUNT);
  for (let i = 0; i < PAD_COUNT; i++) {
    const p = rawPads[i];
    if (!p || typeof p !== 'object') {
      pads[i] = null;
      continue;
    }
    const rawPos = p.pos;
    const pos = typeof rawPos === 'number' && Number.isFinite(rawPos) ? clamp(rawPos, 0, 1) : null;
    const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : `Pad ${i + 1}`;
    const bright = clamp(num(p.bright, 0.35), 0, 1);
    const sec = clamp(num(p.sec, 0.3), 0.03, 6);
    const rev = bool(p.rev);
    const held = bool(p.held);
    const amp = p.amp && typeof p.amp.length === 'number' ? p.amp : null;
    const teeth = p.teeth && typeof p.teeth.length === 'number' ? p.teeth : null;
    const gain = clamp(num(p.gain, 1), 0, 1);
    pads[i] = { name, pos, bright, sec, rev, held, gain, amp, teeth };
  }
  const rawSynth = f.synth && typeof f.synth === 'object' ? f.synth : {};
  const synth = {
    on: bool(rawSynth.on),
    level: clamp(num(rawSynth.level, 0), 0, 1),
  };
  const rawDesk = f.desk && typeof f.desk === 'object' ? f.desk : {};
  const lever = rawDesk.lever === 'brake' || rawDesk.lever === 'wash' ? rawDesk.lever : null;
  const desk = {
    filter: bool(rawDesk.filter),
    x: clamp(num(rawDesk.x, 1), 0, 1),
    y: clamp(num(rawDesk.y, 0), 0, 1),
    lever,
  };
  const mix = f.mix && typeof f.mix.length === 'number' && f.mix.length > 0 ? f.mix : null;
  const rawStep = num(f.step, -1);
  const step = rawStep >= 0 && rawStep <= 15 ? Math.floor(rawStep) : -1;
  return {
    alive: bool(f.alive),
    playing: bool(f.playing),
    mode: f.mode === 'song' ? 'song' : 'loop',
    bpm: clamp(num(f.bpm, 110), 30, 260),
    swing: clamp(num(f.swing, 0), 0, 1),
    step,
    bar: Math.max(0, Math.floor(num(f.bar, 0))),
    block: Math.floor(num(f.block, -1)),
    level: clamp(num(f.level, 0), 0, 1),
    mix,
    pads,
    synth,
    desk,
  };
}

/**
 * Pure geometry layout for the Perform yard (340x150 to 1900x600+).
 * Zero DOM dependencies, zero overlapping boxes.
 */
/** `present` is a bit mask of the loaded pads. Only they get a siding, so a few sounds are drawn large. */
export function computeYardLayout(rawW, rawH, present = 255) {
  const w = Math.max(320, Math.round(num(rawW, 800)));
  const h = Math.max(72, Math.round(num(rawH, 320)));

  const compact = w < 540;
  const wide = w > 1000;
  const fontSize = wide ? 14 : Math.max(11, Math.min(13, Math.round(h / 28)));
  const outFontSize = wide ? 14 : 11;

  const padX = wide ? Math.round(clamp(w * 0.015, 16, 28)) : compact ? 6 : 12;
  const padY = wide ? Math.round(clamp(h * 0.04, 14, 24)) : h < 200 ? 6 : 10;

  // Determine vertical pitch while guaranteeing the 45-degree ladder fits horizontally.
  const usableH = Math.max(60, h - padY * 2);
  const rows = []; // track index -> row, from the top
  for (let i = 0; i < PAD_COUNT; i++) if (present >> i & 1) rows.push(i);
  rows.push(PAD_COUNT);
  const arms = Math.max(1, (rows.length - 1) / 2);
  const rawPitch = Math.min(64, usableH / rows.length);
  const maxLadderW = Math.max(44, Math.floor(w * (compact ? 0.21 : 0.16)));
  const rowPitch = Math.min(rawPitch, maxLadderW / arms);
  const totalTrackH = rowPitch * rows.length;
  const topY = Math.round((h - totalTrackH) / 2 + rowPitch / 2);
  const mainY = topY + ((rows.length - 1) / 2) * rowPitch; // the main line runs through the middle of them

  // Horizontal zones (left to right)
  const labelW = compact ? 22 : wide ? Math.round(clamp(w * 0.095, 96, 136)) : Math.round(clamp(w * 0.11, 64, 92));
  const labelX0 = padX;
  const labelX1 = labelX0 + labelW;
  const sidingX0 = labelX1 + (compact ? 4 : 8);

  const platformW = compact ? 40 : wide ? Math.round(clamp(w * 0.075, 84, 118)) : Math.round(clamp(w * 0.09, 58, 78));
  const platformX = w - padX - platformW;

  const ladderW = Math.round(arms * rowPitch);
  const signalGap = compact ? 14 : wide ? 32 : 20;

  // Allocate remaining horizontal width between siding (behind signal) and main line.
  const availableMid = Math.max(120, platformX - sidingX0 - ladderW - signalGap);
  const sidingRatio = compact ? 0.34 : 0.29;
  const queueW = Math.max(compact ? 56 : 80, Math.round(availableMid * sidingRatio));

  const signalX = sidingX0 + queueW;
  const ladderStartX = signalX + signalGap;
  const mergeX = ladderStartX + ladderW;

  const mainX0 = mergeX;
  const mainX1 = Math.max(mainX0 + 60, platformX - (compact ? 6 : 12));
  const mainLen = mainX1 - mainX0;

  const gateW = Math.round(clamp(mainLen * (compact ? 0.22 : 0.14), compact ? 24 : 40, 86));
  const gateCx = Math.round(mainX0 + mainLen * 0.5);
  const gateX0 = Math.round(gateCx - gateW / 2);
  const gateX1 = gateX0 + gateW;
  const gateMaxHalfH = usableH * (compact ? 0.42 : 0.36);

  // Platform & OUT gauge geometry
  const platInnerPad = compact ? 4 : 8;
  const outLabelH = outFontSize + (compact ? 4 : 6);
  const gaugeW = compact ? 16 : wide ? 30 : 22;
  const gaugeX = Math.round(platformX + (platformW - gaugeW) / 2);
  const gaugeY = Math.round(padY + (compact ? 2 : 6));
  const gaugeH = Math.max(36, Math.round(h - padY * 2 - outLabelH - (compact ? 6 : 12)));
  const outLabelY = gaugeY + gaugeH + (compact ? 3 : 6);

  // Hit-test target widths (at least 44px where space allows, strictly disjoint)
  const desiredHitW = 44;
  const maxSigLeft = Math.max(sidingX0 + 16, signalX - desiredHitW / 2);
  const sigHitX0 = Math.round(Math.min(signalX - 14, maxSigLeft));
  const sigHitX1 = Math.round(Math.min(mergeX - 4, sigHitX0 + desiredHitW));
  const sigHitW = Math.max(24, sigHitX1 - sigHitX0);

  const tracks = new Array(TRACK_COUNT).fill(null);
  for (let row = 0; row < rows.length; row++) {
    const i = rows[row];
    const y = topY + row * rowPitch;
    const isSynth = i === PAD_COUNT;
    const dy = Math.abs(y - mainY);
    // Exact 45-degree ladder: switchX = mergeX - |y - mainY|
    const switchX = Math.round(mergeX - dy);
    const labelH = Math.min(rowPitch - 2, fontSize + 4);
    const labelBox = {
      x: labelX0,
      y: Math.round(y - labelH / 2),
      w: labelW,
      h: Math.max(fontSize, Math.round(labelH)),
    };

    const hitY = y - rowPitch / 2;
    const hitH = rowPitch;
    const hitSignal = isSynth
      ? null
      : { x: sigHitX0, y: hitY, w: sigHitW, h: hitH };
    const hitSiding = isSynth
      ? null
      : { x: labelX0, y: hitY, w: Math.max(20, sigHitX0 - labelX0), h: hitH };

    // Total path length from sidingX0 -> switchX -> mergeX (diagonal = dy * sqrt(2))
    const straightLen = Math.max(1, switchX - sidingX0);
    const diagLen = dy * Math.SQRT2;
    const totalLen = straightLen + diagLen;

    tracks[i] = {
      index: i,
      isSynth,
      y,
      labelBox,
      sidingX0,
      signalX: isSynth ? null : signalX,
      switchX,
      mergeX,
      mainY,
      straightLen,
      diagLen,
      totalLen,
      signalFrac: clamp((signalX - sidingX0) / totalLen, 0.1, 0.85),
      switchFrac: clamp(straightLen / totalLen, 0.2, 1),
      hitSignal,
      hitSiding,
    };
  }

  return {
    w,
    h,
    compact,
    wide,
    fontSize,
    outFontSize,
    padX,
    padY,
    rowPitch,
    mainY,
    labelRect: { x: labelX0, y: padY, w: labelW, h: usableH },
    sidingX0,
    signalX,
    ladderStartX,
    mergeX,
    gate: { x0: gateX0, x1: gateX1, w: gateW, cx: gateCx, y: mainY, maxHalfH: gateMaxHalfH },
    main: {
      x0: mainX0,
      x1: mainX1,
      y: mainY,
      preX0: mainX0,
      preX1: gateX0,
      postX0: gateX1,
      postX1: mainX1,
    },
    platform: {
      x: platformX,
      y: padY,
      w: platformW,
      h: usableH,
      gauge: { x: gaugeX, y: gaugeY, w: gaugeW, h: gaugeH },
      label: { x: platformX + platInnerPad, y: outLabelY, w: platformW - platInnerPad * 2, h: outLabelH },
    },
    tracks,
  };
}

/**
 * Sample a point (x, y) and tangent unit vector (tx, ty) at normalized progress s in [0, 1]
 * along a track from sidingX0 -> switchX -> (mergeX, mainY).
 */
function sampleTrackPoint(track, s, out) {
  const clamped = clamp(s, 0, 1);
  const dist = clamped * track.totalLen;
  if (dist <= track.straightLen || track.diagLen < 0.5) {
    out.x = track.sidingX0 + dist;
    out.y = track.y;
    out.tx = 1;
    out.ty = 0;
  } else {
    const d = dist - track.straightLen;
    const t = clamp(d / track.diagLen, 0, 1);
    const dy = track.mainY - track.y;
    const signY = dy >= 0 ? 1 : -1;
    out.x = track.switchX + (track.mergeX - track.switchX) * t;
    out.y = track.y + dy * t;
    out.tx = Math.SQRT1_2;
    out.ty = signY * Math.SQRT1_2;
  }
  return out;
}

function truncateLabel(g, text, maxW) {
  if (!text) return '';
  if (typeof g.measureText !== 'function') {
    const approx = Math.max(1, Math.floor(maxW / 8));
    return text.length > approx ? text.slice(0, Math.max(1, approx - 1)) + '…' : text;
  }
  if (g.measureText(text).width <= maxW) return text;
  let lo = 1;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (g.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + '…';
}

export function createPerformYard(opts = {}) {
  let reducedMotion = bool(opts && opts.reducedMotion);
  let lastIngestNow = null;
  let lastFrameNow = null;
  let nextTrainId = 1;
  let isActive = false;

  // Latest sanitized feed snapshot
  let feedState = sanitizeFeed(null);

  // Per-pad tracking state
  const padState = Array.from({ length: PAD_COUNT }, (_, i) => ({
    index: i,
    present: false,
    name: `Pad ${i + 1}`,
    prevPos: null,
    pos: null,
    held: false,
    bright: 0.35,
    sec: 0.3,
    rev: false,
    level: 0,
    arm: 0,        // 0 = clear (down), 1 = stop (raised)
    pointThrow: 0, // 0 = main/straight, 1 = switched to siding
    queue: [],     // up to MAX_QUEUE held trains
    amp: new Float32Array(TRAIN_SAMPLES),
    teeth: new Float32Array(TRAIN_SAMPLES),
  }));

  // Live synth track state (track 8)
  const synthState = {
    on: false,
    targetLevel: 0,
    level: 0,
    pointThrow: 0,
    phase: 0,
  };

  // Active moving trains on sidings/ladder
  const activeTrains = [];

  // Main line & gate smoothed state
  const mainState = {
    level: 0,
    peak: 0,
    peakHoldUntil: 0,
    clock: 0,      // beats since the start, moved on by frame()
    tick: 0,       // counts readings, so that the teeth ride along with the sound
  };
  // What has gone onto the main line: when, how loud, how rough, and at that moment how much the desk let through,
  // how much was ringing on by itself, and how rough the finished mix was.
  const floats = () => new Float32Array(RIDE_LEN);
  const ride = { at: new Float64Array(RIDE_LEN), into: floats(), live: floats(), rough: floats(), gain: floats(), tail: floats(), smooth: floats(), n: 0, last: -1 };
  // How loud the finished mix is for a given amount of sound, learned while nothing is filtering it.
  const mixing = { scale: 0.7, gain: 1, peak: 0 };

  const gateState = {
    filter: false,
    x: 1,
    y: 0,
    lever: null,
    aperture: 0.96,  // 0.16..1.0
    sharpness: 0,    // 0..1
    brake: 0,        // 0..1
    wash: 0,         // 0..1
  };

  const beatPosts = []; // clock readings of the last beats
  let lastStep = -1;

  // Cached layout for repeated calls at the same size
  let cachedLayout = null;
  let mask = 255, cachedMask = -1; // the loaded pads, as bits
  let cachedW = -1;
  let cachedH = -1;

  // Scratch point for drawing (zero allocation)
  const scratchPt = { x: 0, y: 0, tx: 1, ty: 0 };
  const scratchTopX = new Float32Array(TRAIN_SAMPLES);
  const scratchTopY = new Float32Array(TRAIN_SAMPLES);
  const scratchBotX = new Float32Array(TRAIN_SAMPLES);
  const scratchBotY = new Float32Array(TRAIN_SAMPLES);
  const rideTopX = new Float32Array(RIDE_LEN), rideTopY = new Float32Array(RIDE_LEN);
  const rideBotX = new Float32Array(RIDE_LEN), rideBotY = new Float32Array(RIDE_LEN);

  function getLayout(w, h) {
    const rw = Math.max(320, Math.round(num(w, 800)));
    const rh = Math.max(72, Math.round(num(h, 320)));
    if (cachedLayout && cachedW === rw && cachedH === rh && cachedMask === mask) return cachedLayout;
    cachedMask = mask;
    cachedW = rw;
    cachedH = rh;
    cachedLayout = computeYardLayout(rw, rh, mask);
    return cachedLayout;
  }

  function makeTrain(padIdx, ps, now, held) {
    const amp = new Float32Array(TRAIN_SAMPLES);
    const teeth = new Float32Array(TRAIN_SAMPLES);
    amp.set(ps.amp);
    teeth.set(ps.teeth);
    const peak = Math.max(0.22, profilePeak(amp) * ps.gain);
    return {
      id: nextTrainId++,
      pad: padIdx,
      isSynth: false,
      progress: 0,
      sec: clamp(ps.sec, 0.03, 8),
      lengthNorm: 0,     // share of the siding, set from the tempo in frame()
      cut: 1,            // how much of the sound has been, or will be, heard
      ghost: false,      // let go from a signal: runs out empty, because it was never heard
      loudness: peak,
      bright: ps.bright,
      rev: ps.rev,
      held: bool(held),
      queued: bool(held),
      queueSlot: 0,
      bornAt: now,
      releaseDelay: 0,
      amp,
      teeth,
    };
  }

  function ingest(rawFeed, rawNow) {
    const now = num(rawNow, lastIngestNow !== null ? lastIngestNow + 33 : 0);
    lastIngestNow = now;
    const f = sanitizeFeed(rawFeed);
    feedState = f;

    // Update pads, detect new strikes / retriggers, manage held queues & releases
    for (let i = 0; i < PAD_COUNT; i++) {
      const p = f.pads[i];
      const ps = padState[i];
      if (!p) {
        ps.present = false;
        ps.prevPos = null;
        ps.pos = null;
        ps.held = false;
        ps.queue.length = 0;
        continue;
      }

      const wasHeld = ps.held;
      ps.present = true;
      ps.name = p.name;
      ps.bright = p.bright;
      ps.sec = p.sec;
      ps.rev = p.rev;
      ps.gain = p.gain;
      ps.held = p.held;

      if (p.amp) copyProfile(p.amp, ps.amp, DEFAULT_AMP);
      else if (ps.prevPos === null) copyProfile(null, ps.amp, DEFAULT_AMP);

      if (p.teeth) copyProfile(p.teeth, ps.teeth, DEFAULT_TEETH);
      else if (ps.prevPos === null) copyProfile(null, ps.teeth, DEFAULT_TEETH);

      // Strike / retrigger detection:
      // pos becoming non-null from null, OR jumping back toward 0 (curPos < prevPos - 0.04)
      const struck =
        p.pos !== null &&
        (ps.prevPos === null || p.pos < ps.prevPos - 0.04);

      // A new strike, a stop or a hold ends the sound before it, so its train ends there too.
      if (ps.riding && (struck || p.pos === null || p.held)) {
        const u = ps.riding.progress / Math.max(1e-4, ps.riding.lengthNorm);
        if (u < 1) ps.riding.cut = Math.max(0.04, u);
        ps.riding = null;
      }

      if (struck) {
        if (p.held) {
          // Queue behind stop signal, up to MAX_QUEUE (3)
          if (ps.queue.length < MAX_QUEUE) {
            const tr = makeTrain(i, ps, now, true);
            tr.queueSlot = ps.queue.length;
            ps.queue.push(tr);
          } else {
            // Refresh the newest queued slot to reflect latest strike while staying capped at 3
            const tr = makeTrain(i, ps, now, true);
            tr.queueSlot = MAX_QUEUE - 1;
            ps.queue[MAX_QUEUE - 1] = tr;
          }
        } else {
          const tr = makeTrain(i, ps, now, false);
          if (activeTrains.length >= MAX_ACTIVE_TRAINS) activeTrains.shift();
          activeTrains.push(tr);
          tr.progress = (p.pos * tr.sec * f.bpm) / 60 / SIDING_BEATS; // it was struck a moment before this reading
          ps.riding = tr;
        }
      }

      // Release queued trains when held transitions from true -> false
      if (wasHeld && !p.held && ps.queue.length > 0) {
        for (let q = 0; q < ps.queue.length; q++) {
          const tr = ps.queue[q];
          tr.held = false;
          tr.queued = false;
          tr.ghost = true;
          // Start right behind the signal so it visibly rolls past the lowered arm
          tr.progress = Math.max(0.28, 0.42 - q * 0.14);
          tr.releaseDelay = q * 0.09;
          if (activeTrains.length >= MAX_ACTIVE_TRAINS) activeTrains.shift();
          activeTrains.push(tr);
        }
        ps.queue.length = 0;
      }

      ps.prevPos = p.pos;
      ps.pos = p.pos;
    }

    mask = padState.reduce((m, ps, i) => m | (ps.present ? 1 << i : 0), 0);
    readings(f, now);
    if (f.playing && f.step >= 0 && f.step !== lastStep && f.step % 4 === 0) { beatPosts.push(mainState.clock); if (beatPosts.length > 8) beatPosts.shift(); }
    lastStep = f.playing ? f.step : -1;

    // Update synth state
    synthState.on = f.synth.on;
    synthState.targetLevel = f.synth.on ? f.synth.level : 0;

    // Update desk gate targets
    gateState.filter = f.desk.filter;
    gateState.x = f.desk.x;
    gateState.y = f.desk.y;
    gateState.lever = f.desk.lever;
  }

  /** Put what is sounding now onto the main line: the pads and the patch going in, and the finished mix coming out. */
  function readings(f, now) {
    if (reducedMotion) return;
    const beat = f.bpm / 60000;
    const since = ride.last < 0 ? 33 : clamp(now - ride.last, 4, 80);
    ride.last = now;
    // frame() moves the clock; this feed may arrive a little after the last frame
    const at = mainState.clock + (lastFrameNow === null ? 0 : clamp(now - lastFrameNow, 0, 80) * beat);
    const mix = f.alive && f.mix ? f.mix : null;
    let turns = 0, peak = 0;
    if (mix) for (let i = 1; i < mix.length; i++) { if (mix[i] * mix[i - 1] < 0) turns++; peak = Math.max(peak, Math.abs(mix[i]) || 0); }
    else if (f.alive) peak = f.level;
    const smooth = mix ? clamp(turns / (mix.length * 0.18), 0, 1) : 0;
    const before = mixing.peak;
    mixing.peak = peak;
    const plain = !f.desk.filter && !f.desk.lever;
    for (let k = READINGS - 1; k >= 0; k--) {
      const ago = (since * k) / READINGS;
      let into = 0, rough = 0;
      for (let i = 0; i < PAD_COUNT; i++) {
        const p = f.pads[i];
        if (!p || p.pos === null || p.held) continue;
        const q = p.pos - ago / 1000 / Math.max(0.03, p.sec);
        if (q < 0) continue;
        const a = padState[i].amp[Math.min(TRAIN_SAMPLES - 1, Math.floor((p.rev ? 1 - q : q) * TRAIN_SAMPLES))] * p.gain;
        into += a * a;
        rough = Math.max(rough, a * p.bright);
      }
      const live = f.synth.on && f.alive ? f.synth.level * 0.55 : 0;
      into = Math.min(1, Math.sqrt(into + live * live));
      const out = before + (peak - before) * ((READINGS - k) / READINGS);
      if (into > 0.15) {
        const share = clamp(out / into, 0, 3);
        if (plain) mixing.scale += (share - mixing.scale) * 0.02;
        mixing.gain += (clamp(share / Math.max(0.05, mixing.scale), 0, 1.4) - mixing.gain) * 0.18;
      }
      const j = ride.n++ % RIDE_LEN;
      ride.at[j] = at - ago * beat;
      ride.into[j] = into;
      ride.live[j] = live;
      ride.rough[j] = clamp(rough + live * 0.4, 0, 1);
      ride.gain[j] = plain ? 1 : mixing.gain;
      ride.tail[j] = clamp((out - into * mixing.scale * 1.15) / Math.max(0.2, mixing.scale), 0, 1);
      ride.smooth[j] = smooth;
    }
  }

  function stepModel(rawNow) {
    const now = num(rawNow, lastFrameNow !== null ? lastFrameNow + 16.67 : (lastIngestNow ?? 0));
    const dtMs = lastFrameNow === null ? 0 : clamp(now - lastFrameNow, 0, 200);
    const dt = dtMs / 1000;
    lastFrameNow = now;

    const f = feedState;
    const instant = reducedMotion || dt === 0;

    // 1. Advance the clock and the trains. After a stop the line clears a little faster.
    const beats = (dt * f.bpm) / 60 * (f.alive || f.playing ? 1 : 1.85);
    mainState.clock += beats;
    if (reducedMotion) {
      // No travel in reduced motion: clear traveling trains when silent, or snap-expire quickly
      for (let i = activeTrains.length - 1; i >= 0; i--) {
        const tr = activeTrains[i];
        const ps = padState[tr.pad];
        if (!ps || ps.pos === null) activeTrains.splice(i, 1);
      }
    } else {
      for (let i = activeTrains.length - 1; i >= 0; i--) {
        const tr = activeTrains[i];
        if (tr.releaseDelay > 0) {
          tr.releaseDelay = Math.max(0, tr.releaseDelay - dt);
          continue;
        }
        tr.lengthNorm = clamp((tr.sec * f.bpm) / 60 / SIDING_BEATS, 0.03, 2);
        tr.progress += beats / SIDING_BEATS;
        // Remove once the tail of the train has merged past the throat (1.0 + lengthNorm)
        if (tr.progress - tr.lengthNorm * tr.cut >= 1.01) {
          activeTrains.splice(i, 1);
        }
      }
    }

    // 2. Smooth pad levels, signal arms, and point throws
    let anyMoving = activeTrains.length > 0 && !reducedMotion;
    for (let i = 0; i < PAD_COUNT; i++) {
      const ps = padState[i];
      const targetArm = ps.present && ps.held ? 1 : 0;
      ps.arm = instant ? targetArm : expApproach(ps.arm, targetArm, dt, 0.06);
      if (Math.abs(ps.arm - targetArm) > EPS) anyMoving = true;

      // Pad instantaneous loudness (for track lighting and reduced-motion level bars)
      let targetLvl = 0;
      if (ps.present && ps.pos !== null && !ps.held) {
        const idx = Math.min(TRAIN_SAMPLES - 1, Math.floor((ps.rev ? 1 - ps.pos : ps.pos) * (TRAIN_SAMPLES - 1)));
        targetLvl = clamp(ps.amp[idx] * 1.1, 0.15, 1);
      }
      ps.level = instant ? targetLvl : expApproach(ps.level, targetLvl, dt, targetLvl > ps.level ? 0.025 : 0.11);
      if (ps.level > EPS) anyMoving = true;

      // Point throw: aligned (1) when a train on this pad is approaching/crossing the switch
      let wantThrow = 0;
      if (reducedMotion) {
        wantThrow = ps.present && ps.pos !== null && !ps.held ? 1 : 0;
      } else {
        for (let k = 0; k < activeTrains.length; k++) {
          const tr = activeTrains[k];
          if (tr.pad !== i) continue;
          // Train head near switch until tail clears merge
          if (tr.progress >= 0.5 && tr.progress - tr.lengthNorm * tr.cut <= 1.0) {
            wantThrow = 1;
            break;
          }
        }
      }
      ps.pointThrow = instant ? wantThrow : expApproach(ps.pointThrow, wantThrow, dt, wantThrow > ps.pointThrow ? 0.04 : 0.12);
      if (Math.abs(ps.pointThrow - wantThrow) > EPS) anyMoving = true;
    }

    // 3. Smooth synth track
    const synthTarget = synthState.on ? synthState.targetLevel : 0;
    synthState.level = instant ? synthTarget : expApproach(synthState.level, synthTarget, dt, synthTarget > synthState.level ? 0.04 : 0.12);
    const synthWantThrow = synthState.level > 0.03 ? 1 : 0;
    synthState.pointThrow = instant ? synthWantThrow : expApproach(synthState.pointThrow, synthWantThrow, dt, 0.08);
    if (!reducedMotion && synthState.level > EPS) {
      anyMoving = true;
    }
    if (synthState.level > EPS || Math.abs(synthState.pointThrow - synthWantThrow) > EPS) anyMoving = true;

    // 4. Smooth gate parameters
    const targetBrake = gateState.lever === 'brake' ? 1 : 0;
    const targetWash = gateState.lever === 'wash' ? 1 : 0;
    const targetSharp = gateState.filter ? gateState.y : 0;
    let targetAperture = 0.96;
    if (gateState.lever === 'brake') {
      targetAperture = 0.18;
    } else if (gateState.lever === 'wash') {
      targetAperture = 1.0;
    } else if (gateState.filter) {
      targetAperture = 0.22 + gateState.x * 0.66;
    }

    gateState.brake = instant ? targetBrake : expApproach(gateState.brake, targetBrake, dt, 0.06);
    gateState.wash = instant ? targetWash : expApproach(gateState.wash, targetWash, dt, 0.08);
    gateState.sharpness = instant ? targetSharp : expApproach(gateState.sharpness, targetSharp, dt, 0.07);
    gateState.aperture = instant ? targetAperture : expApproach(gateState.aperture, targetAperture, dt, 0.07);

    if (
      Math.abs(gateState.brake - targetBrake) > EPS ||
      Math.abs(gateState.wash - targetWash) > EPS ||
      Math.abs(gateState.sharpness - targetSharp) > EPS ||
      Math.abs(gateState.aperture - targetAperture) > EPS
    ) {
      anyMoving = true;
    }

    // 5. Smooth main line level, peak, and waveform
    const targetLevel = f.alive || f.playing ? f.level : 0;
    mainState.level = instant ? targetLevel : expApproach(mainState.level, targetLevel, dt, targetLevel > mainState.level ? 0.03 : 0.14);
    if (mainState.level >= mainState.peak) {
      mainState.peak = mainState.level;
      mainState.peakHoldUntil = now + 420;
    } else if (now > mainState.peakHoldUntil) {
      mainState.peak = instant ? mainState.level : expApproach(mainState.peak, mainState.level, dt, 0.22);
    }
    if (mainState.level > EPS || mainState.peak > EPS) anyMoving = true;

    // The line is busy until the last sound on it has reached OUT
    if (!reducedMotion && ride.n) {
      for (let k = Math.max(0, ride.n - RIDE_LEN); k < ride.n && !anyMoving; k++) {
        const j = k % RIDE_LEN;
        if (mainState.clock - ride.at[j] < SIDING_BEATS + MAIN_BEATS && (ride.into[j] > 0.02 || ride.tail[j] > 0.02)) anyMoving = true;
      }
    }

    // Active status: false when everything has settled
    isActive = bool(f.alive || f.playing || anyMoving);

    // Build snapshot objects
    const sidings = new Array(TRACK_COUNT);
    const signals = new Array(PAD_COUNT);
    for (let i = 0; i < PAD_COUNT; i++) {
      const ps = padState[i];
      sidings[i] = {
        index: i,
        isSynth: false,
        present: ps.present,
        name: ps.name,
        held: ps.held,
        active: ps.pos !== null && !ps.held,
        level: ps.level,
        bright: ps.bright,
        sec: ps.sec,
        rev: ps.rev,
        pointThrow: ps.pointThrow,
        queueCount: ps.queue.length,
      };
      signals[i] = {
        pad: i,
        present: ps.present,
        held: ps.held,
        arm: ps.arm,
        queueCount: ps.queue.length,
      };
    }
    sidings[PAD_COUNT] = {
      index: PAD_COUNT,
      isSynth: true,
      present: true,
      name: 'SYNTH',
      held: false,
      active: synthState.on && synthState.level > EPS,
      level: synthState.level,
      bright: 0.65,
      sec: 0.5,
      rev: false,
      pointThrow: synthState.pointThrow,
      queueCount: 0,
    };

    // Combine active trains and queued trains into frame.trains
    const trains = [];
    for (let i = 0; i < activeTrains.length; i++) {
      trains.push(activeTrains[i]);
    }
    for (let i = 0; i < PAD_COUNT; i++) {
      const q = padState[i].queue;
      for (let j = 0; j < q.length; j++) {
        trains.push(q[j]);
      }
    }

    return {
      active: isActive,
      reducedMotion,
      sidings,
      trains,
      main: {
        level: mainState.level,
        peak: mainState.peak,
        clock: mainState.clock,
        alive: f.alive,
        playing: f.playing,
        step: f.step,
        bar: f.bar,
        bpm: f.bpm,
      },
      gate: {
        filter: gateState.filter,
        x: gateState.x,
        y: gateState.y,
        lever: gateState.lever,
        aperture: gateState.aperture,
        sharpness: gateState.sharpness,
        brake: gateState.brake,
        wash: gateState.wash,
      },
      signals,
    };
  }

  function hitTest(w, h, x, y) {
    if (!Number.isFinite(w) || !Number.isFinite(h) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (x < 0 || y < 0 || x > w || y > h) return null;
    const lay = getLayout(w, h);
    for (let i = 0; i < PAD_COUNT; i++) {
      const tr = lay.tracks[i];
      if (!tr) continue;
      const hs = tr.hitSignal;
      if (hs && x >= hs.x && x <= hs.x + hs.w && y >= hs.y && y <= hs.y + hs.h) {
        return { kind: 'signal', pad: i };
      }
      const hd = tr.hitSiding;
      if (hd && x >= hd.x && x <= hd.x + hd.w && y >= hd.y && y <= hd.y + hd.h) {
        return { kind: 'siding', pad: i };
      }
    }
    return null;
  }

  function drawTrainBody(g, track, headProg, lengthNorm, cut, loudness, bright, rev, hollow, amp, teeth, maxHalfH, col) {
    // Only the part that is on the siding: some may not have been played yet, and some may already be on the main line.
    const q0 = clamp((headProg - 1) / lengthNorm, 0, cut);
    const q1 = clamp(headProg / lengthNorm, 0, cut);
    if (q1 - q0 < 1e-3) return;
    const n = TRAIN_SAMPLES;
    const halfH = Math.max(3, maxHalfH * clamp(0.32 + loudness * 0.68, 0.25, 1));

    for (let i = 0; i < n; i++) {
      const q = q1 + (q0 - q1) * (i / (n - 1)); // from the newest part, on the left, to the front of the train
      const s = clamp(headProg - q * lengthNorm, 0, 1);
      sampleTrackPoint(track, s, scratchPt);
      const nx = -scratchPt.ty;
      const ny = scratchPt.tx;

      const sampleIdx = Math.min(n - 1, Math.floor((rev ? 1 - q : q) * n));
      const a = amp[sampleIdx];
      const t = teeth[sampleIdx];

      const notch = i & 1 ? 1 - t * 0.6 : 1;
      const r = Math.max(1, halfH * a * notch * joining(s, track.switchFrac));

      scratchTopX[i] = scratchPt.x + nx * r;
      scratchTopY[i] = scratchPt.y + ny * r;
      scratchBotX[i] = scratchPt.x - nx * r;
      scratchBotY[i] = scratchPt.y - ny * r;
    }

    g.beginPath();
    g.moveTo(scratchTopX[0], scratchTopY[0]);
    for (let i = 1; i < n; i++) g.lineTo(scratchTopX[i], scratchTopY[i]);
    for (let i = n - 1; i >= 0; i--) g.lineTo(scratchBotX[i], scratchBotY[i]);
    g.closePath();

    if (hollow) {
      g.fillStyle = col.screen;
      g.fill();
      g.strokeStyle = col.sound;
      g.lineWidth = 1.6;
      g.stroke();
    } else {
      g.fillStyle = col.sound;
      g.fill();
      if (bright > 0.45) {
        g.strokeStyle = col.soundHi;
        g.lineWidth = 1.2;
        g.stroke();
      }
    }
  }

  /** Trains draw in as they run down the ladder, so that they do not cover each other at the junction. */
  const joining = (s, from) => 1 - 0.68 * clamp((s - from) / Math.max(0.01, 1 - from), 0, 1);

  /** Fill the outline of the recorded sound between two ages, in beats. `at(age)` places it and `loud(reading, x, age)` gives its height. */
  function drawRide(g, from, to, at, loud, teeth, maxHalfH, color) {
    const oldest = Math.max(0, ride.n - RIDE_LEN);
    let n = 0;
    for (let k = ride.n - 1; k >= oldest && n < RIDE_LEN; k--) {
      const j = k % RIDE_LEN;
      const age = mainState.clock - ride.at[j];
      if (age < from) continue;
      if (age > to) break;
      const p = at(age);
      const v = loud(j, p.x, age);
      const half = v < 0.012 ? 0 : Math.max(1, v * maxHalfH * (k & 1 ? 1 - teeth(j, age) * 0.5 : 1));
      rideTopX[n] = p.x - p.ty * half; rideTopY[n] = p.y + p.tx * half;
      rideBotX[n] = p.x + p.ty * half; rideBotY[n] = p.y - p.tx * half;
      n++;
    }
    if (n < 2) return;
    g.beginPath();
    g.moveTo(rideTopX[0], rideTopY[0]);
    for (let i = 1; i < n; i++) g.lineTo(rideTopX[i], rideTopY[i]);
    for (let i = n - 1; i >= 0; i--) g.lineTo(rideBotX[i], rideBotY[i]);
    g.closePath();
    g.fillStyle = color;
    g.fill();
  }

  function draw(g, w, h, frame, rawFeed, rawCol) {
    if (!g || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return;
    const col = normalizeCol(rawCol);
    const lay = getLayout(w, h);
    const fr = frame && typeof frame === 'object' ? frame : stepModel(lastFrameNow ?? 0);
    const sidings = Array.isArray(fr.sidings) ? fr.sidings : [];
    const signals = Array.isArray(fr.signals) ? fr.signals : [];
    const trains = Array.isArray(fr.trains) ? fr.trains : [];
    const main = fr.main || mainState;
    const gate = fr.gate || gateState;
    const isReduced = bool(fr.reducedMotion ?? reducedMotion);

    g.save();
    // 1. Dark signal-house display substrate
    g.fillStyle = col.screen;
    g.fillRect(0, 0, w, h);

    // Subtle double-ruled inner frame
    g.strokeStyle = col.hair;
    g.lineWidth = 1;
    g.strokeRect(0.5, 0.5, w - 1, h - 1);

    // Beat posts ride with the sound, one for each beat, so that the spacing shows the tempo
    if (!isReduced && main.playing) {
      const span = lay.main.x1 - lay.main.x0;
      g.fillStyle = col.time;
      g.globalAlpha = 0.5;
      for (let b = 0; b < beatPosts.length; b++) {
        const u = (mainState.clock - beatPosts[b] - SIDING_BEATS) / MAIN_BEATS;
        if (u < 0 || u > 1) continue;
        g.fillRect(Math.round(lay.main.x0 + u * span), lay.mainY - lay.gate.maxHalfH, 1, lay.gate.maxHalfH * 2);
      }
      g.globalAlpha = 1;
    }

    // 2. Draw the two 45-degree collector ladder rails (upper & lower)
    const topTrack = lay.tracks.find(Boolean);
    const botTrack = lay.tracks[TRACK_COUNT - 1];
    g.strokeStyle = col.grid;
    g.lineWidth = lay.compact ? 2 : 3;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(topTrack.switchX, topTrack.y);
    g.lineTo(lay.mergeX, lay.mainY);
    g.moveTo(botTrack.switchX, botTrack.y);
    g.lineTo(lay.mergeX, lay.mainY);
    g.stroke();

    // 3. Draw sidings (8 pads + 1 synth), labels, switches, and signals
    const railW = lay.compact ? 2 : 3;
    const maxTrainHalfH = clamp(lay.rowPitch * 0.44, 3, 24);

    g.textBaseline = 'middle';
    g.font = `700 ${lay.fontSize}px ${col.fontUI}`;

    for (let i = 0; i < TRACK_COUNT; i++) {
      const tr = lay.tracks[i];
      if (!tr) continue;
      const sd = sidings[i] || { present: false, name: `Pad ${i + 1}`, held: false, active: false, level: 0, pointThrow: 0 };

      // Label
      g.textAlign = lay.compact ? 'center' : 'right';
      const labelText = tr.isSynth
        ? (lay.compact ? 'S' : 'SYNTH')
        : (lay.compact ? String(i + 1) : (truncateLabel(g, sd.name, tr.labelBox.w - 4)));

      if (tr.isSynth) {
        g.fillStyle = sd.active ? col.sound : col.mod;
      } else if (sd.held) {
        g.fillStyle = col.off;
      } else if (sd.active || sd.level > 0.08) {
        g.fillStyle = col.soundHi;
      } else {
        g.fillStyle = col.ink;
      }
      const lx = lay.compact ? tr.labelBox.x + tr.labelBox.w / 2 : tr.labelBox.x + tr.labelBox.w - 2;
      if (lay.rowPitch >= lay.fontSize * 0.95) g.fillText(labelText, lx, tr.y);

      // Loaded pad or Synth siding
      if (sd.held) {
        // Hollow siding: two parallel outline rails with dark interior (never color alone)
        g.strokeStyle = col.off;
        g.lineWidth = 1.25;
        g.beginPath();
        g.moveTo(tr.sidingX0, tr.y - 2.5);
        g.lineTo(tr.switchX, tr.y - 2.5);
        g.moveTo(tr.sidingX0, tr.y + 2.5);
        g.lineTo(tr.switchX, tr.y + 2.5);
        g.stroke();
      } else {
        // Solid track rail
        g.strokeStyle = tr.isSynth
          ? (sd.level > 0.05 ? col.sound : col.mod)
          : (sd.level > 0.08 ? col.sound : col.grid);
        g.lineWidth = railW;
        g.beginPath();
        g.moveTo(tr.sidingX0, tr.y);
        g.lineTo(tr.switchX, tr.y);
        g.stroke();

        // Synth track gets a parallel fine blue control thread to distinguish live patch
        if (tr.isSynth) {
          g.strokeStyle = col.mod;
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(tr.sidingX0, tr.y + 4);
          g.lineTo(tr.switchX - 4, tr.y + 4);
          g.stroke();
        }
      }

      // 45-degree branch highlight when point is thrown (train passing)
      if (sd.pointThrow > 0.05 && !sd.held) {
        g.strokeStyle = col.sound;
        g.lineWidth = railW;
        g.globalAlpha = clamp(0.3 + sd.pointThrow * 0.7, 0, 1);
        g.beginPath();
        g.moveTo(tr.switchX, tr.y);
        g.lineTo(lay.mergeX, lay.mainY);
        g.stroke();
        g.globalAlpha = 1;
      }

      // Mechanical switch / point tongue at (switchX, tr.y) — stays inside the frog, never pokes past the 45° ladder
      if (Math.abs(tr.y - lay.mainY) > 1) {
        const signY = tr.y < lay.mainY ? 1 : -1;
        const tongueLen = lay.compact ? 8 : 13;
        // Pivots from just left of switchX toward the 45° branch when thrown
        const pivotX = tr.switchX - tongueLen * 0.72;
        const endX = tr.switchX + (tongueLen * 0.28) * Math.SQRT1_2 * clamp(sd.pointThrow, 0, 1);
        const endY = tr.y + signY * (tongueLen * 0.55) * clamp(sd.pointThrow, 0, 1);
        g.strokeStyle = sd.pointThrow > 0.2 ? col.mod : col.hair;
        g.lineWidth = lay.compact ? 2 : 2.5;
        g.beginPath();
        g.moveTo(pivotX, tr.y);
        g.lineTo(endX, endY);
        g.stroke();

        // Point pivot dot on the frog
        g.fillStyle = sd.pointThrow > 0.2 ? col.mod : col.off;
        g.beginPath();
        g.arc(tr.switchX, tr.y, lay.compact ? 2 : 2.8, 0, Math.PI * 2);
        g.fill();
      }

      // Reduced-motion static level bar on siding (no travel)
      if (isReduced && !sd.held && sd.level > 0.02) {
        const barMaxW = (tr.isSynth ? tr.switchX : tr.signalX - 8) - tr.sidingX0 - 4;
        const barW = Math.max(4, barMaxW * clamp(sd.level, 0, 1));
        const barH = Math.max(4, maxTrainHalfH * 1.15);
        g.fillStyle = col.sound;
        g.fillRect(tr.sidingX0 + 2, tr.y - barH / 2, barW, barH);
        if (sd.bright > 0.5) {
          g.strokeStyle = col.soundHi;
          g.lineWidth = 1;
          g.strokeRect(tr.sidingX0 + 2, tr.y - barH / 2, barW, barH);
        }
      }

      // Semaphore signal for pads 0..7 (bounded strictly within rowPitch so arms never touch the row above)
      if (!tr.isSynth && sd.present) {
        const sig = signals[i] || { arm: 0, held: false };
        const sx = tr.signalX;
        const sy = tr.y;
        const maxUp = Math.max(4.5, lay.rowPitch * 0.42);
        const postH = Math.min(lay.compact ? 4 : 9, maxUp * 0.55);
        const armLen = Math.min(lay.compact ? 7 : 13, maxUp * 0.95);

        // Signal post
        g.strokeStyle = sig.held ? col.ink : col.off;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(sx, sy + Math.min(4, maxUp * 0.35));
        g.lineTo(sx, sy - postH);
        g.stroke();

        // Semaphore arm: lowered (+18° down-right = clear) -> raised (-32° up-right = stop, never exceeding maxUp)
        const armAngle = 0.28 - sig.arm * 0.85;
        const ax = sx + Math.cos(armAngle) * armLen;
        const ay = Math.max(sy - maxUp, sy - postH + Math.sin(armAngle) * armLen);

        g.strokeStyle = sig.held ? col.ink : col.off;
        g.lineWidth = lay.compact ? 2.2 : 3;
        g.beginPath();
        g.moveTo(sx, sy - postH);
        g.lineTo(ax, ay);
        g.stroke();

        // Stop gate bar & hollow stop disc on rail when held (shape + position, never color alone)
        if (sig.held) {
          const barHalf = Math.min(lay.compact ? 4.5 : 8, maxUp * 0.72);
          g.strokeStyle = col.ink;
          g.lineWidth = lay.compact ? 1.8 : 2.2;
          g.beginPath();
          g.moveTo(sx, sy - barHalf);
          g.lineTo(sx, sy + barHalf);
          g.stroke();

          g.fillStyle = col.screen;
          g.strokeStyle = col.ink;
          g.lineWidth = 1.6;
          g.beginPath();
          g.arc(sx, sy, lay.compact ? 3 : 4.2, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        } else {
          g.fillStyle = col.off;
          g.beginPath();
          g.arc(sx, sy, lay.compact ? 1.8 : 2.4, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // 4. The live patch on its own siding: the last two beats of it, moving along
    if (!isReduced && ride.n) {
      const synthTrack = lay.tracks[PAD_COUNT];
      drawRide(g, 0, SIDING_BEATS, (age) => { sampleTrackPoint(synthTrack, age / SIDING_BEATS, scratchPt); return scratchPt; }, (j, x, age) => ride.live[j] * 1.8 * joining(age / SIDING_BEATS, synthTrack.switchFrac), (j) => ride.rough[j], maxTrainHalfH, col.sound);
    }

    // 5. Draw pad trains (moving trains + hollow queued trains behind held signals)
    for (let i = 0; i < trains.length; i++) {
      const tr = trains[i];
      const track = lay.tracks[tr.pad];
      if (!track) continue;

      if (tr.queued) {
        // Park up to 3 hollow trains neatly behind signalX
        const usableBehind = Math.max(18, track.signalX - track.sidingX0 - (lay.compact ? 8 : 14));
        const slotLen = Math.min(usableBehind / MAX_QUEUE - 2, track.totalLen * tr.lengthNorm);
        const slotLenNorm = clamp(slotLen / track.totalLen, 0.05, 0.22);
        const gapNorm = (lay.compact ? 3 : 6) / track.totalLen;
        const headProg = clamp(
          track.signalFrac - (lay.compact ? 6 : 12) / track.totalLen - tr.queueSlot * (slotLenNorm + gapNorm),
          slotLenNorm + 0.02,
          track.signalFrac - 0.02,
        );
        drawTrainBody(
          g,
          track,
          headProg,
          slotLenNorm,
          1,
          tr.loudness,
          tr.bright,
          tr.rev,
          true,
          tr.amp,
          tr.teeth,
          maxTrainHalfH,
          col,
        );
      } else if (!isReduced) {
        drawTrainBody(
          g,
          track,
          tr.progress,
          Math.max(0.03, tr.lengthNorm),
          tr.cut,
          tr.loudness,
          tr.bright,
          tr.rev,
          tr.ghost,
          tr.amp,
          tr.teeth,
          maxTrainHalfH,
          col,
        );
      }
    }

    // 6. Main line rail & mix waveform (raw before gate, shaped after gate)
    g.strokeStyle = main.level > 0.04 ? col.sound : col.grid;
    g.lineWidth = lay.compact ? 2.5 : 3.5;
    g.beginPath();
    g.moveTo(lay.main.x0, lay.mainY);
    g.lineTo(lay.main.x1, lay.mainY);
    g.stroke();

    // Throat junction node
    g.fillStyle = main.level > 0.04 ? col.sound : col.hair;
    g.beginPath();
    g.arc(lay.mergeX, lay.mainY, lay.compact ? 3 : 4.5, 0, Math.PI * 2);
    g.fill();

    // Step timing pulse on throat (yellow = time) when playing
    if (main.playing && main.step >= 0) {
      const onBeat = main.step % 4 === 0;
      g.strokeStyle = col.time;
      g.lineWidth = onBeat ? 2 : 1;
      g.beginPath();
      g.arc(lay.mergeX, lay.mainY, (lay.compact ? 5.5 : 8) + (onBeat ? 2 : 0), 0, Math.PI * 2);
      g.stroke();
    }

    // The main line: one bar of sound. Left of the gate is what went in, right of it is what came out.
    const openH = Math.max(6, lay.gate.maxHalfH * clamp(gate.aperture, 0.14, 1.0));
    if (!isReduced && ride.n) {
      const span = lay.main.x1 - lay.main.x0;
      const at = (age) => { scratchPt.x = lay.main.x0 + ((age - SIDING_BEATS) / MAIN_BEATS) * span; scratchPt.y = lay.mainY; scratchPt.tx = 1; scratchPt.ty = 0; return scratchPt; };
      // Past the gate, each part of the sound keeps what the desk did to it as it went through.
      const gateAge = SIDING_BEATS + MAIN_BEATS / 2;
      let seen = ride.n - 1;
      const loud = (j, x, age) => {
        const fade = clamp((x - lay.main.x0) / 26, 0.3, 1);
        if (age <= gateAge) return ride.into[j] * fade;
        while (seen > 0 && ride.n - seen < RIDE_LEN && mainState.clock - ride.at[seen % RIDE_LEN] < age - gateAge) seen--;
        const c = seen % RIDE_LEN;
        return Math.min(1, ride.into[j] * ride.gain[c] + ride.tail[c]);
      };
      const teeth = (j, age) => (age <= gateAge ? ride.rough[j] : Math.min(ride.rough[j], ride.smooth[seen % RIDE_LEN] * 1.6));
      drawRide(g, SIDING_BEATS, SIDING_BEATS + MAIN_BEATS, at, loud, teeth, Math.max(12, lay.gate.maxHalfH * 0.92), col.sound);
    }

    // 7. Desk Gate / Tunnel
    const gx0 = lay.gate.x0;
    const gx1 = lay.gate.x1;
    const gcx = lay.gate.cx;
    const maxH = lay.gate.maxHalfH;
    const outerH = maxH + (lay.compact ? 4 : 8);
    // Mouth sharpening as y rises (inward pointed tooth on tunnel mouth)
    const toothDrop = gate.sharpness * Math.min(openH * 0.45, lay.compact ? 7 : 15);
    // Wash flares tunnel walls outward
    const flare = gate.wash * (lay.compact ? 5 : 12);
    const gateActive = gate.filter || gate.brake > 0.05 || gate.wash > 0.05;
    const gateColor = gateActive ? col.mod : col.hair;
    const bevel = lay.compact ? 4 : 8;

    // Upper gate jaw (chamfered tunnel portal in dark iron with blue control outline when active)
    g.fillStyle = col.gauge;
    g.strokeStyle = gateColor;
    g.lineWidth = lay.compact ? 1.6 : 2.2;
    g.beginPath();
    g.moveTo(gx0, lay.mainY - outerH);
    g.lineTo(gx1, lay.mainY - outerH);
    g.lineTo(gx1, lay.mainY - openH - flare);
    if (toothDrop > 0.5) {
      g.lineTo(gcx, lay.mainY - openH + toothDrop);
    } else {
      g.lineTo(gx1 - bevel, lay.mainY - openH);
      g.lineTo(gx0 + bevel, lay.mainY - openH);
    }
    g.lineTo(gx0, lay.mainY - openH - flare * 0.35 - (toothDrop > 0.5 ? 0 : bevel * 0.5));
    g.closePath();
    g.fill();
    g.stroke();

    // Lower gate jaw
    g.beginPath();
    g.moveTo(gx0, lay.mainY + outerH);
    g.lineTo(gx1, lay.mainY + outerH);
    g.lineTo(gx1, lay.mainY + openH + flare);
    if (toothDrop > 0.5) {
      g.lineTo(gcx, lay.mainY + openH - toothDrop);
    } else {
      g.lineTo(gx1 - bevel, lay.mainY + openH);
      g.lineTo(gx0 + bevel, lay.mainY + openH);
    }
    g.lineTo(gx0, lay.mainY + openH + flare * 0.35 + (toothDrop > 0.5 ? 0 : bevel * 0.5));
    g.closePath();
    g.fill();
    g.stroke();

    // Brake clamp bars across the rail when brake lever is engaged
    if (gate.brake > 0.25) {
      const clampX = gcx;
      g.strokeStyle = col.mod;
      g.lineWidth = lay.compact ? 2.2 : 3.2;
      g.beginPath();
      g.moveTo(clampX - 5, lay.mainY - openH);
      g.lineTo(clampX - 5, lay.mainY + openH);
      g.moveTo(clampX + 5, lay.mainY - openH);
      g.lineTo(clampX + 5, lay.mainY + openH);
      g.stroke();
    }

    // Gate status label on non-compact displays (always >= 11px, >= 14px on wide)
    if (!lay.compact) {
      const gateText = gate.brake > 0.4 ? 'BRAKE' : gate.wash > 0.4 ? 'WASH' : 'FILTER';
      g.font = `700 ${lay.outFontSize}px ${col.fontMono}`;
      g.textAlign = 'center';
      g.textBaseline = 'bottom';
      g.fillStyle = gateActive ? col.mod : col.off;
      g.fillText(gateText, gcx, Math.max(lay.outFontSize + 2, lay.mainY - outerH - 4));
    }

    // 8. Terminus Platform & OUT Level Gauge
    const plat = lay.platform;
    const gg = plat.gauge;

    // Platform frame
    g.fillStyle = col.gauge;
    g.strokeStyle = col.hair;
    g.lineWidth = 1.5;
    g.fillRect(plat.x, plat.y, plat.w, plat.h);
    g.strokeRect(plat.x, plat.y, plat.w, plat.h);

    // Gauge well
    g.fillStyle = col.screen;
    g.strokeStyle = col.grid;
    g.lineWidth = 1;
    g.fillRect(gg.x, gg.y, gg.w, gg.h);
    g.strokeRect(gg.x, gg.y, gg.w, gg.h);

    // Segmented level bar (coral = sound; top peak marker in soundHi)
    const effLevel = clamp(main.level * (1 - gate.brake * 0.65), 0, 1);
    const fillH = Math.round(gg.h * effLevel);
    if (fillH > 0) {
      const barY = gg.y + gg.h - fillH;
      g.fillStyle = col.sound;
      g.fillRect(gg.x + 2, barY, Math.max(2, gg.w - 4), fillH);
    }

    // Horizontal gauge scale ticks
    g.strokeStyle = col.screen;
    g.lineWidth = 1;
    const segs = lay.compact ? 5 : 8;
    g.beginPath();
    for (let s = 1; s < segs; s++) {
      const ty = Math.round(gg.y + (gg.h * s) / segs) + 0.5;
      g.moveTo(gg.x + 1, ty);
      g.lineTo(gg.x + gg.w - 1, ty);
    }
    g.stroke();

    // Peak hold marker
    if (main.peak > 0.03) {
      const py = gg.y + gg.h - Math.round(gg.h * clamp(main.peak, 0, 1));
      g.fillStyle = col.time;
      g.fillRect(gg.x + 1, Math.max(gg.y, py - 1), gg.w - 2, 2);
    }

    // OUT label (always >= 11px, >= 14px on wide)
    g.font = `700 ${lay.outFontSize}px ${col.fontMono}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = effLevel > 0.05 ? col.ink : col.off;
    g.fillText('OUT', plat.x + plat.w / 2, plat.label.y + plat.label.h / 2);

    g.restore();
  }

  return {
    ingest,
    frame: stepModel,
    layout: getLayout,
    draw,
    hitTest,
    setReducedMotion(val) {
      reducedMotion = bool(val);
    },
    get active() {
      return isActive;
    },
  };
}
