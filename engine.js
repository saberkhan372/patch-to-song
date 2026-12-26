// Sound engine. One class, used three ways: inside an AudioWorklet, inside a
// fallback processor, and offline (starter drums, song export, tests).
// Every signal is computed one sample at a time, so any output can feed any input.
const OUTS = ['seq.pitch', 'seq.gate', 'lfo.out', 'env.out', 'osc.out', 'filter.out', 'amp.out'];
const INS = ['osc.pitch', 'osc.mod', 'lfo.rate', 'env.gate', 'filter.in', 'filter.mod', 'amp.in', 'amp.mod', 'out.in'];
const PENTA = [0, 3, 5, 7, 10];
const degToOct = d => (PENTA[d % 5] + 12 * Math.floor(d / 5)) / 12;

class SongEngine {
  constructor(sr, emit) {
    this.sr = sr; this.emit = emit || (() => {});
    this.v = new Float64Array(7);
    this.ins = INS.map(() => []);
    this.p = null; this.bpm = 100;
    this.phase = 0; this.lfoPhase = 0; this.hold = 0;
    this.env = 0; this.envUp = false; this.gateWas = false;
    this.ic1 = 0; this.ic2 = 0;
    this.sm = { cut: 800, amp: 0.8, vol: 0.7, live: 0, patch: 1 };
    this.playing = false; this.mode = 'loop'; this.patchOn = true;
    this.step = -1; this.toNext = 0; this.bar = -1; this.block = -1; this.blockBar = 0; this.blockId = null; this.runId = 0;
    this.pats = []; this.cur = 0; this.queued = null; this.song = [];
    this.pads = []; this.samples = {}; this.voices = [];
    this.key = null; this.keyPitch = 0; this.sinceKey = 1e9;
    this.probe = -1; this.probePhase = 0; this.probeAmt = 0;
    this.taking = false; this.takeBuf = null; this.takeAt = 0; this.takeMax = Math.floor(sr * 180); this.takeTotal = 0;
    this.ringLen = Math.floor(sr * 30);
    this.ringA = new Float32Array(this.ringLen); // the patch alone
    this.ringB = new Float32Array(this.ringLen); // everything you hear
    this.total = 0; this.quiet = 1e9;
    this.hist = []; // which patch was playing, on the same clock as the rings
    this.marks = []; this.job = null; // where bars and hand-played phrases began; a copy of the past being sent out
    this.playMark = 0; this.beatMark = 0; this.barMark = 0; this.keyMark = -1;
    this.scA = [...OUTS, 'mix'].map(() => new Float32Array(1024)); this.scI = 0;
    this.scC = OUTS.map(() => new Float32Array(128)); this.scJ = 0; this.dec = 0;
    this.sinceSnap = 0;
  }
  msg(m) {
    switch (m.t) {
      case 'patch':
        this.p = m.patch.p; this.remember(JSON.stringify(m.patch));
        this.ins = INS.map(i => m.patch.cables.filter(c => c.split('>')[1] === i).map(c => OUTS.indexOf(c.split('>')[0])).filter(i => i >= 0));
        break;
      case 'set':
        Object.assign(this, m.v); // bpm, pats, song, pads, cur, patchOn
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
      case 'sample': this.samples[m.id] = { d: m.d, sr: m.sr }; break;
      case 'queue': if (this.playing && this.mode === 'loop') this.queued = m.pat; else this.cur = m.pat; break;
      case 'play':
        this.runId = m.run ?? ++this.runId;
        this.playing = true; this.mode = m.mode; this.step = -1; this.toNext = 0; this.bar = -1; this.block = -1; this.blockBar = 0; this.blockId = null; this.queued = null;
        this.playMark = this.beatMark = this.barMark = this.total; this.keyMark = -1; break;
      case 'stop': this.probe = -1; this.halt(); break;
      case 'key':
        if (m.deg == null) { this.key = null; this.sinceKey = 0; }
        else { if (!this.playing && (this.keyMark < 0 || this.quiet > this.sr / 2)) { this.keyMark = this.total; this.mark('hand'); } this.key = m.deg; this.keyPitch = degToOct(m.deg); this.gateWas = false; }
        break;
      case 'pad': this.hit(m.i); break;
      case 'probe': this.probe = m.out == null ? -1 : OUTS.indexOf(m.out); break;
      case 'take':
        if (m.on) { this.taking = true; this.takeBuf = new Float32Array(4096); this.takeAt = 0; this.takeTotal = 0; }
        else this.flushTake(true);
        break;
      case 'capture': this.capture(m); break;
      case 'recent': this.recent(m); break;
    }
  }
  halt(cut = false) { // cut: the song was shortened under the playhead, so it did not reach its end
    if (!this.playing) return;
    this.playing = false; this.probe = -1; this.blockId = null; this.mark('end'); for (const v of this.voices) v.fade = v.fade || 1; this.emit({ t: 'stopped', mode: this.mode, cut, run: this.runId });
  }
  flushTake(done, cap = false) {
    if (!this.taking) return;
    const d = this.takeAt ? this.takeBuf.subarray(0, this.takeAt).slice() : new Float32Array(0);
    this.taking = false; this.takeBuf = null; this.takeAt = 0;
    this.emit({ t: 'takeChunk', d, sr: this.sr, done, cap });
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
    if (s % 4 === 0) this.beatMark = this.total;
    const rows = this.pats[this.cur], mute = this.mode === 'song' ? this.song[this.block].mute : 0;
    if (rows) for (let i = 0; i < 8; i++) if (rows[i] >> s & 1 && !(mute >> i & 1)) this.hit(i);
  }
  hit(i) {
    const pad = this.pads[i], smp = pad && this.samples[pad.sid];
    if (!smp) return;
    for (const v of this.voices) if (v.pad === i) v.fade = v.fade || 1;
    const n = smp.d.length, a = pad.start * n, b = Math.max(a + 32, pad.end * n);
    const rate = Math.pow(2, pad.semi / 12) * smp.sr / this.sr;
    this.voices.push({ pad: i, d: smp.d, pos: pad.rev ? b - 1 : a, a, b, rate: pad.rev ? -rate : rate, gain: pad.gain, fade: 0, age: 0 });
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
  recent({ src }) { // describe the bars still in the ring, then send their sound in small pieces so playback never stalls
    const end = this.total, start = Math.max(0, end - this.ringLen + Math.floor(this.sr / 2)), segs = [];
    this.marks.forEach((m, i) => { const b = this.marks[i + 1] ? this.marks[i + 1].at : end;
      if (m.kind !== 'end' && m.at >= start && b > m.at) segs.push({ a: m.at - start, b: b - start, hand: m.kind === 'hand', short: b - m.at < m.len * 0.98, ...this.heardPatch(m.at, b) }); });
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
    const ring = src === 'all' ? this.ringB : this.ringA;
    let len, end, short = false;
    if (!this.playing && this.keyMark >= 0) { end = this.total; len = end - this.keyMark; }
    else {
      const want = Math.round(beats * 4 * this.stepLen());
      end = beats < 4 ? this.beatMark : this.barMark; len = Math.min(want, end - this.playMark);
      if (len < want) { end = Math.min(this.total, this.playMark + want); len = end - this.playMark; short = len < want; }
    }
    len = Math.floor(Math.min(len, this.ringLen, this.total)); end = Math.floor(end);
    const from = end - len;
    let d = new Float32Array(Math.max(0, len));
    for (let i = 0; i < len; i++) d[i] = ring[(from + i) % this.ringLen];
    d = SongEngine.clip(d, this.sr, !this.playing && this.keyMark >= 0);
    if (!d) { this.emit({ t: 'captured', id, d }); return; }
    this.emit({ t: 'captured', id, d, sr: this.sr, short, ...this.heardPatch(from, from + d.length) });
  }
  sum(k) { const a = this.ins[k]; let s = 0; for (let i = 0; i < a.length; i++) s += this.v[a[i]]; return s; }
  render(out, n) {
    const p = this.p, sr = this.sr, v = this.v, sm = this.sm;
    if (!p) { out.fill(0); return; }
    const aAtt = 1 / Math.max(1, p.envA * sr), kD = 1 - Math.exp(-4 / (p.envD * sr)), kR = 1 - Math.exp(-4 / (p.envR * sr));
    const seqLen = this.stepLen();
    for (let i = 0; i < n; i++) {
      if (this.playing) { if (this.toNext <= 0) { this.tick(); this.toNext += seqLen; } this.toNext--; }
      // Sequencer: eight notes per bar, two pattern steps each
      if (this.key != null) { v[0] = this.keyPitch; v[1] = 1; }
      else if (this.playing && this.step >= 0) {
        const st = (this.step >> 1) % 8, frac = ((this.step & 1) + 1 - this.toNext / seqLen) / 2;
        if (p.on >> st & 1) { v[0] = degToOct(p.notes[st]); v[1] = frac < 0.6 ? 1 : 0; } else v[1] = 0;
      } else v[1] = 0;
      // LFO
      const lr = Math.min(60, p.lfoRate * Math.pow(2, Math.max(-4, Math.min(4, this.sum(2) * 2))));
      this.lfoPhase += lr / sr;
      if (this.lfoPhase >= 1) { this.lfoPhase -= 1; this.hold = Math.random() * 2 - 1; }
      const lp = this.lfoPhase;
      v[2] = p.lfoShape === 0 ? Math.sin(lp * 6.283185) : p.lfoShape === 1 ? (lp < 0.5 ? 1 : -1) : p.lfoShape === 2 ? 1 - 2 * lp : this.hold;
      // Envelope
      const g = this.sum(3) > 0.5;
      if (g && !this.gateWas) this.envUp = true;
      this.gateWas = g;
      if (g) {
        if (this.envUp) { this.env += aAtt; if (this.env >= 1) { this.env = 1; this.envUp = false; } }
        else this.env += (p.envS - this.env) * kD;
      } else { this.envUp = false; this.env -= this.env * kR; }
      v[3] = this.env;
      // Oscillator
      const oct = Math.max(-6, Math.min(7, this.sum(0) + p.oscTune / 12 + this.sum(1) * p.oscMod * 4));
      const dt = Math.min(0.45, 110 * Math.pow(2, oct) / sr);
      this.phase += dt; if (this.phase >= 1) this.phase -= 1;
      const ph = this.phase; let o;
      if (p.oscWave === 0) o = Math.sin(ph * 6.283185);
      else if (p.oscWave === 1) o = 1 - 4 * Math.abs(ph - 0.5);
      else if (p.oscWave === 2) o = 2 * ph - 1 - blep(ph, dt);
      else if (p.oscWave === 3) o = (ph < 0.5 ? 1 : -1) + blep(ph, dt) - blep((ph + 0.5) % 1, dt);
      else o = Math.random() * 2 - 1;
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
      // Output
      sm.vol += (p.outVol - sm.vol) * 0.002;
      if (this.sinceKey < 1e9) this.sinceKey++;
      const heard = (this.playing && this.mode === 'loop' && this.patchOn) || this.key != null || (!this.playing && this.sinceKey < sr * Math.min(4, p.envR * 1.5 + 0.1));
      sm.live += ((heard ? 1 : 0) - sm.live) * 0.003;
      const patch = Math.tanh(this.sum(8) * sm.vol) * sm.live;
      let pads = 0;
      for (let j = this.voices.length - 1; j >= 0; j--) {
        const q = this.voices[j], i0 = Math.floor(q.pos), f = q.pos - i0;
        let s = (q.d[i0] || 0) * (1 - f) + (q.d[i0 + 1] || 0) * f;
        const left = q.rate > 0 ? q.b - q.pos : q.pos - q.a;
        s *= Math.min(1, ++q.age / 32, left / 64);
        if (q.fade) { s *= q.fade; q.fade -= 1 / 150; if (q.fade <= 0) { this.voices.splice(j, 1); continue; } }
        pads += s * q.gain; q.pos += q.rate;
        if (q.pos >= q.b || q.pos < q.a) this.voices.splice(j, 1);
      }
      const mix = Math.tanh(patch * 0.8 + pads);
      if (this.taking) {
        this.takeBuf[this.takeAt++] = mix; this.takeTotal++;
        if (this.takeTotal >= this.takeMax) this.flushTake(true, true);
        else if (this.takeAt >= this.takeBuf.length) {
          this.emit({ t: 'takeChunk', d: this.takeBuf, sr: this.sr, done: false, cap: false });
          this.takeBuf = new Float32Array(4096); this.takeAt = 0;
        }
      }
      this.quiet = Math.abs(mix) < 1e-4 ? this.quiet + 1 : 0;
      if (this.playing || this.quiet < sr) { const w = this.total % this.ringLen; this.ringA[w] = patch; this.ringB[w] = mix; this.total++; }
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
      for (let c = 4; c < 7; c++) this.scA[c][this.scI] = v[c];
      this.scA[7][this.scI] = mix;
      this.scI = (this.scI + 1) & 1023;
      if (++this.dec >= sr / 90) { this.dec = 0; for (let c = 0; c < 4; c++) this.scC[c][this.scJ] = v[c]; this.scJ = (this.scJ + 1) & 127; }
    }
    if (this.job) this.sendPiece();
    this.sinceSnap += n;
    if (this.sinceSnap > sr / 30) {
      this.sinceSnap = 0;
      const roll = (r, k) => { const o = new Float32Array(r.length); o.set(r.subarray(k)); o.set(r.subarray(0, k), r.length - k); return o; };
      this.emit({ t: 'snap', playing: this.playing, quiet: this.quiet > this.sr / 10, mode: this.mode, step: this.step, bar: this.bar, block: this.block, cur: this.cur, queued: this.queued,
        v: Array.from(v), hits: this.voices.filter(q => q.age < sr / 10).map(q => q.pad), scopes: this.scA.map((_, c) => c < 4 ? roll(this.scC[c], this.scJ) : roll(this.scA[c], this.scI)) });
    }
  }
}
function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
if (typeof registerProcessor === 'function') registerProcessor('song-engine', class extends AudioWorkletProcessor {
  constructor() { super(); this.e = new SongEngine(sampleRate, m => this.port.postMessage(m)); this.port.onmessage = ev => this.e.msg(ev.data); }
  process(_, outs) { const o = outs[0]; this.e.render(o[0], o[0].length); for (let c = 1; c < o.length; c++) o[c].set(o[0]); return true; }
});
if (typeof module !== 'undefined') module.exports = { SongEngine, OUTS, INS };
