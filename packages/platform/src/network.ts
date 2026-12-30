import { err, ok, type Result } from "@sharely/core";

export interface TransportRequest {
  method: "DELETE" | "GET" | "POST" | "PUT";
  path: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array<ArrayBuffer>;
  signal?: AbortSignal;
}

export interface TransportResponse {
  status: number;
  body: Uint8Array<ArrayBuffer>;
}

/** `unreachable` does not tell whether the server got the request: only its answer is missing. */
export type TransportError = "unreachable" | "aborted";

export interface SocketListener {
  onMessage(text: string): void;
  /** Called once. A connection that just went dead may never tell. */
  onClose(code: number): void;
}

export interface TransportSocket {
  send(text: string): void;
  close(): void;
}

/** The way to one server. */
export interface TransportPort {
  request(request: TransportRequest): Promise<Result<TransportResponse, TransportError>>;
  connect(path: string, listener: SocketListener): Promise<Result<TransportSocket, "unreachable">>;
}

/** Works wherever `fetch` and `WebSocket` exist, which is every app and Node. */
export function createWebTransport(address: string): TransportPort {
  return {
    async request({ method, path, headers = {}, body = null, signal = null }) {
      try {
        const response = await fetch(address + path, { method, headers, body, signal });
        const bytes = new Uint8Array(await response.arrayBuffer());
        return ok({ status: response.status, body: bytes });
      } catch {
        // `fetch` throws the same for every reason, and does not say which one it was.
        return err(signal?.aborted ? "aborted" : "unreachable");
      }
    },
    connect(path, listener) {
      const socket = new WebSocket(address.replace(/^http/, "ws") + path);
      socket.addEventListener("message", ({ data }) => listener.onMessage(String(data)));
      return new Promise((resolve) => {
        let isOpen = false;
        socket.addEventListener("open", () => {
          isOpen = true;
          resolve(
            ok({ send: (text: string) => socket.send(text), close: () => socket.close(1000) }),
          );
        });
        // A close event always follows an error, and says how it ended.
        socket.addEventListener("close", ({ code }) => {
          if (isOpen) listener.onClose(code);
          else resolve(err("unreachable"));
        });
      });
    },
  };
}
