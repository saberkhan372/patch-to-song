import { readFile } from 'node:fs/promises';
import { test, expect, loadApp } from './app-fixture.mjs';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH }, viewport: { width: 1180, height: 820 }, hasTouch: true });
const patch = (p) => p.evaluate(() => structuredClone(app.S.patch));
const wave = (p, name) => p.locator(`#m-osc .waves button[aria-label="${name}"]`).click();
// how far apart two sounds are, as a share of the first one
const apart = (a, b) => { let d = 0, s = 0; a.forEach((x, i) => { d += (x - b[i]) ** 2; s += x * x; }); return Math.sqrt(d / s); };
// every 97th sample is plenty to compare, and small enough to bring out of the page
const some = (p) => p.evaluate(() => { const d = app.smp[app.S.pads[3].sid].d; return Array.from({ length: Math.floor(d.length / 97) }, (_, i) => d[i * 97]); });
async function catchPad(p, preset, slot = 3) {
  if (preset) await p.selectOption('#preset', preset);
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.bar >= 2);
  await p.click('#capture');
  await p.waitForFunction((i) => app.S.pads[i]?.recipe, slot);
  await p.click('#play');
  return p.evaluate((i) => structuredClone({ patch: app.S.pads[i].patch, sid: app.S.pads[i].sid, fm: app.S.pads[i].recipe.st.fm }), slot);
}

test('the rack still has eight modules, and FM knobs show only with the FM wave', async ({ page: p }) => {
  await expect(p.locator('.mod')).toHaveCount(8);
  await expect(p.locator('#fmKnobs')).toBeHidden();
  const before = await patch(p);
  expect(Object.keys(before.p).some((k) => k.startsWith('fm'))).toBe(false);
  await wave(p, 'FM');
  await expect(p.locator('#fmKnobs')).toBeVisible();
  expect((await patch(p)).p).toMatchObject({ oscWave: 6, fmRatio: 2, fmAmt: 0.3, fmFall: 1, fmTail: 0.2 });
  await p.focus('#p-fmRatio');
  await p.keyboard.press('ArrowUp');
  expect((await patch(p)).p.fmRatio).toBeGreaterThan(2);
  await p.click('#undo');
  expect((await patch(p)).p.fmRatio).toBe(2);
  await wave(p, 'Saw');
  await expect(p.locator('#fmKnobs')).toBeHidden();
});

for (const name of ['Tine keys', 'Glass bell FM', 'Reed bass']) test(`${name}: Catch, Open its patch, Ripple, song key, link, project file and WAV`, async ({ page: p, browser, appURL }) => {
  test.setTimeout(60000);
  const pad = await catchPad(p, name);
  expect(pad.patch.p.oscWave).toBe(6);
  expect(Object.keys(pad.fm).sort()).toEqual(['amt', 'env', 'gate', 'ph', 'up']);
  // the recipe makes the same sound again, and a song key moves it without changing its length
  const re = await p.evaluate(() => { const q = app.S.pads[3], r = SongEngine.regrow(q.recipe, app.smp); const t = SongEngine.retune(q, app.smp, 5); return { follows: SongEngine.follows(q), same: t.d.length === app.smp[q.sid].d.length, again: Array.from({ length: Math.floor(r.d.length / 97) }, (_, i) => r.d[i * 97]) }; });
  const heard = await some(p);
  expect([re.follows, re.same]).toEqual([true, true]);
  expect(apart(heard, re.again)).toBeLessThan(0.02);

  // link, opened in a new page
  const { code, skipped } = await p.evaluate(() => app.encodeSongPayload());
  expect(skipped).toEqual([]);
  const q = await browser.newPage();
  await loadApp(q, appURL + '#song=' + code);
  const there = { patch: await q.evaluate(() => app.S.pads[3].patch), heard: await some(q) };
  await q.close();
  expect(there.patch.p).toMatchObject({ oscWave: 6, fmRatio: pad.patch.p.fmRatio, fmAmt: pad.patch.p.fmAmt });
  expect(apart(heard, there.heard)).toBeLessThan(0.02);

  // project file, saved and opened again: the audio is identical
  const sum = () => p.evaluate(async () => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', app.smp[app.S.pads[3].sid].d.slice()))).join());
  const print = await sum();
  await p.click('#appMenu summary');
  await p.click('#myProjects');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#exportProject')]);
  await Promise.all([p.waitForEvent('load'), p.setInputFiles('#importProjectFile', await d.path())]);
  await p.waitForFunction(() => window.app?.ui.ready);
  expect(await sum()).toBe(print);

  // open its patch, turn FM up, send it back
  await p.click('#tPads');
  await p.click('#pad3');
  await p.locator('#edit').getByRole('button', { name: 'Open its patch' }).click();
  expect((await patch(p)).p).toEqual(pad.patch.p);
  await p.focus('#p-fmAmt');
  for (let i = 0; i < 3; i++) await p.keyboard.press('PageUp');
  await p.locator('#rippleBar button', { hasText: /Update pad|Ripple/ }).click();
  await p.waitForFunction((v) => app.S.pads[3].patch.p.fmAmt > v, pad.patch.p.fmAmt);
  expect(await sum()).not.toBe(print);
  await p.click('#undo');
  expect(await sum()).toBe(print);

  // the exported song has it
  await p.evaluate(() => { app.S.pats = app.S.pats.map(() => Array(8).fill(0)); app.S.pats[0][3] = 1; app.S.song = [{ ...app.S.song[0], pat: 0, bars: 1, mute: 0 }]; });
  await p.click('#appMenu summary');
  const [w] = await Promise.all([p.waitForEvent('download'), p.click('#wavMenu')]);
  const b = await readFile(await w.path());
  let peak = 0;
  for (let i = 44; i + 1 < b.length; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)) / 32768);
  expect(peak).toBeGreaterThan(0.02);
  expect(peak).toBeLessThan(1);
});

