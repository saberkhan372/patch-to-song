import { test, expect } from './app-fixture.mjs';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH } });

test('a song lane follows the selected pad without starting playback or altering the song', async ({ page }) => {
  const before = await page.evaluate(() => app.S);
  await page.click('#tSong');
  const lane = page.locator('.lanePad').nth(1);
  await lane.click();
  await expect(lane).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#lanes .tracked').first()).toHaveAttribute('data-r','1');
  await page.click('#tPads');
  await expect(page.locator('#beatRuler')).toBeVisible();
  await expect(page.locator('#grid .rname.sel')).toHaveAttribute('data-track','02');
  await page.click('#tPerform');
  await page.click('#playPads');
  await expect(page.locator('#playGrid button').nth(1)).toHaveClass(/selected/);
  await page.click('#tPatch');
  await expect(page.locator('#railNumber')).toHaveText('PAD 02');
  await expect(page.locator('#pad1')).toHaveClass(/sel/);
  expect(await page.evaluate(() => app.ui.playing)).toBe(false);
  expect(await page.evaluate(() => app.S)).toEqual(before);
});

test('all four stops stay reachable at phone, tablet and desk widths', async ({ page }) => {
  for (const [width, height] of [[390,844],[820,1180],[1366,768],[1728,1000]]) {
    await page.setViewportSize({width,height});
    for (const stop of ['tPatch','tPads','tSong','tPerform']) {
      const button = page.locator('#' + stop);
      await expect(button).toBeInViewport({ratio:1});
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed','true');
      expect(await page.locator('#rail').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  }
});

for (const [width, height] of [[1280, 593], [1280, 621], [1280, 648], [1366, 657], [1280, 720]]) {
  test(`the whole rack fits a ${width}x${height} laptop window, FM knobs included`, async ({ page: p }) => {
    await p.setViewportSize({ width, height });
    for (const wave of [2, 6]) {
      await p.locator(`#m-osc .waves button[data-i="${wave}"]`).click();
      await expect(p.locator('#fmKnobs')).toBeVisible({ visible: wave === 6 });
      await expect.poll(() => p.evaluate(() => [...document.querySelectorAll('#stage, #patch .pan')].map(e => e.scrollHeight - e.clientHeight))).toEqual([0, 0]);
      expect(await p.evaluate(() => [...document.querySelectorAll('.mod')].flatMap(m => [...m.querySelectorAll('input, output, canvas, button:not(.jack)')]
        .filter(e => e.offsetHeight && e.getBoundingClientRect().bottom > m.getBoundingClientRect().bottom + 1).map(e => m.id + ' ' + (e.id || e.className))))).toEqual([]);
    }
  });
}
