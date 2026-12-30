import type { Result } from "@sharely/core";

export type ClipboardContent =
  { kind: "text"; text: string } | { kind: "image"; mime: string; bytes: Uint8Array };

export interface ClipboardSnapshot {
  content: ClipboardContent;
  /** The source app asked that this is not recorded. `decideShare` in core needs to know. */
  isProtected: boolean;
}

export type ClipboardError = "empty" | "denied" | "unsupported";

export interface ClipboardPort {
  read(): Promise<Result<ClipboardSnapshot, ClipboardError>>;
  write(content: ClipboardContent): Promise<Result<void, ClipboardError>>;
}
