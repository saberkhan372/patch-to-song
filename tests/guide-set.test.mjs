import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// SET.md, in travel order. Keep the contract independent of any one guide.
const root = fileURLToPath(new URL('../', import.meta.url));
const folder = resolve(root, 'classroom');
const read = path => readFileSync(path, 'utf8');
const names = {
  'index.html': 'Guides',
  'student-lab.html': 'Student Lab',
  'playful-patching-lessons.html': 'Sound Labs',
  'ipad-lab.html': 'Pencil Lab',
  'teacher-guide.html': 'Teacher Guide',
  'ipad-lessons.html': 'Pencil Lessons',
  'visuals-gallery.html': 'Pictures and Clips',
  'troubleshooting.html': 'Fix Sheet',
};
const files = Object.keys(names);
const [home, student, sound, pencil, teacher, lessons, pictures, fix] = files;
const series = (prefix, n) => Array.from({ length: n }, (_, i) => prefix + (i + 1));
const legacy = {
  [home]: ['ipad', 'signal-box'],
  [student]: [...series('step', 12), 'puzzles', 'further'],
  [sound]: series('lesson-', 6),
  [pencil]: ['setup', 'tutorials', ...series('t', 6), 'piece', 'card', 'fix'],
  [teacher]: ['fixes'],
  [pictures]: ['story', 's1'],
};
const collections = {
  steps: [student, 'step', 12],
  labs: [sound, 'lab', 8],
  tutorials: [pencil, 't', 6],
  lessons: [lessons, 'l', 4],
};

const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', hellip: '…',
  rarr: '→', ndash: '–', mdash: '—', hyphen: '-', plus: '+', times: '×' };
const decode = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, k) =>
  k[0] === '#' ? String.fromCodePoint(parseInt(k.slice(k[1] === 'x' ? 2 : 1), k[1] === 'x' ? 16 : 10))
    : entities[k] ?? all);
const clean = s => s.replace(/\s+/g, ' ').trim();
const voidTags = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));

// Small reader for the guides' static markup. Keep script tags for src, never execute code.
function parse(html) {
  const doc = { tag: '', a: {}, children: [] };
  let node = doc;
  const tokens = /<!--[\s\S]*?-->|<![^>]*>|<\/?[\w:-]+(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g;
  for (const [part] of html.replace(/(<(script|style)\b[^>]*>)[\s\S]*?(<\/\2\s*>)/gi, '$1$3').matchAll(tokens)) {
    if (part.startsWith('<!')) continue;
    const tag = part.match(/^<\/?([\w:-]+)/)?.[1].toLowerCase();
    if (!tag) { node.children.push(decode(part)); continue; }
    if (part.startsWith('</')) {
      let p = node;
      while (p && p.tag !== tag) p = p.parent;
      if (p) node = p.parent;
      continue;
    }
    const a = Object.create(null);
    for (const [, key, d, q, bare] of part.slice(tag.length + 1).matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))
      a[key.toLowerCase()] = decode(d ?? q ?? bare ?? '');
    const child = { tag, a, parent: node, children: [] };
    node.children.push(child);
    if (!voidTags.has(tag) && !part.endsWith('/>')) node = child;
  }
  return doc;
}
function all(n, tag) {
  return (n?.children ?? []).flatMap(c => typeof c === 'string' ? [] :
    (!tag || c.tag === tag ? [c] : []).concat(all(c, tag)));
}
const has = (n, cls) => n?.a.class?.split(/\s+/).includes(cls);
const inside = (n, tag) => n && (n.tag === tag ? n : inside(n.parent, tag));
function content(n, visible = false) {
  if (!n) return '';
  if (typeof n === 'string') return n;
  if (visible && ('hidden' in n.a || n.a['aria-hidden'] === 'true' || /^(head|template|script|style)$/.test(n.tag)
    || /display\s*:\s*none/i.test(n.a.style))) return '';
  return n.children.map(c => content(c, visible)).join(' ');
}
const label = n => clean(content(n));
function visibleText(n) {
  for (let p = n?.parent; p; p = p.parent)
    if ('hidden' in p.a || /display\s*:\s*none/i.test(p.a.style) || p.tag === 'template') return '';
  return clean(content(n, true));
}
const appPath = resolve(root, 'index.html');
const app = parse(read(appPath));
const js = read(resolve(root, 'app.js'));
const appIds = new Set(all(app).map(n => n.a.id).filter(Boolean));

