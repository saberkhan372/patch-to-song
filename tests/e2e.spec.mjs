import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

test.describe.configure({ timeout: 60000 });
test.use({
  viewport: { width: 1366, height: 768 },
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--autoplay-policy=document-user-activation-required'],
  },
});
let server, origin;
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const file = path === '/' ? '/index.html' : path;
    if (!['/index.html', '/theme.css', '/engine.js', '/app.js', '/project-file.js', '/drum-voices.js', '/live-wire.mjs', '/train-rows.mjs', '/perform-yard.mjs', '/track-diagram.mjs', '/marey-score.mjs', '/movement.mjs', '/movement-ribbon.mjs'].includes(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type', file.endsWith('js') ? 'text/javascript' : file.endsWith('css') ? 'text/css' : 'text/html');
    res.end(await readFile(new URL('..' + file, import.meta.url)));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port + '/';
});
test.afterAll(() => { server.closeAllConnections?.(); server.close(); });

const ready = (p) => p.waitForFunction(() => window.app?.ui.ready);
async function open(p, hash = '') {
  p.setDefaultTimeout(10000);
  // Eliminate external font requests. Serve all app assets unchanged.
  await p.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await p.goto(origin + hash);
  await ready(p);
}
test.beforeEach(async ({ page }) => open(page));
test.afterEach(async ({ page }) => expect(await page.pageErrors()).toEqual([]));

const button = (p, name, scope = '#gActs') =>
  p.locator(scope).getByRole('button', { name, exact: true }).click();
async function menu(p, id) {
  await p.click('#appMenu summary');
  await p.click('#' + id);
}
async function chopEqually(p) {
  await button(p, 'Chop', '#edit');
  await p.click('#slEqual');
  await p.click('#slGo');
}
const jack = (id) => `[data-j="${id}"]`;
const cables = (p) => p.evaluate(() => app.S.patch.cables.slice().sort());
const point = (loc) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
  });
async function drag(p, from, to, during) {
  await p.mouse.move(...from);
  await p.mouse.down();
  try {
    await p.mouse.move(...to, { steps: 5 });
    if (during) await during();
  } finally {
    await p.mouse.up();
  }
}
async function wire(p, a, b) {
  const before = await cables(p);
  const key = (await p.locator(jack(a)).getAttribute('data-d')) === 'out' ? a + '>' + b : b + '>' + a;
  expect(before).not.toContain(key);
  await drag(p, await point(p.locator(jack(a))), await point(p.locator(jack(b))));
  expect(await cables(p)).toEqual([...before, key].sort());
  await expect(p.locator(`.hit[data-c="${key}"]`)).toHaveCount(1);
}
async function unplug(p, a, b) {
  await p.click(jack(a));
  await p
    .locator('#note button', { hasText: /^Unplug/ })
    .filter({ hasText: b })
    .click();
}
test('drag from both endpoints of every default cable and fan out LFO', async ({ page: p }) => {
  const initial = await cables(p);
  for (const key of initial) {
    const [a, b] = key.split('>');
    await wire(p, a, 'fx.in');
    await wire(p, b, 'lfo.out');
  }
  await wire(p, 'lfo.out', 'filter.mod');
  await wire(p, 'lfo.out', 'fx.mod');
});
test('Space insert and bypass preserve inputs and undo atomically', async ({ page: p }) => {
  const base = await cables(p);
  const insert = p.locator('#fxInsert');
  await expect(insert).toHaveText('+ Insert');
  await insert.click();
  const wet = [...base.filter((c) => c !== 'amp.out>out.in'), 'amp.out>fx.in', 'fx.out>out.in'].sort();
  expect(await cables(p)).toEqual(wet);
  await p.click('#undo');
  expect(await cables(p)).toEqual(base);
  await insert.click();
  await expect(insert).toHaveText('Bypass');
  await insert.click();
  expect(await cables(p)).toEqual(base);
  await p.click('#undo');
  expect(await cables(p)).toEqual(wet);
  await wire(p, 'filter.out', 'fx.in');
  await insert.click();
  expect(await cables(p)).toEqual([...base, 'filter.out>out.in'].sort());
  await p.click('#undo');
  expect(await cables(p)).toEqual([...wet, 'filter.out>fx.in'].sort());
});
async function selectCableWithPointer(p) {
  const xy = await p.locator('.hit').evaluateAll((paths) => {
    for (const path of paths)
      for (let i = 1; i < 20; i++) {
        const pt = path
          .getPointAtLength((path.getTotalLength() * i) / 20)
          .matrixTransform(path.getScreenCTM());
        if (document.elementFromPoint(pt.x, pt.y) === path) return [pt.x, pt.y];
      }
  });
  expect(xy).toBeDefined();
  await p.mouse.click(...xy);
}
test('cable pill leaves the live tape grabbable', async ({ page: p }) => {
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.step >= 4);
  await selectCableWithPointer(p);
  const pop = p.locator('#cablePop');
  await expect(pop).toBeInViewport();
  await expect(pop).toContainText('Unplug');
  const box = await pop.boundingBox();
  expect(box.y + box.height).toBeLessThan((await p.locator('#tapeBar').boundingBox()).y);
  const [x, y] = await point(p.locator('#liveTape'));
  await drag(p, [x, y], [x + 30, y], async () => {
    await expect(p.locator('#capMeta')).toContainText('live loop');
    await expect(pop).toBeVisible();
  });
});

async function groove(p) {
  await expect(p.locator('#swingO')).toHaveText('0%');
  const [x, y] = await point(p.locator('#swingBox'));
  await drag(p, [x, y], [x + 77, y]);
  await expect(p.locator('#swingO')).toHaveText('50%');
  for (const key of ['ArrowRight', 'Shift+ArrowLeft', 'Shift+ArrowUp']) await p.keyboard.press(key);
  await expect(p.locator('#swingO')).toHaveText('55%');
  await p.click('#mSteps');
  for (const [selector, start] of [
    ['#grid [data-s]', 1],
    ['#handSteps [data-hs]', 4],
  ]) {
    const steps = p.locator(selector);
    await p.click('#accBrush');
    await steps.nth(start).click();
    await p.click('#accBrush');
    const [x, y] = await point(steps.nth(start + 1));
    await drag(p, [x, y], [x, y - 28]);
    await steps.nth(start + 2).click({ modifiers: ['Shift'] });
    for (let i = start; i < start + 3; i++)
      for (const sel of ['#grid [data-s]', '#handSteps [data-hs]']) {
        await expect(p.locator(sel).nth(i)).toHaveAttribute('aria-pressed', 'true');
        await expect(p.locator(sel).nth(i)).toHaveClass(/\bacc\b/);
      }
  }
}
const score = (p) =>
  p.evaluate(() => {
    const { swing, pats, acc, song, bpm } = app.S;
    return {
      swing,
      pats,
      acc,
      bpm,
      song: song.map(({ name, pat, bars, mute }) => ({ name, pat, bars, mute })),
    };
  });
async function share(p) {
  await p.click('#tSong');
  await p.click('#shareSong');
  const hash = await p.locator('#openSharedLink').getAttribute('href');
  expect(hash).toMatch(/^#song=.+/);
  return hash;
}
test('swing and accents in both editors, copy, clear and undo', async ({ page: p }) => {
  await groove(p);
  const a = await score(p);
  expect(a.acc[0][0]).toBe(126);
  await p.click('#copyP');
  await p.click('#tab1');
  for (const k of ['pats', 'acc']) expect((await score(p))[k][1]).toEqual(a[k][0]);
  await p.click('#clearP');
  for (const k of ['pats', 'acc']) expect((await score(p))[k][1]).toEqual(Array(8).fill(0));
  await p.click('#undo');
  expect((await score(p)).acc[1]).toEqual(a.acc[0]);
});
test('song canvases, WAV and fresh-context song link', async ({ page: p, browser }) => {
  await groove(p);
  const hash = await share(p);
  const strips = p.locator('.ptape');
  await expect(strips).toHaveCount(4);
  const colors = await strips.evaluateAll((cs) =>
    cs.map((c) => {
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const has = (r, g, b) =>
        pixels.some(
          (v, i) =>
            i % 4 === 0 && v === r && pixels[i + 1] === g && pixels[i + 2] === b && pixels[i + 3] === 255,
        );
      return [has(255, 110, 80), has(244, 200, 59)];
    }),
  );
  expect(colors).toEqual([
    [true, false],
    [true, true],
    [true, false],
    [true, false],
  ]);
  const [file] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('#wav')]);
  expect(file.suggestedFilename()).toBe('my-song.wav');
  const wav = await readFile(await file.path());
  expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
  expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
  expect(wav.readUInt32LE(24)).toBe(44100);
  expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
  const seconds = (wav.length - 44) / wav.readUInt32LE(28);
  expect(seconds).toBeGreaterThanOrEqual(38.4);
  expect(seconds).toBeLessThan(40);
  expect(wav.subarray(44).some((v) => v !== 0)).toBe(true);
  const q = await browser.newPage();
  try {
    await open(q, hash);
    await expect(q.locator('#sharedBar')).toBeVisible();
    expect(await score(q)).toEqual(await score(p));
    expect(await q.pageErrors()).toEqual([]);
  } finally {
    await q.close();
  }
});

