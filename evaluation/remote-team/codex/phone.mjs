import {connect} from './remote-client.mjs';
import {mountRemote} from './remote-panel.mjs';
import {socketPort} from './port.mjs';
import {mountPairing} from './pairing-panel.mjs';

const root = document.querySelector('main');
const join = location.hash.slice(1);
history.replaceState(null,'',location.pathname);
let socket, close, countdown, stage;
function stop() {
  clearInterval(countdown);
  close?.();
  socket?.close();
}
const panel = mountPairing(root,{role:'phone',onAction(action) {
  if (action === 'retry') panel.update({phase:'idle'});
  else stop();
}});
if (join) {
  panel.update({phase:'opening'});
  const ws = socket = new WebSocket('ws://' + location.host + '/link');
  ws.onopen = () => ws.send(JSON.stringify({join}));
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.code) {
      const deadline = Date.now()+m.remaining;
      const tick = () => panel.update({phase:'confirm',code:m.code,secondsLeft:Math.max(0,(deadline-Date.now())/1000)});
      tick();
      countdown = setInterval(tick,1000);
    } else if (m.paired) {
      clearInterval(countdown);
      panel.update({phase:'connected'});
      stage = document.createElement('section');
      stage.style.height = '100%';
      root.append(stage);
      close = window.Trial ? window.startSpeaker(socketPort(ws),stage) : connect(socketPort(ws),stage,mountRemote);
    }
  };
  ws.onclose = () => {
    stop();
    stage?.remove();
    panel.update({phase:'disconnected'});
  };
  addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',() => { if (document.hidden) stop(); });
}
