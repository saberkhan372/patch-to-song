import {test, expect, loadApp} from './app-fixture.mjs';
test.use({launchOptions:{executablePath:process.env.CHROMIUM_PATH},viewport:{width:1180,height:820},hasTouch:true});
const patch = p => p.evaluate(()=>structuredClone(app.S.patch));
const shape = async (p,x,y) => {
  const r=await p.locator('#perfXY').boundingBox();
  await p.mouse.click(r.x+12+x*(r.width-24),r.y+12+(1-y)*(r.height-24));
};

for (const [name,ratio] of [['Tine keys',2],['Glass bell FM',3.52],['Reed bass',1]]) {
  test(name+' on Pocket uses FM amount and release and preserves the original until Keep',async({page:p})=>{
    await p.setViewportSize({width:390,height:844});
    const old=await patch(p);
    await p.click('#tPerform');
    await p.selectOption('#perfVoice',name);
    await expect(p.locator('#axisRight')).toHaveText('Bright');
    await expect(p.locator('#axisTop')).toHaveText('Long release');
    await p.evaluate(()=>{
      window.messages=[];
      const post=MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage=function(m,...rest){
        if(m.t==='patch') messages.push(m.patch.p);
        return post.call(this,m,...rest);
      };
    });
    await p.tap('#holdNote'); await p.tap('#playGrid button');
    await p.waitForFunction(()=>messages.at(-1)?.oscWave===6);
    await shape(p,.79,.65);
    await p.waitForFunction(()=>messages.at(-1)?.fmAmt>.75);
    const made=await p.evaluate(()=>messages.at(-1));
    expect(made.fmRatio).toBe(ratio); expect(made.envR).toBeCloseTo(1.7,1);
    expect(await patch(p)).toEqual(old);
    await p.tap('#shapeKeep'); expect((await patch(p)).p).toEqual(made);
    await p.tap('#tPatch'); await expect(p.locator('#fmKnobs')).toBeVisible();
    await p.tap('#undo'); expect(await patch(p)).toEqual(old);
  });
}

test('Catch a temporary FM patch, reset it, then recover the kept sound from a link and file',async({page:p,browser,appURL})=>{
  const before=await patch(p);
  await p.click('#tPerform'); await p.selectOption('#perfVoice','Tine keys');
  await shape(p,.64,.45);
  await p.waitForFunction(()=>app.ui.engine);
  await p.click('#play'); await p.waitForFunction(()=>app.ui.snap?.bar>=1);
  await p.click('#perfCatch'); await p.waitForFunction(()=>app.S.pads[3]?.recipe);
  await p.click('#play'); await p.click('#shapeReset');
  expect(await patch(p)).toEqual(before);
  const sound=await p.evaluate(()=>app.S.pads[3].patch);
  expect(sound.p.oscWave).toBe(6); expect(sound.p.fmAmt).toBeCloseTo(.64,2);
  const {code,skipped}=await p.evaluate(()=>app.encodeSongPayload());
  expect(skipped).toEqual([]);
  const q=await browser.newPage();
  try {
    await loadApp(q,appURL+'#song='+code);
    expect(await q.evaluate(()=>app.S.pads[3].patch.p.fmAmt)).toBeCloseTo(sound.p.fmAmt,3);
  } finally {await q.close();}
  await p.click('#appMenu summary'); await p.click('#myProjects');
  const [d]=await Promise.all([p.waitForEvent('download'),p.click('#exportProject')]);
  await Promise.all([p.waitForEvent('load'),p.setInputFiles('#importProjectFile',await d.path())]);
  await p.waitForFunction(()=>app.ui.ready);
  expect(await p.evaluate(()=>app.S.pads[3].patch)).toEqual(sound);
  await p.click('#tPads'); await p.click('#pad3');
  await p.locator('#edit').getByRole('button',{name:'Open its patch'}).click();
  expect(await patch(p)).toEqual(sound);
  await p.press('#p-fmAmt','PageDown');
  expect((await patch(p)).p.fmAmt).toBeLessThan(sound.p.fmAmt);
  await p.locator('#rippleBar button',{hasText:/Update pad|Ripple/}).click();
  await p.waitForFunction(()=>app.S.pads[3].patch.p.fmAmt===app.S.patch.p.fmAmt);
  await p.click('#undo');
  expect(await p.evaluate(()=>app.S.pads[3].patch)).toEqual(sound);
});

test('Pocket records the shaped FM audio and keeps Stop reachable after leaving Perform',async({page:p})=>{
  await p.setViewportSize({width:390,height:844}); await p.tap('#tPerform');
  await p.selectOption('#perfVoice','Reed bass'); await p.tap('#perfRec');
  await p.waitForFunction(()=>app.ui.take?.started);
  await p.tap('#holdNote'); await p.tap('#playGrid button'); await shape(p,.45,.2);
  await p.waitForFunction(()=>app.ui.take?.peak>.01);
  await p.tap('#tPatch');
  await expect(p.locator('#takePill')).toBeInViewport();
  const [wav]=await Promise.all([p.waitForEvent('download'),p.tap('#takePill')]);
  const data=await (await import('node:fs/promises')).readFile(await wav.path());
  expect(data.toString('ascii',0,4)).toBe('RIFF');
  expect(data.toString('ascii',8,12)).toBe('WAVE');
  let peak=0;
  for(let i=44;i<data.length;i+=2) peak=Math.max(peak,Math.abs(data.readInt16LE(i))/32768);
  expect(peak).toBeGreaterThan(.01); expect(peak).toBeLessThan(1);
  await p.tap('#tPerform'); await expect(p.locator('#holdNote')).toHaveAttribute('aria-pressed','false');
  await expect(p.locator('#shapeKeep')).toBeDisabled();
});

test('Keeping a shared song closes its temporary voice without replacing the shared patch',async({page:p,appURL})=>{
  // A song link starts from the first caught patch, not the current rack.
  await p.selectOption('#preset','Glass bell FM');
  await p.click('#play'); await p.waitForFunction(()=>app.ui.snap?.bar>=1);
  await p.click('#capture'); await p.waitForFunction(()=>app.S.pads[3]?.recipe);
  await p.click('#play');
  const {code}=await p.evaluate(()=>app.encodeSongPayload());
  await loadApp(p,appURL+'#song='+code);
  expect((await patch(p)).p.fmRatio).toBe(3.52);
  await p.click('#tPerform'); await p.click('#playNotes');
  await p.selectOption('#perfVoice','Tine keys'); await shape(p,.8,.5);
  await expect(p.locator('#shapeKeep')).toBeDisabled();
  await p.getByRole('button',{name:'Keep this song'}).click();
  await expect(p.locator('#perfVoice')).toHaveValue('');
  await expect(p.locator('#shapeReset')).toBeDisabled();
  expect((await patch(p)).p.fmRatio).toBe(3.52);
});
