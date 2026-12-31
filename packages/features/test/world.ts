import type { Observable } from "@sharely/client";
import {
  type AccessPort,
  createFakeApps,
  createFakeClipboard,
  createFakeDatabase,
  createFakeFiles,
  createFakeHotkeys,
  createFakeLifecycle,
  createFakeLinkTitles,
  createFakeNotifications,
  createFakeOpener,
  createFakeSecureStore,
  createFakeSelection,
  createFakeShareIntake,
  type FileSource,
} from "@sharely/platform";
import {
  createFakeClock,
  createFaultyNetwork,
  createRandom,
  FAKE_REGISTRATION_KEY,
  FakeRelay,
} from "@sharely/testing";
import type { Keyboard } from "../src/shortcuts/shortcut.ts";
import { type AppCore, type AppPhase, openApp } from "../src/state/app.ts";
import type { Notice } from "../src/state/notice.ts";
import type { AppPorts } from "../src/state/ports.ts";
import type { Space } from "../src/state/space.ts";
import type { Start } from "../src/state/start.ts";
import type { Entry } from "../src/timeline/entry.ts";

const TITLES = { "https://example.com/meeting": "Team meeting" };

export function createWorld() {
  const clock = createFakeClock(Date.UTC(2026, 11, 31, 3));
  const relay = new FakeRelay({ clock });
  const random = createRandom(1);
  return {
    clock,
    relay,
    random,
    until: (isDone: () => boolean) => clock.runUntil(isDone),
    /** A computer that has not started the app yet. */
    device: (name: string, options: DeviceOptions = {}) =>
      createDevice({ clock, relay, random }, name, options),
  };
}

interface DeviceOptions {
  files?: readonly FileSource[];
  takenShortcuts?: readonly string[];
  scans?: () => string;
  access?: AccessPort;
  keyboard?: Keyboard;
  isIphone?: boolean;
}

type Shared = Pick<ReturnType<typeof createWorld>, "clock" | "relay" | "random">;

function createDevice({ clock, relay, random }: Shared, name: string, options: DeviceOptions) {
  const {
    files: toPick = [],
    takenShortcuts = [],
    scans,
    access = null,
    keyboard = "pc",
    isIphone = false,
  } = options;
  const network = createFaultyNetwork(relay, { clock, random });
  const lifecycle = createFakeLifecycle();
  const clipboard = createFakeClipboard();
  const notifications = createFakeNotifications();
  const opener = createFakeOpener();
  const apps = createFakeApps(["Chrome", "Notepad"]);
  const hotkeys = createFakeHotkeys(takenShortcuts, apps);
  const selection = createFakeSelection();
  const shareIntake = createFakeShareIntake();
  const files = createFakeFiles(toPick);
  const database = createFakeDatabase();
  const preferences = createFakeDatabase();
  const ports: AppPorts = {
    client: {
      relay: { transport: network, audience: relay.audience },
      clock,
      random,
      database,
      secureStore: createFakeSecureStore(),
      files,
      lifecycle,
      onProblem: () => undefined,
    },
    preferences,
    device: { name, kind: isIphone ? "iphone" : "windows" },
    capabilities: {
      autoShareOnCopy: !isIphone,
      backgroundClipboardWrite: !isIphone,
      push: isIphone ? "web-push" : "none",
      clipboardAsks: isIphone,
      keepsFilesInside: isIphone,
    },
    clipboard,
    opener,
    notifications,
    scanner: scans ? { scan: async () => ({ ok: true, value: scans() }) } : null,
    shortcuts: isIphone ? null : { hotkeys, selection, apps, access, keyboard },
    shareIntake,
    fileDrops: null,
    linkTitles: createFakeLinkTitles(TITLES),
    iphoneShortcutLink: null,
    updater: null,
    languages: ["en"],
  };
  const notices: Notice[] = [];
  let app: AppCore | null = null;

  const device = {
    ...{ network, lifecycle, clipboard, notifications, opener, apps, hotkeys, selection },
    ...{ shareIntake, files, database, preferences, notices, ports },
    async open() {
      app = await openApp(ports);
      app.onNotice((notice) => notices.push(notice));
      await clock.runUntil(() => device.phase !== "loading");
      return device;
    },
    get app() {
      if (!app) throw new Error("the app is not open");
      return app;
    },
    get phase(): AppPhase["step"] {
      return device.app.phase.get().step;
    },
    get start(): Start {
      const phase = device.app.phase.get();
      if (phase.step !== "start") throw new Error(`the app shows ${phase.step}`);
      return phase.start;
    },
    get space(): Space {
      const phase = device.app.phase.get();
      if (phase.step !== "home") throw new Error(`the app shows ${phase.step}`);
      return phase.space;
    },
    get entries(): readonly Entry[] {
      return device.space.entries.get();
    },
    entry(body: string): Entry {
      const entry = device.entries.find((other) => other.body === body);
      if (!entry) throw new Error("there is no such entry");
      return entry;
    },
    /** Starts a new space. */
    async create() {
      await device.open();
      void device.start.enter({ kind: "key", key: FAKE_REGISTRATION_KEY });
      return device.online();
    },
    async online() {
      await clock.runUntil(() => device.phase === "home");
      await clock.runUntil(() => device.space.status.get().step === "online");
      return device;
    },
  };
  return device;
}

export type TestDevice = ReturnType<typeof createDevice>;
export type World = ReturnType<typeof createWorld>;

/** Waits until a value has a step, and returns it with the type of that step. */
export async function untilStep<State extends { step: string }, Step extends State["step"]>(
  world: World,
  observable: Observable<State>,
  step: Step,
): Promise<Extract<State, { step: Step }>> {
  const isThere = (state: State): state is Extract<State, { step: Step }> => state.step === step;
  await world.until(() => isThere(observable.get()));
  const state = observable.get();
  if (!isThere(state)) throw new Error("it changed again");
  return state;
}

/** Two devices in one space, connected by QR code. */
export async function createPair(options: DeviceOptions = {}) {
  const world = createWorld();
  const pc = await world.device("PC", options).create();
  pc.space.inviting.open();
  const { link } = await untilStep(world, pc.space.inviting.state, "showing");
  const mac = await world.device("MacBook", { scans: () => link }).open();
  void mac.start.scan();
  await mac.online();
  await world.until(() => pc.space.arrival.get() !== null);
  pc.space.inviting.close();
  await world.until(() => pc.space.devices.get().every(({ isOnline }) => isOnline));
  return { world, pc, mac };
}
