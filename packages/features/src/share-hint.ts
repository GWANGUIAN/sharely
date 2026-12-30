import type { MessageKey } from "@sharely/i18n";
import type { PlatformCapabilities } from "@sharely/platform";

/** Tells the user how sharing starts on this device. */
export function shareHint({
  autoShareOnCopy,
}: Pick<PlatformCapabilities, "autoShareOnCopy">): MessageKey {
  return autoShareOnCopy ? "share.auto" : "share.manual";
}
