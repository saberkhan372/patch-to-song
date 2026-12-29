import { test as base, expect, loadApp } from './app-fixture.mjs';

const test = base.extend({
  page: async ({ page, appURL }, use) => {
    await page.addInitScript(() => {
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (m, ...rest) {
        if (m?.t === 'patch') window.heardPatch = JSON.parse(JSON.stringify(m.patch));
        return post.call(this, m, ...rest);
      };
    });
    await loadApp(page, appURL);
    await use(page);
  },
});

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH }, viewport: { width: 1440, height: 900 } });

test('Oscillator Noise knob blends noise, deletes cleanly at 0%, and supports Undo', async ({ page: p }) => {
  const slider = p.locator('#p-oscNoise');
  await expect(slider).toBeVisible();
  expect(await p.evaluate(() => app.S.patch.p.oscNoise)).toBeUndefined();

  await slider.evaluate(r => {
    r.value = '500';
    r.dispatchEvent(new Event('input', { bubbles: true }));
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(await p.evaluate(() => app.S.patch.p.oscNoise)).toBeCloseTo(0.5, 2);

  await slider.evaluate(r => {
    r.value = '0';
    r.dispatchEvent(new Event('input', { bubbles: true }));
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(await p.evaluate(() => app.S.patch.p.oscNoise)).toBeUndefined();

  await p.click('#undo');
  expect(await p.evaluate(() => app.S.patch.p.oscNoise)).toBeCloseTo(0.5, 2);
  expect(await p.pageErrors()).toEqual([]);
});

test('Pattern Wander protects beats 1 and 3, highlights touched steps, and keeps Go back / Keep Undo-clean', async ({ page: p }) => {
  const before = await p.evaluate(() => JSON.stringify([app.S.pats[0], app.S.acc[0], app.S.fxSteps[0]]));
  const beforeBeats13 = await p.evaluate(() => app.S.pats[0].map(m => m & ((1 << 0) | (1 << 8))));

  await p.click('#wanderBtn');
  await expect(p.locator('#wanderBar')).toBeVisible();
  await expect(p.locator('#wanderBtn')).toHaveAttribute('aria-pressed', 'true');
  expect(await p.locator('#undo').isDisabled()).toBe(true);

  // Move slider up to 85% to exercise both shifts and flips
  await p.locator('#wanderAmt').evaluate(r => {
    r.value = '85';
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const afterBeats13 = await p.evaluate(() => app.S.pats[0].map(m => m & ((1 << 0) | (1 << 8))));
  expect(afterBeats13).toEqual(beforeBeats13);
  expect(await p.locator('#grid button.wandered').count()).toBeGreaterThan(0);
  expect(await p.locator('#undo').isDisabled()).toBe(true);

  // Go back restores exact pattern with zero Undo steps
  await p.click('#wanderBack');
  await expect(p.locator('#wanderBar')).toBeHidden();
  expect(await p.evaluate(() => JSON.stringify([app.S.pats[0], app.S.acc[0], app.S.fxSteps[0]]))).toBe(before);
  expect(await p.locator('#undo').isDisabled()).toBe(true);

  // Open again and Keep commits as exactly one Undo step
  await p.click('#wanderBtn');
  await p.locator('#wanderAmt').evaluate(r => {
    r.value = '75';
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const kept = await p.evaluate(() => JSON.stringify(app.S.pats[0]));
  await p.click('#wanderKeep');
  await expect(p.locator('#wanderBar')).toBeHidden();
  expect(await p.locator('#undo').isEnabled()).toBe(true);
  expect(await p.evaluate(() => JSON.stringify(app.S.pats[0]))).toBe(kept);

  await p.click('#undo');
  expect(await p.evaluate(() => JSON.stringify([app.S.pats[0], app.S.acc[0], app.S.fxSteps[0]]))).toBe(before);
  expect(await p.pageErrors()).toEqual([]);
});

test('connect() on existing cable clears phantom wildCable in engine (H1) and Ping the filter filters dead offers (M3)', async ({ page: p }) => {
  const beforeCables = await p.evaluate(() => [...app.S.patch.cables]);

  // H1: Start wild cable, then connect an already-existing cable (osc.out -> filter.in)
  await p.click('#wildBtn');
  await expect(p.locator('#wildPop')).toBeVisible();
  await expect.poll(() => p.evaluate(() => window.heardPatch?.cables?.length || 0)).toBeGreaterThan(beforeCables.length);
  await p.click('[data-j="osc.out"]');
  await p.click('[data-j="filter.in"]');
  await expect(p.locator('#wildPop')).toBeHidden();
  await expect.poll(() => p.evaluate(() => window.heardPatch?.cables)).toEqual(beforeCables);

  // M3: Load Drum Lab -> Ping the filter (no Oscillator or Amp in signal path)
  await p.selectOption('#preset', 'Ping the filter');
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    if (i === 0) await p.click('#wildBtn');
    else await p.locator('#wildPop').getByRole('button', { name: 'Another' }).click();
    const txt = await p.locator('#wildPop span').textContent();
    seen.add(txt);
    expect(txt).not.toContain('Oscillator');
    expect(txt).not.toContain('Amp');
  }
  expect(seen.size).toBeGreaterThan(0);
  await p.locator('#wildPop').getByRole('button', { name: 'Pull out' }).click();
  expect(await p.pageErrors()).toEqual([]);
});
