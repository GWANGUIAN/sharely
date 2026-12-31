import { createObservable, type Observable } from "@sharely/client";
import type { ClockPort, UpdateError, UpdaterPort } from "@sharely/platform";

const LOOK_AGAIN_MS = 6 * 60 * 60 * 1000;

export type UpdateState =
  | { step: "idle" | "checking" | "latest" }
  /** `waiting`: it is here, and will be installed once no file is on its way. */
  | { step: "available" | "downloading" | "waiting" | "installing"; version: string }
  /** `version` is null when it could not even be found out whether there is one. */
  | { step: "failed"; reason: UpdateError; version: string | null };

export interface UpdatesOptions {
  updater: UpdaterPort;
  clock: ClockPort;
  /** Files are on their way, which a restart would interrupt. */
  isMoving: Observable<boolean>;
  /** The app may end soon. */
  onStart: () => void;
}

export interface Updates {
  readonly way: UpdaterPort["way"];
  readonly current: string | null;
  readonly state: Observable<UpdateState>;
  /** The person does not want to hear about this version before the next start. */
  readonly postponed: Observable<string | null>;
  check(): Promise<void>;
  /** Installs the newest version, and looks for it first if necessary. */
  install(): Promise<void>;
  postpone(): void;
  close(): void;
}

/** Looks for new versions from time to time. Only the person starts an update. */
export function createUpdates(options: UpdatesOptions): Updates {
  const { updater, clock, isMoving } = options;
  const state = createObservable<UpdateState>({ step: "idle" });
  const postponed = createObservable<string | null>(null);
  let isBusy = false;
  let isClosed = false;
  let cancel: () => void = () => undefined;

  /** One thing at a time: an update must not change under the person's hands. */
  const alone = async (work: () => Promise<void>) => {
    if (isBusy || isClosed) return;
    isBusy = true;
    try {
      await work();
    } finally {
      isBusy = false;
    }
  };
  const fail = (reason: UpdateError, version: string | null) =>
    state.set({ step: "failed", reason, version });
  /** Returns the version, if there is one. */
  const find = async (): Promise<string | null> => {
    state.set({ step: "checking" });
    const found = await updater.check();
    if (!found.ok) fail(found.error, null);
    else if (!found.value) state.set({ step: "latest" });
    else {
      state.set({ step: "available", version: found.value.version });
      return found.value.version;
    }
    return null;
  };
  const whenQuiet = () =>
    new Promise<void>((resolve) => {
      const look = () => {
        if (isMoving.get()) return;
        stop();
        resolve();
      };
      const stop = isMoving.subscribe(look);
      look();
    });

  const install = async () => {
    const before = state.get();
    const version = before.step === "available" ? before.version : await find();
    if (version === null) return;
    state.set({ step: "downloading", version });
    options.onStart();
    const downloaded = await updater.download();
    if (!downloaded.ok) return fail(downloaded.error, version);
    if (updater.way === "restart" && isMoving.get()) {
      state.set({ step: "waiting", version });
      await whenQuiet();
    }
    if (isClosed) return;
    state.set({ step: "installing", version });
    const installed = await updater.install();
    if (!installed.ok) return fail(installed.error, version);
    // Otherwise the app is about to end.
    if (updater.way === "by-hand") state.set({ step: "available", version });
  };

  /** Nobody has asked, so nobody hears about a failure. */
  const lookQuietly = async () => {
    const found = await updater.check();
    if (found.ok && found.value) state.set({ step: "available", version: found.value.version });
  };
  const plan = () => {
    void alone(lookQuietly);
    cancel = clock.schedule(LOOK_AGAIN_MS, plan);
  };
  if (updater.way !== "on-start") plan();

  return {
    way: updater.way,
    current: updater.current,
    state,
    postponed,
    check: () =>
      alone(async () => {
        await find();
      }),
    install: () => alone(install),
    postpone() {
      const now = state.get();
      if (now.step === "available") postponed.set(now.version);
    },
    close() {
      isClosed = true;
      cancel();
    },
  };
}
