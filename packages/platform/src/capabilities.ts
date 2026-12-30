/**
 * What the running platform can do beyond the ports it has. Screens branch on this and on whether a
 * port exists, instead of the OS name.
 */
export interface PlatformCapabilities {
  /** Notices copies in other apps, so that they can be shared without a shortcut. */
  autoShareOnCopy: boolean;
  /** Writes to the clipboard without a press of a button, also behind other apps. */
  backgroundClipboardWrite: boolean;
  push: "fcm" | "web-push" | "none";
}
