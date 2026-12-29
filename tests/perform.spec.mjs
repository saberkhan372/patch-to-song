import { test, expect, loadApp } from './app-fixture.mjs';
test.use({ launchOptions: { executablePath: process.env.CHROMIUM_PATH }, viewport: { width: 1180, height: 820 }, hasTouch: true });
const point = async (p,x,y) => {
  const r = await p.locator('#perfXY').boundingBox();
  return [r.x + x*r.width, r.y + (1-y)*r.height];
};
const shape = async (p,x,y) => p.mouse.click(...await point(p,x,y));
const patch = p => p.evaluate(() => structuredClone(app.S.patch));
const pads = p => p.evaluate(() => structuredClone(app.S.pads));
const enter = async p => {
  await p.evaluate(() => {
    window.played = [];
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function(m, ...r) {
      if (m.t === 'patch') window.played.push(['patch',m.patch.p.filtCut]);
      if (m.t === 'set' && m.v.pads) window.played.push(['pads',...m.v.pads.map(p=>p?.sid)]);
      if (m.t === 'set' && m.v.pads) window.played.push(['sends',...m.v.pads.map(p=>p?.send)]);
      if (m.t === 'key') window.played.push(['note',m.deg]);
      if (m.t === 'perf') window.played.push(['mix',m.on]);
      return post.call(this,m,...r);
    };
  });
  await p.click('#tPerform');
};

test('Acid 303 cutoff and sweep preview uses the engine while the project stays unchanged until Keep', async ({ page:p }) => {
  await p.selectOption('#preset','Acid 303'); await enter(p);
  const before = await patch(p);
  await expect(p.locator('#axisTop')).toContainText('Sweep');
  await p.tap('#holdNote'); await p.locator('#playGrid button').first().tap();
  await p.waitForFunction(()=>window.played.some(m=>m[0]==='note' && m[1]===0));
  await shape(p,.81,.68);
  await p.waitForFunction(()=>window.played.some(m=>m[0]==='patch' && m[1]>2000));
  await expect(p.locator('#perfHint')).toContainText('Cutoff');
  expect(await patch(p)).toEqual(before);
  await p.click('#shapeReset');
  expect(await p.evaluate(()=>played.filter(m=>m[0]==='patch').at(-1)[1])).toBe(before.p.filtCut);
  await shape(p,.8,.65); await p.click('#shapeKeep');
  expect((await patch(p)).p.filtCut).toBeGreaterThan(2000);
  expect((await patch(p)).p.filtMod).not.toBe(before.p.filtMod);
  await p.click('#undo'); expect(await patch(p)).toEqual(before);
  expect(await p.evaluate(()=>played.filter(m=>m[0]==='note').at(-1)[1])).toBeNull();
});

test('Drum sketch is isolated and reversible, including after undo and reload',async({ page:p })=>{
  await enter(p); await p.tap('#playPads');
  const before = await pads(p);
  await shape(p,.76,.62);
  await p.waitForFunction(()=>played.some(m=>m[0]==='pads'&&m.includes('_performDrum')));
  expect(await pads(p)).toEqual(before);
  expect(await p.evaluate(()=>Object.keys(app.smp).includes('_performDrum'))).toBe(false);
  await p.tap('#shapeKeep'); const edited=await pads(p);
  expect(edited[0].sid).not.toBe(before[0].sid);
  expect(edited[0].patch.p.envD).toBeGreaterThan(.55);
  await p.click('#undo'); expect(await pads(p)).toEqual(before);
  await p.click('#appMenu summary');await p.click('#myProjects');await expect(p.locator('#projectName')).toBeVisible();
  await p.reload();await p.waitForFunction(()=>app.ui.ready);
  expect((await pads(p))[0].sid).toBe(before[0].sid);
});

test('Shape on a living catch trims audio without changing the recipe, send and level undo together',async({ page:p })=>{
  await enter(p);await p.click('#play');await p.waitForFunction(()=>app.ui.snap?.bar>=1);
  await p.click('#perfCatch');await p.waitForFunction(()=>app.S.pads[3]?.recipe);
  await p.click('#play');await p.click('#playPads');
  const original=await pads(p);
  await shape(p,.6,.4);
  expect(await pads(p)).toEqual(original);
  await p.click('#shapeKeep'); const trimmed=(await pads(p))[3];
  expect(trimmed.start).toBeGreaterThan(.1);expect(trimmed.end).toBeLessThan(.95);
  expect(trimmed.sid).toEqual(original[3].sid);expect(trimmed.recipe).toEqual(original[3].recipe);
  await p.selectOption('#shapeTarget','send');await shape(p,.86,.2);await p.click('#shapeKeep');
  expect((await pads(p))[3].send).toBeGreaterThan(.7);
  expect((await pads(p))[3].gain).toBeLessThan(.5);
  await p.click('#undo');expect((await pads(p))[3]).toEqual(trimmed);
  await p.click('#undo');expect((await pads(p))[3]).toEqual(original[3]);
});

