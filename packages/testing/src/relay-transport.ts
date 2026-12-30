import type { Result } from "@sharely/core";
import {
  type Bytes,
  type ClientMessage,
  encodeMessage,
  type PairingMessage,
  type PairingOpen,
  type ProtocolError,
  type UnknownMessage,
} from "@sharely/protocol";

export interface RelayRequest {
  method: "DELETE" | "GET" | "POST" | "PUT";
  path: string;
  headers?: Record<string, string>;
  body?: string | Bytes;
}

export interface RelayListener {
  onMessage(text: string): void;
  onClose(code: number): void;
}

/** How a virtual device reaches the relay: over the network, or directly inside the test runtime. */
export interface RelayTransport {
  request(request: RelayRequest): Promise<{ status: number; body: Bytes }>;
  connect(
    path: string,
    listener: RelayListener,
  ): Promise<{ send(text: string): void; close(): void }>;
}

/** The relay refused something. The message is the error code. */
export class RelayError extends Error {
  readonly error: ProtocolError;
  constructor(error: ProtocolError) {
    super(error.code);
    this.name = "RelayError";
    this.error = error;
  }
}

type Outgoing = ClientMessage | PairingMessage | PairingOpen;

interface Waiter<Message> {
  types: readonly string[];
  resolve(message: Message): void;
  reject(error: Error): void;
}

/** A connection whose messages are read one by one. What nobody asked for yet waits in a queue. */
export class RelayChannel<Message extends { type: string }> {
  /** The close code, once the relay has closed the connection. */
  readonly closed: Promise<number>;
  readonly #parse: (text: string) => Result<Message | UnknownMessage, ProtocolError>;
  #queue: Message[] = [];
  #waiters: Waiter<Message>[] = [];
  #closeCode: number | null = null;
  #setClosed: (code: number) => void = () => undefined;
  #socket: { send(text: string): void; close(): void } | null = null;

  private constructor(parse: (text: string) => Result<Message | UnknownMessage, ProtocolError>) {
    this.#parse = parse;
    this.closed = new Promise((resolve) => {
      this.#setClosed = resolve;
    });
  }

  static async open<Message extends { type: string }>(
    transport: RelayTransport,
    path: string,
    parse: (text: string) => Result<Message | UnknownMessage, ProtocolError>,
  ): Promise<RelayChannel<Message>> {
    const channel = new RelayChannel(parse);
    channel.#socket = await transport.connect(path, {
      onMessage: (text) => channel.#receive(text),
      onClose: (code) => {
        channel.#closeCode = code;
        channel.#setClosed(code);
        for (const { reject } of channel.#waiters.splice(0)) reject(closedError(code));
      },
    });
    return channel;
  }

  send(message: Outgoing) {
    this.sendText(encodeMessage(message));
  }

  sendText(text: string) {
    this.#socket?.send(text);
  }

  close() {
    this.#socket?.close();
  }

  /** The next message of one of these types. Fails if the relay reports an error or closes instead. */
  next<Type extends Message["type"]>(...types: Type[]): Promise<Extract<Message, { type: Type }>> {
    type Wanted = Extract<Message, { type: Type }>;
    const index = this.#queue.findIndex((queued) => ends(queued, types));
    const [message] = index === -1 ? [] : this.#queue.splice(index, 1);
    return new Promise<Wanted>((resolve, reject) => {
      const settle = (found: Message) => {
        // `ends` lets through only the wanted type and errors.
        if ((types as string[]).includes(found.type)) resolve(found as Wanted);
        else reject(new RelayError(found as unknown as ProtocolError));
      };
      if (message) settle(message);
      else if (this.#closeCode !== null) reject(closedError(this.#closeCode));
      else this.#waiters.push({ types, resolve: settle, reject });
    });
  }

  #receive(text: string) {
    const parsed = this.#parse(text);
    if (!parsed.ok) throw new Error(`the relay sent an invalid message: ${parsed.error.code}`);
    if (parsed.value.type === "unknown") return;
    const message = parsed.value as Message; // Every other type is a known one.
    const index = this.#waiters.findIndex(({ types }) => ends(message, types));
    const [waiter] = index === -1 ? [] : this.#waiters.splice(index, 1);
    if (waiter) waiter.resolve(message);
    else this.#queue.push(message);
  }
}

const ends = (message: { type: string }, wanted: readonly string[]) =>
  wanted.includes(message.type) || message.type === "error";
const closedError = (code: number) => new Error(`the relay closed the connection (${code})`);
