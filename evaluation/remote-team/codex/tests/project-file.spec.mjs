import { test, expect, loadApp } from './app-fixture.mjs';
import { clearPad, family, mix, pluggedIn, readSaved } from './project-songs.mjs';

test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH } });

// Runs in the page: fingerprints of everything that has to survive.
const fingerprint = () => {
  const hash = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join('');
  return (async () => {
    const audio = {}, rebuilt = {}, ids = new Set([...app.S.pads, ...Object.values(app.S.deps || {})].filter(Boolean).map((q) => q.sid));
    for (const id of ids) audio[id] = [app.smp[id].sr, app.smp[id].d.length, await hash(app.smp[id].d.slice().buffer)];
    for (const q of [...app.S.pads, ...Object.values(app.S.deps || {})]) if (q?.recipe) {
      const r = SongEngine.regrow(q.recipe, app.smp, q.changed ? undefined : q.patch); rebuilt[q.name + q.sid] = r && (await hash(r.d.slice().buffer));
    }
    const s = JSON.parse(JSON.stringify(app.S)); for (const q of s.pads) if (q) delete q._dnaRev; // a drawing cache, never saved
    return { s, audio, rebuilt, wav: await hash(await (await app.renderSong()).arrayBuffer()) };
  })();
};

test('a real song reopens from its file alone: same state, same audio, same rebuilds, same WAV', async ({ page: p, appURL }) => {
  test.setTimeout(90000);
  await family(p);
  const at = await mix(p);
  await readSaved(p);
  const before = await p.evaluate(fingerprint);
  expect(before.s.pads[at].recipe).toBeNull(); // a raw recording: nothing but its audio can bring it back
  expect(before.audio[before.s.pads[at].sid][1] / before.audio[before.s.pads[at].sid][0]).toBeCloseTo(4, 2);
  expect(Object.keys(before.s.deps)).toHaveLength(1);
  const some = (f) => before.s.pads.some((q) => q && f(q));
  for (const f of [(q) => q.rev, (q) => q.frozen, (q) => q.semi, (q) => q.gain !== 0.9, (q) => q.start > 0, (q) => q.drum?.edited]) expect(some(f), String(f)).toBe(true);
  expect(await p.evaluate(() => app.encodeSongPayload().skipped)).toContain(before.s.pads[at].name); // links cannot carry it

  // Swap the browser's storage for only what the file holds, then start the app again
  const info = await p.evaluate(async () => {
    const file = ProjectFile.encodeProject(saved, { name: 'Trip' }), { meta, data } = ProjectFile.decodeProject(file);
    const db = await new Promise((r) => { const q = indexedDB.open('patch-to-song'); q.onsuccess = () => r(q.result); });
    const tx = db.transaction('kv', 'readwrite'), kv = tx.objectStore('kv');
    kv.clear(); kv.put({ version: 1, active: 'song-in', entries: [{ id: 'song-in', name: meta.name, revision: 1, updated: 1 }] }, 'library'); kv.put(data, 'song-in');
    await new Promise((r) => (tx.oncomplete = r)); db.close();
    return { bytes: file.length, sounds: Object.keys(data.smp).length, missing: meta.missing };
  });
  await loadApp(p, appURL);
  const after = await p.evaluate(fingerprint);
  expect(after).toEqual(before);
  expect(info.missing).toEqual([]);
  expect(info.sounds).toBe(6); // four slices share one, plus two drums, the edited drum, the cleared parent and the mix
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.step > 3);
});

// The source is named only inside the catch's recorded moves: not in its first patch, its parents or the rack.
test('a sound plugged in part way through a catch survives clearing its pad and reloading', async ({ page: p, appURL }) => {
  const src = await pluggedIn(p);
  await clearPad(p, 3);
  const rebuild = () => { const d = SongEngine.regrow(app.S.pads[4].recipe, app.smp).d; let h = 0; for (const x of new Uint32Array(d.buffer, d.byteOffset, d.length)) h = (Math.imul(h, 31) + x) | 0; return [d.length, h]; };
  const before = await p.evaluate(rebuild);
  await readSaved(p);
  expect(await p.evaluate((src) => src in saved.smp, src)).toBe(true);
  expect(await p.evaluate(() => ProjectFile.decodeProject(ProjectFile.encodeProject(saved)).meta.missing)).toEqual([]);
  await loadApp(p, appURL);
  expect(await p.evaluate(rebuild)).toEqual(before);
});

