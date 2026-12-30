const DrumVoices = (() => {
  'use strict';

  const VERSION = 1;
  const KEYS = Object.freeze(['tune', 'drop', 'ring', 'air', 'bright', 'metal', 'flam', 'dirt']);
  const VOICES = Object.freeze([
    //                       tune drop ring  air bright metal flam dirt
    ['kick', 'Kick',         [.11, .81, .68, .055, .42, .01, 0, .36]],
    ['deep', 'Deep kick',    [.04, .58, .81, .025, .22, 0, 0, .22]],
    ['snare', 'Snare',       [.43, .34, .55, .69, .57, .14, 0, .49]],
    ['clap', 'Clap',         [.51, .12, .58, .96, .39, .06, .66, .42]],
    ['rim', 'Rim',           [.77, .16, .24, .24, .56, .38, 0, .44]],
    ['lotom', 'Low tom',     [.27, .26, .69, .09, .32, .08, 0, .21]],
    ['hitom', 'High tom',    [.42, .22, .61, .12, .43, .09, 0, .23]],
    ['hat', 'Closed hat',    [.98, .02, .34, .91, .98, .96, 0, .12]],
    ['openhat', 'Open hat',  [.95, .01, .76, .88, .89, .94, 0, .09]],
    ['crash', 'Crash',       [.87, .04, .99, .85, .77, 1, 0, .29]],
    ['cowbell', 'Cowbell',   [.65, .03, .57, .09, .51, .64, 0, .62]],
    ['shaker', 'Shaker',     [.66, .13, .36, .99, .73, .11, .21, .16]],
    ['clack', 'Rail clack',  [.58, .31, .39, .33, .44, .49, .48, .51]],
    ['steam', 'Steam',       [.24, 0, .92, 1, .28, .01, 0, .13]],
    ['anvil', 'Anvil',       [.79, .15, .67, .28, .87, .98, 0, .66]],
    ['bell', 'Signal bell',  [.69, 0, .97, .035, .63, .86, 0, .14]]
  ].map(([id, name, p]) => Object.freeze({ id, name, p: Object.freeze(p) })));

  const clamp = x => Math.max(0, Math.min(1, x));
  function clean(p) {
    if (!Array.isArray(p)) return null;
    return KEYS.map((_, i) => Number.isFinite(p[i]) ? Math.round(clamp(p[i]) * 1000) / 1000 : .5);
  }

  function mix(a, b, t) {
    a = clean(a);
    b = clean(b);
    if (!a || !b) return null;
    t = Number.isFinite(t) ? clamp(t) : .5;
    return clean(a.map((x, i) => x + (b[i] - x) * t));
  }

  // Mulberry32, with independent state for each call.
  function randomSource(seed) {
    let state = seed | 0;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let x = Math.imul(state ^ state >>> 15, 1 | state);
      x ^= x + Math.imul(x ^ x >>> 7, 61 | x);
      return ((x ^ x >>> 14) >>> 0) / 4294967296;
    };
  }

  function vary(p, seed, amount = .2) {
    const random = randomSource(seed);
    amount = Number.isFinite(amount) ? clamp(amount) : .2;
    const patch = clean(p);
    if (!patch) return null;
    return clean(patch.map(x => {
      const v = x + amount * (2 * random() - 1);
      return v < 0 ? -v : v > 1 ? 2 - v : v;
    }));
  }

  const tau = 2 * Math.PI;
  // Frequency ratio, strength and relative decay time of each resonant mode.
  const modes = [
    [1, 1, 1], [2, .23, .5], [1.483, .81, .94], [2.713, .64, .72],
    [3.94, .51, .61], [5.37, .43, .48], [6.82, .34, .41], [8.43, .27, .36]
  ];

  function render(p, { sr = 44100, seed = 1 } = {}) {
    const [tune, drop, ring, air, bright, metal, flam, dirt] = clean(p) || clean([]);
    const random = randomSource(seed);
    const hz = 35 * (2000 / 35) ** tune;
    const duration = .025 * 56 ** ring;
    const extras = Math.ceil(4 * flam);
    const gap = Math.round(sr * (.006 + .031 * flam));
    const size = Math.ceil(sr * Math.max(.06, duration) + extras * gap);
    const out = new Float32Array(Math.min(size, Math.floor(sr * 1.6)));
    const body = Math.cos(air * tau / 4);
    const hiss = Math.sin(air * tau / 4);
    const limit = .45 * sr;

    // Band-pass noise. Tighten the passband on bright, metallic surfaces.
    const center = Math.min(.36 * sr, 320 * 32 ** bright);
    const w = tau * center / sr;
    const alpha = Math.sin(w) / (1.1 + 1.7 * metal);
    const c = alpha / (1 + alpha);
    const a = 2 * Math.cos(w) / (1 + alpha);
    const b = 2 * c - 1;

    for (let strike = 0; strike <= extras; strike++) {
      const last = strike === extras;
      const offset = strike * gap;
      // Damp grace notes before the next impact. Only the final strike rings out.
      const decay = last ? duration : Math.min(duration, gap / sr * 1.12);
      const n = last ? out.length - offset : Math.min(out.length - offset, Math.ceil(sr * decay));
      const gain = last ? 1 : .84 + .1 * (strike % 2);
      const sweep = Math.exp(-1 / (sr * (.024 - .019 * drop)));
      // Keep the fundamental present at the attack even at low sample rates.
      const depth = Math.min(drop * drop * 6, Math.max(0, .9 * limit / hz - 1));
      const tone = new Float32Array(n);
      for (let k = 0; k < modes.length; k++) {
        const [ratio, strength, sustain] = modes[k];
        const freq = hz * ratio;
        if (freq >= limit) continue;
        const color = k === 0 ? 1 - .42 * metal :
          k === 1 ? bright * (1 - metal) : metal * (.24 + .94 * bright);
        let amp = color * strength;
        if (!amp) continue;
        const fall = Math.exp(-5 / (sr * decay * sustain));
        const step = tau * freq / sr;
        let phase = 0, bend = depth;
        for (let i = 0; i < n; i++) {
          // Ease modes in as they sweep below the band edge.
          const f = freq * (1 + bend);
          if (f < limit) tone[i] += amp * Math.sin(phase) * Math.min(1, 10 * (1 - f / limit));
          phase += step * (1 + bend);
          bend *= sweep;
          amp *= fall;
        }
      }

      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      let env = 1, impact = 1;
      const fall = Math.exp(-(5 - 1.25 * air) / (sr * decay));
      const click = Math.exp(-1 / (sr * .0018));
      for (let i = 0; i < n; i++) {
        const x = random() * 2 - 1;
        const noise = c * (x - x2) + a * y1 + b * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = noise;
        const edge = impact * (.04 + .45 * drop) * (.3 + bright);
        // Limit isolated noise spikes before applying the envelope.
        const grain = noise / Math.sqrt(.09 + noise * noise);
        const sound = body * tone[i] + hiss * grain * (env + .35 * metal * tone[i]) + noise * edge;
        out[offset + i] += gain * sound * Math.min(1, i / (.00032 * sr), (n - 1 - i) / (.002 * sr));
        env *= fall;
        impact *= click;
      }
    }

    const drive = 1 + 3 * dirt * dirt;
    const crush = clamp((dirt - .8) * 5);
    let sum = 0, weight = 0;
    // Remove the mean through the same tapered window to keep both ends quiet.
    const window = i => Math.min(1, i / (.001 * sr), (out.length - 1 - i) / (.009 * sr));
    for (let i = 0; i < out.length; i++) {
      const x = out[i] * drive;
      const soft = x / Math.sqrt(1 + dirt * x * x);
      const y = soft + crush * (Math.round(soft * 24) / 24 - soft);
      out[i] = y * window(i);
      sum += out[i];
      weight += window(i);
    }
    let peak = 0, energy = 0;
    for (let i = 0; i < out.length; i++) {
      out[i] -= sum / weight * window(i);
      energy += out[i] ** 2;
      peak = Math.max(peak, Math.abs(out[i]));
    }
    // Balance sustained energy within a peak budget for sharp transients.
    const target = .17 - .028 * air - .016 * metal;
    const ceiling = .93 - .15 * air - .09 * metal;
    const scale = Math.min(ceiling / (peak || 1),
      Math.max(.36 / (peak || 1), target / Math.sqrt(energy / out.length || 1)));
    for (let i = 0; i < out.length; i++) out[i] *= scale;
    return out;
  }

  return Object.freeze({ VERSION, KEYS, VOICES, clean, mix, vary, render });
})();

if (typeof module !== 'undefined') module.exports = DrumVoices; else globalThis.DrumVoices = DrumVoices;
