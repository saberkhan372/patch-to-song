import { test as base, expect, loadApp } from './app-fixture.mjs';

// Record the last patch the sound engine was given, not just what the page draws.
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
const CABLE = 'lfo.out>filter.mod';
const jack = (id) => `[data-j="${id}"]`;
const at = async (p, id) => { const b = await p.locator(jack(id)).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const saved = (p) => p.evaluate(() => JSON.stringify(app.S.patch));
const past = (p) => p.locator('#undo').isDisabled();
const heard = (p, c = CABLE) => expect.poll(() => p.evaluate((x) => window.heardPatch?.cables.includes(x), c));
const drawn = (p, n) => expect(p.locator('#wires .tap')).toHaveCount(n);
async function fingers(p) {
  const cdp = await p.context().newCDPSession(p);
  // touchStart lists every finger that is down. touchEnd lists the ones that lift.
  return (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((q, id) => ({ ...q, id: q.id ?? id })) });
}
const armed = (p) => p.locator('.jack.armed');
async function choose(p, id) { await p.click(jack(id)); await expect(p.locator(jack(id))).toHaveClass(/armed/); }

test.describe('two fingers', () => {
  test.use({ hasTouch: true, viewport: { width: 1180, height: 820 } });
  test('a held socket and a touched socket connect only until the finger lifts', async ({ page: p }) => {
    const before = await saved(p), touch = await fingers(p);
    const a = await at(p, 'lfo.out'), b = await at(p, 'filter.mod'), c = await at(p, 'osc.mod');
    await touch('touchStart', [a]);
    for (const lifts of [{ ...b, id: 1 }, { ...b, id: 1 }, a, a, { ...b, id: 1 }]) { // stab it in and out with either finger
      await touch('touchStart', [a, b]);
      await drawn(p, 1); await heard(p).toBe(true);
      expect(await saved(p)).toBe(before);
      await touch('touchEnd', [lifts]);
      await drawn(p, 0); await heard(p).toBe(false);
    }
    await touch('touchStart', [a, b]);
    await touch('touchStart', [a, b, { ...c, id: 2 }]); // a third finger adds another
    await drawn(p, 2); await heard(p, 'lfo.out>osc.mod').toBe(true);
    await touch('touchMove', [{ x: a.x + 30, y: a.y + 30 }, b, { ...c, id: 2 }]); // a slipping first finger must not start a drag
    await drawn(p, 2);
    await touch('touchEnd', []);
    await drawn(p, 0); await heard(p).toBe(false); await heard(p, 'lfo.out>osc.mod').toBe(false);
    await p.waitForTimeout(350); // any late click
    expect(await saved(p)).toBe(before);
    expect(await past(p)).toBe(true);
    await expect(armed(p)).toHaveCount(0);
    expect(await p.pageErrors()).toEqual([]);
  });

  test('lifting the first finger pulls the cable out, and the next taps still connect for good', async ({ page: p }) => {
    const touch = await fingers(p), a = await at(p, 'lfo.out'), b = await at(p, 'filter.mod');
    await touch('touchStart', [a]);
    await touch('touchStart', [a, b]);
    await drawn(p, 1);
    await touch('touchEnd', [a]);
    await drawn(p, 0); await heard(p).toBe(false);
    await touch('touchEnd', []);
    await p.waitForTimeout(350);
    await p.tap(jack('lfo.out')); await p.tap(jack('filter.mod'));
    expect(JSON.parse(await saved(p)).cables).toContain(CABLE);
    await p.click('#undo');
    expect(JSON.parse(await saved(p)).cables).not.toContain(CABLE);
  });

  test('two outputs do nothing, and a cable that is already in stays in', async ({ page: p }) => {
    const before = await saved(p), touch = await fingers(p);
    const pairs = [['lfo.out', 'env.out'], ['osc.out', 'filter.in']];
    for (const [x, y] of pairs) {
      const a = await at(p, x), b = await at(p, y);
      await touch('touchStart', [a]); await touch('touchStart', [a, b]);
      await drawn(p, 0);
      await touch('touchEnd', []);
      await p.waitForTimeout(100);
    }
    expect(await saved(p)).toBe(before);
  });
});

test.describe('phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('two sockets that are both on screen connect while held, without moving the rack', async ({ page: p }) => {
    const before = await saved(p), touch = await fingers(p), pan = p.locator('#patch .pan');
    await p.locator(jack('lfo.out')).scrollIntoViewIfNeeded();
    const a = await at(p, 'lfo.out'), b = await at(p, 'fx.mod'), x = await pan.evaluate((e) => e.scrollLeft);
    for (const q of [a, b]) { expect(q.x).toBeGreaterThan(0); expect(q.x).toBeLessThan(390); }
    await touch('touchStart', [a]); await touch('touchStart', [a, b]);
    await drawn(p, 1); await heard(p, 'lfo.out>fx.mod').toBe(true);
    await touch('touchEnd', []);
    await drawn(p, 0); await heard(p, 'lfo.out>fx.mod').toBe(false);
    expect(await pan.evaluate((e) => e.scrollLeft)).toBe(x);
    expect(await saved(p)).toBe(before);
  });
});

