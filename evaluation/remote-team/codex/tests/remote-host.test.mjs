import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost } from '../remote-host.mjs';

test('only a fresh, valid command from the paired port can cue or hold', t => {
  let time = 0, ticket;
  const calls = [];
  const port = {postMessage: m => ticket = m.ticket, close() {}};
  const host = createHost({
    state: () => ({ playing:true, mode:'loop', queued:null }),
    cue: i => calls.push(i),
    fill: down => calls.push(down),
    mix: down => calls.push('mix')
  }, () => {}, () => time);
  t.after(() => host.disconnect());
  assert.ok(host.pair(port));
  assert.equal(host.pair({}),false);
  const send = (seq, gesture, key = ticket) => port.onmessage({data:{ticket:key,seq,gesture}});
  const cue = {type:'cue',pattern:2};
  send(1,cue,'wrong');
  send(2,{type:'cue',pattern:4});
  send(3,{type:'cue',pattern:1.5});
  send(4,{type:'mix',down:true,x:NaN,y:1});
  send(5,{type:'fill',down:1});
  send(6,{type:'play'});
  send(7,{...cue,extra:true});
  assert.deepEqual(calls,[]);
  send(8,cue);
  send(8,cue);
  send(7,cue);
  time = 601;
  send(9,cue);
  assert.deepEqual(calls,[2]);
  time = 1500;
  send(10,cue);
  assert.equal(port.onmessage,null);
});

test('a delayed release ends the session instead of stranding the filter', t => {
  let time = 0, ticket;
  const changes = [];
  const port = {postMessage: m => ticket = m.ticket, close() {}};
  const host = createHost({
    state: () => ({playing:true,mode:'loop',queued:null}),
    fill() {},
    mix(down) { changes.push(down); return down; }
  }, () => {}, () => time);
  t.after(() => host.disconnect());
  host.pair(port);
  port.onmessage({data:{ticket,seq:1,gesture:{type:'mix',down:true,x:.2,y:.8}}});
  time = 700;
  port.onmessage({data:{ticket,seq:2,gesture:{type:'mix',down:false}}});
  assert.deepEqual(changes,[true,false]);
  assert.equal(port.onmessage,null);
});
