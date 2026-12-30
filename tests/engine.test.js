const test = require('node:test');
const assert = require('node:assert/strict');
const { SongEngine, SCALES, degToOct } = require('../engine.js');

const sr = 44100, bar = sr * 2; // 120 BPM
function patch(tune = 0) {
  return {
    p: { on: 255, notes: Array(8).fill(0), lfoRate: 2, lfoShape: 0,
      envA: .01, envD: .2, envS: .5, envR: .1, oscTune: tune, oscMod: 0,
      oscWave: 0, filtCut: 800, filtRes: .2, filtMod: 0, filtMode: 0,
      ampLevel: .8, outVol: .7 },
    cables: ['osc.out>out.in']
  };
}
function start(mode = 'loop') {
  const events = [];
  const e = new SongEngine(sr, m => { if (m.t !== 'snap') events.push(m); });
  e.msg({ t: 'patch', patch: patch() });
  e.msg({ t: 'set', v: { bpm: 120, pats: [[0], [0]],
    song: [0, 1].map(pat => ({ pat, bars: 1, mute: 0 })) } });
  e.msg({ t: 'play', mode });
  function run(n) {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i += 128) {
      const chunk = out.subarray(i, i + 128);
      e.render(chunk, chunk.length);
    }
    return out;
  }
  return { e, run, events };
}

test('queued pattern waits for the next bar', () => {
  const { e, run, events } = start();
  run(128);
  e.msg({ t: 'queue', pat: 1 });
  run(bar - 128);
  assert.equal(e.cur, 0);
  run(1);
  assert.deepEqual(events.map(m => m.pat), [0, 1]);
});

test('capture preserves the starting patch across a mid-bar edit', () => {
  const { e, run, events } = start();
  run(bar / 2);
  e.msg({ t: 'patch', patch: patch(12) });
  run(bar / 2 + 128);
  e.msg({ t: 'capture', beats: 4, src: 'patch' });
  const clip = events.at(-1);
  assert.equal(clip.d.length, bar);
  assert.ok(clip.d.every(Number.isFinite) && clip.d.some(x => x > .01));
  assert.deepEqual(JSON.parse(clip.patch), patch());
  assert.equal(clip.changed, true);
});

test('song excludes the live oscillator and stops at the end', () => {
  const { run, events } = start('song');
  assert.ok(run(bar * 2 + 128).every(x => x === 0));
  assert.deepEqual(events.map(m => m.t), ['bar', 'bar', 'stopped']);
});

test('removing the playing final part stops the song once and it can replay', () => {
  const { e, run, events } = start('song');
  const stops = () => events.filter(m => m.t === 'stopped');
  run(bar + 128);
  assert.equal(e.block, 1);
  e.msg({ t: 'set', v: { song: e.song.slice(0, 1) } });
  assert.ok(run(bar).every(Number.isFinite));
  assert.equal(stops().length, 1);
  assert.equal(stops()[0].cut, true);
  assert.equal(e.playing, false);

  events.length = 0;
  e.msg({ t: 'play', mode: 'song', run: 99 });
  run(bar + 128);
  assert.deepEqual(events.map(m => m.t), ['bar', 'stopped']);
  assert.equal(stops()[0].cut, false);
  assert.equal(stops()[0].run, 99);
});

test('removing an earlier part while a later one plays lets the playing part finish cleanly', () => {
  const { e, run, events } = start('song');
  const parts = [{ id: 'a', pat: 0, bars: 1, mute: 0 }, { id: 'b', pat: 1, bars: 1, mute: 0 }, { id: 'c', pat: 0, bars: 1, mute: 0 }];
  e.msg({ t: 'set', v: { song: parts } });
  e.msg({ t: 'play', mode: 'song', run: 2 });
  run(bar * 2 + 128); // now in part 'c' (index 2)
  assert.equal(e.blockId, 'c');
  e.msg({ t: 'set', v: { song: parts.slice(1) } }); // remove 'a'; 'c' shifts to index 1
  assert.equal(e.playing, true);
  assert.equal(e.block, 1);
  assert.ok(run(bar).every(Number.isFinite));
  const stops = events.filter(m => m.t === 'stopped');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].cut, false);
});

test('removing the playing middle part halts immediately with cut=true', () => {
  const { e, run, events } = start('song');
  const parts = [{ id: 'a', pat: 0, bars: 1, mute: 0 }, { id: 'b', pat: 1, bars: 1, mute: 0 }, { id: 'c', pat: 0, bars: 1, mute: 0 }];
  e.msg({ t: 'set', v: { song: parts } });
  e.msg({ t: 'play', mode: 'song', run: 3 });
  run(bar + 128); // now in part 'b' (index 1)
  assert.equal(e.blockId, 'b');
  e.msg({ t: 'set', v: { song: [parts[0], parts[2]] } }); // remove 'b' while playing
  assert.equal(e.playing, false);
  const stops = events.filter(m => m.t === 'stopped');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].cut, true);
  assert.ok(run(bar).every(Number.isFinite));
});

test('shortening the playing part below its current bar halts cleanly with cut=true', () => {
  const { e, run, events } = start('song');
  const parts = [{ id: 'a', pat: 0, bars: 2, mute: 0 }, { id: 'b', pat: 1, bars: 1, mute: 0 }];
  e.msg({ t: 'set', v: { song: parts } });
  e.msg({ t: 'play', mode: 'song', run: 4 });
  run(bar + 128); // bar 2 of 'a' (blockBar = 1)
  e.msg({ t: 'set', v: { song: [{ id: 'a', pat: 0, bars: 1, mute: 0 }, parts[1]] } });
  assert.equal(e.playing, false);
  const stops = events.filter(m => m.t === 'stopped');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].cut, true);
});

test('cable probe silences cleanly on stop even while stopped', () => {
  const { e, run } = start('loop');
  e.msg({ t: 'stop' });
  e.msg({ t: 'probe', out: 'lfo.out' });
  const loud = run(2048);
  assert.ok(loud.some(x => Math.abs(x) > .05), 'probe tone should be audible while active');
  e.msg({ t: 'stop' });
  run(4096); // let probeAmt smooth back to 0
  const quiet = run(1024);
  assert.ok(quiet.every(x => Math.abs(x) < 1e-3), 'probe tone should settle to silence after stop');
});

test('recent (Earlier) exports finite audio segments and patch history', () => {
  const { e, run, events } = start('loop');
  run(bar * 2 + 256);
  e.msg({ t: 'recent', src: 'patch' });
  run(bar); // drain sendPiece chunks
  const meta = events.find(m => m.t === 'recent');
  const pieces = events.filter(m => m.t === 'piece');
  assert.ok(meta && meta.segs.length >= 2);
  assert.ok(pieces.length >= 1 && pieces.at(-1).done === true);
  assert.ok(pieces.every(p => p.d.every(Number.isFinite)));
  assert.deepEqual(JSON.parse(meta.segs[0].patch), patch());
});

test('offline song render with pad sample produces finite non-silent audio', () => {
  const { e, run, events } = start('song');
  const kick = new Float32Array(1024).fill(0.5);
  e.msg({ t: 'sample', id: 'k', d: kick, sr });
  e.msg({ t: 'set', v: {
    pads: [{ sid: 'k', start: 0, end: 1, semi: 0, gain: 0.9, rev: false }],
    pats: [[1], [0]],
    song: [{ pat: 0, bars: 1, mute: 0 }]
  } });
  e.msg({ t: 'play', mode: 'song' });
  const out = run(bar + 256);
  assert.ok(out.every(Number.isFinite));
  assert.ok(out.some(x => Math.abs(x) > .1));
  assert.equal(events.filter(m => m.t === 'stopped').length, 1);
});

test('live take streams master mix chunks cleanly, excludes probe tone, and flushes on stop', () => {
  const { e, run, events } = start('loop');
  e.msg({ t: 'take', on: true });
  run(5000);
  // Probe a control cable mid-take; mix should remain live music, not probe sine
  e.msg({ t: 'probe', out: 'lfo.out' });
  run(2000);
  e.msg({ t: 'probe', out: null });
  e.msg({ t: 'take', on: false });
  run(512); // should emit no further chunks after stop
  const chunks = events.filter(m => m.t === 'takeChunk');
  assert.equal(chunks.length, 2); // 4096 + 2904
  assert.equal(chunks[0].done, false);
  assert.equal(chunks[1].done, true);
  assert.equal(chunks[1].cap, false);
  const total = chunks.reduce((a, c) => a + c.d.length, 0);
  assert.equal(total, 7000);
  assert.ok(chunks.every(c => c.d.every(Number.isFinite)));
  assert.ok(chunks[0].d.some(x => Math.abs(x) > .05));
});

test('live take automatically flushes with cap=true when reaching takeMax', () => {
  const { e, run, events } = start('loop');
  e.takeMax = 5000;
  e.msg({ t: 'take', on: true });
  run(6000);
  const chunks = events.filter(m => m.t === 'takeChunk');
  assert.equal(chunks.length, 2); // 4096 + 904
  assert.equal(chunks.at(-1).done, true);
  assert.equal(chunks.at(-1).cap, true);
  assert.equal(chunks.reduce((a, c) => a + c.d.length, 0), 5000);
  assert.equal(e.taking, false);
});

test('regrow reproduces a Noise + Random LFO + Filter feedback bar bit-for-bit', () => {
  const events = [];
  const e = new SongEngine(sr, m => { if (m.t !== 'snap') events.push(m); });
  const chaotic = {
    p: {
      notes: [0, 2, 5, 3, 7, 1, 4, 0], on: 0b11011101,
      oscWave: 4, oscTune: 0, oscMod: 0.25,
      lfoRate: 7, lfoShape: 3,
      envA: 0.005, envD: 0.25, envS: 0.4, envR: 0.15,
      filtMode: 0, filtCut: 900, filtRes: 0.72, filtMod: 0.5,
      ampLevel: 0.85, outVol: 0.8
    },
    cables: ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in', 'lfo.out>filter.mod', 'filter.out>osc.mod']
  };
  e.msg({ t: 'patch', patch: chaotic });
  e.msg({ t: 'set', v: { bpm: 120, pats: [Array(8).fill(0)], song: [] } });
  e.msg({ t: 'play', mode: 'loop' });
  const run = n => { const b = new Float32Array(128); for (let left = n; left > 0; left -= 128) e.render(b, Math.min(128, left)); };
  run(bar * 2 + 256);
  e.msg({ t: 'capture', beats: 4, src: 'patch', id: 'patch' });
  const cap = events.find(m => m.t === 'captured');
  assert.ok(cap && cap.d && cap.recipe, 'capture should include a recipe');
  const regrown = SongEngine.regrow(cap.recipe, {});
  assert.ok(regrown && regrown.d.length === cap.d.length);
  let maxDiff = 0;
  for (let i = 0; i < cap.d.length; i++) maxDiff = Math.max(maxDiff, Math.abs(cap.d[i] - regrown.d[i]));
  assert.equal(maxDiff, 0, `expected bit-exact regrow (maxDiff=${maxDiff})`);
});

