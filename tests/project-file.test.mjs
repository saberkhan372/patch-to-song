import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { crc32 as crc } from 'node:zlib';
import engine from '../engine.js';
import ProjectFile from '../project-file.js';

const { SongEngine } = engine;
const { encodeProject, decodeProject, fileName, ProjectError, KNOBS, LIMITS } = ProjectFile;
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ---------- real songs, from the app's own source ---------- */
const appSrc = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const box = { SongEngine, clone, S: { done: {} }, ui: { pad: 0 }, sent: new Set(), aidOf: (p) => p?.aid || p?.sid || '', $: () => null };
for (const f of ['sync', 'commit', 'pads', 'edit', 'pattern', 'song', 'drawWave', 'drawSong', 'note', 'say', 'send']) box[f] = () => {};
vm.createContext(box);
const cut = (a, b) => { const i = appSrc.indexOf(a), j = appSrc.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return appSrc.slice(i, j); };
vm.runInContext(
  cut('/* ---------- patches ---------- */', 'let S = fresh()') + cut('function usedSampleIds', 'function save()') + cut('function snapshot(', '// Perform dependent') +
    '\nObject.assign(globalThis, { fresh, ratchetTeeth, switchDrumKit, editDrumPad, snapshot, pad, mk, smp, FX_BASE });',
  box,
);
const saved = (s) => box.snapshot(clone(s)); // exactly what the app stores

const starter = () => saved(box.fresh());
const drums = () => { box.S = box.fresh(); box.switchDrumKit(1); box.editDrumPad(0, { tune: -9, decay: 0.3 }); box.editDrumPad(2, { tone: 6100 }); return saved(box.S); };
const demo = () => { box.S = { done: {} }; return saved(box.ratchetTeeth()); };

// Three generations: a bass, a child that plays it, a grandchild shaped by the child. Only the chopped grandchild keeps pads.
function family() {
  const sr = 48000, s = clone(box.fresh()), run = (e, n) => { const b = new Float32Array(128); for (; n > 0; n -= 128) e.render(b, Math.min(128, n)); };
  const make = (patch, name) => {
    const e = new SongEngine(sr); let got; e.emit = (m) => { if (m.t === 'captured') got = m; };
    for (const k in box.smp) e.msg({ t: 'sample', id: k, ...box.smp[k] });
    e.msg({ t: 'patch', patch }); e.msg({ t: 'set', v: { bpm: 140, pats: s.pats, song: [], pads: [], patchOn: true } });
    e.msg({ t: 'play', mode: 'loop' }); run(e, Math.round((sr * 240) / 140) + 512);
    e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'patch' });
    assert.ok(got?.d, name + ' is silent');
    box.smp['fam-' + name] = { d: got.d, sr };
    return clone(box.pad(name, 'fam-' + name, patch, false, got.recipe));
  };
  const src = (p) => ({ sid: p.sid, aid: p.aid, name: p.name, start: 0, end: 1, semi: 0, rev: false });
  const a = make(box.mk({ envS: 0.6 }), 'bass');
  const b = make(box.mk({ oscWave: 5, oscSrc: src(a), filtCut: 3000 }, ['lfo.out>filter.mod']), 'child');
  const c = make(box.mk({ lfoShape: 4, lfoSrc: src(b), filtMod: 0.8 }, ['lfo.out>filter.mod']), 'grandchild');
  const cuts = [0, 0.123457, 0.5, 0.750001, 1];
  for (let i = 0; i < 4; i++) s.pads[4 + i] = { ...clone(c), name: 'cut ' + i, start: cuts[i], end: cuts[i + 1], semi: i - 2, gain: 0.5 + i / 10, rev: i === 1, frozen: i === 2, kt: i & 1 };
  s.deps = { [a.sid]: a, [b.sid]: b };
  for (const d of [a, b]) for (const k of ['start', 'end', 'semi', 'gain', 'rev', 'frozen', 'parents', 'parentAids', 'role']) delete d[k];
  s.song[1].tr = 5; s.song[2].mv = 'fz0123456789abcdefg'.slice(0, 18); s.acc[0][4] = 0x1111; s.swing = 40;
  return saved(s);
}
const songs = { starter, drums, demo, family };

