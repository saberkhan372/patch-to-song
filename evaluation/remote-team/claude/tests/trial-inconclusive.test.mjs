import test from 'node:test';
import assert from 'node:assert/strict';
import { T, run, near } from './trial-fixture.mjs';
const bad = (name, o, why) => test('inconclusive: ' + name, () => { const r = run({ sec: 90, ...o }); assert.equal(r.verdict, 'inconclusive'); assert.match(r.reasons.join('; '), why); });
bad('follower silent', { mute: 'follower', noise: .01 }, /follower/);
bad('both devices play the host sound', { roles: ['host', 'host'], offset: () => 30 }, /follower/);
bad('noise only', { hostGain: 0, folGain: 0, noise: .1 }, /host/);
bad('silence', { hostGain: 0, folGain: 0 }, /too few/);
bad('noise buries the clicks', { hostGain: .01, folGain: .01, noise: .3 }, /./);
bad('half the clicks lost', { miss: .45 }, /./);
bad('wrong tempo', { beat: 60 / 111 }, /./);
bad('nearly half a bar apart', { offset: () => 960 }, /half a bar/);
bad('playback jumps 60 ms part way', { offset: t => t < 45 ? 10 : 70 }, /./);
bad('too short', { sec: 20 }, /30 seconds/);
bad('one device stops a third of the way in', { offset: t => t < 30 ? 10 : 1e6 }, /missing for much/);
test('the played signal and WAV files round trip', () => {
  for (const sr of [44100, 48000]) { const h = T.signal('host', sr, 60), f = T.signal('follower', sr, 60), late = Math.round(.018 * sr), x = new Float32Array(h.length + late); h.forEach((v, i) => x[i] += v * .5); f.forEach((v, i) => x[i + late] += v * .5);
    const w = T.readWav(T.writeWav(x, sr)), r = T.analyze(w.x, w.sr); assert.equal(w.sr, sr); assert.equal(r.verdict, 'measured', r.reasons.join()); near(r.offsetMs, late / sr * 1000, .05, 'offset'); assert.match(r.note, /two minutes/); }
  assert.throws(() => T.readWav(new ArrayBuffer(100)), /not a WAV/);
});