test('Oscillator 6th wave auto level-matches across generations and LFO 5th shape extracts [0..1] contour', () => {
  const e = new SongEngine(sr);
  // Build a quiet rhythmic pulse sample (peak only 0.08)
  const pulse = new Float32Array(sr);
  for (let i = 0; i < sr; i++) {
    const beat = (i % (sr / 4)) < (sr / 16);
    pulse[i] = beat ? 0.08 * Math.sin(i * 0.05) : 0;
  }
  e.msg({ t: 'sample', id: 'quiet1', d: pulse, sr });
  const p = {
    p: {
      notes: Array(8).fill(0), on: 255,
      oscWave: 5, oscSrc: { sid: 'quiet1', start: 0, end: 1, semi: 0, rev: false }, oscTune: 0, oscMod: 0,
      lfoRate: 2, lfoShape: 4, lfoSrc: { sid: 'quiet1', start: 0, end: 1, semi: 0, rev: false },
      envA: 0.002, envD: 0.3, envS: 0.8, envR: 0.1,
      filtMode: 0, filtCut: 4000, filtRes: 0.1, filtMod: 0.5,
      ampLevel: 0.9, outVol: 0.9
    },
    cables: ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in', 'lfo.out>filter.mod']
  };
  e.msg({ t: 'patch', patch: p });
  e.msg({ t: 'set', v: { bpm: 120, pats: [Array(8).fill(0)], song: [] } });
  e.msg({ t: 'play', mode: 'loop' });
  const out = new Float32Array(sr / 2);
  let lfoMin = 9, lfoMax = -9;
  for (let i = 0; i < out.length; i += 128) {
    const ch = out.subarray(i, i + 128);
    e.render(ch, ch.length);
    lfoMin = Math.min(lfoMin, e.v[2]);
    lfoMax = Math.max(lfoMax, e.v[2]);
  }
  const peak = out.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
  assert.ok(peak > 0.35, `auto level-match should lift quiet sample (peak=${peak})`);
  assert.ok(lfoMin >= 0 && lfoMin < 0.15 && lfoMax > 0.7, `LFO shape contour should span [0..1] (got ${lfoMin}..${lfoMax})`);
});

test('Time Loom voice mixes into master output and take stream, then fades cleanly off', () => {
  const { e, run, events } = start('loop');
  const tone = new Float32Array(4096);
  for (let i = 0; i < tone.length; i++) tone[i] = 0.6 * Math.sin(i * 0.1);
  e.msg({ t: 'set', v: { patchOn: false } });
  e.msg({ t: 'take', on: true });
  e.msg({ t: 'loom', on: true, d: tone, sr, start: 0, end: 0.5, rate: -1 });
  const out = run(4096);
  assert.ok(out.every(Number.isFinite));
  assert.ok(out.some(x => Math.abs(x) > 0.2), 'Time Loom should be audible in master mix');
  e.msg({ t: 'loom', on: false });
  run(4096);
  assert.equal(e.loom, null, 'Time Loom should clean up after fade out');
  e.msg({ t: 'take', on: false });
  const takeChunks = events.filter(m => m.t === 'takeChunk');
  assert.ok(takeChunks.some(c => c.d.some(x => Math.abs(x) > 0.2)), 'Time Loom audio should enter live take');
});

test('odd tempos across 60-160 BPM at 44.1 and 48 kHz always capture valid recipes for 1 beat, 1 bar, and 2 bars', () => {
  const bpms = [61, 73, 89, 101, 113, 127, 137, 149, 157];
  const rates = [44100, 48000];
  for (const rate of rates) {
    for (const bpm of bpms) {
      const evs = [];
      const e = new SongEngine(rate, m => { if (m.t === 'captured') evs.push(m); });
      e.msg({ t: 'patch', patch: patch() });
      e.msg({ t: 'set', v: { bpm, pats: [Array(8).fill(0)], song: [] } });
      e.msg({ t: 'play', mode: 'loop' });
      const barSmp = Math.ceil(rate * 240 / bpm);
      const buf = new Float32Array(128);
      const run = n => { for (let left = n; left > 0; left -= 128) e.render(buf, Math.min(128, left)); };
      run(barSmp * 2 + 512);
      for (const beats of [1, 4, 8]) {
        evs.length = 0;
        e.msg({ t: 'capture', beats, src: 'patch', id: 'patch' });
        const cap = evs[0];
        assert.ok(cap && cap.d && cap.recipe, `missing recipe at ${bpm} BPM / ${rate} Hz / ${beats} beats`);
        const reg = SongEngine.regrow(cap.recipe, {});
        assert.ok(reg && reg.d.length > 0 && reg.d.some(x => Math.abs(x) > 0.01), `regrow failed at ${bpm} BPM / ${rate} Hz / ${beats} beats`);
      }
    }
  }
});

test('hand-played multi-note catch preserves opening note and melody across Ripple patch override', () => {
  const evs = [];
  const e = new SongEngine(sr, m => { if (m.t === 'captured') evs.push(m); });
  const basePatch = {
    p: {
      on: 255, notes: Array(8).fill(0), lfoRate: 2, lfoShape: 0,
      envA: 0.005, envD: 0.15, envS: 0.7, envR: 0.08,
      oscTune: 0, oscMod: 0, oscWave: 0,
      filtCut: 1400, filtRes: 0.15, filtMod: 0, filtMode: 0,
      ampLevel: 0.9, outVol: 0.9
    },
    cables: ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in']
  };
  e.msg({ t: 'patch', patch: basePatch });
  e.msg({ t: 'set', v: { bpm: 120, pats: [Array(8).fill(0)], song: [], patchOn: true } });
  const buf = new Float32Array(128);
  const run = n => { for (let left = n; left > 0; left -= 128) e.render(buf, Math.min(128, left)); };
  run(2048); // stopped idle before playing
  e.msg({ t: 'key', deg: 0 }); run(6000);
  e.msg({ t: 'key', deg: 5 }); run(6000);
  e.msg({ t: 'key', deg: 9 }); run(6000);
  e.msg({ t: 'key', deg: null }); run(4000);
  e.msg({ t: 'capture', beats: 4, src: 'patch', id: 'patch' });
  const cap = evs[0];
  assert.ok(cap && cap.d && cap.recipe, 'hand-played catch must produce a recipe');
  assert.equal(cap.recipe.hand, true);
  assert.equal(cap.recipe.st.key, 0, 'opening key must be stored in snapshot');
  assert.ok(cap.recipe.evs.some(x => x.t === 'key' && x.deg === 5));
  assert.ok(cap.recipe.evs.some(x => x.t === 'key' && x.deg === 9));

  // Ripple with a modified patch (higher octave + brighter filter) must NOT go silent or flatten notes
  const brighter = JSON.parse(JSON.stringify(basePatch));
  brighter.p.oscTune = 12; brighter.p.filtCut = 4000;
  const rip = SongEngine.regrow(cap.recipe, {}, brighter);
  assert.ok(rip && rip.d.some(x => Math.abs(x) > 0.1), 'Ripple of hand-played catch must stay audible');
  // Zero-crossing frequency in 3rd note segment should be much higher than in 1st note segment
  const zc = (arr, a, b) => { let c = 0; for (let i = a + 1; i < b; i++) if (arr[i - 1] <= 0 && arr[i] > 0) c++; return c; };
  const f1 = zc(rip.d, 1500, 5000), f3 = zc(rip.d, 13500, 17000);
  assert.ok(f3 > f1 * 1.8, `3-note melody must preserve pitch rise (f1=${f1}, f3=${f3})`);
});

test('missing Oscillator Wave 5 sample outputs exact silence instead of white noise', () => {
  const e = new SongEngine(sr);
  const broken = patch();
  broken.p.oscWave = 5;
  broken.p.oscSrc = { sid: 'does-not-exist', start: 0, end: 1, semi: 0, rev: false };
  e.msg({ t: 'patch', patch: broken });
  e.msg({ t: 'set', v: { bpm: 120, pats: [Array(8).fill(0)], song: [] } });
  e.msg({ t: 'play', mode: 'loop' });
  const out = new Float32Array(4096);
  for (let i = 0; i < out.length; i += 128) e.render(out.subarray(i, i + 128), 128);
  assert.ok(out.every(x => x === 0), 'missing wave-5 parent must output exact silence, never white noise');
});

test('Time Loom: Catch Loom captures stopped performance, Stop silences Hold, and scrub crossfades cleanly', () => {
  const { e, run, events } = start('loop');
  run(bar + 256); // record a pre-stop saw/sine bar
  e.msg({ t: 'stop' });
  run(2048);

  // Build a smooth sine buffer for Loom (~500 Hz)
  const tone = new Float32Array(16384);
  const w = 2 * Math.PI * 500 / sr;
  for (let i = 0; i < tone.length; i++) tone[i] = 0.65 * Math.sin(i * w);

  e.msg({ t: 'loom', on: true, d: tone, sr, start: 0, end: 0.4, rate: 1 });
  run(4096);

  // Scrub abruptly to a different phase/window and verify crossfade prevents giant clicks
  e.msg({ t: 'loom', start: 0.35, end: 0.7, pos: 0.51 });
  const transition = run(512);
  let maxJump = 0;
  for (let i = 1; i < transition.length; i++) maxJump = Math.max(maxJump, Math.abs(transition[i] - transition[i - 1]));
  const normalStep = 0.65 * w;
  assert.ok(maxJump < normalStep * 4, `scrub crossfade should avoid large clicks (maxJump=${maxJump.toFixed(4)}, normalStep=${normalStep.toFixed(4)})`);

  // Catch Loom while transport is STOPPED must capture the Loom sine, not the pre-stop bar
  events.length = 0;
  e.msg({ t: 'capture', src: 'loom', beats: 4, id: 'loom' });
  const cap = events.find(m => m.t === 'captured');
  assert.ok(cap && cap.id === 'loom' && cap.d && cap.d.length >= 4000, 'Catch Loom must succeed while transport is stopped');
  assert.ok(cap.d.some(x => Math.abs(x) > 0.2), 'Captured Loom audio must be audible');
  // Measure zero crossings to confirm it is the ~500 Hz Loom tone (not the 110 Hz pre-stop patch!)
  let zc = 0;
  for (let i = 1001; i < 3000; i++) if (cap.d[i - 1] <= 0 && cap.d[i] > 0) zc++;
  const estHz = zc * sr / 2000;
  assert.ok(estHz > 380 && estHz < 620, `Catch Loom should match 500 Hz Loom tone (got ~${estHz.toFixed(0)} Hz)`);

  // Stop must silence a held Loom voice cleanly
  e.msg({ t: 'stop' });
  run(4096);
  assert.equal(e.loom, null, 'Stop should silence and release a held Loom voice');
  const silent = run(1024);
  assert.ok(silent.every(x => Math.abs(x) < 1e-3), 'output should be silent after Stop kills Loom');
});

test('live tape peak stream and loomSnap capture heard drums even when Patch is off', () => {
  const snaps = [], loomMsgs = [];
  const e = new SongEngine(sr, m => {
    if (m.t === 'snap') snaps.push(m);
    if (m.t === 'loomData') loomMsgs.push(m);
  });
  const kick = new Float32Array(2048);
  for (let i = 0; i < kick.length; i++) kick[i] = 0.8 * Math.sin(i * 0.08) * Math.exp(-i / 700);
  e.msg({ t: 'patch', patch: patch() });
  e.msg({ t: 'sample', id: 'k', d: kick, sr });
  e.msg({ t: 'set', v: {
    bpm: 120, patchOn: false,
    pads: [{ sid: 'k', start: 0, end: 1, semi: 0, gain: 0.9, rev: false }],
    pats: [[0b0001000100010001], [0]],
    song: []
  } });
  e.msg({ t: 'play', mode: 'loop' });
  const buf = new Float32Array(128);
  for (let left = sr; left > 0; left -= 128) e.render(buf, Math.min(128, left));
  const lastSnap = snaps.at(-1);
  assert.ok(lastSnap && lastSnap.tape && lastSnap.tape.length === 160, 'snap should carry 160 live tape peaks');
  assert.equal(lastSnap.tapeHas, true);
  assert.ok(lastSnap.tapeSpin > 5, 'tapeSpin should advance as sound plays');
  assert.ok(lastSnap.tape.some(v => v > 0.1), 'live tape peaks should reflect heard drum hits');

  e.msg({ t: 'loomSnap', src: 'all' });
  const ld = loomMsgs.at(-1);
  assert.ok(ld && ld.d && ld.d.length >= sr - 128, 'loomSnap(all) should return heard audio immediately');
  assert.ok(ld.d.some(x => Math.abs(x) > 0.2), 'loomSnap(all) must contain drums even with Patch off');

  e.msg({ t: 'loomSnap', src: 'patch' });
  const lp = loomMsgs.at(-1);
  assert.ok(lp && lp.d.every(x => Math.abs(x) < 1e-3), 'loomSnap(patch) should remain silent when Patch is off');
});

