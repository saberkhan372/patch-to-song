import { test, expect, loadApp } from './app-fixture.mjs';
import { SongEngine } from '../engine.js';
import { readFile } from 'node:fs/promises';

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  viewport: { width: 1366, height: 768 },
});
test.describe.configure({ timeout: 90000 });
const sr = 44100;
const bar = sr * 2; // 120 BPM
// One-bar RMS reference at 61e6668. Allow minor floating-point differences across runtimes.
const reference = {
  'Rubber bass': 0.08974482,
  'Kick drum': 0.04079462,
  Snare: 0.01150063,
  'Hi-hat': 0.00467678,
  'Glass bell': 0.08235993,
  'Breathing pad': 0.11618259,
  'Dub echo': 0.03067794,
  Growl: 0.33264918,
  'Bare parts': 0.24830413,
  Echo: 0.06253808,
  Room: 0.06612292,
  Grit: 0.19827271,
};
const metrics = (label, values) => console.log('PCM ' + JSON.stringify({ label, ...values }));

function diff(a, b) {
  expect(a.length).toBe(b.length);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum / a.length);
}
function check(d, frames) {
  expect(d.length).toBe(frames);
  let sum = 0,
    peak = 0,
    invalid = 0,
    clipped = 0;
  for (const x of d) {
    if (!Number.isFinite(x)) invalid++;
    if (Math.abs(x) >= 1) clipped++;
    peak = Math.max(peak, Math.abs(x));
    sum += x * x;
  }
  expect({ invalid, clipped }).toEqual({ invalid: 0, clipped: 0 });
  const rms = Math.sqrt(sum / d.length);
  expect(rms).toBeGreaterThan(0.0001);
  return { frames, peak, rms };
}

// Render the actual UI-selected patch in 128-frame worklet quanta, with no backing drums.
function render(patch, groove) {
  const e = new SongEngine(sr);
  e.msg({ t: 'patch', patch });
  if (groove) e.msg({ t: 'sample', id: 'tick', sr, d: groove.tick });
  e.msg({
    t: 'set',
    v: {
      bpm: 120,
      patchOn: !groove,
      swing: groove?.swing ?? 0,
      pads: groove ? [{ sid: 'tick', start: 0, end: 1, gain: 0.5, semi: 0, rev: false }] : [],
      pats: [[groove ? 7 : 0]],
      acc: [[groove?.accent ? 2 : 0]],
    },
  });
  e.msg({ t: 'play', mode: 'loop' });
  const d = new Float32Array(bar);
  for (let i = 0; i < bar; i += 128) e.render(d.subarray(i, i + 128), Math.min(128, bar - i));
  expect(e.step).toBe(15);
  const tail = new Float32Array(2);
  e.render(tail, 2);
  expect(e.bar).toBe(1);
  return d;
}
const patchOf = (p) => p.evaluate(() => app.S.patch);
test('every preset and Space algorithm produces distinct finite PCM', async ({ page: p }) => {
  const groups = await p
    .locator('#preset optgroup')
    .evaluateAll((ogs) => ogs.map((g) => g.label));
  expect(groups).toEqual([
    'Bass',
    'Keys & Plucks',
    'Leads',
    'Lead Lab',
    'Pads & Textures',
    'Experimental',
    'Drums & Utility',
    'Drum Lab',
  ]);
  const names = await p
    .locator('#preset option')
    .evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean));
  expect(names).toEqual([
    'Rubber bass',
    'Acid 303',
    'Sub 808',
    'Wobble bass',
    'Growl',
    'Reed bass',
    'Plucked kalimba',
    'Tremolo keys',
    'Glass bell',
    'Tine keys',
    'Glass bell FM',
    'Dub echo',
    'Warm lead',
    'Hollow flute',
    'Slide whistle',
    'Whistling wind',
    'Chatty bird',
    'Wind-up toy',
    'Space cat',
    'Angry wasp',
    'Breathing pad',
    'Shimmer mist',
    'Tape drift',
    'Robot chatter',
    'Laser zap',
    'Radio storm',
    'Kick drum',
    'Snare',
    'Hi-hat',
    'Bare parts',
    'Ping the filter',
    'One noise, whole kit',
    'Rolling snare',
    'Jumping kick',
    'Dizzy hats',
    'Broken robot',
    'Metal shop',
    'Boom and sizzle',
  ]);
  const sounds = new Map();
  for (const name of names) {
    await p.selectOption('#preset', name);
    const patch = await patchOf(p);
    const d = render(patch);
    const repeat = diff(d, render(patch));
    const result = check(d, bar);
    if (reference[name] != null) expect(result.rms, name).toBeCloseTo(reference[name], 5);
    else {
      const short = await p.evaluate((n) => app.PRESET_META[n].family === 'Drum Lab', name); // short hits have gaps between them
      expect(result.rms, name + ' loudness floor').toBeGreaterThanOrEqual(short ? 0.04 : 0.06);
      expect(result.rms, name + ' loudness ceiling').toBeLessThanOrEqual(0.14);
      expect(result.peak, name + ' headroom').toBeLessThan(0.6);
    }
    metrics(name, { ...result, repeat });
    expect(repeat).toBe(0);
    for (const other of sounds.values()) expect(diff(d, other)).toBeGreaterThan(0.001);
    sounds.set(name, d);
  }
  await p.selectOption('#preset', 'Rubber bass');
  await p.click('#fxInsert');
  const wet = [];
  for (const [i, name] of ['Echo', 'Room', 'Grit'].entries()) {
    await p.locator('#m-fx').getByRole('button', { name, exact: true }).click();
    const patch = await patchOf(p);
    expect(patch.p.fxMode).toBe(i);
    expect(patch.cables).toContain('fx.out>out.in');
    const d = render(patch);
    const dryDiff = diff(sounds.get('Rubber bass'), d);
    const result = check(d, bar);
    expect(result.rms, name).toBeCloseTo(reference[name], 5);
    metrics(name, { ...result, dryDiff });
    expect(dryDiff).toBeGreaterThan(0.001);
    for (const prev of wet) expect(diff(prev, d)).toBeGreaterThan(0.001);
    wet.push(d);
  }
});