test('a pad made with FM can be the oscillator of another caught sound, and its link still opens', async ({ page: p, browser, appURL }) => {
  await catchPad(p, 'Tine keys');
  await p.click('#tPads');
  await p.click('#pad3');
  await p.locator('#edit').getByRole('button', { name: '→ Osc' }).click();
  await p.click('#tPatch');
  await expect(p.locator('#fmKnobs')).toBeHidden();
  await catchPad(p, null, 4);
  const { code, skipped } = await p.evaluate(() => app.encodeSongPayload());
  expect(skipped).toEqual([]);
  const q = await browser.newPage();
  await loadApp(q, appURL + '#song=' + code);
  expect(await q.evaluate(() => app.S.pads.slice(3, 5).map((x) => x.patch.p.oscWave))).toEqual([6, 5]);
  await q.close();
});

for (const [w, h] of [[320, 568], [375, 667], [390, 844], [844, 390], [768, 1024], [1024, 768], [1180, 820], [1440, 900]]) test(`FM knobs can be seen and used at ${w}x${h}`, async ({ page: p }) => {
  await p.setViewportSize({ width: w, height: h });
  await p.selectOption('#preset', 'Glass bell FM', { force: true });
  if (await p.locator('#note button').first().isVisible().catch(() => false)) await p.locator('#note button').first().click();
  await p.waitForTimeout(150);
  if (process.env.SHOTS) { await p.locator('#m-osc').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${process.env.SHOTS}/${w}x${h}.png` }); }
  const bad = await p.evaluate(() => {
    const mod = document.querySelector('#m-osc'), out = [];
    for (const e of mod.querySelectorAll('.num,.waves button,label.p,canvas,.jack')) {
      e.scrollIntoView({ inline: 'center', block: 'center' });
      const m = mod.getBoundingClientRect(), r = e.getBoundingClientRect(), n = e.querySelector?.('input')?.id || e.getAttribute('aria-label') || e.tagName;
      if (r.left < m.left - 1 || r.right > m.right + 1 || r.bottom > m.bottom + 1 && !e.matches('.jack') || r.height < 18) out.push([n, 'outside', Math.round(r.height)]);
      const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (t && !e.contains(t) && !t.contains(e)) out.push([n, 'covered by', t.id || t.className || t.tagName]);
      if (e.matches('.num') && [...e.querySelectorAll('span,output')].some((x) => { const q = document.createRange(); q.selectNodeContents(x); return q.getBoundingClientRect().width > r.width - 1; })) out.push([n, 'text too wide', Math.round(r.width)]);
    }
    return out;
  });
  expect(bad).toEqual([]);
});