test('Time Loom: consecutive grabs replace buffer with fresh audio, and Catch Tape survives 5s after release', () => {
  const { e, run, events } = start('loop');
  const mkTone = hz => {
    const d = new Float32Array(16384), w = 2 * Math.PI * hz / sr;
    for (let i = 0; i < d.length; i++) d[i] = 0.7 * Math.sin(i * w);
    return d;
  };
  const estHz = d => {
    let zc = 0; const a = Math.min(500, d.length >> 2), b = Math.min(d.length - 1, a + 2000);
    for (let i = a + 1; i < b; i++) if (d[i - 1] <= 0 && d[i] > 0) zc++;
    return zc * sr / Math.max(1, b - a);
  };

  // Grab 1: 220 Hz tone
  e.msg({ t: 'loom', on: true, d: mkTone(220), sr, start: 0.1, end: 0.7, rate: 1 });
  run(12000);
  e.msg({ t: 'loom', on: false });
  run(sr * 5); // Wait 5 FULL seconds after release while transport keeps playing!
  events.length = 0;
  e.msg({ t: 'capture', src: 'loom', beats: 4, id: 'loom' });
  const cap1 = events.find(m => m.t === 'captured');
  assert.ok(cap1 && cap1.d && cap1.d.length >= 6000, 'Catch Tape must still capture frozen Loom audio 5s after release');
  const f1 = estHz(cap1.d);
  assert.ok(f1 > 160 && f1 < 280, `Grab 1 should match ~220 Hz (got ~${f1.toFixed(0)} Hz)`);

  // Grab 2: immediately replace with 880 Hz tone (even while active)
  e.msg({ t: 'loom', on: true, d: mkTone(880), sr, start: 0.1, end: 0.7, rate: 1 });
  run(12000);
  e.msg({ t: 'loom', on: false });
  run(2048);
  events.length = 0;
  e.msg({ t: 'capture', src: 'loom', beats: 4, id: 'loom' });
  const cap2 = events.find(m => m.t === 'captured');
  assert.ok(cap2 && cap2.d && cap2.d.length >= 6000, 'Grab 2 must capture fresh Loom audio');
  const f2 = estHz(cap2.d);
  assert.ok(f2 > 760 && f2 < 1000, `Grab 2 must play fresh ~880 Hz audio, NOT stale 220 Hz (got ~${f2.toFixed(0)} Hz)`);
});

test('Space FX: Echo produces delayed repeats, Room produces reverb tail, Grit adds harmonics, and regrow stays finite/deterministic', () => {
  const mkFxPatch = (fxMode, extra = []) => ({
    p: {
      on: 1, notes: Array(8).fill(0), lfoRate: 3, lfoShape: 0,
      envA: 0.002, envD: 0.04, envS: 0, envR: 0.03,
      oscTune: 0, oscMod: 0, oscWave: 0,
      filtCut: 6000, filtRes: 0.1, filtMod: 0, filtMode: 0,
      fxMode, fxTime: 0.2, fxFeed: 0.65, fxMix: 0.7,
      ampLevel: 0.9, outVol: 0.85
    },
    cables: ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>fx.in', 'fx.out>out.in', ...extra]
  });

  // 1. Echo (mode 0) with LFO -> fx.mod must produce audible echoes after the short 40ms dry note ends
  const runFx = (mode, extra = []) => {
    const e = new SongEngine(sr);
    e.msg({ t: 'patch', patch: mkFxPatch(mode, extra) });
    e.msg({ t: 'set', v: { bpm: 100, pats: [Array(8).fill(0)], song: [] } });
    e.msg({ t: 'play', mode: 'loop' });
    const out = new Float32Array(sr); // 1 second
    for (let i = 0; i < out.length; i += 128) e.render(out.subarray(i, i + 128), Math.min(128, out.length - i));
    return { e, out };
  };

  const echo = runFx(0, ['lfo.out>fx.mod']);
  assert.ok(echo.out.every(Number.isFinite), 'Echo output must be finite');
  const echoTail = echo.out.subarray(Math.floor(sr * 0.15), Math.floor(sr * 0.55));
  assert.ok(echoTail.some(x => Math.abs(x) > 0.04), 'Echo must ring repeats after dry pluck fades');

  // 2. Room (mode 1) must produce a smooth decaying reverb tail
  const room = runFx(1);
  assert.ok(room.out.every(Number.isFinite), 'Room output must be finite');
  const roomTail = room.out.subarray(Math.floor(sr * 0.12), Math.floor(sr * 0.5));
  assert.ok(roomTail.some(x => Math.abs(x) > 0.02), 'Room reverb must sustain a tail after dry pluck fades');

  // 3. Grit (mode 2) must saturate/crunch audibly without NaNs
  const grit = runFx(2);
  assert.ok(grit.out.every(Number.isFinite), 'Grit output must be finite');
  assert.ok(grit.out.subarray(0, 4000).some(x => Math.abs(x) > 0.25), 'Grit must produce strong driven output');
  assert.ok(grit.e.mixMeter >= 0 && grit.e.mixMeter <= 1.1, 'mixMeter should stay bounded');
});

test('recent() attaches per-beat recipes and recorded barLen across tempo changes', () => {
  const recMsgs = [];
  const e = new SongEngine(sr, m => { if (m.t === 'recent') recMsgs.push(m); });
  const p = patch();
  e.msg({ t: 'patch', patch: p });
  e.msg({ t: 'set', v: { bpm: 80, pats: [Array(8).fill(0)], song: [], patchOn: true } });
  e.msg({ t: 'play', mode: 'loop' });
  const buf = new Float32Array(128);
  const bar80 = Math.round(sr * 240 / 80); // 3.0s at 80 BPM
  for (let left = bar80 * 2 + 2048; left > 0; left -= 128) e.render(buf, Math.min(128, left));
  // Change BPM to 160 before opening 30s tape
  e.msg({ t: 'set', v: { bpm: 160 } });
  e.msg({ t: 'recent', src: 'patch' });
  const r = recMsgs.at(-1);
  assert.ok(r && r.segs.length >= 2, 'recent() should return at least 2 bars');
  const full = r.segs[0];
  assert.ok(Math.abs(full.barLen - bar80) < 256, `recorded barLen should stay at 80 BPM (~${bar80}), got ${full.barLen}`);
  assert.ok(Array.isArray(full.beatRecs) && full.beatRecs.length === 4, 'recent() should attach 4 beatRecs per bar');
  for (let bi = 0; bi < 4; bi++) {
    assert.ok(full.beatRecs[bi], `beat ${bi} must have a valid recipe`);
    const reg = SongEngine.regrow(full.beatRecs[bi]);
    assert.ok(reg && reg.d.length > sr * 0.65 && reg.d.length < sr * 0.85, `beat ${bi} should regrow to ~0.75s at 80 BPM (got ${reg ? (reg.d.length / sr).toFixed(2) : 0}s)`);
  }
});

test('SongEngine.regrow warms up Space FX Echo/Room tails on bar > 0 while staying deterministic', () => {
  const caps = [];
  const e = new SongEngine(sr, m => { if (m.t === 'captured') caps.push(m); });
  const fxPatch = {
    p: {
      on: 170, notes: [0, 3, 5, 7, 10, 7, 5, 3], lfoRate: 1.5, lfoShape: 0,
      envA: 0.005, envD: 0.12, envS: 0.3, envR: 0.08,
      oscTune: 0, oscMod: 0, oscWave: 2,
      filtCut: 1800, filtRes: 0.3, filtMod: 0.3, filtMode: 0,
      fxMode: 1, fxTime: 0.6, fxFeed: 0.8, fxMix: 0.85,
      ampLevel: 0.9, outVol: 0.85
    },
    cables: ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'lfo.out>filter.mod', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>fx.in', 'fx.out>out.in']
  };
  e.msg({ t: 'patch', patch: fxPatch });
  e.msg({ t: 'set', v: { bpm: 100, pats: [Array(8).fill(0)], song: [], patchOn: true } });
  e.msg({ t: 'play', mode: 'loop' });
  const buf = new Float32Array(128);
  const bar100 = Math.round(sr * 240 / 100);
  // Let 2 full bars play so beat 0 of bar 2 has steady-state Room reverb tail from bar 1
  for (let left = bar100 * 2 + 1024; left > 0; left -= 128) e.render(buf, Math.min(128, left));
  e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'patch' });
  const cap = caps.at(-1);
  assert.ok(cap && cap.d && cap.recipe, 'must capture Room FX bar with recipe');
  const reg1 = SongEngine.regrow(cap.recipe);
  const reg2 = SongEngine.regrow(cap.recipe);
  assert.ok(reg1 && reg2 && reg1.d.length === reg2.d.length, 'Room regrow must succeed deterministically');
  let diff = 0;
  for (let i = 0; i < reg1.d.length; i++) diff = Math.max(diff, Math.abs(reg1.d[i] - reg2.d[i]));
  assert.equal(diff, 0, 'two Room regrows must be bit-for-bit identical');
  // First 1/16th (note 0 is OFF in on=170 = 0b10101010!) must carry audible warmed-up Room tail!
  const rms = (arr, n) => Math.sqrt(arr.subarray(0, n).reduce((a, x) => a + x * x, 0) / n);
  const liveFirst16 = rms(cap.d, Math.floor(bar100 / 16));
  const regFirst16 = rms(reg1.d, Math.floor(bar100 / 16));
  assert.ok(liveFirst16 > 0.03, `live bar should have Room tail on silent step 0 (got ${liveFirst16.toFixed(4)})`);
  assert.ok(regFirst16 > liveFirst16 * 0.5, `regrown bar must preserve warmed-up Room tail (live=${liveFirst16.toFixed(4)}, reg=${regFirst16.toFixed(4)})`);
});

test('Groove: Swing delays odd 16th steps cleanly while keeping exact bar length, and Accents boost hit amplitude', () => {
  const mkImpulse = () => { const d = new Float32Array(256); for (let i = 0; i < 64; i++) d[i] = 0.5 * Math.exp(-i / 18); return d; };
  const renderGroove = (swing, accMask) => {
    const e = new SongEngine(sr);
    e.msg({ t: 'patch', patch: patch() });
    e.msg({ t: 'sample', id: 'hat', d: mkImpulse(), sr });
    e.msg({ t: 'set', v: {
      bpm: 120, swing, patchOn: false,
      pads: [{ sid: 'hat', start: 0, end: 1, semi: 0, gain: 0.6, rev: false }],
      pats: [[0b0000000000000111]], // steps 0, 1, 2
      acc: [[accMask]],
      song: []
    } });
    e.msg({ t: 'play', mode: 'loop' });
    const out = new Float32Array(bar);
    for (let i = 0; i < out.length; i += 128) e.render(out.subarray(i, i + 128), Math.min(128, out.length - i));
    return out;
  };
  const stepN = sr * 60 / 120 / 4; // 5512.5 samples at 120 BPM
  const findPeak = (arr, center, win = 2400) => {
    let best = -1, bestV = 0;
    for (let i = Math.max(0, Math.floor(center - win)); i < Math.min(arr.length, Math.ceil(center + win)); i++) {
      if (Math.abs(arr[i]) > bestV) { bestV = Math.abs(arr[i]); best = i; }
    }
    return { at: best, val: bestV };
  };

  const straight = renderGroove(0, 0);
  const swung = renderGroove(100, 0);
  const s1 = findPeak(straight, stepN), sw1 = findPeak(swung, stepN * (4 / 3));
  const s2 = findPeak(straight, stepN * 2), sw2 = findPeak(swung, stepN * 2);
  const shift = sw1.at - s1.at;
  assert.ok(Math.abs(shift - stepN / 3) < 40, `100% swing should delay step 1 by ~1/3 step (~${Math.round(stepN / 3)}), got ${shift}`);
  assert.ok(Math.abs(sw2.at - s2.at) < 10, `step 2 must stay locked to the exact 8th-note beat (diff=${sw2.at - s2.at})`);

  // Accent on step 2 must be measurably louder than unaccented step 0 & straight step 2
  const accented = renderGroove(0, 0b0000000000000100);
  const p0 = findPeak(accented, 32, 200), p2 = findPeak(accented, stepN * 2, 200);
  assert.ok(p2.val > p0.val * 1.25, `accented step 2 (${p2.val.toFixed(3)}) must be louder than normal step 0 (${p0.val.toFixed(3)})`);
});

