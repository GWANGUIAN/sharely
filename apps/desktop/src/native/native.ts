import { err, ok, type Result } from "@sharely/core";
import type { Unsubscribe } from "@sharely/platform";
import * as z from "zod/mini";
import type { NativeEvent } from "./events.ts";
import { decodeFrame, encodeFrame } from "./frame.ts";

type Bytes = Uint8Array<ArrayBuffer>;
export type Send = (command: "data" | "system", bytes: Bytes) => Promise<Bytes>;

/** The way to the Rust part. */
export interface Native {
  /** Sends a request with the bytes that belong to it. The error is a word such as `missing`. */
  call<Value>(request: NativeRequest<Value>): Promise<Result<NativeAnswer<Value>, string>>;
  subscribe(listener: (event: NativeEvent) => void): Unsubscribe;
}

export interface NativeRequest<Value> {
  to: "data" | "system";
  /** `do` names the request. The list is in `data.rs` and `requests.rs`. */
  body: { do: string } & Record<string, unknown>;
  blobs?: readonly Bytes[];
  /** What the answer has to look like. */
  answer: z.ZodMiniType<Value>;
}

export interface NativeAnswer<Value> {
  value: Value;
  blobs: readonly Bytes[];
}

const failure = z.object({ error: z.string() });
export const nothing = z.null();

export function createNative(send: Send, subscribe: Native["subscribe"]): Native {
  return {
    subscribe,
    async call({ to, body, blobs = [], answer }) {
      const frame = decodeFrame(await send(to, encodeFrame({ body, blobs })));
      const failed = failure.safeParse(frame?.body);
      if (failed.success) return err(failed.data.error);
      const read = z.object({ ok: answer }).safeParse(frame?.body);
      // Both sides are built together, so this is a bug and not something to handle.
      if (!frame || !read.success) throw new Error(`bad answer to ${body.do}`);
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
  request: Omit<NativeRequest<null>, "answer">,
  failureOf: (error: string) => Failure,
): Promise<Result<void, Failure>> {
  const done = await native.call({ ...request, answer: nothing });
  return done.ok ? ok(undefined) : err(failureOf(done.error));
}

export const system = (request: NativeRequest<unknown>["body"]) =>
  ({ to: "system", body: request }) as const;
