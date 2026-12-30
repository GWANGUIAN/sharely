import { err, ok } from "@sharely/core";
import type { ClipboardContent, ClipboardPort } from "./clipboard.ts";

/** In-memory clipboard for tests and browser previews. */
export function createFakeClipboard(): ClipboardPort {
  let current: ClipboardContent | undefined;
  return {
    async read() {
      return current ? ok(current) : err("empty");
    },
    async write(content) {
      current = content;
      return ok(undefined);
    },
  };
}
