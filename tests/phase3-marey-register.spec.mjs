import { readFile } from 'node:fs/promises';
import { expect, test } from './app-fixture.mjs';

test.use({
  viewport: { width: 1366, height: 768 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
});

test.beforeEach(async ({ page }) => {
  await page.evaluate(() => {
    const labels = new WeakMap();
    window.canvasLabels = canvas => [...(labels.get(canvas) || [])];
    window.coverLabels = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (this.canvas.matches('.ptape, #bigTape')) {
        if (!labels.has(this.canvas)) labels.set(this.canvas, new Set());
        labels.get(this.canvas).add(String(text));
      }
      if (!this.canvas.isConnected && this.canvas.width === 1080 && this.canvas.height === 1080) {
        window.coverLabels.push(String(text));
      }
      return fillText.call(this, text, ...args);
    };
  });
});

test('Song zoom redraws cumulative mileposts and preserves opaque hits and accents', async ({ page }) => {
  await page.locator('#grid [data-r="0"][data-s="0"]').click({ modifiers: ['Shift'] });
  await page.locator('#tSong').click();
  const zoom = page.getByRole('group', { name: 'Timetable zoom' });
  const blocks = page.locator('#lanes .blk');
  const strips = blocks.locator('.ptape');
  const expectScore = async (name, width) => {
    await expect(zoom.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    await expect(zoom.locator('[aria-pressed="true"]')).toHaveCount(1);
    expect(await blocks.evaluateAll(bs => bs.map(b => b.offsetWidth))).toEqual(Array(4).fill(width));
    await expect.poll(() => strips.evaluateAll(cs => cs.map((c, i) =>
      window.canvasLabels(c).includes(String(1 + 4 * i).padStart(2, '0'))))).toEqual([true, true, true, true]);
    const colors = await strips.evaluateAll(cs => cs.map(c => {
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      return [[255, 110, 80], [244, 200, 59]].map(([r, g, b]) =>
        pixels.some((v, i) => i % 4 === 0 && v === r && pixels[i + 1] === g && pixels[i + 2] === b && pixels[i + 3] === 255));
    }));
    expect(colors).toEqual([[true, false], [true, true], [true, false], [true, false]]);
  };

  await expectScore('Bars', 192);
  await zoom.getByRole('button', { name: 'Journey' }).click();
  await expectScore('Journey', 112);
  await page.setViewportSize({ width: 390, height: 844 });
  await zoom.getByRole('button', { name: 'Detail' }).click();
  await expectScore('Detail', 336);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(await page.locator('#lanes').evaluate(lanes =>
    lanes.parentElement.scrollWidth > lanes.parentElement.clientWidth)).toBe(true);
});

test('Cover PNG downloads at 1080 × 1080 with the existing song metadata', async ({ page }) => {
  await page.locator('#tSong').click();
  await expect.poll(() => page.locator('.ptape').nth(1).evaluate(c =>
    window.canvasLabels(c).includes('05'))).toBe(true);
  const meta = await page.evaluate(() => app.coverMeta());
  expect(meta).toEqual({
    tot: 16, usedRows: [0, 1, 2], scale: '', title: 'Patch to Song',
    footer: '100 BPM  ·  16 bars (0:38)  ·  3 living sounds',
  });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Cover PNG' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('patch-to-song-cover.png');
  const png = await readFile(await download.path());
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1080]);
  expect(await page.evaluate(() => window.coverLabels)).toEqual(
    expect.arrayContaining(['GRAPHICAL TIMETABLE · SCORE PLATE', meta.footer]),
  );
  expect(await page.evaluate(() => app.coverMeta())).toEqual(meta);
});

test('30s Tape snapshots patch events and redraws the held loop at each speed', async ({ page }) => {
  const play = page.locator('#play');
  await play.click();
  await page.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.bar >= 1);
  const filter = page.locator('#p-filtCut');
  const before = await filter.inputValue();
  await filter.press('ArrowRight');
  expect(await filter.inputValue()).not.toBe(before);
  const filterEvent = await page.evaluate(() =>
    app.tapeLog.findLast(e => e.kind === 'knob' && e.label === 'Filter'));
  expect(filterEvent).toEqual({ t: expect.any(Number), kind: 'knob', label: 'Filter' });
  await play.click();
  await page.locator('#back').click();
  const tape = page.locator('#bigTape');
  await expect(tape).toBeVisible();
  await expect(tape).toHaveCSS('height', '150px');
  await expect(page.locator('#eBars button:enabled').first()).toBeVisible();
  const snapshot = await page.evaluate(() => {
    const { events, startMs, endMs, len, sr } = app.past30;
    return { events, startMs, endMs, duration: len / sr * 1000 };
  });
  expect(snapshot.events).toContainEqual(filterEvent);
  expect(snapshot.startMs).toBeLessThanOrEqual(filterEvent.t);
  expect(snapshot.endMs).toBeGreaterThanOrEqual(filterEvent.t);
  expect(snapshot.endMs - snapshot.startMs).toBeCloseTo(snapshot.duration);
  await expect.poll(() => tape.evaluate(c => window.canvasLabels(c))).toEqual(
    expect.arrayContaining(['SIGNAL', 'GATE', 'PATCH', 'Filter']),
  );

  await page.locator('#loomHold').click();
  await expect(page.locator('#loomHold')).toHaveAttribute('aria-pressed', 'true');
  const speeds = page.getByRole('group', { name: 'Loop speed' });
  for (const name of ['−1×', '0.5×', '1×', '2×']) {
    const speed = speeds.getByRole('button', { name, exact: true });
    // Compare immediately on the same frame so playhead motion cannot satisfy the check.
    const redrew = await speed.evaluate(button => {
      const canvas = document.querySelector('#bigTape');
      const before = canvas.toDataURL();
      button.click();
      return canvas.toDataURL() !== before;
    });
    expect(redrew).toBe(true);
    await expect(speed).toHaveAttribute('aria-pressed', 'true');
    await expect(speeds.locator('[aria-pressed="true"]')).toHaveCount(1);
  }
  await speeds.getByRole('button', { name: '2×', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#rewind')).toBeHidden();
  await expect(page.locator('#back')).toBeFocused();
});
