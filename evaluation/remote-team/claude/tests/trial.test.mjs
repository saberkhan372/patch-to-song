import test from 'node:test';
import assert from 'node:assert/strict';
import { T, run, near } from './trial-fixture.mjs';
const good = (name, o, off, drift, more = () => {}) => test(name, () => { const r = run(o); assert.equal(r.verdict, 'measured', r.reasons.join('; ')); near(r.offsetMs, off, .3, 'offset'); near(r.driftMsPerMin, drift, .1, 'drift'); more(r); });
good('a fixed offset with no drift', { offset: () => 12 }, 12, 0, r => { assert.equal(r.matched, 600); assert.ok(r.residualP95Ms < .1); });
good('an early follower has a negative offset', { offset: () => -37.4, sr: 44100 }, -37.4, 0);
good('drift is kept apart from the fixed offset', { offset: t => 20 + 12 * t / 60 }, 20, 12, r => near(r.endOffsetMs, 80, .5, 'end'));
good('drift the other way crosses zero', { offset: t => 15 - 6 * t / 60 }, 15, -6);
good('room noise, hum, reflections and lost clicks', { offset: t => 8 + 3 * t / 60, noise: .02, hum: .1, echo: .7, miss: .08 }, 8, 3, r => { assert.ok(r.missingHost > 20 && r.missingFollower > 20); assert.ok(r.residualP95Ms < 1); });
