// Test-only. Experimental worklet and synthetic clicks never enter the Remote server's asset lists.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { start } from '../wireless.mjs';
test.use({channel:'chrome'});
test('two muted browser engines schedule a shared start via the approved relay',async ({browser}) => {
  test.setTimeout(35000);
  const helper = await start({address:'127.0.0.1',port:0});
  const pages = [], errors = [];
  const experiment = path => readFile(new URL('../../claude/'+path,import.meta.url),'utf8');
  const engine = await experiment('engine.js');
  const clock = await experiment('sync/clock.cjs');
  const observer = `
    registerProcessor('observe',class extends AudioWorkletProcessor {
      process(inputs,outputs) {
        const a = inputs[0][0];
        if (a) for (let i=0;i<a.length;i++) if(Math.abs(a[i])>.01 && (this.last==null || currentFrame+i-this.last>sampleRate)) {
          this.last=currentFrame+i;
          this.port.postMessage(this.last);
        }
        outputs[0][0].fill(0);
        return true;
      }
    });`;
  async function participant(url,sr) {
    const page = await browser.newPage();
    pages.push(page);
    page.on('pageerror',err => errors.push(err.message));

    await page.route('**/app.js',r=>r.fulfill({contentType:'text/javascript',body:''}));
    await page.route('**/phone.mjs',r=>r.fulfill({contentType:'text/javascript',body:''}));
    await page.route('https://fonts.googleapis.com/**',r=>r.abort());
    await page.goto(url);
    await page.evaluate(()=>{document.body.innerHTML='<button>Start</button>';});
    await page.addScriptTag({content:'const module = {};\n'+clock+'\nwindow.ClockFollower=ClockFollower;'});
    await page.click('button');
    await page.evaluate(async ({sr,source}) => {
      const c = new AudioContext({sampleRate:sr});
      await c.resume();
      const moduleUrl=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      try { await c.audioWorklet.addModule(moduleUrl); } finally { URL.revokeObjectURL(moduleUrl); }
      const node = new AudioWorkletNode(c,'song-engine'), monitor = new AudioWorkletNode(c,'observe');
      node.connect(monitor).connect(c.destination);
      const msg = m => node.port.postMessage(m);
      msg({t:'patch',patch:{p:{on:0,notes:Array(8).fill(0),lfoRate:2,envA:.01,envD:.2,envS:.5,envR:.1,oscTune:0,oscMod:0,oscWave:0,filtCut:800,filtRes:.2,filtMod:0,filtMode:0,ampLevel:0,outVol:.7},cables:[]}});
      msg({t:'sample',id:'a',d:new Float32Array(96).fill(.8),sr});
      msg({t:'set',v:{bpm:120,patchOn:false,pads:[{sid:'a',start:0,end:1,semi:0,gain:1}],pats:[[1]]}});
      const ws = new WebSocket('ws://'+location.host+'/link');
      const send = data => ws.send(JSON.stringify(data));
      const frame = () => Math.round(c.currentTime*sr);
      const hits = window.hits = [];
      monitor.port.onmessage = e => hits.push({frame:e.data,observed:performance.timeOrigin+performance.now()});
      const follower = location.hash.length>1;
      const clock = new window.ClockFollower(sr,48000);
      let timer, first, scheduled = false;
      window.teardown = async () => {
        clearInterval(timer);
        ws.close();
        for(const n of [node,monitor]) { n.port.close(); n.disconnect(); }
        await c.close();
      };
      ws.onopen = () => { if (follower) send({join:location.hash.slice(1)}); };
      ws.onmessage = event => {
        const m=JSON.parse(event.data);
        if (m.url) window.invite=m.url;
        if (m.code) window.code=m.code;
        if (m.paired) {
          if (follower) timer=setInterval(()=>send({frame:{t0:frame()}}),100);
          else {
            first=frame()+sr*3;
            msg({t:'play',mode:'loop',at:first,run:1});
          }
        }
        if (!m.frame) return;
        const {t0,host,at}=m.frame;
        if (!follower) return send({frame:{t0,host:frame(),at:first}});
        clock.add(t0,host,frame());
        const fit=clock.fit();
        if (!fit || clock.p.length<12) return;
        const local=fit.toLocal(at);
        if (!scheduled) {
          scheduled=true;
          msg({t:'play',mode:'loop',at:local,run:1});
        }
        msg({t:'sync',run:1,bar:0,at:local,len:96000*fit.rate});
      };
      window.approve=()=>send({approve:window.code});
    },{sr,source:engine+observer});
    return page;
  }
  try {
    const a=await participant(new URL('/',helper.url).href,48000);
    await a.waitForFunction(()=>window.invite,null,{timeout:3000});
    const b=await participant(await a.evaluate(()=>window.invite),44100);
    for(const p of pages) await p.waitForFunction(()=>window.code,null,{timeout:3000});
    expect(await a.evaluate(()=>window.code)).toEqual(await b.evaluate(()=>window.code));
    await a.evaluate(()=>window.approve());
    await Promise.all(pages.map(p=>p.waitForFunction(()=>hits.length>=4,null,{timeout:15500})));
    const [host,follower]=await Promise.all(pages.map(p=>p.evaluate(()=>hits.slice(0,4))));
    for(const [list,sr] of [[host,48000],[follower,44100]]) {
      for (let i=1;i<4;i++) expect(Math.abs((list[i].frame-list[i-1].frame)/sr-2)).toBeLessThan(.02);
    }
    const gaps=host.map((h,i)=>Math.round(follower[i].observed-h.observed));
    console.log('Observer delivery differences in ms (includes browser scheduling)',gaps);
    expect(Math.max(...gaps.map(Math.abs))).toBeLessThan(500);
    expect(errors).toEqual([]);
  } finally {
    for(const p of pages) {
      if (!p.isClosed()) await p.evaluate(()=>window.teardown?.());
      await p.close();
    }
    helper.close();
  }
});