// Static captions and JS strings, excluding variable names and source comments.
const captions = new Set(all(app).flatMap(n => [
  ...n.children.filter(c => typeof c === 'string').map(clean), n.a['aria-label'], n.a.title,
]));
// The stage-only waveform legend uses longer names than the rack's selectors.
const rack = js.replace(/^const STAGE_.*$/gm, '');
for (const [, s] of rack.replace(/^[ \t]*\/\/.*$/gm, '').matchAll(/'((?:\\.|[^'\\\n])*)'/g)) captions.add(clean(s));
// Wide and Split include decorative arrows in their actual captions.
for (const s of captions) if (/^[⤡⤢] /.test(s)) captions.add(s.slice(2));
// Only controls rendered outside the two main files. Check their owners as well.
const external = {
  // Drum Maker builds its buttons from the voice table.
  'drum-voices.js': ['Cowbell', 'Clap'],
  'movement-ribbon.mjs': ['Draw', 'Erase', 'Smooth'],
  'stage.mjs': ['Fullscreen'],
  'pair.mjs': ['Pair phone', 'Add 2nd device', 'Disconnect phone', 'Disconnect all', 'Remote · Ready'],
  'pairing-panel.mjs': ['Show QR code', 'Show new QR code', 'Approve'],
  'remote-panel.mjs': ['Groove', 'Lead', 'Pads', 'Abs', 'Rel', 'Hold note', 'Synth'],
};
for (const [path, labels] of Object.entries(external)) {
  const source = read(resolve(root, path));
  for (const s of labels) if (source.includes("'" + s + "'")) captions.add(s);
}
function control(s) {
  if (captions.has(s)) return true;
  // Generated captions have a fixed stem and a finite set of values.
  if (/^[A-D]$/.test(s)) return js.includes("'ABCD'");
  if (/^(?:Copy to|Play) [A-D]$/.test(s)) return js.includes("'ABCD'") && captions.has(s.slice(0, -2));
  if (/^(?:Sound|Mix|Loom) [1-8]$/.test(s)) return captions.has(s.slice(0, -2));
  if (/^(?:Drum → Pad|Catch → Pad|Update Pad)(?: [1-8])?$/.test(s))
    return js.includes(s.replace(/ \d$/, '') + ' $' + '{');
  if (/^Key [ACDEG]$/.test(s)) return captions.has('Key') && js.split('const PART_KEYS =')[1]?.split(';')[0].includes("'" + s.at(-1) + "'");
  if (/^(LFO|Filter|Oscillator|Amp|Sequencer|Envelope|Space) \w+$/.test(s))
    return s.split(' ').every(word => captions.has(word));
  return false;
}

// Non-controls in this typography: instructional prompts, guide buttons, keyboard
// legends, example sound names and file/readout values. Unknown action labels fail.
const prose = new Set(('Listen for|Look for|Say:|Done when:|Bonus:|Yellow|Blue|Coral|Lantern|Ember|Tin|' +
  'Make it big|Hear it|Clear my check marks|Shift|Shift + Space/Enter|Command-Z|A S D F G H J K|' +
  "speed became that line's slope|two|loud|P1 / P2|1:00 / 1:00|my-song.wav|live-take.wav|.wav|Solved!|Dare: Nervous?|Add to Home Screen").split('|'));
function checkBold(n) {
  const s = label(n);
  if (!s || prose.has(s) || Object.values(names).includes(s)) return true;
  if (inside(n, 'header') || inside(n, 'nav') || inside(n, 'footer') || inside(n, 'th')
    || inside(n, 'summary') || inside(n, 'a') || has(n.parent, 'place')) return true;
  if ((has(n.parent,'prompt-box') && n === n.parent.children.find(c => typeof c !== 'string')) || (n.parent.tag === 'li' && (all(n, 'a').length || s.endsWith('.')))) return true;
  if (/^(?:\d+(?: ms)?|\d+[:.]\d+ to \d+:\d+|\d+ to \d+|Part \d+: .+|.+[?:])$/.test(s)) return true;
  if (inside(n, 'td') && n.parent === inside(n, 'td') && label(n.parent) === s) return true;
  return control(s) || s.split(/ (?:→|\/|and) |, /).every(control);
}

