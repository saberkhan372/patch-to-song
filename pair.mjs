import {mountPairing} from './pairing-panel.mjs';
import {createHost,createMultiSurface} from './remote-host.mjs';
import {socketPort} from './port.mjs';

function linkRegister(s, palette) {
  const canvas = document.createElement('canvas');
  canvas.className = 'link-register';
  canvas.width = 320;
  canvas.height = 72;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'display:block;width:100%;max-width:320px;height:auto;margin:0 auto 8px;border:1px solid var(--i-rule);border-radius:4px;background:var(--s-gauge)';
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  const token = name => palette.getPropertyValue(name).trim();
  const left = 74, width = 232;
  const scale = Math.max(100, Math.ceil(s.p95 / 100) * 100);
  g.font = '600 10px ' + token('--font-mono');
  g.fillStyle = token('--screen-ink');
  g.fillText('ROUND TRIP', 8, 24);
  g.fillText('NEXT BAR', 8, 55);
  g.textAlign = 'right';
  g.fillText(scale + ' ms', left + width, 13);
  g.textAlign = 'left';
  g.fillStyle = token('--screen-grid');
  g.fillRect(left, 18, width, 8);
  g.fillRect(left, 37, width, 1);
  if (s.samples) {
    g.fillStyle = token('--mod');
    g.fillRect(left, 20, Math.max(1, width * s.median / scale), 4);
    g.fillStyle = token('--screen-ink');
    g.fillRect(Math.min(left + width - 1, left + width * s.p95 / scale), 17, 1, 10);
  }
  for (const [x, count, label, color] of [
    [left + 5, s.landed, 'landed', '--time'],
    [left + 121, s.missed, 'missed', '--sound'],
  ]) {
    g.beginPath();
    g.moveTo(x, 47);
    g.lineTo(x + 5, 52);
    g.lineTo(x, 57);
    g.lineTo(x - 5, 52);
    g.closePath();
    g.fillStyle = token(color);
    g.fill();
    g.fillStyle = token('--screen-ink');
    g.fillText(count + ' ' + label, x + 10, 55);
  }
  return canvas;
}

