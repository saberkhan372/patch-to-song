// One follower for five simulated minutes. args: JSON {cond, strategy, seed}. Host downbeats come from the parent.
const { clicker, Ear, pct, BARS } = require('./rig.cjs'), { ClockFollower } = require('./clock.cjs');
const HOST = 48000, SR = 44100, Q = 128;
function rng(seed) { let x = seed * 2654435761 >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
function run({ cond, strategy, seed, host }) {
  const R = rng(seed * 97 + 13), hz = HOST * (1 + cond.hostPpm / 1e6), fz = SR * (1 + cond.ppm / 1e6), phase = R() * 3; // the follower's audio began at another moment
  const hostFrame = t => Math.floor(t * hz / Q) * Q, localTime = f => f / fz + phase - 3; // a page can read its audio clock only to one 128-sample block
  const delay = extra => (cond.base + extra - Math.log(1 - R()) * cond.jitter + (R() < cond.spike ? 50 + R() * 200 : 0)) / 1000;
  const e = clicker(SR), ear = new Ear(SR), clock = new ClockFollower(SR, HOST), buf = new Float32Array(Q), box = [];
  const startHost = host.start, t0 = startHost / hz, len = 16 * HOST * 60 / 120 / 4, post = (t, fn) => { box.push({ t, fn }); box.sort((a, b) => a.t - b.t); };
  let nextPing = .1, pings = 0, started = false, syncErrs = [];
  if (strategy === 'naive') post(t0 + delay(0), () => e.msg({ t: 'play', mode: 'loop' })); // "Play" sent when the host starts
  const end = t0 + BARS * 2 + 1.0;
  for (let f = 0; localTime(f) < end; f += Q) {
    const t = localTime(f);
    while (box.length && box[0].t <= t) box.shift().fn(f);
    if (strategy !== 'naive' && t >= nextPing) {
      const n = pings++; nextPing = t + (n < 20 ? .1 : 1); // a quick burst first, then once a second
      const cut = cond.lose === n || (cond.gap && t > cond.gap[0] && t < cond.gap[1]);
      if (!cut) { const up = delay(cond.asym || 0), down = delay(0); post(t + up + down, g => { clock.add(f, hostFrame(t + up), g); }); }
      const m = clock.fit();
      if (m && !started && t > t0 - 1) { started = true; e.msg({ t: 'play', mode: 'loop', at: m.toLocal(startHost), run: 1 }); }
      if (m && started && strategy === 'corrected') e.msg({ t: 'sync', run: 1, bar: 0, at: m.toLocal(startHost), len: len * m.rate });
    }
    e.render(buf, Q); ear.hear(buf, f);
  }
  // Compare true times, matching each click to its own number. A skip or a double would shift every later match.
  const mine = ear.hits.map(h => ({ t: localTime(h.f), down: h.pk > .4 })).filter(h => h.t < t0 + BARS * 2 - .25), downs = mine.filter(h => h.down);
  let miss = 0, dbl = 0; const seen = new Map();
  for (const h of mine) { const k = Math.round((h.t - t0) / .5); seen.set(k, (seen.get(k) || 0) + 1); if ((k % 4 === 0) !== h.down) miss++; }
  for (let k = 0; k < BARS * 4; k++) { const c = seen.get(k) || 0; if (!c) miss++; else dbl += c - 1; }
  const err = downs.map((h, k) => (h.t - host.downs[k] / hz) * 1000), abs = err.map(Math.abs);
  const gaps = mine.slice(1).map((h, i) => Math.abs((h.t - mine[i].t) - .5) * 1000);
  return { cond: cond.name, strategy, seed, n: err.length, first: err[0], last: err[err.length - 1], med: pct(abs, .5), p95: pct(abs, .95), max: Math.max(...abs), skipped: miss, doubled: dbl, wobble: Math.max(...gaps), abs, err };
}
if (require.main === module) { process.on('message', j => process.send(run(j))); }
module.exports = { run };
