// node shutdown/run.cjs [repeats] [workers] : interleaved variants, same Chrome, same load. PW must point at a node_modules folder.
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const N = +process.argv[2] || 35, W = +process.argv[3] || 4, variants = (process.argv[4] || 'released,candidate,released+open,candidate+open,candidate+cleanup').split(',');
const DIAG = process.env.DIAG || fs.mkdtempSync(path.join(os.tmpdir(), 'shutdown-')); const jobs = [], out = [];
for (let i = 1; i <= N; i++) for (let k = 0; k < variants.length; k++) jobs.push({ VARIANT: variants[(k + i) % variants.length], I: i });
const next = () => { const j = jobs.shift(); if (!j) return; const c = spawn(process.execPath, [path.join(__dirname, 'one.cjs')], { env: { ...process.env, ...j, DIAG } }); let s = ''; c.stdout.on('data', d => s += d); c.stderr.on('data', d => s += d); const t = setTimeout(() => c.kill('SIGKILL'), 60000);
  c.on('exit', () => { clearTimeout(t); let r; try { r = JSON.parse(s.trim().split('\n').pop()); } catch { r = { variant: j.VARIANT, i: j.I, stage: 'driver died: ' + s.slice(-200), ms: {} }; } out.push(r); if (r.stage !== 'ok') console.log(JSON.stringify(r)); if (out.length === N * variants.length) done(); else next(); }); };
for (let i = 0; i < W; i++) next();
function done() {
  const rows = variants.map(v => { const r = out.filter(o => o.variant === v), b = r.map(o => o.ms['browser.close']).filter(Number.isFinite).sort((a, c) => a - c); return { variant: v, runs: r.length, clean: r.filter(o => o.stage === 'ok').length, timeouts: r.filter(o => o.stage.includes('timeout')).length, 'other failures': r.filter(o => o.stage !== 'ok' && !o.stage.includes('timeout')).length, 'browser.close median ms': b[b.length >> 1], 'max ms': b.at(-1) }; });
  console.table(rows); console.log('Chrome', out[0].chrome, '· workers', W, '· diagnostics', DIAG);
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify({ chrome: out[0].chrome, workers: W, limitMs: 10000, rows, notOk: out.filter(o => o.stage !== 'ok') }, null, 1));
}