export function installWifi(surface,play,makeHost=createHost) {
  const button = document.createElement('button');
  button.textContent = 'Pair phone';
  const stats = document.createElement('button');
  stats.textContent = 'Link stats';
  stats.hidden = true;
  const hdr = play.closest?.('header');
  const multi = Boolean(hdr) && makeHost === createHost;
  let slots = [];
  const coord = makeHost === createHost ? createMultiSurface(surface, () => slots.filter(slot => slot.connected).length) : null;
  const addBtn = document.createElement('button');
  addBtn.textContent = 'Add 2nd device';
  addBtn.hidden = true;
  let led, label;
  if (hdr) {
    const bar = document.createElement('div');
    bar.id = 'remoteBar';
    bar.setAttribute('role','region');
    bar.setAttribute('aria-label','Phone remote');
    bar.style.cssText = 'display:flex;align-items:center;gap:8px;flex:none;min-height:38px;padding:3px max(12px,1.2vw);background:var(--s-bench);color:var(--s-bench-ink);border-bottom:1px solid var(--i-rule);font-size:var(--t3);font-weight:700';
    led = document.createElement('span');
    led.setAttribute('aria-hidden','true');
    led.style.cssText = 'width:9px;height:9px;border-radius:50%;flex:none;background:var(--s-bench-soft)';
    label = document.createElement('span');
    label.textContent = multi ? 'Remote · Ready' : 'Phone remote · Ready';
    label.style.cssText = 'color:var(--s-bench-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-right:auto';
    for (const b of [button,stats,addBtn]) b.style.cssText = 'min-height:30px;padding:0 10px;font-size:var(--t3);font-weight:700;white-space:nowrap;background:var(--s-plate);color:var(--i-full);border-color:var(--i-rule)';
    bar.append(led,label,stats,button);
    if (multi) bar.append(addBtn);
    hdr.after(bar);
  } else {
    play.after(button);
    button.after(stats);
  }
  const dialog = document.createElement('dialog');
  dialog.style.cssText = 'box-sizing:border-box;width:90vw;max-width:440px;padding:8px;border:var(--w-frame,2px) solid var(--i-rule);border-radius:var(--r-panel,10px);background:var(--s-plate);color:var(--i-full);text-align:center';
  const root = document.createElement('div');
  const link = document.createElement('a');
  link.textContent = 'Test in a second window';
  link.style.cssText = 'color:inherit;font-size:13px';
  dialog.append(root,link);
  document.body.append(dialog);
  const summary = document.createElement('dialog');
  summary.style.cssText = dialog.style.cssText;
  summary.style.padding = '12px';
  summary.innerHTML = '<h2 style="margin:0 0 8px">Phone link</h2><div></div><button>Done</button>';
  document.body.append(summary);
  const statsBody = summary.querySelector('div');
  function reports() {
    const active = slots.filter(slot => slot.connected);
    return (active.length ? active : slots).flatMap((slot) =>
      slot.paired && slot.host.report ? [{ device: slots.indexOf(slot) + 1, ...slot.host.report() }] : []);
  }
  function updateStats() {
    const entries = reports();
    const palette = getComputedStyle(summary);
    statsBody.replaceChildren();
    for (const s of entries) {
      if (entries.length > 1) {
        const heading = document.createElement('h3');
        heading.textContent = 'Device ' + s.device;
        statsBody.append(heading);
      }
      statsBody.append(linkRegister(s, palette));
      for (const line of [
        s.samples ? 'Round trip · median ' + s.median + ' ms · 95th percentile ' +
          s.p95 + ' ms (' + s.samples + ' recent replies)' : 'Waiting for a reply',
        'Next bar · ' + s.landed + ' landed · ' + s.missed + ' missed',
        'Expired messages · ' + s.stale
      ]) {
        const p = document.createElement('p');
        p.style.cssText = 'margin:4px 0 8px;font-variant-numeric:tabular-nums';
        p.textContent = line;
        statsBody.append(p);
      }
    }
  }
  let refresh;
  stats.onclick = () => {
    updateStats();
    summary.showModal();
    refresh = setInterval(updateStats,500);
  };
  summary.onclose = () => clearInterval(refresh);
  summary.querySelector('button').onclick = () => summary.close();
  let target;
  slots = Array.from({length:multi ? 2 : 1}, (_,id) => {
    const slot = { connected:false, paired:false, socket:null };
    slot.host = makeHost(coord ? coord.forSlot(id) : surface, connected => {
      slot.connected = connected;
      if (connected) {
        slot.paired = true;
        if (target === slot) closeInvitation();
      }
      updateBar();
    });
    coord?.attach(slot.host, id);
    return slot;
  });
  function updateBar() {
    const count = slots.filter(slot => slot.connected).length;
    button.textContent = count === 2 ? 'Disconnect all' : count ? 'Disconnect phone' : 'Pair phone';
    addBtn.hidden = count !== 1;
    stats.hidden = !reports().length;
    stats.textContent = count ? 'Link stats' : 'Last link';
    if (led && label) {
      led.style.background = count ? 'var(--ok)' : 'var(--s-bench-soft)';
      led.style.boxShadow = count ? '0 0 0 3px color-mix(in srgb,var(--ok) 28%,transparent)' : 'none';
      label.textContent = multi
        ? (count ? 'Remote · ' + count + (count === 1 ? ' device' : ' devices') + ' connected' : 'Remote · Ready')
        : (count ? 'Phone remote · Connected' : 'Phone remote · Disconnected');
      label.style.color = count ? 'var(--s-bench-ink)' : 'var(--s-bench-soft)';
    }
  }
  let countdown, deadline, code, state;
  const panel = mountPairing(root,{role:'host',onAction(action) {
    if (action === 'start' || action === 'retry') openInvitation();
    else if (action === 'approve' && target?.socket && code && Date.now() < deadline) {
      target.socket.send(JSON.stringify({approve:code}));
      code = null;
    } else cancelInvitation();
  }});
  function show(next) {
    state = next;
    if (next.phase !== 'invite') {
      link.hidden = true;
      link.removeAttribute('href');
      link.onclick = null;
    }
    panel.update(state);
    if (makeHost !== createHost && state.phase === 'idle')
      root.querySelector('.pp-body').textContent = 'Both devices will play test clicks. Enable sound on each device after pairing.';
  }
  function clear() {
    clearInterval(countdown);
    code = null;
    show({phase:'idle'});
  }
  function closeInvitation() {
    target = null;
    clear();
    dialog.close();
  }
  function closeSocket(slot) {
    const ws = slot.socket;
    slot.socket = null;
    ws?.close();
  }
  function cancelInvitation() {
    if (target) closeSocket(target);
    closeInvitation();
  }
  function stop() {
    if (coord) coord.disconnect();
    else slots[0].host.disconnect();
    for (const slot of slots) closeSocket(slot);
    closeInvitation();
  }
  dialog.oncancel = cancelInvitation;
  function invite() {
    target = slots.find(slot => !slot.connected);
    if (!target) return;
    clear();
    dialog.showModal();
  }
  button.onclick = () => {
    if (slots.some(slot => slot.connected)) return stop();
    invite();
  };
  addBtn.onclick = invite;
  function openInvitation() {
    const slot = target;
    if (!slot || slot.socket) return;
    clear();
    show({phase:'opening'});
    const ws = slot.socket = new WebSocket('ws://' + location.host + '/link');
    ws.onclose = () => {
      if (slot.socket !== ws) return;
      slot.socket = null;
      slot.host.disconnect();
      if (target === slot) {
        clear();
        show({phase:'disconnected'});
      }
    };
    function tick() {
      if (state.phase === 'invite' || state.phase === 'confirm')
        panel.update({...state,secondsLeft:Math.max(0,Math.ceil((deadline-Date.now())/1000))});
    }
    ws.onmessage = event => {
      if (ws !== slot.socket) return;
      const m = JSON.parse(event.data);
      if (m.error || m.expired) {
        closeSocket(slot);
        clear();
        show(m.expired ? {phase:'expired'} : {phase:'error',reason:m.error.includes('Another')?'busy':m.error});
      } else if (m.rows) {
        deadline = Date.now() + m.remaining;
        link.href = m.url;
        link.onclick = event => {
          event.preventDefault();
          window.open(m.url,'_blank','popup,noopener,width=390,height=700');
        };
        link.hidden = false;
        show({phase:'invite',rows:m.rows});
        tick();
        countdown = setInterval(tick,1000);
      } else if (m.code) {
        code = m.code;
        show({phase:'confirm',code});
        tick();
      } else if (m.paired) slot.host.pair(socketPort(ws));
    };
  }
  addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',() => { if (document.hidden) stop(); });
  if (multi) return { ...coord, disconnect:stop, report:reports };
  const stageStatus = coord?.stageStatus ?? (() => [0, 1].map(slot => ({
    slot, online: slots[slot]?.connected ?? false, active: []
  })));
  return { ...slots[0].host, ...coord, stageStatus };
}
