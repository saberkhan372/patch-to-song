import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH } });

let server;
let demoURL;

test.beforeAll(async () => {
  const files = new Map();
  for (const name of ['perform-yard-demo.html', 'perform-yard.mjs', 'theme.css']) {
    files.set('/' + name, await readFile(new URL('../' + name, import.meta.url)));
  }
  server = createServer((req, res) => {
    const key = new URL(req.url, 'http://localhost').pathname;
    if (!files.has(key)) return res.writeHead(404).end();
    const ct = key.endsWith('.mjs') || key.endsWith('.js')
      ? 'text/javascript'
      : key.endsWith('.css')
        ? 'text/css'
        : 'text/html';
    res.setHeader('Content-Type', ct);
    res.end(files.get(key));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  demoURL = `http://127.0.0.1:${server.address().port}/perform-yard-demo.html`;
});

test.afterAll(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('demo renders all seven scenes, handles signal/siding taps, and settles when stopped', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 1280, height: 420 });
  await page.goto(demoURL);
  await page.waitForFunction(() => Boolean(window.demo?.yard));

  const scenes = ['kick', 'beat', 'synth', 'filter', 'brake', 'held', 'stopped'];
  const shotDir = process.env.YARD_SHOT_DIR || '';

  for (const sc of scenes) {
    await page.click(`button[data-scene="${sc}"]`);
    await page.waitForTimeout(sc === 'held' ? 900 : sc === 'stopped' ? 900 : 450);

    const state = await page.evaluate(() => {
      const fr = window.demo.yard.frame(performance.now());
      return {
        active: fr.active,
        trains: fr.trains.length,
        heldCount: fr.signals.filter((s) => s.held).length,
        gate: fr.gate,
        level: fr.main.level,
      };
    });

    if (sc === 'held') {
      expect(state.heldCount).toBe(2);
    } else if (sc === 'filter') {
      expect(state.gate.filter).toBe(true);
    } else if (sc === 'brake') {
      expect(state.gate.lever).toBe('brake');
    } else if (sc === 'stopped') {
      // Wait for settle
      await page.waitForFunction(() => window.demo.yard.active === false, null, { timeout: 3000 });
    }

    if (shotDir && (sc === 'beat' || sc === 'held' || sc === 'filter' || sc === 'brake')) {
      await page.screenshot({ path: join(shotDir, `yard-1280x420-${sc}.png`) });
    }
  }

  // Interactive tap on signal toggles held, tap on siding triggers strike
  await page.click('button[data-scene="kick"]');
  await page.waitForTimeout(200);
  const targets = await page.evaluate(() => {
    const rect = window.demo.canvas.getBoundingClientRect();
    const lay = window.demo.yard.layout(rect.width, rect.height);
    const t0 = lay.tracks[0];
    return {
      sigX: rect.left + t0.hitSignal.x + t0.hitSignal.w / 2,
      sigY: rect.top + t0.hitSignal.y + t0.hitSignal.h / 2,
      sidX: rect.left + t0.hitSiding.x + t0.hitSiding.w / 2,
      sidY: rect.top + t0.hitSiding.y + t0.hitSiding.h / 2,
    };
  });

  await page.mouse.click(targets.sigX, targets.sigY);
  await page.waitForTimeout(150);
  const heldAfterTap = await page.evaluate(() => window.demo.getFeed().pads[0].held);
  expect(heldAfterTap).toBe(true);

  await page.mouse.click(targets.sidX, targets.sidY);
  await page.waitForTimeout(150);
  const queueAfterStrike = await page.evaluate(() => window.demo.yard.frame(performance.now()).signals[0].queueCount);
  expect(queueAfterStrike).toBeGreaterThanOrEqual(1);

  // Reduced motion toggle works cleanly
  await page.check('#reduced');
  await page.waitForTimeout(150);
  const reducedState = await page.evaluate(() => window.demo.yard.frame(performance.now()).reducedMotion);
  expect(reducedState).toBe(true);

  expect(errors).toEqual([]);
});

test('narrow phone viewport (360x170) renders compact yard cleanly with zero errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 360, height: 170 });
  await page.goto(demoURL + '?scene=beat');
  await page.waitForFunction(() => Boolean(window.demo?.yard));
  await page.waitForTimeout(500);

  const info = await page.evaluate(() => {
    const rect = window.demo.canvas.getBoundingClientRect();
    const lay = window.demo.yard.layout(rect.width, rect.height);
    return { w: rect.width, h: rect.height, compact: lay.compact, fontSize: lay.fontSize };
  });

  expect(info.w).toBeGreaterThanOrEqual(340);
  expect(info.h).toBeGreaterThanOrEqual(120);
  expect(info.compact).toBe(true);
  expect(info.fontSize).toBeGreaterThanOrEqual(11);

  const shotDir = process.env.YARD_SHOT_DIR || '';
  if (shotDir) {
    await page.screenshot({ path: join(shotDir, 'yard-360x170-beat.png') });
    await page.click('button[data-scene="held"]');
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(shotDir, 'yard-360x170-held.png') });
  }

  expect(errors).toEqual([]);
});
