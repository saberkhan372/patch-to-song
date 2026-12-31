{
const $ = id => document.getElementById(id), el = (t, o = {}, ...k) => { const e = Object.assign(document.createElement(t), o); e.append(...k); return e; };
const clone = o => JSON.parse(JSON.stringify(o)), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ---------- modules ---------- */
const hz = v => v >= 9950 ? Math.round(v / 1000) + 'kHz' : v >= 1000 ? (v / 1000).toFixed(1) + 'kHz' : v < 20 ? v.toFixed(1) + 'Hz' : Math.round(v) + 'Hz';
const sec = v => v < .1 ? Math.round(v * 1000) + 'ms' : v.toFixed(v < 1 ? 2 : 1) + 's', pct = v => Math.round(v * 100) + '%';
const semi = v => (v > 0 ? '+' : '') + Math.round(v);
const MODS = [
 { id: 'seq', name: 'Sequencer', role: 'time', wide: 1, up: 1, say: 'Plays eight notes in a loop: Pitch is which, Gate is when, Accent is how hard', outs: { pitch: 'Pitch', gate: 'Gate', acc: 'Accent' } },
 { id: 'env', name: 'Envelope', role: 'modu', up: 1, say: 'Gives each note a shape', scope: 'env.out',
   params: [['envA', 'Attack', .001, 2, 1, sec], ['envD', 'Decay', .02, 3, 1, sec], ['envS', 'Sustain', 0, 1, 0, pct], ['envR', 'Release', .02, 4, 1, sec]], ins: { gate: 'Gate' }, outs: { out: 'Out' } },
 { id: 'lfo', name: 'LFO', role: 'modu', up: 1, say: 'Slowly moves a control', scope: 'lfo.out', pick: ['lfoShape', ['Sine', 'Square', 'Ramp', 'Random', 'Pad']],
   params: [['lfoRate', 'Rate', .05, 30, 1, v => S.patch.p.lfoShape === 4 ? (v / 2).toFixed(2) + '×' : hz(v)]], ins: { rate: 'Rate' }, outs: { out: 'Out' } },
 { id: 'osc', name: 'Oscillator', role: 'sound', say: 'Makes the raw tone', scope: 'osc.out', pick: ['oscWave', ['Sine', 'Triangle', 'Saw', 'Square', 'Noise', 'Pad', 'FM']],
   params: [['oscTune', 'Tune', -24, 24, 0, semi], ['oscMod', 'Wobble', 0, 1, 0, pct], ['oscNoise', 'Noise', 0, 1, 0, pct]],
   more: [['fmRatio', 'Ratio', .25, 16, 1, v => String(+v.toFixed(v < 10 ? 2 : 1))], ['fmAmt', 'Amount', 0, 1, 0, pct], ['fmFall', 'Fall', .02, 4, 1, sec], ['fmTail', 'Tail', 0, 1, 0, pct]], ins: { pitch: 'Pitch', mod: 'Wobble' }, outs: { out: 'Out' } },
 { id: 'filter', name: 'Filter', role: 'sound', say: 'Removes part of the tone', scope: 'filter.out', pick: ['filtMode', ['Low', 'Band', 'High']],
   params: [['filtCut', 'Cutoff', 40, 14000, 1, hz], ['filtRes', 'Peak', 0, 1, 0, pct], ['filtMod', 'Sweep', -1, 1, 0, pct]], ins: { in: 'In', mod: 'Sweep' }, outs: { out: 'Out' } },
 { id: 'fx', name: 'Space', role: 'sound', say: 'Echo, room, or warm analog grit', scope: 'fx.out', pick: ['fxMode', ['Echo', 'Room', 'Grit']],
   params: [['fxTime', 'Time', 0, 1, 0, v => (S.patch.p.fxMode || 0) === 0 ? Math.round(20 + (v ?? .28) * 630) + 'ms' : pct(v ?? .28)], ['fxFeed', 'Repeat', 0, 1, 0, v => pct(v ?? .45)], ['fxMix', 'Mix', 0, 1, 0, v => pct(v ?? .45)]], ins: { in: 'In', mod: 'Mod' }, outs: { out: 'Out' } },
 { id: 'amp', name: 'Amp', role: 'sound', strip: 1, say: 'Opens and shuts the sound', params: [['ampLevel', 'Level', 0, 1, 0, pct]], ins: { in: 'In', mod: 'Level' }, outs: { out: 'Out' } },
 { id: 'out', name: 'Out', role: 'sound', strip: 1, meter: 1, say: 'What you hear', params: [['outVol', 'Vol', 0, 1, 0, pct]], ins: { in: 'In' } },
];
const ICON = { FM: 'M1 8C2 3 4 3 5 8S8 13 9 8S10 3 11 8S12 13 13 8S14 3 15 8S18 13 19 8S22 3 23 8', Sine: 'M1 8C5-3 8-3 12 8S19 19 23 8', Triangle: 'M1 8L6.500 2L17.500 14L23 8', Saw: 'M1 14L12 2V14L23 2V14', Square: 'M1 14V2H12V14H23V2', Ramp: 'M1 2L12 14V2L23 14V2', Noise: 'M1 9L4 3L7 13L10 5L13 11L16 2L19 14L23 7', Random: 'M1 10H6V3H12V13H17V6H23', Pad: 'M2 12L5 5L8 10L11 2L15 12L18 6L22 12' };
const modOf = port => MODS.find(m => m.id === port.split('.')[0]);
const portName = port => { const m = modOf(port), k = port.split('.')[1]; return m.name + ' ' + ((OUTS.includes(port) ? m.outs : m.ins)[k]); };
// Canvas and SVG share a snapshot of the root theme. No style reads in render loops.
function readThemeTokens() {
  const style = getComputedStyle(document.documentElement);
  const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
  const gauge = style.getPropertyValue('--s-gauge').trim();
  return {
    time: token('--time', '#F4C83B'),
    mod: token('--mod', '#5EB9F0'),
    sound: token('--sound', '#FF6E50'),
    // The pre-theme inline stylesheet defines different danger and lip colors.
    danger: gauge ? token('--danger', '#C82838') : '#C82838',
    ink: token('--screen-ink', '#F7F2EB'),
    off: token('--screen-off', '#6B607A'),
    grid: token('--screen-grid', '#3A3446'),
    gauge: gauge || '#18161E',
    lip: gauge ? token('--screen-lip', '#100D14') : '#100D14',
    hair: token('--i-hair', '#A69E8B'),
    fontUI: token('--font-ui', '"Familjen Grotesk", system-ui, sans-serif'),
    fontMono: token('--font-mono', 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'),
    fontManual: token('--font-manual', '"Source Serif 4", Georgia, serif'),
  };
}
let COL = readThemeTokens();
const tint = (color, percent) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

const SCALE_NAMES = ['Minor', 'Major', 'Open', 'Deep', 'Folk'];
const noteName = d => ['A', 'A♯', 'B', 'C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯'][(SCALES[S.patch.p.scale] || SCALES[0])[d % 5]];

/* ---------- patches ---------- */
const BASE = ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in'];
const FX_BASE = ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>fx.in', 'fx.out>out.in'];
const NOISE_BASE = BASE.slice(1), NOISE_FX = FX_BASE.slice(1); // Noise has no pitch, so its Pitch cable is left free to do something else
const GRIT_HIT = ['seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>fx.in', 'fx.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in'];
const mk = (p, extra = [], base = BASE) => ({ p: { notes: [0, 0, 3, 0, 5, 3, 1, 2], on: 0b11111011, oscWave: 2, oscTune: 0, oscMod: .05, lfoRate: 2, lfoShape: 0, envA: .004, envD: .35, envS: .3, envR: .25, filtMode: 0, filtCut: 600, filtRes: .35, filtMod: .35, fxMode: 0, fxTime: .28, fxFeed: .45, fxMix: .45, ampLevel: .8, outVol: .75, ...p }, cables: [...base, ...extra] });
const drum = { notes: Array(8).fill(0), on: 1, envA: .001, envS: 0, outVol: 1, ampLevel: 1, filtRes: 0 };
const PRESETS = {
 // Bass
 'Rubber bass': mk({}),
 'Acid 303': mk({ notes: [0, 0, 5, 0, 3, 7, 0, 2], on: 0b11101101, oscWave: 2, oscTune: -12, envA: .002, envD: .24, envS: .18, envR: .12, filtCut: 420, filtRes: .72, filtMod: .62, ampLevel: .95, outVol: .88 }, ['env.out>filter.mod']),
 'Sub 808': mk({ notes: [0, 0, 0, 2, 3, 0, 0, 1], on: 0b01001011, oscWave: 0, oscTune: -12, oscMod: .14, envA: .004, envD: .52, envS: .65, envR: .38, filtCut: 560, filtRes: .12, filtMod: 0, ampLevel: .72, outVol: .76 }, ['env.out>osc.mod']),
 'Wobble bass': mk({ notes: [0, 0, 0, 0, 2, 2, 3, 1], on: 0b11111111, oscWave: 3, oscTune: -12, lfoShape: 0, lfoRate: 3.33, envA: .008, envD: .5, envS: .82, envR: .2, filtCut: 360, filtRes: .58, filtMod: .52, ampLevel: .42, outVol: .60 }, ['lfo.out>filter.mod']),
 'Growl': mk({ oscWave: 3, oscTune: -12, lfoRate: 7, filtCut: 450, filtMod: .45, filtRes: .6, envS: .7, fxMode: 2, fxTime: .72, fxFeed: .62, fxMix: .55 }, ['lfo.out>filter.mod'], FX_BASE),
 'Reed bass': mk({ notes: [0, 0, 3, 0, 2, 0, 4, 1], on: 0b11011011, oscWave: 6, oscTune: 0, oscMod: 0, fmRatio: 1, fmAmt: .38, fmFall: .65, fmTail: .72, envA: .008, envD: 2, envS: .78, envR: .17, filtCut: 14000, filtRes: 0, filtMod: 0, ampLevel: .8, outVol: .55 }),
 // Keys & Plucks
 'Plucked kalimba': mk({ notes: [0, 3, 5, 7, 5, 3, 2, 5], on: 0b11111111, oscWave: 1, oscTune: 12, envA: .001, envD: .30, envS: .05, envR: .24, filtMode: 0, filtCut: 1100, filtRes: .42, filtMod: .42, fxMode: 1, fxTime: .40, fxFeed: .52, fxMix: .36, ampLevel: 1.0, outVol: .92 }, ['env.out>filter.mod'], FX_BASE),
 'Tremolo keys': mk({ notes: [0, 2, 4, 2, 5, 4, 2, 0], on: 255, oscWave: 1, oscTune: 0, lfoShape: 0, lfoRate: 5.5, envA: .012, envD: .45, envS: .68, envR: .28, filtCut: 1650, filtRes: .18, filtMod: 0, fxMode: 1, fxTime: .42, fxFeed: .5, fxMix: .34, ampLevel: .66, outVol: .74 }, ['lfo.out>amp.mod'], FX_BASE),
 'Glass bell': mk({ notes: [5, 8, 7, 10, 5, 8, 6, 9], on: 0b01011011, oscWave: 1, oscTune: 12, envD: 1.2, envS: 0, envR: 1.2, filtCut: 2500, filtMod: .2, oscMod: .02, fxMode: 0, fxTime: .34, fxFeed: .52, fxMix: .42 }, ['env.out>filter.mod'], FX_BASE),
 'Tine keys': mk({ notes: [0, 3, 5, 7, 6, 5, 2, 3], on: 0b01110111, oscWave: 6, oscTune: 12, oscMod: 0, fmRatio: 2, fmAmt: .36, fmFall: 1.1, fmTail: .16, envA: .008, envD: 2.2, envS: .28, envR: .6, filtCut: 14000, filtRes: 0, filtMod: 0, ampLevel: .8, outVol: .45 }),
 'Glass bell FM': mk({ notes: [0, 4, 2, 5, 3, 7, 5, 4], on: 0b01001001, oscWave: 6, oscTune: 24, oscMod: 0, fmRatio: 3.52, fmAmt: .45, fmFall: 2.8, fmTail: .44, envA: .008, envD: 3, envS: .37, envR: 2.1, filtCut: 14000, filtRes: 0, filtMod: 0, fxMode: 1, fxTime: .5, fxFeed: .5, fxMix: .25, ampLevel: .8, outVol: .5 }, [], FX_BASE),
 'Dub echo': mk({ notes: [0, 3, 5, 0, 7, 5, 3, 2], on: 0b01010011, oscWave: 2, oscTune: 0, envA: .003, envD: .16, envS: 0, envR: .12, filtCut: 1100, filtRes: .45, filtMod: .3, lfoRate: .55, fxMode: 0, fxTime: .42, fxFeed: .68, fxMix: .55 }, ['env.out>filter.mod', 'lfo.out>fx.mod'], FX_BASE),
 // Leads
 'Warm lead': mk({ notes: [0, 2, 3, 5, 7, 5, 3, 2], on: 0b11011110, oscWave: 2, oscTune: 12, oscMod: .035, lfoShape: 0, lfoRate: 5.2, envA: .025, envD: .42, envS: .65, envR: .35, filtCut: 1500, filtRes: .28, filtMod: .22, fxMode: 0, fxTime: .36, fxFeed: .44, fxMix: .30, ampLevel: .82, outVol: .82 }, ['lfo.out>osc.mod', 'env.out>filter.mod'], FX_BASE),
 'Hollow flute': mk({ notes: [5, 7, 8, 7, 5, 3, 5, 3], on: 0b11101101, oscWave: 3, oscTune: 12, oscMod: .025, lfoShape: 0, lfoRate: 4.4, envA: .055, envD: .35, envS: .72, envR: .38, filtMode: 1, filtCut: 1300, filtRes: .40, filtMod: .18, fxMode: 1, fxTime: .52, fxFeed: .58, fxMix: .40, ampLevel: .92, outVol: .88 }, ['lfo.out>osc.mod'], FX_BASE),
 // Lead Lab: one cable gives each voice its character
 'Slide whistle': mk({ notes: [0, 3, 5, 7, 5, 8, 7, 5], on: 0b11011011, oscWave: 1, oscTune: 12, oscMod: .25, envA: .09, envD: .3, envS: 1, envR: .16, filtCut: 3200, filtRes: .1, filtMod: 0, fxMode: 1, fxTime: .4, fxFeed: .4, fxMix: .22, outVol: .95 }, ['env.out>osc.mod'], FX_BASE), // Wobble .25 with Sustain 1 is exactly one octave, so every slide lands in tune
 'Whistling wind': mk({ notes: [0, 2, 4, 5, 7, 5, 4, 2], on: 255, oscWave: 4, envA: .05, envD: .4, envS: .8, envR: .4, filtCut: 440, filtRes: 1, filtMod: .2, fxMode: 1, fxTime: .5, fxFeed: .6, fxMix: .35, outVol: .75 }, ['seq.pitch>filter.mod'], NOISE_FX), // Sweep .2 moves the Filter one octave per octave
 'Chatty bird': mk({ notes: [2, 7, 4, 9, 5, 8, 3, 10], on: 0b10110111, oscWave: 0, oscTune: 24, oscMod: .16, lfoShape: 2, lfoRate: 5, envA: .006, envD: .22, envS: .45, envR: .12, filtCut: 9000, filtRes: 0, filtMod: 0, fxMode: 0, fxTime: .3, fxFeed: .35, fxMix: .25, outVol: .85 }, ['seq.pitch>lfo.rate', 'lfo.out>osc.mod'], FX_BASE),
 'Wind-up toy': mk({ notes: [0, 0, 5, 5, 7, 7, 3, 3], on: 0b01010101, oscWave: 6, oscTune: 12, oscMod: 0, fmRatio: 3, fmAmt: .32, fmFall: .5, fmTail: .3, envA: .002, envD: .75, envS: 0, envR: .5, filtCut: 420, filtRes: .2, filtMod: .7, lfoShape: 1, lfoRate: 4, ampLevel: 1, outVol: 1 }, ['env.out>lfo.rate', 'lfo.out>filter.mod']),
 'Space cat': mk({ notes: [0, 3, 2, 5, 4, 7, 5, 3], on: 0b01011101, oscWave: 2, oscTune: 12, oscMod: .04, envA: .11, envD: .28, envS: .5, envR: .22, filtMode: 1, filtCut: 480, filtRes: .44, filtMod: .42, fxMode: 1, fxTime: .4, fxFeed: .4, fxMix: .2, ampLevel: 1, outVol: 1 }, ['env.out>filter.mod', 'env.out>osc.mod'], FX_BASE),
 'Angry wasp': mk({ notes: [0, 5, 3, 7, 0, 8, 5, 3], on: 0b11111011, oscWave: 2, oscTune: 0, oscMod: .02, lfoRate: 6, envA: .01, envD: .3, envS: .6, envR: .15, filtMode: 1, filtCut: 1500, filtRes: .55, filtMod: .4, ampLevel: 1, outVol: 1 }, ['osc.out>filter.mod', 'lfo.out>osc.mod']),
 // Pads & Textures
 'Breathing pad': mk({ notes: [0, 0, 0, 0, 3, 3, 3, 3], on: 255, oscTune: 12, envA: .5, envD: 1, envS: .8, envR: 1.5, filtCut: 700, filtMod: .3, lfoRate: .4, fxMode: 1, fxTime: .6, fxFeed: .72, fxMix: .52 }, ['lfo.out>filter.mod'], FX_BASE),
 'Shimmer mist': mk({ notes: [0, 2, 5, 7, 5, 2, 3, 0], on: 255, oscWave: 1, oscTune: 19, lfoShape: 0, lfoRate: .32, envA: .28, envD: 1.1, envS: .82, envR: 1.4, filtMode: 1, filtCut: 1650, filtRes: .46, filtMod: .35, fxMode: 1, fxTime: .72, fxFeed: .84, fxMix: .65, ampLevel: 1.0, outVol: 1.0 }, ['lfo.out>filter.mod', 'lfo.out>fx.mod'], FX_BASE),
 'Tape drift': mk({ notes: [0, 0, 3, 3, 2, 2, 1, 1], on: 255, oscWave: 2, oscTune: 0, oscMod: .06, lfoShape: 0, lfoRate: .65, envA: .24, envD: .9, envS: .78, envR: 1.0, filtCut: 720, filtRes: .22, filtMod: .18, fxMode: 0, fxTime: .44, fxFeed: .58, fxMix: .48, ampLevel: .78, outVol: .80 }, ['lfo.out>osc.mod', 'lfo.out>fx.mod'], FX_BASE),
 // Experimental
 'Robot chatter': mk({ notes: [0, 4, 2, 7, 5, 1, 6, 3], on: 0b11011111, oscWave: 3, oscTune: 7, oscMod: .42, lfoShape: 3, lfoRate: 9.5, envA: .002, envD: .24, envS: .35, envR: .12, filtMode: 1, filtCut: 1200, filtRes: .64, filtMod: .58, fxMode: 0, fxTime: .22, fxFeed: .58, fxMix: .42, ampLevel: 1.0, outVol: 1.0 }, ['lfo.out>osc.mod', 'lfo.out>filter.mod'], FX_BASE),
 'Laser zap': mk({ notes: [0, 3, 0, 5, 2, 0, 7, 0], on: 0b11101111, oscWave: 2, oscTune: -5, oscMod: .84, envA: .001, envD: .26, envS: .08, envR: .16, filtCut: 3600, filtRes: .42, filtMod: .45, fxMode: 0, fxTime: .26, fxFeed: .56, fxMix: .42, ampLevel: 1.0, outVol: .98 }, ['env.out>osc.mod', 'env.out>filter.mod'], FX_BASE),
 'Radio storm': mk({ notes: [0, 2, 4, 6, 3, 5, 1, 7], on: 0b11110111, oscWave: 4, oscTune: 0, lfoShape: 2, lfoRate: 2.2, envA: .012, envD: .38, envS: .42, envR: .28, filtMode: 1, filtCut: 1400, filtRes: .74, filtMod: .65, fxMode: 2, fxTime: .65, fxFeed: .55, fxMix: .45, ampLevel: .72, outVol: .80 }, ['lfo.out>filter.mod', 'env.out>lfo.rate'], FX_BASE),
 // Drums & Utility (original patches preserved bit-for-bit)
 'Kick drum': mk({ ...drum, oscWave: 0, oscTune: -14, oscMod: .8, envD: .28, envR: .28, filtCut: 6000, filtMod: 0 }, ['env.out>osc.mod']),
 'Snare': mk({ ...drum, oscWave: 4, envD: .16, envR: .16, filtMode: 1, filtCut: 1900, filtMod: 0 }),
 'Hi-hat': mk({ ...drum, oscWave: 4, envD: .05, envR: .05, filtMode: 2, filtCut: 7500, filtMod: 0, ampLevel: .5 }),
 'Bare parts': { ...mk({}), cables: ['osc.out>out.in'] },
 // Drum Lab: one voice, many drums. The notes and cables do the work
 'Ping the filter': mk({ ...drum, notes: [0, 3, 0, 5, 7, 0, 3, 9], on: 0b11011011, oscMod: 0, envD: .2, envR: .12, filtMode: 1, filtCut: 140, filtRes: 1, filtMod: .32, fxMode: 2, fxTime: 1, fxFeed: 1, fxMix: 1 }, [], ['seq.gate>filter.in', 'seq.pitch>filter.mod', 'filter.out>fx.in', 'fx.out>out.in']), // Grit only lifts the level
 'One noise, whole kit': mk({ ...drum, notes: [0, 9, 4, 9, 0, 9, 4, 9], on: 255, oscWave: 4, envD: .18, envR: .12, filtMode: 1, filtCut: 100, filtRes: .7, filtMod: .72, fxMode: 2, fxTime: 1, fxFeed: .7, fxMix: 1, outVol: .5 }, ['seq.pitch>filter.mod'], GRIT_HIT), // Grit before the Amp evens out thuds and ticks
 'Rolling snare': mk({ ...drum, notes: [0, 0, 0, 5, 0, 0, 5, 9], on: 255, oscWave: 4, envD: .07, envR: .05, filtMode: 1, filtCut: 1900, filtRes: .3, filtMod: 0, lfoShape: 1, lfoRate: 3.33 }, ['lfo.out>env.gate', 'seq.pitch>lfo.rate'], NOISE_BASE.slice(1)),
 'Jumping kick': mk({ ...drum, notes: [0, 0, 5, 0, 3, 0, 0, 8], on: 0b10011101, oscWave: 0, oscTune: -14, oscMod: .7, envD: .24, envR: .2, filtCut: 6000, filtMod: 0 }, ['env.out>osc.mod']),
 'Dizzy hats': mk({ ...drum, on: 255, oscWave: 4, envD: .06, envR: .05, filtMode: 2, filtCut: 5200, filtRes: .6, filtMod: .3, lfoShape: 3, lfoRate: 6.67 }, ['lfo.out>filter.mod'], NOISE_BASE),
 'Broken robot': mk({ ...drum, notes: [0, 4, 2, 7, 0, 5, 1, 9], on: 255, oscWave: 0, oscTune: -5, oscMod: .55, envD: .13, envR: .1, filtCut: 9000, filtMod: 0, lfoShape: 3, lfoRate: 14 }, ['osc.out>osc.mod', 'lfo.out>osc.mod']),
 'Metal shop': mk({ ...drum, notes: [0, 5, 2, 8, 0, 6, 3, 9], on: 0b11101101, oscWave: 6, oscTune: 12, oscMod: .35, fmRatio: 3.52, fmAmt: .7, fmFall: .12, fmTail: .1, envD: .17, envR: .14, filtMode: 2, filtCut: 500, filtMod: 0 }, ['env.out>osc.mod']),
 'Boom and sizzle': mk({ ...drum, notes: [2, 0, 2, 0, 1, 0, 2, 0], on: 0b01010101, oscWave: 4, envD: .2, envR: .16, filtMode: 1, filtCut: 260, filtRes: .1, filtMod: .8, lfoShape: 0, lfoRate: 30, fxMode: 2, fxTime: 1, fxFeed: .3, fxMix: 1, outVol: .6 }, ['seq.pitch>lfo.rate', 'lfo.out>filter.in', 'env.out>filter.mod'], GRIT_HIT),
};
const PRESET_GROUPS = [
 { label: 'Bass', items: ['Rubber bass', 'Acid 303', 'Sub 808', 'Wobble bass', 'Growl', 'Reed bass'] },
 { label: 'Keys & Plucks', items: ['Plucked kalimba', 'Tremolo keys', 'Glass bell', 'Tine keys', 'Glass bell FM', 'Dub echo'] },
 { label: 'Leads', items: ['Warm lead', 'Hollow flute'] },
 { label: 'Lead Lab', items: ['Slide whistle', 'Whistling wind', 'Chatty bird', 'Wind-up toy', 'Space cat', 'Angry wasp'] },
 { label: 'Pads & Textures', items: ['Breathing pad', 'Shimmer mist', 'Tape drift'] },
 { label: 'Experimental', items: ['Robot chatter', 'Laser zap', 'Radio storm'] },
 { label: 'Drums & Utility', items: ['Kick drum', 'Snare', 'Hi-hat', 'Bare parts'] },
 { label: 'Drum Lab', items: ['Ping the filter', 'One noise, whole kit', 'Rolling snare', 'Jumping kick', 'Dizzy hats', 'Broken robot', 'Metal shop', 'Boom and sizzle'] },
];
const PRESET_META = {
 'Rubber bass': { family: 'Bass', why: 'Sequencer Pitch and Gate drive a warm low-passed Saw oscillator through the Envelope-shaped Amp.' },
 'Acid 303': { family: 'Bass', why: 'Envelope Out plugs into Filter Sweep with high Peak so each note squelches open and snaps shut.' },
 'Sub 808': { family: 'Bass', why: 'Envelope Out nudges Oscillator Wobble on a deep Sine wave for a punchy sub-bass thump.' },
 'Wobble bass': { family: 'Bass', why: 'LFO Out drives Filter Sweep steadily so the dark Square bass wobbles in rhythm.' },
 'Growl': { family: 'Bass', why: 'A fast LFO sweeps a resonant Filter before Space Grit saturates the low Square bass.' },
 'Reed bass': { family: 'Bass', why: 'In the FM Oscillator a 1:1 Ratio with a high Tail keeps the buzz going for as long as the note holds.' },
 'Plucked kalimba': { family: 'Keys & Plucks', why: 'Envelope Out pings Filter Sweep with near-zero Sustain, turning a Triangle wave into a woody pluck.' },
 'Tremolo keys': { family: 'Keys & Plucks', why: 'LFO Out joins Envelope Out at Amp Level, pulsing the warm Triangle tone in a vintage tremolo.' },
 'Glass bell': { family: 'Keys & Plucks', why: 'A long decaying Envelope opens Filter Sweep on a high Triangle tone feeding Space Echo.' },
 'Tine keys': { family: 'Keys & Plucks', why: 'In the FM Oscillator a 2:1 Ratio gives each note a bright strike that Fall quickly softens.' },
 'Glass bell FM': { family: 'Keys & Plucks', why: 'In the FM Oscillator an uneven 3.52:1 Ratio puts extra tones between the usual ones, so it rings like metal.' },
 'Dub echo': { family: 'Keys & Plucks', why: 'LFO Out plugs into Space Mod to bend Echo delay time while Envelope plucks the Filter.' },
 'Warm lead': { family: 'Leads', why: 'LFO Out adds gentle vibrato at Oscillator Wobble while Envelope brightens Filter Sweep into Echo.' },
 'Hollow flute': { family: 'Leads', why: 'A Band-pass Filter softens a Square wave while LFO Out adds breathy vibrato at Oscillator Wobble.' },
 'Slide whistle': { family: 'Lead Lab', why: 'Hold a note and let go: Envelope Out bends Oscillator Wobble, so every note swoops up into tune and falls away.' },
 'Whistling wind': { family: 'Lead Lab', why: 'Play a tune on pure Noise: Sequencer Pitch moves a sharp Filter Peak, so the wind whistles your notes.' },
 'Chatty bird': { family: 'Lead Lab', why: 'Jump between low and high notes: Sequencer Pitch sets LFO Rate, so higher notes chirp faster.' },
 'Wind-up toy': { family: 'Lead Lab', why: 'Hold one long note: Envelope Out drives LFO Rate, so the toy chatters fast and then runs down.' },
 'Space cat': { family: 'Lead Lab', why: 'Hold a note to hear it meow: a slow Envelope Attack opens Filter Sweep and bends the pitch together.' },
 'Angry wasp': { family: 'Lead Lab', why: 'Turn Filter Sweep up and down: Oscillator Out shakes its own Filter hundreds of times a second for a buzz.' },
 'Breathing pad': { family: 'Pads & Textures', why: 'A slow LFO sweeps the Filter while Space Room stretches the soft Saw notes into a cloud.' },
 'Shimmer mist': { family: 'Pads & Textures', why: 'One slow LFO modulates both Filter Sweep and Space Room damping so the high Triangle tone drifts.' },
 'Tape drift': { family: 'Pads & Textures', why: 'LFO Out gently detunes Oscillator Wobble and bends Space Echo time together for worn-tape drift.' },
 'Robot chatter': { family: 'Experimental', why: 'A fast Random LFO jumps Oscillator Wobble and a resonant Band-pass Filter simultaneously for talking bleeps.' },
 'Laser zap': { family: 'Experimental', why: 'Envelope Out plunges Oscillator Wobble sharply downward on every trigger for an arcade laser zap.' },
 'Radio storm': { family: 'Experimental', why: 'Envelope Out speeds up LFO Rate on each hit while the Ramp LFO sweeps a resonant Filter across Noise.' },
 'Kick drum': { family: 'Drums & Utility', why: 'Envelope Out sweeps a low Sine oscillator downward fast via Oscillator Wobble for a kick thump.' },
 'Snare': { family: 'Drums & Utility', why: 'Noise shaped by a short Envelope passes through a mid-range Band-pass Filter for a crisp snare.' },
 'Hi-hat': { family: 'Drums & Utility', why: 'A razor-short Envelope gates Noise through a 7.5 kHz High-pass Filter for a tight hi-hat.' },
 'Bare parts': { family: 'Drums & Utility', why: 'Oscillator Out connects straight to Out In with no Filter or Envelope so you can wire from scratch.' },
 'Ping the filter': { family: 'Drum Lab', why: 'Move the notes to tune the drum: with no Oscillator at all, Sequencer Gate knocks a Filter that rings.' },
 'One noise, whole kit': { family: 'Drum Lab', why: 'Draw low notes for thuds and high notes for ticks: Sequencer Pitch moves the Filter, so a tune becomes a beat.' },
 'Rolling snare': { family: 'Drum Lab', why: 'Draw a high note for a faster roll: the LFO plays the Envelope, and Sequencer Pitch sets its Rate.' },
 'Jumping kick': { family: 'Drum Lab', why: 'Raise one note to turn a kick into a tom: Envelope Out drops the pitch from wherever each note starts.' },
 'Dizzy hats': { family: 'Drum Lab', why: 'Change LFO Rate to shuffle the hats: a Random LFO moves Filter Sweep, so each one has its own brightness.' },
 'Broken robot': { family: 'Drum Lab', why: 'Turn Wobble slowly: Oscillator Out bends itself while a Random LFO joins in, so clean notes fall apart.' },
 'Metal shop': { family: 'Drum Lab', why: 'Try new notes and Ratios: uneven FM clangs like metal while Envelope Out drops the pitch of each hit.' },
 'Boom and sizzle': { family: 'Drum Lab', why: 'Unplug LFO Out to lose the boom: pushed fast by Sequencer Pitch, the LFO is a bass note under a burst of Noise.' },
};
const DRUM_RANGES = [
 { tune: [-24, 6], tone: [180, 9000], decay: [.06, 1.1] },
 { tune: [-12, 18], tone: [450, 6500], decay: [.04, .65] },
 { tune: [-6, 24], tone: [2200, 12000], decay: [.02, .45] },
];
const DRUM_KITS = [
 {
   id: 0, name: 'Classic', desc: 'Original punchy synth kit',
   drums: [
     { name: 'Kick drum', dur: .45, amp: .95, patch: PRESETS['Kick drum'] },
     { name: 'Snare', dur: .3, amp: .6, patch: PRESETS['Snare'] },
     { name: 'Hi-hat', dur: .12, amp: .35, patch: PRESETS['Hi-hat'] },
   ],
 },
 {
   id: 1, name: '808 Deep', desc: 'Deep sub boom, room snare, crisp hat',
   drums: [
     { name: '808 Kick', dur: .74, amp: .86, patch: mk({ ...drum, oscWave: 0, oscTune: -19, oscMod: .58, envD: .58, envR: .58, filtCut: 2400, filtRes: .14, filtMod: 0 }, ['env.out>osc.mod']) },
     { name: '808 Snare', dur: .34, amp: .64, patch: mk({ ...drum, oscWave: 4, envD: .14, envR: .14, filtMode: 1, filtCut: 2800, filtRes: .42, filtMod: 0, fxMode: 1, fxTime: .32, fxFeed: .34, fxMix: .26 }, [], FX_BASE) },
     { name: '808 Hat', dur: .14, amp: .36, patch: mk({ ...drum, oscWave: 4, envD: .075, envR: .075, filtMode: 2, filtCut: 9800, filtRes: .55, filtMod: 0, ampLevel: .55, fxMode: 1, fxTime: .20, fxFeed: .22, fxMix: .18 }, [], FX_BASE) },
   ],
 },
 {
   id: 2, name: 'Electro', desc: 'Zap kick, FM snare, metallic hat',
   drums: [
     { name: 'Zap Kick', dur: .34, amp: .94, patch: mk({ ...drum, oscWave: 1, oscTune: -12, oscMod: .92, envD: .24, envR: .24, filtCut: 3600, filtRes: .24, filtMod: .22 }, ['env.out>osc.mod', 'env.out>filter.mod']) },
     { name: 'Zap Snare', dur: .30, amp: .68, patch: mk({ ...drum, oscWave: 3, oscTune: 3, oscMod: .95, lfoShape: 3, lfoRate: 29, envD: .20, envR: .20, filtMode: 1, filtCut: 2200, filtRes: .22, filtMod: 0, fxMode: 2, fxTime: .62, fxFeed: .55, fxMix: .58 }, ['lfo.out>osc.mod'], FX_BASE) },
     { name: 'Metal Hat', dur: .14, amp: .20, patch: mk({ ...drum, oscWave: 2, oscTune: 24, oscMod: .95, lfoShape: 1, lfoRate: 30, envD: .085, envR: .085, filtMode: 2, filtCut: 4400, filtRes: .38, filtMod: 0, ampLevel: .75, fxMode: 2, fxTime: .42, fxFeed: .60, fxMix: .55 }, ['lfo.out>osc.mod'], FX_BASE) },
   ],
 },
 {
   id: 3, name: 'Lo-Fi', desc: 'Warm dusty saturated boom-bap kit',
   drums: [
     { name: 'Dusty Kick', dur: .42, amp: .58, patch: mk({ ...drum, oscWave: 0, oscTune: -15, oscMod: .68, envD: .26, envR: .26, filtCut: 1600, filtRes: .22, filtMod: 0, fxMode: 2, fxTime: .72, fxFeed: .44, fxMix: .50 }, ['env.out>osc.mod'], FX_BASE) },
     { name: 'Dusty Snare', dur: .34, amp: .38, patch: mk({ ...drum, oscWave: 4, envD: .18, envR: .18, filtMode: 1, filtCut: 1350, filtRes: .28, filtMod: 0, fxMode: 2, fxTime: .48, fxFeed: .54, fxMix: .58 }, [], FX_BASE) },
     { name: 'Tape Hat', dur: .15, amp: .30, patch: mk({ ...drum, oscWave: 4, envD: .072, envR: .072, filtMode: 1, filtCut: 4800, filtRes: .18, filtMod: 0, fxMode: 2, fxTime: .58, fxFeed: .36, fxMix: .42, ampLevel: .55 }, [], FX_BASE) },
   ],
 },
];

/* ---------- state ---------- */
const smp = Object.create(null); let sid = 0, bid = 0;
const newId = () => 's' + Date.now().toString(36) + (sid++);
const PART_KEYS = [[-5, 'E ↓'], [-2, 'G ↓'], [0, 'A'], [3, 'C'], [5, 'D'], [7, 'E']]; // semitones a song part can move, named by its new home note
const partKey = v => PART_KEYS.some(([n]) => n === v) ? v : 0;
// A part's move: f (filter) or v (volume), then 17 heights 0-z. A flat open line is no move at all.
const partMove = v => typeof v === 'string' && /^[fv][0-9a-z]{17}$/.test(v) && !/^.z+$/.test(v) ? v : '';
const mkPart = (name, pat, bars, mute = 0, tr = 0, mv = '') => ({ id: 'b' + Date.now().toString(36) + (bid++), name, pat, bars, mute, ...(tr ? { tr } : {}), ...(mv ? { mv } : {}) });
const pad = (name, id, patch, changed = false, recipe = null, aid = null) => {
  const parents = recipe?.parents || [];
  const pAids = [];
  const oAid = patch?.p?.oscWave === 5 && (patch.p.oscSrc?.aid || patch.p.oscSrc?.sid);
  const lAid = patch?.p?.lfoShape === 4 && (patch.p.lfoSrc?.aid || patch.p.lfoSrc?.sid);
  if (oAid) pAids.push(oAid);
  if (lAid && !pAids.includes(lAid)) pAids.push(lAid);
  const hasO = !!oAid, hasL = !!lAid;
  const role = hasO && hasL ? 'both' : hasO ? 'osc' : hasL ? 'lfo' : null;
  return { name, sid: id, aid: aid || id, start: 0, end: 1, semi: 0, gain: .9, send: 0, rev: false, patch: patch ? clone(patch) : null, changed: !!changed, recipe: recipe ? clone(recipe) : null, parents, parentAids: pAids, role, frozen: false };
};
const bits = s => [...s].reduce((a, c, i) => a | (c === 'x' ? 1 << i : 0), 0);
function synthDrumAudio(q, dur, amp, sr = 44100) {
  const e = new SongEngine(sr), len = Math.floor(sr * dur);
  e.msg({ t: 'patch', patch: q }); e.render(new Float32Array(4000), 4000);
  e.sm.live = 1; e.msg({ t: 'key', deg: 0 });
  const st = e.snapshot();
  const d = new Float32Array(len); e.render(d, d.length);
  let pk = 1e-6; d.forEach(x => pk = Math.max(pk, Math.abs(x)));
  for (let j = 0; j < d.length; j++) d[j] *= amp / pk * Math.min(1, (d.length - j) / 800);
  const rec = { v: 1, len, sr, hand: true, patch: clone(q), st, evs: [], parents: [], drumAmp: amp };
  return { d, sr, rec };
}
function synthDrumEdited(q, dur, amp, sr = 44100) {
  // Deterministic zero-phase init matching decodeSongUrl so edited drums round-trip bit-for-bit over #song=
  const e = new SongEngine(sr), len = Math.max(2048, Math.floor(sr * dur));
  e.msg({ t: 'patch', patch: q });
  e.msg({ t: 'set', v: { bpm: 100, swing: 0, pats: [Array(8).fill(0)], song: [], patchOn: true } });
  e.sm.live = 1; e.sm.cut = q.p.filtCut; e.sm.amp = q.p.ampLevel; e.sm.vol = q.p.outVol;
  e.msg({ t: 'key', deg: 0 });
  const st = e.snapshot();
  const rec = { v: 1, len, sr, hand: true, patch: clone(q), st, evs: [], parents: [], drumAmp: amp };
  const res = SongEngine.regrow(rec, {}, q);
  if (!res) return null;
  let pk = 1e-6; for (const x of res.d) pk = Math.max(pk, Math.abs(x));
  for (let j = 0; j < res.d.length; j++) res.d[j] *= amp / pk * Math.min(1, (res.d.length - j) / 800);
  return { d: res.d, sr: res.sr, rec };
}
function stockDrumInfo(id) {
  if (typeof id !== 'string') return null;
  const mS = /^start([012])$/.exec(id);
  if (mS) return { kit: 0, role: +mS[1] };
  const mK = /^kit([123])-([012])$/.exec(id);
  if (mK) return { kit: +mK[1], role: +mK[2] };
  return null;
}
const heardSources = q => [q.p.oscWave === 5 && q.p.oscSrc?.sid, q.p.lfoShape === 4 && q.p.lfoSrc?.sid].filter(Boolean);
// Sounds plugged in part way through a catch are named only in its recorded moves: "named" is all of them, "heard" leaves out any that were switched off.
// sync() asks on every knob move and a recording never changes, so each is read once.
const moveSources = new WeakMap();
function movedSources(evs) {
  if (!evs) return { named: [], heard: [] };
  if (!moveSources.has(evs)) {
    const named = new Set(), heard = new Set();
    for (const e of evs) if (e.t === 'patch') {
      const q = JSON.parse(e.patch);
      for (const src of [q.p.oscSrc, q.p.lfoSrc]) if (src?.sid) named.add(src.sid);
      for (const id of heardSources(q)) heard.add(id);
    }
    moveSources.set(evs, { named: [...named], heard: [...heard] });
  }
  return moveSources.get(evs);
}
function padNeeds(p) { // every sound this one is rebuilt from
  if (!p || !p.patch?.p) return [];
  return [...new Set([...heardSources(p.patch), ...(p.changed ? movedSources(p.recipe?.evs).heard : [])])];
}
function sidReferenced(id, ignoreIdx = -1) {
  if (!id) return false;
  if (padNeeds(S).includes(id)) return true;
  for (let i = 0; i < (S.pads || []).length; i++) {
    if (i === ignoreIdx) continue;
    const p = S.pads[i];
    if (!p) continue;
    if (p.sid === id || padNeeds(p).includes(id) || p.parents?.includes(id) || p.recipe?.parents?.includes(id)) return true;
  }
  for (const dep of Object.values(S.deps || {})) {
    if (!dep || dep.sid === id) continue;
    if (padNeeds(dep).includes(id) || dep.recipe?.parents?.includes(id)) return true;
  }
  return false;
}
function preserveDep(oldPad, ignoreIdx = -1) {
  if (!oldPad || !oldPad.sid || stockDrumInfo(oldPad.sid) || !oldPad.recipe) return;
  if (!sidReferenced(oldPad.sid, ignoreIdx)) return;
  if (!S.deps) S.deps = {};
  if (!S.deps[oldPad.sid]) {
    S.deps[oldPad.sid] = {
      name: oldPad.name, sid: oldPad.sid, aid: aidOf(oldPad),
      patch: clone(oldPad.patch), recipe: clone(oldPad.recipe),
      changed: !!oldPad.changed, ...(oldPad.drum ? { drum: clone(oldPad.drum) } : {}),
    };
  }
}
function pruneDeps() {
  if (!S.deps) return;
  const live = new Set();
  const q = [];
  const push = id => { if (id && !live.has(id)) { live.add(id); q.push(id); } };
  for (const id of padNeeds(S)) push(id);
  for (const p of S.pads || []) if (p) {
    for (const id of padNeeds(p)) push(id);
    for (const id of p.parents || []) push(id);
    for (const id of p.recipe?.parents || []) push(id);
  }
  while (q.length) {
    const cur = S.deps[q.pop()];
    if (!cur) continue;
    for (const id of padNeeds(cur)) push(id);
    for (const id of cur.recipe?.parents || []) push(id);
  }
  for (const id of Object.keys(S.deps)) if (!live.has(id) || S.pads.some(p => p && p.sid === id)) delete S.deps[id];
  if (!Object.keys(S.deps).length) delete S.deps;
}
function dropDrumPreview(idx) {
  const prevId = '_drumPrev' + idx;
  if (smp[prevId]) delete smp[prevId];
  if (sent.has(prevId)) { sent.delete(prevId); send({ t: 'unsample', ids: [prevId] }); }
}
function starterPad(n, i, kitIdx = 0) {
  const k = DRUM_KITS[kitIdx] ? kitIdx : 0;
  const spec = DRUM_KITS[k].drums[i];
  const label = n || spec.name;
  const q = clone(spec.patch);
  const { d, sr, rec } = synthDrumAudio(q, spec.dur, spec.amp, 44100);
  const id = k === 0 ? 'start' + i : `kit${k}-${i}`;
  smp[id] = { d, sr };
  const made = pad(label, id, q, false, rec);
  made.drum = { kit: k, role: i };
  return made;
}
function isKitDrumPad(p) {
  return !!(p && (stockDrumInfo(p.sid) || p.drum));
}
function drumSpecOf(p) {
  if (!p || !p.patch?.p) return null;
  const st = stockDrumInfo(p.sid);
  const hasDrum = !!(p.drum || st || p.recipe?.drumAmp > 0);
  if (!hasDrum) return null;
  const role = p.drum?.role ?? (st ? st.role : (p.patch.p.oscWave === 4 ? (p.patch.p.filtMode === 2 ? 2 : 1) : 0));
  const kit = p.drum?.kit ?? (st ? st.kit : 0);
  const base = DRUM_KITS[kit]?.drums[role] || DRUM_KITS[0].drums[role] || DRUM_KITS[0].drums[0];
  const ranges = DRUM_RANGES[role] || DRUM_RANGES[0];
  return { role, kit, pitched: p.patch.p.oscWave !== 4, amp: p.recipe?.drumAmp || base.amp, baseDur: base.dur, ...ranges };
}
const DRUM_KNOBS = { tune: 'oscTune', tone: 'filtCut', decay: 'envD' };
function sculptDrum(p, spec, changes) { // the drum's patch and sound with some of Tune, Tone and Decay changed
  const q = clone(p.patch);
  if (changes.tune != null && spec.pitched) q.p.oscTune = Math.max(spec.tune[0], Math.min(spec.tune[1], Math.round(changes.tune)));
  if (changes.tone != null) q.p.filtCut = Math.max(spec.tone[0], Math.min(spec.tone[1], +changes.tone));
  if (changes.decay != null) q.p.envD = q.p.envR = Math.max(spec.decay[0], Math.min(spec.decay[1], +changes.decay));
  const built = synthDrumEdited(q, Math.max(spec.baseDur, Math.min(1.6, q.p.envD * 2.5 + .08)), spec.amp, 44100);
  return built && { q, ...built };
}
const drumHome = p => p.drum || stockDrumInfo(p.sid); // which kit and role it came from
function drumEdits(p) { // what was changed on a kit drum, as plain numbers. null when its patch was rebuilt into something else
  const at = drumHome(p), base = DRUM_KITS[at?.kit]?.drums[at.role]; if (!base || !p.patch?.p) return null;
  const q = p.patch.p, b = base.patch.p, mine = Object.values(DRUM_KNOBS), cords = x => [...x.cables].sort().join();
  const stock = !!stockDrumInfo(p.sid); // untouched, even if this kit was voiced differently when the song was saved
  if (!stock && (cords(p.patch) !== cords(base.patch) || Object.keys(b).some(k => typeof b[k] === 'number' && k !== 'envR' && !mine.includes(k) && q[k] !== b[k]) || (q.envR !== q.envD && q.envR !== b.envR))) return null;
  const out = {};
  if (!stock) for (const k in DRUM_KNOBS) if (q[DRUM_KNOBS[k]] !== b[DRUM_KNOBS[k]]) out[k] = q[DRUM_KNOBS[k]];
  if (p.start !== 0) out.start = p.start;
  if (p.end !== 1) out.end = p.end;
  if (p.semi) out.semi = p.semi;
  if (p.rev) out.rev = true;
  if (p.kt != null) out.kt = p.kt ? 1 : 0;
  if (p.name !== base.name) out.name = p.name;
  return out;
}
function drumChanged(p) { const e = p && drumHome(p) ? drumEdits(p) : {}; return !e || Object.keys(e).length > 0; }
function cleanKitEdits(all) { // from a saved song: keep only what makes sense
  const out = {}, num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null;
  for (let k = 0; k < DRUM_KITS.length; k++) for (let i = 0; i < 3; i++) {
    const m = all?.[k]?.[i]; if (!m || typeof m !== 'object') continue;
    const e = {}, put = (key, v) => { if (v != null) e[key] = v; };
    put('tune', num(m.tune, -24, 24)); put('tone', num(m.tone, 20, 20000)); put('decay', num(m.decay, .01, 3));
    const a = num(m.start, 0, 1), b = num(m.end, 0, 1); if ((b ?? 1) - (a ?? 0) >= .0099) { put('start', a); put('end', b); }
    const semi = num(m.semi, -24, 24); put('semi', semi && Math.round(semi)); if (m.rev === true) e.rev = true; if (m.kt === 0 || m.kt === 1) e.kt = m.kt;
    if (typeof m.name === 'string' && m.name.trim()) e.name = m.name.slice(0, 16);
    if ([0, 1, 2].includes(m.role) && m.role !== i) e.role = m.role;
    if (Object.keys(e).length) (out[k] ||= {})[i] = e;
  }
  return Object.keys(out).length ? out : null;
}
function kitDrum(i, k, e) { // a drum of kit k for slot i, with any changes that were waiting for it
  const made = starterPad(null, e?.role ?? i, k); if (!e) return made;
  if (e.tune != null || e.tone != null || e.decay != null) {
    const built = sculptDrum(made, drumSpecOf(made), e);
    if (built) { made.sid = newId(); smp[made.sid] = { d: built.d, sr: built.sr }; made.patch = built.q; made.recipe = built.rec; made.drum.edited = true; }
  }
  for (const f of ['start', 'end', 'semi', 'rev', 'kt', 'name']) if (e[f] != null) made[f] = e[f];
  return made;
}
function resetDrumPad(i) { // the kit's own sound again
  const p = S.pads[i], at = p && drumHome(p); if (!at) return false;
  preserveDep(p, i); dropDrumPreview(i);
  S.pads[i] = Object.assign(starterPad(null, at.role, at.kit), { gain: p.gain, send: p.send || 0 });
  pruneDeps(); sync('all'); commit(); pads(); edit(); pattern(); song();
  send({ t: 'pad', i }); say(`${S.pads[i].name} is back to the kit's own sound.`);
  return true;
}
function editDrumPad(idx, changes, { commitNow = false, audition = false, preview = false, prevPad = null } = {}) {
  const p = S.pads[idx], spec = drumSpecOf(p);
  if (!p || !spec) return false;
  const before = prevPad || (p.sid.startsWith('_drumPrev') ? null : clone(p));
  const built = sculptDrum(p, spec, changes);
  if (!built) return false;
  const { q, d, sr, rec } = built;
  const prevId = '_drumPrev' + idx;
  if (preview && !commitNow) {
    smp[prevId] = { d, sr };
    sent.delete(prevId);
    p.sid = prevId;
  } else {
    const nid = newId();
    smp[nid] = { d, sr };
    p.sid = nid;
    dropDrumPreview(idx);
    if (before) preserveDep(before, idx);
    pruneDeps();
  }
  p.patch = q;
  p.recipe = rec;
  p.changed = false;
  p.drum = { kit: spec.kit, role: spec.role, edited: true };
  sync('all');
  if (idx === ui.pad) {
    drawWave();
    const secLen = d.length / sr;
    ['start', 'end'].forEach(k => { const r = $('e-' + k); if (r) r.previousSibling.lastChild.textContent = (p[k] * secLen).toFixed(2) + ' s'; });
  }
  pads();
  drawSong();
  if (commitNow) commit();
  if (audition) send({ t: 'pad', i: idx });
  return true;
}
function switchDrumKit(kitIdx) {
  const k = Math.max(0, Math.min(DRUM_KITS.length - 1, Math.round(+kitIdx || 0)));
  const kit = DRUM_KITS[k];
  const kept = [], back = [], lost = [], away = new Set(), store = clone(S.kitEdits || {}); let replaced = 0;
  for (let i = 0; i < 3; i++) {
    const cur = S.pads[i];
    if (!cur) continue;
    if (!isKitDrumPad(cur)) { kept.push(cur.name); continue; }
    preserveDep(cur, i);
    dropDrumPreview(i);
    const home = drumHome(cur), edits = drumEdits(cur), here = store[home.kit] ||= {};
    delete here[i];
    if (!edits) lost.push(cur.name);
    else if (Object.keys(edits).length) { here[i] = { ...edits, ...(home.role !== i ? { role: home.role } : {}) }; if (home.kit !== k) away.add(home.kit); }
    const mine = store[k]?.[i], next = kitDrum(i, k, mine);
    if (mine) { back.push(next.name); delete store[k][i]; }
    next.gain = cur.gain;
    next.send = cur.send || 0;
    S.pads[i] = next;
    replaced++;
  }
  if (!replaced) {
    note(kept.length ? `Pads 1–3 hold captured sounds (${kept.join(', ')}) — clear a slot to swap drum kits.` : 'No drum pads in slots 1–3 to switch.');
    edit();
    return false;
  }
  S.kit = k;
  for (const x in store) if (!Object.keys(store[x]).length) delete store[x];
  if (Object.keys(store).length) S.kitEdits = store; else delete S.kitEdits;
  pruneDeps();
  sync('all'); commit(); pads(); edit(); pattern(); song();
  const waits = [...away].map(x => DRUM_KITS[x].name).join(' and '), quiet = !waits && !lost.length;
  const msg = `Switched to ${kit.name} kit` + (back.length ? ` with your changes to ${back.join(', ')}` : '') + (kept.length ? ` (kept captured: ${kept.join(', ')}).` : back.length || !quiet ? '.' : ` — ${kit.desc}.`)
    + (waits ? ` Your ${waits} changes are kept for when you switch back.` : '') + (lost.length ? ` ${lost.join(', ')} had a new patch and was replaced. Undo brings it back.` : '');
  note(msg); say(msg);
  return true;
}
const PAD_FX_DIVS = ['1/16', '1/8', '3/16', '1/4', '1/2'];
const PAD_FX_META = [
 { id: 0, name: 'Sync Delay', p1: ['Division', v => PAD_FX_DIVS[Math.max(0, Math.min(4, Math.round(v * 4)))]], p2: ['Feedback', v => Math.round(v * 86) + '%'], why: 'Repeats your pads in lockstep with the song tempo — try 3/16 on a snare or synth for dub bounce.' },
 { id: 1, name: 'Chorus', p1: ['Rate', v => (0.2 + v * 4.3).toFixed(1) + 'Hz'], p2: ['Depth', v => Math.round(v * 100) + '%'], why: 'Splits the signal through a gently wobbling short delay so one pad sounds like an ensemble.' },
 { id: 2, name: 'Phaser', p1: ['Rate', v => (0.15 + v * 4.85).toFixed(1) + 'Hz'], p2: ['Sweep', v => Math.round(v * 78) + '%'], why: 'Sweeps phase-shifted notches up and down the spectrum to create a swirling jet-plane swoop.' },
 { id: 3, name: 'Bitcrusher', p1: ['Crush', v => Math.max(1, Math.round(1 + v * 35)) + '×'], p2: ['Bits', v => (10 - v * 7.8).toFixed(1) + 'b'], why: 'Lowers the sample rate and bit depth to turn clean pads into crunchy vintage arcade grit.' },
];
const defaultPadFx = () => ({ on: true, type: 0, time: .5, feed: .45, wet: .65 });
const cleanPadFx = f => ({
  on: f?.on !== false,
  type: [0, 1, 2, 3].includes(+f?.type) ? +f.type : 0,
  time: Number.isFinite(+f?.time) ? Math.max(0, Math.min(1, +f.time)) : .5,
  feed: Number.isFinite(+f?.feed) ? Math.max(0, Math.min(1, +f.feed)) : .45,
  wet: Number.isFinite(+f?.wet) ? Math.max(0, Math.min(1, +f.wet)) : .65,
});
function fresh() {
  const pads = Array(8).fill(null);
  ['Kick drum', 'Snare', 'Hi-hat'].forEach((n, i) => { pads[i] = starterPad(n, i, 0); });
  const P = (...r) => [...r.map(bits), ...Array(8 - r.length).fill(0)];
  return { v: 1, bpm: 100, swing: 0, kit: 0, fx: defaultPadFx(), patch: clone(PRESETS['Rubber bass']), pads,
    pats: [P('x.....x.x.......', '....x.......x...', 'x.x.x.x.x.x.x.xx'), P('x.....x.x..x..x.', '....x..x....x.xx', 'x.xxx.x.x.xxx.x.'), P('x...............', '', '..x...x...x...x.'), P('', '', '')],
    acc: [0, 1, 2, 3].map(() => Array(8).fill(0)),
    fxSteps: [0, 1, 2, 3].map(() => Array(8).fill(0)), // steps that throw their hit into Pad FX, one bit per step like acc
    song: [['Intro', 2, 4], ['Build', 0, 4], ['Main', 1, 4], ['Ending', 2, 4]].map(([name, pat, bars]) => mkPart(name, pat, bars)), done: {} };
}
function ensureGroove(s) {
  if (!s) return s;
  if (!Number.isFinite(+s.swing)) s.swing = 0;
  s.swing = Math.max(0, Math.min(100, Math.round(+s.swing)));
  if (![0, 1, 2, 3].includes(+s.kit)) s.kit = 0; else s.kit = +s.kit;
  s.fx = cleanPadFx(s.fx);
  if (s.kitEdits != null) { const e = cleanKitEdits(s.kitEdits); if (e) s.kitEdits = e; else delete s.kitEdits; }
  for (const p of s.pads || []) if (p) p.send = Number.isFinite(+p.send) ? Math.max(0, Math.min(1, +p.send)) : 0;
  if (!Array.isArray(s.acc) || s.acc.length < 4) s.acc = [0, 1, 2, 3].map(() => Array(8).fill(0));
  for (let i = 0; i < 4; i++) if (!Array.isArray(s.acc[i]) || s.acc[i].length < 8) s.acc[i] = Array(8).fill(0);
  s.fxSteps = [0, 1, 2, 3].map(i => Array.from({ length: 8 }, (_, r) => (s.fxSteps?.[i]?.[r] | 0) & (s.pats?.[i]?.[r] | 0))); // a mark only means something on a step that plays
  for (const b of s.song || []) if (b.tr != null && !partKey(b.tr)) delete b.tr;
  for (const b of s.song || []) if (b.mv != null && !partMove(b.mv)) delete b.mv;
  return s;
}
function ratchetTeeth() {
  const base = fresh(), sr = 44100, barLen = Math.round(sr * 60 / 144 * 4);
  const p0 = mk({ notes: [0, 0, 3, 0, 9, 0, 6, 0], on: 0b01010101, oscWave: 2, filtMode: 1, filtCut: 750, filtRes: .6, filtMod: .25, envA: .002, envD: .085, envS: 0, envR: .03, ampLevel: .85, outVol: .8 }, ['env.out>filter.mod']);
  const run = (e, n) => { const b = new Float32Array(128); for (let left = n; left > 0; left -= 128) e.render(b, Math.min(128, left)); };
  const cap = (e, src, beats) => { let got; e.emit = m => { if (m.t === 'captured') got = m; }; e.msg({ t: 'capture', src, beats, id: src }); return got; };
  const P = (...r) => [...r.map(bits), ...Array(8 - r.length).fill(0)];
  const e = new SongEngine(sr), pads = [...base.pads];
  for (let i = 0; i < 3; i++) e.msg({ t: 'sample', id: 'start' + i, ...smp['start' + i] });
  e.msg({ t: 'patch', patch: p0 });
  e.msg({ t: 'set', v: { bpm: 144, pads, pats: [P(), P(), P(), P()], patchOn: true } });
  e.msg({ t: 'play', mode: 'loop' }); run(e, barLen + 256);
  const c4 = cap(e, 'patch', 4), s4 = c4.d; smp['demo-rt4'] = { d: s4, sr };
  pads[3] = { ...pad('Ratchet a', 'demo-rt4', p0, false, c4.recipe, 'demo-rt4'), start: 0, end: .25 };
  pads[4] = { ...pad('Ratchet b', 'demo-rt4', p0, false, c4.recipe, 'demo-rt4'), start: .25, end: .5, semi: 12 };
  pads[5] = { ...pad('Ratchet c', 'demo-rt4', p0, false, c4.recipe, 'demo-rt4'), start: .5, end: .75 };
  pads[6] = { ...pad('Ratchet d', 'demo-rt4', p0, false, c4.recipe, 'demo-rt4'), start: .75, end: 1, rev: true };
  const pats = [
    P('x.....x.....x...', '', '..x.....x.....x.', '...x.....x......'),
    P('x.....x.....x...', '....x.....x.....', '..x..x..x..x..x.', '', '...x.....x......', '.............x..'),
    P('', '', '', '', '', '..............x.', 'x.......x.......'),
    P('x.....x.....x...', '', '', '', '', '', '', 'x...............'),
  ];
  e.msg({ t: 'sample', id: 'demo-rt4', d: s4, sr });
  e.msg({ t: 'set', v: { pads, pats, cur: 1, patchOn: true } });
  e.msg({ t: 'play', mode: 'loop' }); run(e, barLen * 2 + 256);
  const s8 = cap(e, 'all', 4).d; smp['demo-rt8'] = { d: s8, sr };
  pads[7] = { ...pad('Mix 1', 'demo-rt8', null), gain: .65 };
  const song = [['Intro', 0, 8], ['Main', 1, 8], ['Break', 2, 4], ['Return', 1, 4], ['Double', 3, 8], ['Outro', 0, 4]].map(([n, p, b]) => mkPart(n, p, b));
  return { v: 1, title: 'Ratchet Teeth', bpm: 144, swing: 0, patch: clone(p0), pads, pats, acc: [0, 1, 2, 3].map(() => Array(8).fill(0)), fxSteps: [0, 1, 2, 3].map(() => Array(8).fill(0)), song, done: S.done };
}
// The song itself, without what differs between two untouched copies: part ids and lesson progress
function demoText(text) {
  const s = ensureGroove(JSON.parse(text)); delete s.done; for (const b of s.song || []) delete b.id;
  return JSON.stringify(s, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
}
function loadDemo() {
  stopDare(); // first, so your own version is what comes back
  if (ui.playing) stop(); stopProbe(); closeRewind(); ui.ch = ui.chSnap = null; ui.editingAnc = null;
  if (ui.sharedSnap) {
    const prev = ui.sharedSnap; ui.sharedSnap = null;
    past = [...prev.past, prev.last]; if (past.length > 100) past.shift(); future = [];
    last = prev.last;
  }
  const before = snapshot(JSON.parse(last)); // taken first: building the demo replaces its sounds
  clearHeld(); S = ratchetTeeth();
  if (libraryReady && demoText(last) !== demoText(JSON.stringify(S))) backups.push({ label: 'before demo', data: before });
  ui.playPat = ui.editPat = 0; ui.editLock = false; ui.pad = 3; ui.live = false; ui.cable = null;
  renderSharedBar(); commit(); all(); view('song');
  note('Loaded "Ratchet Teeth" (144 BPM · 1:00). Press Play song to watch and hear it, or Undo to return to your own song.');
}
let S = fresh(), last = JSON.stringify(S), past = [], future = [];
const ui = { mode: 'loop', view: 'patch', hand: 'keys', playing: false, playPat: 0, editPat: 0, editLock: false, stepPress: 0, accBrush: false, fxBrush: false, capLen: 4, capSrc: 'patch', rewindSrc: 'patch', rewind: false, loomActive: false, tapeReady: false, placing: null, editingAnc: null, sharedSnap: null, showGuide: false, peelPreview: null, pad: 0, live: true, ear: false, armed: null, cable: null, wireMode: 'cables', listen: null, probing: null, rec: null, take: null, snap: null, run: 0, ch: null, chSnap: null, capRetried: false, tapeAutoRef: 0, dare: null, nudgeDismissed: false, nudgeBars: 0, ripplePrev: null, perfMode: 'loop', perfHold: false, snapOn: true };
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;

/* ---------- saving on this device ---------- */
let dbOpen; // kept open, so a save made while the page is closing starts at once
const idb = () => dbOpen ? Promise.resolve(dbOpen) : new Promise((r, j) => { const q = indexedDB.open('patch-to-song', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => { dbOpen = q.result; dbOpen.onversionchange = () => { dbOpen?.close(); dbOpen = null; }; dbOpen.onclose = () => { dbOpen = null; }; r(dbOpen); }; q.onerror = () => j(q.error); });
let saveT, warned = false;
function usedSampleIds(s = S) {
  const ids = new Set();
  const addPatch = q => {
    if (!q || !q.p) return;
    if (q.p.oscSrc && q.p.oscSrc.sid) ids.add(q.p.oscSrc.sid);
    if (q.p.lfoSrc && q.p.lfoSrc.sid) ids.add(q.p.lfoSrc.sid);
  };
  addPatch(s.patch);
  for (const p of s.pads) {
    if (!p) continue;
    ids.add(p.sid);
    addPatch(p.patch);
    if (p.parents) for (const id of p.parents) ids.add(id);
    if (p.recipe && p.recipe.parents) for (const id of p.recipe.parents) ids.add(id);
    for (const id of movedSources(p.recipe?.evs).named) ids.add(id);
  }
  for (const dep of Object.values(s.deps || {})) {
    if (!dep) continue;
    if (dep.sid) ids.add(dep.sid);
    addPatch(dep.patch);
    if (dep.recipe?.parents) for (const id of dep.recipe.parents) ids.add(id);
    for (const id of movedSources(dep.recipe?.evs).named) ids.add(id);
  }
  return ids;
}
function save() {
  if (ui.sharedSnap || ui.ch) return; // temporary sessions (shared previews, challenges, puzzles) never clobber saved work
  clearTimeout(saveT);
  saveT = setTimeout(writeWork, 500);
}
function flushSave() { if (saveT) writeWork(); } // call before entering a temporary session, so no late save lands inside it
// Each project keeps the existing {s, smp} representation. The first project
// stays at "work", so opening a pre-library song never rewrites its audio.
const defaultLibrary = () => ({ version: 1, active: 'work',
  entries: [{ id: 'work', name: 'My first song', revision: 0, updated: 0 }] });
let projectId = 'work', projectRevision = 0, projectName = 'My first song', libraryReady = false;
let lastStored = null, changingProject = false, rescueOnly = false, importRun = 0;
const backups = [];
function keepPrevious(label, text = last) {
  if (libraryReady) backups.push({ label, data: snapshot(JSON.parse(text)) });
}
function snapshot(song) {
  const used = {};
  for (const id of usedSampleIds(song)) if (smp[id]) used[id] = smp[id];
  return { s: song, smp: used };
}
// Perform dependent reads and writes in the same IndexedDB transaction.
// A failed write must never select an incomplete project.
async function libraryTransaction(mode, action) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode), store = tx.objectStore('kv');
    const read = store.get('library');
    let result, failure;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error || new Error('Storage unavailable'));
    read.onsuccess = () => {
      try {
        const book = read.result ?? defaultLibrary();
        if (book.version !== 1 || !book.entries.some(e => e.id === book.active)) throw new Error('Unknown project library');
        result = action(book, store);
        if (mode === 'readwrite') store.put(book, 'library');
      } catch (err) { failure = err; tx.abort(); }
    };
  });
}
function addProject(book, store, name, data) {
  const entry = { id: 'song-' + (crypto.randomUUID?.() || newId()), name, revision: 1, updated: Date.now() };
  store.add(data, entry.id);
  book.entries.unshift(entry);
  return entry;
}
let writing = Promise.resolve(true);
function writeWork() {
  clearTimeout(saveT); saveT = 0;
  if (!libraryReady || changingProject) return Promise.resolve(false);
  const text = last, queue = backups.slice(), data = snapshot(JSON.parse(text));
  writing = writing.then(async () => {
    const archive = queue.filter(b => backups.includes(b));
    if (text === lastStored && !archive.length) return true;
    const saved = await libraryTransaction('readwrite', (book, store) => {
      const current = book.entries.find(e => e.id === projectId);
      if (!current) throw new Error('Project unavailable');
      // Two tabs editing the same song must not silently erase one another.
      const stale = current.revision !== projectRevision;
      for (const b of archive) addProject(book, store, current.name + ' (' + b.label + ')', b.data);
      if (stale) {
        const copy = addProject(book, store, current.name + ' (recovered)', data);
        book.active = copy.id;
        return copy;
      }
      store.put(data, projectId);
      current.updated = Date.now(); current.revision++;
      return current;
    });
    backups.splice(0, archive.length);
    if (saved.id !== projectId) note('Another tab changed this song. Your edits are in a recovered copy.');
    projectId = saved.id; projectRevision = saved.revision; lastStored = text;
    warned = false;
    return true;
  }).catch(() => {
    if (!warned) note('Could not save this song. Keep this window open and check device storage.');
    warned = true;
    return false;
  });
  return writing;
}
async function load() {
  try {
    const { entry, request } = await libraryTransaction('readonly', (book, store) => ({
      entry: book.entries.find(e => e.id === book.active), request: store.get(book.active)
    }));
    const data = request.result;
    if (data === undefined && !entry.revision && entry.id === 'work') { projectName = entry.name || 'My first song'; libraryReady = true; return; }
    if (!data || data.s?.v !== 1 || !data.smp) throw new Error('Project unreadable');
    Object.assign(smp, data.smp);
    clearHeld(); S = ensureGroove(data.s);
    for (const b of S.song || []) if (!b.id) b.id = 'b' + Date.now().toString(36) + (bid++);
    for (const p of S.pads || []) if (p && !p.aid) p.aid = p.sid;
    projectId = entry.id; projectRevision = entry.revision; projectName = entry.name || 'My first song';
    lastStored = last = JSON.stringify(S);
    libraryReady = true;
  } catch { libraryReady = false; }
}
function commit(skipSongDraw) { if (ui.sharedSnap || ui.ch) return; const now = JSON.stringify(dareWork()); if (now === last) return; past.push(last); if (past.length > 100) past.shift(); future = []; last = now; save(); hist(); if (!skipSongDraw) drawSong(); }
function hist() { $('undo').disabled = !!ui.sharedSnap || !!ui.ch || !past.length; $('redo').disabled = !!ui.sharedSnap || !!ui.ch || !future.length; }
function travel(a, b) { if (ui.sharedSnap || ui.ch || !a.length) return; stopProbe(); closeRewind(); ui.ch = ui.chSnap = null; ui.editingAnc = null; b.push(last); last = a.pop(); const done = S.done; S = ensureGroove(JSON.parse(last)); S.done = done; last = JSON.stringify(S); if (ui.dare) dareHearMine(); for (const x of S.song || []) if (!x.id) x.id = 'b' + Date.now().toString(36) + (bid++); for (const p of S.pads || []) if (p && !p.aid) p.aid = p.sid; ui.cable = null; if (ui.pad > 7) ui.pad = 0; all(); renderRippleBar(); save(); hist(); }

/* ---------- audio ---------- */
let ctx, node, speaker, send = () => {}, starting;
let patchGen = 0, lastPatchJson = JSON.stringify(S.patch), remoteSynth = null, remoteSynthTimer = 0, lastRemoteSynthAt = 0;
let fxGen = 0, lastFxJson = JSON.stringify(S.fx || defaultPadFx()), remotePadFx = null, remotePadFxTimer = 0, lastRemotePadFxAt = 0;
const sent = new Set();
let lastShiver = 0;
function shiverDescendants() {
  if (!ui.editingAnc) return;
  const now = performance.now();
  if (now - lastShiver < 240) return;
  lastShiver = now;
  const desc = findDescendants(ui.editingAnc.aid);
  for (const idx of desc) {
    const b = $('pad' + idx);
    if (!b) continue;
    b.classList.remove('shiver');
    void b.offsetWidth;
    b.classList.add('shiver');
    setTimeout(() => b.classList.remove('shiver'), 240);
  }
}
let performSurface;
/* Cables held in place by a finger or key. Only the engine and the screen see them while held (never written into S, Undo, or saves until a bar is caught, when the caught pad's recipe intentionally records what was heard). */
const taps = new Map(); // pointer or key -> { c: cable, host: the pointer holding the first socket, end: the socket this one touches }
let mutedCable = null, wildCable = null, wildCursor = 0, wander = null, wanderSeed = 1;
const WILD_CABLES = [
  { c: 'lfo.out>filter.mod', why: 'LFO sweeps Filter Cutoff', need: p => p.filtMod < 0.25 ? { filtMod: 0.48 } : null },
  { c: 'env.out>osc.mod', why: 'Envelope bends pitch on every hit', need: p => p.oscMod < 0.2 ? { oscMod: 0.45 } : null },
  { c: 'seq.pitch>filter.mod', why: 'Higher notes open the Filter brighter', need: p => p.filtMod < 0.25 ? { filtMod: 0.55 } : null },
  { c: 'lfo.out>osc.mod', why: 'LFO adds wobble and vibrato', need: p => p.oscMod < 0.12 ? { oscMod: 0.22 } : null },
  { c: 'env.out>filter.mod', why: 'Envelope snaps Filter open on each hit', need: p => p.filtMod < 0.25 ? { filtMod: 0.52 } : null },
  { c: 'osc.out>osc.mod', why: 'Self-FM: Oscillator bends itself into grit', need: p => p.oscMod < 0.2 ? { oscMod: 0.42 } : null },
  { c: 'lfo.out>amp.mod', why: 'LFO pulses volume in tremolo', need: () => null },
  { c: 'seq.pitch>lfo.rate', why: 'Higher notes speed up the LFO', ok: cs => cs.some(x => x.startsWith('lfo.out>')), need: () => null },
  { c: 'lfo.out>fx.mod', why: 'LFO warps Space FX shimmer', ok: cs => cs.some(x => x.endsWith('>fx.in')), need: () => null },
  { c: 'env.out>lfo.rate', why: 'Each hit revs LFO speed', ok: cs => cs.some(x => x.startsWith('lfo.out>')), need: () => null },
];
const heardCables = (cs = S.patch.cables) => {
  const base = mutedCable ? cs.filter(x => x !== mutedCable) : cs;
  const extra = [...taps.values()].map(t => t.c);
  if (wildCable && !base.includes(wildCable.c)) extra.push(wildCable.c);
  return extra.length ? [...new Set([...base, ...extra])] : base;
};
const sendPatch = q => {
  if (!taps.size && !mutedCable && !wildCable) return send({ t: 'patch', patch: q });
  let p = q.p;
  if (wildCable?.p) {
    p = { ...q.p };
    for (const [k, v] of Object.entries(wildCable.p)) {
      if (q === S.patch || q.p[k] === S.patch.p[k]) p[k] = v;
    }
  }
  return send({ t: 'patch', patch: { ...q, p, cables: heardCables(q.cables) } });
};
function applyRemoteSynthOverlay() {
  if (remoteSynth && !performSurface.hasDraft?.()) {
    sendPatch({ ...S.patch, p: { ...S.patch.p, ...remoteSynth } });
  }
}
function clearRemoteSynth(restore = true) {
  clearTimeout(remoteSynthTimer);
  remoteSynthTimer = 0;
  remoteSynth = null;
  if (restore && !performSurface.hasDraft?.()) sendPatch(S.patch);
}
function bumpPatchGen() {
  patchGen++;
  clearRemoteSynth(false);
  remoteHost?.localPatch();
}
const utf8Encoder = new TextEncoder();
function capUtf8(str, maxBytes = 14) {
  let result = '', bytes = 0;
  for (const ch of str) {
    bytes += utf8Encoder.encode(ch).length;
    if (bytes > maxBytes) break;
    result += ch;
  }
  return result;
}
function applyRemotePadFxOverlay() {
  if (remotePadFx) send({ t: 'set', v: { fx: { ...(S.fx || defaultPadFx()), ...remotePadFx } } });
}
function clearRemotePadFx(restore = true) {
  clearTimeout(remotePadFxTimer);
  remotePadFxTimer = 0;
  remotePadFx = null;
  if (restore) send({ t: 'set', v: { fx: S.fx || defaultPadFx() } });
}
function bumpFxGen() {
  fxGen++;
  clearRemotePadFx(false);
  remoteHost?.localFx?.();
}
function sync(what) {
  ui.dirty = 1;
  scheduleDareEval();
  for (const id of usedSampleIds()) if (node && !sent.has(id) && smp[id]) { send({ t: 'sample', id, ...smp[id] }); sent.add(id); } // ctx exists before the engine can listen, so wait for node
  if (!what || what === 'patch') {
    const curPatchJson = JSON.stringify(S.patch);
    if (curPatchJson !== lastPatchJson) {
      lastPatchJson = curPatchJson;
      bumpPatchGen();
    }
    sendPatch(S.patch);
    if (what === 'patch' && !ui.openingAnc) {
      if (ui.tapeReady && !ui.loomActive) dropTape();
      shiverDescendants();
    }
  }
  if (what !== 'patch') {
    const fx = S.fx || defaultPadFx();
    const curFxJson = JSON.stringify(fx);
    if (curFxJson !== lastFxJson) {
      lastFxJson = curFxJson;
      bumpFxGen();
    }
    send({ t: 'set', v: { bpm: S.bpm, swing: S.swing || 0, fx, pads: S.pads, pats: S.pats, acc: S.acc, fxSteps: S.fxSteps, song: S.song, patchOn: ui.live && !ui.rec } });
    tune();
  }
  performSurface?.overlay(what);
  if (remotePadFx) applyRemotePadFxOverlay();
  if (remoteSynth && !performSurface?.hasDraft?.()) applyRemoteSynthOverlay();
}
/* Song parts in another key. Each living pad is played again from its recipe at the new pitch, one at a time so nothing stalls.
   These copies live only in memory: saves and links keep the recipe and the key. */
const variants = Object.create(null); let tuning = null;
function wantedVariants() {
  const want = new Map();
  for (const b of S.song) if (b.tr) S.pads.forEach((p, i) => { if (p && S.pats[b.pat][i] && smp[p.sid] && SongEngine.follows(p)) want.set(p.sid + '@' + b.tr, [p, b.tr]); });
  return want;
}
function sendVariants() { if (node) for (const id in variants) if (!sent.has(id)) { send({ t: 'sample', id, ...variants[id] }); sent.add(id); } }
function tune() { // resolves when every key the song needs is ready
  const want = wantedVariants(), old = Object.keys(variants).filter(id => !want.has(id));
  if (old.length) { for (const id of old) { delete variants[id]; sent.delete(id); } send({ t: 'unsample', ids: old }); }
  sendVariants();
  if (tuning || [...want.keys()].every(id => variants[id])) return tuning || Promise.resolve();
  return tuning = (async () => {
    for (;;) {
      await new Promise(r => setTimeout(r));
      const next = [...wantedVariants()].find(([id]) => !variants[id]); if (!next) break;
      const [id, [p, tr]] = next; let v = null;
      try { v = SongEngine.retune(p, smp, tr); } catch (e) {}
      variants[id] = v || smp[p.sid]; // a sound that cannot be replayed stays where it was
      sendVariants();
    }
    tuning = null;
  })();
}
function audio() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume().catch(() => {}); return starting; }
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {} // iPad: play even with the mute switch on
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  ctx.addEventListener('statechange', () => {
    if (ctx.state === 'interrupted' && !document.hidden && ui.playing) ctx.resume().catch(() => {});
  });
  ctx.resume().catch(() => {});
  return starting = (async () => {
    const tryAdd = async url => { try { await Promise.race([ctx.audioWorklet.addModule(url), new Promise((_, j) => setTimeout(j, 3000))]); return true; } catch (e) { return false; } };
    let ok = false;
    if (ctx.audioWorklet) {
      ok = await tryAdd('engine.js');
      if (!ok) { const src = `const OUTS=${JSON.stringify(OUTS)},INS=${JSON.stringify(INS)},SCALES=${JSON.stringify(SCALES)},degToOct=${degToOct};${blep}\n${SongEngine}\nregisterProcessor('song-engine',class extends AudioWorkletProcessor{constructor(){super();this.e=new SongEngine(sampleRate,m=>this.port.postMessage(m));this.port.onmessage=v=>this.e.msg(v.data)}process(_,o){o=o[0];this.e.frame=currentFrame;this.e.render(o[0],o[0].length);for(let c=1;c<o.length;c++)o[c].set(o[0]);return true}})`;
        ok = await tryAdd(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))); }
    }
    if (ok) { node = new AudioWorkletNode(ctx, 'song-engine', { numberOfInputs: 0, outputChannelCount: [2] }); node.port.onmessage = e => heard(e.data); send = (m, give) => node.port.postMessage(m, give || []); }
    else { const e = new SongEngine(ctx.sampleRate, m => setTimeout(heard, 0, m)); node = ctx.createScriptProcessor(1024, 0, 2);
      node.onaudioprocess = v => { const a = v.outputBuffer.getChannelData(0); e.render(a, a.length); v.outputBuffer.getChannelData(1).set(a); }; send = m => e.msg(m); }
    ui.engine = ok ? 'worklet' : 'fallback';
    speaker = ctx.createGain(); node.connect(speaker); speaker.connect(ctx.destination); sync(); if (ui.held) send({ t: 'hold', mask: ui.held });
  })();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); }); addEventListener('pagehide', flushSave); // save at once when the app is hidden; on a closing tab the browser may still cut this short
function resumeAudio() {
  if (!document.hidden && ctx && ['interrupted', 'suspended'].includes(ctx.state)) ctx.resume().catch(() => {});
}
document.addEventListener('visibilitychange', resumeAudio);
addEventListener('pageshow', resumeAudio);
addEventListener('pointerdown', resumeAudio, true);

let probeTok = 0, lastPat = -1;
function stopProbe() {
  probeTok++;
  ui.listen = null; ui.probing = null;
  send({ t: 'probe', out: null });
}
function heard(m) {
  if (m.t === 'snap') { trackTapeBeats(ui.snap, m); ui.snap = m; }
  else if (m.t === 'bar') {
    if (ui.mode === 'loop') {
      remoteHost?.bar(m.pat);
      const patChanged = m.pat !== ui.playPat, qCleared = m.pat === ui.queued;
      if (qCleared) ui.queued = null;
      if (patChanged) ui.playPat = m.pat;
      if (ui.playPat === ui.editPat && ui.editLock) ui.editLock = false;
      if (patChanged && !ui.editLock && !ui.stepPress && ui.editPat !== ui.playPat) { ui.editPat = ui.playPat; pattern(); }
      else if (patChanged || qCleared) patternChrome();
      if (!ui.dare && !ui.ch && !ui.nudgeDismissed && ui.view === 'patch' && S.done.song && ++ui.nudgeBars === 2) showDareNudge();
    } else if (m.pat !== lastPat) {
      ui.playPat = ui.editPat = m.pat; ui.editLock = false; pattern();
    }
    lastPat = m.pat;
    if (ui.rec) { const r = ui.rec, z = r[r.length - 1];
      stopProbe();
      if (z && z.pat === m.pat && z.bars < 16) z.bars++;
      else if (r.length >= 32) { stop(true); return; }
      else r.push(mkPart('Part ' + (r.length + 1), m.pat, 1));
      const tot = r.reduce((a, b) => a + b.bars, 0);
      $('rec').textContent = `Stop and keep ${tot} ${tot === 1 ? 'bar' : 'bars'}`;
      if (r.length === 32) note('This is the last part. A song holds 32.'); } }
  else if (m.t === 'stopped') {
    if (m.run != null && m.run !== ui.run) return;
    if (m.mode === 'song' && ui.playing) {
      ui.playing = false; stopProbe();
      if (m.cut) note('The song stopped because the playing part was removed or shortened.');
      else { if (ui.songWhole) did('song'); if (ui.cable) cableNote(); }
      transport(); pattern();
    }
  }
  else if (m.t === 'captured') landed(m);
  else if (m.t === 'takeChunk') gotTake(m);
  else if (m.t === 'recent') gotRecent(m);
  else if (m.t === 'piece' && past30) { past30.d.set(m.d, m.at); if (m.done) showEarlier(); }
  else if (m.t === 'loomData') gotLoomData(m);
}
let remoteHost;
async function play(mode, from = 0) {
  remoteHost?.reset();
  if (mode) ui.mode = mode;
  ui.songWhole = !from; // a song started part way, or sent to another part, has not been heard whole
  ui.perfMode = ui.mode; // Perform follows playback even when started in another view.
  const run = ++ui.run; lastPat = -1;
  ui.playing = true; transport(); pattern(); await audio(); if (ui.mode === 'song') await tune(); if (!ui.playing || ui.run !== run) return;
  sync(); if (ui.mode === 'loop') send({ t: 'queue', pat: ui.playPat }), send({ t: 'set', v: { cur: ui.playPat } });
  send({ t: 'play', mode: ui.mode, run, ...(from ? { from } : {}) }); performSurface.syncFill();
  // Play clears the engine queue. Restore a pattern picked while audio was loading.
  if (ui.mode === 'loop' && ui.queued != null) send({ t: 'queue', pat: ui.queued });
  if (ui.mode === 'loop') did('play');
}
function stop(capped) {
  remoteHost?.reset();
  performSurface.releaseDesk();
  if (ui.view === 'perform') performSurface.releaseNotes();
  const isCap = capped === true;
  ui.playing = false; ui.queued = null; stopProbe(); stopLoom(); send({ t: 'stop' });
  if (ui.rec) { const r = ui.rec; ui.rec = null; $('rec').textContent = 'Record pattern changes'; $('rec').classList.remove('on');
    if (r.length) { S.song = r.slice(0, 32); sync('all'); commit(); song(); note(isCap ? 'Reached the 32-part limit and kept your 32 parts. Undo brings the old song back.' : 'Your pattern changes are now the song. Undo brings the old one back.'); }
    else sync('all'); }
  else if (ui.cable) cableNote();
  transport(); pattern();
}
function view(v) {
  if (v !== ui.view) {
    $('stage').scrollTop = 0;
    $('right').scrollTop = 0;
  }
  if (v !== ui.view) traceModule(null);
  endTaps();
  if (ui.view === 'perform' && v !== ui.view) performSurface.leave();
  if (v === 'perform' && v !== ui.view) performSurface.enter(ui.view);
  clearAim(); stopProbe(); stopRipplePreview(); if (v !== ui.view) { closeSlicer(); clearMutedCable(); clearWildCable(); cancelWander(); }
  ui.view = v; document.body.dataset.view = v; for (const [id, n] of [['tPatch', 'patch'], ['tPads', 'pads'], ['tSong', 'song'], ['tPerform', 'perform']]) $(id).setAttribute('aria-pressed', n === v);
  syncStudioDock();
  $('preset').hidden = v !== 'patch'; $('len').hidden = v !== 'song'; ui.dirty = 1; transport(); wires(); drawWave(); drawSong(); renderRippleBar(); syncPerfUI(); note();
}
function transport() {
  const songMode = ui.view === 'song' || (ui.view === 'perform' && ui.perfMode === 'song');
  $('play').textContent = ui.playing ? 'Stop' : songMode ? 'Play song' : 'Play loop'; $('play').setAttribute('aria-pressed', ui.playing);
  $('live').textContent = ui.live ? 'Patch on' : 'Patch off'; $('live').setAttribute('aria-pressed', ui.live);
  $('bpm').value = S.bpm; $('bpmO').textContent = S.bpm;
  renderCatch(); syncPerfUI();
  syncRail();
}

// The route follows the running transport even when the player changes views.
const trackNumber = i => String(i + 1).padStart(2, '0');
function syncRailPad() {
  $('railNumber').textContent = 'PAD ' + trackNumber(ui.pad);
  $('railName').textContent = S.pads[ui.pad]?.name || 'Empty';
  document.querySelectorAll('.lanePad').forEach((b, i) => b.setAttribute('aria-pressed', i === ui.pad));
  document.querySelectorAll('#lanes .cell').forEach(c => c.classList.toggle('tracked', +c.dataset.r === ui.pad));
}
function syncRail() {
  const { playing, mode, playPat, queued, snap } = ui;
  const live = playing && snap?.playing && snap.mode === mode && snap.step >= 0;
  const song = playing ? mode === 'song' : ui.view === 'song' || (ui.view === 'perform' && ui.perfMode === 'song');
  const current = song && !playing ? S.song[0]?.pat ?? playPat : playPat;
  $('railPattern').textContent = (playing ? 'Now ' : 'Ready ') + 'ABCD'[current];
  const next = playing && !song ? queued : null;
  $('railNext').hidden = next == null;
  $('railNext').textContent = next == null ? '' : 'Next ' + 'ABCD'[next];
  const separateEdit = playing && ui.editPat != null && ui.editPat !== current;
  $('railEdit').hidden = !separateEdit;
  $('railEdit').textContent = separateEdit ? 'Editing ' + 'ABCD'[ui.editPat] : '';
  $('railBar').textContent = live ? 'Bar ' + trackNumber(snap.bar) : song ? 'Song' : 'Loop';
  const beat = live && !ui.ear ? Math.floor(snap.step % 16 / 4) : -1;
  Array.from($('railBeats').children).forEach((mark, i) => mark.classList.toggle('lit', i === beat));
}

/* ---------- capture & inline rewind ---------- */
const target = () => S.pads[ui.pad] ? S.pads.indexOf(null) : ui.pad;
function capMetaText() {
  const len = ui.capLen === 1 ? '1 beat' : ui.capLen === 8 ? '2 bars' : '1 bar';
  const src = (ui.capSrc === 'all' || !ui.live) ? 'MIX' : 'PATCH';
  return `${src} · ${len}`;
}
function aidOf(p) { return p ? (p.aid || p.sid) : null; }
function padParentAids(p) {
  if (!p) return [];
  const s = new Set(p.parentAids || []);
  const addRef = ref => {
    if (!ref) return;
    if (ref.aid) s.add(ref.aid);
    else if (ref.sid) { const owner = S.pads.find(q => q && q.sid === ref.sid); s.add(owner ? aidOf(owner) : ref.sid); }
  };
  if (p.patch?.p?.oscWave === 5) addRef(p.patch.p.oscSrc);
  if (p.patch?.p?.lfoShape === 4) addRef(p.patch.p.lfoSrc);
  for (const id of p.parents || []) { const owner = S.pads.find(q => q && q.sid === id); s.add(owner ? aidOf(owner) : id); }
  return [...s];
}
function padConnectionRole(parent, child) {
  const p = child.patch?.p;
  const matches = ref => {
    const id = ref?.aid || ref?.sid;
    return id === aidOf(parent) || id === parent.sid;
  };
  const osc = p?.oscWave === 5 && matches(p.oscSrc);
  const lfo = p?.lfoShape === 4 && matches(p.lfoSrc);
  return osc && lfo ? 'both' : osc ? 'osc' : 'lfo';
}
let ripplePrevSrc = null;
function stopRipplePreview() {
  if (ripplePrevSrc) { try { ripplePrevSrc.stop(); } catch (e) {} ripplePrevSrc = null; }
  if (ui.ripplePrev) {
    ui.ripplePrev = null;
    for (const [i, c] of padCanvases) drawPadWave(c, S.pads[i], null);
    renderRippleBar();
  }
}
async function startRipplePreview() {
  const anc = ui.editingAnc; if (!anc) return;
  const rootPads = [];
  S.pads.forEach((p, idx) => { if (p && aidOf(p) === anc.aid && !p.frozen && p.recipe) rootPads.push(idx); });
  if (!rootPads.length) return;
  const root = S.pads[rootPads[0]], rootRes = regrowOne(rippleRecipe(root, S.patch));
  if (!rootRes) { say('Updated patch is silent.'); return; }
  const tmpSmp = { ...smp }, tmpRootId = '__rprev_root';
  tmpSmp[tmpRootId] = rootRes;
  const aidToSid = new Map(); for (const p of S.pads) if (p) aidToSid.set(aidOf(p), p.sid);
  aidToSid.set(anc.aid, tmpRootId);
  const previewSils = {};
  const makeTmpSil = (d, sr, p) => {
    const tmpPad = { ...p, sid: '__tmp' }; const old = smp.__tmp; smp.__tmp = { d, sr };
    const sil = silhouette(tmpPad);
    if (old) smp.__tmp = old; else delete smp.__tmp;
    return sil;
  };
  for (const ri of rootPads) previewSils[ri] = makeTmpSil(rootRes.d, rootRes.sr, S.pads[ri]);
  const descIdx = findDescendants(anc.aid), descAids = [...new Set(descIdx.map(i => aidOf(S.pads[i])))];
  const pendingAids = new Set(descAids);
  let audRes = rootRes;
  for (let pass = 0; pass < 8 && pendingAids.size; pass++) {
    let progress = false;
    for (const daid of [...pendingAids]) {
      const group = []; S.pads.forEach((p, idx) => { if (p && aidOf(p) === daid && !p.frozen && p.recipe) group.push(idx); });
      if (!group.length) { pendingAids.delete(daid); continue; }
      const p0 = S.pads[group[0]];
      if (padParentAids(p0).some(a => pendingAids.has(a))) continue;
      const tp = clone(p0.patch), source = freshSource(aidToSid);
      for (const k of ['oscSrc', 'lfoSrc']) if (tp.p[k]) tp.p[k] = source(tp.p[k]);
      const res = SongEngine.regrow(rippleRecipe(p0, tp, source), tmpSmp);
      if (res) {
        const kidId = '__rprev_' + daid; tmpSmp[kidId] = res; aidToSid.set(daid, kidId); audRes = res;
        for (const gi of group) previewSils[gi] = makeTmpSil(res.d, res.sr, S.pads[gi]);
      }
      pendingAids.delete(daid); progress = true;
    }
    if (!progress) break;
  }
  const preview = ui.ripplePrev = { sils: previewSils };
  for (const [i, c] of padCanvases) if (previewSils[i]) drawPadWave(c, S.pads[i], null);
  const bar = $('rippleBar');
  bar.classList.add('is-clearing');
  const lbl = bar.querySelector('.anc-label');
  if (lbl) lbl.textContent = 'Auditioning Ripple — release to cancel, quick tap to keep.';
  await audio();
  if (ui.ripplePrev !== preview || !ctx) return;
  try {
    const buf = ctx.createBuffer(1, audRes.d.length, audRes.sr);
    buf.getChannelData(0).set(audRes.d);
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(ctx.destination); src.start();
    ripplePrevSrc = src;
  } catch (e) {}
}
function renderRippleBar() {
  const anc = ui.editingAnc, bar = $('rippleBar');
  bar.classList.toggle('is-clearing', !!ui.ripplePrev);
  if (!anc || ui.view !== 'patch') { bar.hidden = true; drawFamilyCords(); guide(); return; }
  const p = S.pads.find(x => x && aidOf(x) === anc.aid);
  if (!p || !p.recipe) { ui.editingAnc = null; bar.hidden = true; drawFamilyCords(); guide(); return; }
  const sibs = S.pads.filter(x => x && aidOf(x) === anc.aid && !x.frozen).length;
  const descendants = findDescendants(anc.aid), kids = descendants.length;
  const ladder = el('div', { className: 'anc-ladder' });
  ladder.setAttribute('aria-hidden', 'true');
  const station = (i, name, order, role) => {
    const pad = S.pads[i];
    const pill = el('span', { textContent: name, title: `Pad ${i + 1} · ${pad.name}` });
    pill.dataset.aid = aidOf(pad);
    pill.dataset.pad = i;
    pill.dataset.role = role;
    pill.style.setProperty('--station-delay', `${order * 100}ms`);
    return pill;
  };
  ladder.append(station(S.pads.indexOf(p), 'Origin', 0, 'origin'));
  const routeParents = new Map([p, ...descendants.map(i => S.pads[i])].map(pad => [aidOf(pad), pad]));
  descendants.forEach((i, k) => {
    const child = S.pads[i];
    const parents = padParentAids(child).map(aid => routeParents.get(aid)).filter(Boolean);
    const roles = new Set(parents.map(parent => padConnectionRole(parent, child)));
    const role = roles.size > 1 || roles.has('both') ? 'both' : roles.has('osc') ? 'osc' : 'lfo';
    ladder.append(k ? '·' : '──▶', station(i, `Child ${k + 1}`, k + 1, role));
  });
  const tot = sibs + kids;
  const rBtn = btn(tot > 1 ? `Ripple (${tot} pads)` : 'Update pad', () => {});
  rBtn.title = 'Tap to apply Ripple · Press & hold to audition the changed family first';
  let holdT = 0, held = false;
  rBtn.onpointerdown = e => {
    if (e.button > 0) return;
    held = false; clearTimeout(holdT);
    holdT = setTimeout(() => { held = true; startRipplePreview(); }, 240);
  };
  const endHold = () => { clearTimeout(holdT); if (held) stopRipplePreview(); };
  rBtn.onpointerup = rBtn.onpointercancel = rBtn.onpointerleave = endHold;
  rBtn.onclick = e => { clearTimeout(holdT); if ((held && e.detail) || ui.ripplePrev) { stopRipplePreview(); return; } rippleAncestor(); };
  bar.hidden = false;
  bar.replaceChildren(
    el('div', { className: 'anc-status' },
      el('span', { className: 'anc-label', textContent: ui.ripplePrev
        ? 'Auditioning Ripple — release to cancel, quick tap to keep.'
        : `Editing "${p.name}"${kids ? ` (${kids} living descendant${kids > 1 ? 's' : ''})` : ''} — tweak knobs, hold Ripple to preview, or tap to apply.` }),
      ladder),
    el('div', { className: 'row' }, rBtn, btn('Done', () => { stopRipplePreview(); ui.editingAnc = null; renderRippleBar(); }))
  );
  drawFamilyCords();
  guide();
}
function padFamilySet(idx) {
  const p = S.pads[idx]; if (!p) return new Set();
  const aids = new Set([aidOf(p)]);
  for (;;) { // each pass can reach one more generation
    let added = false;
    for (const q of S.pads) {
      if (!q) continue;
      const qa = aidOf(q), ps = padParentAids(q);
      if (aids.has(qa)) { for (const pa of ps) if (!aids.has(pa)) { aids.add(pa); added = true; } }
      else if (ps.some(pa => aids.has(pa))) { aids.add(qa); added = true; }
    }
    if (!added) break;
  }
  return aids;
}
function drawFamilyCords(pulseChildren = null) {
  const svg = $('familyCords'), wrap = $('padsWrap');
  if (!svg || !wrap) return;
  const wr = wrap.getBoundingClientRect();
  svg.textContent = '';
  // Collect parent -> child pad links
  const links = [];
  S.pads.forEach((child, ci) => {
    if (!child) return;
    for (const pa of padParentAids(child)) {
      const pi = S.pads.findIndex(q => q && aidOf(q) === pa);
      if (pi < 0 || pi === ci) continue;
      links.push({ pi, ci, role: padConnectionRole(S.pads[pi], child), frozen: !!child.frozen });
    }
  });
  // Active family focus for highlighting pads & cords
  let focusAids = null;
  if (ui.editingAnc) {
    focusAids = new Set([ui.editingAnc.aid, ...findDescendants(ui.editingAnc.aid).map(i => aidOf(S.pads[i]))]);
  } else if (ui.hoverPad != null && S.pads[ui.hoverPad]) {
    const fs = padFamilySet(ui.hoverPad);
    if (fs.size > 1) focusAids = fs;
  } else if (S.pads[ui.pad]) {
    const fs = padFamilySet(ui.pad);
    if (fs.size > 1) focusAids = fs;
  }
  S.pads.forEach((p, i) => {
    const b = $('pad' + i); if (!b) return;
    const isAnc = !!(ui.editingAnc && p && aidOf(p) === ui.editingAnc.aid);
    const inFam = !!(focusAids && p && focusAids.has(aidOf(p)));
    b.classList.toggle('anc-docked', isAnc);
    b.classList.toggle('fam-hi', inFam && !isAnc && links.some(l => l.pi === i || l.ci === i));
  });
  if (!links.length || !wr.width) return;
  const ns = 'http://www.w3.org/2000/svg';
  const mk = (t, attrs) => { const n = document.createElementNS(ns, t); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); svg.append(n); return n; };
  links.forEach((lk, k) => {
    const bp = $('pad' + lk.pi), bc = $('pad' + lk.ci);
    if (!bp || !bc) return;
    const rp = bp.getBoundingClientRect(), rc = bc.getBoundingClientRect();
    let x1 = rp.x + rp.width * .5 - wr.x, x2 = rc.x + rc.width * .5 - wr.x;
    // On a wrapped deck two pads in the same column need separate junctions.
    if (Math.abs(x2 - x1) < 1) { x1 -= 6; x2 += 6; }
    const yBase = 10;
    const railY = 4 - k % 3 * 2;
    const bevel = Math.min(4, Math.abs(x2 - x1) / 2) * Math.sign(x2 - x1);
    const points = [[x1, yBase], [x1, railY + Math.abs(bevel)], [x1 + bevel, railY],
      [x2 - bevel, railY], [x2, railY + Math.abs(bevel)], [x2, yBase]];
    const d = 'M' + points.map(([x, y]) => `${x.toFixed(1)} ${y}`).join('L');
    const col = lk.role === 'both' ? COL.ink : lk.role === 'osc' ? COL.sound : COL.mod;
    const pAid = aidOf(S.pads[lk.pi]), cAid = aidOf(S.pads[lk.ci]);
    const isHi = !focusAids || (focusAids.has(pAid) && focusAids.has(cAid));
    const isPulse = !!(pulseChildren && pulseChildren.has(lk.ci));
    mk('path', { d, class: 'fcord-bg' + (isHi ? '' : ' dim') });
    mk('path', { d, stroke: col, class: 'fcord' + (isHi ? ' hi' : ' dim') + (lk.frozen ? ' frz' : '') + (isPulse ? ' pulse' : '') });
    mk('circle', { cx: x1.toFixed(1), cy: yBase, r: isHi ? 3.2 : 2.2, fill: col, stroke: COL.gauge, 'stroke-width': 1.2, opacity: isHi ? 1 : .35 });
    mk('circle', { cx: x2.toFixed(1), cy: yBase, r: isHi ? 3.2 : 2.2, fill: lk.frozen ? COL.gauge : col, stroke: col, 'stroke-width': 1.5, opacity: isHi ? 1 : .35 });
  });
}
function findDescendants(rootAid, includeFrozen = false) {
  const seen = new Set([rootAid]), out = [];
  for (;;) { // each pass can reach one more generation
    let added = false;
    S.pads.forEach((p, idx) => {
      if (!p || (!includeFrozen && p.frozen) || seen.has(aidOf(p))) return;
      if (padParentAids(p).some(a => seen.has(a))) { seen.add(aidOf(p)); out.push(idx); added = true; }
    });
    if (!added) break;
  }
  return out;
}
function wouldCycle(ancAid, srcAid) {
  if (!ancAid || !srcAid) return false;
  if (ancAid === srcAid) return true;
  return findDescendants(ancAid, true).some(idx => aidOf(S.pads[idx]) === srcAid);
}
function regrowOne(rec) {
  const res = SongEngine.regrow(rec, smp);
  if (!res) return null;
  if (rec.drumAmp) {
    let pk = 1e-6; for (const x of res.d) pk = Math.max(pk, Math.abs(x));
    for (let j = 0; j < res.d.length; j++) res.d[j] *= rec.drumAmp / pk * Math.min(1, (res.d.length - j) / 800);
  }
  return res;
}
// The same recording on an edited patch. Knob moves made during the catch replay on it, so a sweep is still a sweep afterwards.
function rippleRecipe(p, patch, source) {
  if (p.changed && moveMod) return moveMod.rebase(p.recipe, clone(patch), source);
  return { ...p.recipe, patch: clone(patch), evs: (p.recipe.evs || []).filter(e => e.t === 'key') };
}
const hasMoves = rec => rec.evs.some(e => e.t === 'patch');
// Points a sound's source at the newest version of the pad it came from.
const freshSource = aidToSid => ref => {
  const aid = ref.aid || aidOf(S.pads.find(q => q && q.sid === ref.sid));
  return aid && aidToSid.has(aid) ? { ...ref, sid: aidToSid.get(aid), aid } : ref;
};
function rippleAncestor() {
  const anc = ui.editingAnc; if (!anc) return;
  const rootPads = [];
  S.pads.forEach((p, idx) => { if (p && aidOf(p) === anc.aid && !p.frozen && p.recipe) rootPads.push(idx); });
  if (!rootPads.length) { ui.editingAnc = null; renderRippleBar(); return; }
  const srcAids = [
    S.patch.p.oscWave === 5 ? (S.patch.p.oscSrc?.aid || aidOf(S.pads.find(q => q && q.sid === S.patch.p.oscSrc?.sid))) : null,
    S.patch.p.lfoShape === 4 ? (S.patch.p.lfoSrc?.aid || aidOf(S.pads.find(q => q && q.sid === S.patch.p.lfoSrc?.sid))) : null
  ].filter(Boolean);
  if (srcAids.some(sa => wouldCycle(anc.aid, sa))) {
    note(`Can't Ripple "${anc.name}" — it can't use itself or its own descendant as a source.`);
    return;
  }
  const root = S.pads[rootPads[0]];
  const rootRec = rippleRecipe(root, S.patch), rootRes = regrowOne(rootRec);
  if (!rootRes) { note('Updated patch was silent — Ripple canceled.'); return; }
  const newRootSid = newId();
  smp[newRootSid] = rootRes;
  const aidToSid = new Map();
  for (const p of S.pads) if (p) aidToSid.set(aidOf(p), p.sid);
  aidToSid.set(anc.aid, newRootSid);
  const before = []; // each sound as it was, parents first
  for (const ri of rootPads) {
    const rp = S.pads[ri]; before.push({ ...rp });
    rp.sid = newRootSid; rp.patch = clone(S.patch); rp.recipe = clone(rootRec); rp.changed = hasMoves(rootRec);
  }
  // True topological sort of all non-frozen descendants grouped by aid (so chopped siblings stay synced!)
  const dirtyAids = new Set([anc.aid]);
  const descIdx = findDescendants(anc.aid);
  const descAids = [...new Set(descIdx.map(i => aidOf(S.pads[i])))];
  const pendingAids = new Set(descAids);
  const touched = [...rootPads];
  const genByAid = new Map([[anc.aid, 0]]);
  const genByPad = new Map(rootPads.map(i => [i, 0]));
  for (let pass = 0; pass < 8 && pendingAids.size; pass++) {
    let progress = false;
    for (const daid of [...pendingAids]) {
      const group = [];
      S.pads.forEach((p, idx) => { if (p && aidOf(p) === daid && !p.frozen && p.recipe) group.push(idx); });
      if (!group.length) { pendingAids.delete(daid); continue; }
      const p0 = S.pads[group[0]];
      const pAids = padParentAids(p0);
      // Wait if ANY dirty parent aid hasn't been regrown yet!
      if (pAids.some(a => pendingAids.has(a))) continue;
      const trialPatch = clone(p0.patch), source = freshSource(aidToSid);
      for (const k of ['oscSrc', 'lfoSrc']) if (trialPatch.p[k]) trialPatch.p[k] = source(trialPatch.p[k]);
      const rec = rippleRecipe(p0, trialPatch, source), res = regrowOne(rec);
      pendingAids.delete(daid);
      if (!res) continue; // transactional: leave old audio & patch untouched if silent
      const cNew = newId();
      smp[cNew] = res;
      aidToSid.set(daid, cNew);
      dirtyAids.add(daid);
      const gen = 1 + Math.max(0, ...pAids.map(a => genByAid.get(a) ?? 0));
      genByAid.set(daid, gen);
      const newParents = [trialPatch.p.oscWave === 5 && trialPatch.p.oscSrc?.sid, trialPatch.p.lfoShape === 4 && trialPatch.p.lfoSrc?.sid].filter(Boolean);
      for (const gi of group) {
        const gp = S.pads[gi]; before.push({ ...gp });
        gp.sid = cNew; gp.patch = clone(trialPatch); gp.recipe = clone(rec); gp.changed = hasMoves(rec);
        gp.parents = [...newParents]; gp.parentAids = pAids;
        if (gp.recipe.parents) gp.recipe.parents = [...newParents];
        touched.push(gi);
        genByPad.set(gi, gen);
      }
      progress = true;
    }
    if (!progress) break;
  }
  for (const old of before.reverse()) preserveDep(old); // a frozen child is still made from the version before
  pruneDeps();
  sync('all'); commit(); pads(); edit(); pattern(); song(); renderRippleBar();
  // Beat-synced Ripple cascade across generations!
  const stepMs = 60000 / S.bpm / 4;
  const toNextBeat = (ui.playing && ui.mode === 'loop' && ui.snap && ui.snap.step >= 0) ? Math.min(280, (4 - (ui.snap.step % 4)) * stepMs) : 0;
  const maxGen = Math.max(0, ...genByPad.values());
  for (let g = 0; g <= maxGen; g++) {
    const padsInGen = touched.filter(pi => genByPad.get(pi) === g);
    setTimeout(() => {
      const pulseSet = new Set(padsInGen);
      drawFamilyCords(pulseSet);
      for (const pi of padsInGen) {
        const b = $('pad' + pi);
        if (b) { b.classList.remove('rippled'); void b.offsetWidth; b.classList.add('rippled'); setTimeout(() => b.classList.remove('rippled'), 360); }
      }
      if (g === maxGen) setTimeout(() => drawFamilyCords(), 360);
    }, toNextBeat + g * 130);
  }
  // Audition payoff: when stopped, play Parent -> Child; when playing, audition updated Child on the next beat!
  const firstChild = touched.find(i => !rootPads.includes(i));
  if (ctx) {
    if (!ui.playing && firstChild != null && rootPads[0] != null) {
      send({ t: 'pad', i: rootPads[0] });
      setTimeout(() => send({ t: 'pad', i: firstChild }), 260);
    } else {
      const previewIdx = firstChild ?? touched[0];
      if (previewIdx != null) setTimeout(() => send({ t: 'pad', i: previewIdx }), toNextBeat);
    }
  }
  say(`Rippled "${root.name}" across ${touched.length} ${touched.length === 1 ? 'pad' : 'pads'}! One Undo reverses the whole ripple.`);
}
async function hearLineage(idx) {
  const p = S.pads[idx]; if (!p || !smp[p.sid]) return;
  await audio();
  const chain = [], seen = new Set();
  const collect = padObj => {
    if (!padObj || seen.has(padObj.sid) || !smp[padObj.sid]) return;
    seen.add(padObj.sid);
    for (const pa of padParentAids(padObj)) {
      const par = S.pads.find(q => q && aidOf(q) === pa);
      if (par) collect(par);
    }
    chain.push({ sid: padObj.sid, name: padObj.name, start: padObj.start, end: padObj.end });
  };
  collect(p);
  if (chain.length < 2) { send({ t: 'pad', i: idx }); return; }
  let t = ctx.currentTime + 0.04;
  for (const item of chain) {
    const s = smp[item.sid], a = Math.floor(item.start * s.d.length), b = Math.max(a + 32, Math.floor(item.end * s.d.length));
    const slice = s.d.slice(a, Math.min(b, a + Math.floor(s.sr * 1.4)));
    const buf = ctx.createBuffer(1, slice.length, s.sr); buf.copyToChannel(slice, 0);
    const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start(t);
    t += slice.length / s.sr + 0.14;
  }
  say(`Playing lineage: ${chain.map(c => c.name).join(' → ')}.`);
}
function openPadPatch(p) {
  if (!p || !p.patch) return;
  S.patch = clone(p.patch); ui.cable = null;
  ui.editingAnc = p.recipe ? { aid: aidOf(p), name: p.name } : null;
  ui.openingAnc = true;
  sync('patch'); commit(); controls(); wires(); view('patch'); renderRippleBar();
  ui.openingAnc = false;
  flash(...MODS.map(m => 'm-' + m.id));
  say(`Opened the patch behind "${p.name}".`);
}
/* One Catch. It takes whatever you are holding: a picked bar, the tape under your fingers, or the live sound. */
const HOLD_MS = 8000; // matches holdFade in index.html
let holdTimer = 0, catchRetry = 0;
function holding() {
  if (ui.rewind && past30 && pick >= 0) return 'bar';
  return ui.loomActive || ui.tapeReady ? 'tape' : 'live';
}
function renderCatch() {
  markBars();
  const b = $('capture'), h = holding(), t = target();
  b.disabled = !!ui.placing;
  b.classList.toggle('holding', h !== 'live');
  b.classList.toggle('fading', h === 'tape' && !!holdTimer);
  b.firstChild.textContent = ui.placing ? 'Pick a pad' : t < 0 ? 'Catch, replace' : `Catch → Pad ${t + 1}`;
  $('capMeta').textContent = h === 'bar'
    ? (ui.capLen === 1 ? 'BAR · 1 beat' : ui.capLen === 8 ? 'BAR · 2 bars' : 'BAR · 1 bar')
    : h === 'tape' ? (ui.loomActive ? 'TAPE · live loop' : 'TAPE · held (Esc)') : capMetaText();
}
function holdTape() { clearTimeout(holdTimer); holdTimer = 0; ui.tapeReady = true; renderCatch(); }
function dropTape() { clearTimeout(holdTimer); holdTimer = 0; ui.tapeReady = false; renderCatch(); }
function easeTape() { // after letting go, Catch keeps the tape for a moment, then returns to the live sound
  clearTimeout(holdTimer); holdTimer = 0;
  if (ui.tapeReady && !ui.loomActive && !(ui.rewind && loomBuf?.big)) holdTimer = setTimeout(dropTape, HOLD_MS);
  renderCatch();
}
async function capture(forceMix = false) {
  clearTimeout(catchRetry); ui.capRetried = false;
  const h = holding(); ui.goal = target();
  if (h === 'bar') {
    const c = clipAt(pick), r = past30;
    hush(); pick = -1; drawTape(); renderCatch();
    landed({ id: r.src, sr: r.sr, d: SongEngine.clip(r.d.slice(c.from, c.to), r.sr, c.hand), short: c.short, patch: c.patch, changed: c.changed, recipe: c.recipe });
    return;
  }
  await audio();
  const src = h === 'tape' ? 'loom' : (ui.live && forceMix !== true ? ui.capSrc : 'all');
  send({ t: 'capture', src, beats: ui.capLen, id: src });
}
function landed(m, forceIdx) {
  if (!m.d) {
    if (m.id === 'loom') { if (!ui.loomActive) dropTape(); note('That moment has rolled off the tape. Grab it again, then Catch.'); }
    else if (ui.playing && !ui.capRetried) {
      // The source displayed at Catch time can differ from the rack default.
      // Retain that source for a single retry, even if the user changes views.
      const src = m.id, beats = ui.capLen, run = ui.run, song = S;
      ui.capRetried = true;
      catchRetry = setTimeout(() => {
        if (ui.playing && run === ui.run && song === S) send({ t: 'capture', src, beats, id: src });
        else ui.capRetried = false;
      }, 280);
    } else note(ui.playing ? 'Nothing audible yet. Play a sound and try Catch again.' : 'Nothing to catch yet. Press Play or hold a key, then Catch.');
    return;
  }
  clearTimeout(catchRetry); ui.capRetried = false;
  if (forceIdx == null && (ui.goal < 0 || S.pads[ui.goal])) { // no empty pad: choose one to replace
    ui.placing = { clip: m, confirmIdx: -1 };
    $('deck').classList.add('placing');
    note(); renderPlaceBar(); pads();
    return;
  }
  const i = forceIdx != null ? forceIdx : ui.goal;
  const id = newId(); smp[id] = { d: m.d, sr: m.sr };
  const labelPrefix = m.id === 'loom' ? 'Loom ' : m.id === 'all' ? 'Mix ' : 'Sound ';
  const names = S.pads.map(p => p && p.name); let k = 1; while (names.includes(labelPrefix + k)) k++;
  const made = pad(labelPrefix + k, id, (m.id === 'all' || m.id === 'loom') ? null : JSON.parse(m.patch), m.changed, m.recipe);
  const previous = S.pads[i];
  S.pads[i] = made;
  preserveDep(previous);
  pruneDeps();
  if (m.id === 'loom' && !ui.loomActive) dropTape();
  ui.pad = i; sync('all'); did('capture', i); commit(); pads(); edit(); pattern(); song(); checkChallenge('capture');
  const pb = $('pad' + i); if (pb && !calm) { pb.classList.add('caught'); setTimeout(() => pb.classList.remove('caught'), 460); }
  // The pad landing is the message. Only speak up when the clip came out short.
  if (m.short && m.id !== 'loom') note('That catch came out short. Let a full bar play for a clean loop.'); else note();
  say(`Caught ${(m.d.length / m.sr).toFixed(1)} seconds to pad ${i + 1}.`);
}

let past30 = null, pick = -1, pickBeat = 0, preview = null; // past30 is the open tape: a still copy of the last 30 seconds
const tapeLog = [];
function logTapeEvent(kind, label) {
  const t = performance.now();
  if (tapeLog.some(e => t - e.t < 450 && e.kind === kind && e.label === label)) return;
  tapeLog.push({ t, kind, label });
  if (tapeLog.length > 64) tapeLog.shift();
}

function gotRecent(m) {
  if (!ui.rewind) return;
  const endMs = performance.now(), startMs = endMs - (m.len / m.sr) * 1000;
  const events = tapeLog.filter(e => e.t >= startMs && e.t <= endMs);
  past30 = { ...m, d: new Float32Array(m.len), startMs, endMs, events };
  if (!m.len) showEarlier();
}

let loomBuf = null, loomA = .6, loomB = .85, loomRate = 1, loomHold = false, tapeSpinAngle = 0, pinchLocked = false;
const tapeBeats = [];
const loomPtrs = new Map(), tapePtrs = new Map(); // fingers on the open tape, fingers on the rolling strip
function trackTapeBeats(prev, snap) {
  const { step, tapeSpin, tape } = snap;
  // Tape position counts completed peak bins. A beat lands between two snapshots.
  if (snap.playing && step >= 0 && step % 4 === 0 && (!prev?.playing || prev.step !== step)) {
    const at = prev ? (prev.tapeSpin + tapeSpin) / 2 : tapeSpin;
    tapeBeats.push({ at, bar: step % 16 === 0 });
  }
  while (tapeBeats.length && tapeBeats[0].at < tapeSpin - tape.length) tapeBeats.shift();
}
function drawTapeBeats(g, w, h, beats, end, bins) {
  const beatTick = Math.max(1, Math.round(h / 2));
  for (const { at, bar } of beats) {
    const x = Math.round(w - (end - at) * w / bins);
    if (x < 0 || x >= w - 2) continue;
    g.fillStyle = bar ? COL.off : COL.grid;
    g.fillRect(x, bar ? 0 : h - beatTick, 1, bar ? h : beatTick);
  }
}
function syncTapeSpeedBadge() {
  const b = $('tapeSpeed'); if (!b) return;
  b.hidden = loomRate === 1;
  b.textContent = loomRate < 0 ? '−1×' : loomRate + '×';
}
function stopLoom() {
  ui.loomActive = false; loomHold = false; pinchLocked = false; loomPtrs.clear(); tapePtrs.clear();
  $('loomHold')?.setAttribute('aria-pressed', 'false');
  $('tapeShell')?.classList.remove('loom');
  send({ t: 'loom', on: false });
  easeTape();
}
function hush() {
  if (preview) { preview.onended = null; try { preview.stop(); } catch (e) {} preview = null; }
  if (speaker && ctx) speaker.gain.setTargetAtTime(1, ctx.currentTime, .02);
}
function cancelPlacement() {
  if (!ui.placing) return;
  ui.placing = null;
  $('placeBar').hidden = true; $('deck').classList.remove('placing');
  pads();
}
function closeRewind() {
  closeSlicer();
  const restoreFocus = $('rewind').contains(document.activeElement);
  clearTimeout(ui.tapeAutoRef); ui.tapeAutoRef = 0;
  hush(); stopLoom(); cancelPlacement();
  ui.rewind = false; past30 = null; pick = -1; if (loomBuf?.big) loomBuf = null;
  $('rewind').hidden = true;
  $('back').setAttribute('aria-expanded', 'false');
  easeTape(); guide();
  if (restoreFocus) $('back').focus({ preventScroll: true });
}
async function readTape() { // take a fresh still of the last 30 seconds
  clearTimeout(ui.tapeAutoRef); ui.tapeAutoRef = 0;
  hush(); if (loomBuf?.big) { stopLoom(); loomBuf = null; }
  past30 = null; pick = -1; $('eBars').replaceChildren(); drawTape(); renderCatch(); syncTapeBtns();
  $('eSay').textContent = 'Reading the last 30 seconds…';
  await audio(); if (ui.rewind) send({ t: 'recent', src: ui.rewindSrc });
}
function gotLoomData(m) { // the rolling strip's last 8 seconds, ready to grab
  if (loomBuf?.big && !tapePtrs.size) return;
  if (!m.d || m.d.length < 1024 || loudest(m.d, 0, m.d.length) < .003) { loomBuf = null; return; }
  const snap = ui.snap;
  loomBuf = { d: m.d, sr: m.sr, hits: Cuts.hits(m.d, m.sr) };
  if (snap?.tape?.length) {
    // The grab can be shorter than the fixed eight-second rolling bed.
    loomBuf.graticule = {
      beats: tapeBeats.slice(), end: snap.tapeSpin + .5,
      bins: m.d.length / Math.max(1, Math.floor(m.sr * 8 / snap.tape.length)),
    };
  }
  if (tapePtrs.size > 0) { hush(); pick = -1; updateLoomFromPtrs(tapePtrs, true, true); drawTape(); }
}
function tapePeaks(w) { // one peak per 3 px, kept until the tape or its width changes
  const r = past30; if (r.peaks && r.peaksW === w) return r.peaks;
  const n = Math.ceil(w / 3), out = new Float32Array(n); let top = .01;
  for (let i = 0; i < n; i++) { out[i] = loudest(r.d, Math.floor(i / n * r.len), Math.floor((i + 1) / n * r.len)); top = Math.max(top, out[i]); }
  for (let i = 0; i < n; i++) out[i] /= top;
  r.peaks = out; r.peaksW = w; return out;
}
function drawTape() { // the open tape: bars marked in yellow, brackets around whatever Catch will take
  const c = $('bigTape'); if (!c || !c.clientWidth) return;
  const [g, w, h] = fit(c), r = past30;
  const bandHeight = 26, waveH = h - (mareyMod ? bandHeight : 0);
  if (r?.ready && r.len) drawTapeWave(g, w, h, waveH, r);
  else { g.fillStyle = COL.grid; g.fillRect(0, waveH / 2 - 1, w, 2); }
  if (r?.ready) mareyMod?.drawTelegraphRegister(g, { w, h, events: r.events || [], startMs: r.startMs, endMs: r.endMs, col: COL, bandHeight });
}
function drawTapeWave(g, w, h, waveH, r) {
  const looped = loomBuf?.big && (ui.loomActive || ui.tapeReady), got = pick >= 0 ? clipAt(pick) : null;
  const sel = looped ? [loomA, loomB] : got ? [got.from / r.len, got.to / r.len] : null;
  if (sel) { g.fillStyle = tint(COL.sound, 19); g.fillRect(sel[0] * w, 0, Math.max(4, (sel[1] - sel[0]) * w), waveH); }
  g.fillStyle = tint(COL.time, 40); for (const q of r.segs) if (!q.hand) g.fillRect(Math.round(q.a / r.len * w), 0, 1, waveH);
  if (ui.snapOn) { g.fillStyle = COL.time; for (const q of r.hits || []) g.fillRect(q.at / r.len * w, 0, 1.5, 3 + q.s * 7); }
  const pk = tapePeaks(w);
  for (let i = 0; i < pk.length; i++) {
    const x = i * 3, f = (x + 1) / w, y = Math.max(1, Math.min(1, pk[i]) * waveH * .44);
    g.fillStyle = !sel || (f >= sel[0] && f <= sel[1]) ? COL.sound : COL.off;
    g.fillRect(x, waveH / 2 - y, 2, y * 2);
  }
  if (!sel) return;
  const x0 = Math.max(0, sel[0] * w - 1), x1 = Math.min(w - 3, sel[1] * w - 1);
  for (const [x, d] of [[x0, 1], [x1, -1]]) { g.fillStyle = looped && loomOnHit && d > 0 ? COL.time : COL.ink; g.fillRect(x, 0, 3, waveH); g.fillRect(d > 0 ? x : x - 5, 0, 8, 3); g.fillRect(d > 0 ? x : x - 5, waveH - 3, 8, 3); }
  let at = -1;
  if (looped && ui.loomActive) at = ui.snap?.loomPos ?? -1;
  else if (preview && ctx) at = sel[0] + (ctx.currentTime - preview.t0) * r.sr / r.len;
  const playFrac = at >= sel[0] && at <= sel[1] ? (at - sel[0]) / Math.max(1e-4, sel[1] - sel[0]) : null;
  mareyMod?.drawSpeedSlopeOverlay(g, { rate: looped ? loomRate : 1, x0: sel[0] * w, x1: sel[1] * w, yTop: 14, yBot: h - 30, playFrac, col: COL });
  if (playFrac !== null) { g.fillStyle = COL.time; g.fillRect(Math.round(at * (w - 2)), 0, 3, waveH); }
  const sec = (sel[1] - sel[0]) * r.len / r.sr, lbl = `${sec < .2 ? Math.round(sec * 1000) + ' ms' : sec.toFixed(2) + ' s'}${looped && loomRate !== 1 ? ' at ' + (loomRate < 0 ? '−1×' : loomRate + '×') : ''}`;
  g.font = `700 13px ${COL.fontUI}`;
  const tw = g.measureText(lbl).width + 14, lx = x1 + tw + 10 < w ? x1 + 8 : Math.max(2, x0 - tw - 5);
  g.fillStyle = tint(COL.lip, 87); g.fillRect(lx, 8, tw, 22); g.fillStyle = COL.ink; g.fillText(lbl, lx + 7, 23);
}
function drawLiveTape(snap) {
  const c = $('liveTape'); if (!c || !c.clientWidth) return;
  const [g, w, h] = fit(c);
  const active = ui.loomActive;
  const shell = $('tapeShell');
  if (shell) {
    shell.classList.toggle('loom', !!active);
    shell.classList.toggle('live', !active && !!(snap && (snap.playing || !snap.quiet)));
  }
  // If actively grabbing/playing Loom directly on the live tape, render the trapped Loom window!
  if (active && loomBuf && !loomBuf.big) {
    const d = loomBuf.d, top = Math.max(.01, loudest(d, 0, d.length));
    g.fillStyle = tint(COL.sound, 22);
    g.fillRect(loomA * w, 0, Math.max(4, (loomB - loomA) * w), h);
    const graticule = loomBuf.graticule;
    if (graticule) drawTapeBeats(g, w, h, graticule.beats, graticule.end, graticule.bins);
    for (let x = 0; x < w; x += 3) {
      const a = Math.floor(x / w * d.length), b = Math.floor((x + 3) / w * d.length);
      const y = Math.max(1, loudest(d, a, b) / top * h * .44);
      const inside = x / w >= loomA && x / w <= loomB;
      g.fillStyle = inside ? COL.sound : COL.off;
      g.fillRect(x, h / 2 - y, 2, y * 2);
    }
    if (ui.snapOn) { g.fillStyle = COL.time; for (const q of loomBuf.hits || []) g.fillRect(q.at / d.length * w, 0, 1.5, 2 + q.s * 5); }
    g.fillStyle = loomOnHit ? COL.time : COL.ink;
    g.fillRect(Math.max(0, loomA * w - 1), 0, loomOnHit ? 3 : 2, h);
    g.fillStyle = COL.ink;
    g.fillRect(Math.min(w - 2, loomB * w - 1), 0, 2, h);
    if (snap && snap.loomPos >= 0 && snap.loomPos <= 1) {
      g.fillStyle = COL.time;
      g.fillRect(Math.round(snap.loomPos * (w - 2)), 0, 3, h);
    }
    return;
  }
  const peaks = snap && snap.tape;
  if (!peaks || !snap.tapeHas) {
    g.font = `600 11px ${COL.fontUI}`;
    const hint = w < 340 ? 'Press Play. Drag to loop the last 8s.' : 'Press Play. The last 8 seconds roll past here. Grab them.';
    g.fillStyle = COL.hair; g.fillText(hint, 8, h / 2 + 4, Math.max(1, w - 16));
    return;
  }
  const n = peaks.length;
  drawTapeBeats(g, w, h, tapeBeats, snap.tapeSpin, n);
  let top = .08; for (let i = 0; i < n; i++) if (peaks[i] > top) top = peaks[i];
  const step = w / n;
  for (let i = 0; i < n; i++) {
    const v = peaks[i] / top;
    const y = Math.max(1, v * h * .45);
    g.fillStyle = COL.sound;
    g.fillRect(Math.floor(i * step), h / 2 - y, Math.max(1.5, step - 1), y * 2);
  }
  g.fillStyle = COL.time;
  g.fillRect(w - 2, 0, 2, h);
}
function sendLoomUpdate(freshStart, replaceBuf = false) {
  if (!loomBuf) return;
  if (replaceBuf || (freshStart && !ui.loomActive)) {
    ui.loomActive = true;
    const d = loomBuf.big ? loomBuf.d.slice() : loomBuf.d; // hand over a copy, so 30 seconds of sound never stalls the audio thread
    send({ t: 'loom', on: true, d, sr: loomBuf.sr, start: loomA, end: loomB, rate: loomRate, gain: .95 }, loomBuf.big ? [d.buffer] : []);
    holdTape();
  } else if (ui.loomActive) {
    send({ t: 'loom', on: true, start: loomA, end: loomB, rate: loomRate });
  }
  drawTape();
  drawLiveTape(ui.snap);
}
let loomOnHit = false; // the loop's left edge is sitting on a hit
function hitNear(f, w) { // the closest hit to a spot on the tape (0..1), about a fingertip's slack
  const { d, sr, hits } = loomBuf, at = f * d.length, reach = Math.min(sr * .12, 12 * d.length / Math.max(1, w)); let best = null;
  if (ui.snapOn) for (const h of hits || []) { const far = Math.abs(h.at - at); if (far <= reach && (!best || far < Math.abs(best.at - at))) best = h; }
  return best ? best.at / d.length : -1;
}
function updateLoomFromPtrs(map, fresh, replaceBuf = false) {
  if (!loomBuf || !map.size) return;
  const totalSec = Math.max(.2, loomBuf.d.length / loomBuf.sr);
  const minFrac = Math.min(.25, .04 / totalSec); // true 40ms minimum loop!
  const maxFrac = Math.min(.75, 2.5 / totalSec), w = $(loomBuf.big ? 'bigTape' : 'liveTape').clientWidth;
  if (map.size >= 2) {
    pinchLocked = true;
    const xs = [...map.values()].map(v => v[0]).sort((a, b) => a - b);
    const a = hitNear(xs[0], w), b = hitNear(xs[xs.length - 1], w); // both ends on hits makes a loop that keeps time
    loomOnHit = a >= 0; loomA = loomOnHit ? a : xs[0]; loomB = Math.min(1, Math.max(loomA + minFrac, b > loomA ? b : xs[xs.length - 1]));
  } else {
    if (pinchLocked) { if (replaceBuf) sendLoomUpdate(fresh, replaceBuf); return; } // keep pinched width until all fingers lift!
    const [x, y, pen] = [...map.values()][0];
    // Pressure above neutral closes the window. Light contact keeps normal Y control.
    const squeeze = pen ? Math.max(0, Math.min(1, (pen.pressure - .5) / .4)) : 0;
    const spanFrac = minFrac + Math.pow(y, 1.4) * Math.max(0, maxFrac - minFrac) * (1 - squeeze) ** 2;
    if (pen) showTip(pen.x, pen.y, 'Loop · ' + Math.round(1000 * spanFrac * totalSec) + ' ms', pen.pressure > .5, false, pen.pressure);
    const half = spanFrac / 2;
    loomA = Math.max(0, Math.min(1 - spanFrac, x - half));
    const a = hitNear(loomA, w); loomOnHit = a >= 0 && a + spanFrac <= 1; if (loomOnHit) loomA = a;
    loomB = Math.min(1, loomA + spanFrac);
  }
  sendLoomUpdate(fresh, replaceBuf);
}
const LOOP_SAY = 'Looping. Catch takes what you hear, without a patch. Hold keeps it going hands-free.';
function letGo() {
  pinchLocked = false; if (loomHold) return;
  ui.loomActive = false; send({ t: 'loom', on: false });
  if (loomBuf?.big) $('eSay').textContent = 'Catch takes the loop you just held. Hold brings it back.';
  easeTape(); drawTape(); drawLiveTape(ui.snap);
}
function initLoomEvents() {
  const norm = (c, e) => { const r = c.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.x) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.y) / r.height)),
    e.pointerType === 'pen' ? { x: e.clientX, y: e.clientY, pressure: e.pressure } : null]; };
  // The rolling strip: press and it loops the last 8 seconds under your finger
  const strip = $('liveTape');
  strip.onpointerdown = async e => {
    e.preventDefault(); strip.setPointerCapture(e.pointerId);
    await audio();
    if (!strip.hasPointerCapture(e.pointerId)) return; // lifted while the audio worklet loaded
    const first = tapePtrs.size === 0; if (first) pinchLocked = false;
    tapePtrs.set(e.pointerId, norm(strip, e));
    if (first && (!loomHold || loomBuf?.big)) { loomBuf = null; ui.loomActive = false; send({ t: 'loomSnap', src: 'all' }); return; } // always wait for fresh audio on a new grab
    if (loomBuf) updateLoomFromPtrs(tapePtrs, true);
  };
  strip.onpointermove = e => { if (tapePtrs.has(e.pointerId)) { tapePtrs.set(e.pointerId, norm(strip, e)); updateLoomFromPtrs(tapePtrs, false); } };
  strip.onpointerup = strip.onpointercancel = strip.onlostpointercapture = e => { if (tapePtrs.delete(e.pointerId)) tapePtrs.size ? pinchLocked || updateLoomFromPtrs(tapePtrs, false) : letGo(); };

  // The open tape: a tap picks a bar, a drag, long press, or second finger loops the moment under it
  const big = $('bigTape'); let press = null;
  const startLoop = () => {
    clearTimeout(press?.timer); press = null;
    if (!past30?.ready || !loomPtrs.size) return;
    hush(); pick = -1; loomBuf = { d: past30.d, sr: past30.sr, hits: past30.hits, big: true };
    updateLoomFromPtrs(loomPtrs, true, true); $('eSay').textContent = LOOP_SAY;
  };
  big.onpointerdown = e => {
    if (!past30?.ready || !past30.len) return;
    e.preventDefault(); big.setPointerCapture(e.pointerId); audio();
    const first = loomPtrs.size === 0; if (first) pinchLocked = false;
    loomPtrs.set(e.pointerId, norm(big, e));
    if (first) press = { x: e.clientX, y: e.clientY, timer: setTimeout(startLoop, 220) };
    else if (press) startLoop();
    else updateLoomFromPtrs(loomPtrs, false);
  };
  big.onpointermove = e => {
    if (!loomPtrs.has(e.pointerId)) return;
    loomPtrs.set(e.pointerId, norm(big, e));
    if (press) { if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) startLoop(); }
    else updateLoomFromPtrs(loomPtrs, false);
  };
  big.onpointerup = big.onpointercancel = big.onlostpointercapture = e => {
    const at = loomPtrs.get(e.pointerId); if (!loomPtrs.delete(e.pointerId)) return;
    if (press) { clearTimeout(press.timer); press = null; if (e.type === 'pointerup') pickAt(at[0]); return; }
    loomPtrs.size ? pinchLocked || updateLoomFromPtrs(loomPtrs, false) : letGo();
  };

  $('loomHold').onclick = async () => {
    if (loomHold) { loomHold = false; $('loomHold').setAttribute('aria-pressed', 'false'); if (!loomPtrs.size && !tapePtrs.size) letGo(); return; }
    if (!past30?.ready || !past30.len) return;
    await audio(); if (!past30?.ready) return;
    if (pick < 0 && !loomBuf?.big) { const i = past30.segs.findLastIndex(q => !q.silent); if (i < 0) return; pick = i; pickBeat = 0; }
    if (pick >= 0) { // loop exactly the picked bar
      const c = clipAt(pick); hush(); pick = -1; loomA = c.from / past30.len; loomB = c.to / past30.len; ui.loomActive = false;
      loomBuf = { d: past30.d, sr: past30.sr, hits: past30.hits, big: true };
    }
    loomOnHit = false; loomHold = true; $('loomHold').setAttribute('aria-pressed', 'true'); sendLoomUpdate(true); $('eSay').textContent = LOOP_SAY;
  };
  const setLoomRate = r => {
    loomRate = r;
    for (const k of ['lmRev', 'lmHalf', 'lmNorm', 'lmDbl']) $(k).setAttribute('aria-pressed', +$(k).dataset.r === r);
    syncTapeSpeedBadge();
    if (ui.loomActive) sendLoomUpdate(false);
    else drawTape();
  };
  for (const id of ['lmRev', 'lmHalf', 'lmNorm', 'lmDbl']) $(id).onclick = e => setLoomRate(+e.currentTarget.dataset.r);
  $('tapeSpeed').onclick = () => setLoomRate(1);
}
initLoomEvents();
function openTape() {
  if (ui.rewind || ui.placing) { closeRewind(); return; }
  stopProbe(); closeSlicer(); closeFxBay(); closeDrumMaker(); if (ui.cable) cableNote();
  ui.rewindSrc = ui.live ? ui.capSrc : 'all'; // never blank when Patch is off and drums play!
  ui.rewind = true; $('rewind').hidden = false; $('back').setAttribute('aria-expanded', 'true');
  readTape(); guide();
}
function segBeatLen(q) {
  return q.hand ? (60 / (q.recipe?.st?.bpm || S.bpm) * past30.sr) : ((q.barLen || (q.b - q.a)) / 4);
}
function clipAt(i) {
  const g = past30.segs, joined = (a, b) => g[a] && g[b] && !g[a].hand && !g[b].hand && g[a].b === g[b].a;
  let a = i, b = i; if (ui.capLen === 8) { if (joined(i, i + 1)) b = i + 1; else if (joined(i - 1, i)) a = i - 1; }
  const changed = g[a].changed || g[b].changed || g[a].patch !== g[b].patch;
  let from = g[a].a, to = g[b].b, part = false, recipe = null;
  if (ui.capLen === 1) {
    const beat = segBeatLen(g[a]), bi = Math.max(0, Math.min(3, pickBeat));
    from = Math.floor(Math.min(from + bi * beat, Math.max(from, to - beat)));
    if (to - from > beat) to = Math.floor(from + beat);
    part = from !== g[a].a || to !== g[b].b;
    if (past30.src !== 'all') recipe = (g[a].beatRecs && g[a].beatRecs[bi]) || (part ? null : g[a].recipe);
  } else if (past30.src !== 'all' && g[a].recipe) {
    if (a === b) recipe = g[a].recipe;
    else {
      const r0 = g[a].recipe, shift = g[b].a - g[a].a, evs = [...(r0.evs || [])];
      if (g[b].patch !== g[a].patch) evs.push({ at: shift, t: 'patch', patch: g[b].patch });
      if (g[b].recipe?.evs) for (const ev of g[b].recipe.evs) evs.push({ ...ev, at: ev.at + shift });
      recipe = { ...r0, len: to - from, evs };
    }
  }
  return { a, b, from, to, hand: g[a].hand, short: !part && (g[a].short || g[b].short), patch: recipe ? JSON.stringify(recipe.patch) : g[a].patch, changed, recipe };
}
const loudest = (d, a, b) => { let m = 0; for (let i = a; i < b; i += 4) m = Math.max(m, Math.abs(d[i])); return m; };
function showEarlier() { // the tape has arrived: rule it off in bars
  const r = past30; if (!ui.rewind || !r) return;
  r.ready = true; pick = -1; r.hits = Cuts.hits(r.d, r.sr);
  $('eBars').replaceChildren(...r.segs.map((q, i) => {
    q.silent = loudest(r.d, q.a, q.b) < .003;
    const back = Math.round((r.len - q.a) / r.sr), wide = (q.b - q.a) / r.len * 100;
    const b = el('button', { disabled: q.silent, onclick: () => choose(i) }, el('span', { textContent: back + 's' }));
    b.style.left = q.a / r.len * 100 + '%'; b.style.width = wide + '%';
    b.setAttribute('aria-label', `${q.hand ? 'Played by hand' : q.short ? 'Unfinished bar' : 'Bar'}, ${back} seconds back${q.silent ? ', silent' : ''}`); return b; }));
  const hasAudio = r.segs.some(q => !q.silent);
  $('eSay').textContent = hasAudio ? 'Tap a bar to hear it. Drag to loop any moment, and drag up or pinch for a shorter loop.'
    : ui.playing ? 'Recording first bar… tap Refresh in a moment.'
    : ui.rewindSrc === 'all' ? 'Nothing here yet. Press Play loop or hold a key first.' : 'The patch has not made a sound here yet. Press Play loop, or switch to Everything.';
  if (!hasAudio && ui.playing && !ui.tapeAutoRef) {
    ui.tapeAutoRef = setTimeout(() => { ui.tapeAutoRef = 0; if (ui.rewind && ui.playing) readTape(); }, 1200);
  }
  drawTape(); renderCatch();
}
function markBars() {
  const c = past30?.ready && pick >= 0 ? clipAt(pick) : null;
  [...$('eBars').children].forEach((b, i) => b.setAttribute('aria-pressed', !!c && i >= c.a && i <= c.b));
}
function syncTapeBtns() {
  for (const [id, n] of [['eB', 1], ['e1', 4], ['e2', 8]]) $(id).setAttribute('aria-pressed', ui.capLen === n);
  $('ePatch').setAttribute('aria-pressed', ui.rewindSrc === 'patch'); $('eAll').setAttribute('aria-pressed', ui.rewindSrc === 'all');
}
function pickAt(x) {
  const at = Math.min(past30.len - 1, Math.max(0, x * past30.len)), i = past30.segs.findIndex(q => at >= q.a && at < q.b);
  if (i < 0 || past30.segs[i].silent) { $('eSay').textContent = 'That part of the tape is silent.'; return; }
  const q = past30.segs[i], bi = Math.max(0, Math.min(3, Math.floor((at - q.a) / segBeatLen(q))));
  choose(i, bi);
}
function choose(i, beat = 0) { // the latest gesture wins: picking a bar lets go of any loop
  if (ui.loomActive || loomHold || loomBuf?.big) { stopLoom(); if (loomBuf?.big) loomBuf = null; }
  dropTape(); hush(); pick = i; pickBeat = beat;
  const c = clipAt(i), r = past30, d = SongEngine.clip(r.d.slice(c.from, c.to), r.sr, c.hand);
  if (!d) { pick = -1; $('eSay').textContent = 'That part of the tape is silent.'; }
  else {
    const b = ctx.createBuffer(1, d.length, r.sr); b.copyToChannel(d, 0);
    const src = ctx.createBufferSource(); src.buffer = b; src.connect(ctx.destination);
    if (speaker) speaker.gain.setTargetAtTime(.25, ctx.currentTime, .02);
    src.onended = () => { if (preview === src) { preview = null; if (speaker) speaker.gain.setTargetAtTime(1, ctx.currentTime, .04); drawTape(); } };
    preview = src; src.t0 = ctx.currentTime; src.start();
    $('eSay').textContent = r.src === 'all' ? 'This is the full mix, so it keeps no patch. Catch puts it on a pad.' : c.changed ? 'The patch moved during this bar. Catch keeps the settings from its start.' : 'Catch puts this on a pad, with its patch.';
  }
  drawTape(); renderCatch();
}
function renderPlaceBar() {
  const pl = ui.placing; if (!pl) { $('placeBar').hidden = true; return; }
  $('placeBar').hidden = false;
  const msg = pl.confirmIdx >= 0
    ? `Pad ${pl.confirmIdx + 1} holds "${S.pads[pl.confirmIdx]?.name}". Tap Pad ${pl.confirmIdx + 1} again to replace it.`
    : 'All eight pads are full. Tap the pad you want to replace.';
  $('placeBar').replaceChildren(el('span', { textContent: msg }), btn('Cancel', cancelPlacement));
}
$('back').onclick = openTape; $('eClose').onclick = closeRewind; $('eRefresh').onclick = readTape;
$('eB').onclick = $('e1').onclick = $('e2').onclick = e => {
  ui.capLen = e.currentTarget.id === 'eB' ? 1 : e.currentTarget.id === 'e2' ? 8 : 4;
  syncTapeBtns(); pads();
  if (past30?.ready && pick >= 0) choose(pick, pickBeat);
};
$('ePatch').onclick = $('eAll').onclick = e => {
  const next = e.currentTarget.id === 'eAll' ? 'all' : 'patch'; if (next === ui.rewindSrc) return;
  ui.rewindSrc = ui.capSrc = next; pads(); readTape();
};
addEventListener('resize', () => { if (ui.fxOpen) fitFxBay(); if (ui.rewind) drawTape(); if (sl) { $('slicer').classList.remove('cover'); renderSlicer(); } });

/* ---------- drawing the patch ---------- */
const jacks = {}, scopes = [], outs = [], mdots = {};
// These live on a playable screen, so they show as numbers instead of sliders. Drag a number to change only that value.
const ON_SCREEN = new Set(['envA', 'envD', 'envS', 'envR', 'filtCut', 'filtRes', 'fxTime', 'fxFeed', 'fmRatio', 'fmAmt', 'fmFall', 'fmTail']);
function showParam(d, r, o) {
  const v = S.patch.p[d[0]] ?? FM[d[0]] ?? 0, t = d[5](v);
  r.value = toPos(d, v); o.textContent = t; r.setAttribute('aria-valuetext', t);
}
function scrubNumber(box, r) { // 200 px sideways covers the whole range; arrow keys step 1% (Shift = fine)
  let from = null;
  box.onpointerdown = e => { if (e.button > 0 || document.body.classList.contains('hidevals')) return; e.preventDefault(); r.focus({ preventScroll: true }); box.setPointerCapture(e.pointerId); from = { x: e.clientX, v: +r.value, moved: false }; audio(); };
  box.onpointermove = e => { if (!from) return; const dx = e.clientX - from.x; if (!from.moved && Math.abs(dx) < 3) return; from.moved = true; r.value = Math.max(0, Math.min(1000, from.v + dx * 5)); r.oninput(); };
  box.onpointerup = box.onpointercancel = () => { if (!from) return; const m = from.moved; from = null; if (m) r.onchange(); };
  r.onkeydown = e => {
    if (document.body.classList.contains('hidevals')) return;
    const dir = (e.key === 'ArrowRight' || e.key === 'ArrowUp') ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowDown') ? -1 : e.key === 'PageUp' ? 5 : e.key === 'PageDown' ? -5 : 0;
    if (!dir) return;
    e.preventDefault(); audio();
    r.value = Math.max(0, Math.min(1000, +r.value + dir * (e.shiftKey ? 1 : 10)));
    r.oninput(); r.onchange();
  };
}
const MOD_MAP = { oscTune: 'osc.mod', ampLevel: 'amp.mod', lfoRate: 'lfo.rate' };
const toPos = ([, , lo, hi, log], v) => log ? Math.log(v / lo) / Math.log(hi / lo) * 1000 : (v - lo) / (hi - lo) * 1000;
const nearRatio = v => { const n = Math.round(v * 2) / 2; return Math.abs(v / n - 1) < .012 ? n : +v.toFixed(2); }; // whole and half ratios are the in-tune ones, so they are easy to land on
const toVal = ([, , lo, hi, log], x) => log ? lo * Math.pow(hi / lo, x / 1000) : lo + (hi - lo) * x / 1000;
function bindPadTo(kind, idx) {
  const p = S.pads[idx]; if (!p || !smp[p.sid]) { note('Select a pad with a sound first.'); return; }
  if (ui.editingAnc && wouldCycle(ui.editingAnc.aid, aidOf(p))) {
    note(`Can't use "${p.name}" while editing "${ui.editingAnc.name}" — that would loop its ancestry.`);
    return;
  }
  const snap = { sid: p.sid, aid: aidOf(p), name: p.name, start: p.start, end: p.end, semi: p.semi, rev: p.rev };
  if (kind === 'osc') {
    S.patch.p.oscSrc = snap; S.patch.p.oscWave = 5;
    logTapeEvent('wave', 'Pad');
    sync('patch'); if (!ui.ch) commit(); controls(); view('patch');
    flash('m-osc'); say(`"${p.name}" is now the Oscillator wave.`);
  } else {
    S.patch.p.lfoSrc = snap; S.patch.p.lfoShape = 4;
    logTapeEvent('wave', 'Pad');
    if (!S.patch.cables.some(c => c.startsWith('lfo.out>'))) {
      S.patch.cables.push('lfo.out>filter.mod');
      logTapeEvent('cable', 'Cable');
    }
    sync('patch'); if (!ui.ch) commit(); controls(); wires(); view('patch');
    flash('m-lfo'); say(`"${p.name}" is now the LFO shape.`);
  }
  checkChallenge();
}
const fxPatched = () => S.patch.cables.some(c => c.endsWith('>fx.in')) && S.patch.cables.some(c => c.startsWith('fx.out>'));
function toggleSpaceInsert() {
  logTapeEvent('cable', 'Cable');
  const cs = S.patch.cables;
  if (!fxPatched()) {
    const toOut = cs.find(c => c.endsWith('>out.in') && !c.startsWith('fx.out>'));
    const src = toOut ? toOut.split('>')[0] : 'amp.out';
    S.patch.cables = cs.filter(c => c !== toOut && !c.endsWith('>fx.in') && !c.startsWith('fx.out>'));
    S.patch.cables.push(src + '>fx.in', 'fx.out>out.in');
    sync('patch'); if (!ui.ch) commit(); controls(); wires(); checkChallenge();
    flash('m-fx'); say('Inserted Space into the audio path.');
  } else {
    const intos = cs.filter(c => c.endsWith('>fx.in')).map(c => c.split('>')[0]);
    const outOf = cs.find(c => c.startsWith('fx.out>'));
    const dst = outOf ? outOf.split('>')[1] : 'out.in';
    S.patch.cables = cs.filter(c => !c.endsWith('>fx.in') && !c.startsWith('fx.out>'));
    for (const src of (intos.length ? intos : ['amp.out'])) {
      if (src !== dst && !S.patch.cables.includes(src + '>' + dst)) S.patch.cables.push(src + '>' + dst);
    }
    sync('patch'); if (!ui.ch) commit(); controls(); wires(); checkChallenge();
    say('Bypassed Space.');
  }
}
function syncSpaceState() {
  const on = fxPatched(), mod = $('m-fx'), b = $('fxInsert');
  if (mod) mod.classList.toggle('bypassed', !on);
  if (b) { b.textContent = on ? 'Bypass' : '+ Insert'; b.setAttribute('aria-pressed', on); b.title = on ? 'Remove Space from the audio path (1 Undo)' : 'Insert Space into the audio path (1 Undo)'; }
}
let trackDiagramMod, mareyMod, activeTrace, tracePointer, traceTimer;
const tapeKnobLabels = { osc: 'Osc', env: 'Env' };

function fallbackSignalTrace(root, cables) {
  const edges = cables.map(c => [c, ...c.split('>').map(port => port.split('.')[0])]);
  const traced = new Set();
  function walk(from, to) {
    const seen = new Set([root]), queue = [root];
    for (const mod of queue) {
      for (const edge of edges) {
        if (edge[from] !== mod) continue;
        traced.add(edge[0]);
        if (!seen.has(edge[to])) { seen.add(edge[to]); queue.push(edge[to]); }
      }
    }
    return queue.slice(1);
  }
  const upstream = walk(2, 1), downstream = walk(1, 2);
  const modules = [...new Set([root, ...upstream, ...downstream])];
  const name = MODS.find(m => m.id === root).name;
  return { root, modules, upstream, downstream, cables: [...traced], summary: `${name} · ${traced.size} ${traced.size === 1 ? 'cable' : 'cables'}` };
}
function renderTraceWires() {
  const svg = $('wires'), cables = new Set(activeTrace?.cables);
  svg.classList.toggle('tracing', !!activeTrace);
  svg.querySelectorAll('[data-c], [data-trace-c]').forEach(p => {
    const on = cables.has(p.dataset.c ?? p.dataset.traceC);
    p.classList.toggle('trace-on', on);
    p.classList.toggle('trace-dim', !!activeTrace && !on);
  });
}
// Only label direct neighbours. A graph can fan out or feed back into itself.
function showTraceStops(root, cables) {
  const strip = $('railTrace');
  strip.hidden = !root;
  if (!root) return;
  const name = id => MODS.find(m => m.id === id)?.name || id;
  const from = new Set(), to = new Set();
  for (const wire of cables) {
    const [a, b] = wire.split('>').map(port => port.split('.')[0]);
    if (a === root) to.add(name(b));
    if (b === root) from.add(name(a));
  }
  strip.replaceChildren(from.size ? [...from].join(' + ') + ' → ' : '',
    el('strong', { textContent: name(root) }),
    to.size ? ' → ' + [...to].join(' + ') : '');
  strip.title = strip.textContent;
}
function traceModule(root) {
  if (root != null && !MODS.some(m => m.id === root)) return;
  clearTimeout(traceTimer);
  if (root == null) tracePointer = null;
  if (root == null && !activeTrace) return;
  activeTrace = root == null ? null : (trackDiagramMod?.computeSignalTrace || fallbackSignalTrace)(root, heardCables());
  $('mods').classList.toggle('tracing', !!activeTrace);
  for (const { id } of MODS) {
    const on = activeTrace?.modules.includes(id) ?? false;
    $('m-' + id).classList.toggle('trace-on', on);
    $('m-' + id).classList.toggle('trace-dim', !!activeTrace && !on);
  }
  renderTraceWires();
  showTraceStops(root, activeTrace?.cables);
  $('patchBay').firstElementChild.textContent = activeTrace ? `TRACE · ${activeTrace.summary}` : 'Patch bay';
  if (activeTrace) say(`Tracing ${activeTrace.summary}`);
  pushStage(true);
}
let traceX = 0, traceY = 0;
function startTraceHold(e) {
  if (e.button !== 0 || tracePointer != null || e.target.closest('button, select, input, .seq-tools, .fx-btn, .srcbadge')) return;
  const id = e.currentTarget.closest('.mod').id.slice(2);
  tracePointer = e.pointerId; traceX = e.clientX; traceY = e.clientY;
  if (e.shiftKey) traceModule(id);
  else traceTimer = setTimeout(() => traceModule(id), 180);
}
function moveTraceHold(e) {
  if (tracePointer === e.pointerId && !activeTrace && Math.hypot(e.clientX - traceX, e.clientY - traceY) >= 8) {
    clearTimeout(traceTimer); tracePointer = null;
  }
}
function endTraceHold(e) {
  if (tracePointer === e.pointerId) { clearTimeout(traceTimer); traceModule(null); }
}
addEventListener('pointermove', moveTraceHold, true);
addEventListener('pointerup', endTraceHold, true);
addEventListener('pointercancel', endTraceHold, true);
addEventListener('blur', () => traceModule(null));
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || (!activeTrace && tracePointer == null)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  traceModule(null);
}, true);

function buildMods() {
  const rowTop = el('div', { id: 'rowTop' }), bay = el('div', { id: 'patchBay' }, el('span', { textContent: 'Patch bay' })), rowBot = el('div', { id: 'rowBot' });
  const wireModeBtn = el('button', {
    id: 'wireModeBtn', type: 'button', textContent: 'Track',
    title: 'Switch between draping patch cables and 45° railway track schematic',
    onclick: () => {
      const track = ui.wireMode !== 'track';
      ui.wireMode = track ? 'track' : 'cables';
      $('mods').classList.toggle('track-mode', track);
      wireModeBtn.setAttribute('aria-pressed', String(track));
      wires();
    },
  });
  wireModeBtn.setAttribute('aria-pressed', 'false');
  bay.append(wireModeBtn);
  $('mods').append(rowTop, bay, rowBot);
  for (const m of MODS) {
    const badge = (m.id === 'osc' || m.id === 'lfo') ? el('span', { className: 'srcbadge', id: 'src-' + m.id })
      : m.id === 'fx' ? el('button', { className: 'fx-btn', id: 'fxInsert', textContent: '+ Insert', onclick: toggleSpaceInsert })
      : m.id === 'seq' ? el('span', { className: 'seq-tools' },
          el('button', { id: 'seqMode', type: 'button', textContent: 'Accent', title: 'Edit step Accent strength (0–100%) for the Sequencer Accent output', onclick: () => { ui.seqMode = ui.seqMode === 'acc' ? 'pitch' : 'acc'; controls(); say(ui.seqMode === 'acc' ? 'Sequencer sliders set step Accent strength.' : 'Sequencer sliders set step Pitch.'); } }),
          el('select', { id: 'scaleSel', title: 'Which five notes the Sequencer and keys use', onchange: e => setScale(+e.target.value) }, ...SCALE_NAMES.map((n, v) => el('option', { textContent: n, value: v })))
        ) : null;
    if (m.id === 'seq') { badge.querySelector('#scaleSel').setAttribute('aria-label', 'Scale'); badge.querySelector('#seqMode').setAttribute('aria-pressed', 'false'); }
    const h3 = badge ? el('h3', {}, m.name, badge) : el('h3', { textContent: m.name });
    h3.onpointerdown = startTraceHold;
    const box = el('div', { className: `mod ${m.role} ${m.up ? 'up' : 'down'}${m.strip ? ' strip' : ''}`, id: 'm-' + m.id }, el('div', {}, h3, el('p', { textContent: m.say })));
    if (m.id === 'seq') { const st = el('div', { className: 'steps', id: 'steps' });
      for (let i = 0; i < 8; i++) { const r = el('input', { type: 'range', min: 0, max: 10, id: 'n' + i }); r.setAttribute('aria-label', `Note ${i + 1}`);
        const b = el('button', { id: 'g' + i });
        r.oninput = () => {
          if (ui.seqMode === 'acc') {
            const v = Math.max(0, Math.min(1, Math.round(+r.value) / 100));
            if (!Array.isArray(S.patch.p.acc) || S.patch.p.acc.length !== 8) S.patch.p.acc = Array(8).fill(1);
            S.patch.p.acc[i] = v;
            if (S.patch.p.acc.every(x => x === 1)) delete S.patch.p.acc;
            b.textContent = Math.round(v * 100) + '%';
            r.setAttribute('aria-valuetext', b.textContent);
          } else {
            S.patch.p.notes[i] = +r.value;
            b.textContent = noteName(+r.value);
            r.setAttribute('aria-valuetext', b.textContent);
          }
          sync('patch'); triggerCause('seq'); checkChallenge();
        }; r.onchange = commit;
        b.onclick = () => { S.patch.p.on ^= 1 << i; sync('patch'); commit(); controls(); triggerCause('seq'); checkChallenge(); }; st.append(el('div', {}, r, b)); }
      box.append(st); }
    if (m.scope) {
      const c = el('canvas', { height: 42 });
      const idx = m.scope === 'mix' ? OUTS.length : OUTS.indexOf(m.scope);
      if (m.id === 'filter') { c.setAttribute('aria-label', 'Filter XY screen. Drag sideways for Cutoff, up and down for Peak.'); attachFilterXY(c); }
      else if (m.id === 'env') { c.setAttribute('aria-label', 'Envelope ADSR screen. Drag Attack, Decay/Sustain, or Release points.'); attachEnvADSR(c); }
      else if (m.id === 'fx') { c.setAttribute('aria-label', 'Space FX XY screen. Drag sideways for Time/Size/Tone, up and down for Repeat/Decay/Drive.'); attachFxXY(c); }
      else c.setAttribute('aria-hidden', 'true');
      scopes.push([c, idx]); box.append(c);
    }
    if (m.pick) { const [k, names] = m.pick, w = el('div', { className: 'waves' }); names.forEach((n, i) => { const b = el('button', { title: n === 'FM' ? 'FM: a second sine bends the first one, for bells, keys and reeds' : n === 'Pad' ? (k === 'oscWave' ? 'Use selected pad as Oscillator wave' : 'Use selected pad’s rhythm as LFO shape') : n }); b.setAttribute('aria-label', n); if (ICON[n]) b.innerHTML = `<svg viewBox="0 0 24 16"><path d="${ICON[n]}"/></svg>`; else b.textContent = n; b.dataset.k = k; b.dataset.i = i;
      b.onclick = () => {
        if (k === 'oscWave' && i === 5) {
          if (!S.patch.p.oscSrc || !smp[S.patch.p.oscSrc.sid]) { const idx = S.pads[ui.pad] ? ui.pad : S.pads.findIndex(Boolean); if (idx < 0) return note('Catch a sound to a pad first.'); bindPadTo('osc', idx); return; }
        }
        if (k === 'lfoShape' && i === 4) {
          if (!S.patch.p.lfoSrc || !smp[S.patch.p.lfoSrc.sid]) { const idx = S.pads[ui.pad] ? ui.pad : S.pads.findIndex(Boolean); if (idx < 0) return note('Catch a sound to a pad first.'); bindPadTo('lfo', idx); return; }
        }
        if (S.patch.p[k] !== i) {
          const wave = k === 'oscWave' || k === 'lfoShape';
          logTapeEvent(wave ? 'wave' : 'knob', wave ? n : m.name);
        }
        S.patch.p[k] = i; sync('patch'); if (!ui.ch) commit(); controls(); triggerCause(m.id); checkChallenge();
      }; w.append(b); }); box.append(w); }
    if (m.strip && m.params) {
      const vb = el('div', { className: 'vbody' });
      for (const d of m.params) {
        const o = el('output'), r = el('input', { type: 'range', min: 0, max: 1000, id: 'p-' + d[0] });
        r.setAttribute('aria-label', m.name + ' ' + d[1]);
        r.oninput = () => { logTapeEvent('knob', m.name); S.patch.p[d[0]] = toVal(d, r.value); if (wildCable?.p && d[0] in wildCable.p) delete wildCable.p[d[0]]; o.textContent = d[5](S.patch.p[d[0]]); sync('patch'); triggerCause(m.id); checkChallenge(); };
        r.onchange = () => { if (!ui.ch) commit(); };
        const wrap = el('span', { className: 'vsl' }, r);
        if (MOD_MAP[d[0]]) { const dot = el('i', { className: 'mdot', hidden: true }); wrap.append(dot); mdots[d[0]] = [dot, d, MOD_MAP[d[0]]]; }
        vb.append(el('label', { className: 'vp' }, o, wrap, el('span', { textContent: d[1] })));
        outs.push([d, r, o]);
      }
      if (m.meter) {
        const mc = el('canvas', { id: 'outMeter' }); mc.setAttribute('aria-hidden', 'true');
        vb.append(mc);
      }
      box.append(vb);
    } else for (const list of [m.params, m.more]) if (list) { const w = el('div', { className: 'params' });
      if (list === m.more) { w.id = 'fmKnobs'; w.hidden = true; }
      if (list.some(d => ON_SCREEN.has(d[0])) || list.length >= 3) w.classList.add('compact');
      for (const d of list) { const num = ON_SCREEN.has(d[0]), o = el('output'), r = el('input', { type: 'range', min: 0, max: 1000, step: 1, id: 'p-' + d[0] });
        if (num) r.setAttribute('aria-label', m.name + ' ' + d[1]);
        r.oninput = () => {
          const val = d[0] === 'oscTune' ? Math.round(toVal(d, r.value)) : d[0] === 'fmRatio' ? nearRatio(toVal(d, r.value)) : toVal(d, r.value);
          if ((S.patch.p[d[0]] ?? FM[d[0]] ?? 0) !== val) logTapeEvent('knob', d[0] === 'oscNoise' ? 'Noise' : tapeKnobLabels[m.id] || m.name);
          if (d[0] === 'oscNoise' && val <= 0) delete S.patch.p.oscNoise;
          else S.patch.p[d[0]] = val;
          if (wildCable?.p && d[0] in wildCable.p) delete wildCable.p[d[0]];
          const t = d[5](val); o.textContent = t; r.setAttribute('aria-valuetext', t); ui.dirty = 1; sync('patch'); triggerCause(m.id); if (d[0] === 'envD' || d[0] === 'envS') did('shape'); checkChallenge();
        };
        r.onchange = () => { if (!ui.ch) commit(); };
        if (num) {
          const box = el('label', { className: 'num', title: 'Drag sideways to change only this, or click and use the arrow keys' }, el('span', { id: 'lbl-' + d[0], textContent: d[1] === 'Amount' ? 'Amt' : d[1] }), o, r);
          scrubNumber(box, r); w.append(box); outs.push([d, r, o]); continue;
        }
        const wrap = el('span', { className: 'sl' }, r);
        if (MOD_MAP[d[0]]) { const dot = el('i', { className: 'mdot', hidden: true }); wrap.append(dot); mdots[d[0]] = [dot, d, MOD_MAP[d[0]]]; }
        const lbl = el('span', { id: 'lbl-' + d[0], textContent: d[1] });
        w.append(el('label', { className: 'p' }, el('span', {}, lbl, o), wrap)); outs.push([d, r, o]); }
      box.append(w); }
    const js = el('div', { className: 'jacks' });
    for (const dir of ['ins', 'outs']) for (const k in m[dir] || {}) { const id = m.id + '.' + k, b = el('button', { className: 'jack' }, el('i'), m[dir][k]); b.dataset.d = dir.slice(0, -1); b.dataset.j = id; b.setAttribute('aria-label', `${portName(id)}, ${dir === 'ins' ? 'input' : 'output'}`); jacks[id] = b; js.append(b); }
    if (m.up) box.append(js); else box.prepend(js);
    (m.up ? rowTop : rowBot).append(box);
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'wires';
  const pop = el('div', { id: 'cablePop', hidden: true, role: 'region' }); pop.setAttribute('aria-label', 'Selected cable');
  const wildBtn = el('button', { id: 'wildBtn', type: 'button', textContent: '+ Try a cable', title: 'Preview a surprise modulation cable without changing Undo', onclick: tryWildCable });
  const wildPop = el('div', { id: 'wildPop', hidden: true, role: 'region' }); wildPop.setAttribute('aria-label', 'Trial cable');
  const wireLive = el('canvas', { id: 'wireLive' }); wireLive.setAttribute('aria-hidden', 'true');
  $('mods').append(svg, wireLive, pop, wildBtn, wildPop);
}
let scaleTold = false;
function setScale(v) {
  if (v) S.patch.p.scale = v; else delete S.patch.p.scale;
  sync('patch'); commit(); controls(); checkChallenge();
  if (!scaleTold && !ui.ch && !ui.editingAnc && S.pads.some(p => SongEngine.follows(p) && (p.patch.p.scale || 0) !== v)) {
    scaleTold = true; note('Caught pads keep their old scale. To change one, open its patch, pick the scale, then press Update pad or Ripple.');
  } else say(`${SCALE_NAMES[v]} scale: ${[0, 1, 2, 3, 4].map(noteName).join(', ')}.`);
}
const FX_LABELS = [['Time', 'Repeat'], ['Size', 'Decay'], ['Tone', 'Drive']];
function controls() {
  const p = S.patch.p;
  if (p.fxMode == null) p.fxMode = 0; if (p.fxTime == null) p.fxTime = .28; if (p.fxFeed == null) p.fxFeed = .45; if (p.fxMix == null) p.fxMix = .45;
  if (p.oscWave === 6) for (const k in FM) p[k] ??= FM[k];
  $('fmKnobs').hidden = p.oscWave !== 6; $('m-osc').classList.toggle('fm', p.oscWave === 6);
  for (const [d, r, o] of outs) showParam(d, r, o);
  const fl = FX_LABELS[p.fxMode || 0] || FX_LABELS[0];
  if ($('lbl-fxTime')) $('lbl-fxTime').textContent = fl[0];
  if ($('lbl-fxFeed')) $('lbl-fxFeed').textContent = fl[1];
  if ($('p-fxTime')) $('p-fxTime').setAttribute('aria-label', 'Space ' + fl[0]);
  if ($('p-fxFeed')) $('p-fxFeed').setAttribute('aria-label', 'Space ' + fl[1]);
  document.querySelectorAll('.waves button').forEach(b => b.setAttribute('aria-pressed', p[b.dataset.k] === +b.dataset.i));
  $('src-osc').textContent = p.oscWave === 5 && p.oscSrc ? p.oscSrc.name || 'Pad' : '';
  $('src-lfo').textContent = p.lfoShape === 4 && p.lfoSrc ? p.lfoSrc.name || 'Pad' : '';
  syncSpaceState();
  $('scaleSel').value = p.scale || 0; labelKeys();
  const accMode = ui.seqMode === 'acc';
  $('m-seq')?.classList.toggle('acc-mode', accMode);
  $('seqMode')?.setAttribute('aria-pressed', String(accMode));
  for (let i = 0; i < 8; i++) {
    const r = $('n' + i), b = $('g' + i);
    if (accMode) {
      const av = Math.round((Number.isFinite(p.acc?.[i]) ? p.acc[i] : 1) * 100);
      r.min = 0; r.max = 100; r.step = 5; r.value = av;
      r.setAttribute('aria-label', `Accent ${i + 1}`);
      b.textContent = av + '%';
      r.setAttribute('aria-valuetext', av + '%');
    } else {
      r.min = 0; r.max = 10; r.step = 1; r.value = p.notes[i];
      r.setAttribute('aria-label', `Note ${i + 1}`);
      b.textContent = noteName(p.notes[i]);
      r.setAttribute('aria-valuetext', b.textContent);
    }
    const on = !!(p.on >> i & 1);
    b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-label', `Step ${i + 1}, ${on ? 'on' : 'off'}`);
  }
}
let flows = [], laneMap = new Map(), cableMainMap = new Map(), pulseGroup = null, pulsePool = [];
const cablePulses = [], causeStamp = {};
const vis = { vitality: 0, warmth: 0.52, edge: 0.22, space: 0.12, motion: 0.2, bass: 0, bright: 0, wasAlive: false, lastKey: '', envPeak: 0, envPhase: 0 };

function lerpRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [Math.round(a[0] + (b[0] - a[0]) * k), Math.round(a[1] + (b[1] - a[1]) * k), Math.round(a[2] + (b[2] - a[2]) * k)];
}
const rgbStr = (c, a = 1) => a >= 0.999 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

// Derive cohesive, gallery-grade acoustic palette from real sound/patch physics (never gratuitous neon)
function voicePalette(w = vis.warmth, e = vis.edge, sp = vis.space) {
  // Warm sub/organic: terracotta & amber ember | Balanced: signature coral & gold | Metallic/brittle: mineral cyan & silver-ice
  const coldMain = [76, 198, 222], midMain = [255, 110, 80], warmMain = [235, 118, 54];
  const coldHi = [214, 242, 255], midHi = [244, 200, 59], warmHi = [247, 198, 106];
  const coldScr = [18, 26, 34], midScr = [30, 26, 34], warmScr = [33, 24, 22];
  const coldBg = [10, 17, 24], midBg = [17, 13, 23], warmBg = [20, 14, 12];
  const mBase = w < 0.5 ? lerpRgb(coldMain, midMain, w * 2) : lerpRgb(midMain, warmMain, (w - 0.5) * 2);
  const hiBase = w < 0.5 ? lerpRgb(coldHi, midHi, w * 2) : lerpRgb(midHi, warmHi, (w - 0.5) * 2);
  const scrBase = w < 0.5 ? lerpRgb(coldScr, midScr, w * 2) : lerpRgb(midScr, warmScr, (w - 0.5) * 2);
  const bgBase = w < 0.5 ? lerpRgb(coldBg, midBg, w * 2) : lerpRgb(midBg, warmBg, (w - 0.5) * 2);
  // High edge shifts highlights crisper toward silver-ice; high space deepens ground toward indigo-plum
  const main = lerpRgb(mBase, [118, 212, 232], Math.max(0, (e - 0.55) * 0.65));
  const hi = lerpRgb(hiBase, [236, 246, 255], Math.max(0, (e - 0.5) * 0.7));
  const scr = lerpRgb(scrBase, [24, 20, 38], sp * 0.48);
  const bg = lerpRgb(bgBase, [18, 14, 30], sp * 0.55);
  return {
    mainRgb: main, hiRgb: hi, scrRgb: scr, bgRgb: bg,
    main: rgbStr(main), hi: rgbStr(hi), screen: rgbStr(scr), bg: rgbStr(bg),
    tint: rgbStr(main, 0.085), glow: rgbStr(main, 0.24)
  };
}
function computePatchPhysics(pObj = S.patch) {
  const p = pObj.p, cs = pObj.cables || [];
  const waveWarm = [0.92, 0.78, 0.44, 0.24, 0.08, 0.52, 0.8 - 0.6 * (p.fmAmt ?? FM.fmAmt)][p.oscWave || 0] ?? 0.5;
  const waveEdge = [0.06, 0.16, 0.52, 0.74, 0.92, 0.42, 0.1 + 0.7 * (p.fmAmt ?? FM.fmAmt)][p.oscWave || 0] ?? 0.3;
  const cutNorm = Math.max(0, Math.min(1, Math.log(Math.max(40, p.filtCut || 600) / 40) / Math.log(14000 / 40)));
  const modeWarm = [0.22, -0.06, -0.34][p.filtMode || 0] || 0;
  const tuneWarm = Math.max(-0.22, Math.min(0.24, -(p.oscTune || 0) / 56));
  const res = Math.max(0, Math.min(1, p.filtRes || 0));
  const fxOn = cs.some(c => c.endsWith('>fx.in'));
  const grit = fxOn && p.fxMode === 2 ? (p.fxFeed ?? .45) * (p.fxMix ?? .45) : 0;
  const spaceAmt = fxOn && p.fxMode !== 2 ? ((p.fxMix ?? .45) * 0.65 + (p.fxFeed ?? .45) * 0.35) : Math.min(0.32, (p.envR || 0.25) / 5);
  const lfoWired = cs.some(c => c.startsWith('lfo.out>'));
  const motionAmt = lfoWired ? Math.min(1, 0.25 + (Math.log(Math.max(0.1, p.lfoRate || 2) / 0.1) / Math.log(300)) * 0.55 + Math.max(p.filtMod || 0, p.oscMod || 0) * 0.35) : 0.08;
  const warmth = Math.max(0, Math.min(1, waveWarm * 0.42 + (1 - cutNorm) * 0.36 + (1 - res) * 0.14 + modeWarm + tuneWarm - grit * 0.35));
  const edge = Math.max(0, Math.min(1, waveEdge * 0.34 + res * 0.38 + cutNorm * 0.16 + grit * 0.45 + (p.filtMode === 2 ? 0.16 : 0)));
  return { warmth, edge, space: Math.max(0, Math.min(1, spaceAmt)), motion: motionAmt };
}
function wakeMod(modId, col) {
  if (calm || ui.ear) return;
  const box = $('m-' + modId); if (!box) return;
  box.style.setProperty('--wake-col', col || voicePalette().main);
  box.classList.remove('woke'); void box.offsetWidth; box.classList.add('woke');
  clearTimeout(box._wt); box._wt = setTimeout(() => box.classList.remove('woke'), 440);
}
function pushCablePulse(cable, col, delay = 0, dur = 420) {
  if (calm || ui.ear || !cableMainMap.has(cable)) return;
  cablePulses.push({ cable, t0: performance.now() + delay, dur, col: col || COL.sound });
  if (cablePulses.length > 36) cablePulses.shift();
}
function triggerCause(modId, force = false) {
  if (calm || ui.ear) return;
  const now = performance.now();
  if (!force && now - (causeStamp[modId] || 0) < 115) return;
  causeStamp[modId] = now;
  const hop1 = heardCables().filter(c => c.startsWith(modId + '.'));
  const seenMod = new Set([modId]);
  for (const c of hop1) {
    const [a, b] = c.split('>'), dest = b.split('.')[0], col = COL[modOf(a).role];
    pushCablePulse(c, col, 0, 390);
    setTimeout(() => wakeMod(dest, col), 180);
    if (!seenMod.has(dest)) {
      seenMod.add(dest);
      for (const c2 of heardCables().filter(x => x.startsWith(dest + '.'))) {
        const [a2, b2] = c2.split('>'), d2 = b2.split('.')[0], col2 = COL[modOf(a2).role];
        pushCablePulse(c2, col2, 120, 380);
        setTimeout(() => wakeMod(d2, col2), 290);
      }
    }
  }
}
function fireElectricWake() {
  if (calm || ui.ear) return;
  S.patch.cables.forEach((c, idx) => {
    const [a, b] = c.split('>'), col = COL[modOf(a).role];
    pushCablePulse(c, col, idx * 42, 460);
    setTimeout(() => wakeMod(b.split('.')[0], col), idx * 42 + 180);
  });
}
function audiblePadPhysics(snap, wholeSong = false) {
  const inSong = wholeSong || (snap && snap.mode === 'song') || (ui.view === 'perform' && ui.perfMode === 'song');
  const activeRows = Array(8).fill(0);
  if (inSong && S.song.length) {
    const blocks = wholeSong ? S.song : [S.song[snap?.block ?? 0] || S.song[0]];
    for (const b of blocks) {
      const pat = S.pats[b.pat] || [];
      for (let r = 0; r < 8; r++) {
        if (!S.pads[r] || (b.mute >> r & 1)) continue;
        let bits = pat[r] || 0, c = 0;
        while (bits) { c += bits & 1; bits >>= 1; }
        if (c) activeRows[r] += (c / 16) * (wholeSong ? (b.bars || 1) : 1);
      }
    }
  } else {
    const pat = S.pats[snap?.cur ?? ui.playPat] || [];
    for (let r = 0; r < 8; r++) {
      if (!S.pads[r]) continue;
      let bits = pat[r] || 0, c = 0;
      while (bits) { c += bits & 1; bits >>= 1; }
      if (c) activeRows[r] += c / 16;
    }
  }
  let wSum = 0, eSum = 0, sSum = 0, tot = 0;
  for (let r = 0; r < 8; r++) {
    const p = S.pads[r]; if (!p) continue;
    const hitNow = !wholeSong && (snap?.hits?.includes(r) || snap?.padPos?.[r] != null);
    const wt = activeRows[r] + (hitNow ? 2.2 : 0);
    if (wt <= 0) continue;
    const dna = padAcousticDNA(p);
    wSum += dna.warmth * wt; eSum += dna.edge * wt; sSum += dna.space * wt; tot += wt;
  }
  if (tot <= 0) return { warmth: 0.54, edge: 0.24, space: 0.14, motion: 0.16 };
  return { warmth: wSum / tot, edge: eSum / tot, space: sSum / tot, motion: Math.min(1, 0.2 + tot * 0.15) };
}
function updateAcousticIdentity(snap) {
  const alive = !!(snap && (snap.playing || !snap.quiet || ui.loomActive));
  if (alive && !vis.wasAlive) { vis.wakeAt = performance.now(); fireElectricWake(); }
  vis.wasAlive = alive;
  const tgtV = alive ? 1 : 0;
  vis.vitality += (tgtV - vis.vitality) * (alive ? 0.24 : 0.08);
  if (vis.vitality < 0.005) vis.vitality = 0;

  // Measure live spectral warmth/brightness from mix output when playing
  let bass = 0, bright = 0;
  const dMix = snap?.scopes?.[OUTS.length];
  if (alive && dMix && dMix.length >= 512) {
    let eSum = 0, dfSum = 0, lowS = 0;
    for (let i = 1; i < 512; i += 2) {
      const v = dMix[i], df = v - dMix[i - 1];
      eSum += v * v; dfSum += df * df; lowS += (v + dMix[i - 1]) * (v + dMix[i - 1]) * 0.25;
    }
    bass = Math.min(1, Math.sqrt(lowS / 256) * 2.5);
    bright = Math.min(1, Math.sqrt(dfSum / Math.max(1e-6, eSum)) * 2.1);
  }
  vis.bass += (bass - vis.bass) * 0.22;
  vis.bright += (bright - vis.bright) * 0.22;

  // In Perform, when the live rack is inaudible (Patch off or Song mode), derive visual identity strictly
  // from audible pads and the real master mix so muted rack edits never alter the stage's musical world.
  const rackAudible = ui.view !== 'perform' || (ui.live && ui.perfMode !== 'song' && (!snap || snap.mode !== 'song'));
  const phys = rackAudible ? computePatchPhysics() : audiblePadPhysics(snap, false);
  const liveBlend = alive ? (rackAudible ? Math.min(0.35, (vis.bass + vis.bright) * 0.22) : Math.min(0.45, (vis.bass + vis.bright) * 0.3)) : 0;
  const tgtW = phys.warmth * (1 - liveBlend) + (1 - vis.bright * 0.85 + vis.bass * 0.15) * liveBlend;
  const tgtE = Math.max(0, Math.min(1, phys.edge * (1 - liveBlend) + vis.bright * liveBlend));
  vis.warmth += (tgtW - vis.warmth) * 0.14;
  vis.edge += (tgtE - vis.edge) * 0.14;
  vis.space += (phys.space - vis.space) * 0.12;
  vis.motion += (phys.motion - vis.motion) * 0.14;

  const pal = voicePalette();
  const key = `${pal.main}|${pal.screen}|${alive ? 1 : 0}`;
  if (key !== vis.lastKey) {
    vis.lastKey = key;
    ui.dirty = 1;
    const st = document.documentElement.style;
    st.setProperty('--voice', pal.main);
    st.setProperty('--voice-hi', pal.hi);
    st.setProperty('--voice-tint', pal.tint);
    st.setProperty('--voice-glow', pal.glow);
    st.setProperty('--screen-live', pal.screen);
  }
  document.body.classList.toggle('alive', alive);
}
// Every socket faces the wide open Patch Bay, so each cord drapes cleanly across its own lane.
function route(a, b, y, sameRow, trim = 0) {
  const w = b.x - a.x, aw = Math.abs(w), k = Math.sign(w) || 1;
  const sa = Math.sign(y - a.y) || 1, sb = Math.sign(y - b.y) || 1;
  const ay = trim ? a.y + sa * Math.min(trim, Math.max(0, Math.abs(y - a.y) - 1)) : a.y;
  const by = trim ? b.y + sb * Math.min(trim, Math.max(0, Math.abs(y - b.y) - 1)) : b.y;
  if (ui.wireMode === 'track') {
    if (aw < 2) return `M${a.x} ${ay}L${b.x} ${by}`;
    const ch = Math.min(18, aw * 0.4, Math.abs(y - ay), Math.abs(y - by));
    return `M${a.x} ${ay}L${a.x} ${y - sa * ch}L${a.x + k * ch} ${y}L${b.x - k * ch} ${y}L${b.x} ${y - sb * ch}L${b.x} ${by}`;
  }
  if (sameRow && aw < 170) {
    const cy = y + (y > a.y ? 6 : -6);
    return `M${a.x} ${ay}C${a.x} ${cy} ${b.x} ${cy} ${b.x} ${by}`;
  }
  const q = Math.min(28, aw * .45, Math.abs(y - ay), Math.abs(y - by));
  const midX = (a.x + b.x) / 2, sag = Math.min(7, aw / 85);
  return `M${a.x} ${ay}V${y - sa * q}Q${a.x} ${y} ${a.x + k * q} ${y}Q${midX} ${y + sag} ${b.x - k * q} ${y}Q${b.x} ${y} ${b.x} ${y - sb * q}V${by}`;
}
function lanes() {
  const up = p => modOf(p).up, all = S.patch.cables.map(c => { const [a, b] = c.split('>').map(centre), [o, i] = c.split('>'); return { c, a, b, l: Math.min(a.x, b.x), r: Math.max(a.x, b.x), k: up(o) && up(i) ? 0 : !up(o) && !up(i) ? 2 : 1 }; });
  const top = centre('env.out').y + 22, bot = centre('osc.out').y - 22, used = [];
  for (const x of [...all].sort((p, q) => p.k - q.k || p.l - q.l)) { let n = used.findIndex(u => u.k === x.k && u.every(z => x.l > z.r + 28 || x.r < z.l - 28)); if (n < 0) { n = used.push(Object.assign([], { k: x.k })) - 1; } used[n].push(x); x.n = n; }
  const gap = used.length > 1 ? Math.min(28, Math.max(10, (bot - top) / (used.length - 1))) : 0, y0 = (top + bot - gap * (used.length - 1)) / 2;
  laneMap.clear();
  for (const x of all) {
    const y = y0 + x.n * gap;
    x.y = y; x.d = route(x.a, x.b, y, x.k !== 1, 0); x.hd = route(x.a, x.b, y, x.k !== 1, 20);
    laneMap.set(x.c, x);
  }
  return all;
}
function centre(id) { const r = jacks[id].firstChild.getBoundingClientRect(), o = $('mods').getBoundingClientRect(); return { x: r.x + r.width / 2 - o.x, y: r.y + r.height / 2 - o.y }; }
function wires(ghost) {
  const svg = $('wires');
  syncSpaceState();
  const ls = lanes();
  const sig = ghost ? '' : `${ui.wireMode}|${ui.cable || ''}|${mutedCable || ''}|${wildCable?.c || ''}|${ls.map(x => x.c + ':' + x.d).join(';')}|${heardCables([]).join()}`;
  if (!ghost && sig && sig === wires.lastSig && svg.childNodes.length) {
    if (ui.cable) cableNote(); else if ($('cablePop')) $('cablePop').hidden = true;
    renderWildUI();
    return;
  }
  wires.lastSig = sig;
  svg.textContent = ''; flows = []; cableMainMap.clear();
  svg.classList.toggle('has-sel', !!ui.cable);
  const alive = vis.wasAlive;
  const add = (d, c, s, key) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); p.setAttribute('class', c); if (s) p.setAttribute('stroke', s), p.setAttribute('stroke-width', 6); if (key) p.dataset.c = key; svg.append(p); return p; };
  const addNodes = (a, b, color, c, cls = '') => {
    if (ui.wireMode !== 'track') return;
    for (const { x, y } of [a, b]) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      node.setAttribute('class', 'track-node' + cls);
      node.setAttribute('cx', x);
      node.setAttribute('cy', y);
      node.setAttribute('r', '3.5');
      node.setAttribute('fill', color);
      node.dataset.traceC = c;
      svg.append(node);
    }
  };
  for (const { c, d, hd, a: start, b: end } of ls) {
    const [a, b] = c.split('>'), isSel = ui.cable === c, isMuted = mutedCable === c, dimCls = ui.cable && !isSel ? ' dim' : '';
    const role = modOf(a).role;
    add(d, 'shd' + dimCls, null, c);
    add(d, 'back' + (isSel ? ' sel' : '') + dimCls, null, c);
    const color = COL[role === 'modu' ? 'mod' : role];
    const main = add(d, 'cord-main ' + role + (isMuted ? ' muted' : '') + dimCls, color, c);
    cableMainMap.set(c, main);
    const fl = add(d, 'flow' + dimCls, null, c);
    if (!alive || isMuted) fl.style.opacity = '0';
    flows.push([fl, OUTS.indexOf(a), 0, 0, main]);
    addNodes(start, end, color, c, (isMuted ? ' muted' : '') + dimCls);
    const selectCable = () => {
      const hadWild = !!wildCable;
      if (hadWild) wildCable = null;
      if (mutedCable && mutedCable !== c) mutedCable = null;
      ui.cable = c; wires.lastSig = '';
      if (hadWild) { hearTaps(); return; }
      svg.classList.add('has-sel');
      svg.querySelectorAll('path[data-c]').forEach(q => { const on = q.dataset.c === c; q.classList.toggle('dim', !on && !q.classList.contains('hit')); if (q.classList.contains('back')) q.classList.toggle('sel', on); });
      svg.querySelectorAll('.track-node').forEach(node => node.classList.toggle('dim', node.dataset.traceC !== c));
      cableNote();
    };
    const h = add(hd, 'hit', null, c);
    h.setAttribute('tabindex', '0'); h.setAttribute('role', 'button');
    h.setAttribute('aria-label', `Cable: ${portName(a)} to ${portName(b)}`);
    h.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault(); if (ui.armed) { arm(null); note(); } stopProbe(); selectCable();
      $('cablePop')?.querySelector('button')?.focus({ preventScroll: true });
    };
    h.onpointerdown = async e => {
      if (ui.armed) {
        const sx = e.clientX, sy = e.clientY; let moved = false;
        const onMove = ev => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) >= 8) moved = true; };
        const clean = () => { h.onpointermove = h.onpointerup = h.onpointercancel = null; };
        h.onpointermove = onMove; h.onpointercancel = clean;
        h.onpointerup = ev => { onMove(ev); clean(); if (moved) return; arm(null); note(); stopProbe(); selectCable(); };
        return;
      }
      if (e.pointerType !== 'touch') e.preventDefault();
      stopProbe(); selectCable(); pullWire(c, e);
      const tok = ++probeTok; ui.probing = a;
      const up = () => { removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (tok === probeTok) stopProbe(); };
      if (e.pointerType !== 'touch') { h.setPointerCapture(e.pointerId); h.onpointerup = h.onpointercancel = h.onlostpointercapture = up; }
      else { addEventListener('pointerup', up, { once: true }); addEventListener('pointercancel', up, { once: true }); }
      await audio(); if (tok === probeTok) send({ t: 'probe', out: a });
    };
  }
  for (const c of heardCables([])) { // straight over the top, so the other cables keep their lanes
    const [a, b] = c.split('>'), p = centre(a), q = centre(b), role = modOf(a).role;
    const bay = $('patchBay');
    const d = ui.wireMode === 'track' ? route(p, q, bay.offsetTop + bay.offsetHeight / 2, false)
      : `M${p.x} ${p.y}Q${(p.x + q.x) / 2} ${Math.max(p.y, q.y) + 18} ${q.x} ${q.y}`;
    const isWild = wildCable?.c === c;
    add(d, 'back').dataset.traceC = c;
    const color = COL[role === 'modu' ? 'mod' : role];
    const main = add(d, 'cord-main ' + (isWild ? 'wild ' : 'tap ') + role, color);
    main.dataset.traceC = c;
    cableMainMap.set(c, main);
    addNodes(p, q, color, c);
  }
  if (ghost) {
    const [a, b] = ghost;
    add(ui.wireMode === 'track' ? route(a, b, (a.y + b.y) / 2, false)
      : `M${a.x} ${a.y}Q${(a.x + b.x) / 2} ${Math.max(a.y, b.y) + 18} ${b.x} ${b.y}`, '', COL.ink);
  }
  pulseGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  pulseGroup.setAttribute('class', 'pulses');
  pulseGroup.setAttribute('pointer-events', 'none');
  pulsePool = [];
  for (let k = 0; k < 12; k++) {
    const halo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    halo.setAttribute('opacity', '0'); halo.setAttribute('r', '7');
    const core = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    core.setAttribute('opacity', '0'); core.setAttribute('r', '3.4'); core.setAttribute('fill', COL.ink);
    pulseGroup.append(halo, core);
    pulsePool.push([halo, core]);
  }
  svg.append(pulseGroup);
  if (activeTrace) renderTraceWires();
  if (ui.cable) cableNote(); else if ($('cablePop')) $('cablePop').hidden = true;
  renderWildUI();
}
function connect(a, b) {
  const hadTransient = !!(mutedCable || wildCable);
  clearMutedCable(true);
  clearWildCable(true);
  const [o, i] = OUTS.includes(a) ? [a, b] : [b, a], c = o + '>' + i;
  const isNew = !S.patch.cables.includes(c);
  if (isNew) { logTapeEvent('cable', 'Cable'); S.patch.cables.push(c); if (c === 'lfo.out>filter.mod') did('cable'); sync('patch'); if (!ui.ch) commit(); checkChallenge(); }
  else if (hadTransient) hearTaps();
  arm(null); ui.cable = null; note(); wires(); say(`Connected ${portName(o)} to ${portName(i)}.`);
  if (isNew) {
    const col = COL[modOf(o).role];
    pushCablePulse(c, col, 0, 440);
    setTimeout(() => wakeMod(i.split('.')[0], col), 190);
    triggerCause(i.split('.')[0], true);
  }
}
function unplug(c) {
  if (S.patch.cables.includes(c)) logTapeEvent('cable', 'Cable');
  clearMutedCable(true); clearWildCable(true); S.patch.cables = S.patch.cables.filter(x => x !== c); ui.cable = null; stopProbe(); sync('patch'); if (!ui.ch) commit(); wires(); checkChallenge(); cableNote(); say(`Unplugged ${c.split('>').map(portName).join(' from ')}.`);
}
function clearMutedCable(quiet = false) {
  if (!mutedCable) return;
  mutedCable = null;
  if (!quiet) hearTaps();
}
function clearWildCable(deferSync = false, announce = false) {
  if (!wildCable) return;
  wildCable = null;
  if (!deferSync) hearTaps();
  else renderWildUI();
  if (announce) say('Trial cable pulled out.');
}
function renderWildUI() {
  const wb = $('wildBtn'), wp = $('wildPop'), bay = $('patchBay');
  if (!wb || !wp) return;
  const bh = bay ? bay.offsetHeight : 44;
  const by = bay ? bay.offsetTop + bh / 2 : 230;
  wb.style.top = by + 'px';
  wb.hidden = !!ui.cable || !!wildCable || !!ui.ch || bh < 34;
  if (!wildCable) { wp.hidden = true; wp.replaceChildren(); return; }
  const [a, b] = wildCable.c.split('>');
  const keepBtn = btn('Keep', keepWildCable); keepBtn.className = 'keep';
  wp.replaceChildren(
    el('span', { textContent: `${portName(a)} → ${portName(b)}` }),
    el('small', { textContent: wildCable.why }),
    btn('Another', tryWildCable),
    keepBtn,
    btn('Pull out', () => clearWildCable(false, true)),
  );
  wp.hidden = false;
  const mw = $('mods').clientWidth || 680, pw = Math.min(mw - 16, wp.offsetWidth || 420);
  wp.style.left = Math.max(pw / 2 + 8, Math.min(mw - pw / 2 - 8, mw / 2)) + 'px';
  wp.style.top = by + 'px';
}
function reachableMods(cables) {
  const reach = new Set(['out']);
  for (let n = 0; n !== reach.size;) {
    n = reach.size;
    for (const c of cables) { const [o, i] = c.split('>'); if (reach.has(i.split('.')[0])) reach.add(o.split('.')[0]); }
  }
  return reach;
}
function tryWildCable() {
  const reach = reachableMods(S.patch.cables);
  const pool = WILD_CABLES.filter(w => {
    if (S.patch.cables.includes(w.c)) return false;
    if (w.ok && !w.ok(S.patch.cables)) return false;
    const dst = w.c.split('>')[1].split('.')[0];
    return dst === 'lfo' ? reach.has('lfo') : reach.has(dst);
  });
  if (!pool.length) { note('Every wild modulation cable is already plugged in! Unplug one to try something new.'); return; }
  const prev = wildCable?.c;
  let pick = pool[wildCursor % pool.length];
  if (pool.length > 1 && pick.c === prev) { wildCursor++; pick = pool[wildCursor % pool.length]; }
  wildCursor++;
  clearMutedCable(true);
  ui.cable = null; arm(null); stopProbe();
  wildCable = { c: pick.c, why: pick.why, p: pick.need(S.patch.p) };
  audio(); hearTaps();
  const [o, i] = pick.c.split('>'), col = COL[modOf(o).role];
  pushCablePulse(pick.c, col, 0, 460); wakeMod(i.split('.')[0], col);
  say(`Trying ${portName(o)} to ${portName(i)}: ${pick.why}. Keep or pull out.`);
}
function keepWildCable() {
  const w = wildCable;
  if (!w) return;
  wildCable = null;
  if (!S.patch.cables.includes(w.c)) {
    S.patch.cables.push(w.c);
    logTapeEvent('cable', 'Cable');
  }
  if (w.p) Object.assign(S.patch.p, w.p);
  if (w.c === 'lfo.out>filter.mod') did('cable');
  sync('patch');
  if (!ui.ch) commit();
  controls(); wires(); checkChallenge();
  const [o, i] = w.c.split('>'), col = COL[modOf(o).role];
  pushCablePulse(w.c, col, 0, 440); wakeMod(i.split('.')[0], col); triggerCause(i.split('.')[0], true);
  say(`Kept ${portName(o)} to ${portName(i)}.`);
}
function hearTaps() { // what sync('patch') does for sound, without treating it as an edit
  sendPatch(S.patch);
  performSurface?.overlay('patch');
  if (remoteSynth && !performSurface?.hasDraft?.()) applyRemoteSynthOverlay();
  if (ui.tapeReady && !ui.loomActive) dropTape();
  ui.dirty = 1; wires();
}
function startTap(by, a, b, host = null) {
  const [o, i] = OUTS.includes(a) ? [a, b] : [b, a], c = o + '>' + i;
  if (S.patch.cables.includes(c)) { say(`${portName(o)} is already connected to ${portName(i)}.`); return; }
  audio(); stopProbe(); clearMutedCable(true); ui.cable = null;
  taps.set(by, { c, host, end: b }); hearTaps();
  const col = COL[modOf(o).role];
  pushCablePulse(c, col, 0, 300); wakeMod(i.split('.')[0], col);
  say(`Holding ${portName(o)} to ${portName(i)}. Let go to pull it out.`);
}
function endTaps(match = () => true) {
  let any = false;
  for (const [by, t] of taps) if (match(by, t)) any = taps.delete(by);
  if (any) { hearTaps(); say('Cable out.'); }
}
const fits = (a, b) => a !== b && OUTS.includes(a) !== OUTS.includes(b);
function arm(id) {
  ui.armed = id; if (id) { ui.cable = null; stopProbe(); }
  for (const k in jacks) { jacks[k].classList.toggle('armed', k === id); jacks[k].classList.toggle('can', !!id && fits(id, k)); }
  if (id) { const cs = S.patch.cables.filter(c => c.split('>').includes(id)); note(`${portName(id)}: choose ${OUTS.includes(id) ? 'an input' : 'an output'} to connect. ${matchMedia('(hover:hover)').matches ? 'Shift-press one to try it.' : 'Or hold this and touch one to try it.'}`, ...cs.map(c => btn('Unplug ' + portName(c.split('>').find(x => x !== id)), () => { arm(null); unplug(c); }))); }
}
const btn = (t, f) => el('button', { textContent: t, onclick: f });
let noteTimer = 0;
/* note() is for problems and choices, and covers the tape. When the result is already visible, use say() for screen readers and flash() for eyes. */
function say(t) { $('say').textContent = t; }
function flash(...ids) { for (const id of ids) { const b = $(id); if (!b) continue; b.classList.remove('landed'); void b.offsetWidth; b.classList.add('landed'); setTimeout(() => b.classList.remove('landed'), 520); } }
function note(t, ...b) {
  clearTimeout(noteTimer);
  const box = $('note');
  if (!t && !b.length) { box.hidden = true; box.replaceChildren(); return; }
  const x = el('button', { className: 'xbtn', textContent: '×', onclick: () => { clearTimeout(noteTimer); box.hidden = true; box.replaceChildren(); } });
  x.setAttribute('aria-label', 'Dismiss message');
  box.hidden = false;
  box.replaceChildren(el('span', { textContent: t || '' }), ...b, x);
  if (!b.length) noteTimer = setTimeout(() => { box.hidden = true; }, 4500);
}
function cableNote() {
  const pop = $('cablePop'); if (!pop) return;
  const c = ui.cable;
  if (!c) { clearMutedCable(); pop.hidden = true; delete pop.dataset.c; delete pop.dataset.listen; pop.replaceChildren(); renderWildUI(); return; }
  const listenKey = String(!!ui.listen);
  const [a, b] = c.split('>'), idx = OUTS.indexOf(a);
  if (pop.hidden || pop.dataset.c !== c || pop.dataset.listen !== listenKey) {
    const sc = el('canvas', { id: 'probeScope', width: 68, height: 22 }); sc.dataset.out = idx; sc.setAttribute('aria-hidden', 'true');
    const l = btn(ui.listen ? 'Stop' : 'Listen', async () => {
      if (ui.listen) { stopProbe(); cableNote(); return; }
      stopProbe(); const tok = ++probeTok; ui.listen = a; cableNote(); await audio(); if (tok === probeTok) send({ t: 'probe', out: a });
    });
    const m = el('button', { type: 'button', className: 'mute-btn', textContent: 'Hold mute', title: 'Hold to hear this patch without this cable' });
    m.setAttribute('aria-pressed', String(mutedCable === c));
    const setMute = on => {
      const next = on ? c : null;
      if (mutedCable === next) return;
      mutedCable = next;
      m.setAttribute('aria-pressed', String(!!on));
      audio(); hearTaps();
      say(on ? `Muted ${portName(a)} to ${portName(b)}.` : 'Cable active again.');
    };
    m.onpointerdown = e => { if (e.button > 0) return; e.preventDefault(); e.stopPropagation(); try { m.setPointerCapture(e.pointerId); } catch (_) {} setMute(true); };
    m.onpointerup = m.onpointercancel = m.onlostpointercapture = () => setMute(false);
    m.onkeydown = e => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setMute(true); } };
    m.onkeyup = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMute(false); } };
    m.onblur = () => setMute(false);
    const x = el('button', { className: 'xbtn', textContent: '×', onclick: () => { const prev = ui.cable; clearMutedCable(); ui.cable = null; stopProbe(); wires(); if (kbFocus && prev) document.querySelector(`#wires .hit[data-c="${prev}"]`)?.focus({ preventScroll: true }); } });
    x.setAttribute('aria-label', 'Close cable panel');
    pop.replaceChildren(el('span', { textContent: `${portName(a)} → ${portName(b)}` }), sc, l, m, btn('Unplug', () => unplug(c)), x);
    pop.dataset.c = c;
    pop.dataset.listen = listenKey;
    pop.hidden = false;
  } else {
    pop.querySelector('.mute-btn')?.setAttribute('aria-pressed', String(mutedCable === c));
  }
  renderWildUI();
  const ln = laneMap.get(c), mw = $('mods').clientWidth || 680, pw = Math.min(mw - 20, pop.offsetWidth || 380);
  const mx = ln ? (ln.a.x + ln.b.x) / 2 : mw / 2;
  const bay = $('patchBay'), by = bay ? bay.offsetTop + bay.offsetHeight / 2 : (ln ? ln.y : 230);
  pop.style.left = Math.max(pw / 2 + 8, Math.min(mw - pw / 2 - 8, mx)) + 'px';
  pop.style.top = by + 'px';
}
function dragJacks() {
  let from = null, start, moved, bgDown = null, cablePointer = null, tapped = false;
  const quiet = new Set(); // sockets whose next click only ends a held cable
  $('mods').addEventListener('pointerdown', e => {
    const j = e.target.closest('.jack'), id = j?.dataset.j;
    if (cablePointer != null) { // one finger holds a socket: another touching a socket that fits plugs in until it lifts
      if (id && from && !moved && e.pointerId !== cablePointer && fits(from, id)) { tapped = true; quiet.add(from).add(id); startTap(e.pointerId, from, id, cablePointer); }
      return;
    }
    if (e.target.closest('#cablePop,#wildPop,#wildBtn,#wireModeBtn')) return;
    if (id) quiet.delete(id);
    if (id && e.shiftKey && e.button === 0 && ui.armed && fits(ui.armed, id)) { quiet.add(id); bgDown = null; startTap(e.pointerId, ui.armed, id); return; }
    if (!j) {
      if (!e.target.closest('.hit')) bgDown = [e.clientX, e.clientY];
      return;
    }
    cablePointer = e.pointerId; bgDown = null; from = id; start = [e.clientX, e.clientY]; moved = tapped = false; audio();
  });
  addEventListener('pointermove', e => {
    if (bgDown && Math.hypot(e.clientX - bgDown[0], e.clientY - bgDown[1]) > 10) bgDown = null;
    if (!from || tapped || e.pointerId !== cablePointer) return; if (!moved && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 8) return;
    if (!moved) { moved = true; arm(from); } const o = $('mods').getBoundingClientRect(); wires([centre(from), { x: e.clientX - o.x, y: e.clientY - o.y }]); });
  const lift = e => endTaps((by, t) => by === e.pointerId || t.host === e.pointerId);
  addEventListener('pointerup', e => {
    const stays = e.pointerId === cablePointer && [...taps].find(([, t]) => t.host === cablePointer); // the finger still down takes over
    lift(e);
    if (bgDown) {
      bgDown = null;
      if (!e.target.closest('.jack,.hit,#cablePop,#wildPop,#wildBtn,#wireModeBtn')) {
        if (ui.armed) { arm(null); note(); }
        if (ui.cable) { clearMutedCable(); ui.cable = null; stopProbe(); wires(); }
      }
    }
    if (!from || e.pointerId !== cablePointer) return; cablePointer = null; const f = from; from = null;
    if (stays) { cablePointer = stays[0]; from = stays[1].end; return; }
    if (!moved) return;
    let t = document.elementFromPoint(e.clientX, e.clientY)?.closest('.jack')?.dataset.j;
    if (!t || !fits(f, t)) { const o = $('mods').getBoundingClientRect(); t = Object.keys(jacks).filter(k => fits(f, k)).map(k => { const c = centre(k); return [Math.hypot(c.x + o.x - e.clientX, c.y + o.y - e.clientY), k]; }).sort((a, b) => a[0] - b[0]).filter(x => x[0] < 34).map(x => x[1])[0]; }
    if (t) connect(f, t); else { arm(null); wires(); note(); } });
  addEventListener('pointercancel', e => { lift(e); if (from && e.pointerId === cablePointer) { cablePointer = null; from = null; arm(null); wires(); note(); } });
  $('mods').addEventListener('click', e => { const j = e.target.closest('.jack'); if (!j || moved) { moved = false; return; } const id = j.dataset.j;
    if (e.detail && quiet.delete(id)) return;
    if (ui.armed && fits(ui.armed, id)) connect(ui.armed, id); else if (ui.armed === id) { arm(null); note(); } else { arm(id); wires(); } });
  // Keyboard: choose a socket, move to another, then hold Shift with Enter or Space
  $('mods').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const id = e.target.closest('.jack')?.dataset.j, by = 'key:' + e.code;
    if (!id || !taps.has(by) && !(e.shiftKey && ui.armed && fits(ui.armed, id))) return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat && !taps.has(by)) startTap(by, ui.armed, id);
  });
  addEventListener('keyup', e => { if (taps.has('key:' + e.code)) { e.preventDefault(); endTaps(by => by === 'key:' + e.code); } });
  // Never leave a cable in when its finger can no longer be followed
  addEventListener('blur', () => { endTaps(); clearMutedCable(); }); addEventListener('pagehide', () => { endTaps(); clearMutedCable(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { endTaps(); clearMutedCable(); } });
}

/* ---------- pads, editor, pattern, song ---------- */
async function hit(i) {
  if (ui.placing) {
    const pl = ui.placing;
    if (S.pads[i] && pl.confirmIdx !== i) {
      pl.confirmIdx = i; renderPlaceBar(); pads(); return;
    }
    const clip = pl.clip;
    cancelPlacement();
    landed(clip, i);
    return;
  }
  ui.pad = i; pads(); edit(); if (drumMakerOpen()) S.pads[i]?.hit ? loadDrumPad(i) : renderDrumMaker(); if (!S.pads[i]) return; await audio(); send({ t: 'pad', i });
}
const GPOS = { seq: [4, 2], env: [14, 2], lfo: [24, 2], osc: [4, 10], filter: [10, 10], fx: [16, 10], amp: [22, 10], out: [26, 10] };
function padGlyph(p) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 28 12'); s.setAttribute('class', 'pglyph'); s.setAttribute('aria-hidden', 'true');
  if (!p) return s;
  if (p.hit) { s.innerHTML = '<ellipse cx="14" cy="4" rx="8" ry="2.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6 4v4c0 1.5 3.6 2.6 8 2.6s8-1.1 8-2.6V4" fill="none" stroke="currentColor" stroke-width="1.4"/>'; return s; }
  if (!p.patch) {
    s.innerHTML = '<rect x="4" y="4" width="3" height="6" rx="1" fill="currentColor" opacity=".7"/><rect x="10" y="2" width="3" height="8" rx="1" fill="currentColor"/><rect x="16" y="5" width="3" height="5" rx="1" fill="currentColor" opacity=".7"/><rect x="22" y="3" width="3" height="7" rx="1" fill="currentColor"/>';
    return s;
  }
  const lines = (p.patch.cables || []).slice(0, 8).map(c => {
    const [a, b] = c.split('>').map(x => x.split('.')[0]), pa = GPOS[a], pb = GPOS[b];
    if (!pa || !pb) return '';
    const m = modOf(c.split('>')[0]);
    const op = m && m.role === 'modu' ? .95 : .55, dash = m && m.role === 'modu' ? ' stroke-dasharray="2 1.5"' : '';
    return `<line x1="${pa[0]}" y1="${pa[1]}" x2="${pb[0]}" y2="${pb[1]}" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="${op}"${dash}/>`;
  }).join('');
  const dots = Object.values(GPOS).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.3" fill="currentColor" opacity=".45"/>`).join('');
  s.innerHTML = lines + dots;
  return s;
}
let padDrag = null;
function drawPeelWave(p, asLfo) {
  const c = $('peelWave'); if (!c || !p || !smp[p.sid]) return;
  const [g, w, h] = fit(c);
  if (ui.ear) { g.fillStyle = asLfo ? COL.mod : COL.sound; g.fillRect(8, h / 2 - 1, w - 16, 2); return; }
  const d = smp[p.sid].d, n = d.length;
  const a = Math.max(0, Math.floor(p.start * n)), b = Math.min(n, Math.max(a + 32, Math.floor(p.end * n)));
  let top = .01; for (let i = a; i < b; i += 8) top = Math.max(top, Math.abs(d[i] || 0));
  if (asLfo) {
    g.beginPath(); let env = 0;
    for (let x = 0; x <= w; x += 2) {
      const i0 = Math.floor(a + x / w * (b - a)), i1 = Math.max(i0 + 1, Math.floor(a + (x + 2) / w * (b - a)));
      let m = 0; for (let i = i0; i < i1; i += 4) m = Math.max(m, Math.abs(d[i] || 0));
      const v = m / top; env += (v - env) * (v > env ? .45 : .14);
      const y = h - 3 - Math.min(1, env) * (h - 6);
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.strokeStyle = COL.mod; g.lineWidth = 2.2; g.stroke();
  } else {
    g.fillStyle = COL.sound;
    for (let x = 0; x < w; x += 3) {
      const i0 = Math.floor(a + x / w * (b - a)), i1 = Math.max(i0 + 1, Math.floor(a + (x + 3) / w * (b - a)));
      let m = 0; for (let i = i0; i < i1; i += 4) m = Math.max(m, Math.abs(d[i] || 0));
      const y = Math.max(1, m / top * h * .44);
      g.fillRect(x, h / 2 - y, 2, y * 2);
    }
  }
}
function clearPeel() {
  padDrag = null; ui.peelPreview = null; ui.dirty = 1;
  $('m-osc')?.classList.remove('drop-ok', 'osc-drop');
  $('m-lfo')?.classList.remove('drop-ok', 'lfo-drop');
  if ($('peelOverlay')) $('peelOverlay').hidden = true;
}
addEventListener('pointermove', e => {
  if (!padDrag) return;
  if (!padDrag.moved && Math.hypot(e.clientX - padDrag.x, e.clientY - padDrag.y) > 14) {
    padDrag.moved = true;
    $('m-osc')?.classList.add('drop-ok'); $('m-lfo')?.classList.add('drop-ok');
    if ($('peelOverlay')) $('peelOverlay').hidden = false;
  }
  if (!padDrag.moved) return;
  const p = S.pads[padDrag.i]; if (!p) { clearPeel(); return; }
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('#m-osc,#m-lfo');
  const kind = over ? (over.id === 'm-osc' ? 'osc' : 'lfo') : null;
  $('m-osc')?.classList.toggle('osc-drop', kind === 'osc');
  $('m-lfo')?.classList.toggle('lfo-drop', kind === 'lfo');
  const ghost = $('peelGhost'), cord = $('peelCord');
  if (ghost && cord) {
    ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
    ghost.classList.toggle('lfo', kind === 'lfo');
    $('peelLbl').textContent = kind === 'osc' ? `Drop → Osc wave` : kind === 'lfo' ? `Drop → LFO shape` : `${p.name} → Osc / LFO`;
    const r = $('pad' + padDrag.i)?.getBoundingClientRect();
    const sx = r ? r.x + r.width / 2 : padDrag.x, sy = r ? r.y + 6 : padDrag.y;
    const mx = (sx + e.clientX) / 2, my = Math.min(sy, e.clientY) - 24;
    cord.setAttribute('d', `M${sx} ${sy}Q${mx} ${my} ${e.clientX} ${e.clientY - 12}`);
    cord.setAttribute('stroke', kind === 'lfo' ? COL.mod : COL.sound);
    if (padDrag.lastKind !== kind) { padDrag.lastKind = kind; drawPeelWave(p, kind === 'lfo'); }
  }
  ui.peelPreview = kind ? { kind, pad: p } : null; ui.dirty = 1;
});
addEventListener('pointerup', e => {
  if (!padDrag) return;
  const d = padDrag;
  const hitMod = d.moved ? document.elementFromPoint(e.clientX, e.clientY)?.closest('#m-osc,#m-lfo') : null;
  clearPeel();
  if (hitMod) bindPadTo(hitMod.id === 'm-osc' ? 'osc' : 'lfo', d.i);
});
addEventListener('pointercancel', () => { if (padDrag) clearPeel(); });
const padCanvases = [];
/* A sound's silhouette, read from the sound itself: length sets its width, loudness its outline, brightness its teeth. */
const silhouettes = new WeakMap();
function silhouette(p) {
  const s = p && smp[p.sid]; if (!s) return null;
  const known = silhouettes.get(s) || new Map(), key = `${p.start}|${p.end}|${p.semi || 0}`; if (known.has(key)) return known.get(key);
  const n = s.d.length, a = Math.max(0, Math.floor(p.start * n)), b = Math.min(n, Math.max(a + 32, Math.floor(p.end * n)));
  const N = 96, amp = new Float32Array(N), teeth = new Float32Array(N), pitch = Math.pow(2, (p.semi || 0) / 12), top = Math.max(.003, loudest(s.d, a, b));
  let end = b; while (end > a + 256 && loudest(s.d, end - 256, end) < top * .05) end -= 256; // leave out the quiet tail
  for (let k = 0; k < N; k++) {
    const i0 = Math.floor(a + k / N * (end - a)), i1 = Math.min(end, Math.max(i0 + 2, Math.floor(a + (k + 1) / N * (end - a))));
    let m = 0, e = 0, de = 0; for (let i = i0; i < i1; i++) { const x = s.d[i], y = x - (i ? s.d[i - 1] : 0); m = Math.max(m, Math.abs(x)); e += x * x; de += y * y; }
    amp[k] = Math.sqrt(m * Math.sqrt(e / Math.max(1, i1 - i0))); // peak and body together, so one click cannot flatten the rest
    const hz = e > 1e-9 ? Math.sqrt(de / e) * s.sr / 6.283 * pitch : 0; // average brightness
    teeth[k] = Math.max(0, Math.min(1, Math.log2(Math.max(1, hz / 300)) / 4.5));
  }
  const most = Math.max(1e-4, ...amp); for (let k = 0; k < N; k++) amp[k] = Math.pow(amp[k] / most, .8);
  const sil = { amp, teeth, sec: (end - a) / s.sr / pitch, shown: (end - a) / (b - a) };
  if (known.size > 24) known.clear(); known.set(key, sil); silhouettes.set(s, known); return sil;
}
function traceSilhouette(g, sil, rev, x, y, w, h) { // fills a mirrored shape centred on y
  const N = sil.amp.length, n = Math.max(8, Math.round(w / 1.6)), up = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, mid = (rev ? 1 - u : u) * (N - 1), half = N / n / 2;
    let v = 0, z = 0; for (let k = Math.max(0, Math.round(mid - half)); k <= Math.min(N - 1, Math.round(mid + half)); k++) if (sil.amp[k] >= v) { v = sil.amp[k]; z = sil.teeth[k]; }
    up.push([x + u * w, Math.max(.8, v * h / 2 * (i % 2 ? 1 - .85 * z : 1))]);
  }
  g.beginPath(); up.forEach(([px, q], i) => i ? g.lineTo(px, y - q) : g.moveTo(px, y - q));
  for (let i = up.length - 1; i >= 0; i--) g.lineTo(up[i][0], y + up[i][1]);
  g.closePath(); g.fill();
}
function warmColor(w) {
  if (w == null) return '#A78BFA';
  const t = Math.max(0, Math.min(1, w));
  const stops = [[94, 185, 240], [167, 139, 250], [245, 166, 35]];
  const s = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const a = stops[t < 0.5 ? 0 : 1], b = stops[t < 0.5 ? 1 : 2];
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * s)},${Math.round(a[1] + (b[1] - a[1]) * s)},${Math.round(a[2] + (b[2] - a[2]) * s)})`;
}
function padRootAid(p, depth = 0) {
  if (!p || depth > 5) return aidOf(p) || 'x';
  const pa = padParentAids(p)[0];
  if (!pa) return aidOf(p) || 'x';
  const parent = S.pads.find(q => q && aidOf(q) === pa);
  return parent ? padRootAid(parent, depth + 1) : pa;
}
const padDnaCache = new WeakMap();
function padAcousticDNA(p) {
  if (!p) return { warmth: 0.5, edge: 0.25, space: 0.1 };
  const s = smp[p.sid];
  // Drawing a pad must not add cache fields to its saved state or Undo history.
  const cached = padDnaCache.get(p);
  if (cached && cached.sample === s && cached.rev === p.rev) return cached.value;
  let warmth = 0.5, edge = 0.25, space = 0.1;
  if (p.patch) {
    const ph = computePatchPhysics(p.patch);
    warmth = ph.warmth; edge = ph.edge; space = ph.space;
  }
  if (s && s.d && s.d.length > 64) {
    const d = s.d, n = Math.min(d.length, 44100), step = Math.max(1, Math.floor(n / 1200));
    let eSum = 0, dfSum = 0;
    for (let i = step; i < n; i += step) {
      const v = d[i], df = v - d[i - step];
      eSum += v * v; dfSum += df * df;
    }
    const bright = Math.min(1, Math.sqrt(dfSum / Math.max(1e-6, eSum)) * 1.45);
    warmth = p.patch ? warmth * 0.65 + (1 - bright) * 0.35 : (1 - bright);
    edge = p.patch ? edge * 0.65 + bright * 0.35 : bright;
    const res = { warmth, edge, space };
    padDnaCache.set(p, { sample: s, rev: p.rev, value: res });
    return res;
  }
  return { warmth, edge, space };
}
function padFamilyColor(p) {
  if (!p) return { fill: tint(COL.sound, 63), hi: COL.sound, glow: tint(COL.sound, 25), edge: 0.25, warmth: 0.5 };
  if (p.frozen) return { fill: '#B6B0C088', hi: '#DED8E6', glow: '#B6B0C033', edge: 0.2, warmth: 0.5 };
  const dna = padAcousticDNA(p);
  if (!p.patch && !p.hit) return { fill: '#D9AE6299', hi: COL.time, glow: tint(COL.time, 20), edge: dna.edge, warmth: dna.warmth };
  const root = padRootAid(p);
  const pal = voicePalette(dna.warmth, dna.edge, dna.space);
  const hasParent = padParentAids(p).length > 0;
  if (/^start[012]$/.test(root) && !hasParent) {
    const h = [14, 34, 48][+root[5]];
    return { fill: `hsla(${h},80%,62%,0.56)`, hi: `hsl(${h},88%,68%)`, glow: `hsla(${h},86%,58%,0.20)`, edge: dna.edge, warmth: dna.warmth };
  }
  // Living pads derive their base hue from their genuine acoustic character, then refract gently for descendants
  let rgb = pal.mainRgb, hiRgb = pal.hiRgb;
  if (hasParent) {
    rgb = p.role === 'lfo' ? lerpRgb(rgb, [94, 185, 240], 0.52) : lerpRgb(rgb, [244, 200, 59], 0.34);
    hiRgb = p.role === 'lfo' ? [184, 232, 255] : lerpRgb(hiRgb, [255, 244, 214], 0.45);
  }
  return { fill: rgbStr(rgb, 0.56), hi: rgbStr(hiRgb, 0.96), glow: rgbStr(rgb, 0.24), edge: dna.edge, warmth: dna.warmth };
}
function drawPadWave(c, p, pos) {
  const sil = c && c.clientWidth ? silhouette(p) : null; if (!sil) return;
  const [g, w, h] = fit(c), sw = (w - 12) * Math.max(.2, Math.min(1, Math.sqrt(sil.sec / 2))), x = (w - sw) / 2;
  const pal = padFamilyColor(p), isHit = !!c.closest('.pad.hit');
  const padIdx = padCanvases.find(([, cv]) => cv === c)?.[0];
  const prevSil = padIdx != null && ui.ripplePrev?.sils?.[padIdx];
  // Ambient acoustic glass glow (calm in silence, radiant when alive or struck)
  if (!isHit && !ui.ear) {
    const gr = g.createRadialGradient(w * .5, h * .58, 2, w * .5, h * .58, w * .56);
    gr.addColorStop(0, pal.glow); gr.addColorStop(1, 'transparent');
    g.globalAlpha = vis.wasAlive || pos != null ? 1 : 0.48;
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.globalAlpha = 1;
    // Fine horizontal drafting center rule for tactile clarity
    g.strokeStyle = tint(COL.ink, 9); g.lineWidth = 1;
    g.beginPath(); g.moveTo(6, h * .57); g.lineTo(w - 6, h * .57); g.stroke();
  }
  // Multi-ribbon terrain layers shaped by acoustic warmth vs. metallic edge
  g.fillStyle = isHit ? tint(COL.gauge, 67) : prevSil ? tint(COL.ink, 15) : pal.fill;
  traceSilhouette(g, sil, p.rev, x, h * .57, sw, h * .74);
  if (!isHit && !prevSil) {
    g.fillStyle = pos != null ? COL.ink : pal.hi;
    g.globalAlpha = pos != null ? 0.92 : (0.55 + (pal.warmth || 0.5) * 0.25);
    traceSilhouette(g, sil, p.rev, x, h * .57, sw, h * (0.38 + (1 - (pal.edge || 0)) * 0.14));
    // Crisp crystalline overtone hatching for sharp/metallic sounds
    if (!ui.ear && pal.edge > 0.52 && sil.amp?.length) {
      g.strokeStyle = pal.hi; g.globalAlpha = (pal.edge - 0.45) * 0.48; g.lineWidth = 1;
      for (let k = 2; k < sw - 2; k += 6) {
        const idx = Math.floor((p.rev ? 1 - k / sw : k / sw) * (sil.amp.length - 1));
        const bh = (sil.amp[idx] || 0) * h * 0.66;
        if (bh > 5) { g.beginPath(); g.moveTo(x + k, h * .57 - bh * .5); g.lineTo(x + k, h * .57 + bh * .5); g.stroke(); }
      }
    }
    g.globalAlpha = 1;
  }
  // Hold-to-audition Ripple proposed silhouette overlay!
  if (prevSil) {
    const psw = (w - 12) * Math.max(.2, Math.min(1, Math.sqrt(prevSil.sec / 2))), px = (w - psw) / 2;
    g.fillStyle = tint(COL.time, 80);
    traceSilhouette(g, prevSil, p.rev, px, h * .57, psw, h * .74);
  }
  if (pos != null && pos >= 0 && pos <= sil.shown) { const at = pos / sil.shown; g.fillStyle = COL.time; g.fillRect(Math.round(x + (p.rev ? 1 - at : at) * (sw - 3)), 0, 3, h); }
}
const LOCK_SVG = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';
function padStatusBadge(p) {
  if (!p) return null;
  if (p.frozen) { const b = el('span', { className: 'pbadge lock', title: 'Frozen — parent Ripples will skip this pad' }); b.innerHTML = LOCK_SVG; return b; }
  if (p.hit) return el('span', { className: 'pbadge tape', textContent: 'DRUM', title: 'Made in Drum Maker. Open it to change it' });
  if (!p.patch) return el('span', { className: 'pbadge tape', textContent: 'TAPE', title: 'Audio print (tape / full mix) — cannot Ripple' });
  return el('span', { className: 'pbadge sock', title: 'Living sound — remembers its patch and can Ripple' });
}
function pads() {
  syncRailPad();
  const t = target();
  renderCatch();
  padCanvases.length = 0;
  $('pads').replaceChildren(...S.pads.map((p, i) => {
    const confirm = ui.placing && ui.placing.confirmIdx === i;
    const roleCls = p && p.role ? ' child-' + p.role : '';
    const kindCls = !p ? ' empty' : !p.patch && !p.hit ? ' print' : ' living';
    const frzCls = p && p.frozen ? ' frozen' : '';
    const cv = p ? el('canvas', { className: 'pwave' }) : null;
    if (cv) { cv.setAttribute('aria-hidden', 'true'); padCanvases.push([i, cv]); }
    const badge = confirm ? null : padStatusBadge(p);
    const topRow = el('div', { className: 'ptop' }, el('span', { textContent: confirm ? 'Replace?' : p ? p.name : i === t ? 'Next' : 'Empty' }), ...(badge ? [badge] : []));
    const b = el('button', { className: 'pad' + kindCls + frzCls + (i === t ? ' next' : '') + (i === ui.pad ? ' sel' : '') + (confirm ? ' confirm' : '') + roleCls, id: 'pad' + i },
      ...(cv ? [cv] : []),
      topRow,
      el('div', { className: 'pbot' }, el('small', { textContent: i + 1 }), padGlyph(p)));
    b.onpointerdown = e => {
      e.preventDefault();
      hit(i);
      if (p && !ui.placing && ui.view === 'patch') padDrag = { i, x: e.clientX, y: e.clientY, moved: false };
    };
    b.onpointerenter = () => { ui.hoverPad = i; drawFamilyCords(); };
    b.onpointerleave = () => { if (ui.hoverPad === i) { ui.hoverPad = null; drawFamilyCords(); } };
    b.onclick = e => { if (e.detail === 0) { hit(i); $('pad' + i).focus(); } }; return b;
  }));
  requestAnimationFrame(() => { for (const [i, c] of padCanvases) drawPadWave(c, S.pads[i], null); drawFamilyCords(); });
  document.querySelectorAll('#grid .rname').forEach((b, idx) => b.classList.toggle('sel', idx === ui.pad));
  renderHandSteps(); renderSlicer(); if (fxBayVisible()) syncFxSends(); performSurface?.render();
}
function drumControls(p) {
  const spec = drumSpecOf(p);
  if (!spec) return [];
  const kitPick = el('select', { id: 'kitPick', title: 'Switch drum kit without changing patterns or captured sounds' });
  kitPick.setAttribute('aria-label', 'Drum kit');
  DRUM_KITS.forEach(k => kitPick.append(el('option', { value: String(k.id), textContent: k.name })));
  kitPick.value = String(S.kit || 0);
  kitPick.onchange = () => switchDrumKit(+kitPick.value);
  const mkNum = (id, label, field, lo, hi, log, fmt, cur) => {
    const toN = v => log ? Math.round(Math.log(Math.max(lo, Math.min(hi, v)) / lo) / Math.log(hi / lo) * 1000) : Math.round((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * 1000);
    const frN = n => log ? lo * (hi / lo) ** (n / 1000) : lo + (hi - lo) * (n / 1000);
    const out = el('output', { textContent: fmt(cur) });
    const inp = el('input', { type: 'range', id, min: 0, max: 1000, step: field === 'tune' ? Math.round(1000 / Math.max(1, hi - lo)) : 1, value: toN(cur) });
    inp.setAttribute('aria-label', `${p.name} ${label}`);
    inp.setAttribute('aria-valuetext', fmt(cur));
    const box = el('label', { className: 'num', title: `Drag sideways or use arrow keys to adjust ${label.toLowerCase()}` }, el('span', { textContent: label }), out, inp);
    let raf = 0, pending = null, from = null;
    const apply = (val, done, targetIdx = ui.pad, prevPad = null) => {
      const v = field === 'tune' ? Math.round(val) : val;
      out.textContent = fmt(v);
      inp.value = toN(v);
      inp.setAttribute('aria-valuetext', fmt(v));
      if (done) {
        cancelAnimationFrame(raf); raf = 0; pending = null;
        editDrumPad(targetIdx, { [field]: v }, { commitNow: true, audition: true, prevPad });
      } else {
        pending = { v, targetIdx };
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (pending != null) { editDrumPad(pending.targetIdx, { [field]: pending.v }, { preview: true }); pending = null; } });
      }
    };
    box.onpointerdown = e => {
      if (e.button > 0) return;
      e.preventDefault(); inp.focus({ preventScroll: true }); box.setPointerCapture(e.pointerId); audio();
      const padIdx = ui.pad, orig = S.pads[padIdx] ? clone(S.pads[padIdx]) : null;
      from = { x: e.clientX, n: +inp.value, moved: false, padIdx, orig };
    };
    box.onpointermove = e => {
      if (!from) return;
      const dx = e.clientX - from.x;
      if (!from.moved && Math.abs(dx) < 3) return;
      from.moved = true;
      const n = Math.max(0, Math.min(1000, from.n + dx * 4.5));
      apply(frN(n), false, from.padIdx);
      if (e.pointerType === 'pen') showTip(e.clientX, e.clientY, `${label} ${out.textContent}`);
    };
    box.onpointerup = () => {
      if (!from) return;
      const st = from; from = null;
      cancelAnimationFrame(raf); raf = 0; pending = null;
      clearAim();
      if (st.moved) apply(frN(+inp.value), true, st.padIdx, st.orig);
    };
    box.onpointercancel = () => {
      if (!from) return;
      const st = from; from = null;
      cancelAnimationFrame(raf); raf = 0; pending = null;
      clearAim();
      dropDrumPreview(st.padIdx);
      if (st.moved && st.orig && S.pads[st.padIdx]) {
        S.pads[st.padIdx] = st.orig;
        sync('all'); edit(); pads(); drawSong();
      }
    };
    inp.oninput = () => apply(frN(+inp.value), false);
    inp.onchange = () => apply(frN(+inp.value), true);
    inp.onkeydown = e => {
      const dir = (e.key === 'ArrowRight' || e.key === 'ArrowUp') ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowDown') ? -1 : e.key === 'PageUp' ? 3 : e.key === 'PageDown' ? -3 : 0;
      if (!dir) return;
      e.preventDefault(); audio();
      const step = field === 'tune' ? (e.shiftKey ? 1 : 2) : (e.shiftKey ? 12 : 45);
      const next = field === 'tune' ? Math.max(lo, Math.min(hi, Math.round(frN(+inp.value)) + dir * step)) : frN(Math.max(0, Math.min(1000, +inp.value + dir * step)));
      apply(next, true);
    };
    return box;
  };
  const items = [kitPick];
  if (spec.pitched) items.push(mkNum('d-tune', 'Tune', 'tune', spec.tune[0], spec.tune[1], false, semi, p.patch.p.oscTune));
  items.push(mkNum('d-tone', 'Tone', 'tone', spec.tone[0], spec.tone[1], true, hz, p.patch.p.filtCut));
  items.push(mkNum('d-decay', 'Decay', 'decay', spec.decay[0], spec.decay[1], true, sec, p.patch.p.envD));
  return [el('div', { id: 'drumSculpt', role: 'group', 'aria-label': 'Drum kit and tone sculpting' }, ...items)];
}
let wave;
/* ---------- movement: redraw the knob moves recorded inside a caught sound ---------- */
let moveMod = null, ribbon = null, redraw = null; // redraw is the open ribbon: { aid, lanes }
const ribbonBox = el('div', { id: 'ribbon' });
const moves = new WeakMap(); // reading a movement parses every recorded patch, and a recording never changes
function movementOf(p) {
  const evs = p?.changed && p.recipe?.evs;
  if (!moveMod || !evs) return null;
  if (!moves.has(evs)) moves.set(evs, moveMod.readMovement(p.recipe));
  return moves.get(evs);
}
function showRibbon(p) {
  const r = p.recipe, sr = r.sr || 44100, now = new Map((movementOf(p)?.lanes || []).map(l => [l.key, l]));
  // A knob drawn flat no longer moves. Keep its lane while the ribbon is open, so it can be drawn again.
  const kept = redraw.lanes.map(l => now.get(l.key) || { ...l, points: [{ at: 0, v: r.patch.p[l.key] ?? l.points[0].v }] });
  redraw.lanes = [...kept, ...[...now.values()].filter(l => !kept.includes(l))];
  const beats = r.hand ? 0 : r.len / sr * r.st.bpm / 60, whole = Math.round(beats); // a hand-played catch starts on the key, not on a beat
  ribbon.set({ len: r.len, sr, lanes: redraw.lanes }, { beats: Math.abs(beats - whole) < .01 ? whole : beats });
}
function redrawMoves(next) {
  const p = S.pads[ui.pad]; if (!redraw || !p?.recipe || aidOf(p) !== redraw.aid) return;
  const rec = moveMod.writeMovement(p.recipe, next), res = rec && regrowOne(rec);
  if (!res) { note('That would leave this sound silent, so nothing changed.'); showRibbon(p); return; }
  const old = { ...p }, sid = newId(), k = smp[old.sid] ? smp[old.sid].d.length / res.d.length : 1;
  smp[sid] = res; redraw.lanes = next.lanes;
  // Slices of one catch share its recording, so they move together, as they do in a Ripple.
  const same = S.pads.filter(q => q && q.sid === old.sid && (q === p || !q.frozen));
  for (const q of same) {
    q.aid = aidOf(q); q.sid = sid; q.recipe = q === p ? rec : clone(rec); q.patch = clone(rec.patch); q.changed = rec.evs.some(e => e.t === 'patch');
    if (k !== 1) { q.start = Math.min(.99, q.start * k); if (q.end < 1) q.end = Math.max(q.start + .01, Math.min(1, q.end * k)); } // a hand-played sound can ring for longer or shorter now
  }
  preserveDep(old); pruneDeps();
  sync('all'); commit(); pads(); pattern(); song(); note();
  if (k !== 1 || old.changed !== p.changed) edit(); else drawWave();
  if (!ui.playing && ctx) send({ t: 'pad', i: ui.pad });
  say(same.length > 1 ? `Movement redrawn on ${same.length} pads cut from "${p.name}".` : `Movement redrawn on "${p.name}".`);
}
function edit() {
  const p = S.pads[ui.pad], box = $('edit'), drawing = ribbonBox.contains(document.activeElement); wave = null;
  if (redraw && (redraw.aid !== aidOf(p) || !p.recipe)) redraw = movementOf(p) ? { aid: aidOf(p), lanes: [] } : null;
  if (!p) { box.replaceChildren(el('p', { className: 'dim', textContent: `Pad ${ui.pad + 1} is empty. Your next catch lands here.` }), el('div', { className: 'row' }, btn('Make a drum', () => { if (!drumMakerOpen()) openDrumMaker(); }))); return; }
  const up = () => { sync('all'); drawWave(); }, name = el('input', { type: 'text', value: p.name, maxLength: 16, id: 'pname' }); name.setAttribute('aria-label', 'Pad name');
  name.onchange = () => { p.name = name.value.trim() || 'Sound'; if (ui.editingAnc && ui.editingAnc.aid === aidOf(p)) { ui.editingAnc.name = p.name; renderRippleBar(); } commit(); pads(); pattern(); song(); };
  wave = el('canvas', { height: 56 }); let h = null; wave.setAttribute('role', 'img'); wave.setAttribute('aria-label', 'Waveform. Drag the edges to trim.');
  const at = e => { const r = wave.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.x) / r.width)); };
  const move = e => { const x = at(e); if (h === 'start') p.start = Math.min(x, p.end - .01); else p.end = Math.max(x, p.start + .01); p.start = Math.max(0, p.start); p.end = Math.min(1, p.end); up(); trim(); };
  wave.onpointerdown = e => { wave.setPointerCapture(e.pointerId); const x = at(e); h = Math.abs(x - p.start) < Math.abs(x - p.end) ? 'start' : 'end'; move(e); };
  wave.onpointermove = e => { if (h) move(e); }; wave.onpointerup = wave.onpointercancel = () => { if (h) { h = null; commit(); send({ t: 'pad', i: ui.pad }); } };
  const sl = (t, k, lo, hi, st, f) => { const o = el('output', { textContent: f(p[k]) }), r = el('input', { type: 'range', min: lo, max: hi, step: st, id: 'e-' + k }); r.value = p[k]; r.oninput = () => { p[k] = +r.value; if (k === 'start') p.start = Math.min(p.start, p.end - .01); if (k === 'end') p.end = Math.max(p.end, p.start + .01); o.textContent = f(p[k]); up(); }; r.onchange = () => { commit(); send({ t: 'pad', i: ui.pad }); }; return el('label', { className: 'p' }, el('span', {}, t, o), r); };
  const dur = v => (v * smp[p.sid].d.length / smp[p.sid].sr).toFixed(2) + ' s', trim = () => ['start', 'end'].forEach(k => { const r = $('e-' + k); r.value = p[k]; r.previousSibling.lastChild.textContent = dur(p[k]); });
  const rev = btn('Reverse', () => { p.rev = !p.rev; sync('all'); commit(); edit(); send({ t: 'pad', i: ui.pad }); }); rev.setAttribute('aria-pressed', p.rev);
  const chop = btn('Chop', () => openSlicer(ui.pad)); chop.id = 'chopBtn'; chop.title = 'Open the chop editor: cut on the hits, hear each slice, then send them to pads';
  const mov = ribbon && (redraw || movementOf(p)) ? [btn('Movement', () => { redraw = redraw ? null : { aid: aidOf(p), lanes: [] }; edit(); $('moveBtn')?.focus({ preventScroll: true }); if (redraw) ribbonBox.scrollIntoView({ block: 'nearest' }); })] : [];
  if (mov[0]) { mov[0].id = 'moveBtn'; mov[0].title = 'Redraw the knob moves inside this sound'; mov[0].setAttribute('aria-pressed', !!redraw); }
  const srcLabel = p.hit ? 'Open in Drum Maker' : !p.patch ? 'Full mix' : p.changed ? 'Open start patch' : 'Open its patch';
  const src = btn(srcLabel, () => p.hit ? (drumMakerOpen() ? loadDrumPad(ui.pad) : openDrumMaker()) : openPadPatch(p));
  src.disabled = !p.patch && !p.hit; if (src.disabled) src.title = 'Caught everything playing — no single patch rebuilds a full mix';
  const toOsc = btn('→ Osc', () => bindPadTo('osc', ui.pad)); toOsc.title = 'Use this pad as Oscillator 6th wave (pitched & FM-able)';
  const toLfo = btn('→ LFO', () => bindPadTo('lfo', ui.pad)); toLfo.title = 'Use this pad’s shape as LFO 5th contour';
  const frz = btn(p.frozen ? 'Unfreeze' : 'Freeze', () => { p.frozen = !p.frozen; commit(); pads(); edit(); renderRippleBar(); say(p.frozen ? `"${p.name}" is frozen — parent Ripples will skip it.` : `"${p.name}" unfrozen — parent Ripples will reconnect and update it.`); });
  frz.setAttribute('aria-pressed', !!p.frozen); frz.title = 'Lock pad against ancestor Ripple edits';
  const lin = padParentAids(p).length ? [btn('Lineage', () => hearLineage(ui.pad))] : [];
  const kf = p.recipe ? [btn('Follow key', () => {
    const v = SongEngine.follows(p) ? 0 : 1; delete p.kt; if (+SongEngine.follows(p) !== v) p.kt = v;
    sync('all'); commit(); edit(); song(); say(v ? `"${p.name}" moves when a song part changes key.` : `"${p.name}" stays put when a song part changes key.`);
  })] : [];
  if (kf[0]) { kf[0].setAttribute('aria-pressed', SongEngine.follows(p)); kf[0].title = 'Move this sound when a song part changes key'; }
  const rst = isKitDrumPad(p) && drumChanged(p) ? [btn('Reset drum', () => resetDrumPad(ui.pad))] : [];
  if (rst[0]) rst[0].title = 'Go back to this kit’s own sound';
  const clr = btn('Clear', () => {
    const previous = S.pads[ui.pad];
    S.pads[ui.pad] = null;
    preserveDep(previous);
    pruneDeps();
    sync('all'); commit(); pads(); edit(); pattern(); song(); renderRippleBar(); syncFxBtn();
  });
  const more = el('details', { className: 'more' }, el('summary', { textContent: '⋯', title: 'More pad actions' }), el('div', { className: 'menu' }, ...lin, frz, ...kf, rev, ...rst, clr));
  if (p.send == null) p.send = 0;
  const sendSl = sl('Send', 'send', 0, 1, .01, pct);
  sendSl.querySelector('input').oninput = () => { p.send = Math.max(0, Math.min(1, +sendSl.querySelector('input').value)); sendSl.querySelector('output').textContent = pct(p.send); sync('all'); syncFxBtn(); if (fxBayVisible()) syncFxSends(); };
  box.replaceChildren(el('div', { className: 'row' }, name, src, toOsc, toLfo, chop, ...mov, more), wave, ...(redraw ? [ribbonBox] : []), el('div', { className: 'params' }, sl('Start', 'start', 0, 1, .001, dur), sl('End', 'end', 0, 1, .001, dur), sl('Pitch', 'semi', -24, 24, 1, semi), sl('Volume', 'gain', 0, 1.5, .01, pct), sendSl), ...drumControls(p));
  drawWave();
  if (redraw) { showRibbon(p); if (drawing) ribbonBox.querySelector('.mr-well')?.focus({ preventScroll: true }); }
}
function fit(c) { const d = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * d)) c.width = Math.round(w * d); if (c.height !== Math.round(h * d)) c.height = Math.round(h * d); const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h]; }
function drawWave() {
  const p = S.pads[ui.pad]; if (!wave || !p || !smp[p.sid]) return; const [g, w, h] = fit(wave), d = smp[p.sid].d; let top = .01; for (const x of d) top = Math.max(top, Math.abs(x));
  for (let x = 0; x < w; x += 3) { let m = 0; const a = Math.floor(x / w * d.length), b = Math.floor((x + 3) / w * d.length); for (let i = a; i < b; i += 4) m = Math.max(m, Math.abs(d[i] || 0)); const y = Math.max(1, m / top * h * .44); g.fillStyle = x / w >= p.start && x / w <= p.end ? COL.sound : COL.off; g.fillRect(x, h / 2 - y, 2, y * 2); }
  g.fillStyle = COL.ink; g.fillRect(Math.max(0, p.start * w - 1), 0, 4, h); g.fillRect(Math.min(w - 4, p.end * w - 2), 0, 4, h);
}
/* ---------- chop editor: a draft of one pad's cuts. Pads change only when you send the slices ---------- */
let sl = null; // { i, sid, d, sr, hits, contour, m: [{ at, kind }] first is Start, last is End, mode, from, to (what is on screen), cur, sel, hist }
const SL_MODES = { slEqual: 'equal', slSmart: 'smart', slFree: 'free' };
const slMin = () => Math.max(64, sl.sr * .02, sl.d.length * .01); // pads store at least 1% between Start and End
const slLen = () => sl.m[sl.m.length - 1].at - sl.m[0].at;
const slRoom = () => Math.max(1, Math.floor(slLen() / slMin() + 1e-6)); // slices this selection is long enough for
const slMax = () => Math.min(4, 1 + S.pads.filter(p => !p).length, slRoom());
const slSound = () => { const n = sl.m.length - 1, gap = n > 1 ? slMin() - 1 : 1; return sl.m[0].at >= 0 && sl.m[n].at <= sl.d.length && sl.m.every((q, k) => !k || q.at - sl.m[k - 1].at >= gap); }; // in order and long enough; a pad left whole may already be shorter
const slX = at => (at - sl.from) / (sl.to - sl.from), slAt = x => sl.from + x * (sl.to - sl.from);
const slTime = n => n / sl.sr < 1 ? Math.round(n / sl.sr * 1000) + ' ms' : (n / sl.sr).toFixed(2) + ' s';
function openSlicer(i) {
  const p = S.pads[i], q = p && smp[p.sid]; if (!q) return;
  closeRewind(); closeFxBay(); closeDrumMaker(); note();
  const n = q.d.length, contour = Cuts.contour(q.d, q.sr);
  sl = { i, sid: p.sid, d: q.d, sr: q.sr, contour, hits: Cuts.hits(q.d, q.sr, contour), m: [{ at: p.start * n }, { at: p.end * n }], mode: 'smart', from: 0, to: n, cur: -1, sel: -1, hist: [] };
  $('slicer').hidden = false; $('slicer').classList.remove('cover');
  cutInto(Math.min(4, slMax()));
  $('slTitle').textContent = 'Chop ' + p.name;
  slSay(slRoom() < 2 ? 'This sound is too short to cut again, but you can still trim it.' : slMax() < 2 ? 'All eight pads are full, so you can trim this one. Clear a pad to make room for slices.'
    : sl.hits.length > 1 ? 'Tap a slice to hear it. Drag a line to move a cut, or drag anywhere else to scrub.' : 'This sound has no separate hits, so the cuts sit at quiet spots or even steps. Drag a line to move one.');
  renderSlicer(); $('slTitle').focus({ preventScroll: true });
}
function closeSlicer(refocus) {
  if (!sl) return;
  endScrub(); hush(); sl = null; slPtrs.clear(); slDrag = null; clearAim();
  $('slicer').hidden = true;
  if (refocus === true) $('chopBtn')?.focus({ preventScroll: true });
}
const slSay = t => { $('slSay').textContent = t; };
const slDraft = () => JSON.stringify([sl.m, sl.mode]);
function slKeep(was = slDraft()) { if (sl.hist[sl.hist.length - 1] !== was) sl.hist.push(was); if (sl.hist.length > 60) sl.hist.shift(); }
function slKept(was) { if (slDraft() !== was) slKeep(was); }
function settle(undo) { // finish, or take back, whatever a finger is doing. Call it before changing the list of cuts
  const g = slDrag; if (!g) return; slDrag = null; clearTimeout(g.timer); endScrub();
  if (g.k != null) { if (undo) [sl.m, sl.mode] = JSON.parse(g.was); else slKept(g.was); }
}
function undoSlicer() {
  if (!sl) return;
  settle();
  if (!sl.hist.length) { slSay('Nothing to undo in this editor. Close it to undo earlier changes.'); return; }
  hush(); [sl.m, sl.mode] = JSON.parse(sl.hist.pop()); sl.sel = -1; slSay('Undid that change.'); renderSlicer();
}
const slKind = at => sl.hits.some(h => h.at === at) ? 'hit' : 'free';
function cutInto(n) {
  const a = sl.m[0], b = sl.m[sl.m.length - 1];
  const cuts = n < 2 ? [] : sl.mode === 'equal' ? Cuts.equal(a.at, b.at, n) : Cuts.smart(sl.d, sl.sr, a.at, b.at, n, sl.hits, sl.contour, slMin());
  sl.m = [a, ...cuts.map(at => ({ at, kind: slKind(at) })), b]; sl.sel = -1;
  if (!slSound()) sl.m = [a, ...Cuts.equal(a.at, b.at, n).map(at => ({ at, kind: slKind(at) })), b]; // no room to be clever
}
function setSlices(n) { // Free keeps your cuts and adds or removes one at a time
  settle(); if (n > sl.m.length - 1 && n > slMax()) return renderSlicer();
  hush(); const was = slDraft();
  if (sl.mode !== 'free') cutInto(n);
  else {
    while (sl.m.length - 1 > n) sl.m.splice(sl.sel > 0 && sl.sel < sl.m.length - 1 ? sl.sel : sl.m.length - 2, 1), sl.sel = -1;
    while (sl.m.length - 1 < n) {
      const gap = slMin(), open = sl.cur >= 0 && sl.m.every(q => Math.abs(q.at - sl.cur) >= gap) && sl.cur > sl.m[0].at && sl.cur < sl.m[sl.m.length - 1].at;
      let at = sl.cur;
      if (!open) { let k = 0; for (let i = 1; i < sl.m.length - 1; i++) if (sl.m[i + 1].at - sl.m[i].at > sl.m[k + 1].at - sl.m[k].at) k = i;
        if (sl.m[k + 1].at - sl.m[k].at < gap * 2) { slSay('These slices are too short to cut again.'); break; }
        at = (sl.m[k].at + sl.m[k + 1].at) / 2; }
      sl.cur = -1; sl.m.push({ at, kind: 'free' }); sl.m.sort((x, y) => x.at - y.at);
    }
  }
  slKept(was);
  renderSlicer();
}
function moveCut(k, at, reach, snap = ui.snapOn) { // returns true when it lands on a new hit
  const q = sl.m[k], n = sl.d.length, end = sl.m.length - 1, gap = slMin(), was = q.at, even = sl.mode === 'equal' && (!k || k === end);
  const lo = !k ? 0 : even ? sl.m[0].at + gap * end : sl.m[k - 1].at + gap, hi = k === end ? n : even ? sl.m[end].at - gap * end : sl.m[k + 1].at - gap;
  if (lo > hi) return false; // no room to move without crossing a neighbor
  at = Math.max(lo, Math.min(hi, at));
  let to = { at, kind: 'free' };
  if (snap) {
    const edge = !k && at <= reach ? 0 : k === end && at >= n - reach ? n : -1;
    const s = edge >= 0 ? { at: edge, kind: 'free' } : Cuts.snap(sl.d, sl.sr, at, reach, sl.hits, sl.contour);
    if (s.at >= lo && s.at <= hi) to = s;
  }
  q.at = to.at; q.kind = to.kind;
  if (even) Cuts.equal(sl.m[0].at, sl.m[end].at, end).forEach((at, i) => { sl.m[i + 1] = { at, kind: slKind(at) }; }); // Equal stays equal
  else if (to.at !== was && end > 1) sl.mode = 'free';
  return to.kind === 'hit' && to.at !== was;
}
/* Sound: short overlapping grains while scrubbing, whole slices on a tap */
let scrubT = 0, lastGrain = 0;
function grain(at, gap = 45) {
  const now = performance.now(); if (!sl || !ctx || ctx.state !== 'running' || now - lastGrain < gap) return; lastGrain = now;
  const len = Math.floor(sl.sr * .09), a = Math.max(0, Math.min(sl.d.length - len, Math.round(at))); if (sl.d.length < len) return;
  const b = ctx.createBuffer(1, len, sl.sr); b.copyToChannel(sl.d.subarray(a, a + len), 0);
  const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.8, t + .004); g.gain.setValueAtTime(.8, t + .045); g.gain.linearRampToValueAtTime(0, t + .09);
  src.buffer = b; src.connect(g); g.connect(ctx.destination); src.start();
}
function duck(on) { if (speaker && ctx) speaker.gain.setTargetAtTime(on ? .25 : 1, ctx.currentTime, .02); }
function startScrub() { hush(); duck(true); clearInterval(scrubT); scrubT = setInterval(() => { if (sl && slDrag?.scrub) grain(sl.cur); }, 50); }
function endScrub() { if (!scrubT) return; clearInterval(scrubT); scrubT = 0; duck(false); }
async function hearSlice(k) {
  const mine = sl; await audio(); if (!sl || sl !== mine || k < 0 || k > sl.m.length - 2) return;
  const p = S.pads[sl.i], a = Math.round(sl.m[k].at), z = Math.round(sl.m[k + 1].at), d = sl.d.slice(a, z), n = d.length, f = Math.min(64, n >> 1);
  if (p.rev) d.reverse();
  for (let i = 0; i < f; i++) { d[i] *= i / f; d[n - 1 - i] *= i / f; }
  hush();
  const b = ctx.createBuffer(1, n, sl.sr), src = ctx.createBufferSource(), g = ctx.createGain(); b.copyToChannel(d, 0);
  src.buffer = b; src.playbackRate.value = 2 ** (p.semi / 12); g.gain.value = Math.min(1, p.gain); src.connect(g); g.connect(ctx.destination); duck(true);
  src.onended = () => { if (preview === src) { preview = null; duck(false); drawSlicer(); } };
  preview = src; Object.assign(src, { t0: ctx.currentTime, k, a, z, back: p.rev, speed: src.playbackRate.value }); src.start();
  slSay(`Slice ${k + 1}, ${slTime(z - a)}.`); drawSlicer();
}
function renderSlicer() {
  if (!sl) return;
  if (S.pads[sl.i]?.sid !== sl.sid) { closeSlicer(); note('The chop editor closed because that pad changed.'); return; }
  const n = sl.m.length - 1, max = slMax();
  for (const [id, m] of Object.entries(SL_MODES)) $(id).setAttribute('aria-pressed', sl.mode === m);
  for (let i = 1; i <= 4; i++) { $('slN' + i).setAttribute('aria-pressed', n === i); $('slN' + i).disabled = i > Math.max(max, n); }
  $('slSnap').setAttribute('aria-pressed', ui.snapOn); $('slUndo').disabled = !sl.hist.length;
  $('slIn').disabled = sl.to - sl.from <= sl.sr * .012; $('slOut').disabled = $('slFit').disabled = sl.to - sl.from >= sl.d.length - 1;
  $('slGo').textContent = n > 1 ? `Chop to ${n} pads` : 'Trim pad'; $('slGo').disabled = n > max;
  slFitPanel();
  const focus = document.activeElement?.dataset?.cut;
  $('slCuts').replaceChildren(...sl.m.map((q, k) => {
    const b = el('button', { className: 'slcut' + (k === sl.sel ? ' sel' : '') }), x = slX(q.at), name = !k ? 'Start' : k === n ? 'End' : 'Cut ' + k;
    b.dataset.cut = k; b.style.left = x * 100 + '%'; b.hidden = x < -.001 || x > 1.001;
    b.setAttribute('role', 'slider'); b.setAttribute('aria-label', name);
    b.setAttribute('aria-valuemin', 0); b.setAttribute('aria-valuemax', Math.round(sl.d.length / sl.sr * 1000)); b.setAttribute('aria-valuenow', Math.round(q.at / sl.sr * 1000));
    b.setAttribute('aria-valuetext', slTime(q.at) + (q.kind === 'hit' ? ', on a hit' : q.kind === 'quiet' ? ', at a quiet spot' : ''));
    b.onfocus = () => { if (sl && sl.sel !== k) { sl.sel = k; drawSlicer(); } };
    b.onkeydown = e => cutKey(e, k); return b;
  }));
  if (focus != null) $('slCuts').children[Math.min(focus, n)]?.focus({ preventScroll: true });
  $('slPlay').replaceChildren(...sl.m.slice(0, -1).map((q, k) => {
    const x0 = Math.max(0, slX(q.at)), x1 = Math.min(1, slX(sl.m[k + 1].at)), b = btn('▶ ' + (k + 1), () => hearSlice(k));
    b.style.left = x0 * 100 + '%'; b.style.width = Math.max(0, x1 - x0) * 100 + '%'; b.hidden = x1 <= x0;
    b.setAttribute('aria-label', `Hear slice ${k + 1}, ${slTime(sl.m[k + 1].at - q.at)}`); return b;
  }));
  drawSlicer();
}
function slFitPanel() { // stay on screen: shrink the wave first, and cover the deck when there is no room above it
  const box = $('slicer'), c = $('slWave'), room = $('deckWrap').getBoundingClientRect().top - 12;
  const others = () => {
    const cs = getComputedStyle(box), pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.rowGap || cs.gap || 0) * 2 + 8;
    return box.firstElementChild.offsetHeight + box.lastElementChild.offsetHeight + $('slPlay').offsetHeight + $('slMap').offsetHeight + pad;
  };
  if (others() + 80 > room) box.classList.add('cover'); // stays that way until reopened or resized, so it never flips mid-edit
  const cover = box.classList.contains('cover'), rest = others(); box.style.maxHeight = cover ? '' : room + 'px';
  const want = Math.max(96, Math.min(220, innerHeight * (cover ? .6 : .24)));
  c.style.height = Math.max(64, Math.min(want, (cover ? box.clientHeight : room) - rest)) + 'px';
}
function cutKey(e, k) {
  settle(); if (!sl.m[k]) return;
  const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0, hop = e.key === 'PageUp' ? 1 : e.key === 'PageDown' ? -1 : 0;
  const inner = k > 0 && k < sl.m.length - 1;
  if ((e.key === 'Delete' || e.key === 'Backspace') && inner) { e.preventDefault(); e.stopPropagation(); slKeep(); sl.m.splice(k, 1); sl.mode = 'free'; sl.sel = -1; renderSlicer(); return; }
  if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); hearSlice(Math.min(k, sl.m.length - 2)); return; }
  if ((!dir && !hop) || e.metaKey || e.ctrlKey) return;
  e.preventDefault(); e.stopPropagation();
  const at = sl.m[k].at, was = slDraft();
  if (hop) { const h = hop > 0 ? sl.hits.find(q => q.at > at + 1) : sl.hits.findLast(q => q.at < at - 1); if (h) moveCut(k, h.at, 1, true); }
  else moveCut(k, at + dir * (e.shiftKey ? sl.sr * .001 : Math.max(sl.sr * .001, (sl.to - sl.from) / 200)), 0, false);
  slKept(was); audio(); grain(sl.m[k].at);
  if (slX(sl.m[k].at) < 0 || slX(sl.m[k].at) > 1) slView(sl.m[k].at - (sl.to - sl.from) / 2, sl.to - sl.from);
  else renderSlicer();
}
function slView(from, span) {
  span = Math.max(sl.sr * .01, Math.min(sl.d.length, span));
  sl.from = Math.max(0, Math.min(sl.d.length - span, from)); sl.to = sl.from + span; renderSlicer();
}
function slZoom(k, x = null) { // toward the pointer, or the chosen cut
  const at = x != null ? slAt(x) : sl.sel >= 0 ? sl.m[sl.sel].at : sl.cur >= 0 ? sl.cur : (sl.from + sl.to) / 2, pos = x ?? .5, span = Math.max(sl.sr * .01, Math.min(sl.d.length, (sl.to - sl.from) * k));
  slView(at - pos * span, span);
}
function drawSlicer() {
  if (!sl) return; const c = $('slWave'); if (!c.clientWidth) return;
  const [g, w, h] = fit(c), d = sl.d, n = d.length, per = (sl.to - sl.from) / w, a = sl.m[0].at, z = sl.m[sl.m.length - 1].at;
  if (!sl.top) sl.top = Math.max(.01, loudest(d, 0, n));
  const playing = preview?.k ?? -1, mid = h / 2 + 5, amp = h * .42;
  sl.m.slice(0, -1).forEach((q, k) => { const x0 = slX(q.at) * w, x1 = slX(sl.m[k + 1].at) * w; if (k % 2 || k === playing) { g.fillStyle = k === playing ? tint(COL.sound, 25) : tint(COL.ink, 5); g.fillRect(x0, 0, x1 - x0, h); } });
  if (per > 6) for (let x = 0; x < w; x += 3) {
    const i0 = Math.floor(sl.from + x * per), i1 = Math.floor(sl.from + (x + 3) * per); let m = 0; const skip = Math.max(1, (i1 - i0) >> 7);
    for (let i = i0; i < i1; i += skip) m = Math.max(m, Math.abs(d[i] || 0));
    const y = Math.max(1, m / sl.top * amp); g.fillStyle = i0 >= a && i0 <= z ? COL.sound : COL.off; g.fillRect(x, mid - y, 2, y * 2);
  } else { // close enough to see the wave itself, with its zero line
    g.fillStyle = COL.grid; g.fillRect(0, mid, w, 1); g.strokeStyle = COL.sound; g.lineWidth = 1.6; g.beginPath();
    for (let i = Math.floor(sl.from); i <= Math.ceil(sl.to) && i < n; i++) { const x = (i - sl.from) / per, y = mid - d[i] / sl.top * amp; i === Math.floor(sl.from) ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
  }
  const rulerHeight = 14;
  for (const q of sl.hits) { const x = slX(q.at) * w; if (x >= 0 && x <= w) { g.globalAlpha = ui.snapOn ? 1 : .35; g.fillStyle = COL.time; g.fillRect(x - 1, rulerHeight, 2, 4 + q.s * 9); g.globalAlpha = 1; } }
  if (sl.cur >= 0) { g.fillStyle = tint(COL.ink, 53); g.fillRect(slX(sl.cur) * w, 0, 1, h); }
  if (preview?.k != null && ctx) { const done = (ctx.currentTime - preview.t0) * sl.sr * preview.speed, at = preview.back ? preview.z - done : preview.a + done; if (at >= preview.a && at <= preview.z) { g.fillStyle = COL.time; g.fillRect(slX(at) * w, 0, 2, h); } }
  g.fillStyle = COL.gauge; g.fillRect(0, 0, w, rulerHeight);
  g.fillStyle = COL.off; g.fillRect(0, rulerHeight - 1, w, 1);
  g.font = `10px ${COL.fontMono}`;
  const wanted = Math.max(.01, per * 52 / sl.sr);
  const decade = 10 ** Math.floor(Math.log10(wanted));
  const interval = [1, 2, 2.5, 5, 10].map(x => x * decade).find(x => x >= wanted);
  const digits = Math.abs(interval * 100 - Math.round(interval * 100)) > 1e-8 ? 3 : 2;
  const to = sl.to / sl.sr;
  for (let tick = Math.ceil(sl.from / sl.sr / interval - 1e-8); tick * interval <= to + 1e-8; tick++) {
    const time = tick * interval, x = Math.round(slX(time * sl.sr) * w);
    g.fillStyle = COL.off; g.fillRect(Math.min(x, w - 1), rulerHeight - 5, 1, 5);
    const label = time.toFixed(digits) + 's';
    if (x + 4 + g.measureText(label).width <= w) { g.fillStyle = COL.ink; g.fillText(label, x + 4, 10); }
  }
  g.font = `700 12px ${COL.fontUI}`;
  sl.m.forEach((q, k) => {
    const x = Math.max(1, Math.min(w - 2, slX(q.at) * w)); if (slX(q.at) < -.001 || slX(q.at) > 1.001) return;
    const hot = q.kind === 'hit' ? COL.time : q.kind === 'quiet' ? COL.mod : '#F7F2EB', held = slDrag?.k === k;
    const hx = Math.max(8, Math.min(w - 8, x)), hy = h - 10, size = k === sl.sel || held ? 8 : 6;
    g.fillStyle = hot; g.fillRect(Math.round(x) - (held ? 1 : 0), rulerHeight, held ? 3 : 1, h - rulerHeight);
    g.beginPath(); g.moveTo(hx, hy - size); g.lineTo(hx + size, hy);
    g.lineTo(hx, hy + size); g.lineTo(hx - size, hy); g.closePath(); g.fill();
    g.fillStyle = COL.gauge; g.fillRect(Math.round(hx), hy - size + 3, 1, size * 2 - 6);
    if (held) { const t = (q.kind === 'hit' ? 'Hit · ' : q.kind === 'quiet' ? 'Quiet · ' : '') + slTime(q.at), tw = g.measureText(t).width + 12, lx = x + tw + 8 < w ? x + 6 : x - tw - 6; g.fillStyle = tint(COL.lip, 93); g.fillRect(lx, 35, tw, 21); g.fillStyle = hot; g.fillText(t, lx + 6, 50); }
  });
  g.font = `700 10px ${COL.fontMono}`;
  sl.m.slice(0, -1).forEach((q, k) => {
    const left = Math.max(0, slX(q.at) * w), right = Math.min(w, slX(sl.m[k + 1].at) * w);
    const label = String(k + 1).padStart(2, '0'), width = Math.ceil(g.measureText(label).width) + 8;
    if (right - left < width + 4) return;
    const x = Math.ceil(left) + 3;
    g.fillStyle = COL.gauge; g.fillRect(x, 16, width, 14);
    g.strokeStyle = COL.off; g.lineWidth = 1; g.strokeRect(x + .5, 16.5, width - 1, 13);
    g.fillStyle = COL.ink; g.fillText(label, x + 4, 27);
  });
  const mc = $('slMap'), [q, mw, mh] = fit(mc); q.fillStyle = COL.off;
  for (let x = 0; x < mw; x += 3) { const y = Math.max(.5, loudest(d, Math.floor(x / mw * n), Math.floor((x + 3) / mw * n)) / sl.top * mh * .45); q.fillRect(x, mh / 2 - y, 2, y * 2); }
  q.fillStyle = COL.time; for (const m of sl.m.slice(1, -1)) q.fillRect(m.at / n * mw, 0, 1, mh);
  q.strokeStyle = COL.ink; q.lineWidth = 2; q.strokeRect(sl.from / n * mw + 1, 1, Math.max(4, (sl.to - sl.from) / n * mw - 2), mh - 2);
}
const slPtrs = new Map(); let slDrag = null;
{
  const c = $('slWave'), at = e => { const r = c.getBoundingClientRect(); return (e.clientX - r.x) / r.width; };
  c.onpointerdown = e => {
    if (!sl || e.button > 0) return; e.preventDefault(); c.setPointerCapture(e.pointerId); audio();
    slPtrs.set(e.pointerId, at(e));
    if (slPtrs.size === 2) { settle(true); hush(); const [a, b] = [...slPtrs.values()]; slDrag = { pinch: [slAt(a), slAt(b)] }; renderSlicer(); return; }
    if (slPtrs.size > 2 || slDrag) return;
    const w = c.clientWidth, x = at(e) * w, reach = e.pointerType === 'touch' ? 22 : 12; let k = -1, near = reach;
    sl.m.forEach((q, i) => { const far = Math.abs(slX(q.at) * w - x); if (far < near || (far === near && i === sl.sel)) { near = far; k = i; } });
    if (k >= 0) { sl.sel = k; slDrag = { k, was: slDraft(), off: slX(sl.m[k].at) * w - x, x0: e.clientX, px: reach, moved: false }; hush(); drawSlicer(); }
    else { sl.cur = Math.max(0, Math.min(sl.d.length - 1, slAt(at(e)))); const g = slDrag = { x0: e.clientX, scrub: false }; g.timer = setTimeout(() => { if (slDrag === g) { g.scrub = true; startScrub(); } }, 260); drawSlicer(); }
  };
  c.onpointermove = e => {
    if (!sl || !slPtrs.has(e.pointerId)) return; slPtrs.set(e.pointerId, at(e)); const g = slDrag; if (!g) return;
    if (g.pinch) { if (slPtrs.size < 2) return; const [x0, x1] = [...slPtrs.values()], [s0, s1] = g.pinch; if (Math.abs(x1 - x0) < .02 || (s1 - s0) * (x1 - x0) <= 0) return; const span = (s1 - s0) / (x1 - x0); slView(s0 - x0 * span, span); return; }
    if (!g.moved && Math.abs(e.clientX - g.x0) < 4) return; g.moved = true;
    const w = c.clientWidth;
    if (g.k != null) { const per = (sl.to - sl.from) / w; if (moveCut(g.k, slAt(at(e) + g.off / w), Math.min(sl.sr * .12, 10 * per), ui.snapOn && !e.altKey)) grain(sl.m[g.k].at, 70); renderSlicer(); }
    else { if (!g.scrub) { g.scrub = true; clearTimeout(g.timer); startScrub(); } sl.cur = Math.max(0, Math.min(sl.d.length - 1, slAt(at(e)))); if (g.scrub) grain(sl.cur); drawSlicer(); }
  };
  const end = e => {
    if (!slPtrs.delete(e.pointerId) || !sl) return; const g = slDrag; if (!g) return;
    if (g.pinch) { if (!slPtrs.size) slDrag = null; return; } // the last finger of a pinch does nothing on its way out
    const tap = e.type === 'pointerup' && !g.moved && !g.scrub; settle(e.type !== 'pointerup'); renderSlicer();
    if (g.k != null) { $('slCuts').children[g.k]?.focus({ preventScroll: true }); if (e.type === 'pointerup' && g.moved) hearSlice(Math.min(g.k, sl.m.length - 2)); }
    else if (tap) { const k = sl.m.findIndex((q, i) => i < sl.m.length - 1 && sl.cur >= q.at && sl.cur < sl.m[i + 1].at); if (k >= 0) hearSlice(k); else slSay('That part is trimmed off. Drag Start or End to bring it back.'); }
  };
  c.onpointerup = c.onpointercancel = c.onlostpointercapture = end;
  c.addEventListener('wheel', e => { if (!sl) return; e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) slView(sl.from + e.deltaX / c.clientWidth * (sl.to - sl.from), sl.to - sl.from); else slZoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .006), at(e)); }, { passive: false });
  const mp = $('slMap'), pan = e => { const r = mp.getBoundingClientRect(), span = sl.to - sl.from; slView((e.clientX - r.x) / r.width * sl.d.length - span / 2, span); };
  mp.onpointerdown = e => { if (!sl) return; e.preventDefault(); mp.setPointerCapture(e.pointerId); pan(e); }; mp.onpointermove = e => { if (sl && mp.hasPointerCapture(e.pointerId)) pan(e); };
  for (const [id, mode] of Object.entries(SL_MODES)) $(id).onclick = () => { settle(); if (sl.mode === mode) return renderSlicer(); hush(); slKeep(); sl.mode = mode; if (mode !== 'free') cutInto(sl.m.length - 1); slSay(mode === 'smart' ? 'Cuts land on the strongest hits near an even split.' : mode === 'equal' ? 'Every slice is the same length.' : 'Your cuts stay where you put them. Tap a spot, then choose a higher number to cut there.'); renderSlicer(); };
  for (let i = 1; i <= 4; i++) $('slN' + i).onclick = () => setSlices(i);
  $('slIn').onclick = () => slZoom(.5); $('slOut').onclick = () => slZoom(2); $('slFit').onclick = () => slView(0, sl.d.length);
  $('slUndo').onclick = undoSlicer; $('slClose').onclick = () => closeSlicer(true);
  // Steps that played the whole pad now play its slices, at the times they were heard, with the same accents, FX steps and part mutes
  const keepPhrase = (p, i, to, e, sec) => {
    const n = to.length, perStep = 15 / S.bpm * 2 ** (p.semi / 12), sw = Math.max(0, Math.min(100, S.swing || 0)) / 300;
    const off = to.map((_, k) => (p.rev ? e[n] - e[k + 1] : e[k] - e[0]) * sec / perStep), tight = new Set(), used = new Set(), moved = new Set(); let played = false;
    S.pats.forEach((rows, b) => {
      const row = rows[i], acc = S.acc[b][i], fxs = S.fxSteps[b][i]; if (!row) return;
      played = true; const laid = Cuts.lay(row, off, sw); laid.tight.forEach(k => tight.add(k));
      for (const t of to) rows[t] = S.acc[b][t] = S.fxSteps[b][t] = 0;
      for (const h of laid.hits) { used.add(h.k); if (Math.abs(h.by) * 15 / S.bpm > .02) moved.add(h.k); rows[to[h.k]] |= 1 << h.at; if (acc >> h.from & 1) S.acc[b][to[h.k]] |= 1 << h.at; if (fxs >> h.from & 1) S.fxSteps[b][to[h.k]] |= 1 << h.at; }
      for (const part of S.song) if (part.pat === b) for (const t of to) part.mute = part.mute >> i & 1 ? part.mute | 1 << t : part.mute & ~(1 << t);
    });
    const idle = played ? to.map((_, k) => k).filter(k => !used.has(k)) : [], list = ks => ks.map(k => 'abcd'[k]).join(', '), many = (ks, one, more) => ks.length > 1 ? more : one;
    const why = (ks, text) => ks.length ? `${many(ks, 'Slice', 'Slices')} ${list(ks)} ${many(ks, 'has', 'have')} no steps: ${text} Play ${many(ks, 'it', 'them')} on ${many(ks, 'pad', 'pads')} ${ks.map(k => to[k] + 1).join(', ')}.` : '';
    return { played, text: [why(idle.filter(k => tight.has(k)), 'too close to the slice before.'), why(idle.filter(k => !tight.has(k)), 'your pattern restarts the pad before getting that far.'),
      moved.size ? `${many([...moved], 'Slice', 'Slices')} ${list([...moved].sort())} ${many([...moved], 'was', 'were')} cut between steps, so ${many([...moved], 'it plays', 'they play')} a little early or late.` : ''].filter(Boolean).join(' ') };
  };
  $('slGo').onclick = () => {
    settle(); if (!slSound()) { slSay('Two cuts are too close together. Move one, or choose fewer slices.'); return renderSlicer(); }
    const p = S.pads[sl.i], i = sl.i, len = sl.d.length, e = sl.m.map(q => q.at / len), n = e.length - 1, free = S.pads.map((q, k) => q ? -1 : k).filter(k => k >= 0);
    if (free.length < n - 1) return renderSlicer();
    const base = p.name.slice(0, 13), aid = aidOf(p), to = [i, ...free.slice(0, n - 1)], laid = n < 2 ? null : keepPhrase(p, i, to, e, len / sl.sr); closeSlicer(); ui.pad = i;
    if (n < 2) { p.start = e[0]; p.end = e[1]; } else to.forEach((t, k) => { S.pads[t] = { ...clone(p), aid, name: `${base} ${'abcd'[k]}`, start: e[k], end: e[k + 1] }; });
    sync('all'); commit(); pads(); edit(); pattern(); song(); $('pad' + i).focus({ preventScroll: true });
    say(n < 2 ? `Trimmed "${p.name}".` : `Chopped to pads ${to.map(t => t + 1).join(', ')}.${laid.played ? ' ' + (laid.text || 'Your pattern now plays the slices.') : ''}`);
    if (laid?.text) note(laid.text);
  };
}
function setSnap(on) { ui.snapOn = on; $('tapeSnap').setAttribute('aria-pressed', on); if (sl) renderSlicer(); if (ui.rewind) drawTape(); say(on ? 'Snap on. Cuts and loops stick to hits.' : 'Snap off.'); }
$('slSnap').onclick = $('tapeSnap').onclick = () => setSnap(!ui.snapOn);

function launchPat(i, remote = false) {
  if (!remote) remoteHost?.localCue();
  if (ui.playing && ui.mode === 'song') {
    if (!remote) { ui.editPat = i; pattern(); say(`Editing Pattern ${'ABCD'[i]} while the song plays.`); }
    return;
  }
  if (ui.playing && ui.mode === 'loop') {
    send({ t: 'queue', pat: i });
    ui.queued = i === ui.playPat ? null : i; patternChrome();
    say(ui.queued == null ? `Staying on Pattern ${'ABCD'[i]}.` : `Pattern ${'ABCD'[i]} starts next bar.`);
  } else {
    ui.playPat = ui.editPat = i; pattern();
  }
}
function setStepState(r, s, on, acc, fx = !!(S.fxSteps[ui.editPat][r] >> s & 1)) { // a step keeps its FX mark unless told otherwise
  const p = ui.editPat;
  const added = on && !(S.pats[p][r] & (1 << s));
  if (on) S.pats[p][r] |= 1 << s; else S.pats[p][r] &= ~(1 << s);
  if (on && acc) S.acc[p][r] |= 1 << s; else S.acc[p][r] &= ~(1 << s);
  if (on && fx) S.fxSteps[p][r] |= 1 << s; else S.fxSteps[p][r] &= ~(1 << s);
  sync('all'); if (added && S.pads[r]) did('step', r); commit(); pattern(); song(); syncFxBtn();
}
function fxStepNote() { // a mark nobody can hear needs a reason
  if (S.fx?.on === false) note('Pad FX is bypassed, so FX steps stay dry.', btn('Turn on Pad FX', () => { dispatchFxAction({ type: 'toggleFx', on: true }); note(); }));
  else if (S.fx?.wet === 0) note('Pad FX Wet is at 0%, so FX steps stay dry. Open FX to raise it.');
}
/* ---------- Pencil and trackpad ---------- */
const penTip = $('penTip'), penAim = $('penAim');
let aimOwner = null, aimTarget = null;
function showTip(x, y, text, firm = false, aim = false, pressure = null) {
  penTip.hidden = false;
  penTip.textContent = text;
  penTip.classList.toggle('firm', firm);
  penTip.style.setProperty('--pen-p', pressure == null ? '0' : String(Math.max(0, Math.min(1, pressure)).toFixed(3)));
  penTip.dataset.pressure = pressure == null ? '' : '1';
  penTip.style.left = Math.max(85, Math.min(innerWidth - 85, x)) + 'px';
  penTip.style.top = (y < 58 ? y + 58 : y - 20) + 'px';
  penAim.hidden = !aim;
  penAim.style.left = x + 'px'; penAim.style.top = y + 'px';
}
function clearAim() {
  aimOwner = aimTarget = null;
  penAim.hidden = penTip.hidden = true;
  penTip.classList.remove('firm');
  penTip.style.removeProperty('--pen-p');
  delete penTip.dataset.pressure;
  for (const j of document.querySelectorAll('.jack.aim')) j.classList.remove('aim');
}
function hoverAim(e) {
  if (e.buttons || (e.pointerType !== 'pen' && !(e.pointerType === 'mouse' && e.shiftKey))) return;
  const owner = e.pointerType + ':' + e.pointerId;
  const jack = e.target.closest('.jack');
  const c = e.target;
  const map = c.closest('#dmMap');
  const target = ui.ear ? null : jack && !ui.armed ? jack : map ? map :
    c.matches('#m-filter canvas,#perfXY,#deskXY') && !document.body.classList.contains('hidevals') ? c : null;
  // Some pen moves skip pointerout. Clear only on a change of control or pointer.
  if (aimOwner && (aimOwner !== owner || aimTarget !== target)) clearAim();
  if (!target) return;
  aimOwner = owner;
  aimTarget = target;
  if (jack) {
    for (const [id, j] of Object.entries(jacks)) j.classList.toggle('aim', fits(jack.dataset.j, id));
    return;
  }
  if (c.id === 'perfXY' && $('shapeTarget').value !== 'mix') return;
  const r = target.getBoundingClientRect(), mix = c.id === 'perfXY' || c.id === 'deskXY', inset = mix ? 12 : 8; // the same insets as a drag, so the preview is what a touch gives
  if (map) { // the Drum Maker names the sound under the tip before it is struck
    const stop = c.closest('.dmStop');
    showTip(e.clientX, e.clientY, stop ? drumVoice(stop.dataset.v).name : drumBlend((e.clientX - r.x) / r.width * 100, (e.clientY - r.y) / r.height * 100).name, false, true);
    return;
  }
  const x = Math.max(0, Math.min(1, (e.clientX - r.left - inset) / (r.width - inset * 2)));
  const y = Math.max(0, Math.min(1, 1 - (e.clientY - r.top - inset) / (r.height - inset * 2)));
  showTip(e.clientX, e.clientY, mix ? mixReadout(wholeMix(x, y)) : Math.round(40 * 350 ** x) + ' Hz · Peak ' + pct(y), false, true);
}
function samples(e) {
  const points = e.getCoalescedEvents?.();
  return points?.length ? points : [e];
}

// Only guard editing surfaces. The other hand can still play keys, pads and cues.
const drawingSurface = '#mods canvas,.num,.mvpad,#edit canvas,#slWave,#slMap,#perfXY,#deskXY,#dmMap,#liveTape,#bigTape,#grid [data-s],#handSteps [data-hs],#wireModeBtn,#patJunction,.mod h3';
let penContact = null;
const ignoredTouches = new Set();
function penGuard(e) {
  const down = e.type === 'pointerdown', end = e.type === 'pointerup' || e.type === 'pointercancel';
  if (down) clearAim();
  if (e.pointerType === 'pen') {
    if (down && e.target.closest(drawingSurface)) penContact = e.pointerId;
    if (end && e.pointerId === penContact) { penContact = null; clearAim(); }
    if (e.type === 'pointermove' && penContact == null) hoverAim(e);
  } else if (e.pointerType === 'touch') {
    if (down) {
      ignoredTouches.delete(e.pointerId);
      if (penContact != null && e.target.closest(drawingSurface)) ignoredTouches.add(e.pointerId);
    }
    if (ignoredTouches.has(e.pointerId)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (end) ignoredTouches.delete(e.pointerId);
    }
  } else if (e.type === 'pointermove' && penContact == null) hoverAim(e);
}
for (const type of ['pointerdown','pointermove','pointerup','pointercancel']) addEventListener(type, penGuard, { capture:true, passive:false });
// A compatibility mouse pointer can leave the previous control after the pen has moved.
addEventListener('pointerout', e => { if (aimOwner === e.pointerType + ':' + e.pointerId) clearAim(); });
addEventListener('keyup', e => { if (e.key === 'Shift' && aimOwner?.startsWith('mouse:')) clearAim(); });
addEventListener('blur', () => { penContact = null; ignoredTouches.clear(); clearAim(); });
addEventListener('scroll', clearAim, true);

// Preview one row in the DOM. Only commit once on lift, so cancel and Undo are safe.
function paintSteps(e, b, row, first) {
  e.preventDefault();
  const box = b.parentElement, pat = ui.editPat;
  const buttons = [...box.querySelectorAll('[data-s],[data-hs]')];
  const cells = buttons.slice(box.id === 'grid' ? row * 16 : 0).slice(0, 16);
  const centre = c => { const r = c.getBoundingClientRect(); return r.x + r.width / 2; };
  // On a phone the hand strip wraps. Stay on the physical line where the stroke began.
  const wrap = cells[0].offsetTop !== cells[15].offsetTop;
  const lo = wrap && first >= 8 ? 8 : 0, hi = wrap ? lo + 7 : 15;
  const start = centre(cells[lo]), pitch = (centre(cells[hi]) - start) / (hi - lo);
  const orig = S.pats[pat][row], origAcc = S.acc[pat][row], origFx = S.fxSteps[pat][row];
  let hits = orig, accents = origAcc, throws = origFx, lastStep = first, swept = false;
  const fxOn = ui.fxBrush || e.altKey, force = !fxOn && (e.shiftKey || ui.accBrush);
  const mark = (s, on, accent, fx) => {
    const mask = 1 << s;
    hits = on ? hits | mask : hits & ~mask;
    accents = on && accent ? accents | mask : accents & ~mask;
    throws = on && fx ? throws | mask : throws & ~mask;
    cells[s].setAttribute('aria-pressed', on);
    cells[s].classList.toggle('acc', on && accent);
    cells[s].classList.toggle('fxs', on && fx);
  };
  let peak = false;
  const sample = p => {
    const s = Math.max(lo, Math.min(hi, lo + Math.round((p.clientX - start) / pitch)));
    if (s !== lastStep) peak = false;
    peak ||= p.pressure > .55; // a natural lift relaxes pressure before pointerup
    const firm = force || peak;
    if (s !== first) swept = true;
    if (swept) {
      for (let i = Math.min(lastStep, s); i <= Math.max(lastStep, s); i++) {
        mark(i, true, i === lastStep && s !== lastStep ? !!(accents & 1 << i) : firm || fxOn && !!(origAcc & 1 << i), fxOn || !!(origFx & 1 << i));
      }
    } else {
      const accented = !!(origAcc & 1 << s);
      if (fxOn) mark(s, true, accented || peak, !(origFx & 1 << s));
      else mark(s, firm || !(orig & 1 << s), firm && !(force && accented), !!(origFx & 1 << s));
    }
    lastStep = s;
    const strong = !!(accents & 1 << s);
    showTip(p.clientX, p.clientY, 'Step ' + (s + 1) + ' · ' + (fxOn ? throws & 1 << s ? 'FX' : 'FX off' : strong ? 'Accent' : hits & 1 << s ? 'Hit' : 'Off'), strong, false, p.pressure);
  };
  const move = p => { if (p.pointerId === e.pointerId) for (const point of samples(p)) sample(point); };
  const end = p => {
    if (p.pointerId != null && p.pointerId !== e.pointerId) return;
    events.abort(); ui.stepPress--; clearAim();
    if (p.type === 'pointerup' && pat === ui.editPat && b.isConnected && (orig !== hits || origAcc !== accents || origFx !== throws)) {
      S.pats[pat][row] = hits; S.acc[pat][row] = accents; S.fxSteps[pat][row] = throws;
      sync('all'); if ((hits & ~orig) && S.pads[row]) did('step', row); commit(); song(); syncFxBtn();
      if (throws & ~origFx) fxStepNote();
    }
    pattern();
  };
  const events = new AbortController(), opts = { signal: events.signal };
  box.setPointerCapture(e.pointerId); ui.stepPress++;
  box.addEventListener('pointermove', move, opts);
  for (const type of ['pointerup','pointercancel','lostpointercapture']) box.addEventListener(type, end, opts);
  addEventListener('blur', end, opts);
  sample(e);
}

function bindStepGestures(b, r, s) {
  let downY = null, dragged = false, pressing = false;
  const endPress = () => { downY = null; if (pressing) { pressing = false; ui.stepPress = Math.max(0, ui.stepPress - 1); } };
  b.onpointerdown = e => { if (e.button > 0) return;
    if (e.pointerType === 'pen') return paintSteps(e, b, r, s);
    downY = e.clientY; dragged = false; if (!pressing) { pressing = true; ui.stepPress++; } };
  b.onpointermove = e => {
    if (downY == null) return;
    const dy = e.clientY - downY;
    if (Math.abs(dy) < 10) return;
    dragged = true; endPress();
    setStepState(r, s, true, dy < 0);
  };
  b.onpointerup = b.onpointercancel = endPress;
  b.onclick = e => {
    endPress();
    if (dragged) { dragged = false; return; }
    const p = ui.editPat, isOn = !!(S.pats[p][r] >> s & 1), isAcc = !!(S.acc[p][r] >> s & 1);
    if (ui.fxBrush || e.altKey) { const throwIt = !(isOn && S.fxSteps[p][r] >> s & 1); setStepState(r, s, true, isAcc, throwIt); if (throwIt) fxStepNote(); }
    else if (ui.accBrush || e.shiftKey) setStepState(r, s, true, !isOn || !isAcc);
    else setStepState(r, s, !isOn, false);
  };
}
function syncGrooveUI() {
  const sw = S.swing || 0;
  if ($('swing')) { $('swing').value = sw; $('swing').setAttribute('aria-valuetext', sw + '%'); }
  if ($('swingO')) $('swingO').textContent = sw + '%';
  if ($('accBrush')) $('accBrush').setAttribute('aria-pressed', !!ui.accBrush);
  if ($('fxStepBrush')) $('fxStepBrush').setAttribute('aria-pressed', !!ui.fxBrush);
  syncWanderUI();
}
function keepFocus(rebuild) { // rebuilding a list of controls must not drop a keyboard user back to the top of the page
  const was = document.activeElement, path = [];
  let at = was;
  while (at && !at.id && at.parentElement) { path.unshift([...at.parentElement.children].indexOf(at)); at = at.parentElement; }
  const kb = kbFocus; rebuild();
  if (!was || was.isConnected || !at || !at.id || (!kb && was.tagName === 'SELECT')) return;
  path.reduce((n, i) => n && n.children[i], $(at.id))?.focus?.({ preventScroll: true }); kbFocus = kb;
}
function editPattern(i) {
  if (wander && wander.pat !== i) cancelWander();
  ui.editPat = i;
  if (!ui.playing) { ui.playPat = i; ui.editLock = false; }
  else if (ui.mode === 'loop') ui.editLock = i !== ui.playPat;
  pattern();
}
let patJunction, junctionState;
// What the music is doing right now, for the railway diagrams. Null when nothing is sounding.
function musicFeed(n = ui.snap) {
  if (!n || ui.ear || (!n.playing && n.quiet)) return null;
  const signals = {}, swing = {}, r2 = v => Math.round(v * 100) / 100;
  OUTS.forEach((id, i) => {
    const d = n.scopes?.[i]; if (!d) return;
    let m = 0; for (let k = isCtl(i) ? d.length - 9 : 0; k < d.length; k += isCtl(i) ? 1 : 8) m = Math.max(m, Math.abs(d[k]));
    signals[id] = r2(Math.min(1, m)); if (isCtl(i)) swing[id] = r2(Math.max(-1, Math.min(1, n.v[i] || 0)));
  });
  return {
    bpm: S.bpm, step: n.playing ? n.step % 16 : -1, bar: n.bar, level: r2(Math.min(1, (n.mixMeter || 0) * 1.7)), signals, swing, hits: [...new Set(n.hits)],
    pads: S.pads.map(p => p && { name: p.name, bright: r2(padAcousticDNA(p).edge), length: r2(Math.min(1, ((p.end ?? 1) - (p.start ?? 0)) * (smp[p.sid]?.d.length || 0) / (smp[p.sid]?.sr || 44100) / 2)) }),
  };
}
let lastJunctionMusic = 0;
function syncPatJunction() {
  const { playing, mode, playPat: current, queued, editPat: editing, snap } = ui;
  const step = playing && snap?.playing ? snap.step % 16 : -1;
  const fill = playing && $('deskFill').getAttribute('aria-pressed') === 'true';
  const old = junctionState;
  const now = performance.now(), live = playing && !$('patJunction').hidden && now - lastJunctionMusic > 65;
  if (!live && old && old.playing === playing && old.mode === mode && old.current === current && old.queued === (queued ?? null) &&
      old.editing === editing && old.step === step && old.fill === fill) return;
  junctionState = { playing, mode, current, queued: queued ?? null, editing, step, fill };
  if (live) lastJunctionMusic = now;
  syncRail();
  patJunction?.update({ ...junctionState, music: playing ? musicFeed() : null });
}
function patternChrome() {
  syncGrooveUI();
  syncPatJunction();
  keepFocus(() => {
    $('tabs').replaceChildren(el('span', { className: 'patlbl', textContent: 'Edit' }), ...'ABCD'.split('').map((n, i) => {
      const b = btn(n, () => editPattern(i));
      b.id = 'tab' + i; b.setAttribute('aria-pressed', i === ui.editPat); b.setAttribute('aria-label', `Edit pattern ${n}`); return b;
    }));
    $('launch').replaceChildren(...'ABCD'.split('').map((n, i) => {
      const b = btn(n, () => launchPat(i)); b.id = 'go' + i; b.classList.toggle('queued', i === ui.queued); b.setAttribute('aria-pressed', i === ui.playPat); return b;
    }));
    $('cue').replaceChildren(el('span', { className: 'patlbl', textContent: 'Play' }), ...'ABCD'.split('').map((n, i) => {
      const b = btn(n, () => launchPat(i)); b.id = 'cue' + i; b.classList.toggle('queued', i === ui.queued); b.setAttribute('aria-pressed', i === ui.playPat); b.setAttribute('aria-label', `Play or queue pattern ${n}`); return b;
    }));
    const mismatch = ui.playing && ui.mode === 'loop' && ui.editPat !== ui.playPat;
    const nudgeOn = $('dareNudge') && !$('dareNudge').hidden && !mismatch;
    const patL = 'ABCD'[ui.editPat], playL = 'ABCD'[ui.playPat];
    $('patWarn').hidden = !mismatch;
    if ($('patHint')) $('patHint').hidden = mismatch || nudgeOn;
    if ($('editLock')) {
      $('editLock').hidden = mismatch;
      $('editLock').textContent = ui.editLock ? 'Locked' : 'Lock edit';
      $('editLock').setAttribute('aria-pressed', !!ui.editLock);
      $('editLock').title = ui.editLock ? 'Unlock so the grid follows the playing pattern' : 'Keep editing this pattern while another pattern plays';
      $('editLock').onclick = () => { ui.editLock = !ui.editLock; patternChrome(); say(ui.editLock ? `Locked editor on Pattern ${patL}.` : `Editor now follows the playing pattern.`); };
    }
    if (mismatch) $('patWarn').replaceChildren(`Hearing ${playL}`, btn(`Play ${patL}`, () => launchPat(ui.editPat)), btn(`Follow ${playL}`, () => { ui.editLock = false; ui.editPat = ui.playPat; pattern(); }));
    else if ($('patHint')) $('patHint').textContent = ui.editLock ? `Locked on Pattern ${patL}` : (ui.playing && ui.mode === 'loop' ? `Pattern ${patL} · follows Play` : `${patL} · Tap a step or drag up to accent`);
    $('copyP').textContent = 'Copy to ' + 'ABCD'[(ui.editPat + 1) % 4];
    const hsSync = $('handPatSync');
    if (hsSync) {
      hsSync.hidden = !mismatch;
      if (mismatch) { hsSync.textContent = `Edit ${playL}`; hsSync.title = `Switch Steps to playing Pattern ${playL}`; }
    }
    syncPerfUI();
  });
}
function pattern() { keepFocus(drawPattern); }
function drawPattern() {
  patternChrome();
  const k = [];
  for (let r = 0; r < 8; r++) {
    const rn = el('button', { textContent: S.pads[r] ? S.pads[r].name : 'Pad ' + (r + 1), className: 'rname' + (S.pads[r] ? '' : ' dim') + (r === ui.pad ? ' sel' : ''), title: `Select pad ${r + 1}` });
    rn.dataset.track = trackNumber(r);
    rn.onclick = () => hit(r);
    k.push(rn);
    for (let s = 0; s < 16; s++) {
      const isOn = !!(S.pats[ui.editPat][r] >> s & 1), isAcc = isOn && !!(S.acc[ui.editPat][r] >> s & 1), isFx = isOn && !!(S.fxSteps[ui.editPat][r] >> s & 1), isW = wander?.pat === ui.editPat && wander.touched.has(r + ':' + s);
      const b = el('button', { className: (s % 8 < 4 ? 'b' : '') + (isAcc ? ' acc' : '') + (isFx ? ' fxs' : '') + (isW ? ' wandered' : ''), title: 'Tap on/off · Drag up or Shift-click for Accent · Alt-click for FX · Pen: sweep to paint, press to accent' });
      b.dataset.r = r; b.dataset.s = s; b.setAttribute('aria-label', `${S.pads[r] ? S.pads[r].name : 'Pad ' + (r + 1)}, step ${s + 1}${isAcc ? ', accented' : ''}${isFx ? ', FX send' : ''}`); b.setAttribute('aria-pressed', isOn);
      bindStepGestures(b, r, s);
      k.push(b);
    }
  }
  $('grid').replaceChildren(...k, ...S.pads.map((p, i) => p && signalButton(i)).filter(Boolean));
  if (ui.held) syncHeld();
  renderHandSteps();
}
function renderHandSteps() {
  const box = $('handSteps'); if (!box) return;
  const r = ui.pad, p = S.pads[r], patL = 'ABCD'[ui.editPat];
  const lbl = el('span', { id: 'handStepLbl', textContent: `${patL} · ${p ? p.name : 'Pad ' + (r + 1)}` });
  const mismatch = ui.playing && ui.mode === 'loop' && ui.editPat !== ui.playPat;
  const syncBtn = el('button', { id: 'handPatSync', hidden: !mismatch, textContent: `Edit ${'ABCD'[ui.playPat]}`, title: `Switch Steps to playing Pattern ${'ABCD'[ui.playPat]}`, onclick: () => { ui.editLock = false; ui.editPat = ui.playPat; pattern(); } });
  const btns = [];
  for (let s = 0; s < 16; s++) {
    const isOn = !!(S.pats[ui.editPat][r] >> s & 1), isAcc = isOn && !!(S.acc[ui.editPat][r] >> s & 1), isFx = isOn && !!(S.fxSteps[ui.editPat][r] >> s & 1);
    const b = el('button', { className: (s % 8 < 4 ? 'b' : '') + (isAcc ? ' acc' : '') + (isFx ? ' fxs' : ''), textContent: s + 1, title: 'Tap on/off · Drag up or Shift-click for Accent · Alt-click for FX · Pen: sweep to paint, press to accent' });
    b.dataset.hs = s; b.setAttribute('aria-pressed', isOn);
    b.setAttribute('aria-label', `Pattern ${patL}, ${p ? p.name : 'Pad ' + (r + 1)}, step ${s + 1}${isAcc ? ', accented' : ''}${isFx ? ', FX send' : ''}`);
    bindStepGestures(b, r, s);
    btns.push(b);
  }
  box.replaceChildren(lbl, syncBtn, ...btns);
}
function setHandMode(mode) {
  ui.hand = mode;
  $('mKeys').setAttribute('aria-pressed', mode === 'keys');
  $('mSteps').setAttribute('aria-pressed', mode === 'steps');
  $('keys').hidden = mode !== 'keys';
  $('handSteps').hidden = mode !== 'steps';
  if (mode === 'steps') renderHandSteps();
}
const bars = () => S.song.reduce((a, b) => a + b.bars, 0);
let paint = null;
function setMuteCell(c, i, r, val) {
  const b = S.song[i]; if (!b) return;
  const cur = !!(b.mute >> r & 1);
  if (cur === val) return;
  b.mute ^= 1 << r;
  c.classList.toggle('off', val);
  c.setAttribute('aria-label', `${S.pads[r] ? S.pads[r].name : 'Pad ' + (r + 1)} in ${b.name}, ${val ? 'silent' : 'playing'}`);
  if (paint) paint.changed = true;
  const timetable = mareyMod?.computeTimetableSpans(S.song, S.pats, S.pads);
  if (timetable) {
    for (let j = Math.max(0, i - 1); j <= Math.min(S.song.length - 1, i + 1); j++) drawPart(j, timetable.parts[j]);
  } else drawPart(i);
  sync('all');
}
addEventListener('pointermove', e => {
  if (!paint) return;
  const c = document.elementFromPoint(e.clientX, e.clientY)?.closest('.cell');
  if (c && !c.disabled && c.dataset.bi != null) setMuteCell(c, +c.dataset.bi, +c.dataset.r, paint.mute);
});
addEventListener('pointerup', () => { if (!paint) return; const p = paint; paint = null; if (p.changed) { if (p.mute) did('mute'); commit(true); } });
addEventListener('pointercancel', () => { if (!paint) return; const p = paint; paint = null; if (p.changed) commit(true); });
/* Each part is a strip of tape: every hit drawn as its pad's silhouette, at the length you will hear it. */
ui.songZoom = 48;
const songZoomButtons = $('songZoom').querySelectorAll('button');
for (const button of songZoomButtons) button.onclick = () => {
  ui.songZoom = +button.dataset.z;
  for (const option of songZoomButtons) option.setAttribute('aria-pressed', option === button);
  song();
};

function drawPart(i, partSpan = mareyMod?.computeTimetableSpans(S.song, S.pats, S.pads).parts[i]) {
  const b = S.song[i], box = $('blk' + i), c = box?.querySelector('.ptape'); if (!b || !c || !c.clientWidth) return;
  const [g, w, h] = fit(c), barW = w / b.bars, stepW = barW / 16, barSec = 240 / S.bpm;
  const sw = Math.max(0, Math.min(100, S.swing || 0)) / 100 / 3;
  if (b.mv) {
    const dim = g.createLinearGradient(0, 0, w, 0);
    for (let k = 0; k < 17; k++) dim.addColorStop(k / 16, tint(COL.gauge, 78 * (1 - SongEngine.move(b.mv, k / 16))));
    g.fillStyle = dim; g.fillRect(0, 0, w, h);
  }
  g.font = `600 9px ${COL.fontMono}`;
  g.textBaseline = partSpan ? 'alphabetic' : 'top';
  for (let k = 0; k < b.bars; k++) {
    const x = Math.round(k * barW);
    if (k) {
      g.fillStyle = COL.grid; g.fillRect(x, 0, 1, h);
      g.fillStyle = COL.off; g.fillRect(x, 0, 1, 6);
    }
    if (!partSpan && barW >= 30) {
      g.fillStyle = COL.hair;
      g.fillText(String(k + 1).padStart(2, '0'), x + 4, 2);
    }
  }
  const cells = [...box.querySelectorAll('.cell')];
  const rowYs = cells.map(cell => cell.offsetTop - c.offsetTop + cell.offsetHeight / 2);
  for (const y of rowYs) {
    g.fillStyle = COL.grid; g.fillRect(0, Math.round(y), w, 1);
  }
  if (partSpan) mareyMod.drawTimetableContinuity(g, { w, h, partSpan, rowYs, col: COL });
  for (const cell of cells) {
    const r = +cell.dataset.r, y = rowYs[r], room = cell.offsetHeight * .86;
    const p = S.pads[r], steps = S.pats[b.pat][r], accs = S.acc[b.pat]?.[r] || 0, sil = steps && p ? silhouette(p) : null; if (!sil) continue;
    const hits = []; for (let k = 0; k < b.bars * 16; k++) if (steps >> k % 16 & 1) hits.push(k);
    const muted = !!(b.mute >> r & 1);
    hits.forEach((k, j) => { // a pad cuts itself off when it plays again
      const posX = st => (st + (st & 1 ? sw : 0)) * stepW;
      const x = posX(k), end = j + 1 < hits.length ? posX(hits[j + 1]) - .5 : w;
      const isAcc = !!(accs >> k % 16 & 1);
      const lead = p.rev && sil.shown > 1e-3 ? (sil.sec / sil.shown - sil.sec) / barSec * barW : 0;
      const hitH = room * (isAcc ? Math.min(1, .38 + p.gain * .92) : Math.min(.78, .22 + p.gain * .62));
      g.fillStyle = muted ? COL.off : COL.sound;
      g.save(); g.beginPath(); g.rect(x, y - room / 2, Math.max(1, end - x), room); g.clip();
      traceSilhouette(g, sil, p.rev, x + lead, y, Math.max(3, sil.sec / barSec * barW), hitH);
      if (isAcc && !muted) { g.fillStyle = COL.time; g.fillRect(Math.round(x), Math.round(y - hitH / 2), 2, Math.max(3, Math.round(hitH))); }
      g.restore();
    });
  }
  if (b.mv) { // The move dims the bed while the hits retain their signal colors.
    const vol = b.mv[0] === 'v', y = k => 3 + (1 - SongEngine.move(b.mv, k / 16)) * (h - 6), line = () => { for (let k = 0; k < 17; k++) g.lineTo(k / 16 * w, y(k)); };
    g.strokeStyle = vol ? COL.time : COL.mod; g.lineWidth = 3; g.lineJoin = 'round'; g.beginPath(); line(); g.stroke();
    g.font = `700 11px ${COL.fontUI}`; g.fillStyle = g.strokeStyle; g.textBaseline = 'bottom'; g.fillText(vol ? 'Volume' : 'Filter', 6, h - 4);
  }
}
/* Moves: drag a line across a part to shape its filter or volume. While the song plays you hear it as you draw. */
function setDraw(on) { ui.draw = on ? { k: 'f', i: -1 } : null; $('drawMv').setAttribute('aria-pressed', on); song(); if (on) say('Drag across a part to draw. Or use Tab to reach a part, then arrow keys.'); }
function drawBar() {
  const d = ui.draw, b = S.song[d.i];
  const kind = (k, n) => { const x = btn(n, () => { d.k = k; song(); }); x.setAttribute('aria-pressed', d.k === k); return x; };
  const seg = el('div', { className: 'seg' }, kind('f', 'Filter'), kind('v', 'Volume')); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'What the line moves');
  const conv = b?.mv && b.mv[0] !== d.k ? [btn(`Switch ${b.name} to ${d.k === 'f' ? 'Filter' : 'Volume'}`, () => { b.mv = d.k + b.mv.slice(1); sync('all'); commit(); song(); })] : [];
  const clr = btn('Clear', () => { delete b.mv; sync('all'); commit(); song(); }); clr.disabled = !b?.mv; if (b) clr.setAttribute('aria-label', 'Clear the move in ' + b.name);
  return [seg, el('span', { textContent: d.k === 'f' ? 'Drag across a part. High is open, low is muffled.' : 'Drag across a part. High is full, low is silent.' }), ...conv, clr];
}
function movePad(b, i) {
  const c = el('div', { className: 'mvpad', tabIndex: 0 }), d = ui.draw; let at = 0, from = null, before = null;
  const heights = () => [...(b.mv || 'fzzzzzzzzzzzzzzzzz').slice(1)].map(x => parseInt(x, 36));
  const put = hs => { b.mv = d.k + hs.map(x => x.toString(36)).join(''); drawPart(i); sync('all'); };
  const tell = () => { const k = b.mv ? b.mv[0] : d.k, v = Math.round(heights()[at] / 35 * 100); c.setAttribute('aria-label', `${b.name} ${k === 'f' ? 'filter' : 'volume'} line, point ${at + 1} of 17. Left and right choose a point, up and down move it.`); c.setAttribute('aria-valuenow', v); c.setAttribute('aria-valuetext', `Point ${at + 1}, ${v}%`); };
  const pick = () => { if (d.i !== i) { d.i = i; $('rule').replaceChildren(...drawBar()); } };
  const done = () => { if (!partMove(b.mv)) delete b.mv; if (b.mv !== before) commit(); song(); };
  c.setAttribute('role', 'slider'); c.setAttribute('aria-valuemin', 0); c.setAttribute('aria-valuemax', 100); tell();
  const spot = e => { const r = c.getBoundingClientRect(); return [Math.max(0, Math.min(16, (e.clientX - r.left) / r.width * 16)), Math.max(0, Math.min(35, Math.round((1 - (e.clientY - r.top - 3) / (r.height - 6)) * 35)))]; };
  const stroke = e => {
    const to = spot(e), a = from || to, hs = heights(), lo = Math.round(Math.min(a[0], to[0])), hi = Math.round(Math.max(a[0], to[0]));
    for (let k = lo; k <= hi; k++) hs[k] = Math.round(to[0] === a[0] ? to[1] : a[1] + (to[1] - a[1]) * Math.max(0, Math.min(1, (k - a[0]) / (to[0] - a[0]))));
    from = to; put(hs);
  };
  c.onpointerdown = e => { if (e.button > 0) return; e.preventDefault(); before = b.mv; d.i = i; c.setPointerCapture(e.pointerId); from = null; stroke(e); };
  c.onpointermove = e => { if (from) for (const p of samples(e)) stroke(p); };
  c.onpointerup = c.onpointercancel = c.onlostpointercapture = () => { if (from) { from = null; done(); } };
  c.onfocus = pick;
  c.onkeydown = e => {
    const mv = { ArrowUp: 1, ArrowDown: -1, PageUp: 7, PageDown: -7 }[e.key], go = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!mv && !go) return; e.preventDefault(); e.stopPropagation(); pick();
    if (go) at = Math.max(0, Math.min(16, at + go)); else { before = b.mv; const hs = heights(); hs[at] = Math.max(0, Math.min(35, hs[at] + mv)); put(hs); if (!partMove(b.mv)) delete b.mv; if (b.mv !== before) commit(true); drawPart(i); $('rule').replaceChildren(...drawBar()); }
    tell();
  };
  return c;
}
function drawSong() {
  if (ui.view !== 'song') return;
  const timetable = mareyMod?.computeTimetableSpans(S.song, S.pats, S.pads);
  S.song.forEach((_, i) => drawPart(i, timetable?.parts[i]));
}
let songAt = -1;
function showJump(n) {
  const to = n.playing && n.jump != null ? n.jump : -1; if (to === showJump.at) return; showJump.at = to;
  let bar = 0; S.song.forEach((b, i) => { $('blk' + i)?.querySelector('.ride')?.classList.toggle('queued', bar === to); bar += b.bars; });
}
function partProgress(snap, index) {
  let bar = snap.bar;
  for (let k = 0; k < index; k++) bar -= S.song[k].bars;
  return Math.max(0, Math.min(1, (bar + snap.step % 16 / 16) / S.song[index].bars));
}
function songHead(n) { // the playhead crosses the part that is playing
  const i = n.playing && n.mode === 'song' ? n.block : -1, b = S.song[i], was = songAt; songAt = b ? i : -1;
  if (was >= 0 && was !== songAt) { const old = $('blk' + was)?.querySelector('.phead'); if (old) old.hidden = true; }
  if (!b || ui.view !== 'song') return;
  const box = $('blk' + i), head = box?.querySelector('.phead'); if (!head) return;
  head.hidden = false;
  head.style.left = partProgress(n, i) * 100 + '%';
  if (was === songAt || paint) return;
  // follow the song only if the part that just ended was on screen, so scrolling away to edit stays put
  const view = $('lanes').parentElement, v = view.getBoundingClientRect(), left = $('lanes').firstElementChild.getBoundingClientRect().right + 3, on = e => { const r = e?.getBoundingClientRect(); return !!r && r.right > left + 8 && r.left < v.right - 8; };
  const r = box.getBoundingClientRect(); if ((was < 0 || on($('blk' + was))) && (r.right > v.right || r.left < left)) view.scrollBy({ left: r.left - left, behavior: calm ? 'auto' : 'smooth' });
}
function keyNote() { // say plainly what a key change leaves alone
  if (!S.song.some(b => b.tr)) return '';
  const tape = S.pads.filter((p, i) => p && !p.recipe && S.song.some(b => b.tr && S.pats[b.pat][i])).map(p => p.name);
  return 'Key moves sounds caught with their patch. Drums' + (tape.length ? ` and ${tape.join(', ')} (recorded) stay put.` : ' stay put.');
}
function song() { keepFocus(drawParts); }
function drawParts() {
  const b = bars(), t = Math.round(b * 240 / S.bpm); $('len').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} / 1:00 · ${b === 1 ? '1 bar' : b + ' bars'}${t >= 60 ? ' ✓' : ''}`;
  const mine = S.pads.some(p => p && !isKitDrumPad(p));
  $('rule').replaceChildren('The song plays only your pads. ', mine ? keyNote() || 'Each strip shows every hit. Tap or drag across a row to mute it.' : el('b', { textContent: 'Your patch is not on a pad yet, so catch it first or it will be missing here.' }));
  if (ui.draw) $('rule').replaceChildren(...drawBar()); $('rule').classList.toggle('drawing', !!ui.draw);
  const names = el('div', { className: 'names' }, el('span'), ...S.pads.map((p, i) => {
    const label = p?.name || 'Empty';
    const b = btn(label, () => {
      // Follow an instrument without auditioning it or changing the mix.
      ui.pad = i;
      pads(); edit();
    });
    b.className = 'lanePad';
    b.dataset.track = trackNumber(i);
    b.title = 'Select pad ' + (i + 1) + ' · ' + label;
    b.setAttribute('aria-label', b.title);
    return b;
  }));
  $('lanes').replaceChildren(names, ...S.song.map((b, i) => {
    const ch = f => () => { f(); sync('all'); commit(); song(); };
    const keyed = !!b.tr || S.pads.some((p, r) => S.pats[b.pat][r] && SongEngine.follows(p));
    const sel = el('select', {}, ...'ABCD'.split('').map((n, v) => el('option', { textContent: (keyed && b.bars < 3 ? '' : 'Pattern ') + n, value: v }))); sel.value = b.pat; sel.setAttribute('aria-label', b.name + ' pattern'); sel.onchange = ch(() => { b.pat = +sel.value; });
    const key = keyed ? [el('select', { className: 'pkey', title: 'Move this part to a new home note. Drums and recordings stay put.' }, ...PART_KEYS.map(([v, n]) => el('option', { textContent: 'Key ' + n, value: v })))] : [];
    if (keyed) { key[0].value = b.tr || 0; key[0].setAttribute('aria-label', b.name + ' key'); key[0].onchange = ch(() => { const v = partKey(+key[0].value); if (v) b.tr = v; else delete b.tr; }); }
    const nm = el('input', { type: 'text', className: 'bname', value: b.name, maxLength: 16 }); nm.setAttribute('aria-label', 'Part name');
    nm.onchange = () => { b.name = nm.value.trim() || 'Part ' + (i + 1); commit(); song(); };
    const dup = btn('⧉', ch(() => { if (S.song.length >= 32) return; S.song.splice(i + 1, 0, { ...clone(b), id: 'b' + Date.now().toString(36) + (bid++), name: (b.name + ' 2').slice(0, 16) }); }));
    dup.setAttribute('aria-label', 'Duplicate ' + b.name); dup.title = 'Duplicate part'; dup.disabled = S.song.length >= 32;
    const less = btn('−', ch(() => { b.bars = Math.max(1, b.bars - 1); })), more = btn('+', ch(() => { b.bars = Math.min(16, b.bars + 1); })), x = btn('×', ch(() => { S.song.splice(i, 1); }));
    less.setAttribute('aria-label', 'Shorter'); more.setAttribute('aria-label', 'Longer'); x.setAttribute('aria-label', 'Remove ' + b.name); x.disabled = S.song.length < 2; less.disabled = b.bars < 2;
    const box = el('div', { className: 'blk', id: 'blk' + i }, el('div', { className: 'top' }, el('div', { className: 'row' }, nm, dup, x), el('div', { className: 'row psel' }, sel, ...key), el('div', { className: 'row' }, less, el('span', { className: 'bars', textContent: b.bars === 1 ? '1 bar' : b.bars + ' bars' }), more, rideButton(b, i))));
    box.style.flex = `0 0 ${Math.max(ui.songZoom === 28 ? 96 : 132, b.bars * ui.songZoom)}px`;
    const roll = el('canvas', { className: 'ptape' }); roll.setAttribute('aria-hidden', 'true'); box.append(roll, el('i', { className: 'phead', hidden: true }));
    if (ui.draw) box.append(movePad(b, i));
    for (let r = 0; r < 8; r++) {
      const has = S.pats[b.pat][r] && S.pads[r], off = b.mute >> r & 1;
      const c = el('button', { className: 'cell' + (off ? ' off' : ''), disabled: !has });
      c.dataset.bi = i; c.dataset.r = r; c.style.gridRow = r + 2;
      c.setAttribute('aria-label', `${S.pads[r] ? S.pads[r].name : 'Pad ' + (r + 1)} in ${b.name}, ${off ? 'silent' : 'playing'}`);
      c.onpointerdown = e => { if (c.disabled || e.button > 0) return; e.preventDefault(); paint = { mute: !(S.song[i].mute >> r & 1), changed: false }; setMuteCell(c, i, r, paint.mute); };
      c.onclick = e => { if (e.detail === 0 && !c.disabled) { const val = !(S.song[i].mute >> r & 1); setMuteCell(c, i, r, val); if (val) did('mute'); commit(true); } };
      box.append(c);
    }
    return box; }));
  syncRailPad(); syncRail(); drawSong();
}

/* ---------- guide & predict-then-repair challenges ---------- */
const STEPS = [
 ['play', 'Hear it.', 'Press Play loop and listen for the repeating beat.', 'play', 'patch'],
 ['cable', 'Make it move.', 'Connect LFO Out to Filter Sweep. Listen for the sound opening and closing.', 'm-lfo', 'patch'],
 ['shape', 'Shape the note.', 'Drag the middle dot on the Envelope screen. Low plucks, high sings.', 'm-env', 'patch'],
 ['capture', 'Keep it.', 'Press Catch to save the bar you just heard.', 'capture', 'patch'],
 ['step', 'Play it back.', 'Turn on a step in a sound’s row in Pattern.', 'grid', 'pads'],
 ['mute', 'Take something away.', 'In the song, silence a sound in one part. What you remove makes its return matter.', 'lanes', 'song'],
 ['song', 'Hear the whole thing.', 'Stop the loop, then play the song to the end. Listen for the muted sound’s return.', 'play', 'song'],
];
const reachesOut = () => S.patch.cables.includes('amp.out>out.in') || (S.patch.cables.includes('amp.out>fx.in') && S.patch.cables.includes('fx.out>out.in'));
const CHALLENGES = [
 { title: 'Challenge 1/5 · Filter Sweep', preset: 'Rubber bass', captureStep: true,
   predict: 'If we plug LFO Out into Filter Sweep, what changes?',
   choices: [['Notes change pitch', false], ['Tone gets brighter & darker', true]],
   apply() { if (!S.patch.cables.includes('lfo.out>filter.mod')) S.patch.cables.push('lfo.out>filter.mod'); },
   sayRight: 'Right — Sweep moves filter brightness up and down, not pitch.',
   sayWrong: 'Listen — pitch stayed steady; Sweep moves brightness up and down.',
   capturePrompt: 'Press Catch to save a sweeping bar onto a pad (so you can compare it with the steady bass).',
   repairPrompt: 'Repair: unplug LFO Out from Filter Sweep to make the bass steady again.',
   fixed: () => !S.patch.cables.includes('lfo.out>filter.mod') && S.patch.cables.includes('osc.out>filter.in') && S.patch.cables.includes('filter.out>amp.in') && reachesOut(),
   doneSay: 'Clean! Catch this steady bar too to alternate both versions in your song.' },
 { title: 'Challenge 2/5 · Broken Wire', preset: 'Glass bell', showWorkingFirst: true,
   workingPrompt: 'Hear Glass bell working first. Next, predict what happens if we unplug Filter Out from Amp In.',
   predict: 'If we unplug Filter Out from Amp In, what will you hear?',
   choices: [['Total silence', true], ['Raw unfiltered sound', false]],
   apply() { S.patch.cables = S.patch.cables.filter(c => c !== 'filter.out>amp.in'); },
   sayRight: 'Right — without that cable, sound never reaches the Amp.',
   sayWrong: 'Listen — total silence, because the sound never reaches the Amp.',
   repairPrompt: 'Repair: reconnect Filter Out to Amp In to bring Glass bell back.',
   fixed: () => S.patch.cables.includes('filter.out>amp.in') && reachesOut(),
   doneSay: 'Fixed! You traced a silent signal path and restored it.' },
 { title: 'Challenge 3/5 · Pluck vs. Sing', preset: 'Rubber bass',
   predict: 'If we pull Envelope Decay and Sustain all the way down, how will the notes feel?',
   choices: [['Short, sharp plucks', true], ['Long, smooth notes', false]],
   apply() { S.patch.p.envD = .04; S.patch.p.envS = 0; },
   sayRight: 'Right — low Decay and Sustain shut each note off fast.',
   sayWrong: 'Listen — low Decay and Sustain turn each note into a short pluck.',
   repairPrompt: 'Repair: drag the middle dot on the Envelope screen up, until Sustain passes 50% and each note sings.',
   fixed: () => S.patch.p.envS >= .5 && S.patch.cables.includes('osc.out>filter.in') && S.patch.cables.includes('filter.out>amp.in') && reachesOut(),
   doneSay: 'Nice — Sustain controls whether a synth voice plucks or holds.' },
 { title: 'Challenge 4/5 · Same Rhythm, Different Wire', kind: 'wire',
   base: () => mk({ notes: [0, 0, 3, 0, 5, 3, 1, 2], on: 255, oscWave: 2, filtCut: 950, filtRes: .45, filtMod: .45, lfoRate: 2.5, lfoShape: 0, envA: .005, envD: .4, envS: .75, envR: .25, ampLevel: .8 }, ['lfo.out>filter.mod']),
   ampPatch: () => mk({ notes: [0, 0, 3, 0, 5, 3, 1, 2], on: 255, oscWave: 2, filtCut: 1600, filtRes: .2, filtMod: 0, lfoRate: 2.5, lfoShape: 0, envA: .005, envD: .4, envS: .75, envR: .25, ampLevel: .9 }, ['lfo.out>amp.mod']),
   fixed: () => S.patch.cables.includes('lfo.out>amp.mod') && !S.patch.cables.includes('lfo.out>filter.mod') && reachesOut(),
   doneSay: 'Hear the difference? Same LFO rhythm — Filter sweeps brightness; Amp pumps volume.' },
 { title: 'Challenge 5/5 · What Moved?', kind: 'moved',
   base: () => mk({ notes: [0, 0, 3, 0, 5, 3, 1, 2], on: 0b11111011, oscWave: 2, filtCut: 1600, filtRes: .25, filtMod: .4, lfoRate: 4.5, lfoShape: 0, envA: .004, envD: .35, envS: .4, envR: .25 }),
   trials: [
     { id: 'Filter', say: 'Filter Cutoff dropped from 1600 Hz to 320 Hz.', apply: p => { p.p.filtCut = 320; p.p.filtRes = .6; } },
     { id: 'Oscillator', say: 'Oscillator wave switched from bright Saw to smooth Sine.', apply: p => { p.p.oscWave = 0; } },
     { id: 'LFO', say: 'LFO Out was patched into Filter Sweep (4.5 Hz wobble).', apply: p => { if (!p.cables.includes('lfo.out>filter.mod')) p.cables.push('lfo.out>filter.mod'); } },
     { id: 'Nothing', say: 'Nothing changed! Good catch — trust your ears, not the bar flip.', apply: () => {} },
   ] },
];
// The FM wave. These knobs are only stored in patches that use it, so every older song keeps the patches it had.
const FM = { fmRatio: 2, fmAmt: .3, fmFall: 1, fmTail: .2 };
// An older copy of the app would open these as silent or noisy sounds, so songs and links that use FM say version 2 and it refuses them.
const formatOf = x => /\\?"oscWave\\?":6\b|seq\.acc>|\\?"p\\?":\{[^}]*\\?"acc\\?":\[/.test(typeof x === 'string' ? x : JSON.stringify(x)) ? 2 : 1;
const CLAMP = { oscWave: [0, 6, 1], oscTune: [-24, 24, 1], oscMod: [0, 1], oscNoise: [0, 1], fmRatio: [.25, 16], fmAmt: [0, 1], fmFall: [.02, 4], fmTail: [0, 1], lfoRate: [.05, 30], lfoShape: [0, 4, 1], envA: [.001, 2], envD: [.02, 3], envS: [0, 1], envR: [.02, 4], filtMode: [0, 2, 1], filtCut: [40, 14000], filtRes: [0, 1], filtMod: [-1, 1], fxMode: [0, 2, 1], scale: [0, 4, 1], fxTime: [0, 1], fxFeed: [0, 1], fxMix: [0, 1], ampLevel: [0, 1], outVol: [0, 1] };
function sanitizePatch(raw) {
  if (!raw || typeof raw !== 'object' || !raw.p || !Array.isArray(raw.cables)) return null;
  const base = mk({});
  const p = { ...base.p };
  if (Array.isArray(raw.p.notes) && raw.p.notes.length === 8) p.notes = raw.p.notes.map(x => Math.max(0, Math.min(10, Math.round(+x || 0))));
  if (Array.isArray(raw.p.acc) && raw.p.acc.length === 8) p.acc = raw.p.acc.map(x => { const v = +x; return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1; });
  if (typeof raw.p.on === 'number') p.on = (raw.p.on | 0) & 255;
  for (const [k, [lo, hi, int]] of Object.entries(CLAMP)) {
    const v = raw.p[k] == null && k in FM ? NaN : +raw.p[k]; if (Number.isFinite(v)) p[k] = Math.max(lo, Math.min(hi, int ? Math.round(v) : v));
  }
  const cleanSrc = s => s && typeof s === 'object' && typeof s.sid === 'string' ? {
    sid: s.sid.slice(0, 32), aid: String(s.aid || s.sid).slice(0, 32), name: String(s.name || 'Pad').slice(0, 16),
    start: Math.max(0, Math.min(.99, +s.start || 0)), end: Math.max(.01, Math.min(1, s.end == null ? 1 : +s.end)),
    semi: Math.max(-24, Math.min(24, Math.round(+s.semi || 0))), rev: !!s.rev
  } : null;
  if (raw.p.oscSrc) p.oscSrc = cleanSrc(raw.p.oscSrc);
  if (raw.p.lfoSrc) p.lfoSrc = cleanSrc(raw.p.lfoSrc);
  const cables = [...new Set(raw.cables.filter(c => typeof c === 'string' && c.includes('>')).map(c => c.split('>')).filter(([o, i]) => OUTS.includes(o) && INS.includes(i)).map(([o, i]) => o + '>' + i))].slice(0, 18);
  return { p, cables };
}
function encodePuzzle(obj) {
  const s = JSON.stringify({ ...obj, v: formatOf(obj) }); if (s.length > 1800) return null;
  return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodePuzzle(hash) {
  try {
    if (!hash.startsWith('#puzzle=') || hash.length > 2600) return null;
    let raw = hash.slice(8).replace(/-/g, '+').replace(/_/g, '/');
    raw += '='.repeat((4 - raw.length % 4) % 4);
    const obj = JSON.parse(decodeURIComponent(escape(atob(raw))));
    if (!obj || ![1, 2].includes(obj.v)) return null;
    const ok = sanitizePatch(obj.ok), bad = sanitizePatch(obj.bad);
    if (!ok || !bad) return null;
    for (const q of [ok, bad]) for (const k of ['oscSrc', 'lfoSrc']) if (q.p[k] && !smp[q.p[k].sid]) delete q.p[k]; // sounds do not travel in a puzzle link
    return { ok, bad };
  } catch (e) { return null; }
}
function puzzleMatches(cur, ok) {
  if (!cur || !ok) return false;
  const c1 = [...cur.cables].sort().join('|'), c2 = [...ok.cables].sort().join('|');
  if (c1 !== c2) return false;
  const a = cur.p, b = ok.p;
  // Only what can be heard counts: follow the cables back from Out, and skip knobs on modules that never reach it
  const reach = new Set(['out']); for (let n = 0; n !== reach.size;) { n = reach.size; for (const c of ok.cables) { const [o, i] = c.split('>'); if (reach.has(i.split('.')[0])) reach.add(o.split('.')[0]); } }
  const used = port => ok.cables.some(c => c.split('>').includes(port)), melody = reach.has('seq') && used('seq.pitch');
  const counts = k => k === 'scale' ? melody : k === 'oscMod' ? reach.has('osc') && used('osc.mod') : k === 'filtMod' ? reach.has('filter') && used('filter.mod')
    : k in FM ? reach.has('osc') && b.oscWave === 6 : reach.has(k.startsWith('filt') ? 'filter' : k.slice(0, k.startsWith('fx') ? 2 : 3));
  if (reach.has('seq') && (a.on & 255) !== (b.on & 255)) return false;
  if (melody && a.notes.some((n, i) => b.on >> i & 1 && n !== b.notes[i])) return false;
  if (reach.has('seq') && used('seq.acc')) {
    for (let i = 0; i < 8; i++) if ((b.on >> i & 1) && Math.abs((a.acc?.[i] ?? 1) - (b.acc?.[i] ?? 1)) > 0.12) return false;
  }
  for (const k of ['oscWave', 'oscTune', 'lfoShape', 'filtMode', 'fxMode', 'scale']) if (counts(k) && (a[k] || 0) !== (b[k] || 0)) return false;
  const logK = new Set(['filtCut', 'lfoRate', 'envA', 'envD', 'envR', 'fmFall']);
  for (const [k, [lo, hi, int]] of Object.entries(CLAMP)) {
    if (int || !counts(k)) continue;
    const va = a[k] ?? FM[k] ?? 0, vb = b[k] ?? FM[k] ?? 0;
    if (k === 'fmRatio') { if (Math.abs(va / vb - 1) > .03) return false; continue; } // the ratio is a kind of tuning, so it has to be close
    if (k === 'outVol') { if (Math.abs(va - vb) > .25) return false; continue; } // loudness is taste, silence is not
    if (/^env[ADR]$/.test(k) && Math.abs(va - vb) < .01) continue; // nobody hears 10 ms
    if (logK.has(k)) { if (Math.abs(Math.log(Math.max(1e-4, va) / Math.max(1e-4, vb))) > 0.25) return false; }
    else { if (Math.abs(va - vb) > (hi - lo) * 0.1) return false; }
  }
  return true;
}
function startMakePuzzle() {
  stopDare(); // first, so your own version is what comes back
  flushSave();
  if (!ui.ch) ui.chSnap = { patch: clone(S.patch), live: ui.live };
  stopProbe(); view('patch'); ui.live = true; sync('all'); transport();
  ui.ch = { kind: 'makePuzzle', ok: clone(S.patch) };
  hist(); guide();
}
function openFriendPuzzle(pz) {
  stopDare(); // first, so your own version is what comes back
  flushSave();
  if (!ui.ch) ui.chSnap = { patch: clone(S.patch), live: ui.live };
  stopProbe(); view('patch');
  // Start on the working target (blind), matching "Your friend hears the working target first", without auto-starting suspended audio
  S.patch = clone(pz.ok); ui.cable = null; ui.live = true;
  ui.ch = { kind: 'friendPuzzle', ok: pz.ok, bad: pz.bad, hearing: 'target', savedMine: clone(pz.bad), blind: true, hidevals: true, solved: false };
  sync('patch'); sync('all'); controls(); wires(); transport(); hist();
  if (ctx && ctx.state === 'running' && (!ui.playing || ui.mode !== 'loop')) play('loop');
  guide();
}
function applyEar() {
  const blind = !!(ui.ch && (ui.ch.step === 'predict' || ui.ch.blind));
  const hide = !!(ui.ch && ui.ch.hidevals);
  document.body.classList.toggle('ear', ui.ear || blind);
  $('patJunction').style.opacity = ui.ear || blind ? '.28' : '';
  document.body.classList.toggle('hidevals', hide);
  $('earBtn').setAttribute('aria-pressed', ui.ear);
}
function loadChallenge(i, trialIdx) {
  clearMutedCable(true); clearWildCable(true); cancelWander(true);
  stopDare(); // first, so your own version is what comes back
  flushSave();
  const ch = CHALLENGES[i];
  if (!ui.ch) ui.chSnap = { patch: clone(S.patch), live: ui.live };
  stopProbe(); view('patch'); ui.cable = null; ui.live = true;
  if (ch.kind === 'wire') {
    S.patch = ch.base();
    ui.ch = { i, kind: 'wire', step: 'guess', blind: true, hidevals: true, right: null };
  } else if (ch.kind === 'moved') {
    const ti = trialIdx != null ? trialIdx % ch.trials.length : Math.floor(Math.random() * ch.trials.length);
    S.patch = ch.base();
    ui.ch = { i, kind: 'moved', step: 'listen', trial: ti, blind: false, hidevals: false, right: null };
  } else {
    S.patch = clone(PRESETS[ch.preset]);
    ui.ch = { i, step: ch.showWorkingFirst ? 'working' : 'predict', right: null };
  }
  sync('patch'); sync('all'); controls(); wires(); transport(); hist();
  if (!ui.playing || ui.mode !== 'loop') play('loop');
  guide();
}
function exitChallenge(restore) {
  clearMutedCable(!!restore); clearWildCable(!!restore); cancelWander(!!restore);
  const snap = ui.chSnap;
  ui.ch = null; ui.chSnap = null;
  if (location.hash.startsWith('#puzzle=')) history.replaceState(null, '', location.pathname + location.search);
  if (restore && snap) {
    stopProbe(); S.patch = clone(snap.patch); ui.live = snap.live; ui.cable = null;
    const now = JSON.stringify(S), bare = j => JSON.stringify({ ...JSON.parse(j), done: 0 });
    if (!ui.sharedSnap && bare(now) !== bare(last)) { past.push(last); if (past.length > 100) past.shift(); future = []; } // a pad caught in here is one Undo of its own
    last = now; save(); hist();
    sync('patch'); sync('all'); controls(); wires(); transport(); note('Restored your earlier patch. Any pads you caught were kept.');
  } else if (!restore) { commit(); }
  hist(); guide();
}
function checkChallenge(ev) {
  if (!ui.ch || ui.ch.kind === 'makePuzzle') return;
  if (ui.ch.kind === 'friendPuzzle') {
    if (ui.ch.hearing === 'mine' && !ui.ch.solved && puzzleMatches(S.patch, ui.ch.ok)) { ui.ch.solved = true; guide(); }
    return;
  }
  const ch = CHALLENGES[ui.ch.i];
  if (ui.ch.step === 'capture' && ev === 'capture') { ui.ch.step = 'repair'; guide(); return; }
  if (ui.ch.step === 'repair' && ch.fixed && ch.fixed()) { ui.ch.step = 'done'; guide(); }
}
function spotlight() {
  if (!ui.g) return;
  if (ui.g[4] !== 'pads' || !$('grid').clientWidth) view(ui.g[4]);
  const t = $(ui.g[3]); t.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  t.classList.remove('point'); void t.offsetWidth; t.classList.add('point'); setTimeout(() => t.classList.remove('point'), 4200);
}
function guide() {
  const acts = $('gActs'), strip = $('guide');
  strip.classList.toggle('lesson', !ui.ch);
  strip.classList.toggle('is-challenge', !!ui.ch);
  strip.querySelector('.guide-rail')?.remove();
  $('replayG').textContent = S.done.guideStep > 0 && S.done.guideStep < STEPS.length ? 'Resume walkthrough' : 'Show walkthrough';
  applyEar();
  if (ui.ch) {
    const close = el('button', { className: 'quiet', textContent: 'Exit', onclick: () => exitChallenge(true) });
    $('guide').hidden = false; $('guide').style.display = '';
    if (ui.ch.kind === 'makePuzzle') {
      $('gText').replaceChildren(el('b', { textContent: 'Break it for a friend: ' }), 'Unplug 1 cable or wreck 1–2 knobs, then copy the link. Your friend hears the working target first.');
      acts.replaceChildren(btn('Copy puzzle link', async () => {
        if ([ui.ch.ok, S.patch].some(q => q.p.oscWave === 5 || q.p.lfoShape === 4)) { note('A puzzle link cannot carry pad sounds. Exit, choose another wave or LFO shape, then make the puzzle.'); return; }
        if (puzzleMatches(S.patch, ui.ch.ok)) { note('Nothing sounds broken yet. Unplug a cable or move a knob further, then copy.'); return; }
        const code = encodePuzzle({ v: 1, ok: ui.ch.ok, bad: S.patch });
        if (!code) { note('Patch too large for a URL puzzle.'); return; }
        const url = location.origin + location.pathname + '#puzzle=' + code;
        let msg = 'Puzzle link placed in the address bar — copy it to share.';
        try { await navigator.clipboard.writeText(url); msg = 'Puzzle link copied! Send it to a friend to solve by ear.'; }
        catch (e) { location.hash = 'puzzle=' + code; }
        const openP = el('a', { id: 'openPuzzleLink', href: '#puzzle=' + code, textContent: 'Preview puzzle', style: 'color:var(--screen-ink);font-weight:700;margin-left:8px;white-space:nowrap' });
        exitChallenge(true);
        note(msg, openP);
      }), close);
      return;
    }
    if (ui.ch.kind === 'friendPuzzle') {
      const f = ui.ch;
      const ensureAudio = async () => { await audio(); if (!ui.playing || ui.mode !== 'loop') await play('loop'); };
      const toggleTarget = async () => {
        if (f.hearing === 'mine') { f.savedMine = clone(S.patch); f.hearing = 'target'; S.patch = clone(f.ok); f.blind = f.hidevals = true; }
        else { f.hearing = 'mine'; S.patch = clone(f.savedMine); f.blind = f.hidevals = false; }
        sync('patch'); controls(); wires(); guide();
        await ensureAudio();
      };
      if (f.solved) {
        $('gText').replaceChildren(el('b', { textContent: 'Friend puzzle solved! ' }), 'Your patch matches the working target.');
        acts.replaceChildren(btn('Keep this patch', () => exitChallenge(false)), el('button', { className: 'quiet', textContent: 'Return to my patch', onclick: () => exitChallenge(true) }));
        return;
      }
      if (f.hearing === 'target') {
        const playingTarget = ui.playing && ctx && ctx.state === 'running';
        $('gText').replaceChildren(el('b', { textContent: 'Friend puzzle: ' }), playingTarget ? 'Listening to the working target (controls hidden). Ready to fix the broken patch?' : 'Hear the working target first, then switch to the broken patch and match it by ear.');
        const playBtn = !playingTarget ? [btn('Play target', async () => { await ensureAudio(); guide(); })] : [];
        acts.replaceChildren(...playBtn, btn('Try fixing it', toggleTarget), close);
        return;
      }
      $('gText').replaceChildren(el('b', { textContent: 'Friend puzzle: ' }), 'Match the working target by ear! Flip to Hear target anytime.');
      acts.replaceChildren(btn('Hear target', toggleTarget), btn('Keep my fix', () => exitChallenge(false)), close);
      return;
    }
    const ch = CHALLENGES[ui.ch.i];
    const shareBtn = el('button', { className: 'quiet', textContent: 'Share puzzle', onclick: () => { exitChallenge(true); startMakePuzzle(); } });
    if (ch.kind === 'wire') {
      if (ui.ch.step === 'guess') {
        $('gText').replaceChildren(el('b', { textContent: ch.title + ' (Listen): ' }), 'The LFO is pulsing at 2.5 Hz. Is it pulsing Volume or Brightness?');
        acts.replaceChildren(...[['Volume (Amp)', false], ['Brightness (Filter)', true]].map(([lbl, ok]) => btn(lbl, () => {
          ui.ch.right = ok; ui.ch.step = 'repair'; ui.ch.blind = false; ui.ch.hidevals = false; guide();
        })), close);
      } else if (ui.ch.step === 'repair') {
        $('gText').replaceChildren(el('b', { textContent: ui.ch.right ? 'Right — LFO is plugged into Filter Sweep. ' : 'Listen — LFO is sweeping Filter brightness, not volume. ' }), 'Plug LFO Out into Amp Level and unplug LFO Out from Filter Sweep to hear volume pulsing.');
        acts.replaceChildren(btn('Preview Amp pulse', () => { S.patch = ch.ampPatch(); sync('patch'); controls(); wires(); checkChallenge(); }), close);
      } else {
        const next = btn('Next challenge', () => loadChallenge(ui.ch.i + 1));
        $('gText').replaceChildren(el('b', { textContent: ch.title + ' solved! ' }), ch.doneSay);
        acts.replaceChildren(next, btn('Keep this patch', () => exitChallenge(false)), el('button', { className: 'quiet', textContent: 'Return to my patch', onclick: () => exitChallenge(true) }));
      }
      return;
    }
    if (ch.kind === 'moved') {
      const tr = ch.trials[ui.ch.trial];
      if (ui.ch.step === 'listen') {
        $('gText').replaceChildren(el('b', { textContent: ch.title + ': ' }), 'Hear the starting loop first, then press Apply change and listen closely.');
        acts.replaceChildren(btn('Apply change', () => { tr.apply(S.patch); sync('patch'); controls(); wires(); ui.ch.step = 'guess'; ui.ch.blind = true; ui.ch.hidevals = true; guide(); }), close);
      } else if (ui.ch.step === 'guess') {
        $('gText').replaceChildren(el('b', { textContent: ch.title + ' (Ear test): ' }), 'Which module moved — or did nothing change?');
        acts.replaceChildren(...['Oscillator', 'Filter', 'LFO', 'Nothing'].map(name => btn(name === 'Nothing' ? 'Nothing changed' : name, () => {
          ui.ch.right = name === tr.id; ui.ch.step = 'done'; ui.ch.blind = false; ui.ch.hidevals = false; guide();
        })), close);
      } else {
        $('gText').replaceChildren(el('b', { textContent: (ui.ch.right ? 'Spot on! ' : `It was ${tr.id === 'Nothing' ? 'Nothing changed' : tr.id}. `) }), tr.say);
        acts.replaceChildren(btn('Another round', () => loadChallenge(ui.ch.i, ui.ch.trial + 1)), shareBtn, btn('Keep this patch', () => exitChallenge(false)), el('button', { className: 'quiet', textContent: 'Return to my patch', onclick: () => exitChallenge(true) }));
      }
      return;
    }
    if (ui.ch.step === 'working') {
      $('gText').replaceChildren(el('b', { textContent: ch.title + ': ' }), ch.workingPrompt);
      acts.replaceChildren(btn('Ready to predict', () => { ui.ch.step = 'predict'; guide(); }), close);
    } else if (ui.ch.step === 'predict') {
      $('gText').replaceChildren(el('b', { textContent: ch.title + ' (Predict): ' }), ch.predict);
      acts.replaceChildren(...ch.choices.map(([label, ok]) => btn(label, () => { ch.apply(); sync('patch'); controls(); wires(); if (!ui.playing || ui.mode !== 'loop') play('loop'); ui.ch.right = ok; ui.ch.step = ch.captureStep && S.pads.includes(null) ? 'capture' : 'repair'; guide(); })), close);
    } else if (ui.ch.step === 'capture') {
      $('gText').replaceChildren(el('b', { textContent: (ui.ch.right ? ch.sayRight : ch.sayWrong) + ' ' }), ch.capturePrompt);
      acts.replaceChildren(btn('Skip to repair', () => { ui.ch.step = 'repair'; guide(); }), close);
    } else if (ui.ch.step === 'repair') {
      $('gText').replaceChildren(el('b', { textContent: ch.captureStep ? '' : (ui.ch.right ? ch.sayRight : ch.sayWrong) + ' ' }), ch.repairPrompt);
      acts.replaceChildren(close);
    } else {
      const next = ui.ch.i + 1 < CHALLENGES.length ? btn('Next challenge', () => loadChallenge(ui.ch.i + 1)) : null;
      $('gText').replaceChildren(el('b', { textContent: ch.title + ' solved! ' }), ch.doneSay);
      acts.replaceChildren(...(next ? [next] : []), shareBtn, btn('Keep this patch', () => exitChallenge(false)), el('button', { className: 'quiet', textContent: 'Return to my patch', onclick: () => exitChallenge(true) }));
    }
    return;
  }
  if (!ui.showGuide || ui.rewind || ui.editingAnc || ui.sharedSnap) { $('guide').hidden = true; $('guide').style.display = 'none'; return; }
  const index = S.done.guideStep || 0;
  const g = ui.g = STEPS[index];
  $('guide').hidden = false; $('guide').style.display = '';
  const hide = btn('Hide', () => { ui.showGuide = false; guide(); });
  const restart = btn('Restart walkthrough', () => { setGuideStep(0); view('patch'); });
  if (!g) {
    $('gText').textContent = 'End of the walkthrough. Press Guides for more to make.';
    acts.replaceChildren(btn('Guides', openGuides), btn('Challenges', () => loadChallenge(0)), restart, hide);
    return;
  }
  let prompt = g[2];
  if (g[0] === 'step' && S.pads[S.done.guidePad]) prompt = 'In Pattern, turn on a step for pad ' + (S.done.guidePad + 1) + '.';
  if (g[0] === 'cable' && S.patch.cables.includes('lfo.out>filter.mod')) prompt = 'LFO Out already reaches Filter Sweep. Unplug and reconnect it to hear the difference, or skip.';
  $('gText').replaceChildren(el('b', { textContent: (index + 1) + '/' + STEPS.length + ' · ' + g[1] + ' ' }), prompt);
  acts.replaceChildren(btn('Show me', spotlight), btn('Skip', () => setGuideStep(index + 1)), ...(index ? [restart] : []), hide);
  const stationCount = 9;
  const currentStation = Math.round(index * (stationCount - 1) / (STEPS.length - 1));
  const rail = el('div', { className: 'guide-rail' },
    ...Array.from({ length: stationCount }, (_, i) =>
      el('span', { className: i < currentStation ? 'done' : i === currentStation ? 'now' : 'next' })));
  rail.setAttribute('aria-hidden', 'true');
  strip.append(rail);
}
// Guide progress is independent of song milestones and musical undo history.
function saveProgress() {
  const o = JSON.parse(last); o.done = S.done; last = JSON.stringify(o);
  save(); guide();
}
function setGuideStep(index, padIndex) {
  S.done.guideStep = index;
  if (padIndex == null) delete S.done.guidePad;
  else S.done.guidePad = padIndex;
  saveProgress();
}
function did(k, row) {
  if (ui.ch || ui.sharedSnap) return;
  const finishedSong = k === 'song' && !S.done.song;
  if (finishedSong) S.done.song = 1;
  if (ui.showGuide && !$('guide').hidden && ui.g?.[0] === k) {
    if (k === 'step' && S.pads[S.done.guidePad] && row !== S.done.guidePad) return;
    setGuideStep((S.done.guideStep || 0) + 1, k === 'capture' ? row : undefined);
  } else if (finishedSong) saveProgress();
}

/* ---------- playable Filter XY & Envelope ADSR displays ---------- */
function syncParamUI(key) {
  const entry = outs.find(([d]) => d[0] === key);
  if (!entry) return;
  showParam(...entry);
}
/* Picking up a dot keeps it where it is; pressing away from it brings it to you. */
const gripOffset = (x, y, hx, hy) => Math.hypot(x - hx, y - hy) <= 24 ? [x - hx, y - hy] : [0, 0];
function filterXYPos(w, h) {
  const p = S.patch.p;
  const nx = Math.max(0, Math.min(1, Math.log(p.filtCut / 40) / Math.log(14000 / 40)));
  const ny = Math.max(0, Math.min(1, p.filtRes));
  return [8 + nx * (w - 16), h - 8 - ny * (h - 16)];
}
let filterTrail = [], filterAnchor = null, envDragGhost = null, fxTrail = [], fxAnchor = null;
function attachFilterXY(c) {
  let down = false, grip = [0, 0];
  const apply = e => {
    const r = c.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.x - grip[0] - 8) / Math.max(1, r.width - 16)));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - r.y - grip[1] - 8) / Math.max(1, r.height - 16)));
    S.patch.p.filtCut = 40 * Math.pow(14000 / 40, nx);
    S.patch.p.filtRes = ny;
    logTapeEvent('knob', 'Filter');
    filterTrail.push({ nx, ny, t: performance.now() });
    if (filterTrail.length > 18) filterTrail.shift();
    syncParamUI('filtCut'); syncParamUI('filtRes');
    sync('patch'); triggerCause('filter'); checkChallenge(); ui.dirty = 1;
  };
  c.onpointerdown = e => {
    if (document.body.classList.contains('hidevals')) return;
    e.preventDefault(); c.setPointerCapture(e.pointerId); down = true;
    const r = c.getBoundingClientRect();
    const [ax, ay] = filterXYPos(r.width, r.height);
    filterAnchor = { nx: (ax - 8) / Math.max(1, r.width - 16), ny: 1 - (ay - 8) / Math.max(1, r.height - 16), t: performance.now(), hold: true };
    grip = e.pointerType === 'pen' ? [0, 0] : gripOffset(e.clientX - r.x, e.clientY - r.y, ax, ay);
    audio(); apply(e);
  };
  c.onpointermove = e => { if (down) apply(e); };
  c.onpointerup = c.onpointercancel = c.onlostpointercapture = () => { if (!down) return; down = false; if (filterAnchor) { filterAnchor.hold = false; filterAnchor.t = performance.now(); } if (!ui.ch) commit(); };
}
function drawFilterScreen(c, snap) {
  const [g, w, h] = fit(c), p = S.patch.p, hide = document.body.classList.contains('hidevals');
  if (hide) return;
  const [hx, hy] = filterXYPos(w, h), now = performance.now();
  const alive = !!(snap && (snap.playing || !snap.quiet)), lv = alive ? Math.min(1, (snap.mixMeter || 0) * 1.6) : 0;
  const pal = voicePalette(), accent = ui.dare ? warmColor(ui.dare.warmth) : (alive ? pal.main : COL.off);
  if (!ui.ear) {
    // Subtle calibrated drafting reticle
    g.strokeStyle = alive ? tint(COL.ink, 8) : tint(COL.ink, 5); g.lineWidth = 1;
    g.beginPath();
    for (let k = 1; k < 4; k++) { const gx = w * k / 4; g.moveTo(gx, 0); g.lineTo(gx, h); }
    g.moveTo(hx, 0); g.lineTo(hx, h); g.moveTo(0, hy); g.lineTo(w, hy); g.stroke();
    // Resonance thermal/crystalline bloom behind peak when alive
    if (alive && p.filtRes > 0.12) {
      const rr = 14 + p.filtRes * 32 + lv * 10;
      const rg = g.createRadialGradient(hx, hy, 2, hx, hy, rr);
      rg.addColorStop(0, rgbStr(ui.dare ? [245, 166, 35] : pal.mainRgb, 0.16 + p.filtRes * 0.24));
      rg.addColorStop(1, 'transparent');
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }
    const low = v => h - 6 - v * (h - 12);
    const pts = [];
    for (let x = 0; x <= 96; x++) {
      const t = x / 96, q = 40 * Math.pow(350, t) / p.filtCut, k = 2 - 1.93 * p.filtRes, m = Math.hypot(1 - q * q, k * q);
      pts.push([t * w, low(Math.min(1, [1, k * q, q * q][p.filtMode] / m * .62))]);
    }
    // Two-speed immediate gesture feedback: starting anchor + live trajectory ribbon under finger
    if (!calm && filterAnchor) {
      const age = filterAnchor.hold ? 0 : (now - filterAnchor.t) / 900;
      if (age >= 1) filterAnchor = null;
      else {
        const ax = 8 + filterAnchor.nx * (w - 16), ay = h - 8 - filterAnchor.ny * (h - 16);
        g.strokeStyle = rgbStr(pal.hiRgb, (1 - age) * 0.45); g.setLineDash([2, 3]); g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(hx, hy); g.stroke(); g.setLineDash([]);
        g.beginPath(); g.arc(ax, ay, 4, 0, 6.283); g.stroke();
      }
    }
    if (!calm && filterTrail.length > 1) {
      filterTrail = filterTrail.filter(pt => now - pt.t < 520);
      for (let i = 1; i < filterTrail.length; i++) {
        const a = filterTrail[i - 1], b = filterTrail[i], fade = Math.max(0, 1 - (now - b.t) / 520);
        g.strokeStyle = rgbStr(pal.hiRgb, fade * 0.65); g.lineWidth = 1.4 + fade * 2.2;
        g.beginPath();
        g.moveTo(8 + a.nx * (w - 16), h - 8 - a.ny * (h - 16));
        g.lineTo(8 + b.nx * (w - 16), h - 8 - b.ny * (h - 16));
        g.stroke();
      }
    }
    // Brief ghost traces of the last 2 attempts during a Dare (feedback where the player acts!)
    if (ui.dare?.traces?.length) {
      ui.dare.traces.forEach((tr, ti) => {
        const tx = 8 + Math.log(Math.max(40, tr.cut) / 40) / Math.log(14000 / 40) * (w - 16);
        const ty = h - 8 - Math.max(0, Math.min(1, tr.res)) * (h - 16);
        g.beginPath(); g.arc(tx, ty, 5, 0, 6.283);
        g.strokeStyle = warmColor(tr.warmth); g.globalAlpha = ti ? 0.58 : 0.28; g.lineWidth = 1.6; g.stroke();
      });
      g.globalAlpha = 1;
    }
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, alive ? (ui.dare ? 'rgba(245,166,35,0.28)' : rgbStr(pal.mainRgb, 0.28)) : tint(COL.off, 9));
    grad.addColorStop(1, 'transparent');
    g.beginPath(); g.moveTo(0, h); for (const [px, py] of pts) g.lineTo(px, py); g.lineTo(w, h); g.closePath();
    g.fillStyle = grad; g.fill();
    if (alive) {
      for (let r = 2; r >= 1; r--) {
        g.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const dy = r * (2.4 + lv * 2.4);
          if (i === 0) g.moveTo(pts[i][0], Math.min(h - 2, pts[i][1] + dy)); else g.lineTo(pts[i][0], Math.min(h - 2, pts[i][1] + dy));
        }
        g.strokeStyle = accent; g.globalAlpha = 0.2 + lv * 0.16; g.lineWidth = 1.1; g.stroke();
      }
      g.globalAlpha = 1;
    }
    g.beginPath(); for (let i = 0; i < pts.length; i++) i ? g.lineTo(pts[i][0], pts[i][1]) : g.moveTo(pts[i][0], pts[i][1]);
    g.strokeStyle = accent; g.lineWidth = alive ? (vis.edge > 0.55 ? 2.0 : 2.6) : 1.5; g.stroke();
    if (alive) {
      let sum = 0, has = false;
      for (const cb of heardCables()) if (cb.endsWith('>filter.mod')) { const oi = OUTS.indexOf(cb.split('>')[0]); if (oi >= 0) { sum += snap.v[oi]; has = true; } }
      if (has) {
        const mc = Math.max(40, Math.min(14000, p.filtCut * Math.pow(2, Math.max(-9, Math.min(9, sum * p.filtMod * 5)))));
        const mx = 8 + Math.log(mc / 40) / Math.log(14000 / 40) * (w - 16);
        g.strokeStyle = tint(COL.mod, 60); g.lineWidth = 3; g.beginPath(); g.moveTo(hx, hy); g.lineTo(mx, hy); g.stroke();
        g.beginPath(); g.arc(mx, hy, 4.8, 0, 6.283); g.fillStyle = COL.mod; g.fill();
      }
    }
  }
  g.beginPath(); g.arc(hx, hy, 7, 0, 6.283);
  g.fillStyle = alive ? pal.main : COL.sound; g.fill();
  g.lineWidth = 2; g.strokeStyle = COL.ink; g.stroke();
}
function envHandles(w, h) {
  const p = S.patch.p, x0 = 6, usable = Math.max(20, w - 32);
  const aW = Math.pow(Math.max(0, (p.envA - .001) / 1.999), .4) * usable * .26;
  const dW = Math.pow(Math.max(0, (p.envD - .02) / 2.98), .4) * usable * .32;
  const rW = Math.pow(Math.max(0, (p.envR - .02) / 3.98), .4) * usable * .26;
  const xA = x0 + 4 + aW;
  const xD = xA + 6 + dW;
  const xH = xD + usable * .14;
  const xR = Math.min(w - 9, xH + 6 + rW);
  const yTop = 9, yBot = h - 9, yS = yBot - Math.max(0, Math.min(1, p.envS)) * (yBot - yTop);
  return { x0, xA, xD, xH, xR, yTop, yS, yBot, usable };
}
function attachEnvADSR(c) {
  let drag = null, grip = [0, 0];
  const pickHandle = (mx, my, w, h) => {
    const e = envHandles(w, h);
    const pts = [['a', e.xA, e.yTop], ['ds', e.xD, e.yS], ['r', e.xR, e.yBot]];
    pts.sort((p, q) => Math.hypot(p[1] - mx, p[2] - my) - Math.hypot(q[1] - mx, q[2] - my));
    grip = gripOffset(mx, my, pts[0][1], pts[0][2]);
    return pts[0][0];
  };
  const apply = ev => {
    const r = c.getBoundingClientRect(), mx = Math.max(6, Math.min(r.width - 6, ev.clientX - r.x - grip[0])), my = Math.max(6, Math.min(r.height - 6, ev.clientY - r.y - grip[1]));
    const eh = envHandles(r.width, r.height);
    if (drag === 'a') {
      const f = Math.max(0, Math.min(1, (mx - (eh.x0 + 4)) / (eh.usable * .26)));
      S.patch.p.envA = .001 + Math.pow(f, 2.5) * 1.999;
      syncParamUI('envA');
    } else if (drag === 'ds') {
      const f = Math.max(0, Math.min(1, (mx - (eh.xA + 6)) / (eh.usable * .32)));
      S.patch.p.envD = .02 + Math.pow(f, 2.5) * 2.98;
      S.patch.p.envS = Math.max(0, Math.min(1, (eh.yBot - my) / Math.max(1, eh.yBot - eh.yTop)));
      syncParamUI('envD'); syncParamUI('envS'); did('shape');
    } else if (drag === 'r') {
      const f = Math.max(0, Math.min(1, (mx - (eh.xH + 6)) / (eh.usable * .26)));
      S.patch.p.envR = .02 + Math.pow(f, 2.5) * 3.98;
      syncParamUI('envR');
    }
    logTapeEvent('knob', 'Env');
    sync('patch'); triggerCause('env'); checkChallenge(); ui.dirty = 1;
  };
  c.onpointerdown = ev => {
    if (document.body.classList.contains('hidevals')) return;
    ev.preventDefault(); c.setPointerCapture(ev.pointerId);
    const r = c.getBoundingClientRect();
    envDragGhost = { envA: S.patch.p.envA, envD: S.patch.p.envD, envS: S.patch.p.envS, envR: S.patch.p.envR, t: performance.now(), hold: true };
    drag = pickHandle(ev.clientX - r.x, ev.clientY - r.y, r.width, r.height);
    audio(); apply(ev);
  };
  c.onpointermove = ev => { if (drag) apply(ev); };
  c.onpointerup = c.onpointercancel = c.onlostpointercapture = () => { if (!drag) return; drag = null; if (envDragGhost) { envDragGhost.hold = false; envDragGhost.t = performance.now(); } if (!ui.ch) commit(); };
}
function drawEnvScreen(c, snap) {
  const [g, w, h] = fit(c), hide = document.body.classList.contains('hidevals');
  if (hide) return;
  const e = envHandles(w, h), now = performance.now();
  const alive = !!(snap && (snap.playing || !snap.quiet));
  if (!ui.ear) {
    const lv = alive ? Math.max(0, Math.min(1, snap.v[3] || 0)) : 0;
    const pts = [[e.x0, e.yBot], [e.xA, e.yTop]];
    for (let k = 1; k <= 20; k++) { const u = k / 20; pts.push([e.xA + u * (e.xD - e.xA), e.yS + (e.yTop - e.yS) * Math.exp(-4 * u)]); }
    pts.push([e.xH, e.yS]);
    for (let k = 1; k <= 20; k++) { const u = k / 20; pts.push([e.xH + u * (e.xR - e.xH), e.yBot + (e.yS - e.yBot) * Math.exp(-4 * u)]); }
    // Subtle baseline drafting rail
    g.strokeStyle = tint(COL.ink, 7); g.lineWidth = 1;
    g.beginPath(); g.moveTo(e.x0, e.yBot); g.lineTo(w - 6, e.yBot); g.stroke();
    // Immediate drag comparison ghost (previous ADSR shape fading smoothly)
    if (!calm && envDragGhost) {
      const age = envDragGhost.hold ? 0 : (now - envDragGhost.t) / 950;
      if (age >= 1) envDragGhost = null;
      else {
        const x0 = 6, us = Math.max(20, w - 32);
        const xA = x0 + 4 + Math.pow(Math.max(0, (envDragGhost.envA - .001) / 1.999), .4) * us * .26;
        const xD = xA + 6 + Math.pow(Math.max(0, (envDragGhost.envD - .02) / 2.98), .4) * us * .32;
        const xH = xD + us * .14, xR = Math.min(w - 9, xH + 6 + Math.pow(Math.max(0, (envDragGhost.envR - .02) / 3.98), .4) * us * .26);
        const yS = (h - 9) - Math.max(0, Math.min(1, envDragGhost.envS)) * (h - 18);
        g.beginPath(); g.moveTo(x0, h - 9); g.lineTo(xA, 9); g.lineTo(xD, yS); g.lineTo(xH, yS); g.lineTo(xR, h - 9);
        g.strokeStyle = tint(COL.ink, (1 - age) * 42); g.setLineDash([2, 3]); g.lineWidth = 1.4; g.stroke(); g.setLineDash([]);
      }
    }
    // Brief ghost traces of previous ADSR attempts during a Dare
    if (ui.dare?.traces?.length) {
      ui.dare.traces.forEach((tr, ti) => {
        const x0 = 6, us = Math.max(20, w - 32);
        const xA = x0 + 4 + Math.pow(Math.max(0, (tr.envA - .001) / 1.999), .4) * us * .26;
        const xD = xA + 6 + Math.pow(Math.max(0, (tr.envD - .02) / 2.98), .4) * us * .32;
        const xH = xD + us * .14, xR = Math.min(w - 9, xH + 6 + Math.pow(Math.max(0, (tr.envR - .02) / 3.98), .4) * us * .26);
        const yS = (h - 9) - Math.max(0, Math.min(1, tr.envS)) * (h - 18);
        g.beginPath(); g.moveTo(x0, h - 9); g.lineTo(xA, 9); g.lineTo(xD, yS); g.lineTo(xH, yS); g.lineTo(xR, h - 9);
        g.strokeStyle = warmColor(tr.warmth); g.globalAlpha = ti ? 0.55 : 0.26; g.setLineDash([3, 3]); g.lineWidth = 1.5; g.stroke(); g.setLineDash([]);
      });
      g.globalAlpha = 1;
    }
    const grad = g.createLinearGradient(0, e.yTop, 0, e.yBot);
    grad.addColorStop(0, alive ? tint(COL.mod, 20 + lv * 32) : tint(COL.off, 9));
    grad.addColorStop(1, tint(COL.gauge, 2));
    g.beginPath(); g.moveTo(e.x0, e.yBot); for (const [px, py] of pts) g.lineTo(px, py); g.lineTo(e.xR, e.yBot); g.closePath();
    g.fillStyle = grad; g.fill();
    if (alive) {
      for (let r = 2; r >= 1; r--) {
        g.beginPath(); for (let i = 0; i < pts.length; i++) { const py = pts[i][1] + (e.yBot - pts[i][1]) * r * 0.22; i ? g.lineTo(pts[i][0], py) : g.moveTo(pts[i][0], py); }
        g.strokeStyle = COL.mod; g.globalAlpha = 0.2 + lv * 0.24; g.lineWidth = 1.1; g.stroke();
      }
      g.globalAlpha = 1;
    }
    g.beginPath(); for (let i = 0; i < pts.length; i++) i ? g.lineTo(pts[i][0], pts[i][1]) : g.moveTo(pts[i][0], pts[i][1]);
    g.strokeStyle = alive ? COL.mod : COL.off; g.lineWidth = alive ? 2.4 : 1.5; g.stroke();
    // Live ADSR playhead cursor riding the real envelope level!
    if (alive && lv > 0.01) {
      const gate = (snap.v[1] || 0) > 0.5;
      const rising = lv > vis.envPeak + 0.015;
      vis.envPeak = lv;
      let px = e.x0, py = e.yBot - lv * (e.yBot - e.yTop);
      if (gate && rising) px = e.x0 + lv * (e.xA - e.x0);
      else if (gate) {
        const s = Math.max(0.01, S.patch.p.envS);
        const f = Math.max(0, Math.min(1, (1 - lv) / Math.max(0.05, 1 - s)));
        px = e.xA + f * (e.xH - e.xA);
      } else {
        const f = 1 - Math.min(1, lv / Math.max(0.05, S.patch.p.envS || 0.5));
        px = e.xH + f * (e.xR - e.xH);
      }
      g.strokeStyle = tint(COL.time, 38); g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(px, e.yBot); g.lineTo(px, py); g.stroke();
      g.beginPath(); g.arc(px, py, 3.8, 0, 6.283); g.fillStyle = COL.time; g.fill();
    }
  }
  for (const [hx, hy] of [[e.xA, e.yTop], [e.xD, e.yS], [e.xR, e.yBot]]) {
    g.beginPath(); g.arc(hx, hy, 6.5, 0, 6.283);
    g.fillStyle = COL.mod; g.fill();
    g.lineWidth = 1.8; g.strokeStyle = COL.ink; g.stroke();
  }
}
function fxXYPos(w, h) { const p = S.patch.p; return [8 + (p.fxTime ?? .28) * (w - 16), h - 8 - (p.fxFeed ?? .45) * (h - 16)]; }
function attachFxXY(c) {
  let down = false, grip = [0, 0];
  const apply = e => {
    const r = c.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.x - grip[0] - 8) / Math.max(1, r.width - 16)));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - r.y - grip[1] - 8) / Math.max(1, r.height - 16)));
    S.patch.p.fxTime = nx; S.patch.p.fxFeed = ny;
    logTapeEvent('knob', 'Space');
    fxTrail.push({ nx, ny, t: performance.now() });
    if (fxTrail.length > 16) fxTrail.shift();
    syncParamUI('fxTime'); syncParamUI('fxFeed');
    sync('patch'); triggerCause('fx'); checkChallenge(); ui.dirty = 1;
  };
  c.onpointerdown = e => {
    if (document.body.classList.contains('hidevals')) return;
    e.preventDefault(); c.setPointerCapture(e.pointerId); down = true;
    const r = c.getBoundingClientRect();
    const [ax, ay] = fxXYPos(r.width, r.height);
    fxAnchor = { nx: (ax - 8) / Math.max(1, r.width - 16), ny: 1 - (ay - 8) / Math.max(1, r.height - 16), t: performance.now(), hold: true };
    grip = e.pointerType === 'pen' ? [0, 0] : gripOffset(e.clientX - r.x, e.clientY - r.y, ax, ay);
    audio(); apply(e);
  };
  c.onpointermove = e => { if (down) apply(e); };
  c.onpointerup = c.onpointercancel = c.onlostpointercapture = () => { if (!down) return; down = false; if (fxAnchor) { fxAnchor.hold = false; fxAnchor.t = performance.now(); } if (!ui.ch) commit(); };
}
function drawFxScreen(c, snap) {
  const [g, w, h] = fit(c), p = S.patch.p, hide = document.body.classList.contains('hidevals');
  if (hide) return;
  const fm = p.fxMode || 0, ft = p.fxTime ?? .28, ff = p.fxFeed ?? .45, now = performance.now();
  const [hx, hy] = fxXYPos(w, h);
  const patched = S.patch.cables.some(cb => cb.endsWith('>fx.in'));
  const alive = !!(snap && (snap.playing || !snap.quiet)), lv = alive ? Math.min(1, (snap.mixMeter || 0) * 1.8) : 0;
  const pal = voicePalette(), fxCol = alive ? pal.main : COL.off;
  if (!ui.ear) {
    g.strokeStyle = tint(COL.ink, 7); g.lineWidth = 1;
    g.beginPath(); g.moveTo(hx, 0); g.lineTo(hx, h); g.moveTo(0, hy); g.lineTo(w, hy); g.stroke();
    // Immediate drag trajectory
    if (!calm && fxTrail.length > 1) {
      fxTrail = fxTrail.filter(pt => now - pt.t < 500);
      for (let i = 1; i < fxTrail.length; i++) {
        const a = fxTrail[i - 1], b = fxTrail[i], fade = Math.max(0, 1 - (now - b.t) / 500);
        g.strokeStyle = rgbStr(pal.hiRgb, fade * 0.6); g.lineWidth = 1.4 + fade * 2;
        g.beginPath();
        g.moveTo(8 + a.nx * (w - 16), h - 8 - a.ny * (h - 16));
        g.lineTo(8 + b.nx * (w - 16), h - 8 - b.ny * (h - 16));
        g.stroke();
      }
    }
    if (fm === 0) {
      const gap = Math.max(8, 9 + ft * (w * .23));
      for (let k = 0; k < 12; k++) {
        const x = 10 + k * gap; if (x > w - 6) break;
        const amp = Math.pow(Math.max(.18, ff * .92), k);
        const bh = Math.max(3, amp * (h - 10) * (alive ? (0.72 + lv * 0.42) : 0.64));
        g.fillStyle = k === 0 ? COL.ink : fxCol;
        g.globalAlpha = patched ? Math.max(.16, amp * (alive ? (0.74 + lv * 0.26) : 0.46)) : Math.max(.12, amp * .32);
        g.fillRect(x, h / 2 - bh / 2, 3.2, bh);
        if (patched && alive && k < 5 && !calm) {
          g.strokeStyle = fxCol; g.lineWidth = 1; g.globalAlpha = amp * (0.28 + lv * 0.25);
          g.beginPath(); g.arc(x + 1.6, h / 2, bh * 0.48, -1.05, 1.05); g.stroke();
        }
      }
      g.globalAlpha = 1;
    } else if (fm === 1) {
      const cols = 32, spread = .25 + ft * .75;
      for (let layer = 0; layer < 2; layer++) {
        g.beginPath();
        for (let k = 0; k < cols; k++) {
          const u = k / (cols - 1), env = Math.exp(-u * (3.6 - ff * 2.8));
          const wave = Math.sin(k * (layer ? 1.9 : 1.1) + ft * 8 + lv * 4) * env * spread * (h * 0.38);
          const px = 6 + u * (w - 12), py = h / 2 + (layer ? -wave : wave);
          k ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.strokeStyle = layer ? '#9C88E8' : fxCol; g.lineWidth = alive ? 1.8 : 1.2;
        g.globalAlpha = patched ? (alive ? 0.45 + lv * 0.45 : 0.28) : 0.18; g.stroke();
      }
      for (let k = 0; k < cols; k++) {
        const u = k / (cols - 1), env = Math.exp(-u * (3.8 - ff * 2.9));
        const jitter = .6 + .4 * Math.abs(Math.sin(k * 12.7 + ft * 9));
        const bh = Math.max(2, env * jitter * spread * (h - 10));
        g.fillStyle = fxCol; g.globalAlpha = patched ? (alive ? .22 + env * .52 : .18) : .14;
        g.fillRect(6 + u * (w - 14), h / 2 - bh / 2, 2, bh);
      }
      g.globalAlpha = 1;
    } else {
      const drv = 1 + ff * 12, steps = Math.max(4, Math.round(4 + ft * 28));
      for (let r = 2; r >= 0; r--) {
        g.beginPath();
        for (let x = 0; x <= 64; x++) {
          const u = x / 64, raw = Math.sin(u * 6.283 + r * 0.25);
          const q = Math.round(raw * steps) / steps;
          const s = Math.tanh((q + .09 * q * q) * (drv + r * 1.4));
          const y = h / 2 - s * (h / 2 - 6) + (r ? (r - 1.5) * 3 : 0);
          if (x === 0) g.moveTo(4 + u * (w - 8), y); else g.lineTo(4 + u * (w - 8), y);
        }
        g.strokeStyle = r === 0 ? fxCol : pal.hi; g.lineWidth = r === 0 ? (alive ? 2.2 : 1.5) : 1.0;
        g.globalAlpha = patched ? (r === 0 ? (alive ? 1 : 0.55) : (alive ? 0.34 + lv * 0.3 : 0.18)) : 0.26; g.stroke();
      }
      g.globalAlpha = 1;
    }
    if (alive) {
      let sum = 0, has = false;
      for (const cb of heardCables()) if (cb.endsWith('>fx.mod')) { const oi = OUTS.indexOf(cb.split('>')[0]); if (oi >= 0) { sum += snap.v[oi]; has = true; } }
      if (has) {
        const mx = 8 + Math.max(0, Math.min(1, ft + sum * .25)) * (w - 16);
        g.strokeStyle = tint(COL.mod, 53); g.lineWidth = 2.5; g.beginPath(); g.moveTo(hx, hy); g.lineTo(mx, hy); g.stroke();
        g.beginPath(); g.arc(mx, hy, 4.5, 0, 6.283); g.fillStyle = COL.mod; g.fill();
      }
    }
  }
  g.beginPath(); g.arc(hx, hy, 7, 0, 6.283);
  g.fillStyle = alive && patched ? pal.main : COL.sound; g.fill();
  g.lineWidth = 2; g.strokeStyle = COL.ink; g.stroke();
}
function drawOutMeter(snap) {
  const c = $('outMeter'); if (!c || !c.clientWidth) return;
  const [g, w, h] = fit(c);
  const segs = 12, gap = 2, sh = (h - 6 - (segs - 1) * gap) / segs;
  const lv = (snap && !ui.ear) ? Math.min(1, Math.pow(snap.mixMeter || 0, .65)) : 0;
  const lit = Math.round(lv * segs);
  for (let i = 0; i < segs; i++) {
    const y = h - 3 - (i + 1) * sh - i * gap;
    const on = i < lit;
    g.fillStyle = on ? (i >= 10 ? COL.danger : COL.sound) : COL.grid;
    g.fillRect(2, y, w - 4, Math.max(2, sh));
  }
}

/* ---------- animation ---------- */
function drawPeelPreviewOnScope(c, i) {
  if (!ui.peelPreview || ui.ear) return false;
  const { kind, pad: p } = ui.peelPreview;
  if (!((kind === 'osc' && i === 4) || (kind === 'lfo' && i === 2)) || !p || !smp[p.sid]) return false;
  const [g, w, h] = fit(c), d = smp[p.sid].d, n = d.length;
  const a = Math.max(0, Math.floor(p.start * n)), b = Math.min(n, Math.max(a + 32, Math.floor(p.end * n)));
  let pk = .01; for (let j = a; j < b; j += 8) pk = Math.max(pk, Math.abs(d[j] || 0));
  g.beginPath(); let env = 0;
  for (let x = 0; x <= w; x += 2) {
    const j = Math.min(b - 1, Math.floor(a + x / w * (b - a)));
    if (kind === 'lfo') {
      const v = Math.abs(d[j] || 0) / pk; env += (v - env) * (v > env ? .45 : .14);
      const y = h - 4 - Math.min(1, env) * (h - 8);
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    } else {
      const y = h / 2 - ((d[j] || 0) / pk) * (h / 2 - 4);
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
  }
  g.strokeStyle = kind === 'lfo' ? COL.mod : COL.sound; g.lineWidth = 2.4; g.stroke();
  return true;
}
function rest(i, w, h) { // what each module does, drawn from its settings while nothing plays
  const p = S.patch.p, out = [], n = 160, kind = i === 2 ? ['Sine', 'Square', 'Ramp', 'Random', 'Pad'][p.lfoShape] : ['Sine', 'Triangle', 'Saw', 'Square', 'Noise', 'Pad', 'FM'][p.oscWave];
  const mid = v => h / 2 - v * (h / 2 - 5), low = v => h - 5 - v * (h - 10);
  if (kind === 'Pad') {
    const src = i === 2 ? p.lfoSrc : p.oscSrc, s = src && smp[src.sid];
    if (s && s.d.length) {
      const d = s.d, a = Math.floor((src.start || 0) * d.length), b = Math.max(a + 32, Math.floor((src.end ?? 1) * d.length));
      let pk = .01; for (let j = a; j < b; j += 8) pk = Math.max(pk, Math.abs(d[j] || 0));
      for (let x = 0; x <= n; x++) {
        const u = src.rev ? 1 - x / n : x / n, j = Math.min(b - 1, Math.floor(a + u * (b - a)));
        const val = i === 2 ? Math.abs(d[j] || 0) / pk : (d[j] || 0) / pk;
        out.push([x / n * w, i === 2 ? low(val) : mid(val * .85)]);
      }
      return out;
    }
  }
  const amt = p.fmAmt ?? FM.fmAmt, bend = 8 * amt * amt;
  for (let x = 0; x <= n; x++) { const t = x / n, f = t * 2 % 1; let y;
    if (i > 5) y = 0; else if (kind === 'FM') y = Math.sin(t * 12.566 + bend * Math.sin(t * 12.566 * (p.fmRatio ?? FM.fmRatio))); else y = { Sine: Math.sin(f * 6.283), Triangle: 1 - 4 * Math.abs((f + .25) % 1 - .5), Saw: 2 * f - 1, Square: f < .5 ? 1 : -1, Ramp: 1 - 2 * f, Noise: Math.sin(x * x * 12.9), Random: Math.sin(Math.floor(t * 8) * 78.2), Pad: Math.sin(f * 6.283) * .5 }[kind];
    out.push([t * w, mid(y * .8)]); }
  return out;
}
function line(c, i, pts, dim) {
  const [g] = pts, w = c.clientWidth, h = c.clientHeight;
  // Quiet calibrated drafting horizon in stillness
  g.strokeStyle = tint(COL.ink, 6); g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  g.beginPath(); for (const [x, y] of pts[1]) g.lineTo(x, y);
  g.globalAlpha = dim ? .42 : 1; g.strokeStyle = isCtl(i) ? COL.off : COL.off; g.lineWidth = dim ? 1.5 : 2.4; g.stroke(); g.globalAlpha = 1;
}
function renderCablePulses(now) {
  if (!pulsePool.length) return;
  const active = [];
  if (!calm && !ui.ear) {
    for (let i = cablePulses.length - 1; i >= 0; i--) {
      const p = cablePulses[i];
      if (now > p.t0 + p.dur) { cablePulses.splice(i, 1); continue; }
      if (now >= p.t0 && active.length < pulsePool.length && (!activeTrace || activeTrace.cables.includes(p.cable))) active.push(p);
    }
  } else cablePulses.length = 0;
  for (let i = 0; i < pulsePool.length; i++) {
    const [halo, core] = pulsePool[i], p = active[i];
    const pathEl = p && cableMainMap.get(p.cable);
    if (!p || !pathEl) {
      if (halo.getAttribute('opacity') !== '0') { halo.setAttribute('opacity', '0'); core.setAttribute('opacity', '0'); }
      continue;
    }
    const u = Math.max(0, Math.min(1, (now - p.t0) / p.dur));
    const ease = 1 - Math.pow(1 - u, 2.2);
    const pt = pathEl.getPointAtLength(ease * pathEl.getTotalLength());
    const alpha = Math.sin(u * Math.PI);
    const sx = pt.x.toFixed(1), sy = pt.y.toFixed(1);
    halo.setAttribute('cx', sx); halo.setAttribute('cy', sy);
    halo.setAttribute('r', (6 + alpha * 4).toFixed(1));
    halo.setAttribute('fill', p.col); halo.setAttribute('opacity', (alpha * 0.42).toFixed(2));
    core.setAttribute('cx', sx); core.setAttribute('cy', sy);
    core.setAttribute('opacity', (alpha * 0.96).toFixed(2));
  }
}

/* ---------- The sound, moving ---------- */
// Each diagram has a small model of its own. They all read one plain account of what is sounding, made about 30 times a second.
let liveWireMod, liveWire, liveDrawn = false;
const wirePoints = new Map(); // cable -> { d, pts }
function soundFeed(n) {
  const alive = !!(n && (n.playing || !n.quiet)), mix = n?.scopes?.[OUTS.length] || null;
  const amp = n?.scopes?.[OUTS.indexOf('amp.out')]; let loud = 0;
  if (alive && amp && ui.live) for (let k = 0; k < amp.length; k += 8) loud = Math.max(loud, Math.abs(amp[k]));
  return {
    alive, playing: !!n?.playing, mode: n?.mode || ui.mode, bpm: S.bpm, swing: (S.swing || 0) / 100,
    step: n?.playing && n.step >= 0 ? n.step % 16 : -1, bar: n?.playing ? Math.max(0, n.bar) : 0, block: n?.playing && n.mode === 'song' ? n.block : -1,
    level: alive ? Math.min(1, (n.mixMeter || 0) * 1.7) : 0, mix,
    pads: S.pads.map((p, i) => {
      const sil = p && silhouette(p); if (!sil) return null;
      // The engine counts through the whole slice, quiet tail included, and backwards for a reversed pad. The diagrams want 0 to 1 of what is heard.
      const raw = n?.padPos?.[i], pos = raw == null ? null : p.rev ? 1 - raw / sil.shown : raw / sil.shown;
      const row = n?.playing ? (n.mode === 'song' ? S.song[n.block] && !(S.song[n.block].mute >> i & 1) ? S.pats[S.song[n.block].pat][i] : 0 : S.pats[n.cur ?? ui.playPat]?.[i]) : undefined;
      return { name: p.name, pos: pos != null && pos >= 0 && pos <= 1 ? pos : null, gain: Math.min(1, p.gain ?? 1), steps: row, bright: padAcousticDNA(p).edge, sec: sil.sec, amp: sil.amp, teeth: sil.teeth, rev: !!p.rev, held: !!(ui.held >> i & 1) };
    }),
    synth: { level: Math.min(1, loud), on: !!ui.live && (n?.mode !== 'song' || !n?.playing) },
    desk: { filter: perfFilterOn, x: perfX, y: perfY, lever: activeCabLever },
  };
}
function feedDiagrams(n, now) {
  const alive = !!(n.playing || !n.quiet);
  if (liveWire && ui.view === 'patch') {
    const outs = {};
    OUTS.forEach((id, i) => { outs[id] = { control: isCtl(i), scope: n.scopes[i] }; });
    liveWire.ingest({ outs, bpm: S.bpm, alive }, now);
  }
  if (ui.view === 'pads' && gridTrains) {
    // The grid shows one pattern. Trains run on it only while that pattern is the one playing.
    const f = soundFeed(n), here = !n.playing || n.cur === ui.editPat;
    f.mode = 'loop'; f.block = -1; if (!here) { f.step = -1; f.playing = false; f.pads = f.pads.map(p => p && { ...p, pos: null }); }
    trainFeeds.pads = f; gridTrains.ingest(f, now); trainGeom.pads = gridGeometry();
  }
  if (ui.view === 'song' && songTrains) { const f = soundFeed(n); if (f.mode !== 'song') f.pads = f.pads.map(p => p && { ...p, pos: null, steps: 0 }); trainFeeds.song = f; songTrains.ingest(f, now); trainGeom.song = songGeometry(); }
  // The yard remembers the last bar, so it listens in every view and is full when you arrive.
  if (yard) { trainFeeds.perform = soundFeed(n); yard.ingest(trainFeeds.perform, now); if (ui.view !== 'perform') yard.frame(now); }
}
let gridTrains, songTrains, yard;
const trainFeeds = {}, trainGeom = {}, trainDrawn = {};
function gridGeometry() {
  const grid = $('grid'), steps = grid.querySelectorAll('[data-r="0"]'), firsts = grid.querySelectorAll('[data-s="0"]');
  if (steps.length < 16 || firsts.length < 8 || !grid.clientWidth) return null;
  const x0 = steps[0].offsetLeft, pitch = (steps[15].offsetLeft - x0) / 15, w = grid.clientWidth, h = grid.clientHeight;
  return { w, h, rows: [...firsts].map(b => ({ y: b.offsetTop + b.offsetHeight / 2, h: b.offsetHeight })), xAt: st => x0 + st * pitch,
    clip: { x: x0, y: 0, w: w - x0, h }, wrap: true, body: .92, signals: grid.querySelector('.sig')?.offsetWidth ? false : null }; // narrow grids have no signal buttons, so the drawing marks a held row
}
function songGeometry() {
  const view = $('lanes').parentElement, v = view.getBoundingClientRect(), first = $('blk0'); if (!first || !v.width) return null;
  const names = $('lanes').firstElementChild.getBoundingClientRect(), sw = Math.max(0, Math.min(100, S.swing || 0)) / 300;
  let start = 0;
  const parts = S.song.map((b, i) => { const q = $('blk' + i)?.getBoundingClientRect(), o = { from: start, len: b.bars * 16, x: (q?.x || 0) - v.x, w: q?.width || 1 }; start += o.len; return o; });
  const at = st => { const p = parts.find(q => st < q.from + q.len) || parts[parts.length - 1]; return p.x + (st - p.from) / p.len * p.w; };
  const late = st => st + (st & 1 ? sw : 0); // swing holds the off-beat sixteenths back, as the strips are drawn
  const rows = [...first.querySelectorAll('.cell')].map(c => { const q = c.getBoundingClientRect(); return { y: q.y - v.y + q.height / 2, h: q.height }; });
  if (rows.length < 8) return null;
  return { w: v.width, h: v.height, rows, xAt: st => { const k = Math.floor(st), f = st - k; return at(late(k) + (late(k + 1) - late(k)) * f); },
    clip: { x: names.right - v.x, y: rows[0].y - rows[0].h / 2, w: v.width - (names.right - v.x), h: rows[7].y - rows[0].y + rows[0].h }, late, wrap: false, body: .92, signals: false };
}
function drawDiagrams(now) {
  drawLiveWires(now);
  drawTrains('pads', gridTrains, $('gridTrains'), now);
  drawTrains('song', songTrains, $('songTrains'), now);
  if (ui.view === 'perform') drawYard(now);
}
function drawTrains(view, model, c, now) {
  if (!model || !c) return;
  const geom = trainGeom[view], f = ui.view === view && !ui.ear && geom ? model.frame(now) : null;
  const runs = !!f && (f.active || f.trains.length > 0) && (view === 'pads' || f.head >= 0);
  if (runs !== !!trainDrawn[view]) { trainDrawn[view] = runs; if (view === 'pads') $('grid').classList.toggle('running', runs); if (!runs) fit(c); }
  if (!runs) return;
  const host = view === 'pads' ? $('grid') : $('lanes').parentElement;
  const box = [host.offsetLeft, host.offsetTop, host.clientWidth, view === 'pads' ? host.clientHeight : host.clientHeight].join();
  if (c.dataset.box !== box) { const [x, y, w, h] = box.split(','); c.dataset.box = box; c.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`; }
  const [g] = fit(c), k = Math.floor(f.head);
  if (view === 'song' && geom.xAt(k + 1) - geom.xAt(k) < 9) drawLoupe(g, geom, f); else model.draw(g, geom, f, trainFeeds[view], diagramColors());
}
/* At the song's scale a drum hit is a few pixels long. A magnifier rides with the playhead and shows the last seven steps
   and the next four at a size you can watch: solid once heard, faint while still to come, hollow on a held track. */
const LOUPE = { step: 12, back: 7, front: 4 };
function drawLoupe(g, geom, f) {
  const { step, back, front } = LOUPE, { clip, rows } = geom, x = geom.xAt(f.head), now = Math.floor(f.head), at = st => { const k = Math.floor(st); return geom.late(k) + (geom.late(k + 1) - geom.late(k)) * (st - k); };
  const l = x - back * step, r = x + front * step, zero = at(f.head), beat = 60 / S.bpm / 4, starts = []; let total = 0;
  S.song.forEach(b => { starts.push([total, b]); total += b.bars * 16; });
  const partAt = st => { for (let i = starts.length - 1; i >= 0; i--) if (st >= starts[i][0]) return starts[i][1]; };
  g.save(); g.beginPath(); g.rect(clip.x, clip.y, clip.w, clip.h); g.clip();
  g.fillStyle = COL.gauge; g.fillRect(l, clip.y, r - l, clip.h);
  g.beginPath(); g.rect(l, clip.y, r - l, clip.h); g.clip();
  for (let st = Math.max(0, now - back); st <= Math.min(total - 1, now + front + 1); st++) if (st % 4 === 0) { g.fillStyle = COL.time; g.globalAlpha = .4; g.fillRect(Math.round(x + (at(st) - zero) * step), clip.y, 1, clip.h); g.globalAlpha = 1; }
  for (let i = 0; i < 8; i++) {
    const p = S.pads[i], sil = p && silhouette(p), row = rows[i]; if (!sil) continue;
    const held = ui.held >> i & 1, hits = [];
    for (let st = Math.max(0, now - back - 16); st <= Math.min(total - 1, now + front + 1); st++) { const b = partAt(st); if (b && S.pats[b.pat][i] >> (st % 16) & 1 && !(b.mute >> i & 1)) hits.push(st); }
    hits.forEach((st, k) => {
      const a = x + (at(st) - zero) * step, long = sil.sec / beat * step, next = k + 1 < hits.length ? x + (at(hits[k + 1]) - zero) * step : Infinity, end = Math.min(a + long, next - 1.5);
      if (end < l || a > r) return;
      const part = (from, to, alpha) => { if (to <= from) return; g.save(); g.beginPath(); g.rect(from, row.y - row.h / 2, to - from, row.h); g.clip(); g.globalAlpha = alpha; g.fillStyle = held ? COL.gauge : COL.sound; traceSilhouette(g, sil, p.rev, a, row.y, long, row.h * .9); if (held) { g.strokeStyle = COL.sound; g.lineWidth = 1; g.stroke(); } g.restore(); };
      part(a, Math.min(end, x), 1); part(Math.max(a, x), end, .36);
    });
  }
  g.fillStyle = COL.time; g.fillRect(x - 1, clip.y, 2, clip.h);
  for (const t of f.trains) if (!t.ghost && !t.waiting && rows[t.pad]) { const tall = Math.max(5, t.amp * rows[t.pad].h * .9); g.fillStyle = '#FFFBF2'; g.fillRect(x - 2, rows[t.pad].y - tall / 2, 4, tall); }
  g.strokeStyle = '#FFFBF2'; g.lineWidth = 1.5; g.strokeRect(l + .75, clip.y + .75, r - l - 1.5, clip.h - 1.5);
  g.restore();
}
function diagramColors() {
  return { ink: '#FFFBF2', sound: COL.sound, soundHi: '#FF9C86', time: COL.time, mod: COL.mod, screen: COL.screen || '#14191E', grid: COL.grid, off: COL.off, hair: COL.hair, gauge: COL.gauge, fontUI: COL.fontUI, fontMono: COL.fontMono };
}
let landscape = false; // the older drawing of the sound as hills, for anyone who prefers it
const yardShows = c => !!yard && !landscape && c.clientWidth >= 320 && c.clientHeight >= 72;
$('stageLook').onclick = () => {
  landscape = !landscape; $('stageLook').textContent = landscape ? 'Show tracks' : 'Show landscape';
  $('yardSignals').hidden = landscape; yardDirty = true; ui.dirty = 1;
  if (landscape) drawPerformStage(ui.snap);
};
let yardAt = -1;
const yardTop = h => h >= 200 ? 62 : h >= 150 ? 26 : 0; // room for the title and the strip that shows where the music is
function drawYard(now) {
  const c = $('stageCanvas'); if (!c?.clientWidth || !yardShows(c)) return;
  if (!trainFeeds.perform || !ui.snap) trainFeeds.perform = soundFeed(ui.snap), yard.ingest(trainFeeds.perform, now);
  const f = yard.frame(now), n = ui.snap;
  if (!f.active && yardAt === 0 && !ui.dirty && !yardDirty) return; // at rest, and already drawn that way
  yardAt = f.active ? 1 : 0; yardDirty = false;
  const [g, w, h] = fit(c), top = yardTop(h), col = diagramColors();
  g.fillStyle = col.screen; g.fillRect(0, 0, w, h);
  const inSong = stageTitle(n, !!(n && (n.playing || !n.quiet)));
  g.save(); g.translate(0, top); yard.draw(g, w, h - top, f, trainFeeds.perform, col); g.restore();
  if (top > 40) drawStageStrip(g, w, n, inSong, voicePalette());
  placeYardSignals(w, h - top, top);
}
let yardDirty = true, yardBox = '';
// Real buttons lie over the drawn signals, so a keyboard and a screen reader can reach them too.
function placeYardSignals(w, h, top) {
  const tracks = yard.layout(w, h).tracks, box = $('yardSignals'), key = [w, h, top, tracks.map(t => t ? 1 : 0).join(''), S.pads.map(p => p?.name || '').join('|')].join();
  if (key === yardBox) return; yardBox = key;
  box.replaceChildren(...S.pads.map((p, i) => {
    const q = tracks[i]?.hitSignal; if (!p || !q) return null;
    const b = signalButton(i); b.style.cssText = `left:${q.x}px;top:${q.y + top}px;width:${q.w}px;height:${q.h}px`; return b;
  }).filter(Boolean));
}
$('stageCanvas').addEventListener('pointerdown', e => {
  const c = $('stageCanvas'); if (!yardShows(c) || e.button > 0) return;
  const q = c.getBoundingClientRect(), top = yardTop(q.height), t = yard.hitTest(q.width, q.height - top, e.clientX - q.x, e.clientY - q.y - top); if (!t) return;
  e.preventDefault(); if (t.kind === 'signal') setHeld(t.pad); else hit(t.pad);
});
function drawLiveWires(now) {
  const c = $('wireLive'); if (!c) return;
  const on = !!liveWire && ui.view === 'patch' && !ui.ear && c.clientWidth > 0 && liveWire.active(now);
  if (!on) {
    if (liveDrawn) { liveDrawn = false; fit(c); document.querySelectorAll('#wires .riding').forEach(p => p.classList.remove('riding')); }
    return;
  }
  liveDrawn = true;
  const [g] = fit(c), list = [];
  for (const [id, main] of cableMainMap) {
    const out = id.split('>')[0], rides = mutedCable !== id && !main.classList.contains('tap') && !main.classList.contains('wild') && liveWire.moves(id, out);
    main.classList.toggle('riding', rides); if (!rides) continue;
    const d = main.getAttribute('d'); let e = wirePoints.get(id);
    if (e?.d !== d) { const len = main.getTotalLength(); wirePoints.set(id, e = { d, pts: liveWireMod.samplePath(s => main.getPointAtLength(s), len) }); }
    list.push({ id, out, pts: e.pts, color: main.getAttribute('stroke'), edge: COL.gauge, width: 5.6,
      alpha: activeTrace ? (activeTrace.cables.includes(id) ? 1 : .14) : ui.cable && ui.cable !== id ? .34 : 1 });
  }
  liveWire.draw(g, list, now);
}
/* Pull a wire aside and let go: it rings and plays a note. The nearer the jack it leaves from, the lower the note. */
function pullWire(id, e) {
  const main = cableMainMap.get(id); if (!liveWire || !main || e.button > 0) return;
  const len = main.getTotalLength(), pts = liveWireMod.samplePath(s => main.getPointAtLength(s), len);
  const box = $('mods').getBoundingClientRect(), x0 = e.clientX - box.x, y0 = e.clientY - box.y;
  let k = 0, near = Infinity;
  for (let i = 0; i < pts.n; i++) { const q = (pts.x[i] - x0) ** 2 + (pts.y[i] - y0) ** 2; if (q < near) { near = q; k = i; } }
  let pulling = false;
  const move = ev => {
    if (ev.pointerId !== e.pointerId) return;
    const d = (ev.clientX - e.clientX) * pts.nx[k] + (ev.clientY - e.clientY) * pts.ny[k];
    if (!pulling && Math.abs(d) < 9) return;
    if (!pulling) { pulling = true; stopProbe(); $('mods').classList.add('pulling'); }
    liveWire.pull(id, k * pts.step, d);
  };
  const end = ev => {
    if (ev.pointerId !== e.pointerId) return;
    removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    if (!pulling) return;
    $('mods').classList.remove('pulling');
    const force = liveWire.letGo(performance.now());
    if (ev.type === 'pointercancel' || force < .18) return;
    const note = Math.min(7, Math.floor(k / pts.n * 8));
    key(note, true); setTimeout(() => key(note, false), 190);
  };
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
}

/* ---------- Stop signals: hold a pad's steps back while the music plays. Live only, never saved with the song ---------- */
ui.held = 0;
function clearHeld() { if (ui.held) { ui.held = 0; send({ t: 'hold', mask: 0 }); syncHeld(); } }
function setHeld(i, on = !(ui.held >> i & 1)) {
  if (!S.pads[i] && on) return;
  const next = on ? ui.held | 1 << i : ui.held & ~(1 << i);
  if (next === ui.held) return;
  ui.held = next; send({ t: 'hold', mask: next }); syncHeld();
  say(`${S.pads[i]?.name || 'Pad ' + (i + 1)} ${on ? 'is held. Its steps are silent until you let it go.' : 'is running again.'}`);
}
function syncHeld() {
  const loaded = S.pads.reduce((m, p, i) => m | (p ? 1 << i : 0), 0);
  if (ui.held & ~loaded) { ui.held &= loaded; send({ t: 'hold', mask: ui.held }); }
  document.querySelectorAll('#grid [data-s]').forEach(b => b.classList.toggle('wait', !!(ui.held >> +b.dataset.r & 1)));
  document.querySelectorAll('.sig').forEach(b => { const i = +b.dataset.pad, on = !!(ui.held >> i & 1); b.setAttribute('aria-pressed', on); b.title = on ? 'Let this track run' : 'Hold this track'; });
  for (let i = 0; i < 8; i++) $('pad' + i)?.classList.toggle('held', !!(ui.held >> i & 1));
  ui.dirty = 1; yardDirty = true;
}
function signalButton(i) {
  const b = el('button', { className: 'sig', type: 'button', onclick: () => setHeld(i) }, el('i'));
  b.dataset.pad = i; b.style.gridRow = `${i + 1} / ${i + 2}`;
  const on = !!(ui.held >> i & 1);
  b.setAttribute('aria-label', 'Hold ' + (S.pads[i]?.name || 'pad ' + (i + 1))); b.setAttribute('aria-pressed', on); b.title = on ? 'Let this track run' : 'Hold this track';
  return b;
}
/* Send the song to another part: at once when stopped, on the next bar line when it is playing. */
function rideButton(b, i) {
  const x = btn('▸', () => {
    const from = S.song.slice(0, i).reduce((a, q) => a + q.bars, 0);
    if (ui.playing && ui.mode === 'song') { ui.songWhole = false; send({ t: 'jump', bar: from }); say(b.name + ' is next, on the bar line.'); }
    else play('song', from);
  });
  x.className = 'ride'; x.title = 'Play from here'; x.setAttribute('aria-label', 'Play from ' + b.name);
  return x;
}

let lastStep = -2, lastBlk = -2, lastHits = '';
function frame() {
  requestAnimationFrame(frame); const n = ui.snap, now = performance.now();
  syncPatJunction();
  if (activeTrace && now - lastStagePush > 1000) pushStage();
  renderCablePulses(now);
  if (!n) {
    drawDiagrams(now);
    updateAcousticIdentity(null);
    if (ui.dirty) {
      ui.dirty = 0;
      for (const [c, i] of scopes) {
        if (!c.clientWidth) continue;
        if (drawPeelPreviewOnScope(c, i)) continue;
        if (i === 5) drawFilterScreen(c, null);
        else if (i === 3) drawEnvScreen(c, null);
        else if (i === 7) drawFxScreen(c, null);
        else { const [g, w, h] = fit(c); line(c, i, [g, rest(i, w, h)], true); }
      }
      drawOutMeter(null);
      if (ui.view === 'perform' && !yardShows($('stageCanvas'))) drawPerformStage(null);
    }
    return;
  }
  updateAcousticIdentity(n);
  if (n !== frame.n) feedDiagrams(n, now);
  drawDiagrams(now);
  if (n !== frame.n || ui.dirty || filterTrail.length || fxTrail.length || filterAnchor || envDragGhost) { frame.n = n; ui.dirty = 0;
    const pal = voicePalette(), alive = !!(n.playing || !n.quiet);
    for (const [c, i] of scopes) {
      if (!c.clientWidth) continue;
      if (drawPeelPreviewOnScope(c, i)) continue;
      if (i === 5) { drawFilterScreen(c, n); continue; }
      if (i === 3) { drawEnvScreen(c, n); continue; }
      if (i === 7) { drawFxScreen(c, n); continue; }
      const [g, w, h] = fit(c), d = n.scopes[i], ctl = isCtl(i);
      if (!n.playing && i !== 2 && i !== OUTS.length && n.quiet) { line(c, i, [g, rest(i, w, h)], true); continue; }
      let a = 0, len = ctl ? 128 : 480; if (!ctl) { while (a < 500 && !(d[a] <= 0 && d[a + 1] > 0)) a++; if (a >= 500) a = 0; }
      const col = ui.dare && !ctl ? warmColor(ui.dare.warmth) : (ctl ? COL.mod : pal.main);
      const lv = Math.min(1, (n.mixMeter || 0) * 1.5);
      // Calibrated drafting horizon inside Oscillator & LFO OLEDs
      g.strokeStyle = tint(COL.ink, 6); g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
      // Acoustic-character rendering: warm organic under-fill vs. crisp metallic overtone echo
      if (!ui.ear && !calm) {
        if (!ctl && vis.warmth > 0.5) {
          const wg = g.createLinearGradient(0, 0, 0, h);
          wg.addColorStop(0, rgbStr(pal.mainRgb, 0.22 * vis.warmth));
          wg.addColorStop(0.5, rgbStr(pal.mainRgb, 0.04));
          wg.addColorStop(1, rgbStr(pal.mainRgb, 0.18 * vis.warmth));
          g.beginPath(); g.moveTo(0, h / 2);
          for (let k = 0; k < len; k += 2) g.lineTo(k / (len - 1) * w, h / 2 - Math.max(-1, Math.min(1, d[a + k])) * (h / 2 - 4));
          g.lineTo(w, h / 2); g.closePath(); g.fillStyle = wg; g.fill();
        }
        for (let r = 2; r >= 1; r--) {
          g.beginPath();
          for (let k = 0; k < len; k += 2) {
            const s = Math.max(-1, Math.min(1, d[a + k]));
            const shift = (!ctl && vis.edge > 0.52) ? (r * 3) : 0;
            const y = h / 2 - s * (h / 2 - 4) * (1 - r * 0.15) + r * (ctl ? 2.0 : (vis.edge > 0.52 ? 1.4 : 2.8)) * (0.6 + lv * 0.45);
            const x = Math.min(w, k / (len - 1) * w + shift);
            k ? g.lineTo(x, y) : g.moveTo(x, y);
          }
          g.strokeStyle = (!ctl && vis.edge > 0.52 && r === 1) ? pal.hi : col;
          g.globalAlpha = 0.2 + lv * 0.18; g.lineWidth = vis.edge > 0.52 ? 1.0 : 1.3; g.stroke();
        }
        g.globalAlpha = 1;
      }
      g.beginPath(); for (let k = 0; k < len; k++) { const y = h / 2 - Math.max(-1, Math.min(1, d[a + k])) * (h / 2 - 4); g.lineTo(k / (len - 1) * w, y); }
      g.strokeStyle = col; g.lineWidth = (!ctl && vis.edge > 0.58) ? 1.9 : 2.5; g.stroke();
      // Live LFO output beacon on right edge
      if (ctl && i === 2 && alive && !ui.ear) {
        const ly = h / 2 - Math.max(-1, Math.min(1, n.v[2] || 0)) * (h / 2 - 5);
        g.beginPath(); g.arc(w - 5, ly, 3.6, 0, 6.283); g.fillStyle = COL.ink; g.fill();
      }
    }
    if (ui.view === 'perform' && !yardShows($('stageCanvas'))) drawPerformStage(n);
    drawOutMeter(n);
    const st = n.playing ? n.step % 16 : -1;
    const gridSt = n.playing && n.cur === ui.editPat ? st : -1;
    if (st !== lastStep || gridSt !== frame.gst) { lastStep = st; frame.gst = gridSt; document.querySelectorAll('#grid button[data-s]').forEach(b => b.classList.toggle('now', +b.dataset.s === gridSt)); document.querySelectorAll('#handSteps button[data-hs]').forEach(b => b.classList.toggle('now', +b.dataset.hs === gridSt)); [...$('steps').children].forEach((d, i) => d.classList.toggle('now', st >= 0 && n.mode === 'loop' && i === st >> 1)); }
    const bk = n.playing && n.mode === 'song' ? n.block : -1; if (bk !== lastBlk) { lastBlk = bk; } S.song.forEach((_, i) => $('blk' + i)?.classList.toggle('now', i === bk)); songHead(n); showJump(n);
    const hs = n.hits.join(); if (hs !== lastHits) { lastHits = hs; for (let i = 0; i < 8; i++) $('pad' + i).classList.toggle('hit', n.hits.includes(i)); }
    if (n.padPos && !ui.ear) { for (const [i, c] of padCanvases) { const pos = n.padPos[i]; if (pos != null || c.dataset.was) { drawPadWave(c, S.pads[i], pos ?? null); c.dataset.was = pos != null ? '1' : ''; } } }
    if (redraw) { const p = S.pads[ui.pad], pos = ui.ear ? null : n.padPos?.[ui.pad]; ribbon.playhead(pos == null || !smp[p?.sid] ? null : (p.start + pos * (p.end - p.start)) * smp[p.sid].d.length / p.recipe.len); }
    drawLiveTape(n); // stays dimly rolling in Ear mode too!
    if (!ui.ear && !calm && (ui.loomActive || n.playing || !n.quiet)) {
      tapeSpinAngle = (tapeSpinAngle + (ui.loomActive ? loomRate * 8 : 5)) % 360;
      const tf = `rotate(${tapeSpinAngle.toFixed(1)}deg)`;
      if ($('reelL')) $('reelL').style.transform = tf;
      if ($('reelR')) $('reelR').style.transform = tf;
    }
    if (ui.rewind && (preview || (ui.loomActive && loomBuf?.big))) drawTape();
    if (sl && preview) drawSlicer();
    for (const f of flows) {
      let v = 0;
      if (alive) {
        v = isCtl(f[1]) ? Math.abs(n.v[f[1]]) : 0;
        if (!isCtl(f[1])) { const d = n.scopes[f[1]]; for (let k = 0; k < 1024; k += 8) v = Math.max(v, Math.abs(d[k])); }
      }
      f[3] = Math.min(1, v);
      f[0].style.opacity = alive ? (f[3] * 0.85).toFixed(2) : '0';
      if (f[4]) f[4].style.strokeWidth = (!calm && !ui.ear && alive) ? (5.4 + f[3] * 3.0).toFixed(1) : '6';
    }
    const p = S.patch.p, cs = S.patch.cables;
    for (const [key, [dot, d, jack]] of Object.entries(mdots)) {
      let sum = 0, has = false;
      for (const c of cs) if (c.endsWith('>' + jack)) { const oi = OUTS.indexOf(c.split('>')[0]); if (oi >= 0) { sum += n.v[oi]; has = true; } }
      if (!has || (!n.playing && n.quiet)) { dot.hidden = true; continue; }
      let v = p[key];
      if (key === 'oscTune') v = Math.max(-24, Math.min(24, p.oscTune + sum * p.oscMod * 48));
      else if (key === 'lfoRate') v = Math.max(.05, Math.min(30, p.lfoRate * Math.pow(2, Math.max(-4, Math.min(4, sum * 2)))));
      else if (key === 'ampLevel') v = Math.max(0, Math.min(1, p.ampLevel * Math.max(0, Math.min(1.5, sum))));
      dot.hidden = false;
      if (key === 'ampLevel') dot.style.top = Math.max(4, Math.min(96, 100 - toPos(d, v) / 10)) + '%';
      else dot.style.left = Math.max(3, Math.min(97, toPos(d, v) / 10)) + '%';
    }
    const ps = $('probeScope');
    if (ps && ps.clientWidth) {
      const i = +ps.dataset.out, [g, w, h] = fit(ps), d = n.scopes[i], ctl = isCtl(i);
      let a = 0, len = ctl ? 128 : 480; if (!ctl) { while (a < 500 && !(d[a] <= 0 && d[a + 1] > 0)) a++; if (a >= 500) a = 0; }
      g.beginPath(); for (let k = 0; k < len; k++) {
        const s = d[a + k];
        const y = i === 0 ? h - 4 - Math.max(0, Math.min(1, s / 2)) * (h - 8) : (i === 1 || i === 3 || i === 8) ? h - 4 - Math.max(0, Math.min(1, s)) * (h - 8) : h / 2 - Math.max(-1, Math.min(1, s)) * (h / 2 - 3);
        g.lineTo(k / (len - 1) * w, y);
      }
      g.strokeStyle = ctl ? COL.mod : pal.main; g.lineWidth = 2; g.stroke();
    }
    pushStage();
  }
  if (!calm && vis.wasAlive) for (const f of flows) { f[2] -= .25 + (f[3] || 0) * 1.45; f[0].style.strokeDashoffset = f[2] % 24; }
}

/* ---------- Collapsible Pad FX Send Bus & Perform-ready action API ---------- */
const studioMQ = matchMedia('(min-width:1560px) and (min-height:860px)');
const studioDocked = () => studioMQ.matches && ui.view === 'patch' && !ui.wideRack;
const fxBayVisible = () => ui.fxOpen || studioDocked();
let fxParamsPending = false;
function syncStudioDock() {
  const bay = $('fxBay'), slot = $('studioFxSlot'), deck = $('deckWrap');
  if (studioDocked()) {
    if (bay.parentElement !== slot) slot.append(bay);
    bay.hidden = false;
    bay.style.maxHeight = '';
    renderFxBay();
  } else {
    if (bay.parentElement !== deck) deck.insertBefore(bay, $('tapeSlot'));
    bay.hidden = !ui.fxOpen;
    if (ui.fxOpen) fitFxBay();
    performSurface?.releaseDesk();
  }
  syncFxBtn();
}
studioMQ.addEventListener('change', syncStudioDock);
function syncFxBtn() {
  const b = $('fxBtn'); if (!b) return;
  $('perfFx').setAttribute('aria-expanded', !!ui.fxOpen);
  const f = S.fx || defaultPadFx();
  const hasSend = f.on && (S.pads.some(p => p && p.send > 0) || S.pads.some((p, r) => p && S.fxSteps?.some(rows => rows[r])));
  b.classList.toggle('hot', hasSend);
  if (studioDocked()) {
    b.removeAttribute('aria-expanded');
    b.title = 'Jump to docked Pad FX';
  } else {
    b.setAttribute('aria-expanded', String(!!ui.fxOpen));
    b.title = 'Open Pad FX';
  }
  b.textContent = hasSend ? `FX · ${PAD_FX_META[f.type].name.split(' ')[0]}` : 'FX';
}
function closeFxBay(refocus) {
  if (studioDocked()) return;
  if (!ui.fxOpen) return;
  const hadFocus = $('fxBay')?.contains(document.activeElement);
  ui.fxOpen = false;
  $('fxBay').hidden = true;
  syncFxBtn();
  if (refocus || hadFocus) $(ui.view === 'perform' ? 'perfFx' : 'fxBtn')?.focus({ preventScroll: true });
}
function fitFxBay() { // never taller than the room above the deck
  if (studioDocked()) return;
  $('fxBay').style.maxHeight = Math.max(120, $('deckWrap').getBoundingClientRect().top - 8) + 'px';
}
new ResizeObserver(() => { if (ui.fxOpen) fitFxBay(); }).observe($('deckWrap')); // Steps makes the deck taller
function openFxBay() {
  if (studioDocked()) { $('pfxTitle').focus({ preventScroll: true }); return; }
  if (ui.fxOpen) { closeFxBay(true); return; }
  closeRewind(); closeSlicer(); closeDrumMaker(); stopProbe();
  ui.fxOpen = true;
  $('fxBay').hidden = false;
  renderFxBay();
  fitFxBay();
  syncFxBtn();
  $('pfxTitle')?.focus({ preventScroll: true });
}
function makeFxNum(id, label, val, stepN, fmt, onVal, onCommit, disabled = false) {
  const out = el('output', { textContent: fmt(val) });
  const inp = el('input', { type: 'range', id, min: 0, max: 1000, step: stepN, value: Math.round(val * 1000), disabled });
  inp.setAttribute('aria-label', label);
  inp.setAttribute('aria-valuetext', fmt(val));
  const box = el('label', { className: 'num' + (disabled ? ' empty' : '') + (!disabled && val > 0 ? ' hot' : ''), title: disabled ? label : `Drag sideways or use arrow keys to adjust ${label}` }, el('span', { textContent: label }), out, inp);
  if (disabled) return box;
  let from = null;
  const setV = (v, done) => {
    const c = Math.max(0, Math.min(1, v));
    out.textContent = fmt(c);
    inp.value = Math.round(c * 1000);
    inp.setAttribute('aria-valuetext', fmt(c));
    box.classList.toggle('hot', c > 0);
    onVal(c);
    if (done) onCommit(c);
  };
  box.onpointerdown = e => { if (e.button > 0) return; e.preventDefault(); inp.focus({ preventScroll: true }); box.setPointerCapture(e.pointerId); audio(); box.dataset.dragging = '1'; from = { x: e.clientX, n: +inp.value, moved: false }; };
  box.onpointermove = e => { if (!from) return; const dx = e.clientX - from.x; if (!from.moved && Math.abs(dx) < 3) return; from.moved = true; const n = Math.max(0, Math.min(1000, from.n + dx * 4.5)); setV(n / 1000, false); if (e.pointerType === 'pen') showTip(e.clientX, e.clientY, `${label} ${out.textContent}`); };
  box.onpointerup = box.onpointercancel = box.onlostpointercapture = () => {
    if (!from) return;
    const moved = from.moved;
    from = null; delete box.dataset.dragging; clearAim();
    if (moved) setV(+inp.value / 1000, true);
    if (box.parentElement === $('pfxSends')) syncFxSends();
    else if (fxParamsPending) renderFxBay();
  };
  inp.oninput = () => setV(+inp.value / 1000, false);
  inp.onchange = () => setV(+inp.value / 1000, true);
  inp.onkeydown = e => {
    const dir = (e.key === 'ArrowRight' || e.key === 'ArrowUp') ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowDown') ? -1 : e.key === 'PageUp' ? 3 : e.key === 'PageDown' ? -3 : 0;
    if (!dir) return;
    e.preventDefault(); audio();
    const st = stepN > 10 ? stepN : (e.shiftKey ? 10 : 50);
    setV(Math.max(0, Math.min(1000, +inp.value + dir * st)) / 1000, true);
  };
  return box;
}
function audibleSend(p, i) {
  return performSurface?.previewSend(i) ?? p?.send ?? 0;
}
function makeFxSendControl(p, i) {
  const lbl = p ? p.name : 'Pad ' + (i + 1);
  return makeFxNum('pfxS' + i, lbl, audibleSend(p, i), 10, pct,
    v => dispatchFxAction({ type: 'setPadSend', pad: i, send: v, commitNow: false }),
    v => dispatchFxAction({ type: 'setPadSend', pad: i, send: v, commitNow: true }),
    !p);
}
function renderFxSends() {
  const row = $('pfxSends'); if (!row) return;
  row.replaceChildren(...S.pads.map((p, i) => makeFxSendControl(p, i)));
}
function syncFxSends() { // update open send controls in place so active drags and focus survive pad changes
  const row = $('pfxSends'); if (!row || row.children.length !== S.pads.length) return renderFxSends();
  for (let i = 0; i < S.pads.length; i++) {
    const p = S.pads[i], box = row.children[i], inp = box.querySelector('input');
    if (box.dataset.dragging) continue;
    if (!inp) { row.children[i].replaceWith(makeFxSendControl(p, i)); continue; }
    const hasPad = !!p, hadPad = !inp.disabled;
    if (hasPad !== hadPad) {
      const focused = document.activeElement === inp;
      const next = makeFxSendControl(p, i);
      box.replaceWith(next);
      if (focused && hasPad) next.querySelector('input')?.focus({ preventScroll: true });
      continue;
    }
    const lbl = p ? p.name : 'Pad ' + (i + 1);
    const sp = box.querySelector('span');
    if (sp && sp.textContent !== lbl) sp.textContent = lbl;
    if (inp.getAttribute('aria-label') !== lbl) inp.setAttribute('aria-label', lbl);
    box.title = hasPad ? `Drag sideways or use arrow keys to adjust ${lbl}` : lbl;
    if (hasPad) {
      const v = Math.max(0, Math.min(1, audibleSend(p, i))), rv = String(Math.round(v * 1000));
      if (inp.value !== rv) inp.value = rv;
      const out = box.querySelector('output');
      if (out) out.textContent = pct(v);
      inp.setAttribute('aria-valuetext', pct(v));
      box.classList.toggle('hot', v > 0);
    }
  }
}
function renderFxBay() {
  const bay = $('fxBay'); if (!bay) return;
  S.fx = cleanPadFx(S.fx);
  const f = S.fx, meta = PAD_FX_META[f.type];
  bay.classList.toggle('bypassed', !f.on);
  $('pfxOn').textContent = f.on ? 'On' : 'Bypass';
  $('pfxOn').setAttribute('aria-pressed', String(f.on));
  for (let t = 0; t < 4; t++) $('pfxT' + t)?.setAttribute('aria-pressed', String(f.type === t));
  $('pfxSay').textContent = `${meta.name} — ${meta.why}`;
  const params = $('pfxParams');
  fxParamsPending = !!params.querySelector('[data-dragging]');
  if (!fxParamsPending) {
    const step1 = f.type === 0 ? 250 : 10;
    params.replaceChildren(
      makeFxNum('pfxTime', meta.p1[0], f.time, step1, meta.p1[1], v => dispatchFxAction({ type: 'setFx', time: v, commitNow: false }), v => dispatchFxAction({ type: 'setFx', time: v, commitNow: true })),
      makeFxNum('pfxFeed', meta.p2[0], f.feed, 10, meta.p2[1], v => dispatchFxAction({ type: 'setFx', feed: v, commitNow: false }), v => dispatchFxAction({ type: 'setFx', feed: v, commitNow: true })),
      makeFxNum('pfxWet', 'Wet', f.wet, 10, pct, v => dispatchFxAction({ type: 'setFx', wet: v, commitNow: false }), v => dispatchFxAction({ type: 'setFx', wet: v, commitNow: true })),
    );
  }
  syncFxSends();
}
// Explicit action API shared by the FX bay and future Perform/Pocket controllers
function dispatchFxAction(action) {
  if (!action || typeof action !== 'object') return false;
  S.fx = cleanPadFx(S.fx);
  let changed = false;
  if (action.type === 'toggleFx') {
    S.fx.on = action.on != null ? !!action.on : !S.fx.on;
    changed = true;
  } else if (action.type === 'setFxType' && [0, 1, 2, 3].includes(+action.fxType)) {
    S.fx.type = +action.fxType;
    changed = true;
  } else if (action.type === 'setFx') {
    if (action.on != null) { S.fx.on = !!action.on; changed = true; }
    if ([0, 1, 2, 3].includes(+action.fxType)) { S.fx.type = +action.fxType; changed = true; }
    if (Number.isFinite(+action.time)) { S.fx.time = Math.max(0, Math.min(1, +action.time)); changed = true; }
    if (Number.isFinite(+action.feed)) { S.fx.feed = Math.max(0, Math.min(1, +action.feed)); changed = true; }
    if (Number.isFinite(+action.wet)) { S.fx.wet = Math.max(0, Math.min(1, +action.wet)); changed = true; }
  } else if (action.type === 'setPadSend') {
    const i = Math.round(+action.pad);
    const p = S.pads[i];
    if (!p || !Number.isFinite(+action.send)) return false;
    p.send = Math.max(0, Math.min(1, +action.send));
    if (ui.view === 'perform') performSurface.sendEdited(i);
    changed = true;
    if (i === ui.pad && $('e-send')) {
      $('e-send').value = p.send;
      $('e-send').previousSibling.lastChild.textContent = pct(p.send);
    }
  }
  if (!changed) return false;
  sync('all');
  syncFxBtn();
  if (fxBayVisible()) {
    if (action.type === 'toggleFx' || action.type === 'setFxType') renderFxBay();
    else if (action.type === 'setPadSend') syncFxSends();
  }
  if (action.commitNow !== false) commit();
  return true;
}

/* ---------- wiring up ---------- */
function all() { clearMutedCable(true); clearWildCable(true); cancelWander(true); if (ui.view === 'perform') performSurface.leave(); controls(); wires(); pads(); edit(); pattern(); song(); transport(); guide(); hist(); note(); syncFxBtn(); if (fxBayVisible()) renderFxBay(); sync(); }
buildMods(); dragJacks(); view('patch');
const closeMenu = () => { document.querySelectorAll('details.more[open]').forEach(d => { d.open = false; }); };
addEventListener('pointerdown', e => {
  document.querySelectorAll('details.more[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
});
$('preset').append(
  el('option', { textContent: 'Presets', value: '' }),
  ...PRESET_GROUPS.map(g => {
    const og = el('optgroup', { label: g.label });
    for (const n of g.items) og.append(el('option', { textContent: n, value: n }));
    return og;
  }),
);
$('preset').onchange = e => {
  const n = e.target.value; e.target.value = ''; if (!n || !PRESETS[n]) return;
  logTapeEvent('preset', n);
  clearMutedCable(true); clearWildCable(true);
  stopProbe(); ui.ch = ui.chSnap = null; ui.editingAnc = null;
  const sc = S.patch.p.scale; S.patch = clone(PRESETS[n]); if (sc) S.patch.p.scale = sc;
  ui.cable = null; ui.presetInfo = { name: n, ...(PRESET_META[n] || {}) };
  sync('patch'); commit(); controls(); wires(); renderRippleBar(); guide();
  const why = PRESET_META[n]?.why || '';
  if (why) note(`${n} — ${why}`); else note();
  flash(...MODS.map(m => 'm-' + m.id));
  say(why ? `Loaded ${n}. ${why}` : `Loaded ${n}.`);
};
$('nudge').onclick = () => { closeMenu(); const a = [...outs].filter(([d]) => !['outVol', 'ampLevel', 'oscTune'].includes(d[0]) && (S.patch.p.oscWave === 6 || !(d[0] in FM))).sort(() => Math.random() - .5).slice(0, 3);
  for (const [d, r] of a) S.patch.p[d[0]] = toVal(d, Math.max(0, Math.min(1000, +r.value + (Math.random() - .5) * 500))); const i = Math.floor(Math.random() * 8); S.patch.p.notes[i] = Math.floor(Math.random() * 11);
  sync('patch'); commit(); controls(); note(); flash('m-seq', ...a.map(x => x[1].closest('.mod').id)); say(`Changed ${a.map(x => x[0][1]).join(', ')} and note ${i + 1}.`); };
$('tryCh').onclick = () => { closeMenu(); loadChallenge(ui.ch && ui.ch.i != null ? (ui.ch.i + 1) % CHALLENGES.length : 0); };
$('nightBtn').onclick = () => {
  const on = document.documentElement.dataset.theme !== 'night';
  document.documentElement.dataset.theme = on ? 'night' : '';
  $('nightBtn').setAttribute('aria-pressed', on);
  refreshThemeTokens();
  say(on ? 'Night signalbox theme on.' : 'Archival paper theme on.');
};
$('earBtn').onclick = () => { ui.ear = !ui.ear; applyEar(); say(ui.ear ? 'Ear view on — scopes and signal motion hidden so you can listen first.' : 'Ear view off.'); };
$('wideBtn').onclick = () => {
  ui.wideRack = !ui.wideRack;
  document.body.classList.toggle('wide-rack', ui.wideRack);
  $('wideBtn').setAttribute('aria-pressed', ui.wideRack);
  $('wideBtn').textContent = ui.wideRack ? '⤡ Split' : '⤢ Wide';
  if (!ui.wideRack && ui.view === 'pads') view('patch');
  else syncStudioDock();
  ui.dirty = 1; wires();
  requestAnimationFrame(() => { ui.dirty = 1; wires(); drawWave(); drawLiveTape(ui.snap); drawFamilyCords(); });
  const hasDesk = window.matchMedia?.('(min-width: 1560px)').matches;
  say(ui.wideRack
    ? (hasDesk ? 'Wide patch rack on — Studio Desk hidden.' : 'Wide patch rack on.')
    : (hasDesk ? 'Studio Desk and pattern view restored.' : 'Split rack and pattern view on.'));
};
$('play').onclick = () => ui.playing ? stop() : play(ui.view === 'song' || (ui.view === 'perform' && ui.perfMode === 'song') ? 'song' : 'loop');
$('fxBtn').onclick = openFxBay;
$('pfxClose').onclick = () => closeFxBay(true);
$('pfxOn').onclick = () => { dispatchFxAction({ type: 'toggleFx' }); say(S.fx.on ? `Pad FX on (${PAD_FX_META[S.fx.type].name}).` : 'Pad FX bypassed.'); };
for (let t = 0; t < 4; t++) $('pfxT' + t).onclick = () => { dispatchFxAction({ type: 'setFxType', fxType: t }); say(`${PAD_FX_META[t].name} — ${PAD_FX_META[t].why}`); };
$('tPatch').onclick = () => view('patch');
$('tPads').onclick = () => {
  if (ui.view !== 'pads') view('pads');
  $('right').scrollTop = 0;
};
$('soundJump').onclick = () => {
  $('edit').scrollIntoView({ block: 'end', behavior: calm ? 'instant' : 'smooth' });
};
$('tSong').onclick = () => view('song');
$('tPerform').onclick = () => view('perform');
$('dareBtn').onclick = () => ui.dare ? stopDare() : startDare('nervous');
$('tryDare').onclick = () => { closeMenu(); startDare(ui.dare ? ui.dare.kind : 'nervous'); };
$('coverBtn').onclick = exportCoverArt;
$('perfCover').onclick = exportCoverArt;
$('perfRec').onclick = toggleTake;
$('mKeys').onclick = () => setHandMode('keys'); $('mSteps').onclick = () => setHandMode('steps');
$('live').onclick = () => { ui.live = !ui.live; sync('all'); transport(); };
$('bpm').oninput = e => { S.bpm = +e.target.value; $('bpmO').textContent = S.bpm; sync('all'); song(); };
$('bpm').onchange = () => { commit(); if (S.pads.some(p => p && smp[p.sid].d.length / smp[p.sid].sr > 1)) note('Caught loops keep their old speed. Catch them again at the new tempo to stay in time.'); };
$('capture').onclick = capture; $('undo').onclick = () => travel(past, future); $('redo').onclick = () => { closeMenu(); travel(future, past); };
$('take').onclick = () => { closeMenu(); toggleTake(); };
$('takePill').onclick = toggleTake;
$('shareSongMenu').onclick = () => { closeMenu(); $('shareSong').click(); };
$('copyP').onclick = () => { cancelWander(); const t = (ui.editPat + 1) % 4; S.pats[t] = [...S.pats[ui.editPat]]; S.acc[t] = [...S.acc[ui.editPat]]; S.fxSteps[t] = [...S.fxSteps[ui.editPat]]; sync('all'); commit(); song(); $('copyP').textContent = 'Copied'; setTimeout(pattern, 900); say(`Pattern ${'ABCD'[t]} is now a copy of ${'ABCD'[ui.editPat]}.`); };
$('clearP').onclick = () => { cancelWander(); S.pats[ui.editPat] = Array(8).fill(0); S.acc[ui.editPat] = Array(8).fill(0); S.fxSteps[ui.editPat] = Array(8).fill(0); sync('all'); commit(); pattern(); song(); syncFxBtn(); };
$('fxStepBrush').onclick = () => { ui.fxBrush = !ui.fxBrush; ui.accBrush = false; syncGrooveUI(); say(ui.fxBrush ? 'FX step brush on. Tap steps to throw just those hits into Pad FX.' : 'FX step brush off.'); };
$('accBrush').onclick = () => { ui.accBrush = !ui.accBrush; ui.fxBrush = false; syncGrooveUI(); say(ui.accBrush ? 'Accent brush on. Tap steps to accent them.' : 'Accent brush off.'); };
{ // Swing scrubber: drag sideways or focus + arrow keys (5% steps, Shift = 1%)
  const sb = $('swingBox'), sr = $('swing');
  let from = null;
  const applySw = (v, done) => { S.swing = Math.max(0, Math.min(100, Math.round(v))); syncGrooveUI(); sync('all'); drawSong(); if (done) commit(); };
  sb.onpointerdown = e => { if (e.button > 0) return; e.preventDefault(); sr.focus({ preventScroll: true }); sb.setPointerCapture(e.pointerId); from = { x: e.clientX, v: S.swing || 0, moved: false }; audio(); };
  sb.onpointermove = e => { if (!from) return; const dx = e.clientX - from.x; if (!from.moved && Math.abs(dx) < 3) return; from.moved = true; applySw(from.v + dx * .65, false); };
  sb.onpointerup = sb.onpointercancel = () => { if (!from) return; const m = from.moved; from = null; if (m) commit(); };
  sr.oninput = () => applySw(+sr.value, false);
  sr.onchange = () => commit();
  sr.onkeydown = e => {
    const dir = (e.key === 'ArrowRight' || e.key === 'ArrowUp') ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowDown') ? -1 : e.key === 'PageUp' ? 3 : e.key === 'PageDown' ? -3 : 0;
    if (!dir) return;
    e.preventDefault(); audio();
    applySw((S.swing || 0) + dir * (e.shiftKey ? 1 : 5), true);
  };
}
$('drawMv').onclick = () => setDraw(!ui.draw);
$('addB').onclick = () => { if (S.song.length >= 32) return; S.song.push(mkPart('Part ' + (S.song.length + 1), ui.editPat, 4)); sync('all'); commit(); song(); };
$('rec').onclick = async () => { if (ui.rec) return stop(); if (ui.playing) stop(); stopProbe(); ui.rec = []; $('rec').classList.add('on'); $('rec').textContent = 'Stop and keep'; note(`Playing ${'ABCD'[ui.playPat]} · Tap patterns A–D; each change starts at the next bar (up to 32 parts).`); play('loop'); };
$('demoSong').onclick = () => { closeMenu(); loadDemo(); };
// The guides' Open the app links target this name, so they come back here instead of starting a second copy.
const openGuides = () => { closeMenu(); window.name = 'patch-app'; window.open('classroom/index.html', 'patch-guides'); };
$('guidesBtn').onclick = openGuides;
$('replayG').onclick = () => {
  closeMenu();
  if (ui.sharedSnap) return note('Leave the shared preview to use the walkthrough.');
  if (ui.ch) exitChallenge(true);
  if (ui.rewind) closeRewind();
  if (ui.editingAnc) { stopRipplePreview(); ui.editingAnc = null; renderRippleBar(); }
  ui.showGuide = true;
  guide();
  if (ui.g) spotlight();
};
/* ---------- My projects ---------- */
const projectDialog = $('projects');
function reloadActiveProject() {
  // Start with a fresh audio engine, tape and undo history, and drop any demo/query URL parameters.
  history.replaceState(null, '', location.pathname);
  location.reload();
}
function setProjectStorageEnabled(ok) {
  rescueOnly = !ok;
  const renameBtn = $('projectForm')?.querySelector('button');
  if (renameBtn) renameBtn.disabled = !ok;
  $('newProject').disabled = !ok;
  $('copyProject').disabled = !ok;
  $('importProject').disabled = !ok;
  if (!ok) {
    $('projectList').replaceChildren();
    $('otherProjects').hidden = true;
  }
}
function showLibrary(book) {
  setProjectStorageEnabled(true);
  const current = book.entries.find(e => e.id === projectId);
  projectName = current.name;
  $('projectName').value = current.name;
  $('projectStatus').textContent = 'Saved here. Anyone using this browser profile can open these songs.';
  const others = book.entries.filter(e => e !== current).sort((a, b) => b.updated - a.updated);
  $('projectList').replaceChildren(...others.map(e => {
    const b = el('button', { type: 'button', onclick: () => projectAction('open', e.id) },
      el('strong', { textContent: e.name }),
      el('small', { textContent: e.updated ? new Date(e.updated).toLocaleString() : 'Earlier song' }));
    b.setAttribute('aria-label', 'Open ' + e.name);
    return b;
  }));
  $('otherProjects').hidden = !others.length;
}
async function projectAction(kind, id) {
  if (changingProject || rescueOnly) return;
  const name = $('projectName').value.trim();
  if (!name) { $('projectStatus').textContent = 'Give your current song a name first.'; $('projectName').focus(); return; }
  changingProject = true;
  projectDialog.setAttribute('aria-busy', 'true');
  try {
    const book = await libraryTransaction('readwrite', (book, store) => {
      const entry = book.entries.find(e => e.id === projectId);
      if (entry.revision !== projectRevision && kind !== 'open') throw new Error('Another tab changed this song. Reload to see its edits.');
      if (entry.revision === projectRevision) entry.name = name;
      if (kind === 'new' || kind === 'copy') {
        const data = snapshot(kind === 'new' ? fresh() : JSON.parse(last));
        const created = addProject(book, store, kind === 'new' ? 'Song ' + (book.entries.length + 1) : name + ' (copy)', data);
        book.active = created.id;
      } else if (kind === 'open') {
        if (!book.entries.some(e => e.id === id)) throw new Error('Song unavailable.');
        const read = store.get(id);
        read.onsuccess = () => {
          if (read.result?.s?.v !== 1 || !read.result.smp) store.transaction.abort();
        };
        book.active = id;
      }
      return book;
    });
    if (kind !== 'rename') {
      reloadActiveProject();
      return;
    }
    showLibrary(book);
    $('projectStatus').textContent = 'Name saved.';
  } catch (err) {
    $('projectStatus').textContent = err.message.startsWith('Another tab') ? err.message : 'Could not change projects. Your current song is still open.';
  }
  changingProject = false;
  projectDialog.removeAttribute('aria-busy');
}
$('myProjects').onclick = async () => {
  closeMenu();
  if (ui.sharedSnap || ui.ch || ui.take || ui.rec || ui.dare || ui.placing || ui.editingAnc || ui.rewind || sl)
    return note('Finish the current recording, preview or edit before opening projects.');
  closeFxBay();
  if (ui.view === 'perform') { performSurface.leave(); performSurface.render(); }
  if (ui.playing) stop();
  const dialog = projectDialog;
  dialog.showModal();
  if (!libraryReady) {
    setProjectStorageEnabled(false);
    $('projectName').value = projectName || 'My first song';
    $('projectStatus').textContent = 'Unable to save to browser storage. Your current song is still open — use Export file to save a rescue copy.';
    dialog.removeAttribute('aria-busy');
    $('exportProject').focus();
    return;
  }
  dialog.setAttribute('aria-busy', 'true');
  $('projectStatus').textContent = 'Saving…';
  try {
    if (!await writeWork()) throw new Error();
    showLibrary(await libraryTransaction('readonly', book => book));
    dialog.removeAttribute('aria-busy');
    $('projectName').focus();
  } catch {
    setProjectStorageEnabled(false);
    $('projectName').value = projectName || 'My first song';
    $('projectStatus').textContent = 'Unable to save to browser storage. Your current song is still open — use Export file to save a rescue copy.';
    dialog.removeAttribute('aria-busy');
    $('exportProject').focus();
  }
};
projectDialog.addEventListener('cancel', e => { if (changingProject) e.preventDefault(); });
projectDialog.addEventListener('close', () => {
  importRun++;
  projectDialog.removeAttribute('aria-busy');
});
$('closeProjects').onclick = () => { if (!changingProject) projectDialog.close(); };
$('projectForm').onsubmit = e => { e.preventDefault(); projectAction('rename'); };
$('newProject').onclick = () => projectAction('new');
$('copyProject').onclick = () => projectAction('copy');
$('exportProject').onclick = async () => {
  if (changingProject || typeof ProjectFile === 'undefined') return;
  const status = $('projectStatus');
  status.textContent = 'Exporting…';
  try {
    commit();
    const typed = $('projectName').value.trim();
    const name = typed || projectName || 'My song';
    let savedToStore = false;
    if (libraryReady && !rescueOnly) {
      try {
        if (await writeWork()) {
          if (typed && typed !== projectName) {
            const book = await libraryTransaction('readwrite', book => {
              const entry = book.entries.find(e => e.id === projectId);
              if (entry && entry.revision === projectRevision) entry.name = typed;
              return book;
            });
            showLibrary(book);
          }
          savedToStore = true;
        } else {
          setProjectStorageEnabled(false);
        }
      } catch {
        setProjectStorageEnabled(false);
      }
    }
    const bytes = ProjectFile.encodeProject(snapshot(JSON.parse(last)), { name, savedAt: Date.now() });
    const filename = ProjectFile.fileName(name);
    const blob = new Blob([bytes], { type: ProjectFile.MIME });
    const sizeLabel = bytes.length >= 1048576 ? (bytes.length / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes.length / 1024)) + ' KB';
    let shared = false;
    try {
      const file = new File([blob], filename, { type: ProjectFile.MIME });
      if (!navigator.webdriver && matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ files: [file], title: name });
        shared = true;
      }
    } catch (e) { if (e?.name === 'AbortError') { status.textContent = 'Export canceled.'; return; } }
    if (!shared) browserSave({ filename, data: blob });
    status.textContent = savedToStore
      ? `Exported ${filename} (${sizeLabel}).`
      : `Exported rescue copy ${filename} (${sizeLabel}). Browser storage could not save.`;
  } catch (e) {
    status.textContent = e instanceof ProjectFile.ProjectError ? e.message : 'Could not export this project.';
  }
};
$('importProject').onclick = () => {
  if (changingProject || rescueOnly || typeof ProjectFile === 'undefined') return;
  $('importProjectFile').value = '';
  $('importProjectFile').click();
};
$('importProjectFile').onchange = async e => {
  const file = e.target.files?.[0];
  if (!file || changingProject || rescueOnly || typeof ProjectFile === 'undefined') return;
  const status = $('projectStatus');
  if (Number.isFinite(file.size) && file.size > ProjectFile.LIMITS.bytes) {
    status.textContent = new ProjectFile.ProjectError('too-big').message;
    return;
  }
  const myRun = ++importRun;
  projectDialog.setAttribute('aria-busy', 'true');
  status.textContent = 'Checking project file…';
  try {
    const buf = await file.arrayBuffer();
    if (myRun !== importRun || !projectDialog.open) return;
    const { meta, data } = ProjectFile.decodeProject(buf);
    if (!await writeWork()) throw new Error('Could not save current song before import.');
    if (myRun !== importRun || !projectDialog.open) return;
    changingProject = true;
    await libraryTransaction('readwrite', (book, store) => {
      const entry = addProject(book, store, meta.name, data);
      book.active = entry.id;
      return entry;
    });
    reloadActiveProject();
  } catch (err) {
    changingProject = false;
    if (myRun !== importRun || !projectDialog.open) return;
    projectDialog.removeAttribute('aria-busy');
    status.textContent = err instanceof ProjectFile.ProjectError ? err.message : 'Could not open that project file.';
  }
};

let sure; $('reset').onclick = () => { if (!sure) { $('reset').textContent = 'Clear everything?'; sure = setTimeout(() => { sure = 0; $('reset').textContent = 'Start over'; }, 3000); return; } keepPrevious('before reset'); clearTimeout(sure); sure = 0; $('reset').textContent = 'Start over'; closeMenu(); cancelTake(); closeRewind(); if (ui.playing) stop(); stopProbe(); stopDare(); ui.nudgeBars = 0; ui.nudgeDismissed = false; if ($('dareNudge')) $('dareNudge').hidden = true; ui.ch = ui.chSnap = null; ui.editingAnc = null; ui.sharedSnap = null; $('sharedBar').hidden = true; clearHeld(); S = fresh(); ui.playPat = ui.editPat = ui.pad = 0; ui.editLock = false; commit(); all(); renderRippleBar(); if (backups.length) save(); };

const KEYS = 'asdfghjk', held = new Set();
let remoteLeadKey = null, lastSentKey = null;
function sendActiveKey(forceRetrigger = false) {
  const next = [...held].pop() ?? remoteLeadKey ?? null;
  if (next !== lastSentKey || (forceRetrigger && next !== null)) {
    lastSentKey = next;
    send({ t: 'key', deg: next });
  }
}
let kbFocus = false;
let lastPointer = -1e9; const pointed = () => { lastPointer = performance.now(); };
addEventListener('pointerdown', () => { kbFocus = false; pointed(); }, true); addEventListener('pointerup', pointed, true);
addEventListener('focusin', () => { if (performance.now() - lastPointer > 500) kbFocus = true; }, true); // focus moved without a pointer: keyboard or screen reader
addEventListener('change', e => { if (!kbFocus && e.target.tagName === 'SELECT') e.target.blur(); }); // after picking from a menu, A-K play notes again
addEventListener('keydown', e => { if (e.key === 'Tab') kbFocus = true; }, true);
function labelKeys() { [...$('keys').children].forEach((b, i) => { b.firstChild.data = noteName(i); b.setAttribute('aria-label', 'Play ' + noteName(i)); }); }
async function key(i, on) {
  if (ui.view === 'perform') queueMicrotask(performSurface.paintKeys);
  const b = $('keys').children[i];
  b.classList.toggle('on', on);
  if (on) {
    held.add(i);
    await audio();
    if (held.has(i)) sendActiveKey(true);
  } else if (held.delete(i)) sendActiveKey(false);
}
for (let i = 0; i < 8; i++) { const b = el('button', {}, '', el('small', { textContent: KEYS[i].toUpperCase() }));
  b.onpointerdown = e => { b.setPointerCapture(e.pointerId); key(i, true); }; b.onpointerup = b.onpointercancel = () => key(i, false); b.oncontextmenu = e => e.preventDefault(); b.onkeydown = e => { if (e.key === 'Enter' && !e.repeat) key(i, true); }; b.onkeyup = e => { if (e.key === 'Enter') key(i, false); }; $('keys').append(b); }
addEventListener('keydown', e => {
  if (projectDialog.open || e.target.matches('input[type=text],select')) return; const k = e.key.toLowerCase();
  if (k === 'escape') {
    if (padDrag) { clearPeel(); return; }
    const openMenus = document.querySelectorAll('details.more[open]');
    if (openMenus.length) { openMenus.forEach(d => { d.open = false; }); return; }
    if (sl) { closeSlicer(true); return; }
    if (drumMakerOpen()) { closeDrumMaker(true); return; }
    if (wildCable) { clearWildCable(false, true); return; }
    if (wander) { cancelWander(false, true); return; }
    if (ui.fxOpen && !studioDocked()) { closeFxBay(true); return; }
    if (ui.rewind || ui.placing) { closeRewind(); return; }
  }
  if ((e.ctrlKey || e.metaKey) && k === 'z' && sl) { e.preventDefault(); undoSlicer(); return; } // the open editor has its own undo
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? travel(future, past) : travel(past, future); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (k === ' ') { if (kbFocus && e.target.matches('button,summary,a,[role=button]')) return; e.preventDefault(); $('play').click(); return; }
  if (KEYS.includes(k)) key(KEYS.indexOf(k), true); else if (k >= '1' && k <= '8') hit(k - 1); else if (k === 'escape') { const wasCable = ui.cable, popHadFocus = $('cablePop')?.contains(document.activeElement); clearMutedCable(); stopProbe(); arm(null); ui.cable = null; wires(); note(); if (ui.tapeReady && !ui.loomActive) dropTape(); if (popHadFocus && wasCable) document.querySelector(`#wires .hit[data-c="${wasCable}"]`)?.focus({ preventScroll: true }); }
  else if ((k === 'delete' || k === 'backspace') && ui.cable) { e.preventDefault(); unplug(ui.cable); }
});
addEventListener('keyup', e => { const i = KEYS.indexOf(e.key.toLowerCase()); if (i >= 0 && held.has(i)) key(i, false); });
addEventListener('blur', () => { for (const i of [...held]) key(i, false); });

/* ---------- export & live take ---------- */
function encodeWav(parts, sr) {
  const n = parts.reduce((a, b) => a + b.length, 0), v = new DataView(new ArrayBuffer(44 + n * 2)), str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  let off = 44;
  for (const b of parts) for (let j = 0; j < b.length; j++, off += 2) v.setInt16(off, Math.max(-1, Math.min(1, b[j])) * 32767, true);
  return new Blob([v.buffer], { type: 'audio/wav' });
}
function resetTakeBtn() {
  const b = $('take'); b.disabled = false; b.classList.remove('on'); b.textContent = 'Rec take (WAV)'; b.setAttribute('aria-pressed', 'false');
  const p = $('takePill'); if (p) { p.hidden = true; p.disabled = false; p.textContent = '● Stop 0:00'; }
  const pr = $('perfRec'); if (pr) { pr.disabled = false; pr.classList.remove('on'); pr.textContent = 'Record audio'; pr.setAttribute('aria-pressed', 'false'); }
}
function cancelTake() {
  if (!ui.take) return;
  const started = ui.take.started; ui.take = null; resetTakeBtn();
  if (started) send({ t: 'take', on: false });
}
async function toggleTake() {
  if (ui.take) {
    if (!ui.take.started) { cancelTake(); note('Recording canceled.'); return; }
    if (ui.take.stopping) return;
    ui.take.stopping = true; $('take').disabled = true; $('take').textContent = 'Saving…';
    if ($('takePill')) { $('takePill').disabled = true; $('takePill').textContent = 'Saving…'; }
    send({ t: 'take', on: false });
    return;
  }
  const t = { chunks: [], len: 0, sr: 44100, peak: 0, stopping: false, started: false, label: 'Stop 0:00' };
  remoteHost?.reset();
  ui.take = t; $('take').classList.add('on'); $('take').textContent = t.label; $('take').setAttribute('aria-pressed', 'true');
  if ($('takePill')) { $('takePill').hidden = false; $('takePill').textContent = '● ' + t.label; }
  if ($('perfRec')) { $('perfRec').classList.add('on'); $('perfRec').textContent = '● ' + t.label; $('perfRec').setAttribute('aria-pressed', 'true'); }
  await audio();
  if (ui.take !== t) return;
  t.sr = ctx.sampleRate; t.started = true; send({ t: 'take', on: true });
  say('Recording live audio, up to 3 minutes.');
}
function gotTake(m) {
  const t = ui.take; if (!t) return;
  if (m.d && m.d.length) {
    t.chunks.push(m.d); t.len += m.d.length; t.sr = m.sr;
    for (let i = 0; i < m.d.length; i += 4) t.peak = Math.max(t.peak, Math.abs(m.d[i]));
  }
  if (!m.done) {
    const lbl = 'Stop ' + fmtTime(t.len / t.sr);
    if (lbl !== t.label) { t.label = lbl; $('take').textContent = lbl; if ($('takePill')) $('takePill').textContent = '● ' + lbl; if ($('perfRec')) $('perfRec').textContent = '● ' + lbl; }
    return;
  }
  ui.take = null; resetTakeBtn();
  if (t.len < t.sr * .05 || t.peak < 1e-4) { note('Take was silent, so no WAV was saved. Press Play or play keys while recording.'); return; }
  const dur = fmtTime(t.len / t.sr), blob = encodeWav(t.chunks, t.sr);
  Promise.resolve(saveFile({ filename: 'live-take.wav', data: blob })).then(() => note(m.cap ? `Reached the 3:00 limit and saved live-take.wav (${dur}).` : `Saved live take (${dur}) as live-take.wav.`)).catch(() => note('The live take WAV could not be saved.'));
}
async function renderSong() {
  await tune();
  const sr = 44100, e = new SongEngine(sr); let done = false; e.emit = m => { if (m.t === 'stopped') done = true; };
  e.msg({ t: 'patch', patch: S.patch }); for (const p of S.pads) if (p) e.msg({ t: 'sample', id: p.sid, ...smp[p.sid] });
  for (const id in variants) e.msg({ t: 'sample', id, ...variants[id] });
  e.msg({ t: 'set', v: { bpm: S.bpm, swing: S.swing || 0, fx: S.fx, pads: S.pads, pats: S.pats, acc: S.acc, fxSteps: S.fxSteps, song: S.song } }); e.msg({ t: 'play', mode: 'song' });
  const parts = []; while (!done && parts.length < 4000) { const b = new Float32Array(8192); e.render(b, 8192); parts.push(b); if (ui.engine === 'fallback' || parts.length % 40 === 0) await new Promise(r => setTimeout(r)); }
  return encodeWav(parts, sr);
}
// Save the song: claude.ai's download feature when it is there, a normal browser download everywhere else.
function browserSave({ filename, data }) {
  const a = document.createElement('a'), url = URL.createObjectURL(data);
  a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
let saveFile = browserSave;
function offerWav(save) {
  saveFile = save;
  $('wav').hidden = false;
  if ($('wavMenu')) $('wavMenu').hidden = false;
  const doSave = async () => {
    closeMenu();
    $('wav').disabled = true; $('wav').textContent = 'Preparing';
    try { await save({ filename: 'my-song.wav', data: await renderSong() }); note('Saved your song as my-song.wav.'); } catch (e) { note('The file was not saved.'); }
    $('wav').disabled = false; $('wav').textContent = 'Save as WAV';
  };
  $('wav').onclick = doSave;
  if ($('wavMenu')) $('wavMenu').onclick = doSave;
}
if (window.claude?.use) window.claude.use('downloads').then(dl => { if (dl) offerWav(f => dl.save(f)); }).catch(() => {});
else offerWav(browserSave);

const MAX_SONG_HASH = 16500; // the whole "#song=..." text, checked the same way when copying and opening
const MAX_KEYS = 256, MAX_TAKE = 16, MAX_EDITS = 64; // the longest hand-played take a link will replay
const shareableTake = r => (r.len || 0) <= MAX_TAKE * (r.sr || 44100) && (r.evs || []).filter(e => e.t === 'key').length <= MAX_KEYS;
function patchEdits(p) { // knob moves and re-plugs made while the sound was being caught, each as only what changed
  if (!p.changed || !p.recipe) return [];
  let evs = (p.recipe.evs || []).filter(e => e.t === 'patch');
  if (evs.length > MAX_EDITS && movementOf(p)) for (let n = MAX_EDITS, i = 0; n > 0 && i < 4; i++) { // keep the moves that shape the sound most, and leave room for re-plugs
    const few = moveMod.writeMovement(p.recipe, moveMod.thin(movementOf(p), n)).evs.filter(e => e.t === 'patch');
    if (few.length <= MAX_EDITS) { evs = few; break; }
    n -= few.length - MAX_EDITS;
  }
  if (evs.length > MAX_EDITS) evs = Array.from({ length: MAX_EDITS }, (_, i) => evs[Math.round(i * (evs.length - 1) / (MAX_EDITS - 1))]);
  let was = p.recipe.patch || p.patch; const out = [];
  for (const e of evs) {
    const q = JSON.parse(e.patch), d = {}, j = JSON.stringify;
    for (const k in q.p) if (j(q.p[k]) !== j(was.p[k])) d[k] = typeof q.p[k] === 'number' ? +q.p[k].toFixed(4) : q.p[k];
    for (const k in was.p) if (!(k in q.p)) d[k] = null;
    const c = j(q.cables) !== j(was.cables) ? q.cables : 0;
    if (c || Object.keys(d).length) out.push(c ? [e.at, d, c] : [e.at, d]);
    was = q;
  }
  return out;
}
function encodeRecipeItem(p, base) {
  const sr = p.recipe.sr || 44100;
  const len = Math.min(sr * MAX_TAKE, p.recipe.len || Math.round(sr * 240 / S.bpm));
  const ke = (p.recipe.evs || []).filter(e => e.t === 'key').map(e => [e.at, e.deg]), pe = patchEdits(p);
  const rSt = p.recipe.st || {};
  const k0 = p.recipe.hand && rSt.key != null ? rSt.key : 0;
  const lp = +(rSt.lfoPhase || 0).toFixed(9), ph = +(rSt.phase || 0).toFixed(6);
  const stStep = rSt.step ?? -1, stBar = rSt.bar ?? 0;
  const ss = [+(rSt.env || 0).toFixed(6), rSt.envUp ? 1 : 0, rSt.gateWas ? 1 : 0, +(rSt.toNext || 0).toFixed(6), +(rSt.sm?.fxT ?? .28).toFixed(6), +(rSt.hold || 0).toFixed(6), +(rSt.ic1 || 0).toFixed(6), +(rSt.ic2 || 0).toFixed(6), +(rSt.oscPos || 0).toFixed(4), rSt.oscGateWas ? 1 : 0];
  const sv = (rSt.v || []).map(x => +(x || 0).toFixed(6));
  const f = rSt.fm, fm = f ? { fm: [+(f.ph || 0).toFixed(9), +(f.env || 0).toFixed(9), f.up ? 1 : 0, f.gate ? 1 : 0, +(f.amt || 0).toFixed(9)] } : {};
  return { ...base, k: 'r', ...fm, sid: p.sid, patch: p.patch, len, sr, bpm: rSt.bpm || S.bpm, ...(rSt.swing ? { sw: rSt.swing } : {}), rng: rSt.rng || 0x12345678, lp, ph, st: stStep, br: stBar, ss, sv, hand: p.recipe.hand ? 1 : 0, k0, ke, ...(pe.length ? { pe } : {}), da: p.recipe.drumAmp || 0, ...(p.drum ? { dm: [p.drum.kit || 0, p.drum.role || 0] } : {}) };
}
function encodeSongPayload() {
  const skipped = [], shareableSids = new Set();
  // First pass: identify which pads & detached parent deps can be shared (built-in kit drums are always resolvable)
  const canShare = Array(8).fill(false);
  const canShareDep = new Set();
  const depEntries = Object.values(S.deps || {});
  const isResolvable = id => shareableSids.has(id) || !!stockDrumInfo(id);
  S.pads.forEach((p, i) => { if (p && (p.hit || !p.changed && stockDrumInfo(p.sid))) { canShare[i] = true; shareableSids.add(p.sid); } });
  for (;;) { // each pass can unlock one more generation across detached deps and pads
    let added = false;
    for (const d of depEntries) {
      if (!d || canShareDep.has(d.sid) || !d.recipe || !shareableTake(d.recipe)) continue;
      if (padNeeds(d).every(isResolvable)) { canShareDep.add(d.sid); shareableSids.add(d.sid); added = true; }
    }
    S.pads.forEach((p, i) => {
      if (!p || canShare[i] || !p.recipe || !shareableTake(p.recipe)) return;
      if (padNeeds(p).every(isResolvable)) { canShare[i] = true; shareableSids.add(p.sid); added = true; }
    });
    if (!added) break;
  }
  const padSids = new Set();
  const padsOut = S.pads.map((p, idx) => {
    if (!p) return null;
    if (!canShare[idx]) { skipped.push(p.name); return null; }
    padSids.add(p.sid);
    const base = { n: p.name, a: +p.start.toFixed(6), b: +p.end.toFixed(6), s: p.semi, g: +p.gain.toFixed(2), r: p.rev ? 1 : 0, aid: aidOf(p), f: p.frozen ? 1 : 0, ...(p.send > 0 ? { fx: +p.send.toFixed(2) } : {}), ...(p.kt != null ? { kt: p.kt ? 1 : 0 } : {}) };
    if (p.hit) return { ...base, k: 'h', h: p.hit.p, hs: p.hit.seed, sid: p.sid };
    if (/^start[012]$/.test(p.sid) && !p.changed) return { ...base, k: 'd', di: +p.sid[5], sid: p.sid };
    const mkKit = /^kit([123])-([012])$/.exec(p.sid);
    if (mkKit && !p.changed) return { ...base, k: 'd', di: +mkKit[2], dk: +mkKit[1], sid: p.sid };
    return encodeRecipeItem(p, base);
  });
  // Include only detached parent deps actually needed by shareable pads
  const neededDeps = new Set(), walk = [];
  const markDep = id => { if (id && !padSids.has(id) && canShareDep.has(id) && !neededDeps.has(id)) { neededDeps.add(id); walk.push(id); } };
  S.pads.forEach((p, i) => { if (p && canShare[i]) for (const id of padNeeds(p)) markDep(id); });
  while (walk.length) { const d = S.deps?.[walk.pop()]; if (d) for (const id of padNeeds(d)) markDep(id); }
  const depsOut = [...neededDeps].map(id => {
    const d = S.deps[id];
    return encodeRecipeItem(d, { n: d.name, aid: d.aid || d.sid });
  });
  const hasAcc = S.acc && S.acc.some(row => row.some(Boolean)), hasFxSteps = S.fxSteps && S.fxSteps.some(row => row.some(Boolean));
  const fx = cleanPadFx(S.fx), hasFx = S.pads.some((p, i) => p && canShare[i] && p.send > 0) || hasFxSteps || !fx.on || fx.type !== 0 || Math.abs(fx.time - .5) > 1e-3 || Math.abs(fx.feed - .45) > 1e-3 || Math.abs(fx.wet - .65) > 1e-3;
  const payload = { v: 1, bpm: S.bpm, ...(S.swing ? { sw: S.swing } : {}), ...(S.kit ? { dk: S.kit } : {}), ...(hasFx ? { pfx: [fx.on ? 1 : 0, fx.type, +fx.time.toFixed(3), +fx.feed.toFixed(3), +fx.wet.toFixed(3)] } : {}), ...(depsOut.length ? { deps: depsOut } : {}), pads: padsOut, pats: S.pats, ...(hasAcc ? { acc: S.acc } : {}), ...(hasFxSteps ? { fxs: S.fxSteps } : {}), song: S.song.map(b => [b.name, b.pat, b.bars, b.mute, ...(b.mv ? [b.tr || 0, b.mv] : b.tr ? [b.tr] : [])]), skipped };
  payload.v = formatOf(payload);
  const s = JSON.stringify(payload);
  const code = btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (code.length + 6 > MAX_SONG_HASH) return { err: 'Song recipe is too large for a URL link — use Save as WAV instead.' };
  return { code, skipped };
}
function setSpan(p, { a, b }) { // keep the slice exactly as sent; the floor only guards against broken links
  p.start = Math.max(0, Math.min(.999, +a || 0)); p.end = Math.max(p.start + .001, Math.min(1, b == null ? 1 : +b || 0));
}
function decodeSongUrl(hash) {
  try {
    if (!hash.startsWith('#song=') || hash.length > MAX_SONG_HASH) return null;
    let raw = hash.slice(6).replace(/-/g, '+').replace(/_/g, '/');
    raw += '='.repeat((4 - raw.length % 4) % 4);
    const obj = JSON.parse(decodeURIComponent(escape(atob(raw))));
    if (!obj || ![1, 2].includes(obj.v) || !Array.isArray(obj.pads) || !Array.isArray(obj.pats) || !Array.isArray(obj.song)) return null;
    const bpm = Math.max(60, Math.min(160, Math.round(+obj.bpm || 100)));
    const newPads = Array(8).fill(null);
    const localSmp = {}; // strictly import-local asset table (never leaks recipient's old smp!)
    const sidRemap = new Map();
    const aidRemap = new Map();
    const decodedDeps = {};
    const pending = [];
    const omitted = Array.isArray(obj.skipped) ? obj.skipped.map(x => String(x).slice(0, 16)) : [];
    const ensureStockDep = id => {
      if (!id || sidRemap.has(id)) return;
      const info = stockDrumInfo(id);
      if (!info) return;
      const sp = starterPad(null, info.role, info.kit);
      localSmp[sp.sid] = smp[sp.sid];
      sidRemap.set(id, sp.sid);
      if (!aidRemap.has(id)) aidRemap.set(id, sp.aid);
    };
    if (Array.isArray(obj.deps)) {
      for (const item of obj.deps.slice(0, 16)) if (item && typeof item === 'object' && item.k === 'r') pending.push({ item, idx: -1 });
    }
    obj.pads.slice(0, 8).forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const hit = item.k === 'h' && DrumVoices.clean(item.h);
      if (hit || item.k === 'd' && [0, 1, 2].includes(item.di)) {
        const dk = [0, 1, 2, 3].includes(+item.dk) ? +item.dk : 0;
        const sp = hit ? drumPad(hit, Math.max(0, Math.min(2147483647, Math.floor(+item.hs) || 0)), 'Drum') : starterPad(null, item.di, dk);
        sp.name = String(item.n || sp.name).slice(0, 16);
        setSpan(sp, item);
        sp.semi = Math.max(-24, Math.min(24, Math.round(+item.s || 0))); sp.gain = Math.max(0, Math.min(1.5, item.g == null ? .9 : +item.g));
        sp.send = Math.max(0, Math.min(1, +item.fx || 0));
        sp.rev = !!item.r; sp.frozen = !!item.f; if (item.kt != null) sp.kt = item.kt ? 1 : 0;
        newPads[idx] = sp; localSmp[sp.sid] = smp[sp.sid];
        if (item.sid) sidRemap.set(item.sid, sp.sid);
        if (item.aid) aidRemap.set(item.aid, sp.aid);
      } else if (item.k === 'r') pending.push({ item, idx });
    });
    const resolves = id => { ensureStockDep(id); return sidRemap.has(id); };
    const useLocal = src => { src.sid = sidRemap.get(src.sid); if (aidRemap.has(src.aid)) src.aid = aidRemap.get(src.aid); };
    let loose = false; // older links could leave out a sound plugged in part way through: when nothing else resolves, rebuild without it
    while (pending.length) { // each pass can resolve one more generation; stops when nothing is left to resolve
      let progress = false;
      for (let k = pending.length - 1; k >= 0; k--) {
        const { item, idx } = pending[k];
        const q = sanitizePatch(item.patch); if (!q) { pending.splice(k, 1); continue; }
        // Each move holds only what changed. Rebuild them all with the sender's ids first, then swap in ours
        const moves = []; let live = q;
        if (Array.isArray(item.pe)) for (const x of item.pe.slice(0, MAX_EDITS)) {
          if (!Array.isArray(x) || !Number.isFinite(+x[0]) || !x[1] || typeof x[1] !== 'object') continue;
          const mergedP = { ...live.p, ...x[1] };
          for (const k in x[1]) if (x[1][k] === null) delete mergedP[k];
          const n = sanitizePatch({ p: mergedP, cables: Array.isArray(x[2]) ? x[2] : live.cables }); if (!n) continue;
          moves.push([+x[0], live = n]);
        }
        // Resolve strictly against import-local sidRemap/localSmp! (Built-in kit drums are made when first asked for, even if that starter slot was edited or switched)
        if (!heardSources(q).every(resolves)) continue;
        if (!loose && !moves.every(([, n]) => heardSources(n).every(resolves))) continue;
        for (const k of ['oscSrc', 'lfoSrc']) {
          if (q.p[k] && resolves(q.p[k].sid)) useLocal(q.p[k]);
          for (const [, n] of moves) if (n.p[k]) { if (resolves(n.p[k].sid)) useLocal(n.p[k]); else delete n.p[k]; }
        }
        // Reuse already-rendered shared sample (e.g. chopped siblings!)
        let nid = item.sid && sidRemap.get(item.sid);
        const sr = [44100, 48000].includes(Math.round(+item.sr)) ? Math.round(+item.sr) : 44100;
        const pbpm = Math.max(60, Math.min(160, Math.round(+item.bpm || bpm)));
        const len = Math.max(2048, Math.min(sr * MAX_TAKE, Math.round(+item.len || sr * 240 / pbpm)));
        const e = new SongEngine(sr);
        for (const id of [q.p.oscSrc?.sid, q.p.lfoSrc?.sid]) if (id && localSmp[id]) e.msg({ t: 'sample', id, ...localSmp[id] });
        e.rng = (+item.rng | 0) || 0x12345678;
        e.msg({ t: 'patch', patch: q });
        e.msg({ t: 'set', v: { bpm: pbpm, swing: Math.max(0, Math.min(100, +item.sw || 0)), pats: [Array(8).fill(0)], song: [], patchOn: true } });
        e.sm.live = 1; e.sm.cut = q.p.filtCut; e.sm.amp = q.p.ampLevel; e.sm.vol = q.p.outVol;
        if (item.hand) { e.msg({ t: 'key', deg: Math.max(0, Math.min(10, Math.round(+item.k0 || 0))) }); }
        else e.msg({ t: 'play', mode: 'loop' });
        if (Number.isFinite(+item.lp)) e.lfoPhase = ((+item.lp % 1) + 1) % 1;
        if (Number.isFinite(+item.ph)) e.phase = ((+item.ph % 1) + 1) % 1;
        if (!item.hand && Number.isFinite(+item.st) && +item.st >= -1) e.step = Math.round(+item.st);
        if (!item.hand && Number.isFinite(+item.br) && +item.br >= -1) e.bar = Math.round(+item.br);
        if (Array.isArray(item.ss) && item.ss.length >= 8) {
          const ss = item.ss;
          if (Number.isFinite(+ss[0])) e.env = Math.max(0, Math.min(2, +ss[0]));
          e.envUp = !!ss[1]; e.gateWas = !!ss[2];
          if (Number.isFinite(+ss[3])) e.toNext = Math.max(-1, +ss[3]); // sits between -1 and 0 on a beat when steps are not whole samples
          if (Number.isFinite(+ss[4])) e.sm.fxT = Math.max(.015, Math.min(.8, +ss[4]));
          if (Number.isFinite(+ss[5])) e.hold = Math.max(-2, Math.min(2, +ss[5]));
          if (Number.isFinite(+ss[6])) e.ic1 = Math.max(-100, Math.min(100, +ss[6]));
          if (Number.isFinite(+ss[7])) e.ic2 = Math.max(-100, Math.min(100, +ss[7]));
          if (ss.length >= 10 && Number.isFinite(+ss[8])) { e.oscPos = Math.max(0, +ss[8]); e.oscGateWas = !!ss[9]; }
        }
        if (Array.isArray(item.sv)) for (let vi = 0; vi < Math.min(e.v.length, item.sv.length); vi++) if (Number.isFinite(+item.sv[vi])) e.v[vi] = Math.max(-4, Math.min(4, +item.sv[vi]));
        if (q.p.oscWave === 6 && Array.isArray(item.fm) && item.fm.slice(0, 5).every(Number.isFinite)) {
          const [ph, env, up, gate, amt] = item.fm, unit = x => Math.max(0, Math.min(1, x || 0));
          e.fm = { ph: ((ph % 1) + 1) % 1, env: unit(env), up: !!up, gate: !!gate, amt: unit(amt) };
        }
        const st = e.snapshot();
        const evs = Array.isArray(item.ke) ? item.ke.slice(0, MAX_KEYS).filter(x => Array.isArray(x) && Number.isFinite(+x[0])).map(([at, deg]) => ({ at: Math.max(0, Math.min(len, Math.round(+at))), t: 'key', deg: deg == null ? null : Math.max(0, Math.min(10, Math.round(+deg))) })) : [];
        for (const [at, n] of moves) evs.push({ at: Math.max(0, Math.min(len, Math.round(at))), t: 'patch', patch: JSON.stringify(n) });
        const edited = moves.length > 0; if (edited) evs.sort((m, n) => m.at - n.at);
        const parents = heardSources(q);
        const rec = { v: 1, len, sr, hand: !!item.hand, patch: clone(q), st, evs, parents, drumAmp: +item.da || 0 };
        if (!nid) {
          const res = SongEngine.regrow(rec, localSmp, edited ? undefined : q);
          if (!res) { pending.splice(k, 1); if (idx >= 0) omitted.push(String(item.n || 'Sound').slice(0, 16)); continue; }
          if (rec.drumAmp) { let pk = 1e-6; for (const x of res.d) pk = Math.max(pk, Math.abs(x)); for (let j = 0; j < res.d.length; j++) res.d[j] *= rec.drumAmp / pk * Math.min(1, (res.d.length - j) / 800); }
          nid = newId(); localSmp[nid] = res;
          if (item.sid) sidRemap.set(item.sid, nid);
        }
        const naid = (item.aid && aidRemap.get(item.aid)) || nid;
        if (item.aid && !aidRemap.has(item.aid)) aidRemap.set(item.aid, naid);
        if (idx < 0) {
          decodedDeps[nid] = {
            name: String(item.n || 'Sound').slice(0, 16), sid: nid, aid: naid,
            patch: q, recipe: rec, changed: edited,
            ...(Array.isArray(item.dm) && [0, 1, 2, 3].includes(+item.dm[0]) && [0, 1, 2].includes(+item.dm[1]) ? { drum: { kit: +item.dm[0], role: +item.dm[1], edited: true } } : {}),
          };
        } else {
          const made = pad(String(item.n || 'Sound').slice(0, 16), nid, q, edited, rec, naid);
          setSpan(made, item);
          made.semi = Math.max(-24, Math.min(24, Math.round(+item.s || 0))); made.gain = Math.max(0, Math.min(1.5, item.g == null ? .9 : +item.g));
          made.send = Math.max(0, Math.min(1, +item.fx || 0));
          made.rev = !!item.r; made.frozen = !!item.f; if (item.kt != null) made.kt = item.kt ? 1 : 0;
          if (Array.isArray(item.dm) && [0, 1, 2, 3].includes(+item.dm[0]) && [0, 1, 2].includes(+item.dm[1])) made.drum = { kit: +item.dm[0], role: +item.dm[1], edited: true };
          newPads[idx] = made;
        }
        pending.splice(k, 1);
        progress = true;
        if (loose) break;
      }
      if (!progress && loose) break;
      loose = !progress;
    }
    for (const { item, idx } of pending) if (idx >= 0) omitted.push(String(item.n || 'Sound').slice(0, 16));
    const pats = [0, 1, 2, 3].map(pi => Array.from({ length: 8 }, (_, r) => (obj.pats[pi]?.[r] | 0) & 0xffff));
    const acc = [0, 1, 2, 3].map(pi => Array.from({ length: 8 }, (_, r) => (obj.acc?.[pi]?.[r] | 0) & pats[pi][r]));
    const fxSteps = [0, 1, 2, 3].map(pi => Array.from({ length: 8 }, (_, r) => (obj.fxs?.[pi]?.[r] | 0) & pats[pi][r]));
    const swing = Math.max(0, Math.min(100, Math.round(+obj.sw || 0)));
    const songParts = obj.song.slice(0, 32).map((b, i) => mkPart(String(b[0] || 'Part ' + (i + 1)).slice(0, 16), Math.max(0, Math.min(3, b[1] | 0)), Math.max(1, Math.min(16, b[2] | 0)), (b[3] | 0) & 255, partKey(b[4]), partMove(b[5])));
    if (!songParts.length) return null;
    const kit = [0, 1, 2, 3].includes(+obj.dk) ? +obj.dk : 0;
    const fx = Array.isArray(obj.pfx) && obj.pfx.length >= 5 ? cleanPadFx({ on: !!obj.pfx[0], type: +obj.pfx[1], time: +obj.pfx[2], feed: +obj.pfx[3], wet: +obj.pfx[4] }) : defaultPadFx();
    const firstPatch = newPads.find(p => p && p.patch && !/^(?:start|kit[123]-)/.test(p.sid) && !p.drum)?.patch || clone(PRESETS['Rubber bass']);
    const data = { v: 1, bpm, swing, kit, fx, ...(Object.keys(decodedDeps).length ? { deps: decodedDeps } : {}), patch: clone(firstPatch), pads: newPads, pats, acc, fxSteps, song: songParts, done: S.done };
    return { data, localSmp, omitted };
  } catch (e) { return null; }
}
function renderSharedBar() {
  if (!ui.sharedSnap) { $('sharedBar').hidden = true; hist(); guide(); return; }
  $('sharedBar').hidden = false; hist();
  const omit = ui.sharedSnap.omitted?.length ? ` (Omitted non-recipe audio: ${ui.sharedSnap.omitted.join(', ')}.)` : '';
  $('sharedBar').replaceChildren(
    el('span', { textContent: `Previewing shared song — your saved song is untouched.${omit}` }),
    el('div', { className: 'row' },
      btn('Keep this song', () => {
        const prev = ui.sharedSnap; ui.sharedSnap = null;
        if (ui.view === 'perform') { performSurface.leave(); performSurface.render(); }
        past = [...prev.past, prev.last]; if (past.length > 100) past.shift(); future = [];
        keepPrevious('before shared song', prev.last);
        last = JSON.stringify(S); save(); hist(); renderSharedBar();
        say('Kept the shared song. Undo still returns to your previous song.');
      }),
      btn('Return to mine', () => {
        if (ui.playing) stop(); stopProbe(); closeRewind(); ui.editingAnc = null;
        const prev = ui.sharedSnap; ui.sharedSnap = null;
        clearHeld(); S = prev.S; last = prev.last; past = prev.past; future = prev.future;
        ui.live = prev.live; ui.pad = prev.pad; ui.playPat = prev.playPat; ui.editPat = prev.editPat;
        setHandMode(prev.hand || 'keys');
        view(prev.view || 'patch'); all(); renderSharedBar(); save();
        say('Returned to your saved song.');
      })
    )
  );
  guide();
}
function loadSharedSong(res) {
  stopDare(); // first, so your own version is what comes back
  if (ui.ch) exitChallenge(true); // put the student's own patch back before setting their work aside
  flushSave();
  if (location.hash.startsWith('#song=')) history.replaceState(null, '', location.pathname + location.search);
  if (ui.playing) stop(); stopProbe(); closeRewind(); ui.ch = ui.chSnap = null; ui.editingAnc = null;
  if (!ui.sharedSnap) ui.sharedSnap = { S: clone(S), last, past: [...past], future: [...future], live: ui.live, pad: ui.pad, playPat: ui.playPat, editPat: ui.editPat, view: ui.view, hand: ui.hand };
  ui.sharedSnap.omitted = res.omitted || [];
  Object.assign(smp, res.localSmp);
  clearHeld(); S = res.data; ui.playPat = ui.editPat = 0; ui.editLock = false; ui.pad = Math.max(0, S.pads.findIndex(Boolean)); ui.live = true; ui.cable = null;
  all(); view('song'); renderSharedBar(); note();
}
$('shareSong').onclick = async () => {
  const res = encodeSongPayload();
  if (res.err) { note(res.err); return; }
  const url = location.origin + location.pathname + '#song=' + res.code;
  const skipMsg = res.skipped.length ? ` Left out ${res.skipped.join(', ')} (recordings and very long takes do not fit in a link). Save as WAV keeps everything.` : '';
  const openA = el('a', { id: 'openSharedLink', href: '#song=' + res.code, textContent: 'Preview link', style: 'color:var(--screen-ink);font-weight:700;margin-left:8px;white-space:nowrap' });
  try { await navigator.clipboard.writeText(url); note(`Song link copied (${url.length} chars)!${skipMsg}`, openA); }
  catch (e) {
    const inp = el('input', { type: 'text', className: 'copyUrl', value: url, readOnly: true, 'aria-label': 'Shareable song URL' });
    inp.onclick = () => inp.select();
    note(`Copy song link (${url.length} chars):${skipMsg}`, inp, openA);
  }
};

/* ---------- Living Instrument: Ear-First Dares, Keep Both, Perform Stage & Album Cover ---------- */
const DARES = {
  nervous: { label: 'Nervous', title: 'Make it nervous without changing the notes.', kind: 'nervous', mods: ['lfo', 'filter', 'osc'] },
  breathe: { label: 'Breathe', title: 'Make it breathe — bright attack, then real silence before the next beat.', kind: 'breathe', mods: ['env', 'filter'] },
  disguise: { label: 'Disguise', title: 'Bring it back in disguise — turn a caught sound into a living child and play both.', kind: 'disguise', mods: ['osc', 'lfo'] },
  argue: { label: 'Argue', title: 'Make two sounds argue — your ears decide.', kind: 'argue', mods: ['osc', 'filter', 'fx'] }
};
let dareEvalT = 0;
function applyDareModuleFocus(kind) {
  document.querySelectorAll('.mod.dare-focus').forEach(m => m.classList.remove('dare-focus'));
  const list = kind && DARES[kind] ? DARES[kind].mods : [];
  for (const id of list) $('m-' + id)?.classList.add('dare-focus');
}
function fireSolvedRipple() {
  if (calm || ui.ear) return;
  S.patch.cables.forEach((c, idx) => {
    pushCablePulse(c, COL.time, idx * 38, 560);
    const dest = c.split('>')[1]?.split('.')[0];
    if (dest) setTimeout(() => wakeMod(dest, COL.time), idx * 38 + 200);
  });
}
function animateKeepBoth(slotA, slotB) {
  const pa = $('pad' + slotA), pb = $('pad' + slotB);
  for (const elp of [pa, pb]) {
    if (!elp) continue;
    elp.classList.remove('preserved'); void elp.offsetWidth; elp.classList.add('preserved');
    setTimeout(() => elp.classList.remove('preserved'), 820);
  }
  if (calm || !pa || !pb) return;
  const old = $('keepArcOverlay'); if (old) old.remove();
  const rack = $('mods')?.getBoundingClientRect() || { left: innerWidth * 0.25, top: innerHeight * 0.25, width: innerWidth * 0.5, height: innerHeight * 0.3 };
  const ra = pa.getBoundingClientRect(), rb = pb.getBoundingClientRect();
  const sx = rack.left + rack.width * 0.5, sy = rack.top + rack.height * 0.52;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'keepArcOverlay'; svg.setAttribute('aria-hidden', 'true');
  const pal = voicePalette();
  const arcs = [
    { x: ra.left + ra.width / 2, y: ra.top + ra.height / 2, col: COL.time },
    { x: rb.left + rb.width / 2, y: rb.top + rb.height / 2, col: pal.main }
  ];
  for (const t of arcs) {
    const cx = (sx + t.x) / 2, cy = Math.min(sy, t.y) - 44;
    const d = `M${sx.toFixed(1)} ${sy.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${t.x.toFixed(1)} ${t.y.toFixed(1)}`;
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    bg.setAttribute('d', d); bg.setAttribute('stroke', t.col); bg.setAttribute('stroke-width', '8'); bg.setAttribute('opacity', '0.28');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d); p.setAttribute('stroke', t.col); p.setAttribute('stroke-width', '3');
    svg.append(bg, p);
    const len = Math.max(80, Math.hypot(t.x - sx, t.y - sy) * 1.25);
    for (const elPath of [bg, p]) {
      elPath.style.setProperty('--arc-len', len.toFixed(1));
      elPath.setAttribute('stroke-dasharray', len.toFixed(1));
    }
  }
  document.body.append(svg);
  setTimeout(() => svg.remove(), 920);
}
function showDareNudge() {
  const box = $('dareNudge'); if (!box || ui.dare || ui.ch || ui.nudgeDismissed) return;
  box.hidden = false;
  const nx = el('button', { className: 'nx', textContent: '×', title: 'Dismiss dare', onclick: () => { ui.nudgeDismissed = true; box.hidden = true; patternChrome(); } });
  nx.setAttribute('aria-label', 'Dismiss dare');
  box.replaceChildren(
    el('span', { textContent: 'Dare: Nervous?' }),
    btn('Try', () => { box.hidden = true; patternChrome(); startDare('nervous'); }),
    nx
  );
  patternChrome();
}
function startDare(kind = 'nervous') {
  clearMutedCable(true); clearWildCable(true); cancelWander();
  if (!DARES[kind]) kind = 'nervous';
  if ($('dareNudge')) { $('dareNudge').hidden = true; patternChrome(); }
  if (ui.ch) exitChallenge(false);
  const keepOrig = ui.dare && ui.dare.origPatch ? ui.dare.origPatch : clone(S.patch);
  if (ui.dare && ui.dare.hearing === 'orig' && ui.dare.minePatch) { S.patch = clone(ui.dare.minePatch); sync('patch'); controls(); wires(); }
  ui.dare = { kind, origPatch: keepOrig, minePatch: clone(S.patch), hearing: 'mine', warmth: 0.12, prevWarmth: 0.12, solved: false, changed: false, cue: '', hint: '', showHint: false, traces: [] };
  document.body.classList.add('dare-on');
  document.body.classList.remove('dare-solved');
  applyDareModuleFocus(kind);
  $('dareBtn').setAttribute('aria-pressed', 'true');
  renderDareBar();
  evalDare();
  if (!ui.playing) play('loop');
}
function stopDare() {
  if (!ui.dare) return;
  clearTimeout(dareEvalT);
  if (ui.dare.hearing === 'orig' && ui.dare.minePatch) { S.patch = clone(ui.dare.minePatch); sync('patch'); controls(); wires(); }
  ui.dare = null;
  document.body.classList.remove('dare-on', 'dare-solved');
  applyDareModuleFocus(null);
  document.documentElement.style.removeProperty('--warm');
  renderDareBar();
  $('dareBtn').setAttribute('aria-pressed', 'false');
  ui.dirty = 1;
}
// Your work while a Dare plays the original: S.patch is only on loan, so your version is what gets saved.
// Changing the patch itself starts a new version from the original, and Undo brings the earlier one back.
function dareWork() {
  const d = ui.dare;
  if (!d || d.hearing !== 'orig') return S;
  if (JSON.stringify(S.patch) === JSON.stringify(d.origPatch)) return { ...S, patch: d.minePatch };
  dareHearMine();
  say('Started a new version from the original. Undo brings back your earlier one.');
  return S;
}
function dareHearMine() { // what is in the rack now is yours
  ui.dare.hearing = 'mine';
  scheduleDareEval();
  renderDareBar();
}
function scheduleDareEval() {
  if (!ui.dare) return;
  if (ui.dare.hearing === 'mine') ui.dare.minePatch = clone(S.patch);
  clearTimeout(dareEvalT);
  dareEvalT = setTimeout(evalDare, 160);
}
function evalDare() {
  const d = ui.dare; if (!d) return;
  const activePatch = d.hearing === 'orig' ? d.minePatch : S.patch;
  const res = SongEngine.analyzeDare(d.kind, activePatch, d.origPatch, S.bpm, smp, { pads: S.pads, pats: S.pats });
  const justSolved = res.solved && !d.solved;
  // Record brief trace of previous attempt on OLEDs when warmth or cutoff/envelope moved
  const p = activePatch.p;
  const lastTr = d.traces[d.traces.length - 1];
  if (!lastTr || Math.abs(lastTr.cut - p.filtCut) > 25 || Math.abs(lastTr.envD - p.envD) > 0.04 || Math.abs(lastTr.envS - p.envS) > 0.05) {
    d.traces.push({ cut: p.filtCut, res: p.filtRes, envA: p.envA, envD: p.envD, envS: p.envS, envR: p.envR, warmth: res.warmth });
    if (d.traces.length > 2) d.traces.shift();
  }
  d.prevWarmth = d.warmth;
  d.warmth = res.warmth; d.solved = res.solved; d.cue = res.cue; d.hint = res.hint || ''; d.title = res.title || DARES[d.kind].title; d.measurable = res.measurable;
  d.changed = JSON.stringify(activePatch) !== JSON.stringify(d.origPatch);
  const col = res.solved ? COL.time : warmColor(d.warmth);
  document.documentElement.style.setProperty('--warm', col);
  document.body.classList.toggle('dare-solved', !!res.solved);
  ui.dirty = 1;
  renderDareBar();
  if (justSolved) { fireSolvedRipple(); say(res.cue); }
}
function toggleDareHear() {
  const d = ui.dare; if (!d) return;
  clearMutedCable(true); clearWildCable(true);
  if (d.hearing === 'mine') {
    d.minePatch = clone(S.patch);
    d.hearing = 'orig';
    S.patch = clone(d.origPatch);
  } else {
    d.hearing = 'mine';
    S.patch = clone(d.minePatch);
  }
  sendPatch(S.patch);
  controls(); wires(); renderDareBar();
  say(d.hearing === 'orig' ? 'Hearing your original sound.' : 'Hearing your current sound.');
}
function makeLivingPadFromPatch(name, pObj) {
  const sr = 44100, barLen = Math.round(sr * 240 / S.bpm);
  const e = new SongEngine(sr);
  for (const id of [pObj.p.oscSrc?.sid, pObj.p.lfoSrc?.sid]) if (id && smp[id]) e.msg({ t: 'sample', id, ...smp[id] });
  e.msg({ t: 'patch', patch: pObj });
  e.msg({ t: 'set', v: { bpm: S.bpm, swing: S.swing || 0, pats: [Array(8).fill(0)], song: [], patchOn: true } });
  e.msg({ t: 'play', mode: 'loop' });
  const warm = new Float32Array(128);
  for (let i = 0; i < barLen; i += 128) e.render(warm, Math.min(128, barLen - i));
  const st = e.snapshot();
  const rec = { v: 1, len: barLen, sr, hand: false, patch: clone(pObj), st, evs: [], parents: [pObj.p.oscWave === 5 && pObj.p.oscSrc?.sid, pObj.p.lfoShape === 4 && pObj.p.lfoSrc?.sid].filter(Boolean), drumAmp: 0 };
  const res = SongEngine.regrow(rec, smp, pObj);
  if (!res) return null;
  const sid = newId(); smp[sid] = res;
  return pad(name, sid, pObj, false, rec);
}
function keepBothFromDare(confirmedSlots = null) {
  const d = ui.dare; if (!d) return;
  const free = S.pads.map((q, i) => q ? -1 : i).filter(i => i >= 0);
  if (!confirmedSlots && free.length < 2) {
    const slotA = free.length === 1 ? free[0] : 6;
    const slotB = free.length === 1 ? (slotA === 7 ? 6 : 7) : 7;
    const victims = [slotA, slotB].filter(i => S.pads[i]).map(i => `"${S.pads[i].name}" (Pad ${i + 1})`).join(' and ');
    note(`Keep both needs 2 pad slots — replace ${victims}?`,
      btn('Replace & Keep both', () => { note(); keepBothFromDare([slotA, slotB]); }),
      btn('Cancel', () => { note(); say('Kept your existing pads untouched.'); })
    );
    return;
  }
  const [slotA, slotB] = confirmedSlots || [free[0], free[1]];
  const minePatch = d.hearing === 'orig' && d.minePatch ? d.minePatch : S.patch;
  const pA = makeLivingPadFromPatch('Original', d.origPatch);
  const pB = makeLivingPadFromPatch(DARES[d.kind].label, minePatch);
  if (!pA || !pB) { note('One of the two sounds is silent — reconnect its cables, then press Keep both.'); return; }
  if (d.hearing === 'orig' && d.minePatch) { S.patch = clone(d.minePatch); d.hearing = 'mine'; sendPatch(S.patch); controls(); wires(); renderDareBar(); }
  S.pads[slotA] = pA; S.pads[slotB] = pB;
  S.pats[0][slotA] = 1; S.pats[0][slotB] = 0;
  S.pats[1][slotA] = 0; S.pats[1][slotB] = 1;
  for (const rows of S.fxSteps) rows[slotA] = rows[slotB] = 0;
  if (!S.pats[1][0] && !S.pats[1][1] && !S.pats[1][2]) { S.pats[1][0] = S.pats[0][0]; S.pats[1][1] = S.pats[0][1]; S.pats[1][2] = S.pats[0][2]; }
  ui.pad = slotB;
  sync('all'); commit(); pads(); edit(); pattern(); song();
  animateKeepBoth(slotA, slotB);
  note(`Kept both! "Original" on Pad ${slotA + 1} (Pattern A) and "${pB.name}" on Pad ${slotB + 1} (Pattern B). Flip A/B or open Song to build the contrast.`);
}
function renderDareBar() {
  const d = ui.dare, box = $('dareBar'); if (!box) return;
  if (!d) {
    box.hidden = true;
    box.style.removeProperty('--warmth');
    delete box.dataset.aspect;
    return;
  }
  const info = DARES[d.kind];
  box.hidden = false;
  box.style.setProperty('--warmth', String(Math.max(0, Math.min(1, d.warmth || 0))));
  box.dataset.aspect = d.solved ? 'clear' : (d.warmth >= 0.45 ? 'caution' : 'danger');
  if (!$('dareTitle')) {
    const switcher = el('div', { className: 'seg', id: 'dareSeg', role: 'group' }, ...Object.keys(DARES).map(k => {
      const b = btn(DARES[k].label, () => startDare(k)); b.dataset.dk = k; return b;
    }));
    switcher.setAttribute('aria-label', 'Choose a musical dare');
    const sel = el('select', { id: 'dareSel', onchange: e => startDare(e.target.value) }, ...Object.keys(DARES).map(k => el('option', { value: k, textContent: DARES[k].label })));
    sel.setAttribute('aria-label', 'Choose a musical dare');
    const hintBtn = el('button', { className: 'act', id: 'dareHintBtn', textContent: 'Hint', onclick: () => { if (!ui.dare) return; ui.dare.showHint = !ui.dare.showHint; renderDareBar(); } });
    const ab = el('button', { className: 'act', id: 'dareABBtn', textContent: 'Hear original', onclick: toggleDareHear });
    const kb = el('button', { className: 'act keep', id: 'dareKeepBtn', textContent: '◈ Keep both', title: 'Turn your Original and current discovery into Patterns A and B', onclick: () => keepBothFromDare() });
    kb.setAttribute('aria-label', 'Keep both');
    const x = el('button', { className: 'xbtn', textContent: '×', onclick: stopDare }); x.setAttribute('aria-label', 'Close living dare');
    box.replaceChildren(
      el('span', { id: 'dareOrb' }),
      el('div', { id: 'dareCopy' }, el('div', { id: 'dareTitle' }), el('div', { id: 'dareCue' })),
      switcher, sel, el('div', { id: 'dareActs' }, hintBtn, ab, kb, x)
    );
  }
  const orb = $('dareOrb');
  orb.className = d.solved ? 'solved' : '';
  orb.title = d.measurable ? (d.solved ? 'Solved' : 'Warmer as you get closer') : 'Your ears decide';
  $('dareTitle').textContent = d.title || info.title;
  $('dareCue').textContent = d.showHint && d.hint ? d.hint : (d.cue || '');
  $('dareSeg').querySelectorAll('button[data-dk]').forEach(b => b.setAttribute('aria-pressed', d.kind === b.dataset.dk));
  $('dareSel').value = d.kind;
  const hb = $('dareHintBtn');
  hb.hidden = !d.hint;
  hb.textContent = d.showHint ? 'Hide hint' : 'Hint';
  $('dareABBtn').textContent = d.hearing === 'orig' ? 'Hear yours' : 'Hear original';
  $('dareKeepBtn').className = 'act keep' + (d.solved || d.changed ? ' ready' : '');
}

/* ---------- Perform Stage & Reversible Live Master XY Filter ---------- */
let perfXYDown = false, perfX = 0.72, perfY = 0.25, perfFilterOn = false;
const wholeMix = (x, y) => ({ cut: 60 * 200 ** x, res: .08 + .82 * y });
const cabPresets = { brake: { cut: 220, res: 0.42 }, wash: { cut: 4800, res: 0.78 } };
let activeCabLever = null;
const mixReadout = ({ cut, res }) => hz(cut) + ' · Peak ' + pct(res);
const perfSlices = [], perfGhosts = []; // 3D perspective receding acoustic strata + fading filter sculpture traces
let perfLastSlice = 0, perfLastGhost = 0;
function syncPerfUI() {
  if ($('pmLoop')) $('pmLoop').setAttribute('aria-pressed', ui.perfMode === 'loop');
  if ($('pmSong')) $('pmSong').setAttribute('aria-pressed', ui.perfMode === 'song');
  for (const id of ['perfHold', 'deskHold']) $(id).setAttribute('aria-pressed', ui.perfHold);
  performSurface?.syncFillUI();
  const cue = $('perfCue');
  if (cue) {
    cue.hidden = ui.perfMode === 'song';
    const patterns = cue.hidden ? [] : [...'ABCD'];
    cue.replaceChildren(...patterns.map((n, i) => {
      const b = btn(n, () => launchPat(i));
      b.classList.toggle('queued', i === ui.queued);
      b.setAttribute('aria-pressed', i === ui.playPat);
      b.setAttribute('aria-label', `Launch pattern ${n}`);
      return b;
    }));
  }
  if ($('stageMeta')) $('stageMeta').textContent = `${S.bpm} BPM · ${SCALE_NAMES[S.patch.p.scale || 0]}${S.swing ? ` · Swing ${S.swing}%` : ''}`;
  performSurface?.render();
}
function drawXY(c) {
  if (!c.clientWidth) return;
  const [g, w, h] = fit(c);
  const cab = cabPresets[activeCabLever];
  const nx = cab ? Math.log(cab.cut / 60) / Math.log(200) : perfX;
  const ny = cab ? (cab.res - .08) / .82 : perfY;
  const x = 12 + nx * (w - 24), y = h - 12 - ny * (h - 24);
  g.strokeStyle = tint(COL.mod, 60);
  g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
  g.beginPath(); g.arc(x, y, 11, 0, 2 * Math.PI); g.fillStyle = perfFilterOn ? COL.time : COL.mod; g.fill();
  g.lineWidth = 2; g.strokeStyle = COL.ink; g.stroke();
}
function drawPerfXY() { drawXY($('perfXY')); }
function drawDeskXY() {
  $('deskMixVal').textContent = perfFilterOn ? mixReadout(cabPresets[activeCabLever] || wholeMix(perfX, perfY)) : 'Bypassed';
  drawXY($('deskXY'));
}
// One performance surface at every screen size. Drafts exist only in the
// engine's playback configuration. Neither S nor the save cache sees them.
performSurface = (() => {
  const canvas = $('perfXY'), deskCanvas = $('deskXY'), target = $('shapeTarget'), grid = $('playGrid');
  const drumId = '_performDrum';
  const clip = x => Math.max(0, Math.min(1, x));
  const mix = (r, x) => r[0] + x * (r[1] - r[0]);
  const fraction = (r, v) => clip((v - r[0]) / (r[1] - r[0]));
  const pointers = new Map();
  let padsMode = false, latch = false, latched = null, draft = null;
  let pointer = null, xySource = null, timer = 0, lastPreview = 0, startX = 0, taught = false;
  const active = () => ui.view === 'perform';
  const pad = () => S.pads[ui.pad];
  const instrument = () => target.value !== 'sound' ? target.value
    : !padsMode ? 'patch' : drumSpecOf(pad()) ? 'drum' : 'trim';
  const sound = $('perfVoice');
  // One preset catalogue for Patch and Perform. Audition the whole patch,
  // including its cables, while leaving the song and its undo stack intact.
  for (const group of $('preset').querySelectorAll('optgroup')) sound.append(group.cloneNode(true));
  const voice = () => draft?.voice || S.patch;
  const fm = () => voice().p.oscWave === 6;
  const sweep = () => voice().cables.some(c => c.endsWith('>filter.mod'));
  const axes = () => ({
    mix: ['Dark','Bright','Low peak','High peak'],
    patch: fm() ? ['Soft','Bright','Short release','Long release'] : ['Low cutoff','High cutoff',...(sweep() ? ['− Sweep','+ Sweep'] : ['Low peak','High peak'])],
    drum: ['Dark','Bright','Short','Long'],
    trim: ['Early','Late','Narrow','Wide'],
    send: ['Dry','Send','Quiet','Loud']
  })[instrument()];
  const hint = s => { if ($('perfHint').textContent !== s) $('perfHint').textContent = s; };
  const editable = () => !(ui.sharedSnap || ui.ch || ui.dare || ui.editingAnc || ui.placing);
  function initial() {
    const p = pad(), q = voice().p;
    switch (instrument()) {
      case 'patch': return fm() ? [q.fmAmt ?? .3, Math.sqrt(clip((q.envR - .02) / 3.98))]
        : [Math.log(q.filtCut / 40) / Math.log(350), sweep() ? (q.filtMod + 1) / 2 : q.filtRes];
      case 'drum': {
        const spec = drumSpecOf(p);
        return [fraction(spec.tone, p.patch.p.filtCut), fraction(spec.decay, p.patch.p.envD)];
      }
      case 'send': return [p?.send || 0, (p?.gain || 0) / 1.5];
      case 'trim': return [0, 1];
      default: return [.72, .25];
    }
  }
  function map(x, y) {
    const p = pad();
    switch (instrument()) {
      case 'patch': return fm() ? { fmAmt: x, envR: .02 + 3.98 * y * y }
        : { filtCut: Math.round(40 * 350 ** x), ...(sweep() ? { filtMod: y * 2 - 1 } : { filtRes: y }) };
      case 'drum': {
        const s = drumSpecOf(p);
        return { tone: Math.round(mix(s.tone, x)), decay: mix(s.decay, y) };
      }
      case 'trim': {
        // Keep a chopped pad inside its own slice, including reversed slices.
        if (!p) return {};
        const span = p.end - p.start, sample = smp[p.sid];
        const min = Math.min(span, sample ? .04 * sample.sr / sample.d.length : .01);
        const width = min + (span - min) * y;
        const start = p.start + (p.rev ? 1 - x : x) * (span - width);
        return { start, end: Math.min(p.end, start + width) };
      }
      case 'send': return { send: x, gain: y * 1.5 };
      default: return wholeMix(x, y);
    }
  }
  function values() {
    if (activeCabLever) return 'Mix ' + mixReadout(cabPresets[activeCabLever]);
    const p = pad(), v = draft?.params || map(perfX, perfY);
    switch (instrument()) {
      case 'mix': return perfFilterOn ? 'Mix ' + mixReadout(v) : 'Whole mix · Bypassed';
      case 'drum': return 'Tone ' + hz(v.tone) + ' · Decay ' + v.decay.toFixed(2) + ' s';
      case 'trim': {
        if (!p || !smp[p.sid]) return 'Select a pad';
        const dur = smp[p.sid].d.length / smp[p.sid].sr;
        return 'Start ' + (v.start * dur).toFixed(2) + ' s · Width ' + ((v.end - v.start) * dur).toFixed(2) + ' s';
      }
      case 'send': return 'Send ' + pct(v.send) + ' · Level ' + pct(v.gain);
      default: return fm() ? 'FM amount ' + pct(v.fmAmt) + ' · Release ' + sec(v.envR)
        : 'Cutoff ' + hz(v.filtCut) + (sweep() ? ' · Sweep ' + pct(v.filtMod) : ' · Peak ' + pct(v.filtRes));
    }
  }
  function readout() {
    $('shapeValues').textContent = values();
    $('shapeKeep').disabled = !draft || !editable();
    $('shapeReset').disabled = !draft;
    drawPerfXY();
    drawDeskXY();
  }
  function paintKeys() {
    [...grid.children].forEach((b, i) => {
      const p = S.pads[i], text = padsMode ? p?.name || 'Empty' : noteName(i) + (i >= 5 ? ' ↑' : '');
      b.lastChild.textContent = text;
      b.firstChild.textContent = padsMode ? i + 1 : KEYS[i].toUpperCase();
      b.disabled = padsMode && !p && !ui.placing;
      b.classList.toggle('selected', padsMode && i === ui.pad);
      b.classList.toggle('sounding', padsMode ? [...pointers.values()].includes(i) : held.has(i));
      b.setAttribute('aria-label', padsMode ? 'Pad ' + (i + 1) + ' ' + text : 'Play ' + text);
    });
  }
  const useMix = () => padsMode || target.value === 'mix' || ui.perfMode === 'song' || !ui.live || ui.capSrc === 'all';
  function render() {
    if (!active()) { drawDeskXY(); return; }
    if (!ui.playing) endFill();
    if (draft && (draft.song !== S || draft.source !== (padsMode ? pad() : S.patch))) discard();
    const mixMode = target.value === 'mix';
    if (!mixMode && padsMode && !pad()) target.value = 'sound';
    target.options[0].textContent = padsMode ? pad()?.name || 'Choose pad' : 'Live patch';
    target.options[1].hidden = !padsMode || !pad();
    sound.hidden = padsMode;
    sound.value = draft?.name || '';
    $('holdNote').hidden = padsMode;
    $('holdNote').setAttribute('aria-pressed', latch);
    $('playNotes').setAttribute('aria-pressed', !padsMode);
    $('playPads').setAttribute('aria-pressed', padsMode);
    grid.classList.toggle('padMode', padsMode);
    grid.setAttribute('aria-label', padsMode ? 'Play pads' : 'Live keys');
    $('perfHold').hidden = !mixMode;
    $('shapeKeep').hidden = $('shapeReset').hidden = mixMode;
    $('perfHold').setAttribute('aria-pressed', ui.perfHold);
    const full = useMix();
    $('perfCatch').textContent = full ? 'Catch mix' : 'Catch patch';
    $('perfCatch').disabled = !!ui.placing;
    $('perfCatch').title = full ? 'Catch everything playing as audio' : 'Catch the live patch with its recipe';
    paintKeys();
    const names = axes();
    ['axisLeft','axisRight','axisBottom','axisTop'].forEach((id,i) => $(id).textContent = names[i]);
    canvas.setAttribute('aria-label', names.join(' to ').replace(names[1] + ' to ', names[1] + ', ') + '. Drag or use arrow keys.');
    if (!draft && !perfFilterOn) {
      [perfX, perfY] = initial();
      if (mixMode) hint('Drag to filter everything. Release to return, or turn on Hold filter.');
      else if (padsMode && !pad()) hint('Play a filled pad to shape it.');
      else if (instrument() === 'send') hint(S.fx?.on === false ? 'Pad FX is bypassed. Open Pad FX to turn it on.' : 'Slide right to send more of this pad to the effect.');
      else if (padsMode) hint(instrument() === 'drum' ? 'Play a drum. Swipe up for a longer decay.' : 'Drag down to shorten the slice. Move sideways to find its start.');
      else if (fm()) hint('Hold a key and slide right for brighter FM. Slide up, then release the key.');
      else if (!voice().cables.some(s => s.startsWith('filter.out>'))) hint('The filter is disconnected. Try Whole mix or patch Filter Out.');
      else hint('Play a key and slide right to raise the cutoff. Hold note frees your hand.');
    }
    readout();
  }

  // Reapply the temporary settings when tempo, transport or the FX bay syncs.
  function overlay(what) {
    if (!draft || !active() || draft.song !== S) return;
    const d = draft;
    if (d.kind === 'patch') {
      if (what !== 'all' && d.source === S.patch)
        sendPatch({ ...voice(), p: { ...voice().p, ...d.params } });
    } else if (what !== 'patch' && d.source === S.pads[d.index] && d.preview) {
      const pads = S.pads.slice();
      pads[d.index] = { ...d.source, ...d.preview };
      send({ t: 'set', v: { pads } });
    }
  }
  function preview(d) {
    if (d !== draft || !node) return;
    lastPreview = performance.now();
    if (d.kind === 'drum') {
      const built = sculptDrum(d.source, drumSpecOf(d.source), d.params);
      if (!built) return;
      send({ t: 'sample', id: drumId, d: built.d, sr: built.sr });
      d.preview = { sid: drumId };
    } else d.preview = d.params;
    overlay();
    if (!ui.playing && d.kind !== 'patch') send({ t: 'pad', i: d.index });
  }
  function discard(restore = true) {
    releaseCabLever();
    clearTimeout(timer);
    const source = xySource, captured = pointer;
    xySource = null;
    pointer = null; perfXYDown = false; taught = false;
    if (captured !== null && source?.hasPointerCapture(captured)) source.releasePointerCapture(captured);
    if (perfFilterOn) send({ t: 'perf', on: false });
    perfFilterOn = ui.perfHold = false;
    const d = draft; draft = null;
    if (!d || !restore) return;
    if (d.kind === 'patch') {
      bumpPatchGen();
      sendPatch(S.patch);
    } else send({ t: 'set', v: { pads: S.pads } });
    if (d.kind === 'drum') send({ t: 'unsample', ids: [drumId] });
    if (d.kind === 'send' && fxBayVisible()) syncFxSends();
  }
  function keep() {
    const d = draft;
    if (!d || !editable() || d.song !== S || d.source !== (padsMode ? pad() : S.patch)) return;
    // A kept voice goes straight to the engine. A transient restore would
    // put an inaudible extra patch change into a later Catch recipe.
    discard(d.kind !== 'patch');
    if (d.kind === 'patch') bumpPatchGen();
    if (d.kind === 'trim' && Math.abs(d.params.start - d.source.start) < 1e-9 && Math.abs(d.params.end - d.source.end) < 1e-9) {
      render(); hint('Same slice. Slide down to shorten it, then sideways to move it.'); return;
    }
    if (d.kind === 'drum') {
      if (!editDrumPad(d.index, d.params, { commitNow: true, audition: !ui.playing })) return;
    } else {
      if (d.kind === 'patch') {
        if (d.voice) {
          S.patch = d.voice;
          ui.cable = null; ui.presetInfo = { name: d.name, ...PRESET_META[d.name] };
        }
        Object.assign(S.patch.p, d.params); controls(); sync('patch');
        if (d.voice) { wires(); renderRippleBar(); guide(); }
      } else {
        if (d.kind === 'send') {
          d.source.gain = d.params.gain;
          dispatchFxAction({ type: 'setPadSend', pad: d.index, send: d.params.send, commitNow: false });
        } else { Object.assign(d.source, d.params); sync('all'); }
        pads(); edit(); song();
      }
      commit();
    }
    render(); hint('Shape kept. Undo restores the previous sound.');
  }
  function move(x, y, source) {
    const desk = source === deskCanvas;
    if (desk ? !studioDocked() : !active() || (padsMode && !pad() && target.value !== 'mix')) return;
    releaseCabLever();
    xySource = source;
    perfX = clip(x); perfY = clip(y);
    const kind = desk ? 'mix' : instrument();
    const params = kind === 'mix' ? wholeMix(perfX, perfY) : map(perfX, perfY);
    if (kind === 'mix') {
      remoteHost?.localMix();
      perfFilterOn = true;
      audio().then(() => {
        if (perfFilterOn && !activeCabLever) send({ t: 'perf', on: true, ...params });
      });
    } else {
      if (kind === 'patch' && !draft) bumpPatchGen();
      const d = draft = { song: S, source: padsMode ? pad() : S.patch, index: ui.pad, kind, params,
        voice: draft?.voice, name: draft?.name };
      clearTimeout(timer);
      if (kind === 'send' && fxBayVisible()) syncFxSends();
      const wait = Math.max(0, lastPreview + (kind === 'patch' ? 16 : 110) - performance.now());
      timer = setTimeout(() => audio().then(() => preview(d)), wait);
      if (!editable()) hint('Preview only. Finish the current activity before keeping a shape.');
      else if (kind === 'patch' && !taught && (held.size || (ui.playing && ui.live && ui.mode === 'loop')) &&
          (fm() || voice().cables.some(s => s.startsWith('filter.out>'))) && Math.abs(perfX - startX) > .1) {
        taught = true;
        hint(fm() ? 'You changed FM amount. Slide up, then lift the key to hear the longer release.'
          : 'You moved Filter Cutoff. Keep the shape, then open Patch to see it.');
      } else if (kind !== 'patch') hint('Preview on this pad. Keep before switching, or Reset to cancel.');
    }
    if (desk) drawDeskXY();
    else readout();
  }
  for (const surface of [canvas, deskCanvas]) {
    const drag = e => {
      const r = surface.getBoundingClientRect();
      move((e.clientX - r.left - 12) / (r.width - 24), 1 - (e.clientY - r.top - 12) / (r.height - 24), surface);
    };
    surface.onpointerdown = e => {
      if (pointer !== null || e.button > 0 || (surface === deskCanvas && !studioDocked())) return;
      releaseCabLever();
      e.preventDefault(); pointer = e.pointerId; xySource = surface; surface.setPointerCapture(pointer);
      startX = perfX; perfXYDown = true; audio(); drag(e);
    };
    surface.onpointermove = e => { if (xySource === surface && e.pointerId === pointer) drag(e); };
    surface.onpointerup = surface.onlostpointercapture = surface.onpointercancel = e => {
      if (xySource !== surface || e.pointerId !== pointer) return;
      pointer = null; perfXYDown = false;
      if (e.type !== 'pointerup' || (perfFilterOn && !ui.perfHold)) { discard(); syncPerfUI(); }
      else if (!perfFilterOn) xySource = null;
    };
    surface.onkeydown = e => {
      const step = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,1], ArrowDown: [0,-1] }[e.key];
      if (step) {
        e.preventDefault();
        move(perfX + step[0] * .05, perfY + step[1] * .05, surface);
        if (surface === deskCanvas) say(`Live Mix ${$('deskMixVal').textContent}`);
      }
    };
    surface.onkeyup = e => {
      if (xySource === surface && e.key.startsWith('Arrow') && perfFilterOn && !ui.perfHold) { discard(); syncPerfUI(); }
    };
  }
  const cabButtons = { brake: $('perfBrake'), wash: $('perfWash') };
  let cabInput = null;
  function releaseCabLever() {
    if (!activeCabLever) return;
    const button = cabButtons[activeCabLever], input = cabInput;
    activeCabLever = cabInput = null;
    button.setAttribute('aria-pressed', 'false');
    if (typeof input === 'number' && button.hasPointerCapture?.(input)) button.releasePointerCapture(input);
    if (!perfXYDown) {
      if (ui.perfHold) {
        perfFilterOn = true;
        send({ t: 'perf', on: true, ...wholeMix(perfX, perfY) });
      } else {
        perfFilterOn = false;
        send({ t: 'perf', on: false });
      }
    }
    readout();
  }
  function engageCabLever(kind, input) {
    if (!active() || perfXYDown) return false;
    if (activeCabLever !== kind || cabInput !== input) releaseCabLever();
    activeCabLever = kind; cabInput = input;
    cabButtons[kind].setAttribute('aria-pressed', 'true');
    perfFilterOn = true;
    remoteHost?.localMix();
    audio().then(() => {
      if (activeCabLever === kind && cabInput === input) send({ t: 'perf', on: true, ...cabPresets[kind] });
    });
    readout();
    return true;
  }
  const cabKey = e => e.key === ' ' || e.key === 'Enter';
  for (const [kind, button] of Object.entries(cabButtons)) {
    button.onpointerdown = e => {
      if (e.button === 0 && engageCabLever(kind, e.pointerId)) button.setPointerCapture?.(e.pointerId);
    };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = e => {
      if (activeCabLever === kind && cabInput === e.pointerId) releaseCabLever();
    };
    button.oncontextmenu = e => e.preventDefault();
    button.onkeydown = e => {
      if (!cabKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) engageCabLever(kind, e.key);
    };
    button.onkeyup = e => {
      if (!cabKey(e)) return;
      e.preventDefault();
      if (activeCabLever === kind && cabInput === e.key) releaseCabLever();
    };
    button.onblur = () => {
      if (activeCabLever === kind && typeof cabInput === 'string') releaseCabLever();
    };
  }
  function releaseNotes() {
    pointers.clear(); latched = null; latch = false;
    for (const i of [...held]) key(i, false);
  }
  // Fill lasts only while it is held. The engine reads the pattern differently on beat 4; nothing in S changes.
  const deskFill = $('deskFill'), fillButtons = [$('perfFill'), deskFill];
  let fillBy = null, fillSource = null, fillHint = '';
  function syncFillUI() {
    for (const button of fillButtons) {
      button.disabled = !ui.playing;
      button.setAttribute('aria-pressed', fillBy !== null);
    }
  }
  function startFill(by, source = null) {
    if (by !== 'remote' && fillBy === 'remote') endFill();
    if (fillBy !== null || !ui.playing || (by !== 'remote' && !(source === deskFill ? studioDocked() : active()))) return false;
    if (by !== 'remote') remoteHost?.localFill?.();
    fillBy = by; fillSource = source; send({ t: 'fill', on: true });
    syncFillUI();
    const part = ui.mode === 'song' ? S.song[ui.snap?.block] : null, rows = S.pats[part ? part.pat : ui.playPat], mute = part ? part.mute : 0;
    fillHint = $('perfHint').textContent;
    hint(SongEngine.fillSlices(rows, mute, S.pads).length ? 'Fill runs your slices backward on beat 4. Let go to return.'
      : rows.some((r, i) => r && S.pads[i] && !(mute >> i & 1)) ? 'Fill rolls beat 4. Let go to return. Chop a pad to fill with its slices.'
      : 'This pattern has no steps to fill.');
    return true;
  }
  function endFill() {
    if (fillBy === null) return;
    const source = fillSource, by = fillBy;
    fillBy = fillSource = null; send({ t: 'fill', on: false });
    if (typeof by === 'number' && source?.hasPointerCapture(by)) source.releasePointerCapture(by);
    syncFillUI();
    if ($('perfHint').textContent.startsWith('Fill ') || $('perfHint').textContent.startsWith('This pattern has no')) hint(fillHint);
  }
  const fillKey = e => e.key === 'Enter' || (e.key === ' ' && kbFocus);
  for (const button of fillButtons) {
    button.onpointerdown = e => { if (e.button > 0 || button.disabled) return; if (startFill(e.pointerId, button)) button.setPointerCapture(e.pointerId); };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = e => { if (fillSource === button && fillBy === e.pointerId) endFill(); };
    button.oncontextmenu = e => e.preventDefault();
    button.onkeydown = e => { if (fillKey(e)) { e.preventDefault(); startFill('key', button); } };
    button.onkeyup = e => { if (fillSource === button && fillBy === 'key' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); endFill(); } };
    button.onblur = () => { if (fillSource === button && fillBy === 'key') endFill(); };
    button.onclick = e => { if (!e.detail && typeof fillBy !== 'number') (fillBy === null || fillBy === 'remote') ? startFill('tap', button) : endFill(); }; // screen readers and switches cannot hold
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) endFill(); });
  function releaseDesk() {
    if (fillSource === deskFill) endFill();
    if (xySource === deskCanvas) { discard(); syncPerfUI(); }
  }
  function leave(keepFill) { releaseNotes(); discard(); if (keepFill !== true) endFill(); }
  function choosePads(on) {
    if (padsMode === on) return;
    leave(true); // the other hand may be holding Fill
    padsMode = on;
    if (on && !pad()) {
      ui.pad = Math.max(0, S.pads.findIndex(Boolean));
      pads(); edit();
    }
    if (target.value !== 'mix') target.value = 'sound';
    render();
  }
  function trigger(i, id) {
    if (padsMode) {
      if (ui.pad !== i && target.value !== 'mix') discard();
      pointers.set(id, i); hit(i); render();
    } else {
      const previous = pointers.get(id);
      pointers.set(id, i);
      if (previous != null && ![...pointers.values()].includes(previous)) key(previous, false);
      if (latched != null && latched !== i) key(latched, false);
      latched = latch ? i : null;
      key(i, true); paintKeys();
    }
  }
  function lift(id, cancel) {
    const i = pointers.get(id);
    if (i == null) return;
    pointers.delete(id);
    if (cancel && latched === i) latched = null;
    if (!padsMode && latched !== i && ![...pointers.values()].includes(i)) key(i, false);
    paintKeys();
  }
  for (let i = 0; i < 8; i++) {
    const b = el('button', {}, el('small'), el('span'));
    b.onpointerdown = e => {
      if (e.button > 0) return;
      e.preventDefault(); b.setPointerCapture(e.pointerId); trigger(i, e.pointerId);
    };
    b.onpointermove = e => {
      if (!pointers.has(e.pointerId)) return;
      const to = document.elementFromPoint(e.clientX, e.clientY)?.closest('#playGrid button');
      if (to && !to.disabled) {
        const j = [...grid.children].indexOf(to);
        if (j !== pointers.get(e.pointerId)) trigger(j, e.pointerId);
      }
    };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = e => lift(e.pointerId, e.type !== 'pointerup');
    b.oncontextmenu = e => e.preventDefault();
    b.onclick = e => { if (!e.detail) { const id = Symbol(); trigger(i, id); setTimeout(() => lift(id), 320); } };
    grid.append(b);
  }
  $('holdNote').onclick = () => {
    latch = !latch;
    if (!latch && latched != null) { key(latched, false); latched = null; }
    if (latch) latched = [...pointers.values()].pop() ?? null;
    render();
  };
  function toggleHold() {
    ui.perfHold = !ui.perfHold;
    if (!ui.perfHold && !perfXYDown) discard();
    syncPerfUI();
  }
  $('perfHold').onclick = toggleHold;
  $('deskHold').onclick = () => {
    if (!studioDocked()) return;
    toggleHold();
  };
  sound.onchange = () => {
    const name = sound.value;
    discard(!name); target.value = 'sound';
    if (name && PRESETS[name]) {
      bumpPatchGen();
      const patch = clone(PRESETS[name]);
      if (S.patch.p.scale) patch.p.scale = S.patch.p.scale;
      draft = { kind: 'patch', source: S.patch, song: S, voice: patch, name };
      [perfX, perfY] = initial();
      // No implicit note or transport change. The first key starts audio and
      // sync() overlays this draft if the audio engine isn't ready yet.
      overlay();
      hint(!editable() ? 'Preview only. Finish the current activity before keeping a sound.'
        : fm() ? name + ' · Play a key and slide right for brighter FM. Keep saves this patch.'
        : name + ' · Play a key. Keep replaces your patch. Reset brings it back.');
    }
    render();
    sound.blur();
  };
  $('playNotes').onclick = () => choosePads(false);
  $('playPads').onclick = () => choosePads(true);
  $('shapeKeep').onclick = keep;
  $('shapeReset').onclick = () => { discard(); render(); };
  target.onchange = () => { discard(); render(); };
  $('perfFx').onclick = openFxBay;
  $('perfCatch').onclick = () => {
    if (ui.placing) return;
    capture(useMix());
  };
  function enter(from) {
    if (!ui.playing) ui.perfMode = from === 'song' ? 'song' : 'loop';
    padsMode = from === 'pads' || !ui.live || ui.perfMode === 'song';
    target.value = ui.perfMode === 'song' ? 'mix' : 'sound';
  }
  function mode(name) {
    leave(); ui.perfMode = name;
    if (name === 'song') { padsMode = true; target.value = 'mix'; }
    if (ui.playing) { stop(); play(name); }
    transport();
  }
  $('pmLoop').onclick = () => mode('loop');
  $('pmSong').onclick = () => mode('song');
  addEventListener('blur', () => { releaseDesk(); if (active()) { releaseNotes(); endFill(); if (perfFilterOn) discard(); render(); } });
  addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    releaseCabLever();
    releaseDesk();
    if (active() && !ui.fxOpen && !projectDialog.open) { leave(); render(); }
  });
  new ResizeObserver(drawPerfXY).observe(canvas);
  new ResizeObserver(drawDeskXY).observe(deskCanvas);
  new ResizeObserver(() => { ui.dirty = 1; }).observe($('stageWrap'));
  function previewSend(i) {
    if (draft?.kind === 'send' && draft.index === i && draft.source === S.pads[i]) return draft.params.send;
  }
  function sendEdited(i) {
    // Direct edits in the drawer win over a temporary send for the same pad.
    if (previewSend(i) != null) discard();
    if (instrument() === 'send' && ui.pad === i) render();
  }
  const remote = {
    state: () => ({
      playing: !!(ui.playing && ui.snap?.playing && !ui.rec && !ui.take && !document.hidden),
      mode: ui.mode, bpm: S.bpm, current: ui.playPat, queued: ui.queued ?? null,
      fill: fillBy === 'remote',
      scale: S.patch.p.scale || 0,
      scaleName: SCALE_NAMES[S.patch.p.scale || 0],
      notes: Array.from({ length: 8 }, (_, i) => noteName(i)),
      pads: S.pads.map((p, i) => p ? capUtf8(p.name || ('Pad ' + (i + 1)), 14) : null),
      fxName: PAD_FX_META[(S.fx || defaultPadFx()).type]?.name || 'Sync Delay',
      fxOn: Boolean((S.fx || defaultPadFx()).on),
      fxGen,
      patchGen,
      oscWave: S.patch.p.oscWave || 0,
      synthY: (S.patch.p.oscWave || 0) === 6 ? 'FM Bite' : 'Filter Peak'
    }),
    cue: i => launchPat(i, true),
    pad(i) {
      if (ui.placing || ui.rec || ui.take || projectDialog.open || !S.pads[i]) return;
      audio().then(() => {
        if (!S.pads[i] || ui.placing || ui.rec || ui.take || projectDialog.open) return;
        send({ t: 'pad', i });
      });
    },
    fill(down) {
      if (down) return startFill('remote');
      if (fillBy === 'remote') endFill();
      return false;
    },
    mix(down, x, y) {
      if (perfFilterOn) return false;
      send(down ? { t: 'perf', on: true, ...wholeMix(x, y) } : { t: 'perf', on: false });
      return down;
    },
    key(i, down) {
      if (down) {
        const changed = remoteLeadKey !== i;
        remoteLeadKey = i;
        audio().then(() => {
          if (remoteLeadKey === i && held.size === 0) sendActiveKey(changed);
        });
      } else if (i == null || remoteLeadKey === i) {
        remoteLeadKey = null;
        sendActiveKey(false);
      }
    },
    synth(down, x, y) {
      if (!down) {
        clearRemoteSynth(true);
        return false;
      }
      if (performSurface.hasDraft()) return false;
      const filtCut = Math.round(40 * Math.pow(350, x));
      const params = (S.patch.p.oscWave || 0) === 6
        ? { filtCut, fmAmt: Math.round(y * 100) / 100 }
        : { filtCut, filtRes: Math.round(y * 92) / 100 };
      remoteSynth = params;
      if (!remoteSynthTimer) {
        const wait = Math.max(0, Math.ceil(lastRemoteSynthAt + 16 - performance.now()));
        const timer = remoteSynthTimer = setTimeout(() => audio().then(() => {
          if (remoteSynthTimer !== timer) return;
          remoteSynthTimer = 0;
          if (!remoteSynth || performSurface.hasDraft()) return;
          lastRemoteSynthAt = performance.now();
          applyRemoteSynthOverlay();
        }), wait);
      }
      return true;
    },
    padFx(down, x, y) {
      if (!down) {
        clearRemotePadFx(true);
        return false;
      }
      remotePadFx = { time: Math.round(x * 1000) / 1000, wet: Math.round(y * 1000) / 1000 };
      if (!remotePadFxTimer) {
        const wait = Math.max(0, Math.ceil(lastRemotePadFxAt + 16 - performance.now()));
        const timer = remotePadFxTimer = setTimeout(() => audio().then(() => {
          if (remotePadFxTimer !== timer) return;
          remotePadFxTimer = 0;
          if (!remotePadFx) return;
          lastRemotePadFxAt = performance.now();
          applyRemotePadFxOverlay();
        }), wait);
      }
      return true;
    }
  };
  return { remote, syncFillUI, syncFill: () => { if (fillBy !== null) send({ t: 'fill', on: true }); }, enter, leave, render, overlay, releaseDesk, releaseNotes, paintKeys, previewSend, sendEdited, hasDraft: () => !!draft };
})();
let perfTime = 0;
function sampleTerrainSlice(snap, playing) {
  const N = 40, pts = new Float32Array(N);
  const dMix = snap?.scopes?.[OUTS.length];
  const rackAudible = ui.live && ui.perfMode !== 'song' && (!snap || snap.mode !== 'song');
  const lv = playing ? Math.min(1, (snap.mixMeter || 0) * 1.7) : 0;
  const env = playing && rackAudible ? Math.max(0, Math.min(1, snap.v[3] || 0)) : lv * 0.65;
  const hit = playing && snap?.hits?.length ? Math.min(1, snap.hits.length * 0.5) : 0;
  if (playing && dMix && dMix.length >= 512) {
    // Symmetric acoustic energy relief across 40 spatial columns (smooth, architectural, zero jagged noise)
    const raw = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), bell = Math.pow(Math.sin(u * Math.PI), 0.72);
      const a0 = Math.floor(u * 460);
      let pk = 0, rms = 0;
      for (let k = 0; k < 12; k++) { const v = Math.abs(dMix[a0 + k] || 0); pk = Math.max(pk, v); rms += v * v; }
      const band = Math.sqrt(rms / 12) * 0.7 + pk * 0.3;
      // Central bass ridge + outer harmonic shoulders
      const arch = Math.exp(-Math.pow((u - 0.5) * 3.1, 2)) * (vis.bass * 0.85 + hit * 0.45)
        + Math.exp(-Math.pow((Math.abs(u - 0.5) - 0.24) * 5.2, 2)) * (vis.bright * 0.72 + env * 0.35);
      raw[i] = Math.min(1.25, (band * 0.78 + arch * 0.62) * bell);
    }
    // 2-pass spatial smoothing for sculptural terrain contours
    for (let i = 0; i < N; i++) {
      const a = raw[Math.max(0, i - 1)], b = raw[i], c = raw[Math.min(N - 1, i + 1)];
      pts[i] = a * 0.24 + b * 0.52 + c * 0.24;
    }
  }
  return { pts, warmth: vis.warmth, edge: vis.edge, space: vis.space, lv, bass: vis.bass, bright: vis.bright, hit, lfo: playing && rackAudible ? (snap.v[2] || 0) : 0 };
}
// One bar of programmed hits, with the selected pad picked out on its own rail.
function drawLoopRoute(g, w, snap) {
  const rows = S.pats[ui.playPat], start = 20, stepWidth = (w - 40) / 16;
  const now = snap?.playing && snap.mode === 'loop' ? snap.step % 16 : -1;
  g.save();
  for (let row = 0; row < 8; row++) {
    if (!S.pads[row]) continue;
    const y = 33 + row * 3;
    g.fillStyle = row === ui.pad ? '#52606c' : '#28333b';
    g.fillRect(start, y, w - 40, 1);
    for (let s = 0; s < 16; s++) {
      if (!(rows[row] >> s & 1)) continue;
      g.fillStyle = row === ui.pad ? COL.sound : '#bdc9d1';
      g.fillRect(start + s * stepWidth, y, stepWidth * .74, 2);
    }
  }
  for (let s = 0; s < 16; s++) {
    g.fillStyle = s === now ? COL.time : '#84919b';
    g.fillRect(start + s * stepWidth, 29, s === now ? 3 : 1, s === now ? 29 : s % 4 ? 2 : 6);
  }
  g.restore();
}
function stageTitle(snap, playing) {
  const inSong = snap && snap.playing && snap.mode === 'song' && S.song[snap.block];
  if ($('stagePart')) {
    if (inSong) {
      const part = S.song[snap.block];
      const keyLbl = part.tr ? ` · Key ${PART_KEYS.find(([v]) => v === part.tr)?.[1] || ''}` : '';
      $('stagePart').textContent = `${part.name}${keyLbl}`;
    } else $('stagePart').textContent = playing ? `Pattern ${'ABCD'[ui.playPat]} · Live Score` : 'Perform · Ready for sound';
  }
  return inSong;
}
// Where the music is: the sixteen steps in Loop, the parts in Song.
function drawStageStrip(g, w, snap, inSong, pal) {
  if (ui.perfMode === 'loop') {
    drawLoopRoute(g, w, snap);
  } else if (S.song.length) {
    const tot = Math.max(1, bars()), py = 32, ph = 18;
    let x0 = 16, fullW = w - 32;
    S.song.forEach((b, idx) => {
      const bw = b.bars / tot * fullW, isNow = inSong && snap.block === idx;
      g.fillStyle = isNow ? rgbStr(pal.hiRgb, 0.2) : tint(COL.ink, 5);
      g.strokeStyle = isNow ? pal.hi : tint(COL.ink, 18); g.lineWidth = 1;
      g.fillRect(x0, py, Math.max(2, bw - 3), ph); g.strokeRect(x0, py, Math.max(2, bw - 3), ph);
      if (bw > 44) {
        g.fillStyle = isNow ? COL.ink : tint(COL.ink, 62);
        g.font = isNow ? `700 10px ${COL.fontUI}` : `700 9px ${COL.fontUI}`;
        g.fillText(b.name.toUpperCase(), x0 + 6, py + 12);
      }
      if (b.mv) {
        g.beginPath();
        for (let k = 0; k < 17; k++) { const mx = x0 + k / 16 * Math.max(2, bw - 3), my = py + ph - 2 - SongEngine.move(b.mv, k / 16) * (ph - 4); k ? g.lineTo(mx, my) : g.moveTo(mx, my); }
        g.strokeStyle = b.mv[0] === 'v' ? COL.time : COL.mod; g.lineWidth = 1.6; g.stroke();
      }
      if (isNow && snap.bar != null) {
        const bx = x0 + partProgress(snap, idx) * Math.max(2, bw - 3);
        g.strokeStyle = COL.time; g.lineWidth = 2;
        g.beginPath(); g.moveTo(bx, py - 2); g.lineTo(bx, py + ph + 2); g.stroke();
      }
      x0 += bw;
    });
  }
}
function drawPerformStage(snap) {
  const c = $('stageCanvas'); if (!c || !c.clientWidth) return;
  const [g, w, h] = fit(c), now = performance.now();
  if (!calm) perfTime += 0.016;
  const playing = !!(snap && (snap.playing || !snap.quiet));
  const lv = playing ? Math.min(1, (snap.mixMeter || 0) * 1.65) : 0;
  const pal = voicePalette();

  // Seed calm slices when empty; sample a fresh topographic stratum every ~80ms while playing
  const MAX_SLICES = 18;
  while (perfSlices.length < MAX_SLICES) perfSlices.push(sampleTerrainSlice(null, false));
  if (playing && now - perfLastSlice >= 80) {
    perfLastSlice = now;
    perfSlices.push(sampleTerrainSlice(snap, true));
    if (perfSlices.length > MAX_SLICES) perfSlices.shift();
  } else if (!playing && now - perfLastSlice >= 140) {
    perfLastSlice = now;
    // Gently settle front strata back toward quiet flat terrain when stopped
    perfSlices.push(sampleTerrainSlice(null, false));
    if (perfSlices.length > MAX_SLICES) perfSlices.shift();
  }

  // 1. Signal House Drafting Ground & Quarter-Inch Graticule
  const horizonY = h * 0.42;
  g.fillStyle = COL.screen || '#14191E';
  g.fillRect(0, 0, w, h);

  // Subtle blueprint graticule + horizontal datum rail (one visual machine with Patch, Song & Stage)
  g.strokeStyle = 'rgba(147,155,159,0.09)'; g.lineWidth = 1;
  g.beginPath();
  for (let gx = 24; gx < w; gx += 24) { g.moveTo(gx + 0.5, 0); g.lineTo(gx + 0.5, h); }
  for (let gy = 24; gy < h; gy += 24) { g.moveTo(0, gy + 0.5); g.lineTo(w, gy + 0.5); }
  g.stroke();
  g.strokeStyle = perfFilterOn ? 'rgba(244,200,59,0.34)' : 'rgba(181,191,199,0.18)';
  g.beginPath(); g.moveTo(16, Math.round(horizonY) + 0.5); g.lineTo(w - 16, Math.round(horizonY) + 0.5); g.stroke();

  // Restrained live signal wash strictly proportional to sound or active Cab filter
  if (playing || perfFilterOn) {
    const fxFocusX = perfFilterOn ? w * (0.2 + perfX * 0.6) : w * 0.5;
    const fxFocusY = perfFilterOn ? h * (0.48 - perfY * 0.24) : horizonY;
    const bloomA = (playing ? 0.06 + lv * 0.14 : 0) + (perfFilterOn ? 0.09 : 0);
    const bloomCol = activeCabLever === 'brake' ? [255, 110, 80] : perfFilterOn ? [244, 200, 59] : pal.mainRgb;
    const rad = g.createRadialGradient(fxFocusX, fxFocusY, 8, fxFocusX, fxFocusY, Math.max(w, h) * 0.48);
    rad.addColorStop(0, rgbStr(bloomCol, bloomA));
    rad.addColorStop(1, 'transparent');
    g.fillStyle = rad; g.fillRect(0, 0, w, h);
  }

  // 2. Architectural Song Panorama Score Strip (top band)
  const inSong = stageTitle(snap, playing);
  if (w < 680 || h < 145) {
    // On the smaller stage, use a single scope and a 16-step position strip.
    const data = snap?.scopes?.[OUTS.length], width = w - 20;
    g.beginPath();
    for (let i = 0; i < width; i++) {
      const sample = data?.[Math.floor(i * data.length / width)] || 0;
      g.lineTo(10 + i, 26 + (h - 38) * (.5 - .48 * sample));
    }
    g.strokeStyle = COL.sound; g.lineWidth = 1.5; g.stroke();
    for (let i = 0; i < 16; i++) {
      g.fillStyle = snap?.playing && snap.step % 16 === i ? COL.time : i % 4 ? COL.grid : COL.off;
      g.fillRect(10 + i * width / 16, h - 9, width / 16 - 4, 4);
    }
    return;
  }
  drawStageStrip(g, w, snap, inSong, pal);

  // 3. Center Harmonic Resonance Sculpture (above horizon) + Fading Filter Sweep Traces
  const scX = w * 0.5, scY = Math.max(76, h * 0.27);
  const baseR = Math.min(w * 0.13, h * 0.175) * (playing ? (0.82 + lv * 0.32) : 0.68) * (perfFilterOn ? (0.72 + perfX * 0.48) : 1);
  const dMix = snap?.scopes?.[OUTS.length];
  const makeContour = (rx, ry, edgeAmt) => {
    const pts = [], M = 72;
    const rackAudible = ui.live && ui.perfMode !== 'song' && (!snap || snap.mode !== 'song');
    const tilt = playing ? (rackAudible ? (snap.v[2] || 0) * 0.26 : (vis.bright - vis.bass) * 0.22) : 0;
    for (let k = 0; k < M; k++) {
      const a = (k / M) * Math.PI * 2;
      let wv = 0;
      if (playing && dMix && dMix.length >= 480) {
        const idx = Math.floor((k / M) * 420);
        wv = (dMix[idx] || 0) * 0.42;
      }
      // Smooth elliptical warmth vs. faceted harmonic symmetry when edge/resonance rises
      const harm = Math.cos(a * (edgeAmt > 0.5 ? 6 : 3) + perfTime * (playing ? 1.4 : 0.2)) * (0.04 + edgeAmt * 0.14 + (perfFilterOn ? perfY * 0.16 : 0));
      const rMod = 1 + wv * (0.55 + lv * 0.45) + harm;
      const px = Math.cos(a) * rx * rMod, py = Math.sin(a) * ry * rMod;
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      pts.push([scX + px * ct - py * st, scY + px * st + py * ct]);
    }
    return pts;
  };
  const livePts = makeContour(baseR * 1.55, baseR * 0.68, vis.edge);
  // Capture fading previous-contour trace while sweeping MIX FILTER × PEAK (or on strong transients)
  if (!calm && perfFilterOn && now - perfLastGhost >= 105) {
    perfLastGhost = now;
    perfGhosts.push({ pts: livePts, t: now, col: COL.time });
    if (perfGhosts.length > 5) perfGhosts.shift();
  }
  for (let i = perfGhosts.length - 1; i >= 0; i--) {
    const gh = perfGhosts[i], age = (now - gh.t) / 1150;
    if (age >= 1) { perfGhosts.splice(i, 1); continue; }
    g.beginPath();
    gh.pts.forEach(([px, py], idx) => idx ? g.lineTo(px, py) : g.moveTo(px, py));
    g.closePath();
    g.strokeStyle = gh.col; g.globalAlpha = (1 - age) * 0.42; g.lineWidth = 1.4; g.stroke();
  }
  g.globalAlpha = 1;
  // Concentric resonance echoes when Peak or Filter resonance is elevated
  const rings = perfFilterOn ? 3 : (playing && vis.edge > 0.45 ? 2 : 1);
  for (let r = rings; r >= 1; r--) {
    const s = 1 + r * (0.11 + (perfFilterOn ? perfY * 0.12 : vis.space * 0.14));
    g.beginPath();
    livePts.forEach(([px, py], idx) => {
      const rx = scX + (px - scX) * s, ry = scY + (py - scY) * s;
      idx ? g.lineTo(rx, ry) : g.moveTo(rx, ry);
    });
    g.closePath();
    g.strokeStyle = perfFilterOn ? COL.time : (r === 1 ? pal.main : pal.hi);
    g.globalAlpha = playing ? (0.28 / r) : 0.08; g.lineWidth = 1.1; g.stroke();
  }
  g.globalAlpha = 1;
  // Primary sculpture ribbon
  g.beginPath();
  livePts.forEach(([px, py], idx) => idx ? g.lineTo(px, py) : g.moveTo(px, py));
  g.closePath();
  g.fillStyle = rgbStr(perfFilterOn ? [245, 166, 35] : pal.mainRgb, playing ? (0.08 + lv * 0.1) : 0.025);
  g.fill();
  g.strokeStyle = perfFilterOn ? COL.time : (playing ? pal.hi : rgbStr(pal.hiRgb, 0.32));
  g.lineWidth = playing ? (1.8 + lv * 1.1) : 1.1;
  g.stroke();

  // 4. Perspective 3D Receding Acoustic Topography (18 strata, back-to-front with true occlusion!)
  const terrainH = h * 0.37;
  const nS = perfSlices.length;
  for (let s = 0; s < nS; s++) {
    const sl = perfSlices[s], t = s / Math.max(1, nS - 1);
    const depth = Math.pow(t, 1.48);
    const spanW = w * (0.62 + 0.44 * (0.45 + 0.55 * depth));
    const x0 = (w - spanW) / 2, yBase = horizonY + depth * terrainH;
    const ampScale = h * (0.09 + 0.21 * depth);
    const sp = voicePalette(sl.warmth, sl.edge, sl.space);
    const pts = sl.pts, M = pts.length;
    g.beginPath();
    g.moveTo(x0, yBase);
    for (let i = 0; i < M; i++) {
      const px = x0 + (i / (M - 1)) * spanW;
      const py = yBase - pts[i] * ampScale;
      if (i === 0) g.lineTo(px, py);
      else {
        const px0 = x0 + ((i - 1) / (M - 1)) * spanW, py0 = yBase - pts[i - 1] * ampScale;
        g.quadraticCurveTo(px0, py0, (px0 + px) / 2, (py0 + py) / 2);
      }
    }
    g.lineTo(x0 + spanW, yBase);
    g.lineTo(x0 + spanW, yBase + 42);
    g.lineTo(x0, yBase + 42);
    g.closePath();
    // Opaque deep atmospheric body occludes strata behind it like physical relief
    const bodyCol = lerpRgb(pal.bgRgb, sp.scrRgb, 0.25 + depth * 0.35);
    g.fillStyle = rgbStr(bodyCol, 0.88);
    g.fill();
    // Crisp luminous ridge crest colored by that slice's true acoustic warmth/edge
    g.beginPath();
    for (let i = 0; i < M; i++) {
      const px = x0 + (i / (M - 1)) * spanW;
      const py = yBase - pts[i] * ampScale;
      if (i === 0) g.moveTo(px, py);
      else {
        const px0 = x0 + ((i - 1) / (M - 1)) * spanW, py0 = yBase - pts[i - 1] * ampScale;
        g.quadraticCurveTo(px0, py0, (px0 + px) / 2, (py0 + py) / 2);
      }
    }
    const nearFront = s >= nS - 2;
    const hitBoost = nearFront && sl.hit > 0.12 ? sl.hit : 0;
    const baseCrest = perfFilterOn && s >= nS - 3 ? [245, 166, 35] : lerpRgb(sp.mainRgb, sp.hiRgb, Math.min(1, sl.hit * 0.72 + sl.bright * 0.35));
    const crestRgb = hitBoost ? lerpRgb(baseCrest, [255, 251, 242], Math.min(0.7, hitBoost * 0.75)) : baseCrest;
    const crestAlpha = playing ? Math.min(1, 0.14 + depth * 0.82 + hitBoost * 0.15) : (0.06 + depth * 0.16);
    g.strokeStyle = rgbStr(crestRgb, crestAlpha);
    g.lineWidth = (0.9 + depth * (sl.hit > 0.2 ? 2.1 : 1.25)) + hitBoost * 0.9;
    g.stroke();
  }

  // 5. Eight Living Pad Horizon Monoliths + Vertical Hit Meridians + Family Lineage Arches
  const baseH = h * 0.88, padW = (w - 44) / 8;
  const centers = [];
  for (let i = 0; i < 8; i++) {
    const p = S.pads[i], cx = 22 + i * padW + padW / 2;
    centers.push([cx, baseH]);
    if (!p) continue;
    const sil = silhouette(p); if (!sil) continue;
    const ppal = padFamilyColor(p), active = snap?.hits?.includes(i) || (snap?.padPos?.[i] != null);
    const sw = padW * 0.76, sh = h * (active ? 0.2 : 0.105);
    if (active) {
      // Vertical architectural meridian beam linking pad hit into the terrain
      const beam = g.createLinearGradient(0, horizonY, 0, baseH);
      beam.addColorStop(0, 'transparent');
      beam.addColorStop(0.65, ppal.glow);
      beam.addColorStop(1, ppal.hi);
      g.strokeStyle = beam; g.globalAlpha = 0.55; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(cx, horizonY); g.lineTo(cx, baseH - sh * 0.35); g.stroke();
      g.globalAlpha = 1;
      const gr = g.createRadialGradient(cx, baseH, 3, cx, baseH, padW * 0.55);
      gr.addColorStop(0, ppal.glow); gr.addColorStop(1, 'transparent');
      g.fillStyle = gr; g.fillRect(cx - padW * 0.55, baseH - h * 0.16, padW * 1.1, h * 0.26);
    }
    g.fillStyle = active ? COL.ink : ppal.hi;
    g.globalAlpha = active ? 0.95 : (playing ? 0.52 : 0.32);
    traceSilhouette(g, sil, p.rev, cx - sw / 2, baseH, sw, sh);
    g.globalAlpha = 1;
    g.fillStyle = active ? COL.time : tint(COL.ink, 53);
    g.font = `700 11px ${COL.fontUI}`; g.textAlign = 'center';
    g.fillText(p.name, cx, h - 9);
  }
  g.textAlign = 'left';
  for (let i = 0; i < 8; i++) {
    const p = S.pads[i]; if (!p) continue;
    for (const pa of padParentAids(p)) {
      const pi = S.pads.findIndex(q => q && aidOf(q) === pa);
      if (pi < 0 || pi === i) continue;
      const [x1, y1] = centers[pi], [x2, y2] = centers[i], active = snap?.hits?.includes(i) || snap?.hits?.includes(pi);
      g.beginPath(); g.moveTo(x1, y1 - 10); g.quadraticCurveTo((x1 + x2) / 2, Math.min(y1, y2) - 52 - Math.abs(x2 - x1) * 0.13, x2, y2 - 10);
      g.strokeStyle = active ? COL.time : padFamilyColor(p).hi;
      g.globalAlpha = active ? 0.92 : (playing ? 0.36 : 0.18); g.lineWidth = active ? 2.4 : 1.3; g.stroke();
      g.globalAlpha = 1;
    }
  }
  drawPerfXY();
}

/* ---------- Generated 1080×1080 Graphic-Score Album Cover PNG ---------- */
const GENERIC_PARTS = new Set(['Intro', 'Build', 'Main', 'Break', 'Return', 'Double', 'Outro', 'Ending']);
function coverMeta() {
  const tot = Math.max(1, bars()), secs = Math.round(tot * 240 / S.bpm), dur = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const usedRows = [];
  const playedScales = new Set();
  for (let r = 0; r < 8; r++) {
    const p = S.pads[r]; if (!p) continue;
    const audible = S.song.some(b => (S.pats[b.pat]?.[r] || 0) && !(b.mute >> r & 1));
    if (!audible) continue;
    usedRows.push(r);
    if (p.patch && SongEngine.follows(p)) playedScales.add(p.patch.p.scale || 0);
  }
  const scale = playedScales.size === 1 ? SCALE_NAMES[[...playedScales][0]] : '';
  const customNames = S.song.map(b => (b.name || '').trim()).filter(n => n && !GENERIC_PARTS.has(n) && !/^Part \d+$/i.test(n));
  const title = S.title || (customNames.length ? customNames.slice(0, 2).join(' — ') : (scale ? `Patch to Song · ${scale}` : 'Patch to Song'));
  const livingCount = usedRows.filter(r => S.pads[r]?.recipe).length;
  const parts = [`${S.bpm} BPM`, ...(scale ? [scale] : []), `${tot} bars (${dur})`, `${livingCount} living ${livingCount === 1 ? 'sound' : 'sounds'}`];
  return { tot, usedRows: usedRows.length ? usedRows : [0, 1, 2, 3, 4, 5, 6, 7], scale, title, footer: parts.join('  ·  ') };
}
function exportCoverArt() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1080;
  const g = cv.getContext('2d');
  // Derive cover palette strictly from the song's audible pads so identical songs produce identical artwork
  const songPhys = audiblePadPhysics(null, true);
  const pal = voicePalette(songPhys.warmth, songPhys.edge, songPhys.space);
  const meta = coverMeta();
  if (mareyMod?.drawRailwayScoreCover) {
    mareyMod.drawRailwayScoreCover(g, {
      size: 1080, song: S.song, pats: S.pats, acc: S.acc, pads: S.pads, bpm: S.bpm,
      meta, pal, col: COL, silhouettes: S.pads.map(p => p ? silhouette(p) : null), evalMove: SongEngine.move,
    });
  } else drawFallbackCover(g, meta, pal, songPhys);
  cv.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'patch-to-song-cover.png'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    note('Saved 1080×1080 album cover art as patch-to-song-cover.png.');
  }, 'image/png');
}

function drawFallbackCover(g, meta, pal, songPhys) {
  const bg = g.createRadialGradient(540, 420, 40, 540, 540, 760);
  bg.addColorStop(0, rgbStr(lerpRgb(pal.scrRgb, pal.mainRgb, 0.22)));
  bg.addColorStop(0.55, pal.bg);
  bg.addColorStop(1, rgbStr(lerpRgb(pal.bgRgb, [6, 5, 10], 0.55)));
  g.fillStyle = bg; g.fillRect(0, 0, 1080, 1080);
  // Subtle architectural topographic contour lines behind the graphic score
  for (let r = 0; r < 6; r++) {
    const y0 = 260 + r * 92;
    g.beginPath();
    for (let x = 36; x <= 1044; x += 24) {
      const u = (x - 36) / 1008;
      const dy = Math.sin(u * Math.PI * (2 + r * 0.4) + songPhys.warmth * 4) * (12 + songPhys.edge * 18) * Math.sin(u * Math.PI);
      x === 36 ? g.moveTo(x, y0 + dy) : g.lineTo(x, y0 + dy);
    }
    g.strokeStyle = rgbStr(pal.hiRgb, 0.07); g.lineWidth = 1.5; g.stroke();
  }
  g.strokeStyle = tint(COL.ink, 14); g.lineWidth = 3; g.strokeRect(36, 36, 1008, 1008);
  // Render entire song arrangement as sweeping luminous graphic score (vertically centering active lanes!)
  const { tot, usedRows } = meta;
  const padX = 76, fullW = 928, topY = 140, scoreH = 608;
  const laneH = Math.min(112, Math.floor((scoreH - 24) / Math.max(3, usedRows.length)));
  const laneTop = topY + Math.floor((scoreH - laneH * usedRows.length) / 2);
  let curX = padX;
  S.song.forEach((b, bi) => {
    const bw = (b.bars / tot) * fullW;
    // Part backdrop & subtle divider
    g.fillStyle = bi % 2 ? tint(COL.ink, 2.5) : tint(COL.ink, 4.5);
    g.fillRect(curX, topY, bw - 4, scoreH);
    g.fillStyle = tint(COL.ink, 53); g.font = `700 18px ${COL.fontUI}`;
    g.fillText(b.name.toUpperCase(), curX + 8, topY - 14);
    const barW = bw / Math.max(1, b.bars), stepW = barW / 16, barSec = 240 / S.bpm;
    const sw = Math.max(0, Math.min(100, S.swing || 0)) / 100 / 3;
    usedRows.forEach((r, rowIdx) => {
      const p = S.pads[r], steps = S.pats[b.pat]?.[r] || 0, accs = S.acc[b.pat]?.[r] || 0;
      if (!p || !steps || (b.mute >> r & 1)) return;
      const sil = silhouette(p); if (!sil) return;
      const ppal = padFamilyColor(p);
      const yOff = (b.tr || 0) * -2.2, cy = laneTop + rowIdx * laneH + laneH / 2 + yOff;
      for (let k = 0; k < b.bars * 16; k++) {
        if (!(steps >> (k % 16) & 1)) continue;
        const hx = curX + (k + (k & 1 ? sw : 0)) * stepW;
        const isAcc = !!(accs >> (k % 16) & 1);
        const hw = Math.max(8, Math.min(bw - (hx - curX), sil.sec / barSec * barW));
        const hh = laneH * (isAcc ? 0.88 : 0.62);
        g.fillStyle = ppal.fill; traceSilhouette(g, sil, p.rev, hx, cy, hw, hh);
        g.fillStyle = ppal.hi; g.globalAlpha = 0.78; traceSilhouette(g, sil, p.rev, hx, cy, hw, hh * 0.48); g.globalAlpha = 1;
        if (isAcc) { g.fillStyle = COL.time; g.fillRect(hx, cy - hh / 2, 3, hh); }
      }
    });
    if (b.mv) {
      g.beginPath();
      for (let k = 0; k < 17; k++) {
        const mx = curX + k / 16 * (bw - 4), my = topY + scoreH - 6 - SongEngine.move(b.mv, k / 16) * (scoreH - 36);
        k ? g.lineTo(mx, my) : g.moveTo(mx, my);
      }
      g.strokeStyle = b.mv[0] === 'v' ? COL.time : COL.mod; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke();
    }
    curX += bw;
  });
  // Family lineage arcs across the lower horizon
  const fams = [];
  for (let i = 0; i < 8; i++) {
    const p = S.pads[i]; if (!p) continue;
    for (const pa of padParentAids(p)) {
      const pi = S.pads.findIndex(q => q && aidOf(q) === pa);
      if (pi >= 0 && pi !== i) fams.push([pi, i, padFamilyColor(p).hi]);
    }
  }
  for (const [a, b, col] of fams) {
    const x1 = padX + (a + 0.5) / 8 * fullW, x2 = padX + (b + 0.5) / 8 * fullW, y = 832;
    g.beginPath(); g.moveTo(x1, y); g.quadraticCurveTo((x1 + x2) / 2, y - 90 - Math.abs(x2 - x1) * 0.16, x2, y);
    g.strokeStyle = col; g.lineWidth = 4; g.globalAlpha = 0.85; g.stroke(); g.globalAlpha = 1;
  }
  // Editorial typographic footer
  g.fillStyle = COL.ink; g.font = `700 54px ${COL.fontUI}`;
  g.fillText(meta.title, padX, 924);
  g.fillStyle = COL.hair; g.font = `600 24px ${COL.fontUI}`;
  g.fillText(meta.footer, padX, 968);
  g.fillStyle = COL.time; g.font = `700 18px ${COL.fontUI}`;
  g.fillText('PATCH TO SONG · LIVING INSTRUMENT SCORE', padX, 1006);
}

const isCtl = i => i < 4 || i === 8;
let stageCh = null, stageSeen = 0, lastStagePush = 0;
const STAGE_WAVES = ['Sine', 'Tri', 'Saw', 'Square', 'Noise', 'Pad', 'FM'];
const STAGE_FILT = ['Lowpass', 'Bandpass', 'Highpass'];
const STAGE_FX = ['Echo', 'Room', 'Grit'];
function stageSnapshot() {
  const p = S.patch.p, tempSet = new Set([...taps.values()].map(t => t.c));
  if (wildCable) tempSet.add(wildCable.c);
  const allCables = [...new Set([...S.patch.cables, ...tempSet])];
  const cables = allCables.map(c => {
    const [o, i] = c.split('>'), role = modOf(o)?.role === 'time' ? 'time' : modOf(o)?.role === 'modu' ? 'mod' : 'sound';
    return { id: c, from: o, to: i, label: `${portName(o)} → ${portName(i)}`, role, temp: tempSet.has(c), muted: mutedCable === c };
  });
  const macAct = [];
  const remFill = !!performSurface?.remote?.state?.().fill;
  if (ui.playing && !remFill && $('deskFill')?.getAttribute('aria-pressed') === 'true') macAct.push({ kind: 'fill', label: 'Fill' });
  const mixVal = $('deskMixVal')?.textContent || '';
  if (activeCabLever === 'brake') macAct.push({ kind: 'mix', label: 'Air-Brake · ' + mixReadout(cabPresets.brake) });
  else if (activeCabLever === 'wash') macAct.push({ kind: 'mix', label: 'Steam Wash · ' + mixReadout(cabPresets.wash) });
  else if (mixVal && mixVal !== 'Bypassed') macAct.push({ kind: 'mix', label: 'Live Mix · ' + mixVal });
  if (held.size) macAct.push({ kind: 'key', label: noteName([...held].at(-1)) });
  const remAct = [];
  if (remoteLeadKey != null) remAct.push({ kind: 'key', label: noteName(remoteLeadKey) });
  if (remoteSynth) remAct.push({ kind: 'synth', label: 'Synth XY' });
  if (remotePadFx) remAct.push({ kind: 'fx', label: 'Pad FX · ' + (PAD_FX_META[(S.fx || defaultPadFx()).type]?.name || 'FX') });
  if (performSurface?.remote?.state?.().fill) remAct.push({ kind: 'fill', label: 'Fill' });
  const peerOnline = (!!remoteHost && document.querySelectorAll('#remoteBar .rm-slot-on').length > 0) || remAct.length > 0;
  const remSlots = remoteHost?.stageStatus?.();
  const players = remSlots
    ? [
        { id: 'mac', name: 'Mac Host', role: 'Desk', online: true, active: macAct },
        ...remSlots.map(s => ({ id: 'p' + (s.slot + 1), name: 'Player ' + (s.slot + 1), role: s.online ? 'Remote' : 'Offline', online: !!s.online, active: s.active || [] })),
      ]
    : [
        { id: 'mac', name: 'Mac Host', role: 'Desk', online: true, active: macAct },
        { id: 'p1', name: 'Companion', role: 'Remote', online: remAct.length > 0, active: remAct },
      ];
  return {
    playing: !!(ui.playing && ui.snap?.playing),
    mode: ui.mode,
    bpm: S.bpm,
    scaleName: SCALE_NAMES[p.scale || 0] || 'Minor',
    current: ui.playPat,
    editPat: ui.editPat,
    queued: ui.queued ?? null,
    step: ui.snap?.playing ? (ui.snap.step % 16) : -1,
    fill: $('deskFill')?.getAttribute('aria-pressed') === 'true' || !!performSurface?.remote?.state?.().fill,
    preset: ui.presetInfo?.name || 'Custom patch',
    fxActive: fxPatched(),
    fxType: PAD_FX_META[(S.fx || defaultPadFx()).type]?.name || 'FX',
    tags: [STAGE_WAVES[p.oscWave || 0] || 'Saw', STAGE_FILT[p.filtMode || 0] || 'Lowpass', fxPatched() ? STAGE_FX[p.fxMode || 0] : 'Dry'],
    cables,
    music: musicFeed(),
    trace: activeTrace ? { root: activeTrace.root, modules: activeTrace.modules, cables: activeTrace.cables, summary: activeTrace.summary } : null,
    players,
  };
}
function pushStage(force = false) {
  if (!stageCh) return;
  const now = performance.now();
  if (!force && (!stageSeen || now - stageSeen > 60000 || now - lastStagePush < 65)) return;
  lastStagePush = now;
  try { stageCh.postMessage({ type: 'stage-state', state: stageSnapshot() }); } catch (_) {}
}
if (typeof BroadcastChannel !== 'undefined') {
  stageCh = new BroadcastChannel('patch-to-song-stage');
  stageCh.onmessage = e => { if (e.data?.type === 'stage-hello') { stageSeen = performance.now(); pushStage(true); } };
}
if ($('stageViewBtn')) $('stageViewBtn').onclick = () => { closeMenu(); window.open('stage.html', 'p2s-stage', 'popup,width=1280,height=720'); stageSeen = performance.now(); pushStage(true); };

/* ---------- Pattern Wander (continuous, downbeat-safe, 0-Undo preview until Keep) ---------- */
const WANDER_PROTECT = (1 << 0) | (1 << 8); // keep beat 1 and beat 3 anchored
function applyWander(amt) {
  if (!wander) return;
  wander.amt = Math.max(0, Math.min(1, amt));
  const pat = wander.pat, [bPats, bAcc, bFxs] = wander.base;
  const nextP = [...bPats], nextA = [...bAcc], nextF = [...bFxs], touched = new Set();
  let st = (wander.seed * 1664525 + 1013904223) >>> 0;
  const rnd = () => ((st = (Math.imul(st, 1664525) + 1013904223) >>> 0) / 4294967296);
  const shiftBudget = Math.round(Math.min(1, wander.amt / 0.4) * 5);
  const flipBudget = wander.amt > 0.4 ? Math.round(((wander.amt - 0.4) / 0.6) * 6) : 0;
  const activeRows = [];
  for (let r = 0; r < 8; r++) if (S.pads[r] && nextP[r]) activeRows.push(r);
  // Stage 1 (0..0.4): shift unprotected hits by ±1 step while carrying accent and FX marks
  for (let k = 0; k < shiftBudget && activeRows.length; k++) {
    const r = activeRows[Math.floor(rnd() * activeRows.length)];
    const mov = [];
    for (let s = 0; s < 16; s++) if ((nextP[r] >> s & 1) && !(WANDER_PROTECT >> s & 1)) mov.push(s);
    if (!mov.length) continue;
    const from = mov[Math.floor(rnd() * mov.length)];
    const dir = rnd() < 0.5 ? -1 : 1;
    const to = (from + dir + 16) % 16;
    if ((WANDER_PROTECT >> to & 1) || (nextP[r] >> to & 1)) continue;
    const bitA = nextA[r] >> from & 1, bitF = nextF[r] >> from & 1;
    nextP[r] = (nextP[r] & ~(1 << from)) | (1 << to);
    nextA[r] = (nextA[r] & ~(1 << from)) | (bitA << to);
    nextF[r] = (nextF[r] & ~(1 << from)) | (bitF << to);
    touched.add(r + ':' + from); touched.add(r + ':' + to);
  }
  // Stage 2 (0.4..1): add/remove unprotected hits, never emptying a non-empty row
  for (let k = 0; k < flipBudget && activeRows.length; k++) {
    const r = activeRows[Math.floor(rnd() * activeRows.length)];
    const s = Math.floor(rnd() * 16);
    if (WANDER_PROTECT >> s & 1) continue;
    const on = !!(nextP[r] >> s & 1);
    const count = nextP[r].toString(2).replace(/0/g, '').length;
    if (on && count <= 1) continue;
    nextP[r] ^= 1 << s;
    if (on) { nextA[r] &= ~(1 << s); nextF[r] &= ~(1 << s); }
    touched.add(r + ':' + s);
  }
  S.pats[pat] = nextP; S.acc[pat] = nextA; S.fxSteps[pat] = nextF;
  wander.touched = touched;
  sync('all'); drawPattern(); syncWanderUI();
}
function syncWanderUI() {
  const b = $('wanderBtn'), bar = $('wanderBar'), inp = $('wanderAmt'), out = $('wanderO');
  if (!b || !bar) return;
  const hidden = !!(ui.sharedSnap || ui.ch);
  b.hidden = hidden;
  const on = !!wander && !hidden;
  b.setAttribute('aria-pressed', String(on));
  bar.hidden = !on;
  if (on && inp && out) {
    const pctVal = Math.round(wander.amt * 100);
    inp.value = String(pctVal);
    out.textContent = pctVal + '%';
  }
}
function openWander() {
  if (ui.sharedSnap || ui.ch) return;
  if (wander) { cancelWander(false, true); return; }
  const pat = ui.editPat;
  wander = { pat, amt: 0.35, seed: wanderSeed++, base: [[...S.pats[pat]], [...S.acc[pat]], [...S.fxSteps[pat]]], touched: new Set() };
  applyWander(0.35);
  say('Wandering pattern. Drag the slider, then Keep or Go back.');
}
function keepWander() {
  if (!wander) return;
  wander = null;
  commit(); drawPattern(); song(); syncWanderUI();
  say('Kept wandered pattern.');
}
function cancelWander(quiet = false, announce = false) {
  if (!wander) { syncWanderUI(); return; }
  const { pat, base: [bPats, bAcc, bFxs] } = wander;
  wander = null;
  S.pats[pat] = bPats; S.acc[pat] = bAcc; S.fxSteps[pat] = bFxs;
  if (!quiet) { sync('all'); drawPattern(); }
  syncWanderUI();
  if (announce) say('Restored original pattern.');
}
if ($('wanderBtn')) $('wanderBtn').onclick = openWander;
if ($('wanderAmt')) $('wanderAmt').oninput = e => applyWander(+e.target.value / 100);
if ($('wanderSeedBtn')) $('wanderSeedBtn').onclick = () => { if (!wander) return; wander.seed = wanderSeed++; applyWander(wander.amt); say('Tried another wander variation.'); };
if ($('wanderKeep')) $('wanderKeep').onclick = keepWander;
if ($('wanderBack')) $('wanderBack').onclick = () => cancelWander(false, true);

function refreshThemeTokens() {
  COL = readThemeTokens();
  ui.dirty = 1;
  wires.lastSig = '';
  wires();
  drawFamilyCords();
  drawLiveTape(ui.snap);
  drawTape();
  drawWave();
  if (redraw) showRibbon(S.pads[ui.pad]);
  drawSong();
  drawDeskXY();
  drawPerfXY();
  if (sl) drawSlicer();
  for (const [i, c] of padCanvases) drawPadWave(c, S.pads[i], ui.snap?.padPos?.[i] ?? null);
}
/* ---------- Drum Maker: a map of drums you can play, blend and catch. The voices are in drum-voices.js.
   A made drum is only eight numbers and a seed (pad.hit), so files and song links can rebuild it exactly. ---------- */
const DRUM_KEYS = [
  ['Tune', 'Low to high'], ['Drop', 'How far the pitch falls at the start'], ['Ring', 'Short to long'], ['Air', 'Tone to noise'],
  ['Bright', 'Dark to bright'], ['Metal', 'Skin to struck metal'], ['Flam', 'One strike to a quick run of them'], ['Dirt', 'Clean to crunchy'],
];
// Where each drum sits, 0-100 across and down. Low sounds are on the left, long ones toward the ends of a line.
const DRUM_MAP = {
  deep: [7, 17], kick: [21.4, 17], lotom: [35.7, 17], hitom: [50, 17], snare: [64.3, 17], clap: [78.6, 17], rim: [93, 17],
  bell: [16, 47], anvil: [35, 47], cowbell: [54, 47], clack: [73, 47],
  steam: [12, 77], crash: [28, 77], openhat: [44, 77], hat: [60, 77], shaker: [76, 77],
};
const DRUM_LINES = [
  ['skins', 'M7 17H93'],
  ['metal', 'M16 47H73L93 17'],
  ['noise', 'M12 77H76L78.6 69V17'],
];
const DRUM_KIT_ORDER = ['kick', 'snare', 'hat', 'clap', 'openhat', 'lotom', 'cowbell', 'rim', 'shaker', 'hitom', 'crash', 'clack', 'anvil', 'bell', 'steam', 'deep'];
const drumVoice = id => DrumVoices.VOICES.find(v => v.id === id);

let dm = null; // the drum on the bench: { p, seed, near, name, pad, hist }
const dmStrikes = new Map(); // one finger, one drum
const dmSame = (a, b) => a.p.join() === b.p.join() && a.seed === b.seed;

// The nearest stations share the sound. Weights reach zero at the edge of the group, so nothing jumps as you drag.
function drumBlend(x, y) {
  const by = Object.entries(DRUM_MAP).map(([id, [a, b]]) => ({ id, d: Math.hypot(x - a, (y - b) * .45) })).sort((a, b) => a.d - b.d);
  if (by[0].d < 1.6) return { near: by[0].id, name: drumVoice(by[0].id).name, p: [...drumVoice(by[0].id).p] };
  const edge = by[3].d, p = Array(8).fill(0); let sum = 0;
  for (const s of by.slice(0, 3)) { const w = ((edge - s.d) / (edge * s.d)) ** 2; sum += w; drumVoice(s.id).p.forEach((v, i) => { p[i] += v * w; }); }
  const names = by.slice(0, 2).map(s => drumVoice(s.id).name.split(' ').at(-1));
  names[1] = names[1].toLowerCase();
  return { near: by[0].id, name: names.join(' ').slice(0, 16), p: DrumVoices.clean(p.map(v => v / sum)) };
}
const drumAudio = (p, seed) => ({ d: DrumVoices.render(p, { sr: 44100, seed }), sr: 44100 });
async function strikeDrum(slot = 0) {
  const { d, sr } = drumAudio(dm.p, dm.seed);
  dm.d = d; dm.sr = sr; drawDrumWave();
  await audio();
  send({ t: 'strike', slot, d, sr, gain: .9 });
}
function drumPad(p, seed, name) {
  const id = newId(); smp[id] = drumAudio(p, seed);
  const made = pad(name, id, null);
  made.hit = { v: DrumVoices.VERSION, p: DrumVoices.clean(p), seed };
  return made;
}
const freeName = base => { const used = S.pads.map(p => p?.name); let n = base, k = 2; while (used.includes(n)) n = base.slice(0, 13) + ' ' + k++; return n; };

/* ---------- changing the drum ---------- */
function keepDrum() { // remember where we were before a new idea replaces it
  const now = { p: [...dm.p], seed: dm.seed, near: dm.near, name: dm.name, x: dm.x, y: dm.y };
  if (!dm.hist.length || !dmSame(dm.hist.at(-1), now)) dm.hist.push(now);
  if (dm.hist.length > 40) dm.hist.shift();
}
function setDrum(next) { Object.assign(dm, next); renderDrumMaker(); }
function pickDrum(id, slot) { const v = drumVoice(id), [x, y] = DRUM_MAP[id]; setDrum({ p: [...v.p], seed: 1, near: id, name: v.name, x, y }); strikeDrum(slot); say(v.name); }
function surpriseDrum() {
  keepDrum();
  const seed = 1 + Math.floor(Math.random() * 1e6);
  setDrum({ p: DrumVoices.vary(dm.p, seed, .28), seed }); strikeDrum(); say('A variation of ' + dm.name);
}
function backDrum() { const was = dm.hist.pop(); if (!was) return; setDrum(was); strikeDrum(); }

/* ---------- catching ---------- */
function drumLanded(i, text) {
  ui.pad = i; sync('all'); commit(); pads(); edit(); pattern(); song(); renderDrumMaker(); say(text);
  const b = $('pad' + i); if (b && !calm) { b.classList.add('caught'); setTimeout(() => b.classList.remove('caught'), 460); }
}
function catchDrum() {
  if (ui.placing) return;
  let i = target();
  if (i < 0) { note('All eight pads are full. Clear one, or select a made drum and update it.'); return; }
  S.pads[i] = drumPad(dm.p, dm.seed, freeName(dm.name));
  drumLanded(i, `Caught ${S.pads[i].name} on pad ${i + 1}.`);
}
function updateDrum() { // put the reworked drum back on the pad it came from, keeping its place in the song
  const i = dm.pad, was = S.pads[i]; if (!was?.hit) return;
  const made = drumPad(dm.p, dm.seed, was.name);
  for (const k of ['gain', 'send', 'semi', 'rev', 'start', 'end', 'frozen']) if (was[k] != null) made[k] = was[k];
  made.aid = aidOf(was); // sounds bred from this drum still know their parent
  S.pads[i] = made;
  drumLanded(i, `Updated ${made.name} on pad ${i + 1}.`);
}
function fillDrumKit() { // the rest of a kit, leaning the same way as the drum on the bench
  const base = drumVoice(dm.near).p, lean = dm.p.map((v, i) => (v - base[i]) * .6);
  const have = new Set(S.pads.map(p => p?.name.replace(/ \d+$/, ''))); have.add('Kick').add('Snare').add('Closed hat');
  const order = DRUM_KIT_ORDER.map(drumVoice).filter(v => !have.has(v.name)); let n = 0, first = -1;
  S.pads.forEach((p, i) => {
    if (p || !order.length) return;
    const v = order.shift(); S.pads[i] = drumPad(DrumVoices.clean(v.p.map((x, k) => x + lean[k])), dm.seed, v.name);
    if (first < 0) first = i; n++;
  });
  if (!n) { note('There are no empty pads to fill.'); return; }
  drumLanded(first, `Added ${n} drums. Undo removes them.`);
  note(`Added ${n} ${n === 1 ? 'drum' : 'drums'}. Give them steps in Pattern, or play them with keys 1 to 8.`);
}

/* ---------- drawing ---------- */
function drawDrumWave() {
  const c = $('dmWave'); if (!c?.clientWidth) return;
  const [g, w, h] = fit(c), d = dm.d;
  g.fillStyle = COL.grid; g.fillRect(0, h / 2, w, 1);
  if (!d || ui.ear) return;
  const span = 44100 * 1.6; g.fillStyle = COL.sound; // one fixed time scale, so a long drum looks long
  for (let x = 0; x < w; x += 3) {
    const a = Math.floor(x / w * span), b = Math.floor((x + 3) / w * span); if (a >= d.length) break;
    let m = 0; for (let i = a; i < b; i += 2) m = Math.max(m, Math.abs(d[i] || 0));
    const y = Math.max(.5, m * h * .5); g.fillRect(x, h / 2 - y, 2, y * 2);
  }
}
function renderDrumMaker() {
  if (!dm || $('drumBay').hidden) return;
  $('dmName').textContent = dm.name;
  $('dmPuck').style.left = dm.x + '%'; $('dmPuck').style.top = dm.y + '%';
  document.querySelectorAll('#dmMap .dmStop').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === dm.near && Math.hypot(dm.x - DRUM_MAP[b.dataset.v][0], dm.y - DRUM_MAP[b.dataset.v][1]) < .1));
  dm.p.forEach((v, i) => {
    const r = $('dmK' + i), box = r.closest('.num'); if (box.dataset.dragging) return;
    r.value = Math.round(v * 1000); r.setAttribute('aria-valuetext', pct(v)); box.querySelector('output').textContent = pct(v); box.classList.toggle('hot', v > 0);
  });
  const t = target(), mine = S.pads[dm.pad]?.hit;
  $('dmCatch').textContent = t < 0 ? 'Pads are full' : `Drum → Pad ${t + 1}`; $('dmCatch').disabled = t < 0;
  $('dmUpdate').hidden = !mine; if (mine) { $('dmUpdate').textContent = `Update Pad ${dm.pad + 1}`; $('dmUpdate').disabled = dmSame(mine, dm); }
  $('dmKit').disabled = !S.pads.includes(null);
  $('dmBack').disabled = !dm.hist.length;
}

/* ---------- opening and closing ---------- */
function loadDrumPad(i) { // work on a drum that is already on a pad
  const h = S.pads[i]?.hit; if (!h) return;
  const near = DrumVoices.VOICES.map(v => [v.id, Math.hypot(...v.p.map((x, k) => x - h.p[k]))]).sort((a, b) => a[1] - b[1])[0][0];
  setDrum({ p: [...h.p], seed: h.seed, near, name: S.pads[i].name.replace(/ \d+$/, ''), pad: i, x: DRUM_MAP[near][0], y: DRUM_MAP[near][1] });
  dm.d = smp[S.pads[i].sid]?.d; drawDrumWave();
}
function fitDrumBay() { $('drumBay').style.maxHeight = matchMedia('(max-height:480px)').matches ? '' : Math.max(120, $('deckWrap').getBoundingClientRect().top - 8) + 'px'; }
function openDrumMaker() {
  if (!$('drumBay').hidden) { closeDrumMaker(true); return; }
  closeRewind(); closeSlicer(); closeFxBay(); stopProbe(); note();
  if (!dm) { const v = drumVoice('kick'); dm = { p: [...v.p], seed: 1, near: 'kick', name: v.name, x: DRUM_MAP.kick[0], y: DRUM_MAP.kick[1], pad: -1, hist: [] }; dm.d = drumAudio(dm.p, 1).d; }
  $('drumBay').hidden = false; $('drumBtn').setAttribute('aria-expanded', 'true');
  dm.pad = -1; if (S.pads[ui.pad]?.hit) loadDrumPad(ui.pad); else renderDrumMaker();
  fitDrumBay(); drawDrumWave(); $('dmTitle').focus({ preventScroll: true });
}
function closeDrumMaker(refocus) {
  if ($('drumBay').hidden) return;
  dmStrikes.clear(); $('drumBay').hidden = true; $('drumBtn').setAttribute('aria-expanded', 'false');
  if (refocus === true) $('drumBtn').focus({ preventScroll: true });
}
const drumMakerOpen = () => !$('drumBay').hidden;

/* ---------- wiring ---------- */
(() => {
  const map = $('dmMap'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  for (const [cls, d] of DRUM_LINES) { const l = document.createElementNS('http://www.w3.org/2000/svg', 'path'); l.setAttribute('d', d); l.setAttribute('class', cls); svg.append(l); }
  map.append(svg, el('i', { id: 'dmPuck' }));
  map.lastChild.setAttribute('aria-hidden', 'true');
  for (const v of DrumVoices.VOICES) {
    const b = el('button', { type: 'button', className: 'dmStop' }, el('i'), el('span', { textContent: v.name }));
    b.dataset.v = v.id; b.style.left = DRUM_MAP[v.id][0] + '%'; b.style.top = DRUM_MAP[v.id][1] + '%';
    b.onclick = e => { if (e.detail === 0) { keepDrum(); pickDrum(v.id); } }; // fingers and mice are handled by the map
    map.append(b);
  }
  const at = e => { const r = map.getBoundingClientRect(); return [Math.max(0, Math.min(100, (e.clientX - r.x) / r.width * 100)), Math.max(0, Math.min(100, (e.clientY - r.y) / r.height * 100))]; };
  const slot = () => { for (let i = 0; i < 6; i++) if (![...dmStrikes.values()].some(s => s.slot === i)) return i; return 0; };
  map.onpointerdown = e => {
    if (e.button > 0) return;
    e.preventDefault(); map.setPointerCapture(e.pointerId); keepDrum();
    const s = { slot: slot(), x: e.clientX, y: e.clientY, last: performance.now() }; dmStrikes.set(e.pointerId, s);
    const stop = e.target.closest?.('.dmStop');
    if (stop) pickDrum(stop.dataset.v, s.slot); else { const [x, y] = at(e); setDrum({ ...drumBlend(x, y), seed: 1, x, y }); strikeDrum(s.slot); }
  };
  map.onpointermove = e => { // a moving finger keeps striking, so the change can be heard
    const s = dmStrikes.get(e.pointerId); if (!s) return;
    if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < 9 || performance.now() - s.last < 110) return;
    Object.assign(s, { x: e.clientX, y: e.clientY, last: performance.now() });
    const [x, y] = at(e); setDrum({ ...drumBlend(x, y), seed: 1, x, y }); strikeDrum(s.slot);
  };
  map.onpointerup = map.onpointercancel = map.onlostpointercapture = e => dmStrikes.delete(e.pointerId);
  DRUM_KEYS.forEach(([label, why], i) => {
    let last = 0, held = false;
    const box = makeFxNum('dmK' + i, label, .5, 10, pct, v => {
      if (!held) { keepDrum(); held = true; }
      dm.p[i] = Math.round(v * 1000) / 1000;
      if (performance.now() - last > 140) { last = performance.now(); strikeDrum(); }
    }, () => { held = false; strikeDrum(); renderDrumMaker(); });
    box.title = why; $('dmKnobs').append(box);
  });
  $('dmHit').onpointerdown = e => { if (e.button > 0) return; e.preventDefault(); strikeDrum(); };
  $('dmHit').onclick = e => { if (e.detail === 0) strikeDrum(); };
  $('dmNew').onclick = surpriseDrum; $('dmBack').onclick = backDrum;
  $('dmCatch').onclick = catchDrum; $('dmUpdate').onclick = updateDrum; $('dmKit').onclick = fillDrumKit;
  $('dmClose').onclick = () => closeDrumMaker(true); $('drumBtn').onclick = openDrumMaker;
  new ResizeObserver(() => { if (drumMakerOpen()) { fitDrumBay(); drawDrumWave(); } }).observe($('deckWrap'));
})();

window.app = { get S() { return S; }, get past30() { return past30; }, tapeLog, ui, vis, smp, variants, tune, renderSong, encodeSongPayload, decodeSongUrl, startDare, stopDare, keepBothFromDare, coverMeta, exportCoverArt, PRESETS, PRESET_GROUPS, PRESET_META, DRUM_KITS, PAD_FX_META, musicFeed, soundFeed, switchDrumKit, editDrumPad, dispatchFxAction, openFxBay, closeFxBay, refreshThemeTokens, traceModule };
const ro = new ResizeObserver(() => { ui.dirty = 1; wires(); drawWave(); drawLiveTape(ui.snap); drawFamilyCords(); }); ro.observe($('mods')); new ResizeObserver(drawSong).observe($('lanes'));
const dro = new ResizeObserver(() => { drawLiveTape(ui.snap); drawWave(); for (const [i, c] of padCanvases) drawPadWave(c, S.pads[i], null); }); for (const id of ['liveTape', 'edit', 'pads']) dro.observe($(id)); // these stay on screen in every view
document.fonts?.ready.then(refreshThemeTokens);
import('./track-diagram.mjs').then(mod => {
  trackDiagramMod = mod;
  const container = $('patJunction');
  patJunction = mod.createCompactJunctionStrip(container, { interactive: true, onCue: i => launchPat(i), onEdit: editPattern });
  junctionState = null;
  syncPatJunction();
  container.hidden = false;
}).catch(() => {
  patJunction = null;
});
import('./live-wire.mjs').then(mod => { liveWireMod = mod; if (!calm) liveWire = mod.createLiveWire(); }).catch(() => {});
import('./train-rows.mjs').then(mod => { gridTrains = mod.createTrainRows({ reducedMotion: calm }); songTrains = mod.createTrainRows({ reducedMotion: calm }); }).catch(() => {});
import('./perform-yard.mjs').then(mod => { yard = mod.createPerformYard({ reducedMotion: calm }); ui.dirty = 1; }).catch(() => {});
Promise.all([import('./movement.mjs'), import('./movement-ribbon.mjs')]).then(([mod, view]) => { moveMod = mod; ribbon = view.createMovementRibbon(ribbonBox, { onEdit: redrawMoves }); edit(); }).catch(() => {});
import('./marey-score.mjs').then(mod => { mareyMod = mod; song(); if (ui.rewind) drawTape(); }).catch(() => {});
all(); syncStudioDock(); drawLiveTape(null); requestAnimationFrame(frame); load().then(() => {
  ui.ready = true;
  const sh = decodeSongUrl(location.hash), pz = !sh && decodePuzzle(location.hash);
  const params = new URLSearchParams(location.search);
  if (sh) loadSharedSong(sh);
  else if (pz) { all(); openFriendPuzzle(pz); }
  else if (params.get('demo') === 'ratchet-teeth') {
    params.delete('demo');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
    loadDemo();
  }
  else { all(); badLink(); if (!libraryReady) note("Unable to open storage. This session will not overwrite saved work."); }
});
function badLink() {
  if (!/^#(song|puzzle)=/.test(location.hash)) return;
  history.replaceState(null, '', location.pathname + location.search);
  note('This link could not be opened. It may have been cut short when it was copied.');
}
addEventListener('hashchange', () => {
  const sh = decodeSongUrl(location.hash), pz = !sh && decodePuzzle(location.hash);
  if (sh) loadSharedSong(sh); else if (pz) openFriendPuzzle(pz); else badLink();
});

// Opt-in local trial. The controller receives a dedicated port, never the project.
if (new URLSearchParams(location.search).has('remote')) {
  if (new URLSearchParams(location.search).get('remote') === 'wifi') {
    import('./pair.mjs').then(({ installWifi }) => { remoteHost = installWifi(performSurface.remote, $('play')); });
  } else import('./remote-host.mjs').then(({ installHost }) => {
    remoteHost = installHost(performSurface.remote, $('play'));
  });
}
}
