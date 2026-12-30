import {
  createObservable,
  type Observable,
  type RecoveryState,
  type SharelyClient,
} from "@sharely/client";
import type { ClipboardMemory } from "./clipboard-memory.ts";
import type { Notify } from "./notice.ts";

export interface RecoveryCodes {
  readonly state: Observable<RecoveryState>;
  /** The new code, until the person says that it is in a safe place. It cannot be read again. */
  readonly code: Observable<string | null>;
  readonly isBusy: Observable<boolean>;
  /** Also ends the code before it. */
  create(): Promise<void>;
  remove(): Promise<void>;
  copy(): Promise<void>;
  finish(): void;
}

export function createRecoveryCodes(
  client: SharelyClient,
  clipboard: ClipboardMemory,
  notify: Notify,
): RecoveryCodes {
  const code = createObservable<string | null>(null);
  const isBusy = createObservable(false);
  return {
    state: client.recovery,
    code,
    isBusy,
    async create() {
      if (isBusy.get()) return;
      isBusy.set(true);
      const created = await client.createRecoveryCode();
      isBusy.set(false);
      if (created.ok) return code.set(created.value);
      const isOffline = created.error === "offline";
      const key = isOffline ? "recovery.offline" : "recovery.notCreated";
      notify({ tone: "danger", say: (text) => text(key) });
    },
    async remove() {
      if (isBusy.get()) return;
      isBusy.set(true);
      const removed = await client.removeRecoveryCode();
      isBusy.set(false);
      const isOffline = !removed.ok && removed.error === "offline";
      const failed = isOffline ? "recovery.offline" : "recovery.notRemoved";
      const key = removed.ok ? "recovery.removed" : failed;
      notify({ tone: removed.ok ? "success" : "danger", say: (text) => text(key) });
    },
    async copy() {
      // The memory of the clipboard keeps it from being shared like a copy in another app.
      const copied = await clipboard.write(code.get() ?? "");
      const key = copied.ok ? "recovery.copied" : "recovery.notCopied";
      notify({ tone: copied.ok ? "success" : "danger", say: (text) => text(key) });
    },
    finish: () => code.set(null),
  };
}
