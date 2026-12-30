import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost, createMultiSurface } from '../remote-host.mjs';
import { connect } from '../remote-client.mjs';

const cue = {type:'cue',pattern:2};
const fillDown = {type:'fill',down:true};
const mixDown = {type:'mix',down:true,x:.2,y:.8};

function pairHost(t) {
  t.mock.timers.enable({apis:['setInterval','Date'], now:0});
  let message, fill = false, mix = false;
  const cues = [];
  const port = {postMessage: value => message = value, close() {}};
  const host = createHost({
    state: () => Object.freeze({playing:true,mode:'loop',queued:null,fill}),
    cue: pattern => cues.push(pattern),
    fill: down => { fill = down; },
    mix: down => { mix = down; return down; }
  }, () => {}, Date.now);
  t.after(() => host.disconnect());
  assert.ok(host.pair(port));
  return {
    host, cues,
    get message() { return message; },
    get holds() { return {fill,mix}; },
    send(seq, gesture, ticket = message.ticket, holds) {
      const data = {ticket,seq,gesture};
      if (holds !== undefined) data.holds = holds;
      port.onmessage({data});
    },
    tick: ms => t.mock.timers.tick(ms)
  };
}

test('only a fresh, valid command from the paired port can cue or hold', t => {
  const remote = pairHost(t);
  assert.equal(remote.host.pair({}),false);
  remote.send(2,{type:'cue',pattern:4});
  remote.send(3,{type:'cue',pattern:1.5});
  remote.send(4,{type:'mix',down:true,x:NaN,y:1});
  remote.send(5,{type:'fill',down:1});
  remote.send(6,{type:'play'});
  remote.send(7,{...cue,extra:true});
  assert.deepEqual(remote.cues,[]);
  assert.deepEqual(remote.holds,{fill:false,mix:false});
  remote.send(1,cue);
  remote.send(1,cue);
  assert.deepEqual(remote.cues,[2]);
});

test('a 700ms-old heartbeat refreshes liveness and keeps both holds active', t => {
  const remote = pairHost(t);
  const {ticket} = remote.message;
  remote.tick(200);
  remote.send(1,fillDown);
  remote.send(2,mixDown);
  remote.tick(500);
  remote.send(3,null,ticket);
  remote.send(4,null,ticket);
  remote.tick(100);
  assert.equal(remote.message.state.connected,true);
  assert.deepEqual(remote.holds,{fill:true,mix:true});
  assert.deepEqual(remote.host.report(),{samples:1,median:700,p95:700,landed:0,missed:0,stale:0});
});

test('700ms-old mix, fill, and release gestures lift holds with the session active', t => {
  const remote = pairHost(t);
  const {ticket} = remote.message;
  remote.tick(200);
  remote.send(1,fillDown);
  remote.send(2,mixDown);
  remote.tick(500);
  remote.send(3,{type:'mix',down:false},ticket);
  assert.deepEqual(remote.holds,{fill:true,mix:false});
  remote.send(4,{type:'fill',down:false},ticket);
  assert.deepEqual(remote.holds,{fill:false,mix:false});
  remote.send(5,fillDown);
  remote.send(6,mixDown);
  remote.send(7,{type:'release'},ticket);
  assert.deepEqual(remote.holds,{fill:false,mix:false});
  remote.tick(100);
  assert.equal(remote.message.state.connected,true);
  assert.equal(remote.host.report().stale,0);
});

test('700ms-old down gestures count as stale and refresh liveness', t => {
  const remote = pairHost(t);
  const {ticket} = remote.message;
  remote.tick(700);
  remote.send(1,cue,ticket);
  assert.equal(remote.host.report().stale,1);
  remote.send(2,fillDown,ticket);
  remote.send(3,mixDown,ticket);
  remote.send(3,cue);
  assert.deepEqual(remote.cues,[]);
  assert.deepEqual(remote.holds,{fill:false,mix:false});
  assert.equal(remote.host.report().stale,3);
  remote.tick(800);
  assert.equal(remote.message.state.connected,true);
});

