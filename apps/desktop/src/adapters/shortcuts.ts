import { err, ok } from "@sharely/core";
import type { ShortcutPorts } from "@sharely/features";
import type { HotkeyError, SelectionError } from "@sharely/platform";
import * as z from "zod/mini";
import { type Native, oneOf, run, system } from "../native/native.ts";
import { contentRequest, readSnapshot, snapshot } from "./content.ts";

const hotkeyFailure = oneOf<HotkeyError>(["taken", "unsupported"], "unsupported");
const readFailure = oneOf<SelectionError>(["empty", "denied", "timeout"], "timeout");
const replaceFailure = oneOf<Exclude<SelectionError, "empty">>(["denied", "timeout"], "timeout");
const frontApp = z.nullable(z.object({ name: z.string(), isElevated: z.boolean() }));

/** `focusIsBack` waits until a panel that has just closed has given the focus back. */
export function createShortcuts(native: Native, focusIsBack: () => Promise<void>): ShortcutPorts {
  const presses = new Map<number, () => void>();
  let count = 0;
  native.subscribe((event) => {
    if (event.type === "hotkey") presses.get(event.id)?.();
  });
  return {
    hotkeys: {
      async register(accelerator, onPress) {
        count += 1;
        const id = count;
        presses.set(id, onPress);
        const request = system({ do: "hotkey-register", id, accelerator });
        const registered = await run(native, request, hotkeyFailure);
        if (!registered.ok) {
          presses.delete(id);
          return registered;
        }
        return ok(() => {
          presses.delete(id);
          void run(native, system({ do: "hotkey-release", id }), hotkeyFailure);
        });
      },
      yieldTo(apps) {
        void run(native, system({ do: "yield-to", apps }), hotkeyFailure);
      },
    },
    selection: {
      async read() {
        await focusIsBack();
        const read = await native.call({ ...system({ do: "selection-read" }), answer: snapshot });
        return read.ok ? ok(readSnapshot(native, read.value)) : err(readFailure(read.error));
      },
      async replace(content) {
        const request = contentRequest(content);
        if (!request.ok) return err("denied");
        await focusIsBack();
        const { blobs } = request.value;
        const body = system({ do: "selection-replace", content: request.value.content });
        return run(native, { ...body, blobs }, replaceFailure);
      },
    },
    apps: {
      async inFront() {
        await focusIsBack();
        const front = await native.call({ ...system({ do: "front-app" }), answer: frontApp });
        return front.ok ? front.value.value : null;
      },
      async running() {
        const request = system({ do: "running-apps" });
        const running = await native.call({ ...request, answer: z.array(z.string()) });
        return running.ok ? running.value.value : [];
      },
    },
  };
}