test('groove delays the odd sixteenth and accent changes only that hit', async ({ page: p }) => {
  const patch = await patchOf(p);
  const tick = Float32Array.from({ length: 256 }, (_, i) => Math.exp(-i / 32));
  const straight = render(patch, { tick, swing: 0 });
  const step = bar / 16;
  for (const swing of [0, 55, 100]) {
    const plain = render(patch, { tick, swing });
    const accented = render(patch, { tick, swing, accent: true });
    const onset = plain.findIndex((x, i) => i > 256 && x !== 0);
    expect(Math.abs(onset - step * (1 + swing / 300))).toBeLessThanOrEqual(1);
    // Fractional step lengths can cross the next integer frame by a rounding error.
    const even = plain.findIndex((x, i) => i > onset + 256 && x !== 0);
    expect(Math.abs(even - step * 2)).toBeLessThanOrEqual(1);
    const gain =
      check(accented.subarray(onset, onset + 256), 256).rms /
      check(plain.subarray(onset, onset + 256), 256).rms;
    expect(gain).toBeGreaterThan(1.3);
    expect(diff(plain.subarray(0, onset), accented.subarray(0, onset))).toBe(0);
    expect(diff(plain.subarray(onset + 256), accented.subarray(onset + 256))).toBe(0);
    metrics('Swing ' + swing, {
      ...check(plain, bar),
      accentRms: check(accented, bar).rms,
      onset,
      even,
      gain,
      swingDiff: diff(straight, plain),
      accentDiff: diff(plain, accented),
    });
  }
});

async function catchBar(p, i) {
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.bar >= 1);
  await p.click('#capture');
  await expect(p.locator('#pad' + i)).toHaveClass(/living/);
  await p.click('#play');
  await p.waitForFunction(() => !app.ui.snap.playing);
}
async function samples(p) {
  return p.evaluate(() =>
    app.S.pads.slice(3, 6).map((pad) => {
      const { sr, d } = app.smp[pad.sid];
      return { sr, sid: pad.sid, parents: pad.parents, pcm: Array.from(d) };
    }),
  );
}
test('Ripple changes the PCM of all three generations and Undo restores every sample', async ({
  page: p,
}) => {
  await p.press('#bpm', 'End');
  await catchBar(p, 3);
  for (const [i, source] of [
    [4, '→ LFO'],
    [5, '→ Osc'],
  ]) {
    await p.selectOption('#preset', 'Rubber bass');
    await p.locator('#edit').getByRole('button', { name: source, exact: true }).click();
    await catchBar(p, i);
  }
  const before = await samples(p);
  await p.click('#pad3');
  await p.locator('#edit').getByRole('button', { name: 'Open its patch' }).click();
  await p.press('#p-oscTune', 'PageUp');
  await p.getByRole('button', { name: 'Ripple (3 pads)' }).click();
  const after = await samples(p);
  await p.click('#undo');
  const restored = await samples(p);
  for (let i = 0; i < 3; i++) {
    const a = before[i],
      b = after[i];
    expect(b.sid).not.toBe(a.sid);
    expect(b.sr).toBe(a.sr);
    if (i) expect(b.parents).toEqual([after[i - 1].sid]);
    const frames = a.sr * 1.5;
    const delta = diff(a.pcm, b.pcm);
    const undo = diff(a.pcm, restored[i].pcm);
    metrics('Ripple ' + (i + 1), { ...check(b.pcm, frames), before: check(a.pcm, frames).rms, delta, undo });
    expect(delta).toBeGreaterThan(0.00001);
    expect(undo).toBe(0);
  }
});

