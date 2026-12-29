// node sync/measure.cjs : five simulated minutes per run, about a minute in all. Writes sync/results.json.
const { fork } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { clicker, Ear, pct, BARS } = require('./rig.cjs');
const conditions = [ // delays in ms one way: base + exponential jitter, plus 50-250 ms spikes. ppm: audio clock error.
  { name: 'home wifi', hostPpm: 20, ppm: -30, base: 2, jitter: 4, spike: .02, lose: 60 },
  { name: 'bad drift', hostPpm: 100, ppm: -100, base: 2, jitter: 4, spike: .02, lose: 60 },
  { name: 'busy school', hostPpm: 20, ppm: -30, base: 5, jitter: 25, spike: .10, lose: 60 },
  { name: '30 s dropout', hostPpm: 20, ppm: -30, base: 2, jitter: 4, spike: .02, gap: [120, 150] },
  { name: 'uneven path', hostPpm: 20, ppm: -30, base: 2, jitter: 4, spike: .02, lose: 60, asym: 10 },
];
const sr = 48000, start = sr * 4, e = clicker(sr), ear = new Ear(sr), b = new Float32Array(128);
e.msg({ t: 'play', mode: 'loop', at: start });
for (let f = 0; f < start + BARS * 2 * sr + sr / 4; f += 128) { e.render(b, 128); ear.hear(b, f); }
const host = { start, downs: ear.hits.filter(h => h.pk > .4).map(h => h.f) };
const seeds = +process.argv[2] || 5, jobs = conditions.flatMap(cond => ['naive', 'scheduled', 'corrected'].flatMap(strategy => Array.from({ length: seeds }, (_, i) => ({ cond, strategy, seed: i + 1, host })))), out = [];
const kids = Math.max(1, Math.min(5, os.cpus().length - 3)); let left = jobs.length;
for (let i = 0; i < kids; i++) {
  const k = fork(path.join(__dirname, 'sim.cjs')); const next = () => { const j = jobs.shift(); if (j) k.send(j); else k.disconnect(); };
  k.on('message', r => { out.push(r); if (!--left) report(); next(); }); k.on('exit', c => { if (c) { console.error('worker failed'); process.exit(1); } }); next();
}
function report() {
  const rows = conditions.flatMap(c => ['naive', 'scheduled', 'corrected'].map(s => {
    const r = out.filter(o => o.cond === c.name && o.strategy === s), abs = r.flatMap(o => o.abs), f = x => +x.toFixed(2), late = r.flatMap(o => o.err.slice(-1).map(Math.abs));
    return { condition: c.name, strategy: s, bars: abs.length, 'median ms': f(pct(abs, .5)), 'p95 ms': f(pct(abs, .95)), 'worst ms': f(Math.max(...abs)), 'worst final bar ms': f(Math.max(...late)), 'max beat length change ms': f(Math.max(...r.map(o => o.wobble))), skipped: r.reduce((a, o) => a + o.skipped, 0), doubled: r.reduce((a, o) => a + o.doubled, 0) };
  }));
  console.table(rows);
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify({ conditions, seeds, bpm: 120, bars: BARS, rows, runs: out.map(({ abs, err, ...r }) => r) }, null, 1));
}
