import { env, exports } from "cloudflare:workers";
import { formatCode, ok, parseCode, RECOVERY_CODE, REGISTRATION_KEY } from "@sharely/core";
import { createRecoveryCode } from "@sharely/crypto";
import { type RelayAddress, VirtualDevice } from "@sharely/testing";
import { hmac } from "../src/security/hash.ts";

/** Each transport is another person: request limits count by address. */
export function createRelay(address = randomAddress()): RelayAddress {
  const call = (path: string, init: RequestInit & { headers?: Record<string, string> }) =>
    exports.default.fetch(
      new Request(`https://relay.test${path}`, {
        ...init,
        headers: { "CF-Connecting-IP": address, ...init.headers },
      }),
    );
  const transport: RelayAddress["transport"] = {
    async request({ method, path, headers = {}, body }) {
      const length =
        typeof body === "string" ? new TextEncoder().encode(body).length : body?.length;
      const response = await call(path, {
        method,
        headers: { ...headers, ...(length === undefined ? {} : { "Content-Length": `${length}` }) },
        body: body ?? null,
      });
      return ok({ status: response.status, body: new Uint8Array(await response.arrayBuffer()) });
    },
    async connect(path, listener) {
      const { webSocket, status } = await call(path, { headers: { Upgrade: "websocket" } });
      if (!webSocket) throw new Error(`no connection: ${status}`); // Tests look for the status.
      webSocket.addEventListener("message", ({ data }) => listener.onMessage(String(data)));
      webSocket.addEventListener("close", ({ code }) => listener.onClose(code));
      webSocket.accept();
      return ok({ send: (text) => webSocket.send(text), close: () => webSocket.close(1000) });
    },
  };
  return { transport, audience: env.AUDIENCE };
}

const randomAddress = () => `10.${[...crypto.getRandomValues(new Uint8Array(3))].join(".")}`;

interface KeyOptions {
  maxUses?: number;
  expiresAt?: number | null;
  revokedAt?: number | null;
}

export async function createRegistrationKey(options: KeyOptions = {}): Promise<string> {
  const { maxUses = 1, expiresAt = null, revokedAt = null } = options;
  // The same alphabet, so the start of a recovery code will do.
  const body = (parseCode(RECOVERY_CODE, createRecoveryCode()) ?? "").slice(0, 16);
  await env.DB.prepare(
    `INSERT INTO registration_keys (id, key_hash, memo, max_uses, created_at, expires_at, revoked_at)
     VALUES (?, ?, 'test', ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      await hmac(env.REGISTRATION_KEY_PEPPER, body),
      maxUses,
      Date.now(),
      expiresAt,
      revokedAt,
    )
    .run();
  return formatCode(REGISTRATION_KEY, body);
}

export async function createSpace(): Promise<VirtualDevice> {
  const device = await VirtualDevice.createSpace(createRelay(), await createRegistrationKey());
  await device.connect();
  return device;
}

export const spaceOf = ({ spaceId }: VirtualDevice) => env.SPACES.getByName(spaceId);

export const randomFile = (size: number) => {
  const bytes = new Uint8Array(size);
  for (let start = 0; start < size; start += 65_536) {
    crypto.getRandomValues(bytes.subarray(start, start + 65_536));
  }
  return bytes;
};

export const textOf = (content: { kind: string }) => ("text" in content ? content.text : undefined);
