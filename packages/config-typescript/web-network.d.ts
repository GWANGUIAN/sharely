// What Node, browsers and Workers share for timers and the network. For `platform`, `client` and
// `testing`, which must run in all of them. See web-crypto.d.ts.

interface AbortSignal {
  readonly aborted: boolean;
  addEventListener(type: "abort", listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: "abort", listener: () => void): void;
}

declare class AbortController {
  readonly signal: AbortSignal;
  abort(): void;
}

declare function setTimeout(run: () => void, ms?: number): number;
declare function clearTimeout(timer: number): void;

declare function fetch(
  address: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string | Uint8Array<ArrayBuffer> | null;
    signal: AbortSignal | null;
  },
): Promise<{ readonly status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

declare class WebSocket {
  constructor(address: string);
  send(text: string): void;
  close(code?: number): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "close", listener: (event: { code: number }) => void): void;
  addEventListener(type: "error" | "open", listener: () => void): void;
}
