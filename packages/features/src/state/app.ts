import {
  createComputed,
  createObservable,
  forgetSpace,
  type Observable,
  openClient,
  type PushAddress,
} from "@sharely/client";
import { type Locale, resolveLocale } from "@sharely/i18n";
import { createEmitter, type SharedIntake, type Unsubscribe } from "@sharely/platform";
import { isMoving } from "../timeline/entry.ts";
import type { Notice } from "./notice.ts";
import type { AppPorts } from "./ports.ts";
import { openPreferences, type PreferenceStore, type Preferences } from "./preferences.ts";
import { Space } from "./space.ts";
import { Start, type StartNotice } from "./start.ts";
import { createUpdates, type Updates } from "./updates.ts";

export type AppPhase =
  | { step: "loading" }
  | { step: "start"; start: Start }
  | { step: "home"; space: Space }
  /** What is saved cannot be read. The device has to connect again. */
  | { step: "damaged" }
  /** The storage of the system does not work or is full. Trying again may help. */
  | { step: "unavailable"; isFull: boolean };

export interface AppCore {
  readonly ports: AppPorts;
  readonly phase: Observable<AppPhase>;
  readonly locale: Observable<Locale>;
  readonly preferences: PreferenceStore;
  /** The last item could not be saved because the storage is full. */
  readonly isStorageFull: Observable<boolean>;
  onNotice(listener: (notice: Notice) => void): Unsubscribe;
  changePreferences(changes: Partial<Preferences>): Promise<void>;
  /** Tries to open the space again. */
  retry(): Promise<void>;
  /** Gives up on what is damaged. */
  startOver(): Promise<void>;
  /** Null where the app cannot do it. */
  readonly updates: Updates | null;
  /** Installs the newest version, and says so when there is none. */
  update(): Promise<void>;
  /**
   * Leaves the work to the native part of a phone, which uses the same database. Returns false while
   * there is no space, and then keeps it.
   */
  handOver(): Promise<boolean>;
  /** Goes on after `handOver`, with what the native part has changed. */
  takeBack(): Promise<void>;
  /** Where the relay wakes this device. Returns whether the relay has it. */
  setPushAddress(address: PushAddress): Promise<boolean>;
  close(): void;
}

/** Opens the app. It works without a connection, and never fails: problems have their own phase. */
export async function openApp(ports: AppPorts): Promise<AppCore> {
  const preferences = await openPreferences(ports.preferences, ports.shortcuts?.keyboard ?? "pc");
  const phase = createObservable<AppPhase>({ step: "loading" });
  const isStorageFull = createObservable(false);
  const notices = createEmitter<Notice>();
  const system = resolveLocale(ports.languages);
  const locale = createComputed(() => preferences.get().locale ?? system);
  let isInFront = true;
  /** What other apps shared before the space was open. */
  let waiting: SharedIntake[] = [];
  let isClosed = false;

  const client = {
    ...ports.client,
    onProblem: (problem: Parameters<AppPorts["client"]["onProblem"]>[0]) => {
      ports.client.onProblem(problem);
      if (problem.kind === "storage-failed" && problem.error === "full") isStorageFull.set(true);
    },
  };
  const parts = { ...ports, client };

  const showStart = (notice: StartNotice | null) => {
    const start = new Start({
      ports: parts,
      notice,
      onJoined: (isNew) => void open(!isNew),
    });
    phase.set({ step: "start", start });
  };
  const open = async (isWelcome: boolean) => {
    const opened = await openClient(client);
    if (isClosed) return;
    if (!opened.ok) {
      const { error } = opened;
      if (error === "no-space") showStart(null);
      else if (error === "damaged") phase.set({ step: "damaged" });
      else phase.set({ step: "unavailable", isFull: error === "storage-full" });
      return;
    }
    const space = new Space({
      ports: parts,
      client: opened.value,
      preferences,
      locale,
      notify: notices.emit,
      isInFront: () => isInFront,
      isWelcome,
      onLeft: (isRefused) => {
        space.close();
        showStart(isRefused ? "cancelled" : null);
      },
    });
    isStorageFull.set(false);
    space.entries.subscribe(isFileMoving.invalidate);
    phase.set({ step: "home", space });
    space.start();
    for (const intake of waiting) void space.sending.take(intake);
    waiting = [];
  };

  const unsubscribe = [
    preferences.subscribe(locale.invalidate),
    ports.client.lifecycle.subscribe((event) => {
      if (event === "resumed") isInFront = true;
      if (event === "paused") isInFront = false;
    }),
    ports.shareIntake?.onShare((intake) => {
      const current = phase.get();
      if (current.step === "home") void current.space.sending.take(intake);
      else waiting.push(intake);
    }) ?? (() => undefined),
  ];

  const spaceNow = () => {
    const current = phase.get();
    return current.step === "home" ? current.space : null;
  };

  const isFileMoving = createComputed(() => spaceNow()?.entries.get().some(isMoving) ?? false);
  phase.subscribe(isFileMoving.invalidate);
  const updates =
    ports.updater &&
    createUpdates({
      updater: ports.updater,
      clock: ports.client.clock,
      isMoving: isFileMoving,
      onStart: () => spaceNow()?.removing.finish(),
    });

  void open(false);
  return {
    ports: parts,
    phase,
    locale,
    preferences,
    isStorageFull,
    updates,
    onNotice: notices.subscribe,
    async changePreferences(changes) {
      if (await preferences.change(changes)) return;
      notices.emit({ tone: "danger", say: (text) => text("settings.notSaved") });
    },
    async retry() {
      phase.set({ step: "loading" });
      await open(false);
    },
    async startOver() {
      const forgotten = await forgetSpace(client);
      if (forgotten.ok) showStart(null);
      else phase.set({ step: "unavailable", isFull: forgotten.error === "storage-full" });
    },
    async update() {
      await updates?.install();
      const step = updates?.state.get().step;
      if (step !== "latest" && step !== "failed") return;
      const key = step === "latest" ? "update.none" : "update.failed";
      notices.emit({ tone: "danger", say: (text) => text(key) });
    },
    async handOver() {
      const space = spaceNow();
      await space?.handOver();
      return space !== null;
    },
    async takeBack() {
      const read = await spaceNow()?.takeBack();
      if (!read || read.ok) return;
      phase.set({ step: "unavailable", isFull: read.error === "storage-full" });
    },
    setPushAddress: async (address) => (await spaceNow()?.setPushAddress(address)) ?? false,
    close() {
      isClosed = true;
      for (const stop of unsubscribe) stop();
      updates?.close();
      const current = phase.get();
      if (current.step === "home") current.space.close();
    },
  };
}