test('Shared-link state tuple reproduces Echo + LFO Space FX recipe nearly sample-for-sample', () => {
  const caps = [];
  const e = new SongEngine(sr, m => { if (m.t === 'captured') caps.push(m); });
  const fxPatch = {
    p: {
      on: 255, notes: [0, 0, 3, 0, 5, 3, 1, 2], lfoRate: 2.3, lfoShape: 0,
      envA: 0.01, envD: 0.25, envS: 0.45, envR: 0.2,
      oscTune: 0, oscMod: 0, oscWave: 2,
      filtCut: 1100, filtRes: 0.35, filtMod: 0.4, filtMode: 0,
      fxMode: 0, fxTime: 0.32, fxFeed: 0.62, fxMix: 0.55,
      ampLevel: 0.85, outVol: 0.8
    },
    cables: ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'lfo.out>filter.mod', 'lfo.out>fx.mod', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>fx.in', 'fx.out>out.in']
  };
  e.msg({ t: 'patch', patch: fxPatch });
  e.msg({ t: 'set', v: { bpm: 100, pats: [Array(8).fill(0)], song: [], patchOn: true } });
  e.msg({ t: 'play', mode: 'loop' });
  const buf = new Float32Array(128), bar100 = Math.round(sr * 240 / 100);
  for (let left = bar100 * 2 + 1024; left > 0; left -= 128) e.render(buf, Math.min(128, left));
  e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'patch' });
  const cap = caps.at(-1);
  assert.ok(cap && cap.recipe, 'must capture Echo + LFO bar');

  // Local regrow vs simulated #song= serialized/deserialized state tuple
  const local = SongEngine.regrow(cap.recipe);
  const rSt = cap.recipe.st;
  const e2 = new SongEngine(sr);
  e2.rng = rSt.rng;
  e2.msg({ t: 'patch', patch: fxPatch });
  e2.msg({ t: 'set', v: { bpm: rSt.bpm, pats: [Array(8).fill(0)], song: [], patchOn: true } });
  e2.sm.live = 1; e2.sm.cut = fxPatch.p.filtCut; e2.sm.amp = fxPatch.p.ampLevel; e2.sm.vol = fxPatch.p.outVol;
  e2.msg({ t: 'play', mode: 'loop' });
  e2.lfoPhase = +rSt.lfoPhase.toFixed(4); e2.phase = +rSt.phase.toFixed(4);
  e2.step = rSt.step; e2.bar = rSt.bar;
  e2.env = +rSt.env.toFixed(4); e2.envUp = rSt.envUp; e2.gateWas = rSt.gateWas;
  e2.toNext = +rSt.toNext.toFixed(3); e2.sm.fxT = +rSt.sm.fxT.toFixed(5);
  e2.hold = +rSt.hold.toFixed(4); e2.ic1 = +rSt.ic1.toFixed(4); e2.ic2 = +rSt.ic2.toFixed(4);
  for (let i = 0; i < e2.v.length; i++) e2.v[i] = +rSt.v[i].toFixed(4);
  const sharedRec = { ...cap.recipe, st: e2.snapshot(), evs: [] };
  const shared = SongEngine.regrow(sharedRec);

  assert.equal(local.d.length, shared.d.length);
  let sumSq = 0, sigSq = 0;
  for (let i = 0; i < local.d.length; i++) {
    const df = local.d[i] - shared.d[i];
    sumSq += df * df; sigSq += local.d[i] * local.d[i];
  }
  const relRms = Math.sqrt(sumSq / Math.max(1e-9, sigSq));
  assert.ok(relRms < 0.01, `shared-link Echo+LFO regrow must match local regrow within 1% RMS (got ${(relRms * 100).toFixed(3)}%)`);
});

/* ---------- song links: the real encode/decode functions, lifted out of app.js ---------- */
function loadLinks() {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app.js'), 'utf8');
  const cut = (from, to) => {
    const a = src.indexOf(from), b = src.indexOf(to, a);
    assert.ok(a >= 0 && b > a, `app.js still contains "${from}" … "${to}"`);
    return src.slice(a, b);
  };
  const { SongEngine, OUTS, INS } = require('../engine.js');
  return new Function('SongEngine', 'OUTS', 'INS', 'moveMod', `
    const clone = o => JSON.parse(JSON.stringify(o));
    ${cut('const moves =', 'function showRibbon')}
    ${cut('const BASE =', 'function ratchetTeeth')}
    ${cut('function aidOf', 'function padParentAids')}
    let S = fresh();
    ${cut('const FM =', 'function startMakePuzzle')}
    ${cut('const MAX_SONG_HASH', 'function renderSharedBar')}
    return { get S() { return S; }, smp, pad, clone, mkPart, encodeSongPayload, decodeSongUrl, encodePuzzle, decodePuzzle, puzzleMatches };
  `)(SongEngine, OUTS, INS, require('../movement.mjs'));
}
function catchBar(p, samples = {}, set = {}, bars = 2) {
  let got; const e = new SongEngine(sr, m => { if (m.t === 'captured') got = m; });
  for (const [id, s] of Object.entries(samples)) e.msg({ t: 'sample', id, ...s });
  e.msg({ t: 'patch', patch: p });
  e.msg({ t: 'set', v: { bpm: 120, pats: [Array(8).fill(0)], ...set } });
  e.msg({ t: 'play', mode: 'loop' });
  const b = new Float32Array(128);
  for (let i = 0; i < bar * bars + 256; i += 128) e.render(b, 128);
  e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'patch' });
  return got;
}
const relRms = (a, b) => { let d = 0, s = 0; for (let i = 0; i < a.length; i++) { d += (a[i] - b[i]) ** 2; s += a[i] ** 2; } return Math.sqrt(d / s); };
const gated = (over = {}) => { const p = patch(); p.p = { ...p.p, notes: [0, 3, 5, 2, 0, 7, 4, 1], envR: .03, ...over }; p.cables = ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>out.in']; return p; };
function family(app, n, { reversed = false, name = i => 'Gen ' + i } = {}) { // each pad's oscillator is the pad before it
  const made = [];
  for (let i = 0; i < n; i++) {
    const p = gated();
    if (i) { p.p.oscWave = 5; const q = made[i - 1]; p.p.oscSrc = { sid: q.sid, aid: q.aid, name: q.name, start: 0, end: 1, semi: 0, rev: false }; }
    const c = catchBar(p, app.smp), id = 'sfam' + i;
    app.smp[id] = { d: c.d, sr };
    made.push(app.pad(name(i), id, p, false, c.recipe));
  }
  if (reversed) made.reverse();
  for (let i = 0; i < 8; i++) app.S.pads[i] = made[i] || null;
}

test('Swing is part of a recipe: regrow and links reproduce a heavily swung catch', () => {
  for (const swing of [30, 70, 100]) {
    const p = gated(), c = catchBar(p, {}, { swing });
    assert.equal(c.recipe.st.swing, swing);
    assert.equal(relRms(c.d, SongEngine.regrow(c.recipe).d), 0, `regrow at Swing ${swing}`);
    const app = loadLinks(); app.smp.s1 = { d: c.d, sr }; app.S.pads[3] = app.pad('Swung', 's1', p, false, c.recipe);
    const out = app.decodeSongUrl('#song=' + app.encodeSongPayload().code), q = out.data.pads[3];
    assert.equal(q.recipe.st.swing, swing);
    assert.ok(relRms(c.d, out.localSmp[q.sid].d) < .01, `link at Swing ${swing}`);
  }
  const old = catchBar(gated()); delete old.recipe.st.swing; // recipes saved before this fix
  assert.equal(relRms(old.d, SongEngine.regrow(old.recipe).d), 0);
});

test('song link keeps every generation of an 8-pad living family, in either pad order', () => {
  for (const reversed of [false, true]) {
    const app = loadLinks(); family(app, 8, { reversed });
    const enc = app.encodeSongPayload(); assert.deepEqual(enc.skipped, []);
    const out = app.decodeSongUrl('#song=' + enc.code);
    assert.equal(out.data.pads.filter(Boolean).length, 8); assert.deepEqual(out.omitted, []);
  }
});

test('song link with unresolvable parents still ends and reports what it left out', () => {
  const app = loadLinks(); family(app, 3);
  const o = JSON.parse(Buffer.from(app.encodeSongPayload().code, 'base64url')); o.pads[0] = null;
  const out = app.decodeSongUrl('#song=' + Buffer.from(JSON.stringify(o)).toString('base64url'));
  assert.equal(out.data.pads.filter(Boolean).length, 0); assert.deepEqual(out.omitted.sort(), ['Gen 1', 'Gen 2']);
});

test('song link length is judged in encoded bytes: non-Latin names are refused or open, never copied broken', () => {
  const long = 'আমারসুন্দরগানটি';
  let copied = 0, refused = 0;
  const app = loadLinks(); family(app, 8, { name: i => long.slice(0, 15) + i });
  for (let i = 0; i < 8; i++) { const q = app.S.pads[i].patch; if (i) { q.p.lfoShape = 4; q.p.lfoSrc = app.clone(q.p.oscSrc); } q.cables.push('lfo.out>filter.mod', 'env.out>filter.mod', 'lfo.out>osc.mod', 'lfo.out>fx.mod', 'env.out>osc.mod'); }
  for (let i = 0; i < 8; i++) for (const k of ['envA', 'envD', 'envS', 'envR', 'lfoRate', 'filtCut', 'filtRes', 'filtMod', 'fxTime', 'fxFeed', 'fxMix', 'ampLevel', 'outVol']) app.S.pads[i].patch.p[k] = .1234567890123456;
  for (const parts of [1, 8, 16, 24, 32]) for (const name of [long, 'x'.repeat(16), '🎛🎚🎧🎹🥁🎷🎺🎸']) {
    app.S.song = Array.from({ length: parts }, () => app.mkPart(name, 0, 16, 255));
    app.S.pats = app.S.pats.map(() => Array(8).fill(0xffff)); app.S.acc = app.clone(app.S.pats); app.S.swing = 67;
    const enc = app.encodeSongPayload();
    if (enc.err) { refused++; continue; }
    copied++;
    const out = app.decodeSongUrl('#song=' + enc.code);
    assert.ok(out, `${parts} parts named ${name} (${enc.code.length}) must open`);
    assert.equal(out.data.song[0].name, name.slice(0, 16)); assert.equal(out.data.swing, 67); assert.deepEqual(out.data.acc, app.S.acc);
  }
  assert.ok(copied && refused, `covers both sides of the limit (${copied} copied, ${refused} refused)`);
});

test('sample ids that name built-ins never reach the engine as samples', () => {
  for (const sid of ['constructor', '__proto__', 'toString']) {
    const p = gated({ oscWave: 5, lfoShape: 4 }); p.p.oscSrc = { sid }; p.p.lfoSrc = { sid };
    const e = new SongEngine(sr); e.msg({ t: 'patch', patch: p }); e.msg({ t: 'play', mode: 'loop' });
    const out = new Float32Array(4096); e.render(out, out.length);
    assert.ok(out.every(x => x === 0));
    const app = loadLinks(), pz = app.decodePuzzle('#puzzle=' + app.encodePuzzle({ v: 1, ok: p, bad: p }));
    assert.equal(pz.ok.p.oscSrc, undefined); assert.equal(pz.bad.p.lfoSrc, undefined);
  }
});

/* ---------- harmony: scales and part keys ---------- */
const pitchOf = (d, a = 6000, n = 6000) => { // autocorrelation with parabolic peak
  const c = l => { let s = 0, x = 0, y = 0; for (let i = a; i < a + n; i++) { s += d[i] * d[i + l]; x += d[i] ** 2; y += d[i + l] ** 2; } return s / Math.sqrt(x * y); };
  let l = 30; while (c(l) > 0) l++; let best = l, top = -1; for (; l < 900; l++) { const v = c(l); if (v > top + .003) { top = v; best = l; } }
  const p = c(best - 1), q = c(best), r = c(best + 1); return sr / (best + (p - r) / (2 * (p - 2 * q + r)));
};
const groove = (a, b) => { const f = d => Array.from({ length: Math.floor(d.length / 441) }, (_, k) => { let s = 0; for (let i = 0; i < 441; i++) s += d[k * 441 + i] ** 2; return Math.sqrt(s); });
  const x = f(a), y = f(b), mx = x.reduce((p, q) => p + q) / x.length, my = y.reduce((p, q) => p + q) / y.length; let n = 0, u = 0, v = 0; x.forEach((_, i) => { n += (x[i] - mx) * (y[i] - my); u += (x[i] - mx) ** 2; v += (y[i] - my) ** 2; }); return n / Math.sqrt(u * v); };
const living = (p, c, sid = 'm', over = {}) => ({ sid, start: 0, end: 1, semi: 0, gain: .9, rev: false, patch: p, changed: false, recipe: c.recipe, ...over });

test('Harmony: no scale holds a semitone or tritone, and Minor is exactly the old tuning', () => {
  for (const s of SCALES) for (const a of s) for (const b of s) assert.ok(![1, 6, 11].includes((a - b + 12) % 12), `${s}`);
  for (let d = 0; d <= 10; d++) assert.equal(degToOct(d), ([0, 3, 5, 7, 10][d % 5] + 12 * Math.floor(d / 5)) / 12);
  const p = gated(), q = gated({ scale: 1, notes: Array(8).fill(1), oscWave: 0, envS: 1, filtCut: 9000 }), c = catchBar(q);
  assert.ok(relRms(catchBar(p).d, catchBar(gated({ scale: 0 })).d) === 0);
  assert.ok(Math.abs(pitchOf(c.d, 1500, 3000) / 123.47 - 1) < .01, 'Major degree 1 is B');
});

test('Harmony: a hand-played pad rippled into another scale changes its first note too', () => {
  let got; const e = new SongEngine(sr, m => { if (m.t === 'captured') got = m; }), p = gated({ oscWave: 0, envS: 1, filtCut: 9000 });
  e.msg({ t: 'patch', patch: p }); e.render(new Float32Array(4000), 4000);
  e.msg({ t: 'key', deg: 1 }); e.render(new Float32Array(30000), 30000); e.msg({ t: 'key', deg: null }); e.render(new Float32Array(20000), 20000);
  e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'h' });
  const q = structuredClone(p); q.p.scale = 1;
  assert.ok(Math.abs(pitchOf(got.d) / 130.81 - 1) < .01); assert.ok(Math.abs(pitchOf(SongEngine.regrow(got.recipe, null, q).d) / 123.47 - 1) < .01);
});

