// Expose only the musical frames to the existing port protocol.
export function socketPort(socket) {
  const port = {
    onmessage:null,
    postMessage(frame) {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({frame}));
    },
    close() { socket.close(); }
  };
  socket.onmessage = event => {
    const {frame} = JSON.parse(event.data);
    if (frame) port.onmessage?.({data:frame});
  };
  return port;
}
