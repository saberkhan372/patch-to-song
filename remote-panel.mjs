// Patch to song · Remote controller panel (phone Groove & iPad Lead Console)
// Contract: export function mountRemote(root, send) -> { update(state), destroy() }
// Plain ES module with scoped styles. Zero coupling to engine, storage, or transport.

const STYLE_ID = 'p2s-remote-panel-styles';
const PATS = ['A', 'B', 'C', 'D'];
const DEFAULT_NOTES = ['A', 'C', 'D', 'E', 'G', 'A', 'C', 'D'];
const DEFAULT_PADS = ['Kick drum', 'Snare', 'Hi-hat', null, null, null, null, null];
const CAB_PRESETS = [
  { name: 'Brake', cut: 220, res: .42 },
  { name: 'Wash', cut: 4800, res: .78 },
];
const clamp01 = v => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const round4 = v => Math.round(clamp01(v) * 10000) / 10000;
const patIndex = v => (Number.isInteger(v) && v >= 0 && v <= 3 ? v : null);
const keyIndex = v => (Number.isInteger(v) && v >= 0 && v <= 7 ? v : null);
const fmtHz = x => {
  const hz = Math.round(40 * Math.pow(350, clamp01(x)));
  return hz >= 1000 ? (hz / 1000).toFixed(1) + ' kHz' : hz + ' Hz';
};

let styleRefCount = 0;

