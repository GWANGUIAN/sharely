import type { AppCore } from "@sharely/features";
import { createEmitter, type LifecycleEvent, type LifecyclePort } from "@sharely/platform";
import { ignored, type Native, run } from "./native/native.ts";

export interface Handover {
  lifecycle: LifecyclePort;
  /** Resolves once this page may work on the database. */
  whenOwner(): Promise<void>;
  /** Tells the app to stop and to go on. Before this, the page just keeps the database. */
  follow(app: Pick<AppCore, "handOver" | "takeBack">): void;
}

/**
 * The page and the native part use the same database, and only one of them at a time. The page gives
 * it away when it is not in front any more, and gets it back when it is.
 */
export async function startHandover(
  native: Native,
  network: Pick<EventTarget, "addEventListener">,
  onBack: () => void,
): Promise<Handover> {
  const lifecycle = createEmitter<LifecycleEvent>();
  let app: Pick<AppCore, "handOver" | "takeBack"> | null = null;
  let isOwner = true;
  let wanted: "page" | "native" = "page";
  let work: Promise<void> = Promise.resolve();
  let waiting: (() => void)[] = [];

  /** Goes to where the last event wants it. What happened in between does not matter. */
  const settle = async () => {
    if (wanted === "native" && isOwner) {
      // Without a space, the native part has nothing to do.
      if (!app || !(await app.handOver())) return;
      isOwner = false;
    }
    if (wanted === "native") {
      await run(native, { do: "release" }, ignored);
    } else if (!isOwner) {
      await run(native, { do: "acquire" }, ignored);
      isOwner = true;
      await app?.takeBack();
      onBack();
    }
    if (isOwner) for (const resolve of waiting.splice(0)) resolve();
  };
  const go = (to: "page" | "native") => {
    wanted = to;
    work = work.then(settle);
  };

  native.subscribe(({ type }) => {
    if (type === "hand-over") {
      lifecycle.emit("paused");
      go("native");
    }
    if (type === "take-back") {
      lifecycle.emit("resumed");
      go("page");
    }
    if (type === "wake") lifecycle.emit("online");
  });
  network.addEventListener("online", () => lifecycle.emit("online"));
  network.addEventListener("offline", () => lifecycle.emit("offline"));
  await run(native, { do: "acquire" }, ignored);
  return {
    lifecycle,
    whenOwner: () =>
      isOwner && wanted === "page"
        ? Promise.resolve()
        : new Promise((resolve) => {
            waiting = [...waiting, resolve];
          }),
    follow(next) {
      app = next;
      if (wanted === "native") go("native");
    },
  };
}
