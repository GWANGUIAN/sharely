export type ShareTrigger =
  /** The person pressed a shortcut or a button. */
  | "manual"
  /** Sharely noticed a copy by itself. */
  | "automatic";

export interface ShareAttempt {
  text: string;
  trigger: ShareTrigger;
  /** The source app marked the content as not to be recorded, as password managers do. */
  isProtected: boolean;
  /** The person chose "send this once" after a refusal. */
  allowProtected?: boolean;
}

export type ShareDecision = "share" | "skip-empty" | "skip-protected" | "skip-repeat";

/**
 * Decides whether copied text may leave this device.
 *
 * `lastKnown` is the text that was last on the clipboard as far as Sharely knows: what it wrote
 * there itself, or the last copy it noticed. Android reports Sharely's own writes as new copies and
 * may report one copy twice; without this check devices would send an item back and forth forever.
 */
export function decideShare(attempt: ShareAttempt, lastKnown: string | null): ShareDecision {
  if (attempt.text === "") return "skip-empty";
  if (attempt.isProtected && !(attempt.trigger === "manual" && attempt.allowProtected)) {
    return "skip-protected";
  }
  if (attempt.trigger === "automatic" && attempt.text === lastKnown) return "skip-repeat";
  return "share";
}