const waitBar = (p, n) =>
  p.waitForFunction((n) => app.ui.snap?.playing && app.ui.snap.bar >= n, n, { timeout: 18000 });
async function catchPad(p, i) {
  await p.click('#capture');
  await expect(p.locator('#pad' + i)).toHaveClass(/living/);
  return p.evaluate((i) => {
    const pad = app.S.pads[i],
      { d, sr } = app.smp[pad.sid];
    return { seconds: d.length / sr, bpm: pad.recipe?.st.bpm, audible: d.some((v) => Math.abs(v) > 0.003) };
  }, i);
}
test('30s tape uses recorded tempo for beat, bar and two-bar catches', async ({ page: p }) => {
  await p.click('#play');
  await waitBar(p, 1);
  await p.press('#bpm', 'End');
  await expect(p.locator('#bpmO')).toHaveText('160');
  await waitBar(p, 4);
  await p.click('#play');
  await p.click('#back');
  await expect(p.locator('#eTitle')).toContainText('30');
  const bars = p.locator('#eBars button');
  await expect(bars.nth(3)).toBeEnabled();
  // Bar 1 contains the tempo change. Include it in the two-bar catch.
  const transition = await bars.evaluateAll(
    (bs) => (2.4 * parseFloat(bs[1].style.width)) / parseFloat(bs[0].style.width),
  );
  for (const [id, index, pad, bpm, seconds] of [
    ['eB', 0, 3, 100, 0.6],
    ['e1', 2, 4, 160, 1.5],
    ['e2', 0, 5, 100, 2.4 + transition],
  ]) {
    await p.click('#' + id);
    await bars.nth(index).click();
    await expect(p.locator('#eBars [aria-pressed=true]')).toHaveCount(id === 'e2' ? 2 : 1);
    const clip = await catchPad(p, pad);
    expect(clip.audible).toBe(true);
    expect(clip.bpm).toBe(bpm);
    expect(clip.seconds).toBeCloseTo(seconds, 2);
  }
});

async function peel(p, i, kind) {
  const [x, y] = await point(p.locator('#pad' + i));
  const end = await point(p.locator('#m-' + kind));
  expect(end[1]).toBeLessThan(y);
  await drag(p, [x, y], end, async () => {
    await expect(p.locator('#peelOverlay')).toBeVisible();
    await expect(p.locator('#peelLbl')).toContainText(kind === 'osc' ? 'Osc wave' : 'LFO shape');
  });
  await expect(p.locator('#peelOverlay')).toBeHidden();
}
const family = (p) =>
  p.evaluate(() =>
    app.S.pads.map(
      (q) =>
        q && {
          sid: q.sid,
          aid: q.aid,
          start: q.start,
          end: q.end,
          frozen: q.frozen,
          tune: q.patch?.p.oscTune,
          parents: q.parentAids,
          osc: q.patch?.p.oscSrc?.sid,
          lfo: q.patch?.p.lfoSrc?.sid,
        },
    ),
  );
async function generations(p) {
  await p.press('#bpm', 'End');
  for (const [i, kind, dest] of [
    [0, 'lfo', 3],
    [3, 'osc', 4],
  ]) {
    if (i) await p.selectOption('#preset', { label: 'Rubber bass' });
    await peel(p, i, kind);
    expect(await p.evaluate(([i, k]) => app.S.patch.p[k + 'Src'].sid === app.S.pads[i].sid, [i, kind])).toBe(
      true,
    );
    await p.click('#play');
    await waitBar(p, 1);
    expect((await catchPad(p, dest)).audible).toBe(true);
    await p.click('#play');
    await p.waitForFunction(() => !app.ui.snap?.playing);
    const f = await family(p);
    expect(f[dest].parents).toEqual([f[i].aid]);
  }
}
async function padAction(p, name) {
  await p.click('#edit summary');
  // A wrapped pad menu can extend out of its scroll container. Use its Tab
  // order so this ancestry check still exercises the action on narrow layouts.
  const choices = p.locator('#edit .menu button');
  const index = (await choices.allTextContents()).indexOf(name);
  expect(index).toBeGreaterThanOrEqual(0);
  for (let i = 0; i <= index; i++) await p.keyboard.press('Tab');
  await expect(choices.nth(index)).toBeFocused();
  await p.keyboard.press('Enter');
}
async function root(p) {
  await p.click('#pad0');
  await button(p, 'Open its patch', '#edit');
  await expect(p.locator('#rippleBar')).toBeVisible();
}
async function ripple(p) {
  // A single range step rounds back to the same whole semitone.
  const tune = await p.evaluate(() => app.S.patch.p.oscTune);
  await p.press('#p-oscTune', 'PageUp');
  expect(await p.evaluate(() => app.S.patch.p.oscTune)).toBeGreaterThan(tune);
  await p.locator('#rippleBar button', { hasText: /Ripple/ }).click();
  await expect(p.locator('#say')).toContainText('Rippled');
}
test('three generations, Lineage, Chop, cycle prevention, Freeze and atomic Ripple history', async ({
  page: p,
}) => {
  await generations(p);
  await padAction(p, 'Lineage');
  await expect(p.locator('#say')).toContainText('Kick drum → Sound 1 → Sound 2');
  await chopEqually(p);
  await padAction(p, 'Freeze');
  await expect(p.locator('#pad4')).toHaveClass(/frozen/);
  const before = await family(p);
  expect(before.slice(4).map((q) => [q.aid, q.start, q.end])).toEqual(
    [0, 1, 2, 3].map((i) => [before[4].aid, i / 4, (i + 1) / 4]),
  );
  await root(p);
  const patch = await p.evaluate(() => app.S.patch);
  for (const idx of [0, 5]) {
    await peel(p, idx, 'osc');
    await expect(p.locator('#note')).toContainText('loop its ancestry');
    expect(await p.evaluate(() => app.S.patch)).toEqual(patch);
    await p.click('#note .xbtn');
  }
  await ripple(p);
  const after = await family(p);
  expect(after[4]).toEqual(before[4]);
  expect(after[0].tune).toBeGreaterThan(before[0].tune);
  for (const i of [0, 3, 5, 6, 7]) expect(after[i].sid).not.toBe(before[i].sid);
  expect(after[3].lfo).toBe(after[0].sid);
  expect(after.slice(5).every((q) => q.osc === after[3].sid && q.sid === after[5].sid)).toBe(true);
  await p.click('#undo');
  expect(await family(p)).toEqual(before);
  await menu(p, 'redo');
  expect(await family(p)).toEqual(after);
  await p.click('#pad4');
  await padAction(p, 'Unfreeze');
  await root(p);
  await ripple(p);
  const reunited = await family(p);
  expect(reunited[4].sid).not.toBe(before[4].sid);
  expect(
    reunited.slice(4).every((q) => !q.frozen && q.sid === reunited[4].sid && q.osc === reunited[3].sid),
  ).toBe(true);
});

