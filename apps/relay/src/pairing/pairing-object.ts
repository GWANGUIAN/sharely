import { DurableObject } from "cloudflare:workers";
import {
  encodeMessage,
  type PairingMessage,
  type ProtocolError,
  parsePairingMessage,
  parsePairingOpen,
  protocolError,
} from "@sharely/protocol";
import { replyToClose } from "../close-reply.ts";
import { CLOSE, PAIRING_TRIES } from "../config.ts";
import { logError } from "../log.ts";
import { OpeningTimers } from "../opening-timers.ts";
import { fail, type Outcome } from "../outcome.ts";
import { releaseCode } from "../repositories/pairing-codes.ts";
import { randomToken, sha256 } from "../security/hash.ts";

interface Room {
  pairingId: string;
  codeHash: string;
  ticketHash: string;
  expiresAt: number;
  /** How often someone looked up the six digits. */
  tries: number;
  /** A guest that has sent its first message uses up the code and the QR code. */
  stage: "open" | "taken" | "welcomed";
}

type Role = "host" | "guest";
type ConnectionState = { step: "opening" } | { step: "open"; role: Role } | { step: "closed" };

const SENDER: Record<PairingMessage["type"], readonly Role[]> = {
  "pair.join": ["guest"],
  "pair.commit": ["guest"],
  "pair.host": ["host"],
  "pair.reveal": ["guest"],
  "pair.welcome": ["host"],
  "pair.abort": ["host", "guest"],
};
const MAX_MESSAGE_LENGTH = 128 * 1024;
const MAX_CONNECTIONS = 10;

/**
 * Passes messages between a connected device and a new one, for two minutes at most. The two devices
 * check each other. This object only keeps strangers from getting in the way.
 */
export class PairingObject extends DurableObject<Env> {
  readonly #opening = new OpeningTimers();

