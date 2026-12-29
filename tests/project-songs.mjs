// Three real songs made by playing the app, for the project file tests and size measurements.
export const bars = async (p, n = 1) => {
  await p.click('#play');
  await p.waitForFunction((n) => app.ui.snap?.playing && app.ui.snap.bar >= n && app.ui.snap.step % 16 > 1, n);
};
export const halt = async (p) => {
  await p.click('#play');
  await p.waitForFunction(() => !app.ui.snap?.playing);
};
const caught = (p, i) => p.waitForFunction((i) => app.S.pads[i], i);
const padMenu = async (p, i, name) => {
  await p.click('#pad' + i);
  await p.click('#edit summary');
  await p.locator('#edit .menu').getByRole('button', { name, exact: true }).click();
};
export const clearPad = (p, i) => padMenu(p, i, 'Clear');
const catchFrom = async (p, source, name, into) => {
  await p.click('#pad' + source);
  await p.getByRole('button', { name, exact: true }).click();
  await bars(p);
  await p.click('#capture');
  await caught(p, into);
  await halt(p);
};
// Edited drums, three generations, a chopped grandchild, and a parent that has since been cleared.
export async function family(p) {
  await p.setViewportSize({ width: 1366, height: 950 });
  await p.selectOption('#kitPick', '1');
  await p.locator('#d-tone').press('ArrowLeft');
  await catchFrom(p, 0, '→ LFO', 3);
  await catchFrom(p, 3, '→ Osc', 4);
  await clearPad(p, 3);
  await p.click('#pad4');
  await p.click('#chopBtn');
  await p.click('#slFree');
  await p.locator('.slcut').nth(1).press('Shift+ArrowRight');
  await p.click('#slGo');
  await padMenu(p, 5, 'Reverse');
  await padMenu(p, 6, 'Freeze');
  await p.click('#pad3');
  for (const id of ['#e-semi', '#e-gain']) await p.locator(id).press('ArrowRight');
}
// One bar at 60 BPM is a four second recording of everything playing, which no link can carry.
export async function mix(p) {
  await p.locator('#bpm').press('Home');
  await p.click('#live');
  await bars(p);
  const at = await p.evaluate(() => app.S.pads.findIndex((q) => !q));
  await p.click('#capture');
  await caught(p, at);
  await halt(p);
  return at;
}
// What the app itself saved for this song: exactly { s, smp } from snapshot().
export const readSaved = (p) =>
  p.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 700)); // autosave waits half a second
    const db = await new Promise((r) => { const q = indexedDB.open('patch-to-song'); q.onsuccess = () => r(q.result); });
    const get = (k) => new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => r(q.result); });
    window.saved = await get((await get('library'))?.active ?? 'work'); db.close();
    return { sounds: Object.keys(saved.smp), same: JSON.stringify(saved.s) === JSON.stringify(app.S) };
  });