test('Harmony: every part key keeps the exact length, the groove, and lands on pitch', () => {
  const p = gated({ oscWave: 0, notes: Array(8).fill(5), envS: 1, filtCut: 9000 }), c = catchBar(p), smp = { m: { d: c.d, sr } };
  const bass = gated({ oscWave: 2, envS: .1, envD: .12 }), b = catchBar(bass), bs = { m: { d: b.d, sr } };
  for (const tr of [-5, -2, 3, 5, 7]) {
    const v = SongEngine.retune(living(p, c), smp, tr), w = SongEngine.retune(living(bass, b), bs, tr);
    assert.equal(v.d.length, c.d.length); assert.equal(w.d.length, b.d.length);
    assert.ok(Math.abs(pitchOf(v.d, 1500, 3000) / (pitchOf(c.d, 1500, 3000) * 2 ** (tr / 12)) - 1) < .01, `pitch ${tr}`);
    assert.ok(groove(b.d, w.d) > .98, `groove ${tr}: ${groove(b.d, w.d)}`);
  }
  assert.equal(relRms(b.d, SongEngine.retune(living(bass, b), bs, 0).d), 0);
});

test('Harmony: only living, pitched pads follow a key, unless chosen by hand', () => {
  const app = loadLinks(), c = catchBar(gated()), f = (p, o) => SongEngine.follows(living(p, c, 'm', o));
  assert.equal(f(gated()), true); assert.equal(f(gated({ oscWave: 4 })), false);
  const kick = gated({ notes: Array(8).fill(0) }); assert.equal(f(kick), true); kick.cables.push('env.out>osc.mod'); assert.equal(f(kick), false);
  assert.equal(f(kick, { kt: 1 }), true); assert.equal(f(gated(), { kt: 0 }), false);
  assert.equal(f(gated(), { recipe: null }), false); assert.equal(f(gated(), { recipe: null, kt: 1 }), false, 'a recording can never follow');
  for (let i = 0; i < 3; i++) assert.equal(SongEngine.follows(app.S.pads[i]), false);
});

function playSong(chunk, tr, { variant = true } = {}) { // bar 1 home, bar 2 in another key, bar 3 empty
  const p = gated({ oscWave: 2 }), c = playSong.c ||= catchBar(p), smp = { m: { d: c.d, sr } };
  const drum = Float32Array.from({ length: 6000 }, (_, i) => Math.sin(i / 20) * Math.exp(-i / 1200));
  let done = false; const e = new SongEngine(sr, m => { if (m.t === 'stopped') done = true; });
  e.msg({ t: 'patch', patch: p }); e.msg({ t: 'sample', id: 'drum', d: drum, sr }); e.msg({ t: 'sample', id: 'm', d: c.d, sr });
  if (tr && variant) e.msg({ t: 'sample', id: 'm@' + tr, ...SongEngine.retune(living(p, c), smp, tr) });
  return (mel, drums) => {
    const row = (i, on) => { const r = Array(8).fill(0); if (on) r[i] = i ? 1 : 0x1111; return r; }, pat = Array(8).fill(0).map((_, i) => (i === 0 && drums ? 0x1111 : i === 1 && mel ? 1 : 0));
    e.msg({ t: 'set', v: { bpm: 120, pads: [{ sid: 'drum', start: 0, end: 1, semi: 0, gain: .5, rev: false }, living(p, c)], pats: [pat, row(0, false)], acc: [Array(8).fill(0), Array(8).fill(0)],
      song: [{ id: 'a', pat: 0, bars: 1, mute: 0 }, { id: 'b', pat: 0, bars: 1, mute: 0, ...(tr ? { tr } : {}) }, { id: 'c', pat: 1, bars: 1, mute: 0 }] } });
    e.msg({ t: 'play', mode: 'song' });
    const out = new Float32Array(Math.ceil(bar * 3.2 / 8192) * 8192); for (let i = 0; i < out.length; i += chunk) e.render(out.subarray(i, i + chunk), chunk);
    assert.ok(done); return out;
  };
}
test('Harmony: a key change moves only its own part, never drums, never spills, and live equals export', () => {
  const same = (a, b) => a.every((x, i) => x === b[i]);
  assert.ok(same(playSong(8192, 0)(false, true), playSong(8192, 5)(false, true)), 'drums are sample-identical');
  const home = playSong(8192, 0)(true, true);
  for (const tr of [-5, 7]) {
    const live = playSong(128, tr)(true, true), wav = playSong(8192, tr)(true, true);
    assert.ok(same(live, wav)); assert.ok(same(home.subarray(0, bar), wav.subarray(0, bar))); assert.ok(relRms(home.subarray(bar, 2 * bar), wav.subarray(bar, 2 * bar)) > .3);
    assert.ok(playSong(8192, tr)(true, false).subarray(2 * bar + 400).every(x => Math.abs(x) < 1e-4), 'the next part is clean');
  }
  assert.ok(same(home, playSong(8192, 5, { variant: false })(true, true)), 'until a key is ready the sound stays home, in time');
});

test('Harmony: scale, part keys and Follow key travel in links; old links and bad values fall back to home', () => {
  const app = loadLinks(), p = gated({ scale: 3 }), c = catchBar(p); app.smp.s1 = { d: c.d, sr };
  app.S.pads[3] = app.pad('Tune', 's1', p, false, c.recipe); app.S.pads[4] = { ...app.pad('Still', 's1', p, false, c.recipe), kt: 0 };
  app.S.song = [app.mkPart('A', 0, 1), app.mkPart('B', 0, 1, 0, 5), app.mkPart('C', 0, 1, 0, -5)];
  const code = app.encodeSongPayload().code, out = app.decodeSongUrl('#song=' + code), q = out.data.pads[3];
  assert.deepEqual(out.data.song.map(b => b.tr), [undefined, 5, -5]); assert.equal(q.patch.p.scale, 3); assert.equal(q.kt, undefined); assert.equal(out.data.pads[4].kt, 0);
  assert.ok(relRms(SongEngine.retune(app.S.pads[3], app.smp, 5).d, SongEngine.retune(q, out.localSmp, 5).d) < .01, 'both ends render the same key');
  const o = JSON.parse(Buffer.from(code, 'base64url')); o.song[1][4] = 4; o.song[2][4] = 'x'; o.pads[3].patch.p.scale = 99;
  const bad = app.decodeSongUrl('#song=' + Buffer.from(JSON.stringify(o)).toString('base64url'));
  assert.deepEqual(bad.data.song.map(b => b.tr), [undefined, undefined, undefined]); assert.equal(bad.data.pads[3].patch.p.scale, 4);
});

/* ---------- transitions: one drawn line per song part ---------- */
const flat = (k, h) => k + h.repeat(17), ramp = (k, down) => k + Array.from({ length: 17 }, (_, i) => Math.round(35 * (down ? 16 - i : i) / 16).toString(36)).join(''), RISE = ramp('f'), FALL = ramp('v', true);
const ring = Float32Array.from({ length: sr * 6 }, (_, i) => .4 * (2 * ((i * 110 / sr) % 1) - 1)); // a bright held tone, longer than a part
function playMoves(chunk, mvs, { pats, edit, mode = 'song', swing = 0 } = {}) {
  let done = false; const e = new SongEngine(sr, m => { if (m.t === 'stopped') done = true; });
  e.msg({ t: 'patch', patch: patch() }); e.msg({ t: 'sample', id: 'r', d: ring, sr });
  const row = on => Array(8).fill(0).map((_, i) => i === 0 && on ? on : 0), song = mvs.map((mv, i) => ({ id: 'p' + i, pat: pats ? pats[i] : 0, bars: 1, mute: 0, ...(mv ? { mv } : {}) }));
  const set = { bpm: 120, swing, patchOn: false, pads: [{ sid: 'r', start: 0, end: 1, semi: 0, gain: .8, rev: false }], pats: [row(1), row(0), row(0x1111)], acc: [row(0), row(0), row(0)], song };
  e.msg({ t: 'set', v: set }); e.msg({ t: 'play', mode });
  const out = new Float32Array(Math.ceil(bar * (mvs.length + .3) / 8192) * 8192);
  for (let i = 0; i < out.length; i += chunk) { if (edit && i === edit.at) { edit.f(song); e.msg({ t: 'set', v: set }); } e.render(out.subarray(i, i + chunk), chunk); }
  return { out, done, e };
}
const level = (d, a, n = 4410) => { let s = 0; for (let i = a; i < a + n; i++) s += d[i] ** 2; return Math.sqrt(s / n); };
const bright = (d, a, n = 4410) => { let s = 0, t = 0; for (let i = a; i < a + n; i++) { s += (d[i] - d[i - 1]) ** 2; t += d[i] ** 2; } return Math.sqrt(s / t); };
const equal = (a, b) => a.every((x, i) => x === b[i]);

