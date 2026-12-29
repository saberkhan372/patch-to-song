import { test, expect, loadApp } from './app-fixture.mjs';

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  viewport: { width: 1366, height: 950 },
});
test.describe.configure({ timeout: 60000 });

const tapePeak = (p) => p.evaluate(() => Math.max(0, ...(app.ui.snap?.tape || [])));

test.describe('taps while the sound engine is still loading', () => {
  // Hold the worklet module at a gate, so the loading window lasts exactly as long as the test needs.
  test.beforeEach(async ({ page: p, appURL }) => {
    await p.addInitScript(() => {
      const add = AudioWorklet.prototype.addModule;
      const gate = new Promise((r) => (window.openGate = r));
      AudioWorklet.prototype.addModule = async function (url) {
        window.gateWaiting = true;
        await gate;
        return add.call(this, url);
      };
    });
    await loadApp(p, appURL);
  });
  for (const [name, taps, live] of [
    ['Patch off', 1, false],
    ['Patch off, on, off', 3, false],
    ['Patch off then on', 2, true],
  ]) {
    test(`drums still sound after Play then ${name}`, async ({ page: p }) => {
      await p.click('#play');
      await p.waitForFunction(() => window.gateWaiting);
      for (let i = 0; i < taps; i++) await p.click('#live');
      await p.evaluate(() => window.openGate());
      await p.waitForFunction(() => app.ui.snap?.step >= 8);
      expect(await p.evaluate(() => app.ui.live)).toBe(live);
      // Every starter drum must be voiced, not just something in the mix.
      const heard = await p.evaluate(async () => {
        const seen = new Set(), until = performance.now() + 6000;
        while (seen.size < 3 && performance.now() < until) {
          for (const i of app.ui.snap.hits) seen.add(i);
          await new Promise((r) => setTimeout(r, 15));
        }
        return [...seen].sort();
      });
      expect(heard).toEqual([0, 1, 2]);
      expect(await tapePeak(p)).toBeGreaterThan(0.2);
    });
  }
  test('Play, Patch, Stop while loading stays stopped, and the next Play has drums', async ({ page: p }) => {
    await p.click('#play');
    await p.waitForFunction(() => window.gateWaiting);
    await p.click('#live');
    await p.click('#play');
    await p.evaluate(() => window.openGate());
    await p.waitForFunction(() => app.ui.snap);
    await p.waitForTimeout(300);
    expect(await p.evaluate(() => app.ui.snap.playing)).toBe(false);
    await p.click('#play');
    await p.waitForFunction(() => app.ui.snap.step >= 4);
    await expect.poll(() => tapePeak(p)).toBeGreaterThan(0.2);
  });
});

/* ---------- chop editor ---------- */
const open = async (p) => { // catch one bar of drums, then open it
  await p.click('#play');
  await p.waitForFunction(() => app.ui.engine === 'worklet');
  await p.click('#live');
  await p.waitForFunction(() => app.ui.snap?.bar >= 1 && app.ui.snap.step % 16 > 2);
  await p.click('#capture');
  await expect(p.locator('#pad3')).toHaveClass(/print/);
  await p.click('#play');
  await p.click('#chopBtn');
  await expect(p.locator('#slicer')).toBeVisible();
};
const pads = (p) => p.evaluate(() => app.S.pads.map((q) => q && { name: q.name, sid: q.sid, aid: q.aid, start: q.start, end: q.end }));
const cutMs = (p) => p.locator('.slcut').evaluateAll((els) => els.map((e) => +e.getAttribute('aria-valuenow')));
const at = async (p, f, sel = '#slWave') => { const b = await p.locator(sel).boundingBox(); return [b.x + b.width * f, b.y + b.height / 2]; };
const dragTo = async (p, a, b, steps = 6) => { await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...b, { steps }); await p.mouse.up(); };
const cutX = async (p, k) => { const b = await p.locator('.slcut').nth(k).boundingBox(); return b.x + b.width / 2; };

