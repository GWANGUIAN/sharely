import type { AccessList } from "@sharely/platform";

/** The answer to a shortcut. Plain data, so that an app can show it in another window. */
export type HudMessage =
  /** `overlap` names an app that has the same shortcut, the first time it happens there. */
  | { kind: "sent"; devices: readonly string[]; overlap: string | null }
  | { kind: "pasted" }
  | { kind: "nothingToPaste" }
  | { kind: "nothing" }
  | { kind: "protected" }
  | { kind: "offline" }
  /** There is no other device to send to. */
  | { kind: "alone" }
  | { kind: "elevated" }
  /** The app in front did not hand over its selection, or did not take the text. */
  | { kind: "unreadable" }
  | { kind: "notPasted" }
  /** The system needs a permission first. `isCopied`: the item is on the clipboard instead. */
  | { kind: "notAllowed"; isCopied: boolean }
  | { kind: "clipboardBlocked" }
  /** The settings of the system are open now. */
  | { kind: "howToAllow"; list: AccessList }
  | { kind: "allowed" }
  /** It could not be saved on this device. */
  | { kind: "notSent" }
  | { kind: "yielded"; app: string };

/** Messages with something to press or read stay until the pointer or the focus has left them. */
export const staysLonger = (message: HudMessage) =>
  message.kind === "sent"
    ? message.overlap !== null
    : message.kind !== "pasted" && message.kind !== "offline" && message.kind !== "yielded";
