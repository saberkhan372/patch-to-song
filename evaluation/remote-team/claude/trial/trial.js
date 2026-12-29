// Two-speaker trial: test clicks and an offline analyzer. Plain functions over samples, for the page and for Node.
// Nothing here records, uploads or listens.
(function (root) {
  const BPM = 120, BEAT = 60 / BPM, EXTRA = BEAT / 4; // each bar's first beat has a second click a sixteenth later, so bars can be told apart
  const SOUNDS = { host: [900, 2400], follower: [3400, 6800] }; // rising chirps in separate ranges, so each can be found under the other
  const LEN = 0.022;
  // The click at time t seconds after its start. Quadrature gives a second copy a quarter turn on, used to find it at any phase.
  function click(role, t, quad) {
    if (t < 0 || t >= LEN) return 0;
    const [a, b] = SOUNDS[role], ph = 2 * Math.PI * (a * t + (b - a) * t * t / (2 * LEN));
    return Math.sin(Math.PI * t / LEN) ** 2 * Math.sin(ph + (quad ? Math.PI / 2 : 0));
  }
  function add(out, sr, role, at, gain) { for (let i = Math.max(0, Math.ceil(at * sr)), e = Math.min(out.length, (at + LEN) * sr); i < e; i++) out[i] += gain * click(role, i / sr - at); }
  function bar(role, sr) { const d = new Float32Array(Math.round(4 * BEAT * sr)); for (let k = 0; k < 4; k++) add(d, sr, role, k * BEAT, .8); add(d, sr, role, EXTRA, .8); return d; }

  function fft(re, im, inv) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) {
      const h = len >> 1, st = n / len;
      for (let k = 0; k < h; k++) { const c = cos[k * st], s = inv ? sin[k * st] : -sin[k * st]; for (let i = k; i < n; i += len) { const j = i + h, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } }
    }
  }
  const N = 8192, cos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)), sin = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin(2 * Math.PI * i / N));
  const median = a => { const s = Float64Array.from(a).sort(); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
  const pct = (a, q) => { const s = Float64Array.from(a).sort(); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : NaN; };

  // How strongly each sample looks like the start of this click
  function match(x, sr) {
    const L = Math.ceil(LEN * sr), hop = N - L, roles = Object.keys(SOUNDS), T = {}, out = {};
    for (const r of roles) { const re = new Float64Array(N), im = new Float64Array(N); let e = 0; for (let i = 0; i < L; i++) { re[i] = click(r, i / sr); im[i] = click(r, i / sr, true); e += re[i] ** 2; } for (let i = 0; i < L; i++) { re[i] /= e; im[i] /= e; } fft(re, im); T[r] = [re, im]; out[r] = new Float32Array(x.length); }
    const a = new Float64Array(N), b = new Float64Array(N), c = new Float64Array(N), d = new Float64Array(N);
    for (let p = 0; p < x.length; p += hop) {
      a.fill(0); b.fill(0); for (let i = 0; i < N && p + i < x.length; i++) a[i] = x[p + i];
      fft(a, b);
      for (const r of roles) { const [tr, ti] = T[r]; for (let i = 0; i < N; i++) { c[i] = a[i] * tr[i] + b[i] * ti[i]; d[i] = b[i] * tr[i] - a[i] * ti[i]; } fft(c, d, true); for (let i = 0; i < hop && p + i < x.length; i++) out[r][p + i] = Math.hypot(c[i], d[i]) / N; }
    }
    return out;
  }
  // Peaks well above the noise around them. The first strong arrival wins over a later, louder reflection.
  function hits(m, sr) {
    const w = Math.round(sr * .012), tops = [], seg = Math.round(sr * 4), floor = [];
    for (let s = 0; s < m.length; s += seg) { const q = []; for (let i = s; i < Math.min(m.length, s + seg); i += 37) q.push(m[i]); floor.push(median(q)); }
    for (let i = 1; i < m.length - 1; i++) if (m[i] > m[i - 1] && m[i] >= m[i + 1] && m[i] > 7 * floor[Math.floor(i / seg)] + 1e-7) { const z = tops[tops.length - 1]; if (z && i - z.i < w) { if (m[i] > z.v) { z.i = i; z.v = m[i]; } } else tops.push({ i, v: m[i] }); }
    if (!tops.length) return [];
    const strong = pct(tops.map(t => t.v), .9);
    return tops.filter(t => t.v > strong * .12).map(t => {
      let i = t.i; for (let j = Math.max(1, t.i - w); j < t.i - sr * .001; j++) if (m[j] > .6 * t.v && m[j] > m[j - 1] && m[j] >= m[j + 1]) { i = j; break; }
      const a = m[i - 1], b = m[i], c = m[i + 1], den = a - 2 * b + c; return { t: (i + (den ? .5 * (a - c) / den : 0)) / sr, v: t.v };
    });
  }
  // Number each hit by beat. Follows slow drift and survives gaps, but not a jump.
  function number(h) {
    if (h.length < 16) return { why: 'too few clicks found' };
    let best = 0, phase = 0; const early = h.filter(q => q.t < h[0].t + 40);
    for (let s = 0; s < BEAT; s += .002) { let n = 0; for (const q of early) { const d = Math.abs(((q.t - s) % BEAT + 1.5 * BEAT) % BEAT - BEAT / 2); if (d < .006) n++; } if (n > best) { best = n; phase = s; } }
    const tol = .035, beats = new Map(), used = new Set(); let ref = null, rk = 0, ambiguous = 0;
    const k0 = Math.floor((h[0].t - phase) / BEAT) - 1, k1 = Math.ceil((h[h.length - 1].t - phase) / BEAT) + 1; let j = 0;
    for (let k = k0; k <= k1; k++) {
      const want = ref == null ? phase + k * BEAT : ref + (k - rk) * BEAT; while (j < h.length && h[j].t < want - tol) j++;
      const c = []; for (let q = j; q < h.length && h[q].t <= want + tol; q++) c.push(q); if (!c.length) continue;
      c.sort((a, b) => h[b].v - h[a].v); if (c[1] != null && h[c[1]].v > .6 * h[c[0]].v) { ambiguous++; continue; }
      beats.set(k, h[c[0]].t); used.add(c[0]); ref = ref == null ? h[c[0]].t : want + (h[c[0]].t - want) * .5; rk = k;
    }
    const votes = [0, 0, 0, 0], seen = [0, 0, 0, 0]; let e = 0;
    for (const [k, t] of beats) { const m = (k % 4 + 4) % 4; seen[m]++; while (e < h.length && h[e].t < t + EXTRA - .012) e++; if (e < h.length && h[e].t <= t + EXTRA + .012) { votes[m]++; used.add(e); } }
    const frac = votes.map((v, i) => seen[i] ? v / seen[i] : 0), order = [0, 1, 2, 3].sort((a, b) => frac[b] - frac[a]);
    if (beats.size < 16) return { why: 'no steady 120 BPM pattern' };
    if (frac[order[0]] < .5 || frac[order[1]] > .5 * frac[order[0]]) return { why: 'cannot tell which beat starts the bar' };
    const out = new Map(); for (const [k, t] of beats) out.set(k - order[0], t);
    let stray = 0, last = -1; h.forEach((q, i) => { if (used.has(i)) last = q.t; else if (q.t - last > .1) stray++; }); // a click soon after a counted one is a reflection
    const ks = [...out.keys()]; return { beats: out, first: Math.min(...ks), last: Math.max(...ks), ambiguous, stray };
  }
  function line(xs, ys) { // median of slopes, so a few bad hits cannot tilt it
    const s = [], n = xs.length, st = Math.max(1, Math.floor(n / 400)); for (let i = 0; i < n; i += st) for (let j = i + 1; j < n; j += st) if (xs[j] - xs[i] > 5) s.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
    const m = median(s); return { slope: m, at0: median(ys.map((y, i) => y - m * xs[i])) };
  }
  function analyze(x, sr) {
    const r = { verdict: 'inconclusive', reasons: [], seconds: x.length / sr }, no = w => { r.reasons.push(w); return r; };
    if (sr < 16000) return no('the recording needs a sample rate of 16 kHz or more');
    if (r.seconds < 30) return no('the recording is under 30 seconds');
    const m = match(x, sr), g = {}; for (const role of Object.keys(SOUNDS)) { g[role] = number(hits(m[role], sr)); if (g[role].why) no(role + ': ' + g[role].why); }
    if (r.reasons.length) return r;
    const { host, follower } = g; // both count bars from their own start, so slide whole bars until they are closest
    const h0 = median([...host.beats].map(([k, t]) => t - k * BEAT)), f0 = median([...follower.beats].map(([k, t]) => t - k * BEAT)), shift = Math.round((f0 - h0) / (4 * BEAT)) * 4;
    const from = Math.max(host.first, follower.first + shift), to = Math.min(host.last, follower.last + shift), xs = [], ys = [], ks = []; let missHost = 0, missFollower = 0;
    for (let k = from; k <= to; k++) { const a = host.beats.get(k), b = follower.beats.get(k - shift); if (a == null) missHost++; if (b == null) missFollower++; if (a != null && b != null) { ks.push(k); xs.push(a); ys.push((b - a) * 1000); } }
    const expected = Math.max(0, to - from + 1); if (xs.length < 40 || expected * BEAT < 30) return no('the two devices overlap for too short a time');
    const start = xs[0], rel = xs.map(v => v - start), fit = line(rel, ys), res = ys.map((y, i) => Math.abs(y - fit.at0 - fit.slope * rel[i])), end = rel[rel.length - 1], third = a => median(a);
    let gap = 0; for (let i = 1; i < xs.length; i++) gap = Math.max(gap, xs[i] - xs[i - 1]);
    Object.assign(r, { offsetMs: fit.at0, driftMsPerMin: fit.slope * 60, endOffsetMs: fit.at0 + fit.slope * end, residualP95Ms: pct(res, .95), residualWorstMs: Math.max(...res),
      first20sMs: third(ys.filter((_, i) => rel[i] < 20)), last20sMs: third(ys.filter((_, i) => rel[i] > end - 20)),
      minutes: end / 60, expected, matched: xs.length, missingHost: missHost, missingFollower: missFollower, ambiguous: host.ambiguous + follower.ambiguous, stray: host.stray + follower.stray, longestGapS: gap });
    const o = ys.map((v, i) => [+rel[i].toFixed(3), +v.toFixed(3)]); r.points = o;
    if (xs.length < .75 * expected) no(`only ${xs.length} of ${expected} beats were heard from both devices`);
    if (r.stray > .1 * expected) no('many clicks fell off the beat, so playback probably jumped or restarted');
    const span = Math.max(host.last, follower.last + shift) - Math.min(host.first, follower.first + shift) + 1; r.onlyOneDeviceS = (span - expected) * BEAT;
    if (expected < .75 * span) no('one device was missing for much of the recording');
    if (r.ambiguous > .1 * expected) no('too many beats had two equally strong clicks');
    if (Math.max(Math.abs(r.first20sMs), Math.abs(r.last20sMs)) > 850) no('the devices are nearly half a bar apart, so which one is late is a guess');
    if (r.residualP95Ms > 10) no('the gap does not follow a steady line, so an offset and drift do not describe it');
    if (end < 120) r.note = 'Under two minutes: treat the drift figure as rough.';
    if (!r.reasons.length) r.verdict = 'measured';
    return r;
  }
  function readWav(buf) { // PCM 16, 24, 32 or float 32. Uses the first channel: mixing two microphones can blur a click
    const v = new DataView(buf), tag = p => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3)); let fmt, d, p = 12;
    if (buf.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw Error('This is not a WAV file.');
    while (p + 8 <= buf.byteLength) { const id = tag(p), n = v.getUint32(p + 4, true), q = p + 8; if (id === 'fmt ') { fmt = { k: v.getUint16(q, true), ch: v.getUint16(q + 2, true), sr: v.getUint32(q + 4, true), al: v.getUint16(q + 12, true), bits: v.getUint16(q + 14, true) }; if (fmt.k === 0xFFFE && n >= 26) fmt.k = v.getUint16(q + 24, true); } if (id === 'data') { d = { q, n: Math.min(n, buf.byteLength - q) }; break; } p = q + n + (n & 1); }
    const ok = fmt && d && fmt.ch && fmt.al === fmt.ch * fmt.bits / 8 && (fmt.k === 1 && [16, 24, 32].includes(fmt.bits) || fmt.k === 3 && fmt.bits === 32); if (!ok) throw Error('Use a WAV with 16, 24 or 32-bit samples.');
    const x = new Float32Array(Math.floor(d.n / fmt.al)), rd = fmt.k === 3 ? q => v.getFloat32(q, true) : fmt.bits === 16 ? q => v.getInt16(q, true) / 32768 : fmt.bits === 24 ? q => (v.getUint8(q) | v.getUint8(q + 1) << 8 | v.getInt8(q + 2) << 16) / 8388608 : q => v.getInt32(q, true) / 2147483648;
    for (let i = 0; i < x.length; i++) x[i] = rd(d.q + i * fmt.al); return { x, sr: fmt.sr, channels: fmt.ch };
  }
  function writeWav(x, sr) {
    const b = new ArrayBuffer(44 + x.length * 2), v = new DataView(b), s = (p, t) => { for (let i = 0; i < t.length; i++) v.setUint8(p + i, t.charCodeAt(i)); };
    s(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, x.length * 2, true);
    for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), true); return b;
  }
  function signal(role, sr, seconds) { const b = bar(role, sr), out = new Float32Array(Math.round(seconds * sr)); for (let i = 0; i < out.length; i++) out[i] = b[i % b.length]; return out; }
  const api = { BPM, BEAT, EXTRA, LEN, click, add, bar, signal, analyze, readWav, writeWav };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Trial = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
