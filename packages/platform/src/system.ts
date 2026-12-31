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

export type OpenError = "missing" | "unavailable";

/** Hands something over to the app that the system uses for it. */
export interface OpenerPort {
  /** Only for `http` and `https`. */
  openLink(url: string): Promise<Result<void, OpenError>>;
  /** `ref` comes from a `FileSink` or a `FileSource`. Never runs a program without asking. */
  openFile(ref: string): Promise<Result<void, OpenError>>;
}

/** Reads the title of a web page, on the device that sends the link. */
export interface LinkTitlePort {
  /**
   * Null when there is none. Asks without cookies, reads only the start of the page and refuses
   * addresses of the local network. Stops when `signal` aborts.
   */
  titleOf(url: string, signal: AbortSignal): Promise<string | null>;
}

export interface AvailableUpdate {
  version: string;
}

export type UpdateError = "unavailable" | "invalid-signature";

export interface UpdaterPort {
  /**
   * What `install` does. `restart`: the app ends and comes back. `by-hand`: the person gets the file
   * and opens it. `on-start`: happens anyway at the next start, so nobody has to be told.
   */
  way: "restart" | "by-hand" | "on-start";
  /** The version that runs now. Null where versions have no name. */
  current: string | null;
  check(): Promise<Result<AvailableUpdate | null, "unavailable">>;
  /** Gets what `check` found, and makes sure that it comes from us. Changes nothing yet. */
  download(): Promise<Result<void, UpdateError>>;
  /** Installs what `download` got. */
  install(): Promise<Result<void, UpdateError>>;
}
