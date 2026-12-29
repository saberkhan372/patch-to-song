import {test,expect} from '@playwright/test';
import {fileURLToPath} from 'node:url';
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

async function mountSyntheticSpeakers(page,{rates=[1,1],latencies=[{},{}],oneWayDelay=0,warmup=2500}={}) {
  // Fulfill the module requests in Playwright so these tests need no listening server.
  const origin='https://speaker.test';
  await page.route(`${origin}/`,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><script src="/trial.js"></script>'}));
  for(const file of ['speaker.mjs','clock.mjs','trial.js']) {
    await page.route(`${origin}/${file}`,route=>route.fulfill({contentType:'text/javascript',
      path:fileURLToPath(new URL(`../${file}`,import.meta.url))}));
  }
  await page.goto(origin);
  await page.evaluate(async({rates,latencies,oneWayDelay})=>{
    const {mountSpeaker}=await import('./speaker.mjs');
    const ticks=new Set(), starts=[[],[]], remoteLatency=new Map(), contexts=[], messages=[];
    let nowMs=0,index=0;
    window.setInterval=fn=>{ticks.add(fn);return fn;};
    window.clearInterval=fn=>ticks.delete(fn);
    Object.defineProperty(performance,'now',{configurable:true,value:()=>nowMs});
    window.AudioContext=class {
      id=index++;
      sampleRate=this.id?44100:48000;
      state='running';
      outputLatency=latencies[this.id].output;
      baseLatency=latencies[this.id].base;
      constructor(){contexts.push(this);}
      get currentTime(){return nowMs/1000*rates[this.id];}
      async resume(){}
      async close(){}
      createBuffer(){return {copyToChannel(){}};}
      createBufferSource(){
        const i=this.id;
        return {connect(){},disconnect(){},stop(){},start(at){
          starts[i].push({at:at/rates[i],lead:at-nowMs/1000*rates[i]});
        }};
      }
    };
    const roots=['host','follower'].map(id=>{
      const root=document.createElement('div');
      root.id=id;
      document.body.append(root);
      return root;
    });
    const host=mountSpeaker(roots[0],true), follower=mountSpeaker(roots[1],false);
    const link=roots.map((_,i)=>({close(){},postMessage(data){
      if('outLat' in data && remoteLatency.has(i)) data={...data,outLat:remoteLatency.get(i)};
      const deliver=()=>link[1-i].onmessage?.({data});
      if(oneWayDelay) messages.push({at:nowMs+oneWayDelay,deliver});
      else deliver();
    }}));
    host.host(()=>{}).pair(link[0]);
    follower.join(link[1]);
    function tick(elapsed=100) {
      nowMs+=elapsed;
      while(messages[0]?.at<=nowMs) messages.shift().deliver();
      ticks.forEach(fn=>fn());
    }
    window.trial={
      starts,remoteLatency,contexts,tick,
      setDelay(ms){oneWayDelay=ms;},
      get now(){return nowMs/1000;},
      advance(ms){for(let left=ms;left>0;left-=100) tick(Math.min(left,100));}
    };
  },{rates,latencies,oneWayDelay});
  for (const role of ['host','follower']) await page.locator(`#${role}`).getByRole('button',{name:'Enable sound'}).click();
  await page.evaluate(ms=>trial.advance(ms),warmup);
}

const moveSlider=(slider,value)=>slider.evaluate((input,ms)=>{
  input.value=ms;
  input.dispatchEvent(new Event('input',{bubbles:true}));
},value);

test('five simulated minutes schedule exactly 150 bars on each clock with 200 ppm relative drift',async({page})=>{
  await mountSyntheticSpeakers(page,{rates:[1.0001,.9999]});
  await page.getByRole('button',{name:'Start both'}).click();
  await page.evaluate(()=>trial.advance(305500));
  const [host,follower]=await page.evaluate(()=>trial.starts);
  expect(host).toHaveLength(150);
  expect(follower).toHaveLength(150);
  await expect(page.getByRole('status')).toHaveText(['Five minutes complete.','Five minutes complete.']);
  expect(Math.max(...host.map(({at},i)=>Math.abs(at-follower[i].at)*1000))).toBeLessThan(10);
});

test('reported output latency advances the follower and trim shifts subsequent bars',async({page})=>{
  await mountSyntheticSpeakers(page,{latencies:[{output:.01,base:.05},{output:.04,base:.06}]});
  await expect(page.locator('.latency')).toHaveText(Array(2).fill('Audio latency: Mac 10 ms · Follower 40 ms (comp −30 ms)'));
  const slider=page.getByRole('slider',{name:'Trim −100..+100 ms · negative plays earlier'});
  await expect(slider).toHaveValue('0');
  await page.getByRole('button',{name:'Start both'}).click();
  await page.evaluate(()=>trial.advance(3000));
  await moveSlider(slider,25);
  await page.evaluate(()=>trial.advance(2000));
  await moveSlider(slider,-20);
  await page.evaluate(()=>trial.advance(2000));
  await page.getByRole('button',{name:'+1 ms',exact:true}).click();
  await expect(slider).toHaveValue('-19');
  await page.getByRole('button',{name:'−1 ms',exact:true}).click();
  await expect(slider).toHaveValue('-20');
  await page.getByRole('button',{name:'Reset 0 ms'}).click();
  await page.evaluate(()=>trial.advance(2000));
  const [host,follower]=await page.evaluate(()=>trial.starts);
  const offsets=host.map(({at},i)=>follower[i].at-at);
  expect(offsets).toHaveLength(4);
  expect(Math.abs(offsets[0]+.03)).toBeLessThan(.004);
  expect(Math.abs(offsets[1]-offsets[0]-.020)).toBeLessThan(.001);
  expect(Math.abs(offsets[2]-offsets[0])).toBeLessThan(.001);
  expect(Math.abs(offsets[3]-offsets[0])).toBeLessThan(.001);
  expect(follower.every(({lead})=>lead>=.05 && lead<=.75)).toBe(true);
});

test('invalid and out-of-range latency reports are bounded before scheduling',async({page})=>{
  await mountSyntheticSpeakers(page,{latencies:[{output:0,base:.01},{output:.4,base:.03}]});
  const host=page.locator('#host'), follower=page.locator('#follower');
  await expect(page.locator('.latency')).toHaveText(Array(2).fill('Audio latency: Mac 10 ms · Follower 250 ms (comp −240 ms)'));
  await page.evaluate(()=>{
    trial.remoteLatency.set(0,1);
    trial.remoteLatency.set(1,-.5);
    trial.tick();
  });
  await expect(host.locator('.latency')).toHaveText('Audio latency: Mac 10 ms · Follower 0 ms (comp +10 ms)');
  await expect(follower.locator('.latency')).toHaveText('Audio latency: Mac 250 ms · Follower 250 ms (comp 0 ms)');
  await page.evaluate(()=>{
    trial.remoteLatency.set(0,Infinity);
    trial.remoteLatency.set(1,'0.04');
    trial.tick();
  });
  await expect(host.locator('.latency')).toHaveText('Audio latency: Mac 10 ms · Follower 0 ms (comp +10 ms)');
  await expect(follower.locator('.latency')).toHaveText('Audio latency: Mac 0 ms · Follower 250 ms (comp −250 ms)');
  const slider=follower.getByRole('slider');
  await slider.press('Home');
  await follower.getByRole('button',{name:'−1 ms',exact:true}).click();
  await expect(slider).toHaveValue('-100');
  await host.getByRole('button',{name:'Start both'}).click();
  await page.evaluate(()=>trial.advance(3000));
  const [[macBar],[followerBar]]=await page.evaluate(()=>trial.starts);
  expect(Math.abs(followerBar.at-macBar.at+.35)).toBeLessThan(.004);
  expect(followerBar.lead).toBeGreaterThan(.05);
  await follower.getByRole('button',{name:'Stop both'}).click();
  await page.evaluate(()=>trial.tick());
  await host.getByRole('button',{name:'Start both'}).click();
  await page.evaluate(()=>{
    trial.advance(1500); // Accept the grid, then miss the first bar without losing the heartbeat.
    trial.tick(1200);
  });
  await expect(follower.getByRole('status')).toContainText('Disconnected');
  expect(await page.evaluate(()=>trial.starts[1].length)).toBe(1);
});

test('latency estimates refresh on both devices during a run',async({page})=>{
  await mountSyntheticSpeakers(page,{latencies:[{base:.01},{base:.03}]});
  await expect(page.locator('.latency')).toHaveText(Array(2).fill('Audio latency: Mac 10 ms · Follower 30 ms (comp −20 ms)'));
  await page.getByRole('button',{name:'Start both'}).click();
  await page.evaluate(()=>trial.advance(3000));
  await page.evaluate(()=>{
    trial.contexts[0].outputLatency=.02;
    trial.contexts[1].outputLatency=.10;
    trial.advance(2000);
  });
  await expect(page.locator('.latency')).toHaveText(Array(2).fill('Audio latency: Mac 20 ms · Follower 100 ms (comp −80 ms)'));
  const [host,follower]=await page.evaluate(()=>trial.starts);
  expect(follower).toHaveLength(2);
  const offsets=host.map(({at},i)=>follower[i].at-at);
  expect(offsets[1]-offsets[0]).toBeCloseTo(-.01,3);
});

test('clock lock waits for 12 replies and a steady recent median RTT',async({page})=>{
  await mountSyntheticSpeakers(page,{oneWayDelay:100});
  const start=page.getByRole('button',{name:'Start both'});
  const high='High Wi-Fi jitter (200 ms RTT) · waiting for steady clock…';
  await expect(page.getByRole('status')).toHaveText([high,high]);
  await expect(start).toBeDisabled();
  await page.evaluate(()=>{
    trial.setDelay(0);
    trial.advance(300);
  });
  await expect(start).toBeDisabled();
  await page.evaluate(()=>trial.advance(300));
  await expect(start).toBeEnabled();
  await page.evaluate(()=>{
    trial.setDelay(100);
    trial.advance(1200);
  });
  await expect(page.getByRole('status')).toHaveText([high,high]);
  await expect(start).toBeDisabled();

  await mountSyntheticSpeakers(page,{warmup:1100});
  const freshStart=page.getByRole('button',{name:'Start both'});
  await expect(freshStart).toBeDisabled();
  await page.evaluate(()=>trial.advance(300));
  await expect(freshStart).toBeEnabled();
});

test('extreme trim changes slew once per bar and defer advances near the deadline',async({page})=>{
  await mountSyntheticSpeakers(page);
  const slider=page.getByRole('slider'), value=page.locator('.trim-value');
  await moveSlider(slider,100);
  await page.getByRole('button',{name:'Start both'}).click();
  await page.evaluate(()=>trial.advance(3000));
  await expect(value).toHaveText('+100 ms');
  await moveSlider(slider,-100);
  await expect(value).toHaveText('+100 ms applied · −100 ms target');
  await page.evaluate(()=>trial.advance(2000));
  await expect(value).toHaveText('+80 ms applied · −100 ms target');

  await page.evaluate(()=>{
    const at=trial.starts[1][1].at+2;
    const hostAt=trial.starts[0][1].at+2;
    trial.advance((hostAt-.72-trial.now)*1000); // Schedule the host bar before delaying the next tick.
    trial.tick((at-.06-trial.now)*1000);
  });
  await expect(value).toHaveText('+80 ms applied · −100 ms target');
  await page.evaluate(()=>trial.advance(2000));
  await expect(value).toHaveText('+60 ms applied · −100 ms target');
  await page.evaluate(()=>trial.advance(16000));
  await expect(value).toHaveText('−100 ms');
  const [host,follower]=await page.evaluate(()=>trial.starts);
  expect(follower).toHaveLength(12);
  expect(follower.every(({lead})=>lead>=.05 && lead<=.75)).toBe(true);
  expect(follower[0].at-host[0].at).toBeCloseTo(.1,2);
  expect(follower.at(-1).at-host.at(-1).at).toBeCloseTo(-.1,2);
  expect(Math.min(...follower.slice(1).map(({at},i)=>at-follower[i].at))).toBeGreaterThan(1.979);
});