async function firstChallenge(p, skip = false) {
  await menu(p, 'tryCh');
  await button(p, 'Tone gets brighter & darker');
  expect(await cables(p)).toContain('lfo.out>filter.mod');
  if (skip) await button(p, 'Skip to repair');
  else {
    await waitBar(p, 1);
    await catchPad(p, 3);
  }
  await expect(p.locator('#gText')).toContainText('Repair');
  await unplug(p, 'lfo.out', 'Filter Sweep');
  await expect(p.locator('#gText')).toContainText('solved!');
}
test('classroom challenges 1–5 including all four ear trials', async ({ page: p }) => {
  const original = await cables(p);
  await firstChallenge(p);
  await button(p, 'Next challenge');
  await button(p, 'Ready to predict');
  await button(p, 'Total silence');
  await wire(p, 'filter.out', 'amp.in');
  await expect(p.locator('#gText')).toContainText('Broken Wire solved!');
  await button(p, 'Next challenge');
  await button(p, 'Short, sharp plucks');
  const r = await p.locator('#m-env canvas').boundingBox();
  await drag(p, [r.x + 25, r.y + r.height - 9], [r.x + 25, r.y + 10]);
  await expect(p.locator('#gText')).toContainText('Pluck vs. Sing solved!');
  await button(p, 'Next challenge');
  await button(p, 'Brightness (Filter)');
  await wire(p, 'lfo.out', 'amp.mod');
  await unplug(p, 'lfo.out', 'Filter Sweep');
  await expect(p.locator('#gText')).toContainText('Different Wire solved!');
  await button(p, 'Next challenge');
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    if (i) await button(p, 'Another round');
    const before = await p.evaluate(() => app.S.patch);
    await button(p, 'Apply change');
    const after = await p.evaluate(() => app.S.patch);
    const answer =
      before.p.filtCut !== after.p.filtCut
        ? 'Filter'
        : before.p.oscWave !== after.p.oscWave
          ? 'Oscillator'
          : after.cables.includes('lfo.out>filter.mod')
            ? 'LFO'
            : 'Nothing changed';
    seen.add(answer);
    await button(p, answer);
    await expect(p.locator('#gText')).toContainText('Spot on!');
  }
  expect(seen.size).toBe(4);
  await button(p, 'Return to my patch');
  expect(await cables(p)).toEqual(original);
  await expect(p.locator('#pad3')).toHaveClass(/living/);
});
test('cold friend puzzle under suspended autoplay', async ({ page: p, browser }) => {
  await firstChallenge(p, true);
  await button(p, 'Share puzzle');
  await unplug(p, 'filter.out', 'Amp In');
  await button(p, 'Copy puzzle link');
  const hash = await p.locator('#openPuzzleLink').getAttribute('href');
  expect(hash).toMatch(/^#puzzle=.+/);
  const q = await browser.newPage();
  try {
    // page.evaluate can carry user activation. Probe before any automation runs.
    await q.addInitScript(() => {
      const probe = new AudioContext();
      window.coldAudioState = probe.state;
      probe.close();
    });
    await open(q, hash);
    expect(await q.evaluate(() => [window.coldAudioState, app.ui.playing])).toEqual(['suspended', false]);
    await expect(q.getByText('Play target', { exact: true })).toBeVisible();
    await button(q, 'Try fixing it');
    await q.waitForFunction(() => app.ui.snap?.playing);
    await wire(q, 'filter.out', 'amp.in');
    await expect(q.locator('#gText')).toContainText('Friend puzzle solved!');
    await button(q, 'Return to my patch');
    expect(q.url()).toBe(origin);
    expect(await q.pageErrors()).toEqual([]);
  } finally {
    await q.close();
  }
});
async function saved(p) {
  return p.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open('patch-to-song');
      r.onsuccess = () => resolve(r.result);
    });
    const work = db.transaction('kv').objectStore('kv').get('work');
    db.close();
    return new Promise((resolve) => {
      work.onsuccess = () => resolve(work.result?.s.patch);
    });
  });
}
test('mid-challenge reload preserves the saved patch', async ({ page: p }) => {
  await p.click('#fxInsert');
  const patch = await p.evaluate(() => app.S.patch);
  await expect.poll(() => saved(p)).toEqual(patch);
  await menu(p, 'tryCh');
  await button(p, 'Tone gets brighter & darker');
  await expect(p.locator('#undo')).toBeDisabled();
  await waitBar(p, 1);
  await p.reload();
  await ready(p);
  expect(await p.evaluate(() => app.S.patch)).toEqual(patch);
  await expect(p.locator('#guide')).toBeHidden();
});
test('Demo song exits shared preview and Undo restores local work', async ({ page: p }) => {
  const hash = await share(p);
  await p.press('#bpm', 'End');
  const mine = await score(p);
  await p.goto(origin + hash);
  await expect(p.locator('#sharedBar')).toBeVisible();
  await expect(p.locator('#undo')).toBeDisabled();
  expect((await score(p)).bpm).toBe(100);
  await menu(p, 'demoSong');
  await expect(p.locator('#sharedBar')).toBeHidden();
  expect((await score(p)).bpm).toBe(144);
  await p.click('#undo');
  expect(await score(p)).toEqual(mine);
});

for (const [width, height] of [
  [1366, 768],
  [1024, 768],
  [820, 768],
  [820, 1180],
  [390, 844],
]) {
  test.describe(width + '×' + height, () => {
    test.use({ viewport: { width, height }, hasTouch: width === 390 });
    test('rack, tape, pattern and song remain usable', async ({ page: p }) => {
      for (const id of ['play', 'back', 'liveTape', 'pad0', 'pad7', 'capture', 'mSteps']) {
        await expect(p.locator('#' + id)).toBeInViewport({ ratio: 0.98 });
      }
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390) {
        const pan = p.locator('#patch .pan');
        await p.tap(jack('lfo.out'));
        const x = await pan.evaluate((e) => e.scrollLeft);
        expect(x).toBeGreaterThan(0);
        await expect(p.locator(jack('lfo.out'))).toHaveClass(/armed/);
        await p.tap(jack('osc.mod'));
        expect(await pan.evaluate((e) => e.scrollLeft)).toBeLessThan(x);
        expect(await cables(p)).toContain('lfo.out>osc.mod');
      } else {
        await expect(p.locator('#mods')).toBeInViewport({ ratio: 0.99 });
        await wire(p, 'lfo.out', 'filter.mod');
      }
      await p.click('#mSteps');
      await p.locator('[data-hs="15"]').click();
      if (width < 1366) await p.click('#tPads');
      await expect(p.locator('#grid [data-s="15"]').first()).toHaveAttribute('aria-pressed', 'true');
      await p.click('#accBrush');
      await p.locator('#grid [data-s]').first().click();
      await expect(p.locator('#grid [data-s]').first()).toHaveClass(/acc/);
      await p.click('#tSong');
      await expect(p.locator('.ptape').first()).toBeInViewport();
      await p.click('#tPatch');
      await expect(p.locator('#mods')).toBeInViewport();
    });
  });
}

test('pending autosave at challenge entry preserves saved patch', async ({ page: p }) => {
  await p.click('#fxInsert');
  const patch = await p.evaluate(() => app.S.patch);
  await expect.poll(() => saved(p)).toEqual(patch);
  // Keep input inside the 500 ms debounce even on a slow CI worker.
  const now = new Date();
  await p.clock.install({ time: now });
  await p.clock.pauseAt(new Date(+now + 60000));
  await p.press('#bpm', 'End');
  await menu(p, 'tryCh');
  const challenge = await p.evaluate(() => app.S.patch);
  expect(challenge).not.toEqual(patch);
  await p.clock.fastForward(600);
  await p.clock.resume();
  await p.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.step >= 4);
  await p.reload();
  await ready(p);
  await expect(p.locator('#bpmO')).toHaveText('160');
  const reloaded = await p.evaluate(() => app.S.patch);
  expect(await p.pageErrors()).toEqual([]);
  expect(reloaded).toEqual(patch);
});

test.describe('adversarial', () => {
  for (const type of ['song', 'puzzle']) {
    test('reject corrupt #' + type + '= links without changing local work', async ({ page: p }) => {
      await p.click('#fxInsert');
      const patch = await p.evaluate(() => app.S.patch);
      await expect.poll(() => saved(p)).toEqual(patch);
      const original = await score(p);
      const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
      const invalid =
        type === 'song' ? { v: 1, pads: [], pats: [], song: [null] } : { v: 1, ok: patch, bad: { p: {} } };
      const bad = [
        '%%%!',
        encode(invalid),
        encode({ v: 2 }),
        encode({ v: 1 }).slice(0, -2),
        'X'.repeat(17000),
      ];
      for (const [i, code] of bad.entries()) {
        // Change query too, so each fragment goes through the cold-load path.
        await p.goto(origin + '?case=' + i + '#' + type + '=' + code);
        await ready(p);
        expect(await p.evaluate(() => [app.ui.ch, app.ui.sharedSnap, app.S.patch])).toEqual([
          null,
          null,
          patch,
        ]);
        expect(await score(p)).toEqual(original);
        await expect(p.locator('#sharedBar')).toBeHidden();
        await expect(p.locator('#guide')).toBeHidden();
      }
      await p.click('#fxInsert');
      await expect(p.locator('#fxInsert')).toHaveText('+ Insert');
    });
  }
  test('rapid undo and redo spanning three-generation Ripple and Chop', async ({ page: p }) => {
    await generations(p);
    const original = await family(p);
    await chopEqually(p);
    const chopped = await family(p);
    expect(chopped.filter(Boolean)).toHaveLength(8);
    await root(p);
    await ripple(p);
    const updated = await family(p);
    expect(updated[4].sid).not.toEqual(chopped[4].sid);
    // Four commits: Chop, open root, tune, Ripple.
    for (let i = 0; i < 3; i++) {
      for (let n = 0; n < 4; n++) await p.keyboard.press('Control+z');
      expect(await family(p)).toEqual(original);
      for (let n = 0; n < 4; n++) await p.keyboard.press('Control+Shift+z');
      expect(await family(p)).toEqual(updated);
    }
  });
  test('eight full pads require confirmation before replacement', async ({ page: p }) => {
    await menu(p, 'demoSong');
    const full = await family(p);
    expect(full.filter(Boolean)).toHaveLength(8);
    await p.click('#tPatch');
    await p.click('#live');
    await p.click('#play');
    await waitBar(p, 1);
    await p.click('#capture');
    await expect(p.locator('#placeBar')).toBeVisible();
    await p.click('#pad2');
    await expect(p.locator('#pad2')).toContainText('Replace?');
    await p.click('#pad7');
    await expect(p.locator('#pad7')).toContainText('Replace?');
    expect(await family(p)).toEqual(full);
    await p.click('#pad7');
    await expect(p.locator('#placeBar')).toBeHidden();
    const replaced = await family(p);
    expect(replaced.slice(0, 7)).toEqual(full.slice(0, 7));
    expect(replaced[7].sid).not.toBe(full[7].sid);
    await p.click('#undo');
    expect(await family(p)).toEqual(full);
  });
  test('record pattern changes with swing and accents', async ({ page: p }) => {
    await groove(p);
    const original = await score(p);
    await p.click('#tSong');
    await p.click('#rec');
    await p.waitForFunction(() => app.ui.rec?.[0]?.pat === 0);
    for (const pat of [1, 0]) {
      await p.click('#go' + pat);
      await p.waitForFunction((pat) => app.ui.rec?.at(-1)?.pat === pat, pat);
    }
    await p.click('#rec');
    const recorded = await score(p);
    expect(recorded.song.map((part) => part.pat)).toEqual([0, 1, 0]);
    expect(recorded.song.every((part) => part.bars >= 1)).toBe(true);
    expect(recorded.swing).toBe(55);
    expect(recorded.acc).toEqual(original.acc);
    expect(recorded.pats).toEqual(original.pats);
    await expect(p.locator('.ptape')).toHaveCount(3);
    await p.click('#undo');
    expect(await score(p)).toEqual(original);
  });
});

