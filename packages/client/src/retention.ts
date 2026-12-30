import { DEFAULT_LIMITS } from "@sharely/core";
import type { ClientPorts } from "./ports.ts";
import type { ItemRecord } from "./records.ts";
import type { Store } from "./store.ts";

const HOUR = 60 * 60 * 1000;
export const CLEANUP_MS = HOUR;

/** Once the relay cannot send anything with an old key any more, and an hour for wrong clocks. */
const OLD_KEY_MS = DEFAULT_LIMITS.textMs + HOUR;

const isBusy = ({ state }: ItemRecord) => state.step === "queued" || "phase" in state;

/** Forgets what is too old. Returns the items that were taken off this device. */
export async function cleanUp({ clock, onProblem }: ClientPorts, store: Store) {
  const now = clock.now();
  const { keepMs } = store.state.settings;
  const removed: ItemRecord[] = [];
  const saved = await store.commit((transaction) => {
    for (const item of store.state.items.values()) {
      const { state, direction, savedAt, isPinned } = item;
      const isTooOld = keepMs !== null && savedAt + keepMs <= now;
      const isMissing =
        direction === "received" && (state.step === "offered" || state.step === "downloading");
      if (isTooOld && !isPinned && !isBusy(item)) {
        removed.push(item);
        transaction.removeItem(item);
      } else if (isMissing && item.expiresAt <= now) {
        removed.push(item); // Its unfinished file is of no use either.
        const failed = { step: "failed", reason: "expired" } as const;
        transaction.putItem({ ...item, state: failed, local: null });
      }
    }
    for (const [itemId, until] of store.state.seen) {
      if (until <= now) transaction.dropSeen(itemId);
    }
    for (const [number, { replacedAt }] of store.state.epochs) {
      if (replacedAt !== null && replacedAt + OLD_KEY_MS <= now) transaction.dropEpoch(number);
    }
  });
  if (saved.ok) return removed;
  onProblem({ kind: "storage-failed", error: saved.error });
  return [];
}
