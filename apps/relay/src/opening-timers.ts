import { OPEN_CONNECTION_MS } from "./config.ts";

/**
 * Closes connections that do not say who they are in time. A pending timer keeps a Durable Object
 * awake, so it has to go as soon as the connection is open. The object cannot fall asleep before
 * that, so memory is enough.
 */
export class OpeningTimers {
  readonly #timers = new Map<WebSocket, ReturnType<typeof setTimeout>>();

  start(socket: WebSocket, onLate: () => void) {
    const late = () => {
      this.#timers.delete(socket);
      onLate();
    };
    this.#timers.set(socket, setTimeout(late, OPEN_CONNECTION_MS));
  }

  stop(socket: WebSocket) {
    clearTimeout(this.#timers.get(socket) ?? null);
    this.#timers.delete(socket);
  }
}
