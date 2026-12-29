import {ClockFollower} from './clock.mjs';

// Both roles generate the same local test signals as the offline analyzer.
// Only timing and transport messages cross the link.
export function mountSpeaker(root,mac) {
  const style = document.createElement('style');
  style.textContent = `
    body{margin:0;background:#eae6da;color:#201f1d;font:16px/1.45 system-ui}
    .trial{max-width:570px;margin:auto;padding:clamp(16px,6vw,52px) 18px}
    .trial h1{font-size:clamp(28px,5vw,42px);line-height:1.1;margin:12px 0}
    .trial small{font-weight:750;letter-spacing:2px}
    .trial output{display:block;background:#201f1d;color:#f4c83b;font-weight:600;padding:20px;border-radius:12px;margin:20px 0}
    .trial button{font:inherit;font-weight:700;border:2px solid;border-radius:10px;background:#f5f2ea;min-height:48px;padding:10px 16px;margin:0 6px 8px 0}
    .trial button:enabled{cursor:pointer}.trial button:disabled{opacity:.45}
    .trial button.start:enabled{background:#f4c83b}.trial a{color:inherit}`;
  root.append(style);
  const card = document.createElement('section');
  card.className='trial';
  card.innerHTML=`<small>120 BPM · 5 MINUTES</small><h1>${mac?'Mac · Low clicks':'Follower · High clicks'}</h1>
    <p>Use built-in speakers at moderate volume. Keep both screens awake and visible.</p>
    <output role="status">Pair your other device to begin.</output>
    <span><button disabled>Enable sound</button><button class="start" disabled>${mac?'Start both':'Stop both'}</button></span>
    <p>${mac?'Pair first, then enable sound on both devices. Start a separate recorder before pressing Start both.':'Enable sound here, then start the trial on the Mac. A double click marks each bar.'}</p>
    ${mac?'<p>Use trusted private Wi-Fi only. Timing messages are unencrypted.</p><a href="/measure.html" target="_blank" rel="noopener">Measure a WAV after the trial</a>':''}`;
  root.append(card);
  const controls=card.querySelector('span'), [enable,run]=card.querySelectorAll('button'), status=card.querySelector('output');
  let port, changed, ctx, buffer, clock, interval, last, remoteReady, ready, grid, next, count=0, target, startId=0;
  let pong=0, sent=0, pending=new Map();
  const sources=new Set();
  const frame=()=>Math.round(ctx.currentTime*ctx.sampleRate);
  const send=data=>port?.postMessage(data);
  function display(text) { if(status.textContent!==text) status.textContent=text; }
  function clearPlay() {
    for(const source of sources) {source.stop(); source.disconnect();}
    sources.clear();
    grid=null;
    run.textContent=mac?'Start both':'Stop both';
    run.disabled=true;
  }
  function disconnect() {
    if(!port) return;
    clearInterval(interval);
    clearPlay();
    port.onmessage=null;
    port.close();
    port=null;
    ctx?.close().catch(()=>{});
    ctx=buffer=clock=null;
    ready=remoteReady=false;
    pong=sent=count=startId=0;
    pending.clear();
    enable.disabled=true;
    display('Disconnected. Pair again for a fresh trial.');
    changed?.(false);
  }
  function begin(at,id) {
    grid=at;
    startId=id;
    next=0;
    target=null;
    run.disabled=false;
    run.textContent='Stop both';
  }
  function playBar(at) {
    const source=ctx.createBufferSource();
    source.buffer=buffer;
    source.connect(ctx.destination);
    sources.add(source);
    source.onended=()=>{source.disconnect(); sources.delete(source);};
    source.start(at);
  }
  function schedule() {
    const now=ctx.currentTime;
    const map=mac ? t=>t/ctx.sampleRate : t=>clock.fit().toLocal(t)/ctx.sampleRate;
    const rate=mac?ctx.sampleRate:clock.hostSr;
    const first=map(grid);
    if (next<150) {
      const desired=map(grid+next*2*rate);
      // Correct by no more than 10 ms per two-second bar. Each chirp keeps its pitch.
      const at=target===null?desired:target+Math.max(-.01,Math.min(.01,desired-target));
      if (at-now<.05) return disconnect();
      if (at-now<=.75) {
        playBar(at);
        next++;
        target=at+2;
      }
    }
    if (next===150 && now>=target) {
      clearPlay();
      display('Five minutes complete.');
      return;
    }
    display(now<first?'Starting in '+Math.ceil(first-now)+' s':'Playing · bar '+Math.min(150,Math.floor((now-first)/2)+1)+' of 150');
  }
  function tick() {
    if(!port || performance.now()-last>1800 || (ready && ctx.state!=='running')) return disconnect();
    if(!mac) {
      const id=++sent;
      if(ready) pending.set(id,frame());
      pending.delete(id-20);
      send({id,ready:!!ready,locked:count>=12});
    }
    if(grid!=null) return schedule();
    run.disabled=!(mac && ready && remoteReady);
    if(status.textContent==='Five minutes complete.') return;
    display(!ready?'Connected · enable sound here':!remoteReady?'Waiting for both clocks…':mac?'Ready · start both devices':'Ready · waiting for the Mac');
  }
  function receive({data:m}) {
    if(!m || !port) return;
    if(m.stop===startId && grid!=null) {clearPlay();return;}
    if(!Number.isSafeInteger(m.id) || m.id<=pong) return;
    pong=m.id;
    last=performance.now();
    if(mac) {
      remoteReady=m.locked===true && m.ready===true;
      send({id:m.id,sr:ready?ctx.sampleRate:0,frame:ready?frame():0,grid,run:startId});
    } else if(ready && pending.has(m.id) && Number.isFinite(m.sr) && m.sr>=8000 && m.sr<=192000 &&
              Number.isSafeInteger(m.frame) && m.frame>=0) {
      clock ??= new ClockFollower(ctx.sampleRate,m.sr);
      clock.add(pending.get(m.id),m.frame,frame());
      pending.delete(m.id);
      remoteReady=++count>=12;
      // Let the last scheduled bar finish locally. An explicit Stop still cuts it short.
      if (grid!=null && m.grid===null && next<150) clearPlay();
      if (remoteReady && grid==null && Number.isSafeInteger(m.grid) && m.run>startId) {
        if (m.grid-m.frame<m.sr*.8 || m.grid-m.frame>m.sr*4) return disconnect();
        begin(m.grid,m.run);
      }
    }
  }
  enable.onclick=async()=>{
    enable.disabled=true;
    try {
      const audio=ctx=new AudioContext();
      await audio.resume();
      if(ctx!==audio) return;
      const samples=Trial.bar(mac?'host':'follower',audio.sampleRate);
      buffer=audio.createBuffer(1,samples.length,audio.sampleRate);
      buffer.copyToChannel(samples,0);
      ready=true;
    } catch {disconnect();}
  };
  run.onclick=()=>{
    if(grid!=null) {send({stop:startId});clearPlay();return;}
    if(mac && ready && remoteReady) begin(frame()+ctx.sampleRate*3,startId+1);
  };
  function join(channel) {
    port=channel;
    port.onmessage=receive;
    enable.disabled=false;
    last=performance.now();
    interval=setInterval(tick,100);
    changed?.(true);
    tick();
    return disconnect;
  }
  return {controls,join,host(callback) { changed=callback; return {pair:join,disconnect}; }};
}
