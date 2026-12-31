import { err, ok } from "@sharely/core";
import {
  type ClipboardError,
  type ClipboardPort,
  createEmitter,
  type NotificationPort,
  type OpenError,
  type OpenerPort,
} from "@sharely/platform";
import * as z from "zod/mini";
import { fileInfo } from "../native/events.ts";
import { ignored, type Native, oneOf, run } from "../native/native.ts";
import { sourceOf } from "./files.ts";

const clipboardFailure = oneOf<ClipboardError>(["empty", "denied"], "denied");
const openFailure = oneOf<OpenError>(["missing", "unavailable"], "unavailable");

const snapshot = z.object({
  content: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text") }),
    z.object({ kind: z.literal("files"), files: z.readonly(z.array(fileInfo)) }),
  ]),
  isProtected: z.boolean(),
});

export function createClipboard(native: Native): ClipboardPort {
  return {
    async read() {
      const read = await native.call({ do: "clipboard-read" }, snapshot);
      if (!read.ok) return err(clipboardFailure(read.error));
      const { value, blobs } = read.value;
      const { content, isProtected } = value;
      if (content.kind === "text") {
        const text = new TextDecoder().decode(blobs[0]);
        return ok({ content: { kind: "text", text }, isProtected });
      }
      const files = content.files.map((info) => sourceOf(native, info));
      return ok({ content: { kind: "files", files }, isProtected });
    },
    async write(content) {
      if (content.kind !== "text") return err("unsupported");
      const text = new TextEncoder().encode(content.text);
      return run(native, { do: "clipboard-write" }, clipboardFailure, [text]);
    },
    // Copies in other apps are noticed by the native part, which also sends them.
    watch: () => () => undefined,
  };
}

export const createOpener = (native: Native): OpenerPort => ({
  openLink: (url) => run(native, { do: "open-link", url }, openFailure),
  openFile: (ref) => run(native, { do: "open-file", ref }, openFailure),
});

const permission = z.enum(["granted", "denied", "not-asked"]);

/** `opened` tells which notification has opened the app, once its item can be shown. */
export function createNotifications(native: Native) {
  const opened = createEmitter<string>();
  const ask = async (request: "notify-permission" | "notify-ask") => {
    const answer = await native.call({ do: request }, permission);
    return answer.ok ? answer.value.value : "denied";
  };
  const port: NotificationPort = {
    permission: () => ask("notify-permission"),
    requestPermission: () => ask("notify-ask"),
    async show({ id, title, body }) {
      const shown = await run(native, { do: "notify", id, title, body }, ignored);
      return shown.ok ? ok(undefined) : err("denied");
    },
    async dismiss(id) {
      await run(native, { do: "notify-dismiss", id }, ignored);
    },
    onOpen: opened.subscribe,
  };
  return { port, opened: opened.emit };
}
