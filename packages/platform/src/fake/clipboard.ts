import { err, ok } from "@sharely/core";
import type { ClipboardPort, ClipboardSnapshot } from "../clipboard.ts";

export interface FakeClipboard extends ClipboardPort {
  /** Another app copies something. */
  copy(text: string, options?: { isProtected: boolean }): void;
}

export function createFakeClipboard(): FakeClipboard {
  let current: ClipboardSnapshot | undefined;
  return {
    async read() {
      return current ? ok(current) : err("empty");
    },
    async write(content) {
      current = { content, isProtected: false };
      return ok(undefined);
    },
    copy(text, options = { isProtected: false }) {
      current = { content: { kind: "text", text }, ...options };
    },
  };
}
