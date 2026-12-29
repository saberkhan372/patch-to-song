import {ClockFollower} from './clock.mjs';

const clampLatency=value=>Number.isFinite(value)?Math.max(0,Math.min(.25,value)):0;

function readLatency(ctx) {
  const output=clampLatency(ctx.outputLatency);
  return output>0?output:clampLatency(ctx.baseLatency);
}

const latencyMs=seconds=>seconds===null?'—':`${Math.round(seconds*1000)} ms`;
const signed=value=>value<0?`−${-value}`:value>0?`+${value}`:'0';
const MAX_LOCK_RTT_MS=150;
const MAX_TRIM_STEP_MS=20;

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
    .trial .latency,.trial .trim-value{font-variant-numeric:tabular-nums}
    .trial .trim{border:1px solid;border-radius:12px;margin:12px 0;padding:12px}
    .trial .trim input{display:block;width:100%;margin:12px 0;accent-color:#201f1d}
    .trial button.start:enabled{background:#f4c83b}.trial a{color:inherit}`;
  root.append(style);
  const card = document.createElement('section');
  card.className='trial';
  card.innerHTML=`<small>120 BPM · 5 MINUTES</small><h1>${mac?'Mac · Low clicks':'Follower · High clicks'}</h1>
    <p>Use built-in speakers at moderate volume. Keep both screens awake and visible.</p>
    <output role="status">Pair your other device to begin.</output>
    <span><button disabled>Enable sound</button><button class="start" disabled>${mac?'Start both':'Stop both'}</button></span>
    <p class="latency" hidden></p>
    ${mac?'':`<fieldset class="trim" hidden>
      <legend>Follower manual trim</legend>
      <label>Trim −100..+100 ms · negative plays earlier
        <input type="range" min="-100" max="100" step="1" value="0">
      </label>
      <p class="trim-value">0 ms</p>
      <button type="button">−1 ms</button><button type="button">+1 ms</button><button type="button">Reset 0 ms</button>
    </fieldset>`}
    <p>${mac?'Pair first, then enable sound on both devices. Start a separate recorder before pressing Start both.':'Enable sound here, then start the trial on the Mac. A double click marks each bar.'}</p>
    ${mac?'<p>Use trusted private Wi-Fi only. Timing messages are unencrypted.</p><a href="/measure.html" target="_blank" rel="noopener">Measure a WAV after the trial</a>':''}`;
  root.append(card);
  const controls=card.querySelector('span'), [enable,run]=card.querySelectorAll('button'), status=card.querySelector('output');
  const latency=card.querySelector('.latency'), trim=card.querySelector('.trim');
  const trimSlider=trim?.querySelector('input'), trimValue=trim?.querySelector('.trim-value');
  let port, changed, ctx, buffer, clock, interval, last, remoteReady, ready, grid, next, count=0, target, startId=0;
  let hostOutLat=null, followerOutLat=null, trimMs=0, appliedTrimMs=0;
  let pong=0, sent=0, medianRtt=null;
  const pending=new Map(), recentRtts=[];
  const sources=new Set();
  const frame=()=>Math.round(ctx.currentTime*ctx.sampleRate);
  const send=data=>port?.postMessage(data);
  const compensation=()=> (hostOutLat??0)-(followerOutLat??0);
  function displayTrim() {
    if(!trimSlider) return;
    const label=appliedTrimMs===trimMs
      ? `${signed(trimMs)} ms`
      : `${signed(appliedTrimMs)} ms applied · ${signed(trimMs)} ms target`;
    trimSlider.setAttribute('aria-valuetext',label);
    trimValue.textContent=label;
  }
  if(trim) {
    const [decrease,increase,reset]=trim.querySelectorAll('button');
    function setTrim(ms) {
      trimSlider.value=ms;
      trimMs=trimSlider.valueAsNumber;
      if(grid==null) appliedTrimMs=trimMs;
      displayTrim();
    }
    trimSlider.oninput=()=>setTrim(trimSlider.value);
    decrease.onclick=()=>setTrim(trimMs-1);
    increase.onclick=()=>setTrim(trimMs+1);
    reset.onclick=()=>setTrim(0);
    setTrim(0);
  }
  function displayLatency() {
    if(!ready) return;
    const correction=hostOutLat===null||followerOutLat===null?'':` (comp ${signed(Math.round(compensation()*1000))} ms)`;
    const text=`Audio latency: Mac ${latencyMs(hostOutLat)} · Follower ${latencyMs(followerOutLat)}${correction}`;
    if(latency.textContent!==text) latency.textContent=text;
    latency.hidden=false;
  }
  function display(text) { if(status.textContent!==text) status.textContent=text; }
  function clearPlay() {
    for(const source of sources) {source.stop(); source.disconnect();}
    sources.clear();
    grid=null;
    appliedTrimMs=trimMs;
    displayTrim();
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
    hostOutLat=followerOutLat=null;
    latency.hidden=true;
    if(trim) trim.hidden=true;
    pong=sent=count=startId=0;
    medianRtt=null;
    recentRtts.length=0;
    pending.clear();
    enable.disabled=true;
    display('Disconnected. Pair again for a fresh trial.');
    changed?.(false);
  }
  function begin(at,id) {
    appliedTrimMs=trimMs;
    displayTrim();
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
    const comp=mac?0:compensation();
    const first=map(grid)+comp+appliedTrimMs/1000;
    if (next<150) {
      const desired=map(grid+next*2*rate)+comp;
      // Correct by no more than 10 ms per two-second bar. Each chirp keeps its pitch.
      const corrected=target===null?desired:target+Math.max(-.01,Math.min(.01,desired-target));
      const step=Math.max(-MAX_TRIM_STEP_MS,Math.min(MAX_TRIM_STEP_MS,trimMs-appliedTrimMs));
      const currentAt=corrected+appliedTrimMs/1000;
      let at=corrected+(appliedTrimMs+step)/1000;
      // Defer an advance if it would make an otherwise schedulable bar late.
      const deferTrim=at-now<.05 && currentAt-now>=.05;
      if(deferTrim) at=currentAt;
      if(at-now<.05) return disconnect();
      if (at-now<=.75) {
        playBar(at);
        if(step && !deferTrim) {
          appliedTrimMs+=step;
          displayTrim();
        }
        next++;
        target=(next===150?at:corrected)+2;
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
    if(ready) {
      if(mac) hostOutLat=readLatency(ctx);
      else followerOutLat=readLatency(ctx);
      displayLatency();
    }
    if(!mac) {
      const id=++sent;
      if(ready) pending.set(id,{frame:frame(),time:performance.now()});
      pending.delete(id-20);
      send({id,ready:!!ready,locked:!!remoteReady,rtt:medianRtt,outLat:followerOutLat??0});
    }
    if(grid!=null) return schedule();
    run.disabled=!(mac && ready && remoteReady);
    if(status.textContent==='Five minutes complete.') return;
    if(!ready) display('Connected · enable sound here');
    else if(medianRtt>MAX_LOCK_RTT_MS) display(`High Wi-Fi jitter (${Math.round(medianRtt)} ms RTT) · waiting for steady clock…`);
    else if(!remoteReady) display('Waiting for both clocks…');
    else display(mac?'Ready · start both devices':'Ready · waiting for the Mac');
  }
  function receive({data:m}) {
    if(!m || !port) return;
    if(m.stop===startId && grid!=null) {clearPlay();return;}
    if(!Number.isSafeInteger(m.id) || m.id<=pong) return;
    pong=m.id;
    last=performance.now();
    if(mac) {
      medianRtt=Number.isFinite(m.rtt) && m.rtt>=0?m.rtt:null;
      remoteReady=m.locked===true && m.ready===true && medianRtt!==null && medianRtt<=MAX_LOCK_RTT_MS;
      followerOutLat=m.ready===true?clampLatency(m.outLat):null;
      displayLatency();
      send({id:m.id,sr:ready?ctx.sampleRate:0,frame:ready?frame():0,grid,run:startId,outLat:hostOutLat??0});
    } else if(ready && pending.has(m.id) && Number.isFinite(m.sr) && m.sr>=8000 && m.sr<=192000 &&
              Number.isSafeInteger(m.frame) && m.frame>=0) {
      clock ??= new ClockFollower(ctx.sampleRate,m.sr);
      const ping=pending.get(m.id);
      clock.add(ping.frame,m.frame,frame());
      pending.delete(m.id);
      recentRtts.push(last-ping.time);
      if(recentRtts.length>8) recentRtts.shift();
      const sorted=[...recentRtts].sort((a,b)=>a-b), middle=Math.floor(sorted.length/2);
      medianRtt=(sorted[middle]+sorted[Math.floor((sorted.length-1)/2)])/2;
      hostOutLat=clampLatency(m.outLat);
      displayLatency();
      remoteReady=++count>=12 && medianRtt<=MAX_LOCK_RTT_MS;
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
      if(mac) hostOutLat=readLatency(audio);
      else followerOutLat=readLatency(audio);
      ready=true;
      displayLatency();
      if(trim) trim.hidden=false;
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
