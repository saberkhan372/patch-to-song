/* Portable project files: { s, smp } in, one file out, and back again exactly.
   Pure on purpose: nothing here touches the page, storage, S or smp, so a bad file can only throw.
   The file is a plain ZIP: project.json (the song) and one 32-bit float WAV per sound. Nothing is compressed or
   re-rendered, so audio comes back sample for sample and any unzip tool can get the sounds out without this app. */
const ProjectFile = (() => {
const { OUTS: outs, INS: ins } = typeof module !== 'undefined' ? require('./engine.js') : { OUTS, INS };
const FORMAT = 'patch-to-song', VERSION = 2, EXT = '.patchsong', MIME = 'application/octet-stream';
const LIMITS = {
  bytes: 128 * 2 ** 20, // whole file. Eight full 30 s tapes at 48 kHz are 46 MB
  json: 32 * 2 ** 20, // project.json. A catch made while sweeping a knob keeps every move
  samples: 256, seconds: 31, // the tape itself holds 30 s
  rate: [8000, 192000], level: 64, events: 20000, depth: 24,
};
const SAY = {
  'not-a-project': 'This is not a Patch to song project file.',
  'newer-version': 'This project was made with a newer version of Patch to song. Reload the app, then try again.',
  repacked: 'This project was unzipped and zipped again. Open the original file instead.',
  damaged: 'This project file is damaged or incomplete.',
  'too-big': 'This project is too big.',
  invalid: 'This project contains something Patch to song cannot use.',
};
class ProjectError extends Error { // message is for people, code and detail are for code
  constructor(code, detail = '') { super(SAY[code]); this.name = 'ProjectError'; this.code = code; this.detail = detail; }
}
const fail = (code, detail) => { throw new ProjectError(code, detail); };
const bad = (at, why) => fail('invalid', at + ' ' + why);

/* ---------- the song ---------- */
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = (v, at) => isObj(v) ? v : bad(at, 'is not an object');
const list = (v, at, min, max) => Array.isArray(v) && v.length >= min && v.length <= max ? v : bad(at, 'is not a list of ' + min + ' to ' + max);
const num = (v, at, lo = -Infinity, hi = Infinity) => {
  const slack = Number.isFinite(hi - lo) ? (hi - lo) * 1e-6 : 0; // curved knobs can land a rounding error past the end
  return typeof v === 'number' && Number.isFinite(v) && v >= lo - slack && v <= hi + slack ? v : bad(at, 'is not a number from ' + lo + ' to ' + hi);
};
const int = (v, at, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi ? v : bad(at, 'is not a whole number from ' + lo + ' to ' + hi);
const text = (v, at, max = 200) => typeof v === 'string' && v.length <= max ? v : bad(at, 'is not short text');
const maybe = (v, check, ...rest) => { if (v != null) check(v, ...rest); };
const flag = (v, at) => v == null || v === true || v === false || v === 0 || v === 1 || bad(at, 'is not on or off');
const id = (v, at) => typeof v === 'string' && /^[\w-]{1,64}$/.test(v) && !(v in {}) ? v : bad(at, 'is not a sound id'); // ids become object keys

// Knob ranges. Same as CLAMP in app.js, which a test checks. Those without a ! can be missing from older songs.
const KNOBS = { oscWave: [0, 6, 1, '!'], oscTune: [-24, 24, 1, '!'], oscMod: [0, 1, 0, '!'], oscNoise: [0, 1], fmRatio: [.25, 16], fmAmt: [0, 1], fmFall: [.02, 4], fmTail: [0, 1], lfoRate: [.05, 30, 0, '!'], lfoShape: [0, 4, 1, '!'], envA: [.001, 2, 0, '!'], envD: [.02, 3, 0, '!'], envS: [0, 1, 0, '!'], envR: [.02, 4, 0, '!'], filtMode: [0, 2, 1], filtCut: [40, 14000, 0, '!'], filtRes: [0, 1, 0, '!'], filtMod: [-1, 1, 0, '!'], fxMode: [0, 2, 1], scale: [0, 4, 1], fxTime: [0, 1], fxFeed: [0, 1], fxMix: [0, 1], ampLevel: [0, 1, 0, '!'], outVol: [0, 1, 0, '!'] };
function span(v, at) {
  if (!(num(v.end, at + '.end', 0, 1) > num(v.start, at + '.start', 0, 1))) bad(at, 'ends before it starts');
}
function patch(q, at, seen, found = {}) {
  obj(q, at); const p = obj(q.p, at + '.p');
  list(p.notes, at + '.p.notes', 8, 8).forEach((n, i) => int(n, at + '.p.notes[' + i + ']', 0, 10));
  int(p.on, at + '.p.on', 0, 255);
  // How hard each step hits, 0 to 1. Missing in every song made before Accent, where every step is a full 1.
  if (p.acc != null) { found.acc = true; list(p.acc, at + '.p.acc', 8, 8).forEach((a, i) => num(a, at + '.p.acc[' + i + ']', 0, 1)); }
  for (const k in KNOBS) { const [lo, hi, whole, must] = KNOBS[k]; if (p[k] != null || must) (whole ? int : num)(p[k], at + '.p.' + k, lo, hi); }
  for (const k of ['oscSrc', 'lfoSrc']) if (p[k] != null) {
    const src = obj(p[k], at + '.p.' + k), here = at + '.p.' + k;
    seen.add(id(src.sid, here + '.sid')); maybe(src.aid, id, here + '.aid'); maybe(src.name, text, here + '.name');
    span({ start: src.start ?? 0, end: src.end ?? 1 }, here); maybe(src.semi, num, here + '.semi', -24, 24); flag(src.rev, here + '.rev');
  }
  for (const c of list(q.cables, at + '.cables', 0, 128)) {
    const ends = typeof c === 'string' ? c.split('>') : [];
    if (ends.length !== 2 || !outs.includes(ends[0]) || !ins.includes(ends[1])) bad(at + '.cables', 'has a cable to nowhere');
    if (ends[0] === 'seq.acc') found.acc = true;
  }
}
const rate = (v, at) => int(v, at, ...LIMITS.rate);
function recipe(r, at, seen, found = {}) { // everything regrow() reads. A wild tempo or length here would hang the app later
  obj(r, at); maybe(r.sr, rate, at + '.sr');
  int(r.len, at + '.len', 1, LIMITS.seconds * (r.sr || 44100)); patch(r.patch, at + '.patch', seen, found);
  for (const x of list(r.parents ?? [], at + '.parents', 0, 8)) seen.add(id(x, at + '.parents'));
  maybe(r.drumAmp, num, at + '.drumAmp', 0, 16);
  const st = obj(r.st, at + '.st'), here = at + '.st';
  num(st.bpm, here + '.bpm', 20, 400); maybe(st.swing, num, here + '.swing', 0, 100); maybe(st.key, int, here + '.key', 0, 10);
  for (const k of ['step', 'bar']) int(st[k], here + '.' + k, -1, 1e9);
  for (const k of ['toNext', 'phase', 'lfoPhase', 'hold', 'env', 'ic1', 'ic2', 'rng']) num(st[k], here + '.' + k, -1e12, 1e12);
  for (const k of ['oscPos', 'keyPitch', 'sinceKey']) maybe(st[k], num, here + '.' + k, -1e12, 1e12);
  for (const x of list(st.v, here + '.v', 1, 64)) num(x, here + '.v');
  for (const k in obj(st.sm, here + '.sm')) num(st.sm[k], here + '.sm.' + k);
  if (st.fm != null) { // the FM wave's own memory
    const fm = obj(st.fm, here + '.fm'); num(fm.ph, here + '.fm.ph', 0, 1); num(fm.env, here + '.fm.env', 0, 1); num(fm.amt, here + '.fm.amt', 0, 1); flag(fm.up, here + '.fm.up'); flag(fm.gate, here + '.fm.gate');
  }
  list(r.evs ?? [], at + '.evs', 0, LIMITS.events).forEach((e, i) => {
    const ev = at + '.evs[' + i + ']'; num(obj(e, ev).at, ev + '.at', 0, 1e9);
    if (e.t === 'key') maybe(e.deg, int, ev + '.deg', 0, 10);
    if (e.t === 'patch') { let q; try { q = JSON.parse(text(e.patch, ev + '.patch', 20000)); } catch { bad(ev + '.patch', 'is not a patch'); } patch(q, ev + '.patch', seen, found); }
  });
}
function sound(p, at, seen, found = {}) { // what a pad and a kept ancestor have in common
  obj(p, at); text(p.name, at + '.name'); seen.add(id(p.sid, at + '.sid')); maybe(p.aid, id, at + '.aid');
  maybe(p.patch, patch, at + '.patch', seen, found); maybe(p.recipe, recipe, at + '.recipe', seen, found); flag(p.changed, at + '.changed');
  if (p.drum != null) { int(obj(p.drum, at + '.drum').kit, at + '.drum.kit', 0, 99); int(p.drum.role, at + '.drum.role', 0, 2); }
  if (p.hit != null) { // made in Drum Maker: eight settings and a seed rebuild it
    int(obj(p.hit, at + '.hit').v, at + '.hit.v', 1, 99); int(p.hit.seed, at + '.hit.seed', 0, 2147483647);
    list(p.hit.p, at + '.hit.p', 8, 8).forEach(x => num(x, at + '.hit.p', 0, 1));
  }
}
function plain(v, at, depth = 0) { // nothing but ordinary JSON, all the way down, including parts this version does not know
  if (typeof v === 'number') { if (!Number.isFinite(v)) bad(at, 'is not a finite number'); return; }
  if (v == null || typeof v === 'string' || typeof v === 'boolean') return;
  if (typeof v !== 'object') bad(at, 'cannot be saved');
  if (depth > LIMITS.depth) bad(at, 'is nested too deeply');
  for (const k of Object.keys(v)) { if (k === '__proto__') bad(at, 'has an unsafe name in it'); plain(v[k], at, depth + 1); }
}
// Checks a whole song and returns the id of every sound it mentions. Fields it does not know are kept, not dropped.
// `found` collects what decides the file version: set found.acc when any patch anywhere uses Accent.
function checkSong(s, found = {}) {
  obj(s, 'song'); plain(s, 'song'); const seen = new Set();
  if (s.v !== 1) bad('song.v', 'is not 1');
  int(s.bpm, 'bpm', 60, 160); maybe(s.swing, num, 'swing', 0, 100); maybe(s.kit, int, 'kit', 0, 99); maybe(s.title, text, 'title');
  patch(s.patch, 'patch', seen, found);
  list(s.pads, 'pads', 8, 8).forEach((p, i) => {
    if (p == null) return; const at = 'pads[' + i + ']';
    sound(p, at, seen, found); span(p, at); num(p.semi, at + '.semi', -24, 24); num(p.gain, at + '.gain', 0, 4);
    for (const k of ['rev', 'frozen', 'kt']) flag(p[k], at + '.' + k);
    for (const x of list(p.parents ?? [], at + '.parents', 0, 8)) seen.add(id(x, at + '.parents'));
    for (const x of list(p.parentAids ?? [], at + '.parentAids', 0, 8)) id(x, at + '.parentAids');
  });
  for (const k of ['pats', 'acc', 'fxSteps']) if (s[k] != null || k === 'pats') list(s[k], k, 4, 4).forEach((rows, i) => list(rows, k + '[' + i + ']', 8, 8).forEach(r => int(r, k + '[' + i + ']', 0, 65535)));
  list(s.song, 'song parts', 0, 64).forEach((b, i) => {
    const at = 'song part ' + (i + 1); text(obj(b, at).name, at + ' name'); maybe(b.id, id, at + ' id');
    int(b.pat, at + ' pattern', 0, 3); int(b.bars, at + ' bars', 1, 64); int(b.mute ?? 0, at + ' mute', 0, 255);
    maybe(b.tr, num, at + ' key', -24, 24); maybe(b.mv, text, at + ' move', 40);
  });
  maybe(s.done, obj, 'done');
  const deps = Object.entries(obj(s.deps ?? {}, 'deps')); if (deps.length > LIMITS.samples) bad('deps', 'has too many sounds');
  for (const [k, d] of deps) { const at = 'deps.' + k; sound(d, at, seen, found); if (d.sid !== id(k, at)) bad(at, 'is filed under the wrong id'); }
  return seen;
}

/* ---------- audio: one WAV per sound, 32-bit float, mono ---------- */
const WAV_HEAD = 58, ascii = t => [...t].map(c => c.charCodeAt(0));
function checkAudio(a, at) {
  obj(a, at); rate(a.sr, at + '.sr');
  if (Object.prototype.toString.call(a.d) !== '[object Float32Array]') bad(at, 'has no audio');
  if (!a.d.length || a.d.length > LIMITS.seconds * a.sr) fail(a.d.length ? 'too-big' : 'invalid', at + ' has ' + a.d.length + ' frames');
  for (let i = 0; i < a.d.length; i++) if (!(Math.abs(a.d[i]) <= LIMITS.level)) bad(at, 'has a bad value at frame ' + i); // NaN fails this too
}
function toWav({ d, sr }) {
  const n = d.length * 4, out = new Uint8Array(WAV_HEAD + n), v = new DataView(out.buffer);
  out.set(ascii('RIFF')); v.setUint32(4, out.length - 8, true); out.set(ascii('WAVEfmt '), 8); v.setUint32(16, 18, true);
  v.setUint16(20, 3, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 32, true);
  out.set(ascii('fact'), 38); v.setUint32(42, 4, true); v.setUint32(46, d.length, true); out.set(ascii('data'), 50); v.setUint32(54, n, true);
  out.set(new Uint8Array(d.buffer, d.byteOffset, n), WAV_HEAD); // every device this runs on stores floats in WAV's byte order
  return out;
}
function fromWav(b, { sr, frames }, at) {
  const want = toWav({ d: new Float32Array(0), sr }), v = new DataView(want.buffer); // the only header this app writes for this sound
  v.setUint32(4, WAV_HEAD - 8 + frames * 4, true); v.setUint32(46, frames, true); v.setUint32(54, frames * 4, true);
  if (b.length !== WAV_HEAD + frames * 4 || want.some((x, i) => x !== b[i])) fail('damaged', at + ' does not match its entry');
  return new Float32Array(b.slice(WAV_HEAD).buffer); // slice copies, so nothing keeps the file alive
}

/* ---------- ZIP, stored only ---------- */
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1; return n; });
const crc32 = b => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
function zip(files) { // no dates, so the same song always gives the same bytes
  const parts = [], dir = []; let at = 0, dirLen = 0;
  for (const [name, body] of files) {
    const nm = ascii(name), sum = crc32(body), head = new Uint8Array(30 + nm.length), v = new DataView(head.buffer);
    v.setUint32(0, 0x04034B50, true); v.setUint16(4, 20, true); v.setUint16(12, 33, true); v.setUint32(14, sum, true); v.setUint32(18, body.length, true); v.setUint32(22, body.length, true); v.setUint16(26, nm.length, true); head.set(nm, 30);
    const e = new Uint8Array(46 + nm.length), w = new DataView(e.buffer);
    w.setUint32(0, 0x02014B50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(14, 33, true); w.setUint32(16, sum, true); w.setUint32(20, body.length, true); w.setUint32(24, body.length, true); w.setUint16(28, nm.length, true); w.setUint32(42, at, true); e.set(nm, 46);
    parts.push(head, body); dir.push(e); at += head.length + body.length; dirLen += e.length;
  }
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054B50, true); v.setUint16(8, dir.length, true); v.setUint16(10, dir.length, true); v.setUint32(12, dirLen, true); v.setUint32(16, at, true);
  const out = new Uint8Array(at + dirLen + 22); let o = 0; for (const p of [...parts, ...dir, end]) { out.set(p, o); o += p.length; }
  return out;
}
function unzip(b) { // name -> bytes. Views, not copies, and never more of them than the file is long
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), files = new Map();
  if (b.length < 4 || v.getUint32(0, true) !== 0x04034B50) fail('not-a-project', 'no ZIP signature');
  let end = b.length - 22; const stop = Math.max(0, end - 65535);
  while (end >= stop && !(v.getUint32(end, true) === 0x06054B50 && end + 22 + v.getUint16(end + 20, true) === b.length)) end--;
  if (end < stop) fail('damaged', 'the end of the file is missing');
  const count = v.getUint16(end + 10, true); let at = v.getUint32(end + 16, true), total = 0, packed = false, ours = false;
  if (at + v.getUint32(end + 12, true) > end) fail('damaged', 'the file list is out of place');
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || v.getUint32(at, true) !== 0x02014B50) fail('damaged', 'the file list is broken');
    const sum = v.getUint32(at + 16, true), size = v.getUint32(at + 24, true), nameLen = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true);
    if (at + 46 + nameLen > end || from + 30 > b.length) fail('damaged', 'the file list is broken');
    const name = String.fromCharCode(...b.subarray(at + 46, at + 46 + nameLen));
    ours ||= /(^|\/)project\.json$/.test(name); packed ||= v.getUint16(at + 10, true) !== 0 || /\/project\.json$/.test(name);
    const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true);
    if (!packed) {
      if (v.getUint32(from, true) !== 0x04034B50 || v.getUint32(at + 20, true) !== size || start + size > b.length || (total += size) > b.length) fail('damaged', name + ' is out of place');
      if (files.has(name)) fail('damaged', name + ' appears twice');
      files.set(name, { body: b.subarray(start, start + size), sum });
    }
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  if (!ours) fail('not-a-project', 'no project.json');
  if (packed) fail('repacked', 'compressed or moved entries');
  return name => { const f = files.get(name); if (!f) fail('damaged', name + ' is missing'); if (crc32(f.body) !== f.sum) fail('damaged', name + ' has changed'); return f.body; };
}

