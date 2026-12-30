import { PAIRING_MS } from "@sharely/core";
import type { ClockPort } from "@sharely/platform";
import {
  type PairingResponse,
  parsePairingMessage,
  parsePairingOpen,
  protocolError,
} from "@sharely/protocol";
import type { FakeConnection } from "./connection.ts";

type Role = "host" | "guest";
const other = (role: Role): Role => (role === "host" ? "guest" : "host");

/** Passes messages between two devices, as `PairingObject` does. */
export class FakePairing {
  readonly response: PairingResponse;
  stage: "open" | "taken" | "welcomed" | "ended" = "open";
  readonly #sides = new Map<Role, FakeConnection>();

  constructor(clock: ClockPort, code: string) {
    const pairingId = crypto.randomUUID();
    const expiresAt = clock.now() + PAIRING_MS;
    this.response = { pairingId, code, ticket: "T".repeat(42).concat("A"), expiresAt };
    clock.schedule(PAIRING_MS, () => this.#end("PAIRING_EXPIRED"));
  }

  open(connection: FakeConnection) {
    let role: Role | null = null;
    const receive = (text: string) => {
      if (role === null) role = this.#enter(connection, text);
      else this.#pass(connection, role, text);
    };
    const onClose = () => {
      if (role === null || this.#sides.get(role) !== connection) return;
      this.#sides.delete(role);
      if (this.stage === "open" || this.stage === "ended") return;
      if (this.stage === "taken") this.#sides.get(other(role))?.send({ type: "pair.abort" });
      this.#end();
    };
    return { receive, onClose };
  }

  #enter(connection: FakeConnection, text: string): Role | null {
    const message = parsePairingOpen(text);
    if (!message.ok || message.value.type === "unknown") {
      connection.close(4002, protocolError("INVALID_MESSAGE"));
      return null;
    }
    const open = message.value;
    const mayEnter =
      open.role === "host" ? open.ticket === this.response.ticket : this.stage === "open";
    if (!mayEnter || this.#sides.has(open.role) || this.stage === "ended") {
      connection.close(4003, protocolError("PAIRING_NOT_FOUND"));
      return null;
    }
    this.#sides.set(open.role, connection);
    connection.send({ type: "pair.opened" });
    return open.role;
  }

  #pass(connection: FakeConnection, role: Role, text: string) {
    const message = parsePairingMessage(text);
    if (!message.ok) return connection.close(4002, message.error);
    const receiver = this.#sides.get(other(role));
    if (!receiver) return connection.send({ type: "error", ...protocolError("UNAVAILABLE") });
    receiver.sendText(text);
    if (message.value.type === "pair.abort") this.#end();
    else if (message.value.type === "pair.welcome") this.stage = "welcomed";
    else if (role === "guest") this.stage = "taken";
  }

  #end(code?: "PAIRING_EXPIRED") {
    if (this.stage === "ended") return;
    this.stage = "ended";
    for (const side of this.#sides.values()) side.close(1000, code && protocolError(code));
  }
}
