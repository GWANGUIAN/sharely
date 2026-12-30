import { decodeFrame, encodeFrame } from "../src/native/frame.ts";
import { connectNative, type NativePort } from "../src/native/native.ts";

type Request = Record<string, unknown>;
interface Answer {
  ok?: unknown;
  error?: string;
  blobs?: Uint8Array<ArrayBuffer>[];
}

/** Plays the Kotlin part. `answer` gets each request, and everything it does not know is fine. */
export function createFakeNative(
  answer: (request: Request, blobs: readonly Uint8Array[]) => Answer | undefined = () => undefined,
) {
  const requests: string[] = [];
  const port: NativePort = {
    onmessage: null,
    postMessage(message) {
      const frame = decodeFrame(new Uint8Array(message));
      if (!frame) throw new Error("not a frame");
      const request = frame.body as Request;
      requests.push(String(request.do));
      const { blobs = [], ...result } = answer(request, frame.blobs) ?? { ok: null };
      const data = encodeFrame({ body: { id: request.id, ...result }, blobs }).buffer;
      queueMicrotask(() => port.onmessage?.({ data }));
    },
  };
  return {
    native: connectNative(port),
    /** Names of what the page has asked for. */
    requests,
    tell: (event: Request) => port.onmessage?.({ data: JSON.stringify(event) }),
  };
}

/** Lets everything run that is not waiting for something. */
export const settle = () => new Promise((resolve) => setImmediate(resolve));