test('Song entry selects the whole mix and releases the held filter on exit',async({ page:p })=>{
  await p.click('#tSong');await enter(p);
  await expect(p.locator('#pmSong')).toHaveAttribute('aria-pressed','true');
  await expect(p.locator('#shapeTarget')).toHaveValue('mix');
  const before = await p.evaluate(()=>JSON.stringify(app.S));
  await p.tap('#perfHold'); await shape(p,.3,.8);
  await p.waitForFunction(()=>played.some(m=>m[0]==='mix'&&m[1]));
  await p.click('#tPatch');
  expect(await p.evaluate(()=>played.filter(m=>m[0]==='mix').at(-1)[1])).toBe(false);
  expect(await p.evaluate(()=>JSON.stringify(app.S))).toBe(before);
});

test('Independent touches play and shape, cancel releases the note and no edit follows a view change',async({page:p})=>{
  await p.setViewportSize({width:390,height:844});await enter(p);
  const c = await p.context().newCDPSession(p);
  const touch=(type,touchPoints)=>c.send('Input.dispatchTouchEvent',{type,touchPoints});
  const box=await p.locator('#playGrid button').first().boundingBox();
  const note={x:box.x+15,y:box.y+18,id:1};
  const [x,y]=await point(p,.7,.2);
  await touch('touchStart',[note]); await p.waitForFunction(()=>played.some(m=>m[0]==='note'));
  await touch('touchStart',[note,{x,y,id:2}]);await touch('touchMove',[note,{x:x+36,y:y-24,id:2}]);
  await p.waitForFunction(()=>played.some(m=>m[0]==='patch' && m[1]>3000));
  await touch('touchCancel',[]);
  await p.waitForFunction(()=>played.filter(m=>m[0]==='note').at(-1)?.[1]===null);
  await expect(p.locator('#shapeKeep')).toBeDisabled();
  const before=await patch(p);await shape(p,.85,.52);await p.click('#tPatch');expect(await patch(p)).toEqual(before);
  await p.click('#tPerform');await expect(p.locator('#shapeKeep')).toBeDisabled();
});

for (const [width,height] of [[320,568],[390,844],[667,375],[844,390],[820,1180],[1180,820],[1366,768]]) {
  test('Pocket controls fit '+width+'×'+height,async({page:p})=>{
    await p.setViewportSize({width,height});await p.click('#tPerform');
    for(const target of ['#perfVoice','#playGrid','#perfXY','#shapeKeep','#perfCatch','#perfRec','#holdNote']){
      await expect(p.locator(target)).toBeInViewport({ratio:.99});
    }
    expect(await p.evaluate(()=>document.body.scrollWidth)).toBeLessThanOrEqual(width);
    await p.tap('#playPads');await p.selectOption('#shapeTarget','mix');
    await expect(p.locator('#perfHold')).toBeInViewport({ratio:.99});
  });
}

// Simulate the short empty buffer just after starting playback. The first
// response is silent, the second attempt uses the real audio engine.
async function emptyCatch(p, always = false) {
  await p.evaluate(always => {
    window.requests = [];
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function(m,...r) {
      if (m.t === 'capture') {
        requests.push(m.src);
        if (always || requests.length === 1) {
          queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {
            data:{ t:'captured', id:m.id, d:null }
          })));
          return;
        }
      }
      return post.call(this,m,...r);
    };
  },always);
}

test('Catch mix stays a mix on retry even when the patch is on',async({page:p})=>{
  await enter(p); await p.click('#playPads'); await p.click('#play');
  await p.waitForFunction(()=>app.ui.snap?.bar>=1);
  await emptyCatch(p); await p.click('#perfCatch');
  await p.waitForFunction(()=>app.S.pads[3]);
  expect(await p.evaluate(()=>requests)).toEqual(['all','all']);
  const sound=(await pads(p))[3];
  expect(sound.name).toMatch(/^Mix/); expect(sound.patch).toBeNull(); expect(sound.recipe).toBeNull();
});

test('A silent catch retries only once and leaves every pad alone',async({page:p})=>{
  await enter(p); await emptyCatch(p,true); await p.click('#play');
  const before=await pads(p); await p.click('#perfCatch');
  await p.waitForFunction(()=>requests.length>=2);
  await p.waitForTimeout(400);
  expect(await p.evaluate(()=>requests)).toEqual(['patch','patch']);
  expect(await pads(p)).toEqual(before);
});

