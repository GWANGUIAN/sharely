import type { SharelyClient } from "@sharely/client";
import type { Entry } from "../timeline/entry.ts";
import type { Deliveries } from "./deliveries.ts";
import type { Notify } from "./notice.ts";

export interface Removing {
  remove(entry: Entry): void;
  /** Deletes for good what could still be undone. For when the app may end at any moment. */
  finish(): void;
}

/** Hides an item at once and deletes it when nobody can press "undo" any more. */
export function createRemoving(
  client: SharelyClient,
  deliveries: Deliveries,
  notify: Notify,
): Removing {
  const pending = new Map<string, () => void>();

  return {
    remove(entry) {
      const { id, delivery } = entry;
      if (pending.has(id)) return;
      const isMoving = delivery.state === "moving" && !delivery.isPaused;
      // Otherwise the rest would still arrive while the person sees it gone.
      const paused = isMoving ? client.pause(id) : null;
      deliveries.setHidden(id, true);

      const undo = async () => {
        if (!pending.delete(id)) {
          notify({ say: (text) => text("item.deletedAlready") });
          return;
        }
        await paused;
        if (isMoving) await client.resume(id);
        deliveries.setHidden(id, false);
      };
      const commit = async () => {
        if (!pending.delete(id)) return;
        await paused;
        const removed = await client.remove(id);
        if (!removed.ok && removed.error !== "not-possible") {
          if (isMoving) await client.resume(id);
          notify({ tone: "danger", say: (text) => text("item.notDeleted") });
        }
        deliveries.setHidden(id, false);
      };
      pending.set(id, () => void commit());
      const isUnsent = entry.sender.kind === "me" && delivery.state === "moving";
      notify({
        say: (text) => text(isUnsent ? "item.sendingCancelled" : "item.deleted"),
        action: {
          say: (text) => text("item.undo"),
          hint: (text) => text("item.undoHint"),
          run: () => void undo(),
        },
        onClose: () => void commit(),
      });
    },
    finish() {
      for (const commit of [...pending.values()]) commit();
    },
  };
}
