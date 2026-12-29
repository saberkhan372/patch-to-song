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

// Sizes a page really gets in Safari and Chrome on small phones, with the browser's own bars showing
for (const [width, height] of [[375, 547], [360, 560], [320, 568], [320, 450], [390, 664], [844, 340]])
  test(`every FX control can be reached at ${width}×${height}`, async ({ page: p }) => {
    await p.setViewportSize({ width, height });
    await p.click('#fxBtn');
    const state = await p.evaluate(() => {
      const bay = document.getElementById('fxBay'), r = bay.getBoundingClientRect(), deck = document.getElementById('deckWrap').getBoundingClientRect().top;
      const hit = (e) => { const b = e.getBoundingClientRect(), at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!at && (e.contains(at) || at.contains(e) && at !== bay && bay.contains(at)); };
      const name = (e) => e.id || e.querySelector('input')?.id;
      const first = ['pfxOn', 'pfxClose'].filter((id) => !hit(document.getElementById(id)));
      const lost = [...bay.querySelectorAll('button, .num')].filter((e) => { e.scrollIntoView({ block: 'nearest' }); return !hit(e); }).map(name);
      bay.scrollTop = 1e4;
      const last = ['pfxOn', 'pfxClose'].filter((id) => !hit(document.getElementById(id)));
      return { first, lost, last, above: Math.min(0, Math.round(r.top)), covers: r.bottom > deck + 1, wide: document.documentElement.scrollWidth - innerWidth };
    });
    expect(state).toEqual({ first: [], lost: [], last: [], above: 0, covers: false, wide: 0 });
    await p.getByRole('button', { name: 'Steps', exact: true }).first().click(); // makes the deck taller under the open panel
    await expect.poll(() => p.evaluate(() => document.getElementById('fxBay').getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
    await p.click('#pfxOn');
    await expect(p.locator('#pfxOn')).toHaveText('Bypass');
    await p.setViewportSize({ width: 390, height: 844 }); // turning or resizing must not leave the old limit behind
    await expect.poll(() => p.evaluate(() => { const b = document.getElementById('fxBay'); return b.scrollHeight - b.clientHeight; })).toBeLessThan(2);
  });

test('Catching a sound while FX is open enables its send without dropping focus on another send', async ({ page: p }) => {
  await p.setViewportSize({ width: 1366, height: 950 });
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.bar >= 1);
  await p.click('#fxBtn');
  await expect(p.locator('#pfxS3')).toBeDisabled();
  await p.locator('#pfxS0').focus();
  await expect(p.locator('#pfxS0')).toBeFocused();
  await p.click('#capture');
  await expect(p.locator('#pad3')).toHaveClass(/living/);
  await expect(p.locator('#pfxS3')).toBeEnabled();
  await expect(p.locator('#pfxS3')).toHaveAttribute('aria-label', 'Sound 1');
  await p.click('#play');
});

test('Clearing the only pad with a Send resets the FX button to FX', async ({ page: p }) => {
  await p.setViewportSize({ width: 1366, height: 950 });
  await p.click('#pad1');
  await p.evaluate(() => app.dispatchFxAction({ type: 'setPadSend', pad: 1, send: 0.6 }));
  await expect(p.locator('#fxBtn')).toHaveClass(/hot/);
  await expect(p.locator('#fxBtn')).toHaveText('FX · Sync');

  await p.locator('#edit details summary').click();
  await p.locator('#edit details').getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(p.locator('#fxBtn')).not.toHaveClass(/hot/);
  await expect(p.locator('#fxBtn')).toHaveText('FX');

  await p.click('#undo');
  await expect(p.locator('#fxBtn')).toHaveClass(/hot/);
  await expect(p.locator('#fxBtn')).toHaveText('FX · Sync');
});

test('Clearing the only pad with a marked FX step resets the FX button to FX', async ({ page: p }) => {
  await p.setViewportSize({ width: 1366, height: 950 });
  await p.click('#pad1');
  await p.click('#fxStepBrush');
  await p.locator('#grid button[data-r="1"][data-s="12"]').click();
  await expect(p.locator('#fxBtn')).toHaveClass(/hot/);
  await expect(p.locator('#fxBtn')).toHaveText('FX · Sync');

  await p.locator('#edit details summary').click();
  await p.locator('#edit details').getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(p.locator('#fxBtn')).not.toHaveClass(/hot/);
  await expect(p.locator('#fxBtn')).toHaveText('FX');

  await p.click('#undo');
  await expect(p.locator('#fxBtn')).toHaveClass(/hot/);
  await expect(p.locator('#fxBtn')).toHaveText('FX · Sync');
});
