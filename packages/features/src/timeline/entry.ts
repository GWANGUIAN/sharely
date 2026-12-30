export type EntryKind = "text" | "link" | "image" | "file";
export type FailureReason = "connection" | "tooLarge" | "missing";

export type Delivery =
  | { state: "received" }
  /** Too big to download without asking. */
  | { state: "offered" }
  | { state: "waiting" }
  | { state: "moving"; percent: number; secondsLeft: number; paused: boolean }
  /** Names of the devices that have not received it yet. */
  | { state: "sent"; pending: readonly string[] }
  | { state: "failed"; reason: FailureReason }
  | { state: "expired" };

/** What the timeline needs to show one item. */
export interface Entry {
  id: string;
  kind: EntryKind;
  /** The text, the address or the file name. */
  body: string;
  /** Bytes, for files and images. */
  size?: number;
  mine: boolean;
  from: string;
  /** Milliseconds since 1970. */
  at: number;
  pinned: boolean;
  delivery: Delivery;
}

export const isDelivered = ({ delivery }: Entry) =>
  delivery.state === "sent" && delivery.pending.length === 0;

/** The content is on this device, so it can be copied or opened. */
export const isAvailable = ({ mine, delivery }: Entry) =>
  mine
    ? delivery.state !== "failed" || delivery.reason !== "missing"
    : delivery.state === "received";
