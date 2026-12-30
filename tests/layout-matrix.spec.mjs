import { writeFile } from 'node:fs/promises';
import { test, expect } from './app-fixture.mjs';

test.use({ hasTouch: true, launchOptions: { executablePath: process.env.CHROMIUM_PATH } });
test.describe.configure({ timeout: 90000 });

async function accent(p, step) {
  await step.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await step.boundingBox();
  const cdp = await p.context().newCDPSession(p);
  const touch = async (type, dy = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: x + width / 2, y: y + height / 2 - dy }],
    });
  try {
    await touch('touchStart');
    for (const dy of [4, 8, 12, 18, 24]) await touch('touchMove', dy);
    await touch('touchEnd');
  } finally {
    await cdp.detach();
  }
  await expect(step).toHaveAttribute('aria-pressed', 'true');
  await expect(step).toHaveClass(/\bacc\b/);
}

// Move the phone rack with a real touch gesture before tapping either endpoint.
async function swipeRack(p, direction, onCable = false) {
  const pan = p.locator('#patch .pan');
  const { x, width } = await pan.boundingBox();
  const { y, height } = await p.locator('#m-env h3').boundingBox();
  const startY = onCable
    ? await p.evaluate((x) => {
        const r = document.querySelector('#patchBay').getBoundingClientRect();
        for (let i = 0; i < r.height / 2; i++) {
          const y = Math.round(r.y + r.height / 2) + i;
          if (document.elementFromPoint(x, y)?.matches('#wires .hit')) return y;
        }
      }, x + 6)
    : y + height / 2;
  expect(startY).toBeDefined();
  const session = await p.context().newCDPSession(p);
  try {
    for (let i = 0; i <= 12; i++) {
      const fraction = direction === 1 ? 1 - i / 12 : i / 12;
      await session.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: x + 6 + fraction * (width - 12), y: startY }],
      });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await session.detach();
  }
  await expect.poll(() => pan.evaluate((el) => el.scrollLeft)).toBe(direction === 1 ? 318 : 0);
}

async function patch(p, phone) {
  const pan = p.locator('#patch .pan');
  if (phone) await swipeRack(p, 1);
  await p.tap('[data-j="lfo.out"]');
  const right = await pan.evaluate((el) => el.scrollLeft);
  await expect(p.locator('[data-j="lfo.out"]')).toHaveClass(/armed/);
  if (phone) {
    await swipeRack(p, -1);
    await expect(p.locator('[data-j="lfo.out"]')).toHaveClass(/armed/);
  }
  await p.tap('[data-j="osc.mod"]');
  const left = await pan.evaluate((el) => el.scrollLeft);
  expect(await p.evaluate(() => app.S.patch.cables)).toContain('lfo.out>osc.mod');
  if (phone) expect(right).toBeGreaterThan(left);
  else expect([right, left]).toEqual([0, 0]);
  await p.tap('#undo');
  expect(await p.evaluate(() => app.S.patch.cables)).not.toContain('lfo.out>osc.mod');
  return [right, left];
}

