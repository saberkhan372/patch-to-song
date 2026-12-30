import { test, expect } from './app-fixture.mjs';

test.use({
  viewport: { width: 1440, height: 900 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
});

test('junction shows the playing, queued, and editing patterns without moving the grid', async ({ page }) => {
  const strip = page.locator('#right > #edit + #patJunction');
  const grid = page.locator('#grid');
  const warning = page.locator('#patWarn');
  await expect(strip).toBeVisible();
  await expect(strip.locator('button, [tabindex="0"]')).toHaveCount(0);
  const a = strip.locator('[data-pat="0"]');
  const b = strip.locator('[data-pat="1"]');
  const c = strip.locator('[data-pat="2"]');
  await expect(a).toBeVisible();
  await expect(b).toBeVisible();
  await expect(c).toBeVisible();

  await page.locator('#bpm').press('Home');
  await page.locator('#play').click();
  const svg = strip.locator('svg');
  await expect(svg).toHaveAttribute('data-playing', 'true');
  await expect(strip).toContainText(/play a/i);
  await expect(warning).toBeHidden();
  const gridY = (await grid.boundingBox()).y;
  await b.click();
  await expect(svg).toHaveAttribute('data-queued', 'B');
  await expect(strip).toContainText(/next/i);
  await c.click({ modifiers: ['Shift'] });

  await expect(warning).toContainText('Hearing A');
  await expect(svg).toHaveAttribute('data-playing', 'true');
  await expect(svg).toHaveAttribute('data-current', 'A');
  await expect(svg).toHaveAttribute('data-queued', 'B');
  await expect(svg).toHaveAttribute('data-editing', 'C');
  await expect(strip).toContainText(/next/i);
  await expect(strip).toContainText(/edit c/i);
  expect(await page.evaluate(() => {
    const { playPat, queued, editPat, editLock } = app.ui;
    return { playPat, queued, editPat, editLock };
  })).toEqual({ playPat: 0, queued: 1, editPat: 2, editLock: true });
  expect((await grid.boundingBox()).y).toBe(gridY);
  await warning.getByRole('button', { name: 'Follow A' }).click();
  await expect(warning).toBeHidden();
  expect((await grid.boundingBox()).y).toBe(gridY);
});

test('title holds trace upstream and downstream, mirror to Stage, and preserve the patch and Undo', async ({ page, context, appURL }) => {
  const stage = await context.newPage();
  await stage.goto(appURL + 'stage.html');
  await expect(stage.locator('.st-pill.wait')).toHaveText('Connected · Stopped');
  await stage.evaluate(() => {
    window.traceChannel = new BroadcastChannel('patch-to-song-stage');
    window.traceChannel.onmessage = e => {
      if (e.data?.type === 'stage-state') window.mirroredTrace = e.data.state.trace;
    };
  });
  await page.bringToFront();

  const mods = page.locator('#mods');
  const bay = page.locator('#patchBay span');
  const stageTrace = stage.locator('.st-synth-tags').getByText(/^Tracing /);
  const stageOsc = stage.locator('.st-network [data-module="osc"]');
  const stageLfo = stage.locator('.st-network [data-module="lfo"]');
  const readPatch = () => page.evaluate(() => app.S.patch);
  const initial = await readPatch();
  await expect(page.locator('#undo')).toBeDisabled();

  await page.locator('#m-osc h3').hover({ position: { x: 12, y: 6 } });
  await page.mouse.down();
  await expect(mods).toHaveClass(/\btracing\b/);
  for (const id of ['osc', 'seq', 'filter', 'amp', 'out']) {
    await expect(page.locator('#m-' + id)).toHaveClass(/\btrace-on\b/);
  }
  await expect(page.locator('#m-lfo')).toHaveClass(/\btrace-dim\b/);
  await expect(bay).toHaveText(/^TRACE · /);
  await expect(page.locator('#say')).toHaveText(/^Tracing /);
  await expect(page.locator('#wires .cord-main[data-c="osc.out>filter.in"]')).toHaveClass(/\btrace-on\b/);
  await expect(page.locator('#wires .cord-main[data-c="env.out>amp.mod"]')).toHaveCSS('opacity', '0.14');
  await expect(stageTrace).toBeVisible();
  await expect(stageOsc).toHaveClass(/\bis-traced\b/);
  await expect(stageLfo).toHaveClass(/\bis-receded\b/);
  await expect.poll(() => stage.evaluate(() => window.mirroredTrace)).toMatchObject({
    root: 'osc',
    modules: expect.arrayContaining(['osc', 'seq', 'filter']),
    cables: expect.arrayContaining(['seq.pitch>osc.pitch', 'osc.out>filter.in']),
    summary: expect.any(String),
  });
  await page.mouse.up();
  await expect(mods).not.toHaveClass(/\btracing\b/);
  await expect(bay).toHaveText('Patch bay');
  await expect(stageTrace).toHaveCount(0);
  await expect(stageOsc).not.toHaveClass(/\bis-traced\b/);
  await expect(stageLfo).not.toHaveClass(/\bis-receded\b/);
  await expect.poll(() => stage.evaluate(() => window.mirroredTrace)).toBeNull();

  await page.locator('#m-env h3').hover({ position: { x: 12, y: 6 } });
  await page.mouse.down();
  await expect(page.locator('#m-env')).toHaveClass(/\btrace-on\b/);
  await expect(page.locator('#m-seq')).toHaveClass(/\btrace-on\b/);
  await expect(page.locator('#m-amp')).toHaveClass(/\btrace-on\b/);
  await expect(page.locator('#m-osc')).toHaveClass(/\btrace-dim\b/);
  await expect.poll(() => stage.evaluate(() => window.mirroredTrace?.root)).toBe('env');
  await page.keyboard.press('Escape');
  await expect(mods).not.toHaveClass(/\btracing\b/);
  await expect(bay).toHaveText('Patch bay');
  await expect(stageTrace).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(() => stage.evaluate(() => window.mirroredTrace)).toBeNull();
  expect(await readPatch()).toEqual(initial);
  await expect(page.locator('#undo')).toBeDisabled();
  await expect(page.locator('#redo')).toBeDisabled();
  expect(await stage.pageErrors()).toEqual([]);
  await stage.evaluate(() => window.traceChannel?.close());
  await stage.close();
});

test('trace still works when the diagram module cannot load', async ({ page, appURL }) => {
  await page.route('**/track-diagram.mjs', route => route.abort());
  await page.goto(appURL);
  await page.waitForFunction(() => window.app?.ui.ready);

  await expect(page.locator('#patJunction')).toBeHidden();
  const mods = page.locator('#mods');
  await page.locator('#seqMode').dispatchEvent('pointerdown', { pointerId: 1, shiftKey: true });
  await expect(mods).not.toHaveClass(/\btracing\b/);
  const immediate = await page.locator('#m-env h3').evaluate(title => {
    title.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, shiftKey: true }));
    return document.querySelector('#mods').classList.contains('tracing');
  });
  expect(immediate).toBe(true);
  await expect(page.locator('#m-seq')).toHaveClass(/\btrace-on\b/);
  await expect(page.locator('#m-amp')).toHaveClass(/\btrace-on\b/);
  await expect(page.locator('#m-lfo')).toHaveClass(/\btrace-dim\b/);
  await page.locator('#m-env h3').dispatchEvent('pointercancel', { pointerId: 1 });
  await expect(mods).not.toHaveClass(/\btracing\b/);
  await page.evaluate(() => app.traceModule('osc'));
  await page.locator('#tSong').click();
  await expect(mods).not.toHaveClass(/\btracing\b/);
});
