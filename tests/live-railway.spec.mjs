import { test, expect } from './app-fixture.mjs';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--autoplay-policy=no-user-gesture-required'] } });

/** How many pixels of a canvas are drawn on, and a rough fingerprint of where. */
const ink = (page, id) => page.evaluate((id) => {
  const c = document.getElementById(id); if (!c?.width) return { n: 0, sum: 0 };
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, sum = 0;
  for (let i = 3; i < d.length; i += 4 * 7) if (d[i] > 20 && d[i - 3] > 150) { n++; sum = (sum + i * (n % 97)) % 1e9; }
  return { n, sum };
}, id);
const loudest = (page, pad, ms = 1400) => page.evaluate(async ([pad, ms]) => {
  let hits = 0, was = null; const end = performance.now() + ms;
  while (performance.now() < end) {
    const p = app.ui.snap?.padPos?.[pad]; if (p != null && (was == null || p < was - .04)) hits++; was = p;
    await new Promise(r => setTimeout(r, 15));
  }
  return hits;
}, [pad, ms]);

test('Patch: a wire carries the sound while it plays and comes to rest after Stop', async ({ page }) => {
  expect((await ink(page, 'wireLive')).n).toBe(0);
  await page.click('#play');
  await expect(page.locator('#wires .cord-main.riding').first()).toBeAttached();
  const a = await ink(page, 'wireLive'); await page.waitForTimeout(160); const b = await ink(page, 'wireLive');
  expect(a.n).toBeGreaterThan(50); expect(b.sum).not.toBe(a.sum);
  await page.click('#play');
  await expect(page.locator('#wires .cord-main.riding')).toHaveCount(0, { timeout: 8000 });
});

test('Patch: pulling a wire aside plays a note and leaves every cable where it was', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const before = await page.evaluate(() => JSON.stringify(app.S.cables));
  const at = await page.evaluate(() => {
    const p = [...document.querySelectorAll('#wires .cord-main')].sort((a, b) => b.getTotalLength() - a.getTotalLength()).find(p => p.getAttribute('stroke')), len = p.getTotalLength();
    const q = p.getPointAtLength(len * .5), n = p.getPointAtLength(len * .5 + 2), b = document.getElementById('mods').getBoundingClientRect(), l = Math.hypot(n.x - q.x, n.y - q.y);
    return { x: q.x + b.x, y: q.y + b.y, nx: -(n.y - q.y) / l, ny: (n.x - q.x) / l };
  });
  await page.mouse.move(at.x, at.y); await page.mouse.down();
  await page.mouse.move(at.x + at.nx * 14, at.y + at.ny * 14, { steps: 3 }); await page.mouse.move(at.x + at.nx * 34, at.y + at.ny * 34, { steps: 3 });
  await expect(page.locator('#mods')).toHaveClass(/pulling/);
  await page.mouse.up();
  await expect(page.locator('#keys button.on')).toHaveCount(1);
  await expect(page.locator('#keys button.on')).toHaveCount(0);
  await expect(page.locator('#mods')).not.toHaveClass(/pulling/);
  expect(await page.evaluate(() => JSON.stringify(app.S.cables))).toBe(before);
});

test('Pattern: a stop signal silences one track, says so, and is never saved', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#tPads'); await page.click('#play');
  const saved = await page.evaluate(() => JSON.stringify(app.S)), signal = page.getByRole('button', { name: 'Hold Hi-hat' });
  await expect.poll(() => loudest(page, 2)).toBeGreaterThan(1);
  await signal.focus(); await page.keyboard.press('Enter');
  await expect(signal).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(150);
  expect(await loudest(page, 2)).toBe(0);
  expect(await loudest(page, 0, 2600)).toBeGreaterThan(0);
  expect(await page.evaluate(() => JSON.stringify(app.S))).toBe(saved);
  await page.click('#tPerform');
  await expect(page.locator('#yardSignals').getByRole('button', { name: 'Hold Hi-hat' })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#yardSignals').getByRole('button', { name: 'Hold Hi-hat' }).click();
  await expect.poll(() => loudest(page, 2)).toBeGreaterThan(1);
});

test('Pattern: trains run on the grid only while the pattern on show is the one playing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#tPads'); await page.click('#play');
  await expect.poll(async () => (await ink(page, 'gridTrains')).n).toBeGreaterThan(5);
  await page.evaluate(() => { app.ui.editLock = true; app.ui.editPat = 1; });
  await expect.poll(async () => (await ink(page, 'gridTrains')).n, { timeout: 6000 }).toBe(0);
});

