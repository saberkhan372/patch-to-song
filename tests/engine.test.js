const test = require('node:test');
const assert = require('node:assert/strict');
const { SongEngine } = require('../engine.js');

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
