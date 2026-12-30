import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
function helpers() {
  const nodes = {};
  const $ = id => nodes[id] ??= {};
  $('railBeats').children = Array.from({length:4}, () => ({
    classList: { toggle(_, lit) { this.lit = lit; } },
  }));
  const box = {
    $, S: { song: [{bars: 4, pat: 2}, {bars: 2, pat: 0}] },
    ui: { view: 'patch', mode: 'loop', playPat: 0, queued: null },
  };
  const body = name => src.slice(src.indexOf('function ' + name + '('), src.indexOf('\n}', src.indexOf('function ' + name + '(')) + 2);
  vm.runInNewContext([src.match(/const trackNumber = .*/)[0], ...['syncRail','partProgress','drawLoopRoute','showTraceStops'].map(body)].join('\n'), box);
  return box;
}

test('route follows the engine across views and clears queued and beat marks on stop', () => {
  const { $, ui, syncRail } = helpers();
  Object.assign(ui, { playing:true, queued:1, editPat:2, snap:{mode:'loop', playing:true, bar:7, step:125} });
  for (const view of ['patch','pads','song','perform']) {
    ui.view = view;
    syncRail();
    assert.equal($('railPattern').textContent, 'Now A');
    assert.equal($('railNext').textContent, 'Next B');
    assert.equal($('railEdit').textContent, 'Editing C');
    assert.equal($('railBar').textContent, 'Bar 08');
    assert.deepEqual($('railBeats').children.map(m => m.classList.lit), [false,false,false,true]);
  }
  ui.queued = null;
  syncRail();
  assert.ok($('railNext').hidden);
  ui.playing = false;
  ui.view = 'song';
  syncRail();
  assert.equal($('railPattern').textContent, 'Ready C');
  assert.ok($('railEdit').hidden);
  assert.ok($('railBeats').children.every(m => !m.classList.lit));
});

test('Song and Perform start the playhead at zero in each new part', () => {
  const { partProgress } = helpers();
  assert.equal(partProgress({ bar:4, step:64 }, 1), 0);
  assert.equal(partProgress({ bar:5, step:88 }, 1), .75);
  assert.equal(partProgress({ bar:6, step:96 }, 1), 1);
});

test('loop route plots actual occupied pad steps and the current transport marker', () => {
  const ctx = helpers(), marks = [];
  ctx.COL = {sound:'coral', time:'gold'};
  ctx.S.pads = [{}, null];
  ctx.S.pats = [[5, 1]];
  ctx.ui.pad = 0;
  ctx.drawLoopRoute({ save(){}, restore(){}, fillRect(x,y,w,h){marks.push([this.fillStyle,x,h]);} }, 840, {playing:true,mode:'loop',step:19});
  assert.deepEqual(marks.filter(([color]) => color === 'coral'), [['coral',20,2],['coral',120,2]]);
  assert.deepEqual(marks.filter(([color]) => color === 'gold'), [['gold',170,29]]);
});

test('trace labels describe direct neighbours once, even on a branching route', () => {
  const ctx = helpers(), strip = ctx.$('railTrace');
  ctx.MODS = [];
  ctx.el = (_, opts) => opts.textContent;
  strip.replaceChildren = (...parts) => {strip.textContent = parts.join('');};
  ctx.showTraceStops('amp', ['seq.pitch>osc.pitch','osc.out>amp.in','env.out>amp.level','amp.out>out.in']);
  assert.equal(strip.textContent, 'osc + env → amp → out');
  ctx.showTraceStops(null);
  assert.ok(strip.hidden);
});