test('Shift-press tries a cable with a mouse and keeps the socket chosen', async ({ page: p }) => {
  const before = await saved(p);
  await choose(p, 'lfo.out');
  await p.keyboard.down('Shift');
  for (const to of ['filter.mod', 'osc.mod']) {
    const b = await at(p, to);
    await p.mouse.move(b.x, b.y); await p.mouse.down();
    await drawn(p, 1); await heard(p, 'lfo.out>' + to).toBe(true);
    await p.mouse.up();
    await drawn(p, 0); await heard(p, 'lfo.out>' + to).toBe(false);
  }
  await p.keyboard.up('Shift');
  expect(await saved(p)).toBe(before);
  expect(await past(p)).toBe(true);
  await p.click(jack('filter.mod')); // a plain click still connects for good
  expect(JSON.parse(await saved(p)).cables).toContain(CABLE);
});

test('Shift with Enter or Space works from the keyboard, even if Shift lifts first', async ({ page: p }) => {
  const before = await saved(p);
  await choose(p, 'lfo.out');
  for (const key of ['Enter', 'Space']) {
    await p.locator(jack('filter.mod')).focus();
    await p.keyboard.down('Shift'); await p.keyboard.down(key);
    await drawn(p, 1); await heard(p).toBe(true);
    await p.keyboard.up('Shift');
    await p.keyboard.down(key); // auto-repeat, now without Shift
    await drawn(p, 1);
    await p.keyboard.up(key);
    await drawn(p, 0); await heard(p).toBe(false);
    expect(await saved(p)).toBe(before);
    expect(await p.evaluate(() => app.ui.playing)).toBe(false);
  }
});

test('losing focus or leaving Patch pulls the cable out, and turning a knob does not', async ({ page: p }) => {
  await choose(p, 'lfo.out');
  await p.locator(jack('filter.mod')).focus();
  const hold = async () => { await p.keyboard.down('Shift'); await p.keyboard.down('Enter'); await drawn(p, 1); await heard(p).toBe(true); };
  const drop = async () => { await drawn(p, 0); await heard(p).toBe(false); await p.keyboard.up('Enter'); await p.keyboard.up('Shift'); };
  await hold();
  await p.locator('#m-filter input[type=range]').first().evaluate((r) => { r.value = +r.value + 40; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
  await heard(p).toBe(true);
  expect(JSON.parse(await saved(p)).cables).not.toContain(CABLE);
  await p.evaluate(() => dispatchEvent(new Event('blur')));
  await drop();
  await hold();
  await p.evaluate(() => document.querySelector('#tSong').click());
  await drop();
  expect(await p.pageErrors()).toEqual([]);
});

test('a caught bar replays the stab exactly, and the patch stays clean', async ({ page: p }) => {
  const before = await saved(p);
  await choose(p, 'lfo.out');
  await p.locator(jack('filter.mod')).focus();
  await p.click('#play');
  await p.locator(jack('filter.mod')).focus();
  await p.waitForFunction(() => app.ui.playing);
  await p.waitForTimeout(700);
  await p.keyboard.down('Shift'); await p.keyboard.down('Enter');
  await p.waitForTimeout(500);
  await p.keyboard.up('Enter'); await p.keyboard.up('Shift');
  await p.waitForTimeout(1800); // to the end of that bar at 100 BPM
  await p.click('#capture');
  await p.waitForFunction(() => app.S.pads[3]?.recipe);
  const got = await p.evaluate((c) => {
    const pad = app.S.pads[3], d = app.smp[pad.sid].d, again = SongEngine.regrow(pad.recipe, app.smp).d;
    let worst = 0; const n = Math.min(d.length, again.length); for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(d[i] - again[i]));
    const evs = pad.recipe.evs.filter((e) => e.t === 'patch').map((e) => JSON.parse(e.patch).cables.includes(c));
    return { worst, n, evs, now: JSON.stringify(app.S.patch) };
  }, CABLE);
  expect(got.evs).toContain(true); // in
  expect(got.evs.at(-1)).toBe(false); // and out again
  expect(got.n).toBeGreaterThan(40000);
  expect(got.worst).toBeLessThan(1e-4);
  expect(got.now).toBe(before);
});
