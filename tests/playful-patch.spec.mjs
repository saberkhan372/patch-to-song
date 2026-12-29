import { test as base, expect, loadApp } from './app-fixture.mjs';

// Record every patch sent to the audio engine so we verify real sound routing, not just visuals.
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

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH } });

const saved = (p) => p.evaluate(() => JSON.stringify(app.S.patch));
const heardHas = (p, c) => expect.poll(() => p.evaluate((x) => window.heardPatch?.cables.includes(x), c));

async function selectCable(p, c) {
  const hit = p.locator(`#wires .hit[data-c="${c}"]`);
  await expect(hit).toHaveCount(1);
  await hit.focus();
  await hit.press('Enter');
  await expect(p.locator('#cablePop')).toBeVisible();
}

test.describe('Cable A/B (Hold mute)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('holding Hold mute temporarily bypasses only that cable without touching S.patch or Undo', async ({ page: p }) => {
    const target = 'osc.out>filter.in';
    const before = await saved(p);
    await selectCable(p, target);
    await expect(p.locator('#wildBtn')).toBeHidden();

    const muteBtn = p.locator('#cablePop .mute-btn');
    await expect(muteBtn).toBeVisible();
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');

    const box = await muteBtn.boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();

    await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(p.locator(`#wires .cord-main[data-c="${target}"]`)).toHaveClass(/\bmuted\b/);
    await heardHas(p, target).toBe(false);
    expect(await saved(p)).toBe(before);
    expect(await p.locator('#undo').isDisabled()).toBe(true);

    await p.mouse.up();
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(p.locator(`#wires .cord-main[data-c="${target}"]`)).not.toHaveClass(/\bmuted\b/);
    await heardHas(p, target).toBe(true);
    expect(await saved(p)).toBe(before);
    expect(await p.locator('#undo').isDisabled()).toBe(true);

    await p.click('#cablePop .xbtn');
    await expect(p.locator('#cablePop')).toBeHidden();
    await expect(p.locator('#wildBtn')).toBeVisible();
    expect(await p.pageErrors()).toEqual([]);
  });

  test('keyboard Space hold mutes and window blur releases cleanly', async ({ page: p }) => {
    const target = 'seq.pitch>osc.pitch';
    await selectCable(p, target);
    const muteBtn = p.locator('#cablePop .mute-btn');
    await muteBtn.focus();
    await p.keyboard.down('Space');
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');
    await heardHas(p, target).toBe(false);

    await p.evaluate(() => dispatchEvent(new Event('blur')));
    await p.keyboard.up('Space');
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');
    await heardHas(p, target).toBe(true);
    expect(await p.pageErrors()).toEqual([]);
  });
});