// Audit the effective hit box (the label for pointer-transparent scrubbers).
// Scrollable ancestors can reveal a target. Hidden overflow cannot.
function measure(mode) {
  const targets = {};
  const clipped = [];
  const blocked = [];
  const scroll = [];
  const small = [];
  const bounds = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };
  const id = (el) => {
    if (el.matches('.num')) return el.querySelector('input').id;
    if (el.dataset.j) return el.dataset.j;
    if (el.id) return el.id;
    const parent = el.closest('[id]');
    const key = parent?.id || el.tagName;
    if (el.matches('.bname')) return key + '.name';
    if (el.matches('.blk select')) return key + '.pattern';
    if (el.matches('.cell')) return key + '.row' + el.dataset.r;
    if (el.matches('#grid .rname')) return 'grid.row';
    if (el.matches('#grid [data-s]')) return 'grid.step';
    if (el.matches('[data-hs]')) return 'hand.step';
    if (el.matches('.waves button')) return key + '.' + el.getAttribute('aria-label');
    if (el.closest('#eBars')) return 'tape.bar';
    if (el.matches('summary')) return key + '.menu';
    if (el.matches('canvas')) return key + '.canvas';
    if (el.matches('#keys button')) return 'key';
    return key + '.' + (el.textContent.trim() || el.title);
  };
  const selector =
    'button,input,select,summary,a[href],.num,#edit canvas,#m-env canvas,#m-filter canvas,#m-fx canvas,#liveTape,#bigTape';
  for (const el of document.querySelectorAll(selector)) {
    if (
      el.closest('details:not([open]) .menu') ||
      el.matches(':disabled,.num input') ||
      !el.getClientRects().length ||
      getComputedStyle(el).visibility === 'hidden'
    )
      continue;
    if (mode === 'Cable' && !el.closest('#cablePop')) continue;
    if (mode === '30s' && !el.closest('#rewind,#tapeBar,#deck,#handBar')) continue;
    if (mode === 'Menu' && !el.closest('#appMenu')) continue;
    if (mode === 'Pad menu' && !el.closest('#edit details')) continue;
    const key = id(el);
    const { x, y, w, h } = bounds(el);
    if (!w || !h) continue;
    const dims = [w, h].map((n) => Math.floor(n * 10) / 10);
    const entry = (targets[key] ??= { count: 0, dims: [], small: 0 });
    entry.count++;
    const value = dims.join('×');
    if (!entry.dims.includes(value)) entry.dims.push(value);
    if (w < 44 || h < 44) {
      entry.small++;
      small.push(key);
    }
    const hit = document.elementFromPoint(x + w / 2, y + h / 2);

    let scrollX = false,
      scrollY = false;
    for (let a = el.parentElement; a; a = a.parentElement) {
      const s = getComputedStyle(a),
        r = bounds(a);
      for (const axis of ['X', 'Y']) {
        const horizontal = axis === 'X';
        const overflow = s['overflow' + axis];
        if (overflow === 'visible' || (horizontal ? scrollX : scrollY)) continue;
        const start = horizontal ? x : y,
          size = horizontal ? w : h;
        const min = horizontal ? r.x + a.clientLeft : r.y + a.clientTop;
        const span = horizontal ? a.clientWidth : a.clientHeight;
        if (start >= min - 1 && start + size <= min + span + 1) continue;
        const container = a.id || a.className || a.tagName;
        const off = Math.ceil(Math.max(min - start, start + size - min - span));
        if (
          ['scroll', 'auto'].includes(overflow) &&
          size <= span + 1 &&
          start - min + (horizontal ? a.scrollLeft : a.scrollTop) >= -1
        ) {
          scroll.push(container + axis);
          if (horizontal) scrollX = true;
          else scrollY = true;
        } else clipped.push(key + '@' + container + axis + '-' + off);
      }
    }
    if (!scrollX && !scrollY && hit && !el.contains(hit) && !hit.contains(el))
      blocked.push(key + ' by ' + id(hit.closest('button,input,select,summary,.num') || hit));
  }
  const pan = document.querySelector('#patch .pan');
  return {
    mode,
    targets,
    blocked: [...new Set(blocked)],
    small: small.length,
    clipped: [...new Set(clipped)],
    scroll: [...new Set(scroll)],
    rack: pan.scrollWidth - pan.clientWidth,
    overflow: [
      document.documentElement.scrollWidth - innerWidth,
      document.documentElement.scrollHeight - innerHeight,
    ],
  };
}
for (const [width, height] of [
  [1440, 900],
  [1366, 768],
  [1366, 650],
  [1024, 768],
  [820, 768],
  [820, 1180],
  [390, 844],
]) {
  const size = width + '×' + height;
  test.describe(size, () => {
    test.use({ viewport: { width, height } });
    test('touch targets, clipping, rack and gestures', async ({ page: p }, info) => {
      const states = [];
      const scan = async (mode) => {
        await p.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter((a) => a.transitionProperty === 'transform')
              .map((a) => a.finished.catch(() => {})),
          ),
        );
        const state = await p.evaluate(measure, mode);
        states.push(state);
        expect(state.overflow).toEqual([0, 0]);
        return state;
      };
      expect(await p.evaluate(() => matchMedia('(pointer:coarse)').matches)).toBe(true);
      const normal = await scan('Patch');
      if (width === 390) expect(normal.rack).toBe(318);
      else expect(normal.rack).toBeLessThanOrEqual(1);
      const taps = await patch(p, width === 390);
      await p.tap('#earBtn');
      await expect(p.locator('#earBtn')).toHaveAttribute('aria-pressed', 'true');
      const ear = await scan('Ear');
      expect(ear.rack).toBe(normal.rack);
      await patch(p, width === 390);
      await p.tap('#earBtn');
      await p.tap('#appMenu summary');
      await scan('Menu');
      await p.tap('#appMenu summary');
      if (width > 1240) {
        await p.tap('#wideBtn');
        await expect(p.locator('#wideBtn')).toHaveAttribute('aria-pressed', 'true');
        const wide = await scan('Wide');
        expect(wide.rack).toBeLessThanOrEqual(1);
        await patch(p, false);
        await p.tap('#wideBtn');
      } else await expect(p.locator('#wideBtn')).toBeHidden();
      // The useful width of each curved cable is its hit stroke, not its bounding box.
      const wires = p.locator('#wires .hit');
      const strokes = await wires.evaluateAll((paths) =>
        paths.map((el) => parseFloat(getComputedStyle(el).strokeWidth)),
      );
      expect(strokes).toHaveLength(6);
      expect(Math.min(...strokes)).toBeGreaterThanOrEqual(24);
      // Chromium expands touch hits around jacks. Pick a cable inside the
      // patch bay with the greatest clearance from other controls.
      const point = await wires.evaluateAll((paths) => {
        const bay = document.querySelector('#patchBay').getBoundingClientRect();
        const pan = document.querySelector('#patch .pan').getBoundingClientRect();
        let best,
          clearance = 0;
        for (const path of paths) {
          for (let i = 1; i < 40; i++) {
            const pt = path
              .getPointAtLength((path.getTotalLength() * i) / 40)
              .matrixTransform(path.getScreenCTM());
            const space = Math.min(pt.y - bay.top, bay.bottom - pt.y, pt.x - pan.left, pan.right - pt.x);
            if (space > clearance && document.elementFromPoint(pt.x, pt.y) === path) {
              best = [pt.x, pt.y];
              clearance = space;
            }
          }
        }
        return best;
      });
      expect(point).toBeDefined();
      await p.touchscreen.tap(...point);
      await expect(p.locator('#cablePop')).toBeVisible();
      await scan('Cable');
      await p.tap('#cablePop .xbtn');
      await expect(p.locator('#cablePop')).toBeHidden();
      await p.tap('#m-lfo [aria-label="Pad"]');
      await p.tap('#play');
      await p.waitForFunction(() => app.ui.snap?.bar >= 1 && app.ui.snap.step >= 19);
      await p.tap('#capture');
      await expect(p.locator('#pad3')).toHaveClass(/living/);
      await p.tap('#play');
      await p.tap('#back');
      await expect(p.locator('#eBars button').first()).toBeEnabled();
      await expect(p.locator('#rewind')).toBeVisible();
      await scan('30s');
      await p.tap('#back');
      if (width === 820 && height === 1180) {
        await expect(p.locator('#tPads')).toBeVisible();
        await expect(p.locator('#grid')).toBeVisible();
      } else if (width <= 1240) await p.tap('#tPads');
      await p.tap('#mSteps');
      await scan('Steps');
      await p.tap('#edit summary');
      await expect(p.locator('#edit .menu')).toContainText('Lineage');
      await scan('Pad menu');
      await p.tap('#edit summary');
      await p.tap('#tSong');
      await scan('Song');
      const audit = { size, states, taps, strokes };
      await writeFile(info.outputPath('audit.json'), JSON.stringify(audit));
      console.log('Touch audit', size, states.map((s) => s.mode + '=' + s.small).join(' '));
      // 44 px is the audit threshold. Keep full-size performance targets at
      // that threshold and prevent further shrinkage of the dense editors.
      for (const s of states) {
        for (const [id, entry] of Object.entries(s.targets)) {
          if (/^(pad[0-7]|capture|osc[.]mod|lfo[.]out|bigTape)$/.test(id))
            expect(entry.small, s.mode + ' ' + id).toBe(0);
          for (const dim of entry.dims) {
            const [w, h] = dim.split('×').map(Number);
            expect(w, id).toBeGreaterThanOrEqual(14);
            expect(h, id).toBeGreaterThanOrEqual(18);
          }
        }
      }
      // Every control must remain reachable with no hidden overflow or obstructed center.
      for (const state of states) {
        expect(state.clipped, state.mode + ' hidden overflow').toEqual([]);
        expect(state.blocked, state.mode + ' obstructed centers').toEqual([]);
      }
      const steps = states.find((s) => s.mode === 'Steps').targets;
      expect(steps['grid.step'].count).toBe(128);
      expect(steps['hand.step'].count).toBe(16);
      expect(normal.targets['lfo.out'].small).toBe(0);
      expect(normal.targets['osc.mod'].small).toBe(0);
      await p.tap(width <= 1240 ? '#tPads' : '#tPatch');
      await p.tap('#pad0');
      await accent(p, p.locator('#grid [data-s="1"]').first());
      await accent(p, p.locator('#handSteps [data-hs="2"]'));
      expect(await p.evaluate(() => app.S.acc[0][0])).toBe(6);
    });
  });
}

