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
  const patchSvg = stagePage.locator('.st-network svg');
  const junctionSvg = stagePage.locator('.st-junction svg');
  await expect(patchSvg).toBeVisible();
  await expect(junctionSvg).toBeVisible();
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
  await expect(patchSvg.locator('path[data-cable="seq.acc>filter.mod"][d]')).toBeVisible();

  await macPage.click('#cue1');
  await expect(stagePage.getByRole('region', { name: 'Pattern and beat' }).locator('.st-meta')).toHaveText('Playing A → B next bar');
  await expect(junctionSvg).toContainText(/next bar/i);
  await expect(stagePage.locator('button')).toHaveCount(1);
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

test('stage lights the filter for a companion and fits the projector layout', async ({ context, appURL }) => {
  const page = await context.newPage();
  await page.goto(appURL + 'stage.html');
  await page.evaluate(() => window.__stagePush({
    playing: true,
    mode: 'song',
    bpm: 120,
    current: 0,
    queued: null,
    step: 7,
    fill: false,
    preset: 'Custom patch',
    cables: [{
      id: 'seq.acc>filter.mod',
      from: 'seq.acc',
      to: 'filter.mod',
      label: 'Sequencer Accent → Filter Sweep',
      role: 'mod',
    }],
    players: [{
      id: 'p1',
      name: 'Player 1',
      role: 'Remote',
      online: true,
      active: [{ kind: 'synth', label: 'Synth XY' }],
    }],
  }));

  await expect(page.locator('.st-pill.live')).toHaveText('Live · Song');
  await expect(page.locator('.st-network svg [data-module="filter"]')).toContainText('P1 · Synth');
  await expect(page.locator('[data-player="p1"].is-active')).toContainText('P1');
  await expect(page.locator('[data-player="p1"].is-active')).toContainText('Synth XY');
  await expect(page.locator('button')).toHaveCount(1);

  for (const viewport of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }, { width: 900, height: 720 }]) {
    await page.setViewportSize(viewport);
    const fits = await page.locator('.st-patch-card').evaluate(card => {
      const bounds = card.getBoundingClientRect();
      const diagram = card.querySelector('svg').getBoundingClientRect();
      const legend = card.querySelector('.st-cables').getBoundingClientRect();
      return bounds.bottom <= innerHeight && diagram.height > 0 &&
        diagram.left >= bounds.left && diagram.right <= bounds.right &&
        diagram.top >= bounds.top && diagram.bottom <= legend.top && legend.bottom <= bounds.bottom;
    });
    expect(fits, `patch layout at ${viewport.width}×${viewport.height}`).toBe(true);
  }
  await page.close();
});
