import { test, expect } from './app-fixture.mjs';
test('worklet starts two contexts at an agreed frame and steers', async ({ page, appURL }) => {
  await page.goto(appURL);
  const r = await page.evaluate(async () => {
    const go = async (sr, sync) => {
      const c = new OfflineAudioContext(1, sr * 9, sr); await c.audioWorklet.addModule('/engine.js');
      const n = new AudioWorkletNode(c, 'song-engine'); n.connect(c.destination); const s = m => n.port.postMessage(m);
      const d = new Float32Array(96).fill(.8);
      s({ t: 'patch', patch: { p: { on: 0, notes: Array(8).fill(0), lfoRate: 2, lfoShape: 0, envA: .01, envD: .2, envS: .5, envR: .1, oscTune: 0, oscMod: 0, oscWave: 0, filtCut: 800, filtRes: .2, filtMod: 0, filtMode: 0, ampLevel: .8, outVol: .7 }, cables: ['osc.out>out.in'] } });
      s({ t: 'sample', id: 'a', d, sr }); s({ t: 'set', v: { bpm: 120, patchOn: false, pads: [{ sid: 'a', start: 0, end: 1, semi: 0, gain: 1 }], pats: [[1]] } });
      s({ t: 'play', mode: 'loop', at: sr, run: 1 }); if (sync) s({ t: 'sync', run: 1, bar: 0, at: sr, len: sr * 2 * 1.0002 });
      await new Promise(r => setTimeout(r, 200)); const b = (await c.startRendering()).getChannelData(0), hits = []; let q = 1e9;
      for (let i = 0; i < b.length; i++) { if (Math.abs(b[i]) > .01) { if (q > sr * .02) hits.push(i / sr); q = 0; } else q++; } return hits;
    };
    // Live context: schedule against its own running clock, after it has been going a while
    const live = async () => { const c = new AudioContext(); await c.audioWorklet.addModule('/engine.js'); const n = new AudioWorkletNode(c, 'song-engine'); n.connect(c.destination); let bar; n.port.onmessage = e => { if (e.data.t === 'bar' && bar == null) bar = c.currentTime; };
      n.port.postMessage({ t: 'patch', patch: { p: { on: 0, notes: Array(8).fill(0), lfoRate: 2, envA: .01, envD: .2, envS: .5, envR: .1, oscTune: 0, oscMod: 0, oscWave: 0, filtCut: 800, filtRes: .2, filtMod: 0, filtMode: 0, ampLevel: 0, outVol: 0 }, cables: [] } });
      await new Promise(r => setTimeout(r, 700)); const at = c.currentTime + .5; n.port.postMessage({ t: 'play', mode: 'loop', at: at * c.sampleRate }); await new Promise(r => setTimeout(r, 1200)); return { state: c.state, off: bar - at, asked: at }; };
    return { a: await go(44100), b: await go(48000), c: await go(48000, true), live: await live() };
  });
  console.log(JSON.stringify(r));
  r.a.forEach((t, i) => expect(Math.abs(t - r.b[i])).toBeLessThan(5e-5)); expect(r.a[0]).toBe(1); expect(r.a.length).toBe(4);
  expect(r.c[3] - 7).toBeGreaterThan(.001); expect(Math.abs(r.live.off)).toBeLessThan(.05);
});
