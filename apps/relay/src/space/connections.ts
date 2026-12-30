import { encodeMessage, type ProtocolError, type ServerMessage } from "@sharely/protocol";
import { CLOSE } from "../config.ts";

/** Stays with the connection while the object sleeps. */
export type ConnectionState =
  | { step: "challenged"; challenge: string }
  | { step: "checking" }
  | { step: "ready"; deviceId: string }
  | { step: "closed" };

const BURST = 300;
const PER_SECOND = 20;

/** The WebSockets of one space. */
export class Connections {
  readonly #ctx: DurableObjectState;
  /** Lost when the object sleeps, but it only sleeps while nobody sends. */
  readonly #budgets = new WeakMap<WebSocket, { left: number; at: number }>();

  constructor(ctx: DurableObjectState) {
    this.#ctx = ctx;
  }

  stateOf(socket: WebSocket): ConnectionState {
    // Only `setState` writes this value.
    return (socket.deserializeAttachment() as ConnectionState | null) ?? { step: "closed" };
  }

  setState(socket: WebSocket, state: ConnectionState) {
    socket.serializeAttachment(state);
  }

  countUnready(): number {
    return this.#ctx.getWebSockets().filter((socket) => {
      const { step } = this.stateOf(socket);
      return step === "challenged" || step === "checking";
    }).length;
  }

  /** Every connection that belongs to a device now. */
  *ready(): Generator<{ socket: WebSocket; deviceId: string }> {
    for (const socket of this.#ctx.getWebSockets()) {
      const state = this.stateOf(socket);
      if (state.step === "ready") yield { socket, deviceId: state.deviceId };
    }
  }

  online(): string[] {
    return [...new Set([...this.ready()].map(({ deviceId }) => deviceId))];
  }

  send(socket: WebSocket, message: ServerMessage) {
    try {
      socket.send(encodeMessage(message));
    } catch {
      // The connection is gone already. The device gets what it missed when it comes back.
    }
  }

  /** `deviceIds` leaves out everyone else. */
  broadcast(message: ServerMessage, deviceIds?: readonly string[]) {
    for (const { socket, deviceId } of this.ready()) {
      if (!deviceIds || deviceIds.includes(deviceId)) this.send(socket, message);
    }
  }

  fail(socket: WebSocket, error: ProtocolError) {
    this.send(socket, { type: "error", ...error });
  }

  close(socket: WebSocket, code: number, error?: ProtocolError) {
    if (error) this.fail(socket, error);
    this.setState(socket, { step: "closed" });
    socket.close(code);
  }

  closeDevice(deviceId: string, code: number, error?: ProtocolError, except?: WebSocket) {
    for (const connection of [...this.ready()]) {
      if (connection.deviceId === deviceId && connection.socket !== except) {
        this.close(connection.socket, code, error);
      }
    }
  }

  closeAll(error?: ProtocolError) {
    for (const socket of this.#ctx.getWebSockets()) this.close(socket, CLOSE.refused, error);
  }

  /** Milliseconds to wait, or 0 when the device may go on. */
  waitFor(socket: WebSocket, now: number): number {
    const before = this.#budgets.get(socket) ?? { left: BURST, at: now };
    const left = Math.min(BURST, before.left + ((now - before.at) / 1000) * PER_SECOND);
    if (left < 1) return Math.ceil(((1 - left) / PER_SECOND) * 1000);
    this.#budgets.set(socket, { left: left - 1, at: now });
    return 0;
  }
}