/* ---------- the two calls ---------- */
const cleanName = v => String(v ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 80) || 'My song';
/** data is what snapshot() returns: { s, smp }. meta is { name, savedAt? }. Returns a Uint8Array, or throws a ProjectError. */
function encodeProject(data, meta = {}) {
  const { s, smp } = obj(data, 'project'), found = {}, seen = checkSong(s, found), samples = [], audio = [];
  for (const k of Object.keys(obj(smp, 'sounds'))) {
    checkAudio(smp[k], 'sound ' + id(k, 'sound'));
    samples.push({ id: k, file: 'audio/' + samples.length + '.wav', sr: smp[k].sr, frames: smp[k].d.length });
  }
  // Some older songs mention an ancestor whose audio is long gone. Say so, so a reader can tell that from a damaged file.
  const missing = [...seen].filter(k => !Object.hasOwn(smp, k));
  const size = samples.reduce((n, x) => n + x.frames * 4 + 256, 0);
  if (samples.length > LIMITS.samples || size > LIMITS.bytes) fail('too-big', samples.length + ' sounds, ' + size + ' bytes');
  // Files say version 2 only when a sound uses the FM wave or Accent, so older copies of the app still open everything else
  const version = found.acc || /\\?"oscWave\\?":6\b/.test(JSON.stringify(s)) ? 2 : 1;
  const json = new TextEncoder().encode(JSON.stringify({ format: FORMAT, version, name: cleanName(meta.name), ...(meta.savedAt ? { savedAt: new Date(meta.savedAt).toISOString() } : {}), samples, missing, song: s }));
  if (json.length > LIMITS.json || size + json.length > LIMITS.bytes) fail('too-big', 'the song data is ' + json.length + ' bytes');
  for (const x of samples) audio.push([x.file, toWav(smp[x.id])]);
  return zip([['project.json', json], ...audio]);
}
/** bytes is a Uint8Array or ArrayBuffer. Returns { meta: { name, savedAt, version, missing }, data: { s, smp } }, all new objects, or throws a ProjectError. */
function decodeProject(bytes) {
  const b = ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : Object.prototype.toString.call(bytes) === '[object ArrayBuffer]' ? new Uint8Array(bytes) : fail('not-a-project', 'expected bytes');
  if (b.length > LIMITS.bytes) fail('too-big', b.length + ' bytes');
  try {
    const read = unzip(b), raw = read('project.json'); if (raw.length > LIMITS.json) fail('too-big', 'the song data is ' + raw.length + ' bytes');
    let m; try { m = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { fail('damaged', 'project.json is not readable'); }
    if (!isObj(m) || m.format !== FORMAT) fail('not-a-project', 'wrong format name');
    if (!Number.isInteger(m.version) || m.version < 1) fail('damaged', 'no version');
    if (m.version > VERSION) fail('newer-version', 'version ' + m.version);
    const s = m.song, seen = checkSong(s), smp = {}, files = new Set();
    for (const x of list(m.samples, 'sounds', 0, LIMITS.samples)) {
      const k = id(obj(x, 'sound').id, 'sound'), at = 'sound ' + k;
      if (Object.hasOwn(smp, k) || files.has(x.file)) bad(at, 'is listed twice');
      files.add(text(x.file, at)); rate(x.sr, at + '.sr'); int(x.frames, at + '.frames', 1, LIMITS.seconds * x.sr);
      smp[k] = { d: fromWav(read(x.file), x, at), sr: x.sr }; checkAudio(smp[k], at);
    }
    const missing = list(m.missing ?? [], 'missing', 0, 4096).map(k => id(k, 'missing'));
    for (const k of seen) if (!Object.hasOwn(smp, k) && !missing.includes(k)) fail('damaged', 'sound ' + k + ' is missing');
    const when = typeof m.savedAt === 'string' ? Date.parse(m.savedAt) : NaN;
    return { meta: { name: cleanName(m.name), savedAt: Number.isFinite(when) ? new Date(when).toISOString() : null, version: m.version, missing }, data: { s, smp } };
  } catch (e) { throw e instanceof ProjectError ? e : new ProjectError('damaged', String(e?.message || e)); } // never a surprise error type
}
/** A name that is safe to save on every device. */
const fileName = name => (cleanName(name).replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+/, '').slice(0, 60).trim() || 'My song') + EXT;
return { encodeProject, decodeProject, fileName, ProjectError, KNOBS, LIMITS, VERSION, EXT, MIME };
})();
if (typeof module !== 'undefined') module.exports = ProjectFile;
