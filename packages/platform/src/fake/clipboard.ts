import { err, ok } from "@sharely/core";
import type { ClipboardError, ClipboardPort, ClipboardSnapshot } from "../clipboard.ts";
import { createEmitter } from "../emitter.ts";

export interface FakeClipboard extends ClipboardPort {
  /** Another app copies something. */
  copy(text: string, options?: { isProtected: boolean }): void;
  /** Every following read and write fails with this error, until it is null again. */
  fail(error: ClipboardError | null): void;
  /** The text on it now. */
  readonly text: string | null;
}

export function createFakeClipboard(): FakeClipboard {
  let current: ClipboardSnapshot | undefined;
  let failure: ClipboardError | null = null;
  const copies = createEmitter<ClipboardSnapshot>();
  return {
    get text() {
      return current?.content.kind === "text" ? current.content.text : null;
    },
    async read() {
      if (failure) return err(failure);
      return current ? ok(current) : err("empty");
    },
    async write(content) {
      if (failure) return err(failure);
      current = { content, isProtected: false };
      copies.emit(current); // As Android does.
      return ok(undefined);
    },
    copy(text, options = { isProtected: false }) {
      current = { content: { kind: "text", text }, ...options };
      copies.emit(current);
    },
    watch: copies.subscribe,
    fail(error) {
      failure = error;
    },
  };
}
