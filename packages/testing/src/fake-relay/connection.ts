import type { SocketListener, TransportSocket } from "@sharely/platform";
import {
  encodeMessage,
  type PairingEvent,
  type ProtocolError,
  type ServerMessage,
} from "@sharely/protocol";

/** The relay's end of a WebSocket. Handles one message after another, as a Durable Object does. */
export class FakeConnection {
  isOpen = true;
  readonly #listener: SocketListener;
  #work: Promise<void> = Promise.resolve();

  constructor(listener: SocketListener) {
    this.#listener = listener;
  }

  /** What the device gets to hold. */
  socket(receive: (text: string) => Promise<void> | void, onClose: () => void): TransportSocket {
    return {
      send: (text) => {
        if (!this.isOpen) return;
        if (text === "ping") return this.sendText("pong");
        this.#work = this.#work.then(() => (this.isOpen ? receive(text) : undefined));
      },
      close: () => {
        if (!this.isOpen) return;
        this.isOpen = false;
        onClose();
        later(() => this.#listener.onClose(1000));
      },
    };
  }

  send(message: ServerMessage | PairingEvent) {
    this.sendText(encodeMessage(message));
  }

  sendText(text: string) {
    // Later, because a real answer never arrives inside the call that asked for it.
    if (this.isOpen) later(() => this.#listener.onMessage(text));
  }

  close(code: number, error?: ProtocolError) {
    if (!this.isOpen) return;
    if (error) this.send({ type: "error", ...error });
    this.isOpen = false;
    later(() => this.#listener.onClose(code));
  }
}

const later = (run: () => void) => {
  void Promise.resolve().then(run);
};
