import { test, expect, loadApp } from './app-fixture.mjs';
const open = async page => { await page.locator('#drumBtn').click(); await expect(page.locator('#drumBay')).toBeVisible(); };
const S = (page, f, a) => page.evaluate(f, a);

test('sixteen drums can be played, and a drum caught to a pad keeps its recipe', async ({ page }) => {
  await open(page);
  await expect(page.locator('.dmStop')).toHaveCount(16);
  await page.locator('.dmStop[data-v=cowbell]').click();
  await expect(page.locator('#dmName')).toHaveText('Cowbell');
  await page.locator('#dmCatch').click();
  const p = await S(page, () => { const p = app.S.pads.find(p => p?.hit); return { name: p.name, hit: p.hit, patch: p.patch }; });
  expect(p.name).toBe('Cowbell'); expect(p.hit.p).toHaveLength(8); expect(p.patch).toBeNull();
  await expect(page.locator('.pbadge.tape', { hasText: 'DRUM' })).toHaveCount(1);
});

test('dragging between two drums blends them', async ({ page }) => {
  await open(page);
  const box = await page.locator('#dmMap').boundingBox();
  await page.mouse.move(box.x + box.width * .21, box.y + box.height * .2); await page.mouse.down();
  await expect(page.locator('#dmName')).toHaveText('Kick');
  await page.waitForTimeout(130);
  await page.mouse.move(box.x + box.width * .29, box.y + box.height * .2, { steps: 3 }); await page.mouse.up();
  await expect(page.locator('#dmName')).not.toHaveText('Kick');
  await expect(page.locator('.dmStop[aria-pressed=true]')).toHaveCount(0);
});

test('keyboard plays a drum, Back returns, and Escape closes', async ({ page }) => {
  await open(page);
  await page.locator('.dmStop[data-v=anvil]').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#dmName')).toHaveText('Anvil');
  await page.locator('#dmBack').click(); await expect(page.locator('#dmName')).toHaveText('Kick');
  await page.keyboard.press('Escape'); await expect(page.locator('#drumBay')).toBeHidden();
  await expect(page.locator('#drumBtn')).toBeFocused();
});

test('filling empty pads leaves filled pads alone, and Undo removes the drums', async ({ page }) => {
  const before = await S(page, () => app.S.pads.map(p => p?.sid ?? null));
  await open(page); await page.locator('#dmKit').click();
  const after = await S(page, () => app.S.pads.map(p => p && { sid: p.sid, name: p.name, hit: !!p.hit }));
  expect(after.every(Boolean)).toBe(true);
  before.forEach((sid, i) => sid ? expect(after[i].sid).toBe(sid) : expect(after[i].hit).toBe(true));
  expect(new Set(after.map(p => p.name)).size).toBe(8);
  await expect(page.locator('#dmCatch')).toBeDisabled();
  await page.locator('#undo').click();
  expect(await S(page, () => app.S.pads.map(p => p?.sid ?? null))).toEqual(before);
});

test('a drum on a pad can be reopened, changed and updated in place', async ({ page }) => {
  await open(page); await page.locator('.dmStop[data-v=clap]').click(); await page.locator('#dmCatch').click();
  const i = await S(page, () => app.S.pads.findIndex(p => p?.hit));
  await S(page, i => { app.S.pats[0][i] = 4097; app.S.pads[i].gain = .5; }, i);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Open in Drum Maker' }).click();
  await expect(page.locator('#dmUpdate')).toBeDisabled();
  await page.locator('#dmK2').focus(); await page.keyboard.press('ArrowRight');
  const sid = await S(page, i => app.S.pads[i].sid, i);
  await page.locator('#dmUpdate').click();
  const now = await S(page, i => ({ sid: app.S.pads[i].sid, gain: app.S.pads[i].gain, name: app.S.pads[i].name, steps: app.S.pats[0][i] }), i);
  expect(now.sid).not.toBe(sid); expect(now).toMatchObject({ gain: .5, name: 'Clap', steps: 4097 });
});

test('drums struck in the Maker reach the tape without lighting a pad', async ({ page }) => {
  await open(page); await page.locator('.dmStop[data-v=bell]').click();
  await expect.poll(() => S(page, () => app.ui.snap?.mixMeter ?? 0), { timeout: 3000, intervals: [40] }).toBeGreaterThan(.005);
  expect(await S(page, () => app.ui.snap.hits)).toEqual([]);
});