test.describe('Try a cable (Wild Cable preview)', () => {
  test.use({ viewport: { width: 1728, height: 1000 } });

  test('preview, cycle with Another, and Pull out or Escape leave S.patch and Undo untouched', async ({ page: p }) => {
    const before = await saved(p);
    const beforeCables = JSON.parse(before).cables;

    await expect(p.locator('#wildBtn')).toBeVisible();
    await p.click('#wildBtn');
    await expect(p.locator('#wildPop')).toBeVisible();
    await expect(p.locator('#wildBtn')).toBeHidden();
    await expect(p.locator('#wires .wild')).toHaveCount(1);

    const firstLabel = await p.locator('#wildPop span').textContent();
    expect(firstLabel).toContain('→');
    await expect.poll(() => p.evaluate(() => window.heardPatch?.cables?.length || 0)).toBeGreaterThan(beforeCables.length);
    const firstHeard = await p.evaluate(() => window.heardPatch?.cables || []);
    const added1 = firstHeard.filter((c) => !beforeCables.includes(c));
    expect(added1).toHaveLength(1);
    expect(await saved(p)).toBe(before);
    expect(await p.locator('#undo').isDisabled()).toBe(true);

    // Cycle with Another
    await p.locator('#wildPop').getByRole('button', { name: 'Another' }).click();
    await expect(p.locator('#wires .wild')).toHaveCount(1);
    const secondLabel = await p.locator('#wildPop span').textContent();
    expect(secondLabel).not.toBe(firstLabel);
    const secondHeard = await p.evaluate(() => window.heardPatch?.cables || []);
    const added2 = secondHeard.filter((c) => !beforeCables.includes(c));
    expect(added2).toHaveLength(1);
    expect(added2[0]).not.toBe(added1[0]);
    expect(await saved(p)).toBe(before);
    expect(await p.locator('#undo').isDisabled()).toBe(true);

    // Pull out restores original cables
    await p.locator('#wildPop').getByRole('button', { name: 'Pull out' }).click();
    await expect(p.locator('#wildPop')).toBeHidden();
    await expect(p.locator('#wildBtn')).toBeVisible();
    await expect(p.locator('#wires .wild')).toHaveCount(0);
    await expect.poll(() => p.evaluate(() => window.heardPatch?.cables)).toEqual(beforeCables);
    expect(await saved(p)).toBe(before);
    expect(await p.locator('#undo').isDisabled()).toBe(true);

    // Escape also pulls out
    await p.click('#wildBtn');
    await expect(p.locator('#wildPop')).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(p.locator('#wildPop')).toBeHidden();
    await expect(p.locator('#wires .wild')).toHaveCount(0);
    await expect.poll(() => p.evaluate(() => window.heardPatch?.cables)).toEqual(beforeCables);
    expect(await p.pageErrors()).toEqual([]);
  });

  test('Keep commits the trial cable and any depth nudge as one Undo step', async ({ page: p }) => {
    const before = await saved(p);
    const beforeCables = JSON.parse(before).cables;

    await p.click('#wildBtn');
    await expect(p.locator('#wildPop')).toBeVisible();
    await expect.poll(() => p.evaluate(() => window.heardPatch?.cables?.length || 0)).toBeGreaterThan(beforeCables.length);
    const trialCable = await p.evaluate((orig) => window.heardPatch.cables.find((c) => !orig.includes(c)), beforeCables);
    expect(trialCable).toBeTruthy();

    await p.locator('#wildPop').getByRole('button', { name: 'Keep' }).click();
    await expect(p.locator('#wildPop')).toBeHidden();
    await expect(p.locator('#wildBtn')).toBeVisible();
    await expect(p.locator('#wires .wild')).toHaveCount(0);

    const afterKeep = JSON.parse(await saved(p));
    expect(afterKeep.cables).toContain(trialCable);
    expect(await p.locator('#undo').isEnabled()).toBe(true);

    // Undo cleanly removes the kept cable in one step
    await p.click('#undo');
    expect(JSON.parse(await saved(p)).cables).toEqual(beforeCables);
    expect(await p.pageErrors()).toEqual([]);
  });

  test('selecting an existing cable or switching views cleanly pulls out a trial cable', async ({ page: p }) => {
    const beforeCables = await p.evaluate(() => [...app.S.patch.cables]);

    await p.click('#wildBtn');
    await expect(p.locator('#wildPop')).toBeVisible();

    // Selecting an existing cable must close wildPop and restore engine cables
    await selectCable(p, 'osc.out>filter.in');
    await expect(p.locator('#wildPop')).toBeHidden();
    await expect(p.locator('#cablePop')).toBeVisible();
    await expect(p.locator('#wires .wild')).toHaveCount(0);
    await expect.poll(() => p.evaluate(() => window.heardPatch?.cables)).toEqual(beforeCables);

    await p.click('#cablePop .xbtn');
    await p.click('#wildBtn');
    await expect(p.locator('#wildPop')).toBeVisible();

    // Switching to Song view clears trial cable
    await p.click('#tSong');
    await expect(p.locator('#wildPop')).toBeHidden();
    await expect.poll(() => p.evaluate(() => window.heardPatch?.cables)).toEqual(beforeCables);
    expect(await p.pageErrors()).toEqual([]);
  });
});
