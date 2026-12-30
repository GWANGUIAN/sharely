import { err, ok, type Result } from "@sharely/core";
import { createEmitter } from "../emitter.ts";
import type {
  AppNotification,
  AvailableUpdate,
  LifecycleEvent,
  LifecyclePort,
  NotificationPermission,
  NotificationPort,
  UpdaterPort,
} from "../system.ts";

export interface FakeNotifications extends NotificationPort {
  readonly visible: ReadonlyMap<string, AppNotification>;
  open(id: string): void;
}

/** `answer` is what the person will reply when asked for permission. */
export function createFakeNotifications(
  answer: Exclude<NotificationPermission, "not-asked"> = "granted",
): FakeNotifications {
  let permission: NotificationPermission = "not-asked";
  const visible = new Map<string, AppNotification>();
  const opened = createEmitter<string>();
  return {
    visible,
    permission: async () => permission,
    async requestPermission() {
      permission = answer;
      return permission;
    },
    async show(notification) {
      if (permission !== "granted") return err("denied");
      visible.set(notification.id, notification);
      return ok(undefined);
    },
    async dismiss(id) {
      visible.delete(id);
    },
    onOpen: opened.subscribe,
    open(id) {
      visible.delete(id);
      opened.emit(id);
    },
  };
}

export interface FakeLifecycle extends LifecyclePort {
  emit(event: LifecycleEvent): void;
}

export const createFakeLifecycle = (): FakeLifecycle => createEmitter<LifecycleEvent>();

export function createFakeUpdater(
  update: Result<AvailableUpdate | null, "unavailable"> = ok(null),
): UpdaterPort {
  return {
    check: async () => update,
    install: async () => (update.ok && update.value ? ok(undefined) : err("unavailable")),
  };
}
