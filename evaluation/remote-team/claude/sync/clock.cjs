// Follower-side clock estimate. Input is ping results, output is where the host's bars fall on this device's frame counter.
// No engine or network code here, so the same class could sit behind any connection.
class ClockFollower {
  constructor(sr, hostSr, keepSec = 60) { this.sr = sr; this.hostSr = hostSr; this.keep = keepSec * sr; this.p = []; }
  // t0, t3: local frames when the ping left and its reply arrived. h: the host frame counter when it answered.
  // Both ends act only at 128-sample block edges: the host's counter reads half a block old on average, and a reply is
  // noticed half a block late. Uncorrected, that puts every bar about 2 ms late.
  add(t0, h, t3) { h += 64; t3 -= 64; this.p.push({ x: (t0 + t3) / 2, h, rtt: t3 - t0 }); while (this.p.length && this.p[0].x < t3 - this.keep) this.p.shift(); }
  // Trust the fastest third of recent pings, where delay is most likely equal both ways, then fit offset and rate.
  fit() {
    const n = this.p.length; if (n < 4) return null;
    const best = [...this.p].sort((a, b) => a.rtt - b.rtt).slice(0, Math.max(4, Math.ceil(n / 3)));
    const nominal = this.sr / this.hostSr, mx = best.reduce((s, q) => s + q.x, 0) / best.length, mh = best.reduce((s, q) => s + q.h, 0) / best.length;
    let sxx = 0, sxh = 0; for (const q of best) { sxx += (q.h - mh) ** 2; sxh += (q.h - mh) * (q.x - mx - (q.h - mh) * nominal); }
    // Too short a history cannot tell drift from jitter, so lean on the nominal rate until about 15 s are spread out
    const lean = best.length * (this.hostSr * 8) ** 2, ppm = Math.max(-5e-4, Math.min(5e-4, sxh / (sxx + lean) / nominal));
    const rate = nominal * (1 + ppm);
    return { rate, toLocal: h => mx + (h - mh) * rate };
  }
}
module.exports = { ClockFollower };