async function exportWav(p) {
  const [file] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('#wav')]);
  const buf = await readFile(await file.path());
  expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
  expect(buf.toString('ascii', 8, 12)).toBe('WAVE');
  expect(buf.readUInt32LE(4)).toBe(buf.length - 8);
  expect(buf.readUInt16LE(20)).toBe(1);
  expect(buf.readUInt16LE(22)).toBe(1);
  expect(buf.readUInt32LE(24)).toBe(sr);
  expect(buf.readUInt16LE(34)).toBe(16);
  expect(buf.readUInt32LE(40)).toBe(buf.length - 44);
  const pcm = new Float64Array((buf.length - 44) / 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = buf.readInt16LE(44 + 2 * i) / 32767;
  // The WAV encoder converts NaN to integer zero. Also check the floating-point
  // mix before quantization and cross-check the quantized RMS.
  const referenceMix = await p.evaluate(() => {
    const { patch, pads, pats, acc, swing, bpm, song } = app.S;
    const e = new SongEngine(44100);
    e.msg({ t: 'patch', patch });
    for (const pad of pads) if (pad) e.msg({ t: 'sample', id: pad.sid, ...app.smp[pad.sid] });
    e.msg({ t: 'set', v: { bpm, pads, pats, acc, swing, song } });
    e.msg({ t: 'play', mode: 'song' });
    const block = new Float32Array(8192);
    let invalid = 0,
      clipped = 0,
      frames = 0,
      sum = 0;
    do {
      e.render(block, block.length);
      for (const x of block) {
        if (!Number.isFinite(x)) invalid++;
        if (Math.abs(x) >= 1) clipped++;
        sum += (Math.trunc(x * 32767) / 32767) ** 2;
      }
      frames += block.length;
    } while (e.playing && frames < 44100 * 26);
    return { invalid, clipped, frames, rms: Math.sqrt(sum / frames) };
  });
  expect(referenceMix).toMatchObject({ invalid: 0, clipped: 0, frames: pcm.length });
  expect(referenceMix.rms).toBeCloseTo(check(pcm, pcm.length).rms, 10);
  return pcm;
}
for (const wet of [false, true]) {
  test(
    'local versus clean #song= WAV: ' + (wet ? 'Dub echo catch' : 'starter drums'),
    async ({ page: p, browser, appURL }) => {
      await p.press('#bpm', 'End');
      if (wet) {
        await p.selectOption('#preset', 'Dub echo');
        await catchBar(p, 3);
        await p.locator('#grid [data-s="0"]').nth(3).click();
      }
      for (let i = 0; i < 11; i++) await p.press('#swing', 'ArrowRight');
      await p
        .locator('#grid [data-s="1"]')
        .first()
        .click({ modifiers: ['Shift'] });
      await p.click('#tSong');
      await p.click('#shareSong');
      const hash = await p.locator('#openSharedLink').getAttribute('href');
      expect(hash).toMatch(/^#song=.+/);
      const local = await exportWav(p);
      const q = await browser.newPage({ viewport: { width: 1366, height: 768 } });
      try {
        await loadApp(q, appURL + hash);
        await expect(q.locator('#sharedBar')).toBeVisible();
        expect(
          await q.evaluate(() => [app.S.swing, app.S.acc[0][0], app.S.pads.filter(Boolean).length]),
        ).toEqual([55, 2, wet ? 4 : 3]);
        const remote = await exportWav(q);
        // Sixteen 160 BPM bars. The exporter writes through the block containing stop.
        const frames = Math.ceil((((16 * 240) / 160) * sr) / 8192) * 8192;
        const delta = diff(local, remote);
        metrics(wet ? 'WAV echo' : 'WAV drums', {
          ...check(local, frames),
          shared: check(remote, frames).rms,
          delta,
        });
        expect(delta).toBeLessThanOrEqual(wet ? 0.01 : 0);
        expect(await q.pageErrors()).toEqual([]);
      } finally {
        await q.close();
      }
    },
  );
}
