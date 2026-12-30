import type { Result } from "@sharely/core";
import type {
  ClipboardError,
  ClipboardPort,
  ClipboardSnapshot,
  Unsubscribe,
} from "@sharely/platform";

/** The clipboard, with what Sharely last knew to be on it. `decideShare` in core needs that. */
export interface ClipboardMemory {
  readonly lastKnown: string | null;
  read(): Promise<Result<ClipboardSnapshot, ClipboardError>>;
  write(text: string): Promise<Result<void, ClipboardError>>;
  /** Tells about copies in other apps, before `lastKnown` takes them up. */
  watch(listener: (snapshot: ClipboardSnapshot) => void): Unsubscribe;
}

export function rememberClipboard(port: ClipboardPort): ClipboardMemory {
  let lastKnown: string | null = null;
  return {
    get lastKnown() {
      return lastKnown;
    },
    read: () => port.read(),
    async write(text) {
      const before = lastKnown;
      // Before writing, because the system may report the copy before it answers.
      lastKnown = text;
      const written = await port.write({ kind: "text", text });
      if (!written.ok && lastKnown === text) lastKnown = before;
      return written;
    },
    watch: (listener) =>
      port.watch((snapshot) => {
        listener(snapshot);
        if (snapshot.content.kind === "text") lastKnown = snapshot.content.text;
      }),
  };
}
