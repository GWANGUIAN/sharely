import { err, ok, type Result } from "@sharely/core";
import { createEmitter, type Unsubscribe } from "@sharely/platform";
import * as z from "zod/mini";
import { type NativeEvent, parseNativeEvent } from "./events.ts";
import { decodeFrame, encodeFrame } from "./frame.ts";

type Bytes = Uint8Array<ArrayBuffer>;

/** What `addWebMessageListener` of the WebView puts on the page. */
export interface NativePort {
  postMessage(message: ArrayBuffer): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

/** `do` names the request. The list is in `Bridge.kt` and `MainActivity.kt`. */
export type RequestBody = { do: string } & Record<string, unknown>;

export interface NativeAnswer<Value> {
  value: Value;
  blobs: readonly Bytes[];
}

/** The way to the Kotlin part. */
export interface Native {
  /** Sends a request with the bytes that belong to it. The error is a word such as `missing`. */
  call<Value>(
    body: RequestBody,
    answer: z.ZodMiniType<Value>,
    blobs?: readonly Bytes[],
  ): Promise<Result<NativeAnswer<Value>, string>>;
  subscribe(listener: (event: NativeEvent) => void): Unsubscribe;
}

const answerId = z.object({ id: z.number() });
const failure = z.object({ error: z.string() });

export function connectNative(port: NativePort): Native {
  const events = createEmitter<NativeEvent>();
  const waiting = new Map<number, (frame: { body: unknown; blobs: readonly Bytes[] }) => void>();
  let lastId = 0;

  port.onmessage = ({ data }) => {
    if (typeof data === "string") {
      const event = parseNativeEvent(data);
      if (event) events.emit(event);
      return;
    }
    const frame = data instanceof ArrayBuffer ? decodeFrame(new Uint8Array(data)) : null;
    const id = answerId.safeParse(frame?.body).data?.id;
    if (!frame || id === undefined) return;
    waiting.get(id)?.(frame);
    waiting.delete(id);
  };
  return {
    subscribe: events.subscribe,
    async call(body, answer, blobs = []) {
      lastId += 1;
      const id = lastId;
      const answered = new Promise<{ body: unknown; blobs: readonly Bytes[] }>((resolve) => {
        waiting.set(id, resolve);
      });
      port.postMessage(encodeFrame({ body: { ...body, id }, blobs }).buffer);
      const frame = await answered;
      const failed = failure.safeParse(frame.body);
      if (failed.success) return err(failed.data.error);
      const read = z.object({ ok: answer }).safeParse(frame.body);
      // Both sides are built together, so this is a bug and not something to handle.
      if (!read.success) throw new Error(`bad answer to ${body.do}`);
      return ok({ value: read.data.ok, blobs: frame.blobs });
    },
  };
}

/** Narrows the word for an error to those that a port knows. */
export function oneOf<Known extends string>(
  known: readonly Known[],
  otherwise: Known,
): (error: string) => Known {
  return (error) => known.find((each) => each === error) ?? otherwise;
}

/** Only whether it worked matters, and why not. */
export async function run<Failure extends string>(
  native: Native,
  body: RequestBody,
  failureOf: (error: string) => Failure,
  blobs: readonly Bytes[] = [],
): Promise<Result<void, Failure>> {
  const done = await native.call(body, z.null(), blobs);
  return done.ok ? ok(undefined) : err(failureOf(done.error));
}

export const ignored = oneOf(["unavailable"], "unavailable");
