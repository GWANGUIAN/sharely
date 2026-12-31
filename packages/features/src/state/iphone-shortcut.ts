import { createObservable, type Observable, type SharelyClient } from "@sharely/client";
import type { ClipboardMemory } from "./clipboard-memory.ts";
import type { Notify } from "./notice.ts";

export interface IphoneShortcut {
  readonly isOn: Observable<boolean>;
  /** The new token, until the person has put it into the shortcut. It cannot be read again. */
  readonly token: Observable<string | null>;
  readonly isBusy: Observable<boolean>;
  /** Turns the shortcut on, and ends the earlier token of this device. */
  create(): Promise<void>;
  turnOff(): Promise<void>;
  copy(): Promise<void>;
  finish(): void;
}

export function createIphoneShortcut(
  { shortcut }: SharelyClient,
  clipboard: ClipboardMemory,
  notify: Notify,
): IphoneShortcut {
  const token = createObservable<string | null>(null);
  const isBusy = createObservable(false);
  const failed = (error: string, other: "iphoneShortcut.notOn" | "iphoneShortcut.notOff") => {
    const key = error === "offline" ? "iphoneShortcut.offline" : other;
    notify({ tone: "danger", say: (text) => text(key) });
  };
  return {
    isOn: shortcut.isOn,
    token,
    isBusy,
    async create() {
      if (isBusy.get()) return;
      isBusy.set(true);
      const created = await shortcut.createToken();
      isBusy.set(false);
      if (created.ok) token.set(created.value);
      else failed(created.error, "iphoneShortcut.notOn");
    },
    async turnOff() {
      if (isBusy.get()) return;
      isBusy.set(true);
      const ended = await shortcut.turnOff();
      isBusy.set(false);
      if (!ended.ok) return failed(ended.error, "iphoneShortcut.notOff");
      token.set(null);
      notify({ tone: "success", say: (text) => text("iphoneShortcut.ended") });
    },
    async copy() {
      const copied = await clipboard.write(token.get() ?? "");
      const key = copied.ok ? "iphoneShortcut.copied" : "item.notCopied";
      notify({ tone: copied.ok ? "success" : "danger", say: (text) => text(key) });
    },
    finish: () => token.set(null),
  };
}
