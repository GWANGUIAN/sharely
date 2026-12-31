import type { AppCore } from "@sharely/features";
import type { Native } from "./native/native.ts";

/**
 * A pressed notification opens its item. That has to wait until the page has read the item, which
 * the native part has received while the page was away.
 */
export function followOpened(native: Native, open: (id: string) => void) {
  let app: AppCore | null = null;
  let waiting: string | null = null;
  const show = () => {
    const phase = app?.phase.get();
    if (waiting === null || phase?.step !== "home") return;
    if (!phase.space.entries.get().some(({ id }) => id === waiting)) return;
    const id = waiting;
    waiting = null;
    open(id);
  };
  native.subscribe((event) => {
    if (event.type !== "notification-opened") return;
    waiting = event.id;
    show();
  });
  return {
    show,
    follow(next: AppCore) {
      app = next;
      // The space listens for opened items only after it has told that it is there.
      next.phase.subscribe(() => queueMicrotask(show));
      show();
    },
  };
}