// Native Tab traversal only. A missing destination or a cycle is a hard failure.
async function tabTo(p, selector, reverse = false) {
  const visited = new Set();
  for (let i = 0; i < 320; i++) {
    await p.keyboard.press(reverse ? 'Shift+Tab' : 'Tab');
    const { hit, index, label } = await p.evaluate((selector) => {
      const el = document.activeElement;
      return {
        hit: el.matches(selector),
        index: Array.prototype.indexOf.call(document.querySelectorAll('*'), el),
        label: el.id || el.getAttribute('aria-label') || el.tagName,
      };
    }, selector);
    if (hit) return p.locator(':focus');
    expect(visited.has(index), 'Focus cycle at ' + label + ' before ' + selector).toBe(false);
    visited.add(index);
  }
  throw new Error('Tab never reached ' + selector);
}

async function tabSequence(p, selectors, reverse = false) {
  for (const selector of selectors) {
    await p.keyboard.press(reverse ? 'Shift+Tab' : 'Tab');
    await expect(p.locator(selector)).toBeFocused();
  }
}

test.describe('keyboard only and accessibility', () => {
  test('header navigation, named controls, pressed states and menu exit', async ({ page: p }) => {
    await tabSequence(p, ['#play']);
    await expect(p.locator(':focus')).toHaveAccessibleName('Play loop');
    for (const state of ['true', 'false']) {
      await p.keyboard.press('Space');
      await expect(p.locator('#play')).toHaveAttribute('aria-pressed', state);
      await expect(p.locator('#play')).toBeFocused();
    }
    await tabSequence(p, ['#live']);
    await p.keyboard.press('Enter');
    await expect(p.locator('#live')).toHaveAttribute('aria-pressed', 'false');
    await expect(p.locator(':focus')).toHaveAccessibleName('Patch off');
    await tabSequence(p, ['#bpm']);
    await expect(p.locator(':focus')).toHaveAccessibleName(/BPM/);
    for (let i = 0; i < 4; i++) {
      await tabSequence(p, ['#cue' + i]);
      await expect(p.locator(':focus')).toHaveAccessibleName('Play or queue pattern ' + 'ABCD'[i]);
      await expect(p.locator(':focus')).toHaveAttribute('aria-pressed', String(i === 0));
    }
    await tabSequence(p, ['#preset', '#dareBtn', '#wideBtn', '#earBtn', '#appMenu summary']);
    await expect(p.locator(':focus')).toHaveAccessibleName('More tools and menu');
    await p.keyboard.press('Enter');
    await tabSequence(p, ['#myProjects', '#take', '#nudge', '#tryDare', '#tryCh']);
    await p.keyboard.press('Escape');
    await expect(p.locator('#tryCh')).toBeHidden();
    await tabSequence(p, ['#tPatch', '#tPads', '#tSong', '#tPerform', '#seqMode', '#scaleSel', '#n0']);
    await tabSequence(p, ['#scaleSel', '#seqMode', '#tPerform', '#tSong', '#tPads', '#tPatch', '#appMenu summary'], true);
  });

  test('all numeric scrubbers, Swing and Accent keep keyboard focus', async ({ page: p }) => {
    for (const id of ['envA', 'envD', 'envS', 'envR', 'filtCut', 'filtRes', 'fxTime', 'fxFeed']) {
      const selector = '#p-' + id;
      const input = p.locator(selector);
      await tabTo(p, selector);
      const value = Number(await input.inputValue());
      for (const [key, delta] of [
        ['ArrowRight', 10],
        ['Shift+ArrowDown', 9],
      ]) {
        await p.keyboard.press(key);
        await expect(input).toBeFocused();
        await expect(input).toHaveValue(String(value + delta));
        await expect(input).toHaveAttribute(
          'aria-valuetext',
          await input.locator('..').locator('output').innerText(),
        );
      }
    }
    await tabTo(p, '#swing');
    const swing = p.locator('#swing');
    await expect(swing).toHaveAccessibleName('Swing amount');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Shift+ArrowUp');
    await expect(swing).toBeFocused();
    await expect(swing).toHaveAttribute('aria-valuetext', '6%');
    await tabSequence(p, ['#accBrush']);
    await p.keyboard.press('Space');
    await expect(p.locator('#accBrush')).toHaveAttribute('aria-pressed', 'true');
    await tabSequence(p, ['#swing'], true);
  });

  test('numeric scrubbers have accessible names', async ({ page: p }) => {
    const sliders = p.locator('#mods .num input');
    await expect(sliders.filter({visible:true})).toHaveCount(8);
    await p.selectOption('#preset','Tine keys');
    await expect(sliders.filter({visible:true})).toHaveCount(12);
    for (const [id, name] of Object.entries({fmRatio:'Ratio',fmAmt:'Amount',fmFall:'Fall',fmTail:'Tail'})) {
      await expect(p.locator('#p-'+id)).toHaveAccessibleName('Oscillator '+name);
    }
    const unnamed = await p
      .locator('#mods')
      .getByRole('slider', { name: '', exact: true })
      .and(sliders)
      .count();
    expect(unnamed).toBe(0);
    await expect(p.locator('#p-filtCut')).toHaveAccessibleName('Filter Cutoff');
    await expect(p.locator('#p-fxTime')).toHaveAccessibleName('Space Time');
    await p.locator('#m-fx').getByRole('button', { name: 'Room', exact: true }).click();
    await expect(p.locator('#p-fxTime')).toHaveAccessibleName('Space Size');
    await expect(p.locator('#p-fxFeed')).toHaveAccessibleName('Space Decay');
  });

  for (const hand of [false, true]) {
    const row = hand ? '#handSteps' : '#grid';
    test(row + ' keeps focus on step activation', async ({ page: p }) => {
      if (hand) {
        await tabTo(p, '#mSteps', true);
        await p.keyboard.press('Enter');
        await expect(p.locator('#mSteps')).toHaveAttribute('aria-pressed', 'true');
      }
      const selector = hand ? '#handSteps [data-hs="1"]' : '#grid [data-s="1"]';
      const step = p.locator(selector).first();
      await tabTo(p, selector);
      await expect(step).toBeFocused();
      await expect(step).toHaveAccessibleName(/Kick drum, step 2$/);
      await expect(step).toHaveAttribute('aria-pressed', 'false');
      await p.keyboard.press('Enter');
      await expect(step).toHaveAttribute('aria-pressed', 'true');
      await expect(step).toBeFocused();
    });
  }

  test('Tab crosses all grid rows and can return from the deck', async ({ page: p }) => {
    await tabTo(p, '#grid .rname');
    for (let i = 0; i < 128; i++) {
      if (i && i % 16 === 0) await tabSequence(p, ['#grid .rname:focus']);
      await p.keyboard.press('Tab');
      const step = p.locator('#grid [data-s]').nth(i);
      await expect(step).toBeFocused();
      await expect(step).toHaveAccessibleName(new RegExp(', step ' + ((i % 16) + 1) + '$'));
      await expect(step).toHaveAttribute('aria-pressed', /^(true|false)$/);
    }
    await tabSequence(p, ['#back', '#pad0']);
    await tabSequence(p, ['#back', '#grid [data-s="15"]:focus'], true);
  });

  test('keyboard cable selection reaches the Selected cable panel', async ({ page: p }) => {
    const amp = await tabTo(p, jack('amp.out'));
    await expect(amp).toHaveAccessibleName('Amp Out, output');
    await p.keyboard.press('Enter');
    await expect(p.locator('#note')).toContainText('Unplug Out In');
    await p.keyboard.press('Escape');
    await expect(p.locator('#note')).toBeHidden();
    await tabTo(p, '#p-outVol');
    await expect(p.locator('#wires .hit')).toHaveCount(6);
    await p.keyboard.press('Tab');
    expect(await p.evaluate(() => !!document.activeElement.closest('#wires'))).toBe(true);
    await p.keyboard.press('Enter');
    await expect(p.getByRole('region', { name: 'Selected cable' })).toBeVisible();
    await expect(p.locator('#cablePop button').first()).toBeFocused();
    await expect(p.locator(':focus')).toHaveAccessibleName('Listen');
    await p.keyboard.press('Escape');
    await expect(p.locator('#cablePop')).toBeHidden();
  });

  test('Steps row permits forward and reverse navigation', async ({ page: p }) => {
    await tabTo(p, '#mSteps', true);
    await p.keyboard.press('Space');
    await expect(p.locator('#handSteps')).toHaveAccessibleName('Selected pad 16 steps');
    for (let i = 0; i < 16; i++) {
      await tabSequence(p, ['#handSteps [data-hs="' + i + '"]']);
      await expect(p.locator(':focus')).toHaveAccessibleName('Pattern A, Kick drum, step ' + (i + 1));
    }
    await tabTo(p, '#mSteps', true);
    await tabSequence(p, ['#mKeys', '#capture'], true);
  });

  test('30s panel allows reverse entry, clip selection and forward exit', async ({ page: p }) => {
    await tabTo(p, '#back', true);
    const back = p.locator('#back');
    await expect(back).toHaveAttribute('aria-controls', 'rewind');
    await expect(back).toHaveAttribute('aria-expanded', 'false');
    await p.keyboard.press('Enter');
    await expect(back).toHaveAttribute('aria-expanded', 'true');
    await expect(p.getByRole('region', { name: 'The last 30 seconds of tape' })).toBeVisible();
    await tabTo(p, '#eClose', true);
    await expect(p.locator(':focus')).toHaveAccessibleName('Close the tape');
    await tabSequence(p, ['#eRefresh', '#eAll', '#ePatch', '#e2', '#e1', '#eB'], true);
    await p.keyboard.press('Space');
    await expect(p.locator('#eB')).toHaveAttribute('aria-pressed', 'true');
    await expect(p.locator('#e1')).toHaveAttribute('aria-pressed', 'false');
    await tabTo(p, '#back');
    await p.keyboard.press('Enter');
    await expect(back).toHaveAttribute('aria-expanded', 'false');
    await tabSequence(p, ['#pad0']);
  });

  test('Escape from inside 30s returns focus to 30s button', async ({ page: p }) => {
    await tabTo(p, '#back', true);
    await p.keyboard.press('Enter');
    await tabTo(p, '#eClose', true);
    await p.keyboard.press('Escape');
    await expect(p.locator('#rewind')).toBeHidden();
    await expect(p.locator('#back')).toHaveAttribute('aria-expanded', 'false');
    await expect(p.locator('#back')).toBeFocused();
  });
});

