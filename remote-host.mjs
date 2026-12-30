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
    case 'pad': return n === 2 && Number.isInteger(g.i) && g.i >= 0 && g.i <= 7;
    case 'fill': return n === 2 && typeof g.down === 'boolean';
    case 'mix': return g.down === false ? n === 2 : n === 4 && g.down === true && unit(g.x) && unit(g.y);
    case 'key': return n === 3 && Number.isInteger(g.i) && g.i >= 0 && g.i <= 7 && typeof g.down === 'boolean';
    case 'synth':
    case 'padFx': return g.down === false ? n === 2 : n === 5 && g.down === true && unit(g.x) && unit(g.y) && Number.isSafeInteger(g.gen) && g.gen >= 0;
    case 'release': return n === 1;
    default: return false;
  }
}

function validHolds(h) {
  if (!h || typeof h !== 'object' || Array.isArray(h)) return false;
  const keys = Object.keys(h);
  return keys.length > 0 && keys.every(key => {
    switch (key) {
      case 'fill':
      case 'mix':
      case 'padFx':
      case 'synth': return typeof h[key] === 'boolean';
      case 'key': return h.key === null || h.key === false || (Number.isInteger(h.key) && h.key >= 0 && h.key <= 7);
      case 'gen': return Number.isSafeInteger(h.gen) && h.gen >= 0;
      default: return false;
    }
  });
}