test('opens on hits, chops to pads as one Undo, and leaves pads alone until then', async ({ page: p }) => {
  await open(p);
  const before = await pads(p);
  await expect(p.locator('#slSmart')).toHaveAttribute('aria-pressed', 'true');
  const texts = await p.locator('.slcut').evaluateAll((e) => e.map((x) => x.getAttribute('aria-valuetext')));
  expect(texts).toHaveLength(5);
  for (const t of texts.slice(1, 4)) expect(t).toContain('on a hit');
  expect(await pads(p)).toEqual(before);
  await p.click('#slGo');
  await expect(p.locator('#slicer')).toBeHidden();
  const after = await pads(p);
  expect(after.slice(3, 7).map((q) => q.name)).toEqual(['Mix 1 a', 'Mix 1 b', 'Mix 1 c', 'Mix 1 d']);
  for (let i = 4; i < 7; i++) expect(after[i].start).toBe(after[i - 1].end);
  expect(new Set(after.slice(3, 7).map((q) => q.aid)).size).toBe(1);
  expect(after.slice(0, 3)).toEqual(before.slice(0, 3));
  await p.click('#undo');
  expect(await pads(p)).toEqual(before);
});

test('offers only as many slices as there are pads, and trims when none are free', async ({ page: p }) => {
  await open(p);
  await p.click('#slGo'); // seven pads used now
  await p.click('#pad0');
  await p.click('#chopBtn');
  await expect(p.locator('#slTitle')).toHaveText('Chop Kick drum');
  await expect(p.locator('#slN3')).toBeDisabled();
  await expect(p.locator('#slGo')).toHaveText('Chop to 2 pads');
  await p.click('#slGo');
  await p.click('#pad1');
  await p.click('#chopBtn');
  await expect(p.locator('#slN2')).toBeDisabled();
  await expect(p.locator('#slGo')).toHaveText('Trim pad');
  await p.locator('.slcut').last().focus();
  for (let i = 0; i < 8; i++) await p.keyboard.press('ArrowLeft');
  await p.click('#slGo');
  const q = (await pads(p))[1];
  expect(q.end).toBeLessThan(0.99);
  expect(q.name).toBe('Snare');
});

test('drag snaps to a hit, Snap off does not, and the editor has its own Undo', async ({ page: p }) => {
  await open(p);
  const start = await cutMs(p), y = (await at(p, 0.5))[1], x = await cutX(p, 2);
  const w = (await p.locator('#slWave').boundingBox()).width, len = start.at(-1);
  const px = (ms) => (ms / len) * w;
  await dragTo(p, [x, y], [x + px(300) + 5, y]); // 5 px past the hit two steps later
  const snapped = await cutMs(p);
  expect(Math.abs(snapped[2] - start[2] - 300)).toBeLessThan(6);
  await expect(p.locator('#slFree')).toHaveAttribute('aria-pressed', 'true');
  await p.click('#slSnap');
  const x2 = await cutX(p, 2);
  await dragTo(p, [x2, y], [x2 + 9, y]);
  const loose = await cutMs(p);
  expect(loose[2] - snapped[2]).toBeGreaterThan(3);
  await expect(p.locator('.slcut').nth(2)).not.toHaveAttribute('aria-valuetext', /hit/);
  await p.keyboard.press('Control+z');
  expect(await cutMs(p)).toEqual(snapped);
  await p.click('#slUndo');
  expect(await cutMs(p)).toEqual(start);
  await expect(p.locator('#slUndo')).toBeDisabled();
  await expect(p.locator('#pad3')).toContainText('Mix 1'); // pads were never touched
});