test.describe('phone cable swipe', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('dragging the rack from a cable preserves the armed jack', async ({ page: p }) => {
    await swipeRack(p, 1);
    await p.tap('[data-j="lfo.out"]');
    await expect(p.locator('[data-j="lfo.out"]')).toHaveClass(/armed/);
    await swipeRack(p, -1, true);
    await p.tap('[data-j="osc.mod"]');
    const result = await p.evaluate(() => ({
      armed: app.ui.armed,
      patched: app.S.patch.cables.includes('lfo.out>osc.mod'),
    }));
    expect(await p.pageErrors()).toEqual([]);
    expect(result.patched).toBe(true);
  });
});

for (const [width, height] of [
  [390, 844],
  [820, 768],
]) {
  test.describe('living dares ' + width + '×' + height, () => {
    test.use({ viewport: { width, height } });
    test('Dares cue, Hint, Keep both, and Close remain visible and usable', async ({ page: p }) => {
      await p.tap('#appMenu summary');
      await p.tap('#tryDare');
      await expect(p.locator('#dareBar')).toBeVisible();
      await expect(p.locator('#dareSel')).toBeVisible();
      const titleBox = await p.locator('#dareTitle').boundingBox();
      const cueBox = await p.locator('#dareCue').boundingBox();
      expect(titleBox.width).toBeGreaterThan(160);
      expect(cueBox.width).toBeGreaterThan(160);
      await p.locator('#dareBar').getByRole('button', { name: 'Hint', exact: true }).tap();
      const hintBox = await p.locator('#dareCue').boundingBox();
      expect(hintBox.width).toBeGreaterThan(160);
      expect(hintBox.x + hintBox.width).toBeLessThanOrEqual(width + 1);
      if (width === 390) {
        // At max vertical scroll with Hint expanded, Filter Sweep must stay unobstructed and interactive
        await p.evaluate(() => {
          const st = document.querySelector('#stage');
          st.scrollTop = st.scrollHeight;
          const pan = document.querySelector('#patch .pan');
          const sw = document.querySelector('#p-filtMod');
          if (sw && pan) pan.scrollLeft = Math.max(0, sw.getBoundingClientRect().left - pan.getBoundingClientRect().left - 40);
        });
        const swBox = await p.locator('#p-filtMod').boundingBox();
        const dareBox = await p.locator('#dareBar').boundingBox();
        expect(swBox.y + swBox.height / 2).toBeLessThan(dareBox.y);
        const beforeMod = await p.evaluate(() => app.S.patch.p.filtMod);
        await p.touchscreen.tap(swBox.x + swBox.width * 0.8, swBox.y + swBox.height / 2);
        expect(await p.evaluate(() => app.S.patch.p.filtMod)).not.toBe(beforeMod);
      }
      const keep = p.locator('#dareBar').getByRole('button', { name: 'Keep both', exact: true });
      const close = p.locator('#dareBar .xbtn');
      await expect(keep).toBeInViewport({ ratio: 0.99 });
      await expect(close).toBeInViewport({ ratio: 0.99 });
      await keep.tap();
      await expect(p.locator('#pad3')).toHaveClass(/living/);
      await expect(p.locator('#note')).toBeVisible();
      // Close center must be immediately unobstructed right after Keep both confirmation appears
      const closeHit = await close.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return hit === el || el.contains(hit);
      });
      expect(closeHit).toBe(true);
      await close.tap({ timeout: 1500 });
      await expect(p.locator('#dareBar')).toBeHidden();
      expect(await p.pageErrors()).toEqual([]);
    });
  });
}