test('Transitions: an open line changes nothing at all, and Loop mode ignores moves', () => {
  const plain = playMoves(8192, ['', '']).out;
  for (const k of ['f', 'v']) assert.ok(equal(plain, playMoves(8192, [flat(k, 'z'), '']).out), k);
  assert.ok(equal(playMoves(8192, [''], { mode: 'loop' }).out, playMoves(8192, [FALL], { mode: 'loop' }).out));
});

test('Transitions: volume follows the line, a filter sweep opens up, and live equals export', () => {
  const plain = playMoves(8192, ['']).out, fall = playMoves(8192, [FALL]).out, rise = playMoves(8192, [RISE], { swing: 60 });
  for (const at of [.1, .3, .5, .7, .9]) { const n = Math.round(at * bar), g = level(fall, n - 2205) / level(plain, n - 2205); assert.ok(Math.abs(g - (1 - at) ** 2) < .06, `${at}: ${g}`); }
  assert.ok(bright(rise.out, 3000) < .3 * bright(plain, 3000)); assert.ok(level(rise.out, 3000) < level(plain, 3000));
  let was = 0; for (const at of [.1, .3, .5, .7, .9]) { const x = bright(rise.out, Math.round(at * bar)); assert.ok(x > was, `opens at ${at}`); was = x; }
  assert.ok(rise.done && rise.out.every(Number.isFinite));
  for (const mv of [RISE, FALL]) assert.ok(equal(playMoves(128, [mv, '', mv]).out, playMoves(8192, [mv, '', mv]).out));
});

test('Transitions: a move shapes only its own part, and a sound ringing past a drop stays dropped', () => {
  const plain = playMoves(8192, ['', '', ''], { pats: [2, 2, 2] }).out, mid = playMoves(8192, ['', FALL, ''], { pats: [2, 2, 2] }).out;
  assert.ok(equal(plain.subarray(0, bar), mid.subarray(0, bar))); assert.ok(relRms(plain.subarray(2 * bar + 400, 3 * bar), mid.subarray(2 * bar + 400, 3 * bar)) < 1e-6);
  const tail = playMoves(8192, [FALL, ''], { pats: [0, 1] }); assert.ok(level(tail.out, bar + 8000) < 1e-3, 'no jump back to full volume');
  assert.ok(level(playMoves(8192, ['', ''], { pats: [0, 1] }).out, bar + 8000) > .1, 'the same tail rings on without a move');
  assert.ok(tail.e.buses.length <= 2);
});

test('Transitions: drawing or clearing a line mid-part does not click', () => {
  const jump = d => { let m = 0; for (let i = 1; i < bar; i++) m = Math.max(m, Math.abs(d[i] - d[i - 1])); return m; };
  const plain = jump(playMoves(128, ['']).out), at = Math.round(bar * .55 / 128) * 128;
  for (const [a, b] of [['', flat('v', '5')], [flat('v', '5'), ''], ['', flat('f', '5')], [flat('f', '5'), '']]) {
    const r = playMoves(128, [a], { edit: { at, f: s => { if (b) s[0].mv = b; else delete s[0].mv; } } }).out;
    assert.ok(jump(r) < plain * 1.1 + .02, `${a || 'none'} → ${b || 'none'}: ${jump(r)} vs ${plain}`); assert.ok(r.every(Number.isFinite));
    if (b) { const m = b[0] === 'v' ? level : bright; assert.ok(m(r, bar - 9000) < .5 * m(playMoves(128, ['']).out, bar - 9000), 'and it is heard'); }
  }
});

test('Transitions: moves travel in links beside keys; damaged ones are dropped; a full song of them still opens or is refused', () => {
  const app = loadLinks();
  app.S.song = [app.mkPart('A', 0, 1, 0, 0, RISE), app.mkPart('B', 1, 2, 3, 5, FALL), app.mkPart('C', 0, 1, 0, 3), app.mkPart('D', 0, 1)];
  const code = app.encodeSongPayload().code, d = app.decodeSongUrl('#song=' + code).data.song;
  assert.deepEqual(d.map(b => [b.name, b.pat, b.bars, b.mute, b.tr, b.mv]), [['A', 0, 1, 0, undefined, RISE], ['B', 1, 2, 3, 5, FALL], ['C', 0, 1, 0, 3, undefined], ['D', 0, 1, 0, undefined, undefined]]);
  const o = JSON.parse(Buffer.from(code, 'base64url')); assert.deepEqual(o.song.map(b => b.length), [6, 6, 5, 4]);
  for (const bad of ['x' + 'z'.repeat(17), 'f123', 'f' + '-'.repeat(17), flat('v', 'z'), 7, null, { length: 18 }]) { o.song[0][5] = bad; assert.equal(app.decodeSongUrl('#song=' + Buffer.from(JSON.stringify(o)).toString('base64url')).data.song[0].mv, undefined); }
  family(app, 8); app.S.song = Array.from({ length: 32 }, (_, i) => app.mkPart('আমার গান ' + i, i & 3, 1, 0, 7, i & 1 ? RISE : FALL));
  const enc = app.encodeSongPayload(); if (!enc.err) assert.equal(app.decodeSongUrl('#song=' + enc.code).data.song[31].mv, RISE);
});

test('Shared-link regrow at 84 BPM matches live 1-beat Square + Echo + LFO-mod within < 0.5% RMS', () => {
  const app = loadLinks();
  const p = {
    p: {
      notes: [0, 1, 3, 0, 5, 3, 2, 2], on: 243, oscWave: 3, oscTune: 0, oscMod: 0.05,
      lfoRate: 2, lfoShape: 0, envA: 0.004, envD: 0.13, envS: 0.15, envR: 0.38,
      filtMode: 0, filtCut: 1560, filtRes: 0.31, filtMod: 0.35,
      fxMode: 0, fxTime: 0.41, fxFeed: 0.34, fxMix: 0.45, ampLevel: 0.8, outVol: 0.75, scale: 2
    },
    cables: ['seq.pitch>osc.pitch', 'seq.gate>env.gate', 'osc.out>filter.in', 'filter.out>amp.in', 'env.out>amp.mod', 'amp.out>fx.in', 'fx.out>out.in', 'lfo.out>filter.mod', 'lfo.out>fx.mod']
  };
  const bar84 = Math.round(sr * 240 / 84), beat84 = Math.round(bar84 / 4);
  let got = null;
  const live = new SongEngine(sr, m => { if (m.t === 'captured') got = m; });
  live.msg({ t: 'patch', patch: p });
  live.msg({ t: 'set', v: { bpm: 84, swing: 0, pats: [Array(8).fill(0)], song: [], patchOn: true } });
  live.msg({ t: 'play', mode: 'loop' });
  const warm = new Float32Array(128), total = bar84 * 4 + beat84 * 2;
  for (let i = 0; i < total; i += 128) live.render(warm, Math.min(128, total - i));
  live.msg({ t: 'capture', src: 'patch', beats: 1, id: 'c84' });
  assert.ok(got && got.recipe, 'live 1-beat capture produced a recipe');
  app.S.bpm = 84; app.smp.s84 = { d: got.d, sr };
  app.S.pads[3] = app.pad('Answer', 's84', p, false, got.recipe);
  const code = app.encodeSongPayload().code;
  const decoded = app.decodeSongUrl('#song=' + code);
  const sharedBeat = decoded.localSmp[decoded.data.pads[3].sid].d;
  const err = relRms(got.d, sharedBeat);
  assert.ok(err < 0.005, `expected <0.5% RMS diff at 84 BPM Echo beat, got ${(err * 100).toFixed(3)}%`);
});

test('Living Dares: Nervous, Breathe, Disguise, and judgment-only Argue evaluate honestly', () => {
  const calm = gated({ oscWave: 2, filtCut: 900, filtRes: 0.25, envD: 0.35, envS: 0.3, lfoRate: 1.5 });
  // 1. Nervous: calm patch is not solved; changing notes, scale, or tuning is flagged; fast LFO modulation solves it
  const n0 = SongEngine.analyzeDare('nervous', calm, calm, 100);
  assert.equal(n0.solved, false);
  assert.ok(!/LFO|Sweep|Wobble/.test(n0.cue), 'first cue should not spoil cable names');
  assert.ok(/LFO/.test(n0.hint), 'explicit hint offers wiring direction');
  const changedNotes = structuredClone(calm); changedNotes.p.notes[0] = 7;
  assert.equal(SongEngine.analyzeDare('nervous', changedNotes, calm, 100).notesChanged, true);
  const changedScale = structuredClone(calm); changedScale.p.scale = 1;
  assert.equal(SongEngine.analyzeDare('nervous', changedScale, calm, 100).notesChanged, true);
  const changedTune = structuredClone(calm); changedTune.p.oscTune = 12;
  assert.equal(SongEngine.analyzeDare('nervous', changedTune, calm, 100).notesChanged, true);
  const nervous = structuredClone(calm);
  nervous.p.lfoRate = 7.5; nervous.p.filtMod = 0.85; nervous.p.oscMod = 0.28;
  nervous.cables.push('lfo.out>filter.mod', 'lfo.out>osc.mod');
  const n1 = SongEngine.analyzeDare('nervous', nervous, calm, 100);
  assert.equal(n1.solved, true, `expected nervous to solve: ${JSON.stringify(n1)}`);
  assert.ok(n1.warmth > n0.warmth + 0.3);
  // Unchanged already-nervous patch must NOT self-solve, and calming it down MUST solve in settle mode!
  const nSelf = SongEngine.analyzeDare('nervous', nervous, nervous, 100);
  assert.equal(nSelf.solved, false);
  assert.equal(nSelf.mode, 'settle');
  assert.ok(nSelf.warmth <= 0.2, `unchanged patch should stay cool, got ${nSelf.warmth}`);
  const nSettled = SongEngine.analyzeDare('nervous', calm, nervous, 100);
  assert.equal(nSettled.mode, 'settle');
  assert.equal(nSettled.solved, true, `expected calming a restless patch to solve: ${JSON.stringify(nSettled)}`);
  assert.ok(nSettled.warmth > nSelf.warmth + 0.4);

  // 2. Breathe: veiled long sustain is cool; bright pluck with silence gap solves
  const veiled = gated({ oscWave: 0, filtCut: 240, envD: 1.4, envS: 0.85, envR: 0.6 });
  const b0 = SongEngine.analyzeDare('breathe', veiled, veiled, 100);
  assert.equal(b0.solved, false);
  const crisp = gated({ oscWave: 2, filtCut: 4800, filtRes: 0.35, envA: 0.002, envD: 0.07, envS: 0.02, envR: 0.04 });
  const b1 = SongEngine.analyzeDare('breathe', crisp, veiled, 100);
  assert.equal(b1.solved, true, `expected breathe to solve: ${JSON.stringify(b1)}`);
  assert.ok(b1.warmth > b0.warmth + 0.25);

  // 3. Disguise: tracks catch -> peel -> child -> pattern progression
  const d0 = SongEngine.analyzeDare('disguise', calm, calm, 100, null, { pads: [], pats: [] });
  const d1 = SongEngine.analyzeDare('disguise', calm, calm, 100, null, {
    pads: [{ sid: 'p1', aid: 'a1' }, { sid: 'p2', aid: 'a2', parentAids: ['a1'] }],
    pats: [[1, 4]]
  });
  assert.equal(d0.solved, false); assert.equal(d1.solved, true); assert.equal(d1.warmth, 1);

  // 4. Argue: never fakes a warmth score
  const a0 = SongEngine.analyzeDare('argue', calm, calm, 100);
  assert.equal(a0.measurable, false); assert.equal(a0.warmth, null);
});

