import { createEmitter, type LifecycleEvent, type LifecyclePort } from "@sharely/platform";

const TICK_MS = 2_000;

/** Node does not tell that the computer slept, but a timer that comes far too late does. */
export function createNodeLifecycle(): LifecyclePort {
  const events = createEmitter<LifecycleEvent>();
  let last = Date.now();
  setInterval(() => {
    const now = Date.now();
    if (now - last > 5 * TICK_MS) events.emit("resumed");
    last = now;
  }, TICK_MS).unref();
  return { subscribe: events.subscribe };
}