test('open cable panel has an accessible name', async ({ page: p }) => {
  await selectCableWithPointer(p);
  const panel = p.locator('#cablePop');
  await expect(panel).toBeVisible();
  await tabTo(p, '#cablePop button:first-of-type');
  await expect(p.locator(':focus')).toHaveAccessibleName('Listen');
  await p.keyboard.press('Tab');
  await expect(p.locator(':focus')).toHaveAccessibleName('Hold mute');
  await p.keyboard.press('Tab');
  await expect(p.locator(':focus')).toHaveAccessibleName('Unplug');
  await p.keyboard.press('Tab');
  await expect(p.locator(':focus')).toHaveAccessibleName('Close cable panel');
  await tabSequence(p, ['#pname']);
  await tabSequence(p, ['#cablePop .xbtn'], true);
  await expect(p.getByRole('region', { name: 'Selected cable' })).toHaveCount(1);
  await p.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('Draw move tool switch preserves prior part curve and explicit switch converts it', async ({ page: p }) => {
  await p.click('#tSong');
  await p.click('#drawMv');
  const pads = p.locator('.mvpad');
  const r0 = await pads.nth(0).boundingBox();
  await drag(p, [r0.x + 8, r0.y + r0.height - 8], [r0.x + r0.width - 8, r0.y + 8]);
  expect(await p.evaluate(() => app.S.song[0].mv?.[0])).toBe('f');
  await p.locator('#rule').getByRole('button', { name: 'Volume', exact: true }).click();
  expect(await p.evaluate(() => app.S.song[0].mv?.[0])).toBe('f');
  const r1 = await pads.nth(1).boundingBox();
  await drag(p, [r1.x + 8, r1.y + 8], [r1.x + r1.width - 8, r1.y + r1.height - 8]);
  expect(await p.evaluate(() => [app.S.song[0].mv?.[0], app.S.song[1].mv?.[0]])).toEqual(['f', 'v']);
  await p.locator('#rule').getByRole('button', { name: 'Filter', exact: true }).click();
  await p.locator('#rule').getByRole('button', { name: /Switch .* to Filter/ }).click();
  expect(await p.evaluate(() => [app.S.song[0].mv?.[0], app.S.song[1].mv?.[0]])).toEqual(['f', 'f']);
});

test('queued pattern switch never drops an active step press or shifts the grid', async ({ page: p }) => {
  await p.press('#bpm', 'End');
  const y0 = (await p.locator('#grid').boundingBox()).y;
  await p.click('#play');
  await p.click('#tab2');
  await expect(p.locator('#patWarn')).toBeVisible();
  expect((await p.locator('#grid').boundingBox()).y).toBe(y0);
  await p.click('#tab0');
  await p.click('#cue1');
  await p.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.step % 16 >= 12);
  const step = p.locator('#grid [data-s="1"]').first();
  await expect(step).toHaveAttribute('aria-pressed', 'false');
  const [x, y] = await point(step);
  await p.mouse.move(x, y);
  await p.mouse.down();
  try {
    await p.waitForFunction(() => app.ui.playPat === 1, { timeout: 6000 });
  } finally {
    await p.mouse.up();
  }
  await expect(step).toHaveAttribute('aria-pressed', 'true');
});

test('Edit follows Play by default and Lock edit pins a pattern during playback', async ({ page: p }) => {
  await p.press('#bpm', 'End');
  // Queue B before the first audio worklet has finished loading.
  await p.evaluate(() => {
    document.querySelector('#play').click();
    document.querySelector('#cue1').click();
  });
  await p.waitForFunction(() => app.ui.playPat === 1, { timeout: 6000 });
  expect(await p.evaluate(() => [app.ui.playPat, app.ui.editPat, app.ui.editLock])).toEqual([1, 1, false]);
  await expect(p.locator('#patWarn')).toBeHidden();
  await p.click('#editLock');
  await expect(p.locator('#editLock')).toHaveAttribute('aria-pressed', 'true');
  await p.click('#cue0');
  await p.waitForFunction(() => app.ui.playPat === 0, { timeout: 6000 });
  expect(await p.evaluate(() => [app.ui.playPat, app.ui.editPat, app.ui.editLock])).toEqual([0, 1, true]);
  await expect(p.locator('#patWarn')).toBeVisible();
  await p.locator('#patWarn').getByRole('button', { name: 'Follow A', exact: true }).click();
  expect(await p.evaluate(() => [app.ui.playPat, app.ui.editPat, app.ui.editLock])).toEqual([0, 0, false]);
  await expect(p.locator('#patWarn')).toBeHidden();
  await p.click('#tab2');
  expect(await p.evaluate(() => [app.ui.playPat, app.ui.editPat, app.ui.editLock])).toEqual([0, 2, true]);
  await p.locator('#patWarn').getByRole('button', { name: 'Play C', exact: true }).click();
  await p.waitForFunction(() => app.ui.playPat === 2, { timeout: 6000 });
  expect(await p.evaluate(() => [app.ui.playPat, app.ui.editPat, app.ui.editLock])).toEqual([2, 2, false]);
  await expect(p.locator('#patWarn')).toBeHidden();
});

test('Living Instrument: Dare Keep both consent, 1-Undo, Perform Song XY, and Cover PNG export', async ({ page: p }) => {
  await p.click('#dareBtn');
  await expect(p.locator('#dareBar')).toBeVisible();
  await expect(p.locator('#mods')).toBeInViewport({ ratio: 0.99 });
  await expect(p.locator('#dareTitle')).toContainText('nervous');
  await expect(p.locator('#dareCue')).not.toContainText('LFO Out');
  await wire(p, 'lfo.out', 'filter.mod');
  // A/B comparison + Keep both must restore the active wave button and monitor patch cleanly
  await p.locator('#m-osc .waves button[aria-label="Square"]').click();
  await expect(p.locator('#m-osc .waves button[aria-label="Square"]')).toHaveAttribute('aria-pressed', 'true');
  await p.locator('#dareBar').getByRole('button', { name: 'Hear original', exact: true }).click();
  await expect(p.locator('#m-osc .waves button[aria-label="Saw"]')).toHaveAttribute('aria-pressed', 'true');
  // Pair 1 (Pads 4 & 5) — 1 Undo must reverse both pads, and rack must restore Square!
  await p.locator('#dareBar').getByRole('button', { name: 'Keep both', exact: true }).click();
  await expect(p.locator('#m-osc .waves button[aria-label="Square"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await p.evaluate(() => app.S.patch.p.oscWave)).toBe(3);
  await expect(p.locator('#pad3')).toHaveClass(/living/);
  await expect(p.locator('#pad4')).toHaveClass(/living/);
  expect(await p.evaluate(() => [!!(app.S.pats[0][3] & 1), !!(app.S.pats[1][4] & 1)])).toEqual([true, true]);
  await p.click('#undo');
  expect(await p.evaluate(() => [app.S.pads[3], app.S.pads[4]])).toEqual([null, null]);
  // Re-create Pair 1 (Pads 4 & 5) + Pair 2 (Pads 6 & 7) -> only Pad 8 empty (1 free slot)
  await p.locator('#dareBar').getByRole('button', { name: 'Keep both', exact: true }).click();
  await p.locator('#dareBar').getByRole('button', { name: 'Keep both', exact: true }).click();
  const snapBefore = await p.evaluate(() => ({ pads: app.S.pads.map(q => q?.sid || null), pats: app.S.pats, undoDisabled: document.querySelector('#undo').disabled }));
  await p.locator('#dareBar').getByRole('button', { name: 'Argue', exact: true }).click();
  await p.locator('#dareBar').getByRole('button', { name: 'Keep both', exact: true }).click();
  await expect(p.locator('#note')).toContainText('Keep both needs 2 pad slots');
  await p.locator('#note').getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await p.evaluate(() => ({ pads: app.S.pads.map(q => q?.sid || null), pats: app.S.pats, undoDisabled: document.querySelector('#undo').disabled }))).toEqual(snapBefore);
  // Confirm replacement fills all 8 pads (0 free slots); next Keep both must also ask before overwriting
  await p.locator('#dareBar').getByRole('button', { name: 'Keep both', exact: true }).click();
  await p.locator('#note').getByRole('button', { name: 'Replace & Keep both', exact: true }).click();
  const fullSnap = await p.evaluate(() => app.S.pads.map(q => q?.sid || null));
  expect(fullSnap.every(Boolean)).toBe(true);
  await p.locator('#dareBar').getByRole('button', { name: 'Keep both', exact: true }).click();
  await expect(p.locator('#note')).toContainText('Keep both needs 2 pad slots');
  await p.locator('#note').getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await p.evaluate(() => app.S.pads.map(q => q?.sid || null))).toEqual(fullSnap);
  await p.locator('#dareBar .xbtn').click();
  await expect(p.locator('#dareBar')).toBeHidden();
  // Perform stage + Song mode XY pad leaves patch recipes untouched
  await p.click('#tPerform');
  await expect(p.locator('#stageCanvas')).toBeVisible();
  await p.click('#pmSong');
  const cutBefore = await p.evaluate(() => app.S.patch.p.filtCut);
  const xy = await p.locator('#perfXY').boundingBox();
  await drag(p, [xy.x + 20, xy.y + 12], [xy.x + xy.width - 20, xy.y + xy.height - 12]);
  expect(await p.evaluate(() => app.S.patch.p.filtCut)).toBe(cutBefore);
  const [cover] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#perfCover')]);
  expect(cover.suggestedFilename()).toBe('patch-to-song-cover.png');
});

test('Ripple bar updates on pad rename and shared preview Return stays clickable after WAV export', async ({
  page: p,
  browser,
}) => {
  await p.click('#pad0');
  await button(p, 'Open its patch', '#edit');
  await expect(p.locator('#rippleBar')).toContainText('Editing "Kick drum"');
  await p.fill('#pname', 'Boom');
  await p.locator('#pname').blur();
  await expect(p.locator('#rippleBar')).toContainText('Editing "Boom"');
  const hash = await share(p);
  const q = await browser.newPage();
  try {
    await open(q, hash);
    await expect(q.locator('#sharedBar')).toBeVisible();
    await Promise.all([q.waitForEvent('download', { timeout: 30000 }), q.click('#wav')]);
    await expect(q.locator('#note')).toBeVisible();
    await q.locator('#sharedBar').getByRole('button', { name: 'Return to mine', exact: true }).click({ timeout: 2500 });
    await expect(q.locator('#sharedBar')).toBeHidden();
    expect(await q.pageErrors()).toEqual([]);
  } finally {
    await q.close();
  }
});

test('Dares never lose a change made while hearing the original', async ({ page: p }) => {
  const bar = p.locator('#dareBar');
  const button = (name) => bar.getByRole('button', { name, exact: true });
  const wave = (name) => p.locator(`#m-osc .waves button[aria-label="${name}"]`).click();
  const now = () => p.evaluate(() => app.S.patch.p.oscWave);
  const [, TRIANGLE, SAW, SQUARE] = [0, 1, 2, 3];
  await p.click('#dareBtn');
  await wave('Square');
  await button('Hear original').click();
  expect(await now()).toBe(SAW);
  // Changing the patch starts a new version from the original, and Undo brings the earlier version back
  await wave('Triangle');
  await expect(button('Hear original')).toBeVisible();
  await button('Hear original').click();
  await button('Hear yours').click();
  expect(await now()).toBe(TRIANGLE);
  await p.click('#undo');
  expect(await now()).toBe(SQUARE);
  // Undo and Redo while hearing the original land on your version, and Hear yours cannot discard them
  await button('Hear original').click();
  await p.click('#undo');
  expect(await now()).toBe(SAW);
  await expect(button('Hear original')).toBeVisible();
  await p.click('#appMenu summary');
  await p.click('#redo');
  expect(await now()).toBe(SQUARE);
  // A challenge opened while hearing the original closes the Dare and gives your version back afterwards
  await button('Hear original').click();
  await p.click('#appMenu summary');
  await p.click('#tryCh');
  await expect(bar).toBeHidden();
  expect(await p.evaluate(() => app.ui.chSnap.patch.p.oscWave)).toBe(SQUARE);
});

test('A pattern change while hearing the original saves your version, not the original', async ({ page: p }) => {
  const wave = () => p.evaluate(() => app.S.patch.p.oscWave);
  await p.click('#dareBtn');
  await p.locator('#m-osc .waves button[aria-label="Square"]').click();
  await p.locator('#dareBar').getByRole('button', { name: 'Hear original', exact: true }).click();
  await p.locator('#grid button[data-s]').nth(1).click();
  await expect(p.locator('#dareBar').getByRole('button', { name: 'Hear yours', exact: true })).toBeVisible();
  expect(await wave()).toBe(2);
  await p.waitForTimeout(900); // the autosave waits half a second
  await p.reload();
  await p.waitForFunction(() => window.app?.ui.ready);
  expect(await wave()).toBe(3);
  expect(await p.evaluate(() => !!(app.S.pats[0][0] & 2))).toBe(true);
});

test('Start over during Dare Hear original clears work cleanly across reload', async ({ page: p }) => {
  const wave = () => p.evaluate(() => app.S.patch.p.oscWave);
  await p.click('#dareBtn');
  await p.locator('#m-osc .waves button[aria-label="Square"]').click();
  await p.locator('#dareBar').getByRole('button', { name: 'Hear original', exact: true }).click();
  await p.click('#appMenu summary');
  // First click asks for confirmation without closing the Dare or discarding edits
  await p.click('#reset');
  await expect(p.locator('#reset')).toHaveText('Clear everything?');
  await expect(p.locator('#dareBar')).toBeVisible();
  expect(await p.evaluate(() => app.ui.dare.minePatch.p.oscWave)).toBe(3);
  // Second click confirms reset, closes the Dare, and survives reload with fresh Saw
  await p.click('#reset');
  await expect(p.locator('#dareBar')).toBeHidden();
  expect(await wave()).toBe(2);
  await p.waitForTimeout(900);
  await p.reload();
  await p.waitForFunction(() => window.app?.ui.ready);
  await expect(p.locator('#dareBar')).toBeHidden();
  expect(await wave()).toBe(2);
});

test('Perform visual identity and Cover metadata ignore muted rack edits and respond to audible pads', async ({ page: p }) => {
  // Turn Patch off, enter Perform Song mode, and start real playback
  await p.click('#live');
  await expect(p.locator('#live')).toHaveAttribute('aria-pressed', 'false');
  await p.click('#tPerform');
  await p.click('#pmSong');
  await p.click('#play');
  await expect(p.locator('#play')).toHaveAttribute('aria-pressed', 'true');
  await p.waitForTimeout(700);
  const before = await p.evaluate(() => ({ w: app.vis.warmth, e: app.vis.edge, meta: app.coverMeta() }));

  // Switch to Patch (still Patch off!) and radically change unused synth + scale to Major + Noise + High + Grit
  await p.click('#tPatch');
  await p.selectOption('#scaleSel', '1'); // Major on unused rack
  await p.locator('#m-osc .waves button[aria-label="Noise"]').click();
  await p.locator('#m-filter .waves button[aria-label="High"]').click();
  await p.click('#fxInsert');
  await p.locator('#m-fx .waves button[aria-label="Grit"]').click();
  await p.evaluate(() => {
    const setR = (id, v) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    setR('#p-filtCut', 980); setR('#p-filtRes', 920); setR('#p-fxFeed', 920); setR('#p-fxMix', 920);
  });
  await p.click('#tPerform');
  await expect.poll(() => p.evaluate(b => Math.max(Math.abs(app.vis.warmth - b.w), Math.abs(app.vis.edge - b.e)), before), { timeout: 5000 }).toBeLessThan(0.06);
  // Cover metadata must remain identical (no leaked muted-rack Major scale!)
  const metaAfter = await p.evaluate(() => app.coverMeta());
  expect(metaAfter.title).toBe(before.meta.title);
  expect(metaAfter.footer).toBe(before.meta.footer);
  expect(metaAfter.scale).toBe('');

  // Now change what is ACTUALLY audible: mute warm Kick & Snare in Song so only crisp Hi-hat plays
  await p.evaluate(() => {
    for (const b of app.S.song) b.mute = 0b011; // mute Kick (0) and Snare (1), leave Hi-hat (2) audible
  });
  await expect.poll(() => p.evaluate(b => Math.abs(app.vis.warmth - b.w) + Math.abs(app.vis.edge - b.e), before), { timeout: 5000 }).toBeGreaterThan(0.15);

  // Ratchet Teeth demo must use its real title rather than two section names
  await p.click('#appMenu summary');
  await p.click('#demoSong');
  expect(await p.evaluate(() => app.coverMeta().title)).toBe('Ratchet Teeth');
});

test('Perform follows the playing transport when entering from Song or Patch', async ({ page: p }) => {
  const check = async (mode) => {
    await p.click('#tPerform');
    await expect(p.locator('#pmSong')).toHaveAttribute('aria-pressed', String(mode === 'song'));
    await expect(p.locator('#pmLoop')).toHaveAttribute('aria-pressed', String(mode === 'loop'));
    await p.waitForFunction(m => app.ui.snap?.playing && app.ui.snap.mode === m, mode);
  };
  await p.click('#tSong');
  await p.click('#play');
  await check('song');
  await p.click('#tPatch');
  await check('song');
  await p.click('#play');
  await p.click('#tPatch');
  await p.click('#play');
  await check('loop');
  await p.click('#tSong');
  await check('loop');
});

test('Sound cables and audio sockets stay coral on a metallic patch', async ({ page: p }) => {
  const coral = 'rgb(255, 110, 80)';
  const checkSound = async () => {
    for (const port of ['osc.out', 'filter.out', 'amp.out', 'fx.out']) {
      await expect(p.locator(jack(port) + ' i')).toHaveCSS('border-top-color', coral);
      await expect(p.locator(`#wires .cord-main[data-c^="${port}>"]`)).toHaveCSS('stroke', coral);
    }
    for (const port of ['filter.in', 'amp.in', 'fx.in', 'out.in']) {
      await expect(p.locator(jack(port) + ' i')).toHaveCSS('border-top-color', coral);
    }
  };
  await p.click('#play');
  await p.click('#m-osc [aria-label="Noise"]');
  await p.click('#m-filter [aria-label="High"]');
  await p.locator('#p-filtCut').press('End');
  await p.click('#fxInsert');
  await p.click('#m-fx [aria-label="Grit"]');
  await wire(p, 'lfo.out', 'fx.mod');
  await expect.poll(() => p.evaluate(() => app.vis.edge)).toBeGreaterThan(0.55);
  await checkSound();
  await expect(p.locator('#wires .cord-main[data-c="lfo.out>fx.mod"]')).toHaveCSS('stroke', 'rgb(94, 185, 240)');
  await p.click('#play');
  await expect(p.locator('body')).not.toHaveClass(/alive/);
  await checkSound();
});

test('Automatic Dare nudge waits for a complete song and clears on Start over', async ({ page: p }) => {
  const nudge = p.locator('#dareNudge');
  await p.locator('#bpm').press('End');
  await p.click('#play');
  await p.waitForTimeout(3400);
  await expect(nudge).toBeHidden();
  await p.click('#capture');
  await expect(p.locator('#pad3')).toHaveClass(/living/);
  await p.waitForTimeout(3400); // Catch and two more loop bars are not enough.
  await expect(nudge).toBeHidden();
  await p.click('#play');
  await p.click('#tSong');
  for (let i = 3; i > 0; i--) await p.click(`#blk${i} [aria-label^="Remove "]`);
  for (let i = 0; i < 3; i++) await p.click('#blk0 [aria-label="Shorter"]');
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.mode === 'song');
  await p.click('#play');
  await p.click('#tPatch');
  await p.click('#play');
  await p.waitForTimeout(3400);
  await expect(nudge).toBeHidden();
  await p.click('#play');
  await p.click('#tSong');
  await p.click('#play');
  await expect(p.locator('#play')).toHaveText('Play song');
  await p.click('#tPatch');
  await p.click('#play');
  await expect(nudge).toBeVisible({ timeout: 6000 });
  await menu(p, 'reset');
  await p.click('#reset');
  await expect(nudge).toBeHidden();
  expect(await p.evaluate(() => app.ui.nudgeBars)).toBe(0);
  expect(await p.evaluate(() => !!app.S.done.song)).toBe(false);
  await p.click('#dareBtn');
  await expect(p.locator('#dareBar')).toBeVisible();
});

