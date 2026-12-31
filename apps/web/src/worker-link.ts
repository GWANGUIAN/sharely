import { err, ok } from "@sharely/core";
import type { UpdaterPort } from "@sharely/platform";
import { ACTIVATE } from "../sw/messages.ts";

/** A new version that does not take over in this time is left for the next start. */
const TAKE_OVER_MS = 5_000;

/**
 * The service worker keeps one whole version of the app on the phone, so it also opens without a
 * network. A newer version waits, and only takes over before the app shows anything: files of two
 * versions never mix, and nobody loses what they are typing.
 */
export async function registerWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  } catch {
    return null; // The app works without it, but not offline, and gets no notifications.
  }
}

/** Resolves with whether the waiting version runs now. The page must be loaded again then. */
export function takeOver(
  registration: ServiceWorkerRegistration,
  container: Pick<
    ServiceWorkerContainer,
    "addEventListener" | "removeEventListener"
  > = navigator.serviceWorker,
): Promise<boolean> {
  const { waiting } = registration;
  if (!waiting) return Promise.resolve(false);
  return new Promise((resolve) => {
    const finish = (isNew: boolean) => {
      clearTimeout(timer);
      container.removeEventListener("controllerchange", onChange);
      resolve(isNew);
    };
    const onChange = () => finish(true);
    const timer = setTimeout(() => finish(false), TAKE_OVER_MS);
    container.addEventListener("controllerchange", onChange);
    waiting.postMessage(ACTIVATE);
  });
}

export function createUpdater(registration: Promise<ServiceWorkerRegistration | null>) {
  return {
    way: "on-start",
    current: null,
    async check() {
      const worker = await registration;
      if (!worker) return err("unavailable");
      try {
        await worker.update();
      } catch {
        return err("unavailable"); // No network.
      }
      if (worker.installing) await installed(worker.installing);
      return ok(worker.waiting ? { version: "web" } : null);
    },
    // The service worker has every file before it waits.
    download: async () => ok(undefined),
    async install() {
      const worker = await registration;
      if (!worker || !(await takeOver(worker))) return err("unavailable");
      location.reload();
      return ok(undefined);
    },
  } satisfies UpdaterPort;
}

/** Until it is either ready or has failed. */
function installed(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve) => {
    const look = () => {
      if (worker.state !== "installing") resolve();
    };
    worker.addEventListener("statechange", look);
    look();
  });
}