// The port is the pairing capability. Echo recent host tickets so freshness
// doesn't depend on matching system clocks.
export function createHost(surface, changed, now = () => performance.now()) {
  let port, timer, lastSeen, sequence, mix = false, blocked = false, localBar = null;
  let leadKey = null, synth = false, synthBlocked = false, lastScale = null;
  let padFx = false, fxBlocked = false;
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
  function liftSynth() {
    if (synth) surface.synth?.(false);
    synth = synthBlocked = false;
  }
  function liftPadFx() {
    if (padFx) surface.padFx?.(false);
    padFx = fxBlocked = false;
  }
  function releaseKey() {
    if (leadKey === null) return;
    leadKey = null;
    surface.key?.(null, false);
  }
  function releaseTransient() {
    surface.fill(false);
    lift();
    liftSynth();
    liftPadFx();
  }
  function release() {
    surface.fill(false);
    lift();
    releaseKey();
    liftSynth();
    liftPadFx();
  }
  function reset() {
    pending = null;
    release();
    lastScale = null;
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
    if (state.scale !== undefined) {
      if (lastScale !== null && state.scale !== lastScale && leadKey !== null) releaseKey();
      lastScale = state.scale;
    }
    if ((mix || fill || synth || padFx) && now() - lastSeen >= HOLD_IDLE_MS) {
      releaseTransient();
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
    port.postMessage({ ticket, state: { connected: true, ...state, fill, mix, key: leadKey, synth, padFx } });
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
      if (holds.mix === false) lift();
      if (holds.key === null || holds.key === false) releaseKey();
      if (holds.synth === false) liftSynth();
      if (holds.padFx === false) liftPadFx();
    }
    if (g === null) {
      if (lastEcho !== data.ticket) {
        lastEcho = data.ticket;
        rtts.push(lastSeen - issuedAt);
        if (rtts.length > 600) rtts.shift();
      }
      return;
    }
    if (age >= GESTURE_MAX_AGE_MS && (g.type === 'cue' || g.type === 'pad' || g.down === true)) {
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
      case 'pad': surface.pad?.(g.i); break;
      case 'fill': surface.fill(g.down); break;
      case 'mix':
        if (!g.down) lift();
        else if (!blocked) {
          mix = surface.mix(true, g.x, g.y);
          blocked = !mix;
        }
        break;
      case 'key':
        if (g.down) {
          if (leadKey !== g.i) {
            const ok = surface.key ? surface.key(g.i, true) !== false : true;
            if (ok) leadKey = g.i;
          }
        } else if (leadKey === g.i) {
          leadKey = null;
          surface.key?.(g.i, false);
        }
        break;
      case 'synth':
        if (!g.down) liftSynth();
        else {
          if (state.patchGen !== undefined && g.gen !== state.patchGen) {
            liftSynth();
            return;
          }
          if (!synthBlocked) {
            synth = Boolean(surface.synth?.(true, g.x, g.y));
            synthBlocked = !synth;
          }
        }
        break;
      case 'padFx':
        if (!g.down) liftPadFx();
        else {
          if (state.fxGen !== undefined && g.gen !== state.fxGen) {
            liftPadFx();
            return;
          }
          if (!fxBlocked) {
            padFx = Boolean(surface.padFx?.(true, g.x, g.y));
            fxBlocked = !padFx;
          }
        }
        break;
      case 'release': release(); break;
    }
  }
  return {
    reset, disconnect, report, bar,
    isPaired() { return Boolean(port); },
    localCue() { pending = null; localBar = true; },
    localMix() { if (mix) { lift(); blocked = true; } },
    localPatch() { if (synth) { liftSynth(); synthBlocked = true; } },
    localFx() { if (padFx) { liftPadFx(); fxBlocked = true; } },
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

export function createMultiSurface(surface, getPeers = null) {
  const owners = { mix: null, fill: null, key: null, synth: null, padFx: null };
  const labels = { mix: 'Live Mix', fill: 'Fill', key: 'Lead Key', synth: 'Synth XY', padFx: 'Pad FX' };
  const hosts = new Map();

  function forSlot(id) {
    return {
      state() {
        const st = surface.state();
        return {
          ...st,
          fill: Boolean(st.fill && owners.fill === id),
          slot: id,
          peers: Math.max(1, getPeers ? getPeers() : hosts.size),
          busy: {
            fill: owners.fill !== null && owners.fill !== id,
            mix: owners.mix !== null && owners.mix !== id,
            key: owners.key !== null && owners.key !== id,
            synth: owners.synth !== null && owners.synth !== id,
            padFx: owners.padFx !== null && owners.padFx !== id,
          }
        };
      },
      cue: i => surface.cue(i),
      pad: i => surface.pad?.(i),
      fill(down) {
        if (down) {
          if (owners.fill !== null && owners.fill !== id) return false;
          const ok = surface.fill(true);
          if (ok === false) return false;
          owners.fill = id;
          return true;
        }
        if (owners.fill === id) {
          owners.fill = null;
          surface.fill(false);
        }
        return false;
      },
      mix(down, x, y) {
        if (down) {
          if (owners.mix !== null && owners.mix !== id) return false;
          const ok = surface.mix(true, x, y);
          if (ok) owners.mix = id;
          return ok;
        }
        if (owners.mix === id) {
          owners.mix = null;
          surface.mix(false);
        }
        return false;
      },
      key(i, down) {
        if (down) {
          if (owners.key !== null && owners.key !== id) return false;
          owners.key = id;
          surface.key?.(i, true);
          return true;
        }
        if (owners.key === id) {
          owners.key = null;
          surface.key?.(i, false);
        }
        return false;
      },
      synth(down, x, y) {
        if (down) {
          if (owners.synth !== null && owners.synth !== id) return false;
          const ok = Boolean(surface.synth?.(true, x, y));
          if (ok) owners.synth = id;
          return ok;
        }
        if (owners.synth === id) {
          owners.synth = null;
          surface.synth?.(false);
        }
        return false;
      },
      padFx(down, x, y) {
        if (down) {
          if (owners.padFx !== null && owners.padFx !== id) return false;
          const ok = Boolean(surface.padFx?.(true, x, y));
          if (ok) owners.padFx = id;
          return ok;
        }
        if (owners.padFx === id) {
          owners.padFx = null;
          surface.padFx?.(false);
        }
        return false;
      }
    };
  }
  function clearOwners() {
    for (const control of Object.keys(owners)) owners[control] = null;
  }
  return {
    forSlot,
    attach(host, slot = hosts.has(0) ? 1 : 0) {
      hosts.set(slot, host);
      return () => { if (hosts.get(slot) === host) hosts.delete(slot); };
    },
    stageStatus() {
      return [0, 1].map(slot => {
        const online = hosts.get(slot)?.isPaired() ?? false;
        const active = online ? Object.keys(owners)
          .filter(kind => owners[kind] === slot)
          .map(kind => ({ kind, label: labels[kind] })) : [];
        return { slot, online, active };
      });
    },
    reset() {
      // Keep ownership during release so each held control reaches the surface.
      for (const host of hosts.values()) host.reset();
      clearOwners();
    },
    disconnect() {
      for (const host of hosts.values()) host.disconnect();
      clearOwners();
    },
    bar(p) { for (const host of hosts.values()) host.bar(p); },
    localCue() { for (const host of hosts.values()) host.localCue(); },
    localMix() {
      owners.mix = null;
      for (const host of hosts.values()) host.localMix();
    },
    localPatch() {
      owners.synth = null;
      for (const host of hosts.values()) host.localPatch();
    },
    localFx() {
      owners.padFx = null;
      for (const host of hosts.values()) host.localFx();
    },
    localFill() { owners.fill = null; }
  };
}

export function installHost(surface, play) {
  const button = document.createElement('button');
  button.textContent = 'Pair test controller';
  play.after(button);
  let connected = false, popup, expiry;
  const coord = createMultiSurface(surface);
  const host = createHost(coord.forSlot(0), on => {
    connected = on;
    button.textContent = on ? 'Disconnect remote' : 'Pair test controller';
  });
  coord.attach(host, 0);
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
  return { ...host, ...coord };
}