test('a song link carries a sound plugged in part way through a catch, before and after its pad is cleared', async ({ page: p, browser, appURL }) => {
  await pluggedIn(p);
  const mine = await p.evaluate(() => Array.from(app.smp[app.S.pads[4].sid].d));
  const receive = async (name) => {
    const { code, skipped } = await p.evaluate(() => app.encodeSongPayload());
    expect(skipped).toEqual([]);
    const q = await (await browser.newContext()).newPage();
    await loadApp(q, appURL + '#song=' + code);
    const off = () => q.evaluate(([mine, name]) => {
      const x = app.S.pads.find((y) => y?.name === name), rms = (d) => { let e = 0, n = 0; for (let i = 0; i < mine.length; i++) { e += (d[i] - mine[i]) ** 2; n += mine[i] ** 2; } return Math.sqrt(e / n); };
      return [rms(app.smp[x.sid].d), rms(SongEngine.regrow(x.recipe, app.smp).d)];
    }, [mine, name]);
    for (const x of await off()) expect(x).toBeLessThan(0.05);
    // Keep it, let it save, reload: the received song must still be able to rebuild the sound
    await q.getByRole('button', { name: 'Keep this song' }).click();
    await q.waitForTimeout(700);
    await loadApp(q, appURL);
    for (const x of await off()) expect(x).toBeLessThan(0.05);
    await q.context().close();
  };
  const name = await p.evaluate(() => app.S.pads[4].name);
  await receive(name);
  await clearPad(p, 3);
  expect(await p.evaluate(() => Object.keys(app.S.deps || {}))).toHaveLength(1); // how it was made is kept, so it can travel
  await receive(name);
});

test('a bad file changes nothing on the page or in storage', async ({ page: p }) => {
  await p.locator('#bpm').press('End');
  await readSaved(p);
  const result = await p.evaluate(async () => {
    const good = ProjectFile.encodeProject(saved, { name: 'x' }), flip = good.slice(); flip[good.length >> 1] ^= 1;
    const dump = async () => {
      const db = await new Promise((r) => { const q = indexedDB.open('patch-to-song'); q.onsuccess = () => r(q.result); });
      const all = await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').getAll(); q.onsuccess = () => r(q.result); }); db.close();
      return JSON.stringify([app.S, Object.keys(app.smp), all, Object.keys(window).length, localStorage.length]);
    };
    const before = await dump(), codes = [];
    for (const bytes of [new Uint8Array(0), new TextEncoder().encode('hello there'), good.slice(0, good.length >> 1), flip, new ArrayBuffer(8), 'text']) {
      try { ProjectFile.decodeProject(bytes); codes.push('accepted'); } catch (e) { codes.push(e instanceof ProjectFile.ProjectError && e.code); }
    }
    await new Promise((r) => setTimeout(r, 700)); // past the autosave
    return { codes, same: before === (await dump()) };
  });
  expect(result).toEqual({ codes: ['not-a-project', 'not-a-project', 'damaged', 'damaged', 'not-a-project', 'not-a-project'], same: true });
});

test('the largest song the app can hold stays quick', async ({ page: p }) => {
  const r = await p.evaluate(() => {
    const s = JSON.parse(JSON.stringify(app.S)), smp = {}, sr = 48000;
    for (let i = 0; i < 8; i++) { const d = new Float32Array(sr * 30); for (let j = 0; j < d.length; j++) d[j] = Math.sin(j * (i + 1) * 0.01); smp['big' + i] = { d, sr }; s.pads[i] = { ...s.pads[0], sid: 'big' + i, aid: 'big' + i, patch: null, recipe: null }; }
    const t0 = performance.now(), f = ProjectFile.encodeProject({ s, smp }), t1 = performance.now(), got = ProjectFile.decodeProject(f), t2 = performance.now();
    return { mb: f.length / 1e6, write: t1 - t0, read: t2 - t1, n: Object.keys(got.data.smp).length };
  });
  console.log(`eight 30 s tapes: ${r.mb.toFixed(1)} MB, write ${r.write.toFixed(0)} ms, read ${r.read.toFixed(0)} ms`);
  expect(r.n).toBe(8);
  expect(r.write).toBeLessThan(5000);
  expect(r.read).toBeLessThan(5000);
});
