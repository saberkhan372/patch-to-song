import { test, expect } from './app-fixture.mjs';

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  viewport: { width: 1728, height: 1000 },
  hasTouch: true,
});
test.describe.configure({ timeout: 90000 });

test('Studio desk docks Pad FX and releases Live Mix and Fill when undocked', async ({ page: p }) => {
  const desk = p.locator('#studioDesk');
  const mix = p.locator('#deskMixVal');
  const hold = p.locator('#deskHold');
  const fill = p.locator('#deskFill');

  await expect(desk).toBeVisible();
  await expect(p.locator('#studioFxSlot > #fxBay')).toBeVisible();
  await expect(p.locator('#fxBtn')).not.toHaveAttribute('aria-expanded');
  await expect(p.locator('#deskXY')).toHaveAttribute('aria-describedby', 'deskMixVal');
  await p.click('#pfxT1');
  expect(await p.evaluate(() => window.app.S.fx.type)).toBe(1);
  await p.evaluate(() => window.app.dispatchFxAction({ type: 'setPadSend', pad: 1, send: 0.75 }));
  await expect(p.locator('#pfxS1')).toHaveValue('750');
  await p.click('#undo');
  await expect(p.locator('#pfxS1')).toHaveValue('0');

  const dragMix = async () => {
    const { x, y, width, height } = await p.locator('#deskXY').boundingBox();
    await p.mouse.move(x + width * 0.4, y + height * 0.6);
    await p.mouse.down();
    await p.mouse.move(x + width * 0.7, y + height * 0.3, { steps: 3 });
    await expect(mix).toHaveText(/Hz · Peak \d+%/);
    await p.mouse.up();
  };

  await expect(mix).toHaveText('Bypassed');
  await dragMix();
  await expect(mix).toHaveText('Bypassed');

  await hold.click();
  await expect(hold).toHaveAttribute('aria-pressed', 'true');
  await dragMix();
  await expect(mix).toHaveText(/Hz · Peak \d+%/);
  await hold.click();
  await expect(mix).toHaveText('Bypassed');

  await hold.click();
  await p.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(hold).toHaveAttribute('aria-pressed', 'true');
  await p.locator('#deskXY').press('ArrowUp');
  await expect(mix).toHaveText(/Hz · Peak \d+%/);
  await expect(p.locator('#say')).toHaveText(/Live Mix .*Hz · Peak \d+%/);
  await p.keyboard.press('Escape');
  await expect(mix).toHaveText('Bypassed');
  await expect(hold).toHaveAttribute('aria-pressed', 'false');

  await expect(fill).toBeDisabled();
  await p.click('#play');
  await p.waitForFunction(() => window.app.ui.snap?.playing);
  await expect(fill).toBeEnabled();

  const pressFill = async () => {
    const { x, y, width, height } = await fill.boundingBox();
    await p.mouse.move(x + width / 2, y + height / 2);
    await p.mouse.down();
    await expect(fill).toHaveAttribute('aria-pressed', 'true');
  };
  await pressFill();
  await p.mouse.up();
  await expect(fill).toHaveAttribute('aria-pressed', 'false');

  await hold.click();
  await dragMix();
  await expect(mix).toHaveText(/Hz · Peak \d+%/);
  await pressFill();
  await p.setViewportSize({ width: 1440, height: 900 });

  await expect(desk).toBeHidden();
  const drawer = p.locator('#deckWrap > #fxBay');
  await expect(drawer).toBeAttached();
  await expect(drawer).toBeHidden();
  await expect(p.locator('#fxBtn')).toHaveAttribute('aria-expanded', 'false');
  await expect(mix).toHaveText('Bypassed');
  await expect(hold).toHaveAttribute('aria-pressed', 'false');
  await expect(fill).toHaveAttribute('aria-pressed', 'false');
  await expect(p.locator('#perfFill')).toHaveAttribute('aria-pressed', 'false');
  await p.mouse.up();
});

test('On the desk mix, a Pencil previews what a touch would set and a palm changes nothing', async ({ page: p }) => {
  const xy = p.locator('#deskXY'), mix = p.locator('#deskMixVal'), box = await xy.boundingBox();
  const spot = (x, y) => ({ clientX: box.x + box.width * x, clientY: box.y + box.height * y });
  const before = await mix.textContent();
  await xy.dispatchEvent('pointermove', { pointerType: 'pen', pointerId: 7, buttons: 0, ...spot(.6, .4) });
  const preview = await p.locator('#penTip').textContent();
  expect(preview).toContain('Peak');
  await expect(mix).toHaveText(before);
  await xy.evaluate(c => { c.setPointerCapture = () => {}; });
  await xy.dispatchEvent('pointerdown', { pointerType: 'pen', pointerId: 7, buttons: 1, pressure: .4, ...spot(.6, .4) });
  await expect(mix).toHaveText(preview);
  for (const type of ['pointerdown', 'pointermove', 'pointerup']) await xy.dispatchEvent(type, { pointerType: 'touch', pointerId: 8, buttons: 1, ...spot(.1, .9) });
  await expect(mix).toHaveText(preview);
  await xy.dispatchEvent('pointerup', { pointerType: 'pen', pointerId: 7, ...spot(.6, .4) });
});
