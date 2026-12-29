import { test as base, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const artDir = path.join(rootDir, 'artifacts', 'pairing');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const test = base.extend({
  pairURL: [
    async ({}, use) => {
      const server = createServer(async (req, res) => {
        try {
          const pathname = new URL(req.url, 'http://localhost').pathname;
          const clean = pathname === '/' ? '/pairing-test.html' : pathname;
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
        await use(`http://127.0.0.1:${server.address().port}/pairing-test.html`);
      } finally {
        server.close();
      }
    },
    { scope: 'worker' },
  ],
});

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  viewport: { width: 1280, height: 800 },
  hasTouch: true,
});

async function openHarness(page, pairURL, query = 'panelOnly=1&role=host&phase=idle') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${pairURL}?${query}`);
  await page.waitForFunction(() => !!window.pairHarness);
  return errors;
}

test('host explains Wi-Fi/unencrypted controls before start, draws 4-module quiet-zone QR, confirms digits, and keeps Play uncovered', async ({ page, pairURL }) => {
  const errors = await openHarness(page, pairURL, 'panelOnly=1&role=host&phase=idle');

  // 1) Idle: explains trusted private Wi-Fi & unencrypted controls before start
  const panel = page.locator('.p2s-pair');
  await expect(panel).toContainText(/trusted private Wi-Fi/i);
  await expect(panel).toContainText(/unencrypted/i);
  await page.getByRole('button', { name: 'Show QR code' }).click();
  expect(await page.evaluate(() => pairHarness.getActions())).toEqual(['start']);

  // 2) Opening: waiting, never looks connected
  await page.evaluate(() => { pairHarness.clearActions(); pairHarness.update({ phase: 'opening' }); });
  await expect(panel).toHaveAttribute('data-phase', 'opening');
  await expect(panel.locator('.pp-badge')).not.toHaveText(/^Connected$/i);

  // 3) Invite: QR canvas has 4 white quiet-zone modules on all four sides + countdown
  await page.evaluate(() => pairHarness.update({ phase: 'invite', rows: pairHarness.SAMPLE_ROWS, secondsLeft: 54 }));
  await expect(panel.locator('.pp-qr')).toBeVisible();
  await expect(panel).toContainText('54s left');

  const qrCheck = await page.evaluate(() => {
    const c = document.querySelector('.pp-qr');
    const ctx = c.getContext('2d');
    const n = Number(c.dataset.modules);
    const q = Number(c.dataset.quietZone);
    const scale = c.width / (n + q * 2);
    const img = ctx.getImageData(0, 0, c.width, c.height).data;
    const isWhite = (x, y) => {
      const i = (y * c.width + x) * 4;
      return img[i] === 255 && img[i + 1] === 255 && img[i + 2] === 255;
    };
    const isBlack = (x, y) => {
      const i = (y * c.width + x) * 4;
      return img[i] === 0 && img[i + 1] === 0 && img[i + 2] === 0;
    };
    const marginPx = q * scale;
    let marginAllWhite = true;
    for (let y = 0; y < c.height && marginAllWhite; y++) {
      for (let x = 0; x < c.width; x++) {
        const inBorder = x < marginPx || x >= c.width - marginPx || y < marginPx || y >= c.height - marginPx;
        if (inBorder && !isWhite(x, y)) { marginAllWhite = false; break; }
      }
    }
    // Top-left finder corner (module 0,0) must be black inside the quiet zone
    const cornerBlack = isBlack(marginPx + Math.floor(scale / 2), marginPx + Math.floor(scale / 2));
    return { n, q, scale, width: c.width, height: c.height, marginAllWhite, cornerBlack };
  });
  expect(qrCheck.q).toBe(4);
  expect(qrCheck.marginAllWhite).toBe(true);
  expect(qrCheck.cornerBlack).toBe(true);

  // 4) Confirm: QR is cleared & replaced by matching 6 digits, explicit Approve required, never fake connected
  await page.evaluate(() => pairHarness.update({ phase: 'confirm', code: '482913', secondsLeft: 32 }));
  await expect(panel.locator('.pp-qr')).toBeHidden();
  expect(await page.evaluate(() => document.querySelector('.pp-qr').width)).toBe(0);
  await expect(panel.locator('.pp-code')).toBeVisible();
  await expect(panel.locator('.pp-code')).toHaveText('482 913');
  await expect(panel.locator('.pp-badge')).toHaveText(/Awaiting approval/i);
  await page.getByRole('button', { name: 'Approve 482 913' }).click();
  expect(await page.evaluate(() => pairHarness.getActions())).toEqual(['approve']);
  // Still awaiting host confirmation — must NOT self-flip to connected!
  await expect(panel).toHaveAttribute('data-phase', 'confirm');

  // 5) Connected: stale 6-digit code removed, Disconnect visible, and Play button uncovered & clickable
  await page.evaluate(() => { pairHarness.clearActions(); pairHarness.update({ phase: 'connected' }); });
  await expect(panel).toHaveAttribute('data-phase', 'connected');
  await expect(panel.locator('.pp-code')).toBeHidden();
  expect(await page.evaluate(() => document.querySelector('.pp-code').textContent)).toBe('');
  await expect(page.getByRole('button', { name: 'Disconnect phone' })).toBeVisible();

  const playCheck = await page.evaluate(() => {
    const play = document.getElementById('mockPlay');
    const disc = document.querySelector('.pp-btn.is-danger');
    const pr = play.getBoundingClientRect();
    const dr = disc.getBoundingClientRect();
    const hit = document.elementFromPoint(pr.left + pr.width / 2, pr.top + pr.height / 2);
    const overlaps = pr.left < dr.right && dr.left < pr.right && pr.top < dr.bottom && dr.top < pr.bottom;
    return { hitPlay: hit === play, overlaps, discHeight: Math.round(dr.height) };
  });
  expect(playCheck.hitPlay).toBe(true);
  expect(playCheck.overlaps).toBe(false);

  await page.getByRole('button', { name: 'Disconnect phone' }).click();
  expect(await page.evaluate(() => pairHarness.getActions())).toEqual(['disconnect']);
  expect(errors).toEqual([]);
});

test('phone shows matching digits, hands full screen to mountRemote on connect, and removes stale code on recovery', async ({ page, pairURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await openHarness(page, pairURL, 'panelOnly=1&role=phone&phase=opening');

  const panel = page.locator('.p2s-pair');
  await expect(panel).toHaveAttribute('data-phase', 'opening');
  await expect(panel).toContainText(/Connecting to Mac/i);
  await expect(panel.locator('.pp-badge')).not.toHaveText(/^Connected$/i);

  // Confirm: shows 6 matching digits and waits for Mac approval
  await page.evaluate(() => pairHarness.update({ phase: 'confirm', code: '739205', secondsLeft: 45 }));
  await expect(panel.locator('.pp-code')).toHaveText('739 205');
  await expect(panel).toContainText(/Waiting for Mac approval/i);
  await expect(page.locator('#remoteSlot')).toBeHidden();

  // Connected: pairing panel hides, stale code purged, mountRemote owns the entire viewport
  await page.evaluate(() => pairHarness.update({ phase: 'connected' }));
  await expect(panel).toBeHidden();
  expect(await page.evaluate(() => document.querySelector('.pp-code').textContent)).toBe('');
  const remoteBox = await page.locator('#remoteSlot .p2s-remote').boundingBox();
  expect(remoteBox.width).toBeGreaterThanOrEqual(389);
  expect(remoteBox.height).toBeGreaterThanOrEqual(843);

  // Existing mountRemote panel works interactively
  await page.locator('.rm-cue[data-pattern="1"]').click();
  expect(await page.evaluate(() => pairHarness.getRemoteEvents())).toEqual([{ type: 'cue', pattern: 1 }]);

  // Lost connection: mountRemote unmounts, recovery screen requires a fresh QR scan with no stale code
  await page.evaluate(() => pairHarness.update({ phase: 'disconnected', reason: 'backgrounded' }));
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(/fresh QR code/i);
  await expect(panel).not.toContainText('739 205');
  await page.getByRole('button', { name: 'Ready for new scan' }).click();
  expect(await page.evaluate(() => pairHarness.getActions())).toEqual(['retry']);
  expect(errors).toEqual([]);
});

test('all recovery reasons (wrong code, blocked network, host busy, backgrounded, cancelled, expired) render clearly without auto-reconnect', async ({ page, pairURL }) => {
  const errors = await openHarness(page, pairURL, 'panelOnly=1&role=phone&phase=confirm');
  await page.evaluate(() => pairHarness.update({ phase: 'confirm', code: '112233' }));

  const cases = [
    ['error', 'wrong-code', /Codes did not match/i],
    ['error', 'blocked-network', /Network blocked/i],
    ['error', 'host-busy', /host is busy/i],
    ['disconnected', 'backgrounded', /switched away/i],
    ['disconnected', 'cancelled', /Pairing cancelled/i],
    ['expired', '', /Invitation expired/i],
  ];

  for (const [phase, reason, pattern] of cases) {
    await page.evaluate(([p, r]) => pairHarness.update({ phase: p, reason: r || undefined }), [phase, reason]);
    const text = await page.locator('.p2s-pair').textContent();
    expect(text, `${phase}/${reason}`).toMatch(pattern);
    expect(text, `${phase}/${reason} fresh scan`).toMatch(/fresh QR/i);
    expect(text, `${phase}/${reason} stale code removed`).not.toContain('112 233');
    expect(text, `${phase}/${reason} stale digits removed`).not.toContain('112233');
  }
  expect(errors).toEqual([]);
});

test('keyboard navigation, Escape cancel, focus restoration, and clean teardown', async ({ page, pairURL }) => {
  const errors = await openHarness(page, pairURL, 'panelOnly=1&role=host&phase=idle');

  // Focus external trigger button before entering active pairing
  await page.focus('#mockPairTrigger');
  await page.keyboard.press('Enter'); // enters invite
  await expect(page.locator('.p2s-pair')).toHaveAttribute('data-phase', 'invite');

  // Focus Cancel button inside panel, press Escape -> emits cancel
  const cancelBtn = page.locator('.p2s-pair').getByRole('button', { name: 'Cancel' });
  await cancelBtn.focus();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => pairHarness.getActions())).toEqual(['cancel']);

  // Returning to idle restores focus back to #mockPairTrigger
  await page.evaluate(() => pairHarness.update({ phase: 'idle' }));
  await expect(page.locator('#mockPairTrigger')).toBeFocused();

  // Enter confirm, focus Cancel, then destroy() -> restores focus, clears DOM & style, detaches listeners
  await page.focus('#mockPairTrigger');
  await page.evaluate(() => pairHarness.update({ phase: 'confirm', code: '654321' }));
  await page.locator('.p2s-pair').getByRole('button', { name: 'Cancel' }).focus();
  await page.evaluate(() => { pairHarness.clearActions(); pairHarness.destroy(); });

  expect(await page.locator('.p2s-pair').count()).toBe(0);
  expect(await page.evaluate(() => !!document.getElementById('p2s-pairing-panel-styles'))).toBe(false);
  await expect(page.locator('#mockPairTrigger')).toBeFocused();

  // Post-destroy Escape / update / destroy are safe no-ops
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    pairHarness.update({ phase: 'invite', rows: pairHarness.SAMPLE_ROWS });
    pairHarness.destroy();
  });
  expect(await page.evaluate(() => pairHarness.getActions())).toEqual([]);
  expect(errors).toEqual([]);
});

const LAYOUTS = [
  ['phone', 'confirm', 320, 568, false],
  ['phone', 'confirm', 390, 844, false],
  ['phone', 'confirm', 667, 375, false],
  ['phone', 'confirm', 844, 390, false],
  ['phone', 'confirm', 768, 1024, false],
  ['host', 'invite', 1024, 768, false],
  ['host', 'invite', 1280, 800, false],
  ['host', 'connected', 1280, 800, false],
  ['phone', 'confirm', 320, 568, true],
  ['phone', 'disconnected', 667, 375, true],
  ['host', 'confirm', 768, 1024, true],
  ['host', 'invite', 1280, 800, true],
];

for (const [role, phase, width, height, largeText] of LAYOUTS) {
  test(`layout fits cleanly (${role}/${phase}) at ${width}×${height}${largeText ? ' (large text)' : ''}`, async ({ page, pairURL }) => {
    await page.setViewportSize({ width, height });
    const q = `panelOnly=1&role=${role}&phase=${phase}${phase === 'disconnected' ? '&reason=blocked-network' : ''}`;
    const errors = await openHarness(page, pairURL, q);
    if (largeText) {
      await page.addStyleTag({ content: `html{font-size:135%!important}.p2s-pair{font-size:18px!important}` });
    }
    const audit = await page.evaluate(() => {
      const panel = document.querySelector('.p2s-pair');
      const btns = [...panel.querySelectorAll('button:not([hidden])')];
      const rects = btns.map((b) => {
        const r = b.getBoundingClientRect();
        return { text: b.textContent.trim(), w: r.width, h: r.height, r };
      });
      let overlaps = 0;
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i].r, b = rects[j].r;
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
        }
      }
      const play = document.getElementById('mockPlay');
      const playVisible = play && play.offsetWidth > 0;
      const playCovered = playVisible
        ? (() => {
            const pr = play.getBoundingClientRect();
            const hit = document.elementFromPoint(pr.left + pr.width / 2, pr.top + pr.height / 2);
            return hit !== play;
          })()
        : false;
      return {
        scrollX: document.documentElement.scrollWidth - innerWidth,
        minBtnH: rects.length ? Math.min(...rects.map((x) => x.h)) : 44,
        overlaps,
        playCovered,
      };
    });
    expect(audit.scrollX).toBeLessThanOrEqual(1);
    expect(audit.overlaps).toBe(0);
    expect(audit.minBtnH).toBeGreaterThanOrEqual(36);
    expect(audit.playCovered).toBe(false);
    expect(errors).toEqual([]);
  });
}

test('capture pairing & recovery visual artifacts', async ({ page, pairURL }) => {
  test.skip(process.env.CAPTURE_ARTIFACTS !== '1', 'Set CAPTURE_ARTIFACTS=1 to capture screenshots');
  await mkdir(artDir, { recursive: true });

  await page.setViewportSize({ width: 1280, height: 800 });
  await openHarness(page, pairURL, 'panelOnly=1&role=host&phase=invite');
  await page.screenshot({ path: path.join(artDir, 'host-1280x800-invite.png') });

  await page.evaluate(() => pairHarness.update({ phase: 'confirm', code: '482913', secondsLeft: 38 }));
  await page.screenshot({ path: path.join(artDir, 'host-1280x800-confirm.png') });

  await page.evaluate(() => pairHarness.update({ phase: 'connected' }));
  await page.screenshot({ path: path.join(artDir, 'host-1280x800-connected.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await openHarness(page, pairURL, 'panelOnly=1&role=phone&phase=confirm');
  await page.screenshot({ path: path.join(artDir, 'phone-390x844-confirm.png') });

  await page.evaluate(() => pairHarness.update({ phase: 'error', reason: 'blocked-network' }));
  await page.screenshot({ path: path.join(artDir, 'phone-390x844-blocked.png') });

  await page.setViewportSize({ width: 320, height: 568 });
  await openHarness(page, pairURL, 'panelOnly=1&role=phone&phase=confirm');
  await page.addStyleTag({ content: `html{font-size:135%!important}.p2s-pair{font-size:18px!important}` });
  await page.screenshot({ path: path.join(artDir, 'phone-320x568-confirm-largetext.png') });
});
