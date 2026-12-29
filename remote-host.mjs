const HEARTBEAT_MS = 1500;
const TICKET_TTL_MS = 1500;
const GESTURE_MAX_AGE_MS = 600;
const HOLD_IDLE_MS = 600;

function valid(g) {
  if (!g || typeof g !== 'object' || Array.isArray(g)) return false;
  const n = Object.keys(g).length;
  const unit = v => Number.isFinite(v) && v >= 0 && v <= 1;
  switch (g.type) {
    case 'cue': return n === 2 && Number.isInteger(g.pattern) && g.pattern >= 0 && g.pattern <= 3;
    case 'fill': return n === 2 && typeof g.down === 'boolean';
    case 'mix': return g.down === false ? n === 2 : n === 4 && g.down === true && unit(g.x) && unit(g.y);
    case 'release': return n === 1;
    default: return false;
  }
}

function validHolds(h) {
  if (!h || typeof h !== 'object' || Array.isArray(h)) return false;
  const keys = Object.keys(h);
  return keys.length === 2 && keys.includes('fill') && keys.includes('mix') &&
    typeof h.fill === 'boolean' && typeof h.mix === 'boolean';
}

// The port is the pairing capability. Echo recent host tickets so freshness
// doesn't depend on matching system clocks.
export function createHost(surface, changed, now = () => performance.now()) {
  let port, timer, lastSeen, sequence, mix = false, blocked = false, localBar = null;
  const tickets = new Map();
  let rtts = [], pending = null, landed = 0, missed = 0, stale = 0, lastEcho;
  function report() {
    const sorted = [...rtts].sort((a,b) => a-b);
    const ms = p => sorted.length ? Math.round(sorted[Math.ceil(p * sorted.length)-1]) : null;
    return {samples:sorted.length,median:ms(.5),p95:ms(.95),landed,missed,stale};
  }
  function bar(pattern) {
    if (pending === null) return;
    if (pending === pattern) landed++;
    else missed++;
    pending = null;
  }
  function lift() {
    if (mix) surface.mix(false);
    mix = blocked = false;
  }
  function release() {
    surface.fill(false);
    lift();
  }
  function reset() {
    pending = null;
    release();
    tickets.clear();
    localBar = null;
  }
  function disconnect() {
    if (!port) return;
    clearInterval(timer);
    reset();
    port.onmessage = null;
    port.postMessage({ connected: false });
    port.close();
    port = null;
    changed(false);
  }
  function publish() {
    if (now() - lastSeen >= HEARTBEAT_MS) return disconnect();
    const state = surface.state();
    let fill = state.fill;
    if ((mix || fill) && now() - lastSeen >= HOLD_IDLE_MS) {
      release();
      fill = false;
    }
    if (!state.playing || state.mode !== 'loop') {
      release();
      pending = null;
      fill = false;
    }
    if (state.queued === null) localBar = null;
    const ticket = crypto.randomUUID();
    for (const [key, time] of tickets) if (now() - time >= TICKET_TTL_MS) tickets.delete(key);
    tickets.set(ticket, now());
    port.postMessage({ ticket, state: { connected: true, ...state, fill, mix } });
  }
  function receive({ data }) {
    if (!port || now() - lastSeen >= HEARTBEAT_MS) return disconnect();
    if (!data || !Number.isSafeInteger(data.seq) || data.seq <= sequence) return;
    const issuedAt = tickets.get(data.ticket);
    const receivedAt = now();
    const age = receivedAt - issuedAt;
    if (issuedAt === undefined || age >= TICKET_TTL_MS) {
      stale++;
      return;
    }
    const g = data.gesture;
    if (g !== null && !valid(g)) return;
    const holds = data.holds;
    if (holds !== undefined && !validHolds(holds)) return;
    sequence = data.seq;
    lastSeen = receivedAt;
    if (holds !== undefined) {
      if (holds.fill === false && surface.state().fill) surface.fill(false);
      if (holds.mix === false && mix) lift();
    }
    if (g === null) {
      if (lastEcho !== data.ticket) {
        lastEcho = data.ticket;
        rtts.push(lastSeen - issuedAt);
        if (rtts.length > 600) rtts.shift();
      }
      return;
    }
    if (age >= GESTURE_MAX_AGE_MS && (g.type === 'cue' || g.down === true)) {
      stale++;
      return;
    }
    const state = surface.state();
    if (!state.playing || state.mode !== 'loop') return reset();
    switch (g.type) {
      case 'cue':
        if (localBar === null || state.queued === null) {
          pending = g.pattern === state.current ? null : g.pattern;
          surface.cue(g.pattern);
        }
        break;
      case 'fill': surface.fill(g.down); break;
      case 'mix':
        if (!g.down) lift();
        else if (!blocked) {
          mix = surface.mix(true, g.x, g.y);
          blocked = !mix;
        }
        break;
      case 'release': release(); break;
    }
  }
  return {
    reset, disconnect, report, bar,
    localCue() { pending = null; localBar = true; },
    localMix() { if (mix) { lift(); blocked = true; } },
    pair(channel) {
      if (port) return false;
      rtts = [];
      landed = missed = stale = 0;
      port = channel;
      sequence = 0;
      lastSeen = now();
      port.onmessage = receive;
      changed(true);
      timer = setInterval(publish, 100);
      publish();
      return true;
    }
  };
}

export function installHost(surface, play) {
  const button = document.createElement('button');
  button.textContent = 'Pair test controller';
  play.after(button);
  let connected = false, popup, expiry;
  const host = createHost(surface, on => {
    connected = on;
    button.textContent = on ? 'Disconnect remote' : 'Pair test controller';
  });
  function cancel() {
    clearTimeout(expiry);
    popup = null;
    host.disconnect();
    button.textContent = 'Pair test controller';
  }
  button.onclick = () => {
    if (connected || popup) return cancel();
    popup = window.open('./controller.html', '_blank', 'popup,width=390,height=700');
    if (popup) {
      button.textContent = 'Cancel pairing';
      expiry = setTimeout(cancel, 15000);
    }
  };
  addEventListener('message', event => {
    if (!popup || event.source !== popup || event.origin !== location.origin || event.data !== 'ready') return;
    const channel = new MessageChannel();
    popup.postMessage('paired', location.origin, [channel.port2]);
    clearTimeout(expiry);
    popup = null;
    host.pair(channel.port1);
  });
  addEventListener('pagehide', cancel);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  return host;
}
