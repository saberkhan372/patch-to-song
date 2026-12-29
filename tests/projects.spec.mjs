import {test,expect,loadApp} from './app-fixture.mjs';
test.use({launchOptions:{executablePath:process.env.CHROMIUM_PATH},viewport:{width:1180,height:820},hasTouch:true});
async function library(p){
 await p.click('#appMenu summary');await p.click('#myProjects');
 await expect(p.locator('#projectName')).toBeVisible();
}
async function switchTo(p,button){
 await Promise.all([p.waitForEvent('load'),button.click()]);
 await p.waitForFunction(()=>window.app?.ui.ready);
}
const bpm=p=>p.evaluate(()=>app.S.bpm);
const name=async(p,s)=>{await p.fill('#projectName',s);await p.locator('#projectForm button').click();await expect(p.locator('#projectStatus')).toHaveText('Name saved.');};
test('Existing one-song save opens unchanged and remains available after New',async({page:p,appURL})=>{
 await p.evaluate(async()=>{
  const db=await new Promise(resolve=>{const q=indexedDB.open('patch-to-song');q.onsuccess=()=>resolve(q.result)});
  const tx=db.transaction('kv','readwrite'),s=structuredClone(app.S);s.bpm=117;
  const store=tx.objectStore('kv');store.delete('library');store.put({s,smp:app.smp},'work');
  await new Promise(resolve=>tx.oncomplete=resolve);db.close();
 });
 await loadApp(p,appURL);expect(await bpm(p)).toBe(117);
 await library(p);await name(p,'Original');await switchTo(p,p.locator('#newProject'));expect(await bpm(p)).toBe(100);
 await library(p);await switchTo(p,p.getByRole('button',{name:'Open Original'}));expect(await bpm(p)).toBe(117);
});
test('Duplicate preserves a full mix capture and has independent edits',async({page:p})=>{
 await p.click('#play');await p.waitForFunction(()=>app.ui.engine==='worklet');await p.click('#live');await p.waitForFunction(()=>app.ui.snap?.bar>=1);await p.click('#capture');await expect(p.locator('#pad3')).toHaveClass(/print/);await p.click('#play');
 const audio=()=>p.evaluate(()=>{const a=app.smp[app.S.pads[3].sid].d;return [a.length,a.reduce((x,y)=>x+y*y,0)]});
 const original=await audio();expect(original[1]).toBeGreaterThan(0);
 await library(p);await name(p,'Beat');await switchTo(p,p.locator('#copyProject'));expect(await audio()).toEqual(original);
 await p.locator('#bpm').press('End');await library(p);await expect(p.locator('#projectName')).toHaveValue('Beat (copy)');
 await switchTo(p,p.getByRole('button',{name:'Open Beat',exact:true}));expect(await bpm(p)).toBe(100);expect(await audio()).toEqual(original);
 await library(p);await switchTo(p,p.getByRole('button',{name:'Open Beat (copy)'}));expect(await bpm(p)).toBe(160);
});
test('Reset keeps a recoverable copy even during a pending autosave',async({page:p})=>{
 await p.locator('#bpm').press('End');await p.click('#appMenu summary');await p.click('#reset');await p.click('#reset');
 await library(p);await switchTo(p,p.getByRole('button',{name:/before reset/}));expect(await bpm(p)).toBe(160);
});
test('Two tabs keep both versions after concurrent edits',async({page:p,appURL})=>{
 await library(p);await p.click('#closeProjects');
 const q=await p.context().newPage();await loadApp(q,appURL);
 await p.locator('#bpm').press('End');await library(p);
 await q.locator('#bpm').press('Home');await library(q);await expect(q.locator('#projectName')).toHaveValue(/recovered/);
 await switchTo(q,q.getByRole('button',{name:'Open My first song',exact:true}));expect(await bpm(q)).toBe(160);
 await library(q);await switchTo(q,q.getByRole('button',{name:/recovered/}));expect(await bpm(q)).toBe(60);
});
test('Phone library fits and shortcuts stay silent',async({page:p})=>{
 await p.setViewportSize({width:390,height:844});await library(p);
 await expect(p.locator('#newProject')).toBeInViewport({ratio:1});
 await p.locator('#projectName').press('Space');expect(await p.evaluate(()=>app.ui.playing)).toBe(false);
 await p.keyboard.press('Escape');await expect(p.locator('#projects')).toBeHidden();
});
test('Failed creation leaves the current song intact and retryable',async({page:p,appURL})=>{
 await p.locator('#bpm').press('End');await library(p);
 await p.evaluate(()=>{const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(){IDBObjectStore.prototype.add=add;throw new DOMException('Full','QuotaExceededError');};});
 await p.click('#newProject');await expect(p.locator('#projectStatus')).toContainText('still open');
 expect(await bpm(p)).toBe(160);await loadApp(p,appURL);expect(await bpm(p)).toBe(160);
});
test('Demo keeps a named backup of the song it replaces',async({page:p})=>{
 await p.locator('#bpm').press('End');await p.click('#appMenu summary');await p.click('#demoSong');
 await library(p);await switchTo(p,p.getByRole('button',{name:/before demo/}));expect(await bpm(p)).toBe(160);
});
test('Kit, edited drum and chopped sample survive duplicate and return',async({page:p})=>{
 await p.setViewportSize({width:1366,height:900});
 await p.selectOption('#kitPick','2');await p.locator('#d-tone').press('ArrowLeft');
 await p.click('#chopBtn');await p.click('#slEqual');await p.click('#slGo');
 const state=()=>p.evaluate(()=>[app.S.kit,app.S.pads.map(q=>q&&[q.start,q.end,q.sid,q.aid,q.patch.p.filtCut,app.smp[q.sid].d.length])]);
 const original=await state();await library(p);await switchTo(p,p.locator('#copyProject'));expect(await state()).toEqual(original);
 await p.selectOption('#kitPick','3');await library(p);await switchTo(p,p.getByRole('button',{name:'Open My first song',exact:true}));expect(await state()).toEqual(original);
});

