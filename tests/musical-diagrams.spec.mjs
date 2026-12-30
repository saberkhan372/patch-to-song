import { test, expect } from './app-fixture.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH } });

/** Minimal static server for diagram-demo.html and its local imports. */
async function startDemoServer() {
  const files = new Map();
  for (const name of ['diagram-demo.html', 'track-diagram.mjs', 'theme.css']) {
    files.set('/' + name, await readFile(new URL('../' + name, import.meta.url)));
  }
  const server = createServer((req, res) => {
    const key = new URL(req.url, 'http://localhost').pathname;
    if (!files.has(key)) return res.writeHead(404).end();
    res.setHeader('Content-Type', key.endsWith('js') ? 'text/javascript' : key.endsWith('css') ? 'text/css' : 'text/html');
    res.end(files.get(key));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: 'http://127.0.0.1:' + server.address().port + '/diagram-demo.html',
    close: () => { server.closeAllConnections?.(); server.close(); },
  };
}

test('all three diagrams handle missing or malformed music data and settle with zero motion when stopped', async ({ context, appURL }) => {
  const page = await context.newPage();
  await page.goto(appURL + 'stage.html');

  const result = await page.evaluate(async () => {
    const mod = await import('./track-diagram.mjs');
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:0;top:0;width:760px;height:600px;';
    document.body.append(host);
    const makeBox = () => { const d = document.createElement('div'); d.style.height = '180px'; host.append(d); return d; };

    const patch = mod.createPatchTrackDiagram(makeBox());
    const junction = mod.createPatternJunctionDiagram(makeBox(), { interactive: false });
    const strip = mod.createCompactJunctionStrip(makeBox(), { interactive: false });
    const cables = ['seq.gate>env.gate', 'osc.out>filter.in', 'lfo.out>filter.mod'];

    // Missing and malformed music inputs must not throw or activate motion.
    for (const bad of [undefined, null, 'bad', 123, [], { bpm: NaN, step: 'x', signals: 'no', hits: 'no', pads: 7 }]) {
      patch.update({ playing: true, cables, music: bad });
      junction.update({ playing: true, current: 0, queued: 1, step: 0, music: bad });
      strip.update({ playing: true, current: 0, queued: 1, step: 0, music: bad });
    }

    // Stopped with valid music: no loop should be left running after settle.
    const musicStopped = { bpm: 110, step: -1, level: 0, signals: {}, swing: {}, hits: [], pads: [] };
    patch.update({ playing: false, cables, music: musicStopped });
    junction.update({ playing: false, current: 0, queued: null, step: -1, music: musicStopped });
    strip.update({ playing: false, current: 0, queued: null, step: -1, music: musicStopped });

    await new Promise(r => setTimeout(r, 350));
    const stoppedAnimating = [patch.animating, junction.animating, strip.animating];

    // Removing music removes has-music class and cleans up motion nodes.
    patch.update({ playing: false, cables });
    junction.update({ playing: false, current: 0 });
    strip.update({ playing: false, current: 0 });
    const classesAfterClear = [
      patch.svg.classList.contains('has-music'),
      junction.svg.classList.contains('has-music'),
      strip.svg.classList.contains('has-music'),
    ];

    patch.destroy();
    junction.destroy();
    strip.destroy();
    host.remove();
    return { stoppedAnimating, classesAfterClear };
  });

  expect(result.stoppedAnimating).toEqual([false, false, false]);
  expect(result.classesAfterClear).toEqual([false, false, false]);
  expect(await page.pageErrors()).toEqual([]);
  await page.close();
});

test('prefers-reduced-motion shows steady states without travel', async ({ context, appURL }) => {
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(appURL + 'stage.html');

  const res = await page.evaluate(async () => {
    const mod = await import('./track-diagram.mjs');
    const host = document.createElement('div');
    document.body.append(host);
    const makeBox = () => { const d = document.createElement('div'); d.style.cssText = 'width:760px;height:200px'; host.append(d); return d; };

    const patch = mod.createPatchTrackDiagram(makeBox());
    const junction = mod.createPatternJunctionDiagram(makeBox(), { interactive: false });
    const cables = ['seq.gate>env.gate', 'osc.out>filter.in', 'lfo.out>filter.mod'];
    const pads = [{ name: 'Kick', bright: 0.15, length: 0.7 }, null, { name: 'Hat', bright: 0.95, length: 0.05 }];

    patch.update({
      playing: true,
      cables,
      music: { bpm: 120, step: 0, signals: { 'seq.gate': 1, 'osc.out': 0.8 }, swing: { 'lfo.out': -0.9 } },
    });
    junction.update({
      playing: true, current: 0, queued: 2, step: 12,
      music: { bpm: 120, step: 12, hits: [0, 2], pads },
    });

    const wagonX1 = junction.svg.querySelector('.td-wagon-body')?.getAttribute('x');
    await new Promise(r => setTimeout(r, 150));
    const wagonX2 = junction.svg.querySelector('.td-wagon-body')?.getAttribute('x');

    const visibleTrains = [...patch.svg.querySelectorAll('.td-cable-train')]
      .filter(el => Number(el.style.opacity || '0') > 0).length;
    const pointsPhase = junction.svg.querySelector('.td-points')?.getAttribute('data-phase');

    patch.destroy();
    junction.destroy();
    host.remove();
    return { visibleTrains, wagonX1, wagonX2, pointsPhase, patchAnimating: patch.animating };
  });

  expect(res.visibleTrains).toBe(0);
  expect(res.wagonX1).toBeTruthy();
  expect(res.wagonX1).toBe(res.wagonX2);
  expect(res.pointsPhase).toBe('1');
  expect(res.patchAnimating).toBe(false);
  expect(await page.pageErrors()).toEqual([]);
  await page.close();
});

test('destroy() cancels animation loops and leaves no work running', async ({ context, appURL }) => {
  const page = await context.newPage();
  await page.goto(appURL + 'stage.html');

  const res = await page.evaluate(async () => {
    const mod = await import('./track-diagram.mjs');
    const origRaf = window.requestAnimationFrame.bind(window);
    const origCaf = window.cancelAnimationFrame.bind(window);
    const pending = new Set();
    let firedAfterDestroy = 0;
    let destroyed = false;

    window.requestAnimationFrame = cb => {
      const id = origRaf(ts => {
        pending.delete(id);
        if (destroyed) firedAfterDestroy++;
        cb(ts);
      });
      pending.add(id);
      return id;
    };
    window.cancelAnimationFrame = id => {
      pending.delete(id);
      return origCaf(id);
    };

    const host = document.createElement('div');
    document.body.append(host);
    const makeBox = () => { const d = document.createElement('div'); d.style.cssText = 'width:760px;height:200px'; host.append(d); return d; };

    const patch = mod.createPatchTrackDiagram(makeBox());
    const junction = mod.createPatternJunctionDiagram(makeBox(), { interactive: false });
    const strip = mod.createCompactJunctionStrip(makeBox(), { interactive: false });

    const music = {
      bpm: 120, step: 0,
      signals: { 'seq.gate': 1, 'osc.out': 0.9 },
      swing: { 'lfo.out': 0.8 },
      hits: [0],
      pads: [{ name: 'Kick', bright: 0.2, length: 0.7 }],
    };
    patch.update({ playing: true, cables: ['seq.gate>env.gate', 'osc.out>filter.in', 'lfo.out>filter.mod'], music });
    junction.update({ playing: true, current: 0, queued: 1, step: 13, music });
    strip.update({ playing: true, current: 0, queued: 1, step: 13, music });

    const runningBefore = [patch.animating, junction.animating, strip.animating];
    const pendingBefore = pending.size;

    destroyed = true;
    patch.destroy();
    junction.destroy();
    strip.destroy();
    const pendingAfterDestroy = pending.size;
    const runningAfter = [patch.animating, junction.animating, strip.animating];

    await new Promise(r => setTimeout(r, 120));
    host.remove();
    return { runningBefore, pendingBefore, pendingAfterDestroy, runningAfter, firedAfterDestroy };
  });

  expect(res.runningBefore).toEqual([true, true, true]);
  expect(res.pendingBefore).toBeGreaterThan(0);
  expect(res.pendingAfterDestroy).toBe(0);
  expect(res.runningAfter).toEqual([false, false, false]);
  expect(res.firedAfterDestroy).toBe(0);
  expect(await page.pageErrors()).toEqual([]);
  await page.close();
});

test('stage.html forwards live music snapshots to both diagrams', async ({ context, appURL }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(appURL + 'stage.html');

  await page.evaluate(() => window.__stagePush({
    playing: true,
    mode: 'loop',
    bpm: 120,
    current: 0,
    queued: 1,
    step: 13,
    fill: false,
    preset: 'Live test',
    cables: [
      { id: 'seq.gate>env.gate', from: 'seq.gate', to: 'env.gate', label: 'Sequencer Gate → Envelope Gate', role: 'time' },
      { id: 'osc.out>filter.in', from: 'osc.out', to: 'filter.in', label: 'Oscillator Out → Filter In', role: 'sound' },
      { id: 'lfo.out>filter.mod', from: 'lfo.out', to: 'filter.mod', label: 'LFO Out → Filter Sweep', role: 'mod' },
    ],
    music: {
      bpm: 120, step: 13, bar: 1, level: 0.7,
      signals: { 'seq.gate': 1, 'osc.out': 0.85 },
      swing: { 'lfo.out': 0.6 },
      hits: [0, 2],
      pads: [
        { name: 'Kick', bright: 0.15, length: 0.65 },
        null,
        { name: 'Hat', bright: 0.95, length: 0.05 },
      ],
    },
  }));

  await expect(page.locator('.st-network svg.has-music')).toBeVisible();
  await expect(page.locator('.st-junction svg.has-music')).toBeVisible();
  await expect(page.locator('.st-junction .td-wagon')).toHaveCount(2);
  await expect(page.locator('.st-junction .td-points')).toBeVisible();
  expect(await page.pageErrors()).toEqual([]);
  await page.close();
});

test('diagram-demo.html drives all three diagrams through all five scenes cleanly', async ({ context }) => {
  const demo = await startDemoServer();
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 720 });
  try {
    await page.goto(demo.url);
    await expect(page.locator('#patch svg.has-music')).toBeVisible();
    await expect(page.locator('#junction svg.has-music')).toBeVisible();
    await expect(page.locator('#strip svg.has-music')).toBeVisible();

    for (const scene of ['sparse', 'hats', 'lfo', 'queue', 'stopped']) {
      await page.click(`[data-scene="${scene}"]`);
      await expect(page.locator(`[data-scene="${scene}"]`)).toHaveAttribute('aria-pressed', 'true');
      await page.waitForTimeout(120);
    }

    // Stopped scene must settle and stop animating all three diagrams.
    await expect.poll(() => page.evaluate(() => {
      const d = window.__demo.diagrams;
      return [d.patch.animating, d.junction.animating, d.strip.animating];
    }), { timeout: 2500 }).toEqual([false, false, false]);

    // Toggling reduced motion remounts cleanly without errors.
    await page.click('[data-scene="hats"]');
    await page.check('#reduced');
    await page.waitForTimeout(120);
    expect(await page.pageErrors()).toEqual([]);
  } finally {
    await page.evaluate(() => window.__demo?.stop()).catch(() => {});
    await page.close();
    demo.close();
  }
});
