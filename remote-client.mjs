export function connect(port, root, mountRemote) {
  let ticket, seq = 0, timeout, enabled = false, closed = false;
  const held = { fill: false, mix: false, key: null, synth: false, padFx: false };
  let lastScale = null, lastPatchGen = null, lastFxGen = null;
  function releaseHolds() {
    held.fill = false;
    held.mix = false;
    held.key = null;
    held.synth = false;
    held.padFx = false;
  }
  function send(gesture) {
    if (!closed && ticket && (enabled || gesture === null || gesture.type === 'release')) {
      if (gesture?.type === 'fill') held.fill = gesture.down === true;
      if (gesture?.type === 'mix') held.mix = gesture.down === true;
      if (gesture?.type === 'key') {
        if (gesture.down === true) held.key = gesture.i;
        else if (held.key === gesture.i) held.key = null;
      }
      if (gesture?.type === 'synth') held.synth = gesture.down === true;
      if (gesture?.type === 'padFx') held.padFx = gesture.down === true;
      if (gesture?.type === 'release') releaseHolds();
      port.postMessage({ ticket, seq: ++seq, gesture, holds: { ...held } });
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
    if (!enabled) releaseHolds();
    if (data.state.scale !== undefined) {
      if (lastScale !== null && data.state.scale !== lastScale) held.key = null;
      lastScale = data.state.scale;
    }
    if (data.state.patchGen !== undefined) {
      if (lastPatchGen !== null && data.state.patchGen !== lastPatchGen) held.synth = false;
      lastPatchGen = data.state.patchGen;
    }
    if (data.state.fxGen !== undefined) {
      if (lastFxGen !== null && data.state.fxGen !== lastFxGen) held.padFx = false;
      lastFxGen = data.state.fxGen;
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
