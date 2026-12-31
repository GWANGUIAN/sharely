import type { AppCore } from "@sharely/features";
import { createEmitter, type LifecycleEvent, type LifecyclePort } from "@sharely/platform";

export interface Foreground {
  lifecycle: LifecyclePort;
  /** Waits until the page works with the saved data again. */
  whenReady(): Promise<void>;
  /** The app that rests in the background. */
  follow(app: Pick<AppCore, "handOver" | "takeBack">): void;
}

/**
 * Lets the app rest while nobody sees it. iOS stops a page in the background without a word. If it
 * stayed connected until then, the relay would take it for awake and send no notification.
 */
export function followForeground(
  page: Pick<Document, "visibilityState" | "addEventListener">,
  network: Pick<EventTarget, "addEventListener">,
): Foreground {
  const lifecycle = createEmitter<LifecycleEvent>();
  let app: Pick<AppCore, "handOver" | "takeBack"> | null = null;
  let isResting = false;
  let work: Promise<void> = Promise.resolve();
  let waiting: (() => void)[] = [];
  const isVisible = () => page.visibilityState === "visible";

  /** Goes to where the page is now. What happened in between does not matter. */
  const settle = async () => {
    if (!isVisible() && !isResting && app) isResting = await app.handOver();
    if (!isVisible()) return;
    if (isResting) {
      isResting = false;
      await app?.takeBack();
    }
    for (const resolve of waiting.splice(0)) resolve();
  };
  const go = () => {
    work = work.then(settle);
  };

  page.addEventListener("visibilitychange", () => {
    lifecycle.emit(isVisible() ? "resumed" : "paused");
    go();
  });
  network.addEventListener("online", () => lifecycle.emit("online"));
  network.addEventListener("offline", () => lifecycle.emit("offline"));
  return {
    lifecycle,
    whenReady: () =>
      new Promise((resolve) => {
        waiting = [...waiting, resolve];
        go();
      }),
    follow(next) {
      app = next;
      go();
    },
  };
}
