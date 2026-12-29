import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost } from '../remote-host.mjs';

const cue = {type:'cue',pattern:2};
const fillDown = {type:'fill',down:true};
const mixDown = {type:'mix',down:true,x:.2,y:.8};

function pairHost(t) {
  t.mock.timers.enable({apis:['setInterval','Date'], now:0});
  let message, fill = false, mix = false;
  const cues = [];
  const port = {postMessage: value => message = value, close() {}};
  const host = createHost({
    state: () => ({playing:true,mode:'loop',queued:null,fill}),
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
    send(seq, gesture, ticket = message.ticket) {
      port.onmessage({data:{ticket,seq,gesture}});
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