test('an unknown ticket leaves active holds to the idle timeout', t => {
  const remote = pairHost(t);
  remote.send(1,fillDown);
  remote.send(2,mixDown);
  remote.tick(500);
  remote.send(3,{type:'release'},'wrong');
  remote.send(4,null,null);
  assert.equal(remote.host.report().stale,2);
  assert.deepEqual(remote.holds,{fill:true,mix:true});
  remote.tick(100);
  assert.equal(remote.message.state.connected,true);
  assert.deepEqual(remote.holds,{fill:false,mix:false});
});

test('silence releases Fill and Mix at 600ms and disconnects at 1500ms', t => {
  const remote = pairHost(t);
  remote.send(1,fillDown);
  remote.send(2,mixDown);
  remote.tick(500);
  remote.send(3,{type:'fill',down:1});
  remote.tick(99);
  assert.deepEqual(remote.holds,{fill:true,mix:true});
  remote.tick(1);
  assert.equal(remote.message.state.connected,true);
  assert.equal(remote.message.state.fill,false);
  assert.equal(remote.message.state.mix,false);
  assert.deepEqual(remote.holds,{fill:false,mix:false});
  remote.tick(899);
  assert.equal(remote.message.state.connected,true);
  remote.tick(1);
  assert.deepEqual(remote.message,{connected:false});
});

test('a ticket expires at 1500ms even while the session is active', t => {
  const remote = pairHost(t);
  const {ticket} = remote.message;
  remote.tick(1000);
  remote.send(1,null);
  remote.tick(499);
  remote.send(2,null,ticket);
  assert.equal(remote.host.report().p95,1499);
  remote.tick(1);
  remote.send(3,null,ticket);
  assert.equal(remote.host.report().stale,1);
  remote.send(3,cue);
  assert.deepEqual(remote.cues,[2]);
});

test('a fresh heartbeat releases holds after their lifts arrive on an expired ticket', t => {
  const remote = pairHost(t);
  const {ticket} = remote.message;
  remote.tick(1400);
  remote.send(1,fillDown);
  remote.send(2,mixDown);
  remote.tick(100);

  const released = {fill:false,mix:false};
  remote.send(3,{type:'fill',down:false},ticket,{fill:false,mix:true});
  remote.send(4,{type:'mix',down:false},ticket,released);
  assert.equal(remote.host.report().stale,2);
  assert.deepEqual(remote.holds,{fill:true,mix:true});

  remote.send(5,null,remote.message.ticket,released);
  assert.deepEqual(remote.holds,released);
});

test('a heartbeat snapshot cannot start holds or restore preempted Mix', t => {
  const remote = pairHost(t);
  const held = {fill:true,mix:true};
  remote.send(1,null,remote.message.ticket,held);
  assert.deepEqual(remote.holds,{fill:false,mix:false});

  remote.send(2,fillDown);
  remote.send(3,mixDown);
  assert.deepEqual(remote.holds,held);
  remote.host.localMix();
  remote.tick(100);
  remote.send(4,null,remote.message.ticket,held);
  assert.deepEqual(remote.holds,{fill:true,mix:false});
  remote.send(5,mixDown,remote.message.ticket,held);
  assert.deepEqual(remote.holds,{fill:true,mix:false});
});

test('malformed snapshots leave holds, sequence, and liveness untouched', t => {
  const remote = pairHost(t);
  remote.send(1,fillDown);
  remote.send(2,mixDown);
  remote.tick(500);
  remote.send(3,null,remote.message.ticket,{fill:1,mix:false});
  remote.send(4,{type:'release'},remote.message.ticket,{fill:false,mix:false,extra:true});
  assert.deepEqual(remote.holds,{fill:true,mix:true});
  assert.equal(remote.host.report().samples,0);

  remote.tick(100);
  assert.deepEqual(remote.holds,{fill:false,mix:false});
  remote.send(3,cue);
  assert.deepEqual(remote.cues,[2]);
});

