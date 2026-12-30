import type { Result } from "@sharely/core";

export interface ClipboardContent {
  kind: "text";
  text: string;
}

export type ClipboardError = "empty" | "denied";

export interface ClipboardPort {
  read(): Promise<Result<ClipboardContent, ClipboardError>>;
  write(content: ClipboardContent): Promise<Result<void, ClipboardError>>;
}
