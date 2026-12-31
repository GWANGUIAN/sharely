import type { TransportSocket, Unsubscribe } from "@sharely/platform";
import {
  type ClientMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type ProtocolError,
  parseServerMessage,
  type ServerMessage,
} from "@sharely/protocol";
import { createObservable, type Observable } from "./observable.ts";
import type { ClientPorts } from "./ports.ts";
import { reconnectDelay } from "./reconnect-delay.ts";
import type { TokenSource } from "./relay-http.ts";

export type StopReason =
  | "not-started"
  | "closed"
  /** The same device connected somewhere else, such as a second window. `start` takes it back. */
  | "replaced"
  /** Another device removed this one, or the whole space is gone. */
  | "removed"
  | "upgrade-required"
  /** The relay showed a list of devices that no device of the space has signed. */
  | "untrusted";

export type ConnectionState =
  /** `retryAt` is the time of the next attempt. */
  | { step: "disconnected"; retryAt: number }
  | { step: "connecting" }
  | { step: "authenticating" }
  | { step: "syncing" }
  | { step: "ready" }
  /** Nothing happens until `start`. */
  | { step: "stopped"; reason: StopReason };

type Welcome = Extract<ServerMessage, { type: "auth.ok" }>;

export interface ConnectionHandler {
  /** Signs in to the relay. */
  authenticate(challenge: string): Promise<ClientMessage>;
  /** Syncing starts. It ends when the handler calls `markReady`. */
  onWelcome(welcome: Welcome): Promise<void>;
  /** Gets one message after the other. */
  onMessage(message: ServerMessage): Promise<void>;
  /** The connection is gone. `isSilent` when it was dead without anyone noticing. */
  onLost(isSilent: boolean): void;
}

const CONNECT_MS = 10_000;
const AUTH_MS = 10_000;
const SYNC_MS = 30_000;
const HEARTBEAT_MS = 30_000;
const PONG_MS = 10_000;
/** After waking up, the connection is probably dead, and the person is probably waiting. */
const WAKE_PONG_MS = 3_000;
/** An attempt younger than this was made by the event just before this one. */
const YOUNG_MS = 2_000;
const TOKEN_MARGIN_MS = 60_000;
/** Trying again would not help. */
const FINAL_ERRORS: readonly string[] = ["DEVICE_REVOKED", "SPACE_NOT_FOUND", "UPGRADE_REQUIRED"];

/** One attempt to connect, and what comes of it. Whatever an old one still says is ignored. */
interface Session {
  startedAt: number;
  socket: TransportSocket | null;
  work: Promise<void>;
  /** Ends the session if the next step takes too long. */
  cancelDeadline: Unsubscribe;
  cancelHeartbeat: Unsubscribe;
}

const nothing = () => undefined;

/** Keeps one connection to the relay, whatever happens to the network. */
export class Connection implements TokenSource {
  readonly state: Observable<ConnectionState>;
  readonly #state = createObservable<ConnectionState>({ step: "stopped", reason: "not-started" });
  readonly #ports: ClientPorts;
  readonly #path: string;
  readonly #handler: ConnectionHandler;
  #session: Session | null = null;
  #cancelRetry: Unsubscribe = nothing;
  #attempt = 0;
  #isLeaving = false;
  #access: { token: string; expiresAt: number } | null = null;
  #tokenWaiters: ((token: string | null) => void)[] = [];

  constructor(ports: ClientPorts, spaceId: string, handler: ConnectionHandler) {
    this.#ports = ports;
    this.#path = `/v1/spaces/${spaceId}/socket`;
    this.#handler = handler;
    this.state = this.#state;
  }

  get isReady() {
    return this.#state.get().step === "ready";
  }