// Chromium's native pen injection exercises capture, synthetic clicks and pressure on release.
async function stylus(p) {
  const session = await p.context().newCDPSession(p);
  return (type, [x, y], force = 0) => session.send('Input.dispatchMouseEvent', {
    type, x, y, pointerType: 'pen', force,
    button: type === 'mouseMoved' ? 'none' : 'left',
    buttons: type === 'mouseReleased' || !force ? 0 : 1,
    clickCount: type === 'mouseMoved' ? 0 : 1,
  });
}

test('Pencil paints a row across missed samples, preserves accents on lift and undoes once', async ({page:p}) => {
  const pen = await stylus(p);
  const row = () => p.evaluate(() => [app.S.pats[0][3],app.S.acc[0][3],app.ui.stepPress]);
  const cell = n => point(p.locator('#grid [data-s]').nth(48+n));
  const start = await cell(1), mid = await cell(4), end = await cell(5);
  await pen('mousePressed',start,.2);
  await pen('mouseMoved',mid,.2);
  await pen('mouseMoved',end,.85);
  await pen('mouseMoved',end,.1);
  await expect(p.locator('#penTip')).toContainText('Accent');
  await pen('mouseReleased',end);
  expect(await row()).toEqual([62,32,0]);
  await p.click('#undo');
  expect(await row()).toEqual([0,0,0]);
  await pen('mousePressed',start,.5);
  await pen('mouseReleased',start);
  expect(await row()).toEqual([2,0,0]);
  await pen('mousePressed',start,.1);
  await pen('mouseReleased',start);
  expect(await row()).toEqual([0,0,0]);
  await p.click('#mSteps');
  const hs = await point(p.locator('#handSteps [data-hs="6"]'));
  await pen('mousePressed',hs,.85);
  await pen('mouseReleased',hs);
  expect(await p.evaluate(()=>app.S.acc[0][app.ui.pad] & 64)).toBe(64);
});

