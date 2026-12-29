import {mountPairing} from './pairing-panel.mjs';
import {createHost} from './remote-host.mjs';
import {socketPort} from './port.mjs';

export function installWifi(surface,play,makeHost=createHost) {
  const button = document.createElement('button');
  button.textContent = 'Pair phone';
  const stats = document.createElement('button');
  stats.textContent = 'Link stats';
  stats.hidden = true;
  const hdr = play.closest?.('header');
  let led, label;
  if (hdr) {
    const bar = document.createElement('div');
    bar.id = 'remoteBar';
    bar.setAttribute('role','region');
    bar.setAttribute('aria-label','Phone remote');
    bar.style.cssText = 'display:flex;align-items:center;gap:8px;flex:none;min-height:38px;padding:3px max(12px,1.2vw);background:var(--panel);border-bottom:1px solid var(--line);font-size:var(--t3);font-weight:700';
    led = document.createElement('span');
    led.setAttribute('aria-hidden','true');
    led.style.cssText = 'width:9px;height:9px;border-radius:50%;flex:none;background:var(--soft)';
    label = document.createElement('span');
    label.textContent = 'Phone remote · Ready';
    label.style.cssText = 'color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-right:auto';
    for (const b of [button,stats]) b.style.cssText = 'min-height:30px;padding:0 10px;font-size:var(--t3);font-weight:700;white-space:nowrap';
    bar.append(led,label,stats,button);
    hdr.after(bar);
  } else {
    play.after(button);
    button.after(stats);
  }
  const dialog = document.createElement('dialog');
  dialog.style.cssText = 'max-width:min(360px,90vw);padding:20px;border:2px solid #201f1d;border-radius:16px;background:#f5f2ea;color:#201f1d;text-align:center';
  dialog.style.width = '90vw';
  dialog.style.maxWidth = '440px';
  dialog.style.padding = '8px';
  const root = document.createElement('div');
  const link = document.createElement('a');
  link.textContent = 'Test in a second window';
  link.style.cssText = 'color:inherit;font-size:13px';
  dialog.append(root,link);
  document.body.append(dialog);
  const summary = document.createElement('dialog');
  summary.style.cssText = dialog.style.cssText;
  summary.innerHTML = '<h2>Phone link</h2><p></p><p></p><p></p><button>Done</button>';
  document.body.append(summary);
  const [latency, cues, drops] = summary.querySelectorAll('p');
  function updateStats() {
    const s = host.report();
    latency.textContent = s.samples ? 'Round trip · median ' + s.median + ' ms · 95th percentile ' +
      s.p95 + ' ms (' + s.samples + ' recent replies)' : 'Waiting for a reply';
    cues.textContent = 'Next bar · ' + s.landed + ' landed · ' + s.missed + ' missed';
    drops.textContent = 'Expired messages · ' + s.stale;
  }
  let refresh;
  stats.onclick = () => {
    updateStats();
    summary.showModal();
    refresh = setInterval(updateStats,500);
  };
  summary.onclose = () => clearInterval(refresh);
  summary.querySelector('button').onclick = () => summary.close();
  let socket;
  const host = makeHost(surface, connected => {
    button.textContent = connected ? 'Disconnect phone' : 'Pair phone';
    stats.hidden = !host.report;
    stats.textContent = connected ? 'Link stats' : 'Last link';
    if (led && label) {
      led.style.background = connected ? '#2FB36D' : 'var(--soft)';
      led.style.boxShadow = connected ? '0 0 0 3px rgba(47,179,109,.28)' : 'none';
      label.textContent = connected ? 'Phone remote · Connected' : 'Phone remote · Disconnected';
      label.style.color = connected ? 'var(--ink)' : 'var(--soft)';
    }
    if (connected) { clear(); dialog.close(); }
  });
  let countdown, deadline, code, state;
  const panel = mountPairing(root,{role:'host',onAction(action) {
    if (action === 'start' || action === 'retry') openInvitation();
    else if (action === 'approve' && socket && code && Date.now() < deadline) {
      socket.send(JSON.stringify({approve:code}));
      code = null;
    } else stop();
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
  function stop() {
    const old = socket;
    socket = null;
    host.disconnect();
    old?.close();
    clear();
    dialog.close();
  }
  dialog.oncancel = stop;
  button.onclick = () => {
    if (socket) return stop();
    clear();
    dialog.showModal();
  };
  function openInvitation() {
    if (socket) return;
    clear();
    show({phase:'opening'});
    const ws = socket = new WebSocket('ws://' + location.host + '/link');
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      host.disconnect();
      clear();
      if (dialog.open) show({phase:'disconnected'});
    };
    function tick() {
      if (state.phase === 'invite' || state.phase === 'confirm')
        panel.update({...state,secondsLeft:Math.max(0,Math.ceil((deadline-Date.now())/1000))});
    }
    ws.onmessage = event => {
      if (ws !== socket) return;
      const m = JSON.parse(event.data);
      if (m.error || m.expired) {
        socket = null;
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
      } else if (m.paired) host.pair(socketPort(ws));
    };
  }
  addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',() => { if (document.hidden) stop(); });
  return host;
}