const keyDown = i => ({ type: 'key', i, down: true });
const keyUp = i => ({ type: 'key', i, down: false });
const synthDown = gen => ({ type: 'synth', down: true, x: .2, y: .8, gen });
const synthUp = { type: 'synth', down: false };
const released = { fill: false, mix: false, key: null, synth: false, padFx: false };

function pairLeadHost(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 });
  const state = { playing: true, mode: 'loop', queued: null, fill: false, scale: 0, patchGen: 2 };
  const keys = [], synth = [];
  let message, seq = 0;
  const port = { postMessage(value) { message = value; }, close() {} };
  const host = createHost({
    state: () => Object.freeze({ ...state }),
    fill(down) { state.fill = down; },
    mix: down => down,
    key(i, down) { keys.push([i, down]); },
    synth(down, ...xy) { synth.push([down, ...xy]); return down; }
  }, () => {}, Date.now);
  t.after(() => host.disconnect());
  assert.ok(host.pair(port));
  return {
    host, state, keys, synth,
    get message() { return message; },
    send(gesture, holds, ticket = message.ticket) {
      port.onmessage({ data: { ticket, seq: ++seq, gesture, holds } });
    },
    tick: ms => t.mock.timers.tick(ms)
  };
}

test('lead keys dedupe, switch and survive transient idle until disconnect', t => {
  const remote = pairLeadHost(t);
  remote.send(keyDown(0));
  remote.send(keyDown(0));
  remote.send(keyDown(7));
  remote.send(keyUp(0));
  remote.send(keyUp(7));
  remote.send(keyUp(7));
  remote.send(keyDown(3));
  const played = [[0, true], [7, true], [7, false], [3, true]];
  assert.deepEqual(remote.keys, played);

  remote.send(fillDown);
  remote.send(mixDown);
  remote.send(synthDown(2));
  remote.tick(599);
  assert.deepEqual(
    { fill: remote.message.state.fill, mix: remote.message.state.mix, key: remote.message.state.key, synth: remote.message.state.synth },
    { fill: true, mix: true, key: 3, synth: true }
  );
  remote.tick(1);
  assert.deepEqual(remote.synth, [[true, .2, .8], [false]]);
  assert.equal(remote.message.state.fill, false);
  assert.equal(remote.message.state.mix, false);
  assert.equal(remote.message.state.synth, false);
  assert.equal(remote.message.state.key, 3);
  remote.tick(899);
  assert.deepEqual(remote.keys, played);
  remote.tick(1);
  assert.deepEqual(remote.message, { connected: false });
  assert.deepEqual(remote.keys, [...played, [null, false]]);
});

test('scale changes lift the lead key and heartbeat snapshots only reconcile releases', t => {
  const remote = pairLeadHost(t);
  remote.send(null, { ...released, key: 3, synth: true, gen: 2 });
  assert.deepEqual(remote.keys, []);
  assert.deepEqual(remote.synth, []);

  remote.send(keyDown(3));
  remote.state.scale = 1;
  remote.tick(100);
  assert.equal(remote.message.state.scale, 1);
  assert.equal(remote.message.state.key, null);
  assert.deepEqual(remote.keys, [[3, true], [null, false]]);

  remote.send(keyDown(4));
  remote.send(synthDown(2));
  remote.send(null, { ...released, key: 3, synth: true });
  assert.deepEqual(remote.keys, [[3, true], [null, false], [4, true]]);
  remote.send(null, released);
  assert.deepEqual(remote.keys, [[3, true], [null, false], [4, true], [null, false]]);
  assert.deepEqual(remote.synth, [[true, .2, .8], [false]]);
});

test('Synth checks patch generation and local preemption lasts until lift', t => {
  const remote = pairLeadHost(t);
  remote.send(synthDown(1));
  assert.deepEqual(remote.synth, []);
  remote.send(synthDown(2));
  remote.state.patchGen = 3;
  remote.send(synthDown(2));
  assert.deepEqual(remote.synth, [[true, .2, .8], [false]]);

  remote.send(synthDown(3));
  remote.host.localPatch();
  const preempted = [[true, .2, .8], [false], [true, .2, .8], [false]];
  remote.send(synthDown(3));
  assert.deepEqual(remote.synth, preempted);
  remote.send(synthUp);
  remote.send(synthDown(3));
  assert.deepEqual(remote.synth, [...preempted, [true, .2, .8]]);
});