test('Pencil hover is silent, a palm cannot move the filter, and keys still work', async ({page:p}) => {
  const pen = await stylus(p);
  const before = await p.evaluate(()=>JSON.stringify(app.S));
  await pen('mouseMoved',await point(p.locator(jack('lfo.out'))));
  await p.locator('#play').dispatchEvent('pointerout',{pointerType:'mouse',pointerId:1});
  await expect(p.locator(jack('filter.mod'))).toHaveClass(/aim/);
  const c = p.locator('#m-filter canvas'), pt = await point(c);
  await pen('mouseMoved',pt);
  await p.locator(jack('lfo.out')).dispatchEvent('pointerout',{pointerType:'mouse',pointerId:1});
  await expect(p.locator('#penTip')).toContainText('Hz');
  expect(await p.evaluate(()=>JSON.stringify(app.S))).toBe(before);
  await pen('mousePressed',pt,.3);
  const cut = () => p.evaluate(()=>app.S.patch.p.filtCut);
  const prev = await cut();
  for(const type of ['pointerdown','pointermove','pointerup']) {
    await c.dispatchEvent(type,{pointerType:'touch',pointerId:91,clientX:pt[0]+38,clientY:pt[1]});
  }
  expect(await cut()).toBe(prev);
  await p.keyboard.down('a');
  await expect(p.locator('#keys button').first()).toHaveClass(/on/);
  await pen('mouseMoved',[pt[0]+25,pt[1]],.5);
  expect(await cut()).toBeGreaterThan(prev);
  await pen('mouseReleased',[pt[0]+25,pt[1]]);
  await p.keyboard.up('a');
  await expect(p.locator('#penTip')).toBeHidden();
});

