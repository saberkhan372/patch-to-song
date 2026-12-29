export function connect(port, root, mountRemote) {
  let ticket, seq = 0, timeout, enabled = false, closed = false;
  const held = { fill: false, mix: false };
  function send(gesture) {
    if (!closed && ticket && (enabled || gesture === null || gesture.type === 'release')) {
      if (gesture?.type === 'fill') held.fill = gesture.down === true;
      if (gesture?.type === 'mix') held.mix = gesture.down === true;
      if (gesture?.type === 'release') {
        held.fill = false;
        held.mix = false;
      }
      port.postMessage({ ticket, seq: ++seq, gesture, holds: { fill: held.fill, mix: held.mix } });
    }
  }
  const panel = mountRemote(root, send);
  function close() {
    if (closed) return;
    send({ type: 'release' });
    closed = true;
    clearTimeout(timeout);
    port.onmessage = null;
    port.close();
    panel.destroy();
    root.textContent = 'Disconnected. Pair again from the host.';
  }
  port.onmessage = ({ data }) => {
    if (!data.state?.connected) return close();
    ticket = data.ticket;
    enabled = data.state.playing && data.state.mode === 'loop';
    if (!enabled) {
      held.fill = false;
      held.mix = false;
    }
    clearTimeout(timeout);
    timeout = setTimeout(close, 1500);
    send(null);
    panel.update(data.state);
  };
  addEventListener('pagehide', close, { once: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  return close;
}