test('cuts cannot cross, and keyboard moves, jumps to hits and deletes', async ({ page: p }) => {
  await open(p);
  const y = (await at(p, 0.5))[1];
  await dragTo(p, [await cutX(p, 1), y], await at(p, 0.99));
  let ms = await cutMs(p);
  expect(ms[1]).toBeLessThan(ms[2]);
  const cut = p.locator('.slcut').nth(2);
  await cut.focus();
  await p.keyboard.press('PageUp');
  await expect(cut).toHaveAttribute('aria-valuetext', /on a hit/);
  const hit = (await cutMs(p))[2];
  await p.keyboard.press('Shift+ArrowRight');
  expect((await cutMs(p))[2] - hit).toBeLessThanOrEqual(2);
  await p.keyboard.press('Delete');
  await expect(p.locator('.slcut')).toHaveCount(4);
  await p.keyboard.press('Escape');
  await expect(p.locator('#slicer')).toBeHidden();
  await expect(p.locator('#chopBtn')).toBeFocused();
});

test('equal, free, zoom, pan and slice counts', async ({ page: p }) => {
  await open(p);
  await p.click('#slEqual');
  const eq = await cutMs(p);
  for (let i = 1; i < 5; i++) expect(Math.abs(eq[i] - eq[i - 1] - eq[4] / 4)).toBeLessThan(2);
  await p.click('#slFree');
  await p.click('#slN2');
  await expect(p.locator('.slcut')).toHaveCount(3);
  await p.mouse.click(...(await at(p, 0.77)));
  await p.click('#slN3');
  expect((await cutMs(p)).some((t) => Math.abs(t - eq[4] * 0.77) < 5)).toBe(true);
  const box = await p.locator('#slWave').boundingBox();
  await p.mouse.move(box.x + box.width / 4, box.y + 40);
  for (let i = 0; i < 6; i++) await p.mouse.wheel(0, -60);
  await expect(p.locator('#slOut')).toBeEnabled();
  await p.mouse.click(...(await at(p, 0.9, '#slMap')));
  await expect(p.locator('.slcut').first()).toBeHidden();
  await p.click('#slFit');
  await expect(p.locator('.slcut').first()).toBeVisible();
});

test('scrubbing and slices are audible, duck the mix, and always let go', async ({ page: p }) => {
  await p.addInitScript(() => {
    window.starts = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
      const d = this.buffer.getChannelData(0); let pk = 0; for (const x of d) pk = Math.max(pk, Math.abs(x));
      window.starts.push({ sec: this.buffer.duration, pk }); return start.apply(this, a);
    };
  });
  await p.reload();
  await p.waitForFunction(() => window.app?.ui.ready);
  await open(p);
  await p.locator('#slPlay button').nth(1).click();
  await expect.poll(() => p.evaluate(() => window.starts.length)).toBe(1);
  const one = await p.evaluate(() => window.starts[0]);
  expect(one.pk).toBeGreaterThan(0.05);
  const ms = await cutMs(p);
  expect(Math.abs(one.sec * 1000 - (ms[2] - ms[1]))).toBeLessThan(3);
  await p.mouse.move(...(await at(p, 0.06)));
  await p.mouse.down();
  await p.mouse.move(...(await at(p, 0.2)), { steps: 20 });
  await p.waitForTimeout(300);
  await p.mouse.up();
  const n = await p.evaluate(() => window.starts.length); // counted once the finger is up
  expect(n).toBeGreaterThan(4);
  await p.waitForTimeout(250);
  expect(await p.evaluate((k) => window.starts.length - k, n)).toBeLessThanOrEqual(1); // no grains after letting go
});

test('Undo of earlier work and view changes close the editor cleanly', async ({ page: p }) => {
  await open(p);
  await p.click('#undo');
  await expect(p.locator('#slicer')).toBeHidden();
  await expect(p.locator('#pad3')).toHaveClass(/empty/);
  await p.click('#pad0');
  await p.click('#chopBtn');
  await p.click('#tSong');
  await expect(p.locator('#slicer')).toBeHidden();
  await p.click('#chopBtn');
  await p.click('#back');
  await expect(p.locator('#slicer')).toBeHidden();
  await expect(p.locator('#rewind')).toBeVisible();
});