test('Perform live master filter is audible in Song mode and exact-zero when bypassed', () => {
  const renderSongBar = perf => {
    const e = new SongEngine(sr);
    e.msg({ t: 'patch', patch: patch() });
    e.msg({ t: 'sample', id: 'r', d: ring, sr });
    const row = Array(8).fill(0); row[0] = 0x1111;
    e.msg({ t: 'set', v: { bpm: 120, swing: 0, patchOn: false, pads: [{ sid: 'r', start: 0, end: 1, semi: 0, gain: 0.8, rev: false }], pats: [row], acc: [Array(8).fill(0)], song: [{ id: 's0', pat: 0, bars: 1, mute: 0 }] } });
    if (perf) e.msg({ t: 'perf', ...perf });
    e.msg({ t: 'play', mode: 'song' });
    const out = new Float32Array(bar);
    for (let i = 0; i < bar; i += 128) e.render(out.subarray(i, i + 128), Math.min(128, bar - i));
    return out;
  };
  const dry = renderSongBar(null);
  const off = renderSongBar({ on: false, cut: 280, res: 0.6 });
  const wet = renderSongBar({ on: true, cut: 280, res: 0.6 });
  assert.ok(equal(dry, off), 'bypassed perf filter must be sample-identical to dry Song');
  assert.ok(wet.every(Number.isFinite));
  const diff = relRms(dry, wet);
  assert.ok(diff > 0.15, `expected audible Song perf filter difference >15%, got ${(diff * 100).toFixed(2)}%`);
});

test('Transitions: switching a part between Filter and Volume while it plays does not click', () => {
  const jump = d => { let m = 0; for (let i = 1; i < bar; i++) m = Math.max(m, Math.abs(d[i] - d[i - 1])); return m; };
  const at = Math.round(bar * .55 / 128) * 128, plain = jump(playMoves(128, ['']).out);
  for (const [a, b] of [['f', 'v'], ['v', 'f']]) {
    const r = playMoves(128, [flat(a, 'c')], { edit: { at, f: s => { s[0].mv = flat(b, 'c'); } } }).out;
    assert.ok(jump(r) < plain * 1.1 + .02); assert.ok(relRms(playMoves(128, [flat(b, 'c')]).out.subarray(bar - 9000, bar), r.subarray(bar - 9000, bar)) < .02, 'and settles on the new kind');
  }
});

/* ---------- faithful links and fair puzzles ---------- */
function catchWith(p, during, bars = 1) { // render, running during(e, sample) every 128 samples, then catch the last bar
  let got; const e = new SongEngine(sr, m => { if (m.t === 'captured') got = m; });
  e.msg({ t: 'patch', patch: p }); e.msg({ t: 'set', v: { bpm: 120, pats: [Array(8).fill(0)] } }); e.msg({ t: 'play', mode: 'loop' });
  for (let i = 0; i < bar * (bars + 1) + 256; i += 128) { during?.(e, i); e.render(new Float32Array(128), 128); }
  e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'patch' }); return got;
}
const viaLink = (c, app = loadLinks()) => { app.smp.s1 = { d: c.d, sr }; app.S.pads[3] = app.pad('S', 's1', JSON.parse(c.patch), c.changed, c.recipe); const enc = app.encodeSongPayload(), out = app.decodeSongUrl('#song=' + enc.code), q = out.data.pads[3]; return { enc, out, q, d: q && out.localSmp[q.sid].d }; };

test('links keep knob moves and re-plugging made while the sound was caught', () => {
  const p = gated({ filtCut: 5000 }), c = catchWith(p, (e, i) => {
    if (i < bar * 1.3 || i > bar * 1.8 || i % 512) return;
    const q = structuredClone(p); q.p.filtCut = 5000 - 4700 * (i / bar - 1.3) / .5; if (i > bar * 1.6) q.cables = q.cables.filter(x => x !== 'env.out>amp.mod'); e.msg({ t: 'patch', patch: q });
  });
  assert.ok(c.changed && c.recipe.evs.filter(e => e.t === 'patch').length > 64);
  const r = viaLink(c); assert.equal(r.q.changed, true); assert.ok(r.enc.code.length < 9000, `${r.enc.code.length}`);
  assert.ok(relRms(c.d, r.d) < .06, `${relRms(c.d, r.d)}`);
  const steady = catchWith(p); assert.ok(relRms(steady.d, viaLink(steady).d) < .02); assert.equal(viaLink(steady).q.changed, false);
  assert.ok(relRms(c.d, steady.d) > .3, 'the moves matter in this example');
});

// A sound plugged in part way through a catch is named only by a later move, never by the starting patch.
const srcOf = (q, over = {}) => ({ sid: q.sid, aid: q.aid, name: q.name, start: 0, end: 1, semi: 0, rev: false, ...over });
function catchPlugged(app, name, start, plug, later = { filtCut: 2500 }) { // plug changes the patch at .3 of the bar, later is a knob move after it
  const p = gated({ filtCut: 5000, ...start }), q = structuredClone(p); Object.assign(q.p, plug); const z = structuredClone(q); Object.assign(z.p, later);
  const at = [[Math.round(bar * 1.3 / 128) * 128, q], [Math.round(bar * 1.6 / 128) * 128, z]];
  const c = catchWith(p, (e, i) => { if (!i) for (const id in app.smp) e.msg({ t: 'sample', id, ...app.smp[id] }); for (const [t, patch] of at) if (i === t) e.msg({ t: 'patch', patch }); });
  assert.ok(c.changed); app.smp['s' + name] = { d: c.d, sr };
  return app.pad(name, 's' + name, JSON.parse(c.patch), c.changed, c.recipe);
}
const plainPad = (app, name, over) => { const p = gated(over), c = catchBar(p); app.smp['s' + name] = { d: c.d, sr }; return app.pad(name, 's' + name, p, false, c.recipe); };
const openLink = (app, change) => {
  const enc = app.encodeSongPayload(), o = JSON.parse(Buffer.from(enc.code, 'base64url')); change?.(o);
  const out = app.decodeSongUrl('#song=' + Buffer.from(JSON.stringify(o)).toString('base64url')), at = n => out.data.pads.find(q => q?.name === n);
  return { enc, o, out, at, off: n => relRms(app.smp['s' + n].d, out.localSmp[at(n).sid].d) };
};
const midIds = q => q.recipe.evs.filter(e => e.t === 'patch').flatMap(e => { const { p } = JSON.parse(e.patch); return [p.oscSrc?.sid, p.lfoSrc?.sid].filter(Boolean); });

test('links carry a sound plugged in part way through a catch, in either pad order and through later knob moves', () => {
  for (const [knob, on] of [['oscSrc', { oscWave: 5 }], ['lfoSrc', { lfoShape: 4, filtMod: .9 }]]) for (const order of [[0, 1], [1, 0]]) {
    const app = loadLinks(), a = plainPad(app, 'A', { envS: .7 }), b = catchPlugged(app, 'B', {}, { ...on, [knob]: srcOf(a) });
    app.S.pads = Array(8).fill(null); app.S.pads[order[0]] = a; app.S.pads[order[1]] = b;
    const r = openLink(app), got = r.at('B'); assert.deepEqual(r.enc.skipped, []); assert.deepEqual(r.out.omitted, []);
    assert.ok(midIds(got).length === 2 && midIds(got).every(id => id === r.at('A').sid), 'both moves point at the rebuilt sound');
    assert.equal(JSON.parse(got.recipe.evs.at(-1).patch).p[knob].aid, r.at('A').aid);
    assert.ok(r.off('B') < .06, `${knob} ${order}: ${r.off('B')}`);
    assert.ok(relRms(SongEngine.regrow(got.recipe, r.out.localSmp).d, r.out.localSmp[got.sid].d) < 1e-6, 'and it can be rebuilt again later');
  }
});

test('links carry a plugged-in sound whose pad has been cleared, and its own plugged-in sound', () => {
  const app = loadLinks(), a = plainPad(app, 'A', { envS: .7 }), b = catchPlugged(app, 'B', {}, { oscWave: 5, oscSrc: srcOf(a) }), c = catchPlugged(app, 'C', {}, { oscWave: 5, oscSrc: srcOf(b) });
  const dep = ({ name, sid, aid, patch, changed, recipe }) => ({ name, sid, aid, patch, changed, recipe });
  app.S.pads = [null, null, null, c, null, null, null, null]; app.S.deps = { sA: dep(a), sB: dep(b) };
  const r = openLink(app); assert.deepEqual(r.enc.skipped, []); assert.equal(r.o.deps.length, 2); assert.equal(Object.keys(r.out.data.deps).length, 2);
  assert.ok(r.off('C') < .1, `${r.off('C')}`); assert.ok(midIds(r.at('C')).every(id => id in r.out.data.deps));
  // The same song as an older app would have sent it: the pad still opens, rebuilt without the sound the link never had
  const old = openLink(app, o => { delete o.deps; }); assert.ok(old.at('C')); assert.deepEqual(old.out.omitted, []); assert.deepEqual(midIds(old.at('C')), []);
});

test('links follow only sounds that were heard: a source that was off, then switched on, travels; one never switched on blocks nothing', () => {
  const app = loadLinks(), a = plainPad(app, 'A', { envS: .7 }); app.S.pads = Array(8).fill(null);
  app.S.pads[0] = a; app.S.pads[1] = catchPlugged(app, 'B', { oscSrc: srcOf(a) }, { oscWave: 5 });
  app.smp.tape = { d: new Float32Array(sr).fill(.1), sr }; app.S.pads[2] = app.pad('Mix 1', 'tape', null);
  app.S.pads[3] = catchPlugged(app, 'Off', { lfoSrc: srcOf(app.S.pads[2]) }, { envR: .2 });
  app.S.pads[4] = catchPlugged(app, 'On', {}, { oscWave: 5, oscSrc: srcOf(app.S.pads[2]) });
  const r = openLink(app); assert.deepEqual(r.enc.skipped, ['Mix 1', 'On'], 'a sound built on a recording is named, not sent wrong');
  assert.ok(r.off('B') < .06, `${r.off('B')}`); assert.ok(r.off('Off') < .06, `${r.off('Off')}`);
  assert.ok(midIds(r.at('Off')).every(id => id in r.out.localSmp), 'nothing points at a sound the link does not have');
});

test('links keep slow Random LFO on Noise in step', () => {
  for (const lfoRate of [.3, .47, .75]) {
    const p = gated({ oscWave: 4, lfoShape: 3, lfoRate }); p.cables.push('lfo.out>filter.mod'); p.p.filtMod = .8;
    const c = catchWith(p, null, 3), r = viaLink(c); assert.ok(relRms(c.d, r.d) < .02, `${lfoRate} Hz: ${relRms(c.d, r.d)}`);
  }
});

