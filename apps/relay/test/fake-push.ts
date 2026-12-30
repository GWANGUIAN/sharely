import {
  type Bytes,
  concatBytes,
  fromBase64Url,
  fromUtf8,
  type PushAddress,
  parseBody,
  pushMessageSchema,
  toBase64Url,
  toUtf8,
} from "@sharely/protocol";
import { unwrap } from "@sharely/testing";
import { onTestFinished, vi } from "vitest";

export interface SentPush {
  url: string;
  headers: Headers;
  /** As sent. For a browser this is encrypted. */
  body: Bytes;
}

/** May throw, as `fetch` does when nobody answers. */
export type Answer = () => Response;

export const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
export const fcmError = (status: number, errorCode: string) =>
  Response.json({ error: { code: status, details: [{ errorCode }] } }, { status });

export const appleError = (status: number, reason: string) => Response.json({ reason }, { status });

/** Takes the place of Google and Apple. Refuses to let a test call anyone else. */
export function fakePushServices() {
  const pushes: SentPush[] = [];
  const tokenRequests: string[] = [];
  /**
   * Answers of the services, used up one after the other. After that everything succeeds. Functions,
   * because an object can only read a response that was made while it was asking.
   */
  const answers: Answer[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    if (request.url === GOOGLE_TOKEN) {
      tokenRequests.push(await request.text());
      const access_token = `google-access-${tokenRequests.length}`;
      return Response.json({ access_token, expires_in: 3599, token_type: "Bearer" });
    }
    const { host } = new URL(request.url);
    if (host !== "fcm.googleapis.com" && host !== "web.push.apple.com") {
      throw new Error("a test called a real address");
    }
    const body = new Uint8Array(await request.arrayBuffer());
    pushes.push({ url: request.url, headers: request.headers, body });
    const answer = answers.shift();
    return answer ? answer() : new Response("{}", { status: 200 });
  });
  onTestFinished(() => spy.mockRestore());
  return { pushes, tokenRequests, answers };
}

export const phoneAddress = (installationId = "c".repeat(22)): PushAddress => ({
  kind: "fcm",
  installationId,
});

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;

/** A browser that can open what it is sent. Written apart from the code that encrypts. */
export async function createBrowser(path = crypto.randomUUID()) {
  const keys = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);
  const own = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const address: PushAddress = {
    kind: "web-push",
    endpoint: `https://web.push.apple.com/${path}`,
    p256dh: toBase64Url(own),
    auth: toBase64Url(auth),
  };

  const hmac = async (secret: Bytes, data: Bytes) => {
    const algorithm = { name: "HMAC", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("raw", secret, algorithm, false, ["sign"]);
    return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
  };
  const open = async ({ body }: SentPush): Promise<string> => {
    const salt = body.slice(0, 16);
    const sender = body.slice(21, 21 + (body[20] ?? 0));
    const senderKey = await crypto.subtle.importKey("raw", sender, CURVE, false, []);
    const exchange = {
      name: "ECDH",
      public: senderKey,
    } as unknown as SubtleCryptoDeriveKeyAlgorithm;
    const shared = new Uint8Array(await crypto.subtle.deriveBits(exchange, keys.privateKey, 256));
    const info = concatBytes(toUtf8("WebPush: info\0"), own, sender, new Uint8Array([1]));
    const secret = await hmac(await hmac(auth, shared), info);
    const pseudoRandom = await hmac(salt, secret);
    const contentKey = await hmac(pseudoRandom, toUtf8("Content-Encoding: aes128gcm\0\x01"));
    const nonce = await hmac(pseudoRandom, toUtf8("Content-Encoding: nonce\0\x01"));
    const raw = contentKey.slice(0, 16);
    const aes = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["decrypt"]);
    const algorithm = { name: "AES-GCM", iv: nonce.slice(0, 12) };
    const record = await crypto.subtle.decrypt(algorithm, aes, body.slice(21 + sender.length));
    return fromUtf8(new Uint8Array(record).slice(0, -1)) ?? "";
  };
  return { address, open };
}

/** The item that a push to a phone names. */
export function itemOf({ body }: SentPush): string {
  const { message } = JSON.parse(fromUtf8(body) ?? "");
  return unwrap(parseBody(pushMessageSchema, JSON.stringify(message.data))).itemId;
}

export function readJwt(token: string) {
  const [header = "", claims = "", signature = ""] = token.split(".");
  const read = (part: string) =>
    JSON.parse(fromUtf8(fromBase64Url(part) ?? new Uint8Array()) ?? "");
  return {
    header: read(header),
    claims: read(claims),
    signature: fromBase64Url(signature) ?? new Uint8Array(),
    signed: toUtf8(`${header}.${claims}`),
  };
}
