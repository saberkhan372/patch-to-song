import { test, expect, loadApp } from './app-fixture.mjs';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH }, viewport: { width: 1366, height: 900 } });
test.describe.configure({ timeout: 60000 });

// Play the loop, turn one knob for longer than a bar the way a hand would, and catch the bar.
async function catchSweep(p, knob = '#p-filtCut') {
  await p.evaluate(() => { const b = document.querySelector('#bpm'); b.value = 160; b.dispatchEvent(new Event('input', { bubbles: true })); b.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.step >= 0);
  if (!(await p.evaluate(() => app.ui.live))) await p.click('#live');
  await p.evaluate(async (knob) => {
    const r = document.querySelector(knob), t0 = performance.now();
    for (let t = 0; t < 3400; t = performance.now() - t0) {
      r.value = 500 + 400 * Math.sin((t / 1700) * 2 * Math.PI);
      r.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((q) => setTimeout(q, 8)); // enough moves to overfill a song link, even on a slow computer
    }
  }, knob);
  await p.click('#capture');
  await p.waitForFunction(() => app.S.pads[app.ui.pad]?.recipe?.evs?.some((e) => e.t === 'patch'));
}
const sid = (p) => p.evaluate(() => app.S.pads[app.ui.pad].sid);
async function stroke(p, from, to) {
  await p.locator('.mr-well').scrollIntoViewIfNeeded();
  const b = await p.locator('.mr-well').boundingBox(), at = ([x, y]) => [b.x + x * b.width, b.y + y * b.height];
  await p.mouse.move(...at(from));
  await p.mouse.down();
  await p.mouse.move(...at(to), { steps: 10 });
  await p.mouse.up();
}

test('redrawing part of a sweep changes the sound from there on, and Undo puts it back', async ({ page: p }) => {
  await expect(p.locator('#moveBtn')).toHaveCount(0); // starter drums have no recorded moves
  await catchSweep(p);
  await p.click('#moveBtn');
  await expect(p.locator('.mr-title')).toHaveText('Cutoff');
  const first = await sid(p);
  await stroke(p, [0.5, 0.85], [0.8, 0.1]);
  await expect.poll(() => sid(p)).not.toBe(first);
  const heard = await p.evaluate((first) => {
    const pad = app.S.pads[app.ui.pad], was = app.smp[first].d, now = app.smp[pad.sid].d;
    let i = 0; while (i < now.length && now[i] === was[i]) i++;
    const again = SongEngine.regrow(pad.recipe, app.smp).d;
    return { from: i / now.length, sameLength: was.length === now.length, regrows: again.every((x, k) => x === now[k]), start: JSON.stringify(pad.patch) === JSON.stringify(pad.recipe.patch) };
  }, first);
  expect(heard.from).toBeGreaterThan(0.495);
  expect(heard.from).toBeLessThan(0.55);
  expect(heard).toMatchObject({ sameLength: true, regrows: true, start: true });
  const second = await sid(p);
  await p.click('#undo');
  expect(await sid(p)).toBe(first);
  await expect(p.locator('.mr-well')).toBeVisible(); // still open, showing the restored moves
  await p.evaluate(() => document.querySelector('#redo').click());
  expect(await sid(p)).toBe(second);
});

test('a run of arrow keys is one edit and reaches nothing else', async ({ page: p }) => {
  await catchSweep(p);
  await p.click('#moveBtn');
  const first = await sid(p), rest = () => p.evaluate(() => JSON.stringify([app.S.patch, app.S.pats, app.ui.pad, app.ui.view]));
  const before = await rest();
  await p.locator('.mr-well').focus();
  for (const k of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown']) await p.keyboard.press(k);
  await expect.poll(() => sid(p)).not.toBe(first);
  expect(await rest()).toBe(before);
  await expect(p.locator('.mr-well')).toBeFocused();
  await p.keyboard.press('ControlOrMeta+z');
  expect(await sid(p)).toBe(first);
  await expect(p.locator('.mr-well')).toBeFocused();
});

test('slices of one catch move together, and an edit that silences the sound is refused', async ({ page: p }) => {
  await catchSweep(p, '#p-ampLevel');
  await p.evaluate(() => { const i = app.ui.pad, q = structuredClone(app.S.pads[i]); app.S.pads[i].end = 0.5; app.S.pads[6] = { ...q, name: 'Slice', start: 0.5 }; app.S.pads[7] = { ...q, name: 'Frozen', frozen: true }; });
  await p.click('#moveBtn');
  await expect(p.locator('.mr-title')).toHaveText('Level');
  const first = await sid(p);
  await p.evaluate(() => { window.regrow = SongEngine.regrow; SongEngine.regrow = () => null; }); // what the engine answers for silence
  await stroke(p, [0, 0.9], [1, 0.9]);
  await expect(p.locator('#note')).toContainText('silent');
  expect(await sid(p)).toBe(first);
  await p.evaluate(() => { SongEngine.regrow = window.regrow; });
  await stroke(p, [0.2, 0.2], [0.6, 0.5]);
  await expect.poll(() => sid(p)).not.toBe(first);
  const now = await p.evaluate(() => app.S.pads.map((q) => q && [q.sid, q.start, q.end]));
  const own = now[await p.evaluate(() => app.ui.pad)];
  expect(now[6]).toEqual([own[0], 0.5, 1]);
  expect(own.slice(1)).toEqual([0, 0.5]);
  expect(now[7][0]).toBe(first);
});

test('a redrawn sound survives a reload and a song link', async ({ page: p, appURL }) => {
  await catchSweep(p);
  await p.click('#moveBtn');
  const first = await sid(p);
  await stroke(p, [0.3, 0.9], [0.9, 0.1]);
  await expect.poll(() => sid(p)).not.toBe(first);
  await p.click('#play');
  const link = await p.evaluate(() => {
    const pad = app.S.pads[app.ui.pad], full = app.smp[pad.sid].d, got = app.decodeSongUrl('#song=' + app.encodeSongPayload().code);
    const back = got.data.pads[app.ui.pad], d = got.localSmp[back.sid].d, rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
    return { moves: pad.recipe.evs.filter((e) => e.t === 'patch').length, kept: back.recipe.evs.filter((e) => e.t === 'patch').length, off: rms(full.map((x, i) => x - (d[i] || 0))) / rms(full) };
  });
  expect(link.moves).toBeGreaterThan(64);
  expect(link.kept).toBeLessThanOrEqual(64);
  expect(link.off).toBeLessThan(0.1); // the drawn shape still sounds like itself
  const second = await sid(p);
  await p.waitForTimeout(900); // the app saves half a second after an edit
  await loadApp(p, appURL);
  expect(await p.evaluate((id) => app.S.pads.some((q) => q?.sid === id) && !!app.smp[id], second)).toBe(true);
});

// Two sounds, each caught during a sweep: the second uses the first as its Oscillator wave.
async function family(p) {
  await catchSweep(p);
  const parent = await p.evaluate(() => app.ui.pad);
  await p.locator('#edit').getByRole('button', { name: '→ Osc', exact: true }).click();
  await p.evaluate(async () => {
    const r = document.querySelector('#p-filtCut'), t0 = performance.now();
    for (let t = 0; t < 3400; t = performance.now() - t0) { r.value = 550 + 350 * Math.sin(t / 270); r.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((q) => setTimeout(q, 16)); }
  });
  await p.click('#capture');
  await p.waitForFunction((n) => app.ui.pad !== n && app.S.pads[app.ui.pad]?.changed, parent);
  return [parent, await p.evaluate(() => app.ui.pad)];
}
// What a pad holds, and whether its audio is the sound its own record describes.
const record = (p, i) => p.evaluate((i) => {
  const q = app.S.pads[i], d = app.smp[q.sid].d, again = SongEngine.regrow(q.recipe, app.smp).d, moves = q.recipe.evs.filter((e) => e.t === 'patch').map((e) => JSON.parse(e.patch).p);
  return { sid: q.sid, changed: q.changed, matches: d.length === again.length && d.every((x, k) => x === again[k]), cut: Array.from({ length: 40 }, (_, k) => q.recipe.evs.reduce((v, e) => (e.t === 'patch' && e.at <= (k / 40) * q.recipe.len ? JSON.parse(e.patch).p.filtCut : v), q.patch.p.filtCut)), peak: [...new Set([q.patch.p, ...moves].map((m) => m.filtRes))], from: [...new Set([q.patch.p, ...moves].map((m) => m.oscSrc?.sid))] };
}, i);
const turn = (p, knob, value) => p.evaluate(([knob, value]) => { const r = document.querySelector(knob); r.value = value; for (const t of ['input', 'change']) r.dispatchEvent(new Event(t, { bubbles: true })); }, [knob, value]);

test('Ripple keeps the moves recorded in every sound it rebuilds', async ({ page: p }) => {
  const [a, b] = await family(p), was = [await record(p, a), await record(p, b)];
  expect(was.map((r) => [r.changed, r.matches])).toEqual([[true, true], [true, true]]);
  await p.click('#pad' + a);
  await p.locator('#edit').getByRole('button', { name: 'Open start patch' }).click();
  await turn(p, '#p-filtRes', 800);
  await p.getByRole('button', { name: 'Ripple (2 pads)' }).click();
  const now = [await record(p, a), await record(p, b)];
  for (const i of [0, 1]) {
    expect(now[i].sid).not.toBe(was[i].sid);
    expect(now[i]).toMatchObject({ changed: true, matches: true, cut: was[i].cut });
  }
  expect(now[0].peak).toEqual([0.8]); // the edit reaches every recorded move
  expect(now[1].peak).toEqual(was[1].peak);
  expect(now[1].from).toEqual([now[0].sid]); // and the child hears the new parent all the way through
  await p.click('#undo');
  expect([await record(p, a), await record(p, b)]).toEqual(was);
});

test('turning the knob that was swept shifts the whole sweep, and a redraw afterwards keeps the Ripple', async ({ page: p }) => {
  const [a, b] = await family(p), was = await record(p, a);
  await p.click('#pad' + a);
  await p.locator('#edit').getByRole('button', { name: 'Open start patch' }).click();
  await turn(p, '#p-filtCut', 1000 * Math.log(was.cut[0] / 2 / 40) / Math.log(14000 / 40)); // an octave down
  await p.getByRole('button', { name: 'Ripple (2 pads)' }).click();
  const now = await record(p, a);
  expect(now.matches).toBe(true);
  const by = now.cut[0] / was.cut[0]; // the knob stops at 40 Hz, so a low sweep may not have a whole octave to go
  expect(by).toBeLessThan(0.6);
  now.cut.forEach((v, i) => expect(Math.abs(v / Math.max(40, was.cut[i] * by) - 1)).toBeLessThan(0.0001));
  await p.click('#pad' + b);
  await p.click('#moveBtn');
  const first = await sid(p);
  await stroke(p, [0.5, 0.85], [0.8, 0.1]);
  await expect.poll(() => sid(p)).not.toBe(first);
  expect(await record(p, b)).toMatchObject({ changed: true, matches: true, from: [now.sid] });
});

test('a frozen sound keeps its old parent after a Ripple, and stays in the song link', async ({ page: p }) => {
  const [a, b] = await family(p), was = await record(p, b), parent = (await record(p, a)).sid;
  await p.evaluate((i) => { app.S.pads[i].frozen = true; }, b);
  await p.click('#pad' + a);
  await p.locator('#edit').getByRole('button', { name: 'Open start patch' }).click();
  await turn(p, '#p-filtRes', 800);
  await p.locator('#rippleBar button', { hasText: /Ripple|Update pad/ }).click();
  expect((await record(p, a)).sid).not.toBe(parent);
  expect(await record(p, b)).toEqual(was);
  const link = await p.evaluate((i) => {
    const got = app.decodeSongUrl('#song=' + app.encodeSongPayload().code), back = got.data.pads[i], rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
    const full = app.smp[app.S.pads[i].sid].d, d = back && got.localSmp[back.sid].d;
    return { deps: Object.keys(app.S.deps || {}), off: d ? rms(full.map((v, k) => v - (d[k] || 0))) / rms(full) : 'left out' };
  }, b);
  expect(link.deps).toEqual([parent]);
  expect(link.off).toBeLessThan(0.3);
  await p.click('#undo');
  expect(await p.evaluate(() => Object.keys(app.S.deps || {}))).toEqual([]);
});
