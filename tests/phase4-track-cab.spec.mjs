import { expect, test } from './app-fixture.mjs';

const desktop = { width: 1366, height: 768 };
const phone = { width: 390, height: 844 };
const viewports = [
  desktop, phone, { width: 820, height: 1180 }, { width: 1024, height: 768 },
  { width: 1440, height: 900 }, { width: 1728, height: 1117 },
];
test.use({ viewport: desktop, launchOptions: { executablePath: process.env.CHROMIUM_PATH } });

async function expectNoOverflow(page, selector = 'html') {
  await expect.poll(() => page.locator(selector).evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
}

test('Track switches the cable geometry and preserves the patch and Trace the Signal', async ({ page }) => {
  const toggle = page.locator('#wireModeBtn');
  const mods = page.locator('#mods');
  const paths = page.locator('#wires .cord-main');
  const readPaths = () => paths.evaluateAll(els => els.map(el => el.getAttribute('d')));
  const savedSong = await page.evaluate(() => app.S);

  for (const viewport of [desktop, phone]) {
    await page.setViewportSize(viewport);
    await expectNoOverflow(page);
    await expect(toggle).toBeVisible();
    await expect(page.locator('#wildBtn')).toBeVisible();
    const button = await toggle.boundingBox();
    const wild = await page.locator('#wildBtn').boundingBox();
    expect(button.height).toBeGreaterThanOrEqual(32);
    expect(button.x + button.width).toBeLessThanOrEqual(wild.x);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => app.ui.wireMode)).toBe('cables');
    expect((await readPaths()).every(d => /[QC]/.test(d))).toBe(true);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(mods).toHaveClass(/\btrack-mode\b/);
    const trackPaths = await readPaths();
    expect(trackPaths.length).toBeGreaterThan(0);
    expect(trackPaths.every(d => /^M[-\d.e L]+$/.test(d))).toBe(true);
    await expect(page.locator('#wires .track-node')).toHaveCount(trackPaths.length * 2);
    for (const cable of await paths.and(page.locator('.sound')).all()) {
      await expect(cable).toHaveCSS('stroke', 'rgb(255, 110, 80)');
    }
    for (const jack of ['osc.out', 'filter.out', 'amp.out', 'fx.out', 'filter.in', 'amp.in', 'fx.in', 'out.in']) {
      await expect(page.locator(`[data-j="${jack}"] i`)).toHaveCSS('border-top-color', 'rgb(255, 110, 80)');
    }
    await expectNoOverflow(page);
    if (viewport === phone) {
      const pan = page.locator('#patch .pan');
      expect(await pan.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(318);
    }

    await page.locator('#m-osc h3').hover({ position: { x: 12, y: 6 } });
    await page.keyboard.down('Shift');
    await page.mouse.down();
    await expect(mods).toHaveClass(/\btracing\b/);
    await expect(page.locator('#patchBay > span')).toHaveText(/^TRACE · /);
    await expect(page.locator('.cord-main[data-c="osc.out>filter.in"]')).toHaveClass(/\btrace-on\b/);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(mods).not.toHaveClass(/\btracing\b/);
    await expect(page.locator('#patchBay > span')).toHaveText('Patch bay');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(mods).not.toHaveClass(/\btrack-mode\b/);
    expect((await readPaths()).every(d => /[QC]/.test(d))).toBe(true);
    await expect(page.locator('#wires .track-node')).toHaveCount(0);
  }

  for (const viewport of viewports.slice(2)) {
    await page.setViewportSize(viewport);
    await expectNoOverflow(page);
    await toggle.click();
    await expectNoOverflow(page);
    await toggle.click();
  }

  await page.setViewportSize(desktop);
  await toggle.click();
  const oscCable = '[data-c="osc.out>filter.in"]';
  await page.locator('.hit' + oscCable).press('Enter');
  const mute = page.locator('#cablePop .mute-btn');
  await mute.hover();
  await page.mouse.down();
  await expect(page.locator('.cord-main' + oscCable)).toHaveClass(/\bmuted\b/);
  await page.mouse.up();
  await expect(page.locator('.cord-main' + oscCable)).not.toHaveClass(/\bmuted\b/);
  await page.locator('#cablePop .xbtn').click();
  await page.locator('#wildBtn').click();
  const wild = page.locator('.cord-main.wild');
  await expect(wild).toHaveAttribute('d', /^M[-\d.e L]+$/);
  await page.locator('#wildPop').getByRole('button', { name: 'Pull out' }).click();
  await expect(wild).toHaveCount(0);
  await toggle.click();

  expect(await page.evaluate(() => app.S)).toEqual(savedSong);
  await expect(page.locator('#undo')).toBeDisabled();

  await page.locator('#preset').selectOption('Dub echo');
  const lfoCable = page.locator('.cord-main[data-c="lfo.out>fx.mod"]');
  await expect(lfoCable).toHaveCSS('stroke', 'rgb(94, 185, 240)');
  await toggle.click();
  await expect(lfoCable).toHaveCSS('stroke', 'rgb(94, 185, 240)');
});

test('Cab levers send momentary whole-mix filters without editing the song', async ({ page }) => {
  await page.evaluate(() => {
    window.perfMessages = [];
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (message, ...rest) {
      if (message?.t === 'perf') window.perfMessages.push(message);
      return post.call(this, message, ...rest);
    };
  });
  const lastMessage = () => page.evaluate(() => window.perfMessages.at(-1));
  const savedSong = await page.evaluate(() => app.S);
  await page.locator('#tPerform').click();
  const brake = page.locator('#perfBrake');
  const wash = page.locator('#perfWash');

  await brake.hover();
  await page.mouse.down();
  await expect(brake).toHaveAttribute('aria-pressed', 'true');
  await expect(wash).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(lastMessage).toEqual({ t: 'perf', on: true, cut: 220, res: 0.42 });
  await expect(page.locator('#shapeValues')).toContainText('220Hz');
  await page.mouse.up();
  await expect(brake).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(lastMessage).toEqual({ t: 'perf', on: false });

  await wash.focus();
  await page.keyboard.down('Space');
  await expect(wash).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(lastMessage).toEqual({ t: 'perf', on: true, cut: 4800, res: 0.78 });
  expect(await page.evaluate(() => app.ui.playing)).toBe(false);
  await page.keyboard.press('Escape');
  await page.keyboard.up('Space');
  await expect(wash).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(lastMessage).toEqual({ t: 'perf', on: false });

  await brake.focus();
  await page.keyboard.down('Enter');
  await expect(brake).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#perfXY').click();
  await page.keyboard.up('Enter');
  await expect(brake).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(lastMessage).toEqual({ t: 'perf', on: false });

  expect(await page.evaluate(() => app.S)).toEqual(savedSong);
  await expect(page.locator('#undo')).toBeDisabled();
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await expectNoOverflow(page);
    await expectNoOverflow(page, '#perfBar');
  }
});
