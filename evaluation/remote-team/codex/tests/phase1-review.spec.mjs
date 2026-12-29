import { test, expect, loadApp } from './app-fixture.mjs';

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  viewport: { width: 1366, height: 900 },
  hasTouch: true,
});
test.describe.configure({ timeout: 90000 });

const tone = p => p.evaluate(() => app.S.pads[0].patch.p.filtCut);

async function dragTone(p) {
  const r = await p.locator('#drumSculpt .num').nth(1).boundingBox();
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x - 80, y, { steps: 20 });
  await p.mouse.up();
  await p.waitForTimeout(300);
}

test('Drum drag commits once and persists after reload', async ({ page: p, appURL }) => {
  const before = await tone(p);
  await dragTone(p);
  const after = await tone(p);
  expect(await p.pageErrors()).toEqual([]);
  expect(await p.locator('#undo').isEnabled()).toBe(true);
  expect(after).not.toBe(before);
  await p.waitForTimeout(850);
  await loadApp(p, appURL);
  expect(await tone(p)).toBe(after);
});

test('One drag retains no more than one new drum buffer', async ({ page: p }) => {
  const count = () => p.evaluate(() => Object.keys(app.smp).length);
  const a = await count();
  await dragTone(p);
  const b = await count();
  expect(b - a).toBeLessThanOrEqual(1);
  expect(await p.evaluate(() => '_drumPrev0' in app.smp)).toBe(false);
});

test('Changing the drum underneath a living capture preserves shared pads and clean reload', async ({ page: p, browser, appURL }) => {
  await p.locator('#bpm').press('End');
  await p.getByRole('button', { name: '→ LFO', exact: true }).click();
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.bar >= 1);
  await p.click('#capture');
  await expect(p.locator('#pad3')).toHaveClass(/living/);
  await p.click('#play');
  await p.click('#pad0');

  const skipped = () => p.evaluate(() => app.encodeSongPayload().skipped);
  expect(await skipped()).toEqual([]);

  // Edit kick Tone directly
  await p.locator('#d-tone').press('ArrowLeft');
  expect(await skipped()).toEqual([]);

  // Also test deriving a second child from the ALREADY-EDITED kick, then switching kit to Electro
  await p.getByRole('button', { name: '→ LFO', exact: true }).click();
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.bar >= 1);
  await p.click('#capture');
  await expect(p.locator('#pad4')).toHaveClass(/living/);
  await p.click('#play');
  await p.click('#pad0');
  await p.selectOption('#kitPick', '2');
  expect(await skipped()).toEqual([]);

  // Open the shared link in a clean browser page and confirm both living children survive
  const code = await p.evaluate(() => app.encodeSongPayload().code);
  const q = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  try {
    await loadApp(q, appURL + '#song=' + code);
    await expect(q.locator('#sharedBar')).toBeVisible();
    const names = await q.evaluate(() => app.S.pads.filter(Boolean).map(x => x.name));
    expect(names).toHaveLength(5);
    expect(await q.pageErrors()).toEqual([]);
  } finally {
    await q.close();
  }
});

test('Direct edit and URL rebuild match bit-for-bit for every drum across all 4 kits', async ({ page: p }) => {
  const result = await p.evaluate(() => {
    const report = [];
    for (let kit = 0; kit < 4; kit++) {
      app.switchDrumKit(kit);
      for (let i = 0; i < 3; i++) app.editDrumPad(i, { tone: 3300, decay: 0.22, tune: -3 }, { commitNow: true });
      const payload = app.encodeSongPayload();
      const shared = app.decodeSongUrl('#song=' + payload.code);
      for (let i = 0; i < 3; i++) {
        const a = app.smp[app.S.pads[i].sid].d;
        const b = shared.localSmp[shared.data.pads[i].sid].d;
        let diff = 0;
        for (let j = 0; j < Math.min(a.length, b.length); j++) diff = Math.max(diff, Math.abs(a[j] - b[j]));
        report.push([kit, i, a.length, b.length, diff]);
      }
    }
    return report;
  });
  for (const [k, i, a, b, d] of result) {
    expect(a, `kit ${k} drum ${i} length`).toBe(b);
    expect(d, `kit ${k} drum ${i} diff`).toBe(0);
  }
});

test('Switch after clearing one starter slot keeps it cleared and keeps uncaptured patch warning', async ({ page: p }) => {
  await p.click('#edit summary');
  await p.locator('#edit .menu button').last().click();
  await p.click('#pad1');
  await p.selectOption('#kitPick', '2');
  expect(await p.evaluate(() => app.S.pads[0])).toBeNull();
  await p.click('#tSong');
  await expect(p.locator('#rule')).toContainText('Your patch is not on a pad yet');
});

test('Keyboard drum edit survives undo, redo and reload', async ({ page: p, appURL }) => {
  await p.selectOption('#kitPick', '2');
  const before = await tone(p);
  await p.locator('#d-tone').press('ArrowLeft');
  const after = await tone(p);
  expect(after).not.toBe(before);
  await p.click('#undo');
  expect(await tone(p)).toBe(before);
  await p.click('#appMenu summary');
  await p.click('#redo');
  expect(await tone(p)).toBe(after);
  await p.waitForTimeout(1000);
  await loadApp(p, appURL);
  expect(await tone(p)).toBe(after);
});

test('Touch tap on drum Tone has no page errors', async ({ page: p }) => {
  await p.setViewportSize({ width: 820, height: 1180 });
  if (!(await p.locator('#kitPick').isVisible())) await p.tap('#tPads');
  await p.locator('#drumSculpt .num').nth(1).tap();
  expect(await p.pageErrors()).toEqual([]);
});

test('Phone preset explanations fit without truncation or overflow', async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.selectOption('#preset', 'Acid 303');
  await expect(p.locator('#note')).toBeVisible();
  const size = await p.locator('#note span').evaluate(e => [
    e.clientWidth,
    e.scrollWidth,
    document.documentElement.scrollWidth - innerWidth,
    e.innerText,
  ]);
  expect(size[0]).toBeGreaterThanOrEqual(size[1]);
  expect(size[2]).toBe(0);
});

test('Sculpting returns with its kit after a reload, one Undo reverses a switch, and Reset drum clears it', async ({ page: p, appURL }) => {
  const drum = () => p.evaluate(() => { const q = app.S.pads[0]; let h = 0; for (const x of app.smp[q.sid].d) h = (h * 31 + Math.round(x * 1e6)) | 0; return [app.S.kit, q.name, q.patch.p.filtCut, h]; });
  await p.selectOption('#kitPick', '1');
  await dragTone(p);
  const mine = await drum();
  await p.selectOption('#kitPick', '3');
  await expect(p.locator('#note')).toContainText('808 Deep changes');
  expect((await drum())[1]).toBe('Dusty Kick');
  await p.click('#undo');
  expect(await drum()).toEqual(mine);
  await p.click('#pad0');
  await p.selectOption('#kitPick', '3');
  await p.waitForTimeout(850);
  await loadApp(p, appURL);
  await p.click('#pad0');
  await p.selectOption('#kitPick', '1');
  await expect(p.locator('#note')).toContainText('with your changes to 808 Kick');
  expect(await drum()).toEqual(mine);
  await p.click('#edit summary');
  await p.getByRole('button', { name: 'Reset drum', exact: true }).click();
  expect((await drum())[2]).toBe(2400);
  await p.click('#edit summary');
  await expect(p.getByRole('button', { name: 'Reset drum', exact: true })).toHaveCount(0);
  expect(await p.pageErrors()).toEqual([]);
});
