// Patch to song · Remote controller panel (phone & iPad)
// Contract: export function mountRemote(root, send) -> { update(state), destroy() }
// Plain ES module with scoped styles. Zero coupling to engine, storage, or transport.

const STYLE_ID = 'p2s-remote-panel-styles';
const PATS = ['A', 'B', 'C', 'D'];
const clamp01 = v => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const round4 = v => Math.round(clamp01(v) * 10000) / 10000;
const patIndex = v => (Number.isInteger(v) && v >= 0 && v <= 3 ? v : null);

let styleRefCount = 0;

const CSS = `
.p2s-remote{
  --rm-bg:#EAE6DA;--rm-plate:#F5F2EA;--rm-panel:#DFDACB;--rm-well:#D1CBB8;--rm-line:#C4BDA8;
  --rm-ink:#201F1D;--rm-soft:#59554C;--rm-lip:#B3AC98;
  --rm-screen:#1E1A22;--rm-screen-ink:#F7F2EB;--rm-screen-line:#352F3C;
  --rm-time:#F4C83B;--rm-time-edge:#C79E1E;
  --rm-mod:#5EB9F0;--rm-mod-edge:#2E89C2;
  --rm-sound:#FF6E50;--rm-sound-edge:#C94930;--rm-sound-lip:#B53E26;
  --rm-ok:#2FB36D;--rm-danger:#DC3848;
  --rm-r-panel:12px;--rm-r-key:9px;--rm-r-screen:8px;
  box-sizing:border-box;
  width:100%;height:100%;min-height:0;
  display:flex;flex-direction:column;gap:8px;
  padding:8px;
  background:var(--rm-bg);color:var(--rm-ink);
  font:500 14px/1.3 "Familjen Grotesk",system-ui,-apple-system,sans-serif;
  -webkit-tap-highlight-color:transparent;
  user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
  overflow:hidden;
  container-type:inline-size;
  container-name:p2srm;
}
.p2s-remote *,.p2s-remote *::before,.p2s-remote *::after{box-sizing:border-box;min-width:0}

/* Top hardware status strip */
.p2s-remote .rm-top{
  flex:0 0 auto;
  display:flex;align-items:center;gap:6px;flex-wrap:nowrap;
  padding:6px 10px;
  background:var(--rm-panel);
  border:1.5px solid var(--rm-line);
  border-radius:var(--rm-r-panel);
  box-shadow:0 2px 0 var(--rm-lip);
}
.p2s-remote .rm-status{
  display:flex;align-items:center;gap:7px;flex:1 1 auto;min-width:0;
  font-weight:700;font-size:13px;letter-spacing:-.01em;
}
.p2s-remote .rm-led{
  width:9px;height:9px;border-radius:50%;flex:none;
  background:var(--rm-danger);
  box-shadow:0 0 0 2px rgba(220,56,72,.22);
}
.p2s-remote[data-state="ready"] .rm-led{
  background:var(--rm-ok);
  box-shadow:0 0 0 2px rgba(47,179,109,.28),0 0 8px rgba(47,179,109,.55);
}
.p2s-remote[data-state="stopped"] .rm-led,
.p2s-remote[data-state="song"] .rm-led{
  background:var(--rm-time);
  box-shadow:0 0 0 2px rgba(244,200,59,.32);
}
.p2s-remote .rm-st-text{
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.p2s-remote .rm-bpm{
  flex:none;padding:2px 7px;border-radius:999px;
  background:var(--rm-plate);border:1px solid var(--rm-line);
  font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;
  color:var(--rm-soft);white-space:nowrap;
}
.p2s-remote .rm-rel{
  flex:none;min-height:32px;padding:0 9px;
  border-radius:var(--rm-r-key);
  border:1px solid var(--rm-line);
  background:var(--rm-plate);color:var(--rm-ink);
  font:700 12px/1 inherit;white-space:nowrap;cursor:pointer;
  box-shadow:0 1px 0 var(--rm-lip);
}
.p2s-remote .rm-rel:disabled{opacity:.42;cursor:not-allowed;box-shadow:none}
.p2s-remote .rm-rel.is-live{
  background:var(--rm-ink);color:var(--rm-time);border-color:var(--rm-ink);
}

/* Main deck container with lockout overlay */
.p2s-remote .rm-stage{
  position:relative;flex:1 1 0;min-height:0;
  display:flex;flex-direction:column;gap:8px;
}
.p2s-remote .rm-hands{
  flex:1 1 0;min-height:0;
  display:grid;
  grid-template-columns:minmax(0,1fr) minmax(0,1.12fr);
  gap:10px;
  transition:opacity .15s ease,filter .15s ease;
}
.p2s-remote.is-offline .rm-hands{
  opacity:.24;filter:grayscale(.9);pointer-events:none;
}
.p2s-remote.is-locked .rm-hands{
  opacity:.38;filter:grayscale(.45);pointer-events:none;
}
.p2s-remote.is-offline .rm-puck,.p2s-remote.is-offline .rm-cross-x,.p2s-remote.is-offline .rm-cross-y,.p2s-remote.is-offline .rm-xy-idle,
.p2s-remote.is-locked .rm-puck,.p2s-remote.is-locked .rm-cross-x,.p2s-remote.is-locked .rm-cross-y,.p2s-remote.is-locked .rm-xy-idle{
  display:none;
}

/* Hardware cards */
.p2s-remote .rm-card{
  display:flex;flex-direction:column;gap:8px;min-height:0;
  padding:10px;
  background:var(--rm-plate);
  border:1.5px solid var(--rm-line);
  border-radius:var(--rm-r-panel);
  box-shadow:0 2px 0 var(--rm-lip),inset 0 1px 0 #ffffffcc;
}
.p2s-remote .rm-head{
  flex:0 0 auto;
  display:flex;align-items:baseline;justify-content:space-between;gap:6px;
}
.p2s-remote .rm-title{
  margin:0;font-size:15px;font-weight:700;letter-spacing:-.02em;white-space:nowrap;
}
.p2s-remote .rm-readout{
  font-size:12px;font-weight:700;color:var(--rm-soft);
  font-variant-numeric:tabular-nums;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.p2s-remote .rm-readout.is-accent{color:#8E6500}
.p2s-remote .rm-readout.is-mix{color:#1E5F8A}

/* Left thumb: Patterns A-D + momentary Fill */
.p2s-remote .rm-cues{
  flex:1 1 0;min-height:0;
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  grid-template-rows:repeat(2,minmax(0,1fr));
  gap:8px;
}
.p2s-remote .rm-cue{
  position:relative;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
  min-height:46px;padding:4px 6px;margin:0;
  border-radius:var(--rm-r-key);
  border:1.5px solid var(--rm-line);
  background:#FAF8F2;color:var(--rm-ink);
  box-shadow:0 3px 0 var(--rm-lip),inset 0 1px 0 #fff;
  cursor:pointer;touch-action:manipulation;
  font-family:inherit;
  transition:transform .07s ease,box-shadow .07s ease,background .12s ease,border-color .12s ease;
}
.p2s-remote .rm-cue:active:not(:disabled){
  transform:translateY(2px);box-shadow:0 1px 0 var(--rm-lip);
}
.p2s-remote .rm-cue:disabled{cursor:not-allowed;box-shadow:none}
.p2s-remote .rm-cue-l{
  font-size:clamp(18px,4.2cqi,26px);font-weight:700;line-height:1;
}
.p2s-remote .rm-cue-tag{
  font-size:10px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;
  color:var(--rm-soft);line-height:1.1;white-space:nowrap;
  max-width:100%;overflow:hidden;text-overflow:ellipsis;
}
.p2s-remote .rm-cue-tag:empty{display:none}

/* Authoritative playing pattern */
.p2s-remote .rm-cue.is-current{
  background:var(--rm-ink);color:var(--rm-plate);border-color:var(--rm-ink);
  box-shadow:0 3px 0 #0B0A0C,inset 0 1px 0 #ffffff22;
}
.p2s-remote .rm-cue.is-current .rm-cue-tag{color:var(--rm-time)}

/* Authoritative queued pattern waiting for next bar */
.p2s-remote .rm-cue.is-queued{
  background:#FFF7DA;color:var(--rm-ink);
  border-color:var(--rm-time-edge);
  box-shadow:0 0 0 2px var(--rm-time),0 3px 0 var(--rm-time-edge);
  animation:p2s-rm-pulse 1.05s ease-in-out infinite;
}
.p2s-remote .rm-cue.is-queued .rm-cue-tag{
  background:var(--rm-time);color:var(--rm-ink);
  padding:1px 6px;border-radius:999px;
}

/* Pending tap awaiting host confirmation (distinct from playing & queued) */
.p2s-remote .rm-cue[data-pending="true"]:not(.is-current):not(.is-queued){
  border-style:dashed;border-color:var(--rm-soft);
}
.p2s-remote .rm-cue[data-pending="true"]:not(.is-current):not(.is-queued) .rm-cue-tag{
  color:var(--rm-soft);
}

/* Momentary Fill thumb bar */
.p2s-remote .rm-fill{
  flex:0 0 auto;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
  min-height:54px;padding:6px 10px;margin:0;
  border-radius:var(--rm-r-key);
  border:1.5px solid var(--rm-sound-edge);
  background:var(--rm-sound);color:var(--rm-ink);
  box-shadow:0 4px 0 var(--rm-sound-lip),inset 0 1px 0 #ffffff48;
  cursor:pointer;touch-action:none;
  font-family:inherit;
  transition:transform .06s ease,box-shadow .06s ease,background .1s ease;
}
.p2s-remote .rm-fill:disabled{cursor:not-allowed;box-shadow:none}
.p2s-remote .rm-fill-main{
  font-size:16px;font-weight:700;letter-spacing:.03em;text-transform:uppercase;line-height:1.05;
  white-space:nowrap;
}
.p2s-remote .rm-fill-sub{
  font-size:11px;font-weight:600;opacity:.86;line-height:1.1;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;
}
.p2s-remote .rm-fill.is-active,
.p2s-remote .rm-fill[aria-pressed="true"]{
  background:var(--rm-time);color:var(--rm-ink);border-color:var(--rm-time-edge);
  transform:translateY(3px);
  box-shadow:0 1px 0 var(--rm-time-edge),0 0 0 3px rgba(244,200,59,.45);
}

/* Right thumb: OLED Whole Mix XY Shape pad */
.p2s-remote .rm-xy-wrap{
  position:relative;flex:1 1 0;min-height:128px;
  border-radius:var(--rm-r-screen);
  background:
    radial-gradient(circle at var(--rm-px,50%) var(--rm-py,50%),rgba(94,185,240,.32),transparent 46%),
    radial-gradient(#4E4658 1px,transparent 1px) center/18px 18px,
    var(--rm-screen);
  border:1.5px solid var(--rm-screen-line);
  box-shadow:inset 0 2px 14px #00000099;
  touch-action:none;cursor:crosshair;
  overflow:hidden;
  outline:none;
}
.p2s-remote .rm-xy-wrap:not(.is-active){
  background:
    radial-gradient(#453E4E 1px,transparent 1px) center/18px 18px,
    var(--rm-screen);
}
.p2s-remote .rm-xy-wrap:focus-visible{
  box-shadow:inset 0 2px 14px #00000099,0 0 0 3px var(--rm-mod);
}
.p2s-remote .rm-xy-wrap.is-active{
  border-color:var(--rm-mod);
  box-shadow:inset 0 2px 16px #00000088,0 0 0 2px rgba(94,185,240,.42);
}
.p2s-remote .rm-xy-grid{
  position:absolute;inset:0;pointer-events:none;
}
.p2s-remote .rm-xy-grid::before,
.p2s-remote .rm-xy-grid::after{
  content:"";position:absolute;background:rgba(247,242,235,.10);
}
.p2s-remote .rm-xy-grid::before{left:50%;top:0;bottom:0;width:1px}
.p2s-remote .rm-xy-grid::after{top:50%;left:0;right:0;height:1px}

.p2s-remote .rm-axis{
  position:absolute;pointer-events:none;
  padding:2px 6px;border-radius:4px;
  background:rgba(20,16,26,.82);color:var(--rm-screen-ink);
  font-size:11px;font-weight:700;letter-spacing:.01em;line-height:1.15;
  white-space:nowrap;
}
.p2s-remote .rm-ax-top{top:6px;left:50%;transform:translateX(-50%)}
.p2s-remote .rm-ax-bot{bottom:6px;left:50%;transform:translateX(-50%)}
.p2s-remote .rm-ax-left{left:6px;top:50%;transform:translateY(-50%)}
.p2s-remote .rm-ax-right{right:6px;top:50%;transform:translateY(-50%)}

.p2s-remote .rm-xy-idle{
  position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
  pointer-events:none;text-align:center;
  color:rgba(247,242,235,.68);font-size:12px;font-weight:600;
  padding:4px 10px;border-radius:999px;background:rgba(30,26,34,.75);
  white-space:nowrap;max-width:86%;overflow:hidden;text-overflow:ellipsis;
}
.p2s-remote .rm-xy-wrap.is-active .rm-xy-idle{display:none}

.p2s-remote .rm-puck{
  position:absolute;left:var(--rm-px,50%);top:var(--rm-py,50%);
  width:28px;height:28px;margin:-14px 0 0 -14px;
  border-radius:50%;pointer-events:none;
  background:var(--rm-mod);border:3px solid var(--rm-screen-ink);
  box-shadow:0 0 0 4px rgba(94,185,240,.35),0 2px 10px #00000099;
  opacity:0;transform:scale(.6);
  transition:opacity .08s ease,transform .08s ease;
}
.p2s-remote .rm-xy-wrap.is-active .rm-puck{opacity:1;transform:scale(1)}

.p2s-remote .rm-cross-x,.p2s-remote .rm-cross-y{
  position:absolute;pointer-events:none;opacity:0;
  background:rgba(94,185,240,.55);
}
.p2s-remote .rm-cross-x{left:var(--rm-px,50%);top:0;bottom:0;width:1.5px;margin-left:-.75px}
.p2s-remote .rm-cross-y{top:var(--rm-py,50%);left:0;right:0;height:1.5px;margin-top:-.75px}
.p2s-remote .rm-xy-wrap.is-active .rm-cross-x,
.p2s-remote .rm-xy-wrap.is-active .rm-cross-y{opacity:1}

/* Bottom contextual hint strip */
.p2s-remote .rm-hint{
  flex:0 0 auto;margin:0;
  padding:5px 10px;
  background:var(--rm-plate);border:1px solid var(--rm-line);border-radius:var(--rm-r-key);
  color:var(--rm-soft);font-size:12px;font-weight:600;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}

/* Lockout placard when disconnected, stopped, or Song mode */
.p2s-remote .rm-veil{
  position:absolute;inset:0;z-index:5;
  display:flex;align-items:center;justify-content:center;
  padding:14px;
  background:rgba(234,230,218,.52);
  border-radius:var(--rm-r-panel);
}
.p2s-remote .rm-veil[hidden]{display:none}
.p2s-remote .rm-veil-card{
  max-width:340px;width:100%;
  padding:14px 16px;text-align:center;
  background:var(--rm-screen);color:var(--rm-screen-ink);
  border:1.5px solid var(--rm-screen-line);
  border-radius:var(--rm-r-panel);
  box-shadow:0 12px 32px rgba(20,16,26,.36);
}
.p2s-remote .rm-veil-title{
  margin:0 0 4px;font-size:16px;font-weight:700;letter-spacing:-.01em;
}
.p2s-remote .rm-veil-sub{
  margin:0;font-size:13px;color:#CFC7DA;line-height:1.35;
}

.p2s-remote .rm-cue:focus-visible,
.p2s-remote .rm-fill:focus-visible,
.p2s-remote .rm-rel:focus-visible{
  outline:3px solid var(--rm-ink);outline-offset:2px;
}

@keyframes p2s-rm-pulse{
  0%,100%{box-shadow:0 0 0 2px var(--rm-time),0 3px 0 var(--rm-time-edge)}
  50%{box-shadow:0 0 0 4px var(--rm-time),0 3px 0 var(--rm-time-edge)}
}
@media(prefers-reduced-motion:reduce){
  .p2s-remote .rm-cue.is-queued{animation:none}
  .p2s-remote .rm-cue,.p2s-remote .rm-fill,.p2s-remote .rm-puck,.p2s-remote .rm-hands{transition:none}
}

/* Portrait phones (narrow container): stack Shape above Patterns + Fill so every control fits with zero scrolling */
@container p2srm (max-width:520px){
  .p2s-remote{gap:6px;padding:6px}
  .p2s-remote .rm-top{padding:5px 8px;gap:5px}
  .p2s-remote .rm-hands{
    grid-template-columns:minmax(0,1fr);
    grid-template-rows:minmax(0,1.05fr) minmax(0,.95fr);
    gap:7px;
  }
  .p2s-remote .rm-right{order:1}
  .p2s-remote .rm-left{order:2}
  .p2s-remote .rm-card{padding:8px;gap:6px}
  .p2s-remote .rm-cues{
    grid-template-columns:repeat(4,minmax(0,1fr));
    grid-template-rows:minmax(0,1fr);
    gap:5px;
  }
  .p2s-remote .rm-cue{min-height:48px;padding:3px 2px}
  .p2s-remote .rm-cue-l{font-size:18px}
  .p2s-remote .rm-cue-tag{font-size:9px;letter-spacing:.01em}
  .p2s-remote .rm-fill{min-height:48px;padding:5px 8px}
  .p2s-remote .rm-xy-wrap{min-height:110px}
  .p2s-remote .rm-hint{padding:4px 8px;font-size:11px}
}

/* Very small portrait phones (e.g. 320x568) */
@container p2srm (max-width:350px){
  .p2s-remote .rm-bpm{display:none}
  .p2s-remote .rm-title{font-size:13px}
  .p2s-remote .rm-readout{font-size:11px}
  .p2s-remote .rm-axis{font-size:10px;padding:1px 4px}
  .p2s-remote .rm-fill-sub{display:none}
  .p2s-remote .rm-fill{min-height:44px}
  .p2s-remote .rm-cue{min-height:44px}
}

/* Short landscape phones (667x375, 844x390) */
@media(max-height:430px){
  .p2s-remote{gap:5px;padding:5px 8px}
  .p2s-remote .rm-top{padding:4px 8px}
  .p2s-remote .rm-card{padding:7px 8px;gap:5px}
  .p2s-remote .rm-cues{gap:5px}
  .p2s-remote .rm-cue{min-height:40px;padding:2px 4px}
  .p2s-remote .rm-fill{min-height:44px;padding:4px 8px}
  .p2s-remote .rm-fill-sub{display:none}
  .p2s-remote .rm-xy-wrap{min-height:92px}
  .p2s-remote .rm-hint{padding:3px 8px;font-size:11px}
}
`;