test('Clearing two generations keeps the source audio and recipes of the surviving catch', async ({ page: p }) => {
  await p.setViewportSize({width:1366,height:950});
  await p.locator('#bpm').press('End');
  await p.locator('#d-tone').press('ArrowLeft');
  for (const source of [0, 3]) {
    await p.click('#pad' + source);
    await p.getByRole('button', { name: '→ LFO', exact: true }).click();
    await p.click('#play');
    await p.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.bar >= 1);
    await p.click('#capture');
    await expect(p.locator(source ? '#pad4' : '#pad3')).toHaveClass(/living/);
    await p.click('#play');
    await p.waitForFunction(() => !app.ui.snap?.playing);
  }
  const ids = await p.evaluate(() => [0, 3].map(i => app.S.pads[i].sid));
  await p.selectOption('#preset', {label:'Rubber bass'});
  for (const i of [3, 0]) {
    await p.click('#pad' + i);
    await p.click('#edit summary');
    await p.locator('#edit .menu button').last().click();
  }
  await library(p);
  await switchTo(p, p.locator('#copyProject'));
  expect(await p.evaluate(ids => ids.map(id => [!!app.smp[id], !!app.S.deps?.[id]?.recipe]), ids))
    .toEqual([[true, true], [true, true]]);
  expect(await p.evaluate(() => app.encodeSongPayload().skipped)).toEqual([]);
});

test('Export file and Import file preserve FX sends and edited drums without overwriting existing work', async ({ page: p }) => {
  await p.evaluate(() => {
    app.switchDrumKit(2);
    app.dispatchFxAction({ type: 'setFxType', fxType: 3 });
    app.dispatchFxAction({ type: 'setPadSend', pad: 1, send: 0.65 });
  });
  await library(p);
  await name(p, 'Portable Beat');
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#exportProject')]);
  expect(dl.suggestedFilename()).toBe('Portable Beat.patchsong');
  const filePath = await dl.path();

  // Reject a corrupt file without touching existing work
  await p.setInputFiles('#importProjectFile', { name: 'bad.patchsong', mimeType: 'application/octet-stream', buffer: Buffer.from('not a zip') });
  await expect(p.locator('#projectStatus')).toContainText('not a Patch to song project file');

  // Switch to a brand new song, then import the exported .patchsong file as a separate project
  await switchTo(p, p.locator('#newProject'));
  expect(await p.evaluate(() => [app.S.kit, app.S.fx.type, app.S.pads[1].send])).toEqual([0, 0, 0]);
  await library(p);
  await Promise.all([p.waitForEvent('load'), p.setInputFiles('#importProjectFile', filePath)]);
  await p.waitForFunction(() => window.app?.ui.ready);
  expect(await p.evaluate(() => [app.S.kit, app.S.fx.type, app.S.pads[1].send])).toEqual([2, 3, 0.65]);
});
