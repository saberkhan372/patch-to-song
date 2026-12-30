import { test, expect } from './app-fixture.mjs';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH }, viewport: { width: 1180, height: 820 }, hasTouch: true });
test.describe.configure({ timeout: 20000 });

const start = async (p) => {
  await p.click('#tPerform');
  await expect(p.locator('#perfFill')).toBeDisabled();
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.step >= 0);
  await expect(p.locator('#perfFill')).toBeEnabled();
};
const hold = async (p) => { const r = await p.locator('#perfFill').boundingBox(); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.down(); await isOn(p); };
const isOn = (p) => expect(p.locator('#perfFill')).toHaveAttribute('aria-pressed', 'true');
const isOff = (p) => expect(p.locator('#perfFill')).toHaveAttribute('aria-pressed', 'false');
const spy = (p) => p.evaluate(() => { window.sent = []; const real = MessagePort.prototype.postMessage; MessagePort.prototype.postMessage = function (m, ...a) { if (m?.t === 'fill') sent.push(m.on); return real.call(this, m, ...a); }; });
const sent = (p) => p.evaluate(() => window.sent);

test('Holding Fill never edits the song or Undo, and release brings the hint back', async ({ page: p }) => {
  await spy(p); await start(p);
  const was = await p.evaluate(() => JSON.stringify(app.S)), undo = await p.locator('#undo').isDisabled(), hint = await p.locator('#perfHint').textContent();
  await hold(p);
  await expect(p.locator('#perfHint')).toContainText('Fill rolls beat 4');
  await p.waitForFunction((b) => app.ui.snap.bar > b, await p.evaluate(() => app.ui.snap.bar));
  await p.mouse.up();
  await isOff(p);
  await expect(p.locator('#perfHint')).toHaveText(hint);
  expect(await sent(p)).toEqual([true, false]);
  expect(await p.evaluate(() => JSON.stringify(app.S))).toBe(was);
  expect(await p.locator('#undo').isDisabled()).toBe(undo);
});

test('Every way out of a hold ends Fill', async ({ page: p }) => {
  await spy(p); await start(p);
  await p.locator('#perfFill').focus();
  const ways = {
    blur: () => p.evaluate(() => window.dispatchEvent(new Event('blur'))),
    cancel: () => p.evaluate(() => { const b = document.getElementById('perfFill'); b.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })); }),
    Escape: () => p.keyboard.press('Escape'),
    view: async () => { await p.evaluate(() => document.getElementById('tPatch').click()); await isOff(p); await p.evaluate(() => document.getElementById('tPerform').click()); },
  };
  for (const [name, end] of Object.entries(ways)) {
    await hold(p); await end();
    await isOff(p);
    expect((await sent(p)).at(-1), name).toBe(false);
    await p.mouse.up();
  }
  await hold(p);
  await p.evaluate(() => document.getElementById('play').click());
  await isOff(p);
  await expect(p.locator('#perfFill')).toBeDisabled();
  await p.mouse.up();
});

test('Fill works from the keyboard and from a screen reader press', async ({ page: p }) => {
  await start(p);
  await p.keyboard.press('Tab');
  await p.locator('#perfFill').focus();
  for (const k of ['Enter', ' ']) {
    await p.keyboard.down(k); await isOn(p);
    await p.keyboard.up(k); await isOff(p);
    expect(await p.evaluate(() => app.ui.playing)).toBe(true);
  }
  const tap = () => p.evaluate(() => document.getElementById('perfFill').click());
  await tap(); await isOn(p); await tap(); await isOff(p);
});

test('One hand can hold Fill while the other plays pads and drags Shape', async ({ page: p }) => {
  await start(p);
  await p.click('#playPads');
  const at = (sel) => p.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const cdp = await p.context().newCDPSession(p), touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const fill = { ...(await at('#perfFill')), id: 1 };
  await touch('touchStart', [fill]); await isOn(p);
  const pad = { ...(await at('#playGrid button:nth-child(2)')), id: 2 };
  await touch('touchStart', [fill, pad]);
  await expect(p.locator('#playGrid button:nth-child(2)')).toHaveClass(/sounding/);
  await touch('touchMove', [fill]); await isOn(p);
  const xy = { ...(await at('#perfXY')), id: 3 };
  await touch('touchStart', [fill, xy]); await touch('touchMove', [fill, { ...xy, x: xy.x + 60 }]); await touch('touchMove', [fill]);
  await expect(p.locator('#shapeReset')).toBeEnabled();
  await isOn(p);
  await touch('touchEnd', []);
  await isOff(p);
});

test('With chopped slices on the grid, the hint says they will play', async ({ page: p }) => {
  await p.evaluate(() => { const k = app.S.pads[0]; app.S.pads[3] = { ...k, name: 'a', start: 0, end: 0.5 }; app.S.pads[4] = { ...k, name: 'b', start: 0.5, end: 1 }; app.S.pads[0] = null; app.S.pats[0][3] = 1; app.S.pats[0][4] = 16; });
  await start(p); await hold(p);
  await expect(p.locator('#perfHint')).toContainText('runs your slices backward');
  await p.mouse.up();
});

for (const [w, h] of [[320, 568], [375, 667], [390, 844], [667, 375], [844, 390], [820, 1180], [1024, 768], [1366, 650]])
  test(`Fill fits the Perform bar at ${w}x${h}`, async ({ page: p }) => {
    await p.setViewportSize({ width: w, height: h });
    await p.click('#tPerform');
    for (const mode of ['#pmLoop', '#pmSong']) {
      await p.click(mode);
      const o = await p.evaluate(() => {
        const kids = [...document.querySelectorAll('#perfBar button')].filter((b) => b.offsetWidth), r = kids.map((b) => b.getBoundingClientRect());
        return { cut: kids.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.id), out: kids.filter((b, i) => r[i].right > innerWidth + 1 || r[i].left < -1).map((b) => b.id), over: r.some((a, i) => r.some((c, j) => j > i && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1)), fill: document.getElementById('perfFill').getBoundingClientRect().width >= 44, y: document.documentElement.scrollWidth <= innerWidth + 1 };
      });
      expect(o).toEqual({ cut: [], out: [], over: false, fill: true, y: true });
    }
  });

test('On a narrow phone the Perform bar stays two rows, and the cover is still in Song', async ({ page: p }) => {
  for (const w of [320, 360, 375, 390]) {
    await p.setViewportSize({ width: w, height: 664 });
    await p.click('#tPerform'); await p.click('#pmLoop');
    expect(await p.evaluate(() => new Set([...document.querySelectorAll('#perfBar button')].filter((b) => b.offsetWidth).map((b) => Math.round(b.getBoundingClientRect().top / 20))).size), 'width ' + w).toBe(2);
    await p.click('#tSong');
    await p.locator('#coverBtn').scrollIntoViewIfNeeded({ timeout: 3000 });
    await expect(p.locator('#coverBtn')).toBeVisible();
  }
});

test('When the web font is blocked, a stand-in of the same width loads in both weights', async ({ page: p }) => {
  expect(await p.evaluate(async () => (await Promise.all([500, 700].map((w) => document.fonts.load(`${w} 16px "Familjen Stand-in"`)))).map((f) => f.map((x) => x.weight + ' ' + x.status)))).toEqual([['400 loaded'], ['700 loaded']]);
});
