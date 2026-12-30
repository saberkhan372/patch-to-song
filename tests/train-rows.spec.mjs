import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH } });

let server, url;
test.beforeAll(async () => {
  const files = new Map();
  for (const name of ['train-rows-demo.html', 'train-rows.mjs', 'theme.css']) files.set('/' + name, await readFile(new URL('../' + name, import.meta.url)));
  server = createServer((req, res) => {
    const key = new URL(req.url, 'http://localhost').pathname;
    if (!files.has(key)) return res.writeHead(404).end();
    res.setHeader('Content-Type', key.endsWith('mjs') ? 'text/javascript' : key.endsWith('css') ? 'text/css' : 'text/html');
    res.end(files.get(key));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${server.address().port}/train-rows-demo.html`;
});
test.afterAll(() => { server.closeAllConnections?.(); server.close(); });

const errors = new WeakMap();
async function open(page, size) {
  if (size) await page.setViewportSize(size);
  const seen = []; errors.set(page, seen);
  page.on('pageerror', e => seen.push(e.message));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  await page.evaluate(() => window.demo.pause());
}
test.afterEach(async ({ page }) => expect(errors.get(page) || []).toEqual([]));

/** Colour of the train canvas (only the trains, not the page under it) at CSS px, as [r, g, b, a]. */
const readPixels = `(points) => {
  const c = document.querySelector('.stage:not([hidden]) canvas.rows'), d = c.width / c.clientWidth, g = c.getContext('2d');
  return points.map(([x, y]) => [...g.getImageData(Math.round(x * d), Math.round(y * d), 1, 1).data]);
}`;

for (const view of ['pattern', 'song']) {
  test(`every scene draws in the ${view} geometry`, async ({ page }, info) => {
    await open(page, { width: 1280, height: 600 });
    for (const scene of ['kick', 'hats', 'bell', 'retrigger', 'held', 'all', 'stop']) {
      const seen = await page.evaluate(([scene, view]) => {
        window.demo.choose(scene, view);
        let most = 0;
        for (let i = 0; i < 40; i++) most = Math.max(most, window.demo.run(1000 / 60 * 3).trains.length);
        const f = window.demo.run(700);
        return { most, bad: f.trains.filter(t => ![t.from, t.to, t.headX, t.amp].every(Number.isFinite)).length };
      }, [scene, view]);
      expect(seen.most, scene).toBeGreaterThan(0);
      expect(seen.bad, scene).toBe(0);
      await page.screenshot({ path: info.outputPath(`${view}-${scene}.png`) });
    }
  });
}

test('the part already heard is solid, the part to come is hollow, and the head sits between them', async ({ page }) => {
  await open(page, { width: 1280, height: 600 });
  const shot = await page.evaluate(read => {
    window.demo.choose('all', 'pattern');
    const f = window.demo.run(700), t = f.trains.find(t => t.pad === 5), g = window.demo.geom, y = g.rows[5].y;
    const x = g.xAt(t.headX);
    return { x, playhead: g.xAt(f.head), px: eval(read)([[x - 40, y], [x, y], [x + 40, y], [x + 40, y - g.rows[5].h / 2 + 2]]) };
  }, readPixels);
  const [behind, head, ahead, edge] = shot.px;
  expect(Math.abs(shot.x - shot.playhead)).toBeLessThan(0.01);
  expect(behind[0]).toBeGreaterThan(200); expect(behind[3]).toBeGreaterThan(225);      // bright and solid
  expect(head.slice(0, 3).every(v => v > 225)).toBe(true);                              // ink
  expect(ahead[0]).toBeLessThan(60);                                                    // hollow
  expect(edge[3]).toBe(0);                                                              // the step's own edge is left alone
});

test('a train runs across the row and comes round again at the bar line', async ({ page }) => {
  await open(page, { width: 1280, height: 600 });
  const path = await page.evaluate(() => {
    window.demo.choose('bell', 'pattern');
    window.demo.run(1650);
    const out = [];
    for (let i = 0; i < 70; i++) { const f = window.demo.run(1000 / 60), t = f.trains.find(t => t.pad === 5 && !t.ghost); if (t) out.push([t.from, t.headX, f.head]); }
    return out;
  });
  expect(path.length).toBeGreaterThan(60);
  expect(path.every(([from]) => from === 10)).toBe(true);
  for (let i = 1; i < path.length; i++) expect(path[i][1]).toBeGreaterThan(path[i - 1][1]);
  expect(path.at(-1)[1]).toBeGreaterThan(16);
  expect(path.at(-1)[2]).toBeLessThan(8);
  // The start of the row now carries the same train.
  const [start] = await page.evaluate(read => { const g = window.demo.geom; return eval(read)([[g.xAt(0) + 6, g.rows[5].y]]); }, readPixels);
  expect(start[3]).toBeGreaterThan(200);
});

test('touching a signal holds the track, and touching it again lets it go', async ({ page }, info) => {
  await open(page, { width: 1280, height: 600 });
  await page.evaluate(() => { window.demo.choose('kick', 'pattern'); window.demo.run(400); });
  const spot = await page.evaluate(() => {
    const b = document.getElementById('patternStage').getBoundingClientRect(), s = window.demo.geom.signals[0];
    return { x: b.left + s.x, y: b.top + s.y };
  });
  const look = () => page.evaluate(() => { const f = window.demo.run(2400); return { arm: f.signals[0].arm, waiting: f.trains.filter(t => t.waiting && !t.ghost).map(t => t.from).sort((a, b) => a - b), moving: f.trains.filter(t => !t.waiting).length }; });
  await page.mouse.click(spot.x, spot.y);
  expect(await look()).toEqual({ arm: 1, waiting: [0, 6, 8], moving: 0 });
  await page.screenshot({ path: info.outputPath('held-by-hand.png') });
  await page.mouse.click(spot.x, spot.y);
  const after = await look();
  expect(after.arm).toBe(0); expect(after.waiting).toEqual([]);
});

test('stop: the trains fade, the canvas empties and drawing sleeps', async ({ page }) => {
  await open(page, { width: 1280, height: 600 });
  const seen = await page.evaluate(() => {
    window.demo.choose('stop', 'pattern');
    const before = window.demo.run(1450).trains.length;
    window.demo.run(600);
    const c = document.querySelector('#patternStage canvas.rows'), g = window.demo.geom, d = c.width / c.clientWidth;
    const data = c.getContext('2d').getImageData(Math.ceil(g.clip.x * d), 0, Math.floor(g.clip.w * d), c.height).data;
    let marks = 0; for (let i = 3; i < data.length; i += 4) if (data[i]) marks++;
    const painted = window.demo.painted; window.demo.run(1000);
    return { before, marks, slept: window.demo.painted - painted, active: window.demo.rows.active };
  });
  expect(seen.before).toBeGreaterThan(0);
  expect(seen).toMatchObject({ marks: 0, slept: 0, active: false });
});

test('reduced motion: the picture holds still while the sound plays', async ({ page }, info) => {
  await open(page, { width: 1280, height: 600 });
  const same = await page.evaluate(() => {
    window.demo.rows.setReducedMotion(true);
    window.demo.choose('bell', 'pattern');
    const c = document.querySelector('#patternStage canvas.rows');
    window.demo.run(1800); const a = c.toDataURL();
    window.demo.run(200); const b = c.toDataURL();
    return { same: a === b, trains: window.demo.run(1).trains.length };
  });
  expect(same.trains).toBe(1);
  expect(same.same).toBe(true);
  await page.screenshot({ path: info.outputPath('reduced.png') });
});

test('on a phone everything fits the row', async ({ page }, info) => {
  await open(page, { width: 390, height: 844 });
  await page.evaluate(() => { window.demo.choose('all', 'pattern'); window.demo.run(2500); });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath('phone-pattern.png') });
});

test('cost of a frame at 1400 x 500 with eight long trains', async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  const ms = await page.evaluate(async () => {
    const { createTrainRows } = await import('./train-rows.mjs');
    const rows = createTrainRows(), c = document.createElement('canvas'); c.width = 2800; c.height = 1000;
    const g = c.getContext('2d'); g.setTransform(2, 0, 0, 2, 0, 0);
    const wave = f => Float32Array.from({ length: 96 }, (_, i) => f(i / 95));
    const feed = t => ({ alive: true, playing: true, mode: 'loop', bpm: 120, swing: 0.3, step: Math.floor(t / 125) % 16, bar: Math.floor(t / 2000), pads: Array.from({ length: 8 }, (_, i) => ({ name: 'P' + i, sec: 4, amp: wave(u => 1 - u * 0.6), teeth: wave(() => 0.8), pos: t % 2000 / 4000, held: false })) });
    const geom = { w: 1400, h: 500, rows: Array.from({ length: 8 }, (_, i) => ({ y: 31 + i * 62, h: 58 })), xAt: s => 100 + s * 81, clip: { x: 100, y: 0, w: 1300, h: 500 }, signals: Array.from({ length: 8 }, (_, i) => ({ x: 88, y: 31 + i * 62, r: 8 })) };
    let spent = 0, frames = 0;
    for (let t = 0, n = 0; t < 8000; t += 1000 / 60, n++) {
      if (n % 2 === 0) rows.ingest(feed(t), t);
      const a = performance.now(); rows.draw(g, geom, rows.frame(t), null, window.demo.col); const b = performance.now();
      spent += b - a; frames++;
      if (n % 60 === 0) await new Promise(requestAnimationFrame);
    }
    return spent / frames;
  });
  // The page's own time only: how long the graphics chip then takes is not seen from here.
  console.log(`train-rows: ${ms.toFixed(3)} ms a frame`);
  expect(ms).toBeLessThan(1.5);
});