test('touch: two fingers zoom without moving a cut; a pen moves one', async ({ page: p }) => {
  await open(p);
  const before = await cutMs(p), b = await p.locator('#slWave').boundingBox();
  const send = (type, id, f, kind = 'touch') => p.locator('#slWave').evaluate((el, [type, id, x, y, kind]) => {
    el.setPointerCapture = () => {}; // synthetic pointers cannot be captured
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: kind, clientX: x, clientY: y, pressure: .5 }));
  }, [type, id, b.x + b.width * f, b.y + 60, kind]);
  await send('pointerdown', 11, 0.4); await send('pointerdown', 12, 0.6);
  await send('pointermove', 11, 0.2); await send('pointermove', 12, 0.8);
  await send('pointerup', 11, 0.2); await send('pointerup', 12, 0.8);
  expect(await cutMs(p)).toEqual(before);
  await expect(p.locator('#slFit')).toBeEnabled();
  await p.click('#slFit');
  const f = before[1] / before[4];
  await send('pointerdown', 21, f, 'pen'); await send('pointermove', 21, f + 0.1, 'pen'); await send('pointerup', 21, f + 0.1, 'pen');
  expect((await cutMs(p))[1]).toBeGreaterThan(before[1] + 50);
});

/* From Codex's review: short sounds, interrupted drags, small screens */
const edges = (p, sid) => p.evaluate((sid) => app.S.pads.filter((q) => q?.sid === sid).map((q) => [q.start, q.end]), sid);

test('a slice too short to cut again can only be trimmed', async ({ page: p }) => {
  await p.click('#pad2');
  await p.click('#chopBtn');
  await p.click('#slEqual');
  await p.click('#slGo');
  await p.click('#chopBtn');
  await expect(p.locator('#slGo')).toHaveText('Trim pad');
  await expect(p.locator('#slN2')).toBeDisabled();
  await expect(p.locator('#slSay')).toContainText('too short');
  const before = await edges(p, 'start2');
  await p.locator('.slcut').first().press('ArrowRight'); // no room: nothing moves, nothing to undo
  await p.click('#slGo');
  for (const [a, b] of await edges(p, 'start2')) expect(b).toBeGreaterThan(a);
  expect((await edges(p, 'start2')).length).toBe(before.length);
});