test('malformed lead gestures and snapshots leave active Lead controls alone', t => {
  const remote = pairLeadHost(t);
  const invalidGestures = [
    keyDown(-1), keyDown(8), keyDown(1.5), { ...keyDown(1), down: 1 }, { ...keyDown(1), extra: true },
    synthDown(-1), synthDown(2 ** 53), { ...synthDown(2), x: 1.1 }, { ...synthDown(2), y: NaN },
    { ...synthUp, gen: 2 }
  ];
  for (const gesture of invalidGestures) remote.send(gesture);
  assert.deepEqual(remote.keys, []);
  assert.deepEqual(remote.synth, []);

  remote.send(keyDown(1));
  remote.send(synthDown(2));
  for (const invalid of [{ key: 8 }, { key: undefined }, { synth: 0 }, { gen: -1 }, { gen: 2 ** 53 }]) {
    remote.send({ type: 'release' }, { ...released, ...invalid });
  }
  assert.deepEqual(remote.keys, [[1, true]]);
  assert.deepEqual(remote.synth, [[true, .2, .8]]);
});

test('client snapshots track Lead lifts and clear holds on host state changes', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.addEventListener = () => {};
  globalThis.document = { addEventListener() {} };
  t.after(() => {
    delete globalThis.addEventListener;
    delete globalThis.document;
  });
  const messages = [], updates = [];
  const port = { postMessage(value) { messages.push(value); }, close() {} };
  let send;
  const close = connect(port, {}, (_, emit) => {
    send = emit;
    return { update: state => updates.push(state), destroy() {} };
  });
  t.after(close);
  const state = { connected: true, playing: true, mode: 'loop', scale: 0, patchGen: 2 };
  const update = changes => {
    Object.assign(state, changes);
    const ticket = 'ticket-' + updates.length;
    port.onmessage({ data: { ticket, state: { ...state } } });
    assert.equal(messages.at(-1).ticket, ticket);
    assert.equal(messages.at(-1).gesture, null);
    assert.deepEqual(updates.at(-1), state);
  };
  const holds = () => messages.at(-1).holds;
  update();
  assert.deepEqual(holds(), released);
  send(keyDown(1));
  send(keyDown(3));
  send(keyUp(1));
  send(synthDown(2));
  assert.deepEqual(holds(), { ...released, key: 3, synth: true });
  update({ scale: 1 });
  assert.deepEqual(holds(), { ...released, synth: true });
  send(keyDown(5));
  update({ patchGen: 3 });
  assert.deepEqual(holds(), { ...released, key: 5 });
  send(keyUp(5));
  assert.deepEqual(holds(), released);
  send(synthDown(3));
  send(synthUp);
  assert.deepEqual(holds(), released);
  send(fillDown);
  send(mixDown);
  send(keyDown(7));
  send(synthDown(3));
  update({ playing: false });
  assert.deepEqual(holds(), released);

  update({ playing: true, fxGen: 4 });
  send({ type: 'padFx', down: true, x: .3, y: .7, gen: 4 });
  assert.deepEqual(holds(), { ...released, padFx: true });
  update({ fxGen: 5 });
  assert.deepEqual(holds(), released);
  send({ type: 'padFx', down: true, x: .3, y: .7, gen: 5 });
  send({ type: 'release' });
  assert.deepEqual(holds(), released);
});

const pad = i => ({ type: 'pad', i });
const fxDown = gen => ({ type: 'padFx', down: true, x: .3, y: .7, gen });
const fxUp = { type: 'padFx', down: false };

function connectFakeHost(t, surface, coord, slot) {
  let message, seq = 0;
  const port = { postMessage(value) { message = value; }, close() {} };
  const host = createHost(surface, () => {}, Date.now);
  coord?.attach(host, slot);
  t.after(() => host.disconnect());
  assert.ok(host.pair(port));
  return {
    host,
    get message() { return message; },
    send(gesture, holds, ticket = message.ticket) {
      port.onmessage({ data: { ticket, seq: ++seq, gesture, holds } });
    }
  };
}

