// node trial/cli.cjs signals FOLDER [minutes]   writes host.wav and follower.wav
// node trial/cli.cjs analyze RECORDING.wav [--json]
const fs = require('node:fs'), path = require('node:path'), T = require('./trial.js'), [cmd, file, opt] = process.argv.slice(2);
if (cmd === 'signals' && file) { fs.mkdirSync(file, { recursive: true }); for (const r of ['host', 'follower']) fs.writeFileSync(path.join(file, r + '.wav'), Buffer.from(T.writeWav(T.signal(r, 48000, 60 * (+opt || 5.5)), 48000))); console.log('Wrote host.wav and follower.wav to ' + file); }
else if (cmd === 'analyze' && file) {
  let r; try { const b = fs.readFileSync(file), w = T.readWav(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); r = T.analyze(w.x, w.sr); } catch (e) { console.error(e.message); process.exit(1); }
  if (opt === '--json') console.log(JSON.stringify(r)); else { const { points, ...q } = r; for (const k in q) if (typeof q[k] === 'number') q[k] = +q[k].toFixed(2); console.log(q); }
  process.exitCode = r.verdict === 'measured' ? 0 : 2;
} else { console.error('Use: signals FOLDER [minutes]  or  analyze RECORDING.wav [--json]'); process.exit(1); }