function assertSameAudio(got, want) {
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort());
  for (const k in want) {
    assert.equal(got[k].sr, want[k].sr, k);
    assert.equal(got[k].d.length, want[k].d.length, k);
    // Compared as bytes, so -0, denormals and the last bit all count
    assert.ok(Buffer.from(got[k].d.buffer, got[k].d.byteOffset, got[k].d.byteLength).equals(Buffer.from(want[k].d.buffer, want[k].d.byteOffset, want[k].d.byteLength)), k + ' changed');
  }
}

/* ---------- a second, separate ZIP reader and writer, to build files the encoder never would ---------- */
function open(bytes) {
  const b = Buffer.from(bytes), out = []; let at = 0;
  while (b.readUInt32LE(at) === 0x04034b50) {
    const n = b.readUInt16LE(at + 26), size = b.readUInt32LE(at + 18), from = at + 30 + n;
    out.push([b.toString('latin1', at + 30, from), Buffer.from(b.subarray(from, from + size))]); at = from + size;
  }
  return out;
}
function pack(files, { method = 0, alias = false, comment = '' } = {}) {
  const parts = [], dir = []; let at = 0, first = 0;
  files.forEach(([name, body], i) => {
    const n = Buffer.from(name, 'latin1'), h = Buffer.alloc(30), d = Buffer.alloc(46), sum = crc(body);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(method, 8); h.writeUInt32LE(sum, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(body.length, 22); h.writeUInt16LE(n.length, 26);
    d.writeUInt32LE(0x02014b50); d.writeUInt16LE(method, 10); d.writeUInt32LE(sum, 16); d.writeUInt32LE(body.length, 20); d.writeUInt32LE(body.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(alias && i > 1 ? first : at, 42);
    if (i === 1) first = at;
    dir.push(d, n);
    if (!(alias && i > 1)) { parts.push(h, n, body); at += 30 + n.length + body.length; }
  });
  const list = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16); end.writeUInt16LE(comment.length, 20);
  return new Uint8Array(Buffer.concat([...parts, list, end, Buffer.from(comment)]));
}
const edit = (bytes, change, opts) => { // change(manifest, files) on an otherwise good file
  const files = open(bytes), m = JSON.parse(files[0][1]), r = change(m, files);
  if (files[0]?.[0] === 'project.json') files[0][1] = Buffer.from(typeof r === 'string' ? r : JSON.stringify(m));
  return pack(files, opts);
};
const rejects = (bytes, code, detail, why) => assert.throws(() => decodeProject(bytes), (e) => {
  assert.ok(e instanceof ProjectError, why + ': ' + e.stack);
  assert.equal(e.code, code, (why || '') + ' ' + e.detail); assert.ok(e.message.length > 10);
  if (detail) assert.match(e.detail, detail);
  return true;
}, why);

/* ---------- round trips ---------- */
for (const [name, make] of Object.entries(songs))
  test(`${name}: song and audio come back exactly`, (t) => {
    const data = make(), before = JSON.stringify(data.s), file = encodeProject(data, { name: 'Beat 1', savedAt: '2026-12-28T12:00:00Z' });
    const { meta, data: got } = decodeProject(file);
    assert.deepEqual(got.s, clone(data.s));
    assert.equal(JSON.stringify(got.s), before);
    assertSameAudio(got.smp, data.smp);
    assert.deepEqual(meta, { name: 'Beat 1', savedAt: '2026-12-28T12:00:00.000Z', version: 1, missing: [] });
    assert.deepEqual(encodeProject(got, { name: 'Beat 1', savedAt: '2026-12-28T12:00:00Z' }), file, 'saving again gives the same bytes');
    const pcm = Object.values(data.smp).reduce((n, a) => n + a.d.byteLength, 0);
    t.diagnostic(`${Object.keys(data.smp).length} sounds, ${pcm} bytes of audio, ${file.length} byte file`);
  });

test('a family rebuilds from the file alone, including ancestors whose pads are gone', () => {
  const data = family(), { data: got } = decodeProject(encodeProject(data));
  assert.equal(got.s.pads.some((p) => p?.name === 'bass' || p?.name === 'child'), false);
  for (const p of [got.s.pads[4], ...Object.values(got.s.deps)]) {
    const now = SongEngine.regrow(p.recipe, got.smp, p.patch), then = SongEngine.regrow(p.recipe, data.smp, p.patch);
    assert.ok(now && then, p.name);
    assert.deepEqual(now.d, then.d, p.name);
    assert.notDeepEqual(SongEngine.regrow(p.recipe, {}, p.patch)?.d, p.recipe.parents.length ? then.d : null, 'the ancestor audio matters');
  }
});

test('slices share one copy of their sound', () => {
  const data = family(), files = open(encodeProject(data));
  assert.equal(data.s.pads.filter(Boolean).length, 7);
  assert.equal(files.length, 1 + 6); // project.json, three drums, three generations. Four slices add nothing
  assert.equal(new Set(data.s.pads.slice(4).map((p) => p.sid)).size, 1);
});

test('any device rate, odd length, view into a bigger buffer, and every float value', () => {
  const data = starter(), wide = new Float32Array(1000).map((_, i) => Math.sin(i));
  const special = new Float32Array([0, -0, 1, -1, 1.2, 1e-45, -1e-40, 0.1, 1 - 2 ** -24, 2 ** -149]);
  data.smp.odd = { d: wide.subarray(3, 780), sr: 48000 }; data.smp.special = { d: special, sr: 96000 };
  data.smp.one = { d: new Float32Array([0.5]), sr: 16000 }; data.smp.hi = { d: special, sr: 192000 };
  const { smp } = decodeProject(encodeProject(data)).data;
  assertSameAudio(smp, data.smp);
  assert.ok(Object.is(smp.special.d[1], -0));
  for (const a of Object.values(smp)) assert.equal(a.d.buffer.byteLength, a.d.byteLength, 'owns only its own memory');
});

test('results are detached and inputs are left alone', () => {
  const data = family(), text = JSON.stringify(data.s), file = encodeProject(data), copy = file.slice();
  const one = decodeProject(file).data, two = decodeProject(file.buffer).data;
  one.s.pads[4].name = 'changed'; one.smp.start0.d.fill(0); one.s.deps = null;
  assert.equal(two.s.pads[4].name, 'cut 0');
  assertSameAudio(two.smp, data.smp);
  assert.equal(JSON.stringify(data.s), text);
  assert.deepEqual(file, copy);
  file.fill(0);
  assertSameAudio(two.smp, data.smp);
});

test('fields a later version adds to a song are kept', () => {
  const data = starter();
  data.s.sends = [0, 0.5]; data.s.pads[0].fx = { send: 0.4 }; data.s.patch.p.chorus = 0.2;
  assert.deepEqual(decodeProject(encodeProject(data)).data.s, clone(data.s));
});

test('audio that was already gone is reported, not invented and not refused', () => {
  const data = family(); delete data.smp['fam-bass'];
  assert.deepEqual(decodeProject(encodeProject(data)).meta.missing, ['fam-bass']);
});

test('a sound plugged in part way through a catch is saved, for pads and for ancestors', () => {
  const src = (sid) => ({ sid, name: 'x', start: 0, end: 1 }), moved = (p) => { const q = box.mk({}); Object.assign(q.p, p); return { at: 9, t: 'patch', patch: JSON.stringify(q) }; };
  const d = new Float32Array([0, 0.5]), s = family().s;
  for (const k of ['midOsc', 'midLfo', 'midDep']) box.smp[k] = { d, sr: 48000 };
  s.pads[4].recipe.evs.push(moved({ oscSrc: src('midOsc') }), { at: 10, t: 'key', deg: 2 }, moved({ lfoSrc: src('midLfo') }), moved({}));
  s.deps['fam-child'].recipe.evs.push(moved({ oscSrc: src('midDep') }));
  const data = saved(s), { meta, data: got } = decodeProject(encodeProject(data));
  assert.deepEqual(meta.missing, []);
  for (const k of ['midOsc', 'midLfo', 'midDep']) assert.deepEqual(got.smp[k]?.d, d, k);
});

test('names', () => {
  const name = (n) => decodeProject(encodeProject(starter(), { name: n })).meta.name;
  assert.equal(name('Été 🎹 "b/c"'), 'Été 🎹 "b/c"');
  assert.equal(name('  a\n\u0000b  '), 'a b');
  assert.equal(name(''), 'My song'); assert.equal(name(undefined), 'My song');
  assert.equal(name('x'.repeat(300)).length, 80);
  assert.equal(fileName('My Song'), 'My Song.patchsong');
  assert.equal(fileName('../a/b:c?'), '-a-b-c-.patchsong');
  assert.equal(fileName('...'), 'My song.patchsong');
});

test('knob ranges match the app, so new modules cannot be forgotten here', () => {
  const clamp = vm.runInNewContext('(' + /const CLAMP = (\{.*?\});/s.exec(appSrc)[1] + ')');
  assert.deepEqual(Object.fromEntries(Object.entries(KNOBS).map(([k, [lo, hi, whole]]) => [k, [lo, hi, whole || 0]])), Object.fromEntries(Object.entries(clamp).map(([k, [lo, hi, whole]]) => [k, [lo, hi, whole || 0]])));
});

test('every preset and kit can be saved', () => {
  const list = vm.runInContext('Object.values(PRESETS)', box);
  assert.ok(list.length > 15);
  for (const q of list) { const data = starter(); data.s.patch = clone(q); decodeProject(encodeProject(data)); }
  for (let k = 0; k < 4; k++) { box.S = box.fresh(); box.switchDrumKit(k); decodeProject(encodeProject(saved(box.S))); }
  drums(); box.switchDrumKit(2); const kept = decodeProject(encodeProject(saved(box.S))).data.s.kitEdits; // sculpting waiting with a kit that is not loaded
  assert.deepEqual(clone(kept), { 1: { 0: { tune: -9, decay: 0.3 }, 2: { tone: 6100 } } });
});

/* ---------- bad files ---------- */
test('things that are not projects', () => {
  for (const [x, why] of [[new Uint8Array(0), 'empty'], [new Uint8Array(500), 'zeros'], [Buffer.from('{"format":"patch-to-song"}'), 'json text'], [Buffer.from('RIFF....WAVE'), 'wav'], ['PK', 'a string'], [null, 'null'], [{}, 'object'], [pack([['photo.jpg', Buffer.from('x')]]), 'some other zip'], [pack([['notes.txt', Buffer.from('x')]], { method: 8 }), 'some other compressed zip']])
    rejects(x, 'not-a-project', null, why);
  rejects(edit(encodeProject(starter()), (m) => { m.format = 'other'; }), 'not-a-project', /format/);
});

test('a newer version is named as such before anything else is judged', () => {
  rejects(edit(encodeProject(starter()), (m) => { m.version = 3; m.song = { who: 'knows' }; }), 'newer-version', /3/);
  for (const v of [0, -1, 1.5, '1', null]) rejects(edit(encodeProject(starter()), (m) => { m.version = v; }), 'damaged', /version/);
});

test('unzipped and zipped again', () => {
  const files = open(encodeProject(starter()));
  rejects(pack(files, { method: 8 }), 'repacked');
  rejects(pack(files.map(([n, b]) => ['My song/' + n, b])), 'repacked');
  decodeProject(pack([...files, ['.DS_Store', Buffer.from('junk')]], { comment: 'hello' })); // harmless extras are fine
});

test('cut short anywhere, it is refused', () => {
  const file = encodeProject(starter());
  for (let i = 0; i < 400; i++) assert.throws(() => decodeProject(file.slice(0, Math.floor((file.length * i) / 400))), ProjectError);
  for (let n = 1; n < 60; n++) assert.throws(() => decodeProject(file.slice(0, -n)), ProjectError);
});

test('one wrong byte is either refused or makes no difference', () => {
  const data = starter(), file = encodeProject(data), want = JSON.stringify(data.s), jsonEnd = open(file)[0][1].length + 42 + 100;
  let refused = 0, same = 0, seed = 5; const spots = new Set();
  for (let i = 0; i < jsonEnd; i += 3) spots.add(i);
  for (let i = file.length - 260; i < file.length; i++) spots.add(i);
  for (let i = 0; i < 1500; i++) spots.add((seed = (seed * 16807) % 2147483647) % file.length);
  for (const i of spots) {
    const bent = file.slice(); bent[i] ^= 1 << i % 8;
    try { const got = decodeProject(bent); assert.equal(JSON.stringify(got.data.s), want, 'byte ' + i); assertSameAudio(got.data.smp, data.smp); same++; }
    catch (e) { assert.ok(e instanceof ProjectError, 'byte ' + i + ' ' + e.stack); refused++; }
  }
  assert.ok(refused > spots.size * 0.95, refused + ' refused, ' + same + ' harmless');
});

test('files that disagree with themselves', () => {
  const file = encodeProject(family()), at = (m, id) => m.samples.find((x) => x.id === id);
  const cases = {
    'audio missing': ['damaged', /missing/, (m, f) => { f.pop(); }],
    'sound unlisted': ['damaged', /fam-bass is missing/, (m) => { m.samples = m.samples.filter((x) => x.id !== 'fam-bass'); }],
    'wrong length': ['damaged', /match/, (m) => { at(m, 'start0').frames--; }],
    'wrong rate': ['damaged', /match/, (m) => { at(m, 'start0').sr = 48000; }],
    'listed twice': ['invalid', /twice/, (m) => { m.samples.push(m.samples[0]); }],
    'two sounds, one file': ['invalid', /twice/, (m) => { m.samples[1].file = m.samples[0].file; }],
    'huge length': ['invalid', /frames/, (m) => { at(m, 'start0').frames = 1e12; }],
    'silly rate': ['invalid', /sr/, (m) => { at(m, 'start0').sr = 1; }],
    'same file twice': ['damaged', /twice/, (m, f) => { f.push(f[1]); }],
    'not json': ['damaged', /readable/, () => '{"format":'],
    'json list': ['not-a-project', null, () => '[]'],
    'infinite number': ['invalid', /finite/, (m) => JSON.stringify(m).replace('"bpm":100', '"bpm":1e999')],
    'unsafe key': ['invalid', /unsafe/, (m) => JSON.stringify(m).replace('"done":{', '"done":{"__proto__":{"x":1},').replace(',}', '}')],
    'unsafe id': ['invalid', /id/, (m) => { at(m, 'start0').id = 'constructor'; }],
    'nested too deep': ['invalid', /deep/, (m) => { let o = (m.song.done = {}); for (let i = 0; i < 60; i++) o = o.x = {}; }],
    'nested absurdly deep': ['damaged', null, (m) => JSON.stringify(m).replace('"done":{}', '"done":' + '['.repeat(2e6))],
  };
  for (const [why, [code, detail, change]] of Object.entries(cases)) rejects(edit(file, change), code, detail, why);
  const pcm = (value) => edit(file, (m, f) => { f[1][1].writeFloatLE(value, 58 + 400); });
  for (const v of [NaN, Infinity, -Infinity, 1e30]) rejects(pcm(v), 'invalid', /frame 100/, 'audio value ' + v);
  assert.equal({}.x, undefined);
});

test('many entries pointing at one block cannot multiply memory', () => {
  const body = Buffer.alloc(4e6), files = [['project.json', Buffer.from('{}')], ...Array.from({ length: 200 }, (_, i) => ['audio/' + i + '.wav', body])];
  rejects(pack(files, { alias: true }), 'damaged', /out of place/);
});

test('song values that would crash or hang the app later', () => {
  const set = (path, v) => (m) => { const ks = path.split('.'), last = ks.pop(); ks.reduce((o, k) => o[k], m.song)[last] = v; };
  const file = encodeProject(family());
  for (const [path, v] of [
    ['v', 2], ['bpm', 0], ['bpm', 1e9], ['bpm', '100'], ['swing', -5], ['patch', null], ['patch.p.envA', null], ['patch.p.filtCut', 1e9], ['patch.p.oscWave', 7], ['patch.p.fmAmt', 1.1], ['patch.p.fmRatio', 0], ['patch.p.fmFall', 7], ['patch.p.fmTail', -1], ['patch.p.oscWave', 1.5], ['patch.p.notes', [0]], ['patch.cables', ['osc.out>nowhere']], ['patch.cables', 'x'],
    ['pads', []], ['pads.4', 'x'], ['pads.4.sid', '__proto__'], ['pads.4.sid', '<img>'], ['pads.4.sid', 7], ['pads.4.start', 0.5], ['pads.4.end', 2], ['pads.4.end', 0], ['pads.4.gain', 1e6], ['pads.4.semi', 900], ['pads.4.rev', 'yes'], ['pads.4.name', 'x'.repeat(9999)], ['pads.4.drum', { kit: 0, role: 9 }],
    ['pads.4.recipe.len', 1e12], ['pads.4.recipe.len', 0], ['pads.4.recipe.st.step', -2], ['pats.0.0', 65536], ['pats.0.0', -1], ['pads.4.recipe.sr', 1e7], ['pads.4.recipe.st', null], ['pads.4.recipe.st.bpm', 1e-9], ['pads.4.recipe.st.v', null], ['pads.4.recipe.st.toNext', null], ['pads.4.recipe.patch', null], ['pads.4.recipe.evs', [{ at: null, t: 'key', deg: 1 }]], ['pads.4.recipe.evs', [{ at: 1, t: 'patch', patch: '{' }]], ['pads.4.recipe.evs', Array(30000).fill({ at: 1, t: 'key', deg: 1 })],
    ['pads.4.patch.p.lfoSrc.end', 0], ['pats', [[1]]], ['pats.0.0', 1e9], ['pats.0.0', 0.5], ['acc', 'x'], ['song', 'x'], ['song.0.pat', 9], ['song.0.bars', 1e9], ['song.0', null], ['deps', []], ['deps.fam-bass.sid', 'other'], ['deps.fam-bass.recipe.len', 1e12],
  ]) rejects(edit(file, set(path, v)), 'invalid', null, path + ' = ' + JSON.stringify(v)?.slice(0, 40));
});

test('sounds the file never had are caught wherever they are mentioned', () => {
  const file = encodeProject(family()), src = { sid: 'ghost', name: 'x', start: 0, end: 1 };
  const spots = {
    pad: (s) => { s.pads[0].sid = 'ghost'; }, rack: (s) => { s.patch.p.oscSrc = src; }, parent: (s) => { s.pads[4].parents.push('ghost'); }, 'recipe parent': (s) => { s.pads[4].recipe.parents.push('ghost'); },
    'mid-catch': (s) => { const q = clone(s.patch); q.p.lfoSrc = src; s.pads[4].recipe.evs.push({ at: 9, t: 'patch', patch: JSON.stringify(q) }); }, ancestor: (s) => { s.deps['fam-child'].patch.p.oscSrc.sid = 'ghost'; },
  };
  for (const [why, change] of Object.entries(spots)) rejects(edit(file, (m) => change(m.song)), 'damaged', /ghost is missing/, why);
});

test('size limits', () => {
  rejects(new Uint8Array(LIMITS.bytes + 1), 'too-big');
  const data = starter(), long = new Float32Array(44100 * 31);
  for (let i = 0; i < 30; i++) data.smp['big' + i] = { d: long, sr: 44100 };
  assert.throws(() => encodeProject(data), { code: 'too-big' });
  assert.throws(() => encodeProject({ s: starter().s, smp: { ...starter().smp, long: { d: new Float32Array(44100 * 32), sr: 44100 } } }), { code: 'too-big' });
});

test('encoding refuses what decoding would refuse', () => {
  for (const x of [null, {}, { s: null, smp: {} }, { s: starter().s, smp: null }]) assert.throws(() => encodeProject(x), ProjectError);
  const nan = starter(); nan.smp.start0 = { d: new Float32Array([0, NaN]), sr: 44100 };
  assert.throws(() => encodeProject(nan), { code: 'invalid' });
  const plain = starter(); plain.smp.start0 = { d: [0, 1], sr: 44100 };
  assert.throws(() => encodeProject(plain), { code: 'invalid' });
  const bpm = starter(); bpm.s.bpm = NaN;
  assert.throws(() => encodeProject(bpm), { code: 'invalid' });
});

test('the codec cannot reach the page or storage', () => {
  const src = readFileSync(new URL('../project-file.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  assert.doesNotMatch(src, /\b(document|window|globalThis|self|indexedDB|localStorage|navigator|fetch|setTimeout|Date\.now|Math\.random)\b/);
});

test('FM sounds round-trip bit for bit in a version 2 file; everything else stays version 1', () => {
  const s = clone(box.fresh()), e = new SongEngine(44100); let got; e.emit = (m) => { if (m.t === 'captured') got = m; };
  const p = box.mk({ oscWave: 6, fmRatio: 3.52, fmAmt: .5, fmFall: 2, fmTail: .4 }); e.msg({ t: 'patch', patch: p }); e.msg({ t: 'set', v: { bpm: 120, pats: s.pats, song: [], pads: [], patchOn: true } }); e.msg({ t: 'play', mode: 'loop' });
  const b = new Float32Array(128); for (let i = 0; i < 180000; i += 128) e.render(b, 128); e.msg({ t: 'capture', src: 'patch', beats: 4, id: 'patch' });
  box.smp['fm-one'] = { d: got.d, sr: 44100 }; s.pads[3] = box.pad('Bell', 'fm-one', p, false, got.recipe);
  const song = saved(s), file = encodeProject(song), back = decodeProject(file);
  assert.equal(back.meta.version, 2); assert.deepEqual(clone(back.data.s), clone(song.s)); assert.deepEqual(back.data.smp['fm-one'].d, got.d);
  assert.deepEqual(SongEngine.regrow(back.data.s.pads[3].recipe, {}).d, SongEngine.regrow(got.recipe, {}).d);
  for (const x of [starter(), demo(), family()]) assert.equal(decodeProject(encodeProject(x)).meta.version, 1);
  for (const [k, v] of [['ph', 2], ['env', 'x'], ['amt', null], ['up', 3]]) rejects(edit(file, (m) => { m.song.pads[3].recipe.st.fm[k] = v; }), 'invalid', /fm/, k);
  delete box.smp['fm-one'];
});

test('a drum from Drum Maker is checked before it is saved or opened', async () => {
  const Voices = (await import('../drum-voices.js')).default, data = starter(), p = [...Voices.VOICES[0].p];
  const using = (hit) => { const t = clone(data.s); t.pads[0] = { ...t.pads[0], patch: null, recipe: null, hit }; return { s: t, smp: data.smp }; };
  const { data: { s: back } } = await decodeProject(await encodeProject(using({ v: 1, p, seed: 1 })));
  assert.deepEqual(back.pads[0].hit, { v: 1, p, seed: 1 });
  for (const hit of [{ v: 1, p: [0, 1], seed: 1 }, { v: 1, p: Array(8).fill(2), seed: 1 }, { v: 1, p: Array(8).fill(0.5), seed: -1 }, 'kick'])
    await assert.rejects(async () => encodeProject(using(hit)), ProjectError);
});