function performanceSurface(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 });
  const state = { playing: true, mode: 'loop', queued: null, fill: false, patchGen: 2, fxGen: 4 };
  const calls = [];
  const surface = {
    state: () => ({ ...state }),
    pad: i => calls.push(['pad', i]),
    fill(down) { state.fill = down; calls.push(['fill', down]); },
    mix(down, ...xy) { calls.push(['mix', down, ...xy]); return down; },
    key: (i, down) => calls.push(['key', i, down]),
    synth(down, ...xy) { calls.push(['synth', down, ...xy]); return down; },
    padFx(down, ...xy) { calls.push(['padFx', down, ...xy]); return down; }
  };
  return { surface, state, calls, tick: ms => t.mock.timers.tick(ms) };
}

test('valid one-shot pad taps fire once and tickets become stale at 600ms', t => {
  const { surface, calls, tick } = performanceSurface(t);
  const remote = connectFakeHost(t, surface);
  const { ticket } = remote.message;
  for (const i of [-1, 8, 1.5]) remote.send(pad(i));
  remote.send({ ...pad(3), extra: true });
  tick(599);
  remote.send(pad(0), released, ticket);
  tick(1);
  remote.send(pad(1), released, ticket);
  remote.send(pad(7), released);
  tick(100);
  assert.deepEqual(calls.filter(([type]) => type === 'pad'), [['pad', 0], ['pad', 7]]);
  assert.equal(remote.host.report().stale, 1);
});

test('Pad FX checks generation, lifts on idle and reconciliation, and honors local preemption', t => {
  const { surface, state, calls, tick } = performanceSurface(t);
  const remote = connectFakeHost(t, surface);
  const fxCalls = () => calls.filter(([type]) => type === 'padFx');
  const start = ['padFx', true, .3, .7], stop = ['padFx', false];

  remote.send(fxDown(3));
  assert.deepEqual(fxCalls(), []);
  remote.send(fxDown(4));
  tick(599);
  assert.equal(remote.message.state.padFx, true);
  assert.deepEqual(fxCalls(), [start]);
  tick(1);
  assert.equal(remote.message.state.padFx, false);
  assert.deepEqual(fxCalls(), [start, stop]);

  remote.send(fxDown(4));
  remote.send(null, { ...released, padFx: true });
  assert.deepEqual(fxCalls().slice(2), [start]);
  remote.send(null, released);
  assert.deepEqual(fxCalls().slice(2), [start, stop]);

  remote.send(fxDown(4));
  state.fxGen++;
  remote.send(fxDown(4));
  assert.deepEqual(fxCalls().slice(4), [start, stop]);
  remote.send(fxDown(5));
  remote.host.localFx();
  remote.send(fxDown(5));
  assert.deepEqual(fxCalls().slice(6), [start, stop]);
  remote.send(fxUp);
  remote.send(fxDown(5));
  assert.deepEqual(fxCalls().slice(6), [start, stop, start]);
});

test('companion heartbeats and disconnects release only controls owned by that slot', t => {
  const { surface, state, calls, tick } = performanceSurface(t);
  const coord = createMultiSurface(surface);
  const a = connectFakeHost(t, coord.forSlot(0), coord, 0);
  const b = connectFakeHost(t, coord.forSlot(1), coord, 1);
  a.send(fillDown);
  a.send(mixDown);
  b.send(keyDown(2));
  b.send(synthDown(2));
  b.send(fxDown(4));
  b.send(null, { ...released, key: 2, synth: true, padFx: true });
  tick(100);
  assert.equal(a.message.state.fill, true);
  assert.equal(b.message.state.fill, false);

  calls.length = 0;
  b.host.disconnect();
  assert.deepEqual(calls, [['key', null, false], ['synth', false], ['padFx', false]]);
  assert.equal(state.fill, true);
  tick(100);
  assert.equal(a.message.state.mix, true);

  coord.reset();
  assert.deepEqual(calls.slice(3), [['fill', false], ['mix', false]]);
  assert.equal(state.fill, false);
});