function ensureStyles() {
  if (typeof document === 'undefined') return;
  let tag = document.getElementById(STYLE_ID);
  if (!tag) {
    tag = document.createElement('style');
    tag.id = STYLE_ID;
    tag.textContent = CSS;
    document.head.appendChild(tag);
  }
  styleRefCount++;
}

function releaseStyles() {
  if (typeof document === 'undefined') return;
  styleRefCount = Math.max(0, styleRefCount - 1);
  if (styleRefCount === 0) {
    document.getElementById(STYLE_ID)?.remove();
  }
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else node.setAttribute(k, String(v));
  }
  for (const child of children) if (child != null) node.append(child);
  return node;
}

function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const connected = s.connected === true;
  const playing = connected && s.playing === true;
  const mode = typeof s.mode === 'string' ? s.mode : 'loop';
  const bpm = Number.isFinite(+s.bpm) && +s.bpm > 0 ? Math.round(+s.bpm) : null;
  const current = patIndex(s.current) ?? 0;
  const q = patIndex(s.queued);
  const queued = q !== null && q !== current ? q : null;
  const fill = connected && s.fill === true;
  const mix = connected && s.mix === true;
  return { connected, playing, mode, bpm, current, queued, fill, mix };
}

export function mountRemote(root, send) {
  if (!root) throw new Error('mountRemote requires a root element');
  const emit = typeof send === 'function' ? send : () => {};

  ensureStyles();

  let destroyed = false;
  let state = normalizeState(null);
  let fillPtr = null; // pointerId number or 'key'
  let mixPtr = null;  // pointerId number or 'key'
  let mixPos = { x: 0.5, y: 0.5 };
  let pendingCue = null; // integer 0..3 while waiting for host update
  const ac = new AbortController();
  const sig = { signal: ac.signal };

  const isPlayable = () => state.connected && state.playing && state.mode === 'loop';

  // --- Build DOM ---
  const led = el('span', { className: 'rm-led', 'aria-hidden': 'true' });
  const statusText = el('span', { className: 'rm-st-text' });
  const statusWrap = el('div', { className: 'rm-status', role: 'status', 'aria-live': 'polite' }, led, statusText);
  const bpmBadge = el('span', { className: 'rm-bpm' });
  const releaseBtn = el('button', {
    type: 'button',
    className: 'rm-rel',
    textContent: 'Release',
    title: 'Release all held gestures',
    'aria-label': 'Release all held gestures',
  });
  const topBar = el('div', { className: 'rm-top' }, statusWrap, bpmBadge, releaseBtn);

  // Left card: A-D pattern cues + Fill hold
  const patReadout = el('span', { className: 'rm-readout' });
  const cueBtns = PATS.map((letter, idx) => {
    const tag = el('span', { className: 'rm-cue-tag' });
    const btn = el(
      'button',
      {
        type: 'button',
        className: 'rm-cue',
        'data-pattern': idx,
        'aria-label': `Pattern ${letter}`,
      },
      el('span', { className: 'rm-cue-l', textContent: letter }),
      tag,
    );
    btn._tag = tag;
    return btn;
  });
  const cueGrid = el('div', { className: 'rm-cues', role: 'group', 'aria-label': 'Pattern cues' }, ...cueBtns);

  const fillMain = el('span', { className: 'rm-fill-main', textContent: 'Fill' });
  const fillSub = el('span', { className: 'rm-fill-sub', textContent: 'Hold for beat 4' });
  const fillBtn = el(
    'button',
    {
      type: 'button',
      className: 'rm-fill',
      'data-control': 'fill',
      'aria-pressed': 'false',
      'aria-label': 'Hold Fill for beat 4',
    },
    fillMain,
    fillSub,
  );

  const leftCard = el(
    'section',
    { className: 'rm-card rm-left', 'aria-label': 'Patterns and Fill' },
    el('div', { className: 'rm-head' }, el('h2', { className: 'rm-title', textContent: 'Patterns' }), patReadout),
    cueGrid,
    fillBtn,
  );

  // Right card: Whole mix Shape XY surface
  const mixReadout = el('span', { className: 'rm-readout' });
  const xyIdle = el('span', { className: 'rm-xy-idle', textContent: 'Touch & sweep filter' });
  const xyWrap = el(
    'div',
    {
      className: 'rm-xy-wrap',
      'data-control': 'mix',
      role: 'application',
      tabindex: '0',
      'aria-label': 'Whole mix filter shape. Drag horizontally for brightness, vertically for peak.',
    },
    el('div', { className: 'rm-xy-grid', 'aria-hidden': 'true' }),
    el('div', { className: 'rm-cross-x', 'aria-hidden': 'true' }),
    el('div', { className: 'rm-cross-y', 'aria-hidden': 'true' }),
    el('div', { className: 'rm-puck', 'aria-hidden': 'true' }),
    el('span', { className: 'rm-axis rm-ax-top', textContent: 'High peak', 'aria-hidden': 'true' }),
    el('span', { className: 'rm-axis rm-ax-bot', textContent: 'Low peak', 'aria-hidden': 'true' }),
    el('span', { className: 'rm-axis rm-ax-left', textContent: 'Dark', 'aria-hidden': 'true' }),
    el('span', { className: 'rm-axis rm-ax-right', textContent: 'Bright', 'aria-hidden': 'true' }),
    xyIdle,
  );

  const rightCard = el(
    'section',
    { className: 'rm-card rm-right', 'aria-label': 'Whole mix shape' },
    el('div', { className: 'rm-head' }, el('h2', { className: 'rm-title', textContent: 'Whole mix' }), mixReadout),
    xyWrap,
  );

  const hands = el('div', { className: 'rm-hands' }, leftCard, rightCard);

  // Lockout veil
  const veilTitle = el('h3', { className: 'rm-veil-title' });
  const veilSub = el('p', { className: 'rm-veil-sub' });
  const veil = el('div', { className: 'rm-veil', role: 'alert' }, el('div', { className: 'rm-veil-card' }, veilTitle, veilSub));

  const stage = el('div', { className: 'rm-stage' }, hands, veil);
  const hintBar = el('p', { className: 'rm-hint', role: 'status', 'aria-live': 'polite' });

  const container = el('div', { className: 'p2s-remote', 'data-state': 'disconnected' }, topBar, stage, hintBar);
  root.replaceChildren(container);

  // --- Rendering ---
  function paintMixVisual() {
    const active = mixPtr !== null || (isPlayable() && state.mix);
    xyWrap.classList.toggle('is-active', active);
    if (active) {
      xyWrap.style.setProperty('--rm-px', (mixPos.x * 100).toFixed(2) + '%');
      xyWrap.style.setProperty('--rm-py', ((1 - mixPos.y) * 100).toFixed(2) + '%');
      mixReadout.textContent = `Bright ${Math.round(mixPos.x * 100)}% · Peak ${Math.round(mixPos.y * 100)}%`;
      mixReadout.className = 'rm-readout is-mix';
    } else {
      mixReadout.textContent = isPlayable() ? 'Off · lift releases' : 'Locked';
      mixReadout.className = 'rm-readout';
    }
  }

  function render() {
    if (destroyed) return;
    const playable = isPlayable();
    const uiState = !state.connected ? 'disconnected' : !state.playing ? 'stopped' : state.mode !== 'loop' ? 'song' : 'ready';
    container.dataset.state = uiState;
    container.classList.toggle('is-offline', !state.connected);
    container.classList.toggle('is-locked', state.connected && !playable);

    // Top bar
    if (uiState === 'ready') {
      statusText.textContent = 'Connected · Loop';
      bpmBadge.hidden = state.bpm === null;
      if (state.bpm !== null) bpmBadge.textContent = `${state.bpm} BPM`;
    } else if (uiState === 'stopped') {
      statusText.textContent = 'Connected · Stopped';
      bpmBadge.hidden = state.bpm === null;
      if (state.bpm !== null) bpmBadge.textContent = `${state.bpm} BPM`;
    } else if (uiState === 'song') {
      statusText.textContent = 'Connected · Song mode';
      bpmBadge.hidden = state.bpm === null;
      if (state.bpm !== null) bpmBadge.textContent = `${state.bpm} BPM`;
    } else {
      statusText.textContent = 'Disconnected';
      bpmBadge.hidden = true;
    }

    const fillActive = playable && (fillPtr !== null || state.fill);
    const mixActive = playable && (mixPtr !== null || state.mix);
    const anyHeld = fillActive || mixActive;

    releaseBtn.disabled = !playable || !anyHeld;
    releaseBtn.classList.toggle('is-live', playable && anyHeld);

    // Veil / lockout
    veil.hidden = playable;
    if (uiState === 'disconnected') {
      veilTitle.textContent = 'Disconnected from host';
      veilSub.textContent = 'Controls stay locked until the Mac reconnects.';
    } else if (uiState === 'stopped') {
      veilTitle.textContent = 'Host is stopped';
      veilSub.textContent = 'Press Play on the Mac to unlock remote controls.';
    } else if (uiState === 'song') {
      veilTitle.textContent = 'Mac is in Song mode';
      veilSub.textContent = 'Switch the Mac to Loop mode to cue patterns and shape live.';
    }

    // Pattern cues (authoritative host state only!)
    cueBtns.forEach((btn, i) => {
      const isCurr = state.connected && state.current === i;
      const isQueued = state.connected && state.queued === i && !isCurr;
      const isPending = playable && pendingCue === i && !isCurr && !isQueued;
      btn.disabled = !playable;
      btn.setAttribute('aria-disabled', String(!playable));
      btn.classList.toggle('is-current', isCurr);
      btn.classList.toggle('is-queued', isQueued);
      btn.setAttribute('aria-current', isCurr ? 'true' : 'false');
      if (isPending) btn.dataset.pending = 'true';
      else delete btn.dataset.pending;

      btn._tag.textContent = isCurr ? 'Playing' : isQueued ? 'Next' : isPending ? 'Cueing…' : '';
      btn.setAttribute(
        'aria-label',
        `Pattern ${PATS[i]}${isCurr ? ', playing now' : isQueued ? ', queued for next bar' : ''}`,
      );
    });

    if (!state.connected) {
      patReadout.textContent = 'Offline';
      patReadout.className = 'rm-readout';
    } else if (state.queued !== null) {
      patReadout.textContent = `${PATS[state.current]} → ${PATS[state.queued]} next bar`;
      patReadout.className = 'rm-readout is-accent';
    } else {
      patReadout.textContent = `Playing ${PATS[state.current]}`;
      patReadout.className = 'rm-readout';
    }

    // Fill button
    fillBtn.disabled = !playable;
    fillBtn.setAttribute('aria-disabled', String(!playable));
    fillBtn.classList.toggle('is-active', fillActive);
    fillBtn.setAttribute('aria-pressed', String(fillActive));
    fillSub.textContent = fillActive ? 'Holding beat 4 · lift to return' : 'Hold for beat 4';

    // Shape pad
    xyWrap.setAttribute('aria-disabled', String(!playable));
    xyWrap.tabIndex = playable ? 0 : -1;
    paintMixVisual();

    // Short contextual hint
    if (uiState === 'disconnected') {
      hintBar.textContent = 'Disconnected. Reconnect to the Mac host to play.';
    } else if (uiState === 'stopped') {
      hintBar.textContent = 'Mac loop is stopped. Press Play on the Mac.';
    } else if (uiState === 'song') {
      hintBar.textContent = 'Remote control works in Loop mode on the Mac.';
    } else if (fillActive && mixActive) {
      hintBar.textContent = 'Holding Fill + sweeping Whole mix. Lift either thumb anytime.';
    } else if (fillActive) {
      hintBar.textContent = 'Holding Fill for beat 4. Lift or slide off to return.';
    } else if (mixActive) {
      hintBar.textContent = 'Sweeping Whole mix filter. Lift to release.';
    } else if (state.queued !== null) {
      hintBar.textContent = `Pattern ${PATS[state.queued]} waits for the next bar.`;
    } else {
      hintBar.textContent = 'Tap A–D for next bar, hold Fill on beat 4, or sweep Whole mix.';
    }
  }

  // --- Local contact & gesture lifecycle ---
  function clearLocalContacts(sendRelease) {
    const hadHeld = fillPtr !== null || mixPtr !== null;
    if (typeof fillPtr === 'number') {
      try { if (fillBtn.hasPointerCapture?.(fillPtr)) fillBtn.releasePointerCapture(fillPtr); } catch (_) {}
    }
    if (typeof mixPtr === 'number') {
      try { if (xyWrap.hasPointerCapture?.(mixPtr)) xyWrap.releasePointerCapture(mixPtr); } catch (_) {}
    }
    fillPtr = null;
    mixPtr = null;
    pendingCue = null;
    if (sendRelease && hadHeld && isPlayable()) {
      emit({ type: 'release' });
    }
    render();
  }

  function startFill(by) {
    if (destroyed || !isPlayable() || fillPtr !== null) return;
    fillPtr = by;
    emit({ type: 'fill', down: true });
    render();
  }

  function stopFill(by) {
    if (fillPtr === null) return;
    if (by !== undefined && fillPtr !== by) return;
    const pid = fillPtr;
    fillPtr = null;
    if (typeof pid === 'number') {
      try { if (fillBtn.hasPointerCapture?.(pid)) fillBtn.releasePointerCapture(pid); } catch (_) {}
    }
    if (!destroyed && isPlayable()) {
      emit({ type: 'fill', down: false });
    }
    render();
  }

  function coordsFromClient(clientX, clientY) {
    const r = xyWrap.getBoundingClientRect();
    const x = r.width > 0 ? round4((clientX - r.left) / r.width) : 0.5;
    const y = r.height > 0 ? round4(1 - (clientY - r.top) / r.height) : 0.5; // y increases upward
    return { x, y };
  }

  function startOrMoveMix(by, clientX, clientY, isStart) {
    if (destroyed || !isPlayable()) return;
    if (isStart) {
      if (mixPtr !== null) return;
      mixPtr = by;
    } else if (mixPtr !== by) {
      return;
    }
    const { x, y } = coordsFromClient(clientX, clientY);
    mixPos = { x, y };
    emit({ type: 'mix', down: true, x, y });
    render();
  }

  function stopMix(by) {
    if (mixPtr === null) return;
    if (by !== undefined && mixPtr !== by) return;
    const pid = mixPtr;
    mixPtr = null;
    if (typeof pid === 'number') {
      try { if (xyWrap.hasPointerCapture?.(pid)) xyWrap.releasePointerCapture(pid); } catch (_) {}
    }
    if (!destroyed && isPlayable()) {
      emit({ type: 'mix', down: false });
    }
    render();
  }

  // --- Wire events ---
  cueBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      if (destroyed || !isPlayable()) return;
      pendingCue = idx;
      emit({ type: 'cue', pattern: idx });
      render();
    }, sig);
  });

  releaseBtn.addEventListener('click', () => {
    if (destroyed || !isPlayable()) return;
    const hadRemote = state.fill || state.mix;
    const hadLocal = fillPtr !== null || mixPtr !== null;
    clearLocalContacts(false);
    if (hadLocal || hadRemote) emit({ type: 'release' });
  }, sig);

  // Fill pointer handling: supports hold + slide-out release + independent multitouch
  const FILL_SLIDE_SLOP = 12;
  fillBtn.addEventListener('pointerdown', e => {
    if (destroyed || !isPlayable() || e.button > 0 || fillPtr !== null) return;
    e.preventDefault();
    try { fillBtn.setPointerCapture(e.pointerId); } catch (_) {}
    startFill(e.pointerId);
  }, sig);
  fillBtn.addEventListener('lostpointercapture', e => stopFill(e.pointerId), sig);
  fillBtn.addEventListener('contextmenu', e => e.preventDefault(), sig);

  // Keyboard support for Fill
  fillBtn.addEventListener('keydown', e => {
    if (e.repeat) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      startFill('key');
    }
  }, sig);
  fillBtn.addEventListener('keyup', e => {
    if (fillPtr === 'key' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      stopFill('key');
    }
  }, sig);
  fillBtn.addEventListener('blur', () => {
    if (fillPtr === 'key') stopFill('key');
  }, sig);

  // Whole mix XY pointer handling: independent pointerId, edge clamping, guaranteed release
  xyWrap.addEventListener('pointerdown', e => {
    if (destroyed || !isPlayable() || e.button > 0 || mixPtr !== null) return;
    e.preventDefault();
    try { xyWrap.setPointerCapture(e.pointerId); } catch (_) {}
    startOrMoveMix(e.pointerId, e.clientX, e.clientY, true);
  }, sig);
  xyWrap.addEventListener('lostpointercapture', e => stopMix(e.pointerId), sig);
  xyWrap.addEventListener('contextmenu', e => e.preventDefault(), sig);

  // Window-level pointer move/up/cancel guarantees single emission + slide-out/outside release
  window.addEventListener('pointermove', e => {
    if (fillPtr === e.pointerId) {
      const r = fillBtn.getBoundingClientRect();
      const out =
        e.clientX < r.left - FILL_SLIDE_SLOP ||
        e.clientX > r.right + FILL_SLIDE_SLOP ||
        e.clientY < r.top - FILL_SLIDE_SLOP ||
        e.clientY > r.bottom + FILL_SLIDE_SLOP;
      if (out) stopFill(e.pointerId);
    }
    if (mixPtr === e.pointerId) {
      startOrMoveMix(e.pointerId, e.clientX, e.clientY, false);
    }
  }, sig);
  window.addEventListener('pointerup', e => {
    if (fillPtr === e.pointerId) stopFill(e.pointerId);
    if (mixPtr === e.pointerId) stopMix(e.pointerId);
  }, sig);
  window.addEventListener('pointercancel', e => {
    if (fillPtr === e.pointerId) stopFill(e.pointerId);
    if (mixPtr === e.pointerId) stopMix(e.pointerId);
  }, sig);

  // Keyboard support for XY Shape
  xyWrap.addEventListener('keydown', e => {
    if (destroyed || !isPlayable()) return;
    const step = e.shiftKey ? 0.02 : 0.08;
    let dx = 0, dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = step;
    else if (e.key === 'ArrowDown') dy = -step;
    else if (e.key === 'Escape' && mixPtr === 'key') { e.preventDefault(); stopMix('key'); return; }
    else return;
    e.preventDefault();
    if (mixPtr === null) mixPtr = 'key';
    if (mixPtr !== 'key') return;
    mixPos = { x: round4(mixPos.x + dx), y: round4(mixPos.y + dy) };
    emit({ type: 'mix', down: true, x: mixPos.x, y: mixPos.y });
    render();
  }, sig);
  xyWrap.addEventListener('blur', () => {
    if (mixPtr === 'key') stopMix('key');
  }, sig);

  // Global backgrounding, pagehide, blur, and Escape safety
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearLocalContacts(true);
  }, sig);
  window.addEventListener('pagehide', () => clearLocalContacts(true), sig);
  window.addEventListener('blur', () => clearLocalContacts(true), sig);
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (fillPtr !== null || mixPtr !== null)) {
      e.preventDefault();
      clearLocalContacts(true);
    }
  }, sig);

  // Initial render (locked & disconnected until host calls update)
  render();

  return {
    update(nextState) {
      if (destroyed) return;
      const prevPlayable = isPlayable();
      state = normalizeState(nextState);
      pendingCue = null; // host update is authoritative
      const nowPlayable = isPlayable();
      if (!nowPlayable && (prevPlayable || fillPtr !== null || mixPtr !== null)) {
        // Never send stale events over a dead connection and never replay on reconnect
        clearLocalContacts(false);
        return;
      }
      render();
    },
    destroy() {
      if (destroyed) return;
      clearLocalContacts(true);
      destroyed = true;
      ac.abort();
      container.remove();
      releaseStyles();
    },
  };
}
