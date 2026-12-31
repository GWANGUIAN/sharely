import { err, ok } from "@sharely/core";
import type { AppPorts } from "@sharely/features";
import { systemClock } from "@sharely/platform";
import * as z from "zod/mini";
import { createFiles } from "./adapters/files.ts";
import type { Camera } from "./adapters/scanner.ts";
import { createDatabase, createSecureStore } from "./adapters/storage.ts";
import { createClipboard, createOpener } from "./adapters/system.ts";
import type { Handover } from "./handover.ts";
import type { Native } from "./native/native.ts";
import { chosenRelay } from "./relay.ts";
import { findUpdate } from "./update.ts";

const started = z.object({
  deviceName: z.string(),
  version: z.string(),
  canAskForTile: z.boolean(),
  languages: z.array(z.string()),
});
export type Started = z.infer<typeof started>;

export async function start(native: Native): Promise<Started> {
  const answer = await native.call({ do: "start" }, started);
  if (!answer.ok) throw new Error(`the app cannot start: ${answer.error}`);
  return answer.value.value;
}

export interface PortsOptions {
  started: Started;
  handover: Handover;
  camera: Camera;
  notifications: AppPorts["notifications"];
}

export function createPorts(native: Native, options: PortsOptions): AppPorts {
  const { started, handover, camera, notifications } = options;
  const opener = createOpener(native);
  return {
    client: {
      relay: chosenRelay(),
      clock: systemClock,
      random: Math.random,
      database: createDatabase(native, "client"),
      secureStore: createSecureStore(native),
      files: createFiles(native, handover.whenOwner),
      lifecycle: handover.lifecycle,
      // Only what kind of problem it was. The rest could say something about the content.
      onProblem: ({ kind }) => console.warn("problem:", kind),
    },
    preferences: createDatabase(native, "preferences"),
    device: { name: started.deviceName, kind: "android" },
    // Copies in other apps are noticed by the native part. `PhoneSettings` turns that on.
    capabilities: {
      autoShareOnCopy: false,
      backgroundClipboardWrite: true,
      push: "fcm",
      clipboardAsks: false,
      keepsFilesInside: false,
    },
    clipboard: createClipboard(native),
    opener,
    notifications,
    scanner: camera.scanner,
    shortcuts: null,
    // The native part sends what other apps share, without this page.
    shareIntake: null,
    fileDrops: null,
    linkTitles: null,
    iphoneShortcutLink: null,
    updater: {
      way: "by-hand",
      current: started.version,
      async check() {
        const found = await findUpdate(started.version);
        return found.ok ? ok(found.value && { version: found.value.version }) : found;
      },
      // Only the system can install it: the browser downloads the file, and the person opens it.
      download: async () => ok(undefined),
      async install() {
        const found = await findUpdate(started.version);
        if (!found.ok || !found.value) return err("unavailable");
        const opened = await opener.openLink(found.value.url);
        return opened.ok ? opened : err("unavailable");
      },
    },
    languages: started.languages,
  };
}