test('Preview a sound before audio starts, reset it, then keep the cables and shape as one edit',async({page:p})=>{
  await p.selectOption('#preset','Wobble bass');
  const before=await patch(p); await enter(p);
  await p.selectOption('#perfVoice','Acid 303'); await p.click('#holdNote');
  await p.tap('#playGrid button'); await p.waitForFunction(()=>played.some(m=>m[0]==='note'));
  expect(await p.evaluate(()=>played.filter(m=>m[0]==='patch').at(-1)[1])).toBe(420);
  expect(await patch(p)).toEqual(before);
  await p.click('#shapeReset');
  expect(await p.evaluate(()=>played.filter(m=>m[0]==='patch').at(-1)[1])).toBe(before.p.filtCut);
  await p.selectOption('#perfVoice','Acid 303'); await shape(p,.85,.72);
  await p.click('#shapeKeep');
  const after=await patch(p);
  expect(after.p.filtCut).toBeGreaterThan(3000);
  expect(after.cables).toContain('env.out>filter.mod');
  expect(after.cables).not.toContain('lfo.out>filter.mod');
  await p.click('#undo'); expect(await patch(p)).toEqual(before);
});

test('Switching from a new sound to pads or Whole mix drops the audition and follows the Catch label',async({page:p})=>{
  await enter(p); const before=await patch(p);
  await p.selectOption('#perfVoice','Warm lead');
  await p.click('#playPads'); await expect(p.locator('#perfVoice')).toBeHidden();
  await p.click('#playNotes'); await expect(p.locator('#perfVoice')).toHaveValue('');
  await p.selectOption('#perfVoice','Hollow flute');
  await p.selectOption('#shapeTarget','mix');
  await expect(p.locator('#perfCatch')).toHaveText('Catch mix');
  await expect(p.locator('#perfVoice')).toHaveValue('');
  await p.selectOption('#shapeTarget','sound');
  await expect(p.locator('#perfCatch')).toHaveText('Catch patch');
  await expect(p.locator('#shapeKeep')).toBeDisabled();
  expect(await patch(p)).toEqual(before);
});

test('Pad FX and Shape agree when editing the same send in the drawer',async({page:p})=>{
  await enter(p); await p.click('#playPads'); await p.selectOption('#shapeTarget','send');
  const before=await pads(p);
  await shape(p,.78,.25); await p.click('#perfFx');
  const send=p.locator('#pfxS0');
  expect(Number(await send.inputValue())).toBeGreaterThan(700);
  await send.press('ArrowRight');
  const value=Number(await send.inputValue())/1000;
  expect((await pads(p))[0].send).toBeCloseTo(value);
  expect((await pads(p))[0].gain).toBe(before[0].gain);
  expect(await p.evaluate(()=>played.filter(m=>m[0]==='sends').at(-1)[1])).toBeCloseTo(value);
  await p.click('#pfxClose'); await expect(p.locator('#shapeKeep')).toBeDisabled();
  await p.click('#undo'); expect(await pads(p)).toEqual(before);
});

test('Shared preview and full-pads Catch bars keep full height and stay clickable in Perform', async ({ page: p, appURL }) => {
  // 1) Shared preview (#sharedBar) in Perform
  const code = await p.evaluate(() => app.encodeSongPayload().code);
  await loadApp(p, appURL + '#song=' + code);
  await p.click('#tPerform');
  await expect(p.locator('#sharedBar')).toBeVisible();
  const sharedRect = await p.locator('#sharedBar').boundingBox();
  expect(sharedRect.height).toBeGreaterThanOrEqual(40);
  await expect(p.getByRole('button', { name: 'Return to mine' })).toBeInViewport({ ratio: 1 });
  await p.getByRole('button', { name: 'Return to mine' }).click();
  await expect(p.locator('#sharedBar')).toBeHidden();

  // 2) Full-pads Catch placement (#placeBar) in Perform on phone
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => {
    for (let i = 3; i < 8; i++) app.S.pads[i] = { ...structuredClone(app.S.pads[0]), name: 'Fill ' + (i + 1) };
  });
  await p.click('#tPerform');
  await p.click('#play');
  await p.waitForFunction(() => app.ui.snap?.bar >= 1);
  await p.click('#perfCatch');
  await expect(p.locator('#placeBar')).toBeVisible();
  const placeRect = await p.locator('#placeBar').boundingBox();
  expect(placeRect.height).toBeGreaterThanOrEqual(40);
  await expect(p.locator('#placeBar button')).toBeInViewport({ ratio: 1 });
  await p.locator('#placeBar button').click();
  await expect(p.locator('#placeBar')).toBeHidden();
  await p.click('#play');
});
