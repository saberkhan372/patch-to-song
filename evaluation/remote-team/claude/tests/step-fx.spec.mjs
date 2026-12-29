import { test, expect, loadApp } from './app-fixture.mjs';

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  viewport: { width: 1366, height: 950 },
  hasTouch: true,
});
test.describe.configure({ timeout: 30000 });

test('FX step brush marks a single hit, preserves Undo/Redo, Copy, and Clear', async ({ page: p }) => {
  await p.click('#fxStepBrush');
  await expect(p.locator('#fxStepBrush')).toHaveAttribute('aria-pressed', 'true');
  // Mark snare (row 1), step 12 (beat 4)
  const cell = p.locator('#grid button[data-r="1"][data-s="12"]');
  await cell.click();
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
  await expect(cell).toHaveClass(/\bfxs\b/);
  expect(await p.evaluate(() => !!(app.S.fxSteps?.[0]?.[1] & (1 << 12)))).toBe(true);

  // Undo restores fxSteps cleanly
  await p.click('#undo');
  expect(await p.evaluate(() => !!(app.S.fxSteps?.[0]?.[1] & (1 << 12)))).toBe(false);
  await p.click('#appMenu summary');
  await p.click('#redo');
  expect(await p.evaluate(() => !!(app.S.fxSteps?.[0]?.[1] & (1 << 12)))).toBe(true);

  // Copy to B preserves fxSteps on Pattern B
  await p.click('#copyP');
  expect(await p.evaluate(() => !!(app.S.fxSteps?.[1]?.[1] & (1 << 12)))).toBe(true);

  // Clear Pattern A clears fxSteps on Pattern A without touching Pattern B, and Undo restores it
  await p.click('#clearP');
  expect(await p.evaluate(() => app.S.fxSteps?.[0]?.[1] || 0)).toBe(0);
  expect(await p.evaluate(() => !!(app.S.fxSteps?.[1]?.[1] & (1 << 12)))).toBe(true);
  await p.click('#undo');
  expect(await p.evaluate(() => !!(app.S.fxSteps?.[0]?.[1] & (1 << 12)))).toBe(true);
});

test('Smart Chop remaps fxSteps onto the target slice steps and Undo restores them', async ({ page: p }) => {
  // Catch a 1-bar phrase onto Pad 4, put a hit on step 0 with fxSteps marked, then chop into 2 equal slices
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.bar >= 1);
  await p.click('#capture');
  await expect(p.locator('#pad3')).toHaveClass(/living/);
  await p.click('#play');

  await p.click('#fxStepBrush');
  await p.locator('#grid button[data-r="3"][data-s="0"]').click();
  expect(await p.evaluate(() => !!(app.S.fxSteps?.[0]?.[3] & 1))).toBe(true);

  await p.click('#pad3');
  await p.click('#chopBtn');
  await p.click('#slEqual');
  await p.click('#slN2');
  await p.click('#slGo');

  // Slice 1 (Pad 4) at step 0 must retain the fxSteps mark
  const remapped = await p.evaluate(() => ({
    pad3Pat: app.S.pats[0][3],
    pad4Pat: app.S.pats[0][4],
    pad3Fx: app.S.fxSteps?.[0]?.[3] || 0,
    pad4Fx: app.S.fxSteps?.[0]?.[4] || 0,
  }));
  expect(remapped.pad3Fx & 1).toBe(1);

  // One Undo restores pre-chop state cleanly
  await p.click('#undo');
  expect(await p.evaluate(() => !!(app.S.fxSteps?.[0]?.[3] & 1))).toBe(true);
});

test('.patchsong export/import preserves fxSteps in a clean browser context', async ({ page: p, browser, appURL }) => {
  await p.click('#fxStepBrush');
  await p.locator('#grid button[data-r="1"][data-s="12"]').click();

  await p.click('#appMenu summary');
  await p.click('#myProjects');
  await expect(p.locator('#projectName')).toBeVisible();
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#exportProject')]);
  const filePath = await dl.path();

  const clean = await browser.newContext({ viewport: { width: 1366, height: 950 }, hasTouch: true });
  try {
    const p2 = await clean.newPage();
    await loadApp(p2, appURL);
    await p2.click('#appMenu summary');
    await p2.click('#myProjects');
    await Promise.all([p2.waitForEvent('load'), p2.setInputFiles('#importProjectFile', filePath)]);
    await p2.waitForFunction(() => window.app?.ui.ready);
    expect(await p2.evaluate(() => !!(app.S.fxSteps?.[0]?.[1] & (1 << 12)))).toBe(true);
  } finally {
    await clean.close();
  }
});

const marks = (p, pat, r) => p.evaluate(([pat, r]) => [app.S.pats[pat][r], app.S.acc[pat][r], app.S.fxSteps[pat][r]], [pat, r]);
const bit = (...s) => s.reduce((a, k) => a | (1 << k), 0);
const step = (p, r, s) => p.locator(`#grid button[data-r="${r}"][data-s="${s}"]`);

