// A short spec file under the real Playwright runner. Files are served from memory, so nothing listens on a port.
import { test as base, expect } from '@playwright/test';
import fs from 'node:fs'; import path from 'node:path';
const [engine, mode] = process.env.VARIANT.split('+'), root = process.env.APP, org = 'http://localhost:9';
const file = n => n === 'engine.js' && engine === 'released' ? path.join(root, '../../../engine.js') : path.join(root, n);
const test = base.extend({ page: async ({ page }, use) => {
  await page.route('**/*', r => { const u = new URL(r.request().url()); if (u.origin !== org) return r.abort(); const f = file(u.pathname === '/' ? 'index.html' : u.pathname.slice(1)); return fs.existsSync(f) ? r.fulfill({ path: f, contentType: f.endsWith('.js') ? 'text/javascript' : 'text/html' }) : r.fulfill({ status: 404 }); });
  await page.addInitScript(() => { // the app keeps its context private, so note each one as it is made
    window.made = []; window.nodes = [];
    for (const [k, list] of [['AudioContext', made], ['AudioWorkletNode', nodes]]) window[k] = new Proxy(window[k], { construct(C, a, N) { const o = Reflect.construct(C, a, N); list.push(o); return o; } });
  });
  await page.goto(org + '/'); await page.waitForFunction(() => window.app?.ui.ready);
  try { await use(page); } finally { if (mode === 'cleanup') expect(await page.evaluate(async () => { for (const n of nodes) { n.disconnect(); n.port.onmessage = null; n.port.close(); } for (const c of made) await c.close(); return made.map(c => c.state); })).toEqual(['closed']); }
} });
for (let i = 0; i < 8; i++) test(`plays ${i}`, async ({ page }) => {
  await page.click('#play'); await page.waitForFunction(() => app.ui.playing && made[0]?.state === 'running'); await page.waitForTimeout(200);
  expect(await page.evaluate(() => app.ui.engine)).toBe('worklet');
  if (i % 2) await page.click('#play');
});