test('first-touch keeps shared controls until release and reports busy + slot + peers', t => {
  const { surface, calls, tick } = performanceSurface(t);
  let peers = 2;
  const coord = createMultiSurface(surface, () => peers);
  const a = connectFakeHost(t, coord.forSlot(0), coord, 0);
  const b = connectFakeHost(t, coord.forSlot(1), coord, 1);

  a.send(fillDown);
  a.send(mixDown);
  a.send(keyDown(1));
  a.send(synthDown(2));
  a.send(fxDown(4));
  tick(100);

  assert.equal(a.message.state.slot, 0);
  assert.equal(a.message.state.peers, 2);
  assert.deepEqual(a.message.state.busy, { fill: false, mix: false, key: false, synth: false, padFx: false });
  assert.equal(b.message.state.slot, 1);
  assert.equal(b.message.state.peers, 2);
  assert.deepEqual(b.message.state.busy, { fill: true, mix: true, key: true, synth: true, padFx: true });

  // Competing touches from slot B are cleanly rejected without jumping; one-shot pad still works
  calls.length = 0;
  b.send(fillDown);
  b.send({ type: 'mix', down: true, x: .9, y: .1 });
  b.send(keyDown(5));
  b.send({ type: 'synth', down: true, x: .9, y: .1, gen: 2 });
  b.send({ type: 'padFx', down: true, x: .9, y: .1, gen: 4 });
  b.send(pad(3));
  assert.deepEqual(calls, [['pad', 3]]);
  tick(100);
  assert.equal(b.message.state.key, null);
  assert.equal(b.message.state.mix, false);
  assert.equal(b.message.state.synth, false);
  assert.equal(b.message.state.padFx, false);

  // Lifting on A clears busy so B can take over cleanly on a fresh touch
  calls.length = 0;
  a.send({ type: 'release' });
  tick(100);
  assert.deepEqual(b.message.state.busy, { fill: false, mix: false, key: false, synth: false, padFx: false });
  b.send({ type: 'mix', down: false });
  b.send(synthUp);
  b.send(fxUp);
  calls.length = 0;
  b.send(mixDown);
  b.send(keyDown(5));
  b.send(synthDown(2));
  b.send(fxDown(4));
  assert.deepEqual(calls, [
    ['mix', true, .2, .8], ['key', 5, true], ['synth', true, .2, .8], ['padFx', true, .3, .7]
  ]);
  tick(100);
  assert.deepEqual(a.message.state.busy, { fill: false, mix: true, key: true, synth: true, padFx: true });

  // Local Mac preemption clears ownership and busy on both slots
  calls.length = 0;
  coord.localMix();
  coord.localPatch();
  coord.localFx();
  coord.localFill();
  b.send(mixDown);
  b.send(synthDown(2));
  b.send(fxDown(4));
  assert.deepEqual(calls, []);
  tick(100);
  assert.deepEqual(a.message.state.busy, { fill: false, mix: false, key: true, synth: false, padFx: false });
});

