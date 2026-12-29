// Sound engine. One class, used three ways: inside an AudioWorklet, inside a
// fallback processor, and offline (starter drums, song export, regrow, tests).
// Every signal is computed one sample at a time, so any output can feed any input.
const OUTS = ['seq.pitch', 'seq.gate', 'lfo.out', 'env.out', 'osc.out', 'filter.out', 'amp.out', 'fx.out'];
const INS = ['osc.pitch', 'osc.mod', 'lfo.rate', 'env.gate', 'filter.in', 'filter.mod', 'amp.in', 'amp.mod', 'out.in', 'fx.in', 'fx.mod'];
// Five-note scales with no semitone or tritone inside them, so any notes of one scale sound good together.
const SCALES = [[0, 3, 5, 7, 10], [0, 2, 4, 7, 9], [0, 2, 5, 7, 10], [0, 3, 5, 8, 10], [0, 2, 5, 7, 9]]; // Minor, Major, Open, Deep, Folk
const degToOct = (d, scale) => ((SCALES[scale] || SCALES[0])[d % 5] + 12 * Math.floor(d / 5)) / 12;

const STEP_FX_SEND = .85; // how much of a marked step goes to Pad FX, when its pad sends less
class SongEngine {
  constructor(sr, emit) {
    this.sr = sr; this.emit = emit || (() => {});
    this.v = new Float64Array(OUTS.length);
    this.ins = INS.map(() => []);
    this.p = null; this.bpm = 100; this.tr = 0; // tr: semitones added when a recipe is regrown in another key
    this.phase = 0; this.lfoPhase = 0; this.hold = 0;
    this.oscPos = 0; this.oscGateWas = false; this.oscNorm = 1;
    this.fm = null; // FM voice (wave 6): modulator phase, strike envelope, smoothed amount. Exists only while that wave is on
    this.lfoEnv = null; this.lfoSliceDur = 1;
    this.env = 0; this.envUp = false; this.gateWas = false;
    this.ic1 = 0; this.ic2 = 0;
    this.sm = { cut: 800, amp: 0.8, vol: 0.7, live: 0, patch: 1, fxT: 0.28 };
    this.fxMax = Math.floor(sr * 0.85); this.fxBuf = new Float32Array(this.fxMax); this.fxW = 0; this.fxLp = 0;
    const sc = sr / 44100;
    this.rvCombs = [1117, 1361, 1609, 1879].map(n => ({ d: new Float32Array(Math.max(32, Math.round(n * sc))), i: 0, lp: 0 }));
    this.rvAps = [227, 557].map(n => ({ d: new Float32Array(Math.max(16, Math.round(n * sc))), i: 0 }));
    this.fxHold = 0; this.fxCnt = 0; this.mixMeter = 0;
    this.rng = 0x12345678;
    this.playing = false; this.mode = 'loop'; this.patchOn = true; this.swing = 0;
    this.step = -1; this.toNext = 0; this.bar = -1; this.block = -1; this.blockBar = 0; this.blockId = null; this.runId = 0;
    this.pats = []; this.acc = []; this.fxSteps = []; this.fillOn = false; this.cur = 0; this.queued = null; this.song = [];
    this.pads = []; this.voices = []; this.buses = []; this.bus = null; // a bus is one playing song part, so its move reaches its own sounds only
    this.samples = Object.create(null); // ids can come from a link, so no inherited names
    this.loom = null;
    this.key = null; this.keyPitch = 0; this.sinceKey = 1e9;
    this.probe = -1; this.probePhase = 0; this.probeAmt = 0;
    this.perfOn = false; this.perfAmt = 0; this.perfCut = 1800; this.perfTgtCut = 1800; this.perfRes = 0.25; this.perfTgtRes = 0.25; this.pIc1 = 0; this.pIc2 = 0;
    // Pad FX Send Bus (0 = Sync Delay, 1 = Chorus, 2 = Phaser, 3 = Bitcrusher). Exact zero when bypassed or all sends = 0.
    this.padFx = { on: true, type: 0, time: 0.5, feed: 0.45, wet: 0.65 };
    this.pfxAmt = 0; this.pfxTail = 0; this.pfxUsed = false; // used: the buffers below may hold sound
    this.pfxDelMax = Math.ceil(sr * 2.1); this.pfxDel = new Float32Array(this.pfxDelMax); this.pfxW = 0; this.pfxDelS = sr * 0.45; this.pfxLp = 0;
    this.pfxChMax = Math.ceil(sr * 0.06); this.pfxCh = new Float32Array(this.pfxChMax); this.pfxChW = 0; this.pfxPh = 0;
    this.pfxAp = new Float64Array(4); this.pfxApOut = 0;
    this.pfxCrush = 0; this.pfxCnt = 0;
    this.taking = false; this.takeBuf = null; this.takeAt = 0; this.takeMax = Math.floor(sr * 180); this.takeTotal = 0;
    this.ringLen = Math.floor(sr * 30);
    this.ringA = new Float32Array(this.ringLen); // the patch alone
    this.ringB = new Float32Array(this.ringLen); // everything you hear
    this.ringL = new Float32Array(this.ringLen); // Time Loom output alone
    this.total = 0; this.quiet = 1e9;
    this.hist = []; // which patch was playing, on the same clock as the rings
    this.marks = []; this.snaps = []; this.evLog = []; this.job = null;
    this.playMark = 0; this.beatMark = 0; this.barMark = 0; this.keyMark = -1; this.loomMark = -1; this.loomEndMark = -1;
    this.scA = [...OUTS, 'mix'].map(() => new Float32Array(1024)); this.scI = 0;
    this.scC = OUTS.map(() => new Float32Array(128)); this.scJ = 0; this.dec = 0;
    this.tapeN = 160; this.tapePeaks = new Float32Array(this.tapeN); this.tapeIdx = 0;
    this.tapeStep = Math.max(1, Math.floor(sr * 8 / this.tapeN)); this.tapeAcc = 0; this.tapeCnt = 0; this.tapeSpin = 0;
    this.sinceSnap = 0;
    this.frame = 0; this.wait = null; this.sync = null; this.syncErr = 0; // frame counts every sample, silence included. wait: a start still to come. sync: where a shared clock puts the bars
  }
  rand() {
    let x = this.rng | 0;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.rng = x || 1;
    return ((x >>> 0) / 2147483648) - 1;
  }
  prepSources() {
    const p = this.p; if (!p) return;
    // Auto level-match bound Oscillator sample source so multi-generation catches never fade out
    this.oscNorm = 1;
    if (p.oscSrc && this.samples[p.oscSrc.sid]) {
      const s = this.samples[p.oscSrc.sid], d = s.d, n = d.length;
      const a = Math.max(0, Math.floor((p.oscSrc.start || 0) * n));
      const b = Math.min(n, Math.max(a + 32, Math.floor((p.oscSrc.end ?? 1) * n)));
      let pk = 0; for (let i = a; i < b; i += 2) { const v = Math.abs(d[i]); if (v > pk) pk = v; }
      this.oscNorm = Math.min(16, 1.35 / Math.max(0.015, pk));
      if (this.oscPos < a || this.oscPos >= b) this.oscPos = p.oscSrc.rev ? b - 1 : a;
    }
    // Precompute normalized smoothed amplitude contour [0..1] for LFO 5th shape (Pad Shape)
    this.lfoEnv = null; this.lfoSliceDur = 1;
    if (p.lfoSrc && this.samples[p.lfoSrc.sid]) {
      const s = this.samples[p.lfoSrc.sid], d = s.d, n = d.length;
      const a = Math.max(0, Math.floor((p.lfoSrc.start || 0) * n));
      const b = Math.min(n, Math.max(a + 32, Math.floor((p.lfoSrc.end ?? 1) * n)));
      const slen = b - a, M = 512, env = new Float32Array(M);
      const rev = !!p.lfoSrc.rev, semi = p.lfoSrc.semi || 0;
      this.lfoSliceDur = Math.max(0.05, (slen / s.sr) / Math.pow(2, semi / 12));
      let e = 0, pk = 0;
      const kA = 0.35, kR = 0.08;
      for (let i = 0; i < M; i++) {
        const u0 = i / M, u1 = (i + 1) / M;
        const i0 = Math.floor(rev ? b - u1 * slen : a + u0 * slen);
        const i1 = Math.max(i0 + 1, Math.floor(rev ? b - u0 * slen : a + u1 * slen));
        let m = 0;
        for (let j = i0; j < i1; j++) { const v = Math.abs(d[j] || 0); if (v > m) m = v; }
        e += (m - e) * (m > e ? kA : kR);
        env[i] = e; if (e > pk) pk = e;
      }
      const sc = pk > 0.002 ? 1 / pk : 0;
      for (let i = 0; i < M; i++) env[i] *= sc;
      this.lfoEnv = env;
    }
  }
  snapshot() {
    return {
      sr: this.sr, bpm: this.bpm, swing: this.swing, mode: this.mode, cur: this.cur, patchOn: this.patchOn,
      playing: this.playing, step: this.step, toNext: this.toNext, bar: this.bar,
      phase: this.phase, lfoPhase: this.lfoPhase, hold: this.hold,
      oscPos: this.oscPos, oscGateWas: this.oscGateWas, ...(this.fm ? { fm: { ...this.fm } } : {}),
      env: this.env, envUp: this.envUp, gateWas: this.gateWas,
      ic1: this.ic1, ic2: this.ic2,
      sm: { ...this.sm }, rng: this.rng,
      v: Array.from(this.v),
      key: this.key, keyPitch: this.keyPitch, sinceKey: this.sinceKey
    };
  }
  saveSnap(at = this.total) {
    const s = this.snaps, z = s[s.length - 1], st = this.snapshot();
    if (z && z.at === at) z.st = st; else s.push({ at, st });
    let k = 0; while (k + 1 < s.length && s[k + 1].at <= this.total - this.ringLen) k++;
    if (k) s.splice(0, k);
  }
  logEv(ev) {
    this.evLog.push({ at: this.total, ...ev });
    let k = 0; while (k < this.evLog.length && this.evLog[k].at < this.total - this.ringLen) k++;
    if (k) this.evLog.splice(0, k);
  }
  msg(m) {
    switch (m.t) {
      case 'patch':
        this.p = m.patch.p; if (this.key != null) this.keyPitch = degToOct(this.key, this.p.scale);
        this.remember(JSON.stringify(m.patch));
        this.ins = INS.map(i => m.patch.cables.filter(c => c.split('>')[1] === i).map(c => OUTS.indexOf(c.split('>')[0])).filter(i => i >= 0));
        this.prepSources();
        this.logEv({ t: 'patch', patch: JSON.stringify(m.patch) });
        break;
      case 'set':
        if (m.v.bpm && m.v.bpm !== this.bpm) this.sync = null; // the old bar grid no longer applies
        Object.assign(this, m.v); // bpm, pats, song, pads, cur, patchOn
        if (m.v.fx && typeof m.v.fx === 'object') {
          const f = m.v.fx, prevType = this.padFx.type;
          const nextType = [0, 1, 2, 3].includes(+f.type) ? +f.type : 0;
          this.padFx = {
            on: f.on !== false,
            type: nextType,
            time: Number.isFinite(+f.time) ? Math.max(0, Math.min(1, +f.time)) : 0.5,
            feed: Number.isFinite(+f.feed) ? Math.max(0, Math.min(1, +f.feed)) : 0.45,
            wet: Number.isFinite(+f.wet) ? Math.max(0, Math.min(1, +f.wet)) : 0.65,
          };
          if (nextType !== prevType) this.clearPadFx();
        }
        if (this.pfxTail <= 0 || !this.pfxUsed) { // nothing is ringing, so start at the right length instead of gliding to it
          const beats = [0.25, 0.5, 0.75, 1, 2][Math.max(0, Math.min(4, Math.round(this.padFx.time * 4)))];
          this.pfxDelS = Math.max(32, Math.min(this.pfxDelMax - 4, (60 / Math.max(40, this.bpm || 100)) * beats * this.sr));
        }
        if (m.v.song && this.playing && this.mode === 'song' && this.block >= 0) {
          if (this.blockId != null) {
            const idx = this.song.findIndex(x => x.id === this.blockId);
            if (idx < 0 || this.blockBar >= this.song[idx].bars) { this.halt(true); break; }
            this.block = idx;
            let before = 0; for (let j = 0; j < idx; j++) before += this.song[j].bars;
            this.bar = before + this.blockBar; this.cur = this.song[idx].pat;
          } else if (!this.song[this.block]) { this.halt(true); break; }
        }
        break;
      case 'unsample': for (const id of m.ids) delete this.samples[id]; break;
      case 'sample': this.samples[m.id] = { d: m.d, sr: m.sr }; this.prepSources(); break;
      case 'queue': if (this.playing && this.mode === 'loop') this.queued = m.pat; else this.cur = m.pat; break;
      case 'play':
        this.sync = null; this.wait = null;
        if (Number.isFinite(m.at)) { this.wait = { ...m }; break; } // at: the frame of the first downbeat
        this.runId = m.run ?? ++this.runId;
        this.playing = true; this.mode = m.mode; this.bus = null; this.step = -1; this.toNext = 0; this.bar = -1; this.block = -1; this.blockBar = 0; this.blockId = null; this.queued = null;
        this.playMark = this.beatMark = this.barMark = this.total; this.keyMark = -1;
        this.saveSnap();
        break;
      case 'sync': // bar's downbeat belongs at frame at, and a bar lasts len frames of this device's clock
        if (m.run != null && m.run !== (this.wait ? this.wait.run : this.runId)) break; // meant for an earlier start
        if ([m.at, m.bar, m.len].every(Number.isFinite) && m.len > 0) (this.wait || this).sync = { at: m.at, bar: m.bar, len: m.len }; // a start still to come keeps it until then
        break;
      case 'stop': if (this.wait) { const { run, mode } = this.wait; this.wait = null; if (!this.playing) this.emit({ t: 'stopped', mode, cut: false, run }); }
        this.probe = -1; if (this.loom && !this.loom.off) { this.loom.off = true; this.loomEndMark = this.total; } this.halt(); break;
      case 'key':
        if (m.deg == null) { this.key = null; this.sinceKey = 0; }
        else {
          const freshHand = !this.playing && (this.keyMark < 0 || this.quiet > this.sr / 2);
          this.quiet = 0; // record from this exact sample, even after a silence, so a replay lines up
          this.key = m.deg; this.keyPitch = degToOct(m.deg, this.p && this.p.scale); this.gateWas = false; if (this.fm) this.fm.gate = false;
          if (freshHand) { this.keyMark = this.total; this.mark('hand'); this.saveSnap(); }
        }
        this.logEv({ t: 'key', deg: m.deg });
        break;
      case 'pad': this.hit(m.i); break;
      case 'fill': this.fillOn = !!m.on; break;
      case 'probe': this.probe = m.out == null ? -1 : OUTS.indexOf(m.out); break;
      case 'perf':
        this.perfOn = !!m.on;
        if (Number.isFinite(+m.cut)) this.perfTgtCut = Math.max(40, Math.min(14000, +m.cut));
        if (Number.isFinite(+m.res)) this.perfTgtRes = Math.max(0, Math.min(0.95, +m.res));
        if (this.perfOn && this.perfAmt < 1e-4) { this.perfCut = this.perfTgtCut; this.perfRes = this.perfTgtRes; this.pIc1 = this.pIc2 = 0; }
        break;
      case 'loom':
        if (m.on === false) { if (this.loom && !this.loom.off) { this.loom.off = true; this.loomEndMark = this.total; } break; }
        if (m.d) {
          const n = m.d.length, a = Math.max(0, (m.start || 0) * n), b = Math.min(n, Math.max(a + 64, (m.end ?? 1) * n));
          const r = (m.rate ?? 1) * (m.sr || this.sr) / this.sr;
          this.loomMark = this.total; this.loomEndMark = -1;
          this.loom = { d: m.d, sr: m.sr || this.sr, a, b, pos: r < 0 ? b - 1 : a, oldPos: 0, xf: 0, rate: r, gain: m.gain ?? 0.95, amt: 0, off: false };
        } else if (this.loom) {
          const n = this.loom.d.length;
          if (m.start != null) this.loom.a = Math.max(0, Math.min(n - 64, m.start * n));
          if (m.end != null) this.loom.b = Math.min(n, Math.max(this.loom.a + 64, m.end * n));
          if (m.rate != null) this.loom.rate = m.rate * this.loom.sr / this.sr;
          if (m.gain != null) this.loom.gain = m.gain;
          if (m.pos != null) {
            this.loom.oldPos = Math.max(0, Math.min(n - 2, this.loom.pos));
            this.loom.xf = 1;
            this.loom.pos = Math.max(this.loom.a, Math.min(this.loom.b - 1, m.pos * n));
          }
          if (this.loom.off) { this.loomMark = this.total; this.loomEndMark = -1; }
          this.loom.off = false;
        }
        break;
      case 'take':
        if (m.on) { this.taking = true; this.takeBuf = new Float32Array(4096); this.takeAt = 0; this.takeTotal = 0; }
        else this.flushTake(true);
        break;
      case 'capture': this.capture(m); break;
      case 'recent': this.recent(m); break;
      case 'loomSnap': this.loomSnap(m); break;
    }
  }
  halt(cut = false) { // cut: the song was shortened under the playhead, so it did not reach its end
    if (!this.playing) return;
    this.playing = this.fillOn = false; this.sync = null; this.probe = -1; if (this.loom && !this.loom.off) { this.loom.off = true; this.loomEndMark = this.total; } this.blockId = null; this.mark('end'); for (const v of this.voices) v.fade = v.fade || 1; this.emit({ t: 'stopped', mode: this.mode, cut, run: this.runId });
  }
  flushTake(done, cap = false) {
    if (!this.taking) return;
    const d = this.takeAt ? this.takeBuf.subarray(0, this.takeAt).slice() : new Float32Array(0);
    this.taking = false; this.takeBuf = null; this.takeAt = 0;
    this.emit({ t: 'takeChunk', d, sr: this.sr, done, cap });
  }
  // A start that is already late joins at the next bar line instead of playing out of step
  startWaiting(f) {
    const w = this.wait, late = f - w.at, barLen = 16 * this.stepLen();
    if (late >= 1) { const k = Math.ceil(late / barLen); w.at += k * barLen; w.bar = (w.bar || 0) + k; if (f < w.at) return; }
    const { at, bar = 0, sync = null, ...play } = w;
    this.msg(play); this.sync = sync;
    this.bar = bar - 1; this.step = bar * 16 - 1; this.toNext = at - f;
  }
  // How far to move the next step toward the shared clock, in frames. Only step lengths change, never pitch.
  steer(f, sw) {
    const s = this.step + 1, q = this.sync, L = this.stepLen();
    this.syncErr = q.at + ((s + (s & 1 ? sw : 0)) / 16 - q.bar) * q.len - (f + this.toNext);
    if (Math.abs(this.syncErr) > 4 * L) return 0; // over a beat out: a wrong grid, not drift
    return Math.max(-L * 0.005, Math.min(L * 0.005, this.syncErr));
  }
  stepLen() { return this.sr * 60 / this.bpm / 4; }
  tick() {
    this.step++;
    const s = this.step % 16;
    if (s === 0) {
      this.bar++;
      if (this.mode === 'song') {
        let b = this.bar, k = 0;
        while (k < this.song.length && b >= this.song[k].bars) { b -= this.song[k].bars; k++; }
        if (k >= this.song.length) { this.halt(); return; }
        this.block = k; this.blockBar = b; this.blockId = this.song[k].id ?? null; this.cur = this.song[k].pat;
      } else if (this.queued != null) { this.cur = this.queued; this.queued = null; }
      this.barMark = this.total; this.mark('bar', 16 * this.stepLen());
      this.emit({ t: 'bar', pat: this.cur, bar: this.bar });
    }
    if (this.mode === 'song' && !this.song[this.block]) { this.halt(true); return; } // the playing part was removed
    if (this.mode === 'song') this.moveTick(s);
    if (s % 4 === 0) this.beatMark = this.total;
    const rows = this.pats[this.cur], accs = this.acc && this.acc[this.cur], fxs = this.fxSteps && this.fxSteps[this.cur], mute = this.mode === 'song' ? this.song[this.block].mute : 0;
    for (const v of this.voices) if (v.fill) v.fade = v.fade || 1; // a slice played by Fill lasts one step
    const fill = this.fillOn && rows && s >= 12 ? SongEngine.fillAt(rows, mute, this.pads, s) : null;
    const play = (i, from) => this.hit(i, !!(accs && (accs[i] >> from & 1)), !!(fxs && (fxs[i] >> from & 1)));
    if (rows) for (let i = 0; i < 8; i++) if (rows[i] >> s & 1 && !(mute >> i & 1) && !fill?.instead.includes(i)) play(i, s);
    if (fill) for (const h of fill.hits) {
      if (fill.instead.length) for (const v of this.voices) if (fill.instead.includes(v.pad)) v.fade = v.fade || 1;
      const n = this.voices.length; play(h.i, h.from);
      if (fill.instead.length && this.voices.length > n) this.voices[n].fill = true;
    }
  }
  // Fill changes what beat 4 plays while it is held. It only reads the pattern, so letting go needs no restore.
  // Slices of one chopped sound run backward in 16ths. With no slices, the beat's first hit repeats as a roll.
  static fillSlices(rows, mute, pads) {
    let best = [];
    for (let i = 0; i < 8; i++) {
      const same = [0, 1, 2, 3, 4, 5, 6, 7].filter(j => pads[i] && pads[j] && pads[j].sid === pads[i].sid && rows[j] && !(mute >> j & 1)).sort((a, b) => pads[a].start - pads[b].start);
      if (same.length > Math.max(1, best.length) && same.every((j, k) => !k || pads[j].start >= pads[same[k - 1]].end - 1e-6)) best = same;
    }
    return best;
  }
  static fillAt(rows, mute, pads, s) {
    const cut = SongEngine.fillSlices(rows, mute, pads), k = s - 12;
    if (cut.length) { const i = cut[cut.length - 1 - k % cut.length]; return { instead: cut, hits: [{ i, from: 31 - Math.clz32(rows[i] & -rows[i]) }] }; }
    const on = [0, 1, 2, 3, 4, 5, 6, 7].filter(i => pads[i] && rows[i] && !(mute >> i & 1));
    let from = 12; while (from >= 0 && !on.some(i => rows[i] >> from & 1)) from--;
    return { instead: [], hits: from < 0 ? [] : on.filter(i => rows[i] >> from & 1 && !(rows[i] >> s & 1)).map(i => ({ i, from })) };
  }
  // A move is a letter (f filter, v volume) and 17 heights from 0 to z, spread evenly over the part. z is fully open.
  static move(mv, t) {
    const x = Math.max(0, Math.min(16, t * 16)), i = Math.min(15, Math.floor(x)), h = j => parseInt(mv[j + 1], 36) / 35;
    return h(i) + (h(i + 1) - h(i)) * (x - i);
  }
  moveTick(s) { // once a step: where this part's move is now and where it will be at the next step
    const part = this.song[this.block], id = part.id ?? this.block, at = this.blockBar * 16 + s, len = part.bars * 16;
    if (!this.bus || this.bus.id !== id) {
      if (this.bus) this.bus.v0 = this.bus.v1; // sounds still ringing from the last part hold its final value
      this.buses.push(this.bus = { id, on: false, k: 1, kx: -1, x: 1, v0: 1, v1: 1, s1: 0, s2: 0, e1: 0, e2: 0, sum: 0, sSum: 0, toFx: 0, n: 0 });
      if (part.mv) this.bus.x = SongEngine.move(part.mv, at / len);
    }
    const b = this.bus;
    if (part.mv) { b.on = true; b.k = part.mv[0] === 'f' ? 1 : 0; if (b.kx < 0) b.kx = b.k; b.v0 = SongEngine.move(part.mv, at / len); b.v1 = SongEngine.move(part.mv, (at + 1) / len); }
    else b.v0 = b.v1 = 1;
  }
  moveMix(b, frac) { // one sample of one part's sounds, through its move. b.toFx is the same for what the part sends to Pad FX
    const to = b.v0 + (b.v1 - b.v0) * (b === this.bus ? frac : 1);
    b.x += (to - b.x) * 0.005; if (Math.abs(to - b.x) < 1e-5) b.x = to;
    b.kx += (b.k - b.kx) * 0.005; if (Math.abs(b.k - b.kx) < 1e-5) b.kx = b.k; // 1 filter, 0 volume; glides if you switch mid-part
    let y = b.sum * b.x * b.x; b.toFx = b.sSum * b.x * b.x;
    if (b.kx > 0) {
      const G = Math.tan(3.14159265 * Math.min(this.sr * 0.45, 90 * Math.pow(2, b.x * 7.6)) / this.sr), a1 = 1 / (1 + G * (G + 0.9));
      const v3 = b.sum - b.s2, bp = a1 * b.s1 + G * a1 * v3, low = b.s2 + G * bp;
      b.s1 = 2 * bp - b.s1; b.s2 = 2 * low - b.s2;
      const dry = Math.max(0, (b.x - 0.94) / 0.06); // fully open is exactly the untouched sound
      const f = dry >= 1 ? b.sum : low * (1 - dry) + b.sum * dry;
      y = b.kx === 1 ? f : f * b.kx + y * (1 - b.kx);
      if (b.sSum || b.e1 || b.e2) { // the same filter with its own memory
        const e3 = b.sSum - b.e2, ebp = a1 * b.e1 + G * a1 * e3, elow = b.e2 + G * ebp;
        b.e1 = 2 * ebp - b.e1; b.e2 = 2 * elow - b.e2;
        const ef = dry >= 1 ? b.sSum : elow * (1 - dry) + b.sSum * dry;
        b.toFx = b.kx === 1 ? ef : ef * b.kx + b.toFx * (1 - b.kx);
      }
    }
    if (b.x === 1 && b.v0 === 1 && b.v1 === 1 && !(b === this.bus && this.song[this.block]?.mv)) { b.on = false; b.s1 = b.s2 = b.e1 = b.e2 = 0; }
    return y;
  }
  hit(i, accent = false, stepFx = false) { // stepFx: this pattern step is marked to throw into Pad FX. Hits played by hand never are
    const pad = this.pads[i], part = this.playing && this.mode === 'song' ? this.song[this.block] : null;
    const smp = pad && (part && part.tr && SongEngine.follows(pad) && this.samples[pad.sid + '@' + part.tr] || this.samples[pad.sid]);
    if (!smp) return;
    for (const v of this.voices) if (v.pad === i) v.fade = v.fade || 1;
    const n = smp.d.length, a = pad.start * n, b = Math.max(a + 32, pad.end * n);
    const rate = Math.pow(2, pad.semi / 12) * smp.sr / this.sr;
    const gain = pad.gain * (accent ? 1.38 : 1);
    const send = Math.max(0, Math.min(1, +(pad.send || 0)));
    this.voices.push({ pad: i, d: smp.d, pos: pad.rev ? b - 1 : a, a, b, rate: pad.rev ? -rate : rate, gain, send, stepFx: !!stepFx, fade: 0, age: 0, bus: part ? this.bus : null });
  }
  clearPadFx() { // an effect that has been switched or left off must not play old sound when it comes back
    this.pfxDel.fill(0); this.pfxCh.fill(0); this.pfxAp.fill(0);
    this.pfxApOut = this.pfxLp = this.pfxCrush = this.pfxCnt = 0; this.pfxUsed = false;
  }
  stepPadFx(inp) {
    const f = this.padFx, sr = this.sr;
    const tgt = f.on && f.wet > 0 ? f.wet : 0;
    if (Math.abs(inp) > 1e-6) this.pfxTail = Math.ceil(sr * 2.6);
    if (this.pfxTail <= 0 && this.pfxAmt < 1e-5) { if (this.pfxUsed) this.clearPadFx(); this.pfxAmt = 0; return 0; }
    this.pfxUsed = true;
    if (this.pfxTail > 0) this.pfxTail--;
    this.pfxAmt += (tgt - this.pfxAmt) * 0.004;
    if (Math.abs(tgt - this.pfxAmt) < 1e-5) this.pfxAmt = tgt;
    if (this.pfxAmt <= 0 && this.pfxTail <= 0) return 0;
    let wet = 0;
    if (f.type === 0) { // Tempo-synchronized delay: 1/16, 1/8, 3/16, 1/4, 1/2 beat divisions
      const beats = [0.25, 0.5, 0.75, 1, 2][Math.max(0, Math.min(4, Math.round(f.time * 4)))];
      const tgtS = Math.max(32, Math.min(this.pfxDelMax - 4, (60 / Math.max(40, this.bpm || 100)) * beats * sr));
      this.pfxDelS += (tgtS - this.pfxDelS) * 0.003;
      let rp = this.pfxW - this.pfxDelS; if (rp < 0) rp += this.pfxDelMax;
      const i0 = Math.floor(rp) % this.pfxDelMax, i1 = (i0 + 1) % this.pfxDelMax, fr = rp - Math.floor(rp);
      const del = this.pfxDel[i0] * (1 - fr) + this.pfxDel[i1] * fr;
      this.pfxLp += (del - this.pfxLp) * 0.45;
      this.pfxDel[this.pfxW] = Math.tanh(inp + this.pfxLp * Math.min(0.86, f.feed * 0.86));
      this.pfxW = (this.pfxW + 1) % this.pfxDelMax;
      wet = del;
    } else if (f.type === 1) { // Dual-tap quadrature Chorus
      const rate = 0.2 + f.time * 4.3;
      this.pfxPh += rate / sr; if (this.pfxPh >= 1) this.pfxPh -= 1;
      const dep = (0.001 + f.feed * 0.007) * sr;
      const d1 = 0.013 * sr + Math.sin(this.pfxPh * 6.283185) * dep;
      const d2 = 0.019 * sr + Math.cos(this.pfxPh * 6.283185) * dep;
      this.pfxCh[this.pfxChW] = Math.tanh(inp);
      const tap = dly => {
        let rp = this.pfxChW - dly; if (rp < 0) rp += this.pfxChMax;
        const i0 = Math.floor(rp) % this.pfxChMax, i1 = (i0 + 1) % this.pfxChMax, fr = rp - Math.floor(rp);
        return this.pfxCh[i0] * (1 - fr) + this.pfxCh[i1] * fr;
      };
      wet = Math.tanh((tap(d1) + tap(d2)) * 0.65);
      this.pfxChW = (this.pfxChW + 1) % this.pfxChMax;
    } else if (f.type === 2) { // 4-stage swept Phaser
      const rate = 0.15 + f.time * 4.85;
      this.pfxPh += rate / sr; if (this.pfxPh >= 1) this.pfxPh -= 1;
      const fc = 220 * Math.pow(14, 0.5 + 0.5 * Math.sin(this.pfxPh * 6.283185));
      const t = Math.tan(3.14159265 * Math.min(sr * 0.35, fc) / sr);
      const a = (1 - t) / (1 + t);
      const fb = Math.max(0, Math.min(0.78, f.feed * 0.78));
      let x = Math.tanh(inp + this.pfxApOut * fb);
      for (let k = 0; k < 4; k++) { const y = a * x + this.pfxAp[k]; this.pfxAp[k] = x - a * y; x = y; }
      if (!Number.isFinite(x)) { this.pfxAp.fill(0); x = 0; }
      this.pfxApOut = x;
      wet = Math.tanh((inp + x) * 0.65);
    } else { // Bitcrusher (sample-rate decimation + bit-depth quantization)
      const holdN = Math.max(1, Math.round(1 + f.time * 35));
      if (++this.pfxCnt >= holdN) {
        this.pfxCnt = 0;
        const bits = 10 - f.feed * 7.8, levels = Math.pow(2, bits - 1);
        const q = Math.round(Math.max(-1.5, Math.min(1.5, inp * 1.45)) * levels) / levels;
        this.pfxCrush = Math.tanh(q * 1.25);
      }
      wet = this.pfxCrush;
    }
    if (!Number.isFinite(wet)) wet = 0;
    return wet * this.pfxAmt;
  }
  remember(j) { // keep the patches that can still be heard in the rings, and no older
    const h = this.hist, z = h[h.length - 1];
    if (z && z.at === this.total) z.j = j; else if (!z || z.j !== j) h.push({ at: this.total, j });
    let k = 0; while (k + 1 < h.length && h[k + 1].at <= this.total - this.ringLen) k++;
    if (k) h.splice(0, k);
  }
  mark(kind, len = 0) {
    this.marks.push({ at: this.total, kind, len });
    while (this.marks.length > 1 && this.marks[1].at <= this.total - this.ringLen) this.marks.shift();
  }
  recipeAt(start, len, hand, patchJson) {
    const sn = this.snaps; let best = null, bestDist = 7;
    for (let i = sn.length - 1; i >= 0; i--) {
      const dist = Math.abs(sn[i].at - start);
      if (dist < bestDist) { best = sn[i]; bestDist = dist; if (dist === 0) break; }
      if (sn[i].at < start - 6) break;
    }
    if (!best) return null;
    const baseAt = best.at, patch = JSON.parse(patchJson);
    const evs = this.evLog.filter(e => e.at > baseAt && e.at < baseAt + len).map(e => ({ ...e, at: e.at - baseAt }));
    const parents = [];
    if (patch.p.oscWave === 5 && patch.p.oscSrc && patch.p.oscSrc.sid) parents.push(patch.p.oscSrc.sid);
    if (patch.p.lfoShape === 4 && patch.p.lfoSrc && patch.p.lfoSrc.sid && !parents.includes(patch.p.lfoSrc.sid)) parents.push(patch.p.lfoSrc.sid);
    return { v: 1, len, sr: this.sr, hand: !!hand, patch, st: best.st, evs, parents };
  }
  // Does this pad move when a song part changes key? Only sounds with a recipe can; drums and noise stay put.
  static follows(pad) {
    if (!pad || !pad.recipe || !pad.recipe.st || !pad.patch) return false;
    if (pad.kt != null) return !!pad.kt; // chosen by hand
    const { p, cables } = pad.patch;
    if (pad.recipe.drumAmp || p.oscWave === 4 || !cables.includes('seq.pitch>osc.pitch')) return false;
    const notes = new Set(p.notes.filter((_, i) => p.on >> i & 1));
    return !(notes.size < 2 && cables.includes('env.out>osc.mod')); // one note with a pitch drop is a kick
  }
  // The same performance in another key: same tempo and exactly the same length, so it stays in time and trims still fit.
  static retune(pad, samples, tr) {
    const base = samples[pad.sid], r = base && SongEngine.regrow(pad.recipe, samples, pad.changed ? undefined : pad.patch, tr);
    if (!r) return null;
    const n = base.d.length, d = new Float32Array(n); d.set(r.d.subarray(0, n));
    if (pad.recipe.drumAmp) { let pk = 1e-6; for (const x of d) pk = Math.max(pk, Math.abs(x)); for (let i = 0; i < n; i++) d[i] *= pad.recipe.drumAmp / pk * Math.min(1, (n - i) / 800); }
    if (r.d.length > n) { const f = Math.min(n >> 1, Math.floor(r.sr * 0.002)); for (let i = 0; i < f; i++) d[n - 1 - i] *= i / f; }
    // A resonant filter stays put while the notes move, which can swallow a key. Match the loudness of the original.
    let e0 = 0, e1 = 0, pk = 0; for (let i = 0; i < n; i++) { e0 += base.d[i] ** 2; e1 += d[i] ** 2; pk = Math.max(pk, Math.abs(d[i])); }
    if (e0 > 0 && e1 > 0 && e0 !== e1) { const g = Math.min(Math.max(0.35, Math.min(2.8, Math.sqrt(e0 / e1))), Math.max(1, 1 / pk)); for (let i = 0; i < n; i++) d[i] *= g; }
    return { d, sr: r.sr };
  }
  static regrow(recipe, samples, patchOverride, tr = 0) {
    if (!recipe || !recipe.st) return null;
    const e = new SongEngine(recipe.sr || 44100); e.tr = tr;
    if (samples) for (const [id, s] of Object.entries(samples)) if (s && s.d) e.samples[id] = { d: s.d, sr: s.sr };
    const st = recipe.st;
    Object.assign(e, {
      bpm: st.bpm, swing: st.swing || 0, mode: st.mode, cur: st.cur, patchOn: st.patchOn,
      playing: st.playing, step: st.step, toNext: st.toNext, bar: st.bar,
      phase: st.phase, lfoPhase: st.lfoPhase, hold: st.hold,
      oscPos: st.oscPos || 0, oscGateWas: !!st.oscGateWas,
      env: st.env, envUp: st.envUp, gateWas: st.gateWas,
      ic1: st.ic1, ic2: st.ic2, rng: st.rng,
      key: st.key, keyPitch: st.keyPitch, sinceKey: st.sinceKey
    });
    e.fm = st.fm ? { ...st.fm } : null;
    e.sm = { fxT: 0.28, ...st.sm };
    e.v.set(st.v.slice(0, e.v.length));
    e.pats = [Array(8).fill(0), Array(8).fill(0), Array(8).fill(0), Array(8).fill(0)];
    const startPatch = patchOverride || recipe.patch;
    e.p = startPatch.p; if (e.key != null) e.keyPitch = degToOct(e.key, e.p.scale);
    e.ins = INS.map(i => startPatch.cables.filter(c => c.split('>')[1] === i).map(c => OUTS.indexOf(c.split('>')[0])).filter(i => i >= 0));
    e.prepSources();
    // Warm up Echo/Room delay & reverb tails across exact integer bars with rewound oscillator & LFO phase
    const usesWetFx = !recipe.hand && st.playing && (st.bar >= 0 || recipe.preRoll) && (startPatch.p.fxMode || 0) < 2 && startPatch.cables.some(c => c.endsWith('>fx.in'));
    if (usesWetFx) {
      const saved = e.snapshot();
      const preBars = e.bpm >= 75 ? 2 : 1;
      const preLen = Math.round(preBars * 16 * e.stepLen());
      const sw = Math.max(0, Math.min(100, e.swing || 0)) / 100 / 3;
      const hasPitch = e.ins[0].includes(0);
      if (((e.p.oscWave || 0) < 4 || e.p.oscWave === 6) && !e.ins[1].length) {
        let totalCycles = 0, lastOct = saved.v[0] || 0;
        for (let s = 0; s < 16; s++) {
          const stepNum = saved.step + 1 + s, st8 = (stepNum >> 1) & 7;
          if (e.p.on >> st8 & 1) lastOct = degToOct(e.p.notes[st8], e.p.scale);
          const dur = e.stepLen() * (stepNum & 1 ? 1 - sw : 1 + sw);
          const oct = (hasPitch ? lastOct : 0) + (e.p.oscTune || 0) / 12 + (e.tr || 0) / 12;
          totalCycles += Math.min(0.45, 110 * Math.pow(2, oct) / e.sr) * dur;
        }
        e.phase = (((saved.phase - preBars * totalCycles) % 1) + 1) % 1;
        if (e.fm) e.fm.ph = (((saved.fm.ph - preBars * totalCycles * SongEngine.fmRatio(e.p)) % 1) + 1) % 1;
      }
      if (!e.ins[2].length) {
        const lr = (e.p.lfoShape === 4 && e.lfoEnv) ? Math.min(30, (e.p.lfoRate / 2) / e.lfoSliceDur) : Math.min(60, e.p.lfoRate || 0);
        e.lfoPhase = (((saved.lfoPhase - (preLen / e.sr) * lr) % 1) + 1) % 1;
      }
      const warm = new Float32Array(128);
      for (let done = 0; done < preLen; done += 128) e.render(warm, Math.min(128, preLen - done));
      Object.assign(e, {
        bpm: saved.bpm, swing: saved.swing || 0, mode: saved.mode, cur: saved.cur, patchOn: saved.patchOn,
        playing: saved.playing, step: saved.step, toNext: saved.toNext, bar: saved.bar,
        phase: saved.phase, lfoPhase: saved.lfoPhase, hold: saved.hold,
        oscPos: saved.oscPos || 0, oscGateWas: !!saved.oscGateWas,
        env: saved.env, envUp: saved.envUp, gateWas: saved.gateWas,
        ic1: saved.ic1, ic2: saved.ic2, rng: saved.rng,
        key: saved.key, keyPitch: saved.keyPitch, sinceKey: saved.sinceKey
      });
      e.fm = saved.fm ? { ...saved.fm } : null;
      e.sm = { ...saved.sm };
      e.v.set(saved.v.slice(0, e.v.length));
    }
    const out = new Float32Array(recipe.len), evs = (recipe.evs || []).filter(ev => !patchOverride || ev.t === 'key');
    let pos = 0, ei = 0;
    while (pos < recipe.len) {
      while (ei < evs.length && evs[ei].at <= pos) {
        const ev = evs[ei++];
        if (ev.t === 'patch') {
          const q = JSON.parse(ev.patch);
          e.p = q.p; if (e.key != null) e.keyPitch = degToOct(e.key, e.p.scale);
          e.ins = INS.map(i => q.cables.filter(c => c.split('>')[1] === i).map(c => OUTS.indexOf(c.split('>')[0])).filter(i => i >= 0));
          e.prepSources();
        } else if (ev.t === 'key') {
          if (ev.deg == null) { e.key = null; e.sinceKey = 0; }
          else { e.key = ev.deg; e.keyPitch = degToOct(ev.deg, e.p.scale); e.gateWas = false; if (e.fm) e.fm.gate = false; }
        }
      }
      const nextAt = ei < evs.length ? Math.min(recipe.len, evs[ei].at) : recipe.len;
      const k = Math.min(128, nextAt - pos);
      const tmp = new Float32Array(k);
      const before = e.total;
      e.render(tmp, k);
      for (let j = 0; j < k; j++) out[pos + j] = e.ringA[(before + j) % e.ringLen];
      pos += k;
    }
    const clipped = SongEngine.clip(out, e.sr, recipe.hand);
    return clipped ? { d: clipped, sr: e.sr } : null;
  }
  static analyzeDare(kind, patch, origPatch, bpm = 100, samples = null, state = null) {
    if (kind === 'disguise') {
      const pads = state?.pads || [], pats = state?.pats || [];
      const custom = pads.filter(p => p && p.sid && !/^start[012]$/.test(p.sid));
      const hasBound = patch?.p && ((patch.p.oscWave === 5 && patch.p.oscSrc) || (patch.p.lfoShape === 4 && patch.p.lfoSrc));
      const childIdx = pads.findIndex(p => p && ((p.parentAids && p.parentAids.length) || (p.parents && p.parents.length)));
      const child = childIdx >= 0 ? pads[childIdx] : null;
      const parentIdx = child ? pads.findIndex(p => p && ((child.parentAids || []).includes(p.aid || p.sid) || (child.parents || []).includes(p.sid))) : -1;
      const bothInPat = childIdx >= 0 && pats.some(pat => pat && pat[childIdx] && (parentIdx >= 0 ? pat[parentIdx] : pat.some((r, idx) => idx !== childIdx && r)));
      if (bothInPat) return { warmth: 1, solved: true, measurable: true, cue: 'Solved! Your transformed child and its origin are playing together — open Song or Keep both.', hint: 'Try switching patterns or opening Song to arrange parent and child.' };
      if (child) return { warmth: 0.8, solved: false, measurable: true, cue: 'You caught a living child! Bring both parent and child into a pattern so they speak together.', hint: 'Switch on steps for both the parent pad and its child pad in Pattern A or B.' };
      if (hasBound) return { warmth: 0.58, solved: false, measurable: true, cue: 'A caught sound is now shaping your synth — listen, sculpt it, and Catch its child.', hint: 'Press Play, tweak Filter or Tune, then press Catch.' };
      if (custom.length) return { warmth: 0.34, solved: false, measurable: true, cue: 'Turn one of your caught pads into a source for the synth.', hint: 'Drag a caught pad upward onto Oscillator or LFO, or tap → Osc / → LFO.' };
      return { warmth: 0.12, solved: false, measurable: true, cue: 'Start by catching a sound onto a pad, then transform it into a new voice.', hint: 'Press Play loop, then press Catch.' };
    }
    if (kind === 'argue') {
      return { warmth: null, solved: false, measurable: false, cue: 'Your ears decide — sculpt a sharp contrast to the original, compare A/B, then press Keep both.', hint: 'Try contrasting dark vs. bright, smooth vs. choppy, or low vs. high.' };
    }
    const renderMetrics = q => {
      const sr = 22050, e = new SongEngine(sr), barLen = Math.round(sr * 240 / Math.max(60, Math.min(160, bpm || 100)));
      if (samples) for (const id of [q?.p?.oscSrc?.sid, q?.p?.lfoSrc?.sid]) if (id && samples[id]) e.msg({ t: 'sample', id, ...samples[id] });
      e.msg({ t: 'patch', patch: q });
      e.msg({ t: 'set', v: { bpm: bpm || 100, swing: 0, pats: [Array(8).fill(0)], song: [], patchOn: true } });
      e.msg({ t: 'play', mode: 'loop' });
      const warm = new Float32Array(256);
      for (let i = 0; i < barLen; i += 256) e.render(warm, Math.min(256, barLen - i));
      const d = new Float32Array(barLen);
      for (let i = 0; i < barLen; i += 256) e.render(d.subarray(i), Math.min(256, barLen - i));
      let sum = 0, pk = 0;
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); sum += d[i] * d[i]; if (a > pk) pk = a; }
      const rms = Math.sqrt(sum / Math.max(1, d.length));
      const win = Math.max(64, Math.floor(barLen / 32)), brights = [];
      for (let w = 0; w < 32; w++) {
        const a = w * win, b = Math.min(d.length, a + win);
        let eSum = 0, dfSum = 0;
        for (let i = a + 1; i < b; i++) { eSum += d[i] * d[i]; const df = d[i] - d[i - 1]; dfSum += df * df; }
        const wRms = Math.sqrt(eSum / Math.max(1, b - a));
        if (wRms > 0.004) brights.push(Math.sqrt(dfSum / Math.max(1e-9, eSum)));
      }
      const meanB = brights.length ? brights.reduce((x, y) => x + y, 0) / brights.length : 0;
      const varB = brights.length > 2 ? Math.sqrt(brights.reduce((x, y) => x + (y - meanB) ** 2, 0) / brights.length) : 0;
      const slotLen = Math.floor(barLen / 8);
      let earlyR = 0, lateR = 0, earlyB = 0, active = 0;
      for (let s = 0; s < 8; s++) {
        if (!((q.p.on >> s) & 1)) continue;
        active++;
        const a = s * slotLen, eEnd = a + Math.max(64, Math.floor(slotLen * 0.28)), lStart = a + Math.floor(slotLen * 0.68), b = Math.min(d.length, a + slotLen);
        let es = 0, ed = 0, ls = 0;
        for (let i = a + 1; i < eEnd; i++) { es += d[i] * d[i]; const df = d[i] - d[i - 1]; ed += df * df; }
        for (let i = lStart; i < b; i++) ls += d[i] * d[i];
        const er = Math.sqrt(es / Math.max(1, eEnd - a)), lr = Math.sqrt(ls / Math.max(1, b - lStart));
        earlyR += er; lateR += lr;
        if (er > 0.003) earlyB += Math.sqrt(ed / Math.max(1e-9, es));
      }
      if (active) { earlyR /= active; lateR /= active; earlyB /= active; }
      return { d, rms, pk, meanB, varB, earlyR, lateR, earlyB, active };
    };
    const cur = renderMetrics(patch);
    if (cur.rms < 0.003) return { warmth: 0.05, solved: false, measurable: true, cue: 'Silent right now — restore the sound path so we can hear it.', hint: 'Make sure Oscillator → Filter → Amp → Out is connected.' };
    if (kind === 'nervous') {
      const activePitches = q => {
        const list = [];
        for (let i = 0; i < 8; i++) if ((q.p.on >> i) & 1) list.push(Math.round((degToOct(q.p.notes[i], q.p.scale) * 12 + (q.p.oscTune || 0)) * 100));
        return `${q.p.on & 255}:${list.join(',')}`;
      };
      const sameNotes = !origPatch || activePitches(patch) === activePitches(origPatch);
      if (!sameNotes) return { warmth: 0.16, solved: false, measurable: true, notesChanged: true, cue: 'The pitches shifted — keep the original notes, scale, and tune, and build tension in the tone instead.', hint: 'Reset Scale/Tune or press Hear original, then use modulation or grit rather than changing notes.' };
      const base = origPatch ? renderMetrics(origPatch) : null;
      let diffRms = 1;
      if (base) {
        const nD = Math.min(cur.d.length, base.d.length); let ds = 0;
        for (let i = 0; i < nD; i++) { const df = cur.d[i] - base.d[i]; ds += df * df; }
        diffRms = Math.sqrt(ds / Math.max(1, nD));
      }
      const nervousScore = (q, m, refVar) => {
        const mods = q.cables.filter(c => c.startsWith('lfo.out>') || c.endsWith('>osc.mod') || c.endsWith('>fx.mod')).length;
        const rateS = mods ? Math.min(1, Math.max(0, (Math.log2(Math.max(0.2, q.p.lfoRate || 1)) + 0.5) / 3.2)) : 0;
        const grit = (q.p.fxMode === 2 && q.cables.some(c => c.endsWith('>fx.in'))) ? 0.28 * (q.p.fxFeed || 0) : 0;
        const flux = Math.min(1, Math.max(0, (m.varB - refVar * 0.5) / 0.1));
        const depth = (q.cables.includes('lfo.out>filter.mod') ? Math.abs(q.p.filtMod || 0) : 0)
          + (q.cables.includes('lfo.out>osc.mod') ? Math.abs(q.p.oscMod || 0) * 1.4 : 0)
          + (q.cables.includes('lfo.out>fx.mod') ? 0.6 : 0)
          + (q.cables.includes('lfo.out>amp.mod') ? 0.6 : 0);
        return { mods, grit, score: Math.max(0.08, Math.min(1, 0.35 * flux + 0.32 * rateS + 0.28 * Math.min(1, depth) + 0.12 * Math.min(1, mods * 0.6) + grit)) };
      };
      const bN = base ? nervousScore(origPatch, base, 0) : { score: 0 };
      const settleMode = !!(base && bN.score >= 0.65);
      const modeTitle = settleMode ? 'Make it settle without changing the notes.' : 'Make it nervous without changing the notes.';
      if (origPatch && diffRms < 0.008) {
        return {
          warmth: 0.1, solved: false, measurable: true, mode: settleMode ? 'settle' : 'nervous', title: modeTitle,
          cue: settleMode ? 'Same restless sound so far — calm the tone down without changing the notes.' : 'Same sound so far — give it motion or instability without changing the notes.',
          hint: settleMode ? 'Slow down LFO Rate, reduce Sweep/Wobble depth, or unplug a modulation cable.' : 'Try wiring LFO Out into Filter Sweep, Oscillator Wobble, or Space Mod, then raise Rate.'
        };
      }
      const cN = nervousScore(patch, cur, base ? base.varB : 0);
      if (settleMode) {
        const settled = Math.max(0, bN.score - cN.score);
        const warmth = Math.max(0.1, Math.min(1, 0.12 + settled * 1.9));
        const solved = diffRms >= 0.012 && (cN.score <= 0.48 || settled >= 0.32);
        const cue = solved ? 'Solved! Same notes, now calm and steady — compare Original vs. Yours, or Keep both.'
          : warmth >= 0.42 ? 'Getting calmer — ease the modulation speed or depth a little more.'
          : 'Still restless — smooth out the wobble or grit without changing the notes.';
        return { warmth, solved, measurable: true, mode: 'settle', title: modeTitle, cue, hint: 'Lower LFO Rate or Sweep/Wobble depth, bypass Space Grit, or unplug an LFO modulation cable.' };
      }
      const warmth = cN.score;
      const solved = diffRms >= 0.012 && warmth >= 0.72 && (cN.mods > 0 || cN.grit > 0.1);
      const cue = solved ? 'Solved! Same notes, totally different nerve — compare Original vs. Yours, or Keep both.'
        : warmth >= 0.42 ? 'Getting warmer — the tone is starting to quiver. Push the speed or intensity a little further.'
        : 'Still calm — make the sound wobble, flutter, or break up without moving the notes.';
      return { warmth, solved, measurable: true, mode: 'nervous', title: modeTitle, cue, hint: 'Patch LFO Out into Filter Sweep, Oscillator Wobble, or Space Mod, and raise LFO Rate (or insert Space Grit).' };
    }
    if (kind === 'breathe') {
      const tailRatio = cur.lateR / Math.max(1e-4, cur.earlyR);
      const brightScore = Math.min(1, Math.max(0, (cur.earlyB - 0.045) / 0.13));
      const spaceScore = Math.min(1, Math.max(0, (0.58 - tailRatio) / 0.38));
      const warmth = Math.max(0.08, Math.min(1, 0.45 * brightScore + 0.55 * spaceScore));
      const solved = brightScore >= 0.55 && spaceScore >= 0.72 && cur.active > 0;
      const cue = solved ? 'Solved! Crisp attack with real silence between hits — hear Original vs. Yours, or Keep both.'
        : brightScore < 0.5 && spaceScore < 0.5 ? 'Still dark and continuous — let the attack cut through and leave silence before each beat.'
        : brightScore < 0.5 ? 'There is space between hits, but the attack still sounds veiled.'
        : 'The attack speaks, but the tail still fills the gap between notes.';
      return { warmth, solved, measurable: true, cue, hint: 'Open Filter Cutoff (or switch to Saw/Square) for brightness, and pull Envelope Decay & Sustain down for space.' };
    }
    return { warmth: 0, solved: false, measurable: false, cue: '' };
  }
  loomSnap({ src = 'all' } = {}) {
    const ring = src === 'patch' ? this.ringA : this.ringB;
    const len = Math.floor(Math.min(this.sr * 8, this.total, this.ringLen));
    const d = new Float32Array(Math.max(0, len));
    const start = this.total - len;
    for (let i = 0; i < len; i++) d[i] = ring[(start + i) % this.ringLen];
    this.emit({ t: 'loomData', src, sr: this.sr, d });
  }
  recent({ src }) { // describe the bars still in the ring, then send their sound in small pieces so playback never stalls
    const end = this.total, start = Math.max(0, end - this.ringLen + Math.floor(this.sr / 2)), segs = [];
    this.marks.forEach((m, i) => { const b = this.marks[i + 1] ? this.marks[i + 1].at : end;
      if (m.kind !== 'end' && m.at >= start && b > m.at) {
        const hp = this.heardPatch(m.at, b);
        const rec = src === 'all' ? null : this.recipeAt(m.at, b - m.at, m.kind === 'hand', hp.patch);
        let beatRecs = null;
        if (src !== 'all' && m.kind !== 'hand') {
          const beatLen = (m.len || (b - m.at)) / 4;
          beatRecs = [0, 1, 2, 3].map(bi => {
            const ba = Math.round(m.at + bi * beatLen), bb = Math.min(b, Math.round(m.at + (bi + 1) * beatLen));
            if (bb - ba < 64) return null;
            const bhp = this.heardPatch(ba, bb);
            return this.recipeAt(ba, bb - ba, false, bhp.patch);
          });
        }
        segs.push({ a: m.at - start, b: b - start, barLen: m.len || (b - m.at), hand: m.kind === 'hand', short: b - m.at < m.len * 0.98, ...hp, recipe: rec, beatRecs });
      }
    });
    this.emit({ t: 'recent', src, sr: this.sr, len: end - start, segs });
    this.job = { ring: src === 'all' ? this.ringB : this.ringA, at: start, start, end };
  }
  sendPiece() {
    const j = this.job, n = Math.min(24000, j.end - j.at), d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = j.ring[(j.at + i) % this.ringLen];
    this.emit({ t: 'piece', at: j.at - j.start, d, done: j.at + n >= j.end });
    j.at += n; if (j.at >= j.end) this.job = null;
  }
  static clip(d, sr, hand) { // tidy a clip for a pad: null if silent, no trailing silence after hand playing, soft edges
    let peak = 0; for (const x of d) peak = Math.max(peak, Math.abs(x));
    if (d.length < sr * 0.03 || peak < 0.003) return null;
    if (hand) { let e = d.length; while (e > 1 && Math.abs(d[e - 1]) < 0.002) e--; d = d.slice(0, e); }
    const n = d.length, f = Math.min(Math.floor(sr * 0.002), n >> 1);
    for (let i = 0; i < f; i++) { d[i] *= i / f; d[n - 1 - i] *= i / f; }
    return d;
  }
  heardPatch(start, end) { // the patch (as JSON) at the start of a clip, and whether it changed before the end
    const h = this.hist; let k = 0; while (k + 1 < h.length && h[k + 1].at <= start) k++;
    let changed = false; for (let i = k + 1; i < h.length && h[i].at < end; i++) if (h[i].j !== h[k].j) changed = true;
    return { patch: h[k].j, changed };
  }
  capture({ src, beats, id }) {
    if (src === 'loom') {
      if (this.loomMark < 0 || this.total <= this.loomMark) { this.emit({ t: 'captured', id: 'loom', d: null }); return; }
      const end = (this.loom && !this.loom.off) ? this.total : (this.loomEndMark > this.loomMark ? this.loomEndMark : this.total);
      const want = Math.round(Math.min(Math.max(beats || 4, 1) * 4 * this.stepLen(), this.sr * 8));
      const oldest = Math.max(0, this.total - this.ringLen);
      const from = Math.floor(Math.max(oldest, this.loomMark, end - want));
      const len = Math.floor(Math.max(0, end - from));
      let d = new Float32Array(len);
      for (let i = 0; i < len; i++) d[i] = this.ringL[(from + i) % this.ringLen];
      d = SongEngine.clip(d, this.sr, true);
      if (!d) { this.emit({ t: 'captured', id: 'loom', d: null }); return; }
      this.emit({ t: 'captured', id: 'loom', d, sr: this.sr, short: len < want, patch: null, changed: false, recipe: null });
      return;
    }
    const ring = src === 'all' ? this.ringB : this.ringA;
    let len, end, short = false;
    const hand = !this.playing && this.keyMark >= 0;
    if (hand) { end = this.total; len = end - this.keyMark; }
    else {
      const want = Math.round(beats * 4 * this.stepLen());
      end = beats < 4 ? this.beatMark : this.barMark; len = Math.min(want, end - this.playMark);
      if (len < want) { end = Math.min(this.total, this.playMark + want); len = end - this.playMark; short = len < want; }
    }
    len = Math.floor(Math.min(len, this.ringLen, this.total)); end = Math.floor(end);
    let from = end - len;
    if (!hand && src !== 'all') {
      const near = this.sync ? 6 + len * 0.005 : 6; // bars bent toward a shared clock are not exactly the nominal length
      for (let k = this.snaps.length - 1; k >= 0; k--) {
        if (Math.abs(this.snaps[k].at - from) <= near) { from = this.snaps[k].at; len = Math.max(0, end - from); break; }
        if (this.snaps[k].at < from - near) break;
      }
    }
    let d = new Float32Array(Math.max(0, len));
    for (let i = 0; i < len; i++) d[i] = ring[(from + i) % this.ringLen];
    const hp = this.heardPatch(from, from + d.length);
    const recipe = src === 'all' ? null : this.recipeAt(from, d.length, hand, hp.patch);
    d = SongEngine.clip(d, this.sr, hand);
    if (!d) { this.emit({ t: 'captured', id, d }); return; }
    this.emit({ t: 'captured', id, d, sr: this.sr, short, ...hp, recipe });
  }
  sum(k) { const a = this.ins[k]; let s = 0; for (let i = 0; i < a.length; i++) s += this.v[a[i]]; return s; }
  static fmRatio(p) { return Math.max(0.25, Math.min(16, p.fmRatio ?? 2)); }
  // Two operators: a second sine bends the phase of the first. ratio is its speed next to the note, and amt how far it bends.
  // Each strike opens the bend fully, then it falls to tail. That is separate from the Envelope, which still shapes loudness.
  fmVoice(p, dt, gate) {
    const ratio = SongEngine.fmRatio(p), amt = p.fmAmt ?? 0.3, tail = p.fmTail ?? 0.2;
    // On whole and half ratios the two sines must line up, or the same knobs would give a different tone each time
    const lock = f => { const w = this.phase * ratio; let best = f.ph, d = 2; for (let k = 0; k < 2; k++) { const x = (w + k * (ratio % 1)) % 1, y = Math.abs(((x - f.ph) % 1 + 1.5) % 1 - 0.5); if (y < d) { d = y; best = x; } } f.ph = best; };
    let f = this.fm;
    if (!f) { f = this.fm = { ph: 0, env: tail, up: false, gate: false, amt }; lock(f); }
    if (gate && !f.gate) { f.up = true; if (Number.isInteger(Math.round(ratio * 200) / 100)) lock(f); }
    f.gate = gate;
    if (f.up) { f.env += (1.05 - f.env) * (1 - Math.exp(-1 / (0.0012 * this.sr))); if (f.env >= 1) { f.env = 1; f.up = false; } }
    else f.env += (tail - f.env) * (1 - Math.exp(-4 / ((p.fmFall ?? 1) * this.sr)));
    f.amt += (amt - f.amt) * (1 - Math.exp(-1 / (0.011 * this.sr)));
    f.ph += dt * ratio; f.ph -= Math.floor(f.ph);
    const room = Math.max(0, 0.62 * (0.5 / dt - 1) / ratio - 1.5); // partials that fit below the top of the range: bend less on high notes, so none fold back down
    return Math.sin(6.283185307 * this.phase + Math.min(8 * f.amt * f.amt * f.env, room) * Math.sin(6.283185307 * f.ph));
  }
  render(out, n) {
    const p = this.p, sr = this.sr, v = this.v, sm = this.sm;
    if (!p) { out.fill(0); this.frame += n; return; }
    const aAtt = 1 / Math.max(1, p.envA * sr), kD = 1 - Math.exp(-4 / (p.envD * sr)), kR = 1 - Math.exp(-4 / (p.envR * sr));
    const seqLen = this.stepLen();
    for (let i = 0; i < n; i++) {
      if (this.wait && this.frame + i >= this.wait.at) this.startWaiting(this.frame + i);
      if (this.playing && this.toNext <= 0 && (this.step + 1) % 4 === 0) this.saveSnap();
      if (this.playing) {
        if (this.toNext <= 0) {
          this.tick();
          const sw = Math.max(0, Math.min(100, this.swing || 0)) / 100 / 3;
          this.toNext += this.stepNow = seqLen * ((this.step & 1) ? (1 - sw) : (1 + sw));
          if (this.sync) { const d = this.steer(this.frame + i, sw); this.toNext += d; this.stepNow += d; }
        }
        this.toNext--;
      }
      // Sequencer: eight notes per bar, two pattern steps each
      if (this.key != null) { v[0] = this.keyPitch; v[1] = 1; }
      else if (this.playing && this.step >= 0) {
        const st = (this.step >> 1) % 8, frac = ((this.step & 1) + 1 - this.toNext / seqLen) / 2;
        if (p.on >> st & 1) { v[0] = degToOct(p.notes[st], p.scale); v[1] = frac < 0.6 ? 1 : 0; } else v[1] = 0;
      } else v[1] = 0;
      // LFO (shape 4 = Pad Shape smoothed amplitude contour [0..1])
      const modRate = Math.pow(2, Math.max(-4, Math.min(4, this.sum(2) * 2)));
      if (p.lfoShape === 4 && this.lfoEnv) {
        const lr = Math.min(30, (p.lfoRate / 2) / this.lfoSliceDur * modRate);
        this.lfoPhase += lr / sr;
        if (this.lfoPhase >= 1) this.lfoPhase -= Math.floor(this.lfoPhase);
        const fidx = this.lfoPhase * (this.lfoEnv.length - 1), i0 = Math.floor(fidx), fr = fidx - i0;
        v[2] = this.lfoEnv[i0] * (1 - fr) + (this.lfoEnv[i0 + 1] ?? this.lfoEnv[0]) * fr;
      } else {
        const lr = Math.min(60, p.lfoRate * modRate);
        this.lfoPhase += lr / sr;
        if (this.lfoPhase >= 1) { this.lfoPhase -= 1; this.hold = this.rand(); }
        const lp = this.lfoPhase;
        v[2] = p.lfoShape === 0 ? Math.sin(lp * 6.283185) : p.lfoShape === 1 ? (lp < 0.5 ? 1 : -1) : p.lfoShape === 2 ? 1 - 2 * lp : this.hold;
      }
      // Envelope
      const g = this.sum(3) > 0.5;
      if (g && !this.gateWas) this.envUp = true;
      this.gateWas = g;
      if (g) {
        if (this.envUp) { this.env += aAtt; if (this.env >= 1) { this.env = 1; this.envUp = false; } }
        else this.env += (p.envS - this.env) * kD;
      } else { this.envUp = false; this.env -= this.env * kR; }
      v[3] = this.env;
      // Oscillator (wave 5 = Pad Sample source, pitched + FM-able + auto level-matched)
      const oct = Math.max(-6, Math.min(7, this.sum(0) + (p.oscTune + this.tr) / 12 + this.sum(1) * p.oscMod * 4));
      let o;
      if (p.oscWave !== 6) this.fm = null;
      if (p.oscWave === 5) {
        if (p.oscSrc && this.samples[p.oscSrc.sid]) {
          const s = this.samples[p.oscSrc.sid], d = s.d, nS = d.length, src = p.oscSrc;
          const a = Math.max(0, Math.floor((src.start || 0) * nS));
          const b = Math.min(nS, Math.max(a + 32, Math.floor((src.end ?? 1) * nS)));
          const slen = b - a;
          const og = v[1] > 0.5;
          if (og && !this.oscGateWas) this.oscPos = src.rev ? b - 1 : a;
          this.oscGateWas = og;
          const rate = Math.pow(2, oct + (src.semi || 0) / 12) * s.sr / sr * (src.rev ? -1 : 1);
          let pos = this.oscPos;
          if (pos < a || pos >= b) pos = src.rev ? b - 1 : a;
          const i0 = Math.floor(pos), fr = pos - i0;
          const i1 = i0 + 1 < b ? i0 + 1 : a;
          let smpV = (d[i0] || 0) * (1 - fr) + (d[i1] || 0) * fr;
          const edge = Math.min(pos - a, b - 1 - pos);
          if (edge < 16) smpV *= Math.max(0, edge / 16);
          o = Math.tanh(smpV * this.oscNorm) * 1.12;
          pos += rate;
          if (pos >= b) pos = a + ((pos - a) % slen);
          else if (pos < a) pos = b - 1 - ((a - pos) % slen);
          this.oscPos = pos;
        } else o = 0;
      } else {
        const dt = Math.min(0.45, 110 * Math.pow(2, oct) / sr);
        this.phase += dt; if (this.phase >= 1) this.phase -= 1;
        const ph = this.phase;
        if (p.oscWave === 0) o = Math.sin(ph * 6.283185);
        else if (p.oscWave === 1) o = 1 - 4 * Math.abs(ph - 0.5);
        else if (p.oscWave === 2) o = 2 * ph - 1 - blep(ph, dt);
        else if (p.oscWave === 3) o = (ph < 0.5 ? 1 : -1) + blep(ph, dt) - blep((ph + 0.5) % 1, dt);
        else if (p.oscWave === 6) o = this.fmVoice(p, dt, v[1] > 0.5);
        else o = this.rand();
      }
      v[4] = o * 0.8;
      // Filter
      sm.cut += (p.filtCut - sm.cut) * 0.002;
      const fc = Math.max(20, Math.min(sr * 0.45, sm.cut * Math.pow(2, Math.max(-9, Math.min(9, this.sum(5) * p.filtMod * 5)))));
      const G = Math.tan(3.14159265 * fc / sr), k = 2 - 1.93 * p.filtRes, a1 = 1 / (1 + G * (G + k));
      const x = Math.max(-4, Math.min(4, this.sum(4)));
      const v3 = x - this.ic2, bp = a1 * this.ic1 + G * a1 * v3, low = this.ic2 + G * bp;
      this.ic1 = 2 * bp - this.ic1; this.ic2 = 2 * low - this.ic2;
      if (!(Math.abs(this.ic1) < 1e4 && Math.abs(this.ic2) < 1e4)) this.ic1 = this.ic2 = 0;
      v[5] = Math.tanh(p.filtMode === 0 ? low : p.filtMode === 1 ? k * bp : x - k * bp - low);
      // Amp: with nothing in Level it stays open
      sm.amp += (p.ampLevel - sm.amp) * 0.002;
      const lev = this.ins[7].length ? Math.max(0, Math.min(1.5, this.sum(7))) : 1;
      v[6] = Math.max(-3, Math.min(3, this.sum(6))) * lev * sm.amp;
      // Space FX (0 = Echo tape delay, 1 = Room reverb, 2 = Grit analog drive/crush)
      const fxIn = Math.max(-3, Math.min(3, this.sum(9)));
      const fxMod = this.sum(10);
      const fm = p.fxMode || 0, ft = p.fxTime ?? 0.28, ff = p.fxFeed ?? 0.45, fxm = p.fxMix ?? 0.45;
      let fxWet = 0;
      if (fm === 0) {
        const tgtSec = Math.max(0.015, Math.min(0.75, (0.02 + ft * 0.63) * Math.pow(2, Math.max(-2, Math.min(2, fxMod * 0.6)))));
        sm.fxT += (tgtSec - sm.fxT) * 0.002;
        let rp = this.fxW - sm.fxT * sr; if (rp < 0) rp += this.fxMax;
        const i0 = Math.floor(rp) % this.fxMax, i1 = (i0 + 1) % this.fxMax, fr = rp - Math.floor(rp);
        const del = this.fxBuf[i0] * (1 - fr) + this.fxBuf[i1] * fr;
        this.fxLp += (del - this.fxLp) * 0.42;
        this.fxBuf[this.fxW] = Math.tanh(fxIn + this.fxLp * Math.min(0.92, ff));
        this.fxW = (this.fxW + 1) % this.fxMax;
        fxWet = del;
      } else if (fm === 1) {
        const fb = Math.min(0.91, 0.42 + ff * 0.48);
        const damp = Math.max(0.08, Math.min(0.85, 0.16 + ft * 0.58 + fxMod * 0.2));
        let rv = 0;
        for (let c = 0; c < 4; c++) {
          const cb = this.rvCombs[c], y0 = cb.d[cb.i];
          cb.lp += (y0 - cb.lp) * damp;
          cb.d[cb.i] = Math.tanh(fxIn * 0.5 + cb.lp * fb);
          cb.i = (cb.i + 1) % cb.d.length;
          rv += y0;
        }
        rv *= 0.35;
        for (let a = 0; a < 2; a++) {
          const ap = this.rvAps[a], buf = ap.d[ap.i], outA = -rv * 0.5 + buf;
          ap.d[ap.i] = rv + buf * 0.5;
          ap.i = (ap.i + 1) % ap.d.length;
          rv = outA;
        }
        fxWet = Math.tanh(rv * 1.15);
      } else {
        const drv = Math.max(1, 1 + Math.max(0, ff + fxMod * 0.4) * 14);
        const sat = Math.tanh((fxIn + 0.09 * fxIn * fxIn) * drv);
        const holdN = Math.max(1, Math.round(1 + (1 - Math.max(0, Math.min(1, ft))) * 18));
        if (++this.fxCnt >= holdN) { this.fxCnt = 0; this.fxHold = sat; }
        fxWet = this.fxHold;
      }
      v[7] = fxIn * (1 - fxm) + fxWet * fxm;
      // Output
      sm.vol += (p.outVol - sm.vol) * 0.002;
      if (this.sinceKey < 1e9) this.sinceKey++;
      const heard = (this.playing && this.mode === 'loop' && this.patchOn) || this.key != null || (!this.playing && this.sinceKey < sr * Math.min(4, p.envR * 1.5 + 0.1));
      sm.live += ((heard ? 1 : 0) - sm.live) * 0.003;
      const patch = Math.tanh(this.sum(8) * sm.vol) * sm.live;
      let pads = 0, padSendIn = 0;
      for (let j = this.voices.length - 1; j >= 0; j--) {
        const q = this.voices[j], i0 = Math.floor(q.pos), f = q.pos - i0;
        let s = (q.d[i0] || 0) * (1 - f) + (q.d[i0 + 1] || 0) * f;
        const left = q.rate > 0 ? q.b - q.pos : q.pos - q.a;
        s *= Math.min(1, ++q.age / 32, left / 64);
        if (q.fade) { s *= q.fade; q.fade -= 1 / 150; if (q.fade <= 0) { this.voices.splice(j, 1); continue; } }
        const g = s * q.gain;
        const base = Math.max(0, Math.min(1, +(this.pads[q.pad]?.send ?? q.send ?? 0)));
        const snd = q.stepFx ? Math.min(1, Math.max(STEP_FX_SEND, base + .35)) : base;
        if (q.bus) q.bus.n = 1;
        if (q.bus && q.bus.on) { q.bus.sum += g; q.bus.sSum += g * snd; }
        else { pads += g; padSendIn += g * snd; }
        q.pos += q.rate;
        if (q.pos >= q.b || q.pos < q.a) this.voices.splice(j, 1);
      }
      for (let j = this.buses.length - 1; j >= 0; j--) {
        const b = this.buses[j];
        if (b.on) {
          pads += this.moveMix(b, Math.max(0, Math.min(1, 1 - this.toNext / this.stepNow)));
          padSendIn += b.toFx;
        }
        if (!b.n && b !== this.bus && Math.abs(b.s1) + Math.abs(b.s2) + Math.abs(b.e1) + Math.abs(b.e2) < 1e-5) this.buses.splice(j, 1);
        b.sum = b.sSum = b.n = 0;
      }
      const pfxOut = this.stepPadFx(padSendIn);
      // Time Loom live scrub/loop voice with click-free crossfade (mixes into live audio, ringL, and WAV take!)
      let loomOut = 0;
      if (this.loom) {
        const lm = this.loom, nL = lm.d.length, slen = Math.max(64, lm.b - lm.a);
        lm.amt += ((lm.off ? 0 : 1) - lm.amt) * 0.005;
        if (lm.off && lm.amt < 1e-4) { this.loom = null; }
        else {
          if (lm.pos < lm.a || lm.pos >= lm.b) {
            lm.oldPos = Math.max(0, Math.min(nL - 2, lm.pos));
            lm.xf = 1;
            lm.pos = lm.rate < 0 ? lm.b - 1 : lm.a;
          }
          const i0 = Math.floor(lm.pos), fr = lm.pos - i0;
          const i1 = i0 + 1 < lm.b ? i0 + 1 : lm.a;
          let ls = (lm.d[i0] || 0) * (1 - fr) + (lm.d[i1] || 0) * fr;
          const edge = Math.min(lm.pos - lm.a, lm.b - 1 - lm.pos);
          if (edge < 48) ls *= Math.max(0, edge / 48);
          if (lm.xf > 0) {
            const oi = Math.max(0, Math.min(nL - 2, Math.floor(lm.oldPos))), ofr = lm.oldPos - oi;
            const os = (lm.d[oi] || 0) * (1 - ofr) + (lm.d[oi + 1] || 0) * ofr;
            ls = ls * (1 - lm.xf) + os * lm.xf;
            lm.oldPos = Math.max(0, Math.min(nL - 2, lm.oldPos + lm.rate));
            lm.xf = Math.max(0, lm.xf - 1 / 96);
          }
          loomOut = ls * lm.gain * lm.amt;
          lm.pos += lm.rate;
          if (lm.pos >= lm.b) { lm.oldPos = lm.b - 1; lm.xf = 1; lm.pos = lm.a + ((lm.pos - lm.a) % slen); }
          else if (lm.pos < lm.a) { lm.oldPos = lm.a; lm.xf = 1; lm.pos = lm.b - 1 - ((lm.a - lm.pos) % slen); }
        }
      }
      let mix = Math.tanh(patch * 0.8 + pads + pfxOut + loomOut);
      // Reversible live Perform master filter (audible in BOTH Loop AND Song modes; zero effect when off!)
      this.perfAmt += ((this.perfOn ? 1 : 0) - this.perfAmt) * 0.004;
      if (this.perfAmt > 1e-4) {
        this.perfCut += (this.perfTgtCut - this.perfCut) * 0.004;
        this.perfRes += (this.perfTgtRes - this.perfRes) * 0.004;
        const pG = Math.tan(3.14159265 * Math.max(40, Math.min(sr * 0.42, this.perfCut)) / sr);
        const pK = 2 - 1.85 * Math.max(0, Math.min(0.95, this.perfRes));
        const pA1 = 1 / (1 + pG * (pG + pK));
        const pv3 = mix - this.pIc2, pbp = pA1 * this.pIc1 + pG * pA1 * pv3, plow = this.pIc2 + pG * pbp;
        this.pIc1 = 2 * pbp - this.pIc1; this.pIc2 = 2 * plow - this.pIc2;
        if (!(Math.abs(this.pIc1) < 1e4 && Math.abs(this.pIc2) < 1e4)) this.pIc1 = this.pIc2 = 0;
        mix = mix * (1 - this.perfAmt) + Math.tanh(plow) * this.perfAmt;
      }
      const amM = Math.abs(mix);
      this.mixMeter = amM > this.mixMeter ? amM : this.mixMeter * 0.9992;
      if (this.taking) {
        this.takeBuf[this.takeAt++] = mix; this.takeTotal++;
        if (this.takeTotal >= this.takeMax) this.flushTake(true, true);
        else if (this.takeAt >= this.takeBuf.length) {
          this.emit({ t: 'takeChunk', d: this.takeBuf, sr: this.sr, done: false, cap: false });
          this.takeBuf = new Float32Array(4096); this.takeAt = 0;
        }
      }
      this.quiet = Math.abs(mix) < 1e-4 ? this.quiet + 1 : 0;
      if (this.playing || this.loom || this.quiet < sr) {
        const w = this.total % this.ringLen; this.ringA[w] = patch; this.ringB[w] = mix; this.ringL[w] = loomOut; this.total++;
        const am = Math.abs(mix); if (am > this.tapeAcc) this.tapeAcc = am;
        if (++this.tapeCnt >= this.tapeStep) {
          this.tapePeaks[this.tapeIdx] = this.tapeAcc;
          this.tapeIdx = (this.tapeIdx + 1) % this.tapeN;
          this.tapeAcc = 0; this.tapeCnt = 0; this.tapeSpin++;
        }
      }
      // Listening to one cable: audio directly, control signals as a tone that rises and falls
      let y = mix;
      this.probeAmt += ((this.probe >= 0 ? 1 : 0) - this.probeAmt) * 0.004;
      if (this.probe >= 0) this.lastProbe = this.probe;
      if (this.probeAmt > 1e-3 && this.lastProbe != null) {
        const s = v[this.lastProbe]; let t;
        if (this.lastProbe >= 4) t = Math.tanh(s) * 0.5;
        else { this.probePhase = (this.probePhase + 330 * Math.pow(2, Math.max(-3, Math.min(3, s))) / sr) % 1; t = Math.sin(this.probePhase * 6.283185) * 0.2; }
        y = mix * (1 - this.probeAmt) + t * this.probeAmt;
      }
      out[i] = y;
      for (let c = 4; c < OUTS.length; c++) this.scA[c][this.scI] = v[c];
      this.scA[OUTS.length][this.scI] = mix;
      this.scI = (this.scI + 1) & 1023;
      if (++this.dec >= sr / 90) { this.dec = 0; for (let c = 0; c < 4; c++) this.scC[c][this.scJ] = v[c]; this.scJ = (this.scJ + 1) & 127; }
    }
    this.frame += n;
    if (this.job) this.sendPiece();
    this.sinceSnap += n;
    if (this.sinceSnap > sr / 30) {
      this.sinceSnap = 0;
      const roll = (r, k) => { const o = new Float32Array(r.length); o.set(r.subarray(k)); o.set(r.subarray(0, k), r.length - k); return o; };
      this.emit({ t: 'snap', playing: this.playing, quiet: this.quiet > this.sr / 10, mode: this.mode, step: this.step, bar: this.bar, block: this.block, cur: this.cur, queued: this.queued,
        v: Array.from(v), hits: this.voices.filter(q => q.age < sr / 10).map(q => q.pad),
        padPos: this.voices.reduce((m, q) => { const sl = Math.max(1, q.b - q.a); m[q.pad] = Math.max(0, Math.min(1, (q.pos - q.a) / sl)); return m; }, {}),
        loomPos: this.loom ? this.loom.pos / Math.max(1, this.loom.d.length) : -1,
        ...(this.sync ? { syncMs: this.syncErr / this.sr * 1000 } : {}),
        mixMeter: this.mixMeter,
        tape: roll(this.tapePeaks, this.tapeIdx), tapeSpin: this.tapeSpin, tapeHas: this.total > 1024,
        scopes: this.scA.map((_, c) => c < 4 ? roll(this.scC[c], this.scJ) : roll(this.scA[c], this.scI)) });
    }
  }
}
// Where to cut a sound. Pure functions over samples, shared by the chop editor and the tape.
const Cuts = {
  // A pad that plays on the steps in `row` was cut into slices that start `off` steps into it. Where does each slice go so the phrase
  // sounds the same? Slices the pad never reached before it played again are left out. `tight` ones share a step with an earlier slice.
  // `by` is how many steps late a slice plays (early when below zero), because it was cut between two steps.
  lay(row, off, swing = 0) {
    const pos = j => j + (j & 1 ? swing : 0), order = off.map((_, k) => k).sort((a, b) => off[a] - off[b]), hits = [], tight = new Set();
    for (let s = 0; s < 16; s++) if (row >> s & 1) {
      let next = 1; while (!(row >> (s + next) % 16 & 1)) next++;
      const taken = new Set();
      for (const k of order) {
        const x = pos(s) + off[k]; let at = Math.floor(x + 1e-6);
        if (pos(at + 1) - x < Math.abs(x - pos(at)) - 1e-6) at++;
        if (at - s >= next) break;
        if (taken.has(at)) { tight.add(k); continue; }
        taken.add(at); hits.push({ k, at: at % 16, from: s, by: pos(at) - x });
      }
    }
    return { hits, tight: [...tight].sort((a, b) => a - b) };
  },
  // Loudness every `hop` samples, for the sound itself and for its fast part (so a hi-hat shows over a ringing kick)
  contour(d, sr) {
    const hop = Math.max(16, Math.round(sr * 0.003)), n = Math.floor(d.length / hop), full = new Float32Array(n), fast = new Float32Array(n);
    for (let f = 0; f < n; f++) {
      let a = 0, b = 0;
      for (let i = f * hop, e = i + hop; i < e; i++) { const x = d[i], y = x - (i ? d[i - 1] : 0); a += x * x; b += y * y; }
      full[f] = Math.sqrt(a / hop); fast[f] = Math.sqrt(b / hop);
    }
    return { hop, full, fast };
  },
  // The starts of hits, in order: [{ at: sample, s: strength 0..1 }]
  hits(d, sr, contour = Cuts.contour(d, sr)) {
    const { hop, full, fast } = contour, n = full.length;
    let topA = 0, topB = 0; for (let f = 0; f < n; f++) { topA = Math.max(topA, full[f]); topB = Math.max(topB, fast[f]); }
    if (topA < 0.003) return [];
    const rise = new Float32Array(n), LOOK = 4; // compare each moment with the 12 ms before it
    const jump = (x, f, top) => {
      let was = 0; for (let k = 1; k <= LOOK; k++) was = Math.max(was, f - k >= 0 ? x[f - k] : 0);
      const now = x[f]; if (now < top * 0.04) return 0; // too quiet to be a hit
      return Math.min(1, Math.max(0, Math.log2((now + top * 0.01) / (was + top * 0.01))) / 3) * Math.sqrt(now / top);
    };
    for (let f = 0; f < n; f++) rise[f] = Math.max(jump(full, f, topA), jump(fast, f, topB));
    const out = [], gap = Math.ceil(sr * 0.045 / hop);
    for (let f = 0; f < n; f++) {
      if (rise[f] < 0.12) continue;
      let peak = true; for (let k = 1; k <= gap && peak; k++) if ((rise[f - k] ?? 0) >= rise[f] || (rise[f + k] ?? 0) > rise[f]) peak = false;
      if (peak) out.push({ at: Cuts.attack(d, f * hop, hop), s: rise[f] });
    }
    const top = out.reduce((m, h) => Math.max(m, h.s), 0);
    for (const h of out) h.s /= top || 1;
    return out;
  },
  attack(d, at, hop) { // walk to the first sample that clearly leaves what came before
    const a = Math.max(0, at - hop * 2), b = Math.min(d.length, at + hop * 2);
    let before = 0, pk = 0;
    for (let i = Math.max(0, a - hop * 2); i < a; i++) before = Math.max(before, Math.abs(d[i]));
    for (let i = a; i < b; i++) pk = Math.max(pk, Math.abs(d[i]));
    const line = before + (pk - before) * 0.12;
    let i = a; while (i < b && Math.abs(d[i]) <= line) i++;
    return Cuts.zero(d, i < b ? i : at, hop, true);
  },
  // Nearest place the wave crosses silence, within reach. back: never move later, so an attack keeps its first edge
  zero(d, at, reach, back = false) {
    at = Math.max(0, Math.min(d.length, Math.round(at)));
    if (at === 0 || at === d.length) return at;
    for (let k = 0; k <= reach; k++) for (const i of back ? [at - k] : [at - k, at + k])
      if (i > 0 && i < d.length && (d[i] === 0 || d[i - 1] <= 0 !== d[i] <= 0)) return i;
    return at;
  },
  // The softest moment between two samples, or -1 when it never really dips
  quiet(contour, from, to, dip = 0.5) {
    const { hop, full } = contour, a = Math.max(0, Math.ceil(from / hop)), b = Math.min(full.length - 1, Math.floor(to / hop));
    let best = -1, low = Infinity, high = 0;
    for (let f = a; f <= b; f++) { if (full[f] < low) { low = full[f]; best = f; } high = Math.max(high, full[f]); }
    return best >= 0 && high > 0.003 && low < high * dip ? Math.round((best + 0.5) * hop) : -1;
  },
  // What a cut at `at` should stick to: a hit, else a quiet spot, else just a clean zero crossing
  snap(d, sr, at, reach, hits, contour) {
    let near = null; for (const h of hits) { const far = Math.abs(h.at - at); if (far <= reach && (!near || far < Math.abs(near.at - at))) near = h; }
    if (near) return { at: near.at, kind: 'hit' };
    const q = Cuts.quiet(contour, at - reach, at + reach), rim = contour.hop * 1.5; // a real valley, not the edge of a fade
    if (q >= 0 && Math.abs(q - at) < reach - rim) return { at: Cuts.zero(d, q, sr * 0.003), kind: 'quiet' };
    return { at: Cuts.zero(d, at, sr * 0.003), kind: 'free' };
  },
  equal: (from, to, n) => Array.from({ length: n - 1 }, (_, i) => from + (to - from) * (i + 1) / n),
  // n slices that begin on hits. Each cut takes the best hit around its equal share, so a bar still divides like a bar
  smart(d, sr, from, to, n, hits = Cuts.hits(d, sr), contour = Cuts.contour(d, sr), least = 0) { // least = shortest slice allowed
    const w = (to - from) / n, min = Math.max(least, Math.min(w / 2, Math.max(sr * 0.045, w * 0.12)));
    const pool = hits.filter(h => h.at >= from + min && h.at <= to - min), cuts = [];
    const clear = at => at >= from + min && at <= to - min && cuts.every(c => Math.abs(c - at) >= min);
    if (pool.length <= n - 1) { for (const h of pool) if (clear(h.at)) cuts.push(h.at); }
    else for (let i = 1; i < n; i++) {
      const goal = from + w * i; let best = null, score = -Infinity;
      for (const h of pool) { const far = Math.abs(h.at - goal) / w, sc = h.s - far * 2; if (far <= 0.5 && sc > score && clear(h.at)) { best = h; score = sc; } }
      if (best) cuts.push(best.at);
    }
    while (cuts.length < n - 1) { // too few hits: divide the longest piece at a hit, a quiet spot, or its middle
      const edges = [from, ...cuts, to].sort((a, b) => a - b); let k = 0;
      for (let i = 1; i < edges.length - 1; i++) if (edges[i + 1] - edges[i] > edges[k + 1] - edges[k]) k = i;
      const a = edges[k], b = edges[k + 1], third = (b - a) / 3;
      const h = pool.filter(q => q.at > a && q.at < b && clear(q.at)).sort((x, y) => y.s - x.s)[0];
      const q = h ? h.at : Cuts.quiet(contour, a + third, b - third);
      cuts.push(h ? h.at : Cuts.zero(d, q >= 0 ? q : (a + b) / 2, sr * 0.003));
    }
    return cuts.sort((a, b) => a - b);
  },
};
function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
if (typeof registerProcessor === 'function') registerProcessor('song-engine', class extends AudioWorkletProcessor {
  constructor() { super(); this.e = new SongEngine(sampleRate, m => this.port.postMessage(m)); this.port.onmessage = ev => this.e.msg(ev.data); }
  process(_, outs) { const o = outs[0]; this.e.frame = currentFrame; this.e.render(o[0], o[0].length); for (let c = 1; c < o.length; c++) o[c].set(o[0]); return true; }
});
if (typeof module !== 'undefined') module.exports = { SongEngine, Cuts, OUTS, INS, SCALES, degToOct };
