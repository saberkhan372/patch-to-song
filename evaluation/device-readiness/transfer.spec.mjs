import {test,expect,loadApp} from './tests/app-fixture.mjs';
import fs from 'node:fs';
test.setTimeout(45000);
async function library(p){
 await p.click('#appMenu summary');await p.click('#myProjects');
 await expect(p.locator('#projectName')).toBeVisible();
}
async function save(p,name){
 await library(p);await p.fill('#projectName',name);
 await expect(p.locator('#exportProject')).toBeInViewport();
 const [d]=await Promise.all([p.waitForEvent('download'),p.click('#exportProject')]);
 const dest=await d.path(); console.log(d.suggestedFilename(),fs.statSync(dest).size,'bytes');return dest;
}
async function restore(p,f){
 await library(p); await expect(p.locator('#importProject')).toBeInViewport();
 await Promise.all([p.waitForEvent('load'),p.setInputFiles('#importProjectFile',f)]);
 await p.waitForFunction(()=>window.app?.ui.ready);
}
const state=p=>p.evaluate(()=>{
 const a=app.S.pads[3], b=app.S.pads[4];
 return {osc:app.S.patch.p.oscWave,amount:app.S.patch.p.fmAmt,caught:a.patch.p.fmAmt,hasRecipe:!!a.recipe,mix:!b.patch,
  clips:[a,b].map(p=>{
   const d=app.smp[p.sid].d;
   let h=1; for(const sample of new Uint32Array(d.buffer,d.byteOffset,d.length)) h=(Math.imul(h,31)+sample)|0;
   return [d.length,h];
  })};
});
test('Phone sketch to iPad edit to Mac reopen',async({browser,appURL})=>{
 const make=async(width,height,hasTouch)=>{
  const p=await browser.newPage({viewport:{width,height},hasTouch,isMobile:hasTouch});
  await loadApp(p,appURL);p.setDefaultTimeout(5000); return p;
 };
 const phone=await make(390,844,true), tablet=await make(1180,820,true), mac=await make(1440,900,false);
 try {
  await phone.tap('#tPerform'); await phone.selectOption('#perfVoice','Tine keys');
  const xy=await phone.locator('#perfXY').boundingBox();
  await phone.touchscreen.tap(xy.x+.65*xy.width,xy.y+.65*xy.height);await phone.tap('#shapeKeep');
  await phone.tap('#play');await phone.waitForFunction(()=>app.ui.snap?.bar>=1);
  await phone.tap('#perfCatch'); await phone.waitForFunction(()=>app.S.pads[3]?.recipe);
  await phone.tap('#playPads');await phone.tap('#perfCatch');await phone.waitForFunction(()=>app.S.pads[4]);
  await phone.tap('#play');
  const expected=await state(phone);console.log('Phone',expected);expect(expected.osc).toBe(6);expect(expected.mix).toBe(true);
  expect(expected.hasRecipe).toBe(true);
  console.log('Link omissions',await phone.evaluate(()=>app.encodeSongPayload().skipped));
  const file=await save(phone,'Phone sketch');await restore(tablet,file);
  expect(await state(tablet)).toEqual(expected);
  await tablet.tap('#tPads'); await tablet.tap('#fxStepBrush');await tablet.locator('#grid button[data-r="1"][data-s="12"]').tap();
  const mark=p=>p.evaluate(()=>!!(app.S.fxSteps[0][1]&(1<<12)));
  expect(await mark(tablet)).toBe(true);expect(await mark(phone)).toBe(false);
  const edited=await save(tablet,'Tablet edit');
  await mac.locator('#bpm').press('End');const old=await mac.evaluate(()=>app.S.bpm);
  await restore(mac,edited);await mac.reload();await mac.waitForFunction(()=>window.app?.ui.ready);
  expect(await state(mac)).toEqual(expected);expect(await mark(mac)).toBe(true);
  if(await mac.isVisible('#tPads')) await mac.click('#tPads');await mac.click('#pad3');await mac.locator('#edit').getByRole('button',{name:'Open its patch'}).click();
  expect(await mac.evaluate(()=>app.S.patch.p.fmAmt)).toBeCloseTo(expected.caught,5);
  await mac.locator('#rippleBar').getByRole('button',{name:'Done'}).click(); await library(mac);await expect(mac.locator('#projectName')).toHaveValue('Tablet edit');
  const original=mac.getByRole('button',{name:'Open My first song',exact:true});
  await Promise.all([mac.waitForEvent('load'),original.click()]);await mac.waitForFunction(()=>window.app?.ui.ready);
  expect(await mac.evaluate(()=>app.S.bpm)).toBe(old);
  console.log('Preserved the older Mac song at',old,'BPM. iPad FX edits stay local until transferred.');
  for(const p of [phone,tablet,mac])expect(await p.pageErrors()).toEqual([]);
 } finally {await Promise.all([phone,tablet,mac].map(p=>p.close()));}
});