test('Song: a part starts the song there, and another part waits for the bar line', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#tSong');
  const names = await page.evaluate(() => app.S.song.map(b => b.name)), start = await page.evaluate(() => app.S.song[0].bars);
  await page.getByRole('button', { name: 'Play from ' + names[1], exact: true }).click();
  await expect.poll(() => page.evaluate(() => app.ui.snap?.playing && app.ui.snap.block)).toBe(1);
  expect(await page.evaluate(() => app.ui.snap.bar)).toBe(start);
  const to = page.locator('#blk3 .ride');
  await page.waitForFunction(() => app.ui.snap.step % 16 > 2 && app.ui.snap.step % 16 < 7); // well inside a bar
  await to.click();
  await expect(to).toHaveClass(/queued/);
  const landed = await page.evaluate(() => new Promise(done => { const look = () => app.ui.snap.block === 3 ? done(app.ui.snap.step % 16) : requestAnimationFrame(look); look(); }));
  expect(landed).toBeLessThan(2);
  await expect(to).not.toHaveClass(/queued/);
  await expect.poll(async () => (await ink(page, 'songTrains')).n).toBeGreaterThan(5);
});

test('Perform: the yard draws the sound on every size of screen, and a siding plays its pad', async ({ page }) => {
  await page.click('#play'); await page.click('#tPerform');
  for (const [width, height] of [[1440, 900], [820, 1180], [390, 844]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(900);
    const a = await ink(page, 'stageCanvas'); await page.waitForTimeout(150); const b = await ink(page, 'stageCanvas');
    expect(a.n, width + ' wide').toBeGreaterThan(80); expect(b.sum, width + ' wide').not.toBe(a.sum);
  }
  await page.setViewportSize({ width: 1440, height: 900 }); await page.click('#play');
  await expect.poll(() => page.evaluate(() => Object.values(app.ui.snap.padPos || {}).every(p => p == null)), { timeout: 5000 }).toBe(true);
  const q = await page.locator('#yardSignals .sig').first().boundingBox();
  await page.mouse.click(q.x - 90, q.y + q.height / 2);
  await expect.poll(() => page.evaluate(() => app.ui.snap.padPos?.[0] ?? null)).not.toBeNull();
  await page.click('#stageLook'); await expect(page.locator('#yardSignals .sig').first()).toBeHidden();
  await page.click('#stageLook'); await expect(page.locator('#yardSignals .sig').first()).toBeVisible();
});

test('starting over lets every held track go', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#tPads'); await page.getByRole('button', { name: 'Hold Snare' }).click();
  expect(await page.evaluate(() => app.ui.held)).toBe(2);
  await page.evaluate(() => { document.getElementById('reset').click(); document.getElementById('reset').click(); });
  expect(await page.evaluate(() => app.ui.held)).toBe(0);
  await expect(page.locator('#grid .sig[aria-pressed=true]')).toHaveCount(0);
});

test('reduced motion keeps the wires still and the controls working', async ({ browser, appURL }) => {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  await page.goto(appURL); await page.waitForFunction(() => window.app?.ui.ready);
  await page.click('#play'); await page.waitForTimeout(700);
  await expect(page.locator('#wires .cord-main.riding')).toHaveCount(0);
  await page.click('#tPads'); await page.getByRole('button', { name: 'Hold Kick drum' }).click();
  await expect(page.getByRole('button', { name: 'Hold Kick drum' })).toHaveAttribute('aria-pressed', 'true');
  await page.close();
});

test('a reversed pad still runs forwards in the diagrams', async ({ page }) => {
  await page.evaluate(() => { app.S.pads[0].rev = true; });
  await page.click('#play');
  const run = await page.evaluate(async () => {
    const seen = []; const end = performance.now() + 2600;
    while (performance.now() < end) { const p = app.soundFeed(app.ui.snap).pads[0].pos; if (p != null && p !== seen.at(-1)) seen.push(p); await new Promise(r => setTimeout(r, 12)); }
    let up = 0, down = 0; for (let i = 1; i < seen.length; i++) seen[i] > seen[i - 1] ? up++ : down++; return { up, down };
  });
  expect(run.up).toBeGreaterThan(10); expect(run.up).toBeGreaterThan(run.down * 3);
});

test('hearing only the last part does not count as hearing the whole song', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => { app.S.bpm = 160; app.S.song = app.S.song.slice(0, 2).map(b => ({ ...b, bars: 1 })); app.renderSong && document.getElementById('tSong').click(); });
  await page.locator('#blk1 .ride').click();
  await expect.poll(() => page.evaluate(() => app.ui.playing)).toBe(true);
  await expect.poll(() => page.evaluate(() => app.ui.playing), { timeout: 8000 }).toBe(false);
  expect(await page.evaluate(() => !!app.S.done.song)).toBe(false);
  await page.click('#play');
  await expect.poll(() => page.evaluate(() => !!app.S.done.song), { timeout: 10000 }).toBe(true);
});
