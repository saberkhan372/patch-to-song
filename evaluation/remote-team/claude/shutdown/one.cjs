// One browser session, then a timed shutdown. Prints one JSON line. env: VARIANT, PW (folder holding playwright-core), DIAG (folder)
const fs = require('node:fs'), path = require('node:path'), { execSync } = require('node:child_process');
const { chromium } = require(path.join(process.env.PW, 'playwright-core'));
const root = path.join(__dirname, '..'), [engine, live] = process.env.VARIANT.split('+'), LIMIT = 10000;
const enginePath = engine === 'released' ? path.join(root, '../../../engine.js') : path.join(root, 'engine.js'), org = 'http://localhost:9';
const t0 = Date.now(), res = { variant: process.env.VARIANT, i: +process.env.I, stage: 'ok', ms: {} };
const bounded = async (name, p) => { const s = Date.now(); let t; const r = await Promise.race([p.then(() => 'ok', e => 'error ' + e.message.slice(0, 120)), new Promise(r => t = setTimeout(() => r('timeout'), LIMIT))]); clearTimeout(t); res.ms[name] = Date.now() - s; if (r !== 'ok' && res.stage === 'ok') res.stage = name + ': ' + r; return r; };
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  res.chrome = browser.version(); const cdp = await browser.newBrowserCDPSession(); const pid = (await cdp.send('SystemInfo.getProcessInfo')).processInfo.find(p => p.type === 'browser').id;
  try {
    for (let k = 0; k < 4; k++) { // four contexts in a row, as in a spec file
      const c = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true }), p = await c.newPage();
      await c.route('**/*', r => { const u = new URL(r.request().url()); if (u.origin !== org) return r.abort(); const n = u.pathname === '/' ? 'index.html' : u.pathname.slice(1); const f = n === 'engine.js' ? enginePath : path.join(root, n); return fs.existsSync(f) ? r.fulfill({ path: f, contentType: f.endsWith('.js') ? 'text/javascript' : 'text/html' }) : r.fulfill({ status: 404 }); });
      await p.goto(org + '/'); await p.waitForFunction(() => window.app?.ui.ready);
      await p.click('#play'); await p.waitForFunction(() => app.ui.playing); await p.waitForTimeout(250);
      if (live) await p.evaluate(async clean => {
        const c = new AudioContext(); let n;
        try {
          const u = URL.createObjectURL(new Blob([await (await fetch('/engine.js')).text()], { type: 'text/javascript' })); await c.audioWorklet.addModule(u); URL.revokeObjectURL(u); n = new AudioWorkletNode(c, 'song-engine'); n.connect(c.destination); n.port.onmessage = () => {};
          n.port.postMessage({ t: 'patch', patch: { p: { on: 0, notes: Array(8).fill(0), lfoRate: 2, envA: .01, envD: .2, envS: .5, envR: .1, oscTune: 0, oscMod: 0, oscWave: 0, filtCut: 800, filtRes: .2, filtMod: 0, filtMode: 0, ampLevel: 0, outVol: 0 }, cables: [] } });
          n.port.postMessage({ t: 'play', mode: 'loop' }); await new Promise(r => setTimeout(r, 300)); if (c.state !== 'running') throw Error('context ' + c.state);
        } finally { if (clean) { n?.disconnect(); if (n) { n.port.onmessage = null; n.port.close(); } await c.close(); } }
      }, live === 'cleanup');
      if (await bounded('context.close', c.close()) !== 'ok') break;
    }
  } catch (e) { res.stage = 'workload: ' + e.message.slice(0, 200); }
  const closed = await bounded('browser.close', browser.close());
  if (closed !== 'ok' || res.stage.includes('timeout')) { // who is still alive, and where is the main process waiting
    const f = path.join(process.env.DIAG, `${process.env.VARIANT}-${process.env.I}`); let s = ''; try { s = execSync(`ps -axo pid,ppid,stat,etime,command | awk '$1==${pid}||$2==${pid}' | cut -c1-220`).toString(); } catch {}
    fs.writeFileSync(f + '.ps.txt', s); try { execSync(`sample ${pid} 1 -file ${f}.sample.txt`, { stdio: 'ignore' }); } catch {}
    res.alive = s.split('\n').filter(Boolean).length; try { process.kill(pid, 'SIGKILL'); } catch {} // our own browser only
  }
  res.total = Date.now() - t0; console.log(JSON.stringify(res)); process.exit(0);
})().catch(e => { res.stage = 'launch: ' + e.message.slice(0, 200); console.log(JSON.stringify(res)); process.exit(0); });
