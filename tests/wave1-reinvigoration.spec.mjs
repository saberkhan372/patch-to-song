import { expect, test } from './app-fixture.mjs';

test.use({ viewport: { width: 1366, height: 768 }, launchOptions: { executablePath: process.env.CHROMIUM_PATH } });

test('Living Dares publish warmth and aspect until closed', async ({ page }) => {
  const bar = page.locator('#dareBar');
  await page.locator('#dareBtn').click();
  await expect(bar).toBeVisible();
  expect(await bar.evaluate(el => ({
    aspect: el.dataset.aspect,
    warmth: el.style.getPropertyValue('--warmth'),
  }))).toEqual(await page.evaluate(() => {
    const { warmth, solved } = app.ui.dare;
    return { warmth: String(warmth), aspect: solved ? 'clear' : warmth >= .45 ? 'caution' : 'danger' };
  }));
  await bar.getByRole('button', { name: 'Close living dare' }).click();
  await expect(bar).toBeHidden();
  expect(await bar.getAttribute('data-aspect')).toBeNull();
  expect(await bar.evaluate(el => el.style.getPropertyValue('--warmth'))).toBe('');
});

test('Ear Mode dims the Pattern Junction and restores it when toggled off', async ({ page }) => {
  const junction = page.locator('#patJunction');
  const ear = page.locator('#earBtn');
  await expect(junction).toBeVisible();
  await expect(junction).toHaveCSS('opacity', '1');
  await ear.click();
  await expect(page.locator('body')).toHaveClass(/\bear\b/);
  await expect.poll(async () => Number(await junction.evaluate(el => getComputedStyle(el).opacity))).toBeLessThan(1);
  await ear.click();
  await expect(page.locator('body')).not.toHaveClass(/\bear\b/);
  await expect(junction).toHaveCSS('opacity', '1');
});

test('a Pencil step stroke shows live pressure and clears the tip on lift', async ({ page }) => {
  const step = page.locator('#grid [data-s]:visible').first();
  await step.scrollIntoViewIfNeeded();
  const box = await step.boundingBox();
  const position = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  const tip = page.locator('#penTip');
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', ...position, pointerType: 'pen', button: 'left', buttons: 1, force: .72, clickCount: 1,
  });
  await expect(tip).toBeVisible();
  await expect(tip).toHaveClass(/\bfirm\b/);
  await expect(tip).toHaveAttribute('data-pressure', '1');
  expect(await tip.evaluate(el => el.style.getPropertyValue('--pen-p'))).toBe('0.720');
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', ...position, pointerType: 'pen', buttons: 1, force: .3,
  });
  expect(await tip.evaluate(el => el.style.getPropertyValue('--pen-p'))).toBe('0.300');
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', ...position, pointerType: 'pen', button: 'left', buttons: 0, clickCount: 1,
  });
  await expect(tip).toBeHidden();
  await expect(tip).not.toHaveClass(/\bfirm\b/);
  expect(await tip.getAttribute('data-pressure')).toBeNull();
  expect(await tip.evaluate(el => el.style.getPropertyValue('--pen-p'))).toBe('');
});

const loop = { connected: true, playing: true, mode: 'loop', slot: 0, peers: 2 };
const mixUp = { type: 'mix', down: false };
const mixDown = (cut, res) => ({ type: 'mix', down: true, x: Math.log(cut / 60) / Math.log(200), y: (res - .08) / .82 });

for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`Groove Cab levers fit and share the mix gesture at ${viewport.width}×${viewport.height}`, async ({ page, appURL }) => {
    await page.setViewportSize(viewport);
    const remoteURL = new URL('groove-test', appURL).href;
    await page.route(remoteURL, route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><link rel="stylesheet" href="theme.css"><style>body{margin:0}main{height:100dvh}</style><main></main>',
    }));
    await page.goto(remoteURL);
    await page.evaluate(async state => {
      const { mountRemote } = await import('./remote-panel.mjs');
      window.gestures = [];
      window.remote = mountRemote(document.querySelector('main'), gesture => gestures.push(gesture));
      remote.update(state);
    }, loop);
    if (viewport.width === 320) {
      await page.addStyleTag({ content: '.p2s-remote{font-family:Verdana,Geneva,sans-serif!important;font-size:16px!important;letter-spacing:.05em!important}' });
    }
    const brake = page.getByRole('button', { name: 'Brake', exact: true });
    const wash = page.getByRole('button', { name: 'Wash', exact: true });
    const xy = page.locator('[data-control=mix]');
    const row = page.locator('.rm-levers');
    await expect(row.locator('button')).toHaveCount(3);
    expect(await row.evaluate(el => {
      const parent = el.closest('.rm-left').getBoundingClientRect();
      const buttons = [...el.querySelectorAll('button')];
      const boxes = buttons.map(btn => btn.getBoundingClientRect());
      return {
        pageFits: document.documentElement.scrollWidth === innerWidth && document.documentElement.scrollHeight === innerHeight,
        rowFits: boxes.every((r, i) => r.x >= parent.x && r.right <= parent.right && r.bottom <= parent.bottom &&
          r.bottom <= innerHeight && r.height >= 44 && r.top === boxes[0].top && (i === 0 || r.x >= boxes[i - 1].right)),
        labelsFit: buttons.every(btn => btn.querySelector('.rm-fill-main').getBoundingClientRect().width <= btn.clientWidth),
      };
    })).toEqual({ pageFits: true, rowFits: true, labelsFit: true });

    await brake.hover();
    await page.mouse.down();
    await expect(brake).toHaveAttribute('aria-pressed', 'true');
    await expect(wash).toBeDisabled();
    await expect(xy).toHaveAttribute('aria-disabled', 'true');
    await xy.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 2, buttons: 1 });
    await xy.hover();
    await page.mouse.up();
    await expect(brake).toHaveAttribute('aria-pressed', 'false');
    await wash.hover();
    await page.mouse.down();
    await expect(wash).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.up();
    const exact = [mixDown(220, .42), mixUp, mixDown(4800, .78), mixUp];
    expect(await page.evaluate(() => gestures)).toEqual(exact);

    await page.evaluate(state => remote.update({ ...state, busy: { mix: true } }), loop);
    await expect(brake).toBeDisabled();
    await expect(wash).toBeDisabled();
    await brake.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 3, buttons: 1 });
    expect(await page.evaluate(() => gestures)).toEqual(exact);

    await page.evaluate(state => remote.update(state), loop);
    await wash.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 4, buttons: 1 });
    await wash.dispatchEvent('pointercancel', { pointerType: 'touch', pointerId: 4 });
    await expect(wash).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => gestures.slice(4))).toEqual([mixDown(4800, .78), mixUp]);

    // Leaving the panel or losing focus releases a held lever without replaying it.
    await brake.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 5, buttons: 1 });
    await page.getByRole('button', { name: 'Lead', exact: true }).click();
    await page.getByRole('button', { name: 'Groove', exact: true }).click();
    await expect(brake).toHaveAttribute('aria-pressed', 'false');
    await brake.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 6, buttons: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(brake).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => gestures.slice(6))).toEqual([mixDown(220, .42), mixUp, mixDown(220, .42), mixUp]);
  });
}