test('Pencil tightens a live tape loop with pressure alone', async ({page:p}) => {
  const pen = await stylus(p);
  await p.click('#play');
  await p.waitForFunction(()=>app.ui.snap?.tapeHas);
  await p.waitForTimeout(700);
  const pt = await point(p.locator('#liveTape'));
  await pen('mousePressed',pt,.25);
  await expect(p.locator('#penTip')).toContainText('Loop');
  const initial = await p.innerText('#penTip');
  await pen('mouseMoved',pt,.95);
  await expect(p.locator('#penTip')).toContainText('40 ms');
  expect(initial).not.toContain('· 40 ms');
  await pen('mouseReleased',pt);
  await expect(p.locator('#penTip')).toBeHidden();
  expect(await p.evaluate(()=>app.ui.loomActive)).toBe(false);
});

test.describe('iPad rack and grid', () => {
  test.use({hasTouch:true,viewport:{width:1024,height:1366}});
  test('Portrait keeps the grid in reach and Shift-hover previews without editing', async ({page:p}) => {
    await expect(p.locator('#grid')).toBeInViewport({ratio:.99});
    await expect(p.locator('#mods')).toBeInViewport({ratio:.99});
    await expect(p.locator('#tPads')).toBeVisible();
    await p.tap('#tSong');
    await p.tap('#tPads');
    await expect(p.locator('#grid')).toBeVisible();
    await p.tap('#tPatch');
    const before = await p.evaluate(()=>JSON.stringify(app.S));
    await p.keyboard.down('Shift');
    await p.mouse.move(...await point(p.locator('#m-filter canvas')));
    await expect(p.locator('#penTip')).toContainText('Hz');
    await p.keyboard.up('Shift');
    await expect(p.locator('#penTip')).toBeHidden();
    expect(await p.evaluate(()=>JSON.stringify(app.S))).toBe(before);
    await p.setViewportSize({width:1366,height:1024});
    await expect(p.locator('#grid')).toBeInViewport({ratio:.99});
    await expect(p.locator('#mods')).toBeInViewport({ratio:.99});
  });
});

test('A pen move without pointerout clears stale targets and previews', async ({page:p}) => {
  const hover = locator => locator.dispatchEvent('pointermove', {
    pointerType: 'pen', pointerId: 42, buttons: 0, clientX: 300, clientY: 400,
  });
  await hover(p.locator(jack('lfo.out')));
  await expect(p.locator(jack('filter.mod'))).toHaveClass(/aim/);
  await hover(p.locator('#patchBay'));
  await expect(p.locator('.jack.aim')).toHaveCount(0);
  await hover(p.locator('#m-filter canvas'));
  await expect(p.locator('#penTip')).toBeVisible();
  await hover(p.locator(jack('lfo.out')));
  await expect(p.locator('#penTip')).toBeHidden();
  await expect(p.locator('#penAim')).toBeHidden();
  await expect(p.locator(jack('filter.mod'))).toHaveClass(/aim/);
});

test('Perform reserves pattern launches for Loop and queues them at the bar', async ({ page: p }) => {
  await p.click('#tPerform');
  await p.click('#pmSong');
  await p.click('#play');
  await expect(p.locator('#stagePart')).toContainText('Intro');
  await expect(p.locator('#perfCue')).toBeHidden();
  await expect(p.locator('#perfCue button')).toHaveCount(0);
  await p.click('#pmLoop');
  await p.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.mode === 'loop');
  const d = p.locator('#perfCue button').last();
  await d.click();
  await expect(d).toHaveClass(/queued/);
  await expect(d).toHaveAttribute('aria-pressed', 'false');
  await expect(d).toHaveAttribute('aria-pressed', 'true');
  await expect(d).not.toHaveClass(/queued/);
});

test('Guide resumes after hiding and reload, and requires the named cable', async ({ page: p }) => {
  await p.setViewportSize({ width: 1180, height: 820 });
  await menu(p, 'replayG');
  await button(p, 'Skip');
  await button(p, 'Hide');
  await menu(p, 'replayG');
  await expect(p.locator('#gText')).toContainText('Make it move');
  const guide = await p.locator('#guide').boundingBox();
  expect(guide.y + guide.height).toBeLessThanOrEqual((await p.locator('#m-env').boundingBox()).y);
  await wire(p, 'lfo.out', 'osc.mod');
  await expect(p.locator('#gText')).toContainText('Make it move');
  await wire(p, 'lfo.out', 'filter.mod');
  await expect(p.locator('#gText')).toContainText('Shape the note');
  await p.click('#undo');
  await p.waitForTimeout(850);
  await p.reload();
  await ready(p);
  await menu(p, 'replayG');
  await expect(p.locator('#gText')).toContainText('Shape the note');
  await button(p, 'Restart walkthrough');
  await expect(p.locator('#gText')).toContainText('Hear it');
  expect(await cables(p)).toContain('lfo.out>osc.mod');
});

test('Guide skips do not count as natural song completion', async ({ page: p }) => {
  await menu(p, 'replayG');
  for (let i = 0; i < 7; i++) await button(p, 'Skip');
  expect(await p.evaluate(() => !!app.S.done.song)).toBe(false);
  await expect(p.locator('#gText')).toContainText('End of the walkthrough');
});

test('Guides opens the lesson set, and its app link returns to this tab', async ({ page: p }) => {
  await p.context().route('**/classroom/index.html', route => route.fulfill({
    contentType: 'text/html', body: '<a href="../index.html" target="patch-app">Open the app</a>',
  }));
  const popup = p.waitForEvent('popup');
  await menu(p, 'guidesBtn');
  const guides = await popup;
  await guides.waitForLoadState();
  expect(new URL(guides.url()).pathname).toBe('/classroom/index.html');
  await expect(p.locator('#appMenu')).not.toHaveAttribute('open');
  const back = p.waitForEvent('load');
  await guides.getByRole('link', { name: 'Open the app' }).click();
  await back;
  await ready(p);
  expect(p.context().pages()).toHaveLength(2);
});

test('Guide follows a caught pad through Pattern and a complete Song', async ({ page: p }) => {
  await p.setViewportSize({ width: 820, height: 1000 });
  await menu(p, 'replayG');
  await p.click('#play');
  await expect(p.locator('#gText')).toContainText('Make it move');
  await wire(p, 'lfo.out', 'filter.mod');
  await p.locator('#p-envS').press('ArrowRight');
  await expect(p.locator('#gText')).toContainText('Keep it');
  await waitBar(p, 1);
  await catchPad(p, 3);
  await expect(p.locator('#gText')).toContainText('pad 4');
  await button(p, 'Show me');
  const cells = p.locator('#grid [data-s]');
  await cells.nth(1).click();
  await expect(p.locator('#gText')).toContainText('pad 4');
  await cells.nth(48).click();
  await expect(p.locator('#gText')).toContainText('Take something away');
  await p.click('#play');
  await button(p, 'Show me');
  await p.click('#lanes .cell[data-bi="0"][data-r="0"]');
  await expect(p.locator('#gText')).toContainText('Hear the whole thing');
  for (let i = 3; i > 0; i--) await p.click(`#blk${i} [aria-label^="Remove "]`);
  for (let i = 0; i < 3; i++) await p.click('#blk0 [aria-label="Shorter"]');
  await p.click('#play');
  await expect(p.locator('#gText')).toContainText('End of the walkthrough');
  await button(p, 'Restart walkthrough');
  expect(await p.evaluate(() => !!app.S.done.song)).toBe(true);
});
