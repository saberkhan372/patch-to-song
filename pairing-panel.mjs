// Patch to song · Remote pairing & recovery panel (Mac host + phone/iPad)
// Contract: export function mountPairing(root, { role, onAction }) -> { update(state), destroy() }
// Plain ES module with scoped styles. Zero coupling to transport, crypto, storage, or engine.

const STYLE_ID = 'p2s-pairing-panel-styles';
const PHASES = new Set(['idle', 'opening', 'invite', 'confirm', 'connected', 'expired', 'disconnected', 'error']);
const ACTIONS = new Set(['start', 'approve', 'cancel', 'disconnect', 'retry']);

let styleRefCount = 0;

const CSS = `
.p2s-pair{
  --pp-bg:var(--s-field, #D8D1BF);
  --pp-plate:var(--s-plate, #F4F0E5);
  --pp-panel:var(--s-bench, #B9B09B);
  --pp-line:var(--i-rule, #635D4F);
  --pp-hair:var(--i-hair, #A69E8B);
  --pp-stock:var(--s-stock, #FBF9F3);
  --pp-ink:var(--i-full, #1A1916);
  --pp-soft:var(--i-soft, #575247);
  --pp-lip:var(--lip, #8E8673);
  --pp-screen:var(--s-gauge, #18161E);
  --pp-screen-ink:var(--screen-ink, #F7F2EB);
  --pp-screen-line:var(--screen-line, #363040);
  --pp-time:var(--time, #F4C83B);
  --pp-time-edge:var(--time-edge, #B88F14);
  --pp-mod:var(--mod, #5EB9F0);
  --pp-sound:var(--sound, #FF6E50);
  --pp-sound-edge:var(--sound-edge, #C94930);
  --pp-sound-lip:var(--sound-lip, #A6351E);
  --pp-ok:var(--ok, #2A7B52);
  --pp-danger:var(--danger, #C82838);
  --pp-danger-edge:var(--danger-edge, #931B27);
  --pp-r-panel:12px;--pp-r-key:9px;--pp-r-screen:8px;
  box-sizing:border-box;
  width:100%;max-width:100%;
  color:var(--pp-ink);
  font:500 14px/1.4 var(--font-ui, "Familjen Grotesk", system-ui, sans-serif);
  -webkit-tap-highlight-color:transparent;
  container-type:inline-size;
  container-name:p2spair;
}
.p2s-pair[hidden]{display:none!important}
.p2s-pair *,.p2s-pair *::before,.p2s-pair *::after{box-sizing:border-box;min-width:0}

/* Phone full-screen container vs Host card/compact bar */
.p2s-pair[data-role="phone"]{
  min-height:100%;height:100%;
  display:flex;align-items:center;justify-content:center;
  padding:12px;background:var(--pp-bg);overflow:auto;
}
.p2s-pair[data-role="host"]{
  display:flex;flex-direction:column;
}

.p2s-pair .pp-card{
  width:100%;max-width:440px;margin:0 auto;
  display:flex;flex-direction:column;gap:12px;
  padding:16px;
  background:var(--pp-plate);
  border:var(--w-frame, 1.5px) solid var(--pp-line);
  border-radius:var(--pp-r-panel);
  box-shadow:inset 0 0 0 var(--w-hair, .75px) var(--pp-hair),0 3px 0 var(--pp-lip),0 10px 28px rgba(30,26,34,.10);
  overflow-wrap:anywhere;
}
.p2s-pair[data-role="host"] .pp-card{
  max-width:420px;margin:0;
}

/* Host connected compact strip: keeps Disconnect visible without covering Play */
.p2s-pair[data-role="host"][data-phase="connected"] .pp-card{
  max-width:none;width:100%;
  flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:space-between;
  gap:8px 12px;padding:7px 12px;
  background:var(--pp-panel);
  box-shadow:0 2px 0 var(--pp-lip);
}
.p2s-pair[data-role="host"][data-phase="connected"] .pp-head{
  flex:1 1 auto;margin:0;
}
.p2s-pair[data-role="host"][data-phase="connected"] .pp-title{
  font-size:14px;
}
.p2s-pair[data-role="host"][data-phase="connected"] .pp-actions{
  flex:0 0 auto;width:auto;
}
.p2s-pair[data-role="host"][data-phase="connected"] .pp-btn{
  flex:0 0 auto;min-height:36px;padding:0 12px;font-size:13px;
}

/* Header + status pill */
.p2s-pair .pp-head{
  display:flex;align-items:center;gap:8px;flex-wrap:wrap;
}
.p2s-pair .pp-led{
  width:10px;height:10px;border-radius:50%;flex:none;
  background:var(--pp-soft);
}
.p2s-pair[data-phase="opening"] .pp-led,
.p2s-pair[data-phase="invite"] .pp-led,
.p2s-pair[data-phase="confirm"] .pp-led{
  background:var(--pp-time);
  box-shadow:0 0 0 3px rgba(244,200,59,.35);
}
.p2s-pair[data-phase="connected"] .pp-led{
  background:var(--pp-ok);
  box-shadow:0 0 0 3px rgba(47,179,109,.28),0 0 8px rgba(47,179,109,.5);
}
.p2s-pair[data-phase="expired"] .pp-led,
.p2s-pair[data-phase="disconnected"] .pp-led,
.p2s-pair[data-phase="error"] .pp-led{
  background:var(--pp-danger);
  box-shadow:0 0 0 3px rgba(220,56,72,.24);
}

.p2s-pair .pp-title{
  margin:0;font-size:17px;font-weight:700;letter-spacing:-.02em;line-height:1.2;
  flex:1 1 auto;outline:none;
}
.p2s-pair .pp-badge{
  flex:none;padding:2px 8px;border-radius:999px;
  font-size:11px;font-weight:700;letter-spacing:.03em;text-transform:uppercase;
  background:var(--pp-panel);color:var(--pp-soft);border:1px solid var(--pp-line);
  white-space:nowrap;
}
.p2s-pair[data-phase="confirm"] .pp-badge{
  background:#FFF7DA;color:#7A5600;border-color:var(--pp-time-edge);
}
.p2s-pair[data-phase="connected"] .pp-badge{
  background:#E2F7EC;color:#14643A;border-color:#8AD8AF;
}
.p2s-pair[data-phase="expired"] .pp-badge,
.p2s-pair[data-phase="disconnected"] .pp-badge,
.p2s-pair[data-phase="error"] .pp-badge{
  background:#FDE9EB;color:#991B28;border-color:#EDA9B0;
}

.p2s-pair .pp-body{
  margin:0;color:var(--pp-ink);font-size:14px;line-height:1.45;
}
.p2s-pair .pp-sub{
  margin:0;color:var(--pp-soft);font-size:13px;line-height:1.4;
}

/* Safety callout (trusted private Wi-Fi / unencrypted / fresh scan) */
.p2s-pair .pp-note{
  padding:9px 11px;border-radius:var(--pp-r-key);
  background:#FBF7E8;border:1px solid var(--pp-time-edge);
  color:#4B3906;font-size:12.5px;line-height:1.4;font-weight:600;
}
.p2s-pair .pp-note.is-danger{
  background:#FDF0F1;border-color:#E59DA5;color:#7A1923;
}
.p2s-pair .pp-note[hidden],
.p2s-pair .pp-body[hidden],
.p2s-pair .pp-sub[hidden],
.p2s-pair .pp-qr-box[hidden],
.p2s-pair .pp-code-box[hidden],
.p2s-pair .pp-timer[hidden]{display:none}

/* QR stage with guaranteed 4-module white quiet zone */
.p2s-pair .pp-qr-box{
  display:flex;flex-direction:column;align-items:center;gap:8px;
  padding:10px;
  background:#FFFFFF;
  border:var(--w-frame, 1.5px) solid var(--pp-line);
  border-radius:var(--pp-r-panel);
}
.p2s-pair .pp-qr{
  display:block;
  width:min(248px,100%);height:auto;
  max-height:min(248px,42dvh);
  aspect-ratio:1/1;
  image-rendering:pixelated;
  image-rendering:crisp-edges;
  background:#FFFFFF;
}

/* Countdown bar */
.p2s-pair .pp-timer{
  display:flex;flex-direction:column;gap:4px;
}
.p2s-pair .pp-timer-row{
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  font-size:12.5px;font-weight:700;color:var(--pp-soft);
  font-variant-numeric:tabular-nums;
}
.p2s-pair .pp-timer-track{
  height:6px;border-radius:999px;background:var(--pp-panel);overflow:hidden;
}
.p2s-pair .pp-timer-fill{
  height:100%;background:var(--pp-time);border-radius:999px;
  transition:width .25s linear;
}

/* Six-digit matching code OLED panel */
.p2s-pair .pp-code-box{
  display:flex;flex-direction:column;align-items:center;gap:5px;
  padding:14px 12px;
  background:var(--pp-screen);color:var(--pp-screen-ink);
  border:1.5px solid var(--pp-screen-line);
  border-radius:var(--pp-r-panel);
  box-shadow:inset 0 2px 12px #00000080;
  text-align:center;
}
.p2s-pair .pp-code-lbl{
  font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;
  color:#BFB6CC;
}
.p2s-pair .pp-code{
  font:700 clamp(28px,9cqi,42px)/1.1 ui-monospace,SFMono-Regular,Menlo,monospace;
  letter-spacing:.12em;font-variant-numeric:tabular-nums;
  color:var(--pp-time);
  white-space:nowrap;
}
.p2s-pair .pp-code-wait{
  font-size:12px;font-weight:600;color:#D6CEE0;
}

/* Action buttons */
.p2s-pair .pp-actions{
  display:flex;flex-wrap:wrap;gap:8px;
}
.p2s-pair .pp-btn{
  flex:1 1 132px;
  display:inline-flex;align-items:center;justify-content:center;gap:6px;
  min-height:44px;padding:8px 14px;margin:0;
  border-radius:var(--pp-r-key);
  border:1.5px solid var(--pp-line);
  background:var(--pp-stock);color:var(--pp-ink);
  font:700 14px/1.15 inherit;text-align:center;
  cursor:pointer;touch-action:manipulation;
  box-shadow:0 2px 0 var(--pp-lip);
  transition:transform .07s ease,box-shadow .07s ease,filter .1s ease;
}
.p2s-pair .pp-btn[hidden]{display:none}
.p2s-pair .pp-btn:hover:not(:disabled){filter:brightness(1.03)}
.p2s-pair .pp-btn:active:not(:disabled){transform:translateY(1px);box-shadow:0 1px 0 var(--pp-lip)}
.p2s-pair .pp-btn:focus-visible{outline:3px solid var(--pp-ink);outline-offset:2px}
.p2s-pair .pp-btn.is-primary{
  background:var(--pp-ink);color:var(--pp-plate);border-color:var(--pp-ink);
  box-shadow:0 2px 0 #0B0A0C;
}
.p2s-pair .pp-btn.is-approve{
  background:var(--pp-time);color:var(--pp-ink);border-color:var(--pp-time-edge);
  box-shadow:0 3px 0 var(--pp-time-edge);
}
.p2s-pair .pp-btn.is-danger{
  background:var(--pp-danger);color:#FFFFFF;border-color:var(--pp-danger-edge);
  box-shadow:0 2px 0 var(--pp-danger-edge);
}

@media(prefers-reduced-motion:reduce){
  .p2s-pair .pp-btn,.p2s-pair .pp-timer-fill{transition:none}
}

/* Narrow phones (320px) & short landscape phones (667x375, 844x390) */
@container p2spair (max-width:360px){
  .p2s-pair[data-role="phone"]{padding:8px}
  .p2s-pair .pp-card{padding:12px;gap:9px}
  .p2s-pair .pp-title{font-size:15px}
  .p2s-pair .pp-btn{flex:1 1 100%;min-height:44px}
}
@media(max-height:430px){
  .p2s-pair[data-role="phone"]{padding:6px 10px;align-items:flex-start}
  .p2s-pair .pp-card{padding:10px 12px;gap:7px;max-width:540px}
  .p2s-pair .pp-code-box{padding:8px 10px;gap:3px}
  .p2s-pair .pp-code{font-size:28px}
  .p2s-pair .pp-qr{max-height:140px;width:140px}
  .p2s-pair .pp-btn{min-height:40px;padding:6px 12px}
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
  if (styleRefCount === 0) document.getElementById(STYLE_ID)?.remove();
}

function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === 'className') n.className = v;
    else if (k === 'textContent') n.textContent = v;
    else n.setAttribute(k, String(v));
  }
  for (const c of children) if (c != null) n.append(c);
  return n;
}

function cleanCode(raw) {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\s+/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}

function formatCode(six) {
  return six ? `${six.slice(0, 3)} ${six.slice(3)}` : '';
}

function cleanRows(raw) {
  if (!Array.isArray(raw) || raw.length < 11) return null;
  const size = raw.length;
  for (const row of raw) {
    if (typeof row !== 'string' || row.length !== size || !/^[01]+$/.test(row)) return null;
  }
  return raw;
}

function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const phase = PHASES.has(s.phase) ? s.phase : 'idle';
  const rows = phase === 'invite' ? cleanRows(s.rows) : null;
  const secondsLeft = Number.isFinite(+s.secondsLeft) && +s.secondsLeft >= 0 ? Math.ceil(+s.secondsLeft) : null;
  const code = phase === 'confirm' ? cleanCode(s.code) : null;
  const reason = typeof s.reason === 'string' && s.reason.trim() ? s.reason.trim() : null;
  return { phase, rows, secondsLeft, code, reason };
}

function describeReason(phase, role, reason) {
  const r = (reason || '').toLowerCase();
  const freshScan = role === 'phone'
    ? 'Scan a fresh QR code on the Mac to pair again. Nothing reconnects automatically or replays held gestures.'
    : 'Start a fresh QR code to pair again. Old codes cannot reconnect and held gestures are cleared.';

  if (r.includes('wrong') || r.includes('mismatch') || r.includes('code')) {
    return {
      title: 'Codes did not match',
      body: 'Pairing stopped because the six-digit codes did not match. Do not approve mismatched codes.',
      note: freshScan,
      danger: true,
    };
  }
  if (r.includes('block') || r.includes('firewall') || r.includes('network') || r.includes('reach')) {
    return {
      title: 'Network blocked the connection',
      body: 'Check that Mac and phone are on the same trusted private Wi-Fi and that device-to-device traffic is allowed. Do not disable system protections on public or school networks.',
      note: freshScan,
      danger: true,
    };
  }
  if (r.includes('busy') || r.includes('already') || r.includes('in use') || r.includes('occupied')) {
    return {
      title: 'Mac host is busy',
      body: role === 'phone'
        ? 'Another device or pairing session is already active on this Mac. Disconnect it on the Mac first.'
        : 'Another pairing session or controller is already active. Disconnect it before starting a new invite.',
      note: freshScan,
      danger: false,
    };
  }
  if (r.includes('background') || r.includes('hidden') || r.includes('lock') || r.includes('sleep')) {
    return {
      title: 'Ended when switched away',
      body: 'Locking the screen or hiding the tab ended pairing so held fills and filters always release safely.',
      note: freshScan,
      danger: false,
    };
  }
  if (r.includes('cancel') || r.includes('declin') || r.includes('reject') || r.includes('denied')) {
    return {
      title: 'Pairing cancelled',
      body: 'Approval was cancelled before connecting.',
      note: freshScan,
      danger: false,
    };
  }
  if (phase === 'expired') {
    return {
      title: 'Invitation expired',
      body: 'The 60-second pairing window ended before approval finished.',
      note: freshScan,
      danger: false,
    };
  }
  if (phase === 'disconnected') {
    return {
      title: role === 'phone' ? 'Disconnected from Mac' : 'Phone disconnected',
      body: reason || 'The wireless link closed and all live controls were released.',
      note: freshScan,
      danger: false,
    };
  }
  return {
    title: 'Could not pair',
    body: reason || 'Something interrupted pairing before the connection was approved.',
    note: freshScan,
    danger: true,
  };
}

export function mountPairing(root, options = {}) {
  if (!root) throw new Error('mountPairing requires a root element');
  const role = options.role === 'phone' ? 'phone' : 'host';
  const rawAction = typeof options.onAction === 'function' ? options.onAction : () => {};
  const fire = (action) => {
    if (destroyed || !ACTIONS.has(action)) return;
    rawAction(action);
  };

  ensureStyles();

  let destroyed = false;
  let state = normalizeState({ phase: 'idle' });
  let prevPhase = null;
  let returnFocusTo = null;
  const ac = new AbortController();
  const sig = { signal: ac.signal };

  // Build DOM
  const led = el('span', { className: 'pp-led', 'aria-hidden': 'true' });
  const titleEl = el('h2', { className: 'pp-title', tabindex: '-1' });
  const badgeEl = el('span', { className: 'pp-badge' });
  const head = el('div', { className: 'pp-head' }, led, titleEl, badgeEl);

  const bodyEl = el('p', { className: 'pp-body', role: 'status', 'aria-live': 'polite' });
  const noteEl = el('div', { className: 'pp-note' });
  const subEl = el('p', { className: 'pp-sub' });

  const qrCanvas = el('canvas', { className: 'pp-qr', role: 'img', 'aria-label': 'Pairing QR code' });
  const qrBox = el('div', { className: 'pp-qr-box', hidden: '' }, qrCanvas);

  const timerLabel = el('span');
  const timerSecs = el('span');
  const timerFill = el('div', { className: 'pp-timer-fill' });
  const timerBox = el(
    'div',
    { className: 'pp-timer', hidden: '' },
    el('div', { className: 'pp-timer-row' }, timerLabel, timerSecs),
    el('div', { className: 'pp-timer-track' }, timerFill),
  );

  const codeLbl = el('span', { className: 'pp-code-lbl', textContent: 'Matching code' });
  const codeDigits = el('strong', { className: 'pp-code' });
  const codeWait = el('span', { className: 'pp-code-wait' });
  const codeBox = el('div', { className: 'pp-code-box', hidden: '' }, codeLbl, codeDigits, codeWait);

  const primaryBtn = el('button', { type: 'button', className: 'pp-btn is-primary', hidden: '' });
  const secondaryBtn = el('button', { type: 'button', className: 'pp-btn', hidden: '' });
  const actionsRow = el('div', { className: 'pp-actions' }, primaryBtn, secondaryBtn);

  const card = el('section', {
    className: 'pp-card',
    'aria-label': role === 'host' ? 'Pair a phone or iPad' : 'Phone remote pairing',
  }, head, bodyEl, qrBox, codeBox, timerBox, noteEl, subEl, actionsRow);

  const container = el('div', {
    className: 'p2s-pair',
    'data-role': role,
    'data-phase': 'idle',
  }, card);

  root.replaceChildren(container);

  let primaryAction = null;
  let secondaryAction = null;

  primaryBtn.addEventListener('click', () => { if (primaryAction) fire(primaryAction); }, sig);
  secondaryBtn.addEventListener('click', () => { if (secondaryAction) fire(secondaryAction); }, sig);

  // Escape cancels in-progress pairing phases (opening, invite, confirm)
  window.addEventListener('keydown', e => {
    if (destroyed || e.key !== 'Escape') return;
    if (state.phase === 'opening' || state.phase === 'invite' || state.phase === 'confirm') {
      if (container.contains(document.activeElement) || role === 'phone') {
        e.preventDefault();
        fire('cancel');
      }
    }
  }, sig);

  function clearQr() {
    qrBox.hidden = true;
    qrCanvas.width = 0;
    qrCanvas.height = 0;
    qrCanvas.removeAttribute('data-modules');
    qrCanvas.removeAttribute('data-quiet-zone');
  }

  function drawQr(rows) {
    if (!rows) { clearQr(); return; }
    const n = rows.length;
    const quiet = 4; // four white modules of margin on every side
    const scale = Math.max(4, Math.floor(248 / (n + quiet * 2)));
    const total = (n + quiet * 2) * scale;
    qrCanvas.width = total;
    qrCanvas.height = total;
    qrCanvas.dataset.modules = String(n);
    qrCanvas.dataset.quietZone = String(quiet);
    const ctx = qrCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, total, total);
      ctx.fillStyle = '#000000';
      for (let y = 0; y < n; y++) {
        const row = rows[y];
        for (let x = 0; x < n; x++) {
          if (row[x] === '1') ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
        }
      }
    }
    qrBox.hidden = false;
  }

  function clearCode() {
    codeBox.hidden = true;
    codeDigits.textContent = '';
    codeWait.textContent = '';
    delete codeDigits.dataset.code;
  }

  function showCode(six, waitText) {
    if (!six) { clearCode(); return; }
    codeDigits.textContent = formatCode(six);
    codeDigits.dataset.code = six;
    codeDigits.setAttribute('aria-label', `Pairing code ${six.split('').join(' ')}`);
    codeWait.textContent = waitText;
    codeBox.hidden = false;
  }

  function setTimer(label, secs) {
    if (secs === null) {
      timerBox.hidden = true;
      return;
    }
    timerLabel.textContent = label;
    timerSecs.textContent = `${secs}s left`;
    const pct = Math.max(0, Math.min(100, (secs / 60) * 100));
    timerFill.style.width = `${pct}%`;
    timerBox.hidden = false;
  }

  function setButton(btn, label, action, variant = '') {
    if (!label || !action) {
      btn.hidden = true;
      btn.textContent = '';
      return null;
    }
    btn.hidden = false;
    btn.textContent = label;
    btn.className = 'pp-btn' + (variant ? ' ' + variant : '');
    return action;
  }

  function restoreReturnFocus() {
    const target = returnFocusTo;
    returnFocusTo = null;
    if (target && target.isConnected && typeof target.focus === 'function' && !container.contains(target)) {
      try { target.focus({ preventScroll: true }); } catch (_) {}
    }
  }

  function render(phaseChanged) {
    if (destroyed) return;
    const { phase, rows, secondsLeft, code, reason } = state;

    // Track external focus before entering active pairing so Cancel/Disconnect/Destroy can restore it
    const activeEl = document.activeElement;
    if (phaseChanged && prevPhase === 'idle' && phase !== 'idle') {
      if (activeEl && activeEl !== document.body && !container.contains(activeEl)) {
        returnFocusTo = activeEl;
      }
    }
    const focusWasInside = container.contains(activeEl);

    container.dataset.phase = phase;

    // Phone connected: yield 100% of screen to mountRemote and purge stale code
    if (role === 'phone' && phase === 'connected') {
      clearQr();
      clearCode();
      setTimer('', null);
      container.hidden = true;
      container.setAttribute('aria-hidden', 'true');
      return;
    }

    container.hidden = false;
    container.removeAttribute('aria-hidden');

    // Always purge QR outside invite and code outside confirm
    if (phase !== 'invite') clearQr();
    if (phase !== 'confirm') clearCode();

    bodyEl.hidden = false;
    noteEl.hidden = true;
    noteEl.className = 'pp-note';
    subEl.hidden = true;
    setTimer('', null);
    primaryAction = null;
    secondaryAction = null;

    if (role === 'host') {
      if (phase === 'idle') {
        titleEl.textContent = 'Pair a phone or iPad';
        badgeEl.textContent = 'Ready';
        bodyEl.textContent = 'Control Loop patterns, Fill, and Whole mix from a phone or iPad while this Mac plays all audio.';
        noteEl.textContent = 'Trusted private Wi-Fi only. Live controls travel unencrypted on your local network. Your songs and files stay on this Mac.';
        noteEl.hidden = false;
        primaryAction = setButton(primaryBtn, 'Show QR code', 'start', 'is-primary');
        secondaryAction = setButton(secondaryBtn, null, null);
      } else if (phase === 'opening') {
        titleEl.textContent = 'Opening invitation…';
        badgeEl.textContent = 'Waiting';
        bodyEl.textContent = 'Preparing a single-use QR invitation on your private Wi-Fi.';
        primaryAction = setButton(primaryBtn, null, null);
        secondaryAction = setButton(secondaryBtn, 'Cancel', 'cancel');
      } else if (phase === 'invite') {
        titleEl.textContent = 'Scan with your phone';
        badgeEl.textContent = 'Not connected';
        bodyEl.textContent = 'Point your iPhone or iPad Camera at this QR code, then compare the six digits before approving.';
        drawQr(rows);
        setTimer('Single-use invite expires in', secondsLeft);
        noteEl.textContent = 'Trusted private Wi-Fi only · unencrypted live controls.';
        noteEl.hidden = false;
        primaryAction = setButton(primaryBtn, null, null);
        secondaryAction = setButton(secondaryBtn, 'Cancel', 'cancel');
      } else if (phase === 'confirm') {
        titleEl.textContent = 'Check matching code';
        badgeEl.textContent = 'Awaiting approval';
        bodyEl.textContent = 'Approve only if the phone screen shows these exact six digits.';
        showCode(code, 'Not connected until you press Approve.');
        setTimer('Approval window', secondsLeft);
        noteEl.textContent = 'If the numbers do not match, press Cancel and start a fresh QR.';
        noteEl.hidden = false;
        primaryAction = setButton(primaryBtn, code ? `Approve ${formatCode(code)}` : 'Approve', 'approve', 'is-approve');
        secondaryAction = setButton(secondaryBtn, 'Cancel', 'cancel');
      } else if (phase === 'connected') {
        titleEl.textContent = 'Phone connected · Live controls active';
        badgeEl.textContent = 'Connected';
        bodyEl.hidden = true;
        primaryAction = setButton(primaryBtn, 'Disconnect phone', 'disconnect', 'is-danger');
        secondaryAction = setButton(secondaryBtn, null, null);
      } else {
        const info = describeReason(phase, 'host', reason);
        titleEl.textContent = info.title;
        badgeEl.textContent = phase === 'expired' ? 'Expired' : phase === 'disconnected' ? 'Disconnected' : 'Error';
        bodyEl.textContent = info.body;
        noteEl.textContent = info.note;
        noteEl.className = 'pp-note' + (info.danger ? ' is-danger' : '');
        noteEl.hidden = false;
        primaryAction = setButton(primaryBtn, 'Show new QR code', 'retry', 'is-primary');
        secondaryAction = setButton(secondaryBtn, 'Close', 'cancel');
      }
    } else {
      // Phone / iPad role
      if (phase === 'idle') {
        titleEl.textContent = 'Pair with your Mac';
        badgeEl.textContent = 'Not connected';
        bodyEl.textContent = 'On your Mac, open Pair phone and scan the QR code with Camera to control the loop.';
        noteEl.textContent = 'Use the same trusted private Wi-Fi as your Mac. Live controls are unencrypted.';
        noteEl.hidden = false;
        primaryAction = setButton(primaryBtn, null, null);
        secondaryAction = setButton(secondaryBtn, null, null);
      } else if (phase === 'opening' || phase === 'invite') {
        titleEl.textContent = 'Connecting to Mac…';
        badgeEl.textContent = 'Waiting';
        bodyEl.textContent = 'Checking the single-use invite with your Mac host. Controls stay locked until approved.';
        primaryAction = setButton(primaryBtn, null, null);
        secondaryAction = setButton(secondaryBtn, 'Cancel', 'cancel');
      } else if (phase === 'confirm') {
        titleEl.textContent = 'Compare code on Mac';
        badgeEl.textContent = 'Waiting for approval';
        bodyEl.textContent = 'Confirm these six digits match your Mac, then press Approve on the Mac.';
        showCode(code, 'Waiting for Mac approval…');
        setTimer('Approval window', secondsLeft);
        noteEl.textContent = 'Not connected yet. Cancel immediately if the Mac shows different digits.';
        noteEl.hidden = false;
        primaryAction = setButton(primaryBtn, null, null);
        secondaryAction = setButton(secondaryBtn, 'Cancel', 'cancel');
      } else {
        const info = describeReason(phase, 'phone', reason);
        titleEl.textContent = info.title;
        badgeEl.textContent = phase === 'expired' ? 'Expired' : phase === 'disconnected' ? 'Disconnected' : 'Error';
        bodyEl.textContent = info.body;
        noteEl.textContent = info.note;
        noteEl.className = 'pp-note' + (info.danger ? ' is-danger' : '');
        noteEl.hidden = false;
        subEl.textContent = 'Open Camera and scan a new QR code on your Mac to start again.';
        subEl.hidden = false;
        primaryAction = setButton(primaryBtn, 'Ready for new scan', 'retry', 'is-primary');
        secondaryAction = setButton(secondaryBtn, null, null);
      }
    }

    // Focus management on phase transitions:
    // - Returning to idle restores external trigger focus if focus was inside the panel
    // - Otherwise, if focus was inside a button that just became hidden, move focus to the heading
    if (phaseChanged) {
      if (phase === 'idle' && focusWasInside && returnFocusTo) {
        restoreReturnFocus();
      } else if (focusWasInside && (!document.activeElement || document.activeElement === document.body || document.activeElement.hidden)) {
        try { titleEl.focus({ preventScroll: true }); } catch (_) {}
      }
    }
  }

  render(false);

  return {
    update(nextState) {
      if (destroyed) return;
      const next = normalizeState(nextState);
      const changed = next.phase !== state.phase;
      prevPhase = state.phase;
      state = next;
      render(changed);
    },
    destroy() {
      if (destroyed) return;
      const focusWasInside = container.contains(document.activeElement);
      clearQr();
      clearCode();
      destroyed = true;
      ac.abort();
      container.remove();
      releaseStyles();
      if (focusWasInside) restoreReturnFocus();
    },
  };
}
