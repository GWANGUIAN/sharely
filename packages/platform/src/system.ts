import type { Result } from "@sharely/core";
import type { Unsubscribe } from "./input.ts";

export type NotificationPermission = "granted" | "denied" | "not-asked";

export interface AppNotification {
  /** A newer notification with the same ID replaces this one. */
  id: string;
  title: string;
  body: string;
}

export interface NotificationPort {
  permission(): Promise<NotificationPermission>;
  requestPermission(): Promise<NotificationPermission>;
  show(notification: AppNotification): Promise<Result<void, "denied">>;
  dismiss(id: string): Promise<void>;
  onOpen(listener: (id: string) => void): Unsubscribe;
}

export type LifecycleEvent =
  /** The app came to the front, or the computer woke up. */
  | "resumed"
  | "paused"
  /** There is a network again, or another one than before. */
  | "online"
  | "offline";

export interface LifecyclePort {
  subscribe(listener: (event: LifecycleEvent) => void): Unsubscribe;
}

export interface AvailableUpdate {
  version: string;
}

export interface UpdaterPort {
  check(): Promise<Result<AvailableUpdate | null, "unavailable">>;
  /** Installs what `check` found. The app may restart. */
  install(): Promise<Result<void, "unavailable" | "invalid-signature">>;
}
