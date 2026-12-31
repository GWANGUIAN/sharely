import type { AppPorts } from "@sharely/features";
import { createEmitter, type LifecycleEvent, systemClock } from "@sharely/platform";
import * as z from "zod/mini";
import { createClipboard } from "./adapters/clipboard.ts";
import { createFiles } from "./adapters/files.ts";
import { createShortcuts } from "./adapters/shortcuts.ts";
import { createDatabase, createSecureStore } from "./adapters/storage.ts";
import {
  createFileDrops,
  createLifecycle,
  createLinkTitles,
  createNotifications,
  createOpener,
  createUpdater,
} from "./adapters/system.ts";
import { type Native, system as request } from "./native/native.ts";
import { chosenRelay } from "./relay.ts";

export type System = "windows" | "macos";

const started = z.object({
  deviceName: z.nullable(z.string()),
  system: z.enum(["windows", "macos"]),
  /** Null where a system has no Dock. */
  isInDock: z.nullable(z.boolean()),
  isMaximized: z.boolean(),
  isFullScreen: z.boolean(),
  isInFront: z.boolean(),
  version: z.string(),
  /** Not while developing: that would replace the program with a released one. */
  canUpdate: z.boolean(),
});
export type Started = z.infer<typeof started>;

/** Tells Rust that a page begins, so that nothing of an earlier one is left. */
export async function start(native: Native): Promise<Started> {
  const answer = await native.call({ ...request({ do: "start" }), answer: started });
  if (!answer.ok) throw new Error(`the app cannot start: ${answer.error}`);
  return answer.value.value;
}

export interface PortsOptions {
  deviceName: string | null;
  system: System;
  languages: readonly string[];
  focusIsBack: () => Promise<void>;
  /** The version that runs. Null when it does not update itself. */
  updatesFrom: string | null;
}

export function createPorts(native: Native, options: PortsOptions) {
  const { system } = options;
  const own = createEmitter<LifecycleEvent>();
  const fromSystem = createLifecycle(native);
  const lifecycle = {
    subscribe(listener: (event: LifecycleEvent) => void) {
      const stops = [own.subscribe(listener), fromSystem.subscribe(listener)];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
  const ports: AppPorts = {
    client: {
      relay: chosenRelay(),
      clock: systemClock,
      random: Math.random,
      database: createDatabase(native, "client"),
      secureStore: createSecureStore(native),
      files: createFiles(native),
      lifecycle,
      // Only what kind of problem it was. The rest could say something about the content.
      onProblem: ({ kind }) => console.warn("problem:", kind),
    },
    preferences: createDatabase(native, "preferences"),
    device: {
      name: options.deviceName ?? (system === "macos" ? "Mac" : "PC"),
      kind: system,
    },
    capabilities: {
      autoShareOnCopy: true,
      backgroundClipboardWrite: true,
      push: "none",
      clipboardAsks: false,
      keepsFilesInside: false,
    },
    clipboard: createClipboard(native),
    opener: createOpener(native),
    notifications: createNotifications(native),
    scanner: null,
    shortcuts: createShortcuts(native, system, options.focusIsBack),
    shareIntake: null,
    fileDrops: createFileDrops(native),
    linkTitles: createLinkTitles(native),
    iphoneShortcutLink: null,
    updater: options.updatesFrom === null ? null : createUpdater(native, options.updatesFrom),
    languages: options.languages,
  };
  return { ports, tellLifecycle: own.emit };
}
