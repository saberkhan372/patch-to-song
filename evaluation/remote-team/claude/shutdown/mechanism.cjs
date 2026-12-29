// node shutdown/mechanism.cjs : freeze only this test browser's crash handler, then close the browser. macOS. PW: a node_modules folder.
const path = require('node:path'), { execSync } = require('node:child_process'), { chromium } = require(path.join(process.env.PW, 'playwright-core')), wait = ms => new Promise(r => setTimeout(r, ms));
const sh = c => { try { return execSync(c).toString(); } catch { return ''; } };
// A handler is ours only if its stderr is the very pipe or file we gave this browser
const err = pid => (sh(`lsof -a -p ${pid} -d 2 -F dn 2>/dev/null`).match(/^[dn].*$/gm) || []).join(' ');
const ours = key => sh('pgrep -f chrome_crashpad_handler').split('\n').filter(Boolean).map(Number).filter(h => err(h).includes(key));
async function trial(name, freeze, quiet) {
  const dir = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'mech-')), ctx = await chromium.launchPersistentContext(dir, { headless: true, ...(quiet ? { executablePath: path.join(__dirname, 'chrome-quiet.sh'), env: { ...process.env, CHROME_STDERR: path.join(dir, 'stderr.log') } } : { channel: 'chrome' }) });
  await wait(800); const main = +sh(`pgrep -f -- '--user-data-dir=${dir}'`).split('\n').filter(p => p && !/--type=/.test(sh(`ps -o command= -p ${p}`)) && /remote-debugging-pipe/.test(sh(`ps -o command= -p ${p}`)))[0], h = ours(quiet ? path.basename(dir) + '/stderr.log' : err(main).split(' ')[0]); if (h.length !== 1) { console.log(name, 'found', h.length, 'handlers for this profile; skipped'); await ctx.close(); return; }
  if (freeze) process.kill(h[0], 'SIGSTOP');
  const t = Date.now(), p = ctx.close().then(() => 'closed'), r = await Promise.race([p, wait(freeze ? 45000 : 10000).then(() => 'STILL WAITING')]); const s = ((Date.now() - t) / 1000).toFixed(1), out = { trial: name, result: r, seconds: +s };
  if (freeze) { try { process.kill(h[0], 'SIGCONT'); } catch {} const t2 = Date.now(); out['after handler resumes'] = await Promise.race([p, wait(8000).then(() => 'still waiting')]) + ' ' + ((Date.now() - t2) / 1000).toFixed(1) + ' s'; }
  return out;
}
(async () => { console.table((await Promise.all([trial('normal', false, false), trial('handler frozen', true, false), trial('handler frozen, stderr not shared', true, true), trial('normal, stderr not shared', false, true)])).filter(Boolean)); process.exit(0); })();
