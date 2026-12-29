const {SongEngine}=require('./engine.js');
const assert=require('node:assert/strict');
function launch(sr,lagMs) {
 const events=[]; let frame=0;
 const e=new SongEngine(sr,m=>{if(m.t==='bar')events.push(frame*1000/sr)});
 e.msg({t:'patch',patch:{p:{on:0,notes:Array(8).fill(0),lfoRate:2,lfoShape:0,envA:.01,envD:.2,envS:.5,envR:.1,oscTune:0,oscMod:0,oscWave:0,filtCut:800,filtRes:.2,filtMod:0,filtMode:0,ampLevel:.8,outVol:.7},cables:['osc.out>out.in']}});
 e.msg({t:'set',v:{bpm:120,pats:[[0]],song:[]}});
 const a=new Float32Array(128);
 const advance=n=>{for(let i=0;i<n;i++,frame++)e.render(a,1)};
 advance(lagMs*sr/1000);e.msg({t:'play',mode:'loop'});advance(sr*16+128);
 return events;
}
const a=launch(44100,0),b=launch(48000,80);
const offsets=a.map((v,i)=>b[i]-v);
console.log('Two local engines at 120 BPM, imposed 80 ms late start, no clock drift simulated. Bar offsets in ms',offsets);
assert.equal(offsets.length,9);assert.ok(offsets.every(d=>Math.abs(d-80)<.01));
