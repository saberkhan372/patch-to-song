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
    if (!['/index.html', '/engine.js', '/app.js'].includes(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type', file.endsWith('js') ? 'text/javascript' : 'text/html');
    res.end(await readFile(new URL('..' + file, import.meta.url)));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port + '/';
});
test.afterAll(() => server.close());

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
test('cable pill leaves the live tape grabbable', async ({ page: p }) => {
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.step >= 4);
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
  await button(p, name, '#edit');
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
  await button(p, 'Chop', '#edit');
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

test('[APP BUG] pending autosave at challenge entry', async ({ page: p }) => {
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
  const repro =
    'Insert Space, wait for save, change BPM to 160 and enter Challenges within 500 ms. Wait 1 s, reload. Expected Amp → Space → Out, got Amp → Out.';
  // Only the known routing mismatch is expected. Setup failures must still fail CI.
  expect([patch, challenge]).toContainEqual(reloaded);
  expect(await p.pageErrors()).toEqual([]);
  test.fail(true, repro);
  if (reloaded.cables.includes('amp.out>out.in')) console.log('[APP BUG]', repro);
  expect(reloaded, repro).toEqual(patch);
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
    await button(p, 'Chop', '#edit');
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