  #room(): Room | null {
    return this.ctx.storage.kv.get<Room>("room") ?? null;
  }

  #save(room: Room) {
    this.ctx.storage.kv.put("room", room);
  }

  /** Returns the ticket of the host. */
  async create(pairingId: string, codeHash: string, expiresAt: number): Promise<string> {
    const ticket = randomToken();
    const ticketHash = await sha256(ticket);
    this.#save({ pairingId, codeHash, ticketHash, expiresAt, tries: 0, stage: "open" });
    await this.ctx.storage.setAlarm(expiresAt);
    return ticket;
  }

  /** Counts a lookup of the six digits. */
  async find(): Promise<Outcome<void>> {
    const room = this.#room();
    if (room?.stage !== "open") return fail("PAIRING_NOT_FOUND");
    if (room.tries >= PAIRING_TRIES) {
      await this.#end(protocolError("PAIRING_CODE_REVOKED"));
      return fail("PAIRING_NOT_FOUND");
    }
    this.#save({ ...room, tries: room.tries + 1 });
    return { ok: true, value: undefined };
  }

  override async fetch(): Promise<Response> {
    if (!this.#room()) return Response.json(protocolError("PAIRING_NOT_FOUND"), { status: 404 });
    if (this.ctx.getWebSockets().length >= MAX_CONNECTIONS) {
      return Response.json(protocolError("RATE_LIMITED"), { status: 429 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    this.#setState(server, { step: "opening" });
    this.#opening.start(server, () =>
      this.#close(server, CLOSE.tooSlow, protocolError("UNAUTHORIZED")),
    );
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, text: string | ArrayBuffer): Promise<void> {
    try {
      this.#opening.stop(socket);
      const state = this.#stateOf(socket);
      if (state.step === "closed") return;
      if (typeof text !== "string" || text.length > MAX_MESSAGE_LENGTH) {
        return this.#close(socket, CLOSE.invalid, protocolError("INVALID_MESSAGE"));
      }
      if (state.step === "opening") await this.#open(socket, text);
      else await this.#pass(socket, state.role, text);
    } catch (error) {
      logError("pairing.message_failed", error);
      this.#close(socket, CLOSE.invalid, protocolError("UNAVAILABLE"));
    }
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    replyToClose(socket);
    this.#opening.stop(socket);
    const state = this.#stateOf(socket);
    this.#setState(socket, { step: "closed" });
    const room = this.#room();
    if (state.step !== "open" || !room) return;
    // Before a guest has taken the code, either side may come back.
    if (room.stage === "open") return;
    // After the welcome, a guest that leaves is simply finished. It sends `pair.abort` to refuse.
    if (room.stage === "taken") this.#sendTo(other(state.role), { type: "pair.abort" });
    await this.#end();
  }

  override webSocketError(socket: WebSocket): Promise<void> {
    return this.webSocketClose(socket);
  }

  override async alarm(): Promise<void> {
    if (this.#room()) await this.#end(protocolError("PAIRING_EXPIRED"));
  }

  async #open(socket: WebSocket, text: string) {
    const message = parsePairingOpen(text);
    if (!message.ok) return this.#close(socket, CLOSE.invalid, message.error);
    if (message.value.type === "unknown") {
      return this.#close(socket, CLOSE.invalid, protocolError("INVALID_MESSAGE"));
    }
    const ticketHash = message.value.role === "host" ? await sha256(message.value.ticket) : null;
    const { role } = message.value;
    const room = this.#room();
    const isWelcome = role === "host" ? room?.ticketHash === ticketHash : room?.stage === "open";
    if (!isWelcome || this.#find(role)) {
      return this.#close(socket, CLOSE.refused, protocolError("PAIRING_NOT_FOUND"));
    }
    this.#setState(socket, { step: "open", role });
    this.#send(socket, encodeMessage({ type: "pair.opened" }));
  }

  async #pass(socket: WebSocket, role: Role, text: string) {
    const message = parsePairingMessage(text);
    if (!message.ok) return this.#close(socket, CLOSE.invalid, message.error);
    const room = this.#room();
    if (message.value.type === "unknown" || !room) return;
    if (!SENDER[message.value.type].includes(role)) {
      return this.#close(socket, CLOSE.invalid, protocolError("INVALID_MESSAGE"));
    }
    const receiver = this.#find(other(role));
    if (!receiver) {
      // The other device is reconnecting. Nothing was used up, so the same step can be tried again.
      return this.#send(socket, encodeMessage({ type: "error", ...protocolError("UNAVAILABLE") }));
    }
    // As it came: a newer app may add fields that this relay does not know.
    this.#send(receiver, text);
    if (message.value.type === "pair.abort") return this.#end();
    if (message.value.type === "pair.welcome") return this.#save({ ...room, stage: "welcomed" });
    if (room.stage === "open" && role === "guest") {
      this.#save({ ...room, stage: "taken" });
      await releaseCode(this.env.DB, room.codeHash, room.pairingId);
    }
  }

  #stateOf(socket: WebSocket): ConnectionState {
    // Only `#setState` writes this value.
    return (socket.deserializeAttachment() as ConnectionState | null) ?? { step: "closed" };
  }

  #setState(socket: WebSocket, state: ConnectionState) {
    socket.serializeAttachment(state);
  }

  #find(role: Role): WebSocket | undefined {
    return this.ctx.getWebSockets().find((socket) => {
      const state = this.#stateOf(socket);
      return state.step === "open" && state.role === role;
    });
  }

  #send(socket: WebSocket, text: string) {
    try {
      socket.send(text);
    } catch {
      // The connection is gone already. `webSocketClose` tells the other side.
    }
  }

  #sendTo(role: Role, message: PairingMessage) {
    const socket = this.#find(role);
    if (socket) this.#send(socket, encodeMessage(message));
  }

  #close(socket: WebSocket, code: number, error?: ProtocolError) {
    if (error) this.#send(socket, encodeMessage({ type: "error", ...error }));
    this.#setState(socket, { step: "closed" });
    socket.close(code);
  }

  async #end(error?: ProtocolError) {
    const room = this.#room();
    for (const socket of this.ctx.getWebSockets()) {
      if (this.#stateOf(socket).step !== "closed") this.#close(socket, CLOSE.done, error);
    }
    if (room) await releaseCode(this.env.DB, room.codeHash, room.pairingId);
    await this.ctx.storage.deleteAll();
  }
}

const other = (role: Role): Role => (role === "host" ? "guest" : "host");
