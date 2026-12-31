import type { Translate } from "@sharely/i18n";
import type { UpdateState } from "../state/updates.ts";

/** What is going on, in one sentence. Null when there is nothing to say. */
export function progressOf(text: Translate, state: UpdateState): string | null {
  switch (state.step) {
    case "downloading":
      return text("update.downloading", { version: state.version });
    case "waiting":
      return text("update.waiting");
    case "installing":
      return text("update.installing");
    case "failed":
      return text(state.reason === "invalid-signature" ? "update.untrusted" : "update.failed");
    default:
      return null;
  }
}
