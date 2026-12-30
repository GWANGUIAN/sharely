import { err, ok } from "@sharely/core";
import type { ClipboardError, ClipboardPort } from "@sharely/platform";
import { type Native, oneOf, run, system } from "../native/native.ts";
import { contentRequest, readSnapshot, snapshot } from "./content.ts";

const failureOf = oneOf<ClipboardError>(["empty", "denied"], "denied");

export function createClipboard(native: Native): ClipboardPort {
  let watchers = 0;
  const watch = (on: boolean) => void run(native, system({ do: "clipboard-watch", on }), failureOf);
  return {
    async read() {
      const read = await native.call({ ...system({ do: "clipboard-read" }), answer: snapshot });
      return read.ok ? ok(readSnapshot(native, read.value)) : err(failureOf(read.error));
    },
    async write(content) {
      const request = contentRequest(content);
      if (!request.ok) return request;
      const { blobs } = request.value;
      const body = system({ do: "clipboard-write", content: request.value.content });
      return run(native, { ...body, blobs }, failureOf);
    },
    /** Only texts, and never what this app has copied. */
    watch(listener) {
      const stop = native.subscribe((event) => {
        if (event.type !== "copied") return;
        const { text, isProtected } = event;
        listener({ content: { kind: "text", text }, isProtected });
      });
      watchers += 1;
      if (watchers === 1) watch(true);
      return () => {
        stop();
        watchers -= 1;
        if (watchers === 0) watch(false);
      };
    },
  };
}