test('FX and Accent live on the same step without wiping each other', async ({ page: p }) => {
  await step(p, 1, 4).click({ modifiers: ['Shift'] });
  await step(p, 1, 4).click({ modifiers: ['Alt'] });
  expect(await marks(p, 0, 1)).toEqual([bit(4, 12), bit(4), bit(4)]);
  await expect(step(p, 1, 4)).toHaveAttribute('aria-label', 'Snare, step 5, accented, FX send');
  // The brushes take turns, and a second tap takes the mark off but leaves the hit
  await p.click('#accBrush'); await p.click('#fxStepBrush');
  await expect(p.locator('#accBrush')).toHaveAttribute('aria-pressed', 'false');
  await step(p, 1, 4).click();
  expect(await marks(p, 0, 1)).toEqual([bit(4, 12), bit(4), 0]);
  await step(p, 1, 4).click();
  await p.click('#accBrush');
  await expect(p.locator('#fxStepBrush')).toHaveAttribute('aria-pressed', 'false');
  await step(p, 1, 4).click(); // accent off, FX stays
  expect(await marks(p, 0, 1)).toEqual([bit(4, 12), 0, bit(4)]);
  await p.click('#accBrush');
  await step(p, 1, 4).click(); // hit off takes the mark with it
  await step(p, 1, 4).click();
  expect(await marks(p, 0, 1)).toEqual([bit(4, 12), 0, 0]);
});

test('Marking an empty step turns it on, works from the keyboard, and lights the FX button', async ({ page: p }) => {
  await expect(p.locator('#fxBtn')).toHaveText('FX');
  await p.locator('#fxStepBrush').press('Enter');
  await step(p, 1, 6).press('Enter');
  expect(await marks(p, 0, 1)).toEqual([bit(4, 6, 12), 0, bit(6)]);
  await expect(p.locator('#fxBtn')).toHaveClass(/hot/);
  await p.click('#undo');
  expect(await marks(p, 0, 1)).toEqual([bit(4, 12), 0, 0]);
  await expect(p.locator('#fxBtn')).not.toHaveClass(/hot/);
});

test('A Pencil sweep paints FX in one Undo and keeps accents; a cancelled sweep changes nothing', async ({ page: p }) => {
  await step(p, 1, 4).click({ modifiers: ['Shift'] });
  await p.click('#fxStepBrush');
  const sweep = (end) => p.evaluate((end) => {
    const at = (s) => { const r = document.querySelector(`#grid button[data-r="1"][data-s="${s}"]`).getBoundingClientRect(); return { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }; };
    const fire = (el, type, s) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'pen', isPrimary: true, pressure: 0.3, button: 0, ...at(s) }));
    const grid = document.getElementById('grid'); grid.setPointerCapture = () => {};
    fire(document.querySelector('#grid button[data-r="1"][data-s="3"]'), 'pointerdown', 3);
    for (const s of [4, 5, 6]) fire(grid, 'pointermove', s);
    fire(grid, end, 6);
  }, end);
  await sweep('pointercancel');
  expect(await marks(p, 0, 1)).toEqual([bit(4, 12), bit(4), 0]);
  await sweep('pointerup');
  expect(await marks(p, 0, 1)).toEqual([bit(3, 4, 5, 6, 12), bit(4), bit(3, 4, 5, 6)]);
  await p.click('#undo');
  expect(await marks(p, 0, 1)).toEqual([bit(4, 12), bit(4), 0]);
});

test('Bypassed Pad FX says why a marked step is dry and offers to turn it on', async ({ page: p }) => {
  await p.evaluate(() => { app.S.fx.on = false; });
  await step(p, 1, 4).click({ modifiers: ['Alt'] });
  await expect(p.locator('#note')).toContainText('Pad FX is bypassed');
  await p.getByRole('button', { name: 'Turn on Pad FX' }).click();
  expect(await p.evaluate(() => app.S.fx.on)).toBe(true);
  await expect(p.locator('#note')).toBeHidden();
});

test('The hand bar marks steps too, and a song link carries them', async ({ page: p, context, appURL }) => {
  await p.click('#pad1'); await p.click('#mSteps'); await p.click('#fxStepBrush');
  await p.click('#handSteps button[data-hs="12"]');
  await expect(p.locator('#handSteps button[data-hs="12"]')).toHaveClass(/fxs/);
  expect(await marks(p, 0, 1)).toEqual([bit(4, 12), 0, bit(12)]);
  const code = await p.evaluate(() => app.encodeSongPayload().code);
  const p2 = await context.browser().newPage();
  await loadApp(p2, appURL);
  expect(await p2.evaluate((c) => app.decodeSongUrl('#song=' + c).data.fxSteps[0][1], code)).toBe(1 << 12);
  await p2.close();
});

for (const [w, h] of [[320, 640], [390, 844], [768, 1024], [1024, 768], [1180, 820], [1366, 950]])
  test(`FX step can be seen and pressed at ${w}x${h}`, async ({ page: p }) => {
    await p.setViewportSize({ width: w, height: h });
    if (!(await p.locator('#patTools').isVisible())) await p.click('#tPads');
    const b = p.locator('#fxStepBrush');
    await b.scrollIntoViewIfNeeded({ timeout: 5000 });
    await b.click();
    await expect(b).toHaveAttribute('aria-pressed', 'true');
    const o = await p.evaluate(() => {
      const box = document.getElementById('patTools').getBoundingClientRect(), kids = [...document.querySelectorAll('#patTools button,#patTools label')].filter((e) => e.offsetWidth).map((e) => e.getBoundingClientRect());
      return { out: kids.filter((r) => r.right > innerWidth + 1 || r.left < -1).length, over: kids.some((a, i) => kids.some((c, j) => j > i && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1)), page: document.documentElement.scrollWidth <= innerWidth + 1, tall: box.height };
    });
    expect(o).toMatchObject({ out: 0, over: false, page: true });
  });
