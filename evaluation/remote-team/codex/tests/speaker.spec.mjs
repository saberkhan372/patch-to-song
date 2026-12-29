import {test,expect} from '@playwright/test';
import {start} from '../wireless.mjs';
test.use({channel:'chrome',launchOptions:{args:['--mute-audio']}});
test('paired speakers require local sound, share a start and allow either device to stop',async({browser})=>{
  test.setTimeout(35000);
  const helper=await start({address:'127.0.0.1',port:0,speakers:true});
  const a=await browser.newPage(), b=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  try {
    for(const p of [a,b]) {
      p.on('pageerror',e=>errors.push(e.message));
      await p.addInitScript(()=>{
        window.scheduled=[];
        const real=AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start=function(at,...rest){
          scheduled.push({at,lead:at-this.context.currentTime,signal:this.buffer.getChannelData(0).slice(0,300)});
          return real.call(this,at,...rest);
        };
      });
    }
    await a.goto(helper.url);
    await a.getByText('Pair phone',{exact:true}).click();
    await a.getByText('Show QR code',{exact:true}).click();
    const link=a.getByText('Test in a second window');
    await expect(link).toBeVisible();
    await b.goto(await link.getAttribute('href'));
    await expect(b.locator('.pp-code')).toBeVisible();
    await a.getByText('Approve '+await b.locator('.pp-code').innerText()).click();
    await a.getByText('Enable sound',{exact:true}).click();
    await expect(a.getByText('Start both',{exact:true})).toBeDisabled();
    await b.getByText('Enable sound',{exact:true}).click();
    await expect(a.getByText('Start both',{exact:true})).toBeEnabled();
    await a.getByText('Start both',{exact:true}).click();
    const signals=[];
    for(const p of [a,b]) {
      await p.waitForFunction(()=>scheduled.length>=2,null,{timeout:8500});
      const events=await p.evaluate(()=>scheduled);
      expect(events[0].lead).toBeGreaterThan(.05);
      expect(Math.abs(events[1].at-events[0].at-2)).toBeLessThan(.011);
      signals.push(events[0].signal);
    }
    expect(signals[0]).not.toEqual(signals[1]);
    await b.getByText('Stop both',{exact:true}).click();
    await expect(a.getByText('Start both',{exact:true})).toBeEnabled();
    await a.getByText('Start both',{exact:true}).click();
    await expect(b.locator('output')).toContainText('Starting');
    await a.getByText('Disconnect phone').click();
    await expect(b.getByRole('heading',{name:'Disconnected from Mac'})).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    helper.close();
    await Promise.all([a.close(),b.close()]);
  }
});

test('five simulated minutes schedule exactly 150 bars on each clock with 200 ppm relative drift',async({page})=>{
  const helper=await start({address:'127.0.0.1',port:0,speakers:true});
  try {
    await page.goto(helper.url);
    const result=await page.evaluate(async()=>{
      const {mountSpeaker}=await import('./speaker.mjs');
      const ticks=[], starts=[[],[]],rates=[1.0001,.9999];
      let t=0,index=0;
      window.setInterval=fn=>ticks.push(fn);
      window.AudioContext=class {
        id=index++;
        sampleRate=this.id?44100:48000;
        state='running';
        get currentTime(){return t*rates[this.id];}
        async resume(){}
        async close(){}
        createBuffer(){return {copyToChannel(){}};}
        createBufferSource(){
          const i=this.id;
          return {connect(){},disconnect(){},stop(){},start(at){starts[i].push(at/rates[i]);}};
        }
      };
      const roots=[document.createElement('div'),document.createElement('div')];
      const a=mountSpeaker(roots[0],true), b=mountSpeaker(roots[1],false);
      const link=[0,1].map(i=>({close(){},postMessage(data){link[1-i].onmessage?.({data});}}));
      a.host(()=>{}).pair(link[0]);
      b.join(link[1]);
      for (const r of roots) r.querySelector('button').click();
      await Promise.resolve();
      for(let k=1;k<=3080;k++){
        t=k/10;
        ticks.forEach(fn=>fn());
        if(k===25) roots[0].querySelector('.start').click();
      }
      return {lengths:starts.map(s=>s.length),states:roots.map(r=>r.querySelector('output').textContent),
        worstMs:Math.max(...starts[0].map((at,i)=>Math.abs(at-starts[1][i])*1000))};
    });
    console.log('Synthetic schedule',result);
    expect(result.lengths).toEqual([150,150]);
    expect(result.states).toEqual(['Five minutes complete.','Five minutes complete.']);
    expect(result.worstMs).toBeLessThan(10);
  } finally {helper.close();}
});