test('Brake and Wash share first-touch mix ownership and release on lock or disconnect', t => {
  const { surface, state, calls, tick } = performanceSurface(t);
  const coord = createMultiSurface(surface);
  const p1 = connectFakeHost(t, coord.forSlot(0), coord, 0);
  const p2 = connectFakeHost(t, coord.forSlot(1), coord, 1);
  const brake = { type: 'mix', down: true, x: Math.log(220 / 60) / Math.log(200), y: (.42 - .08) / .82 };
  const wash = { type: 'mix', down: true, x: Math.log(4800 / 60) / Math.log(200), y: (.78 - .08) / .82 };
  const lift = { type: 'mix', down: false };
  const mixCalls = () => calls.filter(([kind]) => kind === 'mix');

  p1.send(brake);
  p2.send(wash);
  p2.send(lift);
  tick(100);
  assert.equal(p2.message.state.busy.mix, true);
  assert.deepEqual(mixCalls(), [['mix', true, brake.x, brake.y]]);

  coord.localMix();
  p1.send(brake);
  tick(100);
  assert.equal(p1.message.state.mix, false);
  assert.equal(p2.message.state.busy.mix, false);
  assert.deepEqual(mixCalls(), [['mix', true, brake.x, brake.y]]);
  p1.send(lift);
  p2.send(wash);
  state.mode = 'song';
  tick(100);
  p2.send(wash);
  assert.deepEqual(mixCalls().slice(1), [['mix', true, wash.x, wash.y], ['mix', false]]);

  state.mode = 'loop';
  p1.send(brake);
  state.playing = false;
  tick(100);
  p2.send(wash);
  assert.deepEqual(mixCalls().slice(3), [['mix', true, brake.x, brake.y], ['mix', false]]);

  state.playing = true;
  tick(100);
  p2.send(wash);
  p2.host.disconnect();
  assert.deepEqual(mixCalls().slice(5), [['mix', true, wash.x, wash.y], ['mix', false]]);
});

test('fresh release heartbeats unblock a contender after lifts with expired tickets', t => {
  const { surface, calls, tick } = performanceSurface(t);
  const coord = createMultiSurface(surface);
  const a = connectFakeHost(t, coord.forSlot(0), coord, 0);
  const b = connectFakeHost(t, coord.forSlot(1), coord, 1);
  const { ticket } = b.message;
  const downs = [mixDown, synthDown(2), fxDown(4)];
  const held = { mix: true, synth: true, padFx: true };
  for (const down of downs) {
    a.send(down);
    b.send(down);
  }
  for (let i = 0; i < 3; i++) {
    tick(500);
    a.send(null, held);
    b.send(null, held);
  }

  calls.length = 0;
  for (const up of [{ type: 'mix', down: false }, synthUp, fxUp]) b.send(up, released, ticket);
  assert.equal(b.host.report().stale, 3);
  b.send(null, { mix: false, synth: false, padFx: false });
  assert.deepEqual(calls, []);

  a.send({ type: 'release' });
  for (const down of downs) b.send(down);
  assert.deepEqual(calls.slice(-3), [
    ['mix', true, .2, .8], ['synth', true, .2, .8], ['padFx', true, .3, .7]
  ]);
});

test('Stage status reports both peers and snapshots their current control ownership', t => {
  const { surface } = performanceSurface(t);
  const coord = createMultiSurface(surface);
  const empty = slot => ({ slot, online: false, active: [] });
  assert.deepEqual(coord.stageStatus(), [empty(0), empty(1)]);
  const a = connectFakeHost(t, coord.forSlot(0), coord, 0);
  const b = connectFakeHost(t, coord.forSlot(1), coord, 1);
  const idleA = { ...empty(0), online: true }, idleB = { ...empty(1), online: true };
  assert.deepEqual(coord.stageStatus(), [idleA, idleB]);

  a.send(mixDown);
  a.send(fillDown);
  b.send(keyDown(2));
  b.send(synthDown(2));
  b.send(fxDown(4));
  const expected = [
    { ...idleA, active: [{ kind: 'mix', label: 'Live Mix' }, { kind: 'fill', label: 'Fill' }] },
    { ...idleB, active: [{ kind: 'key', label: 'Lead Key' }, { kind: 'synth', label: 'Synth XY' }, { kind: 'padFx', label: 'Pad FX' }] }
  ];
  const snapshot = coord.stageStatus();
  assert.deepEqual(snapshot, expected);
  snapshot[0].active[0].label = 'Changed';
  assert.deepEqual(coord.stageStatus(), expected);

  b.send(null, { key: false });
  assert.deepEqual(coord.stageStatus()[1].active, expected[1].active.slice(1));
  a.send(null, { fill: false });
  assert.deepEqual(coord.stageStatus()[0].active, expected[0].active.slice(0, 1));
  b.host.disconnect();
  coord.localMix();
  assert.deepEqual(coord.stageStatus(), [idleA, empty(1)]);
});
