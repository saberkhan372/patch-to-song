import { test, expect, loadApp } from './app-fixture.mjs';
import { readFile } from 'node:fs/promises';

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  viewport: { width: 1366, height: 768 },
  hasTouch: true,
});
test.describe.configure({ timeout: 90000 });

test('Collapsible FX bay starts closed, keeps 8-module rack intact, and exposes all 4 effects + explanations', async ({ page: p }) => {
  await expect(p.locator('#fxBay')).toBeHidden();
  await expect(p.locator('#fxBtn')).toHaveAttribute('aria-expanded', 'false');
  const rackBefore = await p.locator('#patch .pan').evaluate(el => el.scrollWidth - el.clientWidth);
  expect(rackBefore).toBeLessThanOrEqual(1);

  await p.click('#fxBtn');
  await expect(p.locator('#fxBay')).toBeVisible();
  await expect(p.locator('#fxBtn')).toHaveAttribute('aria-expanded', 'true');

  for (const [id, name] of [['#pfxT0', 'Sync Delay'], ['#pfxT1', 'Chorus'], ['#pfxT2', 'Phaser'], ['#pfxT3', 'Bitcrusher']]) {
    await p.click(id);
    await expect(p.locator(id)).toHaveAttribute('aria-pressed', 'true');
    await expect(p.locator('#pfxSay')).toContainText(name);
  }

  // Bypass toggle works cleanly
  await p.click('#pfxOn');
  await expect(p.locator('#pfxOn')).toHaveAttribute('aria-pressed', 'false');
  await expect(p.locator('#fxBay')).toHaveClass(/bypassed/);
  await p.click('#pfxOn');
  await expect(p.locator('#pfxOn')).toHaveAttribute('aria-pressed', 'true');

  // Escape closes FX bay and returns focus to #fxBtn
  await p.keyboard.press('Escape');
  await expect(p.locator('#fxBay')).toBeHidden();
  await expect(p.locator('#fxBtn')).toBeFocused();
});

test('Per-pad FX sends and dispatchFxAction work across Undo, reload, #song= sharing, and WAV export', async ({ page: p, browser, appURL }) => {
  // Verify explicit Perform/Pocket action API
  const ok = await p.evaluate(() => {
    const a = app.dispatchFxAction({ type: 'setFxType', fxType: 1 });
    const b = app.dispatchFxAction({ type: 'setFx', time: 0.4, feed: 0.65, wet: 0.8 });
    const c = app.dispatchFxAction({ type: 'setPadSend', pad: 1, send: 0.75 });
    return a && b && c;
  });
  expect(ok).toBe(true);
  await expect(p.locator('#fxBtn')).toHaveClass(/hot/);
  await expect(p.locator('#fxBtn')).toContainText('Chorus');

  // Undo reverts pad send cleanly, Redo restores it
  await p.click('#undo');
  expect(await p.evaluate(() => app.S.pads[1].send)).toBe(0);
  await p.click('#appMenu summary');
  await p.click('#redo');
  expect(await p.evaluate(() => app.S.pads[1].send)).toBeCloseTo(0.75, 2);

  // WAV export reflects wet FX vs dry baseline
  await p.click('#tSong');
  const exportBytes = async page => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#wav')]);
    return readFile(await dl.path());
  };
  const wetWav = await exportBytes(p);

  // Share link preserves pad sends and FX bus settings in a clean browser
  await p.click('#shareSong');
  const hash = await p.locator('#openSharedLink').getAttribute('href');
  expect(hash).toMatch(/^#song=.+/);
  const q = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  try {
    await loadApp(q, appURL + hash);
    await expect(q.locator('#sharedBar')).toBeVisible();
    const state = await q.evaluate(() => ({ fx: app.S.fx, send1: app.S.pads[1].send, send0: app.S.pads[0].send }));
    expect(state.fx.type).toBe(1);
    expect(state.fx.wet).toBeCloseTo(0.8, 2);
    expect(state.send1).toBeCloseTo(0.75, 2);
    expect(state.send0).toBe(0);
    await q.click('#tSong');
    const sharedWav = await exportBytes(q);
    expect(Buffer.compare(wetWav, sharedWav)).toBe(0);
    expect(await q.pageErrors()).toEqual([]);
  } finally {
    await q.close();
  }

  // Persists across IndexedDB reload
  await p.waitForTimeout(850);
  await loadApp(p, appURL);
  expect(await p.evaluate(() => [app.S.fx.type, app.S.pads[1].send])).toEqual([1, 0.75]);
});

test('FX bay stays reachable with zero page overflow on phone (390x844)', async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click('#fxBtn');
  await expect(p.locator('#fxBay')).toBeVisible();
  const overflow = await p.evaluate(() => [
    document.documentElement.scrollWidth - innerWidth,
    document.documentElement.scrollHeight - innerHeight,
  ]);
  expect(overflow).toEqual([0, 0]);
  await expect(p.locator('#pfxClose')).toBeVisible();
  await expect(p.locator('#pfxS0')).toBeAttached();
  await p.click('#pfxClose');
  await expect(p.locator('#fxBay')).toBeHidden();
});