test('random editing never saves crossed or empty slices, and links keep them exactly', async ({ page: p }) => {
  test.setTimeout(60000);
  const bad = await p.evaluate(() => {
    let seed = 7; const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n, $ = (id) => document.getElementById(id), out = [];
    const start = JSON.stringify(app.S.pads);
    for (let round = 0; round < 40; round++) {
      const pad = rnd(3), a = rnd(90) / 100, b = Math.min(1, a + 0.01 + rnd(100) / 100);
      $('pad' + pad).click(); Object.assign(app.S.pads[pad], { start: a, end: b });
      $('chopBtn').click();
      for (let k = 0; k < 25; k++) {
        const what = rnd(4), cuts = document.querySelectorAll('.slcut');
        if (what === 0) $(['slSmart', 'slEqual', 'slFree'][rnd(3)]).click();
        else if (what === 1) $('slN' + (1 + rnd(4))).click();
        else if (what === 2 && !rnd(4)) $('slUndo').click();
        else for (let j = 0, c = rnd(cuts.length), key = ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Delete'][rnd(5)]; j < 1 + rnd(20); j++) document.querySelectorAll('.slcut')[c]?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      }
      if ($('slGo').disabled) out.push([round, 'cannot finish', $('slGo').textContent]);
      $('slGo').click();
      const mine = app.S.pads.filter((q) => q?.sid === 'start' + pad);
      mine.forEach((q, i) => { if (!(q.start >= 0 && q.end <= 1 && q.end - q.start >= 0.0099) || (i && q.start !== mine[i - 1].end)) out.push([round, q.start, q.end]); });
      const sent = app.decodeSongUrl('#song=' + app.encodeSongPayload().code).data.pads;
      app.S.pads.forEach((q, i) => { if (q && (Math.abs(q.start - sent[i].start) > 1e-6 || Math.abs(q.end - sent[i].end) > 1e-6)) out.push([round, 'link', q.start, q.end, sent[i].start, sent[i].end]); });
      app.S.pads.splice(0, 8, ...JSON.parse(start));
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('changing the cuts while a marker is held finishes that drag first', async ({ page: p }) => {
  for (const act of ['#slN1', '#slSmart', '#slFree', '#slUndo', 'Delete']) {
    await p.click('#chopBtn');
    await p.click('#slEqual');
    const [x, y] = [await cutX(p, 3), (await at(p, 0.5))[1]];
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 15, y, { steps: 3 });
    if (act === 'Delete') await p.locator('.slcut').nth(2).press('Delete'); else await p.locator(act).evaluate((b) => b.click());
    const then = await cutMs(p);
    await p.mouse.move(x + 60, y, { steps: 3 }); await p.mouse.up();
    expect(await cutMs(p), act).toEqual(then); // the old drag has let go
    await p.locator('.slcut').last().press('ArrowLeft');
    expect(await cutMs(p), act).not.toEqual(then);
    await p.click('#slUndo');
    expect(await cutMs(p), act).toEqual(then);
    await p.click('#slClose');
  }
});

test('Equal stays equal when Start or End moves', async ({ page: p }) => {
  await p.click('#chopBtn');
  await p.click('#slEqual');
  const [y, x] = [(await at(p, 0.5))[1], await cutX(p, 0)];
  await dragTo(p, [x + 2, y], [x + 140, y]);
  await expect(p.locator('#slEqual')).toHaveAttribute('aria-pressed', 'true');
  let ms = await cutMs(p);
  expect(ms[0]).toBeGreaterThan(10);
  for (let i = 1; i < 5; i++) expect(Math.abs(ms[i] - ms[i - 1] - (ms[4] - ms[0]) / 4)).toBeLessThan(2);
  await p.locator('.slcut').nth(2).press('ArrowRight');
  await expect(p.locator('#slFree')).toHaveAttribute('aria-pressed', 'true');
});

test.describe('small screens', () => {
  test.use({ hasTouch: true });
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [667, 375], [844, 390], [932, 430], [820, 1180], [1024, 600], [1180, 820], [1366, 1024]])
    test(`the editor fits ${width}×${height}`, async ({ page: p }) => {
      await p.setViewportSize({ width, height });
      if (!(await p.locator('#chopBtn').isVisible())) await p.click('#tPads');
      await p.click('#chopBtn');
      for (const id of ['slSmart', 'slEqual', 'slFree', 'slN1', 'slN4', 'slSnap', 'slOut', 'slIn', 'slClose', 'slWave', 'slPlay', 'slMap', 'slUndo', 'slGo']) {
        await expect(p.locator('#' + id), id).toBeInViewport({ ratio: 1 });
        expect(await p.locator('#' + id).evaluate((el) => { const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return el === hit || el.contains(hit); }), id + ' is covered').toBe(true);
      }
      await p.tap('#slClose');
      await expect(p.locator('#slicer')).toBeHidden();
    });
});

/* ---------- tape ---------- */
test('tape loops start on a hit when Snap is on, and anywhere when it is off', async ({ page: p }) => {
  await p.addInitScript(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (m, ...r) { if (m?.t === 'loom' && m.on) { if (m.d) window.loomD = { d: m.d.slice(), sr: m.sr }; if (m.start != null) window.loomAt = m.start, window.loomWidth = m.end - m.start; } return post.call(this, m, ...r); };
  });
  await p.reload();
  await p.waitForFunction(() => window.app?.ui.ready);
  await p.click('#play');
  await p.waitForFunction(() => app.ui.engine === 'worklet');
  await p.click('#live');
  await p.waitForFunction(() => app.ui.snap?.bar >= 3);
  await p.click('#play');
  const off = () => p.evaluate(() => { const { d, sr } = window.loomD, at = window.loomAt * d.length; return Math.min(...Cuts.hits(d, sr).map((h) => Math.abs(h.at - at))) / sr * 1000; });
  // The worklet stops at a different frame each run. Aim just beside measured
  // hits, accounting for the gap between the pointer and the loop's left edge.
  const sweep = async (sel) => {
    await p.mouse.move(...await at(p, .6, sel));
    await p.mouse.down();
    await p.waitForFunction(() => app.ui.loomActive);
    const targets = await p.evaluate(sel => {
      const { d, sr } = window.loomD, width = document.querySelector(sel).clientWidth;
      const offset = Math.min(6 / width, .06 * sr / d.length);
      return Cuts.hits(d, sr).map(h => h.at / d.length)
        .filter(x => x > .1 && x + window.loomWidth + offset < .98)
        .slice(-6).map(x => x + window.loomWidth / 2 + offset);
    }, sel);
    expect(targets.length).toBeGreaterThanOrEqual(4);
    const distances = [];
    for (const x of targets) {
      await p.mouse.move(...await at(p, x, sel));
      distances.push(await off());
    }
    await p.mouse.up();
    return distances;
  };
  expect(Math.max(...await sweep('#liveTape'))).toBeLessThan(1);
  await p.click('#back');
  await expect(p.locator('#eBars button:enabled').first()).toBeVisible();
  expect(Math.max(...await sweep('#bigTape'))).toBeLessThan(1);
  await p.click('#tapeSnap');
  await expect(p.locator('#tapeSnap')).toHaveAttribute('aria-pressed', 'false');
  expect(Math.min(...await sweep('#bigTape'))).toBeGreaterThan(1);
});

/* ---------- a chopped phrase keeps playing ---------- */
const phrase = async (p) => { // a bar of the patch on pad 4, playing on step 1 of pattern A
  await p.selectOption('#preset', 'Plucked kalimba');
  await p.click('#play');
  await p.waitForFunction(() => app.ui.engine === 'worklet' && app.ui.snap?.bar >= 2 && app.ui.snap.step % 16 > 2);
  await p.click('#capture');
  await expect(p.locator('#pad3')).toHaveClass(/living/);
  await p.click('#play');
  await p.locator('#grid button[data-s="0"]').nth(3).click();
};
const groove = (p) => p.evaluate(() => ({ pats: app.S.pats.map((r) => r.slice(3)), acc: app.S.acc.map((r) => r.slice(3)), mutes: app.S.song.map((b) => b.mute) }));
const sing = (p, keep) => p.evaluate(async (keep) => { // the whole song as Save as WAV makes it, drums silent. Returns how far it is from the kept one
  const drums = app.S.pads.slice(0, 3), gains = drums.map((q) => q.gain); drums.forEach((q) => { q.gain = 0; });
  const x = new Int16Array(await (await app.renderSong()).arrayBuffer(), 44); drums.forEach((q, i) => { q.gain = gains[i]; });
  if (keep) { window.wasSung = x; return x.reduce((m, v) => Math.max(m, v), 0) / 32768; }
  let d = 0, s = 0; const was = window.wasSung; for (let i = 0; i < Math.max(x.length, was.length); i++) { d += ((x[i] || 0) - (was[i] || 0)) ** 2; s += (was[i] || 0) ** 2; }
  return Math.sqrt(d / s);
}, keep);

test('chopping a pad that is playing keeps its phrase, accents and mutes, in one Undo', async ({ page: p }) => {
  await phrase(p);
  await p.evaluate(() => { app.S.acc[0][3] = 1; app.S.song[1].mute = 0; app.S.song.push({ ...app.S.song[1], id: 'quiet', name: 'Quiet', bars: 1, mute: 8 }); });
  await p.locator('#grid button[data-s="4"]').nth(6).click(); // pad 7 is empty but has a step waiting
  const before = await groove(p), pads0 = await pads(p);
  expect(await sing(p, true)).toBeGreaterThan(0.1);
  await p.click('#chopBtn');
  await p.click('#slEqual');
  await p.click('#slGo');
  const after = await groove(p);
  expect(after.pats[0]).toEqual([1, 1 << 4, 1 << 8, 1 << 12, 0]);
  expect(after.acc[0]).toEqual([1, 1 << 4, 1 << 8, 1 << 12, 0]);
  expect(after.pats.slice(1)).toEqual(before.pats.slice(1));
  expect(after.mutes.at(-1)).toBe(8 | 16 | 32 | 64);
  expect(after.mutes[1]).toBe(0);
  expect(await sing(p)).toBeLessThan(0.08);
  await expect(p.locator('#note')).toBeHidden();
  await p.click('#undo');
  expect(await groove(p)).toEqual(before);
  expect(await pads(p)).toEqual(pads0);
});

test('a reversed or pitched phrase keeps its order and timing when chopped', async ({ page: p }) => {
  await phrase(p);
  for (const [change, want] of [[{ rev: true }, [1 << 12, 1 << 8, 1 << 4, 1]], [{ semi: 12 }, [1, 1 << 2, 1 << 4, 1 << 6]]]) {
    await p.evaluate((c) => Object.assign(app.S.pads[3], { rev: false, semi: 0 }, c), change);
    expect(await sing(p, true)).toBeGreaterThan(0.1);
    await p.click('#chopBtn');
    await p.click('#slEqual');
    await p.click('#slGo');
    expect((await groove(p)).pats[0].slice(0, 4)).toEqual(want);
    expect(await sing(p)).toBeLessThan(0.12);
    await p.click('#undo');
    await p.click('#pad3');
  }
});

test('says so when slices are too short to get steps', async ({ page: p }) => {
  await p.click('#pad2'); // the hi-hat plays, and is shorter than one step
  await p.click('#chopBtn');
  await p.click('#slEqual');
  await p.click('#slN2');
  await p.click('#slGo');
  await expect(p.locator('#note')).toContainText('Slice b has no steps: too close to the slice before. Play it on pad 4.');
  expect((await groove(p)).pats[0].slice(0, 2)).toEqual([0, 0]);
});

test('says so when the pattern restarts the pad before it reaches a slice', async ({ page: p }) => {
  await phrase(p);
  await p.locator('#grid button[data-s="8"]').nth(3).click(); // now it restarts half way
  await p.click('#chopBtn');
  await p.click('#slEqual');
  await p.click('#slGo');
  expect((await groove(p)).pats[0].slice(0, 4)).toEqual([1 | 1 << 8, 1 << 4 | 1 << 12, 0, 0]);
  await expect(p.locator('#note')).toContainText('Slices c, d have no steps: your pattern restarts the pad before getting that far. Play them on pads 6, 7.');
});

test('says so when a slice was cut between steps, and stays quiet when cuts land on them', async ({ page: p }) => {
  await phrase(p);
  await p.click('#chopBtn');
  await p.click('#slEqual');
  await p.click('#slN2');
  await p.locator('.slcut').nth(1).focus();
  for (let i = 0; i < 40 && (await cutMs(p))[1] < 1250; i++) await p.keyboard.press('ArrowRight');
  await p.click('#slGo');
  expect((await groove(p)).pats[0].slice(0, 2)).toEqual([1, 1 << 8]);
  await expect(p.locator('#note')).toContainText('Slice b was cut between steps, so it plays a little early or late.');
  await p.click('#undo');
  await p.click('#pad3');
  await expect(p.locator('#note')).toBeHidden();
  await p.click('#chopBtn');
  await p.click('#slEqual');
  await p.click('#slGo');
  await expect(p.locator('#note')).toBeHidden();
});

test('chopping a pad with no steps leaves the patterns alone', async ({ page: p }) => {
  await phrase(p);
  await p.locator('#grid button[data-s="0"]').nth(3).click(); // off again
  const before = await groove(p);
  await p.click('#chopBtn');
  await p.click('#slGo');
  expect(await groove(p)).toEqual(before);
  await expect(p.locator('#pad6')).toHaveClass(/living/);
  await expect(p.locator('#note')).toBeHidden();
});
