import type { RelayTransport } from "@sharely/testing";

/** Reaches a relay over the network. */
export function createNodeTransport(address: string): RelayTransport {
  return {
    async request({ method, path, headers = {}, body }) {
      const init: RequestInit = { method, headers };
      if (body !== undefined) init.body = body;
      const response = await fetch(address + path, init);
      return { status: response.status, body: new Uint8Array(await response.arrayBuffer()) };
    },
    connect(path, listener) {
      const socket = new WebSocket(address.replace(/^http/, "ws") + path);
      socket.addEventListener("message", ({ data }) => listener.onMessage(String(data)));
      socket.addEventListener("close", ({ code }) => listener.onClose(code));
      return new Promise((resolve, reject) => {
        // Fails only what is still opening: after that, the close event says how it ended.
        socket.addEventListener("error", (event) => {
          const cause = event instanceof ErrorEvent ? event.message : "";
          reject(new Error(`no connection to ${path} ${cause}`));
        });
        socket.addEventListener("open", () =>
          resolve({ send: (text) => socket.send(text), close: () => socket.close(1000) }),
        );
      });
    },
  };
}
