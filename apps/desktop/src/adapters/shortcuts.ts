import { err, ok } from "@sharely/core";
import type { ShortcutPorts } from "@sharely/features";
import type { AccessPort, HotkeyError, HotkeyHold, SelectionError } from "@sharely/platform";
import * as z from "zod/mini";
import { type Native, oneOf, run, system } from "../native/native.ts";
import type { System } from "../ports.ts";
import { contentRequest, readSnapshot, snapshot } from "./content.ts";

const hotkeyFailure = oneOf<HotkeyError>(["taken", "unsupported"], "unsupported");
type ReplaceError = Exclude<SelectionError, "empty">;
const REPLACE_ERRORS: readonly ReplaceError[] = [
  "denied",
  "timeout",
  "not-allowed",
  "clipboard-blocked",
];
const readFailure = oneOf<SelectionError>(["empty", ...REPLACE_ERRORS], "timeout");
const replaceFailure = oneOf<ReplaceError>(REPLACE_ERRORS, "timeout");
const ignored = oneOf(["unavailable"], "unavailable");
const frontApp = z.nullable(z.object({ name: z.string(), isElevated: z.boolean() }));

const access = z.object({
  isGranted: z.boolean(),
  list: z.enum(["accessibility", "device-control", "protection-override"]),
});

const createAccess = (native: Native): AccessPort => ({
  async read() {
    const answer = await native.call({ ...system({ do: "access" }), answer: access });
    // Then a shortcut finds out, and says so.
    return answer.ok ? answer.value.value : { isGranted: true, list: "accessibility" };
  },
  async request() {
    await run(native, system({ do: "request-access" }), ignored);
  },
  async openClipboardSettings() {
    await run(native, system({ do: "open-clipboard-settings" }), ignored);
  },
  onGranted: (listener) =>
    native.subscribe((event) => {
      if (event.type === "access-granted") listener();
    }),
});

/** `focusIsBack` waits until a panel that has just closed has given the focus back. */
export function createShortcuts(
  native: Native,
  os: System,
  focusIsBack: () => Promise<void>,
): ShortcutPorts {
  const presses = new Map<number, { onPress: () => void; hold: HotkeyHold | undefined }>();
  let count = 0;
  native.subscribe((event) => {
    if (event.type === "hotkey") presses.get(event.id)?.onPress();
    if (event.type === "hotkey-arrow") presses.get(event.id)?.hold?.onArrow(event.arrow);
    if (event.type === "hotkey-released") presses.get(event.id)?.hold?.onRelease(event.isSameApp);
  });
  return {
    keyboard: os === "macos" ? "mac" : "pc",
    access: os === "macos" ? createAccess(native) : null,
    hotkeys: {
      async register(accelerator, onPress, hold) {
        count += 1;
        const id = count;
        presses.set(id, { onPress, hold });
        const request = system({
          do: "hotkey-register",
          id,
          accelerator,
          holds: hold !== undefined,
        });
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