const hash = (page, i) => S(page, async i => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', app.smp[app.S.pads[i].sid].d.slice()))).join(), i);
test('a made drum sounds identical from a song link, and after export and import', async ({ page, browser, appURL }) => {
  await open(page); await page.locator('.dmStop[data-v=anvil]').click(); await page.locator('#dmNew').click(); await page.locator('#dmCatch').click();
  const pad = await S(page, () => app.S.pads[3]), sound = await hash(page, 3);
  const { code, skipped } = await S(page, () => app.encodeSongPayload());
  expect(skipped).toEqual([]);
  const other = await browser.newPage(); await loadApp(other, appURL + '#song=' + code);
  const there = await S(other, () => app.S.pads[3]);
  expect(there.hit).toEqual(pad.hit); expect(there.name).toBe(pad.name); expect(await hash(other, 3)).toBe(sound);
  await other.close();
  await page.keyboard.press('Escape'); await page.click('#appMenu summary'); await page.click('#myProjects');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#exportProject')]);
  await Promise.all([page.waitForEvent('load'), page.setInputFiles('#importProjectFile', await d.path())]);
  await page.waitForFunction(() => window.app?.ui.ready);
  expect(await S(page, () => app.S.pads[3].hit)).toEqual(pad.hit); expect(await hash(page, 3)).toBe(sound);
});

test('the diagrams get the beat, the pads and every signal while music plays, and nothing in silence', async ({ page }) => {
  await S(page, () => { app.S.pats[0][0] = 0x1111; });
  await page.locator('#play').click();
  await expect.poll(() => S(page, () => app.musicFeed()?.hits ?? []), { timeout: 5000, intervals: [30] }).toContain(0);
  const m = await S(page, () => app.musicFeed());
  expect(m.pads).toHaveLength(8); expect(m.pads[0]).toMatchObject({ name: 'Kick drum' }); expect(m.pads[7]).toBeNull();
  for (const v of [m.level, ...Object.values(m.signals)]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  expect(Object.keys(m.signals)).toContain('lfo.out'); expect(Object.keys(m.swing)).toContain('lfo.out');
  await page.locator('#play').click();
  await expect.poll(() => S(page, () => app.musicFeed()), { timeout: 8000 }).toBeNull();
});

for (const [w, h] of [[375, 667], [667, 375], [1024, 768], [1440, 900]]) {
  test(`the Maker fits ${w}x${h}, with stations that do not overlap`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h }); await open(page);
    const r = await S(page, () => {
      const bay = document.getElementById('drumBay'), b = bay.getBoundingClientRect(), stops = [...document.querySelectorAll('.dmStop')].map(e => ({ v: e.dataset.v, r: e.getBoundingClientRect() }));
      const labels = [...document.querySelectorAll('.dmStop span')].map(e => ({ v: e.textContent, r: e.getBoundingClientRect() }));
      const hits = l => l.flatMap((a, i) => l.slice(i + 1).filter(c => a.r.left < c.r.right - 1 && c.r.left < a.r.right - 1 && a.r.top < c.r.bottom - 1 && c.r.top < a.r.bottom - 1).map(c => a.v + '/' + c.v));
      const m = document.getElementById('dmMap').getBoundingClientRect();
      return { top: b.top, wide: bay.scrollWidth - bay.clientWidth, page: document.documentElement.scrollWidth - innerWidth, stops: hits(stops), labels: hits(labels), small: stops.filter(s => s.r.width < 44 || s.r.height < 44).length, out: labels.filter(l => l.r.left < m.left || l.r.right > m.right || l.r.bottom > m.bottom).map(l => l.v) };
    });
    expect(r.top).toBeGreaterThanOrEqual(0);
    expect(r).toMatchObject({ wide: 0, page: 0, stops: [], labels: [], small: 0, out: [] });
  });
}

test('a Pencil names the drum before striking it, and a resting palm strikes nothing', async ({ page }) => {
  await open(page);
  const map = page.locator('#dmMap'), box = await map.boundingBox(), spot = (x, y) => ({ clientX: box.x + box.width * x, clientY: box.y + box.height * y });
  const before = await page.locator('#dmName').textContent(), saved = await S(page, () => JSON.stringify(app.S));
  await page.locator('.dmStop[data-v=cowbell]').dispatchEvent('pointermove', { pointerType: 'pen', pointerId: 7, buttons: 0, ...spot(.5, .5) });
  await expect(page.locator('#penTip')).toHaveText('Cowbell');
  await expect(page.locator('#dmName')).toHaveText(before);
  expect(await S(page, () => JSON.stringify(app.S))).toBe(saved);

  await map.evaluate(m => { m.setPointerCapture = () => {}; }); // made-up pointers cannot be captured
  await map.dispatchEvent('pointerdown', { pointerType: 'pen', pointerId: 7, buttons: 1, pressure: .4, ...spot(.21, .2) });
  await expect(page.locator('#dmName')).toHaveText('Kick');
  await map.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 8, buttons: 1, ...spot(.8, .85) });
  await expect(page.locator('#dmName')).toHaveText('Kick');
  for (const [pointerType, pointerId] of [['touch', 8], ['pen', 7]]) await map.dispatchEvent('pointerup', { pointerType, pointerId, ...spot(.21, .2) });
  await map.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 9, buttons: 1, ...spot(.8, .85) });
  await expect(page.locator('#dmName')).not.toHaveText('Kick'); // a finger alone still plays
  await map.dispatchEvent('pointerup', { pointerType: 'touch', pointerId: 9, ...spot(.8, .85) });
});