function layout(doc, file, issue) {
  const headers = all(doc, 'header'), h = headers[0];
  const nav = all(h, 'nav')[0], links = all(h, 'a');
  const expected = [...files, '../index.html'];
  const group = all(nav).filter(n => has(n, 'nav-line'));
  if (headers.length !== 1 || all(h,'nav').length !== 1 || !all(links[0]).some(n => has(n, 'brand-dot')) || !has(h, 'topbar') || !all(h).some(n => has(n, 'topbar-inner'))
    || !has(links[0], 'brand') || !has(nav, 'nav') || nav.a['aria-label'] !== 'Guides'
    || group.length !== 2 || group.some((g,i) => label(all(g,'b')[0]) !== ['Learn','Teach'][i]
      || all(g,'a').map(n => n.a.href).join() !== files.slice(1+i*3, 4+i*3).join())
    || !has(links.at(-1), 'launch-btn') || links.at(-1)?.a.target !== 'patch-app'
    || all(nav, 'a').length !== 8 || links.length !== expected.length
    || links.some((n,i) => n.a.href !== expected[i])) issue('header', 'SET menu structure or order');
  const labels = ['Patch to Song Guides', ...Object.values(names).slice(1), 'Open the app'];
  if (links.some((n,i) => visibleText(n) !== labels[i])) issue('names', 'menu captions');
  const active = all(doc).filter(n => (inside(n, 'header') && has(n, 'active')) || n.a['aria-current'] === 'page');
  if (active.length !== 1 || !links.includes(active[0]) || active[0].tag !== 'a' || active[0].a.href !== file
    || !has(active[0], 'active') || active[0].a['aria-current'] !== 'page') issue('current', file);
  for (const dest of files) if (!links.some(a => a.a.href === dest && visibleText(a)))
    issue('reach', 'menu cannot reach ' + dest);
  const place = all(doc, 'p').filter(n => has(n, 'place'));
  // The home page is the map of the whole set, so it needs neither signpost.
  if (file !== home && (place.length !== 1 || !visibleText(place[0]))) issue('place', 'missing place line');
  const onwards = all(doc, 'nav').filter(n => has(n, 'onward'));
  if (file !== home && (onwards.length !== 1 || !all(onwards[0],'a').some(n => has(n, 'onward-next')) || onwards[0].a['aria-label'] !== 'Where to go next'
    || !all(onwards[0], 'a').some(a => visibleText(a) && files.includes(a.a.href?.split('#')[0]) && a.a.href.split('#')[0] !== file)))
    issue('onward', 'missing onward navigation');
  const foot = all(doc, 'footer'), back = all(foot[0], 'a');
  if (foot.length !== 1 || visibleText(foot[0]) !== 'Patch to Song Guides All guides'
    || back.length !== 1 || back[0].a.href !== home || label(back[0]) !== 'All guides')
    issue('footer', 'expected shared footer');
}

