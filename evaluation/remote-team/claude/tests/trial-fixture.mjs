import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
export const T = createRequire(import.meta.url)('../trial/trial.js');
// A made-up recording. offset(t) in ms is how late the follower is; clocks run on the recorder's time.
export function fixture({ sr = 48000, sec = 300, offset = () => 0, noise = 0, miss = 0, gap, echo = 0, hostGain = .3, folGain = .2, roles = ['host', 'follower'], beat = T.BEAT, mute, hum = 0, seed = 1, lead = 2.3 }) {
  let s = seed * 7919 >>> 0 || 1; const R = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const x = new Float32Array(Math.round((sec + lead + 3) * sr)), n = Math.floor(sec / beat);
  const hit = (role, t, g) => { if (R() < miss) return; T.add(x, sr, role, t, g); if (echo) { T.add(x, sr, role, t + .0061, g * echo); T.add(x, sr, role, t + .0173, g * echo * .6); } };
  for (let k = 0; k < n; k++) { const t = lead + k * beat, dead = gap && t - lead > gap[0] && t - lead < gap[1];
    for (const extra of k % 4 ? [0] : [0, beat / 4]) { if (!dead && mute !== 'host') hit(roles[0], t + extra, hostGain); if (!dead && mute !== 'follower') hit(roles[1], t + extra + offset(t - lead) / 1000, folGain); } }
  if (noise || hum) for (let i = 0; i < x.length; i++) x[i] += noise * (R() + R() + R() - 1.5) * 2 + hum * Math.sin(i / sr * 754);
  return [x, sr];
}
export const run = o => T.analyze(...fixture(o)), near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m}: ${a} should be ${b} ±${d}`);
