import { test as base, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const artDir = path.join(rootDir, 'artifacts');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const test = base.extend({
  remoteURL: [
    async ({}, use) => {
      const server = createServer(async (req, res) => {
        try {
          const pathname = new URL(req.url, 'http://localhost').pathname;
          const clean = pathname === '/' ? '/remote-test.html' : pathname;
          const full = path.resolve(rootDir, '.' + clean);
          if (!full.startsWith(rootDir)) return res.writeHead(403).end();
          const data = await readFile(full);
          const ext = path.extname(full);
          res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
          res.end(data);
        } catch {
          res.writeHead(404).end();
        }
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      try {
        await use(`http://127.0.0.1:${server.address().port}/remote-test.html`);
      } finally {
        server.close();
      }
    },
    { scope: 'worker' },
  ],
});

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  viewport: { width: 844, height: 390 },
  hasTouch: true,
});

async function openPanel(page, remoteURL, query = 'panelOnly=1') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${remoteURL}?${query}`);
  await page.waitForFunction(() => !!window.remoteHarness);
  return errors;
}

// Synthetic PointerEvent helper supporting simultaneous multi-pointer touches
async function ptr(page, selector, type, opts) {
  await page.evaluate(
    ({ selector, type, opts }) => {
      const target = selector === 'window' ? window : document.querySelector(selector);
      if (!target) throw new Error('Missing selector: ' + selector);
      const ev = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerType: 'touch',
        isPrimary: opts.pointerId === 1,
        button: type === 'pointerdown' ? 0 : -1,
        buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
        ...opts,
      });
      target.dispatchEvent(ev);
    },
    { selector, type, opts },
  );
}

test('disconnected, stopped, and Song mode lock controls and never look playable', async ({ page, remoteURL }) => {
  const errors = await openPanel(page, remoteURL, 'panelOnly=1&connected=0');
  const root = page.locator('.p2s-remote');
  await expect(root).toHaveAttribute('data-state', 'disconnected');
  await expect(root).toHaveClass(/is-offline/);
  await expect(page.locator('.rm-veil')).toBeVisible();
  await expect(page.locator('.rm-veil')).toContainText('Disconnected');

  for (const sel of ['.rm-cue[data-pattern="0"]', '.rm-cue[data-pattern="1"]', '.rm-fill', '.rm-rel']) {
    await expect(page.locator(sel)).toBeDisabled();
  }
  await expect(page.locator('.rm-xy-wrap')).toHaveAttribute('aria-disabled', 'true');

  // Force-attempt gestures while disconnected: must send zero events
  await page.locator('.rm-cue[data-pattern="1"]').click({ force: true });
  const fillBox = await page.locator('.rm-fill').boundingBox();
  const xyBox = await page.locator('.rm-xy-wrap').boundingBox();
  await ptr(page, '.rm-fill', 'pointerdown', { pointerId: 1, clientX: fillBox.x + 20, clientY: fillBox.y + 20 });
  await ptr(page, '.rm-xy-wrap', 'pointerdown', { pointerId: 2, clientX: xyBox.x + 20, clientY: xyBox.y + 20 });
  expect(await page.evaluate(() => remoteHarness.getTrace())).toEqual([]);

  // Connected but stopped
  await page.evaluate(() => remoteHarness.update({ connected: true, playing: false, mode: 'loop' }));
  await expect(root).toHaveAttribute('data-state', 'stopped');
  await expect(root).toHaveClass(/is-locked/);
  await expect(page.locator('.rm-veil')).toContainText('Host is stopped');
  await expect(page.locator('.rm-fill')).toBeDisabled();

  // Connected and playing in Song mode (controls enabled only for running loop)
  await page.evaluate(() => remoteHarness.update({ connected: true, playing: true, mode: 'song' }));
  await expect(root).toHaveAttribute('data-state', 'song');
  await expect(page.locator('.rm-veil')).toContainText('Song mode');
  await expect(page.locator('.rm-cue[data-pattern="2"]')).toBeDisabled();

  // Connected and playing in Loop mode unlocks cleanly
  await page.evaluate(() => remoteHarness.update({ connected: true, playing: true, mode: 'loop' }));
  await expect(root).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('.rm-veil')).toBeHidden();
  await expect(page.locator('.rm-cue[data-pattern="2"]')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('pending cue never appears playing before host confirmation; current and queued are distinct', async ({ page, remoteURL }) => {
  const errors = await openPanel(page, remoteURL, 'panelOnly=1&autoAck=0');
  const patA = page.locator('.rm-cue[data-pattern="0"]');
  const patB = page.locator('.rm-cue[data-pattern="1"]');
  const patC = page.locator('.rm-cue[data-pattern="2"]');

  await expect(patA).toHaveClass(/is-current/);
  await expect(patA).toHaveAttribute('aria-current', 'true');
  await expect(patB).not.toHaveClass(/is-current|is-queued/);

  // Tap B without host ack yet: sends cue, but A remains playing and B is NEVER marked playing or queued
  await patB.click();
  expect(await page.evaluate(() => remoteHarness.getTrace())).toEqual([{ type: 'cue', pattern: 1 }]);
  await expect(patA).toHaveClass(/is-current/);
  await expect(patB).not.toHaveClass(/is-current/);
  await expect(patB).not.toHaveClass(/is-queued/);
  await expect(patB).toHaveAttribute('aria-current', 'false');
  await expect(patB).toHaveAttribute('data-pending', 'true');

  // Host confirms B is queued for next bar while A still plays
  await page.evaluate(() => remoteHarness.update({ current: 0, queued: 1 }));
  await expect(patA).toHaveClass(/is-current/);
  await expect(patB).toHaveClass(/is-queued/);
  await expect(patB).not.toHaveClass(/is-current/);
  await expect(patB).toContainText('Next');
  await expect(page.locator('.rm-left .rm-readout')).toContainText('A → B');

  // Host advances bar to B
  await page.evaluate(() => remoteHarness.update({ current: 1, queued: null }));
  await expect(patB).toHaveClass(/is-current/);
  await expect(patB).not.toHaveClass(/is-queued/);
  await expect(patA).not.toHaveClass(/is-current/);
  await expect(patC).not.toHaveClass(/is-current|is-queued/);
  expect(errors).toEqual([]);
});

test('simultaneous Fill hold during Shape movement supports independent finger release in both orders', async ({ page, remoteURL }) => {
  const errors = await openPanel(page, remoteURL);
  const fillBox = await page.locator('.rm-fill').boundingBox();
  const xyBox = await page.locator('.rm-xy-wrap').boundingBox();
  const fX = fillBox.x + fillBox.width / 2;
  const fY = fillBox.y + fillBox.height / 2;

  // 1) Hold Fill (pointer 11), sweep Shape (pointer 22), lift Fill first while Shape continues moving
  await ptr(page, '.rm-fill', 'pointerdown', { pointerId: 11, clientX: fX, clientY: fY });
  await expect(page.locator('.rm-fill')).toHaveAttribute('aria-pressed', 'true');

  // Touch Shape near bottom-left (x ~ 0.25, y ~ 0.2 -> y increases upward!)
  await ptr(page, '.rm-xy-wrap', 'pointerdown', {
    pointerId: 22,
    clientX: xyBox.x + xyBox.width * 0.25,
    clientY: xyBox.y + xyBox.height * 0.8,
  });
  await expect(page.locator('.rm-xy-wrap')).toHaveClass(/is-active/);

  // Move Shape up-right (x ~ 0.75, y ~ 0.75) while Fill stays held
  await ptr(page, 'window', 'pointermove', {
    pointerId: 22,
    clientX: xyBox.x + xyBox.width * 0.75,
    clientY: xyBox.y + xyBox.height * 0.25,
  });

  // Lift Fill (pointer 11) -> Fill ends, Shape stays active
  await ptr(page, 'window', 'pointerup', { pointerId: 11, clientX: fX, clientY: fY });
  await expect(page.locator('.rm-fill')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.rm-xy-wrap')).toHaveClass(/is-active/);

  // Shape keeps moving after Fill released
  await ptr(page, 'window', 'pointermove', {
    pointerId: 22,
    clientX: xyBox.x + xyBox.width * 0.9,
    clientY: xyBox.y + xyBox.height * 0.1,
  });
  await ptr(page, 'window', 'pointerup', {
    pointerId: 22,
    clientX: xyBox.x + xyBox.width * 0.9,
    clientY: xyBox.y + xyBox.height * 0.1,
  });
  await expect(page.locator('.rm-xy-wrap')).not.toHaveClass(/is-active/);

  const trace1 = await page.evaluate(() => remoteHarness.getTrace());
  expect(trace1[0]).toEqual({ type: 'fill', down: true });
  expect(trace1[1].type).toBe('mix');
  expect(trace1[1].down).toBe(true);
  expect(trace1[1].x).toBeCloseTo(0.25, 1);
  expect(trace1[1].y).toBeCloseTo(0.2, 1); // y increases upward
  expect(trace1[2].x).toBeCloseTo(0.75, 1);
  expect(trace1[2].y).toBeCloseTo(0.75, 1);
  expect(trace1[3]).toEqual({ type: 'fill', down: false });
  expect(trace1[4].type).toBe('mix');
  expect(trace1[4].down).toBe(true);
  expect(trace1[4].x).toBeCloseTo(0.9, 1);
  expect(trace1[4].y).toBeCloseTo(0.9, 1);
  expect(trace1[5]).toEqual({ type: 'mix', down: false });

  // 2) Reverse order: lift Shape first while Fill stays held
  await page.evaluate(() => remoteHarness.clearTrace());
  await ptr(page, '.rm-fill', 'pointerdown', { pointerId: 31, clientX: fX, clientY: fY });
  await ptr(page, '.rm-xy-wrap', 'pointerdown', {
    pointerId: 32,
    clientX: xyBox.x + xyBox.width * 0.5,
    clientY: xyBox.y + xyBox.height * 0.5,
  });
  await ptr(page, 'window', 'pointerup', {
    pointerId: 32,
    clientX: xyBox.x + xyBox.width * 0.5,
    clientY: xyBox.y + xyBox.height * 0.5,
  });
  await expect(page.locator('.rm-xy-wrap')).not.toHaveClass(/is-active/);
  await expect(page.locator('.rm-fill')).toHaveAttribute('aria-pressed', 'true');
  await ptr(page, 'window', 'pointerup', { pointerId: 31, clientX: fX, clientY: fY });
  await expect(page.locator('.rm-fill')).toHaveAttribute('aria-pressed', 'false');

  const trace2 = await page.evaluate(() => remoteHarness.getTrace());
  expect(trace2.map((e) => [e.type, e.down])).toEqual([
    ['fill', true],
    ['mix', true],
    ['mix', false],
    ['fill', false],
  ]);
  expect(errors).toEqual([]);
});

test('slide out and pointer cancellation always release cleanly with clamped Shape coords', async ({ page, remoteURL }) => {
  const errors = await openPanel(page, remoteURL);
  const fillBox = await page.locator('.rm-fill').boundingBox();
  const xyBox = await page.locator('.rm-xy-wrap').boundingBox();

  // Hold Fill + Shape; slide Fill finger outside Fill button -> Fill releases while Shape stays active
  await ptr(page, '.rm-fill', 'pointerdown', {
    pointerId: 1,
    clientX: fillBox.x + fillBox.width / 2,
    clientY: fillBox.y + fillBox.height / 2,
  });
  await ptr(page, '.rm-xy-wrap', 'pointerdown', {
    pointerId: 2,
    clientX: xyBox.x + xyBox.width / 2,
    clientY: xyBox.y + xyBox.height / 2,
  });
  await ptr(page, 'window', 'pointermove', {
    pointerId: 1,
    clientX: fillBox.x - 40,
    clientY: fillBox.y - 40,
  });
  await expect(page.locator('.rm-fill')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.rm-xy-wrap')).toHaveClass(/is-active/);

  // Slide Shape far past top-right border -> clamped to (1, 1); then lift far outside -> releases cleanly
  await ptr(page, 'window', 'pointermove', {
    pointerId: 2,
    clientX: xyBox.x + xyBox.width + 120,
    clientY: xyBox.y - 120,
  });
  await ptr(page, 'window', 'pointerup', {
    pointerId: 2,
    clientX: xyBox.x + xyBox.width + 120,
    clientY: xyBox.y - 120,
  });
  await expect(page.locator('.rm-xy-wrap')).not.toHaveClass(/is-active/);

  // Subsequent pointerup for already-slid-out Fill pointer must not emit a duplicate release
  await ptr(page, 'window', 'pointerup', { pointerId: 1, clientX: fillBox.x - 40, clientY: fillBox.y - 40 });

  const slideTrace = await page.evaluate(() => remoteHarness.getTrace());
  expect(slideTrace).toEqual([
    { type: 'fill', down: true },
    expect.objectContaining({ type: 'mix', down: true }),
    { type: 'fill', down: false },
    { type: 'mix', down: true, x: 1, y: 1 },
    { type: 'mix', down: false },
  ]);

  // Pointer cancel on Shape leaves Fill held; pointer cancel on Fill releases Fill
  await page.evaluate(() => remoteHarness.clearTrace());
  await ptr(page, '.rm-fill', 'pointerdown', {
    pointerId: 5,
    clientX: fillBox.x + fillBox.width / 2,
    clientY: fillBox.y + fillBox.height / 2,
  });
  await ptr(page, '.rm-xy-wrap', 'pointerdown', {
    pointerId: 6,
    clientX: xyBox.x + 10,
    clientY: xyBox.y + 10,
  });
  await ptr(page, 'window', 'pointercancel', { pointerId: 6, clientX: xyBox.x + 10, clientY: xyBox.y + 10 });
  await expect(page.locator('.rm-xy-wrap')).not.toHaveClass(/is-active/);
  await expect(page.locator('.rm-fill')).toHaveAttribute('aria-pressed', 'true');
  await ptr(page, 'window', 'pointercancel', { pointerId: 5, clientX: fillBox.x + 10, clientY: fillBox.y + 10 });
  await expect(page.locator('.rm-fill')).toHaveAttribute('aria-pressed', 'false');

  const cancelTrace = await page.evaluate(() => remoteHarness.getTrace());
  expect(cancelTrace.map((e) => [e.type, e.down])).toEqual([
    ['fill', true],
    ['mix', true],
    ['mix', false],
    ['fill', false],
  ]);
  expect(errors).toEqual([]);
});

test('backgrounding, blur, lost connection, reconnect, and teardown never strand or replay gestures', async ({ page, remoteURL }) => {
  const errors = await openPanel(page, remoteURL);
  const fillBox = await page.locator('.rm-fill').boundingBox();
  const xyBox = await page.locator('.rm-xy-wrap').boundingBox();

  // 1) Backgrounding (visibilitychange hidden) emits release and clears active contacts
  await ptr(page, '.rm-fill', 'pointerdown', {
    pointerId: 10,
    clientX: fillBox.x + fillBox.width / 2,
    clientY: fillBox.y + fillBox.height / 2,
  });
  await ptr(page, '.rm-xy-wrap', 'pointerdown', {
    pointerId: 11,
    clientX: xyBox.x + xyBox.width * 0.6,
    clientY: xyBox.y + xyBox.height * 0.4,
  });
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('.rm-fill')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.rm-xy-wrap')).not.toHaveClass(/is-active/);
  // Stray moves/ups from old pointers send nothing
  await ptr(page, 'window', 'pointermove', { pointerId: 11, clientX: xyBox.x + 5, clientY: xyBox.y + 5 });
  await ptr(page, 'window', 'pointerup', { pointerId: 10, clientX: fillBox.x, clientY: fillBox.y });
  await ptr(page, 'window', 'pointerup', { pointerId: 11, clientX: xyBox.x, clientY: xyBox.y });

  const bgTrace = await page.evaluate(() => remoteHarness.getTrace());
  expect(bgTrace.at(-1)).toEqual({ type: 'release' });
  expect(bgTrace.filter((e) => e.type === 'release')).toHaveLength(1);

  // Restore visibility
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    remoteHarness.clearTrace();
  });

  // 2) Lost connection clears contacts and NEVER replays on reconnect
  await ptr(page, '.rm-fill', 'pointerdown', {
    pointerId: 20,
    clientX: fillBox.x + fillBox.width / 2,
    clientY: fillBox.y + fillBox.height / 2,
  });
  await ptr(page, '.rm-xy-wrap', 'pointerdown', {
    pointerId: 21,
    clientX: xyBox.x + xyBox.width * 0.4,
    clientY: xyBox.y + xyBox.height * 0.6,
  });
  await page.evaluate(() => {
    remoteHarness.clearTrace();
    remoteHarness.update({ connected: false, playing: true, mode: 'loop', fill: false, mix: false });
  });
  await expect(page.locator('.p2s-remote')).toHaveAttribute('data-state', 'disconnected');
  await expect(page.locator('.rm-fill')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.rm-xy-wrap')).not.toHaveClass(/is-active/);

  // Reconnect: ZERO replayed events, stray old pointerups ignored, fresh touch works
  await page.evaluate(() => {
    remoteHarness.update({ connected: true, playing: true, mode: 'loop', current: 0, queued: null, fill: false, mix: false });
  });
  await ptr(page, 'window', 'pointermove', { pointerId: 21, clientX: xyBox.x + 15, clientY: xyBox.y + 15 });
  await ptr(page, 'window', 'pointerup', { pointerId: 20, clientX: fillBox.x, clientY: fillBox.y });
  await ptr(page, 'window', 'pointerup', { pointerId: 21, clientX: xyBox.x, clientY: xyBox.y });
  expect(await page.evaluate(() => remoteHarness.getTrace())).toEqual([]);

  // Fresh cue works immediately after reconnect
  await page.locator('.rm-cue[data-pattern="3"]').click();
  expect(await page.evaluate(() => remoteHarness.getTrace())).toEqual([{ type: 'cue', pattern: 3 }]);

  // 3) Teardown emits release if held, removes DOM & styles, and detaches listeners
  await page.evaluate(() => remoteHarness.clearTrace());
  await ptr(page, '.rm-xy-wrap', 'pointerdown', {
    pointerId: 30,
    clientX: xyBox.x + xyBox.width * 0.5,
    clientY: xyBox.y + xyBox.height * 0.5,
  });
  await page.evaluate(() => remoteHarness.destroy());
  expect(await page.locator('.p2s-remote').count()).toBe(0);
  expect(await page.evaluate(() => !!document.getElementById('p2s-remote-panel-styles'))).toBe(false);
  const teardownTrace = await page.evaluate(() => remoteHarness.getTrace());
  expect(teardownTrace.at(-1)).toEqual({ type: 'release' });

  // Post-destroy events and update/destroy calls are safe no-ops
  await page.evaluate(() => {
    remoteHarness.clearTrace();
    window.dispatchEvent(new Event('blur'));
    remoteHarness.update({ connected: true, playing: true, mode: 'loop' });
    remoteHarness.destroy();
  });
  expect(await page.evaluate(() => remoteHarness.getTrace())).toEqual([]);
  expect(errors).toEqual([]);
});

const VIEWPORTS = [
  [320, 568, false],
  [390, 844, false],
  [667, 375, false],
  [844, 390, false],
  [768, 1024, false],
  [1024, 768, false],
  [820, 1180, false],
  [1180, 820, false],
  [320, 568, true],
  [390, 844, true],
  [667, 375, true],
  [844, 390, true],
];

for (const [width, height, wideFont] of VIEWPORTS) {
  test(`controls fit and stay unobstructed at ${width}×${height}${wideFont ? ' (wide font)' : ''}`, async ({ page, remoteURL }) => {
    await page.setViewportSize({ width, height });
    const errors = await openPanel(page, remoteURL);
    await page.evaluate(() => remoteHarness.update({ connected: true, playing: true, mode: 'loop', bpm: 124, current: 0, queued: 2 }));
    if (wideFont) {
      await page.addStyleTag({
        content: `.p2s-remote{font-family:Verdana,Geneva,sans-serif!important;font-size:16px!important;letter-spacing:.05em!important}`,
      });
    }
    const isTablet = width >= 720 && height >= 520;
    expect(await page.locator('.p2s-remote').getAttribute('data-panel-mode')).toBe(isTablet ? 'lead' : 'groove');

    const auditSelectors = async (selectorList) =>
      page.evaluate((sel) => {
        const root = document.querySelector('.p2s-remote');
        const rr = root.getBoundingClientRect();
        const els = [...root.querySelectorAll(sel)];
        const rects = els.map((e) => {
          const r = e.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return {
            name: e.dataset.pattern != null ? 'pat-' + e.dataset.pattern : e.dataset.key != null ? 'key-' + e.dataset.key : e.dataset.pad != null ? 'pad-' + e.dataset.pad : e.dataset.control || e.className,
            w: Math.round(r.width),
            h: Math.round(r.height),
            out: r.left < rr.left - 1 || r.right > rr.right + 1 || r.top < rr.top - 1 || r.bottom > rr.bottom + 1,
            hit: !!hit && (e === hit || e.contains(hit)),
            r,
          };
        });
        let overlaps = 0;
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i].r, b = rects[j].r;
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
          }
        }
        return {
          scrollX: document.documentElement.scrollWidth - innerWidth,
          scrollY: document.documentElement.scrollHeight - innerHeight,
          outCount: rects.filter((x) => x.out).length,
          blocked: rects.filter((x) => !x.hit && x.name !== 'rm-rel').map((x) => x.name),
          rects,
          overlaps,
        };
      }, selectorList);

    if (isTablet) {
      const leadAudit = await auditSelectors('.rm-key, .rm-latch, .rm-synth-xy, .rm-rel');
      expect(leadAudit.scrollX).toBeLessThanOrEqual(1);
      expect(leadAudit.scrollY).toBeLessThanOrEqual(1);
      expect(leadAudit.outCount).toBe(0);
      expect(leadAudit.blocked).toEqual([]);
      expect(leadAudit.overlaps).toBe(0);
      expect(Math.min(...leadAudit.rects.filter((x) => x.name.startsWith('key-')).map((x) => x.w))).toBeGreaterThanOrEqual(60);
      expect(Math.min(...leadAudit.rects.filter((x) => x.name.startsWith('key-')).map((x) => x.h))).toBeGreaterThanOrEqual(56);
      expect(leadAudit.rects.find((x) => x.name === 'synth').h).toBeGreaterThanOrEqual(128);

      await page.locator('.rm-mode-btn[data-mode="pads"]').click();
      expect(await page.locator('.p2s-remote').getAttribute('data-panel-mode')).toBe('pads');
      const padsAudit = await auditSelectors('.rm-pad, .rm-padfx-xy, .rm-rel');
      expect(padsAudit.scrollX).toBeLessThanOrEqual(1);
      expect(padsAudit.scrollY).toBeLessThanOrEqual(1);
      expect(padsAudit.outCount).toBe(0);
      expect(padsAudit.blocked).toEqual([]);
      expect(padsAudit.overlaps).toBe(0);
      expect(Math.min(...padsAudit.rects.filter((x) => x.name.startsWith('pad-')).map((x) => x.w))).toBeGreaterThanOrEqual(60);
      expect(Math.min(...padsAudit.rects.filter((x) => x.name.startsWith('pad-')).map((x) => x.h))).toBeGreaterThanOrEqual(56);
      expect(padsAudit.rects.find((x) => x.name === 'padFx').h).toBeGreaterThanOrEqual(128);

      await page.locator('.rm-mode-btn[data-mode="groove"]').click();
      expect(await page.locator('.p2s-remote').getAttribute('data-panel-mode')).toBe('groove');
    }

    const audit = await auditSelectors('.rm-cue, .rm-fill, .rm-xy-wrap, .rm-rel');
    expect(audit.scrollX).toBeLessThanOrEqual(1);
    expect(audit.scrollY).toBeLessThanOrEqual(1);
    expect(audit.outCount).toBe(0);
    expect(audit.blocked).toEqual([]);
    expect(audit.overlaps).toBe(0);
    expect(Math.min(...audit.rects.filter((x) => x.name.startsWith('pat-')).map((x) => x.w))).toBeGreaterThanOrEqual(44);
    expect(Math.min(...audit.rects.filter((x) => x.name.startsWith('pat-')).map((x) => x.h))).toBeGreaterThanOrEqual(40);
    expect(audit.rects.find((x) => x.name === 'fill').h).toBeGreaterThanOrEqual(44);
    expect(audit.rects.find((x) => x.name === 'mix').h).toBeGreaterThanOrEqual(92);
    expect(errors).toEqual([]);
  });
}

test('iPad Lead Console plays keys, glides, latches, sweeps Synth XY with patchGen, and syncs scale/patch edits', async ({ page, remoteURL }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const errors = await openPanel(page, remoteURL);
  await page.evaluate(() => remoteHarness.update({
    connected: true, playing: true, mode: 'loop', bpm: 118, current: 0, queued: null,
    scale: 1, scaleName: 'Major', notes: ['A', 'B', 'C#', 'E', 'F#', 'A', 'B', 'C#'],
    patchGen: 4, oscWave: 6, synthY: 'FM Bite', key: null, synth: false,
  }));

  await expect(page.locator('.p2s-remote')).toHaveAttribute('data-panel-mode', 'lead');
  await expect(page.locator('.rm-lead-keys-card .rm-scale-pill')).toHaveText('Major');
  await expect(page.locator('.rm-key[data-key="2"] .rm-key-note')).toHaveText('C#');
  await expect(page.locator('.rm-lead-synth-card .rm-ax-top')).toHaveText('Sharp FM');

  // Simultaneous key press + glissando + Synth XY sweep
  const k0 = await page.locator('.rm-key[data-key="0"]').boundingBox();
  const k3 = await page.locator('.rm-key[data-key="3"]').boundingBox();
  const sx = await page.locator('.rm-synth-xy').boundingBox();
  await ptr(page, '.rm-key[data-key="0"]', 'pointerdown', { pointerId: 1, clientX: k0.x + k0.width / 2, clientY: k0.y + k0.height / 2 });
  await ptr(page, '.rm-synth-xy', 'pointerdown', { pointerId: 2, clientX: sx.x + sx.width * 0.7, clientY: sx.y + sx.height * 0.25 });
  await ptr(page, 'window', 'pointermove', { pointerId: 1, clientX: k3.x + k3.width / 2, clientY: k3.y + k3.height / 2 });
  await ptr(page, 'window', 'pointerup', { pointerId: 2, clientX: sx.x + sx.width * 0.7, clientY: sx.y + sx.height * 0.25 });
  await ptr(page, 'window', 'pointerup', { pointerId: 1, clientX: k3.x + k3.width / 2, clientY: k3.y + k3.height / 2 });

  const trace1 = await page.evaluate(() => remoteHarness.getTrace());
  expect(trace1[0]).toEqual({ type: 'key', i: 0, down: true });
  expect(trace1[1]).toMatchObject({ type: 'synth', down: true, gen: 4 });
  expect(trace1[2]).toEqual({ type: 'key', i: 3, down: true });
  expect(trace1[3]).toEqual({ type: 'synth', down: false });
  expect(trace1[4]).toEqual({ type: 'key', i: 3, down: false });

  // Latch holds key after lift, and Mac scale change clears latch cleanly without emitting
  await page.evaluate(() => remoteHarness.clearTrace());
  await page.locator('.rm-latch').click();
  await ptr(page, '.rm-key[data-key="1"]', 'pointerdown', { pointerId: 5, clientX: k0.x + k0.width * 1.5, clientY: k0.y + k0.height / 2 });
  await ptr(page, 'window', 'pointerup', { pointerId: 5, clientX: k0.x + k0.width * 1.5, clientY: k0.y + k0.height / 2 });
  await expect(page.locator('.rm-key[data-key="1"]')).toHaveClass(/is-latched/);
  expect(await page.evaluate(() => remoteHarness.getTrace())).toEqual([{ type: 'key', i: 1, down: true }]);

  await page.evaluate(() => remoteHarness.clearTrace());
  await page.evaluate(() => remoteHarness.update({ scale: 0, scaleName: 'Minor', notes: ['A', 'C', 'D', 'E', 'G', 'A', 'C', 'D'], key: null }));
  await expect(page.locator('.rm-key[data-key="1"]')).not.toHaveClass(/is-latched/);
  expect(await page.evaluate(() => remoteHarness.getTrace())).toEqual([]);

  // Switching from Lead to Groove while holding a latched note emits release
  await ptr(page, '.rm-key[data-key="0"]', 'pointerdown', { pointerId: 6, clientX: k0.x + k0.width / 2, clientY: k0.y + k0.height / 2 });
  await ptr(page, 'window', 'pointerup', { pointerId: 6, clientX: k0.x + k0.width / 2, clientY: k0.y + k0.height / 2 });
  await page.evaluate(() => remoteHarness.clearTrace());
  await page.locator('.rm-mode-btn[data-mode="groove"]').click();
  expect(await page.evaluate(() => remoteHarness.getTrace())).toEqual([{ type: 'release' }]);
  await expect(page.locator('.p2s-remote')).toHaveAttribute('data-panel-mode', 'groove');
  expect(errors).toEqual([]);
});

test('iPad Pads Bank triggers multi-touch sample pads, sweeps Pad FX with fxGen, and respects Mac FX preemption', async ({ page, remoteURL }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const errors = await openPanel(page, remoteURL);
  await page.evaluate(() => remoteHarness.update({
    connected: true, playing: true, mode: 'loop', bpm: 120,
    pads: ['Kick', 'Snare', 'Hat', 'Chord', null, null, null, null],
    fxName: 'Chorus', fxOn: true, fxGen: 3, padFx: false,
  }));

  await page.locator('.rm-mode-btn[data-mode="pads"]').click();
  await expect(page.locator('.p2s-remote')).toHaveAttribute('data-panel-mode', 'pads');
  await expect(page.locator('.rm-pad[data-pad="0"]')).toBeEnabled();
  await expect(page.locator('.rm-pad[data-pad="4"]')).toBeDisabled();
  await expect(page.locator('.rm-pads-fx-card .rm-scale-pill')).toHaveText('Chorus');

  // Simultaneous multi-touch hits on Pad 1 + Pad 4 while sweeping Pad FX XY
  const p0 = await page.locator('.rm-pad[data-pad="0"]').boundingBox();
  const p3 = await page.locator('.rm-pad[data-pad="3"]').boundingBox();
  const fx = await page.locator('.rm-padfx-xy').boundingBox();
  await ptr(page, '.rm-pad[data-pad="0"]', 'pointerdown', { pointerId: 1, clientX: p0.x + p0.width / 2, clientY: p0.y + p0.height / 2 });
  await ptr(page, '.rm-pad[data-pad="3"]', 'pointerdown', { pointerId: 2, clientX: p3.x + p3.width / 2, clientY: p3.y + p3.height / 2 });
  await ptr(page, '.rm-padfx-xy', 'pointerdown', { pointerId: 3, clientX: fx.x + fx.width * 0.6, clientY: fx.y + fx.height * 0.3 });
  await ptr(page, 'window', 'pointerup', { pointerId: 3, clientX: fx.x + fx.width * 0.6, clientY: fx.y + fx.height * 0.3 });

  const trace = await page.evaluate(() => remoteHarness.getTrace());
  expect(trace[0]).toEqual({ type: 'pad', i: 0 });
  expect(trace[1]).toEqual({ type: 'pad', i: 3 });
  expect(trace[2]).toMatchObject({ type: 'padFx', down: true, gen: 3 });
  expect(trace[3]).toEqual({ type: 'padFx', down: false });

  // Mac fxGen bump releases active Pad FX drag cleanly
  await page.evaluate(() => remoteHarness.clearTrace());
  await ptr(page, '.rm-padfx-xy', 'pointerdown', { pointerId: 4, clientX: fx.x + fx.width * 0.4, clientY: fx.y + fx.height * 0.5 });
  await expect(page.locator('.rm-padfx-xy')).toHaveClass(/is-active/);
  await page.evaluate(() => remoteHarness.update({ fxGen: 4, padFx: false }));
  await expect(page.locator('.rm-padfx-xy')).not.toHaveClass(/is-active/);
  expect(errors).toEqual([]);
});

test('second tablet defaults to Pads, shows P2 badge, and dims busy controls owned by P1', async ({ page, remoteURL }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const errors = await openPanel(page, remoteURL);
  await page.evaluate(() => remoteHarness.update({
    connected: true, playing: true, mode: 'loop', bpm: 120,
    slot: 1, peers: 2,
    pads: ['Kick', 'Snare', 'Hat', null, null, null, null, null],
    busy: { fill: true, mix: true, key: true, synth: true, padFx: true },
  }));

  await expect(page.locator('.p2s-remote')).toHaveAttribute('data-panel-mode', 'pads');
  await expect(page.locator('.rm-peer-pill')).toHaveText('P2');
  await expect(page.locator('.rm-padfx-xy')).toHaveClass(/is-busy/);
  await expect(page.locator('.rm-padfx-xy .rm-xy-idle')).toHaveText('In use · P1');

  // Competing drag on busy Pad FX emits nothing, while one-shot Pad 1 still triggers freely
  await page.evaluate(() => remoteHarness.clearTrace());
  const fx = await page.locator('.rm-padfx-xy').boundingBox();
  const p0 = await page.locator('.rm-pad[data-pad="0"]').boundingBox();
  await ptr(page, '.rm-padfx-xy', 'pointerdown', { pointerId: 1, clientX: fx.x + fx.width / 2, clientY: fx.y + fx.height / 2 });
  await ptr(page, '.rm-pad[data-pad="0"]', 'pointerdown', { pointerId: 2, clientX: p0.x + p0.width / 2, clientY: p0.y + p0.height / 2 });
  expect(await page.evaluate(() => remoteHarness.getTrace())).toEqual([{ type: 'pad', i: 0 }]);

  // Switching to Lead and Groove shows busy pills and blocks competing touches until cleared
  await page.locator('.rm-mode-btn[data-mode="lead"]').click();
  await expect(page.locator('.rm-busy-pill')).toHaveText('In use · P1');
  await expect(page.locator('.rm-synth-xy')).toHaveClass(/is-busy/);
  await page.locator('.rm-mode-btn[data-mode="groove"]').click();
  await expect(page.locator('.rm-fill')).toHaveClass(/is-busy/);
  await expect(page.locator('.rm-xy-wrap')).toHaveClass(/is-busy/);

  // Releasing busy unlocks immediately
  await page.evaluate(() => remoteHarness.update({ busy: { fill: false, mix: false, key: false, synth: false, padFx: false } }));
  await expect(page.locator('.rm-fill')).not.toHaveClass(/is-busy/);
  await expect(page.locator('.rm-xy-wrap')).not.toHaveClass(/is-busy/);
  expect(errors).toEqual([]);
});

test('capture visual artifacts and representative event traces', async ({ page, remoteURL }) => {
  test.skip(process.env.CAPTURE_ARTIFACTS !== '1', 'Set CAPTURE_ARTIFACTS=1 to regenerate screenshots & traces');
  await mkdir(artDir, { recursive: true });
  const traces = {};

  // 1) 390x844 phone connected + queued + active Shape
  await page.setViewportSize({ width: 390, height: 844 });
  await openPanel(page, remoteURL);
  await page.evaluate(() => remoteHarness.update({ connected: true, playing: true, mode: 'loop', bpm: 108, current: 0, queued: 1 }));
  const xy390 = await page.locator('.rm-xy-wrap').boundingBox();
  await ptr(page, '.rm-xy-wrap', 'pointerdown', {
    pointerId: 1,
    clientX: xy390.x + xy390.width * 0.72,
    clientY: xy390.y + xy390.height * 0.28,
  });
  await page.screenshot({ path: path.join(artDir, 'phone-390x844-active.png') });
  await ptr(page, 'window', 'pointerup', { pointerId: 1, clientX: xy390.x + xy390.width * 0.72, clientY: xy390.y + xy390.height * 0.28 });

  // 2) 390x844 disconnected lockout
  await page.evaluate(() => remoteHarness.update({ connected: false, playing: false, mode: 'loop' }));
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(artDir, 'phone-390x844-disconnected.png') });

  // 3) 844x390 landscape phone holding Fill + sweeping Shape
  await page.setViewportSize({ width: 844, height: 390 });
  await openPanel(page, remoteURL);
  await page.evaluate(() => remoteHarness.update({ connected: true, playing: true, mode: 'loop', bpm: 112, current: 1, queued: 2 }));
  await page.waitForTimeout(180);
  const f844 = await page.locator('.rm-fill').boundingBox();
  const x844 = await page.locator('.rm-xy-wrap').boundingBox();
  await ptr(page, '.rm-fill', 'pointerdown', { pointerId: 1, clientX: f844.x + f844.width / 2, clientY: f844.y + f844.height / 2 });
  await ptr(page, '.rm-xy-wrap', 'pointerdown', { pointerId: 2, clientX: x844.x + x844.width * 0.65, clientY: x844.y + x844.height * 0.3 });
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(artDir, 'phone-844x390-two-thumb.png') });
  await ptr(page, 'window', 'pointerup', { pointerId: 1, clientX: f844.x + f844.width / 2, clientY: f844.y + f844.height / 2 });
  await ptr(page, 'window', 'pointermove', { pointerId: 2, clientX: x844.x + x844.width * 0.85, clientY: x844.y + x844.height * 0.15 });
  await ptr(page, 'window', 'pointerup', { pointerId: 2, clientX: x844.x + x844.width * 0.85, clientY: x844.y + x844.height * 0.15 });
  traces.twoThumbFillAndShape = await page.evaluate(() => remoteHarness.getTrace());

  // 4) 320x568 wide font stress
  await page.setViewportSize({ width: 320, height: 568 });
  await openPanel(page, remoteURL);
  await page.evaluate(() => remoteHarness.update({ connected: true, playing: true, mode: 'loop', bpm: 100, current: 0, queued: 3 }));
  await page.addStyleTag({ content: `.p2s-remote{font-family:Verdana,Geneva,sans-serif!important;font-size:16px!important;letter-spacing:.05em!important}` });
  await page.screenshot({ path: path.join(artDir, 'phone-320x568-widefont.png') });

  // 5) 1024x768 iPad full harness with fake host bar + event trace pane
  await page.setViewportSize({ width: 1024, height: 768 });
  await openPanel(page, remoteURL, 'panelOnly=0');
  await page.locator('.rm-cue[data-pattern="2"]').click();
  const x1024 = await page.locator('.rm-xy-wrap').boundingBox();
  await ptr(page, '.rm-xy-wrap', 'pointerdown', { pointerId: 5, clientX: x1024.x + x1024.width * 0.35, clientY: x1024.y + x1024.height * 0.35 });
  await page.screenshot({ path: path.join(artDir, 'ipad-1024x768-harness.png') });
  await ptr(page, 'window', 'pointerup', { pointerId: 5, clientX: x1024.x + x1024.width * 0.35, clientY: x1024.y + x1024.height * 0.35 });
  traces.ipadCueAndShape = await page.evaluate(() => remoteHarness.getTrace());

  await writeFile(path.join(artDir, 'event-traces.json'), JSON.stringify(traces, null, 2) + '\n');
});

test('Relative XY mode avoids position jump on touch and drags smoothly from last position', async ({ page, remoteURL }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openPanel(page, remoteURL);
  await page.evaluate(() => remoteHarness.update({ connected: true, playing: true, mode: 'loop', bpm: 110, current: 0 }));

  // Switch to Groove to test Whole mix XY
  await page.locator('.rm-mode-btn[data-mode="groove"]').click();
  const modeBtn = page.locator('.rm-right .rm-xy-mode');
  await expect(modeBtn).toHaveText('Abs');
  await expect(modeBtn).toHaveAttribute('aria-pressed', 'false');

  // Toggle to Relative
  await modeBtn.click();
  await expect(modeBtn).toHaveText('Rel');
  await expect(modeBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.rm-xy-wrap')).toHaveClass(/is-rel/);

  const box = await page.locator('.rm-xy-wrap').boundingBox();
  await page.evaluate(() => remoteHarness.clearTrace());

  // Touch down near top-left corner (10%, 10%): in Relative mode it must NOT jump away from initial 0.5, 0.5
  await ptr(page, '.rm-xy-wrap', 'pointerdown', {
    pointerId: 31,
    clientX: box.x + box.width * 0.1,
    clientY: box.y + box.height * 0.1,
  });
  // Drag right by +20% width and down by +10% height -> x: 0.7, y: 0.4
  await ptr(page, 'window', 'pointermove', {
    pointerId: 31,
    clientX: box.x + box.width * 0.3,
    clientY: box.y + box.height * 0.2,
  });
  await ptr(page, 'window', 'pointerup', {
    pointerId: 31,
    clientX: box.x + box.width * 0.3,
    clientY: box.y + box.height * 0.2,
  });

  const trace = await page.evaluate(() => remoteHarness.getTrace());
  const mixes = trace.filter(e => e.type === 'mix' && e.down);
  expect(mixes.length).toBeGreaterThanOrEqual(2);
  expect(mixes[0].x).toBeCloseTo(0.5, 2);
  expect(mixes[0].y).toBeCloseTo(0.5, 2);
  expect(mixes[1].x).toBeCloseTo(0.7, 2);
  expect(mixes[1].y).toBeCloseTo(0.4, 2);

  // Preference stays synced on Lead Synth XY
  await page.locator('.rm-mode-btn[data-mode="lead"]').click();
  await expect(page.locator('.rm-lead-synth-card .rm-xy-mode')).toHaveText('Rel');
  await expect(page.locator('.rm-lead-synth-card .rm-xy-mode')).toHaveAttribute('aria-pressed', 'true');
});
