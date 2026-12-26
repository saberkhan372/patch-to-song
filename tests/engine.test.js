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
  assert.deepEqual(stops(), [{ t: 'stopped', mode: 'song', cut: true }]);
  assert.equal(e.playing, false);

  events.length = 0;
  e.msg({ t: 'play', mode: 'song' });
  run(bar + 128);
  assert.deepEqual(events.map(m => m.t), ['bar', 'stopped']);
  assert.equal(stops()[0].cut, false);
});

test('removing an earlier part while a later one plays does not crash', () => {
  const { e, run, events } = start('song');
  e.msg({ t: 'set', v: { song: [0, 1, 0].map(pat => ({ pat, bars: 1, mute: 0 })) } });
  run(bar + 128);
  e.msg({ t: 'set', v: { song: e.song.slice(1) } });
  assert.ok(run(bar * 2).every(Number.isFinite));
  assert.equal(events.filter(m => m.t === 'stopped').length, 1);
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
