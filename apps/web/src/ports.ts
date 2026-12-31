import type { AppPorts } from "@sharely/features";
import { systemClock } from "@sharely/platform";
import type { Camera } from "./adapters/camera.ts";
import { createClipboard } from "./adapters/clipboard.ts";
import { createNotifications } from "./adapters/notifications.ts";
import { createOpener } from "./adapters/opener.ts";
import { pickFiles } from "./adapters/pick-files.ts";
import type { Foreground } from "./foreground.ts";
import { relay } from "./relay.ts";
import { createDatabase } from "./storage/database.ts";
import { createFiles } from "./storage/files.ts";
import { createSecureStore } from "./storage/secure-store.ts";
import { openWebStore } from "./storage/web-store.ts";
import { createUpdater } from "./worker-link.ts";

export interface PortsOptions {
  deviceName: string;
  foreground: Foreground;
  camera: Camera;
  registration: Promise<ServiceWorkerRegistration | null>;
}

export function createPorts({ deviceName, foreground, camera, registration }: PortsOptions) {
  const store = openWebStore("sharely");
  const files = createFiles(store, () => pickFiles(foreground.whenReady));
  const ports: AppPorts = {
    client: {
      relay,
      clock: systemClock,
      random: Math.random,
      database: createDatabase(store, "client"),
      secureStore: createSecureStore(store),
      files,
      lifecycle: foreground.lifecycle,
      // Only what kind of problem it was. The rest could say something about the content.
      onProblem: ({ kind }) => console.warn("problem:", kind),
    },
    preferences: createDatabase(store, "preferences"),
    device: { name: deviceName, kind: "iphone" },
    capabilities: {
      autoShareOnCopy: false,
      backgroundClipboardWrite: false,
      push: "web-push",
      clipboardAsks: true,
      keepsFilesInside: true,
    },
    clipboard: createClipboard(),
    opener: createOpener(files),
    notifications: createNotifications(registration),
    scanner: camera.scanner,
    shortcuts: null,
    // A web app cannot be in the share menu of iOS, and cannot read other pages.
    shareIntake: null,
    linkTitles: null,
    fileDrops: null,
    // The shortcut waits for its page at iCloud, see docs/manual-tasks.md.
    iphoneShortcutLink: null,
    updater: createUpdater(registration),
    languages: navigator.languages,
  };
  return { ports, files };
}
