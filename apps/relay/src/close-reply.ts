/**
 * Completes the closing handshake. The runtime leaves this to the object for WebSockets that can
 * sleep. Without it, the device waits and then sees a lost connection. Does nothing if the relay
 * closed first.
 */
export function replyToClose(socket: WebSocket) {
  socket.close(1000);
}