test('links carry a 12-second hand take whole, and name a take that is too long', () => {
  const take = (secs, gap) => { let got; const e = new SongEngine(sr, m => { if (m.t === 'captured') got = m; }); e.msg({ t: 'patch', patch: gated({ envS: .8 }) }); e.render(new Float32Array(2048), 2048);
    for (let i = 0, k = 0; i < sr * secs; i += gap, k++) { e.msg({ t: 'key', deg: k % 8 }); e.render(new Float32Array(gap), gap); } e.msg({ t: 'key', deg: null }); e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'h' }); return got; };
  const c = take(12.3, 5500), r = viaLink(c); assert.ok(c.recipe.evs.length > 90);
  assert.equal(r.d.length, c.d.length); assert.ok(relRms(c.d, r.d) < .02, `${relRms(c.d, r.d)}`);
  const long = viaLink(take(20, 9000)); assert.deepEqual(long.enc.skipped, ['S']); assert.equal(long.q, null);
});

test('puzzles: what you can hear decides, not what you cannot', () => {
  const { puzzleMatches: same } = loadLinks(), ok = gated({ envA: .004, envD: .3, fxMode: 0, fxTime: .3, outVol: .7, oscMod: .1 }), v = (o, f) => { const q = structuredClone(ok); Object.assign(q.p, o); f?.(q); return q; };
  assert.ok(same(ok, ok)); assert.ok(!same(v({ outVol: 0 }), ok), 'silent is not solved'); assert.ok(same(v({ outVol: .55 }), ok));
  assert.ok(same(v({ envA: .003 }), ok)); assert.ok(!same(v({ envA: .2 }), ok)); assert.ok(!same(v({ filtCut: 300 }), ok));
  assert.ok(same(v({ fxTime: .9, fxMode: 2, lfoRate: 20, oscMod: .9, filtMod: -1 }), ok), 'unplugged Space, LFO and sweep do not count');
  assert.ok(!same(v({}, q => q.cables.push('lfo.out>osc.mod')), ok)); assert.ok(!same(v({ scale: 1 }), ok)); assert.ok(!same(v({ on: 254 }), ok));
  const off = structuredClone(ok); off.p.on = 254; const w = structuredClone(off); w.p.notes[0] = 9; assert.ok(same(w, off), 'the note of a step that is off'); w.p.notes[1] = 9; assert.ok(!same(w, off));
  const space = v({}, q => { q.cables = q.cables.filter(c => c !== 'amp.out>out.in').concat('amp.out>fx.in', 'fx.out>out.in'); }), s2 = structuredClone(space); s2.p.fxTime = .9; assert.ok(!same(s2, space));
});

test('Harmony: a key change does not change how loud a resonant pad is', () => {
  const p = gated({ filtCut: 330, filtRes: .75, filtMode: 1, notes: Array(8).fill(5), envS: 1 }), c = catchBar(p), all = d => level(d, 0, d.length);
  const raw = Math.max(...[-5, -2, 3, 5, 7].map(t => Math.abs(20 * Math.log10(all(SongEngine.regrow(c.recipe, null, p, t).d) / all(c.d))))); assert.ok(raw > 4, `example needs levelling: ${raw}`);
  for (const t of [-5, -2, 3, 5, 7]) { const v = SongEngine.retune(living(p, c), { m: { d: c.d, sr } }, t).d; assert.ok(Math.abs(20 * Math.log10(all(v) / all(c.d))) < 1.5, `${t}`); assert.ok(v.every(x => Math.abs(x) <= 1.0001)); }
});

test('Ripple and the loop check reach the last pad of an 8-pad family, in either pad order', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app.js'), 'utf8');
  const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  for (const reversed of [false, true]) {
    const app = loadLinks(); family(app, 8, { reversed });
    const f = new Function('S', `${cut('function aidOf', 'function padParentAids')}${cut('function padParentAids', '\nfunction ')}${cut('function padFamilySet', '\nfunction ')}${cut('function findDescendants', 'function rippleAncestor')} return { findDescendants, wouldCycle, padFamilySet };`)(app.S);
    const at = n => app.S.pads.find(p => p.name === 'Gen ' + n).aid;
    assert.equal(f.findDescendants(at(0)).length, 7); assert.equal(f.wouldCycle(at(0), at(7)), true); assert.equal(f.wouldCycle(at(7), at(0)), false);
  }
});

test('FM sounds travel in links exactly, say version 2, and leave every other link at version 1', () => {
  const fm = { oscWave: 6, fmRatio: 3.52, fmAmt: .5, fmFall: 1.5, fmTail: .3, envR: 1.2, filtCut: 14000, filtRes: 0 };
  const p = gated(fm), c = catchBar(p); assert.ok(c.recipe.st.fm);
  const r = viaLink(c); assert.ok(relRms(c.d, r.d) < .002, `${relRms(c.d, r.d)}`);
  assert.equal(JSON.parse(Buffer.from(r.enc.code, 'base64url')).v, 2); assert.equal(r.q.patch.p.fmRatio, 3.52); assert.deepEqual(Object.keys(r.q.recipe.st.fm).sort(), ['amt', 'env', 'gate', 'ph', 'up']);
  const moved = catchWith(p, (e, i) => { if (i === Math.round(bar * 1.4 / 128) * 128) { const q = structuredClone(p); q.p.fmAmt = .9; q.p.fmRatio = 2; e.msg({ t: 'patch', patch: q }); } });
  assert.ok(relRms(moved.d, viaLink(moved).d) < .005, `${relRms(moved.d, viaLink(moved).d)}`);
  const enter = catchWith(gated({}), (e, i) => { if (i === Math.round(bar * 1.4 / 128) * 128) e.msg({ t: 'patch', patch: p }); }), en = viaLink(enter);
  assert.ok(relRms(enter.d, en.d) < .02); assert.equal(JSON.parse(Buffer.from(en.enc.code, 'base64url')).v, 2, 'FM reached only by a later knob move still counts');
  const saw = viaLink(catchBar(gated({}))); const o = JSON.parse(Buffer.from(saw.enc.code, 'base64url')); assert.equal(o.v, 1); assert.doesNotMatch(JSON.stringify(o), /"fm/);
});

test('damaged FM values in a link are held in range and never go bad', () => {
  const app = loadLinks(), c = catchBar(gated({ oscWave: 6, fmRatio: 2 })); app.smp.s1 = { d: c.d, sr }; app.S.pads[3] = app.pad('S', 's1', JSON.parse(c.patch), false, c.recipe);
  const o = JSON.parse(Buffer.from(app.encodeSongPayload().code, 'base64url')), it = o.pads.find(x => x?.k === 'r');
  for (const [fm, p] of [[[9, -4, 1, 1, 1e9], { fmRatio: 1e9, fmAmt: -5 }], ['x', { fmFall: 'x', fmTail: null }], [[1], {}], [null, { fmRatio: 0 }]]) {
    const z = structuredClone(o), t = z.pads[o.pads.indexOf(it)]; t.fm = fm; Object.assign(t.patch.p, p);
    const out = app.decodeSongUrl('#song=' + Buffer.from(JSON.stringify(z)).toString('base64url')); const q = out.data.pads.find(x => x?.name === 'S');
    assert.ok(q && out.localSmp[q.sid].d.every(x => Number.isFinite(x) && Math.abs(x) < 4)); assert.ok(q.patch.p.fmRatio >= .25 && q.patch.p.fmRatio <= 16);
  }
});

test('FM puzzles: the FM knobs count only while the FM wave is on, and Ratio has to be close', () => {
  const app = loadLinks(), a = gated({ oscWave: 6, fmRatio: 2, fmAmt: .5, fmFall: 1, fmTail: .2 }), w = (over) => { const q = structuredClone(a); Object.assign(q.p, over); return q; };
  assert.equal(app.puzzleMatches(w({ fmRatio: 2.02, fmAmt: .55 }), a), true);
  for (const over of [{ fmRatio: 2.2 }, { fmAmt: .8 }, { fmFall: 3 }, { fmTail: .7 }, { oscWave: 0 }]) assert.equal(app.puzzleMatches(w(over), a), false, JSON.stringify(over));
  assert.equal(app.puzzleMatches(w({ oscWave: 2, fmRatio: 9 }), w({ oscWave: 2 })), true);
  const back = app.decodePuzzle('#puzzle=' + app.encodePuzzle({ v: 1, ok: a, bad: w({ fmRatio: 5 }) })); assert.equal(back.bad.p.fmRatio, 5);
});

/* Stop signals and jumps: live controls that never touch the saved song */
function drums(mode, song) {
  const { e, run } = start(mode), seen = [];
  const d = Float32Array.from({ length: 4000 }, (_, i) => Math.sin(i / 9) * Math.exp(-i / 900));
  e.msg({ t: 'sample', id: 'k', d, sr });
  e.msg({ t: 'set', v: { patchOn: false, pads: [0, 1].map(() => ({ sid: 'k', start: 0, end: 1, semi: 0, gain: 1 })), pats: [[1, 1 << 8], [1 << 4, 0]], ...(song ? { song } : {}) } });
  const hit = e.hit.bind(e); e.hit = (i, ...a) => { seen.push([e.block, e.bar, e.step % 16, i]); hit(i, ...a); };
  return { e, run, seen };
}
test('a held pad skips its steps, others play on, and it returns when let go', () => {
  const { e, run, seen } = drums('loop');
  e.msg({ t: 'hold', mask: 1 }); run(bar);
  assert.deepEqual(seen.map(x => x[3]), [1]);
  e.msg({ t: 'hold', mask: 0 }); seen.length = 0; run(bar);
  assert.deepEqual(seen.map(x => x[3]).sort(), [0, 1]);
});
test('holding a pad ends the sound it is making, and playing it by hand still works', () => {
  const { e, run } = drums('loop'); run(1000);
  assert.equal(e.voices.filter(v => v.pad === 0).length, 1);
  e.msg({ t: 'hold', mask: 1 }); run(2000); assert.equal(e.voices.filter(v => v.pad === 0).length, 0);
  e.msg({ t: 'pad', i: 0 }); assert.equal(e.voices.filter(v => v.pad === 0).length, 1);
});
const three = [{ id: 'a', pat: 0, bars: 2, mute: 0 }, { id: 'b', pat: 1, bars: 1, mute: 0 }, { id: 'c', pat: 0, bars: 1, mute: 0 }];
test('a song can start at a later bar and still end on time', () => {
  const { e, run, seen } = drums('song', three);
  e.msg({ t: 'play', mode: 'song', from: 2 }); run(100);
  assert.equal(e.block, 1); assert.equal(e.bar, 2);
  run(bar * 3); assert.equal(e.playing, false); assert.deepEqual([...new Set(seen.map(x => x[0]))], [1, 2]);
});
test('a jump waits for the bar line, and stop forgets it', () => {
  const { e, run } = drums('song', three); run(bar / 2);
  e.msg({ t: 'jump', bar: 3 }); run(bar / 4); assert.equal(e.bar, 0); assert.equal(e.jump, 3);
  run(bar / 2); assert.equal(e.bar, 3); assert.equal(e.block, 2); assert.equal(e.jump, null);
  e.msg({ t: 'jump', bar: 0 }); e.msg({ t: 'stop' }); e.msg({ t: 'play', mode: 'song' }); assert.equal(e.jump, null);
});
test('a jump past the end finishes the song, and a jump in Loop does nothing', () => {
  const a = drums('song', three); a.run(100); a.e.msg({ t: 'jump', bar: 99 }); a.run(bar); assert.equal(a.e.playing, false);
  const b = drums('loop'); b.run(100); b.e.msg({ t: 'jump', bar: 5 }); b.run(bar * 2); assert.ok(b.e.bar < 5);
});
