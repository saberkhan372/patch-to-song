// Shared pieces for the timing experiment: a click project, and a detector that reads time from rendered audio only.
const { SongEngine } = require('../engine.js');
const BPM = 120, BARS = 150; // five minutes
const patch = (over = {}, cables = ['osc.out>out.in']) => ({ p: { on: 0, notes: Array(8).fill(0), lfoRate: 2, lfoShape: 0, envA: .01, envD: .2, envS: .5, envR: .1, oscTune: 0, oscMod: 0, oscWave: 0, filtCut: 800, filtRes: .2, filtMod: 0, filtMode: 0, ampLevel: .8, outVol: .7, ...over }, cables });
// Pad 0 plays a loud click on beat 1, pad 1 a quiet click on beats 2, 3 and 4. The patch itself is muted.
function clicker(sr, bpm = BPM, emit) {
  const e = new SongEngine(sr, emit), burst = g => { const d = new Float32Array(96); for (let i = 0; i < 96; i++) d[i] = g; return d; };
  e.msg({ t: 'patch', patch: patch() });
  e.msg({ t: 'sample', id: 'a', d: burst(.8), sr }); e.msg({ t: 'sample', id: 'b', d: burst(.25), sr });
  const pad = sid => ({ sid, start: 0, end: 1, semi: 0, gain: 1 });
  e.msg({ t: 'set', v: { bpm, swing: 0, patchOn: false, pads: [pad('a'), pad('b')], pats: [[1, 1 << 4 | 1 << 8 | 1 << 12, 0, 0, 0, 0, 0, 0]], song: [] } });
  return e;
}
// Counts frames outside the engine. A click is the first sound after 20 ms of silence.
class Ear {
  constructor(sr) { this.gap = sr * .02; this.quiet = 1e9; this.hits = []; this.last = null; }
  hear(buf, f0) {
    for (let i = 0; i < buf.length; i++) {
      const a = Math.abs(buf[i]);
      if (a > .01) { if (this.quiet > this.gap) this.hits.push(this.last = { f: f0 + i, pk: 0 }); if (this.last && a > this.last.pk) this.last.pk = a; this.quiet = 0; }
      else this.quiet++;
    }
  }
}
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : NaN; };
module.exports = { SongEngine, clicker, patch, Ear, pct, BPM, BARS };
