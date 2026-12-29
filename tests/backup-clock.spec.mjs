import {test,expect} from './app-fixture.mjs';
test.use({channel:'chrome',launchOptions:{args:['--mute-audio']}});
test('the backup worklet takes its frame from the audio context',async({page})=>{
  await page.evaluate(()=>{
    window.backupUsed=false;
    const add=AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule=async function(url,...args){
      if(url==='engine.js') throw new Error('simulate missing worklet');
      if(url.startsWith('blob:')) {
        const body=await (await fetch(url)).text();
        window.backupUsed=body.includes('this.e.frame=currentFrame');
      }
      return add.call(this,url,...args);
    };
  });
  await page.click('#play');
  await page.waitForFunction(()=>app.ui.snap?.playing,null,{timeout:6000});
  expect(await page.evaluate(()=>[backupUsed,app.ui.engine])).toEqual([true,'worklet']);
});