  start() {
    if (this.#state.get().step !== "stopped") return;
    this.#isLeaving = false;
    this.#attempt = 0;
    this.#connect();
  }

  stop(reason: StopReason) {
    this.#end(false);
    this.#state.set({ step: "stopped", reason });
  }

  /** The app came to the front, or the network changed. */
  wake() {
    const { step } = this.#state.get();
    if (step === "stopped") return;
    if (step === "ready") return this.#probe(WAKE_PONG_MS);
    const age = this.#ports.clock.now() - (this.#session?.startedAt ?? 0);
    if (step !== "disconnected" && age < YOUNG_MS) return;
    this.#attempt = 0;
    this.#end(false);
    this.#connect();
  }

  /** Ends the connection and tries again later. */
  drop(options: { waitMs?: number | undefined; isSilent?: boolean } = {}) {
    const { waitMs = 0, isSilent = false } = options;
    this.#end(isSilent);
    const delay = isSilent ? 0 : reconnectDelay(this.#attempt, this.#ports.random);
    this.#attempt += 1;
    this.#retryIn(Math.max(waitMs, delay));
  }

  #retryIn(ms: number) {
    this.#cancelRetry = this.#ports.clock.schedule(ms, () => this.#connect());
    this.#state.set({ step: "disconnected", retryAt: this.#ports.clock.now() + ms });
  }

  #end(isSilent: boolean) {
    const session = this.#session;
    this.#session = null;
    this.#cancelRetry();
    this.#cancelRetry = nothing;
    if (!session) return;
    session.cancelDeadline();
    session.cancelHeartbeat();
    session.socket?.close();
    for (const resolve of this.#tokenWaiters.splice(0)) resolve(null);
    this.#handler.onLost(isSilent);
  }

  #connect() {
    const { clock, relay } = this.#ports;
    const session: Session = {
      startedAt: clock.now(),
      socket: null,
      work: Promise.resolve(),
      cancelDeadline: nothing,
      cancelHeartbeat: nothing,
    };
    this.#cancelRetry();
    this.#session = session;
    this.#state.set({ step: "connecting" });
    this.#expect(session, CONNECT_MS);
    const opening = relay.transport.connect(this.#path, {
      onMessage: (text) => this.#receive(session, text),
      onClose: (code) => this.#closed(session, code),
    });
    this.#then(session, async () => {
      const opened = await opening;
      if (session !== this.#session) {
        if (opened.ok) opened.value.close();
        return;
      }
      if (!opened.ok) return this.drop();
      session.socket = opened.value;
      this.#state.set({ step: "authenticating" });
      this.#expect(session, AUTH_MS);
    });
  }

  /** Runs after everything that this session was given before. */
  #then(session: Session, work: () => Promise<void> | void) {
    session.work = session.work.then(work).catch((error: unknown) => {
      this.#ports.onProblem({ kind: "unexpected", error });
      if (session === this.#session) this.drop();
    });
  }

  #expect(session: Session, ms: number) {
    session.cancelDeadline();
    session.cancelDeadline = this.#ports.clock.schedule(ms, () => this.drop());
  }

  #closed(session: Session, code: number) {
    // After the messages that came before it, because they say why.
    this.#then(session, () => {
      if (session !== this.#session) return;
      if (code === 4001) this.stop("replaced");
      // With the last device, the whole space is gone. Nobody would be there to refuse this one.
      else if (code === 1000 && this.#isLeaving) this.stop("removed");
      else this.drop();
    });
  }

  #receive(session: Session, text: string) {
    if (session !== this.#session) return;
    if (this.isReady) this.#beat(session);
    if (text === "pong") {
      this.#attempt = 0; // This connection has lasted.
      return;
    }
    this.#then(session, () =>
      session === this.#session ? this.#handle(session, text) : undefined,
    );
  }

  async #handle(session: Session, text: string): Promise<void> {
    const parsed = parseServerMessage(text);
    if (!parsed.ok) return this.#fail(parsed.error);
    const message = parsed.value;
    switch (message.type) {
      case "unknown":
        return;
      case "auth.challenge": {
        if (message.minimumVersion > PROTOCOL_VERSION) return this.stop("upgrade-required");
        const answer = await this.#handler.authenticate(message.challenge);
        if (session === this.#session) this.send(answer);
        return;
      }
      case "auth.ok":
        this.#access = { token: message.token, expiresAt: message.tokenExpiresAt };
        this.#state.set({ step: "syncing" });
        this.#expect(session, SYNC_MS);
        return this.#handler.onWelcome(message);
      case "token.new":
        this.#access = { token: message.token, expiresAt: message.tokenExpiresAt };
        for (const resolve of this.#tokenWaiters.splice(0)) resolve(message.token);
        return;
      case "error": {
        const isFinal = FINAL_ERRORS.includes(message.code);
        if (isFinal || this.#state.get().step === "authenticating") return this.#fail(message);
        return this.#handler.onMessage(message);
      }
      default:
        return this.#handler.onMessage(message);
    }
  }

  /** What the relay says before it closes. Its close event can come much later, or never. */
  #fail({ code, retryAfterMs }: Pick<ProtocolError, "code" | "retryAfterMs">) {
    if (code === "DEVICE_REVOKED" || code === "SPACE_NOT_FOUND") return this.stop("removed");
    if (code === "UPGRADE_REQUIRED") return this.stop("upgrade-required");
    this.#ports.onProblem({ kind: "relay-error", code });
    this.drop({ waitMs: retryAfterMs });
  }

  /** Syncing goes on: the relay gets the full time again. */
  extendSync() {
    if (this.#session) this.#expect(this.#session, SYNC_MS);
  }

  markReady() {
    const session = this.#session;
    if (!session) return;
    session.cancelDeadline();
    this.#state.set({ step: "ready" });
    if (session === this.#session) this.#beat(session);
  }

  /** Asks the relay to take this device out. It answers by hanging up. */
  leave() {
    this.#isLeaving = true;
    this.send({ type: "device.leave" });
  }

  send(message: ClientMessage) {
    this.#session?.socket?.send(encodeMessage(message));
  }

  /** Plans the next question whether the connection is alive. Any message is an answer. */
  #beat(session: Session) {
    session.cancelHeartbeat();
    session.cancelHeartbeat = this.#ports.clock.schedule(HEARTBEAT_MS, () => this.#probe(PONG_MS));
  }

  #probe(ms: number) {
    const session = this.#session;
    if (!session) return;
    session.cancelHeartbeat();
    session.socket?.send("ping");
    session.cancelHeartbeat = this.#ports.clock.schedule(ms, () => this.drop({ isSilent: true }));
  }

  async token(isRefused = false): Promise<string | null> {
    const { clock } = this.#ports;
    const access = this.#access;
    if (!isRefused && access && access.expiresAt - TOKEN_MARGIN_MS > clock.now()) {
      return access.token;
    }
    if (!this.isReady) return null;
    return new Promise((resolve) => {
      this.#tokenWaiters.push(resolve);
      if (this.#tokenWaiters.length === 1) this.send({ type: "token.request" });
    });
  }
}
