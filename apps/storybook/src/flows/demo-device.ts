import { type ClientPorts, createObservable, type NewDevice } from "@sharely/client";
import { type DeviceKind, err, ok, type Result } from "@sharely/core";
import type { AppPorts, Keyboard } from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import {
  type AppNotification,
  createFakeAccess,
  createFakeApps,
  createFakeClipboard,
  createFakeDatabase,
  createFakeFiles,
  createFakeHotkeys,
  createFakeLifecycle,
  createFakeLinkTitles,
  createFakeNotifications,
  createFakeSecureStore,
  createFakeSelection,
  createFakeShareIntake,
  type ScanError,
  type TransportPort,
} from "@sharely/platform";
import { createFaultyNetwork } from "@sharely/testing";
import type { DemoClock } from "./demo-clock.ts";
import { createDemoFile } from "./demo-files.ts";

export const deviceNames: Record<DeviceKind, string> = {
  windows: "DESKTOP-7Q2",
  macos: "MacBook Air",
  android: "Galaxy S20+",
  iphone: "iPhone",
};
export const isPhone = (kind: DeviceKind) => kind === "android" || kind === "iphone";

/** Another app of the computer holds this one already. */
const TAKEN = ["Ctrl+Alt+KeyC"];
const RUNNING = ["Chrome", "Windows Terminal", "Figma", "Slack"];

export interface DemoDeviceOptions {
  kind: DeviceKind;
  locale: Locale;
  clock: DemoClock;
  relay: ClientPorts["relay"];
  pace: Pace;
}

/** How fast files travel. Shared, so that a scene is ready soon and then shows real progress. */
export interface Pace {
  bytesPerMs: number;
}
export const WATCHABLE = 6_000;

/** Everything around the app on one pretend device. */
export function createDemoDevice({ kind, locale, clock, relay, pace }: DemoDeviceOptions) {
  const network = createFaultyNetwork(slowFiles(relay.transport, clock, pace), {
    clock,
    random: Math.random,
  });
  const isComputer = !isPhone(kind);
  const apps = createFakeApps(RUNNING);
  const hotkeys = createFakeHotkeys(TAKEN, apps);
  const keyboard: Keyboard = kind === "macos" ? "mac" : "pc";
  const access =
    kind === "macos" ? createFakeAccess({ isGranted: true, list: "accessibility" }) : null;
  const lifecycle = createFakeLifecycle();
  const clipboard = createFakeClipboard();
  const shareIntake = createFakeShareIntake();
  const notifications = createWatchedNotifications();
  const camera = createCamera();
  /** The last link or file that another app got. */
  const opened = createObservable<string | null>(null);
  /** The last text that went into the app in front. */
  const inserted = createObservable<{ text: string } | null>(null);
  const selection = {
    ...createFakeSelection(),
    replace: async (content: Parameters<AppPorts["clipboard"]["write"]>[0]) => {
      if (content.kind === "text") inserted.set({ text: content.text });
      if (content.kind === "files") {
        inserted.set({ text: content.files.map(({ name }) => name).join("\n") });
      }
      return ok(undefined);
    },
  };
  const open = async (target: string) => {
    opened.set(target);
    return ok(undefined);
  };
  const stored = createFakeFiles();
  const files = {
    ...stored,
    async pick() {
      const file = createDemoFile("sharely-demo.pdf", "application/pdf", 12_400_000);
      stored.add(file); // To go on after a restart.
      return [file];
    },
  };
  const database = createFakeDatabase();
  const device: NewDevice = { name: deviceNames[kind], kind };
  const ports: AppPorts = {
    client: {
      relay: { transport: network, audience: relay.audience },
      clock,
      random: Math.random,
      database,
      secureStore: createFakeSecureStore(),
      files,
      lifecycle,
      onProblem: (problem) => console.warn("Sharely", problem),
    },
    preferences: createFakeDatabase(),
    device,
    capabilities: {
      autoShareOnCopy: isComputer,
      backgroundClipboardWrite: kind !== "iphone",
      push: kind === "iphone" ? "web-push" : "none",
      clipboardAsks: kind === "iphone",
      keepsFilesInside: kind === "iphone",
    },
    clipboard,
    opener: { openLink: open, openFile: open },
    notifications,
    scanner: isComputer ? null : camera,
    shortcuts: isComputer ? { hotkeys, selection, apps, access, keyboard } : null,
    shareIntake,
    fileDrops: null,
    linkTitles:
      kind === "iphone"
        ? null
        : createFakeLinkTitles({ "https://example.com/meeting/2026-12": "Meeting notes" }),
    iphoneShortcutLink: kind === "iphone" ? "https://www.icloud.com/shortcuts/" : null,
    updater: null,
    languages: [locale],
  };
  return {
    ...{ kind, ports, network, lifecycle, clipboard, notifications, camera, opened, inserted },
    ...{ database, files, selection, hotkeys, apps, shareIntake },
  };
}

export type DemoDevice = ReturnType<typeof createDemoDevice>;

/** Files need time, so that there is something to see. */
function slowFiles(transport: TransportPort, clock: DemoClock, pace: Pace): TransportPort {
  return {
    connect: transport.connect.bind(transport),
    async request(request) {
      const answer = await transport.request(request);
      const sent = typeof request.body === "object" ? (request.body?.length ?? 0) : 0;
      const received = answer.ok ? answer.value.body.length : 0;
      await new Promise<void>((resolve) => {
        clock.schedule((sent + received) / pace.bytesPerMs, resolve);
      });
      return answer;
    },
  };
}

function createWatchedNotifications() {
  const fake = createFakeNotifications();
  const visible = createObservable<readonly AppNotification[]>([]);
  const update = () => visible.set([...fake.visible.values()]);
  return {
    ...fake,
    visible,
    async show(notification: AppNotification) {
      const shown = await fake.show(notification);
      update();
      return shown;
    },
    async dismiss(id: string) {
      await fake.dismiss(id);
      update();
    },
    open(id: string) {
      fake.open(id);
      update();
    },
  };
}

function createCamera() {
  let isDenied = false;
  let see: (text: string) => void = () => undefined;
  return {
    deny(denied: boolean) {
      isDenied = denied;
    },
    /** A QR code comes into view. */
    see: (text: string) => see(text),
    scan(signal: AbortSignal): Promise<Result<string, ScanError>> {
      if (isDenied) return Promise.resolve(err("denied"));
      return new Promise((resolve) => {
        see = (text) => resolve(ok(text));
        signal.addEventListener("abort", () => resolve(err("cancelled")), { once: true });
      });
    },
  };
}
