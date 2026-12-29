import { test, expect, loadApp } from './app-fixture.mjs';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH } });

test('watch-only stage view syncs live from Patch to song via BroadcastChannel and Sequencer Accent patches cleanly', async ({ context, appURL }) => {
  const macPage = await context.newPage();
  const stagePage = await context.newPage();
  await macPage.setViewportSize({ width: 1440, height: 900 });
  await stagePage.setViewportSize({ width: 1280, height: 720 });

  await loadApp(macPage, appURL);
  await stagePage.goto(appURL + 'stage.html');

  // Stage view greets host and receives initial snapshot immediately
  await expect(stagePage.locator('.st-pill.readonly')).toHaveText('Watch only');
  await expect(stagePage.locator('.st-top')).toContainText('100 BPM');
  await expect(stagePage.locator('button')).toHaveCount(1); // strictly watch-only (Fullscreen only)

  // Switch Sequencer to Accent mode, edit step 1 accent, and verify p.acc is omitted when back at 100%
  await macPage.click('#seqMode');
  await expect(macPage.locator('#seqMode')).toHaveAttribute('aria-pressed', 'true');
  await expect(macPage.locator('#m-seq')).toHaveClass(/\bacc-mode\b/);
  await macPage.locator('#n0').evaluate((r) => {
    r.value = '40';
    r.dispatchEvent(new Event('input', { bubbles: true }));
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(await macPage.evaluate(() => app.S.patch.p.acc?.[0])).toBe(0.4);
  await expect(macPage.locator('#g0')).toHaveText('40%');

  // Patch Sequencer Accent -> Filter Sweep
  await macPage.click('[data-j="seq.acc"]');
  await macPage.click('[data-j="filter.mod"]');
  expect(await macPage.evaluate(() => app.S.patch.cables)).toContain('seq.acc>filter.mod');

  // Play loop and confirm Stage View reflects live playback + new Accent cable
  await macPage.click('#play');
  await expect(stagePage.locator('.st-pill.live')).toContainText('Live · Loop');
  await expect(stagePage.locator('.st-cables')).toContainText('Sequencer Accent → Filter Sweep');
  await macPage.click('#play');

  // Undo unplugs seq.acc>filter.mod cleanly, and returning accent to 100% removes p.acc
  await macPage.click('#undo');
  expect(await macPage.evaluate(() => app.S.patch.cables)).not.toContain('seq.acc>filter.mod');
  await macPage.locator('#n0').evaluate((r) => {
    r.value = '100';
    r.dispatchEvent(new Event('input', { bubbles: true }));
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(await macPage.evaluate(() => app.S.patch.p.acc)).toBeUndefined();

  await stagePage.close();
  await macPage.close();
});