function reference(raw, file, pages, issue) {
  const url = raw.trim();
  if (/^(?:https?:)?\/\/saberkhan372\.github\.io(?=[:/?#]|$)/i.test(url)) return issue('offline', url.slice(0, 80));
  if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(url)) return;
  if (!url || url === '#') return issue('path', 'empty reference');
  let path, hash;
  try {
    const [part, ...rest] = url.split('#');
    path = decodeURIComponent(part.split('?')[0]);
    hash = decodeURIComponent(rest.join('#'));
  } catch { return issue('path', 'bad encoding ' + url); }
  let dest = resolve(folder, path || file);
  if (!dest.startsWith(root) || dest.includes('\0')) return issue('path', 'outside project ' + url);
  if (statSync(dest, { throwIfNoEntry: false })?.isDirectory()) dest = resolve(dest, home);
  const page = pages.get(dest);
  if (!page && !statSync(dest, { throwIfNoEntry: false })?.isFile()) return issue('path', url);
  if (!hash) return;
  // These two app fragments encode state, not DOM ids (app.js puzzle and song readers).
  if (dest === appPath && /^(puzzle|song)=/.test(hash)) {
    try {
      const [kind, code] = hash.split('=');
      if (!/^(puzzle|song)=[\w-]+$/.test(hash)) throw Error();
      const obj = JSON.parse(Buffer.from(code, 'base64url').toString());
      if (kind === 'puzzle' ? !(obj.ok && obj.bad) : !Array.isArray(obj.song)) throw Error();
    } catch { issue('fragment', 'invalid app link ' + hash.slice(0, 24)); }
    return;
  }
  const ids = page?.ids ?? (dest === appPath ? appIds :
    /\.(html?|svg)$/i.test(dest) ? new Set(all(parse(read(dest))).map(n => n.a.id)) : null);
  if (ids && !ids.has(hash)) issue('fragment', url);
}
function media(n, page, issue) {
  if (n.tag === 'img' && !n.a.alt?.trim()) issue('alt', n.a.src ?? 'image');
  if (!['img','audio','video','source'].includes(n.tag)) return;
  if (!n.a.src && !n.a.srcset && !all(n,'source').length) issue('path', 'missing source on ' + n.tag);
  if (!['video','audio'].includes(n.tag)) return;
  const refs = n.a['aria-labelledby']?.trim().split(/\s+/);
  const labelled = refs?.every(id => label(page.nodes.find(x => x.a.id === id)));
  const caption = all(inside(n, 'figure'), 'figcaption').some(label);
  if (!n.a['aria-label']?.trim() && !labelled && !caption) issue('label', n.a.src ?? n.tag);
}

function counts(pages, issue) {
  const actual = {};
  for (const [unit, [file, prefix, expected]] of Object.entries(collections)) {
    const { nodes } = pages.get(resolve(folder, file));
    const id = new RegExp('^' + prefix + '\\d+$');
    const items = nodes.filter(n => id.test(n.a.id) || (unit === 'labs' && (has(n,'lab') || has(n,'lesson')))
      || (unit === 'lessons' && has(n,'lesson')));
    actual[unit] = items.length;
    if (items.length !== expected || items.some(n => !label(n)))
      issue(file, 'count', 'expected ' + expected + ' populated ' + unit + ', found ' + items.length);
  }
  // Local collections are optional outside their own guides. Compare a claim
  // against the relevant section, not every list or example on the page.
  const section = (file, id, tag) => all(pages.get(resolve(folder, file)).nodes.find(n => n.a.id === id), tag);
  actual.moves = section(pencil, 'gestures', 'li').length;
  actual.demos = section(teacher, 'demos', 'li').filter(n => !inside(n.parent, 'li')).length;
  const numbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
  const claims = new RegExp('\\b(' + numbers.join('|') + '|\\d+)\\s+(?:(?:short|hands-on|more|pencil|sound|ipad|quick|guided|apple|music|simple)\\s+)*(steps|labs|tutorials|lessons|moves|demos|puzzles)\\b', 'gi');
  for (const { file, doc } of pages.values()) {
    for (const m of visibleText(doc).matchAll(claims)) {
      const value = Number.isNaN(+m[1]) ? numbers.indexOf(m[1].toLowerCase()) : +m[1];
      const unit = m[2].toLowerCase();
      const count = unit === 'puzzles' ? section(file === pencil ? pencil : student, 'puzzles', 'article').length : actual[unit];
      if (value !== count) issue(file, 'count', m[0] + ' vs ' + count);
    }
  }
}

function audit(html) {
  const errors = [];
  const add = (file, kind, info) => errors.push({ file, kind, info });
  const pages = new Map(files.map(file => {
    const doc = parse(html[file] ?? ''), nodes = all(doc), ids = new Set();
    for (const { a } of nodes) if ('id' in a) {
      if (ids.has(a.id)) add(file, 'duplicate', a.id);
      ids.add(a.id);
    }
    return [resolve(folder, file), { file, doc, nodes, ids }];
  }));
  for (const page of pages.values()) {
    const { file, doc, nodes, ids } = page;
    const issue = (kind, info) => add(file, kind, info);
    layout(doc, file, issue);
    const titles = all(doc, 'title');
    if (titles.length !== 1 || label(titles[0]).split(/\s*(?:\||·|—| – | - )\s*/)[0] !== names[file])
      issue('title', 'expected ' + names[file]);
    const stale = /\b(?:Hub|Visuals\s*&\s*Loops|1[-‑ ]Page Fix Sheet|Playful Patching|Synth App|Classroom Jam)\b/gi;
    for (const m of (label(titles[0]) + ' ' + visibleText(doc)).matchAll(stale)) issue('retired', m[0]);
    for (const id of legacy[file] ?? []) if (!ids.has(id)) issue('legacy', '#' + id);
    for (const n of nodes) {
      for (const key of ['src','href','poster','data-src','data-poster','data-video','data-audio','data-clip'])
        if (key in n.a) reference(n.a[key], file, pages, issue);
      if (n.tag === 'a' && !('href' in n.a) && !n.a.id) issue('path', 'link without href');
      if ('srcset' in n.a) for (const entry of n.a.srcset.split(','))
        reference(entry.trim().split(/\s+/)[0], file, pages, issue);
      if ('data-of' in n.a && !ids.has(n.a['data-of'])) issue('fragment', n.a['data-of']);
      media(n, page, issue);
      if ((n.tag === 'b' || n.tag === 'strong') && !checkBold(n)) issue('control', label(n));
    }
  }
  counts(pages, add);
  return errors;
}

const actual = Object.fromEntries(files.map(f => [f, read(resolve(folder, f))]));
const failures = audit(actual);
for (const file of files) test('guide contract / ' + file, () => {
  const problems = failures.filter(e => e.file === file).map(e => e.kind + ' — ' + e.info);
  assert.ok(!problems.length, [...new Set(problems)].join('\n'));
});

// A clean baseline means existing unfinished pages cannot make a negative test pass.
function sample(file) {
  const link = f => '<a class="' + (f === home ? 'brand ' : '') +
    (f === file ? 'active" aria-current="page' : '') + '" href="' + f + '">' +
    (f === home ? '<span class="brand-dot"></span> Patch to Song Guides' : names[f]) + '</a>';
  const line = (s, i) => '<span class="nav-line"><b>' + s + '</b>' + files.slice(i,i+3).map(link).join('') + '</span>';
  const ids = new Set(legacy[file]);
  for (const [f, prefix, count] of Object.values(collections)) if (f === file)
    for (const id of series(prefix,count)) ids.add(id);
  return '<title>' + names[file] + ' | Patch to Song Guides</title><body>' +
    '<header class="topbar"><div class="topbar-inner">' + link(home) + '<nav class="nav" aria-label="Guides">' +
    line('Learn',1) + line('Teach',4) + link(fix) +
    '<a class="launch-btn" href="../index.html" target="patch-app">Open the app</a></nav></div></header>' +
    '<main class="container"><p class="place">Guides</p><p>Six tutorials. Eight labs. Four lessons. Twelve steps.</p>' +
    [...ids].map(id => '<section id="' + id + '">Example</section>').join('') +
    '<a href="ipad-lab.html#setup">Setup</a><b>Play loop</b>' +
    '<nav class="onward" aria-label="Where to go next"><a class="onward-next" href="' + (file === home ? student : home) + '">Next</a></nav>' +
    '<footer><span>Patch to Song Guides</span><a href="index.html">All guides</a></footer></main></body>';
}
const good = Object.fromEntries(files.map(f => [f, sample(f)]));
test('clean in-memory set', () => assert.deepEqual(audit(good), []));
test('extra activities are not numbered steps, and app links may carry puzzle data', () => {
  const extra = '<li class="step" id="step7-junction">Example</li><li class="step">Extension</li>';
  const links = [...actual[student].matchAll(/#puzzle=[\w-]+/g)].map(([hash]) =>
    '<a href="../index.html' + hash + '">Open puzzle</a>').join('');
  const copy = { ...good, [student]: good[student].replace('</main>', extra + links + '</main>') };
  assert.deepEqual(audit(copy), []);
});
test('rack, generated controls and module-owned captions', () => {
  const controls = ['+ Try a cable', 'Another', 'Keep', 'Pull out', 'Hold mute', 'Sequencer Accent',
    'Filter Sweep', 'Wander', 'Go back', 'Drums', 'Drum Maker', 'Tune', 'Drop', 'Ring', 'Air',
    'Bright', 'Metal', 'Flam', 'Dirt', 'Surprise', 'Back', 'Fill empty pads', 'Update Pad 4',
    'Drum → Pad 4', 'Catch → Pad 4', 'Movement', 'Stage view', 'Fill', 'Whole mix', 'Pad FX',
    ...Object.values(external).flat()];
  const markup = controls.map(s => '<b>' + s + '</b>').join(' ');
  assert.deepEqual(audit({ ...good, [sound]: good[sound].replace('</main>', markup + '</main>') }), []);
});
const mutations = [
  ['names',student,'>Sound Labs<','>Sounds<'],
  ['current',teacher,'class="active" aria-current="page"','class=""'],
  ['header',home,'Learn','Teach'],
  ['header',home,'href="student-lab.html"','href="ipad-lab.html"'],
  ['reach',home,'class="nav"','class="nav" hidden'],
  ['reach',home,'href="ipad-lessons.html"','href="teacher-guide.html"'],
  ['reach',teacher,'href="index.html"','href="teacher-guide.html"'],
  ['current',home,'aria-current="page"',''],
  ['current',student,'class="brand "','class="brand active" aria-current="page"'],
  ['place',student,'class="place"',''],
  ['onward',student,'class="onward"',''],
  ['footer',fix,'All guides','Return'],
  ['title',sound,'<title>Sound Labs','<title>Sound'],
  ['names',teacher,'>Student Lab<','>Student Labs<'],
  ['retired',pictures,'Setup','Visuals &amp; <i>Loops</i>'],
  ['fragment',home,'#setup','#missing'],
  ['fragment',home,'ipad-lab.html#setup','../index.html#bad-id'],
  ['fragment',home,'ipad-lab.html#setup','../index.html#puzzle=broken'],
  ['fragment',pencil,'ipad-lab.html#setup','#missing'],
  ['duplicate',home,'Setup','<i id="ipad"></i>'],
  ['legacy',student,'id="step12"','id="last"'],
  ['offline',student,'ipad-lab.html#setup','https://saberkhan372.github.io/patch-to-song/'],
  ['alt',home,'Setup','<img src="../instrument.svg" alt=" ">'],
  ['label',pencil,'Setup','<video src="ipad/1-paint.mp4"></video>'],
  ['count',home,'Six tutorials','Seven tutorials'],
  ['count',sound,'<section id="lab8">Example</section>',''],
  ['count',home,'Four lessons','Five lessons'],
  ['count',home,'Twelve steps','Eleven steps'],
  ['label',home,'Setup','<audio src="lab/plain.mp3"></audio>'],
  ['control',sound,'<b>Play loop</b>','<b>Filter Cutoff / Bandpass</b>'],
  ['control',student,'<b>Play loop</b>','<b>Teleport loop</b>'],
  ...['a href','img src','video poster','video src','audio src','script src'].map(pair => {
    const [tag, attr] = pair.split(' ');
    const extra = attr === 'poster' ? ' src="ipad/1-paint.mp4"' : '';
    return ['path',pictures,'Setup','<' + tag + extra + ' ' + attr + '="absent.xyz"></' + tag + '>'];
  }),
];
for (const [kind, file, before, after] of mutations) {
  test('reject ' + kind + ' / ' + file + ' / ' + (after || before), () => {
    const broken = { ...good, [file]: good[file].replace(before, after) };
    assert.notEqual(broken[file], good[file]);
    const found = audit(broken);
    assert.ok(found.some(e => e.kind === kind && e.file === file), JSON.stringify(found));
  });
}