const CSS = `
.p2s-remote{
  --rm-bg:var(--s-field, #B6BDB8);
  --rm-plate:var(--s-plate, #F6F1E4);
  --rm-panel:var(--s-well, #C7CCC6);
  --rm-line:var(--i-rule, #635D4F);
  --rm-hair:var(--i-hair, #A69E8B);
  --rm-stock:var(--s-stock, #FBF9F3);
  --rm-ink:var(--i-full, #1A1916);
  --rm-soft:var(--i-soft, #575247);
  --rm-lip:var(--lip, #8E8673);
  --rm-screen:var(--s-gauge, #18161E);
  --rm-screen-ink:var(--screen-ink, #F7F2EB);
  --rm-screen-line:var(--screen-line, #363040);
  --rm-time:var(--time, #F4C83B);
  --rm-time-edge:var(--time-edge, #B88F14);
  --rm-mod:var(--mod, #5EB9F0);
  --rm-sound:var(--sound, #FF6E50);
  --rm-sound-edge:var(--sound-edge, #C94930);
  --rm-sound-lip:var(--sound-lip, #A6351E);
  --rm-ok:var(--ok, #2A7B52);
  --rm-danger:var(--danger, #C82838);
  --rm-well:var(--s-well, #C4BCA6);
  --rm-mod-edge:var(--mod-edge, #2A7DB3);
  --rm-screen-grid:var(--screen-grid, #3A3446);
  --rm-r-panel:12px;--rm-r-key:9px;--rm-r-screen:8px;
  box-sizing:border-box;
  width:100%;height:100%;min-height:0;
  display:flex;flex-direction:column;gap:8px;
  padding:8px;
  background:var(--rm-bg);color:var(--rm-ink);
  font:500 14px/1.3 var(--font-ui, "Familjen Grotesk", system-ui, sans-serif);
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
  border:var(--w-frame, 1.5px) solid var(--rm-line);
  border-radius:var(--rm-r-panel);
  outline:var(--w-hair, .75px) solid var(--rm-hair);outline-offset:-4px;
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
  box-shadow:0 0 0 2px color-mix(in srgb,var(--rm-ok) 28%,transparent),0 0 8px color-mix(in srgb,var(--rm-ok) 55%,transparent);
}
.p2s-remote[data-state="stopped"] .rm-led,
.p2s-remote[data-state="song"] .rm-led{
  background:var(--rm-time);
  box-shadow:0 0 0 2px color-mix(in srgb,var(--rm-time) 32%,transparent);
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
.p2s-remote .rm-peer-pill{
  flex:none;padding:2px 7px;border-radius:999px;
  background:var(--rm-ink);color:var(--rm-time);
  font-size:11px;font-weight:700;letter-spacing:.03em;white-space:nowrap;
}
.p2s-remote .rm-peer-pill[hidden]{display:none}
.p2s-remote .rm-mode{
  flex:none;display:inline-flex;padding:2px;gap:2px;
  background:var(--rm-well);border:1px solid var(--rm-line);
  border-radius:var(--rm-r-key);
}
.p2s-remote .rm-mode-btn{
  min-height:28px;padding:0 8px;border:0;border-radius:7px;
  background:transparent;color:var(--rm-soft);
  font:700 12px/1 inherit;white-space:nowrap;cursor:pointer;
}
.p2s-remote .rm-mode-btn[aria-pressed="true"]{
  background:var(--rm-ink);color:var(--rm-plate);
  box-shadow:0 1px 2px rgba(0,0,0,.22);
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
.p2s-remote .rm-hands,
.p2s-remote .rm-lead,
.p2s-remote .rm-pads-deck{
  flex:1 1 0;min-height:0;
  display:grid;
  grid-template-columns:minmax(0,1fr) minmax(0,1.12fr);
  gap:10px;
  transition:opacity .15s ease,filter .15s ease;
}
.p2s-remote .rm-lead,
.p2s-remote .rm-pads-deck{
  grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);
}
.p2s-remote .rm-hands[hidden],
.p2s-remote .rm-lead[hidden],
.p2s-remote .rm-pads-deck[hidden]{display:none}

.p2s-remote.is-offline .rm-hands,
.p2s-remote.is-offline .rm-lead,
.p2s-remote.is-offline .rm-pads-deck{
  opacity:.24;filter:grayscale(.9);pointer-events:none;
}
.p2s-remote.is-locked .rm-hands,
.p2s-remote.is-locked .rm-lead,
.p2s-remote.is-locked .rm-pads-deck{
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
  border:var(--w-frame, 1.5px) solid var(--rm-line);
  border-radius:var(--rm-r-panel);
  outline:var(--w-hair, .75px) solid var(--rm-hair);outline-offset:-4px;
  box-shadow:0 2px 0 var(--rm-lip);
}
.p2s-remote .rm-head{
  flex:0 0 auto;
  display:flex;align-items:center;justify-content:space-between;gap:6px;
}
.p2s-remote .rm-head-left{
  display:flex;align-items:center;gap:6px;min-width:0;
}
.p2s-remote .rm-title{
  margin:0;font-size:13px;font-weight:700;letter-spacing:.045em;text-transform:uppercase;white-space:nowrap;
}
.p2s-remote .rm-scale-pill{
  padding:2px 7px;border-radius:999px;
  background:var(--rm-panel);border:1px solid var(--rm-line);
  font-size:11px;font-weight:700;color:var(--rm-soft);white-space:nowrap;
}
.p2s-remote .rm-readout{
  font-size:12px;font-weight:700;color:var(--rm-soft);
  font-variant-numeric:tabular-nums;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.p2s-remote .rm-readout.is-accent{color:#8E6500}
.p2s-remote .rm-readout.is-mix{color:#1E5F8A}
.p2s-remote .rm-readout.is-synth{color:#B53E26}
.p2s-remote .rm-readout.is-fx{color:#1A7A49}
.p2s-remote .rm-readout.is-busy-txt{color:#8E6500}
.p2s-remote .rm-busy-pill{
  padding:2px 7px;border-radius:999px;
  background:#FFF7DA;border:1px solid var(--rm-time-edge);
  font-size:11px;font-weight:700;color:#6E4D00;white-space:nowrap;
}
.p2s-remote .rm-busy-pill[hidden]{display:none}

/* Left thumb: Patterns A-D + momentary Fill */
.p2s-remote .rm-cues{
  position:relative;
  flex:1 1 0;min-height:0;
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  grid-template-rows:repeat(2,minmax(0,1fr));
  gap:8px;
}
.p2s-remote .rm-cues::before{
  content:"";position:absolute;inset-inline:0;top:50%;height:8px;transform:translateY(-50%);
  border-radius:4px;pointer-events:none;
  background:linear-gradient(to bottom,#1E1A2250 0 1px,#1E1A2217 1px 7px,#1E1A2250 7px);
  box-shadow:inset 0 1px 3px #1E1A2226,0 1px 0 #ffffffa0;
}
.p2s-remote .rm-cue{
  position:relative;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
  min-height:46px;padding:4px 6px;margin:0;
  border-radius:var(--rm-r-key);
  border:1.5px solid var(--rm-line);
  background:var(--rm-stock);color:var(--rm-ink);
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
.p2s-remote .rm-cue.is-current{
  background:var(--rm-ink);color:var(--rm-plate);border-color:var(--rm-ink);
  box-shadow:0 3px 0 #0B0A0C,inset 0 1px 0 #ffffff22;
}
.p2s-remote .rm-cue.is-current .rm-cue-tag{color:var(--rm-time)}
.p2s-remote .rm-cue.is-queued{
  background:#FFF7DA;color:var(--rm-ink);
  border-style:dashed;border-color:var(--rm-time-edge);
  box-shadow:0 0 0 2px var(--rm-time),0 3px 0 var(--rm-time-edge);
  animation:p2s-rm-pulse 1.05s ease-in-out infinite;
}
.p2s-remote .rm-cue.is-queued .rm-cue-tag{
  background:var(--rm-time);color:var(--rm-ink);
  padding:1px 6px;border-radius:999px;
}
.p2s-remote .rm-cue[data-pending="true"]:not(.is-current):not(.is-queued){
  border-style:dashed;border-color:var(--rm-soft);
}
.p2s-remote .rm-cue[data-pending="true"]:not(.is-current):not(.is-queued) .rm-cue-tag{
  color:var(--rm-soft);
}

/* Momentary Fill and Cab levers */
.p2s-remote .rm-levers{
  flex:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;
}
.p2s-remote :is(.rm-fill,.rm-cab){
  flex:0 0 auto;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
  min-height:54px;padding:6px 4px;margin:0;
  border-radius:var(--rm-r-key);
  border:1.5px solid var(--rm-sound-edge);
  background:var(--rm-sound);color:var(--rm-ink);
  box-shadow:0 4px 0 var(--rm-sound-lip),inset 0 1px 0 #ffffff48;
  cursor:pointer;touch-action:none;
  font-family:inherit;
  transition:transform .06s ease,box-shadow .06s ease,background .1s ease;
}
.p2s-remote .rm-cab{
  background:var(--rm-stock);border-color:var(--rm-line);
  box-shadow:0 4px 0 var(--rm-lip);
}
.p2s-remote :is(.rm-fill,.rm-cab):disabled{cursor:not-allowed;box-shadow:none}
.p2s-remote .rm-fill-main{
  font-size:16px;font-weight:700;letter-spacing:.03em;text-transform:uppercase;line-height:1.05;
  white-space:nowrap;
}
.p2s-remote .rm-fill-sub{
  font-size:11px;font-weight:600;opacity:.86;line-height:1.1;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;
}
.p2s-remote .rm-cab .rm-fill-main{font-size:14px}
.p2s-remote .rm-cab .rm-fill-sub{font-size:10px}
.p2s-remote :is(.rm-fill,.rm-cab)[aria-pressed="true"]{
  background:var(--rm-time);color:var(--rm-ink);border-color:var(--rm-time-edge);
  transform:translateY(3px);
  box-shadow:0 1px 0 var(--rm-time-edge),0 0 0 3px color-mix(in srgb,var(--rm-time) 45%,transparent);
}
.p2s-remote :is(.rm-fill,.rm-cab).is-busy{
  background:var(--rm-well);color:var(--rm-soft);border-color:var(--rm-line);
  box-shadow:none;cursor:not-allowed;opacity:.75;
}

/* Lead Console: 8 scale keys + Latch */
.p2s-remote .rm-latch{
  flex:none;min-height:32px;padding:0 11px;
  border-radius:var(--rm-r-key);
  border:1.5px solid var(--rm-line);
  background:var(--rm-stock);color:var(--rm-ink);
  font:700 12px/1 inherit;white-space:nowrap;cursor:pointer;
  box-shadow:0 2px 0 var(--rm-lip);
}
.p2s-remote .rm-latch[aria-pressed="true"]{
  background:var(--rm-time);color:var(--rm-ink);border-color:var(--rm-time-edge);
  box-shadow:0 1px 0 var(--rm-time-edge),0 0 0 2px color-mix(in srgb,var(--rm-time) 35%,transparent);
}
.p2s-remote .rm-latch:disabled{opacity:.42;cursor:not-allowed;box-shadow:none}
.p2s-remote .rm-xy-mode{
  flex:none;min-height:24px;padding:0 8px;
  border-radius:999px;
  border:1.5px solid var(--rm-line);
  background:var(--rm-plate);color:var(--rm-soft);
  font:700 11px/1 inherit;letter-spacing:.02em;white-space:nowrap;cursor:pointer;
}
.p2s-remote .rm-xy-mode[aria-pressed="true"]{
  background:var(--rm-ink);color:var(--rm-time);border-color:var(--rm-ink);
}
.p2s-remote .rm-xy-mode:focus-visible{outline:3px solid var(--rm-ink);outline-offset:2px}

.p2s-remote .rm-keys{
  flex:1 1 0;min-height:0;
  display:grid;
  grid-template-columns:repeat(4,minmax(0,1fr));
  grid-template-rows:repeat(2,minmax(0,1fr));
  gap:8px;
  touch-action:none;
}
.p2s-remote .rm-keys.is-busy{opacity:.52}
.p2s-remote .rm-keys.is-busy .rm-key{cursor:not-allowed;box-shadow:none}
.p2s-remote .rm-key{
  position:relative;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
  min-height:56px;padding:6px;margin:0;
  border-radius:var(--rm-r-key);
  border:1.5px solid var(--rm-line);
  background:var(--rm-stock);color:var(--rm-ink);
  box-shadow:0 4px 0 var(--rm-lip),inset 0 1px 0 #fff;
  cursor:pointer;touch-action:none;
  font-family:inherit;
  transition:transform .06s ease,box-shadow .06s ease,background .1s ease,border-color .1s ease;
}
.p2s-remote .rm-key:disabled{cursor:not-allowed;box-shadow:none}
.p2s-remote .rm-key-note{
  font-size:clamp(20px,3.8cqi,32px);font-weight:700;line-height:1;letter-spacing:-.02em;
}
.p2s-remote .rm-key-deg{
  font-size:11px;font-weight:700;color:var(--rm-soft);line-height:1.1;
  text-transform:uppercase;letter-spacing:.03em;
}
.p2s-remote .rm-key.is-active{
  background:var(--rm-time);color:var(--rm-ink);border-color:var(--rm-time-edge);
  transform:translateY(3px);
  box-shadow:0 1px 0 var(--rm-time-edge),0 0 0 3px color-mix(in srgb,var(--rm-time) 45%,transparent);
}
.p2s-remote .rm-key.is-active .rm-key-deg{color:var(--rm-ink)}
.p2s-remote .rm-key.is-latched{
  background:var(--rm-ink);color:var(--rm-time);border-color:var(--rm-ink);
  transform:translateY(2px);
  box-shadow:0 2px 0 #0B0A0C,0 0 0 3px color-mix(in srgb,var(--rm-time) 45%,transparent);
}
.p2s-remote .rm-key.is-latched .rm-key-deg{color:var(--rm-plate)}

/* Pads Bank: 8 MPC-style sample/drum triggers */
.p2s-remote .rm-pad-grid{
  flex:1 1 0;min-height:0;
  display:grid;
  grid-template-columns:repeat(4,minmax(0,1fr));
  grid-template-rows:repeat(2,minmax(0,1fr));
  gap:8px;
  touch-action:none;
}
.p2s-remote .rm-pad{
  position:relative;
  display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:4px;
  min-height:56px;padding:8px;margin:0;text-align:left;
  border-radius:var(--rm-r-key);
  border:1.5px solid var(--rm-line);
  background:var(--rm-stock);color:var(--rm-ink);
  box-shadow:0 4px 0 var(--rm-lip),inset 0 1px 0 #fff;
  cursor:pointer;touch-action:none;
  font-family:inherit;
  transition:transform .05s ease,box-shadow .05s ease,background .09s ease,border-color .09s ease;
}
.p2s-remote .rm-pad:disabled{
  background:var(--rm-panel);color:var(--rm-soft);opacity:.55;
  cursor:not-allowed;box-shadow:none;
}
.p2s-remote .rm-pad-num{
  font-size:11px;font-weight:700;color:var(--rm-soft);
  font-variant-numeric:tabular-nums;line-height:1;
}
.p2s-remote .rm-pad-name{
  font-size:clamp(13px,2.2cqi,17px);font-weight:700;line-height:1.15;
  letter-spacing:-.01em;word-break:break-word;overflow:hidden;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;
}
.p2s-remote .rm-pad.is-hit{
  background:var(--rm-ok);color:#fff;border-color:var(--rm-ok);
  transform:translateY(3px);
  box-shadow:0 1px 0 var(--rm-ok),0 0 0 3px color-mix(in srgb,var(--rm-ok) 42%,transparent);
}
.p2s-remote .rm-pad.is-hit .rm-pad-num{color:#fff}

/* Shared OLED XY Shape pads (Whole Mix = blue, Synth = terracotta, Pad FX = emerald) */
.p2s-remote .rm-xy-wrap,
.p2s-remote .rm-synth-xy,
.p2s-remote .rm-padfx-xy{
  position:relative;flex:1 1 0;min-height:128px;
  border-radius:var(--rm-r-screen);
  background:
    radial-gradient(circle at var(--rm-px,50%) var(--rm-py,50%),color-mix(in srgb,var(--rm-mod) 32%,transparent),transparent 46%),
    radial-gradient(var(--rm-screen-grid) 1px,transparent 1px) center/18px 18px,
    var(--rm-screen);
  border:1.5px solid var(--rm-screen-line);
  box-shadow:inset 0 2px 14px #00000099;
  touch-action:none;cursor:crosshair;
  overflow:hidden;
  outline:none;
}
.p2s-remote .rm-synth-xy{
  background:
    radial-gradient(circle at var(--rm-px,50%) var(--rm-py,50%),color-mix(in srgb,var(--rm-sound) 36%,transparent),transparent 48%),
    radial-gradient(var(--rm-screen-grid) 1px,transparent 1px) center/18px 18px,
    var(--rm-screen);
}
.p2s-remote .rm-padfx-xy{
  background:
    radial-gradient(circle at var(--rm-px,50%) var(--rm-py,50%),color-mix(in srgb,var(--rm-ok) 36%,transparent),transparent 48%),
    radial-gradient(var(--rm-screen-grid) 1px,transparent 1px) center/18px 18px,
    var(--rm-screen);
}
.p2s-remote .rm-xy-wrap:not(.is-active),
.p2s-remote .rm-synth-xy:not(.is-active),
.p2s-remote .rm-padfx-xy:not(.is-active){
  background:
    radial-gradient(var(--rm-screen-grid) 1px,transparent 1px) center/18px 18px,
    var(--rm-screen);
}
.p2s-remote .rm-xy-wrap:focus-visible{
  box-shadow:inset 0 2px 14px #00000099,0 0 0 3px var(--rm-mod);
}
.p2s-remote .rm-synth-xy:focus-visible{
  box-shadow:inset 0 2px 14px #00000099,0 0 0 3px var(--rm-sound);
}
.p2s-remote .rm-padfx-xy:focus-visible{
  box-shadow:inset 0 2px 14px #00000099,0 0 0 3px var(--rm-ok);
}
.p2s-remote .rm-xy-wrap.is-active{
  border-color:var(--rm-mod);
  box-shadow:inset 0 2px 16px #00000088,0 0 0 2px color-mix(in srgb,var(--rm-mod) 42%,transparent);
}
.p2s-remote .rm-synth-xy.is-active{
  border-color:var(--rm-sound);
  box-shadow:inset 0 2px 16px #00000088,0 0 0 2px color-mix(in srgb,var(--rm-sound) 46%,transparent);
}
.p2s-remote .rm-padfx-xy.is-active{
  border-color:var(--rm-ok);
  box-shadow:inset 0 2px 16px #00000088,0 0 0 2px color-mix(in srgb,var(--rm-ok) 46%,transparent);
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
.p2s-remote .rm-xy-wrap.is-busy,
.p2s-remote .rm-synth-xy.is-busy,
.p2s-remote .rm-padfx-xy.is-busy{
  border-color:var(--rm-time-edge);cursor:not-allowed;opacity:.72;
}
.p2s-remote .rm-xy-wrap.is-busy .rm-xy-idle,
.p2s-remote .rm-synth-xy.is-busy .rm-xy-idle,
.p2s-remote .rm-padfx-xy.is-busy .rm-xy-idle{
  background:var(--rm-time);color:var(--rm-ink);font-weight:700;
}
.p2s-remote .rm-xy-wrap.is-active .rm-xy-idle,
.p2s-remote .rm-synth-xy.is-active .rm-xy-idle,
.p2s-remote .rm-padfx-xy.is-active .rm-xy-idle{display:none}

.p2s-remote .rm-puck{
  position:absolute;left:var(--rm-px,50%);top:var(--rm-py,50%);
  width:28px;height:28px;margin:-14px 0 0 -14px;
  border-radius:50%;pointer-events:none;
  background:var(--rm-mod);border:3px solid var(--rm-screen-ink);
  box-shadow:0 0 0 4px color-mix(in srgb,var(--rm-mod) 35%,transparent),0 2px 10px #00000099;
  opacity:0;transform:scale(.6);
  transition:opacity .08s ease,transform .08s ease;
}
.p2s-remote .rm-synth-xy .rm-puck{
  background:var(--rm-sound);
  box-shadow:0 0 0 4px color-mix(in srgb,var(--rm-sound) 38%,transparent),0 2px 10px #00000099;
}
.p2s-remote .rm-padfx-xy .rm-puck{
  background:var(--rm-ok);
  box-shadow:0 0 0 4px color-mix(in srgb,var(--rm-ok) 38%,transparent),0 2px 10px #00000099;
}
.p2s-remote .rm-xy-wrap.is-rel:not(.is-active) .rm-puck,
.p2s-remote .rm-synth-xy.is-rel:not(.is-active) .rm-puck,
.p2s-remote .rm-padfx-xy.is-rel:not(.is-active) .rm-puck{opacity:.42;transform:scale(.82)}
.p2s-remote .rm-xy-wrap.is-active .rm-puck,
.p2s-remote .rm-synth-xy.is-active .rm-puck,
.p2s-remote .rm-padfx-xy.is-active .rm-puck{opacity:1;transform:scale(1)}

.p2s-remote .rm-cross-x,.p2s-remote .rm-cross-y{
  position:absolute;pointer-events:none;opacity:0;
  background:color-mix(in srgb,var(--rm-mod) 55%,transparent);
}
.p2s-remote .rm-synth-xy .rm-cross-x,
.p2s-remote .rm-synth-xy .rm-cross-y{background:color-mix(in srgb,var(--rm-sound) 55%,transparent)}
.p2s-remote .rm-padfx-xy .rm-cross-x,
.p2s-remote .rm-padfx-xy .rm-cross-y{background:color-mix(in srgb,var(--rm-ok) 55%,transparent)}
.p2s-remote .rm-cross-x{left:var(--rm-px,50%);top:0;bottom:0;width:1.5px;margin-left:-.75px}
.p2s-remote .rm-cross-y{top:var(--rm-py,50%);left:0;right:0;height:1.5px;margin-top:-.75px}
.p2s-remote .rm-xy-wrap.is-active .rm-cross-x,
.p2s-remote .rm-xy-wrap.is-active .rm-cross-y,
.p2s-remote .rm-synth-xy.is-active .rm-cross-x,
.p2s-remote .rm-synth-xy.is-active .rm-cross-y,
.p2s-remote .rm-padfx-xy.is-active .rm-cross-x,
.p2s-remote .rm-padfx-xy.is-active .rm-cross-y{opacity:1}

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
.p2s-remote .rm-cab:focus-visible,
.p2s-remote .rm-rel:focus-visible,
.p2s-remote .rm-mode-btn:focus-visible,
.p2s-remote .rm-latch:focus-visible,
.p2s-remote .rm-key:focus-visible,
.p2s-remote .rm-pad:focus-visible{
  outline:3px solid var(--rm-ink);outline-offset:2px;
}

@keyframes p2s-rm-pulse{
  0%,100%{box-shadow:0 0 0 2px var(--rm-time),0 3px 0 var(--rm-time-edge)}
  50%{box-shadow:0 0 0 4px var(--rm-time),0 3px 0 var(--rm-time-edge)}
}
@media(prefers-reduced-motion:reduce){
  .p2s-remote .rm-cue.is-queued{animation:none}
  .p2s-remote .rm-cue,.p2s-remote .rm-fill,.p2s-remote .rm-cab,.p2s-remote .rm-key,.p2s-remote .rm-pad,.p2s-remote .rm-puck,.p2s-remote .rm-hands,.p2s-remote .rm-lead,.p2s-remote .rm-pads-deck{transition:none}
}

/* Portrait iPad & medium containers: stack XY above Keys/Pads */
@container p2srm (max-width:859px){
  .p2s-remote .rm-lead,
  .p2s-remote .rm-pads-deck{
    grid-template-columns:minmax(0,1fr);
    grid-template-rows:minmax(0,1fr) minmax(0,1.12fr);
    gap:8px;
  }
  .p2s-remote .rm-lead-synth-card,
  .p2s-remote .rm-pads-fx-card{order:1}
  .p2s-remote .rm-lead-keys-card,
  .p2s-remote .rm-pads-bank-card{order:2}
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
  .p2s-remote :is(.rm-fill,.rm-cab){min-height:48px;padding:5px 4px}
  .p2s-remote .rm-xy-wrap,.p2s-remote .rm-synth-xy,.p2s-remote .rm-padfx-xy{min-height:110px}
  .p2s-remote .rm-keys,.p2s-remote .rm-pad-grid{gap:5px}
  .p2s-remote .rm-key,.p2s-remote .rm-pad{min-height:48px;padding:4px}
  .p2s-remote .rm-key-note{font-size:18px}
  .p2s-remote .rm-hint{padding:4px 8px;font-size:11px}
}

/* Very small portrait phones (e.g. 320x568, 390x844) */
@container p2srm (max-width:450px){
  .p2s-remote .rm-bpm{display:none}
}
@container p2srm (max-width:350px){
  .p2s-remote .rm-peer-pill{display:none}
  .p2s-remote .rm-mode-btn{padding:0 5px;font-size:11px}
  .p2s-remote .rm-rel{padding:0 6px;font-size:11px}
  .p2s-remote .rm-title{font-size:13px}
  .p2s-remote .rm-readout{font-size:11px}
  .p2s-remote .rm-axis{font-size:10px;padding:1px 4px}
  .p2s-remote .rm-fill-sub{display:none}
  .p2s-remote :is(.rm-fill,.rm-cab){min-height:44px}
  .p2s-remote .rm-cue{min-height:44px}
}

/* Short landscape phones (667x375, 844x390) */
@media(max-height:430px){
  .p2s-remote{gap:5px;padding:5px 8px}
  .p2s-remote .rm-top{padding:4px 8px}
  .p2s-remote .rm-card{padding:7px 8px;gap:5px}
  .p2s-remote .rm-cues{gap:5px}
  .p2s-remote .rm-cue{min-height:40px;padding:2px 4px}
  .p2s-remote :is(.rm-fill,.rm-cab){min-height:44px;padding:4px}
  .p2s-remote .rm-fill-sub{display:none}
  .p2s-remote .rm-xy-wrap,.p2s-remote .rm-synth-xy,.p2s-remote .rm-padfx-xy{min-height:92px}
  .p2s-remote .rm-keys,.p2s-remote .rm-pad-grid{gap:5px}
  .p2s-remote .rm-key,.p2s-remote .rm-pad{min-height:44px;padding:3px}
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
  const scale = Number.isInteger(s.scale) && s.scale >= 0 && s.scale <= 4 ? s.scale : 0;
  const scaleName = typeof s.scaleName === 'string' && s.scaleName.trim() ? s.scaleName.trim() : 'Minor';
  const notes = Array.isArray(s.notes) && s.notes.length === 8 && s.notes.every(n => typeof n === 'string' && n.length)
    ? s.notes.slice()
    : DEFAULT_NOTES;
  const patchGen = Number.isSafeInteger(s.patchGen) && s.patchGen >= 0 ? s.patchGen : 0;
  const oscWave = Number.isInteger(s.oscWave) && s.oscWave >= 0 && s.oscWave <= 6 ? s.oscWave : 2;
  const synthY = typeof s.synthY === 'string' && s.synthY.trim()
    ? s.synthY.trim()
    : (oscWave === 6 ? 'FM Bite' : 'Filter Peak');
  const key = connected ? keyIndex(s.key) : null;
  const synth = connected && s.synth === true;
  const pads = Array.isArray(s.pads) && s.pads.length === 8
    ? s.pads.map(p => (typeof p === 'string' && p.trim() ? p.trim() : null))
    : DEFAULT_PADS;
  const fxName = typeof s.fxName === 'string' && s.fxName.trim() ? s.fxName.trim() : 'Sync Delay';
  const fxOn = s.fxOn !== false;
  const fxGen = Number.isSafeInteger(s.fxGen) && s.fxGen >= 0 ? s.fxGen : 0;
  const padFx = connected && s.padFx === true;
  const slot = connected && Number.isInteger(s.slot) && s.slot >= 0 ? s.slot : null;
  const peers = connected && Number.isInteger(s.peers) && s.peers >= 1 ? s.peers : 1;
  const rawBusy = connected && s.busy && typeof s.busy === 'object' ? s.busy : {};
  const busy = {
    fill: rawBusy.fill === true,
    mix: rawBusy.mix === true,
    key: rawBusy.key === true,
    synth: rawBusy.synth === true,
    padFx: rawBusy.padFx === true,
  };
  return { connected, playing, mode, bpm, current, queued, fill, mix, scale, scaleName, notes, patchGen, oscWave, synthY, key, synth, pads, fxName, fxOn, fxGen, padFx, slot, peers, busy };
}

export function mountRemote(root, send) {
  if (!root) throw new Error('mountRemote requires a root element');
  const emit = typeof send === 'function' ? send : () => {};

  ensureStyles();

  const tabletMQ = typeof matchMedia === 'function' ? matchMedia('(min-width:720px) and (min-height:520px)') : null;
  let manualMode = null; // 'groove' | 'lead' | 'pads' | null (auto)
  let state = normalizeState(null);
  const activeMode = () => manualMode ?? (tabletMQ?.matches ? (state.slot === 1 ? 'pads' : 'lead') : 'groove');

  let destroyed = false;
  let fillPtr = null; // pointerId number or 'key'
  let mixPtr = null;  // pointerId number or 'key'
  let mixCab = null;  // button owning the mix contact, or null for Whole Mix XY
  let mixPos = { x: 0.5, y: 0.5 };
  let mixAnchor = null;
  let pendingCue = null;

  // Lead Console state
  const keyPointers = new Map(); // pointerId | 'kb-<idx>' -> keyIndex 0..7
  let latch = false;
  let latchedKey = null;
  let activeKey = null;
  let synthPtr = null; // pointerId number or 'key'
  let synthPos = { x: 0.5, y: 0.35 };
  let synthAnchor = null;
  let padFxPtr = null; // pointerId number or 'key'
  let padFxPos = { x: 0.5, y: 0.65 };
  let padFxAnchor = null;
  let xyRelative = false;
  const padTimers = new Array(8).fill(0);
  let lastScale = null;
  let lastPatchGen = null;
  let lastFxGen = null;

  const ac = new AbortController();
  const sig = { signal: ac.signal };

  const isPlayable = () => state.connected && state.playing && state.mode === 'loop';

  // --- Build DOM ---
  const led = el('span', { className: 'rm-led', 'aria-hidden': 'true' });
  const statusText = el('span', { className: 'rm-st-text' });
  const statusWrap = el('div', { className: 'rm-status', role: 'status', 'aria-live': 'polite' }, led, statusText);
  const peerPill = el('span', { className: 'rm-peer-pill', hidden: '' });
  const bpmBadge = el('span', { className: 'rm-bpm' });
  const modeGrooveBtn = el('button', { type: 'button', className: 'rm-mode-btn', 'data-mode': 'groove', textContent: 'Groove', 'aria-pressed': 'true' });
  const modeLeadBtn = el('button', { type: 'button', className: 'rm-mode-btn', 'data-mode': 'lead', textContent: 'Lead', 'aria-pressed': 'false' });
  const modePadsBtn = el('button', { type: 'button', className: 'rm-mode-btn', 'data-mode': 'pads', textContent: 'Pads', 'aria-pressed': 'false' });
  const modeSeg = el('div', { className: 'rm-mode', role: 'group', 'aria-label': 'Controller mode' }, modeGrooveBtn, modeLeadBtn, modePadsBtn);
  const releaseBtn = el('button', {
    type: 'button',
    className: 'rm-rel',
    textContent: 'Release',
    title: 'Release all held gestures',
    'aria-label': 'Release all held gestures',
  });
  const topBar = el('div', { className: 'rm-top' }, statusWrap, peerPill, bpmBadge, modeSeg, releaseBtn);

  // --- Groove surface ---
  const patReadout = el('span', { className: 'rm-readout' });
  const cueBtns = PATS.map((letter, idx) => {
    const tag = el('span', { className: 'rm-cue-tag' });
    const btn = el(
      'button',
      { type: 'button', className: 'rm-cue', 'data-pattern': idx, 'aria-label': `Pattern ${letter}` },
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
    { type: 'button', className: 'rm-fill', 'data-control': 'fill', 'aria-pressed': 'false', 'aria-label': 'Hold Fill for beat 4' },
    fillMain,
    fillSub,
  );
  const cabLevers = CAB_PRESETS.map(({ name, cut, res }) => {
    const setting = `${cut} Hz · ${Math.round(res * 100)}%`;
    const btn = el('button', {
      type: 'button', className: 'rm-cab', 'data-control': name.toLowerCase(),
      'aria-pressed': 'false', 'aria-label': name, title: setting,
    }, el('span', { className: 'rm-fill-main', textContent: name }),
    el('span', { className: 'rm-fill-sub', textContent: setting }));
    return { btn, x: Math.log(cut / 60) / Math.log(200), y: (res - .08) / .82 };
  });

  const leftCard = el(
    'section',
    { className: 'rm-card rm-left', 'aria-label': 'Patterns and Fill' },
    el('div', { className: 'rm-head' }, el('h2', { className: 'rm-title', textContent: 'Patterns' }), patReadout),
    cueGrid,
    el('div', { className: 'rm-levers' }, fillBtn, ...cabLevers.map(({ btn }) => btn)),
  );

  const makeXyModeBtn = () => el('button', {
    type: 'button',
    className: 'rm-xy-mode',
    'data-control': 'xy-mode',
    'aria-pressed': 'false',
    textContent: 'Abs',
    title: 'Absolute jumps to touch; Relative drags smoothly from the current value',
  });
  const mixXyModeBtn = makeXyModeBtn();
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
    el('div', { className: 'rm-head' }, el('div', { className: 'rm-head-left' }, el('h2', { className: 'rm-title', textContent: 'Whole mix' }), mixXyModeBtn), mixReadout),
    xyWrap,
  );

  const hands = el('div', { className: 'rm-hands' }, leftCard, rightCard);

  // --- Lead Console surface (iPad default) ---
  const scalePill = el('span', { className: 'rm-scale-pill', textContent: 'Minor' });
  const leadBusyPill = el('span', { className: 'rm-busy-pill', hidden: '' });
  const latchBtn = el('button', {
    type: 'button',
    className: 'rm-latch',
    'data-control': 'latch',
    'aria-pressed': 'false',
    textContent: 'Hold note',
    title: 'Latch the last tapped note until you tap it again or release',
  });
  const keyBtns = Array.from({ length: 8 }, (_, idx) => {
    const noteEl = el('span', { className: 'rm-key-note', textContent: DEFAULT_NOTES[idx] });
    const degEl = el('span', { className: 'rm-key-deg', textContent: String(idx + 1) });
    const btn = el(
      'button',
      { type: 'button', className: 'rm-key', 'data-key': idx, 'aria-pressed': 'false', 'aria-label': `Lead note ${DEFAULT_NOTES[idx]}` },
      noteEl,
      degEl,
    );
    btn._note = noteEl;
    btn._deg = degEl;
    return btn;
  });
  const keysGrid = el('div', { className: 'rm-keys', role: 'group', 'aria-label': 'Lead scale keys' }, ...keyBtns);
  const leadKeysCard = el(
    'section',
    { className: 'rm-card rm-lead-keys-card', 'aria-label': 'Lead keys' },
    el('div', { className: 'rm-head' }, el('div', { className: 'rm-head-left' }, el('h2', { className: 'rm-title', textContent: 'Lead' }), scalePill, leadBusyPill), latchBtn),
    keysGrid,
  );

  const synthXyModeBtn = makeXyModeBtn();
  const synthReadout = el('span', { className: 'rm-readout' });
  const synthTopAx = el('span', { className: 'rm-axis rm-ax-top', textContent: 'High peak', 'aria-hidden': 'true' });
  const synthBotAx = el('span', { className: 'rm-axis rm-ax-bot', textContent: 'Low peak', 'aria-hidden': 'true' });
  const synthIdle = el('span', { className: 'rm-xy-idle', textContent: 'Sweep synth filter' });
  const synthXY = el(
    'div',
    {
      className: 'rm-synth-xy',
      'data-control': 'synth',
      role: 'application',
      tabindex: '0',
      'aria-label': 'Synth filter shape. Drag horizontally for cutoff, vertically for peak or FM bite.',
    },
    el('div', { className: 'rm-xy-grid', 'aria-hidden': 'true' }),
    el('div', { className: 'rm-cross-x', 'aria-hidden': 'true' }),
    el('div', { className: 'rm-cross-y', 'aria-hidden': 'true' }),
    el('div', { className: 'rm-puck', 'aria-hidden': 'true' }),
    synthTopAx,
    synthBotAx,
    el('span', { className: 'rm-axis rm-ax-left', textContent: 'Dark', 'aria-hidden': 'true' }),
    el('span', { className: 'rm-axis rm-ax-right', textContent: 'Bright', 'aria-hidden': 'true' }),
    synthIdle,
  );
  const leadSynthCard = el(
    'section',
    { className: 'rm-card rm-lead-synth-card', 'aria-label': 'Synth shape' },
    el('div', { className: 'rm-head' }, el('div', { className: 'rm-head-left' }, el('h2', { className: 'rm-title', textContent: 'Synth' }), synthXyModeBtn), synthReadout),
    synthXY,
  );

  const leadDeck = el('div', { className: 'rm-lead', hidden: '' }, leadKeysCard, leadSynthCard);

  // --- Pads Bank surface (8 sample/drum pads + reversible Pad FX XY) ---
  const padsCountBadge = el('span', { className: 'rm-scale-pill', textContent: '3 loaded' });
  const padBtns = Array.from({ length: 8 }, (_, idx) => {
    const numEl = el('span', { className: 'rm-pad-num', textContent: String(idx + 1) });
    const nameEl = el('span', { className: 'rm-pad-name', textContent: DEFAULT_PADS[idx] || 'Empty' });
    const btn = el(
      'button',
      { type: 'button', className: 'rm-pad', 'data-pad': idx, 'aria-label': `Pad ${idx + 1}` },
      numEl,
      nameEl,
    );
    btn._name = nameEl;
    return btn;
  });
  const padGrid = el('div', { className: 'rm-pad-grid', role: 'group', 'aria-label': 'Sample pads' }, ...padBtns);
  const padsBankCard = el(
    'section',
    { className: 'rm-card rm-pads-bank-card', 'aria-label': 'Sample pads' },
    el('div', { className: 'rm-head' }, el('div', { className: 'rm-head-left' }, el('h2', { className: 'rm-title', textContent: 'Pads' }), padsCountBadge)),
    padGrid,
  );

  const padFxPill = el('span', { className: 'rm-scale-pill', textContent: 'Sync Delay' });
  const padFxXyModeBtn = makeXyModeBtn();
  const padFxReadout = el('span', { className: 'rm-readout' });
  const padFxIdle = el('span', { className: 'rm-xy-idle', textContent: 'Sweep Pad FX' });
  const padFxXY = el(
    'div',
    {
      className: 'rm-padfx-xy',
      'data-control': 'padFx',
      role: 'application',
      tabindex: '0',
      'aria-label': 'Pad FX shape. Drag horizontally for time, vertically for wet mix.',
    },
    el('div', { className: 'rm-xy-grid', 'aria-hidden': 'true' }),
    el('div', { className: 'rm-cross-x', 'aria-hidden': 'true' }),
    el('div', { className: 'rm-cross-y', 'aria-hidden': 'true' }),
    el('div', { className: 'rm-puck', 'aria-hidden': 'true' }),
    el('span', { className: 'rm-axis rm-ax-top', textContent: 'Wet', 'aria-hidden': 'true' }),
    el('span', { className: 'rm-axis rm-ax-bot', textContent: 'Dry', 'aria-hidden': 'true' }),
    el('span', { className: 'rm-axis rm-ax-left', textContent: 'Short', 'aria-hidden': 'true' }),
    el('span', { className: 'rm-axis rm-ax-right', textContent: 'Long', 'aria-hidden': 'true' }),
    padFxIdle,
  );
  const padsFxCard = el(
    'section',
    { className: 'rm-card rm-pads-fx-card', 'aria-label': 'Pad FX shape' },
    el('div', { className: 'rm-head' }, el('div', { className: 'rm-head-left' }, el('h2', { className: 'rm-title', textContent: 'Pad FX' }), padFxPill, padFxXyModeBtn), padFxReadout),
    padFxXY,
  );

  const padsDeck = el('div', { className: 'rm-pads-deck', hidden: '' }, padsBankCard, padsFxCard);

  // Lockout veil
  const veilTitle = el('h3', { className: 'rm-veil-title' });
  const veilSub = el('p', { className: 'rm-veil-sub' });
  const veil = el('div', { className: 'rm-veil', role: 'alert' }, el('div', { className: 'rm-veil-card' }, veilTitle, veilSub));

  const stage = el('div', { className: 'rm-stage' }, hands, leadDeck, padsDeck, veil);
  const hintBar = el('p', { className: 'rm-hint', role: 'status', 'aria-live': 'polite' });

  const container = el('div', { className: 'p2s-remote', 'data-state': 'disconnected', 'data-panel-mode': activeMode() }, topBar, stage, hintBar);
  root.replaceChildren(container);

  const otherName = () => (state.slot === 0 ? 'P2' : state.slot === 1 ? 'P1' : 'Other');

  // --- Rendering ---
  function paintMixVisual() {
    const busy = isPlayable() && state.busy.mix && mixPtr === null;
    const active = !busy && (mixPtr !== null || (isPlayable() && state.mix));
    xyWrap.classList.toggle('is-busy', busy);
    xyWrap.classList.toggle('is-active', active);
    xyWrap.classList.toggle('is-rel', xyRelative);
    xyWrap.style.setProperty('--rm-px', (mixPos.x * 100).toFixed(2) + '%');
    xyWrap.style.setProperty('--rm-py', ((1 - mixPos.y) * 100).toFixed(2) + '%');
    xyIdle.textContent = busy ? `In use · ${otherName()}` : xyRelative ? 'Relative · drag smoothly' : 'Touch & sweep filter';
    if (active) {
      mixReadout.textContent = `Bright ${Math.round(mixPos.x * 100)}% · Peak ${Math.round(mixPos.y * 100)}%`;
      mixReadout.className = 'rm-readout is-mix';
    } else if (busy) {
      mixReadout.textContent = `In use · ${otherName()}`;
      mixReadout.className = 'rm-readout is-busy-txt';
    } else {
      mixReadout.textContent = isPlayable() ? 'Off · lift releases' : 'Locked';
      mixReadout.className = 'rm-readout';
    }
  }

  function paintSynthVisual() {
    const isFm = state.oscWave === 6;
    const busy = isPlayable() && state.busy.synth && synthPtr === null;
    synthTopAx.textContent = isFm ? 'Sharp FM' : 'High peak';
    synthBotAx.textContent = isFm ? 'Soft FM' : 'Low peak';
    synthIdle.textContent = busy ? `In use · ${otherName()}` : xyRelative ? 'Relative · drag smoothly' : (isFm ? 'Sweep cutoff & FM' : 'Sweep synth filter');
    const active = !busy && (synthPtr !== null || (isPlayable() && state.synth));
    synthXY.classList.toggle('is-busy', busy);
    synthXY.classList.toggle('is-active', active);
    synthXY.classList.toggle('is-rel', xyRelative);
    synthXY.style.setProperty('--rm-px', (synthPos.x * 100).toFixed(2) + '%');
    synthXY.style.setProperty('--rm-py', ((1 - synthPos.y) * 100).toFixed(2) + '%');
    if (active) {
      synthReadout.textContent = `${fmtHz(synthPos.x)} · ${state.synthY} ${Math.round(synthPos.y * 100)}%`;
      synthReadout.className = 'rm-readout is-synth';
    } else if (busy) {
      synthReadout.textContent = `In use · ${otherName()}`;
      synthReadout.className = 'rm-readout is-busy-txt';
    } else {
      synthReadout.textContent = isPlayable() ? `${state.synthY} · lift releases` : 'Locked';
      synthReadout.className = 'rm-readout';
    }
  }

  function paintPadFxVisual() {
    const busy = isPlayable() && state.busy.padFx && padFxPtr === null;
    padFxPill.textContent = state.fxName;
    const active = !busy && (padFxPtr !== null || (isPlayable() && state.padFx));
    padFxXY.classList.toggle('is-busy', busy);
    padFxXY.classList.toggle('is-active', active);
    padFxXY.classList.toggle('is-rel', xyRelative);
    padFxXY.style.setProperty('--rm-px', (padFxPos.x * 100).toFixed(2) + '%');
    padFxXY.style.setProperty('--rm-py', ((1 - padFxPos.y) * 100).toFixed(2) + '%');
    padFxIdle.textContent = busy ? `In use · ${otherName()}` : xyRelative ? 'Relative · drag smoothly' : 'Sweep Pad FX';
    if (active) {
      padFxReadout.textContent = state.fxOn
        ? `Time ${Math.round(padFxPos.x * 100)}% · Wet ${Math.round(padFxPos.y * 100)}%`
        : 'Bypassed on Mac';
      padFxReadout.className = 'rm-readout is-fx';
    } else if (busy) {
      padFxReadout.textContent = `In use · ${otherName()}`;
      padFxReadout.className = 'rm-readout is-busy-txt';
    } else {
      padFxReadout.textContent = !isPlayable() ? 'Locked' : state.fxOn ? 'Off · lift releases' : 'Bypassed on Mac';
      padFxReadout.className = 'rm-readout';
    }
  }

  function render() {
    if (destroyed) return;
    const playable = isPlayable();
    const viewMode = activeMode();
    const uiState = !state.connected ? 'disconnected' : !state.playing ? 'stopped' : state.mode !== 'loop' ? 'song' : 'ready';
    container.dataset.state = uiState;
    container.dataset.panelMode = viewMode;
    container.classList.toggle('is-offline', !state.connected);
    container.classList.toggle('is-locked', state.connected && !playable);

    hands.hidden = viewMode !== 'groove';
    leadDeck.hidden = viewMode !== 'lead';
    padsDeck.hidden = viewMode !== 'pads';
    modeGrooveBtn.setAttribute('aria-pressed', String(viewMode === 'groove'));
    modeLeadBtn.setAttribute('aria-pressed', String(viewMode === 'lead'));
    modePadsBtn.setAttribute('aria-pressed', String(viewMode === 'pads'));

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

    const showPeer = state.connected && state.peers > 1 && state.slot !== null;
    peerPill.hidden = !showPeer;
    if (showPeer) peerPill.textContent = `P${state.slot + 1}`;

    const fillBusy = playable && state.busy.fill && fillPtr === null;
    const fillActive = playable && !fillBusy && (fillPtr !== null || state.fill);
    const mixActive = playable && !state.busy.mix && (mixPtr !== null || state.mix);
    const keyBusy = playable && state.busy.key && activeKey === null;
    const leadKeyShown = playable && !keyBusy ? (activeKey ?? state.key) : null;
    const synthActive = playable && !state.busy.synth && (synthPtr !== null || state.synth);
    const padFxActive = playable && !state.busy.padFx && (padFxPtr !== null || state.padFx);
    const anyHeld = fillActive || mixActive || leadKeyShown !== null || synthActive || padFxActive;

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
      veilSub.textContent = 'Switch the Mac to Loop mode to play live from here.';
    }

    // Groove controls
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

    fillBtn.disabled = !playable || fillBusy;
    fillBtn.setAttribute('aria-disabled', String(!playable || fillBusy));
    fillBtn.classList.toggle('is-busy', fillBusy);
    fillBtn.classList.toggle('is-active', fillActive);
    fillBtn.setAttribute('aria-pressed', String(fillActive));
    fillSub.textContent = fillBusy ? `In use · ${otherName()}` : fillActive ? 'Holding beat 4 · lift to return' : 'Hold for beat 4';
    for (const { btn } of cabLevers) {
      btn.disabled = !playable || state.busy.mix || (mixPtr !== null && mixCab !== btn);
      btn.classList.toggle('is-busy', state.busy.mix);
      btn.setAttribute('aria-pressed', String(playable && mixCab === btn));
    }

    for (const b of [mixXyModeBtn, synthXyModeBtn, padFxXyModeBtn]) {
      b.setAttribute('aria-pressed', String(xyRelative));
      b.textContent = xyRelative ? 'Rel' : 'Abs';
    }
    xyWrap.setAttribute('aria-disabled', String(!playable || state.busy.mix || mixCab !== null));
    xyWrap.tabIndex = playable && viewMode === 'groove' ? 0 : -1;
    paintMixVisual();

    // Lead Console controls
    scalePill.textContent = state.scaleName;
    leadBusyPill.hidden = !keyBusy;
    if (keyBusy) leadBusyPill.textContent = `In use · ${otherName()}`;
    keysGrid.classList.toggle('is-busy', keyBusy);
    latchBtn.disabled = !playable || keyBusy;
    latchBtn.setAttribute('aria-pressed', String(latch));
    latchBtn.textContent = latch ? 'Hold · On' : 'Hold note';

    keyBtns.forEach((btn, i) => {
      const note = state.notes[i] || DEFAULT_NOTES[i];
      const isDown = playable && leadKeyShown === i;
      const isLatched = playable && latch && latchedKey === i && !keyPointers.size;
      btn.disabled = !playable || keyBusy;
      btn.setAttribute('aria-disabled', String(!playable || keyBusy));
      btn.classList.toggle('is-active', isDown && !isLatched);
      btn.classList.toggle('is-latched', isLatched);
      btn.setAttribute('aria-pressed', String(isDown));
      btn._note.textContent = note;
      btn._deg.textContent = isLatched ? 'Held' : String(i + 1);
      btn.setAttribute('aria-label', `Lead note ${note}${isLatched ? ', latched' : isDown ? ', playing' : ''}`);
    });

    synthXY.setAttribute('aria-disabled', String(!playable));
    synthXY.tabIndex = playable && viewMode === 'lead' ? 0 : -1;
    paintSynthVisual();

    // Pads Bank controls
    const loadedCount = state.pads.filter(Boolean).length;
    padsCountBadge.textContent = `${loadedCount} loaded`;
    padBtns.forEach((btn, i) => {
      const name = state.pads[i];
      const canHit = playable && !!name;
      btn.disabled = !canHit;
      btn.setAttribute('aria-disabled', String(!canHit));
      btn._name.textContent = name || 'Empty';
      btn.setAttribute('aria-label', name ? `Trigger pad ${i + 1}: ${name}` : `Pad ${i + 1}, empty`);
    });
    padFxXY.setAttribute('aria-disabled', String(!playable));
    padFxXY.tabIndex = playable && viewMode === 'pads' ? 0 : -1;
    paintPadFxVisual();

    // Short contextual hint
    if (uiState === 'disconnected') {
      hintBar.textContent = 'Disconnected. Reconnect to the Mac host to play.';
    } else if (uiState === 'stopped') {
      hintBar.textContent = 'Mac loop is stopped. Press Play on the Mac.';
    } else if (uiState === 'song') {
      hintBar.textContent = 'Remote control works in Loop mode on the Mac.';
    } else if (viewMode === 'pads') {
      if (padFxActive) {
        hintBar.textContent = state.fxOn
          ? `Sweeping ${state.fxName} time & wet. Lift to return to Mac FX.`
          : 'Pad FX is bypassed on the Mac. Enable Pad FX to hear sweeps.';
      } else {
        hintBar.textContent = 'Tap pads with both hands to trigger samples, or sweep Pad FX.';
      }
    } else if (viewMode === 'lead') {
      if (leadKeyShown !== null && synthActive) {
        hintBar.textContent = `Playing ${state.notes[leadKeyShown]} + shaping ${state.synthY}. Lift to release.`;
      } else if (latchedKey !== null && !keyPointers.size) {
        hintBar.textContent = `Holding ${state.notes[latchedKey]}. Tap again, toggle Hold, or press Release.`;
      } else if (leadKeyShown !== null) {
        hintBar.textContent = `Playing ${state.notes[leadKeyShown]}. Slide across keys or sweep Synth.`;
      } else if (synthActive) {
        hintBar.textContent = `Shaping Synth cutoff & ${state.synthY}. Lift to return to Mac patch.`;
      } else {
        hintBar.textContent = `Play ${state.scaleName} keys, slide to glide, or sweep Synth with the other hand.`;
      }
    } else if (mixCab) {
      hintBar.textContent = `Holding ${mixCab.getAttribute('aria-label')}. Lift to release.`;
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
  function setActiveKey(next) {
    if (next === activeKey) return;
    const prev = activeKey;
    activeKey = next;
    if (!destroyed && isPlayable()) {
      if (next !== null) emit({ type: 'key', i: next, down: true });
      else if (prev !== null) emit({ type: 'key', i: prev, down: false });
    }
  }

  function clearLocalContacts(sendRelease) {
    const hadCab = mixCab !== null;
    const hadHeld = fillPtr !== null || (!hadCab && mixPtr !== null) || activeKey !== null || synthPtr !== null || latchedKey !== null || padFxPtr !== null;
    if (typeof fillPtr === 'number') {
      try { if (fillBtn.hasPointerCapture?.(fillPtr)) fillBtn.releasePointerCapture(fillPtr); } catch (_) {}
    }
    clearMixContact();
    if (typeof synthPtr === 'number') {
      try { if (synthXY.hasPointerCapture?.(synthPtr)) synthXY.releasePointerCapture(synthPtr); } catch (_) {}
    }
    if (typeof padFxPtr === 'number') {
      try { if (padFxXY.hasPointerCapture?.(padFxPtr)) padFxXY.releasePointerCapture(padFxPtr); } catch (_) {}
    }
    fillPtr = null;
    synthPtr = null;
    synthAnchor = null;
    padFxPtr = null;
    padFxAnchor = null;
    keyPointers.clear();
    latchedKey = null;
    activeKey = null;
    pendingCue = null;
    for (let i = 0; i < 8; i++) {
      if (padTimers[i]) { clearTimeout(padTimers[i]); padTimers[i] = 0; }
      padBtns[i].classList.remove('is-hit');
    }
    if (sendRelease) {
      if (hadCab) emit({ type: 'mix', down: false });
      if (hadHeld && isPlayable()) emit({ type: 'release' });
    }
    render();
  }

  function startFill(by) {
    if (destroyed || !isPlayable() || fillPtr !== null || state.busy.fill) return;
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
    if (!destroyed && isPlayable()) emit({ type: 'fill', down: false });
    render();
  }

  function coordsIn(elBox, clientX, clientY) {
    const r = elBox.getBoundingClientRect();
    const x = r.width > 0 ? round4((clientX - r.left) / r.width) : 0.5;
    const y = r.height > 0 ? round4(1 - (clientY - r.top) / r.height) : 0.5;
    return { x, y };
  }

  function coordsFor(elBox, clientX, clientY, anchor) {
    if (!xyRelative || !anchor) return coordsIn(elBox, clientX, clientY);
    const r = elBox.getBoundingClientRect();
    const dx = r.width > 0 ? (clientX - anchor.clientX) / r.width : 0;
    const dy = r.height > 0 ? -(clientY - anchor.clientY) / r.height : 0;
    return { x: round4(anchor.x0 + dx), y: round4(anchor.y0 + dy) };
  }

  function startOrMoveMix(by, clientX, clientY, isStart) {
    if (destroyed || !isPlayable()) return;
    if (isStart) {
      if (mixPtr !== null || state.busy.mix) return;
      mixPtr = by;
      mixAnchor = xyRelative ? { clientX, clientY, x0: mixPos.x, y0: mixPos.y } : null;
    } else if (mixCab || mixPtr !== by) return;
    const { x, y } = coordsFor(xyWrap, clientX, clientY, mixAnchor);
    mixPos = { x, y };
    emit({ type: 'mix', down: true, x, y });
    render();
  }

  function clearMixContact() {
    const pid = mixPtr;
    const control = mixCab ?? xyWrap;
    mixPtr = null;
    mixCab = null;
    mixAnchor = null;
    if (typeof pid === 'number') {
      try { if (control.hasPointerCapture?.(pid)) control.releasePointerCapture(pid); } catch (_) {}
    }
  }

  function stopMix(by) {
    if (mixPtr === null || mixPtr !== by) return;
    clearMixContact();
    if (!destroyed && isPlayable()) emit({ type: 'mix', down: false });
    render();
  }

  function startOrMoveSynth(by, clientX, clientY, isStart) {
    if (destroyed || !isPlayable()) return;
    if (isStart) {
      if (synthPtr !== null || state.busy.synth) return;
      synthPtr = by;
      synthAnchor = xyRelative ? { clientX, clientY, x0: synthPos.x, y0: synthPos.y } : null;
    } else if (synthPtr !== by) return;
    const { x, y } = coordsFor(synthXY, clientX, clientY, synthAnchor);
    synthPos = { x, y };
    emit({ type: 'synth', down: true, x, y, gen: state.patchGen });
    render();
  }

  function stopSynth(by) {
    if (synthPtr === null) return;
    if (by !== undefined && synthPtr !== by) return;
    const pid = synthPtr;
    synthPtr = null;
    synthAnchor = null;
    if (typeof pid === 'number') {
      try { if (synthXY.hasPointerCapture?.(pid)) synthXY.releasePointerCapture(pid); } catch (_) {}
    }
    if (!destroyed && isPlayable()) emit({ type: 'synth', down: false });
    render();
  }

  function triggerPad(idx) {
    if (destroyed || !isPlayable() || !state.pads[idx]) return;
    emit({ type: 'pad', i: idx });
    const btn = padBtns[idx];
    btn.classList.add('is-hit');
    if (padTimers[idx]) clearTimeout(padTimers[idx]);
    padTimers[idx] = setTimeout(() => {
      padTimers[idx] = 0;
      btn.classList.remove('is-hit');
    }, 140);
  }

  function startOrMovePadFx(by, clientX, clientY, isStart) {
    if (destroyed || !isPlayable()) return;
    if (isStart) {
      if (padFxPtr !== null || state.busy.padFx) return;
      padFxPtr = by;
      padFxAnchor = xyRelative ? { clientX, clientY, x0: padFxPos.x, y0: padFxPos.y } : null;
    } else if (padFxPtr !== by) return;
    const { x, y } = coordsFor(padFxXY, clientX, clientY, padFxAnchor);
    padFxPos = { x, y };
    emit({ type: 'padFx', down: true, x, y, gen: state.fxGen });
    render();
  }

  function stopPadFx(by) {
    if (padFxPtr === null) return;
    if (by !== undefined && padFxPtr !== by) return;
    const pid = padFxPtr;
    padFxPtr = null;
    padFxAnchor = null;
    if (typeof pid === 'number') {
      try { if (padFxXY.hasPointerCapture?.(pid)) padFxXY.releasePointerCapture(pid); } catch (_) {}
    }
    if (!destroyed && isPlayable()) emit({ type: 'padFx', down: false });
    render();
  }

  function pressLeadKey(pid, idx) {
    if (destroyed || !isPlayable() || (state.busy.key && activeKey === null)) return;
    // If tapping the currently latched key with no other fingers down, unlatch cleanly
    if (latch && latchedKey === idx && keyPointers.size === 0 && !keyPointers.has(pid)) {
      latchedKey = null;
      setActiveKey(null);
      render();
      return;
    }
    keyPointers.set(pid, idx);
    if (latch) latchedKey = idx;
    setActiveKey(idx);
    render();
  }

  function liftLeadKey(pid, cancel) {
    if (!keyPointers.has(pid)) return;
    const idx = keyPointers.get(pid);
    keyPointers.delete(pid);
    if (cancel && latchedKey === idx) latchedKey = null;
    const next = [...keyPointers.values()].at(-1) ?? latchedKey ?? null;
    setActiveKey(next);
    render();
  }

  function switchPanelMode(nextMode) {
    if (destroyed || activeMode() === nextMode) return;
    manualMode = nextMode;
    const hadHeld = fillPtr !== null || mixPtr !== null || activeKey !== null || synthPtr !== null || latchedKey !== null || padFxPtr !== null;
    if (hadHeld) clearLocalContacts(true);
    else render();
  }

  // --- Wire events ---
  for (const b of [mixXyModeBtn, synthXyModeBtn, padFxXyModeBtn]) {
    b.addEventListener('click', () => {
      if (destroyed || mixPtr !== null || synthPtr !== null || padFxPtr !== null) return;
      xyRelative = !xyRelative;
      mixAnchor = synthAnchor = padFxAnchor = null;
      render();
    }, sig);
  }
  modeGrooveBtn.addEventListener('click', () => switchPanelMode('groove'), sig);
  modeLeadBtn.addEventListener('click', () => switchPanelMode('lead'), sig);
  modePadsBtn.addEventListener('click', () => switchPanelMode('pads'), sig);

  tabletMQ?.addEventListener('change', () => {
    if (manualMode !== null) return;
    const hadHeld = fillPtr !== null || mixPtr !== null || activeKey !== null || synthPtr !== null || latchedKey !== null || padFxPtr !== null;
    if (hadHeld) clearLocalContacts(true);
    else render();
  }, sig);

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
    const hadRemote = state.fill || state.mix || state.key !== null || state.synth || state.padFx;
    const hadLocal = fillPtr !== null || mixPtr !== null || activeKey !== null || synthPtr !== null || latchedKey !== null || padFxPtr !== null;
    clearLocalContacts(false);
    if (hadLocal || hadRemote) emit({ type: 'release' });
  }, sig);

  latchBtn.addEventListener('click', () => {
    if (destroyed || !isPlayable()) return;
    latch = !latch;
    if (latch) {
      latchedKey = activeKey;
    } else {
      latchedKey = null;
      const next = [...keyPointers.values()].at(-1) ?? null;
      setActiveKey(next);
    }
    render();
  }, sig);

  // Fill pointer & keyboard
  const FILL_SLIDE_SLOP = 12;
  fillBtn.addEventListener('pointerdown', e => {
    if (destroyed || !isPlayable() || e.button > 0 || fillPtr !== null) return;
    e.preventDefault();
    try { fillBtn.setPointerCapture(e.pointerId); } catch (_) {}
    startFill(e.pointerId);
  }, sig);
  fillBtn.addEventListener('lostpointercapture', e => stopFill(e.pointerId), sig);
  fillBtn.addEventListener('contextmenu', e => e.preventDefault(), sig);
  fillBtn.addEventListener('keydown', e => {
    if (e.repeat) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startFill('key'); }
  }, sig);
  fillBtn.addEventListener('keyup', e => {
    if (fillPtr === 'key' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); stopFill('key'); }
  }, sig);
  fillBtn.addEventListener('blur', () => { if (fillPtr === 'key') stopFill('key'); }, sig);

  for (const { btn, x, y } of cabLevers) {
    function engage(by) {
      if (destroyed || !isPlayable() || activeMode() !== 'groove' || mixPtr !== null || state.busy.mix) return;
      mixPtr = by;
      mixCab = btn;
      mixPos = { x, y };
      if (typeof by === 'number') {
        try { btn.setPointerCapture(by); } catch (_) {}
      }
      emit({ type: 'mix', down: true, x, y });
      render();
    }
    btn.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      engage(e.pointerId);
    }, sig);
    btn.addEventListener('lostpointercapture', e => { if (mixCab === btn) stopMix(e.pointerId); }, sig);
    btn.addEventListener('contextmenu', e => e.preventDefault(), sig);
    const holdKey = e => e.key === 'Enter' || e.key === ' ';
    btn.addEventListener('keydown', e => {
      if (!holdKey(e)) return;
      e.preventDefault();
      if (!e.repeat) engage(e.key);
    }, sig);
    btn.addEventListener('keyup', e => {
      if (mixCab === btn && holdKey(e)) { e.preventDefault(); stopMix(e.key); }
    }, sig);
    btn.addEventListener('blur', () => { if (mixCab === btn) stopMix(mixPtr); }, sig);
  }

  // Whole mix XY pointer & keyboard
  xyWrap.addEventListener('pointerdown', e => {
    if (destroyed || !isPlayable() || e.button > 0 || mixPtr !== null || state.busy.mix) return;
    e.preventDefault();
    try { xyWrap.setPointerCapture(e.pointerId); } catch (_) {}
    startOrMoveMix(e.pointerId, e.clientX, e.clientY, true);
  }, sig);
  xyWrap.addEventListener('lostpointercapture', e => stopMix(e.pointerId), sig);
  xyWrap.addEventListener('contextmenu', e => e.preventDefault(), sig);
  xyWrap.addEventListener('keydown', e => {
    if (destroyed || !isPlayable() || mixCab) return;
    const step = e.shiftKey ? 0.02 : 0.08;
    let dx = 0, dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = step;
    else if (e.key === 'ArrowDown') dy = -step;
    else if (e.key === 'Escape' && mixPtr === 'key') { e.preventDefault(); stopMix('key'); return; }
    else return;
    e.preventDefault();
    if (mixPtr === null) { if (state.busy.mix) return; mixPtr = 'key'; }
    if (mixPtr !== 'key') return;
    mixPos = { x: round4(mixPos.x + dx), y: round4(mixPos.y + dy) };
    emit({ type: 'mix', down: true, x: mixPos.x, y: mixPos.y });
    render();
  }, sig);
  xyWrap.addEventListener('blur', () => { if (mixPtr === 'key') stopMix('key'); }, sig);

  // Lead keys pointer (supports slide glissando & multi-touch) + keyboard
  keyBtns.forEach((btn, idx) => {
    btn.addEventListener('pointerdown', e => {
      if (destroyed || !isPlayable() || e.button > 0) return;
      e.preventDefault();
      pressLeadKey(e.pointerId, idx);
    }, sig);
    btn.addEventListener('contextmenu', e => e.preventDefault(), sig);
    btn.addEventListener('keydown', e => {
      if (e.repeat) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pressLeadKey('kb-' + idx, idx); }
    }, sig);
    btn.addEventListener('keyup', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); liftLeadKey('kb-' + idx, false); }
    }, sig);
    btn.addEventListener('blur', () => liftLeadKey('kb-' + idx, false), sig);
  });

  // Lead Synth XY pointer & keyboard
  synthXY.addEventListener('pointerdown', e => {
    if (destroyed || !isPlayable() || e.button > 0 || synthPtr !== null || state.busy.synth) return;
    e.preventDefault();
    try { synthXY.setPointerCapture(e.pointerId); } catch (_) {}
    startOrMoveSynth(e.pointerId, e.clientX, e.clientY, true);
  }, sig);
  synthXY.addEventListener('lostpointercapture', e => stopSynth(e.pointerId), sig);
  synthXY.addEventListener('contextmenu', e => e.preventDefault(), sig);
  synthXY.addEventListener('keydown', e => {
    if (destroyed || !isPlayable()) return;
    const step = e.shiftKey ? 0.02 : 0.08;
    let dx = 0, dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = step;
    else if (e.key === 'ArrowDown') dy = -step;
    else if (e.key === 'Escape' && synthPtr === 'key') { e.preventDefault(); stopSynth('key'); return; }
    else return;
    e.preventDefault();
    if (synthPtr === null) { if (state.busy.synth) return; synthPtr = 'key'; }
    if (synthPtr !== 'key') return;
    synthPos = { x: round4(synthPos.x + dx), y: round4(synthPos.y + dy) };
    emit({ type: 'synth', down: true, x: synthPos.x, y: synthPos.y, gen: state.patchGen });
    render();
  }, sig);
  synthXY.addEventListener('blur', () => { if (synthPtr === 'key') stopSynth('key'); }, sig);

  // Sample Pads pointer & keyboard (independent multi-touch one-shot triggers)
  padBtns.forEach((btn, idx) => {
    btn.addEventListener('pointerdown', e => {
      if (destroyed || !isPlayable() || e.button > 0 || !state.pads[idx]) return;
      e.preventDefault();
      triggerPad(idx);
    }, sig);
    btn.addEventListener('contextmenu', e => e.preventDefault(), sig);
    btn.addEventListener('keydown', e => {
      if (e.repeat) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); triggerPad(idx); }
    }, sig);
  });

  // Pad FX XY pointer & keyboard
  padFxXY.addEventListener('pointerdown', e => {
    if (destroyed || !isPlayable() || e.button > 0 || padFxPtr !== null || state.busy.padFx) return;
    e.preventDefault();
    try { padFxXY.setPointerCapture(e.pointerId); } catch (_) {}
    startOrMovePadFx(e.pointerId, e.clientX, e.clientY, true);
  }, sig);
  padFxXY.addEventListener('lostpointercapture', e => stopPadFx(e.pointerId), sig);
  padFxXY.addEventListener('contextmenu', e => e.preventDefault(), sig);
  padFxXY.addEventListener('keydown', e => {
    if (destroyed || !isPlayable()) return;
    const step = e.shiftKey ? 0.02 : 0.08;
    let dx = 0, dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = step;
    else if (e.key === 'ArrowDown') dy = -step;
    else if (e.key === 'Escape' && padFxPtr === 'key') { e.preventDefault(); stopPadFx('key'); return; }
    else return;
    e.preventDefault();
    if (padFxPtr === null) { if (state.busy.padFx) return; padFxPtr = 'key'; }
    if (padFxPtr !== 'key') return;
    padFxPos = { x: round4(padFxPos.x + dx), y: round4(padFxPos.y + dy) };
    emit({ type: 'padFx', down: true, x: padFxPos.x, y: padFxPos.y, gen: state.fxGen });
    render();
  }, sig);
  padFxXY.addEventListener('blur', () => { if (padFxPtr === 'key') stopPadFx('key'); }, sig);

  // Window-level pointer move/up/cancel guarantees clean release & slide across keys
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
    if (mixPtr === e.pointerId) startOrMoveMix(e.pointerId, e.clientX, e.clientY, false);
    if (synthPtr === e.pointerId) startOrMoveSynth(e.pointerId, e.clientX, e.clientY, false);
    if (padFxPtr === e.pointerId) startOrMovePadFx(e.pointerId, e.clientX, e.clientY, false);
    if (keyPointers.has(e.pointerId)) {
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.rm-key');
      if (over && keysGrid.contains(over)) {
        const nextIdx = Number(over.dataset.key);
        if (Number.isInteger(nextIdx) && keyPointers.get(e.pointerId) !== nextIdx) {
          keyPointers.set(e.pointerId, nextIdx);
          if (latch) latchedKey = nextIdx;
          setActiveKey(nextIdx);
          render();
        }
      }
    }
  }, sig);
  window.addEventListener('pointerup', e => {
    if (fillPtr === e.pointerId) stopFill(e.pointerId);
    if (mixPtr === e.pointerId) stopMix(e.pointerId);
    if (synthPtr === e.pointerId) stopSynth(e.pointerId);
    if (padFxPtr === e.pointerId) stopPadFx(e.pointerId);
    if (keyPointers.has(e.pointerId)) liftLeadKey(e.pointerId, false);
  }, sig);
  window.addEventListener('pointercancel', e => {
    if (fillPtr === e.pointerId) stopFill(e.pointerId);
    if (mixPtr === e.pointerId) stopMix(e.pointerId);
    if (synthPtr === e.pointerId) stopSynth(e.pointerId);
    if (padFxPtr === e.pointerId) stopPadFx(e.pointerId);
    if (keyPointers.has(e.pointerId)) liftLeadKey(e.pointerId, true);
  }, sig);

  // Global backgrounding, pagehide, blur, and Escape safety
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearLocalContacts(true);
  }, sig);
  window.addEventListener('pagehide', () => clearLocalContacts(true), sig);
  window.addEventListener('blur', () => clearLocalContacts(true), sig);
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (fillPtr !== null || mixPtr !== null || activeKey !== null || synthPtr !== null || latchedKey !== null || padFxPtr !== null)) {
      e.preventDefault();
      clearLocalContacts(true);
    }
  }, sig);

  render();

  return {
    update(nextState) {
      if (destroyed) return;
      const prevPlayable = isPlayable();
      state = normalizeState(nextState);
      pendingCue = null;
      const nowPlayable = isPlayable();
      if (!nowPlayable && (prevPlayable || fillPtr !== null || mixPtr !== null || activeKey !== null || synthPtr !== null || latchedKey !== null || padFxPtr !== null)) {
        lastScale = state.scale;
        lastPatchGen = state.patchGen;
        lastFxGen = state.fxGen;
        clearLocalContacts(mixCab !== null);
        return;
      }
      if (lastScale !== null && state.scale !== lastScale) {
        keyPointers.clear();
        latchedKey = null;
        activeKey = null;
      }
      if (lastPatchGen !== null && state.patchGen !== lastPatchGen && synthPtr !== null) {
        const pid = synthPtr;
        synthPtr = null;
        synthAnchor = null;
        if (typeof pid === 'number') {
          try { if (synthXY.hasPointerCapture?.(pid)) synthXY.releasePointerCapture(pid); } catch (_) {}
        }
      }
      if (lastFxGen !== null && state.fxGen !== lastFxGen && padFxPtr !== null) {
        const pid = padFxPtr;
        padFxPtr = null;
        padFxAnchor = null;
        if (typeof pid === 'number') {
          try { if (padFxXY.hasPointerCapture?.(pid)) padFxXY.releasePointerCapture(pid); } catch (_) {}
        }
      }
      if (state.busy.mix && mixPtr !== null) {
        if (mixCab) stopMix(mixPtr);
        else clearMixContact();
      }
      if (state.busy.synth && synthPtr !== null) {
        const pid = synthPtr; synthPtr = null; synthAnchor = null;
        if (typeof pid === 'number') try { if (synthXY.hasPointerCapture?.(pid)) synthXY.releasePointerCapture(pid); } catch (_) {}
      }
      if (state.busy.padFx && padFxPtr !== null) {
        const pid = padFxPtr; padFxPtr = null; padFxAnchor = null;
        if (typeof pid === 'number') try { if (padFxXY.hasPointerCapture?.(pid)) padFxXY.releasePointerCapture(pid); } catch (_) {}
      }
      lastScale = state.scale;
      lastPatchGen = state.patchGen;
      lastFxGen = state.fxGen;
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
