import type { Result } from "@sharely/core";
import type { FileSource, Unsubscribe } from "./input.ts";

export type ClipboardContent =
  | { kind: "text"; text: string }
  | { kind: "image"; mime: string; bytes: Uint8Array }
  /** Copied in the file manager of a computer. To write them, each needs a `ref`. */
  | { kind: "files"; files: readonly FileSource[] };

export interface ClipboardSnapshot {
  content: ClipboardContent;
  /** The source app asked that this is not recorded. `decideShare` in core needs to know. */
  isProtected: boolean;
}

export type ClipboardError = "empty" | "denied" | "unsupported";

export interface ClipboardPort {
  read(): Promise<Result<ClipboardSnapshot, ClipboardError>>;
  write(content: ClipboardContent): Promise<Result<void, ClipboardError>>;
  /**
   * Tells about copies in any app. May include what `write` put there. Never calls the listener
   * where `autoShareOnCopy` is false.
   */
  watch(listener: (snapshot: ClipboardSnapshot) => void): Unsubscribe;
}
