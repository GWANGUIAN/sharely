import type { ItemFailure } from "@sharely/client";
import type { Translate } from "@sharely/i18n";

export type EntryKind = "text" | "link" | "image" | "file" | "unknown";

export type Sender =
  | { kind: "me" }
  | { kind: "device"; name: string }
  /** The iPhone shortcut, which is not a device. */
  | { kind: "shortcut" }
  /** A device that is not connected any more. */
  | { kind: "gone" };

/** Percent and time are null while nothing is known about them. */
export interface Movement {
  state: "moving";
  percent: number | null;
  secondsLeft: number | null;
  isPaused: boolean;
}

export type Delivery =
  | { state: "received" }
  /** Too big to download without asking. */
  | { state: "offered" }
  /** For the connection. */
  | { state: "waiting" }
  | Movement
  /** `pending` names the devices that get it when they are turned on. */
  | { state: "sent"; pending: readonly string[]; isEverywhere: boolean }
  /** `next` is what can help. */
  | { state: "failed"; reason: ItemFailure; next: "retry" | "choose-file" | "remove" };

/** What the timeline needs to show one item. */
export interface Entry {
  id: string;
  kind: EntryKind;
  /** The text, the address or the file name. Empty for an unknown kind. */
  body: string;
  /** Of a web page. */
  title: string | null;
  /** Address of a small picture. */
  picture: string | null;
  /** Bytes, for files and images. */
  size: number | null;
  sender: Sender;
  /** Milliseconds since 1970. */
  at: number;
  isPinned: boolean;
  /** The content is on this device, so it can be copied or opened. */
  isAvailable: boolean;
  delivery: Delivery;
}

/** Bytes are on their way right now. */
export const isMoving = ({ delivery }: Entry) => delivery.state === "moving" && !delivery.isPaused;
export const isMine = ({ sender }: Entry) => sender.kind === "me";
/** Copied instead of opened. */
export const isCopied = ({ kind }: Entry) => kind === "text" || kind === "link";

export function nameOfSender(text: Translate, sender: Sender): string {
  switch (sender.kind) {
    case "me":
      return text("timeline.me");
    case "device":
      return sender.name;
    case "shortcut":
      return text("timeline.shortcut");
    case "gone":
      return text("timeline.gone");
  }
}
