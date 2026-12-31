import { err, ok, type Result } from "@sharely/core";
import type {
  ClipboardContent,
  ClipboardError,
  ClipboardPort,
  ClipboardSnapshot,
} from "@sharely/platform";

/** Links copied from the address bar of Safari can come without plain text. */
const TEXT_TYPES = ["text/plain", "text/uri-list"];

/** Safari shows its own "Paste" button first, so it must run in a press of a button. */
export function createClipboard(
  clipboard: Pick<Clipboard, "read" | "writeText"> = navigator.clipboard,
): ClipboardPort {
  return {
    async read(): Promise<Result<ClipboardSnapshot, ClipboardError>> {
      try {
        const items = await clipboard.read();
        if (items.length === 0) return err("empty");
        const content = await contentOf(items);
        // iOS does not tell which app a copy comes from, or what it asked for.
        return content ? ok({ content, isProtected: false }) : err("unsupported");
      } catch {
        // `NotAllowedError`, also when the person pressed somewhere else than on "Paste".
        return err("denied");
      }
    },
    async write(content) {
      if (content.kind !== "text") return err("unsupported");
      try {
        await clipboard.writeText(content.text);
        return ok(undefined);
      } catch {
        return err("denied"); // Not in a press of a button, or too long after it.
      }
    },
    // A web app never sees what is copied elsewhere.
    watch: () => () => undefined,
  };
}

async function contentOf(items: readonly ClipboardItem[]): Promise<ClipboardContent | null> {
  for (const type of TEXT_TYPES) {
    const item = items.find(({ types }) => types.includes(type));
    if (!item) continue;
    const text = await (await item.getType(type)).text();
    if (text !== "") return { kind: "text", text };
  }
  for (const item of items) {
    const mime = item.types.find((type) => type.startsWith("image/"));
    if (!mime) continue;
    const bytes = new Uint8Array(await (await item.getType(mime)).arrayBuffer());
    return { kind: "image", mime, bytes };
  }
  return null;
}
