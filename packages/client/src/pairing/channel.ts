import type { ClockPort, TransportPort, TransportSocket } from "@sharely/platform";
import {
  encodeMessage,
  type PairingEvent,
  type PairingMessage,
  type PairingOpen,
  parsePairingEvent,
} from "@sharely/protocol";

export type ChannelEvent = PairingEvent | { type: "closed" };

const OPEN_MS = 10_000;
const RETRY_MS = 1_000;

/** Messages between the two devices, through the relay. */
export class PairingChannel {
  readonly #clock: ClockPort;
  readonly #events: ChannelEvent[] = [];
  #waiting: ((event: ChannelEvent) => void) | null = null;
  #socket: TransportSocket | null = null;
  #lastSent: PairingMessage | null = null;

  private constructor(clock: ClockPort) {
    this.#clock = clock;
  }

  /** The first event is `pair.opened`, or says why it did not work. */
  static async open(
    transport: TransportPort,
    clock: ClockPort,
    pairingId: string,
    open: PairingOpen,
  ): Promise<PairingChannel> {
    const channel = new PairingChannel(clock);
    const cancelTimeout = clock.schedule(OPEN_MS, () => channel.#add({ type: "closed" }));
    const connected = transport.connect(`/v1/pairings/${pairingId}/socket`, {
      onMessage(text) {
        cancelTimeout();
        channel.#read(text);
      },
      onClose: () => channel.#add({ type: "closed" }),
    });
    // Not awaited: a dead network must not hold up the person who cancels.
    void connected.then((socket) => {
      if (!socket.ok) {
        cancelTimeout();
        return channel.#add({ type: "closed" });
      }
      channel.#socket = socket.value;
      socket.value.send(encodeMessage(open));
    });
    return channel;
  }

  #read(text: string) {
    const event = parsePairingEvent(text);
    if (!event.ok) return this.#add({ type: "error", ...event.error });
    if (event.value.type === "unknown") return;
    const lastSent = this.#lastSent;
    if (event.value.type === "error" && event.value.code === "UNAVAILABLE" && lastSent) {
      // The other device is reconnecting. Nothing was used up, so the same message works again.
      this.#clock.schedule(RETRY_MS, () => this.#socket?.send(encodeMessage(lastSent)));
      return;
    }
    this.#add(event.value);
  }

  #add(event: ChannelEvent) {
    if (this.#waiting) this.#waiting(event);
    else this.#events.push(event);
    this.#waiting = null;
  }

  next(): Promise<ChannelEvent> {
    const event = this.#events.shift();
    if (event) return Promise.resolve(event);
    return new Promise((resolve) => {
      this.#waiting = resolve;
    });
  }

  send(message: PairingMessage) {
    this.#lastSent = message;
    this.#socket?.send(encodeMessage(message));
  }

  close() {
    this.#socket?.close();
  }
}