for (const [width, height, minKeyW] of [
  [320, 568, 34],
  [360, 740, 39],
  [390, 844, 42],
  [667, 375, 44],
]) {
  test.describe('phone hand bar ' + width + '×' + height, () => {
    test.use({ viewport: { width, height } });
    test('note keys and 16-step buttons stay wide and playable with Pad FX off and in use', async ({ page: p }) => {
      const checkKeys = async (label) => {
        const keys = await p.locator('#keys button').evaluateAll((els) =>
          els.map((e) => {
            const r = e.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return {
              w: r.width,
              h: r.height,
              inView: r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
              hit: !!hit && (e === hit || e.contains(hit)),
            };
          })
        );
        expect(keys, label).toHaveLength(8);
        for (const k of keys) {
          expect(k.w, label).toBeGreaterThanOrEqual(minKeyW);
          expect(k.h, label).toBeGreaterThanOrEqual(36);
          expect(k.inView, label).toBe(true);
          expect(k.hit, label).toBe(true);
        }
        expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), label).toBeLessThanOrEqual(1);
      };

      // Pad FX off ("FX") across Patch, Pattern, and Song
      await expect(p.locator('#fxBtn')).toHaveText('FX');
      await checkKeys('Patch FX off');
      await p.tap('#tPads');
      await checkKeys('Pattern FX off');
      await p.tap('#tSong');
      await checkKeys('Song FX off');
      await p.tap('#tPatch');

      // Pad FX in use ("FX · Sync") across Patch, Pattern, and Song
      await p.evaluate(() => app.dispatchFxAction({ type: 'setPadSend', pad: 1, send: 0.5 }));
      await expect(p.locator('#fxBtn')).toHaveClass(/hot/);
      await expect(p.locator('#fxBtn')).toHaveText('FX · Sync');
      await checkKeys('Patch FX on');
      await p.tap('#tPads');
      await checkKeys('Pattern FX on');
      await p.tap('#tSong');
      await checkKeys('Song FX on');
      await p.tap('#tPatch');

      // Switch to Steps and verify the 16-step row also stays full-width and unobstructed
      await p.tap('#mSteps');
      const steps = await p.locator('#handSteps button[data-hs]').evaluateAll((els) =>
        els.map((e) => {
          const r = e.getBoundingClientRect();
          return { w: r.width, h: r.height, inView: r.left >= -1 && r.right <= innerWidth + 1 };
        })
      );
      expect(steps).toHaveLength(16);
      for (const s of steps) {
        expect(s.w).toBeGreaterThanOrEqual(minKeyW);
        expect(s.inView).toBe(true);
      }
      expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    });
  });
}
