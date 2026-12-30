import { readFile } from 'node:fs/promises';
import { expect, loadApp, test } from './app-fixture.mjs';

test.use({
  viewport: { width: 1366, height: 768 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
});

const menu = page => page.locator('#appMenu summary').click();

test('Chop draws the time rule, section tags and turnout points', async ({ page }) => {
  await page.locator('#slWave').evaluate(canvas => {
    const context = canvas.getContext('2d');
    canvas.marks = [];
    for (const method of ['fillText', 'moveTo', 'lineTo', 'closePath']) {
      const draw = context[method].bind(context);
      context[method] = (...args) => {
        canvas.marks.push([method, ...args]);
        return draw(...args);
      };
    }
  });
  await page.locator('#pad0').click();
  await page.locator('#chopBtn').click();
  const title = page.locator('#slicer h2');
  await expect(title).toHaveText('Chop Kick drum');
  await expect(title).toHaveCSS('text-transform', 'uppercase');
  await expect(title).toHaveCSS('border-bottom-style', 'solid');
  await page.locator('#slN4').click();
  const marks = await page.locator('#slWave').evaluate(canvas => canvas.marks);
  expect(marks).toContainEqual(['fillText', '0.00s', 4, 10]);
  for (const tag of ['01', '02', '03', '04']) {
    expect(marks.some(([method, label, , y]) => method === 'fillText' && label === tag && y === 27)).toBe(true);
  }
  expect(marks.some(([method, x, y], i) => {
    if (method !== 'moveTo') return false;
    const [right, bottom, left, close] = marks.slice(i + 1, i + 5);
    const radius = right?.[1] - x;
    return (radius === 6 || radius === 8) &&
      right[0] === 'lineTo' && right[2] === y + radius &&
      bottom?.[0] === 'lineTo' && bottom[1] === x && bottom[2] === y + 2 * radius &&
      left?.[0] === 'lineTo' && left[1] === x - radius && left[2] === y + radius &&
      close?.[0] === 'closePath';
  })).toBe(true);
});

test('Guide shows nine stations and Challenges clear the visible Remote bar', async ({ page, appURL }) => {
  // Supply the Wi-Fi modules that the shared fixture does not serve.
  for (const file of ['pair.mjs', 'pairing-panel.mjs', 'port.mjs']) {
    const body = await readFile(new URL('../' + file, import.meta.url));
    await page.route(new URL(file, appURL).href, route => route.fulfill({ contentType: 'text/javascript', body }));
  }
  await loadApp(page, new URL('?remote=wifi', appURL).href);
  const remote = page.locator('#remoteBar');
  await expect(remote).toBeVisible();
  await menu(page);
  await page.locator('#replayG').click();
  const guide = page.locator('#guide'), rail = guide.locator('.guide-rail');
  await expect(guide).toHaveClass(/lesson/);
  await expect(rail).toHaveAttribute('aria-hidden', 'true');
  await expect(rail.locator('span')).toHaveCount(9);
  await expect(rail.locator('.now')).toHaveCount(1);
  await expect(page.locator('#gText')).toHaveText('1/7 · Hear it. Press Play loop and listen for the repeating beat.');
  await guide.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(rail.locator('.done')).toHaveCount(1);
  const remoteBox = await remote.boundingBox();
  expect((await guide.boundingBox()).y).toBeGreaterThanOrEqual(remoteBox.y + remoteBox.height);

  await menu(page);
  await page.locator('#tryCh').click();
  await expect(guide).toHaveClass(/is-challenge/);
  await expect(rail).toHaveCount(0);
  await expect(guide).toHaveCSS('top', '96px');
  expect((await guide.boundingBox()).y).toBeGreaterThanOrEqual(remoteBox.y + remoteBox.height);
  await remote.evaluate(bar => { bar.hidden = true; });
  await expect(guide).toHaveCSS('top', '56px');
  await guide.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(guide).not.toHaveClass(/is-challenge/);
  await expect(rail.locator('span')).toHaveCount(9);
});

test('Night Signalbox redraws coral audio cables and returns to archival paper', async ({ page }) => {
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const night = page.locator('#nightBtn');
  const cable = page.locator('#wires .cord-main[data-c="osc.out>filter.in"]');
  const say = page.locator('#say');
  expect(await theme()).toBeUndefined();
  await menu(page);
  await expect(night).toHaveAttribute('aria-pressed', 'false');
  await night.click();
  expect(await theme()).toBe('night');
  await expect(night).toHaveAttribute('aria-pressed', 'true');
  await expect(cable).toHaveCSS('stroke', 'rgb(255, 110, 80)');
  await expect(say).toHaveText('Night signalbox theme on.');
  await night.click();
  expect(await theme()).toBe('');
  await expect(night).toHaveAttribute('aria-pressed', 'false');
  await expect(cable).toHaveCSS('stroke', 'rgb(255, 110, 80)');
  await expect(say).toHaveText('Archival paper theme on.');
  await menu(page);
  await page.locator('#wideBtn').click();
  await expect(say).toHaveText('Wide patch rack on.');
  await page.locator('#wideBtn').click();
  await expect(say).toHaveText('Split rack and pattern view on.');
});

test('A caught child branches from its origin and previews at the Ripple stations', async ({ page }) => {
  const play = page.locator('#play');
  const edit = page.locator('#edit');
  const catchBar = async index => {
    await play.click();
    await page.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.bar >= 1);
    await page.locator('#capture').click();
    await expect(page.locator('#pad' + index)).toHaveClass(/living/);
    await play.click();
    await page.waitForFunction(() => !app.ui.snap?.playing);
  };
  await page.locator('#bpm').press('End');
  await catchBar(3);
  await edit.getByRole('button', { name: '→ Osc', exact: true }).click();
  await catchBar(4);
  const cord = page.locator('#familyCords .fcord');
  await expect(cord).toHaveAttribute('d', /^M[^L]+(?:L[^L]+){5}$/);
  await expect(page.locator('#familyCords circle')).toHaveCount(2);
  await page.locator('#pad3').click();
  await edit.getByRole('button', { name: 'Open its patch', exact: true }).click();
  const ripple = page.locator('#rippleBar'), ladder = ripple.locator('.anc-ladder');
  await expect(ladder.locator('[data-pad="3"][data-aid]')).toHaveText('Origin');
  await expect(ladder.locator('[data-pad="4"][data-aid][data-role="osc"]')).toHaveText('Child 1');
  const apply = ripple.getByRole('button', { name: 'Ripple (2 pads)', exact: true });
  await apply.hover();
  await page.mouse.down();
  await expect(ripple).toHaveClass(/is-clearing/);
  await page.mouse.up();
  await expect(ripple).not.toHaveClass(/is-clearing/);
  await expect(ripple).toContainText('Editing "Sound 1"');
  await ripple.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(ripple).toBeHidden();
});
